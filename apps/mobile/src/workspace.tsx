import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { canEditSales } from "./lib/intake";
import { colors } from "./theme";
import { supabase } from "./supabase";
import type { Profile, UserRole, Vertical } from "./types";

const VERTICAL_KEY = "cmr_vertical";

type WorkspaceValue = {
  profile: Profile;
  verticals: Vertical[];
  vertical: Vertical | null;
  setVerticalId: (id: string) => void;
  canEdit: boolean;
  signOut: () => Promise<void>;
};

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("Workspace is missing.");
  return value;
}

type Props = {
  userId: string;
  signOut: () => Promise<void>;
  children: ReactNode;
};

export function WorkspaceProvider({ userId, signOut, children }: Props) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [verticals, setVerticals] = useState<Vertical[]>([]);
  const [verticalId, setVerticalIdState] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    async function load() {
      const { data, error: profileError } = await supabase
        .from("profiles")
        .select("id, full_name, role, organization_id")
        .eq("id", userId)
        .maybeSingle();

      if (!mounted) return;
      if (profileError || !data) {
        setError(profileError?.message ?? "This account is not set up in the CRM.");
        setLoading(false);
        return;
      }

      const nextProfile: Profile = {
        id: data.id,
        full_name: data.full_name,
        role: data.role as UserRole,
        organization_id: data.organization_id,
      };

      let nextVerticals: Vertical[] = [];
      if (nextProfile.role === "sales") {
        const { data: memberships, error: memberError } = await supabase
          .from("vertical_members")
          .select("vertical_id")
          .eq("profile_id", userId);
        if (memberError) {
          setError(memberError.message);
          setLoading(false);
          return;
        }
        const ids = (memberships ?? []).map((row) => row.vertical_id as string);
        if (ids.length > 0) {
          const { data: rows, error: verticalError } = await supabase
            .from("verticals")
            .select("id, name, position")
            .in("id", ids)
            .order("position");
          if (verticalError) {
            setError(verticalError.message);
            setLoading(false);
            return;
          }
          nextVerticals = (rows ?? []) as Vertical[];
        }
      } else {
        const { data: rows, error: verticalError } = await supabase
          .from("verticals")
          .select("id, name, position")
          .order("position");
        if (verticalError) {
          setError(verticalError.message);
          setLoading(false);
          return;
        }
        nextVerticals = (rows ?? []) as Vertical[];
      }

      const stored = await AsyncStorage.getItem(VERTICAL_KEY);
      const chosen =
        nextVerticals.find((item) => item.id === stored)?.id ?? nextVerticals[0]?.id ?? null;

      if (!mounted) return;
      setProfile(nextProfile);
      setVerticals(nextVerticals);
      setVerticalIdState(chosen);
      setLoading(false);
    }

    void load();
    return () => {
      mounted = false;
    };
  }, [userId]);

  const value = useMemo<WorkspaceValue | null>(() => {
    if (!profile) return null;
    return {
      profile,
      verticals,
      vertical: verticals.find((item) => item.id === verticalId) ?? null,
      setVerticalId: (id: string) => {
        setVerticalIdState(id);
        void AsyncStorage.setItem(VERTICAL_KEY, id);
      },
      canEdit: canEditSales(profile.role),
      signOut,
    };
  }, [profile, signOut, verticalId, verticals]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.text} />
      </View>
    );
  }

  if (error || !value) {
    return (
      <View style={styles.center}>
        <Text style={styles.message}>{error ?? "This account is not set up in the CRM."}</Text>
        <Pressable onPress={() => void signOut()} style={styles.button}>
          <Text style={styles.buttonText}>Sign out</Text>
        </Pressable>
      </View>
    );
  }

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: colors.bg,
    justifyContent: "center",
    padding: 24,
    gap: 16,
  },
  message: {
    color: colors.text,
    fontSize: 16,
  },
  button: {
    alignSelf: "flex-start",
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  buttonText: {
    color: colors.primaryFg,
    fontWeight: "700",
  },
});
