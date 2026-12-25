"""
Web-compatible Python 3.11 banking business logic engine.

Adapted directly from the original University of Engineering and Technology
Banking Management System (python/original_cli.py). Preserves all constants,
validation rules, transaction types, notes, and calculations without using
input(), print(), global mutable lists, or text-file storage.

Protocol: reads one JSON request from stdin, writes one JSON response to stdout.
"""

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import json
import sys

# Original project constants
MIN_BALANCE = {
    "Savings": Decimal("500.00"),
    "Current": Decimal("0.00"),
}
INTEREST_RATE = Decimal("0.01")  # 1%
MAX_AMOUNT = Decimal("1000000.00")  # Rs. 1,000,000.00
FIRST_ACCOUNT_BASE = 1000  # First generated account is 1001
MAX_PIN_ATTEMPTS = 3


def to_decimal(value):
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return None
    if not dec.is_finite():
        return None
    return dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def money(value):
    """Format a number as money, e.g. Rs. 1,500.00."""
    dec = to_decimal(value)
    if dec is None:
        dec = Decimal("0.00")
    return "Rs. {:,.2f}".format(dec)


def validate_name(raw):
    """Name must contain only letters and spaces (original get_name rule)."""
    if not isinstance(raw, str):
        return None, "Name cannot be empty."
    name = " ".join(raw.strip().split())
    if name == "":
        return None, "Name cannot be empty."
    for ch in name:
        if not (ch.isalpha() or ch == " "):
            return None, "Name can contain only letters and spaces."
    return name.title(), None


def validate_phone(raw):
    """Phone must be 11 digits and start with 03 (original get_phone rule)."""
    if not isinstance(raw, str):
        return None, "Invalid phone. Use 11 digits starting with 03 (e.g. 03001234567)."
    phone = raw.strip()
    if phone.isdigit() and len(phone) == 11 and phone.startswith("03"):
        return phone, None
    return None, "Invalid phone. Use 11 digits starting with 03 (e.g. 03001234567)."


def validate_pin(raw, label="PIN"):
    """PIN must be exactly 4 digits (original get_pin rule)."""
    if not isinstance(raw, str):
        return None, f"{label} must be exactly 4 digits."
    pin = raw.strip()
    if pin.isdigit() and len(pin) == 4:
        return pin, None
    return None, f"{label} must be exactly 4 digits."


def validate_amount(raw):
    """Amount must be > 0 and <= MAX_AMOUNT (original get_amount rule)."""
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return None, "Invalid amount. Enter numbers only, e.g. 1500 or 1500.50"
    dec = to_decimal(raw)
    if dec is None:
        return None, "Invalid amount. Enter numbers only, e.g. 1500 or 1500.50"
    if dec <= Decimal("0.00"):
        return None, "Amount must be greater than zero."
    if dec > MAX_AMOUNT:
        return None, "Amount is too large. Maximum per transaction is " + money(MAX_AMOUNT)
    return dec, None


def validate_account_type(raw):
    """Account type must be Savings or Current (original choose_account_type rule)."""
    if raw in ("Savings", "Current"):
        return raw, None
    return None, "Invalid account type. Choose Savings or Current."


def generate_account_number(used_acc_nos):
    """Next number = highest number ever used + 1 (starts at 1001)."""
    highest = FIRST_ACCOUNT_BASE
    for acc_no in used_acc_nos:
        try:
            num = int(str(acc_no).strip())
        except ValueError:
            continue
        if num > highest:
            highest = num
    return str(highest + 1)


def format_account(acc):
    balance = to_decimal(acc["balance"])
    acc_type = acc["type"]
    minimum = MIN_BALANCE.get(acc_type, Decimal("0.00"))
    available = max(balance - minimum, Decimal("0.00")).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    return {
        "acc_no": str(acc["acc_no"]),
        "name": acc["name"],
        "phone": acc["phone"],
        "type": acc_type,
        "balance": str(balance),
        "balance_formatted": money(balance),
        "minimum_balance": str(minimum),
        "minimum_balance_formatted": money(minimum),
        "available_to_withdraw": str(available),
        "available_formatted": money(available),
        "status": acc.get("status", "active"),
    }


def format_transaction(txn):
    amount = to_decimal(txn["amount"])
    balance_after = to_decimal(txn["balance_after"])
    return {
        "txn_id": txn["txn_id"],
        "acc_no": str(txn["acc_no"]),
        "type": txn["type"],
        "amount": str(amount),
        "amount_formatted": money(amount),
        "balance_after": str(balance_after),
        "balance_after_formatted": money(balance_after),
        "note": txn["note"],
        "created_at": txn.get("created_at"),
    }


def handle_register(payload):
    name, err = validate_name(payload.get("name", ""))
    if err:
        return {"ok": False, "error": err, "field": "name"}

    phone, err = validate_phone(payload.get("phone", ""))
    if err:
        return {"ok": False, "error": err, "field": "phone"}

    acc_type, err = validate_account_type(payload.get("type", ""))
    if err:
        return {"ok": False, "error": err, "field": "type"}

    pin, err = validate_pin(payload.get("pin", ""), "PIN")
    if err:
        return {"ok": False, "error": err, "field": "pin"}

    confirm_pin, err = validate_pin(payload.get("confirm_pin", ""), "Confirm PIN")
    if err:
        return {"ok": False, "error": err, "field": "confirm_pin"}

    if pin != confirm_pin:
        return {"ok": False, "error": "PINs do not match. Try again.", "field": "confirm_pin"}

    amount, err = validate_amount(payload.get("opening_deposit"))
    if err:
        return {"ok": False, "error": err, "field": "opening_deposit"}

    minimum = MIN_BALANCE[acc_type]
    if amount < minimum:
        return {
            "ok": False,
            "error": (
                f"Deposit is below the minimum balance for a {acc_type} account "
                f"({money(minimum)})."
            ),
            "field": "opening_deposit",
        }

    used_acc_nos = payload.get("used_acc_nos", [])
    acc_no = generate_account_number(used_acc_nos)

    return {
        "ok": True,
        "account": {
            "acc_no": acc_no,
            "name": name,
            "phone": phone,
            "type": acc_type,
            "balance": str(amount),
            "balance_formatted": money(amount),
            "status": "active",
        },
        "transaction": {
            "acc_no": acc_no,
            "type": "Opening",
            "amount": str(amount),
            "balance_after": str(amount),
            "note": "Account opened",
        },
        "message": f"Account {acc_no} created successfully for {name}.",
    }


def handle_validate_pin_change(payload):
    new_pin, err = validate_pin(payload.get("new_pin", ""), "New PIN")
    if err:
        return {"ok": False, "error": err, "field": "new_pin"}
    confirm_pin, err = validate_pin(payload.get("confirm_pin", ""), "Confirm PIN")
    if err:
        return {"ok": False, "error": err, "field": "confirm_pin"}
    if new_pin != confirm_pin:
        return {"ok": False, "error": "PINs do not match. PIN not changed.", "field": "confirm_pin"}
    return {"ok": True, "new_pin": new_pin, "message": "PIN changed successfully."}


def handle_deposit(payload):
    account = payload["account"]
    amount, err = validate_amount(payload.get("amount"))
    if err:
        return {"ok": False, "error": err, "field": "amount"}

    current_balance = to_decimal(account["balance"])
    new_balance = (current_balance + amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    return {
        "ok": True,
        "new_balance": str(new_balance),
        "new_balance_formatted": money(new_balance),
        "transaction": {
            "acc_no": str(account["acc_no"]),
            "type": "Deposit",
            "amount": str(amount),
            "balance_after": str(new_balance),
            "note": "Cash deposit",
        },
        "message": "Deposit successful. New balance: " + money(new_balance),
    }


def handle_withdraw(payload):
    account = payload["account"]
    acc_type = account["type"]
    minimum = MIN_BALANCE[acc_type]
    current_balance = to_decimal(account["balance"])
    available = (current_balance - minimum).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    amount, err = validate_amount(payload.get("amount"))
    if err:
        return {"ok": False, "error": err, "field": "amount"}

    if amount > available:
        detail = (
            f" (A {acc_type} account must keep at least {money(minimum)})"
            if minimum > Decimal("0.00")
            else ""
        )
        return {
            "ok": False,
            "error": f"Transaction rejected: insufficient balance.{detail}",
            "field": "amount",
        }

    new_balance = (current_balance - amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    return {
        "ok": True,
        "new_balance": str(new_balance),
        "new_balance_formatted": money(new_balance),
        "transaction": {
            "acc_no": str(account["acc_no"]),
            "type": "Withdrawal",
            "amount": str(amount),
            "balance_after": str(new_balance),
            "note": "Cash withdrawal",
        },
        "message": "Withdrawal successful. New balance: " + money(new_balance),
    }


def handle_transfer(payload):
    sender = payload["sender"]
    target = payload.get("target")
    target_no = str(payload.get("target_no", "")).strip()

    if target_no == "":
        return {"ok": False, "error": "Receiver's account number is required.", "field": "target_no"}
    if target_no == str(sender["acc_no"]):
        return {
            "ok": False,
            "error": "You cannot transfer money to your own account.",
            "field": "target_no",
        }
    if target is None or target.get("status", "active") != "active":
        return {"ok": False, "error": "Receiver account not found.", "field": "target_no"}

    sender_type = sender["type"]
    minimum = MIN_BALANCE[sender_type]
    sender_balance = to_decimal(sender["balance"])
    target_balance = to_decimal(target["balance"])
    available = (sender_balance - minimum).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    amount, err = validate_amount(payload.get("amount"))
    if err:
        return {"ok": False, "error": err, "field": "amount"}

    if amount > available:
        detail = (
            f" (A {sender_type} account must keep at least {money(minimum)})"
            if minimum > Decimal("0.00")
            else ""
        )
        return {
            "ok": False,
            "error": f"Transaction rejected: insufficient balance.{detail}",
            "field": "amount",
        }

    new_sender_balance = (sender_balance - amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    new_target_balance = (target_balance + amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    return {
        "ok": True,
        "sender_new_balance": str(new_sender_balance),
        "sender_new_balance_formatted": money(new_sender_balance),
        "target_new_balance": str(new_target_balance),
        "transactions": [
            {
                "acc_no": str(sender["acc_no"]),
                "type": "Transfer Out",
                "amount": str(amount),
                "balance_after": str(new_sender_balance),
                "note": "To " + str(target["acc_no"]),
            },
            {
                "acc_no": str(target["acc_no"]),
                "type": "Transfer In",
                "amount": str(amount),
                "balance_after": str(new_target_balance),
                "note": "From " + str(sender["acc_no"]),
            },
        ],
        "message": (
            f"Transfer of {money(amount)} to {target['name']} ({target['acc_no']}) successful. "
            f"Your new balance: {money(new_sender_balance)}"
        ),
    }


def handle_close_account(payload):
    account = payload["account"]
    payout = to_decimal(account["balance"])
    return {
        "ok": True,
        "payout": str(payout),
        "payout_formatted": money(payout),
        "transaction": {
            "acc_no": str(account["acc_no"]),
            "type": "Closed",
            "amount": str(payout),
            "balance_after": "0.00",
            "note": "Account closed",
        },
        "message": f"Account closed. Please collect {money(payout)} in cash.",
    }


def handle_view_history(payload):
    acc_no = str(payload.get("acc_no", ""))
    limit = int(payload.get("limit", 0) or 0)
    raw_txns = payload.get("transactions", [])
    matching = [txn for txn in raw_txns if str(txn.get("acc_no", "")) == acc_no]
    if limit > 0:
        matching = matching[-limit:]
    formatted = [format_transaction(txn) for txn in matching]
    return {
        "ok": True,
        "transactions": formatted,
        "count": len(formatted),
    }


def handle_account_details(payload):
    return {
        "ok": True,
        "account": format_account(payload["account"]),
    }


def handle_view_all_accounts(payload):
    raw_accounts = payload.get("accounts", [])
    return {
        "ok": True,
        "accounts": [format_account(acc) for acc in raw_accounts],
    }


def handle_search_accounts(payload):
    word = str(payload.get("query", "")).strip().lower()
    if word == "":
        return {"ok": False, "error": "Enter an account number or name to search."}
    raw_accounts = payload.get("accounts", [])
    found = [
        format_account(acc)
        for acc in raw_accounts
        if word == str(acc["acc_no"]).lower() or word in str(acc["name"]).lower()
    ]
    return {
        "ok": True,
        "accounts": found,
        "count": len(found),
    }


def handle_apply_interest(payload):
    raw_accounts = payload.get("accounts", [])
    updates = []
    total_interest = Decimal("0.00")

    for acc in raw_accounts:
        if acc.get("status", "active") == "active" and acc["type"] == "Savings":
            balance = to_decimal(acc["balance"])
            interest = (balance * INTEREST_RATE).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            new_balance = (balance + interest).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            total_interest += interest
            updates.append(
                {
                    "acc_no": str(acc["acc_no"]),
                    "name": acc["name"],
                    "interest": str(interest),
                    "interest_formatted": money(interest),
                    "new_balance": str(new_balance),
                    "new_balance_formatted": money(new_balance),
                    "transaction": {
                        "acc_no": str(acc["acc_no"]),
                        "type": "Interest",
                        "amount": str(interest),
                        "balance_after": str(new_balance),
                        "note": "Monthly interest",
                    },
                }
            )

    return {
        "ok": True,
        "rate_percent": str((INTEREST_RATE * Decimal("100")).quantize(Decimal("0.01"))),
        "count": len(updates),
        "total_interest": str(total_interest),
        "total_interest_formatted": money(total_interest),
        "updates": updates,
        "message": f"Interest added to {len(updates)} Savings account(s).",
    }


def handle_bank_summary(payload):
    raw_accounts = payload.get("accounts", [])
    total_transactions = int(payload.get("total_transactions", 0))
    total_balance = Decimal("0.00")
    savings_count = 0
    current_count = 0

    for acc in raw_accounts:
        if acc.get("status", "active") != "active":
            continue
        bal = to_decimal(acc["balance"])
        if bal is not None:
            total_balance += bal
        if acc["type"] == "Savings":
            savings_count += 1
        elif acc["type"] == "Current":
            current_count += 1

    total_accounts = savings_count + current_count
    return {
        "ok": True,
        "summary": {
            "total_accounts": total_accounts,
            "savings_count": savings_count,
            "current_count": current_count,
            "total_deposits": str(total_balance),
            "total_deposits_formatted": money(total_balance),
            "total_transactions": total_transactions,
            "interest_rate_label": "1%",
            "max_amount_formatted": money(MAX_AMOUNT),
            "savings_min_formatted": money(MIN_BALANCE["Savings"]),
            "current_min_formatted": money(MIN_BALANCE["Current"]),
        },
    }


def handle_validate_pin_format(payload):
    pin, err = validate_pin(payload.get("pin", ""), "PIN")
    if err:
        return {"ok": False, "error": err}
    return {"ok": True, "pin": pin}


ACTIONS = {
    "register": handle_register,
    "validate_pin_change": handle_validate_pin_change,
    "validate_pin_format": handle_validate_pin_format,
    "deposit": handle_deposit,
    "withdraw": handle_withdraw,
    "transfer": handle_transfer,
    "close_account": handle_close_account,
    "view_history": handle_view_history,
    "account_details": handle_account_details,
    "view_all_accounts": handle_view_all_accounts,
    "search_accounts": handle_search_accounts,
    "apply_interest": handle_apply_interest,
    "bank_summary": handle_bank_summary,
}


def main():
    try:
        raw_input = sys.stdin.read()
        request = json.loads(raw_input) if raw_input.strip() else {}
    except json.JSONDecodeError:
        sys.stdout.write(json.dumps({"ok": False, "error": "Invalid JSON payload."}))
        return

    action = request.get("action")
    handler = ACTIONS.get(action)
    if handler is None:
        sys.stdout.write(json.dumps({"ok": False, "error": "Unknown banking action."}))
        return

    try:
        result = handler(request.get("payload", {}))
    except Exception:
        result = {"ok": False, "error": "Unable to process banking operation."}

    sys.stdout.write(json.dumps(result))


if __name__ == "__main__":
    main()
