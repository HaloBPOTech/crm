alter type public.field_type add value if not exists 'address';

create table public.account_addresses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  account_id uuid references public.accounts (id) on delete cascade,
  draft_id uuid references public.account_drafts (id) on delete cascade,
  field_key text not null,
  address_line_1 text not null default '',
  address_line_2 text not null default '',
  city text not null default '',
  state text not null default '',
  postal_code text not null default '',
  country_code text not null default 'US',
  latitude double precision,
  longitude double precision,
  geocoding_provider text,
  geocoding_precision text,
  geocoding_status text not null default 'unresolved',
  geocoded_at timestamptz,
  address_generation integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint account_addresses_owner_check check (
    (account_id is not null and draft_id is null)
    or (account_id is null and draft_id is not null)
  ),
  constraint account_addresses_country_check check (country_code ~ '^[A-Z]{2}$'),
  constraint account_addresses_status_check check (
    geocoding_status in ('pending', 'resolved', 'failed', 'unresolved')
  ),
  constraint account_addresses_coords_check check (
    (latitude is null and longitude is null)
    or (
      latitude between -90 and 90
      and longitude between -180 and 180
    )
  ),
  constraint account_addresses_generation_check check (address_generation >= 0)
);

create unique index account_addresses_account_key_idx
  on public.account_addresses (account_id, field_key)
  where account_id is not null;

create unique index account_addresses_draft_key_idx
  on public.account_addresses (draft_id, field_key)
  where draft_id is not null;

create index account_addresses_account_idx
  on public.account_addresses (account_id);

create or replace function public.enforce_account_address_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_org uuid;
begin
  if new.account_id is not null then
    select organization_id into owner_org
    from public.accounts
    where id = new.account_id;
  else
    select organization_id into owner_org
    from public.account_drafts
    where id = new.draft_id;
  end if;

  if owner_org is distinct from new.organization_id then
    raise exception 'Address must stay on its account';
  end if;

  return new;
end;
$$;

create trigger account_addresses_same_org
before insert or update on public.account_addresses
for each row execute function public.enforce_account_address_org();

alter table public.account_addresses enable row level security;

create policy account_addresses_select on public.account_addresses
for select to authenticated
using (
  (
    account_id is not null
    and exists (
      select 1
      from public.accounts a
      where a.id = account_id
        and public.can_view_account_row(a.organization_id, a.vertical_id, a.assignee_id)
    )
  )
  or (
    draft_id is not null
    and exists (
      select 1
      from public.account_drafts d
      where d.id = draft_id
        and public.can_view_account_row(d.organization_id, d.vertical_id, d.created_by)
    )
  )
);

create policy account_addresses_insert on public.account_addresses
for insert to authenticated
with check (
  organization_id = public.my_org()
  and (
    (
      account_id is not null
      and exists (
        select 1
        from public.accounts a
        where a.id = account_id
          and a.organization_id = organization_id
          and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
      )
    )
    or (
      draft_id is not null
      and exists (
        select 1
        from public.account_drafts d
        where d.id = draft_id
          and d.organization_id = organization_id
          and public.can_edit_account_row(d.organization_id, d.vertical_id, d.created_by)
      )
    )
  )
);

create policy account_addresses_update on public.account_addresses
for update to authenticated
using (
  (
    account_id is not null
    and exists (
      select 1
      from public.accounts a
      where a.id = account_id
        and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
    )
  )
  or (
    draft_id is not null
    and exists (
      select 1
      from public.account_drafts d
      where d.id = draft_id
        and public.can_edit_account_row(d.organization_id, d.vertical_id, d.created_by)
    )
  )
)
with check (
  organization_id = public.my_org()
  and (
    (
      account_id is not null
      and exists (
        select 1
        from public.accounts a
        where a.id = account_id
          and a.organization_id = organization_id
          and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
      )
    )
    or (
      draft_id is not null
      and exists (
        select 1
        from public.account_drafts d
        where d.id = draft_id
          and d.organization_id = organization_id
          and public.can_edit_account_row(d.organization_id, d.vertical_id, d.created_by)
      )
    )
  )
);

create policy account_addresses_delete on public.account_addresses
for delete to authenticated
using (
  (
    account_id is not null
    and exists (
      select 1
      from public.accounts a
      where a.id = account_id
        and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
    )
  )
  or (
    draft_id is not null
    and exists (
      select 1
      from public.account_drafts d
      where d.id = draft_id
        and public.can_edit_account_row(d.organization_id, d.vertical_id, d.created_by)
    )
  )
);

grant select, insert, update, delete on public.account_addresses to authenticated;
