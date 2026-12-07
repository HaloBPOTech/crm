alter table public.document_types
  add column min_count integer not null default 0,
  add column max_count integer,
  add column media_kind text not null default 'any';

alter table public.document_types
  add constraint document_types_media_kind_check
    check (media_kind in ('any', 'photo', 'video')),
  add constraint document_types_min_count_check
    check (min_count >= 0),
  add constraint document_types_max_count_check
    check (max_count is null or max_count >= 1),
  add constraint document_types_count_order_check
    check (max_count is null or max_count >= min_count);

alter table public.files
  add column purpose text not null default 'media';

alter table public.files
  add constraint files_purpose_check
    check (purpose in ('media', 'signature'));

create table public.file_assignments (
  file_id uuid not null references public.files (id) on delete cascade,
  document_type_id uuid not null references public.document_types (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (file_id, document_type_id)
);

create index file_assignments_document_type_idx
  on public.file_assignments (document_type_id);

insert into public.file_assignments (file_id, document_type_id)
select id, document_type_id
from public.files
where document_type_id is not null
on conflict do nothing;

alter table public.file_assignments enable row level security;

create policy file_assignments_select
on public.file_assignments
for select
to authenticated
using (
  exists (
    select 1
    from public.files f
    join public.accounts a on a.id = f.account_id
    where f.id = file_id
      and public.can_view_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);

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

create policy file_assignments_delete
on public.file_assignments
for delete
to authenticated
using (
  exists (
    select 1
    from public.files f
    join public.accounts a on a.id = f.account_id
    where f.id = file_id
      and public.can_edit_account_row(a.organization_id, a.vertical_id, a.assignee_id)
  )
);
