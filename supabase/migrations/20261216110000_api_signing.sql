-- Signing API. Callers use CRM templates and signature requests.
-- SignNow and DocuSign stay behind the connection on the template.

alter table public.api_keys
  drop constraint api_keys_scopes_check;

alter table public.api_keys
  add constraint api_keys_scopes_check
  check (
    scopes <@ array[
      'accounts:read',
      'accounts:create',
      'accounts:update',
      'fields:read',
      'form:access',
      'signing:access'
    ]::text[]
  );

create or replace function public.api_signing_methods(p_provider text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_provider in ('signnow', 'docusign') then '["portal", "email"]'::jsonb
    else '[]'::jsonb
  end;
$$;

create or replace function public.api_signature_body(p_request uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', request.id,
    'accountId', request.account_id,
    'templateId', request.template_id,
    'templateName', coalesce(nullif(btrim(request.template_snapshot ->> 'name'), ''), 'Agreement'),
    'provider', request.provider,
    'method', request.signing_method,
    'status', request.status,
    'deliveryStatus', request.delivery_status,
    'archiveStatus', request.archive_status,
    'signingLink', case
      when request.signing_method = 'portal'
       and request.status = 'pending'
       and request.external_id is not null
      then '/sign/' || request.id::text
      else null
    end,
    'createdAt', request.created_at,
    'sentAt', request.sent_at,
    'signedAt', request.signed_at,
    'lastError', request.last_error
  )
  from public.signature_requests request
  where request.id = p_request;
$$;

create or replace function public.api_signature_hash(
  p_identifier text,
  p_account uuid,
  p_template uuid,
  p_method text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.md5(
    btrim(p_identifier) || '|' || p_account::text || '|' || p_template::text || '|' || p_method
  );
$$;

-- kind ready, kind replay with response, or kind error with response.
create or replace function public.api_signature_idempotency(
  p_key_id uuid,
  p_identifier text,
  p_idempotency_key text,
  p_account uuid,
  p_template uuid,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored public.api_idempotency_keys%rowtype;
  request_hash text;
begin
  if p_idempotency_key is null
     or btrim(p_idempotency_key) = ''
     or char_length(p_idempotency_key) > 200 then
    return jsonb_build_object(
      'kind', 'error',
      'response', public.api_error(
        400,
        'idempotency-required',
        'Idempotency key required',
        'Pass an Idempotency-Key.'
      )
    );
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(p_key_id::text),
    pg_catalog.hashtext(p_idempotency_key)
  );

  delete from public.api_idempotency_keys
  where key_id = p_key_id
    and idempotency_key = p_idempotency_key
    and created_at < pg_catalog.now() - interval '24 hours';

  request_hash := public.api_signature_hash(p_identifier, p_account, p_template, p_method);

  select * into stored
  from public.api_idempotency_keys
  where key_id = p_key_id
    and idempotency_key = p_idempotency_key;

  if found then
    if stored.request_hash = request_hash then
      return jsonb_build_object('kind', 'replay', 'response', stored.response);
    end if;
    return jsonb_build_object(
      'kind', 'error',
      'response', public.api_error(
        409,
        'idempotency-conflict',
        'Idempotency conflict',
        'That Idempotency-Key was already used with a different request.'
      )
    );
  end if;

  return jsonb_build_object('kind', 'ready');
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
    coalesce(account.intake, '{}'::jsonb)
  into org, vertical, assignee, signer_email, signer_name, account_phone, account_email, account_state, intake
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

create or replace function public.api_list_signing_templates(p_key_id uuid, p_identifier text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  credential jsonb;
  denied jsonb;
  templates jsonb;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'signing:access');
  if denied is not null then
    return denied;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', template.id,
        'name', template.name,
        'provider', connection.provider,
        'methods', public.api_signing_methods(connection.provider)
      )
      order by template.name, template.id
    ),
    '[]'::jsonb
  )
  into templates
  from public.signing_templates template
  join public.signing_connections connection on connection.id = template.connection_id
  where template.organization_id = (credential ->> 'organizationId')::uuid
    and template.vertical_id = (credential ->> 'verticalId')::uuid
    and template.enabled
    and connection.enabled
    and connection.provider in ('signnow', 'docusign');

  return public.api_result(200, jsonb_build_object('data', templates), null);
end;
$$;

create or replace function public.api_list_signature_requests(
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
declare
  credential jsonb;
  denied jsonb;
  org uuid;
  vertical uuid;
  assignee uuid;
  requests jsonb;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'signing:access');
  if denied is not null then
    return denied;
  end if;

  select account.organization_id, account.vertical_id, account.assignee_id
    into org, vertical, assignee
  from public.accounts account
  where account.id = p_account;

  if not found or not public.api_can_view_account(credential, org, vertical, assignee) then
    return public.api_error(404, 'not-found', 'Not found', 'Account not found.');
  end if;

  select coalesce(
    jsonb_agg(public.api_signature_body(request.id) order by request.created_at desc),
    '[]'::jsonb
  )
  into requests
  from public.signature_requests request
  where request.account_id = p_account
    and request.organization_id = org;

  return public.api_result(200, jsonb_build_object('data', requests), null);
end;
$$;

create or replace function public.api_get_signature_request(
  p_key_id uuid,
  p_identifier text,
  p_request uuid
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
  account_id uuid;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'signing:access');
  if denied is not null then
    return denied;
  end if;

  select request.account_id, account.organization_id, account.vertical_id, account.assignee_id
    into account_id, org, vertical, assignee
  from public.signature_requests request
  join public.accounts account on account.id = request.account_id
  where request.id = p_request;

  if not found or not public.api_can_view_account(credential, org, vertical, assignee) then
    return public.api_error(404, 'not-found', 'Not found', 'Signature request not found.');
  end if;

  return public.api_result(200, public.api_signature_body(p_request), null);
end;
$$;

create or replace function public.api_prepare_signature_release(
  p_key_id uuid,
  p_identifier text,
  p_idempotency_key text,
  p_account uuid,
  p_template uuid,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  idempotency jsonb;
begin
  idempotency := public.api_signature_idempotency(
    p_key_id, p_identifier, p_idempotency_key, p_account, p_template, p_method
  );
  if idempotency ->> 'kind' = 'error' or idempotency ->> 'kind' = 'replay' then
    return idempotency -> 'response';
  end if;
  return public.api_signing_release_target(p_key_id, p_identifier, p_account, p_template, p_method);
end;
$$;

create or replace function public.api_begin_signature_request(
  p_key_id uuid,
  p_identifier text,
  p_idempotency_key text,
  p_account uuid,
  p_template uuid,
  p_method text,
  p_snapshot jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  idempotency jsonb;
  target jsonb;
  target_body jsonb;
  request_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('signature-account'),
    pg_catalog.hashtext(p_account::text)
  );

  idempotency := public.api_signature_idempotency(
    p_key_id, p_identifier, p_idempotency_key, p_account, p_template, p_method
  );
  if idempotency ->> 'kind' = 'error' or idempotency ->> 'kind' = 'replay' then
    return idempotency -> 'response';
  end if;

  target := public.api_signing_release_target(p_key_id, p_identifier, p_account, p_template, p_method);
  if coalesce((target ->> 'status')::integer, 500) <> 200 then
    return target;
  end if;
  target_body := target -> 'body';

  if jsonb_typeof(p_snapshot) <> 'object'
     or jsonb_typeof(p_snapshot -> 'documents') <> 'array'
     or nullif(btrim(p_snapshot ->> 'name'), '') is null then
    return public.api_error(
      422,
      'validation',
      'Validation failed',
      'This template is not configured correctly.'
    );
  end if;

  insert into public.signature_requests (
    organization_id,
    account_id,
    template_id,
    connection_id,
    provider,
    recipient_name,
    recipient_email,
    status,
    delivery_status,
    signing_method,
    archive_status,
    template_snapshot,
    created_by
  )
  select
    account.organization_id,
    account.id,
    (target_body ->> 'templateId')::uuid,
    (target_body ->> 'connectionId')::uuid,
    target_body ->> 'provider',
    target_body ->> 'signerName',
    target_body ->> 'signerEmail',
    'creating',
    'pending',
    p_method,
    'not_ready',
    p_snapshot,
    (public.api_resolve_credential(p_key_id, p_identifier) ->> 'profileId')::uuid
  from public.accounts account
  where account.id = p_account
  returning id into request_id;

  if request_id is null then
    return public.api_error(404, 'not-found', 'Not found', 'Account not found.');
  end if;

  return public.api_result(200, jsonb_build_object('requestId', request_id), null);
exception
  when unique_violation then
    return public.api_error(
      409,
      'signature-creating',
      'Signature in progress',
      'A signature request is already being created for this account.'
    );
end;
$$;

create or replace function public.api_finish_signature_request(
  p_key_id uuid,
  p_identifier text,
  p_idempotency_key text,
  p_account uuid,
  p_template uuid,
  p_method text,
  p_request uuid,
  p_ok boolean,
  p_external_id text,
  p_metadata jsonb,
  p_error text,
  p_signing_url text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  credential jsonb;
  denied jsonb;
  org uuid;
  vertical uuid;
  assignee uuid;
  request_hash text;
  result jsonb;
  updated uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('signature-account'),
    pg_catalog.hashtext(p_account::text)
  );

  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'signing:access');
  if denied is not null then
    return denied;
  end if;

  select account.organization_id, account.vertical_id, account.assignee_id
    into org, vertical, assignee
  from public.accounts account
  where account.id = p_account;

  if not found or not public.api_can_view_account(credential, org, vertical, assignee) then
    return public.api_error(404, 'not-found', 'Not found', 'Account not found.');
  end if;
  if not public.api_can_edit_account(credential, org, vertical, assignee) then
    return public.api_error(403, 'forbidden', 'Forbidden', 'This person cannot release an agreement.');
  end if;

  if p_ok and nullif(btrim(coalesce(p_external_id, '')), '') is null then
    update public.signature_requests
    set
      status = 'failed',
      last_error = 'The signing provider did not return a request id.',
      updated_at = pg_catalog.now()
    where id = p_request
      and account_id = p_account
      and status = 'creating';
    return public.api_error(
      502,
      'signing-failed',
      'Signing failed',
      'The signing provider did not return a request id.'
    );
  end if;

  if p_ok then
    update public.signature_requests
    set
      status = 'pending',
      delivery_status = 'sent',
      external_id = btrim(p_external_id),
      external_metadata = coalesce(p_metadata, '{}'::jsonb),
      signing_url = case
        when p_method = 'portal'
         and p_signing_url like '%/sign/' || p_request::text
        then p_signing_url
        else null
      end,
      last_error = null,
      sent_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
    where id = p_request
      and account_id = p_account
      and template_id = p_template
      and signing_method = p_method
      and status = 'creating'
    returning id into updated;

    if updated is null then
      return public.api_error(
        409,
        'signature-creating',
        'Signature in progress',
        'That signature request is no longer being created.'
      );
    end if;

    update public.signature_requests
    set status = 'superseded', updated_at = pg_catalog.now()
    where account_id = p_account
      and template_id = p_template
      and status = 'pending'
      and id <> p_request;

    result := public.api_result(201, public.api_signature_body(p_request), null);
    request_hash := public.api_signature_hash(p_identifier, p_account, p_template, p_method);
    insert into public.api_idempotency_keys (
      key_id, idempotency_key, request_hash, status_code, response
    ) values (
      p_key_id, p_idempotency_key, request_hash, 201, result
    );
    return result;
  end if;

  update public.signature_requests
  set
    status = 'failed',
    external_id = nullif(btrim(coalesce(p_external_id, '')), ''),
    external_metadata = coalesce(p_metadata, '{}'::jsonb),
    last_error = coalesce(nullif(btrim(coalesce(p_error, '')), ''), 'The signing provider request failed.'),
    updated_at = pg_catalog.now()
  where id = p_request
    and account_id = p_account
    and template_id = p_template
    and status = 'creating'
  returning id into updated;

  if updated is null then
    return public.api_error(
      409,
      'signature-creating',
      'Signature in progress',
      'That signature request is no longer being created.'
    );
  end if;

  return public.api_error(
    502,
    'signing-failed',
    'Signing failed',
    coalesce(nullif(btrim(coalesce(p_error, '')), ''), 'The signing provider request failed.')
  );
end;
$$;

create or replace function public.api_prepare_signature_resend(
  p_key_id uuid,
  p_identifier text,
  p_request uuid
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
  request_row public.signature_requests%rowtype;
  ciphertext text;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'signing:access');
  if denied is not null then
    return denied;
  end if;

  select request.*
    into request_row
  from public.signature_requests request
  where request.id = p_request;

  if not found then
    return public.api_error(404, 'not-found', 'Not found', 'Signature request not found.');
  end if;

  select account.organization_id, account.vertical_id, account.assignee_id
    into org, vertical, assignee
  from public.accounts account
  where account.id = request_row.account_id;

  if not found or not public.api_can_view_account(credential, org, vertical, assignee) then
    return public.api_error(404, 'not-found', 'Not found', 'Signature request not found.');
  end if;
  if not public.api_can_edit_account(credential, org, vertical, assignee) then
    return public.api_error(403, 'forbidden', 'Forbidden', 'This person cannot release an agreement.');
  end if;

  if request_row.signing_method = 'portal' then
    return public.api_error(
      422,
      'portal-request',
      'Portal request',
      'This request uses the portal. Resend is only for an email invite.'
    );
  end if;

  if request_row.status <> 'pending' or request_row.external_id is null or btrim(request_row.external_id) = '' then
    return public.api_error(
      422,
      'not-waiting',
      'Not waiting for a signature',
      'This agreement is not waiting for a signature.'
    );
  end if;

  select connection.credentials_ciphertext
    into ciphertext
  from public.signing_connections connection
  where connection.id = request_row.connection_id
    and connection.organization_id = org
    and connection.enabled
    and connection.provider = request_row.provider
    and connection.provider in ('signnow', 'docusign');

  if not found or ciphertext is null or btrim(ciphertext) = '' then
    return public.api_error(
      422,
      'signing-unavailable',
      'Signing unavailable',
      'The signing connection is not enabled.'
    );
  end if;

  return public.api_result(
    200,
    jsonb_build_object(
      'requestId', request_row.id,
      'connectionId', request_row.connection_id,
      'provider', request_row.provider,
      'externalId', request_row.external_id,
      'recipientEmail', request_row.recipient_email,
      'metadata', coalesce(request_row.external_metadata, '{}'::jsonb),
      'snapshot', coalesce(request_row.template_snapshot, '{}'::jsonb),
      'credentialsCiphertext', ciphertext
    ),
    null
  );
end;
$$;

create or replace function public.api_finish_signature_resend(
  p_key_id uuid,
  p_identifier text,
  p_request uuid,
  p_ok boolean,
  p_error text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  credential jsonb;
  denied jsonb;
  org uuid;
  vertical uuid;
  assignee uuid;
  account_id uuid;
  updated uuid;
  detail text;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'signing:access');
  if denied is not null then
    return denied;
  end if;

  select request.account_id into account_id
  from public.signature_requests request
  where request.id = p_request;

  if not found then
    return public.api_error(404, 'not-found', 'Not found', 'Signature request not found.');
  end if;

  select account.organization_id, account.vertical_id, account.assignee_id
    into org, vertical, assignee
  from public.accounts account
  where account.id = account_id;

  if not found or not public.api_can_view_account(credential, org, vertical, assignee) then
    return public.api_error(404, 'not-found', 'Not found', 'Signature request not found.');
  end if;
  if not public.api_can_edit_account(credential, org, vertical, assignee) then
    return public.api_error(403, 'forbidden', 'Forbidden', 'This person cannot release an agreement.');
  end if;

  detail := coalesce(nullif(btrim(coalesce(p_error, '')), ''), 'The signing provider did not resend the invite.');

  if p_ok then
    update public.signature_requests
    set
      external_metadata = jsonb_set(
        coalesce(external_metadata, '{}'::jsonb),
        '{embeddedInviteId}',
        'null'::jsonb
      ),
      last_error = null,
      updated_at = pg_catalog.now()
    where id = p_request
      and account_id = account_id
      and status = 'pending'
      and signing_method = 'email'
    returning id into updated;

    if updated is null then
      return public.api_error(
        409,
        'not-waiting',
        'Not waiting for a signature',
        'This agreement is not waiting for a signature.'
      );
    end if;

    return public.api_result(200, public.api_signature_body(p_request), null);
  end if;

  update public.signature_requests
  set last_error = detail, updated_at = pg_catalog.now()
  where id = p_request
    and account_id = account_id
    and status = 'pending'
    and signing_method = 'email'
  returning id into updated;

  if updated is null then
    return public.api_error(
      409,
      'not-waiting',
      'Not waiting for a signature',
      'This agreement is not waiting for a signature.'
    );
  end if;

  return public.api_error(502, 'signing-failed', 'Signing failed', detail);
end;
$$;

revoke all on function public.api_signing_methods(text) from public, anon, authenticated, service_role;
revoke all on function public.api_signature_body(uuid) from public, anon, authenticated, service_role;
revoke all on function public.api_signature_hash(text, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.api_signature_idempotency(uuid, text, text, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.api_signing_release_target(uuid, text, uuid, uuid, text) from public, anon, authenticated, service_role;

revoke all on function public.api_list_signing_templates(uuid, text) from public, anon, authenticated;
revoke all on function public.api_list_signature_requests(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.api_get_signature_request(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.api_prepare_signature_release(uuid, text, text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.api_begin_signature_request(uuid, text, text, uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.api_finish_signature_request(uuid, text, text, uuid, uuid, text, uuid, boolean, text, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.api_prepare_signature_resend(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.api_finish_signature_resend(uuid, text, uuid, boolean, text) from public, anon, authenticated;

grant execute on function public.api_list_signing_templates(uuid, text) to service_role;
grant execute on function public.api_list_signature_requests(uuid, text, uuid) to service_role;
grant execute on function public.api_get_signature_request(uuid, text, uuid) to service_role;
grant execute on function public.api_prepare_signature_release(uuid, text, text, uuid, uuid, text) to service_role;
grant execute on function public.api_begin_signature_request(uuid, text, text, uuid, uuid, text, jsonb) to service_role;
grant execute on function public.api_finish_signature_request(uuid, text, text, uuid, uuid, text, uuid, boolean, text, jsonb, text, text) to service_role;
grant execute on function public.api_prepare_signature_resend(uuid, text, uuid) to service_role;
grant execute on function public.api_finish_signature_resend(uuid, text, uuid, boolean, text) to service_role;
