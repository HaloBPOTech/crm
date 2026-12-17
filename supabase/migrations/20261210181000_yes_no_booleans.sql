-- Yes/No choice lists become booleans. No is a stored false and still counts as an answer.

create or replace function public.coerce_boolean_json(value jsonb)
returns jsonb
language sql
immutable
as $$
  select case
    when value is null or jsonb_typeof(value) = 'null' then null
    when jsonb_typeof(value) = 'boolean' then value
    when jsonb_typeof(value) = 'number' and value = '1'::jsonb then 'true'::jsonb
    when jsonb_typeof(value) = 'number' and value = '0'::jsonb then 'false'::jsonb
    when jsonb_typeof(value) = 'string'
      and lower(btrim(value #>> '{}')) in ('true', 'yes', 'y', '1') then 'true'::jsonb
    when jsonb_typeof(value) = 'string'
      and lower(btrim(value #>> '{}')) in ('false', 'no', 'n', '0') then 'false'::jsonb
    else null
  end;
$$;

revoke all on function public.coerce_boolean_json(jsonb) from public, anon;
grant execute on function public.coerce_boolean_json(jsonb) to authenticated, service_role;

update public.form_fields
set field_type = 'boolean',
    options = '[]'::jsonb
where field_type = 'select'
  and (
    select coalesce(array_agg(lower(btrim(opt)) order by lower(btrim(opt))), '{}'::text[])
    from jsonb_array_elements_text(
      case when jsonb_typeof(options) = 'array' then options else '[]'::jsonb end
    ) opt
  ) = array['no', 'yes'];

update public.accounts account
set intake = rewritten.intake
from (
  select
    row.id,
    coalesce(
      jsonb_object_agg(
        entry.key,
        case
          when field.key is not null then coalesce(public.coerce_boolean_json(entry.value), entry.value)
          else entry.value
        end
      ),
      '{}'::jsonb
    ) as intake
  from public.accounts row
  cross join lateral jsonb_each(row.intake) entry
  left join public.form_fields field
    on field.vertical_id = row.vertical_id
   and field.key = entry.key
   and field.field_type = 'boolean'
  where row.intake is not null
    and jsonb_typeof(row.intake) = 'object'
  group by row.id
) rewritten
where account.id = rewritten.id
  and account.intake is distinct from rewritten.intake;

update public.account_drafts draft
set intake = rewritten.intake
from (
  select
    row.id,
    coalesce(
      jsonb_object_agg(
        entry.key,
        case
          when field.key is not null then coalesce(public.coerce_boolean_json(entry.value), entry.value)
          else entry.value
        end
      ),
      '{}'::jsonb
    ) as intake
  from public.account_drafts row
  cross join lateral jsonb_each(row.intake) entry
  left join public.form_fields field
    on field.vertical_id = row.vertical_id
   and field.key = entry.key
   and field.field_type = 'boolean'
  where row.intake is not null
    and jsonb_typeof(row.intake) = 'object'
  group by row.id
) rewritten
where draft.id = rewritten.id
  and draft.intake is distinct from rewritten.intake;

create or replace function public.normalize_intake_booleans()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  field record;
  coerced jsonb;
begin
  if new.intake is null or jsonb_typeof(new.intake) <> 'object' then
    return new;
  end if;

  for field in
    select key
    from public.form_fields
    where vertical_id = new.vertical_id
      and field_type = 'boolean'
  loop
    if new.intake ? field.key then
      coerced := public.coerce_boolean_json(new.intake -> field.key);
      if coerced is not null then
        new.intake := jsonb_set(new.intake, array[field.key], coerced, true);
      end if;
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.normalize_intake_booleans() from public, anon, authenticated, service_role;

drop trigger if exists normalize_account_intake_booleans on public.accounts;
create trigger normalize_account_intake_booleans
before insert or update of intake on public.accounts
for each row
execute function public.normalize_intake_booleans();

drop trigger if exists normalize_draft_intake_booleans on public.account_drafts;
create trigger normalize_draft_intake_booleans
before insert or update of intake on public.account_drafts
for each row
execute function public.normalize_intake_booleans();

create or replace function public.api_document_errors(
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
    elsif field.field_type = 'boolean' and public.coerce_boolean_json(entry.value) is null then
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
      if public.coerce_boolean_json(p_intake -> field.key) is null then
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
