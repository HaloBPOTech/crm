create table public.signing_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  provider text not null,
  name text not null,
  credentials_ciphertext text not null,
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint signing_connections_provider_check check (provider in ('signnow'))
);

create table public.signing_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  connection_id uuid not null references public.signing_connections (id) on delete restrict,
  name text not null,
  documents jsonb not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.signature_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  template_id uuid references public.signing_templates (id) on delete set null,
  connection_id uuid not null references public.signing_connections (id) on delete restrict,
  provider text not null,
  external_id text,
  external_metadata jsonb not null default '{}'::jsonb,
  signing_url text,
  recipient_name text not null default '',
  recipient_email text not null default '',
  status text not null,
  delivery_status text not null default 'pending',
  archive_status text not null default 'not_ready',
  template_snapshot jsonb not null default '{}'::jsonb,
  supersedes_request_id uuid references public.signature_requests (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  signed_at timestamptz,
  archived_at timestamptz,
  last_checked_at timestamptz,
  last_error text,
  constraint signature_requests_provider_check check (provider in ('signnow')),
  constraint signature_requests_status_check
    check (status in ('creating', 'pending', 'signed', 'superseded', 'failed')),
  constraint signature_requests_delivery_check
    check (delivery_status in ('pending', 'sent', 'failed')),
  constraint signature_requests_archive_check
    check (archive_status in ('not_ready', 'pending', 'completed', 'failed'))
);

create unique index signature_requests_one_creating_idx
  on public.signature_requests (account_id)
  where status = 'creating';

create index signature_requests_account_created_idx
  on public.signature_requests (account_id, created_at desc);

create index signature_requests_external_id_idx
  on public.signature_requests (external_id)
  where external_id is not null;

alter table public.files
  add column signature_request_id uuid references public.signature_requests (id) on delete set null,
  add column external_document_id text;

create unique index files_signature_document_idx
  on public.files (signature_request_id, external_document_id)
  where signature_request_id is not null and external_document_id is not null;

create or replace function public.enforce_signing_template_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  connection_org uuid;
  vertical_org uuid;
begin
  select organization_id into connection_org
  from public.signing_connections
  where id = new.connection_id;

  select organization_id into vertical_org
  from public.verticals
  where id = new.vertical_id;

  if connection_org is distinct from new.organization_id
     or vertical_org is distinct from new.organization_id then
    raise exception 'Signing template must stay inside one organization';
  end if;

  return new;
end;
$$;

create trigger signing_templates_same_org
before insert or update on public.signing_templates
for each row execute function public.enforce_signing_template_org();

create or replace function public.enforce_signature_request_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  account_org uuid;
  account_vertical uuid;
  template_org uuid;
  template_vertical uuid;
  template_connection uuid;
  connection_org uuid;
begin
  select organization_id, vertical_id into account_org, account_vertical
  from public.accounts
  where id = new.account_id;

  select organization_id into connection_org
  from public.signing_connections
  where id = new.connection_id;

  if account_org is distinct from new.organization_id
     or connection_org is distinct from new.organization_id then
    raise exception 'Signature request must stay inside one organization';
  end if;

  if new.template_id is not null then
    select organization_id, vertical_id, connection_id
      into template_org, template_vertical, template_connection
    from public.signing_templates
    where id = new.template_id;

    if template_org is distinct from new.organization_id
       or template_vertical is distinct from account_vertical
       or template_connection is distinct from new.connection_id then
      raise exception 'Signature request template does not match this account';
    end if;
  end if;

  return new;
end;
$$;

create trigger signature_requests_same_org
before insert or update on public.signature_requests
for each row execute function public.enforce_signature_request_org();

create or replace function public.enforce_file_signature_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  request_account uuid;
  request_org uuid;
begin
  if new.signature_request_id is null then
    return new;
  end if;

  select account_id, organization_id into request_account, request_org
  from public.signature_requests
  where id = new.signature_request_id;

  if request_account is distinct from new.account_id
     or request_org is distinct from new.organization_id then
    raise exception 'Signed file must stay on its signature request account';
  end if;

  return new;
end;
$$;

create trigger files_signature_request_account
before insert or update of signature_request_id, account_id, organization_id
on public.files
for each row execute function public.enforce_file_signature_request();

alter table public.signing_connections enable row level security;
alter table public.signing_templates enable row level security;
alter table public.signature_requests enable row level security;

create policy signing_connections_select on public.signing_connections
for select to authenticated
using (organization_id = public.my_org() and public.is_manager());

create policy signing_connections_write on public.signing_connections
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy signing_templates_select on public.signing_templates
for select to authenticated
using (organization_id = public.my_org());

create policy signing_templates_write on public.signing_templates
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy signature_requests_select on public.signature_requests
for select to authenticated
using (
  exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and public.can_view_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

create policy signature_requests_insert on public.signature_requests
for insert to authenticated
with check (
  organization_id = public.my_org()
  and exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and a.organization_id = organization_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

create policy signature_requests_update on public.signature_requests
for update to authenticated
using (
  exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
)
with check (
  organization_id = public.my_org()
  and exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and a.organization_id = organization_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);
