export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type UserRole = "super_admin" | "admin" | "sales" | "accounting"

export type FieldType =
  | "text"
  | "phone"
  | "email"
  | "number"
  | "date"
  | "textarea"
  | "select"
  | "boolean"
  | "address"

type Table<T extends Record<string, unknown>> = {
  Row: T
  Insert: { [K in keyof T]?: T[K] }
  Update: { [K in keyof T]?: T[K] }
  Relationships: []
}

export type Database = {
  public: {
    Tables: {
      organizations: Table<{
        id: string
        name: string
        slug: string
        team_model: string
        created_at: string
      }>
      sales_tiers: Table<{
        id: string
        organization_id: string
        name: string
        rank: number
        color_id: string | null
      }>
      vertical_colors: Table<{
        id: string
        organization_id: string
        vertical_id: string
        name: string
        color: string
        position: number
        created_at: string
      }>
      vertical_lists: Table<{
        id: string
        organization_id: string
        vertical_id: string
        name: string
        position: number
        created_at: string
      }>
      vertical_list_values: Table<{
        id: string
        organization_id: string
        vertical_id: string
        list_id: string
        value: string
        position: number
        created_at: string
      }>
      profiles: Table<{
        id: string
        organization_id: string
        email: string
        full_name: string
        role: UserRole
        sales_tier_id: string | null
        reports_to: string | null
        team_lead: boolean
        created_at: string
      }>
      verticals: Table<{
        id: string
        organization_id: string
        name: string
        slug: string
        brand_name: string | null
        relationship_label: string
        settings: Json
        position: number
        created_at: string
      }>
      vertical_members: Table<{
        vertical_id: string
        profile_id: string
      }>
      statuses: Table<{
        id: string
        organization_id: string
        vertical_id: string
        label: string
        position: number
        is_closed: boolean
      }>
      form_sections: Table<{
        id: string
        organization_id: string
        vertical_id: string
        title: string
        position: number
      }>
      form_fields: Table<{
        id: string
        organization_id: string
        vertical_id: string
        section_id: string
        key: string
        label: string
        field_type: FieldType
        required: boolean
        multiple: boolean
        on_draft: boolean
        draft_required: boolean
        options: Json
        position: number
      }>
      document_types: Table<{
        id: string
        organization_id: string
        vertical_id: string
        label: string
        position: number
        required: boolean
        min_count: number
        max_count: number | null
        media_kind: string
      }>
      account_drafts: Table<{
        id: string
        organization_id: string
        vertical_id: string
        status_id: string | null
        intake: Json
        created_by: string | null
        created_at: string
        updated_at: string
      }>
      accounts: Table<{
        id: string
        organization_id: string
        vertical_id: string
        status_id: string | null
        assignee_id: string | null
        full_name: string
        phone: string
        email: string
        state: string
        sign_in_email: string | null
        intake: Json
        routing: Json
        route_id: string | null
        signing_template_id: string | null
        created_by: string | null
        created_at: string
        updated_at: string
      }>
      routes: Table<{
        id: string
        organization_id: string
        vertical_id: string
        name: string
        priority: number
        match_mode: string
        enabled: boolean
        created_at: string
      }>
      route_rules: Table<{
        id: string
        organization_id: string
        route_id: string
        key: string
        value: Json
        position: number
      }>
      route_templates: Table<{
        route_id: string
        template_id: string
        organization_id: string
        priority: number
        match_mode: string
      }>
      route_template_rules: Table<{
        id: string
        organization_id: string
        route_id: string
        template_id: string
        key: string
        value: Json
        position: number
      }>
      account_addresses: Table<{
        id: string
        organization_id: string
        account_id: string | null
        draft_id: string | null
        field_key: string
        address_line_1: string
        address_line_2: string
        city: string
        state: string
        postal_code: string
        country_code: string
        latitude: number | null
        longitude: number | null
        geocoding_provider: string | null
        geocoding_precision: string | null
        geocoding_status: string
        geocoded_at: string | null
        address_generation: number
        created_at: string
        updated_at: string
      }>
      account_relationships: Table<{
        id: string
        organization_id: string
        vertical_id: string
        label: string
        role: string
        position: number
        created_at: string
      }>
      account_groups: Table<{
        id: string
        organization_id: string
        vertical_id: string
        created_at: string
      }>
      profile_identifiers: Table<{
        id: string
        organization_id: string
        vertical_id: string
        profile_id: string
        value: string
        kind: string
        created_at: string
      }>
      api_keys: Table<{
        id: string
        organization_id: string
        vertical_id: string
        name: string
        key_prefix: string
        key_hash: string
        master: boolean
        actor_mode: string
        scopes: string[]
        created_by: string | null
        created_at: string
      }>
      api_idempotency_keys: Table<{
        key_id: string
        idempotency_key: string
        request_hash: string
        status_code: number
        response: Json
        created_at: string
      }>
      api_key_profiles: Table<{
        key_id: string
        profile_id: string
      }>
      account_group_members: Table<{
        id: string
        organization_id: string
        group_id: string
        account_id: string
        role: string
        relationship_id: string | null
        created_at: string
      }>
      files: Table<{
        id: string
        organization_id: string
        account_id: string
        document_type_id: string | null
        storage_path: string
        file_name: string
        mime_type: string | null
        size_bytes: number | null
        uploaded_by: string | null
        purpose: string
        signature_request_id: string | null
        external_document_id: string | null
        created_at: string
      }>
      file_assignments: Table<{
        file_id: string
        document_type_id: string
        created_at: string
      }>
      tool_belt_items: Table<{
        id: string
        organization_id: string
        role: UserRole
        tool_key: string
        position: number
        created_at: string
      }>
      signing_connections: Table<{
        id: string
        organization_id: string
        provider: string
        name: string
        credentials_ciphertext: string
        enabled: boolean
        created_at: string
        updated_at: string
      }>
      law_firms: Table<{
        id: string
        organization_id: string
        vertical_id: string
        name: string
        position: number
        created_at: string
      }>
      external_sync_profiles: Table<{
        id: string
        organization_id: string
        vertical_id: string
        name: string
        enabled: boolean
        method: string
        url_template: string
        content_type: string
        timeout_ms: number
        headers: Json
        query: Json
        body_template: string
        auth_type: string
        auth_key_name: string
        auth_username: string
        credentials_ciphertext: string | null
        extractors: Json
        mappings: Json
        position: number
        created_at: string
      }>
      external_sync_links: Table<{
        profile_id: string
        account_id: string
        organization_id: string
        external_id: string
        updated_at: string
      }>
      signing_fields: Table<{
        id: string
        organization_id: string
        vertical_id: string
        name: string
        position: number
        created_at: string
      }>
      signing_templates: Table<{
        id: string
        organization_id: string
        vertical_id: string
        connection_id: string
        law_firm_id: string | null
        external_template_id: string
        name: string
        documents: Json
        enabled: boolean
        created_at: string
        updated_at: string
      }>
      signature_requests: Table<{
        id: string
        organization_id: string
        account_id: string
        template_id: string | null
        connection_id: string
        provider: string
        external_id: string | null
        external_metadata: Json
        signing_url: string | null
        recipient_name: string
        recipient_email: string
        status: string
        delivery_status: string
        signing_method: string
        archive_status: string
        template_snapshot: Json
        supersedes_request_id: string | null
        created_by: string | null
        created_at: string
        updated_at: string
        sent_at: string | null
        signed_at: string | null
        archived_at: string | null
        flushed_at: string | null
        flush_note: string | null
        last_checked_at: string | null
        last_error: string | null
      }>
      payment_connections: Table<{
        id: string
        organization_id: string
        name: string
        credentials_ciphertext: string
        enabled: boolean
        client_methods: string
        created_at: string
        updated_at: string
      }>
      account_charges: Table<{
        id: string
        organization_id: string
        account_id: string
        label: string
        amount_cents: number
        currency: string
        status: string
        due_on: string
        stripe_session_id: string | null
        paid_via: string | null
        paid_method: string | null
        paid_note: string | null
        released_at: string | null
        paid_at: string | null
        created_by: string | null
        created_at: string
        updated_at: string
      }>
      upload_sessions: Table<{
        id: string
        organization_id: string
        account_id: string
        token: string
        recipient_email: string | null
        expires_at: string
        created_by: string | null
        created_at: string
      }>
    }
    Views: Record<string, never>
    Functions: {
      needs_setup: {
        Args: Record<string, never>
        Returns: boolean
      }
      claim_super_admin: {
        Args: { p_full_name: string }
        Returns: undefined
      }
      effective_uid: {
        Args: Record<string, never>
        Returns: string
      }
      start_impersonation: {
        Args: { p_target: string }
        Returns: undefined
      }
      stop_impersonation: {
        Args: Record<string, never>
        Returns: undefined
      }
      current_impersonation: {
        Args: Record<string, never>
        Returns: Json
      }
      reorder_sales_tiers: {
        Args: { ordered_ids: string[] }
        Returns: undefined
      }
      set_team_model: {
        Args: { p_model: string }
        Returns: undefined
      }
      open_account_group: {
        Args: { p_account: string }
        Returns: string
      }
      add_group_account: {
        Args: { p_source: string; p_relationship: string; p_name: string }
        Returns: string
      }
      org_chart_slice: {
        Args: { p_vertical: string }
        Returns: {
          id: string
          full_name: string
          email: string
          sales_tier_id: string | null
          reports_to: string | null
        }[]
      }
      api_list_fields: {
        Args: { p_key_id: string; p_identifier: string; p_shape: string }
        Returns: Json
      }
      api_list_statuses: {
        Args: { p_key_id: string; p_identifier: string }
        Returns: Json
      }
      api_list_assignees: {
        Args: { p_key_id: string; p_identifier: string }
        Returns: Json
      }
      api_list_accounts: {
        Args: {
          p_key_id: string
          p_identifier: string
          p_limit: number
          p_cursor: string | null
          p_status_id: string | null
          p_assignee_id: string | null
        }
        Returns: Json
      }
      api_get_account: {
        Args: { p_key_id: string; p_identifier: string; p_account_id: string }
        Returns: Json
      }
      api_form_access: {
        Args: { p_key_id: string; p_identifier: string; p_account: string }
        Returns: Json
      }
      api_form_save: {
        Args: {
          p_key_id: string
          p_identifier: string
          p_account: string
          p_fields: Json
          p_addresses: Json
        }
        Returns: Json
      }
      api_form_sync_context: {
        Args: { p_key_id: string; p_identifier: string; p_account: string }
        Returns: Json
      }
      api_create_account: {
        Args: {
          p_key_id: string
          p_identifier: string
          p_idempotency_key: string
          p_body: Json
        }
        Returns: Json
      }
      api_update_account: {
        Args: {
          p_key_id: string
          p_identifier: string
          p_account_id: string
          p_if_match: string | null
          p_body: Json
        }
        Returns: Json
      }
      api_list_signing_templates: {
        Args: { p_key_id: string; p_identifier: string }
        Returns: Json
      }
      api_list_signature_requests: {
        Args: { p_key_id: string; p_identifier: string; p_account: string }
        Returns: Json
      }
      api_get_signature_request: {
        Args: { p_key_id: string; p_identifier: string; p_request: string }
        Returns: Json
      }
      api_prepare_signature_release: {
        Args: {
          p_key_id: string
          p_identifier: string
          p_idempotency_key: string
          p_account: string
          p_template: string
          p_method: string
        }
        Returns: Json
      }
      api_begin_signature_request: {
        Args: {
          p_key_id: string
          p_identifier: string
          p_idempotency_key: string
          p_account: string
          p_template: string
          p_method: string
          p_snapshot: Json
        }
        Returns: Json
      }
      api_finish_signature_request: {
        Args: {
          p_key_id: string
          p_identifier: string
          p_idempotency_key: string
          p_account: string
          p_template: string
          p_method: string
          p_request: string
          p_ok: boolean
          p_external_id: string | null
          p_metadata: Json
          p_error: string | null
          p_signing_url: string | null
        }
        Returns: Json
      }
      api_prepare_signature_resend: {
        Args: { p_key_id: string; p_identifier: string; p_request: string }
        Returns: Json
      }
      api_finish_signature_resend: {
        Args: {
          p_key_id: string
          p_identifier: string
          p_request: string
          p_ok: boolean
          p_error: string | null
        }
        Returns: Json
      }
    }
    Enums: {
      user_role: UserRole
      field_type: FieldType
    }
    CompositeTypes: Record<string, never>
  }
}
