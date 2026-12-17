-- Optional outside id on account create. Stored on the vertical's single enabled sync profile.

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
    where prop not in ('fields', 'addresses', 'statusId', 'assigneeId', 'externalId')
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
        'validation',
        'Validation failed',
        'This vertical has no sync profile for an outside id.',
        jsonb_build_array(jsonb_build_object(
          'field', 'externalId',
          'code', 'missing_profile',
          'message', 'This vertical has no sync profile for an outside id.'
        ))
      );
    end if;
    if array_length(profile_ids, 1) > 1 then
      return public.api_error(
        422,
        'validation',
        'Validation failed',
        'This vertical has more than one sync profile, so an outside id cannot be stored on its own.',
        jsonb_build_array(jsonb_build_object(
          'field', 'externalId',
          'code', 'ambiguous_profile',
          'message', 'This vertical has more than one sync profile, so an outside id cannot be stored on its own.'
        ))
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
