-- Admin panel on real data.
-- 1) platform_settings gains the gift and badge catalogs, so admin edits reach every
--    user instead of living in one browser's localStorage. Clients keep read access
--    through the existing platform_settings_select_authenticated policy; writes go
--    through the admin-data Edge Function (service role).
-- 2) cashout_review(): one transaction for reviewing a cash-out request. Rejecting
--    returns the amount to the user's earnings; marking paid adds it to transferred_out.
--
-- Rollback: drop function public.cashout_review(uuid, text, uuid, text);
--           alter table public.platform_settings drop column gifts, drop column badges;

alter table public.platform_settings
  add column if not exists gifts jsonb not null default '[]'::jsonb,
  add column if not exists badges jsonb not null default '[]'::jsonb;

insert into public.platform_settings (id) values (1)
on conflict (id) do nothing;

create or replace function public.cashout_review(
  p_request_id uuid,
  p_action text,
  p_reviewer uuid,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.cashout_requests%rowtype;
  v_next text;
begin
  if p_action not in ('approve', 'reject', 'paid') then
    return jsonb_build_object('ok', false, 'error', 'invalid_action');
  end if;

  select * into v_req
  from public.cashout_requests
  where id = p_request_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  v_next := case p_action when 'approve' then 'approved' when 'paid' then 'paid' else 'rejected' end;

  if v_req.status = 'pending' and v_next not in ('approved', 'rejected', 'paid')
     or v_req.status = 'approved' and v_next <> 'paid'
     or v_req.status in ('paid', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'invalid_transition', 'status', v_req.status);
  end if;

  update public.cashout_requests
  set status = v_next,
      reviewed_by = p_reviewer,
      reviewed_at = now(),
      notes = left(coalesce(p_notes, ''), 2000)
  where id = p_request_id;

  if v_next = 'rejected' then
    update public.user_account
    set earnings = earnings + v_req.amount
    where user_id = v_req.user_id;
  elsif v_next = 'paid' then
    update public.user_account
    set transferred_out = transferred_out + v_req.amount
    where user_id = v_req.user_id;
  end if;

  perform public.audit_log_event(
    p_action => 'payout.review.' || p_action,
    p_actor_user_id => p_reviewer,
    p_actor_label => 'admin',
    p_target_user_id => v_req.user_id,
    p_amount => v_req.amount,
    p_reason => coalesce(nullif(p_notes, ''), 'cashout_' || p_action),
    p_metadata => jsonb_build_object('cashout_request_id', v_req.id, 'status', v_next)
  );

  return jsonb_build_object('ok', true, 'id', v_req.id, 'user_id', v_req.user_id, 'amount', v_req.amount, 'status', v_next);
end;
$$;

revoke all on function public.cashout_review(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.cashout_review(uuid, text, uuid, text) to service_role;
