import { integer, numeric, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const accounts = pgTable('accounts', {
  accNo: text('acc_no').primaryKey(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  type: text('type').notNull(), // 'Savings' | 'Current'
  pinHash: text('pin_hash').notNull(),
  balance: numeric('balance', { precision: 14, scale: 2 }).notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'closed'
  failedAttempts: integer('failed_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until'),
  ownerUid: text('owner_uid'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  closedAt: timestamp('closed_at'),
});

export const transactions = pgTable('transactions', {
  seqId: serial('seq_id').primaryKey(),
  txnId: text('txn_id').notNull().unique(),
  accNo: text('acc_no')
    .notNull()
    .references(() => accounts.accNo),
  type: text('type').notNull(), // 'Opening' | 'Deposit' | 'Withdrawal' | 'Transfer Out' | 'Transfer In' | 'Interest' | 'Closed'
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  balanceAfter: numeric('balance_after', { precision: 14, scale: 2 }).notNull(),
  note: text('note').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminConfig = pgTable('admin_config', {
  id: integer('id').primaryKey(),
  passwordHash: text('password_hash').notNull(),
  updatedByEmail: text('updated_by_email'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
