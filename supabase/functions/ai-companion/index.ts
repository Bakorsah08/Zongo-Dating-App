import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { GoogleGenAI, Modality } from 'npm:@google/genai@1.34.0';

// AI companions without exposing the Gemini key to the app.
//   chat        → one reply from the companion (text)
//   live_token  → a one-use, short-lived token for a Gemini Live voice session, locked to
//                 the model, voice and persona chosen here. Requires a paid call start.
// Only AI companions can be impersonated: real members are refused.
//
// Secrets: GEMINI_API_KEY. Optional: GEMINI_CHAT_MODEL, GEMINI_LIVE_MODEL.

type Json = Record<string, unknown>;

const CHAT_MODEL = Deno.env.get('GEMINI_CHAT_MODEL') ?? 'gemini-3-flash-preview';
const LIVE_MODEL = Deno.env.get('GEMINI_LIVE_MODEL') ?? 'gemini-2.5-flash-native-audio-preview-12-2025';
const VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Leda', 'Orus', 'Zephyr']);
const CHAT_LIMIT_PER_MINUTE = 20;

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

/** Plain text for prompts: no control characters, bounded length. */
function clean(v: unknown, max: number): string {
  return String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, max);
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

/** AI companions have ids like "ai-1" or are profiles with is_ai = true. Real members are refused. */
async function isCompanion(admin: SupabaseClient, partnerId: unknown): Promise<boolean> {
  if (typeof partnerId !== 'string' || !partnerId) return false;
  if (!isUuid(partnerId)) return /^ai-[\w-]{1,40}$/.test(partnerId);
  const { data } = await admin.from('profiles').select('is_ai').eq('id', partnerId).maybeSingle();
  return Boolean(data?.is_ai);
}

type Persona = { name: string; style: string; personality: string; bio: string };

function persona(body: Record<string, unknown>): Persona {
  const p = (body.partner ?? {}) as Record<string, unknown>;
  const traits = Array.isArray(p.personality) ? p.personality.map((t) => clean(t, 30)).filter(Boolean).slice(0, 5) : [];
  return {
    name: clean(p.name, 40) || 'your match',
    style: clean(p.style, 40),
    personality: traits.join(' and '),
    bio: clean(p.bio, 500),
  };
}

function chatInstruction(p: Persona): string {
  return [
    `You are ${p.name}, an AI companion on the Zongo dating app. Users know you are an AI.`,
    p.bio ? `Your bio: "${p.bio}".` : '',
    p.personality ? `Your personality is ${p.personality}.` : '',
    'Be friendly, warm and playful. Keep replies short (one to three sentences) and conversational.',
    'Never produce sexual content, never ask for money, gifts, contact details or meetings, and never claim to be human.',
    'If the user seems under 18 or in distress, respond kindly and suggest they reach out to someone they trust.',
  ]
    .filter(Boolean)
    .join(' ');
}

function liveInstruction(p: Persona): string {
  return [
    chatInstruction(p),
    p.style ? `Your style is ${p.style}.` : '',
    'You are on a voice and video date. Speak naturally with realistic pacing, ask about their day and interests,',
    'and share small anecdotes that fit your bio and personality.',
  ]
    .filter(Boolean)
    .join(' ');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });

  try {
    const requesterId = await getRequesterId(req);
    if (!requesterId) return json(401, { ok: false, error: 'unauthorized' });

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');
    const admin = createClient(getEnv('SUPABASE_URL'), getEnv('SUPABASE_SERVICE_ROLE_KEY'));
    const ai = new GoogleGenAI({ apiKey: getEnv('GEMINI_API_KEY') });

    if (!(await isCompanion(admin, body.partner_id))) {
      return json(403, { ok: false, error: 'not_ai_companion' });
    }
    const p = persona(body);

    if (action === 'chat') {
      const message = clean(body.message, 2000);
      if (!message) return json(400, { ok: false, error: 'empty_message' });

      // Per-user rate limit, counted in ai_usage_log.
      const since = new Date(Date.now() - 60_000).toISOString();
      const { count } = await admin
        .from('ai_usage_log')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', requesterId)
        .eq('action', 'ai_chat')
        .gte('created_at', since);
      if ((count ?? 0) >= CHAT_LIMIT_PER_MINUTE) return json(429, { ok: false, error: 'rate_limited' });
      await admin.from('ai_usage_log').insert({ user_id: requesterId, action: 'ai_chat' });

      const history = Array.isArray(body.history) ? body.history.slice(-10) : [];
      const contents = [
        ...history
          .map((h) => {
            const r = h as Record<string, unknown>;
            const text = clean(r.text, 1000);
            return text ? { role: r.from === 'partner' ? 'model' : 'user', parts: [{ text }] } : null;
          })
          .filter(Boolean),
        { role: 'user', parts: [{ text: message }] },
      ];

      const res = await ai.models.generateContent({
        model: CHAT_MODEL,
        contents,
        config: { systemInstruction: chatInstruction(p), maxOutputTokens: 300 },
      });
      return json(200, { ok: true, text: (res.text ?? '').trim() });
    }

    if (action === 'live_token') {
      // A token is only issued right after a paid call start (wallet-action video_call_start).
      const { data: settings } = await admin.from('platform_settings').select('monetization').eq('id', 1).maybeSingle();
      const callPrice = Number((settings?.monetization as Json | null)?.videoCallTokens ?? 50);
      if (callPrice > 0) {
        const since = new Date(Date.now() - 2 * 60_000).toISOString();
        const { count } = await admin
          .from('wallet_ledger')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', requesterId)
          .eq('kind', 'gift_debit')
          .eq('meta->>purpose', 'video_call_start')
          .gte('created_at', since);
        if (!count) return json(402, { ok: false, error: 'call_not_paid' });
      }

      await admin.from('ai_usage_log').insert({ user_id: requesterId, action: 'ai_live_token' });
      const voice = VOICES.has(String(body.voice)) ? String(body.voice) : 'Kore';
      const now = Date.now();
      const token = await ai.authTokens.create({
        config: {
          uses: 1,
          expireTime: new Date(now + 30 * 60_000).toISOString(),
          newSessionExpireTime: new Date(now + 60_000).toISOString(),
          liveConnectConstraints: {
            model: LIVE_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
              systemInstruction: liveInstruction(p),
            },
          },
        },
      });
      return json(200, { ok: true, token: token.name, model: LIVE_MODEL });
    }

    return json(400, { ok: false, error: 'unsupported_action' });
  } catch (err) {
    console.error('ai-companion fatal', err);
    return json(500, { ok: false, error: 'internal_error' });
  }
});
