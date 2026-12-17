-- Create validates draft-required fields. Update still validates the full required set.

drop function if exists public.api_document_errors(uuid, jsonb, jsonb, jsonb, jsonb);

create function public.api_document_errors(
  p_vertical uuid,
  p_intake jsonb,
  p_addresses jsonb,
  p_field_patch jsonb default null,
  p_address_patch jsonb default null,
  p_draft boolean default false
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
      and case when p_draft then draft_required else required end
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
    address_patch,
    true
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

create or replace function public.api_list_fields(p_key_id uuid, p_identifier text, p_shape text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  credential jsonb;
  denied jsonb;
  grouped jsonb;
  data jsonb;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'fields:read');
  if denied is not null then
    return denied;
  end if;
  if p_shape is distinct from 'flat' and p_shape is distinct from 'grouped' then
    return public.api_error(
      400,
      'invalid-query',
      'Invalid query',
      'shape must be flat or grouped.'
    );
  end if;

  select coalesce(
    jsonb_agg(section.row order by section.position, section.title),
    '[]'::jsonb
  )
  into grouped
  from (
    select
      form_section.position,
      form_section.title,
      jsonb_build_object(
        'title', form_section.title,
        'position', form_section.position,
        'fields', coalesce(
          jsonb_agg(field.row order by field.position, field.key),
          '[]'::jsonb
        )
      ) as row
    from public.form_sections form_section
    join lateral (
      select
        form_field.position,
        form_field.key,
        jsonb_build_object(
          'key', form_field.key,
          'label', form_field.label,
          'fieldType', form_field.field_type,
          'required', form_field.required,
          'draftRequired', form_field.draft_required,
          'multiple', form_field.multiple,
          'options', coalesce(
            (
              select jsonb_agg(option.value order by option.ordinality)
              from jsonb_array_elements(
                case
                  when jsonb_typeof(form_field.options) = 'array' then form_field.options
                  else '[]'::jsonb
                end
              ) with ordinality as option(value, ordinality)
              where jsonb_typeof(option.value) = 'string'
            ),
            '[]'::jsonb
          ),
          'position', form_field.position
        ) as row
      from public.form_fields form_field
      where form_field.section_id = form_section.id
        and form_field.vertical_id = (credential ->> 'verticalId')::uuid
        and form_field.organization_id = (credential ->> 'organizationId')::uuid
    ) field on true
    where form_section.vertical_id = (credential ->> 'verticalId')::uuid
      and form_section.organization_id = (credential ->> 'organizationId')::uuid
    group by form_section.id, form_section.position, form_section.title
  ) section;

  if p_shape = 'flat' then
    select coalesce(
      jsonb_agg(item.field order by item.section_ord, item.field_ord),
      '[]'::jsonb
    )
    into data
    from (
      select
        section.ordinality as section_ord,
        field.ordinality as field_ord,
        field.value || jsonb_build_object('sectionName', section.value ->> 'title') as field
      from jsonb_array_elements(grouped) with ordinality as section(value, ordinality)
      cross join lateral jsonb_array_elements(section.value -> 'fields')
        with ordinality as field(value, ordinality)
    ) item;
  else
    data := grouped;
  end if;

  return public.api_result(
    200,
    jsonb_build_object('revision', pg_catalog.md5(grouped::text), 'data', data),
    null
  );
end;
$$;

revoke all on function public.api_list_fields(uuid, text, text) from public, anon, authenticated;
grant execute on function public.api_list_fields(uuid, text, text) to service_role;

revoke all on function public.api_document_errors(uuid, jsonb, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated, service_role;
