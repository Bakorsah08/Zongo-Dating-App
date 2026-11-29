import React, { useState } from 'react';
import { LEGAL_LINKS } from '../lib/legalLinks';
import { REPORT_REASON_LABELS, type ReportReason, type ReportTarget } from '../services/supabaseReports';

interface ReportSheetProps {
  target: ReportTarget;
  onSubmit: (reason: ReportReason, details: string, alsoBlock: boolean) => Promise<string | null>;
  onClose: () => void;
}

const REASONS_FOR_MEMBERS: ReportReason[] = [
  'fake_profile',
  'spam_or_scam',
  'harassment',
  'sexual_content',
  'underage',
  'hate_or_violence',
  'self_harm',
  'other',
];
const REASONS_FOR_AI: ReportReason[] = ['offensive_ai', 'sexual_content', 'hate_or_violence', 'self_harm', 'other'];

/** Bottom sheet for reporting a member, a message, a photo, a stream or an AI reply. */
const ReportSheet: React.FC<ReportSheetProps> = ({ target, onSubmit, onClose }) => {
  const isAI = target.kind === 'ai_reply' || !target.userId;
  const reasons = isAI ? REASONS_FOR_AI : REASONS_FOR_MEMBERS;
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(!isAI);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const what =
    target.kind === 'ai_reply'
      ? 'this AI reply'
      : target.kind === 'message'
        ? 'this message'
        : target.kind === 'photo'
          ? 'this photo'
          : target.kind === 'live_stream'
            ? 'this live stream'
            : target.userName;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason) return setError('Choose a reason.');
    setBusy(true);
    setError(null);
    const err = await onSubmit(reason, details, alsoBlock && !isAI);
    setBusy(false);
    if (err) setError(err);
    else setSent(true);
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/50" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-3xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        {sent ? (
          <div className="text-center">
            <h2 id="report-title" className="text-lg font-bold">
              Report sent
            </h2>
            <p className="mt-2 text-sm text-zinc-600">
              Thank you. Our moderators review every report{alsoBlock && !isAI ? `, and you won't see ${target.userName} again` : ''}.
              If someone is in immediate danger, contact local emergency services.
            </p>
            <button type="button" onClick={onClose} className="mt-6 w-full rounded-2xl bg-zinc-900 py-3 font-bold text-white">
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void submit(e)}>
            <h2 id="report-title" className="text-lg font-bold">
              Report {what}
            </h2>
            <p className="mt-1 text-sm text-zinc-600">
              {target.userName && target.kind !== 'profile' ? `From ${target.userName}. ` : ''}Your report is anonymous to them.
            </p>
            {target.excerpt && (
              <blockquote className="mt-3 rounded-xl bg-zinc-100 px-3 py-2 text-sm text-zinc-700 line-clamp-4">{target.excerpt}</blockquote>
            )}

            <fieldset className="mt-4 space-y-2">
              <legend className="mb-1 text-xs font-bold uppercase tracking-widest text-zinc-500">Reason</legend>
              {reasons.map((r) => (
                <label
                  key={r}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 text-sm ${
                    reason === r ? 'border-pink-500 bg-pink-50' : 'border-zinc-200'
                  }`}
                >
                  <input
                    type="radio"
                    name="report-reason"
                    value={r}
                    checked={reason === r}
                    onChange={() => setReason(r)}
                    className="h-4 w-4 accent-pink-600"
                  />
                  {REPORT_REASON_LABELS[r]}
                </label>
              ))}
            </fieldset>

            <label htmlFor="report-details" className="mt-4 block text-xs font-bold uppercase tracking-widest text-zinc-500">
              Details (optional)
            </label>
            <textarea
              id="report-details"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="What happened?"
              className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-pink-500"
            />

            {!isAI && (
              <label className="mt-3 flex items-center gap-3 text-sm">
                <input
                  id="report-block"
                  type="checkbox"
                  checked={alsoBlock}
                  onChange={(e) => setAlsoBlock(e.target.checked)}
                  className="h-4 w-4 accent-pink-600"
                />
                Also block {target.userName}
              </label>
            )}

            {reason === 'self_harm' && (
              <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                If you or someone else is in immediate danger, contact local emergency services now.
              </p>
            )}
            {error && (
              <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
                {error}
              </p>
            )}

            <div className="mt-5 flex gap-3">
              <button type="button" onClick={onClose} className="flex-1 rounded-2xl border border-zinc-300 py-3 font-bold">
                Cancel
              </button>
              <button type="submit" disabled={busy || !reason} className="flex-1 rounded-2xl bg-red-600 py-3 font-bold text-white disabled:opacity-40">
                {busy ? 'Sending…' : 'Send report'}
              </button>
            </div>
            {LEGAL_LINKS.guidelines && (
              <p className="mt-4 text-center text-xs text-zinc-500">
                See our{' '}
                <a href={LEGAL_LINKS.guidelines} target="_blank" rel="noopener noreferrer" className="underline">
                  Community Guidelines
                </a>
                .
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  );
};

export default ReportSheet;
