-- Switching to teams marks anyone who already has reports as a team lead.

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

revoke all on function public.set_team_model(text) from public, anon;
grant execute on function public.set_team_model(text) to authenticated;
