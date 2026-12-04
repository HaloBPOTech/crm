import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../supabase";

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session ?? null);
      setAuthLoading(false);
    });

    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      if (!mounted) return;
      setSession(next);
      setAuthLoading(false);
    });

    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async () => {
    const trimmed = email.trim();
    if (!trimmed.includes("@")) {
      setLoginError("Enter a valid email.");
      return;
    }
    setLoginError(null);
    setLoginLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: trimmed,
        password,
      });
      if (error) setLoginError(error.message);
    } finally {
      setLoginLoading(false);
    }
  }, [email, password]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setEmail("");
    setPassword("");
    setLoginError(null);
  }, []);

  return {
    session,
    authLoading,
    email,
    password,
    loginLoading,
    loginError,
    setEmail,
    setPassword,
    signIn,
    signOut,
  };
}
