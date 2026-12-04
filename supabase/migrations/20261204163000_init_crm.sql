-- Solar Exit CRM: one company now, organization_id on every table for a later tenant.

create type public.user_role as enum ('super_admin', 'admin', 'sales', 'accounting');

create type public.field_type as enum (
  'text',
  'phone',
  'email',
  'number',
  'date',
  'textarea',
  'select',
  'boolean'
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  created_at timestamptz not null default now()
);

create table public.sales_tiers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  rank integer not null check (rank > 0),
  unique (organization_id, rank) deferrable initially deferred
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null,
  full_name text not null,
  role public.user_role not null,
  sales_tier_id uuid references public.sales_tiers (id) on delete restrict,
  reports_to uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.verticals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  slug text not null,
  settings jsonb not null default '{}'::jsonb,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (organization_id, slug)
);

create table public.vertical_members (
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  primary key (vertical_id, profile_id)
);

create table public.statuses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  label text not null,
  position integer not null default 0,
  is_closed boolean not null default false
);

create table public.form_sections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  title text not null,
  position integer not null default 0
);

create table public.form_fields (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  section_id uuid not null references public.form_sections (id) on delete cascade,
  key text not null,
  label text not null,
  field_type public.field_type not null,
  required boolean not null default false,
  options jsonb not null default '[]'::jsonb,
  position integer not null default 0,
  unique (vertical_id, key)
);

create table public.document_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  label text not null,
  position integer not null default 0,
  required boolean not null default false
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete restrict,
  status_id uuid references public.statuses (id) on delete restrict,
  assignee_id uuid references public.profiles (id) on delete restrict,
  full_name text not null default '',
  phone text not null default '',
  email text not null default '',
  state text not null default '',
  intake jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index accounts_vertical_updated_idx
  on public.accounts (vertical_id, updated_at desc);

create index accounts_assignee_idx on public.accounts (assignee_id);

create table public.files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  document_type_id uuid references public.document_types (id) on delete set null,
  storage_path text not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.upload_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  token text not null unique,
  recipient_email text,
  expires_at timestamptz not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index upload_sessions_token_idx on public.upload_sessions (token);

-- Helpers. Security definer so policies can read the caller without recursive RLS.

create or replace function public.my_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.my_org()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select organization_id from public.profiles where id = auth.uid()
$$;

create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.my_role() in ('super_admin', 'admin')
$$;

create or replace function public.visible_assignee_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  with recursive tree as (
    select id
    from public.profiles
    where id = auth.uid()
      and organization_id = public.my_org()
    union all
    select child.id
    from public.profiles child
    join tree parent on child.reports_to = parent.id
    where child.organization_id = public.my_org()
  )
  select id from tree
$$;

create or replace function public.can_view_account_row(
  p_org uuid,
  p_vertical uuid,
  p_assignee uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_org = public.my_org()
    and (
      public.my_role() in ('super_admin', 'admin', 'accounting')
      or (
        public.my_role() = 'sales'
        and p_assignee in (select public.visible_assignee_ids())
        and exists (
          select 1
          from public.vertical_members vm
          where vm.vertical_id = p_vertical
            and vm.profile_id = auth.uid()
        )
      )
    )
$$;

create or replace function public.can_edit_account_row(
  p_org uuid,
  p_vertical uuid,
  p_assignee uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.can_view_account_row(p_org, p_vertical, p_assignee)
    and public.my_role() in ('super_admin', 'admin', 'sales')
$$;

create or replace function public.needs_setup()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (select 1 from public.profiles)
$$;

create or replace function public.claim_super_admin(p_full_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  if exists (select 1 from public.profiles) then
    raise exception 'Setup is already complete';
  end if;

  select id into org
  from public.organizations
  order by created_at
  limit 1;

  if org is null then
    raise exception 'No company is seeded';
  end if;

  insert into public.profiles (id, organization_id, email, full_name, role)
  values (
    auth.uid(),
    org,
    coalesce((select email from auth.users where id = auth.uid()), ''),
    coalesce(nullif(trim(p_full_name), ''), 'Owner'),
    'super_admin'
  );

  insert into public.vertical_members (vertical_id, profile_id)
  select id, auth.uid()
  from public.verticals
  where organization_id = org;
end;
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger accounts_touch_updated_at
before update on public.accounts
for each row
execute function public.touch_updated_at();

create or replace function public.enforce_profile_shape()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor public.user_role;
  child_rank integer;
  top_rank integer;
  parent_rank integer;
begin
  actor := public.my_role();

  if tg_op = 'UPDATE'
    and auth.uid() = old.id
    and actor is distinct from 'super_admin'
    and actor is distinct from 'admin'
  then
    if new.role is distinct from old.role
      or new.organization_id is distinct from old.organization_id
      or new.sales_tier_id is distinct from old.sales_tier_id
      or new.reports_to is distinct from old.reports_to
      or new.email is distinct from old.email
    then
      raise exception 'You can only update your name';
    end if;
  end if;

  if auth.uid() is not null and actor = 'admin' then
    if tg_op = 'INSERT' and new.role = 'super_admin' then
      raise exception 'Only a super admin can create a super admin';
    end if;
    if tg_op = 'UPDATE' and (old.role = 'super_admin' or new.role = 'super_admin') then
      raise exception 'Only a super admin can change super admin access';
    end if;
  end if;

  if auth.uid() is not null
    and actor is distinct from 'super_admin'
    and actor is distinct from 'admin'
    and tg_op = 'INSERT'
    and exists (select 1 from public.profiles)
  then
    raise exception 'Not allowed to create users';
  end if;

  if new.role = 'sales' then
    if new.sales_tier_id is null then
      raise exception 'Choose a sales tier';
    end if;

    select rank into child_rank
    from public.sales_tiers
    where id = new.sales_tier_id
      and organization_id = new.organization_id;

    if child_rank is null then
      raise exception 'That tier is not in this company';
    end if;

    select min(rank) into top_rank
    from public.sales_tiers
    where organization_id = new.organization_id;

    if child_rank = top_rank and new.reports_to is not null then
      raise exception 'The top tier does not report to anyone';
    end if;

    if child_rank > top_rank and new.reports_to is null then
      raise exception 'Choose who this person reports to';
    end if;

    if new.reports_to is not null then
      if new.reports_to = new.id then
        raise exception 'A person cannot report to themselves';
      end if;

      select tier.rank into parent_rank
      from public.profiles parent
      join public.sales_tiers tier on tier.id = parent.sales_tier_id
      where parent.id = new.reports_to
        and parent.organization_id = new.organization_id
        and parent.role = 'sales';

      if parent_rank is null or parent_rank >= child_rank then
        raise exception 'This person has to report to someone on a higher tier';
      end if;

      if exists (
        with recursive chain as (
          select id, reports_to
          from public.profiles
          where id = new.reports_to
          union all
          select parent.id, parent.reports_to
          from public.profiles parent
          join chain on parent.id = chain.reports_to
        )
        select 1 from chain where id = new.id
      ) then
        raise exception 'That manager would create a loop';
      end if;
    end if;
  else
    new.sales_tier_id := null;
    new.reports_to := null;
  end if;

  return new;
end;
$$;

create trigger profiles_enforce_shape
before insert or update on public.profiles
for each row
execute function public.enforce_profile_shape();

create or replace function public.validate_sales_tree()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := coalesce(new.organization_id, old.organization_id);
  top_rank integer;
begin
  select min(rank) into top_rank
  from public.sales_tiers
  where organization_id = org;

  if exists (
    select 1
    from public.profiles child
    join public.sales_tiers child_tier on child_tier.id = child.sales_tier_id
    left join public.profiles parent on parent.id = child.reports_to
    left join public.sales_tiers parent_tier on parent_tier.id = parent.sales_tier_id
    where child.organization_id = org
      and child.role = 'sales'
      and (
        (top_rank is not null and child_tier.rank = top_rank and child.reports_to is not null)
        or (top_rank is not null and child_tier.rank > top_rank and child.reports_to is null)
        or (
          child.reports_to is not null
          and (parent_tier.rank is null or parent_tier.rank >= child_tier.rank)
        )
      )
  ) then
    raise exception 'Sales tiers no longer match who reports to whom. Move people first.';
  end if;

  return null;
end;
$$;

create constraint trigger sales_tiers_validate_tree
after insert or update or delete on public.sales_tiers
deferrable initially deferred
for each row
execute function public.validate_sales_tree();

create or replace function public.enforce_vertical_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  vertical_org uuid;
  profile_org uuid;
begin
  select organization_id into vertical_org
  from public.verticals
  where id = new.vertical_id;

  select organization_id into profile_org
  from public.profiles
  where id = new.profile_id;

  if vertical_org is null or profile_org is null or vertical_org <> profile_org then
    raise exception 'That person is not in this company';
  end if;

  return new;
end;
$$;

create trigger vertical_members_same_org
before insert or update on public.vertical_members
for each row
execute function public.enforce_vertical_member();

create or replace function public.enforce_account_links()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.verticals
    where id = new.vertical_id
      and organization_id = new.organization_id
  ) then
    raise exception 'Vertical is not in this company';
  end if;

  if new.status_id is not null and not exists (
    select 1
    from public.statuses
    where id = new.status_id
      and vertical_id = new.vertical_id
  ) then
    raise exception 'Status is not on this vertical';
  end if;

  if new.assignee_id is not null and not exists (
    select 1
    from public.profiles
    where id = new.assignee_id
      and organization_id = new.organization_id
  ) then
    raise exception 'Assignee is not in this company';
  end if;

  return new;
end;
$$;

create trigger accounts_enforce_links
before insert or update on public.accounts
for each row
execute function public.enforce_account_links();

create or replace function public.reorder_sales_tiers(ordered_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.my_org();
  i integer;
begin
  if not public.is_manager() then
    raise exception 'Not allowed';
  end if;

  if coalesce(array_length(ordered_ids, 1), 0) = 0 then
    raise exception 'Keep at least one tier';
  end if;

  if (
    select count(*)
    from public.sales_tiers
    where organization_id = org
  ) <> array_length(ordered_ids, 1) then
    raise exception 'Include every tier';
  end if;

  if (
    select count(distinct id)
    from public.sales_tiers
    where organization_id = org
      and id = any (ordered_ids)
  ) <> array_length(ordered_ids, 1) then
    raise exception 'Unknown tier';
  end if;

  update public.sales_tiers
  set rank = rank + 1000
  where organization_id = org;

  for i in 1..array_length(ordered_ids, 1) loop
    update public.sales_tiers
    set rank = i
    where id = ordered_ids[i]
      and organization_id = org;
  end loop;
end;
$$;

revoke all on function public.my_role() from public, anon;
revoke all on function public.my_org() from public, anon;
revoke all on function public.is_manager() from public, anon;
revoke all on function public.visible_assignee_ids() from public, anon;
revoke all on function public.can_view_account_row(uuid, uuid, uuid) from public, anon;
revoke all on function public.can_edit_account_row(uuid, uuid, uuid) from public, anon;
revoke all on function public.claim_super_admin(text) from public, anon;
revoke all on function public.reorder_sales_tiers(uuid[]) from public, anon;

grant execute on function public.my_role() to authenticated;
grant execute on function public.my_org() to authenticated;
grant execute on function public.is_manager() to authenticated;
grant execute on function public.visible_assignee_ids() to authenticated;
grant execute on function public.can_view_account_row(uuid, uuid, uuid) to authenticated;
grant execute on function public.can_edit_account_row(uuid, uuid, uuid) to authenticated;
grant execute on function public.needs_setup() to anon, authenticated;
grant execute on function public.claim_super_admin(text) to authenticated;
grant execute on function public.reorder_sales_tiers(uuid[]) to authenticated;

alter table public.organizations enable row level security;
alter table public.sales_tiers enable row level security;
alter table public.profiles enable row level security;
alter table public.verticals enable row level security;
alter table public.vertical_members enable row level security;
alter table public.statuses enable row level security;
alter table public.form_sections enable row level security;
alter table public.form_fields enable row level security;
alter table public.document_types enable row level security;
alter table public.accounts enable row level security;
alter table public.files enable row level security;
alter table public.upload_sessions enable row level security;

create policy organizations_select on public.organizations
for select to authenticated
using (id = public.my_org());

create policy sales_tiers_select on public.sales_tiers
for select to authenticated
using (organization_id = public.my_org());

create policy sales_tiers_write on public.sales_tiers
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy profiles_select on public.profiles
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() in ('super_admin', 'admin', 'accounting')
    or id = auth.uid()
    or (
      public.my_role() = 'sales'
      and id in (select public.visible_assignee_ids())
    )
  )
);

create policy profiles_insert on public.profiles
for insert to authenticated
with check (
  organization_id = public.my_org()
  and (
    public.my_role() = 'super_admin'
    or (public.my_role() = 'admin' and role <> 'super_admin')
  )
);

create policy profiles_update on public.profiles
for update to authenticated
using (
  organization_id = public.my_org()
  and (
    public.my_role() = 'super_admin'
    or (public.my_role() = 'admin' and role <> 'super_admin')
    or id = auth.uid()
  )
)
with check (
  organization_id = public.my_org()
  and (
    public.my_role() = 'super_admin'
    or (public.my_role() = 'admin' and role <> 'super_admin')
    or id = auth.uid()
  )
);

create policy profiles_delete on public.profiles
for delete to authenticated
using (
  organization_id = public.my_org()
  and id <> auth.uid()
  and (
    public.my_role() = 'super_admin'
    or (public.my_role() = 'admin' and role <> 'super_admin')
  )
);

create policy verticals_select on public.verticals
for select to authenticated
using (organization_id = public.my_org());

create policy verticals_write on public.verticals
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy vertical_members_select on public.vertical_members
for select to authenticated
using (
  exists (
    select 1
    from public.verticals v
    where v.id = vertical_id
      and v.organization_id = public.my_org()
  )
  and (
    public.is_manager()
    or public.my_role() = 'accounting'
    or profile_id = auth.uid()
    or profile_id in (select public.visible_assignee_ids())
  )
);

create policy vertical_members_write on public.vertical_members
for all to authenticated
using (
  public.is_manager()
  and exists (
    select 1 from public.verticals v
    where v.id = vertical_id
      and v.organization_id = public.my_org()
  )
)
with check (
  public.is_manager()
  and exists (
    select 1 from public.verticals v
    where v.id = vertical_id
      and v.organization_id = public.my_org()
  )
);

create policy statuses_select on public.statuses
for select to authenticated
using (organization_id = public.my_org());

create policy statuses_write on public.statuses
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy form_sections_select on public.form_sections
for select to authenticated
using (organization_id = public.my_org());

create policy form_sections_write on public.form_sections
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy form_fields_select on public.form_fields
for select to authenticated
using (organization_id = public.my_org());

create policy form_fields_write on public.form_fields
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy document_types_select on public.document_types
for select to authenticated
using (organization_id = public.my_org());

create policy document_types_write on public.document_types
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy accounts_select on public.accounts
for select to authenticated
using (public.can_view_account_row(organization_id, vertical_id, assignee_id));

create policy accounts_insert on public.accounts
for insert to authenticated
with check (public.can_edit_account_row(organization_id, vertical_id, assignee_id));

create policy accounts_update on public.accounts
for update to authenticated
using (public.can_edit_account_row(organization_id, vertical_id, assignee_id))
with check (public.can_edit_account_row(organization_id, vertical_id, assignee_id));

create policy accounts_delete on public.accounts
for delete to authenticated
using (
  organization_id = public.my_org()
  and public.is_manager()
);

create policy files_select on public.files
for select to authenticated
using (
  exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and public.can_view_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

create policy files_insert on public.files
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

create policy files_delete on public.files
for delete to authenticated
using (
  exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

create policy upload_sessions_select on public.upload_sessions
for select to authenticated
using (
  exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and public.can_view_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

create policy upload_sessions_insert on public.upload_sessions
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

insert into storage.buckets (id, name, public, file_size_limit)
values ('account-files', 'account-files', false, 52428800)
on conflict (id) do nothing;

create policy account_files_read on storage.objects
for select to authenticated
using (
  bucket_id = 'account-files'
  and exists (
    select 1
    from public.accounts a
    where a.id::text = (storage.foldername(name))[2]
  )
);

create policy account_files_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'account-files'
  and exists (
    select 1
    from public.accounts a
    where a.id::text = (storage.foldername(name))[2]
      and a.organization_id::text = (storage.foldername(name))[1]
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

create policy account_files_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'account-files'
  and exists (
    select 1
    from public.accounts a
    where a.id::text = (storage.foldername(name))[2]
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

-- Seed Solar Exit. Statuses, fields, and tiers stay editable in admin.

with org as (
  insert into public.organizations (name, slug)
  values ('Solar Exit', 'solar-exit')
  returning id
),
vertical as (
  insert into public.verticals (organization_id, name, slug, position)
  select id, 'Solar Exit', 'solar-exit', 0
  from org
  returning id, organization_id
),
tiers as (
  insert into public.sales_tiers (organization_id, name, rank)
  select organization_id, tier.name, tier.rank
  from vertical
  cross join (
    values
      ('Account manager', 1),
      ('Regional manager', 2),
      ('Territory manager', 3),
      ('Salesperson', 4)
  ) as tier (name, rank)
  returning id
),
seed_statuses as (
  insert into public.statuses (organization_id, vertical_id, label, position, is_closed)
  select organization_id, id, status.label, status.position, status.is_closed
  from vertical
  cross join (
    values
      ('New', 0, false),
      ('Intake in progress', 1, false),
      ('Waiting on documents', 2, false),
      ('Closed', 3, true)
  ) as status (label, position, is_closed)
  returning id
),
sections as (
  insert into public.form_sections (organization_id, vertical_id, title, position)
  select organization_id, id, section.title, section.position
  from vertical
  cross join (
    values
      ('Homeowner', 0),
      ('Property and ownership', 1),
      ('Solar company', 2),
      ('Contract and installation', 3),
      ('Financing and tax credit', 4),
      ('Sales process', 5),
      ('Complaints and financial impact', 6)
  ) as section (title, position)
  returning id, organization_id, vertical_id, title
)
insert into public.form_fields (
  organization_id,
  vertical_id,
  section_id,
  key,
  label,
  field_type,
  required,
  options,
  position
)
select
  sections.organization_id,
  sections.vertical_id,
  sections.id,
  field.key,
  field.label,
  field.field_type::public.field_type,
  field.required,
  field.options::jsonb,
  field.position
from sections
join (
  values
    ('Homeowner', 'full_name', 'Full name', 'text', true, '[]', 0),
    ('Homeowner', 'phone', 'Phone', 'phone', true, '[]', 1),
    ('Homeowner', 'email', 'Email', 'email', false, '[]', 2),
    ('Homeowner', 'best_contact_method', 'Best contact method', 'select', false, '["Phone","Email","Text"]', 3),
    ('Homeowner', 'date_of_birth', 'Date of birth', 'date', false, '[]', 4),
    ('Property and ownership', 'property_address', 'Property address', 'text', true, '[]', 0),
    ('Property and ownership', 'city', 'City', 'text', false, '[]', 1),
    ('Property and ownership', 'property_state', 'State', 'text', true, '[]', 2),
    ('Property and ownership', 'zip', 'ZIP', 'text', false, '[]', 3),
    ('Property and ownership', 'ownership', 'Ownership', 'select', false, '["Own","Rent","Other"]', 4),
    ('Property and ownership', 'ownership_notes', 'Ownership notes', 'textarea', false, '[]', 5),
    ('Solar company', 'solar_company', 'Solar company', 'text', true, '[]', 0),
    ('Solar company', 'salesperson_name', 'Salesperson who sold the system', 'text', false, '[]', 1),
    ('Solar company', 'contract_date', 'Contract date', 'date', false, '[]', 2),
    ('Contract and installation', 'install_date', 'Installation date', 'date', false, '[]', 0),
    ('Contract and installation', 'system_size_kw', 'System size (kW)', 'number', false, '[]', 1),
    ('Contract and installation', 'roof_damage', 'Roof was damaged', 'boolean', false, '[]', 2),
    ('Contract and installation', 'performance_issue', 'System is not performing', 'boolean', false, '[]', 3),
    ('Contract and installation', 'installation_notes', 'Installation notes', 'textarea', false, '[]', 4),
    ('Financing and tax credit', 'financing_company', 'Financing company', 'text', false, '[]', 0),
    ('Financing and tax credit', 'amount_financed', 'Amount financed', 'number', false, '[]', 1),
    ('Financing and tax credit', 'monthly_payment', 'Monthly payment', 'number', false, '[]', 2),
    ('Financing and tax credit', 'tax_credit_expected', 'Tax credit expected', 'number', false, '[]', 3),
    ('Financing and tax credit', 'tax_credit_received', 'Tax credit received', 'number', false, '[]', 4),
    ('Sales process', 'promised_savings', 'Savings that were promised', 'textarea', false, '[]', 0),
    ('Sales process', 'utility_cost_before', 'Utility cost before', 'number', false, '[]', 1),
    ('Sales process', 'utility_cost_after', 'Utility cost after', 'number', false, '[]', 2),
    ('Sales process', 'sales_process_notes', 'How the sale happened', 'textarea', false, '[]', 3),
    ('Complaints and financial impact', 'complaint_summary', 'What went wrong', 'textarea', true, '[]', 0),
    ('Complaints and financial impact', 'financial_impact', 'Financial impact', 'textarea', false, '[]', 1)
) as field (section_title, key, label, field_type, required, options, position)
  on field.section_title = sections.title;

insert into public.document_types (organization_id, vertical_id, label, position, required)
select v.organization_id, v.id, doc.label, doc.position, doc.required
from public.verticals v
cross join (
  values
    ('Loan agreement', 0, true),
    ('Installation agreement', 1, true),
    ('Power bill', 2, true),
    ('Utility bill', 3, false),
    ('Financing documents', 4, false)
) as doc (label, position, required)
where v.slug = 'solar-exit';
