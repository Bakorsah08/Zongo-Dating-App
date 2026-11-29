import type { UserAdSubmission } from '../types';
import type { UserAdSubmissionRow } from '../models/supabase';
import { SupabaseTable } from '../models/supabase';
import { getSupabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { devError } from '../lib/devLog';

function rowToSubmission(row: UserAdSubmissionRow): UserAdSubmission {
  return {
    id: row.id,
    userId: row.user_id,
    status: row.status,
    title: row.title,
    subtitle: row.subtitle,
    badgeLabel: row.badge_label,
    imageUrl: row.image_url,
    imageDataUrl: row.image_data_url,
    backgroundColor: row.background_color,
    linkUrl: row.link_url,
    displayDurationSec: row.display_duration_sec,
    durationDays: row.duration_days,
    tokensPaid: row.tokens_paid,
    createdAt: new Date(row.created_at).getTime(),
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).getTime() : undefined,
    carouselAdId: row.carousel_ad_id ?? undefined,
  };
}

export async function fetchUserAdSubmissionsFromDb(userId: string): Promise<UserAdSubmission[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await getSupabase()
    .from(SupabaseTable.userAdSubmissions)
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) {
    devError('fetchUserAdSubmissionsFromDb', error);
    return [];
  }
  return ((data ?? []) as UserAdSubmissionRow[]).map(rowToSubmission);
}

/**
 * Submit an Explore ad. The server charges the selected option's price and records the
 * submission in one step (wallet-action → submit_ad), so the app never sets tokens_paid.
 */
export async function insertUserAdSubmissionDb(
  _userId: string,
  payload: {
    tierId: string;
    title: string;
    subtitle: string;
    badgeLabel: string;
    imageUrl: string;
    imageDataUrl: string;
    backgroundColor: string;
    linkUrl: string;
    displayDurationSec: number;
  }
): Promise<{ ok: true; id: string; tokenBalance?: number } | { ok: false; error: string; insufficient?: boolean }> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const { tierId, ...ad } = payload;
  const { data, error } = await getSupabase().functions.invoke('wallet-action', {
    body: { action: 'submit_ad', tier_id: tierId, ad },
  });
  let body = data as { ok?: boolean; error?: string; id?: string; token_balance?: number } | null;
  if (error) {
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') body = (await ctx.json()) as typeof body;
    } catch {
      body = null;
    }
  }
  if (body?.ok && body.id) return { ok: true, id: body.id, tokenBalance: body.token_balance };
  devError('insertUserAdSubmissionDb', error ?? body);
  const code = body?.error ?? 'failed';
  const text: Record<string, string> = {
    insufficient_tokens: 'Not enough tokens for this ad option.',
    unknown_ad_option: 'That ad option is no longer available. Pick another one.',
    missing_title: 'Add a title for your ad.',
    invalid_image: 'The ad image could not be read. Try another image.',
    ad_save_failed: 'Your ad could not be saved. Your tokens were returned.',
  };
  return { ok: false, error: text[code] ?? 'Your ad could not be submitted. Try again.', insufficient: code === 'insufficient_tokens' };
}
