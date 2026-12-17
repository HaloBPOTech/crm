-- An account group has one primary account. A vertical names the other
-- accounts that can join it, and marks each entry as a co-primary or a sub.

alter table public.verticals
  add column relationship_label text not null default 'Relationship';

alter table public.verticals
  add constraint verticals_relationship_label_length
  check (
    char_length(btrim(relationship_label)) > 0
    and char_length(relationship_label) <= 80
  );

create table public.account_relationships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  label text not null,
  role text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (vertical_id, label),
  constraint account_relationships_label_length check (
    char_length(btrim(label)) > 0 and char_length(label) <= 80
  ),
  constraint account_relationships_role_check check (role in ('co_primary', 'sub'))
);

create index account_relationships_vertical_idx
  on public.account_relationships (vertical_id, position);

create table public.account_groups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  created_at timestamptz not null default now(),
  backfill_account_id uuid
);

create index account_groups_vertical_idx on public.account_groups (vertical_id);

create table public.account_group_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  group_id uuid not null references public.account_groups (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  role text not null,
  relationship_id uuid references public.account_relationships (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (account_id),
  constraint account_group_members_role_check check (role in ('primary', 'co_primary', 'sub'))
);

create unique index account_group_members_one_primary
  on public.account_group_members (group_id)
  where role = 'primary';

create index account_group_members_group_idx
  on public.account_group_members (group_id);

create or replace function public.enforce_relationship_org()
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
    raise exception 'Relationship must stay inside one organization';
  end if;

  return new;
end;
$$;

create trigger account_relationships_same_org
before insert or update on public.account_relationships
for each row execute function public.enforce_relationship_org();

create or replace function public.enforce_account_group_org()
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
    raise exception 'Account group must stay inside one organization';
  end if;

  return new;
end;
$$;

create trigger account_groups_same_org
before insert or update on public.account_groups
for each row execute function public.enforce_account_group_org();

create or replace function public.guard_relationship_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.role is distinct from old.role then
    if exists (
      select 1
      from public.account_group_members
      where relationship_id = new.id
    ) then
      raise exception 'This entry is already used on an account group';
    end if;
  end if;

  return new;
end;
$$;

create trigger account_relationships_role_lock
before update on public.account_relationships
for each row execute function public.guard_relationship_role();

create or replace function public.enforce_account_group_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  group_org uuid;
  group_vertical uuid;
  account_org uuid;
  account_vertical uuid;
  rel_role text;
  rel_vertical uuid;
  rel_org uuid;
begin
  select organization_id, vertical_id into group_org, group_vertical
  from public.account_groups
  where id = new.group_id;

  select organization_id, vertical_id into account_org, account_vertical
  from public.accounts
  where id = new.account_id;

  if group_org is distinct from new.organization_id
     or account_org is distinct from new.organization_id
     or group_vertical is distinct from account_vertical then
    raise exception 'An account must stay in an account group in its vertical';
  end if;

  if new.role = 'primary' then
    if new.relationship_id is not null then
      raise exception 'The primary is not a relationship entry';
    end if;
    return new;
  end if;

  if new.relationship_id is null then
    raise exception 'Choose a relationship';
  end if;

  select role, vertical_id, organization_id
    into rel_role, rel_vertical, rel_org
  from public.account_relationships
  where id = new.relationship_id;

  if rel_org is distinct from new.organization_id
     or rel_vertical is distinct from account_vertical
     or rel_role is distinct from new.role then
    raise exception 'That relationship does not match this account';
  end if;

  return new;
end;
$$;

create trigger account_group_members_same_group
before insert or update on public.account_group_members
for each row execute function public.enforce_account_group_member();

create or replace function public.guard_primary_account_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  found_group uuid;
  others integer;
begin
  select group_id into found_group
  from public.account_group_members
  where account_id = old.id
    and role = 'primary';

  if found_group is null then
    return old;
  end if;

  select count(*) into others
  from public.account_group_members
  where group_id = found_group
    and account_id <> old.id;

  if others > 0 then
    raise exception 'Move the other accounts off this account group before deleting the primary';
  end if;

  delete from public.account_groups where id = found_group;
  return old;
end;
$$;

create trigger accounts_guard_primary_delete
before delete on public.accounts
for each row execute function public.guard_primary_account_delete();

create or replace function public.can_view_account_group(p_group uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.account_group_members member
    join public.accounts account on account.id = member.account_id
    where member.group_id = p_group
      and public.can_view_account_row(
        account.organization_id,
        account.vertical_id,
        account.assignee_id
      )
  );
$$;

revoke all on function public.can_view_account_group(uuid) from public, anon;
grant execute on function public.can_view_account_group(uuid) to authenticated;

alter table public.account_relationships enable row level security;
alter table public.account_groups enable row level security;
alter table public.account_group_members enable row level security;

create policy account_relationships_select on public.account_relationships
for select to authenticated
using (organization_id = public.my_org());

create policy account_relationships_write on public.account_relationships
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy account_groups_select on public.account_groups
for select to authenticated
using (
  organization_id = public.my_org()
  and (
    public.is_manager()
    or public.is_on_vertical(vertical_id)
    or public.can_view_account_group(id)
  )
);

create policy account_groups_insert on public.account_groups
for insert to authenticated
with check (
  organization_id = public.my_org()
  and (public.is_manager() or public.is_on_vertical(vertical_id))
);

create policy account_group_members_select on public.account_group_members
for select to authenticated
using (public.can_view_account_group(group_id));

create policy account_group_members_insert on public.account_group_members
for insert to authenticated
with check (
  organization_id = public.my_org()
  and exists (
    select 1
    from public.accounts account
    where account.id = account_id
      and account.organization_id = organization_id
      and public.can_edit_account_row(
        account.organization_id,
        account.vertical_id,
        account.assignee_id
      )
  )
  and (
    role = 'primary'
    or exists (
      select 1
      from public.account_group_members existing
      join public.accounts lead on lead.id = existing.account_id
      where existing.group_id = account_group_members.group_id
        and existing.role = 'primary'
        and public.can_edit_account_row(
          lead.organization_id,
          lead.vertical_id,
          lead.assignee_id
        )
    )
  )
);

create or replace function public.open_account_group(p_account uuid)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  source public.accounts%rowtype;
  existing uuid;
  created uuid;
begin
  select * into source from public.accounts where id = p_account;
  if not found then
    raise exception 'That account is gone.';
  end if;

  select group_id into existing
  from public.account_group_members
  where account_id = p_account;

  if existing is not null then
    return existing;
  end if;

  insert into public.account_groups (organization_id, vertical_id)
  values (source.organization_id, source.vertical_id)
  returning id into created;

  insert into public.account_group_members (organization_id, group_id, account_id, role)
  values (source.organization_id, created, p_account, 'primary');

  return created;
end;
$$;

create or replace function public.add_group_account(
  p_source uuid,
  p_relationship uuid,
  p_name text
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  source public.accounts%rowtype;
  rel public.account_relationships%rowtype;
  found_group uuid;
  status_id uuid;
  created uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  select * into source from public.accounts where id = p_source;
  if not found then
    raise exception 'That account is gone.';
  end if;

  if not public.can_edit_account_row(
    source.organization_id,
    source.vertical_id,
    source.assignee_id
  ) then
    raise exception 'You cannot edit accounts.';
  end if;

  if char_length(btrim(coalesce(p_name, ''))) = 0 then
    raise exception 'Enter a name.';
  end if;

  select * into rel from public.account_relationships where id = p_relationship;
  if not found or rel.vertical_id is distinct from source.vertical_id then
    raise exception 'Choose a relationship from this vertical.';
  end if;

  select group_id into found_group
  from public.account_group_members
  where account_id = source.id;

  if found_group is null then
    found_group := public.open_account_group(source.id);
  end if;

  select statuses.id into status_id
  from public.statuses
  where statuses.vertical_id = source.vertical_id
  order by statuses.position
  limit 1;

  insert into public.accounts (
    organization_id,
    vertical_id,
    status_id,
    assignee_id,
    full_name,
    created_by,
    intake
  )
  values (
    source.organization_id,
    source.vertical_id,
    status_id,
    source.assignee_id,
    btrim(p_name),
    auth.uid(),
    '{}'::jsonb
  )
  returning id into created;

  insert into public.account_group_members (
    organization_id,
    group_id,
    account_id,
    role,
    relationship_id
  )
  values (
    source.organization_id,
    found_group,
    created,
    rel.role,
    rel.id
  );

  return created;
end;
$$;

revoke all on function public.open_account_group(uuid) from public, anon;
grant execute on function public.open_account_group(uuid) to authenticated;

revoke all on function public.add_group_account(uuid, uuid, text) from public, anon;
grant execute on function public.add_group_account(uuid, uuid, text) to authenticated;

insert into public.account_groups (organization_id, vertical_id, backfill_account_id)
select organization_id, vertical_id, id
from public.accounts;

insert into public.account_group_members (organization_id, group_id, account_id, role)
select organization_id, id, backfill_account_id, 'primary'
from public.account_groups
where backfill_account_id is not null;

alter table public.account_groups drop column backfill_account_id;
