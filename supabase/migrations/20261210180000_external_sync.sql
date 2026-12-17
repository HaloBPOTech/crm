-- A vertical can describe how to read an outside record and map it onto form fields.

create table public.external_sync_profiles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  name text not null,
  enabled boolean not null default true,
  method text not null default 'GET',
  url_template text not null,
  content_type text not null default 'none',
  timeout_ms integer not null default 10000,
  headers jsonb not null default '[]'::jsonb,
  query jsonb not null default '[]'::jsonb,
  body_template text not null default '',
  auth_type text not null default 'none',
  auth_key_name text not null default '',
  auth_username text not null default '',
  credentials_ciphertext text,
  extractors jsonb not null default '[]'::jsonb,
  mappings jsonb not null default '[]'::jsonb,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (vertical_id, name),
  constraint external_sync_profiles_name_length check (
    char_length(btrim(name)) > 0 and char_length(name) <= 80
  ),
  constraint external_sync_profiles_url_length check (
    char_length(btrim(url_template)) > 0 and char_length(url_template) <= 2000
  ),
  constraint external_sync_profiles_method_check check (
    method in ('GET', 'POST', 'PUT', 'PATCH')
  ),
  constraint external_sync_profiles_content_type_check check (
    content_type in ('none', 'json', 'form')
  ),
  constraint external_sync_profiles_auth_type_check check (
    auth_type in ('none', 'bearer', 'basic', 'api-key-header', 'api-key-query')
  ),
  constraint external_sync_profiles_timeout_check check (
    timeout_ms between 1000 and 60000
  )
);

create index external_sync_profiles_vertical_idx
  on public.external_sync_profiles (vertical_id, position, created_at);

create table public.external_sync_links (
  profile_id uuid not null references public.external_sync_profiles (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  external_id text not null,
  updated_at timestamptz not null default now(),
  primary key (profile_id, account_id),
  unique (profile_id, external_id),
  constraint external_sync_links_external_id_length check (
    char_length(btrim(external_id)) > 0 and char_length(external_id) <= 200
  )
);

create index external_sync_links_account_idx
  on public.external_sync_links (account_id);

create or replace function public.enforce_external_sync_profile_org()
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
    raise exception 'Sync profile must stay inside one organization';
  end if;

  return new;
end;
$$;

create trigger external_sync_profiles_same_org
before insert or update on public.external_sync_profiles
for each row execute function public.enforce_external_sync_profile_org();

create or replace function public.enforce_external_sync_link()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  profile_org uuid;
  profile_vertical uuid;
  account_org uuid;
  account_vertical uuid;
begin
  select organization_id, vertical_id
    into profile_org, profile_vertical
  from public.external_sync_profiles
  where id = new.profile_id;

  select organization_id, vertical_id
    into account_org, account_vertical
  from public.accounts
  where id = new.account_id;

  if profile_org is distinct from new.organization_id
     or account_org is distinct from new.organization_id
     or profile_vertical is distinct from account_vertical then
    raise exception 'Sync link must stay on the profile vertical';
  end if;

  return new;
end;
$$;

create trigger external_sync_links_same_vertical
before insert or update on public.external_sync_links
for each row execute function public.enforce_external_sync_link();

alter table public.external_sync_profiles enable row level security;
alter table public.external_sync_links enable row level security;

create policy external_sync_profiles_select on public.external_sync_profiles
for select to authenticated
using (organization_id = public.my_org());

create policy external_sync_profiles_write on public.external_sync_profiles
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy external_sync_links_select on public.external_sync_links
for select to authenticated
using (organization_id = public.my_org());

create policy external_sync_links_write on public.external_sync_links
for all to authenticated
using (
  organization_id = public.my_org()
  and exists (
    select 1
    from public.accounts account
    where account.id = external_sync_links.account_id
      and public.can_edit_account_row(
        account.organization_id,
        account.vertical_id,
        account.assignee_id
      )
  )
)
with check (
  organization_id = public.my_org()
  and exists (
    select 1
    from public.accounts account
    join public.external_sync_profiles profile on profile.id = external_sync_links.profile_id
    where account.id = external_sync_links.account_id
      and profile.vertical_id = account.vertical_id
      and profile.organization_id = account.organization_id
      and public.can_edit_account_row(
        account.organization_id,
        account.vertical_id,
        account.assignee_id
      )
  )
);
