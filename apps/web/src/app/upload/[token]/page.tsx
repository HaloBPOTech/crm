import { notFound } from "next/navigation"
import { PublicUpload } from "@/components/upload/public-upload"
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
        <h1 className="text-2xl font-semibold">Upload documents</h1>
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

  const [{ data: types }, { data: files }] = await Promise.all([
    admin
      .from("document_types")
      .select("id, label, required")
      .eq("vertical_id", account.vertical_id)
      .order("position"),
    admin
      .from("files")
      .select("id, file_name, document_type_id, created_at")
      .eq("account_id", session.account_id)
      .order("created_at", { ascending: false }),
  ])

  return (
    <PublicUpload
      token={token}
      accountName={account.full_name || "your account"}
      documentTypes={types ?? []}
      files={files ?? []}
    />
  )
}
