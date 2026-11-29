import React, { useCallback, useEffect, useState } from 'react';
import InlineErrorBanner from '../components/InlineErrorBanner';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import {
  listCashoutRequests,
  reviewCashoutRequest,
  type CashoutRequestRow,
  type CashoutStatus,
} from '../services/supabaseAdminData';

/** Creator earnings are stored in points; 100 points = US$1 (same rate as the cash-out screen). */
const EARNINGS_PER_USD = 100;
const usd = (points: number) => `$${(points / EARNINGS_PER_USD).toFixed(2)}`;

const TABS: { id: CashoutStatus | 'all'; label: string }[] = [
  { id: 'pending', label: 'Waiting for review' },
  { id: 'approved', label: 'Approved, not paid' },
  { id: 'paid', label: 'Paid' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'all', label: 'All' },
];

const STATUS_STYLE: Record<CashoutStatus, string> = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  approved: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
  paid: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
  rejected: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-400',
};

function payoutLine(r: CashoutRequestRow): string {
  const d = r.payout_details;
  if (!d) return 'No payout details saved';
  if (d.type === 'bank') return `Bank: ${d.bankName ?? '?'} · ${d.accountName ?? ''} · ${d.accountNumber ?? ''}`;
  return `Mobile money: ${d.provider ?? '?'} · ${d.mobileNumber ?? ''}`;
}

/**
 * Creator cash-out requests. Approve or reject, then mark approved requests as paid once the
 * money has been sent. Rejecting returns the amount to the creator's earnings.
 */
const PayoutPage: React.FC = () => {
  const [tab, setTab] = useState<CashoutStatus | 'all'>('pending');
  const [rows, setRows] = useState<CashoutRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ id: string; decision: 'approve' | 'reject' | 'paid' } | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured()) return;
    setLoading(true);
    setError(null);
    const r = await listCashoutRequests(tab);
    setLoading(false);
    if ('error' in r) setError(r.error);
    else setRows(r.data);
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (row: CashoutRequestRow, decision: 'approve' | 'reject' | 'paid') => {
    setBusyId(row.id);
    setError(null);
    const r = await reviewCashoutRequest(row.id, decision, notes[row.id] ?? '');
    setBusyId(null);
    setConfirming(null);
    if ('error' in r) {
      setError(r.error);
      return;
    }
    setNotice(
      decision === 'reject'
        ? `Rejected. ${usd(row.amount)} went back to ${row.display_name}'s earnings.`
        : decision === 'approve'
          ? `Approved. Send ${usd(row.amount)} to ${row.display_name}, then mark it as paid.`
          : `Marked as paid: ${usd(row.amount)} to ${row.display_name}.`
    );
    void load();
  };

  if (!isSupabaseConfigured()) {
    return (
      <div className="p-8">
        <h1 className="text-3xl font-black text-zinc-900 dark:text-white">Cash-outs</h1>
        <p className="text-zinc-500 mt-2">Cash-out review needs Supabase. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.</p>
      </div>
    );
  }

  const total = rows.reduce((s, r) => s + r.amount, 0);
  const label = { approve: 'Approve', reject: 'Reject', paid: 'Mark as paid' };

  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="text-3xl font-black text-zinc-900 dark:text-white">Cash-outs</h1>
        <p className="text-zinc-500 mt-1 max-w-2xl">
          Creators request cash-outs from their gift earnings. Approve or reject each one. After you send the money by bank or
          mobile money, mark it as paid. Rejecting returns the amount to the creator&apos;s earnings.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 mb-6" role="tablist" aria-label="Cash-out status">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              setNotice(null);
            }}
            className={`px-4 py-2 rounded-xl text-sm font-medium border ${
              tab === t.id
                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-900 dark:border-white'
                : 'border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4">
          <InlineErrorBanner message={error} onRetry={() => void load()} />
        </div>
      )}
      {notice && (
        <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-200">
          {notice}
        </p>
      )}

      <p className="mb-3 text-sm text-zinc-500">
        {loading ? 'Loading…' : `${rows.length} request${rows.length === 1 ? '' : 's'} · ${usd(total)} total`}
      </p>

      <div className="space-y-3">
        {!loading && rows.length === 0 && (
          <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 p-8 text-center text-zinc-500">
            No cash-out requests here.
          </div>
        )}
        {rows.map((r) => (
          <div key={r.id} className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                {r.avatar_url ? (
                  <img src={r.avatar_url} alt="" className="w-11 h-11 rounded-full object-cover" />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                )}
                <div className="min-w-0">
                  <p className="font-bold truncate">{r.display_name}</p>
                  <p className="text-xs text-zinc-500">Requested {new Date(r.created_at).toLocaleString()}</p>
                  <p className="text-xs text-zinc-500 break-all">{payoutLine(r)}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-2xl font-black tabular-nums">{usd(r.amount)}</p>
                <span className={`inline-block mt-1 px-2 py-0.5 rounded-md text-xs font-bold ${STATUS_STYLE[r.status]}`}>{r.status}</span>
              </div>
            </div>

            {r.notes && <p className="mt-3 text-sm text-zinc-500">Note: {r.notes}</p>}

            {(r.status === 'pending' || r.status === 'approved') && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <label htmlFor={`note-${r.id}`} className="sr-only">
                  Note for {r.display_name}
                </label>
                <input
                  id={`note-${r.id}`}
                  placeholder="Note (optional, e.g. transfer reference)"
                  value={notes[r.id] ?? ''}
                  onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                  className="flex-1 min-w-[12rem] px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-sm"
                />
                {confirming?.id === r.id ? (
                  <>
                    <span className="text-sm">
                      {label[confirming.decision]} {usd(r.amount)}?
                    </span>
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => void decide(r, confirming.decision)}
                      className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-bold disabled:opacity-50"
                    >
                      {busyId === r.id ? 'Saving…' : 'Confirm'}
                    </button>
                    <button type="button" onClick={() => setConfirming(null)} className="px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-sm">
                      Cancel
                    </button>
                  </>
                ) : r.status === 'pending' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setConfirming({ id: r.id, decision: 'approve' })}
                      className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirming({ id: r.id, decision: 'reject' })}
                      className="px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-sm font-bold"
                    >
                      Reject
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirming({ id: r.id, decision: 'paid' })}
                    className="px-4 py-2 rounded-xl bg-sky-600 text-white text-sm font-bold"
                  >
                    Mark as paid
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default PayoutPage;
