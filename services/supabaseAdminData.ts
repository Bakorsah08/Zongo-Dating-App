import type { BadgeInfo, Gift, MonetizationSettings, PayoutDetails } from '../types';
import { getSupabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { trackFailure } from './monitoring';

/** Client for the `admin-data` Edge Function. Every call is checked against admin_roles server-side. */

export type AdminStats = {
  totalUsers: number;
  newUsers7d: number;
  onlineUsers: number;
  liveUsers: number;
  vipUsers: number;
  tokensInCirculation: number;
  tokensPurchased: number;
  purchaseCount: number;
  creatorEarnings: number;
  creatorPaidOut: number;
  pendingCashouts: number;
  pendingCashoutAmount: number;
};

export type AdminUserRow = {
  id: string;
  display_name: string;
  email: string | null;
  age: number;
  gender: 'male' | 'female' | null;
  location: string;
  avatar_url: string;
  badge_tier: string;
  is_online: boolean;
  is_live: boolean;
  is_ai: boolean;
  created_at: string;
  token_balance: number;
  earnings: number;
  transferred_out: number;
};

export type PlatformSettingsRow = {
  monetization: Partial<MonetizationSettings>;
  gifts: Gift[];
  badges: BadgeInfo[];
  updated_at: string;
};

export type CashoutStatus = 'pending' | 'approved' | 'paid' | 'rejected';

export type CashoutRequestRow = {
  id: string;
  user_id: string;
  display_name: string;
  avatar_url: string;
  amount: number;
  status: CashoutStatus;
  notes: string | null;
  created_at: string;
  reviewed_at: string | null;
  payout_details: PayoutDetails | null;
};

export type AdminResult<T> = { ok: true; data: T } | { ok: false; error: string };

const ERROR_TEXT: Record<string, string> = {
  forbidden: 'Your admin role is not allowed to do this.',
  unauthorized: 'Your session has expired. Sign in again.',
  reason_required: 'Add a reason for this change.',
  invalid_amount: 'Enter a whole number of tokens that is not zero.',
  insufficient_or_missing_wallet: 'That would take the balance below zero.',
  invalid_transition: 'This request has already been handled.',
  invalid_monetization: 'Some monetization values are not valid.',
  invalid_gifts: 'Each gift needs a unique ID and a token value of at least 1.',
  invalid_badges: 'Badge settings are not valid.',
  cannot_ban_admin: 'Admins cannot be banned here. Remove their admin role first.',
};

async function call<T>(action: string, payload: Record<string, unknown> = {}): Promise<AdminResult<T>> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase is not configured.' };
  const { data, error } = await getSupabase().functions.invoke('admin-data', { body: { action, ...payload } });
  if (error) {
    trackFailure('rpc', `admin_data_${action}`, error);
    let code = '';
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') code = String(((await ctx.json()) as { error?: string }).error ?? '');
    } catch {
      // Response body was not JSON.
    }
    return { ok: false, error: ERROR_TEXT[code] ?? 'The admin service did not respond. Try again.' };
  }
  const body = data as ({ ok?: boolean; error?: string } & Record<string, unknown>) | null;
  if (!body?.ok) {
    const code = body?.error ?? 'unknown';
    return { ok: false, error: ERROR_TEXT[code] ?? `Request failed (${code}).` };
  }
  return { ok: true, data: body as unknown as T };
}

export async function fetchAdminStats(): Promise<AdminResult<AdminStats>> {
  const r = await call<{ stats: AdminStats }>('stats');
  return 'error' in r ? r : { ok: true, data: r.data.stats };
}

export async function listAdminUsers(opts: {
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<AdminResult<{ users: AdminUserRow[]; total: number }>> {
  return call('list_users', opts);
}

export async function updateAdminUser(
  userId: string,
  patch: { badge_tier?: string; display_name?: string; bio?: string }
): Promise<AdminResult<unknown>> {
  return call('update_user', { user_id: userId, ...patch });
}

export async function adjustUserTokens(userId: string, delta: number, reason: string): Promise<AdminResult<unknown>> {
  return call('adjust_tokens', { user_id: userId, delta, reason });
}

export async function fetchAdminSettings(): Promise<AdminResult<PlatformSettingsRow | null>> {
  const r = await call<{ settings: PlatformSettingsRow | null }>('get_settings');
  return 'error' in r ? r : { ok: true, data: r.data.settings };
}

export async function saveAdminSettings(patch: {
  monetization?: MonetizationSettings;
  gifts?: Gift[];
  badges?: BadgeInfo[];
}): Promise<AdminResult<PlatformSettingsRow>> {
  const r = await call<{ settings: PlatformSettingsRow }>('save_settings', patch);
  return 'error' in r ? r : { ok: true, data: r.data.settings };
}

export async function listCashoutRequests(status: CashoutStatus | 'all'): Promise<AdminResult<CashoutRequestRow[]>> {
  const r = await call<{ requests: CashoutRequestRow[] }>('list_cashouts', { status });
  return 'error' in r ? r : { ok: true, data: r.data.requests };
}

export async function reviewCashoutRequest(
  requestId: string,
  decision: 'approve' | 'reject' | 'paid',
  notes: string
): Promise<AdminResult<unknown>> {
  return call('review_cashout', { request_id: requestId, decision, notes });
}

export type ReportStatus = 'open' | 'actioned' | 'dismissed';

export type AdminReportRow = {
  id: string;
  reporter_id: string;
  reported_user_id: string | null;
  target_kind: 'profile' | 'message' | 'photo' | 'ai_reply' | 'live_stream';
  target_ref: string | null;
  target_excerpt: string | null;
  reason: string;
  details: string | null;
  status: ReportStatus;
  resolution: string | null;
  created_at: string;
  reviewed_at: string | null;
  reporter: { id: string; display_name: string; avatar_url: string } | null;
  reported: { id: string; display_name: string; avatar_url: string; age: number } | null;
  reported_total_reports: number;
  reported_banned: boolean;
};

export async function listReports(status: ReportStatus | 'all'): Promise<AdminResult<AdminReportRow[]>> {
  const r = await call<{ reports: AdminReportRow[] }>('list_reports', { status });
  return 'error' in r ? r : { ok: true, data: r.data.reports };
}

export async function resolveReport(
  reportId: string,
  outcome: 'actioned' | 'dismissed',
  note: string,
  ban: boolean
): Promise<AdminResult<{ banned: boolean }>> {
  return call('resolve_report', { report_id: reportId, outcome, note, ban });
}
