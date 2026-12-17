import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import type { Database } from "@/lib/database.types"
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase/env"

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient<Database>(
    supabaseUrl(),
    supabasePublishableKey(),
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value)
          })
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => {
            supabaseResponse.cookies.set(name, value, options)
          })
        },
      },
    },
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const path = request.nextUrl.pathname
  const isCustomerAccount = path === "/account" || path.startsWith("/account/")
  const isPublic =
    path.startsWith("/login") ||
    isCustomerAccount ||
    path.startsWith("/setup") ||
    path.startsWith("/upload") ||
    path.startsWith("/sign/") ||
    path.startsWith("/api/webhooks/") ||
    path.startsWith("/api/signing/docusign/") ||
    path === "/api/v1" ||
    path.startsWith("/api/v1/") ||
    path === "/api/docs" ||
    path.startsWith("/api/docs/") ||
    path === "/view" ||
    path.startsWith("/view/")

  if (path === "/view" || path.startsWith("/view/")) {
    supabaseResponse.headers.set("cache-control", "no-store")
    supabaseResponse.headers.set("referrer-policy", "no-referrer")
  }

  if (!user && !isPublic) {
    const { data: needsSetup } = await supabase.rpc("needs_setup")
    const url = request.nextUrl.clone()
    url.pathname = needsSetup ? "/setup" : "/login"
    const redirectResponse = NextResponse.redirect(url)
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie)
    })
    return redirectResponse
  }

  return supabaseResponse
}
