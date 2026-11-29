import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Permanently deletes the signed-in user's account: their chat media files, then the
// auth user, which cascades to the profile and every row that references it (wallet,
// messages, matches, follows, blocks, notifications, reports they filed, cash-outs).
// Required by the App Store (5.1.1(v)) and Google Play (account deletion policy).

type Json = Record<string, unknown>;
const BUCKET = 'chat-media';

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

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });

  try {
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json(401, { ok: false, error: 'unauthorized' });
    const caller = createClient(getEnv('SUPABASE_URL'), getEnv('SUPABASE_ANON_KEY'), {
      global: { headers: { Authorization: auth } },
    });
    const {
      data: { user },
    } = await caller.auth.getUser();
    if (!user) return json(401, { ok: false, error: 'unauthorized' });

    const body = (await req.json().catch(() => ({}))) as { confirm?: string };
    if (String(body.confirm ?? '').trim().toUpperCase() !== 'DELETE') {
      return json(400, { ok: false, error: 'confirmation_required' });
    }

    const admin = createClient(getEnv('SUPABASE_URL'), getEnv('SUPABASE_SERVICE_ROLE_KEY'));

    // Admin accounts are removed by another admin first, so nobody locks the team out.
    const { data: role } = await admin.from('admin_roles').select('role').eq('user_id', user.id).maybeSingle();
    if (role) return json(409, { ok: false, error: 'admin_account' });

    // Chat media lives under chat-media/{userId}/.
    let removedFiles = 0;
    for (let round = 0; round < 50; round++) {
      const { data: files, error } = await admin.storage.from(BUCKET).list(user.id, { limit: 100 });
      if (error || !files?.length) break;
      const paths = files.map((f) => `${user.id}/${f.name}`);
      const { error: rmErr } = await admin.storage.from(BUCKET).remove(paths);
      if (rmErr) {
        console.error('delete-account storage remove failed', rmErr);
        break;
      }
      removedFiles += paths.length;
      if (files.length < 100) break;
    }

    const { error: auditErr } = await admin.rpc('audit_log_event', {
      p_action: 'account.deleted',
      p_actor_user_id: null,
      p_actor_label: 'user',
      p_target_user_id: null,
      p_amount: null,
      p_reason: 'self_service_deletion',
      p_metadata: { removed_files: removedFiles, had_email: Boolean(user.email) },
    });
    if (auditErr) console.error('delete-account audit failed', auditErr);

    const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
    if (delErr) {
      console.error('delete-account deleteUser failed', delErr);
      return json(500, { ok: false, error: 'delete_failed' });
    }

    return json(200, { ok: true });
  } catch (err) {
    console.error('delete-account fatal', err);
    return json(500, { ok: false, error: 'internal_error' });
  }
});
