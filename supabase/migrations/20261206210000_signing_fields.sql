-- Allowed SignNow field names for one vertical.
-- A signing template can only map names from this list.

create table public.signing_fields (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (vertical_id, name),
  constraint signing_fields_name_not_blank check (char_length(btrim(name)) > 0)
);

create index signing_fields_vertical_idx
  on public.signing_fields (vertical_id, position);

create or replace function public.enforce_signing_field_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  vertical_org uuid;
begin
  select organization_id into vertical_org
  from public.verticals
  where id = new.vertical_id;

  if vertical_org is distinct from new.organization_id then
    raise exception 'Signing field must stay inside one organization';
  end if;

  return new;
end;
$$;

create trigger signing_fields_same_org
before insert or update on public.signing_fields
for each row execute function public.enforce_signing_field_org();

alter table public.signing_fields enable row level security;

create policy signing_fields_select on public.signing_fields
for select to authenticated
using (organization_id = public.my_org());

create policy signing_fields_write on public.signing_fields
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());
