-- Flat field items include the section title. Grouped items stay nested under the section.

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
