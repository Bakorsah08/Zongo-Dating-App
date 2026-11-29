-- Reports from users about members, messages, photos, live streams and AI replies.
-- Users file and see their own reports; moderators review them through the admin-data
-- Edge Function (service role). Both stores require in-app reporting for dating apps,
-- and Google Play also for AI-generated content.
--
-- Rollback: drop table public.user_reports (and its trigger function).

create table if not exists public.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_user_id uuid references public.profiles (id) on delete set null,
  target_kind text not null check (target_kind in ('profile', 'message', 'photo', 'ai_reply', 'live_stream')),
  target_ref text check (char_length(target_ref) <= 200),
  target_excerpt text check (char_length(target_excerpt) <= 1000),
  reason text not null check (reason in (
    'fake_profile', 'spam_or_scam', 'harassment', 'sexual_content',
    'underage', 'hate_or_violence', 'self_harm', 'offensive_ai', 'other'
  )),
  details text check (char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  resolution text check (char_length(resolution) <= 1000),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists user_reports_status_created_idx on public.user_reports (status, created_at desc);
create index if not exists user_reports_reported_idx on public.user_reports (reported_user_id, created_at desc);
create index if not exists user_reports_reporter_created_idx on public.user_reports (reporter_id, created_at desc);

alter table public.user_reports enable row level security;
revoke all on table public.user_reports from anon;
revoke update, delete on table public.user_reports from authenticated;
grant select, insert on table public.user_reports to authenticated;

drop policy if exists "user_reports_insert_own" on public.user_reports;
create policy "user_reports_insert_own"
  on public.user_reports for insert
  to authenticated
  with check (
    auth.uid() = reporter_id
    and status = 'open'
    and reviewed_by is null
    and reviewed_at is null
    and resolution is null
    and (reported_user_id is null or reported_user_id <> reporter_id)
  );

drop policy if exists "user_reports_select_own" on public.user_reports;
create policy "user_reports_select_own"
  on public.user_reports for select
  to authenticated
  using (auth.uid() = reporter_id);

-- At most 20 reports per person per hour.
create or replace function public.enforce_report_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    select count(*) from public.user_reports r
    where r.reporter_id = new.reporter_id and r.created_at >= now() - interval '1 hour'
  ) >= 20 then
    raise exception 'report_rate_limited' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_report_rate_limit() from public, anon, authenticated;

drop trigger if exists user_reports_rate_limit_trg on public.user_reports;
create trigger user_reports_rate_limit_trg
  before insert on public.user_reports
  for each row execute function public.enforce_report_rate_limit();
