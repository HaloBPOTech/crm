-- Form access can save intake fields and addresses, and can read the sync
-- profile it needs to pull the latest outside data. Status and assignee stay put.

create or replace function public.api_form_save(
  p_key_id uuid,
  p_identifier text,
  p_account uuid,
  p_fields jsonb,
  p_addresses jsonb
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
  org uuid;
  vertical uuid;
  assignee uuid;
  next_intake jsonb;
  next_addresses jsonb;
  field record;
  entry record;
  item text;
  option_ok boolean;
  coerced jsonb;
  errors jsonb := '[]'::jsonb;
  line1 text;
  line2 text;
  city text;
  region text;
  postal text;
  country text;
  promoted jsonb;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'form:access');
  if denied is not null then
    return denied;
  end if;

  if jsonb_typeof(p_fields) <> 'object' or jsonb_typeof(p_addresses) <> 'object' then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'Fields and addresses must be objects.',
      jsonb_build_array(jsonb_build_object(
        'field', 'fields',
        'code', 'invalid_type',
        'message', 'Fields and addresses must be objects.'
      ))
    );
  end if;

  select account.organization_id, account.vertical_id, account.assignee_id, coalesce(account.intake, '{}'::jsonb)
    into org, vertical, assignee, next_intake
  from public.accounts account
  where account.id = p_account;

  if not found or not public.api_can_view_account(credential, org, vertical, assignee) then
    return public.api_error(404, 'not-found', 'Not found', 'Account not found.');
  end if;

  for entry in select key, value from jsonb_each(p_fields)
  loop
    select * into field
    from public.form_fields
    where vertical_id = vertical
      and organization_id = org
      and key = entry.key;

    if not found or field.field_type = 'address' then
      continue;
    end if;

    if jsonb_typeof(entry.value) = 'null'
       or (jsonb_typeof(entry.value) = 'string' and btrim(entry.value #>> '{}') = '')
       or (jsonb_typeof(entry.value) = 'array' and jsonb_array_length(entry.value) = 0) then
      next_intake := next_intake - entry.key;
      continue;
    end if;

    if field.field_type = 'boolean' then
      coerced := public.coerce_boolean_json(entry.value);
      if coerced is null then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || entry.key,
          'code', 'invalid_type',
          'message', field.label || ' must be yes or no.'
        ));
      else
        next_intake := next_intake || jsonb_build_object(entry.key, coerced);
      end if;
    elsif field.field_type = 'select' and field.multiple then
      if jsonb_typeof(entry.value) <> 'array'
         or exists (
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
        if not exists (
          select 1
          from jsonb_array_elements(errors) problem
          where problem ->> 'field' = 'fields.' || entry.key
        ) then
          next_intake := next_intake || jsonb_build_object(entry.key, entry.value);
        end if;
      end if;
    elsif field.field_type in ('text', 'phone', 'email', 'textarea', 'date', 'number', 'select') then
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
          where opt = btrim(entry.value #>> '{}')
        ) into option_ok;
        if not option_ok then
          errors := errors || jsonb_build_array(jsonb_build_object(
            'field', 'fields.' || entry.key,
            'code', 'invalid_choice',
            'message', field.label || ' is not one of the choices.'
          ));
        else
          next_intake := next_intake || jsonb_build_object(entry.key, to_jsonb(btrim(entry.value #>> '{}')));
        end if;
      elsif field.field_type = 'email'
        and btrim(entry.value #>> '{}') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'field', 'fields.' || entry.key,
          'code', 'invalid_email',
          'message', field.label || ' must be an email address.'
        ));
      else
        next_intake := next_intake || jsonb_build_object(entry.key, to_jsonb(btrim(entry.value #>> '{}')));
      end if;
    end if;
  end loop;

  select coalesce(
    jsonb_object_agg(
      addr.field_key,
      jsonb_build_object(
        'addressLine1', addr.address_line_1,
        'addressLine2', addr.address_line_2,
        'city', addr.city,
        'state', addr.state,
        'postalCode', addr.postal_code,
        'countryCode', addr.country_code
      )
    ),
    '{}'::jsonb
  )
  into next_addresses
  from public.account_addresses addr
  where addr.account_id = p_account;

  for entry in select key, value from jsonb_each(p_addresses)
  loop
    select * into field
    from public.form_fields
    where vertical_id = vertical
      and organization_id = org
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
    ) or exists (
      select 1
      from jsonb_each(entry.value) part
      where part.key in ('addressLine1', 'addressLine2', 'city', 'state', 'postalCode', 'countryCode')
        and jsonb_typeof(part.value) <> 'string'
    ) then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'field', 'addresses.' || entry.key,
        'code', 'invalid_type',
        'message', field.label || ' parts must be text.'
      ));
      continue;
    end if;

    country := upper(btrim(coalesce(entry.value ->> 'countryCode', 'US')));
    if country = '' then
      country := 'US';
    end if;
    if country !~ '^[A-Z]{2}$' then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'field', 'addresses.' || entry.key || '.countryCode',
        'code', 'invalid_country',
        'message', field.label || ' needs a two-letter country code.'
      ));
      continue;
    end if;

    line1 := btrim(coalesce(entry.value ->> 'addressLine1', ''));
    line2 := btrim(coalesce(entry.value ->> 'addressLine2', ''));
    city := btrim(coalesce(entry.value ->> 'city', ''));
    region := btrim(coalesce(entry.value ->> 'state', ''));
    postal := btrim(coalesce(entry.value ->> 'postalCode', ''));

    if line1 = '' and line2 = '' and city = '' and region = '' and postal = '' then
      next_addresses := next_addresses - entry.key;
    else
      next_addresses := next_addresses || jsonb_build_object(
        entry.key,
        jsonb_build_object(
          'addressLine1', line1,
          'addressLine2', line2,
          'city', city,
          'state', region,
          'postalCode', postal,
          'countryCode', country
        )
      );
    end if;
  end loop;

  if jsonb_array_length(errors) > 0 then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'One or more fields are invalid.',
      errors
    );
  end if;

  promoted := public.api_promoted(next_intake);
  update public.accounts
  set intake = next_intake,
      full_name = coalesce(promoted ->> 'full_name', ''),
      phone = coalesce(promoted ->> 'phone', ''),
      email = coalesce(promoted ->> 'email', ''),
      state = coalesce(promoted ->> 'state', '')
  where id = p_account;

  perform public.api_write_addresses(org, p_account, next_addresses);

  return public.api_form_access(p_key_id, p_identifier, p_account);
end;
$$;

create or replace function public.api_form_sync_context(
  p_key_id uuid,
  p_identifier text,
  p_account uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  credential jsonb;
  denied jsonb;
  org uuid;
  vertical uuid;
  assignee uuid;
  intake jsonb;
  profile_ids uuid[];
  profile_id uuid;
  outside_id text;
  profile jsonb;
  targets jsonb;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'form:access');
  if denied is not null then
    return denied;
  end if;

  select account.organization_id, account.vertical_id, account.assignee_id, coalesce(account.intake, '{}'::jsonb)
    into org, vertical, assignee, intake
  from public.accounts account
  where account.id = p_account;

  if not found or not public.api_can_view_account(credential, org, vertical, assignee) then
    return public.api_error(404, 'not-found', 'Not found', 'Account not found.');
  end if;

  select coalesce(array_agg(profiles.id order by profiles.position, profiles.id), '{}'::uuid[])
    into profile_ids
  from public.external_sync_profiles profiles
  where profiles.vertical_id = vertical
    and profiles.organization_id = org
    and profiles.enabled;

  profile := null;
  outside_id := null;
  if coalesce(array_length(profile_ids, 1), 0) = 1 then
    profile_id := profile_ids[1];
    select jsonb_build_object(
      'id', profiles.id,
      'name', profiles.name,
      'enabled', profiles.enabled,
      'method', profiles.method,
      'url_template', profiles.url_template,
      'content_type', profiles.content_type,
      'timeout_ms', profiles.timeout_ms,
      'headers', profiles.headers,
      'query', profiles.query,
      'body_template', profiles.body_template,
      'auth_type', profiles.auth_type,
      'auth_key_name', profiles.auth_key_name,
      'auth_username', profiles.auth_username,
      'credentials_ciphertext', profiles.credentials_ciphertext,
      'extractors', profiles.extractors,
      'mappings', profiles.mappings
    )
    into profile
    from public.external_sync_profiles profiles
    where profiles.id = profile_id;

    select links.external_id into outside_id
    from public.external_sync_links links
    where links.profile_id = profile_id
      and links.account_id = p_account;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'key', form_field.key,
    'label', form_field.label,
    'fieldType', form_field.field_type,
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
    )
  ) order by form_field.position, form_field.key), '[]'::jsonb)
  into targets
  from public.form_fields form_field
  where form_field.vertical_id = vertical
    and form_field.organization_id = org;

  return public.api_result(
    200,
    jsonb_build_object(
      'externalId', outside_id,
      'profileCount', coalesce(array_length(profile_ids, 1), 0),
      'profile', profile,
      'intake', intake,
      'targets', targets
    ),
    null
  );
end;
$$;

revoke all on function public.api_form_save(uuid, text, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.api_form_save(uuid, text, uuid, jsonb, jsonb) to service_role;

revoke all on function public.api_form_sync_context(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.api_form_sync_context(uuid, text, uuid) to service_role;
