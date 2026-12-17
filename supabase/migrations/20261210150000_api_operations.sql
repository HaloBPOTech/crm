-- Account API operations. Callers are service_role only.
-- Helpers are not granted. They never read auth.uid() or effective_uid().

alter table public.api_keys
  add column actor_mode text not null default 'delegated',
  add column scopes text[] not null default '{}';

alter table public.api_keys
  add constraint api_keys_actor_mode_check
  check (actor_mode in ('delegated', 'integration'));

alter table public.api_keys
  add constraint api_keys_scopes_check
  check (
    scopes <@ array['accounts:read', 'accounts:create', 'accounts:update', 'fields:read']::text[]
  );

create table public.api_idempotency_keys (
  key_id uuid not null references public.api_keys (id) on delete cascade,
  idempotency_key text not null,
  request_hash text not null,
  status_code integer not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  primary key (key_id, idempotency_key),
  constraint api_idempotency_keys_key_length check (
    char_length(btrim(idempotency_key)) > 0
    and char_length(idempotency_key) <= 200
  )
);

alter table public.api_idempotency_keys enable row level security;

create index api_idempotency_keys_created_idx
  on public.api_idempotency_keys (created_at);

create or replace function public.api_result(p_status integer, p_body jsonb, p_etag text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('status', p_status, 'body', p_body, 'etag', p_etag);
$$;

create or replace function public.api_error(
  p_status integer,
  p_code text,
  p_title text,
  p_detail text,
  p_errors jsonb default '[]'::jsonb
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select public.api_result(
    p_status,
    jsonb_build_object(
      'type', 'urn:yourcrm:error:' || p_code,
      'title', p_title,
      'status', p_status,
      'detail', p_detail,
      'errors', coalesce(p_errors, '[]'::jsonb)
    ),
    null
  );
$$;

create or replace function public.api_intake_text(p_intake jsonb, p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p_intake -> p_key) = 'string' then btrim(p_intake ->> p_key)
    else ''
  end;
$$;

create or replace function public.api_merge_patch(p_base jsonb, p_patch jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  result jsonb := coalesce(p_base, '{}'::jsonb);
  entry record;
begin
  if p_patch is null or jsonb_typeof(p_patch) = 'null' then
    return result;
  end if;
  if jsonb_typeof(p_patch) <> 'object' then
    return null;
  end if;
  for entry in select key, value from jsonb_each(p_patch)
  loop
    if jsonb_typeof(entry.value) = 'null' then
      result := result - entry.key;
    else
      result := result || jsonb_build_object(entry.key, entry.value);
    end if;
  end loop;
  return result;
end;
$$;

create or replace function public.api_resolve_credential(p_key_id uuid, p_identifier text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  key_row public.api_keys%rowtype;
  named uuid;
  named_role public.user_role;
  named_org uuid;
begin
  if p_identifier is null or btrim(p_identifier) = '' then
    return public.api_error(400, 'identifier-required', 'Identifier required', 'Pass an identifier.');
  end if;

  select * into key_row from public.api_keys where id = p_key_id;
  if not found then
    return public.api_error(401, 'invalid-key', 'Invalid API key', 'Invalid API key.');
  end if;

  if key_row.actor_mode = 'integration' then
    return public.api_error(
      403,
      'integration-unavailable',
      'Integration keys are not available',
      'This key is an integration key. Those are not available yet.'
    );
  end if;

  if key_row.actor_mode <> 'delegated' then
    return public.api_error(403, 'invalid-key', 'Invalid API key', 'Invalid API key.');
  end if;

  select identifier.profile_id, profile.role, profile.organization_id
    into named, named_role, named_org
  from public.profile_identifiers identifier
  join public.profiles profile on profile.id = identifier.profile_id
  where identifier.vertical_id = key_row.vertical_id
    and identifier.value = btrim(p_identifier);

  if named is null then
    return public.api_error(403, 'unknown-identifier', 'Unknown identifier', 'Unknown identifier.');
  end if;

  if named_org is distinct from key_row.organization_id then
    return public.api_error(403, 'unknown-identifier', 'Unknown identifier', 'Unknown identifier.');
  end if;

  if named_role = 'sales' and not exists (
    select 1
    from public.vertical_members member
    where member.vertical_id = key_row.vertical_id
      and member.profile_id = named
  ) then
    return public.api_error(
      403,
      'not-on-vertical',
      'Not on this vertical',
      'That person is not on this vertical.'
    );
  end if;

  if not key_row.master and not exists (
    select 1
    from public.api_key_profiles allowed
    where allowed.key_id = key_row.id
      and allowed.profile_id = named
  ) then
    return public.api_error(
      403,
      'person-not-allowed',
      'Person not allowed',
      'This key cannot act as that person.'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'keyId', key_row.id,
    'organizationId', key_row.organization_id,
    'verticalId', key_row.vertical_id,
    'master', key_row.master,
    'scopes', to_jsonb(key_row.scopes),
    'profileId', named,
    'role', named_role
  );
end;
$$;

create or replace function public.api_require_scope(p_credential jsonb, p_scope text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1
      from jsonb_array_elements_text(coalesce(p_credential -> 'scopes', '[]'::jsonb)) scope
      where scope = p_scope
    ) then null
    else public.api_error(
      403,
      'scope-denied',
      'Scope denied',
      'This key cannot perform that operation.'
    )
  end;
$$;

create or replace function public.api_assignee_allowed(p_credential jsonb, p_assignee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles profile
    where profile.id = p_assignee
      and profile.organization_id = (p_credential ->> 'organizationId')::uuid
      and profile.role in ('sales', 'admin', 'super_admin')
      and (
        profile.role in ('admin', 'super_admin')
        or exists (
          select 1
          from public.vertical_members member
          where member.vertical_id = (p_credential ->> 'verticalId')::uuid
            and member.profile_id = profile.id
        )
      )
      and (
        p_credential ->> 'role' <> 'sales'
        or profile.id in (
          with recursive tree as (
            select id
            from public.profiles
            where id = (p_credential ->> 'profileId')::uuid
              and organization_id = (p_credential ->> 'organizationId')::uuid
            union all
            select child.id
            from public.profiles child
            join tree parent on child.reports_to = parent.id
            where child.organization_id = (p_credential ->> 'organizationId')::uuid
          )
          select id from tree
        )
      )
  );
$$;

create or replace function public.api_can_view_account(
  p_credential jsonb,
  p_org uuid,
  p_vertical uuid,
  p_assignee uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_org = (p_credential ->> 'organizationId')::uuid
    and p_vertical = (p_credential ->> 'verticalId')::uuid
    and (
      p_credential ->> 'role' in ('super_admin', 'admin', 'accounting')
      or (
        p_credential ->> 'role' = 'sales'
        and p_assignee is not null
        and p_assignee in (
          with recursive tree as (
            select id
            from public.profiles
            where id = (p_credential ->> 'profileId')::uuid
              and organization_id = p_org
            union all
            select child.id
            from public.profiles child
            join tree parent on child.reports_to = parent.id
            where child.organization_id = p_org
          )
          select id from tree
        )
      )
    );
$$;

create or replace function public.api_can_edit_account(
  p_credential jsonb,
  p_org uuid,
  p_vertical uuid,
  p_assignee uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.api_can_view_account(p_credential, p_org, p_vertical, p_assignee)
    and p_credential ->> 'role' in ('super_admin', 'admin', 'sales');
$$;

create or replace function public.api_document_errors(
  p_vertical uuid,
  p_intake jsonb,
  p_addresses jsonb,
  p_field_patch jsonb default null,
  p_address_patch jsonb default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  errors jsonb := '[]'::jsonb;
  field record;
  entry record;
  option_ok boolean;
  item text;
  line1 text;
  city text;
  part record;
  region text;
  postal text;
  country text;
begin
  if jsonb_typeof(coalesce(p_intake, '{}'::jsonb)) <> 'object'
     or jsonb_typeof(coalesce(p_addresses, '{}'::jsonb)) <> 'object' then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'Fields and addresses must be objects.',
      jsonb_build_array(
        jsonb_build_object(
          'field', 'fields',
          'code', 'invalid_type',
          'message', 'Fields and addresses must be objects.'
        )
      )
    );
  end if;

  if jsonb_typeof(p_field_patch) = 'object' then
    for entry in select key, value from jsonb_each(p_field_patch)
    loop
      select * into field
      from public.form_fields
      where vertical_id = p_vertical
        and key = entry.key;
      if not found then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || entry.key,
          'code', 'unknown_field',
          'message', 'That field is not on this vertical.'
        ));
      elsif field.field_type = 'address' then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || entry.key,
          'code', 'use_addresses',
          'message', field.label || ' is sent as an address.'
        ));
      end if;
    end loop;
  end if;

  if jsonb_typeof(p_address_patch) = 'object' then
    for entry in select key, value from jsonb_each(p_address_patch)
    loop
      select * into field
      from public.form_fields
      where vertical_id = p_vertical
        and key = entry.key;
      if not found or field.field_type <> 'address' then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'addresses.' || entry.key,
          'code', 'unknown_field',
          'message', 'That address is not on this vertical.'
        ));
      elsif jsonb_typeof(entry.value) <> 'null' and jsonb_typeof(entry.value) <> 'object' then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'addresses.' || entry.key,
          'code', 'invalid_type',
          'message', field.label || ' must be an address.'
        ));
      end if;
    end loop;
  end if;

  for entry in select key, value from jsonb_each(coalesce(p_intake, '{}'::jsonb))
  loop
    select * into field
    from public.form_fields
    where vertical_id = p_vertical
      and key = entry.key;

    if not found then
      continue;
    end if;

    if field.field_type = 'address' then
      continue;
    end if;

    if field.field_type = 'number' and jsonb_typeof(entry.value) <> 'number' then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'field', 'fields.' || entry.key,
        'code', 'invalid_type',
        'message', field.label || ' must be a number.'
      ));
    elsif field.field_type = 'boolean' and jsonb_typeof(entry.value) <> 'boolean' then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'field', 'fields.' || entry.key,
        'code', 'invalid_type',
        'message', field.label || ' must be yes or no.'
      ));
    elsif field.field_type = 'select' and field.multiple then
      if jsonb_typeof(entry.value) <> 'array' then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || entry.key,
          'code', 'invalid_type',
          'message', field.label || ' must be a list of choices.'
        ));
      elsif exists (
        select 1
        from jsonb_array_elements(entry.value) element
        where jsonb_typeof(element) <> 'string'
      ) then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || entry.key,
          'code', 'invalid_type',
          'message', field.label || ' must be a list of choices.'
        ));
      else
        for item in select value from jsonb_array_elements_text(entry.value)
        loop
          select exists (
            select 1
            from jsonb_array_elements_text(
              case when jsonb_typeof(field.options) = 'array' then field.options else '[]'::jsonb end
            ) opt
            where opt = item
          ) into option_ok;
          if not option_ok then
            errors := errors || jsonb_build_array(jsonb_build_object(
              'field', 'fields.' || entry.key,
              'code', 'invalid_choice',
              'message', field.label || ' has a choice that is not on the list.'
            ));
          end if;
        end loop;
      end if;
    elsif field.field_type in ('text', 'phone', 'email', 'textarea', 'date', 'select') then
      if jsonb_typeof(entry.value) <> 'string' then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || entry.key,
          'code', 'invalid_type',
          'message', field.label || ' must be text.'
        ));
      elsif field.field_type = 'select' then
        select exists (
          select 1
          from jsonb_array_elements_text(
            case when jsonb_typeof(field.options) = 'array' then field.options else '[]'::jsonb end
          ) opt
          where opt = entry.value #>> '{}'
        ) into option_ok;
        if not option_ok then
          errors := errors || jsonb_build_array(jsonb_build_object(
            'field', 'fields.' || entry.key,
            'code', 'invalid_choice',
            'message', field.label || ' is not one of the choices.'
          ));
        end if;
      elsif field.field_type = 'email'
        and btrim(entry.value #>> '{}') <> ''
        and btrim(entry.value #>> '{}') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || entry.key,
          'code', 'invalid_email',
          'message', field.label || ' must be an email address.'
        ));
      end if;
    end if;
  end loop;

  for entry in select key, value from jsonb_each(coalesce(p_addresses, '{}'::jsonb))
  loop
    select * into field
    from public.form_fields
    where vertical_id = p_vertical
      and key = entry.key;

    if not found or field.field_type <> 'address' then
      continue;
    end if;

    if jsonb_typeof(entry.value) <> 'object' then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'field', 'addresses.' || entry.key,
        'code', 'invalid_type',
        'message', field.label || ' must be an address.'
      ));
      continue;
    end if;

    if exists (
      select 1
      from jsonb_object_keys(entry.value) prop
      where prop not in ('addressLine1', 'addressLine2', 'city', 'state', 'postalCode', 'countryCode')
    ) then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'field', 'addresses.' || entry.key,
        'code', 'unknown_field',
        'message', field.label || ' has a part this API does not accept.'
      ));
    end if;

    for part in select key, value from jsonb_each(entry.value)
    loop
      if part.key in ('addressLine1', 'addressLine2', 'city', 'state', 'postalCode', 'countryCode')
         and jsonb_typeof(part.value) <> 'string' then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'addresses.' || entry.key || '.' || part.key,
          'code', 'invalid_type',
          'message', field.label || ' parts must be text.'
        ));
      end if;
    end loop;

    if entry.value ? 'countryCode'
       and upper(btrim(coalesce(entry.value ->> 'countryCode', ''))) !~ '^[A-Z]{2}$' then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'field', 'addresses.' || entry.key || '.countryCode',
        'code', 'invalid_country',
        'message', field.label || ' needs a two-letter country code.'
      ));
    end if;
  end loop;

  for field in
    select key, label, field_type, required, multiple
    from public.form_fields
    where vertical_id = p_vertical
      and required
  loop
    if field.field_type = 'address' then
      line1 := btrim(coalesce(p_addresses -> field.key ->> 'addressLine1', ''));
      city := btrim(coalesce(p_addresses -> field.key ->> 'city', ''));
      region := btrim(coalesce(p_addresses -> field.key ->> 'state', ''));
      postal := btrim(coalesce(p_addresses -> field.key ->> 'postalCode', ''));
      if p_addresses -> field.key is null or line1 = '' or region = '' or (city = '' and postal = '') then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'addresses.' || field.key,
          'code', 'required',
          'message', field.label || ' is required.'
        ));
      end if;
      continue;
    end if;

    if field.key = 'first_name' then
      if char_length(public.api_intake_text(p_intake, 'first_name')) < 2 then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.first_name',
          'code', 'required',
          'message', 'First name must be at least 2 characters.'
        ));
      end if;
      continue;
    end if;

    if field.field_type = 'boolean' then
      if coalesce(p_intake -> field.key, 'false'::jsonb) <> 'true'::jsonb then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || field.key,
          'code', 'required',
          'message', field.label || ' is required.'
        ));
      end if;
    elsif field.field_type = 'select' and field.multiple then
      if jsonb_typeof(p_intake -> field.key) <> 'array'
         or jsonb_array_length(p_intake -> field.key) = 0 then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || field.key,
          'code', 'required',
          'message', field.label || ' is required.'
        ));
      end if;
    elsif field.field_type = 'number' then
      if jsonb_typeof(p_intake -> field.key) <> 'number' then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || field.key,
          'code', 'required',
          'message', field.label || ' is required.'
        ));
      end if;
    elsif public.api_intake_text(p_intake, field.key) = '' then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'field', 'fields.' || field.key,
        'code', 'required',
        'message', field.label || ' is required.'
      ));
    end if;
  end loop;

  if jsonb_array_length(errors) = 0 then
    return null;
  end if;

  return public.api_error(
    422,
    'validation',
    'Validation failed',
    'One or more fields are invalid.',
    errors
  );
end;
$$;

create or replace function public.api_account_etag(p_account uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.md5(
    coalesce((select extract(epoch from updated_at)::text from public.accounts where id = p_account), '')
    || '|'
    || coalesce((
      select string_agg(
        field_key || ':' || extract(epoch from updated_at)::text,
        ','
        order by field_key
      )
      from public.account_addresses
      where account_id = p_account
    ), '')
  );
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

create or replace function public.api_write_addresses(
  p_org uuid,
  p_account uuid,
  p_addresses jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry record;
  existing public.account_addresses%rowtype;
  line1 text;
  line2 text;
  city text;
  region text;
  postal text;
  country text;
begin
  for entry in select key, value from jsonb_each(coalesce(p_addresses, '{}'::jsonb))
  loop
    line1 := btrim(coalesce(entry.value ->> 'addressLine1', ''));
    line2 := btrim(coalesce(entry.value ->> 'addressLine2', ''));
    city := btrim(coalesce(entry.value ->> 'city', ''));
    region := btrim(coalesce(entry.value ->> 'state', ''));
    postal := btrim(coalesce(entry.value ->> 'postalCode', ''));
    country := upper(btrim(coalesce(entry.value ->> 'countryCode', 'US')));
    if country = '' then
      country := 'US';
    end if;

    select * into existing
    from public.account_addresses
    where account_id = p_account
      and field_key = entry.key;

    if not found then
      insert into public.account_addresses (
        organization_id, account_id, field_key,
        address_line_1, address_line_2, city, state, postal_code, country_code,
        geocoding_status
      ) values (
        p_org, p_account, entry.key,
        line1, line2, city, region, postal, country,
        'unresolved'
      );
    elsif existing.address_line_1 is distinct from line1
      or existing.address_line_2 is distinct from line2
      or existing.city is distinct from city
      or existing.state is distinct from region
      or existing.postal_code is distinct from postal
      or existing.country_code is distinct from country then
      update public.account_addresses
      set address_line_1 = line1,
          address_line_2 = line2,
          city = city,
          state = region,
          postal_code = postal,
          country_code = country,
          latitude = null,
          longitude = null,
          geocoding_provider = null,
          geocoding_precision = null,
          geocoding_status = 'unresolved',
          geocoded_at = null,
          address_generation = existing.address_generation + 1,
          updated_at = pg_catalog.now()
      where id = existing.id;
    end if;
  end loop;

  delete from public.account_addresses
  where account_id = p_account
    and not (field_key in (select jsonb_object_keys(coalesce(p_addresses, '{}'::jsonb))));
end;
$$;

create or replace function public.api_check_status(p_credential jsonb, p_status uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_status is null then
    return null;
  end if;
  if exists (
    select 1
    from public.statuses
    where id = p_status
      and vertical_id = (p_credential ->> 'verticalId')::uuid
      and organization_id = (p_credential ->> 'organizationId')::uuid
  ) then
    return null;
  end if;
  return public.api_error(
    422,
    'validation',
    'Validation failed',
    'That status is not on this vertical.',
    jsonb_build_array(jsonb_build_object(
      'field', 'statusId',
      'code', 'unknown_status',
      'message', 'That status is not on this vertical.'
    ))
  );
end;
$$;

create or replace function public.api_check_assignee(p_credential jsonb, p_assignee uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_assignee is null then
    return null;
  end if;
  if public.api_assignee_allowed(p_credential, p_assignee) then
    return null;
  end if;
  return public.api_error(
    422,
    'validation',
    'Validation failed',
    'That person cannot be the assignee.',
    jsonb_build_array(jsonb_build_object(
      'field', 'assigneeId',
      'code', 'invalid_assignee',
      'message', 'That person cannot be the assignee.'
    ))
  );
end;
$$;

create or replace function public.api_finish(p_account uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.api_result(
    200,
    public.api_account_body(p_account),
    public.api_account_etag(p_account)
  );
$$;

create or replace function public.api_list_accounts(
  p_key_id uuid,
  p_identifier text,
  p_limit integer default 50,
  p_cursor text default null,
  p_status_id uuid default null,
  p_assignee_id uuid default null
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
  lim integer;
  cursor_text text;
  cursor_ts timestamptz;
  cursor_id uuid;
  rows jsonb := '[]'::jsonb;
  page_ids uuid[] := '{}';
  kept_ids uuid[] := '{}';
  next_cursor text;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'accounts:read');
  if denied is not null then
    return denied;
  end if;

  if p_limit is null then
    lim := 50;
  elsif p_limit < 1 or p_limit > 100 then
    return public.api_error(400, 'invalid-limit', 'Invalid limit', 'Limit must be from 1 to 100.');
  else
    lim := p_limit;
  end if;

  if p_cursor is not null and btrim(p_cursor) <> '' then
    begin
      cursor_text := pg_catalog.convert_from(pg_catalog.decode(p_cursor, 'base64'), 'UTF8');
      cursor_ts := (split_part(cursor_text, '|', 1) || '+00')::timestamptz;
      cursor_id := split_part(cursor_text, '|', 2)::uuid;
    exception when others then
      return public.api_error(400, 'invalid-cursor', 'Invalid cursor', 'That cursor is not valid.');
    end;
  end if;

  denied := public.api_check_status(credential, p_status_id);
  if denied is not null then
    return denied;
  end if;
  if p_assignee_id is not null and not public.api_assignee_allowed(credential, p_assignee_id) then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'That person cannot be the assignee.',
      jsonb_build_array(jsonb_build_object(
        'field', 'assigneeId',
        'code', 'invalid_assignee',
        'message', 'That person cannot be the assignee.'
      ))
    );
  end if;

  select coalesce(array_agg(page.id order by page.updated_at desc, page.id desc), '{}'::uuid[])
  into page_ids
  from (
    select account.id, account.updated_at
    from public.accounts account
    where account.organization_id = (credential ->> 'organizationId')::uuid
      and account.vertical_id = (credential ->> 'verticalId')::uuid
      and public.api_can_view_account(
        credential,
        account.organization_id,
        account.vertical_id,
        account.assignee_id
      )
      and (p_status_id is null or account.status_id = p_status_id)
      and (p_assignee_id is null or account.assignee_id = p_assignee_id)
      and (
        cursor_ts is null
        or (account.updated_at, account.id) < (cursor_ts, cursor_id)
      )
    order by account.updated_at desc, account.id desc
    limit lim + 1
  ) page;

  if coalesce(cardinality(page_ids), 0) > lim then
    kept_ids := page_ids[1:lim];
  else
    kept_ids := page_ids;
  end if;

  if coalesce(cardinality(kept_ids), 0) > 0 then
    select coalesce(jsonb_agg(public.api_account_body(item.id) order by item.ord), '[]'::jsonb)
    into rows
    from unnest(kept_ids) with ordinality as item(id, ord);
  end if;

  if coalesce(cardinality(page_ids), 0) > lim then
    select pg_catalog.encode(
      pg_catalog.convert_to(
        to_char(account.updated_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')
          || '|' || account.id::text,
        'UTF8'
      ),
      'base64'
    )
    into next_cursor
    from public.accounts account
    where account.id = kept_ids[lim];
  end if;

  return public.api_result(
    200,
    jsonb_build_object('data', coalesce(rows, '[]'::jsonb), 'nextCursor', next_cursor),
    null
  );
end;
$$;

create or replace function public.api_address_value(p_current jsonb, p_patch jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  result jsonb;
  entry record;
  text_value text;
begin
  if p_patch is not null
     and jsonb_typeof(p_patch) <> 'object'
     and jsonb_typeof(p_patch) <> 'null' then
    return p_patch;
  end if;

  result := jsonb_build_object(
    'addressLine1', coalesce(p_current ->> 'addressLine1', ''),
    'addressLine2', coalesce(p_current ->> 'addressLine2', ''),
    'city', coalesce(p_current ->> 'city', ''),
    'state', coalesce(p_current ->> 'state', ''),
    'postalCode', coalesce(p_current ->> 'postalCode', ''),
    'countryCode', coalesce(nullif(upper(btrim(coalesce(p_current ->> 'countryCode', ''))), ''), 'US')
  );

  if p_patch is null or jsonb_typeof(p_patch) = 'null' then
    return result;
  end if;

  for entry in select key, value from jsonb_each(p_patch)
  loop
    if entry.key = 'countryCode' then
      if jsonb_typeof(entry.value) = 'null'
         or (jsonb_typeof(entry.value) = 'string' and btrim(entry.value #>> '{}') = '') then
        result := jsonb_set(result, array['countryCode'], '"US"'::jsonb, true);
      elsif jsonb_typeof(entry.value) = 'string' then
        text_value := upper(btrim(entry.value #>> '{}'));
        result := jsonb_set(result, array['countryCode'], to_jsonb(text_value), true);
      else
        result := jsonb_set(result, array['countryCode'], entry.value, true);
      end if;
    elsif entry.key in ('addressLine1', 'addressLine2', 'city', 'state', 'postalCode') then
      if jsonb_typeof(entry.value) = 'null' then
        result := jsonb_set(result, array[entry.key], '""'::jsonb, true);
      elsif jsonb_typeof(entry.value) = 'string' then
        result := jsonb_set(result, array[entry.key], to_jsonb(btrim(entry.value #>> '{}')), true);
      else
        result := jsonb_set(result, array[entry.key], entry.value, true);
      end if;
    else
      result := result || jsonb_build_object(entry.key, entry.value);
    end if;
  end loop;

  return result;
end;
$$;

create or replace function public.api_collect_addresses(p_current jsonb, p_patch jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  result jsonb := coalesce(p_current, '{}'::jsonb);
  entry record;
begin
  if p_patch is null or jsonb_typeof(p_patch) = 'null' then
    return result;
  end if;
  for entry in select key, value from jsonb_each(p_patch)
  loop
    if jsonb_typeof(entry.value) = 'null' then
      result := result - entry.key;
    else
      result := result || jsonb_build_object(
        entry.key,
        public.api_address_value(coalesce(result -> entry.key, '{}'::jsonb), entry.value)
      );
    end if;
  end loop;
  return result;
end;
$$;

create or replace function public.api_promoted(p_intake jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'full_name', coalesce(
      nullif(btrim(concat_ws(
        ' ',
        nullif(public.api_intake_text(p_intake, 'first_name'), ''),
        nullif(public.api_intake_text(p_intake, 'last_name'), '')
      )), ''),
      public.api_intake_text(p_intake, 'full_name')
    ),
    'phone', coalesce(
      nullif(public.api_intake_text(p_intake, 'phone_number'), ''),
      public.api_intake_text(p_intake, 'phone')
    ),
    'email', public.api_intake_text(p_intake, 'email'),
    'state', coalesce(
      nullif(public.api_intake_text(p_intake, 'state'), ''),
      public.api_intake_text(p_intake, 'property_state')
    )
  );
$$;

create or replace function public.api_take_uuid(p_body jsonb, p_field text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  parsed uuid;
begin
  if p_body is null or not (p_body ? p_field) then
    return jsonb_build_object('ok', true, 'present', false);
  end if;
  if jsonb_typeof(p_body -> p_field) = 'null' then
    return jsonb_build_object('ok', true, 'present', true, 'id', 'null'::jsonb);
  end if;
  if jsonb_typeof(p_body -> p_field) <> 'string' then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'That value must be an id.',
      jsonb_build_array(jsonb_build_object(
        'field', p_field,
        'code', 'invalid_type',
        'message', 'That value must be an id.'
      ))
    );
  end if;
  begin
    parsed := btrim(p_body ->> p_field)::uuid;
  exception when invalid_text_representation then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'That value must be an id.',
      jsonb_build_array(jsonb_build_object(
        'field', p_field,
        'code', 'invalid_type',
        'message', 'That value must be an id.'
      ))
    );
  end;
  return jsonb_build_object('ok', true, 'present', true, 'id', to_jsonb(parsed));
end;
$$;

create or replace function public.api_get_account(
  p_key_id uuid,
  p_identifier text,
  p_account_id uuid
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
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'accounts:read');
  if denied is not null then
    return denied;
  end if;

  select account.organization_id, account.vertical_id, account.assignee_id
  into org, vertical, assignee
  from public.accounts account
  where account.id = p_account_id;

  if not found or not public.api_can_view_account(credential, org, vertical, assignee) then
    return public.api_error(404, 'not-found', 'Not found', 'Account not found.');
  end if;

  return public.api_finish(p_account_id);
end;
$$;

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
    where prop not in ('fields', 'addresses', 'statusId', 'assigneeId')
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
    address_patch
  );
  if denied is not null then
    return denied;
  end if;

  promoted := public.api_promoted(intake);
  insert into public.accounts (
    organization_id, vertical_id, status_id, assignee_id,
    full_name, phone, email, state, intake, created_by
  ) values (
    (credential ->> 'organizationId')::uuid,
    (credential ->> 'verticalId')::uuid,
    next_status,
    next_assignee,
    promoted ->> 'full_name',
    promoted ->> 'phone',
    promoted ->> 'email',
    promoted ->> 'state',
    intake,
    (credential ->> 'profileId')::uuid
  )
  returning id into account_id;

  perform public.open_account_group(account_id);
  perform public.api_write_addresses(
    (credential ->> 'organizationId')::uuid,
    account_id,
    addresses
  );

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

create or replace function public.api_update_account(
  p_key_id uuid,
  p_identifier text,
  p_account_id uuid,
  p_if_match text,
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
  account public.accounts%rowtype;
  field_patch jsonb;
  address_patch jsonb;
  intake jsonb;
  addresses jsonb;
  taken jsonb;
  next_status uuid;
  next_assignee uuid;
  promoted jsonb;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'accounts:update');
  if denied is not null then
    return denied;
  end if;

  select * into account
  from public.accounts
  where id = p_account_id
  for update;

  if not found
     or not public.api_can_view_account(
       credential, account.organization_id, account.vertical_id, account.assignee_id
     ) then
    return public.api_error(404, 'not-found', 'Not found', 'Account not found.');
  end if;

  if not public.api_can_edit_account(
    credential, account.organization_id, account.vertical_id, account.assignee_id
  ) then
    return public.api_error(403, 'forbidden', 'Forbidden', 'This person cannot edit that account.');
  end if;

  perform 1
  from public.account_addresses
  where account_id = account.id
  for update;

  if p_if_match is not null
     and p_if_match is distinct from public.api_account_etag(account.id) then
    return public.api_error(
      412,
      'precondition-failed',
      'Precondition failed',
      'The account was updated. Reload it and try again.'
    );
  end if;

  if p_body is null or jsonb_typeof(p_body) <> 'object' then
    return public.api_error(400, 'invalid-body', 'Invalid body', 'The body must be a JSON object.');
  end if;

  if exists (
    select 1
    from jsonb_object_keys(p_body) prop
    where prop not in ('fields', 'addresses', 'statusId', 'assigneeId')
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

  intake := coalesce(account.intake, '{}'::jsonb);
  addresses := coalesce(public.api_account_body(account.id) -> 'addresses', '{}'::jsonb);

  if p_body ? 'fields' and jsonb_typeof(p_body -> 'fields') = 'null' then
    intake := '{}'::jsonb;
  elsif p_body ? 'fields' and jsonb_typeof(p_body -> 'fields') = 'object' then
    field_patch := p_body -> 'fields';
    intake := public.api_merge_patch(intake, field_patch);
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
    addresses := public.api_collect_addresses(addresses, address_patch);
  elsif p_body ? 'addresses' then
    return public.api_error(
      422, 'validation', 'Validation failed', 'Addresses must be an object.',
      jsonb_build_array(jsonb_build_object('field', 'addresses', 'code', 'invalid_type', 'message', 'Addresses must be an object.'))
    );
  end if;

  next_status := account.status_id;
  next_assignee := account.assignee_id;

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
    address_patch
  );
  if denied is not null then
    return denied;
  end if;

  promoted := public.api_promoted(intake);
  if account.intake is distinct from intake
     or account.status_id is distinct from next_status
     or account.assignee_id is distinct from next_assignee then
    update public.accounts
    set intake = intake,
        status_id = next_status,
        assignee_id = next_assignee,
        full_name = promoted ->> 'full_name',
        phone = promoted ->> 'phone',
        email = promoted ->> 'email',
        state = promoted ->> 'state'
    where id = account.id;
  end if;

  perform public.api_write_addresses(account.organization_id, account.id, addresses);
  return public.api_finish(account.id);
end;
$$;

revoke all on function public.api_result(integer, jsonb, text) from public, anon, authenticated;
revoke all on function public.api_error(integer, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.api_intake_text(jsonb, text) from public, anon, authenticated;
revoke all on function public.api_merge_patch(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.api_resolve_credential(uuid, text) from public, anon, authenticated;
revoke all on function public.api_require_scope(jsonb, text) from public, anon, authenticated;
revoke all on function public.api_assignee_allowed(jsonb, uuid) from public, anon, authenticated;
revoke all on function public.api_can_view_account(jsonb, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.api_can_edit_account(jsonb, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.api_document_errors(uuid, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.api_account_etag(uuid) from public, anon, authenticated;
revoke all on function public.api_account_body(uuid) from public, anon, authenticated;
revoke all on function public.api_write_addresses(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.api_check_status(jsonb, uuid) from public, anon, authenticated;
revoke all on function public.api_check_assignee(jsonb, uuid) from public, anon, authenticated;
revoke all on function public.api_finish(uuid) from public, anon, authenticated;
revoke all on function public.api_address_value(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.api_collect_addresses(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.api_promoted(jsonb) from public, anon, authenticated;
revoke all on function public.api_take_uuid(jsonb, text) from public, anon, authenticated;
revoke all on function public.api_list_accounts(uuid, text, integer, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.api_get_account(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.api_create_account(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.api_update_account(uuid, text, uuid, text, jsonb) from public, anon, authenticated;

grant execute on function public.api_list_accounts(uuid, text, integer, text, uuid, uuid) to service_role;
grant execute on function public.api_get_account(uuid, text, uuid) to service_role;
grant execute on function public.api_create_account(uuid, text, text, jsonb) to service_role;
grant execute on function public.api_update_account(uuid, text, uuid, text, jsonb) to service_role;

revoke all on function public.api_result(integer, jsonb, text) from service_role;
revoke all on function public.api_error(integer, text, text, text, jsonb) from service_role;
revoke all on function public.api_intake_text(jsonb, text) from service_role;
revoke all on function public.api_merge_patch(jsonb, jsonb) from service_role;
revoke all on function public.api_resolve_credential(uuid, text) from service_role;
revoke all on function public.api_require_scope(jsonb, text) from service_role;
revoke all on function public.api_assignee_allowed(jsonb, uuid) from service_role;
revoke all on function public.api_can_view_account(jsonb, uuid, uuid, uuid) from service_role;
revoke all on function public.api_can_edit_account(jsonb, uuid, uuid, uuid) from service_role;
revoke all on function public.api_document_errors(uuid, jsonb, jsonb, jsonb, jsonb) from service_role;
revoke all on function public.api_account_etag(uuid) from service_role;
revoke all on function public.api_account_body(uuid) from service_role;
revoke all on function public.api_write_addresses(uuid, uuid, jsonb) from service_role;
revoke all on function public.api_check_status(jsonb, uuid) from service_role;
revoke all on function public.api_check_assignee(jsonb, uuid) from service_role;
revoke all on function public.api_finish(uuid) from service_role;
revoke all on function public.api_address_value(jsonb, jsonb) from service_role;
revoke all on function public.api_collect_addresses(jsonb, jsonb) from service_role;
revoke all on function public.api_promoted(jsonb) from service_role;
revoke all on function public.api_take_uuid(jsonb, text) from service_role;

revoke all on table public.api_idempotency_keys from public, anon, authenticated;
