alter table public.payment_connections
  add column client_methods text not null default 'both',
  add constraint payment_connections_client_methods_check
    check (client_methods in ('card', 'bank', 'both', 'none'));
