export type UserRole = "super_admin" | "admin" | "sales" | "accounting";

export type FieldType =
  | "text"
  | "phone"
  | "email"
  | "number"
  | "date"
  | "textarea"
  | "select"
  | "boolean";

export type IntakeValue = string | boolean | string[];
export type IntakeDraft = Record<string, IntakeValue>;

export type Profile = {
  id: string;
  full_name: string;
  role: UserRole;
  organization_id: string;
};

export type Vertical = {
  id: string;
  name: string;
  position: number;
};

export type Status = {
  id: string;
  label: string;
  position: number;
};

export type FormSection = {
  id: string;
  title: string;
  position: number;
};

export type FormField = {
  id: string;
  section_id: string;
  key: string;
  label: string;
  field_type: FieldType;
  required: boolean;
  multiple: boolean;
  on_draft: boolean;
  draft_required: boolean;
  options: unknown;
  position: number;
};

export type AccountRow = {
  id: string;
  full_name: string;
  phone: string;
  email: string;
  state: string;
  status_id: string | null;
  assignee_id: string | null;
  vertical_id: string;
  updated_at: string;
  intake: IntakeDraft;
};

export type DraftRow = {
  id: string;
  status_id: string | null;
  vertical_id: string;
  created_by: string | null;
  updated_at: string;
  intake: IntakeDraft;
};

export type RootStackParamList = {
  Accounts: undefined;
  Record: { kind: "account" | "draft"; id: string };
};
