-- Catalog reads for the public API. Same credential and scope checks as the account operations.

create or replace function public.api_list_fields(p_key_id uuid, p_identifier text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  credential jsonb;
  denied jsonb;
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

  select coalesce(
    jsonb_agg(built.row order by built.section_position, built.position, built.key),
    '[]'::jsonb
  )
  into data
  from (
    select
      section.position as section_position,
      field.position,
      field.key,
      jsonb_build_object(
        'key', field.key,
        'label', field.label,
        'fieldType', field.field_type,
        'required', field.required,
        'multiple', field.multiple,
        'options', coalesce(
          (
            select jsonb_agg(option.value order by option.ordinality)
            from jsonb_array_elements(
              case
                when jsonb_typeof(field.options) = 'array' then field.options
                else '[]'::jsonb
              end
            ) with ordinality as option(value, ordinality)
            where jsonb_typeof(option.value) = 'string'
          ),
          '[]'::jsonb
        ),
        'position', field.position
      ) as row
    from public.form_fields field
    join public.form_sections section on section.id = field.section_id
    where field.vertical_id = (credential ->> 'verticalId')::uuid
      and field.organization_id = (credential ->> 'organizationId')::uuid
  ) built;

  return public.api_result(
    200,
    jsonb_build_object('revision', pg_catalog.md5(data::text), 'data', data),
    null
  );
end;
$$;

create or replace function public.api_list_statuses(p_key_id uuid, p_identifier text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  credential jsonb;
  denied jsonb;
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

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', status.id,
        'label', status.label,
        'position', status.position,
        'isClosed', status.is_closed
      )
      order by status.position, status.id
    ),
    '[]'::jsonb
  )
  into data
  from public.statuses status
  where status.vertical_id = (credential ->> 'verticalId')::uuid
    and status.organization_id = (credential ->> 'organizationId')::uuid;

  return public.api_result(200, jsonb_build_object('data', data), null);
end;
$$;

create or replace function public.api_list_assignees(p_key_id uuid, p_identifier text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  credential jsonb;
  denied jsonb;
  data jsonb;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;
  denied := public.api_require_scope(credential, 'accounts:read');
  if denied is not null then
    return denied;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', profile.id, 'fullName', profile.full_name)
      order by profile.full_name, profile.id
    ),
    '[]'::jsonb
  )
  into data
  from public.profiles profile
  where profile.organization_id = (credential ->> 'organizationId')::uuid
    and public.api_assignee_allowed(credential, profile.id);

  return public.api_result(200, jsonb_build_object('data', data), null);
end;
$$;

revoke all on function public.api_list_fields(uuid, text) from public, anon, authenticated;
revoke all on function public.api_list_statuses(uuid, text) from public, anon, authenticated;
revoke all on function public.api_list_assignees(uuid, text) from public, anon, authenticated;

grant execute on function public.api_list_fields(uuid, text) to service_role;
grant execute on function public.api_list_statuses(uuid, text) to service_role;
grant execute on function public.api_list_assignees(uuid, text) to service_role;
