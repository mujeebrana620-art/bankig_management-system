import { useState, type FormEvent } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import type { AccountRecord, AppView } from '../types/banking.ts';
import { AlertBanner } from './ui/AlertBanner.tsx';

interface RegisterViewProps {
  onNavigate: (view: AppView) => void;
  onRegisteredForLogin: (accNo: string) => void;
}

export function RegisterView({ onNavigate, onRegisteredForLogin }: RegisterViewProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [type, setType] = useState<'Savings' | 'Current'>('Savings');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [openingDeposit, setOpeningDeposit] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdAccount, setCreatedAccount] = useState<AccountRecord | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const data = await apiRequest<{ account: AccountRecord; message: string }>('/api/register', {
        method: 'POST',
        body: {
          name,
          phone,
          type,
          pin,
          confirm_pin: confirmPin,
          opening_deposit: openingDeposit,
        },
      });
      setCreatedAccount(data.account);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (createdAccount) {
    return (
      <div className="mx-auto w-full max-w-lg px-4 py-10 sm:px-6 sm:py-16">
        <div className="rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
          <p className="text-xs font-semibold text-[#047857]">Registration Complete</p>
          <h1 className="mt-2 text-2xl font-bold text-[#0F1E33]">Account Created Successfully</h1>
          <p className="mt-2 text-sm text-[#536478]">
            Save your generated account number. You will need it with your 4-digit PIN to sign in.
          </p>

          <div className="mt-6 rounded-lg border border-[#E2E6EC] bg-[#F6F7F9] p-5 text-center">
            <p className="text-xs font-medium text-[#536478]">Your Account Number</p>
            <p className="mt-1 font-mono font-tabular text-4xl font-bold tracking-wide text-[#1E3A5F]">
              {createdAccount.acc_no}
            </p>
          </div>

          <dl className="mt-6 divide-y divide-[#E2E6EC] border-y border-[#E2E6EC] text-sm">
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-[#536478]">Account Holder</dt>
              <dd className="font-medium text-[#0F1E33]">{createdAccount.name}</dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-[#536478]">Phone Number</dt>
              <dd className="font-mono font-tabular text-[#0F1E33]">{createdAccount.phone}</dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-[#536478]">Account Type</dt>
              <dd className="font-medium text-[#0F1E33]">{createdAccount.type}</dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-[#536478]">Opening Balance</dt>
              <dd className="font-mono font-tabular font-semibold text-[#0F1E33]">
                {createdAccount.balance_formatted}
              </dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => onRegisteredForLogin(createdAccount.acc_no)}
              className="min-h-[44px] flex-1 rounded-lg bg-[#1E3A5F] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#162C49]"
            >
              Go to Customer Login
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatedAccount(null);
                setName('');
                setPhone('');
                setPin('');
                setConfirmPin('');
                setOpeningDeposit('');
              }}
              className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-5 py-2.5 text-sm font-medium text-[#0F1E33] transition-colors hover:bg-[#F6F7F9]"
            >
              Open Another
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
        <p className="text-xs font-semibold text-[#536478]">Customer Registration</p>
        <h1 className="mt-1.5 text-2xl font-bold text-[#0F1E33]">Open a New Account</h1>
        <p className="mt-1.5 text-sm text-[#536478]">
          All fields follow the original Banking Management System validation rules. For academic
          demonstration use dummy data only.
        </p>

        {error && (
          <div className="mt-5">
            <AlertBanner variant="error" message={error} />
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
          <div>
            <label htmlFor="reg-name" className="block text-sm font-medium text-[#0F1E33]">
              Full Name
            </label>
            <input
              id="reg-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Ali Raza"
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-base text-[#0F1E33] placeholder:text-[#94A3B8] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
            />
            <p className="mt-1 text-xs text-[#536478]">Letters and spaces only.</p>
          </div>

          <div>
            <label htmlFor="reg-phone" className="block text-sm font-medium text-[#0F1E33]">
              Phone Number
            </label>
            <input
              id="reg-phone"
              type="tel"
              inputMode="numeric"
              maxLength={11}
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
              placeholder="03001234567"
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono text-base text-[#0F1E33] placeholder:text-[#94A3B8] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
            />
            <p className="mt-1 text-xs text-[#536478]">Exactly 11 digits starting with 03.</p>
          </div>

          <div>
            <span className="block text-sm font-medium text-[#0F1E33]">Account Type</span>
            <div className="mt-1.5 grid grid-cols-2 gap-3" role="radiogroup" aria-label="Account Type">
              {(['Savings', 'Current'] as const).map((option) => {
                const selected = type === option;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setType(option)}
                    className={`min-h-[64px] rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F] ${
                      selected
                        ? 'border-[#1E3A5F] bg-[#F1F5FA] text-[#0F1E33]'
                        : 'border-[#CBD5E1] bg-white text-[#536478] hover:bg-[#FAFBFD]'
                    }`}
                  >
                    <div className="text-sm font-semibold text-[#0F1E33]">{option}</div>
                    <div className="mt-0.5 text-xs text-[#536478]">
                      {option === 'Savings' ? 'Min Rs. 500 · 1% interest' : 'Min Rs. 0 · No interest'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="reg-pin" className="block text-sm font-medium text-[#0F1E33]">
                4-Digit PIN
              </label>
              <input
                id="reg-pin"
                type="password"
                inputMode="numeric"
                maxLength={4}
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono text-base tracking-widest text-[#0F1E33] placeholder:text-[#94A3B8] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
              />
            </div>

            <div>
              <label htmlFor="reg-pin-confirm" className="block text-sm font-medium text-[#0F1E33]">
                Confirm PIN
              </label>
              <input
                id="reg-pin-confirm"
                type="password"
                inputMode="numeric"
                maxLength={4}
                required
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono text-base tracking-widest text-[#0F1E33] placeholder:text-[#94A3B8] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-deposit" className="block text-sm font-medium text-[#0F1E33]">
              Opening Deposit (Rs.)
            </label>
            <input
              id="reg-deposit"
              type="text"
              inputMode="decimal"
              required
              value={openingDeposit}
              onChange={(e) => setOpeningDeposit(e.target.value)}
              placeholder={type === 'Savings' ? '500.00' : '1000.00'}
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono font-tabular text-base text-[#0F1E33] placeholder:text-[#94A3B8] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
            />
            <p className="mt-1 text-xs text-[#536478]">
              {type === 'Savings'
                ? 'Minimum Rs. 500.00 · Maximum Rs. 1,000,000.00.'
                : 'Must be greater than Rs. 0.00 · Maximum Rs. 1,000,000.00.'}
            </p>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full rounded-lg bg-[#1E3A5F] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F] disabled:opacity-60"
          >
            {busy ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-[#E2E6EC] pt-5 text-sm">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="font-medium text-[#536478] hover:text-[#0F1E33]"
          >
            Back to Home
          </button>
          <button
            type="button"
            onClick={() => onNavigate('customer-login')}
            className="font-semibold text-[#1E3A5F] hover:underline"
          >
            Already have an account? Login
          </button>
        </div>
      </div>
    </div>
  );
}
