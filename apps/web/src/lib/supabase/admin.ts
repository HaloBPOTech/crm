import { createClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/database.types"
import { supabaseUrl } from "@/lib/supabase/env"

export function createAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return null

  return createClient<Database>(supabaseUrl(), key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
}

export function secretKeyMissingMessage() {
  return "Add SUPABASE_SECRET_KEY to create users and accept uploads from shared links."
}
