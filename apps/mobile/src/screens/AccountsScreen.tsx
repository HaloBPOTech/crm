import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { accountDisplayName, asIntake } from "../lib/intake";
import { colors } from "../theme";
import { supabase } from "../supabase";
import type { AccountRow, DraftRow, RootStackParamList, Status } from "../types";
import { useWorkspace } from "../workspace";

type Row =
  | { kind: "draft"; item: DraftRow }
  | { kind: "account"; item: AccountRow };

export function AccountsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { profile, vertical, verticals, setVerticalId, canEdit, signOut } = useWorkspace();
  const [query, setQuery] = useState("");
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    if (!vertical) {
      setAccounts([]);
      setDrafts([]);
      setLoading(false);
      return;
    }
    const [accountResult, draftResult, statusResult] = await Promise.all([
      supabase
        .from("accounts")
        .select("id, full_name, phone, email, state, status_id, assignee_id, vertical_id, updated_at, intake")
        .eq("vertical_id", vertical.id)
        .order("updated_at", { ascending: false }),
      supabase
        .from("account_drafts")
        .select("id, status_id, vertical_id, created_by, updated_at, intake")
        .eq("vertical_id", vertical.id)
        .order("updated_at", { ascending: false }),
      supabase.from("statuses").select("id, label, position").eq("vertical_id", vertical.id).order("position"),
    ]);
    const failure = accountResult.error ?? draftResult.error ?? statusResult.error;
    if (failure) {
      setError(failure.message);
    } else {
      setError(null);
      setAccounts(
        (accountResult.data ?? []).map((row) => ({
          ...(row as Omit<AccountRow, "intake">),
          intake: asIntake(row.intake),
        })),
      );
      setDrafts(
        (draftResult.data ?? []).map((row) => ({
          ...(row as Omit<DraftRow, "intake">),
          intake: asIntake(row.intake),
        })),
      );
      setStatuses((statusResult.data ?? []) as Status[]);
    }
    setLoading(false);
    setRefreshing(false);
  }, [vertical]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const needle = query.trim().toLowerCase();
  const matches = (name: string, phone: string, email: string) =>
    !needle ||
    name.toLowerCase().includes(needle) ||
    phone.toLowerCase().includes(needle) ||
    email.toLowerCase().includes(needle);

  const rows: Row[] = [
    ...drafts
      .filter((item) => {
        const name = accountDisplayName(item.intake, "New draft");
        return matches(name, "", "");
      })
      .map((item) => ({ kind: "draft" as const, item })),
    ...accounts
      .filter((item) => matches(item.full_name, item.phone, item.email))
      .map((item) => ({ kind: "account" as const, item })),
  ];

  async function startDraft() {
    if (!vertical || !canEdit || starting) return;
    setStarting(true);
    const { data, error: insertError } = await supabase
      .from("account_drafts")
      .insert({
        organization_id: profile.organization_id,
        vertical_id: vertical.id,
        status_id: statuses[0]?.id ?? null,
        created_by: profile.id,
        intake: {},
      })
      .select("id")
      .single();
    setStarting(false);
    if (insertError || !data) {
      setError(insertError?.message ?? "Could not start a draft.");
      return;
    }
    navigation.navigate("Record", { kind: "draft", id: data.id });
  }

  return (
    <View style={styles.root}>
      <View style={styles.toolbar}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search name, phone, or email"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          style={styles.search}
        />
        <Pressable onPress={() => void signOut()} hitSlop={8}>
          <Text style={styles.signOut}>Sign out</Text>
        </Pressable>
      </View>
      {verticals.length > 1 ? (
        <View style={styles.verticals}>
          {verticals.map((item) => {
            const on = item.id === vertical?.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => setVerticalId(item.id)}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{item.name}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? (
        <ActivityIndicator style={styles.loader} color={colors.text} />
      ) : !vertical ? (
        <Text style={styles.empty}>You are not on a sales vertical yet.</Text>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(row) => `${row.kind}-${row.item.id}`}
          contentContainerStyle={rows.length === 0 ? styles.emptyList : styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
            />
          }
          ListEmptyComponent={<Text style={styles.empty}>No accounts yet.</Text>}
          renderItem={({ item }) => {
            if (item.kind === "draft") {
              const name = accountDisplayName(item.item.intake, "New draft");
              return (
                <Pressable
                  style={styles.card}
                  onPress={() => navigation.navigate("Record", { kind: "draft", id: item.item.id })}
                >
                  <Text style={styles.kicker}>Draft</Text>
                  <Text style={styles.name}>{name}</Text>
                </Pressable>
              );
            }
            const status = statuses.find((entry) => entry.id === item.item.status_id)?.label;
            return (
              <Pressable
                style={styles.card}
                onPress={() => navigation.navigate("Record", { kind: "account", id: item.item.id })}
              >
                <Text style={styles.name}>{item.item.full_name || "Untitled account"}</Text>
                <Text style={styles.meta}>
                  {[status, item.item.phone, item.item.state].filter(Boolean).join(" · ")}
                </Text>
              </Pressable>
            );
          }}
        />
      )}
      {canEdit && vertical ? (
        <Pressable style={styles.fab} onPress={() => void startDraft()} disabled={starting}>
          <Ionicons name="add" size={28} color={colors.primaryFg} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  search: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.text,
  },
  signOut: {
    color: colors.accent,
    fontWeight: "600",
  },
  verticals: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.card,
  },
  chipOn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "600",
  },
  chipTextOn: {
    color: colors.primaryFg,
  },
  error: {
    color: colors.danger,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  loader: {
    marginTop: 32,
  },
  list: {
    padding: 16,
    gap: 10,
    paddingBottom: 96,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 24,
  },
  empty: {
    textAlign: "center",
    color: colors.muted,
    padding: 24,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 4,
  },
  kicker: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  name: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "600",
  },
  meta: {
    color: colors.muted,
    fontSize: 13,
  },
  fab: {
    position: "absolute",
    right: 20,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
});
