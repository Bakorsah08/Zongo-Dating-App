import type { UserAccountRow } from '../models/supabase';
import type { SpendRequest } from '../types';
import { SupabaseTable } from '../models/supabase';
import { getSupabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { devError } from '../lib/devLog';
import { trackFailure } from './monitoring';

function num(v: string | number | null | undefined): number {
  if (v == null) return 0;
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : 0;
}

export type WalletSnapshot = {
  token_balance: number;
  earnings: number;
  transferred_out: number;
};

function rowToSnapshot(row: UserAccountRow): WalletSnapshot {
  return {
    token_balance: row.token_balance,
    earnings: num(row.earnings),
    transferred_out: num(row.transferred_out),
  };
}

function parseWalletRpc(data: unknown): { ok: boolean; snapshot?: WalletSnapshot; error?: string } {
  if (!data || typeof data !== 'object') return { ok: false, error: 'invalid_response' };
  const o = data as Record<string, unknown>;
  if (o.ok !== true) {
    return { ok: false, error: typeof o.error === 'string' ? o.error : 'rpc_failed' };
  }
  const hasTb = typeof o.token_balance === 'number';
  const hasE = o.earnings !== undefined;
  const hasT = o.transferred_out !== undefined;
  if (hasTb || hasE || hasT) {
    return {
      ok: true,
      snapshot: {
        token_balance: hasTb ? (o.token_balance as number) : 0,
        earnings: hasE ? num(o.earnings as string | number) : 0,
        transferred_out: hasT ? num(o.transferred_out as string | number) : 0,
      },
    };
  }
  return { ok: true };
}

export async function fetchUserWallet(userId: string): Promise<WalletSnapshot | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await getSupabase()
    .from(SupabaseTable.userAccount)
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    devError('fetchUserWallet', error);
    trackFailure('rpc', 'fetch_user_wallet', error);
    return null;
  }
  if (!data) return null;
  return rowToSnapshot(data as UserAccountRow);
}

/**
 * Seeds starter tokens when balance is 0. Uses RPC (RLS: no direct UPDATE on user_account).
 * `userId` must match the signed-in user (RPC uses auth.uid()).
 */
export async function bootstrapWallet(userId: string, starterIfZero: number): Promise<WalletSnapshot | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await getSupabase().rpc('wallet_bootstrap_if_zero', {
    p_starter: Math.max(0, Math.round(starterIfZero)),
  });
  if (error) {
    devError('wallet_bootstrap_if_zero', error);
    trackFailure('rpc', 'wallet_bootstrap_if_zero', error);
    return fetchUserWallet(userId);
  }
  const parsed = parseWalletRpc(data);
  if (parsed.ok && parsed.snapshot) return parsed.snapshot;
  if (!parsed.ok) {
    console.warn('wallet_bootstrap_if_zero', parsed.error, data);
    trackFailure('rpc', 'wallet_bootstrap_if_zero_parse', parsed.error ?? 'rpc_parse_failed');
  }
  return fetchUserWallet(userId);
}

export type SpendResult =
  | { ok: true; tokenBalance: number; charged: number; badgeTier?: string }
  | { ok: false; error: 'insufficient_tokens' | 'feature_disabled' | 'rate_limited' | 'not_eligible' | 'failed' };

/**
 * Spend tokens for a feature. The server prices it from platform_settings, charges the wallet
 * and, for gifts, credits the recipient's earnings, all before this resolves.
 */
export async function spendForPurpose(req: SpendRequest): Promise<SpendResult> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'failed' };
  const { data, error } = await getSupabase().functions.invoke('wallet-action', {
    body: {
      action: 'spend',
      purpose: req.purpose,
      gift_id: req.giftId,
      recipient_id: req.recipientId,
      tier_id: req.tierId,
      badge_id: req.badgeId,
      context: req.context,
    },
  });
  let body = data as { ok?: boolean; error?: string; token_balance?: number; charged?: number; badge_tier?: string } | null;
  if (error) {
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') body = (await ctx.json()) as typeof body;
    } catch {
      body = null;
    }
  }
  if (body?.ok) {
    return {
      ok: true,
      tokenBalance: Number(body.token_balance ?? 0),
      charged: Number(body.charged ?? 0),
      badgeTier: body.badge_tier,
    };
  }
  const code = body?.error;
  if (code !== 'insufficient_tokens') {
    trackFailure('rpc', `wallet_spend_${req.purpose}`, error ?? code ?? 'spend_failed');
  }
  if (code === 'insufficient_tokens' || code === 'feature_disabled' || code === 'rate_limited' || code === 'not_eligible') {
    return { ok: false, error: code };
  }
  return { ok: false, error: 'failed' };
}

/** Cash out request via `wallet-action` → `request_cashout` (JWT); earnings debited server-side. */
export async function cashOutWallet(_userId: string, amount: number): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const { data, error } = await getSupabase().functions.invoke('wallet-action', {
    body: {
      action: 'request_cashout',
      amount: Math.max(0, amount),
    },
  });
  if (error) {
    devError('wallet-action:request_cashout', error);
    trackFailure('rpc', 'wallet_action_request_cashout', error);
    return false;
  }
  const parsed = parseWalletRpc((data as { data?: unknown } | null)?.data ?? data);
  if (!parsed.ok) {
    console.warn('wallet-action:request_cashout', parsed.error, data);
    trackFailure('rpc', 'wallet_action_request_cashout_parse', parsed.error ?? 'rpc_parse_failed');
    return false;
  }
  return true;
}
