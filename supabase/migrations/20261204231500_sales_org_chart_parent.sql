-- A salesperson's org chart is their direct manager, themselves, and everyone under them.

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
    select person.id
    from (
      select id from down
      union
      select parent.id
      from public.profiles self
      join public.profiles parent on parent.id = self.reports_to
      where self.id = public.effective_uid()
        and self.organization_id = public.my_org()
        and self.role = 'sales'
        and parent.organization_id = public.my_org()
        and parent.role = 'sales'
    ) person
    where exists (
      select 1
      from public.vertical_members vm
      where vm.profile_id = person.id
        and vm.vertical_id = p_vertical
    )
  )
  select p.id, p.full_name, p.email, p.sales_tier_id, p.reports_to
  from public.profiles p
  join visible v on v.id = p.id
$$;
