"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { requireProfile } from "@/lib/auth"
import {
  VERTICAL_COOKIE,
  listAllowedVerticals,
  verticalCookieOptions,
} from "@/lib/workspace"

async function chooseVertical(verticalId: string) {
  const profile = await requireProfile()
  const allowed = await listAllowedVerticals(profile)
  if (!allowed.some((vertical) => vertical.id === verticalId)) redirect("/enter")

  const store = await cookies()
  store.set(VERTICAL_COOKIE, verticalId, verticalCookieOptions)
  redirect("/")
}

export async function openVertical(formData: FormData) {
  await chooseVertical(String(formData.get("verticalId") ?? ""))
}

export async function switchVertical(verticalId: string) {
  await chooseVertical(verticalId)
}
