import { notFound } from "next/navigation"
import { PublicUpload } from "@/components/upload/public-upload"
import { asMediaKind } from "@/lib/media"
import { createAdminClient } from "@/lib/supabase/admin"

export default async function UploadPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  const admin = createAdminClient()
  if (!admin) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="text-2xl font-semibold">Upload media</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This link is not ready yet. Ask the team to finish storage setup.
        </p>
      </main>
    )
  }

  const { data: session } = await admin
    .from("upload_sessions")
    .select("account_id, expires_at")
    .eq("token", token)
    .maybeSingle()

  if (!session || new Date(session.expires_at).getTime() < Date.now()) {
    notFound()
  }

  const { data: account } = await admin
    .from("accounts")
    .select("full_name, vertical_id")
    .eq("id", session.account_id)
    .maybeSingle()

  if (!account) notFound()

  const [{ data: types }, { data: vertical }] = await Promise.all([
    admin
      .from("document_types")
      .select("id, label, required, min_count, max_count, media_kind, position")
      .eq("vertical_id", account.vertical_id)
      .order("position"),
    admin.from("verticals").select("brand_name").eq("id", account.vertical_id).maybeSingle(),
  ])

  return (
    <PublicUpload
      token={token}
      accountName={account.full_name || "your account"}
      brandName={vertical?.brand_name?.trim() || "yourCRM"}
      requests={(types ?? []).map((type) => ({
        id: type.id,
        label: type.label,
        required: type.required,
        min_count: type.min_count,
        max_count: type.max_count,
        media_kind: asMediaKind(type.media_kind),
        position: type.position,
      }))}
    />
  )
}
