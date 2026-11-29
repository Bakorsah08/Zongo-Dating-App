-- Rate limiting for AI companion chat (ai-companion Edge Function, service role).
-- No client access: RLS on with no policies.
--
-- Rollback: drop table public.ai_usage_log;

create table if not exists public.ai_usage_log (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  action text not null check (action in ('ai_chat', 'ai_live_token')),
  created_at timestamptz not null default now()
);

create index if not exists ai_usage_log_user_action_created_idx
  on public.ai_usage_log (user_id, action, created_at desc);

alter table public.ai_usage_log enable row level security;
revoke all on table public.ai_usage_log from anon, authenticated;
