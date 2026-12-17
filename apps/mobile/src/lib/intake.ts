import type { FormField, IntakeDraft } from "../types";

export function asOptions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function asIntake(value: unknown): IntakeDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const draft: IntakeDraft = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "boolean") draft[key] = entry;
    else if (typeof entry === "number") draft[key] = String(entry);
    else if (typeof entry === "string") draft[key] = entry;
    else if (Array.isArray(entry)) {
      draft[key] = entry.filter((item): item is string => typeof item === "string");
    }
  }
  return draft;
}

export function accountDisplayName(intake: IntakeDraft, fallback = "") {
  const text = (key: string) => {
    const value = intake[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const combined = [text("first_name"), text("last_name")].filter(Boolean).join(" ");
  return combined || text("full_name") || fallback;
}

export function promotedColumns(intake: IntakeDraft) {
  const text = (key: string) => {
    const value = intake[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const fullName = [text("first_name"), text("last_name")].filter(Boolean).join(" ");
  return {
    full_name: fullName || text("full_name"),
    phone: text("phone_number") || text("phone"),
    email: text("email"),
    state: text("state") || text("property_state"),
  };
}

export function draftProblems(fields: FormField[], intake: IntakeDraft) {
  const problems: { key: string; message: string }[] = [];
  for (const field of fields) {
    if (!field.draft_required) continue;
    const value = intake[field.key];
    if (field.key === "first_name") {
      const text = typeof value === "string" ? value.trim() : "";
      if (text.length < 2) {
        problems.push({ key: field.key, message: "First name must be at least 2 characters." });
      }
      continue;
    }
    if (Array.isArray(value)) {
      if (value.length === 0) problems.push({ key: field.key, message: `${field.label} is required.` });
      continue;
    }
    if (field.field_type === "boolean" || typeof value === "boolean") {
      if (typeof value !== "boolean") {
        problems.push({ key: field.key, message: `${field.label} is required.` });
      }
      continue;
    }
    if (typeof value !== "string" || !value.trim()) {
      problems.push({ key: field.key, message: `${field.label} is required.` });
    }
  }
  return problems;
}

export function canEditSales(role: string) {
  return role === "super_admin" || role === "admin" || role === "sales";
}
