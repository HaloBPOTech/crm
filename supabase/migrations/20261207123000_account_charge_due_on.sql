alter table public.account_charges
  add column due_on date;

update public.account_charges
set due_on = (created_at at time zone 'utc')::date
where due_on is null;

alter table public.account_charges
  alter column due_on set not null;
