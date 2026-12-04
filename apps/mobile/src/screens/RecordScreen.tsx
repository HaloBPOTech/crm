import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { FieldInput } from "../components/FieldInput";
import { accountDisplayName, asIntake, draftProblems, promotedColumns } from "../lib/intake";
import { colors } from "../theme";
import { supabase } from "../supabase";
import type { FormField, FormSection, IntakeDraft, IntakeValue, RootStackParamList, Status } from "../types";
import { useWorkspace } from "../workspace";

type SaveState = "idle" | "saving" | "saved" | "error";

export function RecordScreen() {
  const route = useRoute<RouteProp<RootStackParamList, "Record">>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { profile, canEdit } = useWorkspace();
  const { kind, id } = route.params;

  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [sections, setSections] = useState<FormSection[]>([]);
  const [fields, setFields] = useState<FormField[]>([]);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [intake, setIntake] = useState<IntakeDraft>({});
  const [statusId, setStatusId] = useState<string | null>(null);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [verticalId, setVerticalId] = useState<string | null>(null);
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const ready = useRef(false);
  const skipSave = useRef(true);
  const intakeRef = useRef(intake);
  const statusRef = useRef(statusId);
  intakeRef.current = intake;
  statusRef.current = statusId;

  useEffect(() => {
    let mounted = true;
    ready.current = false;
    async function load() {
      const table = kind === "account" ? "accounts" : "account_drafts";
      const { data, error } = await supabase.from(table).select("*").eq("id", id).maybeSingle();
      if (!mounted) return;
      if (error || !data) {
        setMissing(true);
        setLoading(false);
        return;
      }
      const record = data as {
        intake: unknown;
        status_id: string | null;
        vertical_id: string;
        organization_id: string;
        assignee_id?: string | null;
        created_by?: string | null;
      };
      let fieldQuery = supabase
        .from("form_fields")
        .select(
          "id, section_id, key, label, field_type, required, multiple, on_draft, draft_required, options, position",
        )
        .eq("vertical_id", record.vertical_id)
        .order("position");
      if (kind === "draft") fieldQuery = fieldQuery.eq("on_draft", true);

      const [sectionResult, fieldResult, statusResult] = await Promise.all([
        supabase
          .from("form_sections")
          .select("id, title, position")
          .eq("vertical_id", record.vertical_id)
          .order("position"),
        fieldQuery,
        supabase
          .from("statuses")
          .select("id, label, position")
          .eq("vertical_id", record.vertical_id)
          .order("position"),
      ]);
      if (!mounted) return;
      const nextFields = ((fieldResult.data ?? []) as FormField[]).map((field) =>
        kind === "draft" ? { ...field, required: field.draft_required } : field,
      );
      const sectionIds = new Set(nextFields.map((field) => field.section_id));
      setSections(((sectionResult.data ?? []) as FormSection[]).filter((section) => sectionIds.has(section.id)));
      setFields(nextFields);
      setStatuses((statusResult.data ?? []) as Status[]);
      setIntake(asIntake(record.intake));
      setStatusId(record.status_id);
      setOrganizationId(record.organization_id);
      setVerticalId(record.vertical_id);
      setAssigneeId(record.assignee_id ?? record.created_by ?? profile.id);
      setLoading(false);
      skipSave.current = true;
      ready.current = true;
    }
    void load();
    return () => {
      mounted = false;
    };
  }, [id, kind, profile.id]);

  useEffect(() => {
    if (!ready.current || !canEdit) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void persist(intake, statusId);
    }, 700);
    return () => clearTimeout(timer);
  }, [intake, statusId, canEdit]);

  useEffect(() => {
    const title = accountDisplayName(intake, kind === "draft" ? "New draft" : "Account");
    const note =
      saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Not saved" : "";
    navigation.setOptions({ title, headerRight: () => (note ? <Text style={styles.saveNote}>{note}</Text> : null) });
  }, [intake, kind, navigation, saveState]);

  async function persist(nextIntake: IntakeDraft, nextStatus: string | null) {
    setSaveState("saving");
    setSaveError(null);
    const promoted = promotedColumns(nextIntake);
    const query =
      kind === "account"
        ? supabase
            .from("accounts")
            .update({ intake: nextIntake, status_id: nextStatus, ...promoted })
            .eq("id", id)
        : supabase.from("account_drafts").update({ intake: nextIntake, status_id: nextStatus }).eq("id", id);
    const { error } = await query;
    if (intakeRef.current !== nextIntake || statusRef.current !== nextStatus) return;
    if (error) {
      setSaveState("error");
      setSaveError(error.message);
      return;
    }
    setSaveState("saved");
  }

  function setValue(key: string, value: IntakeValue) {
    setIntake((current) => ({ ...current, [key]: value }));
  }

  async function confirmDraft() {
    if (kind !== "draft" || !organizationId || !verticalId || confirming) return;
    const problems = draftProblems(fields, intake);
    if (problems.length > 0) {
      setSaveError(problems[0]?.message ?? "Fill in the required fields.");
      return;
    }
    setConfirming(true);
    setSaveError(null);
    const promoted = promotedColumns(intake);
    const owner = assigneeId ?? profile.id;
    const { data, error } = await supabase
      .from("accounts")
      .insert({
        organization_id: organizationId,
        vertical_id: verticalId,
        status_id: statusId,
        assignee_id: owner,
        created_by: owner,
        intake,
        ...promoted,
      })
      .select("id")
      .single();
    if (error || !data) {
      setConfirming(false);
      setSaveError(error?.message ?? "Could not create the account.");
      return;
    }
    await supabase.from("account_drafts").delete().eq("id", id);
    setConfirming(false);
    navigation.replace("Record", { kind: "account", id: data.id });
  }

  function discard() {
    Alert.alert("Discard this draft?", "The answers on this draft will be deleted.", [
      { text: "Keep", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          void supabase
            .from("account_drafts")
            .delete()
            .eq("id", id)
            .then(() => navigation.goBack());
        },
      },
    ]);
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.text} />
      </View>
    );
  }

  if (missing) {
    return (
      <View style={styles.center}>
        <Text style={styles.missing}>{kind === "draft" ? "That draft is gone." : "That account is gone."}</Text>
      </View>
    );
  }

  const promoted = promotedColumns(intake);

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <View style={styles.actions}>
        {promoted.phone ? (
          <Pressable onPress={() => void Linking.openURL(`tel:${promoted.phone}`)} style={styles.link}>
            <Text style={styles.linkText}>Call</Text>
          </Pressable>
        ) : null}
        {promoted.email ? (
          <Pressable onPress={() => void Linking.openURL(`mailto:${promoted.email}`)} style={styles.link}>
            <Text style={styles.linkText}>Email</Text>
          </Pressable>
        ) : null}
      </View>
      {statuses.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.statuses}>
          {statuses.map((status) => {
            const on = status.id === statusId;
            return (
              <Pressable
                key={status.id}
                disabled={!canEdit}
                onPress={() => setStatusId(status.id)}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{status.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      {saveError ? <Text style={styles.error}>{saveError}</Text> : null}
      {sections.map((section) => {
        const sectionFields = fields.filter((field) => field.section_id === section.id);
        if (sectionFields.length === 0) return null;
        return (
          <View key={section.id} style={styles.section}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            {sectionFields.map((field) => (
              <View key={field.id} style={styles.field}>
                <Text style={styles.label}>
                  {field.label}
                  {field.required ? " *" : ""}
                </Text>
                <FieldInput
                  field={field}
                  value={intake[field.key]}
                  editable={canEdit}
                  onChange={(value) => setValue(field.key, value)}
                />
              </View>
            ))}
          </View>
        );
      })}
      {kind === "draft" && canEdit ? (
        <View style={styles.footer}>
          <Pressable onPress={() => void confirmDraft()} disabled={confirming} style={styles.confirm}>
            <Text style={styles.confirmText}>{confirming ? "Creating…" : "Create account"}</Text>
          </Pressable>
          <Pressable onPress={discard} style={styles.discard}>
            <Text style={styles.discardText}>Discard draft</Text>
          </Pressable>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.bg,
    padding: 24,
  },
  missing: {
    color: colors.muted,
    fontSize: 16,
  },
  page: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  actions: {
    flexDirection: "row",
    gap: 8,
  },
  link: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  linkText: {
    color: colors.accent,
    fontWeight: "700",
  },
  statuses: {
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.card,
  },
  chipOn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "600",
  },
  chipTextOn: {
    color: colors.primaryFg,
  },
  error: {
    color: colors.danger,
  },
  section: {
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.text,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.text,
  },
  footer: {
    gap: 10,
  },
  confirm: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  confirmText: {
    color: colors.primaryFg,
    fontWeight: "700",
    fontSize: 16,
  },
  discard: {
    alignItems: "center",
    paddingVertical: 8,
  },
  discardText: {
    color: colors.danger,
    fontWeight: "600",
  },
  saveNote: {
    color: colors.muted,
    fontSize: 13,
    marginRight: 8,
  },
});
