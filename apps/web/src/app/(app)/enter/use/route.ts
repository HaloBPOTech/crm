import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { requireProfile } from "@/lib/auth"
import {
  VERTICAL_COOKIE,
  listAllowedVerticals,
  safeNext,
  verticalCookieOptions,
} from "@/lib/workspace"

export async function GET(request: Request) {
  const profile = await requireProfile()
  const url = new URL(request.url)
  const next = safeNext(url.searchParams.get("next"))
  const requested = url.searchParams.get("vertical")
  const allowed = await listAllowedVerticals(profile)
  const target =
    allowed.find((vertical) => vertical.id === requested) ??
    (profile.role === "sales" && allowed.length === 1 ? allowed[0] : null)

  if (!target) redirect("/enter")

  const store = await cookies()
  store.set(VERTICAL_COOKIE, target.id, verticalCookieOptions)
  redirect(next)
}
