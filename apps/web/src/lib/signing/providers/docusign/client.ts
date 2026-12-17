import type { ResolvedField } from "@/lib/signing/mapping"
import type { DocuSignCredentials } from "@/lib/signing/credentials"
import { sanitizeProviderError } from "@/lib/signing/credentials"
import { docusignAuthHost } from "@/lib/signing/providers/docusign/oauth"
import { docusignTemplateFields } from "@/lib/signing/providers/docusign/fields"

const tokens = new Map<string, { token: string; expiresAt: number }>()

export type DocuSignTemplateOption = {
  id: string
  name: string
  folderName: string
}

export type DocuSignSentDocument = {
  externalTemplateId: string
  externalDocumentId: string
  name: string
}

type TokenResponse = {
  access_token?: string
  refresh_token?: string
  expires_in?: number
}

export class DocuSignClient {
  constructor(
    private readonly connectionId: string,
    private credentials: DocuSignCredentials,
    private readonly persistRefresh?: (refreshToken: string) => Promise<void>,
  ) {}

  async listTemplates(_refresh = false): Promise<{ templates: DocuSignTemplateOption[]; folders: string[] }> {
    const templates: DocuSignTemplateOption[] = []
    let start = 0
    for (let page = 0; page < 5; page++) {
      const body = await this.get(
        `/v2.1/accounts/${this.accountId()}/templates?count=100&start_position=${start}&order_by=name`,
      )
      const rows = Array.isArray(body.envelopeTemplates) ? body.envelopeTemplates : []
      for (const item of rows) {
        if (!item || typeof item !== "object") continue
        const row = item as { templateId?: unknown; name?: unknown; folderName?: unknown }
        if (typeof row.templateId !== "string" || !row.templateId) continue
        templates.push({
          id: row.templateId,
          name: typeof row.name === "string" && row.name.trim() ? row.name : "Untitled template",
          folderName:
            typeof row.folderName === "string" && row.folderName.trim() ? row.folderName : "Templates",
        })
      }
      const size = numberValue(body.resultSetSize) || rows.length
      const total = numberValue(body.totalSetSize) || templates.length
      start += size
      if (rows.length === 0 || start >= total) break
    }
    templates.sort(
      (left, right) => left.folderName.localeCompare(right.folderName) || left.name.localeCompare(right.name),
    )
    const folders = [...new Set(templates.map((template) => template.folderName))]
    return { templates, folders }
  }

  async listPrefillFields(templateId: string) {
    if (!/^[0-9a-f-]{32,40}$/i.test(templateId)) {
      throw new Error("Choose a DocuSign template first.")
    }
    const body = await this.get(
      `/v2.1/accounts/${this.accountId()}/templates/${templateId}?include=tabs`,
    )
    return docusignTemplateFields(body)
  }

  async send(input: {
    groupName: string
    recipientEmail: string
    recipientName?: string
    clientUserId?: string
    webhookUrl?: string
    mode?: "portal" | "email"
    documents: { externalTemplateId: string; documentName: string; roleName: string; fields: ResolvedField[] }[]
  }) {
    const document = input.documents[0]
    if (!document || input.documents.length !== 1) {
      throw new Error("A template uses one DocuSign template.")
    }
    const recipientName = input.recipientName?.trim() || input.recipientEmail
    const role: Record<string, unknown> = {
      roleName: document.roleName,
      name: recipientName,
      email: input.recipientEmail,
    }
    if (input.mode !== "email" && input.clientUserId) role.clientUserId = input.clientUserId
    if (document.fields.length > 0) {
      role.tabs = {
        textTabs: document.fields.map((field) => ({
          tabLabel: field.field_name,
          value: field.prefilled_text,
        })),
      }
    }
    const body: Record<string, unknown> = {
      status: "sent",
      templateId: document.externalTemplateId,
      emailSubject: input.groupName.slice(0, 100),
      templateRoles: [role],
    }
    if (input.webhookUrl?.startsWith("https://")) {
      body.eventNotification = {
        url: input.webhookUrl,
        requireAcknowledgment: "true",
        loggingEnabled: "true",
        deliveryMode: "SIM",
        events: ["envelope-completed"],
        eventData: { version: "restv2.1", includeData: [] },
      }
    }
    const created = await this.post(`/v2.1/accounts/${this.accountId()}/envelopes`, body)
    const envelopeId = typeof created.envelopeId === "string" ? created.envelopeId : ""
    if (!envelopeId) throw new Error("DocuSign did not return an envelope id.")
    return {
      externalId: envelopeId,
      signingUrl: "",
      documents: [
        {
          externalTemplateId: document.externalTemplateId,
          externalDocumentId: envelopeId,
          name: document.documentName,
        },
      ],
    }
  }

  async recipientView(input: {
    envelopeId: string
    recipientEmail: string
    recipientName: string
    clientUserId: string
    returnUrl: string
  }) {
    const body = await this.post(
      `/v2.1/accounts/${this.accountId()}/envelopes/${input.envelopeId}/views/recipient`,
      {
        returnUrl: input.returnUrl,
        authenticationMethod: "none",
        email: input.recipientEmail,
        userName: input.recipientName.trim() || input.recipientEmail,
        clientUserId: input.clientUserId,
      },
    )
    const url = typeof body.url === "string" ? body.url : ""
    if (!url) throw new Error("DocuSign did not return a signing link.")
    return url
  }

  async useEmbeddedSigner(envelopeId: string, clientUserId: string) {
    const signer = await this.firstSigner(envelopeId)
    if (signer.clientUserId === clientUserId) return
    await this.putRecipients(envelopeId, [{ recipientId: signer.recipientId, clientUserId }], false)
  }

  async resendEmailInvite(envelopeId: string) {
    const signer = await this.firstSigner(envelopeId)
    const update: Record<string, string> = { recipientId: signer.recipientId }
    if (signer.clientUserId) update.clientUserId = ""
    await this.putRecipients(envelopeId, [update], true)
  }

  async status(envelopeId: string) {
    const body = await this.get(`/v2.1/accounts/${this.accountId()}/envelopes/${envelopeId}`)
    const state = typeof body.status === "string" ? body.status : ""
    return { state, signed: state === "completed" }
  }

  async downloadPdf(envelopeId: string) {
    const response = await this.request(
      `/v2.1/accounts/${this.accountId()}/envelopes/${envelopeId}/documents/combined`,
      { headers: { Accept: "application/pdf" } },
    )
    if (!response.ok) throw new Error(await readError(response))
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length < 5 || bytes.subarray(0, 5).toString("utf8") !== "%PDF-") {
      throw new Error("DocuSign did not return a PDF.")
    }
    if (bytes.length > 50 * 1024 * 1024) {
      throw new Error("The signed PDF is larger than 50MB.")
    }
    return bytes
  }

  async account() {
    const access = await this.token()
    const response = await fetch(`${docusignAuthHost(this.credentials.environment)}/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${access}` },
    })
    if (!response.ok) throw new Error(await readError(response))
    return (await response.json()) as {
      accounts?: { account_id?: string; base_uri?: string; is_default?: boolean; account_name?: string }[]
    }
  }

  private accountId() {
    if (!this.credentials.accountId || !this.credentials.baseUri) {
      throw new Error("Connect DocuSign before using it.")
    }
    return this.credentials.accountId
  }

  private async get(path: string) {
    const response = await this.request(path)
    if (!response.ok) throw new Error(await readError(response))
    return (await response.json()) as Record<string, unknown>
  }

  private async firstSigner(envelopeId: string) {
    const body = await this.get(`/v2.1/accounts/${this.accountId()}/envelopes/${envelopeId}/recipients`)
    const signers = body.signers
    if (!Array.isArray(signers) || signers.length === 0) {
      throw new Error("DocuSign has no signer on this envelope.")
    }
    const signer = signers[0] as { recipientId?: unknown; clientUserId?: unknown }
    if (typeof signer.recipientId !== "string" || !signer.recipientId) {
      throw new Error("DocuSign has no signer on this envelope.")
    }
    return {
      recipientId: signer.recipientId,
      clientUserId: typeof signer.clientUserId === "string" ? signer.clientUserId : "",
    }
  }

  private async putRecipients(
    envelopeId: string,
    signers: Record<string, string>[],
    resend: boolean,
  ) {
    const query = resend ? "?resend_envelope=true" : ""
    const response = await this.request(
      `/v2.1/accounts/${this.accountId()}/envelopes/${envelopeId}/recipients${query}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signers }),
      },
    )
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as {
      recipientUpdateResults?: { errorDetails?: { message?: string } }[]
    }
    const failed = body.recipientUpdateResults?.find((result) => result.errorDetails?.message)
    if (failed?.errorDetails?.message) throw new Error(failed.errorDetails.message)
  }

  private async post(path: string, body: unknown) {
    const response = await this.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(await readError(response))
    return (await response.json()) as Record<string, unknown>
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const access = await this.token()
    const headers = new Headers(init.headers)
    headers.set("Authorization", `Bearer ${access}`)
    const response = await fetch(`${this.credentials.baseUri}/restapi${path}`, { ...init, headers })
    if (response.status === 401 && retry) {
      tokens.delete(this.connectionId)
      return this.request(path, init, false)
    }
    return response
  }

  private async token() {
    const cached = tokens.get(this.connectionId)
    if (cached && cached.expiresAt > Date.now()) return cached.token
    if (!this.credentials.refreshToken) throw new Error("Connect DocuSign before using it.")

    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: this.credentials.refreshToken,
    })
    const response = await fetch(`${docusignAuthHost(this.credentials.environment)}/oauth/token`, {
      method: "POST",
      headers: {
        Authorization: basicAuth(this.credentials.integrationKey, this.credentials.secretKey),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    })
    if (!response.ok) throw new Error(await readError(response))
    const parsed = (await response.json()) as TokenResponse
    if (!parsed.access_token) throw new Error("DocuSign did not return an access token.")
    if (parsed.refresh_token && parsed.refresh_token !== this.credentials.refreshToken) {
      this.credentials = { ...this.credentials, refreshToken: parsed.refresh_token }
      await this.persistRefresh?.(parsed.refresh_token)
    }
    tokens.set(this.connectionId, {
      token: parsed.access_token,
      expiresAt: Date.now() + Math.max((parsed.expires_in ?? 3600) - 60, 30) * 1000,
    })
    return parsed.access_token
  }
}

export function clearDocuSignToken(connectionId: string) {
  tokens.delete(connectionId)
}

export async function exchangeDocuSignCode(
  credentials: DocuSignCredentials,
  code: string,
  redirectUri: string,
) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  })
  const response = await fetch(`${docusignAuthHost(credentials.environment)}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: basicAuth(credentials.integrationKey, credentials.secretKey),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  })
  if (!response.ok) throw new Error(await readError(response))
  const parsed = (await response.json()) as TokenResponse
  if (!parsed.access_token || !parsed.refresh_token) {
    throw new Error("DocuSign did not return a refresh token.")
  }
  const info = await fetch(`${docusignAuthHost(credentials.environment)}/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${parsed.access_token}` },
  })
  if (!info.ok) throw new Error(await readError(info))
  const user = (await info.json()) as {
    accounts?: { account_id?: string; base_uri?: string; is_default?: boolean }[]
  }
  const account =
    user.accounts?.find((item) => item.is_default && item.account_id && item.base_uri) ??
    user.accounts?.find((item) => item.account_id && item.base_uri)
  if (!account?.account_id || !account.base_uri) {
    throw new Error("DocuSign did not return an account.")
  }
  return {
    refreshToken: parsed.refresh_token,
    accountId: account.account_id,
    baseUri: account.base_uri.replace(/\/$/, ""),
  }
}

function basicAuth(integrationKey: string, secretKey: string) {
  return `Basic ${Buffer.from(`${integrationKey}:${secretKey}`).toString("base64")}`
}

function numberValue(value: unknown) {
  if (typeof value === "number") return value
  if (typeof value === "string" && value.trim()) return Number(value)
  return 0
}

async function readError(response: Response) {
  const text = await response.text()
  let detail = text.slice(0, 300)
  try {
    const parsed = JSON.parse(text) as { message?: unknown; error_description?: unknown; error?: unknown }
    if (typeof parsed.message === "string") detail = parsed.message
    else if (typeof parsed.error_description === "string") detail = parsed.error_description
    else if (typeof parsed.error === "string") detail = parsed.error
  } catch {
    detail = text.slice(0, 300)
  }
  return sanitizeProviderError(new Error(`DocuSign responded ${response.status}. ${detail}`))
}
