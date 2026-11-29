-- Server-checked gifts and protected profile fields.
-- 1) wallet_send_gift(): in one transaction, debit the sender, credit the recipient's
--    earnings and record the gift. Called by the wallet-action Edge Function, which
--    looks up the gift price and revenue share from platform_settings.
-- 2) Signed-in users can still update their own profile, but no longer badge_tier or
--    is_ai: badges are bought or earned through wallet-action (service role).
-- 3) Clients stop inserting gift_events directly; only the server records gifts.
-- 4) Closes two ways to create money from nothing:
--    - cashout_requests could be inserted directly, skipping the earnings debit in
--      request_cashout(); approving one paid out money the user never earned, and
--      rejecting one (cashout_review refunds) added earnings.
--    - user_ad_submissions could be inserted with any tokens_paid without paying;
--      rejecting the ad refunded that amount. Ads are now submitted through
--      wallet-action (submit_ad), which charges and records them together.
--
-- Rollback: drop trigger profiles_protect_fields_trg on public.profiles;
--           drop function public.profiles_protect_fields();
--           drop function public.wallet_send_gift(uuid, uuid, integer, numeric, text, text, text, jsonb);
--           recreate policy gift_events_insert_sender (insert, with check auth.uid() = sender_id);
--           recreate policies cashout_insert_own and user_ad_submissions_insert_own as in
--           20260324200000_business_invariants_checks.sql.

create or replace function public.wallet_send_gift(
  p_sender uuid,
  p_recipient uuid,
  p_tokens integer,
  p_earnings numeric,
  p_gift_id text,
  p_gift_name text,
  p_reference text,
  p_meta jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_debit jsonb;
  v_credit boolean := false;
begin
  if p_sender is null or coalesce(p_tokens, 0) <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_gift');
  end if;
  if p_recipient = p_sender then
    return jsonb_build_object('ok', false, 'error', 'self_gift');
  end if;

  v_debit := public.wallet_apply_delta(
    p_sender, -p_tokens, 'gift_debit', p_reference,
    coalesce(p_meta, '{}'::jsonb) || jsonb_build_object(
      'purpose', 'gift', 'gift_id', p_gift_id, 'recipient_id', p_recipient,
      'actor_user_id', p_sender, 'actor_label', 'user', 'reason', 'gift'
    )
  );
  if coalesce((v_debit ->> 'ok')::boolean, false) is not true then
    return v_debit;
  end if;

  if p_recipient is not null then
    insert into public.gift_events (sender_id, recipient_id, gift_id, gift_name, token_value)
    values (p_sender, p_recipient, left(p_gift_id, 40), left(coalesce(p_gift_name, ''), 40), p_tokens);

    if coalesce(p_earnings, 0) > 0 then
      update public.user_account
      set earnings = earnings + round(p_earnings, 2)
      where user_id = p_recipient;
      v_credit := found;
    end if;
  end if;

  return v_debit || jsonb_build_object('recipient_credited', v_credit, 'earnings_credited', case when v_credit then round(p_earnings, 2) else 0 end);
end;
$$;

revoke all on function public.wallet_send_gift(uuid, uuid, integer, numeric, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.wallet_send_gift(uuid, uuid, integer, numeric, text, text, text, jsonb) to service_role;

-- Profile fields only the server may change.
create or replace function public.profiles_protect_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('authenticated', 'anon') then
    new.badge_tier := old.badge_tier;
    new.is_ai := old.is_ai;
  end if;
  return new;
end;
$$;

revoke all on function public.profiles_protect_fields() from public, anon, authenticated;

drop trigger if exists profiles_protect_fields_trg on public.profiles;
create trigger profiles_protect_fields_trg
  before update on public.profiles
  for each row execute function public.profiles_protect_fields();

drop policy if exists "gift_events_insert_sender" on public.gift_events;

-- request_cashout() is SECURITY DEFINER and keeps working without this policy.
drop policy if exists "cashout_insert_own" on public.cashout_requests;

-- Ad submissions are created by wallet-action (service role) after charging the tokens.
drop policy if exists "user_ad_submissions_insert_own" on public.user_ad_submissions;
