drop policy if exists file_assignments_insert on public.file_assignments;

create policy file_assignments_insert
on public.file_assignments
for insert
to authenticated
with check (
  exists (
    select 1
    from public.files f
    join public.accounts a on a.id = f.account_id
    join public.document_types d on d.id = file_assignments.document_type_id
    where f.id = file_assignments.file_id
      and f.purpose = 'media'
      and d.vertical_id = a.vertical_id
      and d.organization_id = f.organization_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);
