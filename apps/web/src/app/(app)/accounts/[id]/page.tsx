import { notFound, redirect } from "next/navigation"
import { getAccountPage } from "@/app/actions/accounts"
import { AccountWorkspace } from "@/components/accounts/account-workspace"
import { requireProfile } from "@/lib/auth"
import { listAllowedVerticals, readWorkspace } from "@/lib/workspace"

export default async function AccountPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const data = await getAccountPage(id)
  if (!data) notFound()

  const profile = await requireProfile()
  const allowed = await listAllowedVerticals(profile)
  if (!allowed.some((vertical) => vertical.id === data.account.vertical_id)) notFound()
  const { vertical } = await readWorkspace()
  if (vertical?.id !== data.account.vertical_id) {
    redirect(
      `/enter/use?vertical=${data.account.vertical_id}&next=${encodeURIComponent(`/accounts/${id}`)}`,
    )
  }

  return (
    <AccountWorkspace
      canEdit={data.canEdit}
      account={data.account}
      sections={data.sections}
      fields={data.fields}
      statuses={data.statuses}
      people={data.people}
      documentTypes={data.documentTypes}
      files={data.files}
      assignments={data.assignments}
      uploadLink={data.uploadLink}
      signingTemplates={data.signingTemplates}
      signatureRequests={data.signatureRequests}
      route={data.route}
      charges={data.charges}
      paymentMethods={data.paymentMethods}
      addresses={data.addresses}
      accountGroup={data.accountGroup}
      syncProfiles={data.syncProfiles}
    />
  )
}
