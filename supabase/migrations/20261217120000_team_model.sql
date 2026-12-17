-- A company uses sales tiers or team leads. The reporting chain stays one tree.

alter table public.organizations
  add column team_model text not null default 'tiers';

alter table public.organizations
  add constraint organizations_team_model_check
  check (team_model in ('tiers', 'teams'));

alter table public.profiles
  add column team_lead boolean not null default false;

update public.profiles person
set team_lead = true
where person.role = 'sales'
  and exists (
    select 1
    from public.profiles child
    where child.reports_to = person.id
  );

create or replace function public.company_team_model()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select org.team_model from public.organizations org where org.id = public.my_org()),
    'tiers'
  );
$$;

create or replace function public.downline_ids(p_profile uuid)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  mode text;
  lead boolean;
begin
  select org.team_model, profile.team_lead
    into mode, lead
  from public.profiles profile
  join public.organizations org on org.id = profile.organization_id
  where profile.id = p_profile;

  if mode is null then
    return;
  end if;

  if mode = 'teams' and not coalesce(lead, false) then
    return query select p_profile;
    return;
  end if;

  return query
  with recursive tree as (
    select profile.id
    from public.profiles profile
    where profile.id = p_profile
    union all
    select child.id
    from public.profiles child
    join tree parent on child.reports_to = parent.id
    where child.organization_id = (
      select profile.organization_id
      from public.profiles profile
      where profile.id = p_profile
    )
  )
  select tree.id from tree;
end;
$$;

create or replace function public.visible_assignee_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select public.downline_ids(public.effective_uid());
$$;

create or replace function public.set_team_model(p_model text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.my_role() not in ('super_admin', 'admin') then
    raise exception 'You cannot change the team model';
  end if;
  if p_model not in ('tiers', 'teams') then
    raise exception 'Choose tiers or teams';
  end if;
  update public.organizations
  set team_model = p_model
  where id = public.my_org();

  if p_model = 'teams' then
    update public.profiles person
    set team_lead = true
    where person.organization_id = public.my_org()
      and person.role = 'sales'
      and exists (
        select 1
        from public.profiles child
        where child.reports_to = person.id
      );
  end if;
end;
$$;

create or replace function public.enforce_profile_shape()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.user_role;
  mode text;
  child_rank integer;
  top_rank integer;
  parent_rank integer;
begin
  actor := public.my_role();

  select org.team_model into mode
  from public.organizations org
  where org.id = new.organization_id;
  if mode is null then
    mode := 'tiers';
  end if;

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
      or new.team_lead is distinct from old.team_lead
    then
      raise exception 'You can only update your name';
    end if;
  end if;

  if tg_op = 'UPDATE'
    and actor = 'sales'
    and public.effective_uid() is distinct from old.id
  then
    if mode is distinct from 'teams'
      or old.reports_to is distinct from public.effective_uid()
      or new.reports_to is distinct from old.reports_to
      or new.role is distinct from old.role
      or new.organization_id is distinct from old.organization_id
      or new.email is distinct from old.email
      or new.full_name is distinct from old.full_name
      or new.sales_tier_id is distinct from old.sales_tier_id
      or not exists (
        select 1
        from public.profiles me
        where me.id = public.effective_uid()
          and me.team_lead
      )
    then
      raise exception 'You can only change whether a direct report is a team lead';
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
    if not (
      actor = 'sales'
      and mode = 'teams'
      and new.role = 'sales'
      and new.reports_to = public.effective_uid()
      and new.organization_id = public.my_org()
      and exists (
        select 1
        from public.profiles me
        where me.id = public.effective_uid()
          and me.team_lead
          and me.organization_id = new.organization_id
      )
    ) then
      raise exception 'Not allowed to create users';
    end if;
  end if;

  if new.role = 'sales' then
    if new.reports_to = new.id then
      raise exception 'A person cannot report to themselves';
    end if;

    if new.reports_to is not null and exists (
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

    if mode = 'teams' then
      if new.reports_to is not null and not exists (
        select 1
        from public.profiles parent
        where parent.id = new.reports_to
          and parent.organization_id = new.organization_id
          and parent.role = 'sales'
          and parent.team_lead
      ) then
        raise exception 'This person has to report to a team lead';
      end if;

      if not new.team_lead and exists (
        select 1
        from public.profiles child
        where child.reports_to = new.id
      ) then
        raise exception 'This person still has people on their team';
      end if;
    else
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
        select tier.rank into parent_rank
        from public.profiles parent
        join public.sales_tiers tier on tier.id = parent.sales_tier_id
        where parent.id = new.reports_to
          and parent.organization_id = new.organization_id
          and parent.role = 'sales';

        if parent_rank is null or parent_rank >= child_rank then
          raise exception 'This person has to report to someone on a higher tier';
        end if;
      end if;
    end if;
  else
    new.sales_tier_id := null;
    new.reports_to := null;
    new.team_lead := false;
  end if;

  return new;
end;
$$;

create or replace function public.validate_sales_tree()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid := coalesce(new.organization_id, old.organization_id);
  top_rank integer;
begin
  if exists (
    select 1
    from public.organizations company
    where company.id = org
      and company.team_model = 'teams'
  ) then
    return null;
  end if;

  select min(rank) into top_rank
  from public.sales_tiers
  where organization_id = org;

  if exists (
    select 1
    from public.profiles child
    join public.sales_tiers child_tier on child_tier.id = child.sales_tier_id
    left join public.profiles parent on parent.id = child.reports_to
    left join public.sales_tiers parent_tier on parent_tier.id = parent.sales_tier_id
    where child.organization_id = org
      and child.role = 'sales'
      and (
        (top_rank is not null and child_tier.rank = top_rank and child.reports_to is not null)
        or (top_rank is not null and child_tier.rank > top_rank and child.reports_to is null)
        or (
          child.reports_to is not null
          and (parent_tier.rank is null or parent_tier.rank >= child_tier.rank)
        )
      )
  ) then
    raise exception 'Sales tiers no longer match who reports to whom. Move people first.';
  end if;

  return null;
end;
$$;

create or replace function public.api_assignee_allowed(p_credential jsonb, p_assignee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles profile
    where profile.id = p_assignee
      and profile.organization_id = (p_credential ->> 'organizationId')::uuid
      and profile.role in ('sales', 'admin', 'super_admin')
      and (
        profile.role in ('admin', 'super_admin')
        or exists (
          select 1
          from public.vertical_members member
          where member.vertical_id = (p_credential ->> 'verticalId')::uuid
            and member.profile_id = profile.id
        )
      )
      and (
        p_credential ->> 'role' <> 'sales'
        or profile.id in (
          select public.downline_ids((p_credential ->> 'profileId')::uuid)
        )
      )
  );
$$;

create or replace function public.api_can_view_account(
  p_credential jsonb,
  p_org uuid,
  p_vertical uuid,
  p_assignee uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_org = (p_credential ->> 'organizationId')::uuid
    and p_vertical = (p_credential ->> 'verticalId')::uuid
    and (
      p_credential ->> 'role' in ('super_admin', 'admin', 'accounting')
      or (
        p_credential ->> 'role' = 'sales'
        and p_assignee is not null
        and p_assignee in (
          select public.downline_ids((p_credential ->> 'profileId')::uuid)
        )
      )
    );
$$;

-- Policies cannot query profiles directly. That re-enters the profiles policy.

create or replace function public.actor_is_team_lead()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles me
    where me.id = public.effective_uid()
      and me.team_lead
  );
$$;

create or replace function public.actor_on_vertical(p_vertical uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.vertical_members mine
    where mine.vertical_id = p_vertical
      and mine.profile_id = public.effective_uid()
  );
$$;

create or replace function public.is_direct_report(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles person
    where person.id = p_profile
      and person.reports_to = public.effective_uid()
      and person.role = 'sales'
      and person.organization_id = public.my_org()
  );
$$;

drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles
for insert to authenticated
with check (
  organization_id = public.my_org()
  and (
    public.my_role() = 'super_admin'
    or (public.my_role() = 'admin' and role <> 'super_admin')
    or (
      public.my_role() = 'sales'
      and public.company_team_model() = 'teams'
      and role = 'sales'
      and reports_to = public.effective_uid()
      and public.actor_is_team_lead()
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
    or (
      public.my_role() = 'sales'
      and public.company_team_model() = 'teams'
      and reports_to = public.effective_uid()
      and public.actor_is_team_lead()
    )
  )
)
with check (
  organization_id = public.my_org()
  and (
    public.my_role() = 'super_admin'
    or (public.my_role() = 'admin' and role <> 'super_admin')
    or id = public.effective_uid()
    or (
      public.my_role() = 'sales'
      and public.company_team_model() = 'teams'
      and reports_to = public.effective_uid()
      and public.actor_is_team_lead()
    )
  )
);

create policy vertical_members_lead_insert on public.vertical_members
for insert to authenticated
with check (
  public.my_role() = 'sales'
  and public.company_team_model() = 'teams'
  and public.actor_is_team_lead()
  and public.actor_on_vertical(vertical_id)
  and public.is_direct_report(profile_id)
);

revoke all on function public.downline_ids(uuid) from public, anon, authenticated, service_role;
revoke all on function public.company_team_model() from public, anon;
grant execute on function public.company_team_model() to authenticated;
revoke all on function public.set_team_model(text) from public, anon;
grant execute on function public.set_team_model(text) to authenticated;
revoke all on function public.actor_is_team_lead() from public, anon;
grant execute on function public.actor_is_team_lead() to authenticated;
revoke all on function public.is_direct_report(uuid) from public, anon;
grant execute on function public.is_direct_report(uuid) to authenticated;
revoke all on function public.actor_on_vertical(uuid) from public, anon;
grant execute on function public.actor_on_vertical(uuid) to authenticated;
