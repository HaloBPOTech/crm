alter table public.signature_requests
  drop constraint signature_requests_status_check;

alter table public.signature_requests
  add constraint signature_requests_status_check
  check (status in ('creating', 'pending', 'signed', 'superseded', 'failed', 'flushed'));

alter table public.signature_requests
  add column flushed_at timestamptz,
  add column flush_note text;
