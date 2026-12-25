import { useState, type FormEvent } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import type { AccountRecord, AppView } from '../types/banking.ts';
import { AlertBanner } from './ui/AlertBanner.tsx';

interface CustomerLoginViewProps {
  initialAccNo?: string;
  onSuccess: (token: string, account: AccountRecord) => void;
  onNavigate: (view: AppView) => void;
}

export function CustomerLoginView({
  initialAccNo = '',
  onSuccess,
  onNavigate,
}: CustomerLoginViewProps) {
  const [accNo, setAccNo] = useState(initialAccNo);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const data = await apiRequest<{ token: string; account: AccountRecord }>(
        '/api/customer/login',
        {
          method: 'POST',
          body: { acc_no: accNo, pin },
        },
      );
      onSuccess(data.token, data.account);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.');
      setPin('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10 sm:px-6 sm:py-16">
      <div className="rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
        <p className="text-xs font-semibold text-[#536478]">Customer Access</p>
        <h1 className="mt-1.5 text-2xl font-bold text-[#0F1E33]">Customer Login</h1>
        <p className="mt-1.5 text-sm text-[#536478]">
          Enter your account number and 4-digit PIN. Up to 3 incorrect attempts are allowed before a
          short security pause.
        </p>

        {error && (
          <div className="mt-5">
            <AlertBanner variant="error" message={error} />
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
          <div>
            <label htmlFor="login-acc-no" className="block text-sm font-medium text-[#0F1E33]">
              Account Number
            </label>
            <input
              id="login-acc-no"
              type="text"
              inputMode="numeric"
              required
              value={accNo}
              onChange={(e) => setAccNo(e.target.value.replace(/\D/g, ''))}
              placeholder="e.g. 1001"
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 font-mono font-tabular text-base text-[#0F1E33] placeholder:text-[#94A3B8] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
            />
          </div>

          <div>
            <label htmlFor="login-pin" className="block text-sm font-medium text-[#0F1E33]">
              4-Digit PIN
            </label>
            <input
              id="login-pin"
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

          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full rounded-lg bg-[#1E3A5F] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F] disabled:opacity-60"
          >
            {busy ? 'Signing In...' : 'Login'}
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
            onClick={() => onNavigate('register')}
            className="font-semibold text-[#1E3A5F] hover:underline"
          >
            Open New Account
          </button>
        </div>
      </div>
    </div>
  );
}
