alter table public.accounts
  add column sign_in_email text;

create unique index accounts_sign_in_email_lower_idx
  on public.accounts (lower(sign_in_email))
  where sign_in_email is not null;
