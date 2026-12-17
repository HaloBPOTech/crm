import { cache } from "react"
import { cookies } from "next/headers"
import { appUrl, asIntake } from "@/lib/crm"
import { asMediaKind, effectiveMin, type MediaKind } from "@/lib/media"
import { formatIntakeValue } from "@/lib/signing/mapping"
import { organizationPaymentMethods } from "@/lib/payments/stripe"
import { asChargeStatus, asPaidMethod, type ClientPaymentMethods, type PaidMethod } from "@/lib/payments/money"
import { refreshProcessingCharges } from "@/lib/payments/settle"
import { credentialsKey } from "@/lib/signing/credentials"
import { asSigningMethod, type SigningMethod } from "@/lib/signing/method"
import { createAdminClient } from "@/lib/supabase/admin"
import { openAccountPortal, sealAccountPortal } from "@/lib/account-portal-token"

export const ACCOUNT_PORTAL_COOKIE = "account_portal"

export type CustomerAccount = {
  brandName: string
  fullName: string
  email: string
  agreements: {
    id: string
    name: string
    status: string
    kind: "signed" | "waiting" | "failed"
    href: string | null
    hrefLabel: string | null
    embed: boolean
    signingMethod: SigningMethod
  }[]
  documents: {
    id: string
    label: string
    needed: boolean
    canUpload: boolean
    mediaKind: MediaKind
    files: { id: string; name: string; href: string | null; mime: string | null }[]
  }[]
  otherFiles: { id: string; name: string; href: string | null; mime: string | null }[]
  uploadUrl: string | null
  answers: { id: string; title: string; fields: { id: string; label: string; value: string }[] }[]
  charges: {
    id: string
    label: string
    amountCents: number
    status: "due" | "processing" | "paid"
    dueOn: string
    paidMethod: PaidMethod | null
  }[]
  paymentMethods: ClientPaymentMethods
}

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/account",
  maxAge: 60 * 60 * 12,
}

export async function readAccountPortalId() {
  const key = credentialsKey()
  if (!key) return null
  const jar = await cookies()
  const token = jar.get(ACCOUNT_PORTAL_COOKIE)?.value
  if (!token) return null
  return openAccountPortal(token, key)
}

export async function writeAccountPortal(accountId: string) {
  const key = credentialsKey()
  if (!key) return false
  const jar = await cookies()
  jar.set(ACCOUNT_PORTAL_COOKIE, sealAccountPortal(accountId, key), cookieOptions)
  return true
}

export async function clearAccountPortal() {
  const jar = await cookies()
  jar.set(ACCOUNT_PORTAL_COOKIE, "", { ...cookieOptions, maxAge: 0 })
}

export function waitingAgreements(account: CustomerAccount) {
  return account.agreements.filter((agreement) => agreement.kind === "waiting")
}

export function neededDocuments(account: CustomerAccount) {
  return account.documents.filter((document) => document.needed)
}

export const loadCustomerAccount = cache(async function loadCustomerAccount(): Promise<CustomerAccount | null> {
  const accountId = await readAccountPortalId()
  if (!accountId) return null
  const admin = createAdminClient()
  if (!admin) return null

  const { data: account } = await admin
    .from("accounts")
    .select("id, full_name, sign_in_email, intake, vertical_id, organization_id")
    .eq("id", accountId)
    .not("sign_in_email", "is", null)
    .maybeSingle()
  if (!account?.sign_in_email) return null

  await refreshProcessingCharges(account.id)

  const [sections, fields, documentTypes, files, requests, links, vertical, charges] = await Promise.all([
    admin.from("form_sections").select("id, title, position").eq("vertical_id", account.vertical_id).order("position"),
    admin
      .from("form_fields")
      .select("id, section_id, key, label, position")
      .eq("vertical_id", account.vertical_id)
      .order("position"),
    admin
      .from("document_types")
      .select("id, label, required, min_count, max_count, media_kind, position")
      .eq("vertical_id", account.vertical_id)
      .order("position"),
    admin
      .from("files")
      .select("id, file_name, storage_path, mime_type, purpose, signature_request_id, created_at")
      .eq("account_id", account.id)
      .order("created_at", { ascending: false }),
    admin
      .from("signature_requests")
      .select("id, status, provider, signing_method, signing_url, template_snapshot, created_at")
      .eq("account_id", account.id)
      .neq("status", "superseded")
      .neq("status", "flushed")
      .order("created_at", { ascending: false }),
    admin
      .from("upload_sessions")
      .select("token, expires_at")
      .eq("account_id", account.id)
      .order("created_at", { ascending: false }),
    admin.from("verticals").select("brand_name").eq("id", account.vertical_id).maybeSingle(),
    admin
      .from("account_charges")
      .select("id, label, amount_cents, status, due_on, paid_method")
      .eq("account_id", account.id)
      .in("status", ["due", "processing", "paid"])
      .order("created_at", { ascending: false }),
  ])

  const fileRows = files.data ?? []
  const hrefs = new Map<string, string>()
  if (fileRows.length > 0) {
    const signed = await admin.storage.from("account-files").createSignedUrls(
      fileRows.map((file) => file.storage_path),
      60 * 10,
    )
    fileRows.forEach((file, index) => {
      const url = signed.data?.[index]?.signedUrl
      if (url) hrefs.set(file.id, url)
    })
  }

  const fileIds = fileRows.map((file) => file.id)
  const assignments = fileIds.length
    ? await admin.from("file_assignments").select("file_id, document_type_id").in("file_id", fileIds)
    : { data: [] as { file_id: string; document_type_id: string }[] }
  const assignedIds = new Set((assignments.data ?? []).map((row) => row.file_id))

  const intake = asIntake(account.intake)
  const answers = (sections.data ?? [])
    .map((section) => ({
      id: section.id,
      title: section.title,
      fields: (fields.data ?? [])
        .filter((field) => field.section_id === section.id)
        .map((field) => ({
          id: field.id,
          label: field.label,
          value: formatIntakeValue(intake[field.key]),
        }))
        .filter((field) => field.value),
    }))
    .filter((section) => section.fields.length > 0)

  const media = fileRows.filter((file) => file.purpose !== "signature")
  const documents = (documentTypes.data ?? [])
    .map((type) => {
      const typeFiles = media.filter((file) =>
        (assignments.data ?? []).some((row) => row.document_type_id === type.id && row.file_id === file.id),
      )
      const minimum = effectiveMin(type)
      const needed = minimum > 0 && typeFiles.length < minimum
      if (!needed && typeFiles.length === 0) return null
      return {
        id: type.id,
        label: type.label,
        needed,
        canUpload: type.max_count == null || typeFiles.length < type.max_count,
        mediaKind: asMediaKind(type.media_kind),
        files: typeFiles.map((file) => ({
          id: file.id,
          name: file.file_name,
          href: hrefs.get(file.id) ?? null,
          mime: file.mime_type,
        })),
      }
    })
    .filter((type) => type !== null)

  const liveLink = (links.data ?? []).find((link) => new Date(link.expires_at).getTime() > Date.now())

  return {
    brandName: vertical.data?.brand_name?.trim() || "yourCRM",
    fullName: account.full_name,
    email: account.sign_in_email,
    agreements: (requests.data ?? []).map((request) => {
      const snapshot = request.template_snapshot
      const name =
        snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) && typeof snapshot.name === "string"
          ? snapshot.name
          : "Agreement"
      const signedFile = fileRows.find((file) => file.signature_request_id === request.id)
      if (request.status === "signed") {
        return {
          id: request.id,
          name,
          status: "Signed",
          kind: "signed" as const,
          href: signedFile ? hrefs.get(signedFile.id) ?? null : null,
          hrefLabel: signedFile ? "Open PDF" : null,
          embed: false,
          signingMethod: asSigningMethod(request.signing_method),
        }
      }
      if (request.status === "failed") {
        return {
          id: request.id,
          name,
          status: "Could not be sent",
          kind: "failed" as const,
          href: null,
          hrefLabel: null,
          embed: false,
          signingMethod: asSigningMethod(request.signing_method),
        }
      }
      const signingMethod = asSigningMethod(request.signing_method)
      return {
        id: request.id,
        name,
        status:
          signingMethod === "email"
            ? "Email invite sent. Sign now replaces it."
            : "Waiting for your signature",
        kind: "waiting" as const,
        href: signingMethod === "portal" ? request.signing_url : null,
        hrefLabel: signingMethod === "portal" && request.signing_url ? "Sign" : null,
        embed: request.provider === "signnow",
        signingMethod,
      }
    }),
    documents,
    otherFiles: media
      .filter((file) => !assignedIds.has(file.id))
      .map((file) => ({
        id: file.id,
        name: file.file_name,
        href: hrefs.get(file.id) ?? null,
        mime: file.mime_type,
      })),
    uploadUrl: liveLink ? `${appUrl()}/upload/${liveLink.token}` : null,
    answers,
    charges: (charges.data ?? []).flatMap((charge) => {
      const status = asChargeStatus(charge.status)
      if (status !== "due" && status !== "paid" && status !== "processing") return []
      return [{
        id: charge.id,
        label: charge.label,
        amountCents: charge.amount_cents,
        status,
        dueOn: charge.due_on,
        paidMethod: asPaidMethod(charge.paid_method),
      }]
    }),
    paymentMethods: await organizationPaymentMethods(account.organization_id),
  }
})
