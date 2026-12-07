create table public.payment_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  name text not null,
  credentials_ciphertext text not null,
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_connections_name_check check (char_length(btrim(name)) > 0)
);

alter table public.payment_connections enable row level security;

create policy payment_connections_select on public.payment_connections
for select to authenticated
using (organization_id = public.my_org() and public.is_manager());

create policy payment_connections_write on public.payment_connections
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

grant select, insert, update, delete on public.payment_connections to authenticated;
