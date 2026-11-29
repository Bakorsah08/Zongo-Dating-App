import { getSupabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { devError } from '../lib/devLog';
import { trackFailure } from './monitoring';

export type AgeStatus = 'confirmed' | 'missing' | 'locked';

/** Whether this account has confirmed an 18+ birthdate (user_private, own row only). */
export async function fetchAgeStatus(userId: string): Promise<AgeStatus> {
  if (!isSupabaseConfigured()) return 'confirmed';
  const { data, error } = await getSupabase()
    .from('user_private')
    .select('birthdate, underage_locked_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    // Table not deployed yet: don't lock people out of the app.
    devError('fetchAgeStatus', error);
    trackFailure('rpc', 'fetch_age_status', error);
    return 'confirmed';
  }
  if (data?.underage_locked_at) return 'locked';
  return data?.birthdate ? 'confirmed' : 'missing';
}

export type ConfirmBirthdateResult =
  | { ok: true; age: number }
  | { ok: false; error: 'underage' | 'invalid_date' | 'already_confirmed' | 'failed' };

export async function confirmBirthdate(isoDate: string): Promise<ConfirmBirthdateResult> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'failed' };
  const { data, error } = await getSupabase().rpc('confirm_birthdate', { p_birthdate: isoDate });
  if (error) {
    trackFailure('rpc', 'confirm_birthdate', error);
    return { ok: false, error: 'failed' };
  }
  const r = data as { ok?: boolean; age?: number; error?: string } | null;
  if (r?.ok) return { ok: true, age: Number(r.age ?? 18) };
  const code = r?.error;
  if (code === 'underage' || code === 'invalid_date' || code === 'already_confirmed') return { ok: false, error: code };
  return { ok: false, error: 'failed' };
}
