import { appUrl } from "@/lib/crm"
import type { SignNowCredentials } from "@/lib/signing/credentials"
import { sanitizeProviderError } from "@/lib/signing/credentials"
import { isSignedState } from "@/lib/signing/events"
import type { ResolvedField } from "@/lib/signing/mapping"
import { signNowPrefillFields } from "@/lib/signing/providers/signnow/fields"
import { signNowInviteUrl } from "@/lib/signing/providers/signnow/invite"
import {
  signNowChildFolders,
  signNowFolderLabel,
  signNowSearchFolderIds,
  signNowSearchPageCount,
  signNowTeamSeeds,
  signNowTemplateFolders,
  type SignNowFolderRef,
  type SignNowTemplateOption,
} from "@/lib/signing/providers/signnow/folders"

const API = "https://api.signnow.com"

type CachedToken = { token: string; expiresAt: number }
const tokens = new Map<string, CachedToken>()
const templateFolderIds = new Map<string, { ids: string[]; expiresAt: number }>()
const TEMPLATE_LIST_CACHE_MS = 5 * 60_000
const RATE_LIMIT_COOLDOWN_MS = 10 * 60_000
const templateLists = new Map<
  string,
  | { expiresAt: number; templates: SignNowTemplateOption[]; folders: string[] }
  | { expiresAt: number; error: string }
>()

export type SignNowDocumentInput = {
  externalTemplateId: string
  documentName: string
  roleName: string
  fields: ResolvedField[]
}

export type SignNowSentDocument = {
  externalTemplateId: string
  externalDocumentId: string
  name: string
}

export class SignNowPartialError extends Error {
  documents: SignNowSentDocument[]
  groupId: string | null

  constructor(message: string, documents: SignNowSentDocument[], groupId: string | null) {
    super(message)
    this.documents = documents
    this.groupId = groupId
  }
}

export function clearSignNowToken(connectionId: string) {
  tokens.delete(connectionId)
}

export type { SignNowTemplateOption } from "@/lib/signing/providers/signnow/folders"

function roleFor(templateId: string, documents: SignNowDocumentInput[]) {
  return documents.find((document) => document.externalTemplateId === templateId)?.roleName || "Recipient 1"
}

async function readError(response: Response) {
  const text = await response.text()
  return sanitizeProviderError(new Error(`SignNow responded ${response.status}. ${text.slice(0, 300)}`))
}

export class SignNowClient {
  constructor(
    private readonly connectionId: string,
    private readonly credentials: SignNowCredentials,
  ) {}

  private async accessToken() {
    const cached = tokens.get(this.connectionId)
    if (cached && cached.expiresAt > Date.now()) return cached.token

    const body = new URLSearchParams({
      grant_type: "password",
      username: this.credentials.username,
      password: this.credentials.password,
      scope: "*",
    })
    const response = await fetch(`${API}/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${this.credentials.basicAuthToken}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
    })
    if (!response.ok) {
      tokens.delete(this.connectionId)
      throw new Error(await readError(response))
    }
    const data = (await response.json()) as { access_token?: string; expires_in?: number }
    if (!data.access_token || !data.expires_in) {
      throw new Error("SignNow did not return an access token.")
    }
    tokens.set(this.connectionId, {
      token: data.access_token,
      expiresAt: Date.now() + data.expires_in * 1000 - 60_000,
    })
    return data.access_token
  }

  private async request(path: string, init: RequestInit = {}) {
    const token = await this.accessToken()
    const headers = new Headers(init.headers)
    headers.set("Authorization", `Bearer ${token}`)
    if (!headers.has("Accept")) headers.set("Accept", "application/json")
    return fetch(`${API}${path}`, { ...init, headers })
  }

  async verifyLogin() {
    await this.accessToken()
  }

  async listTemplates(refresh = false): Promise<{ templates: SignNowTemplateOption[]; folders: string[] }> {
    const cached = templateLists.get(this.connectionId)
    if (cached && cached.expiresAt > Date.now()) {
      if ("error" in cached) throw new Error(cached.error)
      if (!refresh) return { templates: cached.templates, folders: cached.folders }
    }
    try {
      const listed = await this.loadTemplateList()
      templateLists.set(this.connectionId, { ...listed, expiresAt: Date.now() + TEMPLATE_LIST_CACHE_MS })
      return listed
    } catch (error) {
      const message = sanitizeProviderError(error)
      if (message.includes("429")) {
        templateLists.set(this.connectionId, {
          error: message,
          expiresAt: Date.now() + RATE_LIMIT_COOLDOWN_MS,
        })
      }
      throw new Error(message)
    }
  }

  private async loadTemplateList(): Promise<{ templates: SignNowTemplateOption[]; folders: string[] }> {
    const [root, user] = await Promise.all([
      this.request(
        "/user/folder?with_team_documents=true&subfolder-data=1&include_documents_subfolders=1",
      ),
      this.request("/user"),
    ])
    if (!root.ok) throw new Error(await readError(root))
    const rootBody = (await root.json()) as { folders?: unknown }
    const userBody = user.ok ? await user.json() : null
    const queue = signNowTemplateFolders(rootBody.folders)
    const queued = new Set(queue.map((folder) => folder.id))
    for (const seed of signNowTeamSeeds(userBody)) {
      if (queued.has(seed.id)) continue
      queued.add(seed.id)
      queue.push(seed)
    }
    for (const id of await this.templateFolderIds()) {
      if (queued.has(id)) continue
      queued.add(id)
      queue.push({ id, name: "Templates", teamName: "" })
    }
    const seenFolders = new Set<string>()
    const seenTemplates = new Set<string>()
    const templates: SignNowTemplateOption[] = []
    const folders: string[] = []

    while (queue.length > 0 && seenFolders.size < 200) {
      const folder = queue.shift()
      if (!folder || seenFolders.has(folder.id)) continue
      seenFolders.add(folder.id)
      let offset = 0
      let listed = false
      for (let page = 0; page < 20; page++) {
        const response = await this.request(
          `/folder/${folder.id}?entity_type=template&with_team_documents=true&limit=100&offset=${offset}`,
        )
        if (!response.ok) {
          if (response.status === 400 || response.status === 403) break
          throw new Error(await readError(response))
        }
        const body = (await response.json()) as {
          name?: string
          team_name?: string
          documents?: {
            id?: string
            document_name?: string
            name?: string
            entity_type?: string
          }[]
          folders?: unknown
          total_documents?: number
        }
        const resolved: SignNowFolderRef = {
          id: folder.id,
          name: body.name?.trim() || folder.name,
          teamName: body.team_name?.trim() || folder.teamName,
        }
        const folderName = signNowFolderLabel(resolved)
        if (!listed) {
          folders.push(folderName)
          listed = true
        }
        for (const nested of signNowChildFolders(body.folders, resolved.teamName)) {
          if (!seenFolders.has(nested.id)) queue.push(nested)
        }
        const documents = body.documents ?? []
        for (const document of documents) {
          if (!document.id || seenTemplates.has(document.id)) continue
          if (document.entity_type && document.entity_type !== "template") continue
          seenTemplates.add(document.id)
          templates.push({
            id: document.id,
            name: document.document_name || document.name || "Untitled template",
            folderName,
          })
        }
        offset += documents.length
        if (documents.length < 100) break
        if (typeof body.total_documents === "number" && offset >= body.total_documents) break
      }
    }

    templates.sort((left, right) => left.folderName.localeCompare(right.folderName) || left.name.localeCompare(right.name))
    folders.sort((left, right) => left.localeCompare(right))
    return { templates, folders }
  }

  async listPrefillFields(templateId: string) {
    if (!/^[a-f0-9]{32,40}$/i.test(templateId)) {
      throw new Error("Choose a SignNow template first.")
    }
    const response = await this.request(`/document/${templateId}`)
    if (!response.ok) throw new Error(await readError(response))
    return signNowPrefillFields(await response.json())
  }

  private async templateFolderIds() {
    const cached = templateFolderIds.get(this.connectionId)
    if (cached && cached.expiresAt > Date.now()) return cached.ids

    const first = await this.request(
      `/v2/search?search_key=${encodeURIComponent("%")}&search_by=name&per_page=20&page=1`,
    )
    if (!first.ok) return []
    const firstBody: unknown = await first.json()
    const ids = new Set(signNowSearchFolderIds(firstBody))
    const pages = signNowSearchPageCount(firstBody)
    const pending: number[] = []
    for (let page = 2; page <= pages; page++) pending.push(page)
    for (let index = 0; index < pending.length; index += 4) {
      const chunk = pending.slice(index, index + 4)
      const found = await Promise.all(
        chunk.map(async (page) => {
          const response = await this.request(
            `/v2/search?search_key=${encodeURIComponent("%")}&search_by=name&per_page=20&page=${page}`,
          )
          if (!response.ok) return []
          return signNowSearchFolderIds(await response.json())
        }),
      )
      for (const id of found.flat()) ids.add(id)
    }
    const list = [...ids]
    templateFolderIds.set(this.connectionId, { ids: list, expiresAt: Date.now() + 5 * 60_000 })
    return list
  }

  async send(input: {
    groupName: string
    recipientEmail: string
    recipientName?: string
    clientUserId?: string
    webhookUrl?: string
    mode?: "portal" | "email"
    documents: SignNowDocumentInput[]
  }) {
    const created: SignNowSentDocument[] = []
    let groupId: string | null = null
    try {
      for (const document of input.documents) {
        const copied = await this.copyTemplate(document.externalTemplateId, document.documentName)
        created.push({
          externalTemplateId: document.externalTemplateId,
          externalDocumentId: copied.id,
          name: copied.name,
        })
        if (document.fields.length > 0) {
          await this.prefill(copied.id, document.fields)
        }
      }

      const group = await this.createGroup(
        input.groupName,
        created.map((document) => document.externalDocumentId),
      )
      groupId = group.id
      const documents = created.map((document) => ({
        id: document.externalDocumentId,
        role: roleFor(document.externalTemplateId, input.documents),
      }))
      if (input.mode === "email") {
        await this.createEmailInvite({
          groupId: group.id,
          email: input.recipientEmail,
          subject: input.groupName,
          documents,
        })
        return { externalId: group.id, signingUrl: "", documents: created }
      }
      const embeddedInviteId = await this.createEmbeddedInvite({
        groupId: group.id,
        email: input.recipientEmail,
        name: input.recipientName,
        documents,
      })
      return { externalId: group.id, signingUrl: "", embeddedInviteId, documents: created }
    } catch (error) {
      if (error instanceof SignNowPartialError) throw error
      throw new SignNowPartialError(
        sanitizeProviderError(error),
        created,
        groupId,
      )
    }
  }

  async status(groupId: string) {
    const group = await this.group(groupId)
    return { state: group.state, signed: isSignedState(group.state) }
  }

  async openEmbeddedSigning(input: {
    groupId: string
    embeddedInviteId: string | null
    email: string
    name?: string
    documents: { id: string; role: string }[]
  }) {
    let embeddedInviteId = input.embeddedInviteId
    if (!embeddedInviteId) {
      const group = await this.group(input.groupId)
      if (group.inviteId && (group.state === "pending" || group.state === "created")) {
        await this.cancelFieldInvite(input.groupId, group.inviteId)
      }
      if (input.documents.length === 0) throw new Error("This agreement has no documents to sign.")
      embeddedInviteId = await this.createEmbeddedInvite({
        groupId: input.groupId,
        email: input.email,
        name: input.name,
        documents: input.documents,
      })
    }
    const link = await this.embeddedLink(input.groupId, embeddedInviteId, input.email)
    return { embeddedInviteId, link }
  }

  async useEmailInvite(input: {
    groupId: string
    embeddedInviteId: string | null
    email: string
    subject: string
    documents: { id: string; role: string }[]
  }) {
    if (input.documents.length === 0) throw new Error("This agreement has no documents to sign.")
    await this.cancelEmbeddedInvites(input.groupId)
    const group = await this.group(input.groupId)
    if (group.inviteId && (group.state === "pending" || group.state === "created")) {
      await this.cancelFieldInvite(input.groupId, group.inviteId)
    }
    await this.createEmailInvite({
      groupId: input.groupId,
      email: input.email,
      subject: input.subject,
      documents: input.documents,
    })
  }

  async recoverSigningUrl(groupId: string) {
    const group = await this.group(groupId)
    if (isSignedState(group.state)) return { signed: true as const, sent: false, url: null }
    if (group.state !== "pending") return { signed: false as const, sent: false, url: null }
    let url: string | null = null
    if (group.inviteId) {
      try {
        url = await this.pendingInviteUrl(groupId, group.inviteId)
      } catch {
        url = null
      }
    }
    return { signed: false as const, sent: true, url }
  }

  async downloadPdf(documentId: string) {
    const response = await this.request(`/document/${documentId}/download?type=collapsed`, {
      headers: { Accept: "application/pdf" },
    })
    if (!response.ok) throw new Error(await readError(response))
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length < 5 || bytes.subarray(0, 5).toString("utf8") !== "%PDF-") {
      throw new Error("SignNow did not return a PDF.")
    }
    if (bytes.length > 50 * 1024 * 1024) {
      throw new Error("The signed PDF is larger than 50MB.")
    }
    return bytes
  }

  private async copyTemplate(templateId: string, documentName: string) {
    const response = await this.request(`/template/${templateId}/copy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ document_name: documentName }),
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as { id?: string; document_name?: string }
    if (!body.id) throw new Error("SignNow did not return a document id.")
    return { id: body.id, name: body.document_name || documentName }
  }

  private async prefill(documentId: string, fields: ResolvedField[]) {
    const response = await this.request(`/v2/documents/${documentId}/prefill-texts`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields }),
    })
    if (response.status !== 204) throw new Error(await readError(response))
  }

  private async createGroup(groupName: string, documentIds: string[]) {
    const response = await this.request("/documentgroup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ group_name: groupName, document_ids: documentIds }),
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as { id?: string }
    if (!body.id) throw new Error("SignNow did not return a document group id.")
    return { id: body.id }
  }

  private async createEmailInvite(input: {
    groupId: string
    email: string
    subject: string
    documents: { id: string; role: string }[]
  }) {
    const response = await this.request(`/documentgroup/${input.groupId}/groupinvite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        invite_steps: [
          {
            order: 1,
            invite_emails: [
              {
                email: input.email,
                subject: input.subject.slice(0, 100) || "Please sign",
                message: "Review the agreement and add your signature.",
              },
            ],
            invite_actions: input.documents.map((document) => ({
              email: input.email,
              role_name: document.role || "Recipient 1",
              action: "sign",
              document_id: document.id,
            })),
          },
        ],
      }),
    })
    if (!response.ok) throw new Error(await readError(response))
  }

  private async cancelEmbeddedInvites(groupId: string) {
    const response = await this.request(`/v2/document-groups/${groupId}/embedded-invites`, {
      method: "DELETE",
    })
    if (response.ok || response.status === 404) return
    throw new Error(await readError(response))
  }

  private async createEmbeddedInvite(input: {
    groupId: string
    email: string
    name?: string
    documents: { id: string; role: string }[]
  }) {
    const [firstName, ...rest] = (input.name ?? "").trim().split(/\s+/)
    const lastName = rest.join(" ")
    const redirectUrl = appUrl().startsWith("https://") ? `${appUrl()}/account/agreements` : null
    const signer: Record<string, unknown> = {
      email: input.email,
      auth_method: "none",
      documents: input.documents.map((document) => ({
        id: document.id,
        role: document.role || "Recipient 1",
        action: "sign",
      })),
    }
    if (firstName) signer.first_name = firstName
    if (lastName) signer.last_name = lastName
    if (redirectUrl) {
      signer.redirect_uri = redirectUrl
      signer.redirect_target = "self"
    }
    const response = await this.request(`/v2/document-groups/${input.groupId}/embedded-invites`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invites: [{ order: 1, signers: [signer] }] }),
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as { data?: { id?: string } }
    if (!body.data?.id) throw new Error("SignNow did not return an embedded invite id.")
    return body.data.id
  }

  private async embeddedLink(groupId: string, embeddedInviteId: string, email: string) {
    const response = await this.request(
      `/v2/document-groups/${groupId}/embedded-invites/${embeddedInviteId}/link`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ auth_method: "none", email, link_expiration: 45 }),
      },
    )
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as { data?: { link?: string } }
    const link = body.data?.link?.trim()
    if (!link) throw new Error("SignNow did not return a signing link.")
    return link
  }

  private async cancelFieldInvite(groupId: string, inviteId: string) {
    const response = await this.request(`/documentgroup/${groupId}/groupinvite/${inviteId}/cancelinvite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notify_users: false }),
    })
    if (!response.ok) throw new Error(await readError(response))
  }

  private async group(groupId: string) {
    const response = await this.request(`/v2/document-groups/${groupId}`)
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as { data?: { state?: string | null; invite_id?: string | null } }
    return {
      state: body.data?.state ?? "",
      inviteId: body.data?.invite_id ?? null,
    }
  }

  private async pendingInviteUrl(groupId: string, inviteId: string) {
    const response = await this.request(`/documentgroup/${groupId}/groupinvite/${inviteId}/pendinginvites`)
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as {
      invites?: { link?: string | null; status?: string | null }[]
    }
    return signNowInviteUrl({ invites: body.invites })
  }
}
