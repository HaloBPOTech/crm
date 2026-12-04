-- A super admin can view the app as someone else in the same company.
-- The sign-in stays theirs. Helpers below follow the person they picked.

create table public.impersonations (
  actor_id uuid primary key references public.profiles (id) on delete cascade,
  target_id uuid not null references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint impersonations_not_self check (actor_id <> target_id)
);

alter table public.impersonations enable row level security;

create or replace function public.effective_uid()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select i.target_id
      from public.impersonations i
      join public.profiles actor on actor.id = i.actor_id
      join public.profiles target on target.id = i.target_id
      where i.actor_id = auth.uid()
        and actor.role = 'super_admin'
        and actor.organization_id = target.organization_id
        and actor.organization_id = i.organization_id
    ),
    auth.uid()
  )
$$;

create or replace function public.my_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = public.effective_uid()
$$;

create or replace function public.my_org()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select organization_id from public.profiles where id = public.effective_uid()
$$;

create or replace function public.visible_assignee_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  with recursive tree as (
    select id
    from public.profiles
    where id = public.effective_uid()
      and organization_id = public.my_org()
    union all
    select child.id
    from public.profiles child
    join tree parent on child.reports_to = parent.id
    where child.organization_id = public.my_org()
  )
  select id from tree
$$;

create or replace function public.can_view_account_row(
  p_org uuid,
  p_vertical uuid,
  p_assignee uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_org = public.my_org()
    and (
      public.my_role() in ('super_admin', 'admin', 'accounting')
      or (
        public.my_role() = 'sales'
        and p_assignee in (select public.visible_assignee_ids())
        and exists (
          select 1
          from public.vertical_members vm
          where vm.vertical_id = p_vertical
            and vm.profile_id = public.effective_uid()
        )
      )
    )
$$;

create or replace function public.is_on_vertical(p_vertical uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.vertical_members
    where vertical_id = p_vertical
      and profile_id = public.effective_uid()
  );
$$;

create or replace function public.enforce_profile_shape()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor public.user_role;
  child_rank integer;
  top_rank integer;
  parent_rank integer;
begin
  actor := public.my_role();

  if tg_op = 'UPDATE'
    and public.effective_uid() = old.id
    and actor is distinct from 'super_admin'
    and actor is distinct from 'admin'
  then
    if new.role is distinct from old.role
      or new.organization_id is distinct from old.organization_id
      or new.sales_tier_id is distinct from old.sales_tier_id
      or new.reports_to is distinct from old.reports_to
      or new.email is distinct from old.email
    then
      raise exception 'You can only update your name';
    end if;
  end if;

  if auth.uid() is not null and actor = 'admin' then
    if tg_op = 'INSERT' and new.role = 'super_admin' then
      raise exception 'Only a super admin can create a super admin';
    end if;
    if tg_op = 'UPDATE' and (old.role = 'super_admin' or new.role = 'super_admin') then
      raise exception 'Only a super admin can change super admin access';
    end if;
  end if;

  if auth.uid() is not null
    and actor is distinct from 'super_admin'
    and actor is distinct from 'admin'
    and tg_op = 'INSERT'
    and exists (select 1 from public.profiles)
  then
    raise exception 'Not allowed to create users';
  end if;

  if new.role = 'sales' then
    if new.sales_tier_id is null then
      raise exception 'Choose a sales tier';
    end if;

    select rank into child_rank
    from public.sales_tiers
    where id = new.sales_tier_id
      and organization_id = new.organization_id;

    if child_rank is null then
      raise exception 'That tier is not in this company';
    end if;

    select min(rank) into top_rank
    from public.sales_tiers
    where organization_id = new.organization_id;

    if child_rank = top_rank and new.reports_to is not null then
      raise exception 'The top tier does not report to anyone';
    end if;

    if child_rank > top_rank and new.reports_to is null then
      raise exception 'Choose who this person reports to';
    end if;

    if new.reports_to is not null then
      if new.reports_to = new.id then
        raise exception 'A person cannot report to themselves';
      end if;

      select tier.rank into parent_rank
      from public.profiles parent
      join public.sales_tiers tier on tier.id = parent.sales_tier_id
      where parent.id = new.reports_to
        and parent.organization_id = new.organization_id
        and parent.role = 'sales';

      if parent_rank is null or parent_rank >= child_rank then
        raise exception 'This person has to report to someone on a higher tier';
      end if;

      if exists (
        with recursive chain as (
          select id, reports_to
          from public.profiles
          where id = new.reports_to
          union all
          select parent.id, parent.reports_to
          from public.profiles parent
          join chain on parent.id = chain.reports_to
        )
        select 1 from chain where id = new.id
      ) then
        raise exception 'That manager would create a loop';
      end if;
    end if;
  else
    new.sales_tier_id := null;
    new.reports_to := null;
  end if;

  return new;
end;
$$;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() in ('super_admin', 'admin', 'accounting')
    or id = public.effective_uid()
    or (
      public.my_role() = 'sales'
      and id in (select public.visible_assignee_ids())
    )
  )
);

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
for update to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() = 'super_admin'
    or (public.my_role() = 'admin' and role <> 'super_admin')
    or id = public.effective_uid()
  )
)
with check (
  organization_id = public.my_org()
  and (
    public.my_role() = 'super_admin'
    or (public.my_role() = 'admin' and role <> 'super_admin')
    or id = public.effective_uid()
  )
);

drop policy if exists profiles_delete on public.profiles;
create policy profiles_delete on public.profiles
for delete to authenticated
using (
  organization_id = public.my_org()
  and id <> public.effective_uid()
  and (
    public.my_role() = 'super_admin'
    or (public.my_role() = 'admin' and role <> 'super_admin')
  )
);

drop policy if exists vertical_members_select on public.vertical_members;
create policy vertical_members_select on public.vertical_members
for select to authenticated
using (
  exists (
    select 1
    from public.verticals v
    where v.id = vertical_id
      and v.organization_id = public.my_org()
  )
  and (
    public.is_manager()
    or public.my_role() = 'accounting'
    or profile_id = public.effective_uid()
    or profile_id in (select public.visible_assignee_ids())
  )
);

create or replace function public.start_impersonation(p_target uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_role public.user_role;
  actor_org uuid;
  target_org uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  select role, organization_id into actor_role, actor_org
  from public.profiles
  where id = auth.uid();

  if actor_role is distinct from 'super_admin' then
    raise exception 'Only a super admin can log in as someone';
  end if;

  if p_target = auth.uid() then
    raise exception 'Pick someone else';
  end if;

  select organization_id into target_org
  from public.profiles
  where id = p_target;

  if target_org is null or target_org is distinct from actor_org then
    raise exception 'That person is not in this company';
  end if;

  insert into public.impersonations (actor_id, target_id, organization_id)
  values (auth.uid(), p_target, actor_org)
  on conflict (actor_id) do update
    set target_id = excluded.target_id,
        organization_id = excluded.organization_id,
        created_at = now();
end;
$$;

create or replace function public.stop_impersonation()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.impersonations where actor_id = auth.uid();
$$;

create or replace function public.current_impersonation()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'actorName', actor.full_name,
    'targetName', target.full_name
  )
  from public.impersonations i
  join public.profiles actor on actor.id = i.actor_id
  join public.profiles target on target.id = i.target_id
  where i.actor_id = auth.uid()
    and actor.role = 'super_admin'
    and actor.organization_id = target.organization_id
    and actor.organization_id = i.organization_id
$$;

revoke all on function public.effective_uid() from public, anon;
revoke all on function public.start_impersonation(uuid) from public, anon;
revoke all on function public.stop_impersonation() from public, anon;
revoke all on function public.current_impersonation() from public, anon;
grant execute on function public.effective_uid() to authenticated;
grant execute on function public.start_impersonation(uuid) to authenticated;
grant execute on function public.stop_impersonation() to authenticated;
grant execute on function public.current_impersonation() to authenticated;

insert into public.tool_belt_items (organization_id, role, tool_key, position)
select id, 'super_admin', 'impersonate', 0
from public.organizations
on conflict (organization_id, role, tool_key) do nothing;
