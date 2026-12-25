import { AlertCircle, CheckCircle2 } from 'lucide-react';

interface AlertBannerProps {
  variant: 'success' | 'error' | 'info';
  message: string;
}

export function AlertBanner({ variant, message }: AlertBannerProps) {
  const styles =
    variant === 'success'
      ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
      : variant === 'error'
        ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
        : 'bg-[#F1F5F9] border-[#CBD5E1] text-[#1E3A5F]';

  const label = variant === 'success' ? 'Success' : variant === 'error' ? 'Error' : 'Notice';

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm leading-relaxed ${styles}`}
    >
      {variant === 'success' ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <div className="min-w-0">
        <span className="font-semibold">{label}: </span>
        <span>{message}</span>
      </div>
    </div>
  );
}
