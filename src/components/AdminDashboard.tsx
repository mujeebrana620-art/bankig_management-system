import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Menu, X } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api.ts';
import type {
  AccountRecord,
  BankSummary,
  InterestApplyResult,
  TransactionRecord,
} from '../types/banking.ts';
import { AlertBanner } from './ui/AlertBanner.tsx';
import { ConfirmDialog } from './ui/ConfirmDialog.tsx';
import { TransactionTable } from './ui/TransactionTable.tsx';

type AdminTab = 'accounts' | 'search' | 'history' | 'summary' | 'interest';

interface AdminDashboardProps {
  token: string;
  onLogout: (notice?: string) => void;
}

const ADMIN_MENU: Array<{ id: AdminTab; label: string }> = [
  { id: 'accounts', label: 'View All Accounts' },
  { id: 'search', label: 'Search Accounts' },
  { id: 'history', label: 'Account History' },
  { id: 'summary', label: 'Bank Summary' },
  { id: 'interest', label: 'Apply Monthly Interest' },
];

export function AdminDashboard({ token, onLogout }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('accounts');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error'; message: string } | null>(
    null,
  );
  const [loading, setLoading] = useState(false);

  // All accounts
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [includeClosed, setIncludeClosed] = useState(false);

  // Search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<AccountRecord[] | null>(null);

  // History lookup
  const [historyAccNo, setHistoryAccNo] = useState('');
  const [historyAccount, setHistoryAccount] = useState<AccountRecord | null>(null);
  const [historyTxns, setHistoryTxns] = useState<TransactionRecord[]>([]);

  // Summary
  const [summary, setSummary] = useState<BankSummary | null>(null);

  // Interest
  const [interestDialogOpen, setInterestDialogOpen] = useState(false);
  const [interestResult, setInterestResult] = useState<InterestApplyResult | null>(null);
  const [applyingInterest, setApplyingInterest] = useState(false);

  const handleAuthExpiry = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        onLogout('Administrator session expired. Please sign in again.');
        return true;
      }
      return false;
    },
    [onLogout],
  );

  const loadAccounts = useCallback(
    async (withClosed: boolean) => {
      setLoading(true);
      try {
        const data = await apiRequest<{ accounts: AccountRecord[] }>(
          `/api/admin/accounts?includeClosed=${withClosed ? 'true' : 'false'}`,
          { token },
        );
        setAccounts(data.accounts);
      } catch (err) {
        if (!handleAuthExpiry(err)) {
          setFeedback({
            variant: 'error',
            message: err instanceof ApiError ? err.message : 'Could not load accounts.',
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [token, handleAuthExpiry],
  );

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ summary: BankSummary }>('/api/admin/summary', { token });
      setSummary(data.summary);
    } catch (err) {
      if (!handleAuthExpiry(err)) {
        setFeedback({
          variant: 'error',
          message: err instanceof ApiError ? err.message : 'Could not load bank summary.',
        });
      }
    } finally {
      setLoading(false);
    }
  }, [token, handleAuthExpiry]);

  useEffect(() => {
    if (activeTab === 'accounts') {
      void loadAccounts(includeClosed);
    } else if (activeTab === 'summary' || activeTab === 'interest') {
      void loadSummary();
    }
  }, [activeTab, includeClosed, loadAccounts, loadSummary]);

  function selectTab(tab: AdminTab) {
    setActiveTab(tab);
    setFeedback(null);
    setMobileMenuOpen(false);
  }

  async function inspectHistoryFor(accNo: string) {
    const clean = accNo.trim();
    if (!clean) {
      setFeedback({ variant: 'error', message: 'Enter an account number.' });
      return;
    }
    setActiveTab('history');
    setHistoryAccNo(clean);
    setFeedback(null);
    setLoading(true);
    setHistoryAccount(null);
    setHistoryTxns([]);

    try {
      const data = await apiRequest<{
        account: AccountRecord;
        transactions: TransactionRecord[];
      }>(`/api/admin/accounts/${encodeURIComponent(clean)}/history`, { token });
      setHistoryAccount(data.account);
      setHistoryTxns(data.transactions);
    } catch (err) {
      if (!handleAuthExpiry(err)) {
        setFeedback({
          variant: 'error',
          message: err instanceof ApiError ? err.message : 'Account not found.',
        });
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!searchQuery.trim()) {
      setFeedback({ variant: 'error', message: 'Enter an account number or partial name.' });
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest<{ accounts: AccountRecord[] }>(
        `/api/admin/search?q=${encodeURIComponent(searchQuery.trim())}`,
        { token },
      );
      setSearchResults(data.accounts);
    } catch (err) {
      if (!handleAuthExpiry(err)) {
        setFeedback({
          variant: 'error',
          message: err instanceof ApiError ? err.message : 'Search failed.',
        });
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleHistorySubmit(e: FormEvent) {
    e.preventDefault();
    await inspectHistoryFor(historyAccNo);
  }

  async function handleApplyInterest() {
    setApplyingInterest(true);
    setFeedback(null);
    try {
      const data = await apiRequest<InterestApplyResult>('/api/admin/apply-interest', {
        method: 'POST',
        token,
      });
      setInterestDialogOpen(false);
      setInterestResult(data);
      setFeedback({ variant: 'success', message: data.message });
      await loadSummary();
    } catch (err) {
      setInterestDialogOpen(false);
      if (!handleAuthExpiry(err)) {
        setFeedback({
          variant: 'error',
          message: err instanceof ApiError ? err.message : 'Could not apply interest.',
        });
      }
    } finally {
      setApplyingInterest(false);
    }
  }

  const activeLabel = ADMIN_MENU.find((m) => m.id === activeTab)?.label ?? 'View All Accounts';

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F7F9] lg:flex-row">
      {/* Mobile Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#E2E6EC] bg-white px-4 py-3 lg:hidden">
        <div>
          <p className="text-sm font-bold text-[#0F1E33]">UET Banking</p>
          <p className="text-xs text-[#536478]">Administrator Portal</p>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          aria-expanded={mobileMenuOpen}
          aria-label="Toggle admin menu"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#CBD5E1] text-[#0F1E33]"
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="border-b border-[#E2E6EC] bg-white p-3 lg:hidden">
          <nav className="grid grid-cols-1 gap-1" aria-label="Administrator Operations">
            {ADMIN_MENU.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`min-h-[44px] rounded-lg px-4 py-2.5 text-left text-sm font-medium transition-colors ${
                  activeTab === item.id
                    ? 'bg-[#1E3A5F] text-white'
                    : 'text-[#0F1E33] hover:bg-[#F1F5F9]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => onLogout('Signed out of administrator panel.')}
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
          <p className="mt-1 text-xs font-medium text-[#536478]">Administrator Portal</p>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Administrator Menu">
          {ADMIN_MENU.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`flex min-h-[42px] w-full items-center rounded-lg px-3.5 py-2 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                activeTab === item.id
                  ? 'bg-[#1E3A5F] text-white'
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
            onClick={() => onLogout('Signed out of administrator panel.')}
            className="flex min-h-[42px] w-full items-center justify-center rounded-lg border border-[#CBD5E1] px-4 py-2 text-sm font-medium text-[#0F1E33] transition-colors hover:bg-[#F6F7F9]"
          >
            Logout
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:py-8">
          <div className="mb-6 border-b border-[#E2E6EC] pb-4">
            <p className="text-xs font-medium text-[#536478]">Administrator Dashboard</p>
            <h1 className="mt-1 text-2xl font-bold text-[#0F1E33]">{activeLabel}</h1>
          </div>

          {feedback && (
            <div className="mb-6">
              <AlertBanner variant={feedback.variant} message={feedback.message} />
            </div>
          )}

          {/* 1. View All Accounts */}
          {activeTab === 'accounts' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-[#536478]">
                  Showing {accounts.length} {includeClosed ? 'total' : 'active'} account(s).
                </p>
                <div className="flex items-center gap-1 rounded-lg bg-[#E9EDF2] p-1">
                  <button
                    type="button"
                    onClick={() => setIncludeClosed(false)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      !includeClosed
                        ? 'bg-white text-[#0F1E33] shadow-sm'
                        : 'text-[#536478] hover:text-[#0F1E33]'
                    }`}
                  >
                    Active Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncludeClosed(true)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      includeClosed
                        ? 'bg-white text-[#0F1E33] shadow-sm'
                        : 'text-[#536478] hover:text-[#0F1E33]'
                    }`}
                  >
                    Include Closed
                  </button>
                </div>
              </div>

              {loading ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-12 animate-pulse rounded-lg bg-[#E9EDF2]" />
                  ))}
                </div>
              ) : accounts.length === 0 ? (
                <div className="rounded-xl border border-[#E2E6EC] bg-white px-6 py-10 text-center text-sm text-[#536478]">
                  No accounts registered yet.
                </div>
              ) : (
                <>
                  <div className="hidden overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white sm:block">
                    <table className="min-w-full divide-y divide-[#E2E6EC] text-left text-sm">
                      <thead className="bg-[#F6F7F9] text-xs font-semibold text-[#536478]">
                        <tr>
                          <th className="whitespace-nowrap px-4 py-3">Account No</th>
                          <th className="whitespace-nowrap px-4 py-3">Name</th>
                          <th className="whitespace-nowrap px-4 py-3">Phone</th>
                          <th className="whitespace-nowrap px-4 py-3">Type</th>
                          <th className="whitespace-nowrap px-4 py-3">Status</th>
                          <th className="whitespace-nowrap px-4 py-3 text-right">Balance</th>
                          <th className="whitespace-nowrap px-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E6EC]">
                        {accounts.map((acc) => (
                          <tr key={acc.acc_no} className="hover:bg-[#FAFBFD]">
                            <td className="whitespace-nowrap px-4 py-3 font-mono font-tabular font-medium text-[#0F1E33]">
                              {acc.acc_no}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-medium text-[#0F1E33]">
                              {acc.name}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-mono font-tabular text-[#536478]">
                              {acc.phone}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-[#0F1E33]">{acc.type}</td>
                            <td
                              className={`whitespace-nowrap px-4 py-3 text-xs font-semibold ${
                                acc.status === 'active' ? 'text-[#047857]' : 'text-[#B91C1C]'
                              }`}
                            >
                              {acc.status === 'active' ? 'Active' : 'Closed'}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-tabular font-medium text-[#0F1E33]">
                              {acc.balance_formatted}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => void inspectHistoryFor(acc.acc_no)}
                                className="text-xs font-semibold text-[#1E3A5F] hover:underline"
                              >
                                View History
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="divide-y divide-[#E2E6EC] rounded-lg border border-[#E2E6EC] bg-white sm:hidden">
                    {accounts.map((acc) => (
                      <div key={acc.acc_no} className="p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold text-[#0F1E33]">{acc.name}</p>
                            <p className="mt-0.5 text-xs text-[#536478]">
                              <span className="font-mono font-tabular">{acc.acc_no}</span>
                              <span> · </span>
                              <span>{acc.type}</span>
                              <span> · </span>
                              <span
                                className={
                                  acc.status === 'active' ? 'text-[#047857]' : 'text-[#B91C1C]'
                                }
                              >
                                {acc.status === 'active' ? 'Active' : 'Closed'}
                              </span>
                            </p>
                          </div>
                          <p className="font-mono font-tabular text-sm font-semibold text-[#0F1E33]">
                            {acc.balance_formatted}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void inspectHistoryFor(acc.acc_no)}
                          className="mt-3 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#1E3A5F]"
                        >
                          View History
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* 2. Search Accounts */}
          {activeTab === 'search' && (
            <div className="space-y-6">
              <form
                onSubmit={handleSearch}
                className="flex flex-col gap-3 rounded-xl border border-[#E2E6EC] bg-white p-5 sm:flex-row"
                noValidate
              >
                <div className="flex-1">
                  <label htmlFor="admin-search" className="sr-only">
                    Account number or partial name
                  </label>
                  <input
                    id="admin-search"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Enter account number (e.g. 1001) or name"
                    className="block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-base text-[#0F1E33] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="min-h-[44px] rounded-lg bg-[#1E3A5F] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
                >
                  {loading ? 'Searching...' : 'Search'}
                </button>
              </form>

              {searchResults !== null && (
                <div className="space-y-3">
                  <p className="text-sm text-[#536478]">
                    {searchResults.length} account(s) found matching &ldquo;{searchQuery.trim()}&rdquo;.
                  </p>
                  {searchResults.map((acc) => (
                    <div
                      key={acc.acc_no}
                      className="flex flex-col justify-between gap-4 rounded-xl border border-[#E2E6EC] bg-white p-5 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1 text-sm">
                        <p className="text-base font-semibold text-[#0F1E33]">
                          {acc.name}{' '}
                          <span className="font-mono font-tabular text-sm font-normal text-[#536478]">
                            ({acc.acc_no})
                          </span>
                        </p>
                        <p className="text-xs text-[#536478]">
                          {acc.type} · {acc.phone} ·{' '}
                          <span
                            className={`font-semibold ${
                              acc.status === 'active' ? 'text-[#047857]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {acc.status === 'active' ? 'Active' : 'Closed'}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-5 sm:justify-end">
                        <p className="font-mono font-tabular text-base font-semibold text-[#0F1E33]">
                          {acc.balance_formatted}
                        </p>
                        <button
                          type="button"
                          onClick={() => void inspectHistoryFor(acc.acc_no)}
                          className="min-h-[40px] rounded-lg border border-[#CBD5E1] px-4 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#F6F7F9]"
                        >
                          History
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 3. Account Transaction History */}
          {activeTab === 'history' && (
            <div className="space-y-6">
              <form
                onSubmit={handleHistorySubmit}
                className="flex flex-col gap-3 rounded-xl border border-[#E2E6EC] bg-white p-5 sm:flex-row"
                noValidate
              >
                <div className="flex-1">
                  <label htmlFor="admin-history-acc" className="sr-only">
                    Account number
                  </label>
                  <input
                    id="admin-history-acc"
                    type="text"
                    inputMode="numeric"
                    value={historyAccNo}
                    onChange={(e) => setHistoryAccNo(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter account number (active or closed)"
                    className="block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono text-base text-[#0F1E33] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="min-h-[44px] rounded-lg bg-[#1E3A5F] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
                >
                  {loading ? 'Loading...' : 'View History'}
                </button>
              </form>

              {historyAccount && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-[#E2E6EC] bg-white px-5 py-4">
                    <div>
                      <p className="text-base font-semibold text-[#0F1E33]">
                        {historyAccount.name} ({historyAccount.acc_no})
                      </p>
                      <p className="text-xs text-[#536478]">
                        {historyAccount.type} · {historyAccount.phone} ·{' '}
                        <span
                          className={`font-semibold ${
                            historyAccount.status === 'active' ? 'text-[#047857]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {historyAccount.status === 'active' ? 'Active' : 'Closed'}
                        </span>
                      </p>
                    </div>
                    <p className="font-mono font-tabular text-base font-semibold text-[#0F1E33]">
                      {historyAccount.balance_formatted}
                    </p>
                  </div>

                  <TransactionTable
                    transactions={historyTxns}
                    loading={loading}
                    emptyMessage="No transactions recorded for this account."
                  />
                </div>
              )}
            </div>
          )}

          {/* 4. Bank Summary */}
          {activeTab === 'summary' && (
            <div>
              {loading || !summary ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="h-24 animate-pulse rounded-xl bg-[#E9EDF2]" />
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-[#E2E6EC] bg-white">
                  <div className="grid grid-cols-1 divide-y divide-[#E2E6EC] sm:grid-cols-2 lg:grid-cols-3">
                    <div className="p-6">
                      <p className="text-xs font-medium text-[#536478]">Total Active Accounts</p>
                      <p className="mt-2 font-mono font-tabular text-3xl font-bold text-[#0F1E33]">
                        {summary.total_accounts}
                      </p>
                    </div>
                    <div className="p-6 sm:border-l sm:border-[#E2E6EC]">
                      <p className="text-xs font-medium text-[#536478]">Savings Accounts</p>
                      <p className="mt-2 font-mono font-tabular text-3xl font-bold text-[#0F1E33]">
                        {summary.savings_count}
                      </p>
                    </div>
                    <div className="p-6 lg:border-l lg:border-[#E2E6EC]">
                      <p className="text-xs font-medium text-[#536478]">Current Accounts</p>
                      <p className="mt-2 font-mono font-tabular text-3xl font-bold text-[#0F1E33]">
                        {summary.current_count}
                      </p>
                    </div>
                    <div className="p-6 sm:border-r sm:border-[#E2E6EC] lg:col-span-2">
                      <p className="text-xs font-medium text-[#536478]">Total Account Balances</p>
                      <p className="mt-2 font-mono font-tabular text-3xl font-bold text-[#1E3A5F]">
                        {summary.total_deposits_formatted}
                      </p>
                    </div>
                    <div className="p-6">
                      <p className="text-xs font-medium text-[#536478]">
                        Total Recorded Transactions
                      </p>
                      <p className="mt-2 font-mono font-tabular text-3xl font-bold text-[#0F1E33]">
                        {summary.total_transactions}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. Apply Monthly Interest */}
          {activeTab === 'interest' && (
            <div className="space-y-6">
              <div className="max-w-xl rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
                <p className="text-sm leading-relaxed text-[#536478]">
                  Credits <strong>1%</strong> interest to every active <strong>Savings</strong>{' '}
                  account and records an <span className="font-medium text-[#0F1E33]">Interest</span>{' '}
                  transaction for each account. Current accounts are not affected.
                </p>

                {summary && (
                  <dl className="mt-5 divide-y divide-[#E2E6EC] border-y border-[#E2E6EC] text-sm">
                    <div className="flex justify-between py-3">
                      <dt className="text-[#536478]">Eligible Savings Accounts</dt>
                      <dd className="font-mono font-tabular font-semibold text-[#0F1E33]">
                        {summary.savings_count}
                      </dd>
                    </div>
                    <div className="flex justify-between py-3">
                      <dt className="text-[#536478]">Interest Rate</dt>
                      <dd className="font-mono font-tabular font-semibold text-[#0F1E33]">
                        {summary.interest_rate_label}
                      </dd>
                    </div>
                  </dl>
                )}

                <button
                  type="button"
                  onClick={() => setInterestDialogOpen(true)}
                  disabled={applyingInterest || (summary !== null && summary.savings_count === 0)}
                  className="mt-6 min-h-[44px] w-full rounded-lg bg-[#1E3A5F] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-50"
                >
                  Apply 1% Interest to Savings Accounts
                </button>
              </div>

              {interestResult && interestResult.updates.length > 0 && (
                <div className="rounded-xl border border-[#E2E6EC] bg-white">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E2E6EC] px-5 py-4">
                    <h2 className="text-sm font-semibold text-[#0F1E33]">
                      Interest Applied ({interestResult.count} account(s))
                    </h2>
                    <p className="font-mono font-tabular text-sm font-semibold text-[#047857]">
                      Total credited: {interestResult.total_interest_formatted}
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-[#E2E6EC] text-left text-sm">
                      <thead className="bg-[#F6F7F9] text-xs font-semibold text-[#536478]">
                        <tr>
                          <th className="px-4 py-3">Account No</th>
                          <th className="px-4 py-3">Name</th>
                          <th className="px-4 py-3 text-right">Interest Added</th>
                          <th className="px-4 py-3 text-right">New Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E6EC]">
                        {interestResult.updates.map((upd) => (
                          <tr key={upd.acc_no}>
                            <td className="px-4 py-3 font-mono font-tabular">{upd.acc_no}</td>
                            <td className="px-4 py-3 font-medium text-[#0F1E33]">{upd.name}</td>
                            <td className="px-4 py-3 text-right font-mono font-tabular text-[#047857]">
                              + {upd.interest_formatted}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-tabular font-medium text-[#0F1E33]">
                              {upd.new_balance_formatted}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      <ConfirmDialog
        open={interestDialogOpen}
        title="Confirm Monthly Interest Application"
        description="This will immediately calculate and add 1% interest to every active Savings account and record a transaction for each."
        details={
          summary
            ? [
                { label: 'Interest Rate', value: '1%' },
                { label: 'Active Savings Accounts', value: String(summary.savings_count) },
              ]
            : undefined
        }
        confirmLabel="Apply Interest Now"
        busy={applyingInterest}
        onConfirm={handleApplyInterest}
        onCancel={() => setInterestDialogOpen(false)}
      />
    </div>
  );
}
