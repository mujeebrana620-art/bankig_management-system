import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import type { AppView } from '../types/banking.ts';
import { AlertBanner } from './ui/AlertBanner.tsx';

interface AdminAuthViewProps {
  onSuccess: (token: string) => void;
  onNavigate: (view: AppView) => void;
}

export function AdminAuthView({ onSuccess, onNavigate }: AdminAuthViewProps) {
  const [mode, setMode] = useState<'loading' | 'login' | 'setup_required'>('loading');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ configured: boolean; mode: 'env' | 'db' | 'setup_required' }>('/api/admin/status')
      .then((res) => {
        if (!active) return;
        setMode(res.mode === 'setup_required' ? 'setup_required' : 'login');
      })
      .catch(() => {
        if (!active) return;
        setMode('login');
        setError('Could not verify administrator configuration. Please try again.');
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const data = await apiRequest<{ token: string }>('/api/admin/login', {
        method: 'POST',
        body: { password },
      });
      onSuccess(data.token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  async function handleSetup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const data = await apiRequest<{ token: string }>('/api/admin/setup', {
        method: 'POST',
        body: { password, confirm_password: confirmPassword },
      });
      onSuccess(data.token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save administrator password.');
    } finally {
      setBusy(false);
    }
  }

  if (mode === 'loading') {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16">
        <div className="h-64 animate-pulse rounded-xl border border-[#E2E6EC] bg-white" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10 sm:px-6 sm:py-16">
      <div className="rounded-xl border border-[#E2E6EC] bg-white p-6 sm:p-8">
        <p className="text-xs font-semibold text-[#536478]">
          {mode === 'setup_required' ? 'First-Run Setup' : 'Administration'}
        </p>
        <h1 className="mt-1.5 text-2xl font-bold text-[#0F1E33]">
          {mode === 'setup_required' ? 'Set Administrator Password' : 'Administrator Login'}
        </h1>
        <p className="mt-1.5 text-sm text-[#536478]">
          {mode === 'setup_required'
            ? 'No administrator password is set yet. Create one now to protect the administrator dashboard. It is stored securely as a salted hash.'
            : 'Enter the administrator password to access accounts, searches, transaction history, bank summary, and interest controls.'}
        </p>

        {error && (
          <div className="mt-5">
            <AlertBanner variant="error" message={error} />
          </div>
        )}

        <form
          onSubmit={mode === 'setup_required' ? handleSetup : handleLogin}
          className="mt-6 space-y-5"
          noValidate
        >
          <div>
            <label htmlFor="admin-password" className="block text-sm font-medium text-[#0F1E33]">
              {mode === 'setup_required' ? 'New Administrator Password' : 'Administrator Password'}
            </label>
            <input
              id="admin-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'setup_required' ? 'At least 6 characters' : 'Enter password'}
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-base text-[#0F1E33] placeholder:text-[#94A3B8] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
            />
          </div>

          {mode === 'setup_required' && (
            <div>
              <label
                htmlFor="admin-password-confirm"
                className="block text-sm font-medium text-[#0F1E33]"
              >
                Confirm Administrator Password
              </label>
              <input
                id="admin-password-confirm"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-base text-[#0F1E33] placeholder:text-[#94A3B8] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full rounded-lg bg-[#1E3A5F] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F] disabled:opacity-60"
          >
            {busy
              ? 'Please wait...'
              : mode === 'setup_required'
                ? 'Save Password & Enter'
                : 'Sign In as Administrator'}
          </button>
        </form>

        <div className="mt-6 border-t border-[#E2E6EC] pt-5 text-sm">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="font-medium text-[#536478] hover:text-[#0F1E33]"
          >
            Back to Home
          </button>
        </div>
      </div>
    </div>
  );
}
