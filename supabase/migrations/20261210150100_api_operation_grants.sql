-- Supabase grants execute on new functions to service_role by default.
-- Only the four account operations stay callable. Helpers do not.

revoke all on function public.api_result(integer, jsonb, text) from service_role;
revoke all on function public.api_error(integer, text, text, text, jsonb) from service_role;
revoke all on function public.api_intake_text(jsonb, text) from service_role;
revoke all on function public.api_merge_patch(jsonb, jsonb) from service_role;
revoke all on function public.api_resolve_credential(uuid, text) from service_role;
revoke all on function public.api_require_scope(jsonb, text) from service_role;
revoke all on function public.api_assignee_allowed(jsonb, uuid) from service_role;
revoke all on function public.api_can_view_account(jsonb, uuid, uuid, uuid) from service_role;
revoke all on function public.api_can_edit_account(jsonb, uuid, uuid, uuid) from service_role;
revoke all on function public.api_document_errors(uuid, jsonb, jsonb, jsonb, jsonb) from service_role;
revoke all on function public.api_account_etag(uuid) from service_role;
revoke all on function public.api_account_body(uuid) from service_role;
revoke all on function public.api_write_addresses(uuid, uuid, jsonb) from service_role;
revoke all on function public.api_check_status(jsonb, uuid) from service_role;
revoke all on function public.api_check_assignee(jsonb, uuid) from service_role;
revoke all on function public.api_finish(uuid) from service_role;
revoke all on function public.api_address_value(jsonb, jsonb) from service_role;
revoke all on function public.api_collect_addresses(jsonb, jsonb) from service_role;
revoke all on function public.api_promoted(jsonb) from service_role;
revoke all on function public.api_take_uuid(jsonb, text) from service_role;
