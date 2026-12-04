-- Named colors and reusable lists belong to one vertical.
-- A sales tier points at a named color so the org chart can tint by tier.

create table public.vertical_colors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  name text not null,
  color text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (vertical_id, name)
);

create table public.vertical_lists (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (vertical_id, name)
);

create table public.vertical_list_values (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  list_id uuid not null references public.vertical_lists (id) on delete cascade,
  value text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (list_id, value)
);

alter table public.sales_tiers
  add column color_id uuid references public.vertical_colors (id) on delete set null;

alter table public.vertical_colors enable row level security;
alter table public.vertical_lists enable row level security;
alter table public.vertical_list_values enable row level security;

create policy vertical_colors_select on public.vertical_colors
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() in ('super_admin', 'admin', 'accounting')
    or public.is_on_vertical(vertical_id)
  )
);

create policy vertical_colors_write on public.vertical_colors
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy vertical_lists_select on public.vertical_lists
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() in ('super_admin', 'admin', 'accounting')
    or public.is_on_vertical(vertical_id)
  )
);

create policy vertical_lists_write on public.vertical_lists
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy vertical_list_values_select on public.vertical_list_values
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() in ('super_admin', 'admin', 'accounting')
    or public.is_on_vertical(vertical_id)
  )
);

create policy vertical_list_values_write on public.vertical_list_values
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

insert into public.vertical_colors (organization_id, vertical_id, name, color, position)
select v.organization_id, v.id, palette.name, palette.color, palette.position
from public.verticals v
cross join (
  values
    ('Navy', '#1e3a5f', 0),
    ('Teal', '#0f766e', 1),
    ('Copper', '#c2410c', 2),
    ('Indigo', '#4338ca', 3)
) as palette(name, color, position)
where not exists (
  select 1
  from public.vertical_colors existing
  where existing.vertical_id = v.id
    and existing.name = palette.name
);

update public.sales_tiers as tier
set color_id = match.color_id
from (
  select distinct on (tier_row.id) tier_row.id as tier_id, color_row.id as color_id
  from public.sales_tiers tier_row
  join public.vertical_colors color_row
    on color_row.organization_id = tier_row.organization_id
    and (
      (tier_row.name = 'Account manager' and color_row.name = 'Navy')
      or (tier_row.name = 'Regional manager' and color_row.name = 'Teal')
      or (tier_row.name = 'Territory manager' and color_row.name = 'Copper')
      or (tier_row.name = 'Salesperson' and color_row.name = 'Indigo')
    )
  where tier_row.color_id is null
  order by tier_row.id, color_row.position
) as match
where tier.id = match.tier_id;
