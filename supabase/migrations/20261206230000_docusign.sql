alter table public.signing_connections
  drop constraint signing_connections_provider_check;

alter table public.signing_connections
  add constraint signing_connections_provider_check
  check (provider in ('signnow', 'docusign'));

alter table public.signature_requests
  drop constraint signature_requests_provider_check;

alter table public.signature_requests
  add constraint signature_requests_provider_check
  check (provider in ('signnow', 'docusign'));
