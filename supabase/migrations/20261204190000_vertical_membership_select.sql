-- Sales can read a vertical, and its form, only when they belong to it.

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
      and profile_id = auth.uid()
  );
$$;

revoke all on function public.is_on_vertical(uuid) from public, anon;
grant execute on function public.is_on_vertical(uuid) to authenticated;

drop policy if exists verticals_select on public.verticals;
create policy verticals_select on public.verticals
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() in ('super_admin', 'admin', 'accounting')
    or public.is_on_vertical(id)
  )
);

drop policy if exists statuses_select on public.statuses;
create policy statuses_select on public.statuses
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() in ('super_admin', 'admin', 'accounting')
    or public.is_on_vertical(vertical_id)
  )
);

drop policy if exists form_sections_select on public.form_sections;
create policy form_sections_select on public.form_sections
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() in ('super_admin', 'admin', 'accounting')
    or public.is_on_vertical(vertical_id)
  )
);

drop policy if exists form_fields_select on public.form_fields;
create policy form_fields_select on public.form_fields
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() in ('super_admin', 'admin', 'accounting')
    or public.is_on_vertical(vertical_id)
  )
);

drop policy if exists document_types_select on public.document_types;
create policy document_types_select on public.document_types
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() in ('super_admin', 'admin', 'accounting')
    or public.is_on_vertical(vertical_id)
  )
);
