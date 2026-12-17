-- Profile policies cannot query profiles. That re-enters the same policy.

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

drop policy if exists vertical_members_lead_insert on public.vertical_members;
create policy vertical_members_lead_insert on public.vertical_members
for insert to authenticated
with check (
  public.my_role() = 'sales'
  and public.company_team_model() = 'teams'
  and public.actor_is_team_lead()
  and public.actor_on_vertical(vertical_id)
  and public.is_direct_report(profile_id)
);

revoke all on function public.actor_is_team_lead() from public, anon;
grant execute on function public.actor_is_team_lead() to authenticated;
revoke all on function public.actor_on_vertical(uuid) from public, anon;
grant execute on function public.actor_on_vertical(uuid) to authenticated;
revoke all on function public.is_direct_report(uuid) from public, anon;
grant execute on function public.is_direct_report(uuid) to authenticated;
