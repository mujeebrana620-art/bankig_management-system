import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Menu, X } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api.ts';
import type { AccountRecord, TransactionRecord } from '../types/banking.ts';
import { AlertBanner } from './ui/AlertBanner.tsx';
import { ConfirmDialog } from './ui/ConfirmDialog.tsx';
import { TransactionTable } from './ui/TransactionTable.tsx';

type CustomerTab =
  | 'balance'
  | 'deposit'
  | 'withdraw'
  | 'transfer'
  | 'mini'
  | 'history'
  | 'details'
  | 'change-pin'
  | 'close';

interface CustomerDashboardProps {
  token: string;
  initialAccount: AccountRecord;
  onLogout: (notice?: string) => void;
}

const MENU_ITEMS: Array<{ id: CustomerTab; label: string }> = [
  { id: 'balance', label: 'Check Balance' },
  { id: 'deposit', label: 'Deposit' },
  { id: 'withdraw', label: 'Withdraw' },
  { id: 'transfer', label: 'Transfer Money' },
  { id: 'mini', label: 'Mini Statement' },
  { id: 'history', label: 'Full History' },
  { id: 'details', label: 'Account Details' },
  { id: 'change-pin', label: 'Change PIN' },
  { id: 'close', label: 'Close Account' },
];

export function CustomerDashboard({
  token,
  initialAccount,
  onLogout,
}: CustomerDashboardProps) {
  const [account, setAccount] = useState<AccountRecord>(initialAccount);
  const [activeTab, setActiveTab] = useState<CustomerTab>('balance');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error'; message: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  // Forms
  const [depositAmount, setDepositAmount] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');

  const [transferTargetNo, setTransferTargetNo] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [pendingRecipient, setPendingRecipient] = useState<{ acc_no: string; name: string } | null>(
    null,
  );
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');

  const [closePin, setClosePin] = useState('');
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);

  // History
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const handleAuthExpiry = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        onLogout('Your session expired. Please log in again.');
        return true;
      }
      return false;
    },
    [onLogout],
  );

  const refreshAccount = useCallback(async () => {
    try {
      const data = await apiRequest<{ account: AccountRecord }>('/api/customer/me', { token });
      setAccount(data.account);
    } catch (err) {
      handleAuthExpiry(err);
    }
  }, [token, handleAuthExpiry]);

  const loadHistory = useCallback(
    async (limit: number) => {
      setHistoryLoading(true);
      try {
        const data = await apiRequest<{ transactions: TransactionRecord[] }>(
          `/api/customer/history?limit=${limit}`,
          { token },
        );
        setTransactions(data.transactions);
      } catch (err) {
        if (!handleAuthExpiry(err)) {
          setFeedback({
            variant: 'error',
            message: err instanceof ApiError ? err.message : 'Could not load transaction history.',
          });
        }
      } finally {
        setHistoryLoading(false);
      }
    },
    [token, handleAuthExpiry],
  );

  useEffect(() => {
    if (activeTab === 'mini') {
      void loadHistory(5);
    } else if (activeTab === 'history') {
      void loadHistory(0);
    } else if (activeTab === 'balance' || activeTab === 'details') {
      void refreshAccount();
    }
  }, [activeTab, loadHistory, refreshAccount]);

  function selectTab(tab: CustomerTab) {
    setActiveTab(tab);
    setFeedback(null);
    setMobileMenuOpen(false);
  }

  async function handleDeposit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const data = await apiRequest<{ account: AccountRecord; message: string }>(
        '/api/customer/deposit',
        {
          method: 'POST',
          token,
          body: { amount: depositAmount },
        },
      );
      setAccount(data.account);
      setDepositAmount('');
      setFeedback({ variant: 'success', message: data.message });
    } catch (err) {
      if (!handleAuthExpiry(err)) {
        setFeedback({
          variant: 'error',
          message: err instanceof ApiError ? err.message : 'Deposit failed.',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const data = await apiRequest<{ account: AccountRecord; message: string }>(
        '/api/customer/withdraw',
        {
          method: 'POST',
          token,
          body: { amount: withdrawAmount },
        },
      );
      setAccount(data.account);
      setWithdrawAmount('');
      setFeedback({ variant: 'success', message: data.message });
    } catch (err) {
      if (!handleAuthExpiry(err)) {
        setFeedback({
          variant: 'error',
          message: err instanceof ApiError ? err.message : 'Withdrawal failed.',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handlePrepareTransfer(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const target = transferTargetNo.trim();
    if (!target) {
      setFeedback({ variant: 'error', message: "Enter the receiver's account number." });
      return;
    }
    if (!transferAmount.trim()) {
      setFeedback({ variant: 'error', message: 'Enter an amount to transfer.' });
      return;
    }

    setBusy(true);
    try {
      const data = await apiRequest<{ recipient: { acc_no: string; name: string } }>(
        `/api/customer/recipient/${encodeURIComponent(target)}`,
        { token },
      );
      setPendingRecipient(data.recipient);
      setTransferDialogOpen(true);
    } catch (err) {
      if (!handleAuthExpiry(err)) {
        setFeedback({
          variant: 'error',
          message: err instanceof ApiError ? err.message : 'Receiver account not found.',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmTransfer() {
    if (!pendingRecipient) return;
    setBusy(true);
    try {
      const data = await apiRequest<{ account: AccountRecord; message: string }>(
        '/api/customer/transfer',
        {
          method: 'POST',
          token,
          body: {
            target_no: pendingRecipient.acc_no,
            amount: transferAmount,
            confirmed: true,
          },
        },
      );
      setAccount(data.account);
      setTransferTargetNo('');
      setTransferAmount('');
      setTransferDialogOpen(false);
      setPendingRecipient(null);
      setFeedback({ variant: 'success', message: data.message });
    } catch (err) {
      setTransferDialogOpen(false);
      if (!handleAuthExpiry(err)) {
        setFeedback({
          variant: 'error',
          message: err instanceof ApiError ? err.message : 'Transfer could not be completed.',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePin(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const data = await apiRequest<{ message: string }>('/api/customer/change-pin', {
        method: 'POST',
        token,
        body: {
          current_pin: currentPin,
          new_pin: newPin,
          confirm_pin: confirmNewPin,
        },
      });
      setCurrentPin('');
      setNewPin('');
      setConfirmNewPin('');
      setFeedback({ variant: 'success', message: data.message });
    } catch (err) {
      if (!handleAuthExpiry(err)) {
        setFeedback({
          variant: 'error',
          message: err instanceof ApiError ? err.message : 'Could not change PIN.',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  function handlePrepareClose(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!/^\d{4}$/.test(closePin.trim())) {
      setFeedback({ variant: 'error', message: 'Enter your 4-digit PIN to confirm closure.' });
      return;
    }
    setCloseDialogOpen(true);
  }

  async function handleConfirmClose() {
    setBusy(true);
    try {
      const data = await apiRequest<{ message: string }>('/api/customer/close-account', {
        method: 'POST',
        token,
        body: { pin: closePin, confirmed: true },
      });
      setCloseDialogOpen(false);
      onLogout(data.message);
    } catch (err) {
      setCloseDialogOpen(false);
      if (!handleAuthExpiry(err)) {
        setFeedback({
          variant: 'error',
          message: err instanceof ApiError ? err.message : 'Could not close account.',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleLogoutClick() {
    try {
      await apiRequest('/api/customer/logout', { method: 'POST', token });
    } catch {
      // Ignore network errors on stateless token logout
    }
    onLogout('Logged out successfully.');
  }

  const activeLabel = MENU_ITEMS.find((m) => m.id === activeTab)?.label ?? 'Check Balance';

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F7F9] lg:flex-row">
      {/* Mobile Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#E2E6EC] bg-white px-4 py-3 lg:hidden">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-[#0F1E33]">{account.name}</p>
          <p className="font-mono font-tabular text-xs text-[#536478]">
            Account {account.acc_no} · {account.type}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          aria-expanded={mobileMenuOpen}
          aria-label="Toggle customer menu"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#CBD5E1] text-[#0F1E33]"
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="border-b border-[#E2E6EC] bg-white p-3 lg:hidden">
          <nav className="grid grid-cols-1 gap-1" aria-label="Customer Operations">
            {MENU_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`min-h-[44px] rounded-lg px-4 py-2.5 text-left text-sm font-medium transition-colors ${
                  activeTab === item.id
                    ? 'bg-[#1E3A5F] text-white'
                    : item.id === 'close'
                      ? 'text-[#B91C1C] hover:bg-[#FEF2F2]'
                      : 'text-[#0F1E33] hover:bg-[#F1F5F9]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={handleLogoutClick}
              className="mt-1 min-h-[44px] rounded-lg border border-[#CBD5E1] px-4 py-2.5 text-left text-sm font-medium text-[#0F1E33] hover:bg-[#F6F7F9]"
            >
              Logout
            </button>
          </nav>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#E2E6EC] bg-white lg:flex">
        <div className="border-b border-[#E2E6EC] px-6 py-5">
          <p className="text-base font-bold text-[#0F1E33]">UET Banking</p>
          <p className="mt-1 truncate text-sm font-medium text-[#0F1E33]">{account.name}</p>
          <p className="font-mono font-tabular text-xs text-[#536478]">
            {account.acc_no} · {account.type}
          </p>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Customer Menu">
          {MENU_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`flex min-h-[42px] w-full items-center rounded-lg px-3.5 py-2 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                activeTab === item.id
                  ? 'bg-[#1E3A5F] text-white'
                  : item.id === 'close'
                    ? 'text-[#B91C1C] hover:bg-[#FEF2F2]'
                    : 'text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F1E33]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="border-t border-[#E2E6EC] p-3">
          <button
            type="button"
            onClick={handleLogoutClick}
            className="flex min-h-[42px] w-full items-center justify-center rounded-lg border border-[#CBD5E1] px-4 py-2 text-sm font-medium text-[#0F1E33] transition-colors hover:bg-[#F6F7F9]"
          >
            Logout
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-4xl px-4 py-6 sm:px-8 sm:py-8">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E2E6EC] pb-4">
            <div>
              <p className="text-xs font-medium text-[#536478]">
                Customer Dashboard · Account {account.acc_no}
              </p>
              <h1 className="mt-1 text-2xl font-bold text-[#0F1E33]">{activeLabel}</h1>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-xs text-[#536478]">Current Balance</p>
              <p className="font-mono font-tabular text-lg font-semibold text-[#0F1E33]">
                {account.balance_formatted}
              </p>
            </div>
          </div>

          {feedback && (
            <div className="mb-6">
              <AlertBanner variant={feedback.variant} message={feedback.message} />
            </div>
          )}

          {/* 1. Check Balance */}
          {activeTab === 'balance' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
                <p className="text-sm font-medium text-[#536478]">Current Account Balance</p>
                <p className="mt-2 font-mono font-tabular text-3xl font-bold text-[#0F1E33] sm:text-4xl">
                  {account.balance_formatted}
                </p>

                <dl className="mt-6 grid gap-4 border-t border-[#E2E6EC] pt-6 sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-[#536478]">Available to Withdraw</dt>
                    <dd className="mt-1 font-mono font-tabular text-base font-semibold text-[#0F1E33]">
                      {account.available_formatted}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#536478]">Minimum Required Balance</dt>
                    <dd className="mt-1 font-mono font-tabular text-base font-semibold text-[#0F1E33]">
                      {account.minimum_balance_formatted}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#536478]">Account Type</dt>
                    <dd className="mt-1 text-base font-semibold text-[#0F1E33]">{account.type}</dd>
                  </div>
                </dl>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => selectTab('deposit')}
                  className="min-h-[44px] rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#162C49]"
                >
                  Deposit Money
                </button>
                <button
                  type="button"
                  onClick={() => selectTab('withdraw')}
                  className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-4 py-2.5 text-sm font-semibold text-[#0F1E33] transition-colors hover:bg-[#F6F7F9]"
                >
                  Withdraw Money
                </button>
                <button
                  type="button"
                  onClick={() => selectTab('transfer')}
                  className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-4 py-2.5 text-sm font-semibold text-[#0F1E33] transition-colors hover:bg-[#F6F7F9]"
                >
                  Transfer Money
                </button>
              </div>
            </div>
          )}

          {/* 2. Deposit */}
          {activeTab === 'deposit' && (
            <div className="max-w-lg rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
              <p className="text-sm text-[#536478]">
                Enter an amount greater than Rs. 0.00 up to Rs. 1,000,000.00 per transaction.
              </p>
              <form onSubmit={handleDeposit} className="mt-6 space-y-5" noValidate>
                <div>
                  <label htmlFor="deposit-amount" className="block text-sm font-medium text-[#0F1E33]">
                    Amount to Deposit (Rs.)
                  </label>
                  <input
                    id="deposit-amount"
                    type="text"
                    inputMode="decimal"
                    required
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    placeholder="e.g. 2500.00"
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono font-tabular text-base text-[#0F1E33] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] w-full rounded-lg bg-[#1E3A5F] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
                >
                  {busy ? 'Processing...' : 'Complete Deposit'}
                </button>
              </form>
            </div>
          )}

          {/* 3. Withdraw */}
          {activeTab === 'withdraw' && (
            <div className="max-w-lg rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
              <div className="flex items-baseline justify-between gap-4 border-b border-[#E2E6EC] pb-4 text-sm">
                <span className="text-[#536478]">Available to withdraw</span>
                <span className="font-mono font-tabular text-base font-semibold text-[#0F1E33]">
                  {account.available_formatted}
                </span>
              </div>
              {account.type === 'Savings' && (
                <p className="mt-3 text-xs text-[#536478]">
                  Savings accounts must retain at least {account.minimum_balance_formatted}.
                </p>
              )}
              <form onSubmit={handleWithdraw} className="mt-5 space-y-5" noValidate>
                <div>
                  <label htmlFor="withdraw-amount" className="block text-sm font-medium text-[#0F1E33]">
                    Amount to Withdraw (Rs.)
                  </label>
                  <input
                    id="withdraw-amount"
                    type="text"
                    inputMode="decimal"
                    required
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder="e.g. 500.00"
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono font-tabular text-base text-[#0F1E33] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] w-full rounded-lg bg-[#1E3A5F] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
                >
                  {busy ? 'Processing...' : 'Complete Withdrawal'}
                </button>
              </form>
            </div>
          )}

          {/* 4. Transfer */}
          {activeTab === 'transfer' && (
            <div className="max-w-lg rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
              <div className="flex items-baseline justify-between gap-4 border-b border-[#E2E6EC] pb-4 text-sm">
                <span className="text-[#536478]">Available to transfer</span>
                <span className="font-mono font-tabular text-base font-semibold text-[#0F1E33]">
                  {account.available_formatted}
                </span>
              </div>
              <form onSubmit={handlePrepareTransfer} className="mt-5 space-y-5" noValidate>
                <div>
                  <label htmlFor="transfer-target" className="block text-sm font-medium text-[#0F1E33]">
                    Receiver&apos;s Account Number
                  </label>
                  <input
                    id="transfer-target"
                    type="text"
                    inputMode="numeric"
                    required
                    value={transferTargetNo}
                    onChange={(e) => setTransferTargetNo(e.target.value.replace(/\D/g, ''))}
                    placeholder="e.g. 1002"
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono font-tabular text-base text-[#0F1E33] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                  />
                </div>
                <div>
                  <label htmlFor="transfer-amount" className="block text-sm font-medium text-[#0F1E33]">
                    Amount to Transfer (Rs.)
                  </label>
                  <input
                    id="transfer-amount"
                    type="text"
                    inputMode="decimal"
                    required
                    value={transferAmount}
                    onChange={(e) => setTransferAmount(e.target.value)}
                    placeholder="e.g. 1000.00"
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono font-tabular text-base text-[#0F1E33] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] w-full rounded-lg bg-[#1E3A5F] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
                >
                  {busy ? 'Checking Receiver...' : 'Review Transfer'}
                </button>
              </form>
            </div>
          )}

          {/* 5. Mini Statement */}
          {activeTab === 'mini' && (
            <div className="space-y-4">
              <p className="text-sm text-[#536478]">Showing your latest 5 recorded transactions.</p>
              <TransactionTable
                transactions={transactions}
                loading={historyLoading}
                emptyMessage="No transactions found for this account."
              />
            </div>
          )}

          {/* 6. Full Transaction History */}
          {activeTab === 'history' && (
            <div className="space-y-4">
              <p className="text-sm text-[#536478]">
                Complete history of all recorded transactions for account {account.acc_no}.
              </p>
              <TransactionTable
                transactions={transactions}
                loading={historyLoading}
                emptyMessage="No transactions found for this account."
              />
            </div>
          )}

          {/* 7. Account Details */}
          {activeTab === 'details' && (
            <div className="max-w-xl rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
              <dl className="divide-y divide-[#E2E6EC] text-sm">
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#536478]">Account Number</dt>
                  <dd className="font-mono font-tabular font-semibold text-[#0F1E33]">
                    {account.acc_no}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#536478]">Account Holder</dt>
                  <dd className="font-medium text-[#0F1E33]">{account.name}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#536478]">Phone Number</dt>
                  <dd className="font-mono font-tabular text-[#0F1E33]">{account.phone}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#536478]">Account Type</dt>
                  <dd className="font-medium text-[#0F1E33]">{account.type}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#536478]">Current Balance</dt>
                  <dd className="font-mono font-tabular font-semibold text-[#0F1E33]">
                    {account.balance_formatted}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#536478]">Minimum Balance Requirement</dt>
                  <dd className="font-mono font-tabular text-[#0F1E33]">
                    {account.minimum_balance_formatted}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {/* 8. Change PIN */}
          {activeTab === 'change-pin' && (
            <div className="max-w-lg rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
              <form onSubmit={handleChangePin} className="space-y-5" noValidate>
                <div>
                  <label htmlFor="pin-current" className="block text-sm font-medium text-[#0F1E33]">
                    Current 4-Digit PIN
                  </label>
                  <input
                    id="pin-current"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono text-base tracking-widest text-[#0F1E33] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                  />
                </div>
                <div>
                  <label htmlFor="pin-new" className="block text-sm font-medium text-[#0F1E33]">
                    New 4-Digit PIN
                  </label>
                  <input
                    id="pin-new"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono text-base tracking-widest text-[#0F1E33] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                  />
                </div>
                <div>
                  <label htmlFor="pin-confirm" className="block text-sm font-medium text-[#0F1E33]">
                    Confirm New PIN
                  </label>
                  <input
                    id="pin-confirm"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={confirmNewPin}
                    onChange={(e) => setConfirmNewPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono text-base tracking-widest text-[#0F1E33] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] w-full rounded-lg bg-[#1E3A5F] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
                >
                  {busy ? 'Updating PIN...' : 'Update PIN'}
                </button>
              </form>
            </div>
          )}

          {/* 9. Close Account */}
          {activeTab === 'close' && (
            <div className="max-w-lg rounded-xl border border-[#FECACA] bg-white p-6 sm:p-8">
              <p className="text-sm leading-relaxed text-[#536478]">
                Closing your account removes it from active accounts permanently. Your transaction
                history and closing balance payout record will remain archived.
              </p>
              <div className="mt-4 flex items-baseline justify-between gap-4 border-y border-[#E2E6EC] py-3.5 text-sm">
                <span className="text-[#536478]">Remaining balance to be paid out</span>
                <span className="font-mono font-tabular text-base font-semibold text-[#0F1E33]">
                  {account.balance_formatted}
                </span>
              </div>
              <form onSubmit={handlePrepareClose} className="mt-5 space-y-5" noValidate>
                <div>
                  <label htmlFor="close-pin" className="block text-sm font-medium text-[#0F1E33]">
                    Enter Your 4-Digit PIN to Confirm
                  </label>
                  <input
                    id="close-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={closePin}
                    onChange={(e) => setClosePin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono text-base tracking-widest text-[#0F1E33] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] w-full rounded-lg bg-[#B91C1C] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#991B1B] disabled:opacity-60"
                >
                  Close Account Permanently
                </button>
              </form>
            </div>
          )}
        </div>
      </main>

      {/* Transfer Confirmation Dialog */}
      <ConfirmDialog
        open={transferDialogOpen}
        title="Confirm Money Transfer"
        description="Please verify the receiver and amount before completing this transfer. Both balances update together."
        details={
          pendingRecipient
            ? [
                { label: 'From Account', value: account.acc_no },
                { label: 'Receiver', value: pendingRecipient.name },
                { label: 'To Account', value: pendingRecipient.acc_no },
                { label: 'Amount', value: `Rs. ${transferAmount}` },
              ]
            : undefined
        }
        confirmLabel="Confirm & Send"
        busy={busy}
        onConfirm={handleConfirmTransfer}
        onCancel={() => {
          setTransferDialogOpen(false);
          setPendingRecipient(null);
        }}
      />

      {/* Close Account Confirmation Dialog */}
      <ConfirmDialog
        open={closeDialogOpen}
        title="Confirm Permanent Account Closure"
        description="Are you sure you want to permanently close this account? This cannot be undone."
        details={[
          { label: 'Account Number', value: account.acc_no },
          { label: 'Account Holder', value: account.name },
          { label: 'Payout Balance', value: account.balance_formatted },
        ]}
        confirmLabel="Yes, Close Account"
        destructive
        busy={busy}
        onConfirm={handleConfirmClose}
        onCancel={() => setCloseDialogOpen(false)}
      />
    </div>
  );
}
