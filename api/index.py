"""
Python FastAPI backend for the University of Engineering and Technology
Banking Management System — Vercel Serverless Entrypoint.

Directly imports and executes the real Python business logic in
`python/banking_engine.py` and persists all accounts and transactions in
PostgreSQL (configured via DATABASE_URL or POSTGRES_URL).
"""

from __future__ import annotations

import base64
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import os
import secrets
import sys
import time
import uuid
from typing import Any

# Ensure the project root is importable so `python.banking_engine` resolves on Vercel
_ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT_DIR not in sys.path:
    sys.path.insert(0, _ROOT_DIR)

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
import psycopg
from psycopg.rows import dict_row

from python import banking_engine

app = FastAPI(title="Banking Management System API")

MAX_PIN_ATTEMPTS = 3
LOCK_DURATION_SECONDS = 60
_SCHEMA_READY = False
_CACHED_SIGNING_KEY: bytes | None = None
_RATE_BUCKETS: dict[str, tuple[int, float]] = {}


def _get_database_url() -> str:
    url = (
        os.environ.get("DATABASE_URL")
        or os.environ.get("POSTGRES_URL")
        or os.environ.get("POSTGRES_PRISMA_URL")
        or ""
    ).strip()
    if not url:
        raise HTTPException(
            status_code=503,
            detail=(
                "Database is not configured yet. Add DATABASE_URL in Vercel "
                "Settings -> Environment Variables (for example, from Neon or Supabase Postgres)."
            ),
        )
    # Normalize postgres:// to postgresql:// for psycopg 3
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    return url


def _connect() -> psycopg.Connection[Any]:
    url = _get_database_url()
    conn = psycopg.connect(url, row_factory=dict_row, connect_timeout=10)
    _ensure_schema(conn)
    return conn


def _ensure_schema(conn: psycopg.Connection[Any]) -> None:
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    with conn.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(1002)")
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
              id SERIAL PRIMARY KEY,
              uid TEXT NOT NULL UNIQUE,
              email TEXT NOT NULL,
              created_at TIMESTAMP DEFAULT NOW() NOT NULL
            );
            CREATE TABLE IF NOT EXISTS accounts (
              acc_no TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              phone TEXT NOT NULL,
              type TEXT NOT NULL,
              pin_hash TEXT NOT NULL,
              balance NUMERIC(14, 2) NOT NULL,
              status TEXT NOT NULL DEFAULT 'active',
              failed_attempts INTEGER NOT NULL DEFAULT 0,
              locked_until TIMESTAMP,
              owner_uid TEXT,
              created_at TIMESTAMP DEFAULT NOW() NOT NULL,
              closed_at TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS transactions (
              seq_id SERIAL PRIMARY KEY,
              txn_id TEXT NOT NULL UNIQUE,
              acc_no TEXT NOT NULL REFERENCES accounts(acc_no),
              type TEXT NOT NULL,
              amount NUMERIC(14, 2) NOT NULL,
              balance_after NUMERIC(14, 2) NOT NULL,
              note TEXT NOT NULL,
              created_at TIMESTAMP DEFAULT NOW() NOT NULL
            );
            CREATE TABLE IF NOT EXISTS admin_config (
              id INTEGER PRIMARY KEY,
              password_hash TEXT NOT NULL,
              updated_by_email TEXT,
              updated_at TIMESTAMP DEFAULT NOW() NOT NULL
            );
            CREATE TABLE IF NOT EXISTS app_settings (
              key TEXT PRIMARY KEY,
              value TEXT NOT NULL
            );
            """
        )
    conn.commit()
    _SCHEMA_READY = True


def _get_signing_key(conn: psycopg.Connection[Any]) -> bytes:
    global _CACHED_SIGNING_KEY
    env_secret = os.environ.get("SESSION_SECRET", "").strip()
    if len(env_secret) >= 16:
        return env_secret.encode("utf-8")

    if _CACHED_SIGNING_KEY is not None:
        return _CACHED_SIGNING_KEY

    generated = secrets.token_hex(32)
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO app_settings (key, value)
            VALUES (%s, %s)
            ON CONFLICT (key) DO NOTHING
            """,
            ("session_secret", generated),
        )
        cur.execute(
            "SELECT value FROM app_settings WHERE key = %s LIMIT 1",
            ("session_secret",),
        )
        row = cur.fetchone()
    conn.commit()
    secret_val = str(row["value"]) if row else generated
    _CACHED_SIGNING_KEY = secret_val.encode("utf-8")
    return _CACHED_SIGNING_KEY


def _hash_secret(value: str) -> str:
    salt = secrets.token_hex(16)
    derived = hashlib.scrypt(
        value.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
        dklen=64,
    ).hex()
    return f"scrypt:{salt}:{derived}"


def _verify_secret(value: str, stored_hash: str) -> bool:
    parts = stored_hash.split(":")
    if len(parts) != 3 or parts[0] != "scrypt":
        return False
    _, salt, original_hex = parts
    if not salt or not original_hex:
        return False
    try:
        derived = hashlib.scrypt(
            value.encode("utf-8"),
            salt=salt.encode("utf-8"),
            n=16384,
            r=8,
            p=1,
            dklen=64,
        ).hex()
        return hmac.compare_digest(derived, original_hex)
    except Exception:
        return False


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode((data + padding).encode("ascii"))


def _sign_token(
    conn: psycopg.Connection[Any],
    payload: dict[str, Any],
    ttl_seconds: int = 7200,
) -> str:
    full = dict(payload)
    full["exp"] = int(time.time()) + ttl_seconds
    body = _b64url_encode(json.dumps(full, separators=(",", ":")).encode("utf-8"))
    sig = _b64url_encode(
        hmac.new(_get_signing_key(conn), body.encode("ascii"), hashlib.sha256).digest()
    )
    return f"{body}.{sig}"


def _verify_token(conn: psycopg.Connection[Any], token: str) -> dict[str, Any] | None:
    if "." not in token:
        return None
    body, sig = token.split(".", 1)
    if not body or not sig:
        return None
    expected = _b64url_encode(
        hmac.new(_get_signing_key(conn), body.encode("ascii"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        data = json.loads(_b64url_decode(body).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(data, dict) or not isinstance(data.get("exp"), int):
        return None
    if data["exp"] < int(time.time()):
        return None
    if data.get("role") not in ("customer", "admin"):
        return None
    if data.get("role") == "customer" and not data.get("accNo"):
        return None
    return data


def _extract_bearer(req: Request) -> str | None:
    header = req.headers.get("authorization", "")
    if not header.startswith("Bearer "):
        return None
    token = header[len("Bearer ") :].strip()
    return token or None


def _get_client_ip(req: Request) -> str:
    fwd = req.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return req.client.host if req.client else "unknown"


def _check_rate_limit(key: str, max_requests: int, window_seconds: int = 60) -> bool:
    now = time.time()
    count, reset_at = _RATE_BUCKETS.get(key, (0, 0.0))
    if reset_at <= now:
        _RATE_BUCKETS[key] = (1, now + window_seconds)
        return True
    if count >= max_requests:
        return False
    _RATE_BUCKETS[key] = (count + 1, reset_at)
    return True


def _get_env_admin_password() -> str:
    return os.environ.get("ADMIN_PASSWORD", "").strip()


async def _read_json(req: Request) -> dict[str, Any]:
    try:
        body = await req.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON request body.")
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Invalid JSON request body.")
    return body


def _json_error(status: int, message: str, extra: dict[str, Any] | None = None) -> JSONResponse:
    payload: dict[str, Any] = {"error": message}
    if extra:
        payload.update(extra)
    return JSONResponse(status_code=status, content=payload)


@app.exception_handler(HTTPException)
async def _http_exception_handler(_req: Request, exc: HTTPException) -> JSONResponse:
    detail = exc.detail if isinstance(exc.detail, str) else "Request failed."
    return JSONResponse(status_code=exc.status_code, content={"error": detail})


@app.exception_handler(Exception)
async def _unhandled_exception_handler(_req: Request, _exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=500,
        content={"error": "Server could not complete this request. Please try again."},
    )


def _to_py_account(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "acc_no": str(row["acc_no"]),
        "name": str(row["name"]),
        "phone": str(row["phone"]),
        "type": str(row["type"]),
        "balance": str(row["balance"]),
        "status": str(row["status"]),
    }


def _to_py_txn(row: dict[str, Any]) -> dict[str, Any]:
    created_at = row.get("created_at")
    return {
        "txn_id": str(row["txn_id"]),
        "acc_no": str(row["acc_no"]),
        "type": str(row["type"]),
        "amount": str(row["amount"]),
        "balance_after": str(row["balance_after"]),
        "note": str(row["note"]),
        "created_at": created_at.isoformat() if isinstance(created_at, datetime) else None,
    }


def _insert_transaction(
    cur: psycopg.Cursor[Any],
    data: dict[str, Any],
) -> dict[str, Any]:
    temp_id = f"TMP-{uuid.uuid4()}"
    cur.execute(
        """
        INSERT INTO transactions (txn_id, acc_no, type, amount, balance_after, note)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING seq_id, txn_id, acc_no, type, amount, balance_after, note, created_at
        """,
        (
            temp_id,
            str(data["acc_no"]),
            str(data["type"]),
            str(data["amount"]),
            str(data["balance_after"]),
            str(data["note"]),
        ),
    )
    created = cur.fetchone()
    txn_id = f"T{int(created['seq_id']):04d}"
    cur.execute(
        """
        UPDATE transactions
        SET txn_id = %s
        WHERE seq_id = %s
        RETURNING seq_id, txn_id, acc_no, type, amount, balance_after, note, created_at
        """,
        (txn_id, created["seq_id"]),
    )
    return cur.fetchone()


def _require_customer(req: Request, conn: psycopg.Connection[Any]) -> str:
    token = _extract_bearer(req)
    if not token:
        raise HTTPException(status_code=401, detail="Please log in to continue.")
    session = _verify_token(conn, token)
    if not session or session.get("role") != "customer" or not session.get("accNo"):
        raise HTTPException(
            status_code=401,
            detail="Your customer session has expired. Please log in again.",
        )
    return str(session["accNo"])


def _require_admin(req: Request, conn: psycopg.Connection[Any]) -> None:
    token = _extract_bearer(req)
    if not token:
        raise HTTPException(status_code=401, detail="Administrator login required.")
    session = _verify_token(conn, token)
    if not session or session.get("role") != "admin":
        raise HTTPException(
            status_code=401,
            detail="Administrator session expired. Please log in again.",
        )


# ---------------------------------------------------------------------------
# Public Rules
# ---------------------------------------------------------------------------
@app.get("/api/rules")
def get_rules() -> dict[str, Any]:
    return {
        "firstAccountNumber": "1001",
        "savingsMinBalance": "Rs. 500.00",
        "currentMinBalance": "Rs. 0.00",
        "savingsInterestRate": "1%",
        "maxTransactionAmount": "Rs. 1,000,000.00",
        "pinLength": 4,
        "maxPinAttempts": MAX_PIN_ATTEMPTS,
        "phoneLength": 11,
        "phonePrefix": "03",
    }


# ---------------------------------------------------------------------------
# Customer Registration & Authentication
# ---------------------------------------------------------------------------
@app.post("/api/register")
async def register(req: Request) -> JSONResponse:
    ip = _get_client_ip(req)
    if not _check_rate_limit(f"register:{ip}", 20):
        return _json_error(429, "Too many registration requests. Please wait a minute.")

    body = await _read_json(req)
    raw_pin = str(body.get("pin", "")).strip()

    with _connect() as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute("SELECT pg_advisory_xact_lock(1001)")
                cur.execute("SELECT acc_no FROM accounts")
                used_acc = [str(r["acc_no"]) for r in cur.fetchall()]
                cur.execute("SELECT acc_no FROM transactions")
                used_txn = [str(r["acc_no"]) for r in cur.fetchall()]

                py = banking_engine.handle_register(
                    {
                        "name": body.get("name", ""),
                        "phone": body.get("phone", ""),
                        "type": body.get("type", ""),
                        "pin": body.get("pin", ""),
                        "confirm_pin": body.get("confirm_pin", ""),
                        "opening_deposit": body.get("opening_deposit", ""),
                        "used_acc_nos": used_acc + used_txn,
                    }
                )
                if not py.get("ok"):
                    return _json_error(
                        400,
                        str(py.get("error", "Registration failed.")),
                        {"field": py.get("field")} if py.get("field") else None,
                    )

                acc = py["account"]
                cur.execute(
                    """
                    INSERT INTO accounts (acc_no, name, phone, type, pin_hash, balance, status, failed_attempts)
                    VALUES (%s, %s, %s, %s, %s, %s, 'active', 0)
                    """,
                    (
                        acc["acc_no"],
                        acc["name"],
                        acc["phone"],
                        acc["type"],
                        _hash_secret(raw_pin),
                        acc["balance"],
                    ),
                )
                created_txn = _insert_transaction(cur, py["transaction"])

    return JSONResponse(
        status_code=201,
        content={
            "account": acc,
            "transaction": _to_py_txn(created_txn),
            "message": py.get("message", f"Account {acc['acc_no']} created successfully."),
        },
    )


@app.post("/api/customer/login")
async def customer_login(req: Request) -> JSONResponse:
    ip = _get_client_ip(req)
    if not _check_rate_limit(f"cust-login:{ip}", 30):
        return _json_error(429, "Too many login attempts. Please wait a minute and try again.")

    body = await _read_json(req)
    acc_no = str(body.get("acc_no", "")).strip()
    pin = str(body.get("pin", "")).strip()

    if not acc_no:
        return _json_error(400, "Please enter your account number.")

    pin_check = banking_engine.handle_validate_pin_format({"pin": pin})
    if not pin_check.get("ok"):
        return _json_error(400, str(pin_check.get("error", "PIN must be exactly 4 digits.")))

    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM accounts WHERE acc_no = %s LIMIT 1", (acc_no,))
            account = cur.fetchone()
            if not account or account["status"] != "active":
                return _json_error(401, "Account not found.")

            now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
            locked_until = account.get("locked_until")
            if isinstance(locked_until, datetime) and locked_until > now_utc:
                wait_sec = max(1, int((locked_until - now_utc).total_seconds() + 0.999))
                return _json_error(
                    429,
                    f"Too many wrong attempts. Please wait {wait_sec} second(s) before trying again.",
                )

            if not _verify_secret(pin, str(account["pin_hash"])):
                next_attempts = int(account["failed_attempts"]) + 1
                if next_attempts >= MAX_PIN_ATTEMPTS:
                    lock_dt = now_utc + timedelta(seconds=LOCK_DURATION_SECONDS)
                    cur.execute(
                        "UPDATE accounts SET failed_attempts = 0, locked_until = %s WHERE acc_no = %s",
                        (lock_dt, acc_no),
                    )
                    conn.commit()
                    return _json_error(
                        429,
                        f"Too many wrong attempts. Login paused for {LOCK_DURATION_SECONDS} seconds.",
                        {"attemptsLeft": 0},
                    )
                cur.execute(
                    "UPDATE accounts SET failed_attempts = %s WHERE acc_no = %s",
                    (next_attempts, acc_no),
                )
                conn.commit()
                attempts_left = MAX_PIN_ATTEMPTS - next_attempts
                return _json_error(
                    401,
                    f"Wrong PIN. Attempts left: {attempts_left}",
                    {"attemptsLeft": attempts_left},
                )

            cur.execute(
                "UPDATE accounts SET failed_attempts = 0, locked_until = NULL WHERE acc_no = %s",
                (acc_no,),
            )
        conn.commit()

        details = banking_engine.handle_account_details({"account": _to_py_account(account)})
        token = _sign_token(conn, {"role": "customer", "accNo": acc_no})

    return JSONResponse(
        status_code=200,
        content={
            "token": token,
            "account": details["account"],
            "message": f"Welcome, {account['name']}!",
        },
    )


@app.post("/api/customer/logout")
def customer_logout() -> dict[str, bool]:
    return {"ok": True}


# ---------------------------------------------------------------------------
# Customer Protected Operations
# ---------------------------------------------------------------------------
@app.get("/api/customer/me")
def customer_me(req: Request) -> JSONResponse:
    with _connect() as conn:
        acc_no = _require_customer(req, conn)
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM accounts WHERE acc_no = %s LIMIT 1", (acc_no,))
            account = cur.fetchone()
        if not account or account["status"] != "active":
            return _json_error(404, "Account is no longer active.")
        details = banking_engine.handle_account_details({"account": _to_py_account(account)})
    return JSONResponse(status_code=200, content={"account": details["account"]})


@app.post("/api/customer/deposit")
async def customer_deposit(req: Request) -> JSONResponse:
    body = await _read_json(req)
    with _connect() as conn:
        acc_no = _require_customer(req, conn)
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM accounts WHERE acc_no = %s FOR UPDATE", (acc_no,))
                account = cur.fetchone()
                if not account or account["status"] != "active":
                    return _json_error(404, "Account is no longer active.")

                py = banking_engine.handle_deposit(
                    {"account": _to_py_account(account), "amount": body.get("amount")}
                )
                if not py.get("ok"):
                    return _json_error(400, str(py.get("error", "Deposit failed.")))

                cur.execute(
                    "UPDATE accounts SET balance = %s WHERE acc_no = %s RETURNING *",
                    (py["new_balance"], acc_no),
                )
                updated = cur.fetchone()
                txn = _insert_transaction(cur, py["transaction"])

        details = banking_engine.handle_account_details({"account": _to_py_account(updated)})
    return JSONResponse(
        status_code=200,
        content={
            "account": details["account"],
            "transaction": _to_py_txn(txn),
            "message": py["message"],
        },
    )


@app.post("/api/customer/withdraw")
async def customer_withdraw(req: Request) -> JSONResponse:
    body = await _read_json(req)
    with _connect() as conn:
        acc_no = _require_customer(req, conn)
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM accounts WHERE acc_no = %s FOR UPDATE", (acc_no,))
                account = cur.fetchone()
                if not account or account["status"] != "active":
                    return _json_error(404, "Account is no longer active.")

                py = banking_engine.handle_withdraw(
                    {"account": _to_py_account(account), "amount": body.get("amount")}
                )
                if not py.get("ok"):
                    return _json_error(400, str(py.get("error", "Withdrawal failed.")))

                cur.execute(
                    "UPDATE accounts SET balance = %s WHERE acc_no = %s RETURNING *",
                    (py["new_balance"], acc_no),
                )
                updated = cur.fetchone()
                txn = _insert_transaction(cur, py["transaction"])

        details = banking_engine.handle_account_details({"account": _to_py_account(updated)})
    return JSONResponse(
        status_code=200,
        content={
            "account": details["account"],
            "transaction": _to_py_txn(txn),
            "message": py["message"],
        },
    )


@app.get("/api/customer/recipient/{target_no}")
def customer_recipient(target_no: str, req: Request) -> JSONResponse:
    target_no = target_no.strip()
    with _connect() as conn:
        sender_no = _require_customer(req, conn)
        if not target_no:
            return _json_error(400, "Enter a receiver account number.")
        if target_no == sender_no:
            return _json_error(400, "You cannot transfer money to your own account.")
        with conn.cursor() as cur:
            cur.execute(
                "SELECT acc_no, name, status FROM accounts WHERE acc_no = %s LIMIT 1",
                (target_no,),
            )
            target = cur.fetchone()
        if not target or target["status"] != "active":
            return _json_error(404, "Receiver account not found.")
    return JSONResponse(
        status_code=200,
        content={"recipient": {"acc_no": str(target["acc_no"]), "name": str(target["name"])}},
    )


@app.post("/api/customer/transfer")
async def customer_transfer(req: Request) -> JSONResponse:
    body = await _read_json(req)
    target_no = str(body.get("target_no", "")).strip()
    if body.get("confirmed") is not True:
        return _json_error(400, "Please confirm this transfer before submitting.")
    if not target_no:
        return _json_error(400, "Receiver's account number is required.")

    with _connect() as conn:
        sender_no = _require_customer(req, conn)
        if target_no == sender_no:
            return _json_error(400, "You cannot transfer money to your own account.")

        lock_order = sorted([sender_no, target_no])
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT * FROM accounts WHERE acc_no = ANY(%s) ORDER BY acc_no FOR UPDATE",
                    (lock_order,),
                )
                rows = {str(r["acc_no"]): r for r in cur.fetchall()}
                sender = rows.get(sender_no)
                target = rows.get(target_no)
                if not sender or sender["status"] != "active":
                    return _json_error(404, "Your account is no longer active.")

                py = banking_engine.handle_transfer(
                    {
                        "sender": _to_py_account(sender),
                        "target": _to_py_account(target) if target else None,
                        "target_no": target_no,
                        "amount": body.get("amount"),
                    }
                )
                if not py.get("ok"):
                    return _json_error(400, str(py.get("error", "Transfer failed.")))

                cur.execute(
                    "UPDATE accounts SET balance = %s WHERE acc_no = %s RETURNING *",
                    (py["sender_new_balance"], sender_no),
                )
                updated_sender = cur.fetchone()
                cur.execute(
                    "UPDATE accounts SET balance = %s WHERE acc_no = %s",
                    (py["target_new_balance"], target_no),
                )
                created_txns = [_to_py_txn(_insert_transaction(cur, t)) for t in py["transactions"]]

        details = banking_engine.handle_account_details(
            {"account": _to_py_account(updated_sender)}
        )
    return JSONResponse(
        status_code=200,
        content={
            "account": details["account"],
            "transactions": created_txns,
            "message": py["message"],
        },
    )


@app.get("/api/customer/history")
def customer_history(req: Request, limit: int = 0) -> JSONResponse:
    safe_limit = limit if limit > 0 else 0
    with _connect() as conn:
        acc_no = _require_customer(req, conn)
        with conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM transactions WHERE acc_no = %s ORDER BY seq_id ASC",
                (acc_no,),
            )
            txns = [_to_py_txn(r) for r in cur.fetchall()]
    py = banking_engine.handle_view_history(
        {"acc_no": acc_no, "limit": safe_limit, "transactions": txns}
    )
    return JSONResponse(
        status_code=200,
        content={"transactions": py["transactions"], "count": py["count"]},
    )


@app.post("/api/customer/change-pin")
async def customer_change_pin(req: Request) -> JSONResponse:
    body = await _read_json(req)
    current_pin = str(body.get("current_pin", "")).strip()
    new_pin = str(body.get("new_pin", "")).strip()
    confirm_pin = str(body.get("confirm_pin", "")).strip()

    with _connect() as conn:
        acc_no = _require_customer(req, conn)
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM accounts WHERE acc_no = %s LIMIT 1", (acc_no,))
            account = cur.fetchone()
            if not account or account["status"] != "active":
                return _json_error(404, "Account is no longer active.")
            if not _verify_secret(current_pin, str(account["pin_hash"])):
                return _json_error(400, "Incorrect PIN.")

            py = banking_engine.handle_validate_pin_change(
                {"new_pin": new_pin, "confirm_pin": confirm_pin}
            )
            if not py.get("ok"):
                return _json_error(400, str(py.get("error", "Invalid new PIN.")))

            cur.execute(
                "UPDATE accounts SET pin_hash = %s WHERE acc_no = %s",
                (_hash_secret(str(py["new_pin"])), acc_no),
            )
        conn.commit()
    return JSONResponse(
        status_code=200,
        content={"ok": True, "message": py.get("message", "PIN changed successfully.")},
    )


@app.post("/api/customer/close-account")
async def customer_close_account(req: Request) -> JSONResponse:
    body = await _read_json(req)
    pin = str(body.get("pin", "")).strip()
    if body.get("confirmed") is not True:
        return _json_error(400, "Please confirm permanent account closure.")

    with _connect() as conn:
        acc_no = _require_customer(req, conn)
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM accounts WHERE acc_no = %s FOR UPDATE", (acc_no,))
                account = cur.fetchone()
                if not account or account["status"] != "active":
                    return _json_error(404, "Account is already closed.")
                if not _verify_secret(pin, str(account["pin_hash"])):
                    return _json_error(400, "Incorrect PIN. Account not closed.")

                py = banking_engine.handle_close_account({"account": _to_py_account(account)})
                txn = _insert_transaction(cur, py["transaction"])
                cur.execute(
                    "UPDATE accounts SET status = 'closed', balance = 0.00, closed_at = NOW() WHERE acc_no = %s",
                    (acc_no,),
                )
    return JSONResponse(
        status_code=200,
        content={
            "ok": True,
            "payout_formatted": py["payout_formatted"],
            "transaction": _to_py_txn(txn),
            "message": py["message"],
        },
    )


# ---------------------------------------------------------------------------
# Administrator Setup, Authentication & Operations
# ---------------------------------------------------------------------------
@app.get("/api/admin/status")
def admin_status() -> JSONResponse:
    env_pw = _get_env_admin_password()
    if env_pw:
        return JSONResponse(status_code=200, content={"configured": True, "mode": "env"})
    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM admin_config WHERE id = 1 LIMIT 1")
            row = cur.fetchone()
    if row:
        return JSONResponse(status_code=200, content={"configured": True, "mode": "db"})
    return JSONResponse(status_code=200, content={"configured": False, "mode": "setup_required"})


@app.post("/api/admin/setup")
async def admin_setup(req: Request) -> JSONResponse:
    ip = _get_client_ip(req)
    if not _check_rate_limit(f"admin-setup:{ip}", 10):
        return _json_error(429, "Too many requests. Please wait a minute.")

    if _get_env_admin_password():
        return _json_error(409, "Administrator password is already configured on the server.")

    body = await _read_json(req)
    password = str(body.get("password", ""))
    confirm_password = str(body.get("confirm_password", ""))
    if len(password) < 6:
        return _json_error(400, "Choose an administrator password of at least 6 characters.")
    if password != confirm_password:
        return _json_error(400, "Passwords do not match.")

    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO admin_config (id, password_hash)
                VALUES (1, %s)
                ON CONFLICT (id) DO NOTHING
                RETURNING id
                """,
                (_hash_secret(password),),
            )
            inserted = cur.fetchone()
        conn.commit()
        if not inserted:
            return _json_error(409, "Administrator password has already been claimed.")
        token = _sign_token(conn, {"role": "admin", "adminSource": "db"})

    return JSONResponse(
        status_code=201,
        content={"token": token, "message": "Administrator password saved securely."},
    )


@app.post("/api/admin/login")
async def admin_login(req: Request) -> JSONResponse:
    ip = _get_client_ip(req)
    if not _check_rate_limit(f"admin-login:{ip}", 15):
        return _json_error(429, "Too many administrator login attempts. Please wait a minute.")

    body = await _read_json(req)
    password = str(body.get("password", ""))
    if not password:
        return _json_error(400, "Please enter the administrator password.")

    with _connect() as conn:
        env_pw = _get_env_admin_password()
        if env_pw:
            if not hmac.compare_digest(password, env_pw):
                return _json_error(401, "Incorrect password.")
            token = _sign_token(conn, {"role": "admin", "adminSource": "env"})
            return JSONResponse(
                status_code=200,
                content={"token": token, "message": "Signed in as Administrator."},
            )

        with conn.cursor() as cur:
            cur.execute("SELECT password_hash FROM admin_config WHERE id = 1 LIMIT 1")
            cfg = cur.fetchone()
        if not cfg:
            return _json_error(409, "Please set up the administrator password first.")
        if not _verify_secret(password, str(cfg["password_hash"])):
            return _json_error(401, "Incorrect password.")

        token = _sign_token(conn, {"role": "admin", "adminSource": "db"})
    return JSONResponse(
        status_code=200,
        content={"token": token, "message": "Signed in as Administrator."},
    )


@app.get("/api/admin/accounts")
def admin_accounts(req: Request, includeClosed: str = "false") -> JSONResponse:
    with_closed = includeClosed.lower() == "true"
    with _connect() as conn:
        _require_admin(req, conn)
        with conn.cursor() as cur:
            if with_closed:
                cur.execute("SELECT * FROM accounts ORDER BY acc_no ASC")
            else:
                cur.execute("SELECT * FROM accounts WHERE status = 'active' ORDER BY acc_no ASC")
            rows = [_to_py_account(r) for r in cur.fetchall()]
    py = banking_engine.handle_view_all_accounts({"accounts": rows})
    return JSONResponse(status_code=200, content={"accounts": py["accounts"]})


@app.get("/api/admin/search")
def admin_search(req: Request, q: str = "") -> JSONResponse:
    with _connect() as conn:
        _require_admin(req, conn)
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM accounts ORDER BY acc_no ASC")
            rows = [_to_py_account(r) for r in cur.fetchall()]
    py = banking_engine.handle_search_accounts({"query": q, "accounts": rows})
    if not py.get("ok"):
        return _json_error(400, str(py.get("error", "Enter a search term.")))
    return JSONResponse(
        status_code=200,
        content={"accounts": py["accounts"], "count": py["count"]},
    )


@app.get("/api/admin/accounts/{acc_no}/history")
def admin_account_history(acc_no: str, req: Request) -> JSONResponse:
    acc_no = acc_no.strip()
    with _connect() as conn:
        _require_admin(req, conn)
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM accounts WHERE acc_no = %s LIMIT 1", (acc_no,))
            account = cur.fetchone()
            if not account:
                return _json_error(404, "Account not found.")
            cur.execute(
                "SELECT * FROM transactions WHERE acc_no = %s ORDER BY seq_id ASC",
                (acc_no,),
            )
            txns = [_to_py_txn(r) for r in cur.fetchall()]
    details = banking_engine.handle_account_details({"account": _to_py_account(account)})
    py = banking_engine.handle_view_history(
        {"acc_no": acc_no, "limit": 0, "transactions": txns}
    )
    return JSONResponse(
        status_code=200,
        content={"account": details["account"], "transactions": py["transactions"]},
    )


@app.get("/api/admin/summary")
def admin_summary(req: Request) -> JSONResponse:
    with _connect() as conn:
        _require_admin(req, conn)
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM accounts")
            rows = [_to_py_account(r) for r in cur.fetchall()]
            cur.execute("SELECT COUNT(*)::int AS cnt FROM transactions")
            total_txns = int(cur.fetchone()["cnt"])
    py = banking_engine.handle_bank_summary(
        {"accounts": rows, "total_transactions": total_txns}
    )
    return JSONResponse(status_code=200, content={"summary": py["summary"]})


@app.post("/api/admin/apply-interest")
def admin_apply_interest(req: Request) -> JSONResponse:
    with _connect() as conn:
        _require_admin(req, conn)
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT * FROM accounts WHERE status = 'active' ORDER BY acc_no FOR UPDATE"
                )
                rows = [_to_py_account(r) for r in cur.fetchall()]
                py = banking_engine.handle_apply_interest({"accounts": rows})
                for upd in py["updates"]:
                    cur.execute(
                        "UPDATE accounts SET balance = %s WHERE acc_no = %s",
                        (upd["new_balance"], upd["acc_no"]),
                    )
                    _insert_transaction(cur, upd["transaction"])
    return JSONResponse(
        status_code=200,
        content={
            "ok": True,
            "count": py["count"],
            "rate_percent": py["rate_percent"],
            "total_interest_formatted": py["total_interest_formatted"],
            "updates": [
                {
                    "acc_no": u["acc_no"],
                    "name": u["name"],
                    "interest_formatted": u["interest_formatted"],
                    "new_balance_formatted": u["new_balance_formatted"],
                }
                for u in py["updates"]
            ],
            "message": py["message"],
        },
    )
