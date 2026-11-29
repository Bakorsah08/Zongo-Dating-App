import { getSupabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { trackFailure } from './monitoring';

/** Permanently delete the signed-in account (delete-account Edge Function), then sign out. */
export async function deleteMyAccount(): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Account deletion needs the app to be connected to its server.' };
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('delete-account', { body: { confirm: 'DELETE' } });
  let body = data as { ok?: boolean; error?: string } | null;
  if (error) {
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') body = (await ctx.json()) as typeof body;
    } catch {
      body = null;
    }
  }
  if (body?.ok) {
    await sb.auth.signOut().catch(() => undefined);
    return { ok: true };
  }
  trackFailure('rpc', 'delete_account', error ?? body?.error ?? 'delete_failed');
  if (body?.error === 'admin_account') {
    return { ok: false, error: 'This is an admin account. Ask another admin to remove your admin role first.' };
  }
  return { ok: false, error: 'Your account could not be deleted. Check your connection and try again.' };
}
