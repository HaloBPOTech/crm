-- Identifiers name a person on a vertical. API keys are master or limited
-- to a set of those people. No public routes use this yet.

create table public.profile_identifiers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  value text not null,
  kind text not null,
  created_at timestamptz not null default now(),
  unique (vertical_id, value),
  constraint profile_identifiers_kind_check check (kind in ('internal', 'external')),
  constraint profile_identifiers_value_length check (
    char_length(btrim(value)) > 0 and char_length(value) <= 80
  )
);

create unique index profile_identifiers_one_internal
  on public.profile_identifiers (vertical_id, profile_id)
  where kind = 'internal';

create index profile_identifiers_profile_idx
  on public.profile_identifiers (vertical_id, profile_id);

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  name text not null,
  key_prefix text not null,
  key_hash text not null,
  master boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (key_prefix),
  constraint api_keys_name_length check (char_length(btrim(name)) > 0 and char_length(name) <= 80),
  constraint api_keys_prefix_length check (char_length(key_prefix) >= 8)
);

create index api_keys_vertical_idx on public.api_keys (vertical_id, created_at desc);

create table public.api_key_profiles (
  key_id uuid not null references public.api_keys (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  primary key (key_id, profile_id)
);

create or replace function public.enforce_profile_identifier_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  vertical_org uuid;
  profile_org uuid;
begin
  select organization_id into vertical_org from public.verticals where id = new.vertical_id;
  select organization_id into profile_org from public.profiles where id = new.profile_id;

  if vertical_org is distinct from new.organization_id
     or profile_org is distinct from new.organization_id then
    raise exception 'Identifier must stay inside one organization';
  end if;

  return new;
end;
$$;

create trigger profile_identifiers_same_org
before insert or update on public.profile_identifiers
for each row execute function public.enforce_profile_identifier_org();

create or replace function public.enforce_api_key_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  vertical_org uuid;
begin
  select organization_id into vertical_org from public.verticals where id = new.vertical_id;
  if vertical_org is distinct from new.organization_id then
    raise exception 'API key must stay inside one organization';
  end if;
  return new;
end;
$$;

create trigger api_keys_same_org
before insert or update on public.api_keys
for each row execute function public.enforce_api_key_org();

create or replace function public.enforce_api_key_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  key_org uuid;
  key_vertical uuid;
  key_master boolean;
  profile_org uuid;
begin
  select organization_id, vertical_id, master
    into key_org, key_vertical, key_master
  from public.api_keys
  where id = new.key_id;

  select organization_id into profile_org from public.profiles where id = new.profile_id;

  if key_master then
    raise exception 'A master key is not limited to people';
  end if;

  if profile_org is distinct from key_org then
    raise exception 'API key people must stay inside one organization';
  end if;

  if not exists (
    select 1
    from public.profile_identifiers
    where vertical_id = key_vertical
      and profile_id = new.profile_id
      and kind = 'internal'
  ) then
    raise exception 'Choose a person on this vertical';
  end if;

  return new;
end;
$$;

create trigger api_key_profiles_same_key
before insert or update on public.api_key_profiles
for each row execute function public.enforce_api_key_profile();

create or replace function public.issue_internal_identifier()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid;
  candidate text;
begin
  if exists (
    select 1
    from public.profile_identifiers
    where vertical_id = new.vertical_id
      and profile_id = new.profile_id
      and kind = 'internal'
  ) then
    return new;
  end if;

  select organization_id into org from public.verticals where id = new.vertical_id;

  loop
    candidate := 'id_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20);
    exit when not exists (
      select 1 from public.profile_identifiers where vertical_id = new.vertical_id and value = candidate
    );
  end loop;

  insert into public.profile_identifiers (
    organization_id, vertical_id, profile_id, value, kind
  ) values (
    org, new.vertical_id, new.profile_id, candidate, 'internal'
  );

  return new;
end;
$$;

create trigger vertical_members_issue_identifier
after insert on public.vertical_members
for each row execute function public.issue_internal_identifier();

alter table public.profile_identifiers enable row level security;
alter table public.api_keys enable row level security;
alter table public.api_key_profiles enable row level security;

create policy profile_identifiers_select on public.profile_identifiers
for select to authenticated
using (organization_id = public.my_org() and public.is_manager());

create policy profile_identifiers_write on public.profile_identifiers
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy api_keys_select on public.api_keys
for select to authenticated
using (organization_id = public.my_org() and public.is_manager());

create policy api_keys_insert on public.api_keys
for insert to authenticated
with check (organization_id = public.my_org() and public.is_manager());

create policy api_keys_delete on public.api_keys
for delete to authenticated
using (organization_id = public.my_org() and public.is_manager());

create policy api_key_profiles_select on public.api_key_profiles
for select to authenticated
using (
  exists (
    select 1
    from public.api_keys key
    where key.id = key_id
      and key.organization_id = public.my_org()
      and public.is_manager()
  )
);

create policy api_key_profiles_insert on public.api_key_profiles
for insert to authenticated
with check (
  exists (
    select 1
    from public.api_keys key
    where key.id = key_id
      and key.organization_id = public.my_org()
      and public.is_manager()
  )
);

create policy api_key_profiles_delete on public.api_key_profiles
for delete to authenticated
using (
  exists (
    select 1
    from public.api_keys key
    where key.id = key_id
      and key.organization_id = public.my_org()
      and public.is_manager()
  )
);

insert into public.profile_identifiers (organization_id, vertical_id, profile_id, value, kind)
select vertical.organization_id,
       member.vertical_id,
       member.profile_id,
       'id_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20),
       'internal'
from public.vertical_members member
join public.verticals vertical on vertical.id = member.vertical_id;

insert into public.profile_identifiers (organization_id, vertical_id, profile_id, value, kind)
select vertical.organization_id,
       vertical.id,
       profile.id,
       'id_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20),
       'internal'
from public.profiles profile
join public.verticals vertical on vertical.organization_id = profile.organization_id
where profile.role in ('super_admin', 'admin')
  and not exists (
    select 1
    from public.profile_identifiers existing
    where existing.vertical_id = vertical.id
      and existing.profile_id = profile.id
      and existing.kind = 'internal'
  );
