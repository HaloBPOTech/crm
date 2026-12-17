-- Membership follows the person being viewed, including while a super admin is logged in as them.

create or replace function public.is_on_vertical(p_vertical uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.vertical_members
    where vertical_id = p_vertical
      and profile_id = public.effective_uid()
  );
$$;

revoke all on function public.is_on_vertical(uuid) from public, anon;
grant execute on function public.is_on_vertical(uuid) to authenticated;
