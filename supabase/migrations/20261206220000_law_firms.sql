-- Law firms belong to one vertical.
-- A signing template uses one SignNow template and one law firm.

create table public.law_firms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (vertical_id, name),
  constraint law_firms_name_not_blank check (char_length(btrim(name)) > 0)
);

create index law_firms_vertical_idx on public.law_firms (vertical_id, position);

create or replace function public.enforce_law_firm_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  vertical_org uuid;
begin
  select organization_id into vertical_org
  from public.verticals
  where id = new.vertical_id;

  if vertical_org is distinct from new.organization_id then
    raise exception 'Law firm must stay inside one organization';
  end if;

  return new;
end;
$$;

create trigger law_firms_same_org
before insert or update on public.law_firms
for each row execute function public.enforce_law_firm_org();

alter table public.law_firms enable row level security;

create policy law_firms_select on public.law_firms
for select to authenticated
using (organization_id = public.my_org());

create policy law_firms_write on public.law_firms
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

alter table public.signing_templates
  add column law_firm_id uuid references public.law_firms (id) on delete restrict,
  add column external_template_id text;

update public.signing_templates
set external_template_id = nullif(btrim(documents -> 0 ->> 'externalTemplateId'), '')
where external_template_id is null;

alter table public.signing_templates
  alter column external_template_id set not null,
  add constraint signing_templates_external_not_blank
    check (char_length(btrim(external_template_id)) > 0);

create unique index signing_templates_one_signnow_template
  on public.signing_templates (vertical_id, external_template_id);

create or replace function public.enforce_signing_template_firm()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  firm_org uuid;
  firm_vertical uuid;
begin
  if new.law_firm_id is null then
    return new;
  end if;

  select organization_id, vertical_id into firm_org, firm_vertical
  from public.law_firms
  where id = new.law_firm_id;

  if firm_org is distinct from new.organization_id
     or firm_vertical is distinct from new.vertical_id then
    raise exception 'Signing template must use a law firm from the same vertical';
  end if;

  return new;
end;
$$;

create trigger signing_templates_same_firm
before insert or update of law_firm_id, organization_id, vertical_id
on public.signing_templates
for each row execute function public.enforce_signing_template_firm();
