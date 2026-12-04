-- Sales can read their own place on the org chart.
-- That is themselves and everyone who reports up to them.
-- Someone with no one under them also sees the person they report to.

create or replace function public.org_chart_slice(p_vertical uuid)
returns table (
  id uuid,
  full_name text,
  email text,
  sales_tier_id uuid,
  reports_to uuid
)
language sql
stable
security definer
set search_path = public
as $$
  with recursive down as (
    select p.id
    from public.profiles p
    where p.id = public.effective_uid()
      and p.organization_id = public.my_org()
      and p.role = 'sales'
    union all
    select child.id
    from public.profiles child
    join down parent on child.reports_to = parent.id
    where child.organization_id = public.my_org()
      and child.role = 'sales'
  ),
  visible as (
    select d.id
    from down d
    where exists (
      select 1
      from public.vertical_members vm
      where vm.profile_id = d.id
        and vm.vertical_id = p_vertical
    )
    union
    select parent.id
    from public.profiles self
    join public.profiles parent on parent.id = self.reports_to
    where self.id = public.effective_uid()
      and self.role = 'sales'
      and self.organization_id = public.my_org()
      and parent.role = 'sales'
      and parent.organization_id = self.organization_id
      and not exists (
        select 1
        from public.profiles child
        where child.reports_to = self.id
          and child.role = 'sales'
      )
      and exists (
        select 1
        from public.vertical_members vm
        where vm.profile_id = self.id
          and vm.vertical_id = p_vertical
      )
      and exists (
        select 1
        from public.vertical_members vm
        where vm.profile_id = parent.id
          and vm.vertical_id = p_vertical
      )
  )
  select p.id, p.full_name, p.email, p.sales_tier_id, p.reports_to
  from public.profiles p
  join visible v on v.id = p.id
$$;

revoke all on function public.org_chart_slice(uuid) from public, anon;
grant execute on function public.org_chart_slice(uuid) to authenticated;
