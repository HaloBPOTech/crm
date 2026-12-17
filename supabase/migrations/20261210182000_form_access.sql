-- Form access opens one account's form without a staff session.
-- The key must include form:access, and the identifier must be allowed for that key.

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
      'form:access'
    ]::text[]
  );

create function public.api_form_access(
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
  account_name text;
  sections jsonb;
  intake jsonb;
  addresses jsonb;
begin
  credential := public.api_resolve_credential(p_key_id, p_identifier);
  if credential ->> 'ok' is distinct from 'true' then
    return credential;
  end if;

  denied := public.api_require_scope(credential, 'form:access');
  if denied is not null then
    return denied;
  end if;

  select account.organization_id, account.vertical_id, account.assignee_id, account.full_name, account.intake
    into org, vertical, assignee, account_name, intake
  from public.accounts account
  where account.id = p_account;

  if not found or not public.api_can_view_account(credential, org, vertical, assignee) then
    return public.api_error(404, 'not-found', 'Not found', 'Account not found.');
  end if;

  select coalesce(
    jsonb_agg(section.row order by section.position, section.title),
    '[]'::jsonb
  )
  into sections
  from (
    select
      form_section.position,
      form_section.title,
      jsonb_build_object(
        'id', form_section.id,
        'title', form_section.title,
        'position', form_section.position,
        'fields', coalesce((
          select jsonb_agg(field.row order by field.position, field.key)
          from (
            select
              form_field.position,
              form_field.key,
              jsonb_build_object(
                'id', form_field.id,
                'key', form_field.key,
                'label', form_field.label,
                'fieldType', form_field.field_type,
                'required', form_field.required,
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
              and form_field.vertical_id = vertical
              and form_field.organization_id = org
          ) field
        ), '[]'::jsonb)
      ) as row
    from public.form_sections form_section
    where form_section.vertical_id = vertical
      and form_section.organization_id = org
  ) section;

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
  into addresses
  from public.account_addresses addr
  where addr.account_id = p_account;

  return public.api_result(
    200,
    jsonb_build_object(
      'fullName', coalesce(account_name, ''),
      'sections', sections,
      'fields', coalesce(intake, '{}'::jsonb),
      'addresses', addresses
    ),
    null
  );
end;
$$;

revoke all on function public.api_form_access(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.api_form_access(uuid, text, uuid) to service_role;
