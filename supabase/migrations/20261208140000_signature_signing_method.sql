alter table public.signature_requests
  add column signing_method text not null default 'portal';

alter table public.signature_requests
  add constraint signature_requests_signing_method_check
  check (signing_method in ('portal', 'email'));
