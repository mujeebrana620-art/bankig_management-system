export interface AccountRecord {
  acc_no: string;
  name: string;
  phone: string;
  type: 'Savings' | 'Current';
  balance: string;
  balance_formatted: string;
  minimum_balance: string;
  minimum_balance_formatted: string;
  available_to_withdraw: string;
  available_formatted: string;
  status: 'active' | 'closed';
}

export interface TransactionRecord {
  txn_id: string;
  acc_no: string;
  type: string;
  amount: string;
  amount_formatted: string;
  balance_after: string;
  balance_after_formatted: string;
  note: string;
  created_at?: string | null;
}

export interface BankSummary {
  total_accounts: number;
  savings_count: number;
  current_count: number;
  total_deposits: string;
  total_deposits_formatted: string;
  total_transactions: number;
  interest_rate_label: string;
  max_amount_formatted: string;
  savings_min_formatted: string;
  current_min_formatted: string;
}

export interface InterestUpdateItem {
  acc_no: string;
  name: string;
  interest_formatted: string;
  new_balance_formatted: string;
}

export interface InterestApplyResult {
  count: number;
  rate_percent: string;
  total_interest_formatted: string;
  updates: InterestUpdateItem[];
  message: string;
}

export type AppView =
  | 'home'
  | 'register'
  | 'customer-login'
  | 'customer-dashboard'
  | 'admin-auth'
  | 'admin-dashboard';
