-- Routes match an account from a routing bag, then filter the signing templates on that route.
-- Account groups stay the linked accounts on one matter.

create table public.routes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  name text not null,
  priority integer not null default 0,
  match_mode text not null default 'and',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (vertical_id, name),
  constraint routes_name_length check (char_length(btrim(name)) > 0 and char_length(name) <= 80),
  constraint routes_match_mode_check check (match_mode in ('and', 'or'))
);

create index routes_vertical_idx on public.routes (vertical_id, priority desc, name);

create table public.route_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  route_id uuid not null references public.routes (id) on delete cascade,
  key text not null,
  value jsonb not null,
  position integer not null default 0,
  constraint route_rules_key_check check (key ~ '^[a-z][a-z0-9_]{0,79}$'),
  constraint route_rules_value_check check (jsonb_typeof(value) in ('string', 'boolean', 'array'))
);

create index route_rules_route_idx on public.route_rules (route_id, position, id);

create table public.route_templates (
  route_id uuid not null references public.routes (id) on delete cascade,
  template_id uuid not null references public.signing_templates (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  priority integer not null default 0,
  match_mode text not null default 'and',
  primary key (route_id, template_id),
  constraint route_templates_match_mode_check check (match_mode in ('and', 'or'))
);

create index route_templates_template_idx on public.route_templates (template_id);

create table public.route_template_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  route_id uuid not null,
  template_id uuid not null,
  key text not null,
  value jsonb not null,
  position integer not null default 0,
  foreign key (route_id, template_id)
    references public.route_templates (route_id, template_id) on delete cascade,
  constraint route_template_rules_key_check check (key ~ '^[a-z][a-z0-9_]{0,79}$'),
  constraint route_template_rules_value_check check (jsonb_typeof(value) in ('string', 'boolean', 'array'))
);

create index route_template_rules_member_idx
  on public.route_template_rules (route_id, template_id, position, id);

alter table public.accounts
  add column routing jsonb not null default '{}'::jsonb,
  add column route_id uuid references public.routes (id) on delete set null,
  add column signing_template_id uuid references public.signing_templates (id) on delete set null;

create index accounts_route_idx on public.accounts (route_id) where route_id is not null;

create or replace function public.enforce_route_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  vertical_org uuid;
begin
  select organization_id into vertical_org from public.verticals where id = new.vertical_id;
  if vertical_org is distinct from new.organization_id then
    raise exception 'Route must stay inside one organization';
  end if;
  return new;
end;
$$;

create trigger routes_same_org
before insert or update on public.routes
for each row execute function public.enforce_route_org();

create or replace function public.enforce_route_rule()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  route_org uuid;
  item jsonb;
  cleaned jsonb;
begin
  select organization_id into route_org from public.routes where id = new.route_id;
  if route_org is null then
    raise exception 'Route not found';
  end if;
  new.organization_id := route_org;

  if jsonb_typeof(new.value) = 'string' then
    if char_length(btrim(new.value #>> '{}')) = 0 or char_length(new.value #>> '{}') > 200 then
      raise exception 'Route rule text must be 1 to 200 characters';
    end if;
    new.value := to_jsonb(btrim(new.value #>> '{}'));
  elsif jsonb_typeof(new.value) = 'array' then
    if jsonb_array_length(new.value) < 1 or jsonb_array_length(new.value) > 20 then
      raise exception 'A route rule list must have 1 to 20 values';
    end if;
    cleaned := '[]'::jsonb;
    for item in select value from jsonb_array_elements(new.value)
    loop
      if jsonb_typeof(item) <> 'string'
         or char_length(btrim(item #>> '{}')) = 0
         or char_length(item #>> '{}') > 200 then
        raise exception 'Route rule list values must be text';
      end if;
      cleaned := cleaned || jsonb_build_array(to_jsonb(btrim(item #>> '{}')));
    end loop;
    new.value := cleaned;
  end if;
  return new;
end;
$$;

create trigger route_rules_same_route
before insert or update on public.route_rules
for each row execute function public.enforce_route_rule();

create trigger route_template_rules_same_route
before insert or update on public.route_template_rules
for each row execute function public.enforce_route_rule();

create or replace function public.enforce_route_template()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  route_org uuid;
  route_vertical uuid;
  template_org uuid;
  template_vertical uuid;
begin
  select organization_id, vertical_id into route_org, route_vertical
  from public.routes where id = new.route_id;
  select organization_id, vertical_id into template_org, template_vertical
  from public.signing_templates where id = new.template_id;
  if route_org is null or template_org is null then
    raise exception 'Route template must use a route and a template';
  end if;
  if route_org is distinct from template_org or route_vertical is distinct from template_vertical then
    raise exception 'Route template must stay on one vertical';
  end if;
  new.organization_id := route_org;
  return new;
end;
$$;

create trigger route_templates_same_vertical
before insert or update on public.route_templates
for each row execute function public.enforce_route_template();

create or replace function public.enforce_account_route()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  route_org uuid;
  route_vertical uuid;
begin
  if new.route_id is null then
    new.signing_template_id := null;
    return new;
  end if;

  select organization_id, vertical_id into route_org, route_vertical
  from public.routes where id = new.route_id;
  if route_org is distinct from new.organization_id or route_vertical is distinct from new.vertical_id then
    raise exception 'Account route must stay on this vertical';
  end if;

  if new.signing_template_id is not null and not exists (
    select 1
    from public.route_templates member
    where member.route_id = new.route_id
      and member.template_id = new.signing_template_id
  ) then
    raise exception 'Selected template must be on the account route';
  end if;
  return new;
end;
$$;

create trigger accounts_route_check
before insert or update of route_id, signing_template_id, organization_id, vertical_id
on public.accounts
for each row execute function public.enforce_account_route();

alter table public.routes enable row level security;
alter table public.route_rules enable row level security;
alter table public.route_templates enable row level security;
alter table public.route_template_rules enable row level security;

create policy routes_select on public.routes
for select to authenticated
using (organization_id = public.my_org());

create policy routes_write on public.routes
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy route_rules_select on public.route_rules
for select to authenticated
using (organization_id = public.my_org());

create policy route_rules_write on public.route_rules
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy route_templates_select on public.route_templates
for select to authenticated
using (organization_id = public.my_org());

create policy route_templates_write on public.route_templates
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create policy route_template_rules_select on public.route_template_rules
for select to authenticated
using (organization_id = public.my_org());

create policy route_template_rules_write on public.route_template_rules
for all to authenticated
using (organization_id = public.my_org() and public.is_manager())
with check (organization_id = public.my_org() and public.is_manager());

create or replace function public.routing_rule_matches(p_bag jsonb, p_key text, p_expected jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  actual jsonb;
begin
  if p_bag is null or jsonb_typeof(p_bag) <> 'object' or not (p_bag ? p_key) then
    return false;
  end if;
  actual := p_bag -> p_key;

  if jsonb_typeof(p_expected) = 'boolean' then
    if jsonb_typeof(actual) = 'boolean' then
      return actual = p_expected;
    end if;
    if jsonb_typeof(actual) = 'string' and lower(btrim(actual #>> '{}')) in ('true', 'false') then
      return (lower(btrim(actual #>> '{}')) = 'true') = (p_expected = 'true'::jsonb);
    end if;
    return false;
  end if;

  if jsonb_typeof(p_expected) = 'string' then
    if jsonb_typeof(actual) = 'string' then
      return btrim(actual #>> '{}') = btrim(p_expected #>> '{}');
    end if;
    if jsonb_typeof(actual) = 'array' then
      return exists (
        select 1 from jsonb_array_elements_text(actual) item
        where item = btrim(p_expected #>> '{}')
      );
    end if;
    return false;
  end if;

  if jsonb_typeof(p_expected) = 'array' then
    if jsonb_typeof(actual) = 'string' then
      return exists (
        select 1 from jsonb_array_elements_text(p_expected) item
        where item = btrim(actual #>> '{}')
      );
    end if;
    if jsonb_typeof(actual) = 'array' then
      return exists (
        select 1
        from jsonb_array_elements_text(actual) got
        join jsonb_array_elements_text(p_expected) allowed on allowed = got
      );
    end if;
  end if;

  return false;
end;
$$;

create or replace function public.routing_rules_pass(
  p_bag jsonb,
  p_mode text,
  p_route uuid,
  p_template uuid
)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  rule_count integer;
  hit_count integer;
begin
  if p_template is null then
    select count(*) into rule_count from public.route_rules rule where rule.route_id = p_route;
    if rule_count = 0 then
      return false;
    end if;
    select count(*) into hit_count
    from public.route_rules rule
    where rule.route_id = p_route
      and public.routing_rule_matches(p_bag, rule.key, rule.value);
  else
    select count(*) into rule_count
    from public.route_template_rules rule
    where rule.route_id = p_route and rule.template_id = p_template;
    if rule_count = 0 then
      return true;
    end if;
    select count(*) into hit_count
    from public.route_template_rules rule
    where rule.route_id = p_route
      and rule.template_id = p_template
      and public.routing_rule_matches(p_bag, rule.key, rule.value);
  end if;

  if p_mode = 'or' then
    return hit_count > 0;
  end if;
  return hit_count = rule_count;
end;
$$;

create or replace function public.match_account_routing(p_vertical uuid, p_bag jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  top_priority integer;
  winner_count integer;
  winner uuid;
  winner_names text;
  template_priority integer;
  template_count integer;
  template_winner uuid;
  template_names text;
begin
  if p_bag is null or p_bag = '{}'::jsonb then
    return jsonb_build_object('status', 'empty');
  end if;

  select max(route.priority) into top_priority
  from public.routes route
  where route.vertical_id = p_vertical
    and route.enabled
    and public.routing_rules_pass(p_bag, route.match_mode, route.id, null);

  if top_priority is null then
    return jsonb_build_object('status', 'none');
  end if;

  select count(*), (array_agg(route.id order by route.name))[1], string_agg(route.name, ', ' order by route.name)
    into winner_count, winner, winner_names
  from public.routes route
  where route.vertical_id = p_vertical
    and route.enabled
    and route.priority = top_priority
    and public.routing_rules_pass(p_bag, route.match_mode, route.id, null);

  if winner_count > 1 then
    return jsonb_build_object(
      'status', 'ambiguous',
      'message', 'More than one route matches: ' || winner_names || '.'
    );
  end if;

  select max(member.priority) into template_priority
  from public.route_templates member
  join public.signing_templates template on template.id = member.template_id
  where member.route_id = winner
    and template.enabled
    and public.routing_rules_pass(p_bag, member.match_mode, member.route_id, member.template_id);

  if template_priority is null then
    return jsonb_build_object('status', 'matched', 'routeId', winner);
  end if;

  select count(*), (array_agg(template.id order by template.name))[1], string_agg(template.name, ', ' order by template.name)
    into template_count, template_winner, template_names
  from public.route_templates member
  join public.signing_templates template on template.id = member.template_id
  where member.route_id = winner
    and member.priority = template_priority
    and template.enabled
    and public.routing_rules_pass(p_bag, member.match_mode, member.route_id, member.template_id);

  if template_count > 1 then
    return jsonb_build_object(
      'status', 'ambiguous',
      'message', 'More than one template matches: ' || template_names || '.'
    );
  end if;

  return jsonb_build_object('status', 'matched', 'routeId', winner, 'templateId', template_winner);
end;
$$;

create or replace function public.parse_routing_bag(p_value jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  entry record;
  item jsonb;
  cleaned text;
  items jsonb;
  bag jsonb := '{}'::jsonb;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return jsonb_build_object('ok', true, 'bag', '{}'::jsonb);
  end if;
  if jsonb_typeof(p_value) <> 'object' then
    return public.api_error(
      422, 'validation', 'Validation failed', 'Routing must be an object.',
      jsonb_build_array(jsonb_build_object(
        'field', 'routing', 'code', 'invalid_type', 'message', 'Routing must be an object.'
      ))
    );
  end if;

  for entry in select key, value from jsonb_each(p_value)
  loop
    if entry.key !~ '^[a-z][a-z0-9_]{0,79}$' then
      return public.api_error(
        422, 'validation', 'Validation failed', 'Routing keys use lowercase letters, numbers, and underscores.',
        jsonb_build_array(jsonb_build_object(
          'field', 'routing.' || entry.key,
          'code', 'invalid_key',
          'message', 'Routing keys use lowercase letters, numbers, and underscores.'
        ))
      );
    end if;

    if jsonb_typeof(entry.value) = 'string' then
      cleaned := btrim(entry.value #>> '{}');
      if cleaned = '' or char_length(cleaned) > 200 then
        return public.api_error(
          422, 'validation', 'Validation failed', 'Routing text must be 1 to 200 characters.',
          jsonb_build_array(jsonb_build_object(
            'field', 'routing.' || entry.key,
            'code', 'invalid_value',
            'message', 'Routing text must be 1 to 200 characters.'
          ))
        );
      end if;
      bag := bag || jsonb_build_object(entry.key, cleaned);
    elsif jsonb_typeof(entry.value) = 'boolean' then
      bag := bag || jsonb_build_object(entry.key, entry.value);
    elsif jsonb_typeof(entry.value) = 'array' then
      if jsonb_array_length(entry.value) < 1 or jsonb_array_length(entry.value) > 20 then
        return public.api_error(
          422, 'validation', 'Validation failed', 'A routing list must have 1 to 20 values.',
          jsonb_build_array(jsonb_build_object(
            'field', 'routing.' || entry.key,
            'code', 'invalid_value',
            'message', 'A routing list must have 1 to 20 values.'
          ))
        );
      end if;
      items := '[]'::jsonb;
      for item in select value from jsonb_array_elements(entry.value)
      loop
        if jsonb_typeof(item) <> 'string' then
          return public.api_error(
            422, 'validation', 'Validation failed', 'Routing list values must be text.',
            jsonb_build_array(jsonb_build_object(
              'field', 'routing.' || entry.key,
              'code', 'invalid_value',
              'message', 'Routing list values must be text.'
            ))
          );
        end if;
        cleaned := btrim(item #>> '{}');
        if cleaned = '' or char_length(cleaned) > 200 then
          return public.api_error(
            422, 'validation', 'Validation failed', 'Routing text must be 1 to 200 characters.',
            jsonb_build_array(jsonb_build_object(
              'field', 'routing.' || entry.key,
              'code', 'invalid_value',
              'message', 'Routing text must be 1 to 200 characters.'
            ))
          );
        end if;
        items := items || jsonb_build_array(cleaned);
      end loop;
      bag := bag || jsonb_build_object(entry.key, items);
    else
      return public.api_error(
        422, 'validation', 'Validation failed', 'Routing values must be text, yes or no, or a list of text.',
        jsonb_build_array(jsonb_build_object(
          'field', 'routing.' || entry.key,
          'code', 'invalid_type',
          'message', 'Routing values must be text, yes or no, or a list of text.'
        ))
      );
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'bag', bag);
end;
$$;

create or replace function public.api_account_body(p_account uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', account.id,
    'statusId', account.status_id,
    'assigneeId', account.assignee_id,
    'routeId', account.route_id,
    'signingTemplateId', account.signing_template_id,
    'routing', coalesce(account.routing, '{}'::jsonb),
    'createdAt', account.created_at,
    'updatedAt', account.updated_at,
    'fields', coalesce(account.intake, '{}'::jsonb),
    'addresses', coalesce((
      select jsonb_object_agg(
        addr.field_key,
        jsonb_build_object(
          'addressLine1', addr.address_line_1,
          'addressLine2', addr.address_line_2,
          'city', addr.city,
          'state', addr.state,
          'postalCode', addr.postal_code,
          'countryCode', addr.country_code
        )
      )
      from public.account_addresses addr
      where addr.account_id = account.id
    ), '{}'::jsonb)
  )
  from public.accounts account
  where account.id = p_account;
$$;

revoke all on function public.routing_rule_matches(jsonb, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.routing_rules_pass(jsonb, text, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.match_account_routing(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.parse_routing_bag(jsonb) from public, anon, authenticated, service_role;

create or replace function public.api_create_account(
  p_key_id uuid,
  p_identifier text,
  p_idempotency_key text,
  p_body jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  credential jsonb;
  denied jsonb;
  stored public.api_idempotency_keys%rowtype;
  request_hash text;
  field_patch jsonb;
  address_patch jsonb;
  intake jsonb := '{}'::jsonb;
  addresses jsonb := '{}'::jsonb;
  taken jsonb;
  next_status uuid;
  next_assignee uuid;
  account_id uuid;
  promoted jsonb;
  result jsonb;
  outside_id text;
  profile_ids uuid[];
  profile_id uuid;
  routing_parsed jsonb;
  routing_bag jsonb := '{}'::jsonb;
  matched jsonb;
  next_route uuid;
  next_template uuid;
begin
  if p_idempotency_key is null
     or btrim(p_idempotency_key) = ''
     or char_length(p_idempotency_key) > 200 then
    return public.api_error(
      400,
      'idempotency-required',
      'Idempotency key required',
      'Pass an Idempotency-Key.'
    );
  end if;

  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'accounts:create');
  if denied is not null then
    return denied;
  end if;
  if credential ->> 'role' not in ('super_admin', 'admin', 'sales') then
    return public.api_error(403, 'forbidden', 'Forbidden', 'This person cannot create accounts.');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(p_key_id::text),
    pg_catalog.hashtext(p_idempotency_key)
  );

  delete from public.api_idempotency_keys
  where key_id = p_key_id
    and idempotency_key = p_idempotency_key
    and created_at < pg_catalog.now() - interval '24 hours';

  request_hash := pg_catalog.md5(btrim(p_identifier) || '|' || coalesce(p_body, 'null'::jsonb)::text);

  select * into stored
  from public.api_idempotency_keys
  where key_id = p_key_id
    and idempotency_key = p_idempotency_key;

  if found then
    if stored.request_hash = request_hash then
      return stored.response;
    end if;
    return public.api_error(
      409,
      'idempotency-conflict',
      'Idempotency conflict',
      'That Idempotency-Key was already used with a different request.'
    );
  end if;

  if p_body is null or jsonb_typeof(p_body) <> 'object' then
    return public.api_error(400, 'invalid-body', 'Invalid body', 'The body must be a JSON object.');
  end if;

  if exists (
    select 1
    from jsonb_object_keys(p_body) prop
    where prop not in ('fields', 'addresses', 'statusId', 'assigneeId', 'externalId', 'routing')
  ) then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'The body has a property this API does not accept.',
      jsonb_build_array(jsonb_build_object(
        'field', 'body',
        'code', 'unknown_field',
        'message', 'The body has a property this API does not accept.'
      ))
    );
  end if;

  if p_body ? 'routing' then
    routing_parsed := public.parse_routing_bag(p_body -> 'routing');
    if routing_parsed ->> 'ok' is distinct from 'true' then
      return routing_parsed;
    end if;
    routing_bag := coalesce(routing_parsed -> 'bag', '{}'::jsonb);
  end if;

  if p_body ? 'fields' and jsonb_typeof(p_body -> 'fields') = 'null' then
    intake := '{}'::jsonb;
  elsif p_body ? 'fields' and jsonb_typeof(p_body -> 'fields') = 'object' then
    field_patch := p_body -> 'fields';
    intake := public.api_merge_patch('{}'::jsonb, field_patch);
  elsif p_body ? 'fields' then
    return public.api_error(
      422, 'validation', 'Validation failed', 'Fields must be an object.',
      jsonb_build_array(jsonb_build_object('field', 'fields', 'code', 'invalid_type', 'message', 'Fields must be an object.'))
    );
  end if;

  if p_body ? 'addresses' and jsonb_typeof(p_body -> 'addresses') = 'null' then
    addresses := '{}'::jsonb;
  elsif p_body ? 'addresses' and jsonb_typeof(p_body -> 'addresses') = 'object' then
    address_patch := p_body -> 'addresses';
    addresses := public.api_collect_addresses('{}'::jsonb, address_patch);
  elsif p_body ? 'addresses' then
    return public.api_error(
      422, 'validation', 'Validation failed', 'Addresses must be an object.',
      jsonb_build_array(jsonb_build_object('field', 'addresses', 'code', 'invalid_type', 'message', 'Addresses must be an object.'))
    );
  end if;

  taken := public.api_take_uuid(p_body, 'statusId');
  if taken ->> 'ok' is distinct from 'true' then
    return taken;
  end if;
  if (taken ->> 'present')::boolean then
    if jsonb_typeof(taken -> 'id') = 'null' then
      next_status := null;
    else
      next_status := (taken ->> 'id')::uuid;
    end if;
  else
    select statuses.id into next_status
    from public.statuses statuses
    where statuses.vertical_id = (credential ->> 'verticalId')::uuid
      and statuses.organization_id = (credential ->> 'organizationId')::uuid
    order by statuses.position, statuses.id
    limit 1;
  end if;

  taken := public.api_take_uuid(p_body, 'assigneeId');
  if taken ->> 'ok' is distinct from 'true' then
    return taken;
  end if;
  if (taken ->> 'present')::boolean then
    if jsonb_typeof(taken -> 'id') = 'null' then
      next_assignee := null;
    else
      next_assignee := (taken ->> 'id')::uuid;
    end if;
  else
    next_assignee := (credential ->> 'profileId')::uuid;
  end if;

  denied := public.api_check_status(credential, next_status);
  if denied is not null then
    return denied;
  end if;
  denied := public.api_check_assignee(credential, next_assignee);
  if denied is not null then
    return denied;
  end if;
  denied := public.api_document_errors(
    (credential ->> 'verticalId')::uuid,
    intake,
    addresses,
    field_patch,
    address_patch,
    true
  );
  if denied is not null then
    return denied;
  end if;

  if routing_bag <> '{}'::jsonb then
    matched := public.match_account_routing((credential ->> 'verticalId')::uuid, routing_bag);
    if matched ->> 'status' = 'ambiguous' then
      return public.api_error(
        409,
        'route-ambiguous',
        'Route is ambiguous',
        coalesce(matched ->> 'message', 'More than one route matches this account.')
      );
    end if;
    if matched ->> 'status' = 'matched' then
      next_route := (matched ->> 'routeId')::uuid;
      if matched ? 'templateId' and jsonb_typeof(matched -> 'templateId') = 'string' then
        next_template := (matched ->> 'templateId')::uuid;
      end if;
    end if;
  end if;

  outside_id := null;
  if p_body ? 'externalId' and jsonb_typeof(p_body -> 'externalId') not in ('string', 'null') then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'The outside id must be text.',
      jsonb_build_array(jsonb_build_object(
        'field', 'externalId',
        'code', 'invalid_type',
        'message', 'The outside id must be text.'
      ))
    );
  end if;
  if p_body ? 'externalId' and jsonb_typeof(p_body -> 'externalId') = 'string' then
    outside_id := nullif(btrim(p_body ->> 'externalId'), '');
  end if;
  if outside_id is not null and char_length(outside_id) > 200 then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'The outside id must be 200 characters or fewer.',
      jsonb_build_array(jsonb_build_object(
        'field', 'externalId',
        'code', 'too_long',
        'message', 'The outside id must be 200 characters or fewer.'
      ))
    );
  end if;

  if outside_id is not null then
    select coalesce(array_agg(profiles.id order by profiles.position, profiles.id), '{}'::uuid[])
      into profile_ids
    from public.external_sync_profiles profiles
    where profiles.vertical_id = (credential ->> 'verticalId')::uuid
      and profiles.organization_id = (credential ->> 'organizationId')::uuid
      and profiles.enabled;

    if coalesce(array_length(profile_ids, 1), 0) = 0 then
      return public.api_error(
        422,
        'sync-profile-missing',
        'No sync profile',
        'This vertical has no sync profile for an outside id.'
      );
    end if;
    if array_length(profile_ids, 1) > 1 then
      return public.api_error(
        422,
        'sync-profile-ambiguous',
        'More than one sync profile',
        'This vertical has more than one sync profile, so an outside id cannot be stored on its own.'
      );
    end if;

    profile_id := profile_ids[1];

    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext(profile_id::text),
      pg_catalog.hashtext(outside_id)
    );

    if exists (
      select 1
      from public.external_sync_links links
      where links.profile_id = profile_id
        and links.external_id = outside_id
    ) then
      return public.api_error(
        409,
        'external-id-taken',
        'Outside id already used',
        'That outside id is already used on another account.'
      );
    end if;
  end if;

  promoted := public.api_promoted(intake);
  insert into public.accounts (
    organization_id, vertical_id, status_id, assignee_id,
    full_name, phone, email, state, intake, created_by,
    routing, route_id, signing_template_id
  ) values (
    (credential ->> 'organizationId')::uuid,
    (credential ->> 'verticalId')::uuid,
    next_status,
    next_assignee,
    coalesce(promoted ->> 'full_name', ''),
    coalesce(promoted ->> 'phone', ''),
    coalesce(promoted ->> 'email', ''),
    coalesce(promoted ->> 'state', ''),
    intake,
    (credential ->> 'profileId')::uuid,
    routing_bag,
    next_route,
    next_template
  )
  returning id into account_id;

  perform public.open_account_group(account_id);
  perform public.api_write_addresses(
    (credential ->> 'organizationId')::uuid,
    account_id,
    addresses
  );

  if outside_id is not null then
    insert into public.external_sync_links (
      profile_id, account_id, organization_id, external_id
    ) values (
      profile_id,
      account_id,
      (credential ->> 'organizationId')::uuid,
      outside_id
    );
  end if;

  result := public.api_result(
    201,
    public.api_account_body(account_id),
    public.api_account_etag(account_id)
  );

  insert into public.api_idempotency_keys (
    key_id, idempotency_key, request_hash, status_code, response
  ) values (
    p_key_id, p_idempotency_key, request_hash, 201, result
  );

  return result;
end;
$$;

create or replace function public.api_signing_release_target(
  p_key_id uuid,
  p_identifier text,
  p_account uuid,
  p_template uuid,
  p_method text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  credential jsonb;
  denied jsonb;
  org uuid;
  vertical uuid;
  assignee uuid;
  signer_email text;
  signer_name text;
  account_phone text;
  account_email text;
  account_state text;
  intake jsonb;
  account_route uuid;
  template_name text;
  documents jsonb;
  connection_id uuid;
  provider text;
  ciphertext text;
  addresses jsonb;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'signing:access');
  if denied is not null then
    return denied;
  end if;

  if p_method not in ('portal', 'email') then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'method must be portal or email.',
      jsonb_build_array(jsonb_build_object(
        'field', 'method',
        'code', 'invalid_value',
        'message', 'method must be portal or email.'
      ))
    );
  end if;

  select
    account.organization_id,
    account.vertical_id,
    account.assignee_id,
    btrim(coalesce(account.sign_in_email, '')),
    coalesce(account.full_name, ''),
    coalesce(account.phone, ''),
    coalesce(account.email, ''),
    coalesce(account.state, ''),
    coalesce(account.intake, '{}'::jsonb),
    account.route_id
  into org, vertical, assignee, signer_email, signer_name, account_phone, account_email, account_state, intake, account_route
  from public.accounts account
  where account.id = p_account;

  if not found or not public.api_can_view_account(credential, org, vertical, assignee) then
    return public.api_error(404, 'not-found', 'Not found', 'Account not found.');
  end if;
  if not public.api_can_edit_account(credential, org, vertical, assignee) then
    return public.api_error(403, 'forbidden', 'Forbidden', 'This person cannot release an agreement.');
  end if;

  if signer_email = '' then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'Set a sign-in email before releasing this agreement.',
      jsonb_build_array(jsonb_build_object(
        'field', 'signInEmail',
        'code', 'required',
        'message', 'Set a sign-in email before releasing this agreement.'
      ))
    );
  end if;

  select template.name, template.documents, template.connection_id
    into template_name, documents, connection_id
  from public.signing_templates template
  where template.id = p_template
    and template.vertical_id = vertical
    and template.organization_id = org
    and template.enabled;

  if not found then
    return public.api_error(404, 'not-found', 'Not found', 'That template is not available.');
  end if;

  if account_route is not null and not exists (
    select 1
    from public.route_templates member
    where member.route_id = account_route
      and member.template_id = p_template
  ) then
    return public.api_error(
      422,
      'template-not-on-route',
      'Template not on route',
      'That template is not on this account''s route.'
    );
  end if;

  select connection.provider, connection.credentials_ciphertext
    into provider, ciphertext
  from public.signing_connections connection
  where connection.id = connection_id
    and connection.organization_id = org
    and connection.enabled
    and connection.provider in ('signnow', 'docusign');

  if not found or ciphertext is null or btrim(ciphertext) = '' then
    return public.api_error(
      422,
      'signing-unavailable',
      'Signing unavailable',
      'The signing connection is not enabled.'
    );
  end if;

  if exists (
    select 1
    from public.signature_requests request
    where request.account_id = p_account
      and request.status = 'creating'
  ) then
    return public.api_error(
      409,
      'signature-creating',
      'Signature in progress',
      'A signature request is already being created for this account.'
    );
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'fieldKey', address.field_key,
        'addressLine1', address.address_line_1,
        'addressLine2', address.address_line_2,
        'city', address.city,
        'state', address.state,
        'postalCode', address.postal_code,
        'countryCode', address.country_code
      )
    ),
    '[]'::jsonb
  )
  into addresses
  from public.account_addresses address
  where address.account_id = p_account;

  return public.api_result(
    200,
    jsonb_build_object(
      'accountId', p_account,
      'templateId', p_template,
      'templateName', template_name,
      'connectionId', connection_id,
      'provider', provider,
      'credentialsCiphertext', ciphertext,
      'signerEmail', signer_email,
      'signerName', signer_name,
      'phone', account_phone,
      'email', account_email,
      'state', account_state,
      'intake', intake,
      'addresses', addresses,
      'documents', coalesce(documents, '[]'::jsonb)
    ),
    null
  );
end;
$$;
