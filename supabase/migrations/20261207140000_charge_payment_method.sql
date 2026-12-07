alter table public.account_charges drop constraint account_charges_status_check;

alter table public.account_charges
  add constraint account_charges_status_check
  check (status in ('draft', 'due', 'processing', 'paid', 'void'));

alter table public.account_charges
  add column paid_via text,
  add column paid_method text,
  add column paid_note text,
  add constraint account_charges_paid_via_check check (paid_via is null or paid_via in ('stripe', 'manual')),
  add constraint account_charges_paid_method_check check (
    paid_method is null or paid_method in ('card', 'bank', 'check', 'wire', 'cash', 'other')
  ),
  add constraint account_charges_paid_note_check check (paid_note is null or char_length(paid_note) <= 200);

update public.account_charges
set paid_via = 'stripe',
    paid_method = 'card'
where status = 'paid'
  and stripe_session_id is not null
  and paid_via is null;

drop policy account_charges_update on public.account_charges;

create policy account_charges_update on public.account_charges
for update to authenticated
using (
  status in ('draft', 'due')
  and exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
)
with check (
  status in ('draft', 'due', 'void')
  and organization_id = public.my_org()
  and exists (
    select 1
    from public.accounts a
    where a.id = account_id
      and a.organization_id = organization_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);
