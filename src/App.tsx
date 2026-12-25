import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { AccountRecord, AppView } from './types/banking.ts';
import { HomeView } from './components/HomeView.tsx';
import { RegisterView } from './components/RegisterView.tsx';
import { CustomerLoginView } from './components/CustomerLoginView.tsx';
import { CustomerDashboard } from './components/CustomerDashboard.tsx';
import { AdminAuthView } from './components/AdminAuthView.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AlertBanner } from './components/ui/AlertBanner.tsx';

export default function App() {
  const [view, setView] = useState<AppView>('home');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Tokens stay strictly in memory (never localStorage or sessionStorage)
  const [customerToken, setCustomerToken] = useState<string | null>(null);
  const [customerAccount, setCustomerAccount] = useState<AccountRecord | null>(null);
  const [prefillAccNo, setPrefillAccNo] = useState('');

  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  function navigate(nextView: AppView) {
    setView(nextView);
    setMobileNavOpen(false);
    setBannerNotice(null);
  }

  function handleCustomerLoginSuccess(token: string, account: AccountRecord) {
    setCustomerToken(token);
    setCustomerAccount(account);
    setBannerNotice(null);
    setView('customer-dashboard');
  }

  function handleCustomerLogout(notice?: string) {
    setCustomerToken(null);
    setCustomerAccount(null);
    setBannerNotice(notice ?? null);
    setView('home');
  }

  function handleAdminLoginSuccess(token: string) {
    setAdminToken(token);
    setBannerNotice(null);
    setView('admin-dashboard');
  }

  function handleAdminLogout(notice?: string) {
    setAdminToken(null);
    setBannerNotice(notice ?? null);
    setView('home');
  }

  if (view === 'customer-dashboard' && customerToken && customerAccount) {
    return (
      <CustomerDashboard
        token={customerToken}
        initialAccount={customerAccount}
        onLogout={handleCustomerLogout}
      />
    );
  }

  if (view === 'admin-dashboard' && adminToken) {
    return <AdminDashboard token={adminToken} onLogout={handleAdminLogout} />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F7F9]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[#E2E6EC] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="whitespace-nowrap shrink-0 text-lg font-bold tracking-tight text-[#0F1E33]"
          >
            UET Banking
          </button>

          <nav className="hidden items-center gap-6 text-sm font-medium text-[#536478] md:flex">
            <button
              type="button"
              onClick={() => navigate('home')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F1E33] ${
                view === 'home' ? 'text-[#0F1E33] underline underline-offset-4' : ''
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => navigate('register')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F1E33] ${
                view === 'register' ? 'text-[#0F1E33] underline underline-offset-4' : ''
              }`}
            >
              Open Account
            </button>
            <button
              type="button"
              onClick={() => navigate('admin-auth')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F1E33] ${
                view === 'admin-auth' ? 'text-[#0F1E33] underline underline-offset-4' : ''
              }`}
            >
              Admin
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate('customer-login')}
              className="hidden min-h-[40px] whitespace-nowrap shrink-0 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] md:inline-flex md:items-center"
            >
              Customer Login
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-expanded={mobileNavOpen}
              aria-label="Toggle navigation menu"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#CBD5E1] text-[#0F1E33] md:hidden"
            >
              {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <nav className="border-t border-[#E2E6EC] bg-white px-4 py-3 md:hidden">
            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={() => navigate('home')}
                className="min-h-[44px] rounded-lg px-3 text-left text-sm font-medium text-[#0F1E33] hover:bg-[#F6F7F9]"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => navigate('register')}
                className="min-h-[44px] rounded-lg px-3 text-left text-sm font-medium text-[#0F1E33] hover:bg-[#F6F7F9]"
              >
                Open Account
              </button>
              <button
                type="button"
                onClick={() => navigate('customer-login')}
                className="min-h-[44px] rounded-lg bg-[#1E3A5F] px-3 text-left text-sm font-semibold text-white"
              >
                Customer Login
              </button>
              <button
                type="button"
                onClick={() => navigate('admin-auth')}
                className="min-h-[44px] rounded-lg px-3 text-left text-sm font-medium text-[#0F1E33] hover:bg-[#F6F7F9]"
              >
                Administrator Login
              </button>
            </div>
          </nav>
        )}
      </header>

      <main className="flex-1">
        {bannerNotice && (
          <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
            <AlertBanner variant="info" message={bannerNotice} />
          </div>
        )}

        {view === 'home' && <HomeView onNavigate={navigate} />}
        {view === 'register' && (
          <RegisterView
            onNavigate={navigate}
            onRegisteredForLogin={(accNo) => {
              setPrefillAccNo(accNo);
              navigate('customer-login');
            }}
          />
        )}
        {view === 'customer-login' && (
          <CustomerLoginView
            initialAccNo={prefillAccNo}
            onSuccess={handleCustomerLoginSuccess}
            onNavigate={navigate}
          />
        )}
        {view === 'admin-auth' && (
          <AdminAuthView onSuccess={handleAdminLoginSuccess} onNavigate={navigate} />
        )}
      </main>

      <footer className="border-t border-[#E2E6EC] bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-[#536478] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>Banking Management System · University of Engineering and Technology</p>
          <p>Academic demonstration only — use dummy account details.</p>
        </div>
      </footer>
    </div>
  );
}
