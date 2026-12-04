-- Draft required is separate from required on the full account.
-- Fields that were required and already on the draft keep that requirement.

alter table public.form_fields
  add column if not exists draft_required boolean not null default false;

update public.form_fields
set draft_required = true
where required = true
  and on_draft = true;
