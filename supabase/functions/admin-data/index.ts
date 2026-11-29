import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Admin panel data: stats, users, platform settings and cash-out requests.
// Every action checks the caller's row in public.admin_roles; writes are audited.

type Json = Record<string, unknown>;
type Role = 'super_admin' | 'support' | 'moderator';

const ALL: Role[] = ['super_admin', 'support', 'moderator'];
const MANAGERS: Role[] = ['super_admin', 'support'];

const ACTION_ROLES: Record<string, Role[]> = {
  stats: ALL,
  list_users: ALL,
  update_user: ALL,
  adjust_tokens: ['super_admin'],
  get_settings: ALL,
  save_settings: MANAGERS,
  list_cashouts: MANAGERS,
  review_cashout: MANAGERS,
  list_reports: ALL,
  resolve_report: ALL,
};

const BAN_FOREVER = '876000h';

const BADGE_TIERS = new Set(['none', 'bronze', 'silver', 'gold', 'platinum', 'diamond']);
const MAX_ADJUST = 1_000_000;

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
    error,
  } = await client.auth.getUser();
  if (error || !user) return null;
  return user.id;
}

function isUuid(s: unknown): s is string {
  return typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.trim());
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

async function audit(
  admin: SupabaseClient,
  action: string,
  actor: string,
  target: string | null,
  amount: number | null,
  reason: string,
  metadata: Json
) {
  const { error } = await admin.rpc('audit_log_event', {
    p_action: action,
    p_actor_user_id: actor,
    p_actor_label: 'admin',
    p_target_user_id: target,
    p_amount: amount,
    p_reason: reason.slice(0, 2000),
    p_metadata: metadata,
  });
  if (error) console.error('audit log failed', action, error);
}

async function count(admin: SupabaseClient, table: string, apply?: (q: any) => any): Promise<number> {
  let q = admin.from(table).select('*', { count: 'exact', head: true });
  if (apply) q = apply(q);
  const { count: c, error } = await q;
  if (error) throw error;
  return c ?? 0;
}

// --- validation of settings payloads --------------------------------------

function cleanGifts(raw: unknown): Json[] | null {
  if (!Array.isArray(raw) || raw.length > 100) return null;
  const out: Json[] = [];
  const ids = new Set<string>();
  for (const g of raw) {
    if (!g || typeof g !== 'object') return null;
    const r = g as Record<string, unknown>;
    const id = String(r.id ?? '').trim().slice(0, 40);
    if (!id || ids.has(id)) return null;
    ids.add(id);
    out.push({
      id,
      name: String(r.name ?? '').trim().slice(0, 40) || id,
      icon: String(r.icon ?? '').trim().slice(0, 16),
      value: clampInt(r.value, 1, 1_000_000, 1),
    });
  }
  return out;
}

function cleanBadges(raw: unknown): Json[] | null {
  if (!Array.isArray(raw) || raw.length > 20) return null;
  const out: Json[] = [];
  for (const b of raw) {
    if (!b || typeof b !== 'object') return null;
    const r = b as Record<string, unknown>;
    const id = String(r.id ?? '');
    if (!BADGE_TIERS.has(id)) return null;
    out.push({
      id,
      name: String(r.name ?? '').trim().slice(0, 40) || id,
      icon: String(r.icon ?? '').trim().slice(0, 16),
      tokenCost: clampInt(r.tokenCost, 0, 10_000_000, 0),
      minEarningsToEarn: clampInt(r.minEarningsToEarn, 0, 100_000_000, 0),
      rank: clampInt(r.rank, 0, 1000, 0),
    });
  }
  return out;
}

function cleanMonetization(raw: unknown): Json | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const n = (k: string, max: number) => clampInt(r[k], 0, max, 0);
  const b = (k: string) => Boolean(r[k]);
  const tiersRaw = Array.isArray(r.userAdDurationTiers) ? r.userAdDurationTiers.slice(0, 10) : [];
  const tiers = tiersRaw
    .filter((t) => t && typeof t === 'object')
    .map((t) => {
      const x = t as Record<string, unknown>;
      return {
        id: String(x.id ?? '').trim().slice(0, 40),
        durationDays: clampInt(x.durationDays, 1, 365, 1),
        tokenCost: clampInt(x.tokenCost, 0, 10_000_000, 0),
      };
    })
    .filter((t) => t.id);
  return {
    starterTokens: n('starterTokens', 100_000),
    liveStreamEntryTokens: n('liveStreamEntryTokens', 1_000_000),
    videoCallTokens: n('videoCallTokens', 1_000_000),
    videoCallPerIntervalTokens: n('videoCallPerIntervalTokens', 1_000_000),
    superLikeTokens: n('superLikeTokens', 1_000_000),
    userAdDurationTiers: tiers,
    liveStreamingEnabled: b('liveStreamingEnabled'),
    giftingEnabled: b('giftingEnabled'),
    videoCallEnabled: b('videoCallEnabled'),
    vipBadgesEnabled: b('vipBadgesEnabled'),
    creatorCashoutEnabled: b('creatorCashoutEnabled'),
    creatorRevenueSharePercent: clampInt(r.creatorRevenueSharePercent, 0, 100, 70),
    earningsPointsPerToken: Math.min(1000, Math.max(0, Math.round(Number(r.earningsPointsPerToken ?? 1) * 100) / 100 || 0)),
  };
}

// --- handler --------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });

  try {
    const requesterId = await getRequesterId(req);
    if (!requesterId) return json(401, { ok: false, error: 'unauthorized' });

    const admin = createClient(getEnv('SUPABASE_URL'), getEnv('SUPABASE_SERVICE_ROLE_KEY'));
    const { data: roleRow, error: roleErr } = await admin
      .from('admin_roles')
      .select('role')
      .eq('user_id', requesterId)
      .maybeSingle();
    if (roleErr) return json(500, { ok: false, error: 'role_lookup_failed' });
    const role = roleRow?.role as Role | undefined;
    if (!role) return json(403, { ok: false, error: 'forbidden' });

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');
    const allowed = ACTION_ROLES[action];
    if (!allowed) return json(400, { ok: false, error: 'unsupported_action' });
    if (!allowed.includes(role)) return json(403, { ok: false, error: 'forbidden' });

    if (action === 'stats') {
      const humans = (q: any) => q.eq('is_ai', false);
      const [totalUsers, onlineUsers, liveUsers, vipUsers, pendingCashouts] = await Promise.all([
        count(admin, 'profiles', humans),
        count(admin, 'profiles', (q) => q.eq('is_ai', false).eq('is_online', true)),
        count(admin, 'profiles', (q) => q.eq('is_ai', false).eq('is_live', true)),
        count(admin, 'profiles', (q) => q.eq('is_ai', false).neq('badge_tier', 'none')),
        count(admin, 'cashout_requests', (q) => q.eq('status', 'pending')),
      ]);
      const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
      const newUsers7d = await count(admin, 'profiles', (q) => q.eq('is_ai', false).gte('created_at', since));

      const { data: accounts, error: accErr } = await admin
        .from('user_account')
        .select('token_balance, earnings, transferred_out');
      if (accErr) throw accErr;
      let tokensInCirculation = 0;
      let creatorEarnings = 0;
      let creatorPaidOut = 0;
      for (const a of accounts ?? []) {
        tokensInCirculation += Number(a.token_balance ?? 0);
        creatorEarnings += Number(a.earnings ?? 0);
        creatorPaidOut += Number(a.transferred_out ?? 0);
      }

      const { data: purchases, error: pErr } = await admin.from('payment_webhook_events').select('token_amount');
      if (pErr) throw pErr;
      const tokensPurchased = (purchases ?? []).reduce((s, p) => s + Number(p.token_amount ?? 0), 0);

      const { data: pendingRows } = await admin.from('cashout_requests').select('amount').eq('status', 'pending');
      const pendingCashoutAmount = (pendingRows ?? []).reduce((s, r) => s + Number(r.amount ?? 0), 0);

      return json(200, {
        ok: true,
        stats: {
          totalUsers,
          newUsers7d,
          onlineUsers,
          liveUsers,
          vipUsers,
          tokensInCirculation,
          tokensPurchased,
          purchaseCount: purchases?.length ?? 0,
          creatorEarnings,
          creatorPaidOut,
          pendingCashouts,
          pendingCashoutAmount,
        },
      });
    }

    if (action === 'list_users') {
      const limit = clampInt(body.limit, 1, 200, 50);
      const offset = clampInt(body.offset, 0, 1_000_000, 0);
      const search = String(body.search ?? '').trim().slice(0, 80);
      let q = admin
        .from('profiles')
        .select(
          'id, display_name, age, gender, location, avatar_url, badge_tier, is_online, is_live, is_ai, created_at',
          { count: 'exact' }
        )
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);
      if (body.include_ai !== true) q = q.eq('is_ai', false);
      if (search) {
        const safe = search.replace(/[%_,()]/g, ' ');
        q = isUuid(search) ? q.eq('id', search) : q.or(`display_name.ilike.%${safe}%,location.ilike.%${safe}%`);
      }
      const { data: profiles, count: total, error } = await q;
      if (error) throw error;
      const ids = (profiles ?? []).map((p) => p.id);
      const wallets: Record<string, Json> = {};
      const emails: Record<string, string> = {};
      if (ids.length) {
        const { data: accts } = await admin
          .from('user_account')
          .select('user_id, token_balance, earnings, transferred_out')
          .in('user_id', ids);
        for (const a of accts ?? []) wallets[a.user_id] = a;
        await Promise.all(
          ids.map(async (id) => {
            const { data } = await admin.auth.admin.getUserById(id);
            if (data?.user?.email) emails[id] = data.user.email;
          })
        );
      }
      return json(200, {
        ok: true,
        total: total ?? 0,
        users: (profiles ?? []).map((p) => ({
          ...p,
          email: emails[p.id] ?? null,
          token_balance: Number(wallets[p.id]?.token_balance ?? 0),
          earnings: Number(wallets[p.id]?.earnings ?? 0),
          transferred_out: Number(wallets[p.id]?.transferred_out ?? 0),
        })),
      });
    }

    if (action === 'update_user') {
      const userId = body.user_id;
      if (!isUuid(userId)) return json(400, { ok: false, error: 'invalid_user' });
      const patch: Json = {};
      if (body.badge_tier !== undefined) {
        const tier = String(body.badge_tier);
        if (!BADGE_TIERS.has(tier)) return json(400, { ok: false, error: 'invalid_badge' });
        patch.badge_tier = tier;
      }
      if (body.display_name !== undefined) {
        const name = String(body.display_name).trim().slice(0, 60);
        if (!name) return json(400, { ok: false, error: 'invalid_name' });
        patch.display_name = name;
      }
      if (body.bio !== undefined) patch.bio = String(body.bio).slice(0, 1000);
      if (!Object.keys(patch).length) return json(400, { ok: false, error: 'nothing_to_update' });
      const { error } = await admin.from('profiles').update(patch).eq('id', userId);
      if (error) throw error;
      await audit(admin, 'admin.user.update', requesterId, userId, null, String(body.reason ?? 'profile_edit'), {
        fields: Object.keys(patch),
      });
      return json(200, { ok: true });
    }

    if (action === 'adjust_tokens') {
      const userId = body.user_id;
      if (!isUuid(userId)) return json(400, { ok: false, error: 'invalid_user' });
      const delta = Math.round(Number(body.delta));
      if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > MAX_ADJUST) {
        return json(400, { ok: false, error: 'invalid_amount' });
      }
      const reason = String(body.reason ?? '').trim().slice(0, 500);
      if (!reason) return json(400, { ok: false, error: 'reason_required' });
      const { data, error } = await admin.rpc('wallet_apply_delta', {
        p_user_id: userId,
        p_delta: delta,
        p_kind: 'admin_adjust',
        p_reference_id: `admin:${requesterId}:${Date.now()}`,
        p_meta: { source: 'admin-data', actor_user_id: requesterId, actor_label: 'admin', reason },
      });
      if (error) throw error;
      const result = data as { ok?: boolean; error?: string; balance?: number } | null;
      if (!result?.ok) return json(400, { ok: false, error: result?.error ?? 'adjust_failed' });
      return json(200, { ok: true, result });
    }

    if (action === 'get_settings') {
      const { data, error } = await admin
        .from('platform_settings')
        .select('monetization, gifts, badges, updated_at')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;
      return json(200, { ok: true, settings: data ?? null });
    }

    if (action === 'save_settings') {
      const patch: Json = { updated_at: new Date().toISOString() };
      if (body.monetization !== undefined) {
        const m = cleanMonetization(body.monetization);
        if (!m) return json(400, { ok: false, error: 'invalid_monetization' });
        patch.monetization = m;
      }
      if (body.gifts !== undefined) {
        const g = cleanGifts(body.gifts);
        if (!g) return json(400, { ok: false, error: 'invalid_gifts' });
        patch.gifts = g;
      }
      if (body.badges !== undefined) {
        const b = cleanBadges(body.badges);
        if (!b) return json(400, { ok: false, error: 'invalid_badges' });
        patch.badges = b;
      }
      if (Object.keys(patch).length === 1) return json(400, { ok: false, error: 'nothing_to_update' });
      const { data, error } = await admin
        .from('platform_settings')
        .upsert({ id: 1, ...patch })
        .select('monetization, gifts, badges, updated_at')
        .single();
      if (error) throw error;
      await audit(admin, 'admin.settings.update', requesterId, null, null, 'platform_settings', {
        fields: Object.keys(patch).filter((k) => k !== 'updated_at'),
      });
      return json(200, { ok: true, settings: data });
    }

    if (action === 'list_cashouts') {
      const status = String(body.status ?? 'pending');
      let q = admin
        .from('cashout_requests')
        .select('id, user_id, amount, status, notes, created_at, reviewed_at')
        .order('created_at', { ascending: false })
        .limit(clampInt(body.limit, 1, 200, 100));
      if (status !== 'all') q = q.eq('status', status);
      const { data: rows, error } = await q;
      if (error) throw error;
      const ids = [...new Set((rows ?? []).map((r) => r.user_id))];
      const names: Record<string, Json> = {};
      const payout: Record<string, unknown> = {};
      if (ids.length) {
        const { data: profs } = await admin.from('profiles').select('id, display_name, avatar_url').in('id', ids);
        for (const p of profs ?? []) names[p.id] = p;
        const { data: accts } = await admin.from('user_account').select('user_id, payout_details').in('user_id', ids);
        for (const a of accts ?? []) payout[a.user_id] = a.payout_details;
      }
      return json(200, {
        ok: true,
        requests: (rows ?? []).map((r) => ({
          ...r,
          amount: Number(r.amount),
          display_name: (names[r.user_id]?.display_name as string) ?? 'Member',
          avatar_url: (names[r.user_id]?.avatar_url as string) ?? '',
          payout_details: payout[r.user_id] ?? null,
        })),
      });
    }

    if (action === 'review_cashout') {
      if (!isUuid(body.request_id)) return json(400, { ok: false, error: 'invalid_request' });
      const decision = String(body.decision ?? '');
      if (!['approve', 'reject', 'paid'].includes(decision)) return json(400, { ok: false, error: 'invalid_decision' });
      const { data, error } = await admin.rpc('cashout_review', {
        p_request_id: body.request_id,
        p_action: decision,
        p_reviewer: requesterId,
        p_notes: String(body.notes ?? '').slice(0, 2000),
      });
      if (error) throw error;
      const result = data as { ok?: boolean; error?: string } | null;
      if (!result?.ok) return json(400, { ok: false, error: result?.error ?? 'review_failed' });
      return json(200, { ok: true, result });
    }

    if (action === 'list_reports') {
      const status = String(body.status ?? 'open');
      let q = admin
        .from('user_reports')
        .select('id, reporter_id, reported_user_id, target_kind, target_ref, target_excerpt, reason, details, status, resolution, created_at, reviewed_at')
        .order('created_at', { ascending: status === 'open' })
        .limit(clampInt(body.limit, 1, 200, 100));
      if (status !== 'all') q = q.eq('status', status);
      const { data: rows, error } = await q;
      if (error) throw error;
      const ids = [...new Set((rows ?? []).flatMap((r) => [r.reporter_id, r.reported_user_id]).filter(Boolean))];
      const people: Record<string, Json> = {};
      const reportCounts: Record<string, number> = {};
      const banned: Record<string, boolean> = {};
      if (ids.length) {
        const { data: profs } = await admin.from('profiles').select('id, display_name, avatar_url, age').in('id', ids);
        for (const p of profs ?? []) people[p.id] = p;
        const reported = [...new Set((rows ?? []).map((r) => r.reported_user_id).filter(Boolean))] as string[];
        await Promise.all(
          reported.map(async (id) => {
            reportCounts[id] = await count(admin, 'user_reports', (q2) => q2.eq('reported_user_id', id));
            const { data } = await admin.auth.admin.getUserById(id);
            const until = (data?.user as { banned_until?: string } | undefined)?.banned_until;
            banned[id] = Boolean(until && new Date(until).getTime() > Date.now());
          })
        );
      }
      return json(200, {
        ok: true,
        reports: (rows ?? []).map((r) => ({
          ...r,
          reporter: people[r.reporter_id] ?? null,
          reported: r.reported_user_id ? people[r.reported_user_id] ?? null : null,
          reported_total_reports: r.reported_user_id ? reportCounts[r.reported_user_id] ?? 0 : 0,
          reported_banned: r.reported_user_id ? banned[r.reported_user_id] ?? false : false,
        })),
      });
    }

    if (action === 'resolve_report') {
      if (!isUuid(body.report_id)) return json(400, { ok: false, error: 'invalid_report' });
      const outcome = String(body.outcome ?? '');
      if (!['actioned', 'dismissed'].includes(outcome)) return json(400, { ok: false, error: 'invalid_outcome' });
      const note = String(body.note ?? '').trim().slice(0, 1000);
      const { data: report, error: rErr } = await admin
        .from('user_reports')
        .select('id, reported_user_id, status')
        .eq('id', body.report_id)
        .maybeSingle();
      if (rErr) throw rErr;
      if (!report) return json(404, { ok: false, error: 'not_found' });

      const target = report.reported_user_id as string | null;
      const ban = body.ban === true && outcome === 'actioned' && target;
      if (ban) {
        const { data: targetRole } = await admin.from('admin_roles').select('role').eq('user_id', target).maybeSingle();
        if (targetRole) return json(400, { ok: false, error: 'cannot_ban_admin' });
        const { error: banErr } = await admin.auth.admin.updateUserById(target, { ban_duration: BAN_FOREVER });
        if (banErr) throw banErr;
        await admin.from('profiles').update({ is_online: false, is_live: false }).eq('id', target);
      }

      // Resolve every open report about the same member together when they are banned.
      let upd = admin
        .from('user_reports')
        .update({ status: outcome, resolution: note || null, reviewed_by: requesterId, reviewed_at: new Date().toISOString() });
      upd = ban ? upd.eq('reported_user_id', target).eq('status', 'open') : upd.eq('id', report.id);
      const { error: uErr } = await upd;
      if (uErr) throw uErr;

      await audit(admin, ban ? 'moderation.ban' : `moderation.report.${outcome}`, requesterId, target, null, note || outcome, {
        report_id: report.id,
      });
      return json(200, { ok: true, banned: Boolean(ban) });
    }

    return json(400, { ok: false, error: 'unsupported_action' });
  } catch (err) {
    console.error('admin-data fatal', err);
    return json(500, { ok: false, error: 'internal_error' });
  }
});
