-- 18+ age gate.
-- Birthdates are private: they live in user_private (owner can read their own row only),
-- while profiles.age, which every signed-in user can see, is derived from them.
-- confirm_birthdate() is the only way to set a birthdate. An answer under 18 locks the
-- account against retrying with another date.
--
-- Rollback: drop function public.confirm_birthdate(date);
--           restore public.profiles_protect_fields() from 20261129230000;
--           drop table public.user_private;

create table if not exists public.user_private (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  birthdate date,
  age_confirmed_at timestamptz,
  underage_locked_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.user_private enable row level security;
revoke all on table public.user_private from anon;
revoke insert, update, delete on table public.user_private from authenticated;
grant select on table public.user_private to authenticated;

drop policy if exists "user_private_select_own" on public.user_private;
create policy "user_private_select_own"
  on public.user_private for select
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.confirm_birthdate(p_birthdate date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_row public.user_private%rowtype;
  v_age integer;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  select * into v_row from public.user_private where user_id = uid;
  if found and v_row.underage_locked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'underage');
  end if;
  if found and v_row.birthdate is not null then
    return jsonb_build_object('ok', false, 'error', 'already_confirmed');
  end if;

  if p_birthdate is null or p_birthdate > current_date or p_birthdate < date '1900-01-01' then
    return jsonb_build_object('ok', false, 'error', 'invalid_date');
  end if;

  v_age := extract(year from age(current_date, p_birthdate))::integer;

  if v_age < 18 then
    insert into public.user_private (user_id, underage_locked_at)
    values (uid, now())
    on conflict (user_id) do update set underage_locked_at = now();
    return jsonb_build_object('ok', false, 'error', 'underage');
  end if;

  -- Set the age before recording the birthdate: once it is recorded, profile updates
  -- from a signed-in session can no longer change age.
  update public.profiles set age = least(v_age, 100) where id = uid;

  insert into public.user_private (user_id, birthdate, age_confirmed_at)
  values (uid, p_birthdate, now())
  on conflict (user_id) do update
    set birthdate = excluded.birthdate, age_confirmed_at = excluded.age_confirmed_at;

  return jsonb_build_object('ok', true, 'age', v_age);
end;
$$;

revoke all on function public.confirm_birthdate(date) from public, anon;
grant execute on function public.confirm_birthdate(date) to authenticated;

-- Age now follows the birthdate, so users can't edit it directly once confirmed.
create or replace function public.profiles_protect_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('authenticated', 'anon') then
    new.badge_tier := old.badge_tier;
    new.is_ai := old.is_ai;
    if exists (select 1 from public.user_private up where up.user_id = old.id and up.birthdate is not null) then
      new.age := old.age;
    end if;
  end if;
  return new;
end;
$$;
