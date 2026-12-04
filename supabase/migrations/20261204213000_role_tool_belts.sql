-- Tool belts belong to a company role, not a sales tier.

create table public.tool_belt_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  role public.user_role not null,
  tool_key text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (organization_id, role, tool_key)
);

alter table public.tool_belt_items enable row level security;

create or replace function public.can_edit_tool_belt(target public.user_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case public.my_role()
    when 'super_admin' then true
    when 'admin' then target is distinct from 'super_admin'
    else false
  end
$$;

create policy tool_belt_items_select on public.tool_belt_items
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    role = public.my_role()
    or public.can_edit_tool_belt(role)
  )
);

create policy tool_belt_items_write on public.tool_belt_items
for all to authenticated
using (
  organization_id = public.my_org()
  and public.can_edit_tool_belt(role)
)
with check (
  organization_id = public.my_org()
  and public.can_edit_tool_belt(role)
);

revoke all on function public.can_edit_tool_belt(public.user_role) from public, anon;
grant execute on function public.can_edit_tool_belt(public.user_role) to authenticated;
