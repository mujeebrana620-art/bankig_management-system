import type { TransactionRecord } from '../../types/banking.ts';

interface TransactionTableProps {
  transactions: TransactionRecord[];
  emptyMessage?: string;
  loading?: boolean;
}

function getAmountTone(type: string): { prefix: string; colorClass: string } {
  if (type === 'Opening' || type === 'Deposit' || type === 'Transfer In' || type === 'Interest') {
    return { prefix: '+', colorClass: 'text-[#047857]' };
  }
  if (type === 'Withdrawal' || type === 'Transfer Out' || type === 'Closed') {
    return { prefix: '−', colorClass: 'text-[#B91C1C]' };
  }
  return { prefix: '', colorClass: 'text-[#0F1E33]' };
}

export function TransactionTable({
  transactions,
  emptyMessage = 'No transactions recorded yet.',
  loading = false,
}: TransactionTableProps) {
  if (loading) {
    return (
      <div className="space-y-2 py-2" aria-busy="true">
        {[1, 2, 3, 4].map((row) => (
          <div key={row} className="h-11 animate-pulse rounded-md bg-[#EEF1F5]" />
        ))}
      </div>
    );
  }

  if (transactions.length === 0) {
    return (
      <div className="rounded-lg border border-[#E2E6EC] bg-[#FAFBFD] px-6 py-10 text-center text-sm text-[#536478]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <>
      {/* Desktop / Tablet Table */}
      <div className="hidden overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white sm:block">
        <table className="min-w-full divide-y divide-[#E2E6EC] text-left text-sm">
          <thead className="bg-[#F6F7F9] text-xs font-semibold text-[#536478]">
            <tr>
              <th className="whitespace-nowrap px-4 py-3">Transaction ID</th>
              <th className="whitespace-nowrap px-4 py-3">Type</th>
              <th className="whitespace-nowrap px-4 py-3 text-right">Amount</th>
              <th className="whitespace-nowrap px-4 py-3 text-right">Balance After</th>
              <th className="whitespace-nowrap px-4 py-3">Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E6EC]">
            {transactions.map((txn) => {
              const tone = getAmountTone(txn.type);
              return (
                <tr key={txn.txn_id} className="transition-colors hover:bg-[#FAFBFD]">
                  <td className="whitespace-nowrap px-4 py-3 font-mono font-tabular text-xs font-medium text-[#0F1E33]">
                    {txn.txn_id}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-[#0F1E33]">
                    {txn.type}
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-3 text-right font-mono font-tabular font-medium ${tone.colorClass}`}
                  >
                    {tone.prefix} {txn.amount_formatted}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-tabular text-[#0F1E33]">
                    {txn.balance_after_formatted}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-[#536478]">{txn.note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked List (Android friendly) */}
      <div className="divide-y divide-[#E2E6EC] rounded-lg border border-[#E2E6EC] bg-white sm:hidden">
        {transactions.map((txn) => {
          const tone = getAmountTone(txn.type);
          return (
            <div key={txn.txn_id} className="px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0F1E33]">{txn.type}</div>
                  <div className="mt-0.5 text-xs text-[#536478]">
                    <span className="font-mono font-tabular">{txn.txn_id}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{txn.note}</span>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className={`font-mono font-tabular text-sm font-semibold ${tone.colorClass}`}>
                    {tone.prefix} {txn.amount_formatted}
                  </div>
                  <div className="mt-0.5 font-mono font-tabular text-xs text-[#536478]">
                    Bal: {txn.balance_after_formatted}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
