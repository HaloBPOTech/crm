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
        created_at: string
      }>
      verticals: Table<{
        id: string
        organization_id: string
        name: string
        slug: string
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
        intake: Json
        created_by: string | null
        created_at: string
        updated_at: string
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
    }
    Enums: {
      user_role: UserRole
      field_type: FieldType
    }
    CompositeTypes: Record<string, never>
  }
}
