-- Anyone who can edit an account can delete it. Accounting stays read-only.

drop policy if exists accounts_delete on public.accounts;
create policy accounts_delete on public.accounts
for delete to authenticated
using (public.can_edit_account_row(organization_id, vertical_id, assignee_id));
