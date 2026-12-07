export function signNowInviteUrl(input: {
  pendingInviteLink?: string | null
  invites?: { link?: string | null; status?: string | null }[] | null
}) {
  const direct = input.pendingInviteLink?.trim()
  if (direct) return direct
  const rows = input.invites ?? []
  const pending = rows.find((item) => item.status === "pending" && item.link?.trim())
  const fallback = pending ?? rows.find((item) => item.link?.trim())
  return fallback?.link?.trim() || null
}
