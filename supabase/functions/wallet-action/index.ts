import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Token spending and cash-out requests for signed-in users.
// The server decides every price from platform_settings, so the app can't choose what it pays.

type Json = Record<string, unknown>;
type Purpose =
  | 'gift'
  | 'super_like'
  | 'live_entry'
  | 'video_call_start'
  | 'video_call_tick'
  | 'audio_call'
  | 'explore_ad'
  | 'badge_purchase'
  | 'badge_claim';

// Same defaults as constants.tsx, used until an admin saves settings.
const DEFAULT_MONETIZATION = {
  liveStreamEntryTokens: 10,
  videoCallTokens: 50,
  videoCallPerIntervalTokens: 10,
  superLikeTokens: 5,
  userAdDurationTiers: [
    { id: 'uadt-default-3d', durationDays: 3, tokenCost: 50 },
    { id: 'uadt-default-7d', durationDays: 7, tokenCost: 100 },
    { id: 'uadt-default-14d', durationDays: 14, tokenCost: 180 },
  ],
  liveStreamingEnabled: true,
  giftingEnabled: true,
  videoCallEnabled: true,
  vipBadgesEnabled: true,
  creatorRevenueSharePercent: 70,
  earningsPointsPerToken: 1,
};
const DEFAULT_GIFTS = [
  { id: 'g1', name: 'Rose', value: 5 },
  { id: 'g2', name: 'Coffee', value: 10 },
  { id: 'g3', name: 'Chocolate', value: 20 },
  { id: 'g4', name: 'Pizza', value: 50 },
  { id: 'g5', name: 'Heart', value: 100 },
  { id: 'g6', name: 'Diamond', value: 200 },
  { id: 'g7', name: 'Crown', value: 500 },
  { id: 'g8', name: 'Car', value: 1000 },
];
const DEFAULT_BADGES = [
  { id: 'bronze', tokenCost: 50, minEarningsToEarn: 100 },
  { id: 'silver', tokenCost: 150, minEarningsToEarn: 500 },
  { id: 'gold', tokenCost: 500, minEarningsToEarn: 2000 },
  { id: 'platinum', tokenCost: 999, minEarningsToEarn: 5000 },
  { id: 'diamond', tokenCost: 2999, minEarningsToEarn: 10000 },
];

function json(status: number, body: Json) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing env: ${name}`);
  return value;
}

function isUuid(s: unknown): s is string {
  return typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.trim());
}

function num(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

async function getRequesterId(req: Request): Promise<string | null> {
  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return null;
  const token = auth.slice('Bearer '.length);
  if (!token) return null;
  const client = createClient(getEnv('SUPABASE_URL'), getEnv('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const {
    data: { user },
  } = await client.auth.getUser();
  return user?.id ?? null;
}

async function loadSettings(admin: SupabaseClient) {
  const { data } = await admin.from('platform_settings').select('monetization, gifts, badges').eq('id', 1).maybeSingle();
  const m = { ...DEFAULT_MONETIZATION, ...((data?.monetization as Json) ?? {}) } as typeof DEFAULT_MONETIZATION;
  const gifts = Array.isArray(data?.gifts) && data.gifts.length ? (data.gifts as typeof DEFAULT_GIFTS) : DEFAULT_GIFTS;
  const badges =
    Array.isArray(data?.badges) && data.badges.length ? (data.badges as typeof DEFAULT_BADGES) : DEFAULT_BADGES;
  return { m, gifts, badges };
}

function walletResult(data: unknown) {
  const r = (data ?? {}) as { ok?: boolean; error?: string; token_balance?: number };
  if (!r.ok) {
    const code = r.error === 'insufficient_or_missing_wallet' ? 'insufficient_tokens' : r.error ?? 'spend_failed';
    return json(code === 'insufficient_tokens' ? 402 : 400, { ok: false, error: code });
  }
  return null;
}

async function debit(admin: SupabaseClient, userId: string, tokens: number, purpose: Purpose, meta: Json) {
  return admin.rpc('wallet_apply_delta', {
    p_user_id: userId,
    p_delta: -tokens,
    p_kind: 'gift_debit',
    p_reference_id: `${purpose}:${crypto.randomUUID()}`,
    p_meta: { source: 'wallet-action', purpose, actor_user_id: userId, actor_label: 'user', reason: purpose, ...meta },
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });

  try {
    const requesterId = await getRequesterId(req);
    if (!requesterId) return json(401, { ok: false, error: 'unauthorized' });
    const authHeader = req.headers.get('Authorization') ?? '';

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');
    if (!action) return json(400, { ok: false, error: 'missing_action' });

    // Caller JWT so SQL functions that depend on auth.uid() evaluate correctly.
    const caller = createClient(getEnv('SUPABASE_URL'), getEnv('SUPABASE_ANON_KEY'), {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(getEnv('SUPABASE_URL'), getEnv('SUPABASE_SERVICE_ROLE_KEY'));

    if (action === 'spend') {
      const purpose = String(body.purpose ?? '') as Purpose;
      const { m, gifts, badges } = await loadSettings(admin);

      if (purpose === 'gift') {
        if (!m.giftingEnabled) return json(403, { ok: false, error: 'feature_disabled' });
        const gift = gifts.find((g) => g.id === String(body.gift_id ?? ''));
        if (!gift) return json(400, { ok: false, error: 'unknown_gift' });
        const tokens = Math.round(num(gift.value, 0));
        if (tokens <= 0) return json(400, { ok: false, error: 'unknown_gift' });

        // Only real (non-AI) members other than the sender receive earnings.
        let recipient: string | null = null;
        if (isUuid(body.recipient_id) && body.recipient_id !== requesterId) {
          const { data: prof } = await admin
            .from('profiles')
            .select('id, is_ai')
            .eq('id', body.recipient_id)
            .maybeSingle();
          if (prof && !prof.is_ai) recipient = prof.id;
        }
        const share = Math.min(100, num(m.creatorRevenueSharePercent, 70)) / 100;
        const earnings = recipient ? tokens * num(m.earningsPointsPerToken, 1) * share : 0;

        const { data, error } = await admin.rpc('wallet_send_gift', {
          p_sender: requesterId,
          p_recipient: recipient,
          p_tokens: tokens,
          p_earnings: earnings,
          p_gift_id: gift.id,
          p_gift_name: gift.name ?? '',
          p_reference: `gift:${crypto.randomUUID()}`,
          p_meta: { context: String(body.context ?? '').slice(0, 20) },
        });
        if (error) {
          if (String(error.message).includes('gift_rate_limited')) return json(429, { ok: false, error: 'rate_limited' });
          throw error;
        }
        const bad = walletResult(data);
        if (bad) return bad;
        return json(200, { ok: true, ...(data as Json), charged: tokens });
      }

      if (purpose === 'badge_claim') {
        if (!m.vipBadgesEnabled) return json(403, { ok: false, error: 'feature_disabled' });
        const badge = badges.find((b) => b.id === String(body.badge_id ?? ''));
        if (!badge || num(badge.minEarningsToEarn, 0) <= 0) return json(400, { ok: false, error: 'unknown_badge' });
        const { data: acct } = await admin.from('user_account').select('earnings, transferred_out').eq('user_id', requesterId).maybeSingle();
        const lifetime = num(acct?.earnings, 0) + num(acct?.transferred_out, 0);
        if (lifetime < num(badge.minEarningsToEarn, 0)) return json(403, { ok: false, error: 'not_eligible' });
        const { error } = await admin.from('profiles').update({ badge_tier: badge.id }).eq('id', requesterId);
        if (error) throw error;
        return json(200, { ok: true, badge_tier: badge.id, charged: 0 });
      }

      let tokens = 0;
      const meta: Json = {};
      if (purpose === 'super_like') tokens = num(m.superLikeTokens, 0);
      else if (purpose === 'live_entry') {
        if (!m.liveStreamingEnabled) return json(403, { ok: false, error: 'feature_disabled' });
        tokens = num(m.liveStreamEntryTokens, 0);
      } else if (purpose === 'video_call_start' || purpose === 'audio_call') {
        if (!m.videoCallEnabled) return json(403, { ok: false, error: 'feature_disabled' });
        tokens = num(m.videoCallTokens, 0);
      } else if (purpose === 'video_call_tick') {
        if (!m.videoCallEnabled) return json(403, { ok: false, error: 'feature_disabled' });
        tokens = num(m.videoCallPerIntervalTokens, 0);
      } else if (purpose === 'explore_ad') {
        const tier = (m.userAdDurationTiers ?? []).find((t) => t.id === String(body.tier_id ?? ''));
        if (!tier) return json(400, { ok: false, error: 'unknown_ad_option' });
        tokens = num(tier.tokenCost, 0);
        meta.tier_id = tier.id;
      } else if (purpose === 'badge_purchase') {
        if (!m.vipBadgesEnabled) return json(403, { ok: false, error: 'feature_disabled' });
        const badge = badges.find((b) => b.id === String(body.badge_id ?? ''));
        if (!badge || num(badge.tokenCost, 0) <= 0) return json(400, { ok: false, error: 'unknown_badge' });
        tokens = num(badge.tokenCost, 0);
        meta.badge_id = badge.id;
      } else {
        return json(400, { ok: false, error: 'unknown_purpose' });
      }

      tokens = Math.round(tokens);
      if (tokens <= 0) {
        // Free in the current settings: nothing to charge.
        if (purpose === 'badge_purchase') return json(400, { ok: false, error: 'unknown_badge' });
        const { data: acct } = await admin.from('user_account').select('token_balance').eq('user_id', requesterId).maybeSingle();
        return json(200, { ok: true, token_balance: acct?.token_balance ?? 0, charged: 0 });
      }

      const { data, error } = await debit(admin, requesterId, tokens, purpose, meta);
      if (error) throw error;
      const bad = walletResult(data);
      if (bad) return bad;

      if (purpose === 'badge_purchase') {
        const { error: bErr } = await admin.from('profiles').update({ badge_tier: meta.badge_id }).eq('id', requesterId);
        if (bErr) {
          // Give the tokens back if the badge could not be set.
          await admin.rpc('wallet_apply_delta', {
            p_user_id: requesterId,
            p_delta: tokens,
            p_kind: 'admin_adjust',
            p_reference_id: `refund:badge:${crypto.randomUUID()}`,
            p_meta: { source: 'wallet-action', reason: 'badge_update_failed_refund' },
          });
          throw bErr;
        }
      }
      return json(200, { ok: true, ...(data as Json), charged: tokens });
    }

    if (action === 'submit_ad') {
      // Charge the selected ad option and record the submission together.
      const { m } = await loadSettings(admin);
      const tier = (m.userAdDurationTiers ?? []).find((t) => t.id === String(body.tier_id ?? ''));
      if (!tier) return json(400, { ok: false, error: 'unknown_ad_option' });
      const tokens = Math.round(num(tier.tokenCost, 0));
      const ad = (body.ad ?? {}) as Record<string, unknown>;
      const text = (k: string, max: number) => String(ad[k] ?? '').trim().slice(0, max);
      const imageData = text('imageDataUrl', 2_000_000);
      if (imageData && !imageData.startsWith('data:image/')) return json(400, { ok: false, error: 'invalid_image' });
      const title = text('title', 80);
      if (!title) return json(400, { ok: false, error: 'missing_title' });

      let charged: unknown = null;
      if (tokens > 0) {
        const { data, error } = await debit(admin, requesterId, tokens, 'explore_ad', { tier_id: tier.id });
        if (error) throw error;
        const bad = walletResult(data);
        if (bad) return bad;
        charged = data;
      }

      const { data: row, error: insErr } = await admin
        .from('user_ad_submissions')
        .insert({
          user_id: requesterId,
          status: 'pending',
          title,
          subtitle: text('subtitle', 160),
          badge_label: text('badgeLabel', 24) || 'Promo',
          image_url: text('imageUrl', 2000),
          image_data_url: imageData,
          background_color: text('backgroundColor', 32),
          link_url: text('linkUrl', 2000),
          display_duration_sec: Math.min(120, Math.max(3, Math.round(num(ad.displayDurationSec, 8)))),
          duration_days: tier.durationDays,
          tokens_paid: tokens,
        })
        .select('id')
        .single();
      if (insErr) {
        console.error('submit_ad insert failed', insErr);
        if (tokens > 0) {
          await admin.rpc('wallet_apply_delta', {
            p_user_id: requesterId,
            p_delta: tokens,
            p_kind: 'admin_adjust',
            p_reference_id: `refund:ad:${crypto.randomUUID()}`,
            p_meta: { source: 'wallet-action', reason: 'ad_submission_failed_refund' },
          });
        }
        return json(500, { ok: false, error: 'ad_save_failed' });
      }
      const balance = (charged as { token_balance?: number } | null)?.token_balance;
      return json(200, { ok: true, id: row.id, charged: tokens, ...(balance != null ? { token_balance: balance } : {}) });
    }

    if (action === 'request_cashout') {
      const amount = Math.max(0, Number(body.amount ?? 0));
      const { data, error } = await caller.rpc('request_cashout', { p_amount: amount });
      if (error) return json(500, { ok: false, error: error.message });
      return json(200, { ok: true, data });
    }

    return json(400, { ok: false, error: 'unsupported_action' });
  } catch (err) {
    console.error('wallet-action fatal', err);
    return json(500, { ok: false, error: 'internal_error' });
  }
});
