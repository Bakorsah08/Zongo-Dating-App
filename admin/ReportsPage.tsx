import React, { useCallback, useEffect, useState } from 'react';
import InlineErrorBanner from '../components/InlineErrorBanner';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { REPORT_REASON_LABELS, type ReportReason } from '../services/supabaseReports';
import { listReports, resolveReport, type AdminReportRow, type ReportStatus } from '../services/supabaseAdminData';

const TABS: { id: ReportStatus | 'all'; label: string }[] = [
  { id: 'open', label: 'To review' },
  { id: 'actioned', label: 'Actioned' },
  { id: 'dismissed', label: 'Dismissed' },
  { id: 'all', label: 'All' },
];

const KIND_LABEL: Record<AdminReportRow['target_kind'], string> = {
  profile: 'Profile',
  message: 'Message',
  photo: 'Photo',
  ai_reply: 'AI reply',
  live_stream: 'Live stream',
};

/** Reasons that need attention first. */
const URGENT = new Set(['underage', 'self_harm', 'hate_or_violence']);

/**
 * Moderation queue for user reports. Oldest open reports first. Banning a member signs them
 * out for good and closes every open report about them.
 */
const ReportsPage: React.FC = () => {
  const [tab, setTab] = useState<ReportStatus | 'all'>('open');
  const [rows, setRows] = useState<AdminReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmBan, setConfirmBan] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured()) return;
    setLoading(true);
    setError(null);
    const r = await listReports(tab);
    setLoading(false);
    if ('error' in r) setError(r.error);
    else setRows(r.data);
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (row: AdminReportRow, outcome: 'actioned' | 'dismissed', ban: boolean) => {
    setBusyId(row.id);
    setError(null);
    const r = await resolveReport(row.id, outcome, notes[row.id] ?? '', ban);
    setBusyId(null);
    setConfirmBan(null);
    if ('error' in r) {
      setError(r.error);
      return;
    }
    const who = row.reported?.display_name ?? 'the member';
    setNotice(
      r.data.banned
        ? `${who} is banned and all open reports about them are closed.`
        : outcome === 'actioned'
          ? 'Marked as actioned.'
          : 'Report dismissed.'
    );
    void load();
  };

  if (!isSupabaseConfigured()) {
    return (
      <div className="p-8">
        <h1 className="text-3xl font-black text-zinc-900 dark:text-white">Reports</h1>
        <p className="text-zinc-500 mt-2">Reports need Supabase. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.</p>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-4xl">
      <div className="mb-6">
        <h1 className="text-3xl font-black text-zinc-900 dark:text-white">Reports</h1>
        <p className="text-zinc-500 mt-1 max-w-2xl">
          What members reported about profiles, messages, photos and AI replies. Review the oldest first; reports about
          possible minors, self-harm and threats are flagged.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 mb-6" role="tablist" aria-label="Report status">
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
      <p className="mb-3 text-sm text-zinc-500">{loading ? 'Loading…' : `${rows.length} report${rows.length === 1 ? '' : 's'}`}</p>

      <div className="space-y-3">
        {!loading && rows.length === 0 && (
          <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 p-8 text-center text-zinc-500">
            {tab === 'open' ? 'Nothing to review.' : 'No reports here.'}
          </div>
        )}
        {rows.map((r) => {
          const urgent = URGENT.has(r.reason);
          const reasonLabel = REPORT_REASON_LABELS[r.reason as ReportReason] ?? r.reason;
          return (
            <div
              key={r.id}
              className={`bg-white dark:bg-zinc-900 border rounded-2xl p-5 ${
                urgent && r.status === 'open' ? 'border-red-400 dark:border-red-700' : 'border-zinc-200 dark:border-zinc-800'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-xs font-bold">{KIND_LABEL[r.target_kind]}</span>
                    <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${urgent ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'}`}>
                      {reasonLabel}
                    </span>
                    {r.status !== 'open' && <span className="text-xs text-zinc-500">{r.status}</span>}
                  </div>
                  <p className="mt-2 font-bold">
                    {r.reported ? `${r.reported.display_name}, ${r.reported.age}` : r.target_kind === 'ai_reply' || !r.reported_user_id ? `AI companion ${r.target_ref ?? ''}` : 'Deleted account'}
                    {r.reported_banned && <span className="ml-2 text-xs font-bold text-red-600">Banned</span>}
                  </p>
                  {r.reported_user_id && (
                    <p className="text-xs text-zinc-500">
                      {r.reported_total_reports} report{r.reported_total_reports === 1 ? '' : 's'} in total · ID {r.reported_user_id}
                    </p>
                  )}
                </div>
                <p className="text-xs text-zinc-500 text-right">
                  {new Date(r.created_at).toLocaleString()}
                  <br />
                  from {r.reporter?.display_name ?? 'a deleted account'}
                </p>
              </div>

              {r.target_excerpt && (
                <blockquote className="mt-3 rounded-xl bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-sm whitespace-pre-wrap break-words">
                  {r.target_kind === 'photo' && /^https?:/.test(r.target_excerpt) ? (
                    <a href={r.target_excerpt} target="_blank" rel="noopener noreferrer" className="underline">
                      Open reported photo
                    </a>
                  ) : (
                    r.target_excerpt
                  )}
                </blockquote>
              )}
              {r.details && <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">“{r.details}”</p>}
              {r.resolution && <p className="mt-2 text-sm text-zinc-500">Moderator note: {r.resolution}</p>}

              {r.status === 'open' && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <label htmlFor={`rnote-${r.id}`} className="sr-only">
                    Moderator note
                  </label>
                  <input
                    id={`rnote-${r.id}`}
                    placeholder="Note (optional)"
                    value={notes[r.id] ?? ''}
                    onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                    className="flex-1 min-w-[12rem] px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-sm"
                  />
                  {confirmBan === r.id ? (
                    <>
                      <span className="text-sm">Ban {r.reported?.display_name ?? 'this member'} permanently?</span>
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => void act(r, 'actioned', true)}
                        className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-bold disabled:opacity-50"
                      >
                        {busyId === r.id ? 'Banning…' : 'Yes, ban'}
                      </button>
                      <button type="button" onClick={() => setConfirmBan(null)} className="px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-sm">
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      {r.reported_user_id && !r.reported_banned && (
                        <button type="button" onClick={() => setConfirmBan(r.id)} className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-bold">
                          Ban member
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => void act(r, 'actioned', false)}
                        className="px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-sm font-bold"
                      >
                        Mark actioned
                      </button>
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => void act(r, 'dismissed', false)}
                        className="px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-sm"
                      >
                        Dismiss
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ReportsPage;
