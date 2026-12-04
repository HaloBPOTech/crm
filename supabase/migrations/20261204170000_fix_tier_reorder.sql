-- Temporary ranks must stay positive because sales_tiers.rank checks rank > 0.

create or replace function public.reorder_sales_tiers(ordered_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.my_org();
  i integer;
begin
  if not public.is_manager() then
    raise exception 'Not allowed';
  end if;

  if coalesce(array_length(ordered_ids, 1), 0) = 0 then
    raise exception 'Keep at least one tier';
  end if;

  if (
    select count(*)
    from public.sales_tiers
    where organization_id = org
  ) <> array_length(ordered_ids, 1) then
    raise exception 'Include every tier';
  end if;

  if (
    select count(distinct id)
    from public.sales_tiers
    where organization_id = org
      and id = any (ordered_ids)
  ) <> array_length(ordered_ids, 1) then
    raise exception 'Unknown tier';
  end if;

  update public.sales_tiers
  set rank = rank + 1000
  where organization_id = org;

  for i in 1..array_length(ordered_ids, 1) loop
    update public.sales_tiers
    set rank = i
    where id = ordered_ids[i]
      and organization_id = org;
  end loop;
end;
$$;
