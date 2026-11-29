-- Allow 'ai' and 'media' failure domains, which the app already reports
-- (Gemini replies, camera/microphone and live audio failures).
--
-- Rollback: delete rows with domain in ('ai', 'media'), then restore the check
-- constraint to ('auth', 'rpc', 'realtime', 'storage').

alter table public.monitoring_events
  drop constraint if exists monitoring_events_domain_check;

alter table public.monitoring_events
  add constraint monitoring_events_domain_check
  check (domain in ('auth', 'rpc', 'realtime', 'storage', 'ai', 'media'));
