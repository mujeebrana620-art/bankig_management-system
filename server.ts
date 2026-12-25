import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { accounts, adminConfig, transactions } from './src/db/schema.ts';
import { getOrCreateUser } from './src/db/users.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { runPythonEngine } from './src/lib/python-bridge.ts';
import {
  checkRateLimit,
  hashSecret,
  signSessionToken,
  timingSafeStringEqual,
  verifySecret,
  verifySessionToken,
} from './src/lib/security.ts';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

const PORT = Number(process.env['PORT'] || 3000);
const MAX_PIN_ATTEMPTS = 3;
const LOCK_DURATION_SECONDS = 60;

interface BankRequest extends Request {
  customerAccNo?: string;
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

function requireCustomerSession(req: BankRequest, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Please log in to continue.' });
    return;
  }
  const session = verifySessionToken(token);
  if (!session || session.role !== 'customer' || !session.accNo) {
    res.status(401).json({ error: 'Your customer session has expired. Please log in again.' });
    return;
  }
  req.customerAccNo = session.accNo;
  next();
}

function requireAdminSession(req: Request, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Administrator login required.' });
    return;
  }
  const session = verifySessionToken(token);
  if (!session || session.role !== 'admin') {
    res.status(401).json({ error: 'Administrator session expired. Please log in again.' });
    return;
  }
  next();
}

function toPythonAccountRow(row: typeof accounts.$inferSelect) {
  return {
    acc_no: row.accNo,
    name: row.name,
    phone: row.phone,
    type: row.type,
    balance: row.balance,
    status: row.status,
  };
}

function toPythonTxnRow(row: typeof transactions.$inferSelect) {
  return {
    txn_id: row.txnId,
    acc_no: row.accNo,
    type: row.type,
    amount: row.amount,
    balance_after: row.balanceAfter,
    note: row.note,
    created_at: row.createdAt ? row.createdAt.toISOString() : null,
  };
}

async function insertTransactionTx(
  tx: DbTransaction,
  input: { acc_no: string; type: string; amount: string; balance_after: string; note: string },
) {
  const tempId = `TMP-${crypto.randomUUID()}`;
  const inserted = await tx
    .insert(transactions)
    .values({
      txnId: tempId,
      accNo: input.acc_no,
      type: input.type,
      amount: input.amount,
      balanceAfter: input.balance_after,
      note: input.note,
    })
    .returning();

  const created = inserted[0];
  if (!created) {
    throw new Error('Failed to record transaction.');
  }

  const txnId = `T${String(created.seqId).padStart(4, '0')}`;
  const updated = await tx
    .update(transactions)
    .set({ txnId })
    .where(eq(transactions.seqId, created.seqId))
    .returning();

  return updated[0] ?? { ...created, txnId };
}

function getEnvAdminPassword(): string {
  const val = process.env['ADMIN_PASSWORD'];
  return typeof val === 'string' ? val.trim() : '';
}

function sanitizeDbError(res: Response, err: unknown, fallbackMessage: string): void {
  console.error('API/DB error:', err);
  res.status(500).json({ error: fallbackMessage });
}

// ---------------------------------------------------------------------------
// Public Project Rules
// ---------------------------------------------------------------------------
app.get('/api/rules', (_req, res) => {
  res.json({
    firstAccountNumber: '1001',
    savingsMinBalance: 'Rs. 500.00',
    currentMinBalance: 'Rs. 0.00',
    savingsInterestRate: '1%',
    maxTransactionAmount: 'Rs. 1,000,000.00',
    pinLength: 4,
    maxPinAttempts: MAX_PIN_ATTEMPTS,
    phoneLength: 11,
    phonePrefix: '03',
  });
});

// ---------------------------------------------------------------------------
// Firebase Auth Session Sync (optional Google Sign-In)
// ---------------------------------------------------------------------------
app.post('/api/auth/session', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const user = await getOrCreateUser(uid, email);
    res.json({ user: { uid: user.uid, email: user.email } });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not verify your Google account session.');
  }
});

// ---------------------------------------------------------------------------
// Customer Registration & Authentication
// ---------------------------------------------------------------------------
app.post('/api/register', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`register:${ip}`, 20, 60_000)) {
    res.status(429).json({ error: 'Too many registration requests. Please wait a minute.' });
    return;
  }

  try {
    const body = req.body as Record<string, unknown>;
    const rawPin = typeof body['pin'] === 'string' ? body['pin'].trim() : '';
    const result = await db.transaction(async (tx) => {
      // Serialize account number generation safely across concurrent requests
      await tx.execute(sql`SELECT pg_advisory_xact_lock(1001)`);

      const existingAccs = await tx.select({ accNo: accounts.accNo }).from(accounts);
      const existingTxns = await tx.select({ accNo: transactions.accNo }).from(transactions);
      const usedAccNos = [
        ...existingAccs.map((a) => a.accNo),
        ...existingTxns.map((t) => t.accNo),
      ];

      const py = await runPythonEngine<{
        account: {
          acc_no: string;
          name: string;
          phone: string;
          type: string;
          balance: string;
          balance_formatted: string;
          status: string;
        };
        transaction: {
          acc_no: string;
          type: string;
          amount: string;
          balance_after: string;
          note: string;
        };
      }>('register', {
        name: body['name'] ?? '',
        phone: body['phone'] ?? '',
        type: body['type'] ?? '',
        pin: body['pin'] ?? '',
        confirm_pin: body['confirm_pin'] ?? '',
        opening_deposit: body['opening_deposit'] ?? '',
        used_acc_nos: usedAccNos,
      });

      if (!py.ok) {
        return { ok: false as const, error: py.error ?? 'Registration failed.', field: py.field };
      }

      const pinHash = hashSecret(rawPin);
      await tx.insert(accounts).values({
        accNo: py.account.acc_no,
        name: py.account.name,
        phone: py.account.phone,
        type: py.account.type,
        pinHash,
        balance: py.account.balance,
        status: 'active',
        failedAttempts: 0,
      });

      const createdTxn = await insertTransactionTx(tx, py.transaction);
      return {
        ok: true as const,
        account: py.account,
        transaction: toPythonTxnRow(createdTxn),
        message: py.message ?? `Account ${py.account.acc_no} created successfully.`,
      };
    });

    if (!result.ok) {
      res.status(400).json({ error: result.error, field: result.field });
      return;
    }

    res.status(201).json({
      account: result.account,
      transaction: result.transaction,
      message: result.message,
    });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not complete account registration. Please try again.');
  }
});

app.post('/api/customer/login', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`cust-login:${ip}`, 30, 60_000)) {
    res.status(429).json({ error: 'Too many login attempts. Please wait a minute and try again.' });
    return;
  }

  try {
    const body = req.body as Record<string, unknown>;
    const accNo = typeof body['acc_no'] === 'string' ? body['acc_no'].trim() : '';
    const pin = typeof body['pin'] === 'string' ? body['pin'].trim() : '';

    if (!accNo) {
      res.status(400).json({ error: 'Please enter your account number.' });
      return;
    }

    const pinCheck = await runPythonEngine('validate_pin_format', { pin });
    if (!pinCheck.ok) {
      res.status(400).json({ error: pinCheck.error ?? 'PIN must be exactly 4 digits.' });
      return;
    }

    const rows = await db.select().from(accounts).where(eq(accounts.accNo, accNo)).limit(1);
    const account = rows[0];
    if (!account || account.status !== 'active') {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }

    const now = new Date();
    if (account.lockedUntil && account.lockedUntil > now) {
      const waitSec = Math.max(1, Math.ceil((account.lockedUntil.getTime() - now.getTime()) / 1000));
      res.status(429).json({
        error: `Too many wrong attempts. Please wait ${waitSec} second(s) before trying again.`,
      });
      return;
    }

    if (!verifySecret(pin, account.pinHash)) {
      const nextAttempts = account.failedAttempts + 1;
      if (nextAttempts >= MAX_PIN_ATTEMPTS) {
        const lockedUntil = new Date(Date.now() + LOCK_DURATION_SECONDS * 1000);
        await db
          .update(accounts)
          .set({ failedAttempts: 0, lockedUntil })
          .where(eq(accounts.accNo, account.accNo));
        res.status(429).json({
          error: `Too many wrong attempts. Login paused for ${LOCK_DURATION_SECONDS} seconds.`,
          attemptsLeft: 0,
        });
        return;
      }

      await db
        .update(accounts)
        .set({ failedAttempts: nextAttempts })
        .where(eq(accounts.accNo, account.accNo));
      const attemptsLeft = MAX_PIN_ATTEMPTS - nextAttempts;
      res.status(401).json({
        error: `Wrong PIN. Attempts left: ${attemptsLeft}`,
        attemptsLeft,
      });
      return;
    }

    await db
      .update(accounts)
      .set({ failedAttempts: 0, lockedUntil: null })
      .where(eq(accounts.accNo, account.accNo));

    const pyDetails = await runPythonEngine<{ account: Record<string, unknown> }>('account_details', {
      account: toPythonAccountRow(account),
    });

    const token = signSessionToken({ role: 'customer', accNo: account.accNo });
    res.json({
      token,
      account: pyDetails.account,
      message: `Welcome, ${account.name}!`,
    });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not sign in right now. Please try again.');
  }
});

app.post('/api/customer/logout', (_req, res) => {
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Customer Protected Operations
// ---------------------------------------------------------------------------
app.get('/api/customer/me', requireCustomerSession, async (req: BankRequest, res) => {
  try {
    const accNo = req.customerAccNo!;
    const rows = await db.select().from(accounts).where(eq(accounts.accNo, accNo)).limit(1);
    const account = rows[0];
    if (!account || account.status !== 'active') {
      res.status(404).json({ error: 'Account is no longer active.' });
      return;
    }
    const py = await runPythonEngine<{ account: Record<string, unknown> }>('account_details', {
      account: toPythonAccountRow(account),
    });
    res.json({ account: py.account });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not load account details.');
  }
});

app.post('/api/customer/deposit', requireCustomerSession, async (req: BankRequest, res) => {
  try {
    const accNo = req.customerAccNo!;
    const amount = (req.body as Record<string, unknown>)?.['amount'];

    const outcome = await db.transaction(async (tx) => {
      const locked = await tx
        .select()
        .from(accounts)
        .where(eq(accounts.accNo, accNo))
        .for('update');
      const account = locked[0];
      if (!account || account.status !== 'active') {
        return { status: 404, error: 'Account is no longer active.' };
      }

      const py = await runPythonEngine<{
        new_balance: string;
        transaction: { acc_no: string; type: string; amount: string; balance_after: string; note: string };
      }>('deposit', {
        account: toPythonAccountRow(account),
        amount,
      });

      if (!py.ok) {
        return { status: 400, error: py.error ?? 'Deposit failed.' };
      }

      const updatedRows = await tx
        .update(accounts)
        .set({ balance: py.new_balance })
        .where(eq(accounts.accNo, accNo))
        .returning();

      const txn = await insertTransactionTx(tx, py.transaction);
      const details = await runPythonEngine<{ account: Record<string, unknown> }>('account_details', {
        account: toPythonAccountRow(updatedRows[0]!),
      });

      return {
        status: 200,
        account: details.account,
        transaction: toPythonTxnRow(txn),
        message: py.message,
      };
    });

    if (outcome.status !== 200) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }

    res.json({
      account: outcome.account,
      transaction: outcome.transaction,
      message: outcome.message,
    });
  } catch (err) {
    sanitizeDbError(res, err, 'Deposit could not be completed. Please try again.');
  }
});

app.post('/api/customer/withdraw', requireCustomerSession, async (req: BankRequest, res) => {
  try {
    const accNo = req.customerAccNo!;
    const amount = (req.body as Record<string, unknown>)?.['amount'];

    const outcome = await db.transaction(async (tx) => {
      const locked = await tx
        .select()
        .from(accounts)
        .where(eq(accounts.accNo, accNo))
        .for('update');
      const account = locked[0];
      if (!account || account.status !== 'active') {
        return { status: 404, error: 'Account is no longer active.' };
      }

      const py = await runPythonEngine<{
        new_balance: string;
        transaction: { acc_no: string; type: string; amount: string; balance_after: string; note: string };
      }>('withdraw', {
        account: toPythonAccountRow(account),
        amount,
      });

      if (!py.ok) {
        return { status: 400, error: py.error ?? 'Withdrawal failed.' };
      }

      const updatedRows = await tx
        .update(accounts)
        .set({ balance: py.new_balance })
        .where(eq(accounts.accNo, accNo))
        .returning();

      const txn = await insertTransactionTx(tx, py.transaction);
      const details = await runPythonEngine<{ account: Record<string, unknown> }>('account_details', {
        account: toPythonAccountRow(updatedRows[0]!),
      });

      return {
        status: 200,
        account: details.account,
        transaction: toPythonTxnRow(txn),
        message: py.message,
      };
    });

    if (outcome.status !== 200) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }

    res.json({
      account: outcome.account,
      transaction: outcome.transaction,
      message: outcome.message,
    });
  } catch (err) {
    sanitizeDbError(res, err, 'Withdrawal could not be completed. Please try again.');
  }
});

app.get('/api/customer/recipient/:accNo', requireCustomerSession, async (req: BankRequest, res) => {
  try {
    const senderAccNo = req.customerAccNo!;
    const targetNo = String(req.params['accNo'] ?? '').trim();
    if (!targetNo) {
      res.status(400).json({ error: 'Enter a receiver account number.' });
      return;
    }
    if (targetNo === senderAccNo) {
      res.status(400).json({ error: 'You cannot transfer money to your own account.' });
      return;
    }
    const rows = await db
      .select({ accNo: accounts.accNo, name: accounts.name, status: accounts.status })
      .from(accounts)
      .where(eq(accounts.accNo, targetNo))
      .limit(1);
    const target = rows[0];
    if (!target || target.status !== 'active') {
      res.status(404).json({ error: 'Receiver account not found.' });
      return;
    }
    res.json({ recipient: { acc_no: target.accNo, name: target.name } });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not verify receiver account.');
  }
});

app.post('/api/customer/transfer', requireCustomerSession, async (req: BankRequest, res) => {
  try {
    const senderAccNo = req.customerAccNo!;
    const body = req.body as Record<string, unknown>;
    const targetNo = typeof body['target_no'] === 'string' ? body['target_no'].trim() : '';
    const amount = body['amount'];
    const confirmed = body['confirmed'] === true;

    if (!confirmed) {
      res.status(400).json({ error: 'Please confirm this transfer before submitting.' });
      return;
    }
    if (!targetNo) {
      res.status(400).json({ error: "Receiver's account number is required." });
      return;
    }
    if (targetNo === senderAccNo) {
      res.status(400).json({ error: 'You cannot transfer money to your own account.' });
      return;
    }

    const outcome = await db.transaction(async (tx) => {
      // Lock rows in sorted account-number order to prevent deadlocks
      const lockOrder = [senderAccNo, targetNo].sort();
      const lockedRows = await tx
        .select()
        .from(accounts)
        .where(inArray(accounts.accNo, lockOrder))
        .for('update');

      const sender = lockedRows.find((r) => r.accNo === senderAccNo);
      const target = lockedRows.find((r) => r.accNo === targetNo);

      if (!sender || sender.status !== 'active') {
        return { status: 404, error: 'Your account is no longer active.' };
      }

      const py = await runPythonEngine<{
        sender_new_balance: string;
        target_new_balance: string;
        transactions: Array<{ acc_no: string; type: string; amount: string; balance_after: string; note: string }>;
      }>('transfer', {
        sender: toPythonAccountRow(sender),
        target: target ? toPythonAccountRow(target) : null,
        target_no: targetNo,
        amount,
      });

      if (!py.ok) {
        return { status: 400, error: py.error ?? 'Transfer failed.' };
      }

      const updatedSenderRows = await tx
        .update(accounts)
        .set({ balance: py.sender_new_balance })
        .where(eq(accounts.accNo, senderAccNo))
        .returning();

      await tx
        .update(accounts)
        .set({ balance: py.target_new_balance })
        .where(eq(accounts.accNo, targetNo));

      const createdTxns = [];
      for (const txnData of py.transactions) {
        const created = await insertTransactionTx(tx, txnData);
        createdTxns.push(toPythonTxnRow(created));
      }

      const details = await runPythonEngine<{ account: Record<string, unknown> }>('account_details', {
        account: toPythonAccountRow(updatedSenderRows[0]!),
      });

      return {
        status: 200,
        account: details.account,
        transactions: createdTxns,
        message: py.message,
      };
    });

    if (outcome.status !== 200) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }

    res.json({
      account: outcome.account,
      transactions: outcome.transactions,
      message: outcome.message,
    });
  } catch (err) {
    sanitizeDbError(res, err, 'Transfer could not be completed. No balances were changed.');
  }
});

app.get('/api/customer/history', requireCustomerSession, async (req: BankRequest, res) => {
  try {
    const accNo = req.customerAccNo!;
    const rawLimit = Number(req.query['limit'] ?? 0);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 0;

    const rows = await db
      .select()
      .from(transactions)
      .where(eq(transactions.accNo, accNo))
      .orderBy(asc(transactions.seqId));

    const py = await runPythonEngine<{ transactions: Array<Record<string, unknown>>; count: number }>('view_history', {
      acc_no: accNo,
      limit,
      transactions: rows.map(toPythonTxnRow),
    });

    res.json({ transactions: py.transactions ?? [], count: py.count ?? 0 });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not load transaction history.');
  }
});

app.post('/api/customer/change-pin', requireCustomerSession, async (req: BankRequest, res) => {
  try {
    const accNo = req.customerAccNo!;
    const body = req.body as Record<string, unknown>;
    const currentPin = typeof body['current_pin'] === 'string' ? body['current_pin'].trim() : '';
    const newPin = typeof body['new_pin'] === 'string' ? body['new_pin'].trim() : '';
    const confirmPin = typeof body['confirm_pin'] === 'string' ? body['confirm_pin'].trim() : '';

    const rows = await db.select().from(accounts).where(eq(accounts.accNo, accNo)).limit(1);
    const account = rows[0];
    if (!account || account.status !== 'active') {
      res.status(404).json({ error: 'Account is no longer active.' });
      return;
    }

    if (!verifySecret(currentPin, account.pinHash)) {
      res.status(400).json({ error: 'Incorrect PIN.' });
      return;
    }

    const py = await runPythonEngine<{ new_pin: string }>('validate_pin_change', {
      new_pin: newPin,
      confirm_pin: confirmPin,
    });
    if (!py.ok) {
      res.status(400).json({ error: py.error ?? 'Invalid new PIN.' });
      return;
    }

    await db
      .update(accounts)
      .set({ pinHash: hashSecret(py.new_pin) })
      .where(eq(accounts.accNo, accNo));

    res.json({ ok: true, message: py.message ?? 'PIN changed successfully.' });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not update PIN. Please try again.');
  }
});

app.post('/api/customer/close-account', requireCustomerSession, async (req: BankRequest, res) => {
  try {
    const accNo = req.customerAccNo!;
    const body = req.body as Record<string, unknown>;
    const pin = typeof body['pin'] === 'string' ? body['pin'].trim() : '';
    const confirmed = body['confirmed'] === true;

    if (!confirmed) {
      res.status(400).json({ error: 'Please confirm permanent account closure.' });
      return;
    }

    const outcome = await db.transaction(async (tx) => {
      const locked = await tx
        .select()
        .from(accounts)
        .where(eq(accounts.accNo, accNo))
        .for('update');
      const account = locked[0];
      if (!account || account.status !== 'active') {
        return { status: 404, error: 'Account is already closed.' };
      }

      if (!verifySecret(pin, account.pinHash)) {
        return { status: 400, error: 'Incorrect PIN. Account not closed.' };
      }

      const py = await runPythonEngine<{
        payout: string;
        payout_formatted: string;
        transaction: { acc_no: string; type: string; amount: string; balance_after: string; note: string };
      }>('close_account', {
        account: toPythonAccountRow(account),
      });

      const txn = await insertTransactionTx(tx, py.transaction);
      await tx
        .update(accounts)
        .set({ status: 'closed', balance: '0.00', closedAt: new Date() })
        .where(eq(accounts.accNo, accNo));

      return {
        status: 200,
        payout_formatted: py.payout_formatted,
        transaction: toPythonTxnRow(txn),
        message: py.message,
      };
    });

    if (outcome.status !== 200) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }

    res.json({
      ok: true,
      payout_formatted: outcome.payout_formatted,
      transaction: outcome.transaction,
      message: outcome.message,
    });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not close account. Please try again.');
  }
});

// ---------------------------------------------------------------------------
// Administrator Setup, Authentication & Operations
// ---------------------------------------------------------------------------
app.get('/api/admin/status', async (_req, res) => {
  try {
    const envPassword = getEnvAdminPassword();
    if (envPassword) {
      res.json({ configured: true, mode: 'env' });
      return;
    }
    const rows = await db
      .select({ id: adminConfig.id })
      .from(adminConfig)
      .where(eq(adminConfig.id, 1))
      .limit(1);
    if (rows.length > 0) {
      res.json({ configured: true, mode: 'db' });
      return;
    }
    res.json({ configured: false, mode: 'setup_required' });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not check administrator setup status.');
  }
});

app.post('/api/admin/setup', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`admin-setup:${ip}`, 10, 60_000)) {
    res.status(429).json({ error: 'Too many requests. Please wait a minute.' });
    return;
  }

  try {
    if (getEnvAdminPassword()) {
      res.status(409).json({ error: 'Administrator password is already configured on the server.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const password = typeof body['password'] === 'string' ? body['password'] : '';
    const confirmPassword = typeof body['confirm_password'] === 'string' ? body['confirm_password'] : '';

    if (password.length < 6) {
      res.status(400).json({ error: 'Choose an administrator password of at least 6 characters.' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'Passwords do not match.' });
      return;
    }

    const inserted = await db
      .insert(adminConfig)
      .values({ id: 1, passwordHash: hashSecret(password) })
      .onConflictDoNothing()
      .returning();

    if (inserted.length === 0) {
      res.status(409).json({ error: 'Administrator password has already been claimed.' });
      return;
    }

    const token = signSessionToken({ role: 'admin', adminSource: 'db' });
    res.status(201).json({
      token,
      message: 'Administrator password saved securely.',
    });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not complete administrator setup.');
  }
});

app.post('/api/admin/login', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`admin-login:${ip}`, 15, 60_000)) {
    res.status(429).json({ error: 'Too many administrator login attempts. Please wait a minute.' });
    return;
  }

  try {
    const body = req.body as Record<string, unknown>;
    const password = typeof body['password'] === 'string' ? body['password'] : '';
    if (!password) {
      res.status(400).json({ error: 'Please enter the administrator password.' });
      return;
    }

    const envPassword = getEnvAdminPassword();
    if (envPassword) {
      if (!timingSafeStringEqual(password, envPassword)) {
        res.status(401).json({ error: 'Incorrect password.' });
        return;
      }
      const token = signSessionToken({ role: 'admin', adminSource: 'env' });
      res.json({ token, message: 'Signed in as Administrator.' });
      return;
    }

    const rows = await db
      .select()
      .from(adminConfig)
      .where(eq(adminConfig.id, 1))
      .limit(1);

    const cfg = rows[0];
    if (!cfg) {
      res.status(409).json({ error: 'Please set up the administrator password first.' });
      return;
    }

    if (!verifySecret(password, cfg.passwordHash)) {
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    const token = signSessionToken({ role: 'admin', adminSource: 'db' });
    res.json({ token, message: 'Signed in as Administrator.' });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not verify administrator login.');
  }
});

app.get('/api/admin/accounts', requireAdminSession, async (req, res) => {
  try {
    const includeClosed = req.query['includeClosed'] === 'true';
    const rows = await db.select().from(accounts).orderBy(asc(accounts.accNo));
    const filtered = includeClosed ? rows : rows.filter((r) => r.status === 'active');

    const py = await runPythonEngine<{ accounts: Array<Record<string, unknown>> }>(
      'view_all_accounts',
      { accounts: filtered.map(toPythonAccountRow) },
    );

    res.json({ accounts: py.accounts ?? [] });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not load accounts.');
  }
});

app.get('/api/admin/search', requireAdminSession, async (req, res) => {
  try {
    const query = typeof req.query['q'] === 'string' ? req.query['q'] : '';
    const rows = await db.select().from(accounts).orderBy(asc(accounts.accNo));
    const py = await runPythonEngine<{ accounts: Array<Record<string, unknown>>; count: number }>(
      'search_accounts',
      { query, accounts: rows.map(toPythonAccountRow) },
    );
    if (!py.ok) {
      res.status(400).json({ error: py.error ?? 'Enter a search term.' });
      return;
    }
    res.json({ accounts: py.accounts ?? [], count: py.count ?? 0 });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not search accounts.');
  }
});

app.get('/api/admin/accounts/:accNo/history', requireAdminSession, async (req, res) => {
  try {
    const accNo = String(req.params['accNo'] ?? '').trim();
    const accRows = await db.select().from(accounts).where(eq(accounts.accNo, accNo)).limit(1);
    const account = accRows[0];
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const txnRows = await db
      .select()
      .from(transactions)
      .where(eq(transactions.accNo, accNo))
      .orderBy(asc(transactions.seqId));

    const pyDetails = await runPythonEngine<{ account: Record<string, unknown> }>('account_details', {
      account: toPythonAccountRow(account),
    });
    const pyHistory = await runPythonEngine<{ transactions: Array<Record<string, unknown>> }>(
      'view_history',
      {
        acc_no: accNo,
        limit: 0,
        transactions: txnRows.map(toPythonTxnRow),
      },
    );

    res.json({
      account: pyDetails.account,
      transactions: pyHistory.transactions ?? [],
    });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not load account transaction history.');
  }
});

app.get('/api/admin/summary', requireAdminSession, async (_req, res) => {
  try {
    const accRows = await db.select().from(accounts);
    const txnCountRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(transactions);
    const totalTransactions = txnCountRows[0]?.count ?? 0;

    const py = await runPythonEngine<{ summary: Record<string, unknown> }>('bank_summary', {
      accounts: accRows.map(toPythonAccountRow),
      total_transactions: totalTransactions,
    });

    res.json({ summary: py.summary });
  } catch (err) {
    sanitizeDbError(res, err, 'Could not generate bank summary.');
  }
});

app.post('/api/admin/apply-interest', requireAdminSession, async (_req, res) => {
  try {
    const result = await db.transaction(async (tx) => {
      const savingsRows = await tx
        .select()
        .from(accounts)
        .where(eq(accounts.status, 'active'))
        .for('update');

      const py = await runPythonEngine<{
        count: number;
        total_interest_formatted: string;
        rate_percent: string;
        updates: Array<{
          acc_no: string;
          name: string;
          interest_formatted: string;
          new_balance: string;
          new_balance_formatted: string;
          transaction: { acc_no: string; type: string; amount: string; balance_after: string; note: string };
        }>;
      }>('apply_interest', {
        accounts: savingsRows.map(toPythonAccountRow),
      });

      if (!py.ok) {
        return { ok: false as const, error: py.error ?? 'Could not apply interest.' };
      }

      for (const upd of py.updates) {
        await tx
          .update(accounts)
          .set({ balance: upd.new_balance })
          .where(eq(accounts.accNo, upd.acc_no));
        await insertTransactionTx(tx, upd.transaction);
      }

      return {
        ok: true as const,
        count: py.count,
        rate_percent: py.rate_percent,
        total_interest_formatted: py.total_interest_formatted,
        updates: py.updates.map((u) => ({
          acc_no: u.acc_no,
          name: u.name,
          interest_formatted: u.interest_formatted,
          new_balance_formatted: u.new_balance_formatted,
        })),
        message: py.message,
      };
    });

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    res.json(result);
  } catch (err) {
    sanitizeDbError(res, err, 'Could not apply monthly interest. No balances were changed.');
  }
});

// ---------------------------------------------------------------------------
// Unknown API route & JSON error handler
// ---------------------------------------------------------------------------
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  console.error('Unhandled request error:', err);
  if (req.path.startsWith('/api/')) {
    res.status(500).json({ error: 'Server could not process the request. Please try again.' });
    return;
  }
  next(err);
});

// ---------------------------------------------------------------------------
// Vite Dev Middleware or Static Production Serving
// ---------------------------------------------------------------------------
async function startServer() {
  const isCompiledBundle = path.basename(process.argv[1] ?? '') === 'server.js';
  const useProductionAssets = process.env['NODE_ENV'] === 'production' || isCompiledBundle;

  if (!useProductionAssets) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Banking Management System listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
