import { notFound, redirect } from "next/navigation"
import { getDraftPage } from "@/app/actions/accounts"
import { DraftForm } from "@/components/accounts/draft-form"
import { requireProfile } from "@/lib/auth"
import { listAllowedVerticals, readWorkspace } from "@/lib/workspace"

export default async function DraftPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const data = await getDraftPage(id)
  if (!data) notFound()

  const profile = await requireProfile()
  const allowed = await listAllowedVerticals(profile)
  if (!allowed.some((vertical) => vertical.id === data.draft.vertical_id)) notFound()
  const { vertical } = await readWorkspace()
  if (vertical?.id !== data.draft.vertical_id) {
    redirect(
      `/enter/use?vertical=${data.draft.vertical_id}&next=${encodeURIComponent(`/accounts/draft/${id}`)}`,
    )
  }

  return (
    <DraftForm
      canEdit={data.canEdit}
      draft={data.draft}
      sections={data.sections}
      fields={data.fields}
      statuses={data.statuses}
      addresses={data.addresses}
    />
  )
}
