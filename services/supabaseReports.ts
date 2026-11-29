import { getSupabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { trackFailure } from './monitoring';

export type ReportKind = 'profile' | 'message' | 'photo' | 'ai_reply' | 'live_stream';
export type ReportReason =
  | 'fake_profile'
  | 'spam_or_scam'
  | 'harassment'
  | 'sexual_content'
  | 'underage'
  | 'hate_or_violence'
  | 'self_harm'
  | 'offensive_ai'
  | 'other';

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  fake_profile: 'Fake profile or impersonation',
  spam_or_scam: 'Spam, scam or asking for money',
  harassment: 'Harassment or bullying',
  sexual_content: 'Nudity or sexual content',
  underage: 'Might be under 18',
  hate_or_violence: 'Hate speech, threats or violence',
  self_harm: 'Self-harm or suicide',
  offensive_ai: 'Harmful or offensive AI reply',
  other: 'Something else',
};

export type ReportTarget = {
  kind: ReportKind;
  /** Member being reported (a profile id), or null for an AI companion. */
  userId: string | null;
  userName: string;
  /** Message id, photo URL, AI companion id or stream id. */
  ref?: string;
  /** Text being reported (message or AI reply), kept with the report for moderators. */
  excerpt?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function submitReport(
  reporterId: string,
  target: ReportTarget,
  reason: ReportReason,
  details: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isSupabaseConfigured()) return { ok: true };
  const { error } = await getSupabase()
    .from('user_reports')
    .insert({
      reporter_id: reporterId,
      reported_user_id: target.userId && UUID.test(target.userId) ? target.userId : null,
      target_kind: target.kind,
      target_ref: target.ref?.slice(0, 200) ?? (target.userId && !UUID.test(target.userId) ? target.userId : null),
      target_excerpt: target.excerpt?.slice(0, 1000) ?? null,
      reason,
      details: details.trim().slice(0, 1000) || null,
    });
  if (error) {
    trackFailure('rpc', 'submit_report', error);
    if (String(error.message).includes('report_rate_limited')) {
      return { ok: false, error: 'You have sent a lot of reports in the last hour. Try again later.' };
    }
    return { ok: false, error: 'Your report could not be sent. Check your connection and try again.' };
  }
  return { ok: true };
}
