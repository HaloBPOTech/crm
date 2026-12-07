create table public.account_charges (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  label text not null,
  amount_cents integer not null,
  currency text not null default 'usd',
  status text not null default 'draft',
  stripe_session_id text,
  released_at timestamptz,
  paid_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint account_charges_amount_check check (amount_cents > 0),
  constraint account_charges_currency_check check (currency = 'usd'),
  constraint account_charges_status_check check (status in ('draft', 'due', 'paid', 'void')),
  constraint account_charges_label_check check (char_length(btrim(label)) > 0)
);

create index account_charges_account_created_idx
  on public.account_charges (account_id, created_at desc);

create or replace function public.enforce_account_charge_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  account_org uuid;
begin
  select organization_id into account_org
  from public.accounts
  where id = new.account_id;

  if account_org is distinct from new.organization_id then
    raise exception 'Charge must stay on its account';
  end if;

  return new;
end;
$$;

create trigger account_charges_same_org
before insert or update on public.account_charges
for each row execute function public.enforce_account_charge_org();

alter table public.account_charges enable row level security;

create policy account_charges_select on public.account_charges
for select to authenticated
using (
  exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and public.can_view_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

create policy account_charges_insert on public.account_charges
for insert to authenticated
with check (
  organization_id = public.my_org()
  and status = 'draft'
  and exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and a.organization_id = organization_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

create policy account_charges_update on public.account_charges
for update to authenticated
using (
  status <> 'paid'
  and exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
)
with check (
  status <> 'paid'
  and organization_id = public.my_org()
  and exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and a.organization_id = organization_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

create policy account_charges_delete on public.account_charges
for delete to authenticated
using (
  status = 'draft'
  and exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

grant select, insert, update, delete on public.account_charges to authenticated;
