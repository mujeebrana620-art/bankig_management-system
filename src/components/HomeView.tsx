import { useState } from 'react';
import type { AppView } from '../types/banking.ts';

interface HomeViewProps {
  onNavigate: (view: AppView) => void;
}

const HERO_IMAGE_SRC = '/src/assets/images/hero_banking_architecture_1798210278804.jpg';

const BANK_RULES = [
  { label: 'First Account Number', value: '1001' },
  { label: 'Savings Minimum Balance', value: 'Rs. 500.00' },
  { label: 'Savings Interest Rate', value: '1%' },
  { label: 'Maximum Transaction', value: 'Rs. 1,000,000' },
];

export function HomeView({ onNavigate }: HomeViewProps) {
  const [heroFailed, setHeroFailed] = useState(false);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12 lg:py-16">
      {/* Split Hero */}
      <section className="grid items-stretch gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="flex flex-col justify-center lg:col-span-6">
          <p className="text-xs font-semibold tracking-wide text-[#536478]">
            University of Engineering and Technology
          </p>
          <h1
            className="mt-3 text-4xl font-bold tracking-tight text-[#0F1E33] sm:text-5xl"
            style={{ textWrap: 'balance' }}
          >
            Banking Management System
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-[#536478]">
            Web interface for the four-member academic Python banking project. Open Savings or
            Current accounts, manage deposits, withdrawals, and transfers, inspect statements, and
            run administrator reports using the original project rules.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <button
              type="button"
              onClick={() => onNavigate('register')}
              className="min-h-[44px] whitespace-nowrap rounded-lg bg-[#1E3A5F] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F]"
            >
              Open Account
            </button>
            <button
              type="button"
              onClick={() => onNavigate('customer-login')}
              className="min-h-[44px] whitespace-nowrap rounded-lg border border-[#CBD5E1] bg-white px-6 py-3 text-sm font-semibold text-[#0F1E33] transition-colors hover:bg-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F]"
            >
              Customer Login
            </button>
            <button
              type="button"
              onClick={() => onNavigate('admin-auth')}
              className="min-h-[44px] whitespace-nowrap rounded-lg px-4 py-3 text-sm font-medium text-[#1E3A5F] underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F]"
            >
              Administrator Login
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative h-64 w-full overflow-hidden rounded-xl border border-[#E2E6EC] bg-[#1E3A5F] sm:h-80 lg:h-full lg:min-h-[360px]">
            {!heroFailed ? (
              <img
                src={HERO_IMAGE_SRC}
                alt="Modern university banking hall courtyard in daylight"
                referrerPolicy="no-referrer"
                onError={() => setHeroFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-end bg-gradient-to-br from-[#0F1E33] via-[#1E3A5F] to-[#31547F] p-8 text-white">
                <div>
                  <p className="text-sm font-medium text-white/80">Academic Banking Ledger</p>
                  <p className="mt-1 text-2xl font-semibold">Savings · Current · Admin</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Preserved Project Rules Strip */}
      <section className="mt-12 rounded-xl border border-[#E2E6EC] bg-white">
        <div className="grid grid-cols-1 divide-y divide-[#E2E6EC] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          {BANK_RULES.map((rule, index) => (
            <div
              key={rule.label}
              className={`px-6 py-5 ${index === 1 || index === 3 ? 'sm:border-l sm:border-[#E2E6EC] lg:border-l-0' : ''} ${
                index >= 2 ? 'sm:border-t sm:border-[#E2E6EC] lg:border-t-0' : ''
              }`}
            >
              <p className="text-xs font-medium text-[#536478]">{rule.label}</p>
              <p className="mt-1 font-mono font-tabular text-xl font-semibold text-[#0F1E33]">
                {rule.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Three Entry Options */}
      <section className="mt-12 grid gap-6 md:grid-cols-3">
        <div className="flex flex-col justify-between rounded-xl border border-[#E2E6EC] bg-white p-6">
          <div>
            <p className="text-xs font-semibold text-[#536478]">01. Registration</p>
            <h2 className="mt-2 text-lg font-semibold text-[#0F1E33]">Open a New Account</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#536478]">
              Create a Savings or Current account with an 11-digit 03 phone number, a 4-digit PIN,
              and an opening deposit. Account numbers are assigned sequentially starting at 1001.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('register')}
            className="mt-6 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-4 py-2.5 text-sm font-semibold text-[#0F1E33] transition-colors hover:bg-[#F6F7F9]"
          >
            Register Account
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-[#E2E6EC] bg-white p-6">
          <div>
            <p className="text-xs font-semibold text-[#536478]">02. Customer Portal</p>
            <h2 className="mt-2 text-lg font-semibold text-[#0F1E33]">Customer Login</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#536478]">
              Sign in with your account number and 4-digit PIN to check balance, deposit, withdraw,
              transfer money, view mini statements, change PIN, or close your account.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('customer-login')}
            className="mt-6 min-h-[44px] w-full rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#162C49]"
          >
            Sign In as Customer
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-[#E2E6EC] bg-white p-6">
          <div>
            <p className="text-xs font-semibold text-[#536478]">03. Administration</p>
            <h2 className="mt-2 text-lg font-semibold text-[#0F1E33]">Administrator Portal</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#536478]">
              Review all registered accounts, search by account number or name, inspect full
              transaction history, view the bank summary, and apply 1% interest to Savings accounts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('admin-auth')}
            className="mt-6 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-4 py-2.5 text-sm font-semibold text-[#0F1E33] transition-colors hover:bg-[#F6F7F9]"
          >
            Administrator Login
          </button>
        </div>
      </section>
    </div>
  );
}
