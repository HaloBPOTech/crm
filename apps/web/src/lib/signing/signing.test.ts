import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { isSignatureEvent, isSignedState, readWebhookIds } from "./events.ts"
import {
  disallowedSigningFields,
  formatIntakeValue,
  mappingSourceText,
  mappingsFromPrefillFields,
  mismatchedRoleName,
  resolveMappings,
} from "./mapping.ts"
import { credentialsFromJson } from "./credentials.ts"
import { docusignSingleSignerError, docusignTemplateFields } from "./providers/docusign/fields.ts"
import { openDocuSignState, readDocuSignWebhook, sealDocuSignState } from "./providers/docusign/oauth.ts"
import { signNowPrefillFields } from "./providers/signnow/fields.ts"
import { signNowInviteUrl } from "./providers/signnow/invite.ts"
import {
  signNowSearchFolderIds,
  signNowSearchPageCount,
  signNowTeamSeeds,
  signNowTemplateFolders,
} from "./providers/signnow/folders.ts"

const account = { name: "Ada", phone: "555", email: "ada@example.com", state: "TX" }

describe("field resolution", () => {
  it("fills account, intake, and static values", () => {
    const result = resolveMappings(
      [
        { target: "Name", source: { type: "account", key: "name" }, required: true },
        { target: "Answer", source: { type: "intake", key: "ready" }, required: true },
        { target: "Notes", source: { type: "intake", key: "notes" }, required: false },
        { target: "Brand", source: { type: "static", value: " Solar " }, required: true },
      ],
      { ready: true, notes: [" one ", "two"] },
      account,
    )
    assert.deepEqual(result.fields, [
      { field_name: "Name", prefilled_text: "Ada" },
      { field_name: "Answer", prefilled_text: "Yes" },
      { field_name: "Notes", prefilled_text: "one, two" },
      { field_name: "Brand", prefilled_text: "Solar" },
    ])
    assert.deepEqual(result.missing, [])
  })

  it("blocks on a required empty value and skips an optional one", () => {
    const result = resolveMappings(
      [
        { target: "Email", source: { type: "account", key: "email" }, required: true },
        { target: "Phone", source: { type: "account", key: "phone" }, required: false },
      ],
      {},
      { ...account, email: "  ", phone: "" },
    )
    assert.deepEqual(result.fields, [])
    assert.deepEqual(result.missing, ["Email"])
    assert.deepEqual(result.warnings, ["Phone was left blank"])
  })

  it("treats an unmapped required field as missing", () => {
    const result = resolveMappings(
      [{ target: "city", source: { type: "unset" }, required: true }],
      {},
      account,
    )
    assert.deepEqual(result.fields, [])
    assert.deepEqual(result.missing, ["city"])
  })

  it("keeps an existing source when prefill fields reload", () => {
    const mappings = mappingsFromPrefillFields(
      [
        { name: "full_name", required: true },
        { name: "city", required: false },
      ],
      [{ target: "full_name", required: false, source: { type: "account", key: "name" } }],
    )
    assert.equal(mappings[0]?.required, false)
    assert.deepEqual(mappings[0]?.source, { type: "account", key: "name" })
    assert.deepEqual(mappings[1]?.source, { type: "unset" })
  })

  it("formats intake booleans and lists", () => {
    assert.equal(formatIntakeValue(false), "No")
    assert.equal(formatIntakeValue(["a", " ", "b"]), "a, b")
    assert.equal(formatIntakeValue(undefined), "")
  })

  it("resolves intake tokens, literal text, and account fallback", () => {
    const result = resolveMappings(
      [
        {
          target: "Name",
          source: { type: "template", value: "{first_name} {last_name}" },
          required: true,
        },
        {
          target: "Nickname",
          source: { type: "template", value: "{first_name} {nickname}" },
          required: false,
        },
        {
          target: "Greeting",
          source: { type: "template", value: "Hello {first_name}" },
          required: true,
        },
        { target: "Brand", source: { type: "template", value: " Solar " }, required: true },
        { target: "Ready", source: { type: "template", value: "{ready}" }, required: true },
        { target: "Email", source: { type: "template", value: "{email}" }, required: true },
        { target: "City", source: { type: "template", value: "{city}" }, required: true },
      ],
      { first_name: "Ada", last_name: "Lovelace", ready: true, email: "" },
      account,
    )
    assert.deepEqual(result.fields, [
      { field_name: "Name", prefilled_text: "Ada Lovelace" },
      { field_name: "Nickname", prefilled_text: "Ada" },
      { field_name: "Greeting", prefilled_text: "Hello Ada" },
      { field_name: "Brand", prefilled_text: "Solar" },
      { field_name: "Ready", prefilled_text: "Yes" },
      { field_name: "Email", prefilled_text: "ada@example.com" },
    ])
    assert.deepEqual(result.missing, ["City"])
  })

  it("prefers a filled intake value over the account field", () => {
    const result = resolveMappings(
      [{ target: "Email", source: { type: "template", value: "{email}" }, required: true }],
      { email: "ada@intake.test" },
      account,
    )
    assert.equal(result.fields[0]?.prefilled_text, "ada@intake.test")
  })

  it("shows saved sources as text that can be edited", () => {
    assert.equal(mappingSourceText({ type: "intake", key: "first_name" }), "{first_name}")
    assert.equal(mappingSourceText({ type: "account", key: "name" }), "{name}")
    assert.equal(mappingSourceText({ type: "static", value: "Solar" }), "Solar")
    assert.equal(mappingSourceText({ type: "template", value: "{first_name} {last_name}" }), "{first_name} {last_name}")
    assert.equal(mappingSourceText({ type: "unset" }), "")
  })
})

describe("webhook events", () => {
  it("keeps signature completions and drops other events", () => {
    assert.equal(isSignatureEvent("document.complete"), true)
    assert.equal(isSignatureEvent("user.document.signed"), true)
    assert.equal(isSignatureEvent("document.signer.complete"), true)
    assert.equal(isSignatureEvent("document.open"), false)
    assert.equal(isSignatureEvent(null), false)
  })

  it("reads ids from the body or the query", () => {
    const fromBody = readWebhookIds(
      {
        meta: { event: "document.complete" },
        content: { document_id: "doc-1", document_group_id: "group-1" },
      },
      new URLSearchParams(),
    )
    assert.equal(fromBody.event, "document.complete")
    assert.equal(fromBody.documentId, "doc-1")
    assert.equal(fromBody.documentGroupId, "group-1")

    const fromQuery = readWebhookIds(null, new URLSearchParams("document_id=doc-2"))
    assert.equal(fromQuery.documentId, "doc-2")
    assert.equal(fromQuery.documentGroupId, null)
  })
})

describe("allowed signing fields", () => {
  it("reports template fields outside the vertical allowlist", () => {
    assert.deepEqual(disallowedSigningFields(["full_name", "city", "full_name", " "], ["full_name"]), [
      "city",
    ])
    assert.deepEqual(disallowedSigningFields(["full_name"], []), ["full_name"])
    assert.deepEqual(disallowedSigningFields(["full_name"], ["full_name"]), [])
  })
})

describe("prefill fields", () => {
  it("keeps text fields and skips signature fields", () => {
    const result = signNowPrefillFields({
      roles: [{ name: "Client" }, { name: "Recipient 1" }],
      fields: [
        { type: "signature", json_attributes: { name: "Signature 1", required: true } },
        { type: "enumeration", json_attributes: { name: "State", required: true } },
        { type: "text", json_attributes: { name: "city", required: false } },
        { type: "text", json_attributes: { name: "full_name", required: true } },
        { type: "text", json_attributes: { name: "full_name", required: false } },
        { type: "initials", json_attributes: { name: "Initials 1" } },
      ],
    })
    assert.deepEqual(result.fields, [
      { name: "full_name", required: true },
      { name: "city", required: false },
    ])
    assert.equal(result.roleName, "Recipient 1")
    assert.deepEqual(result.roleNames, ["Client", "Recipient 1"])
  })

  it("uses a field role when the template does not list roles", () => {
    const result = signNowPrefillFields({
      fields: [{ type: "text", role: "Client", json_attributes: { name: "city", required: true } }],
    })
    assert.deepEqual(result.roleNames, ["Client"])
    assert.equal(result.roleName, "Client")
  })

  it("rejects a role name the SignNow template does not have", () => {
    assert.equal(mismatchedRoleName("Recipient 1", ["Recipient 1"]), null)
    assert.equal(mismatchedRoleName("Nope", ["Client"]), "Role name must be Client.")
    assert.equal(
      mismatchedRoleName("Signer", ["Client", "Recipient 1"]),
      "Role name must be one of: Client, Recipient 1.",
    )
    assert.equal(mismatchedRoleName("Signer", []), "This template has no signer role.")
  })
})

describe("docusign templates", () => {
  it("reads signer text tabs and ignores signature tabs", () => {
    const result = docusignTemplateFields({
      recipients: {
        signers: [
          {
            roleName: "Signer",
            tabs: {
              textTabs: [
                { tabLabel: "city", required: "false" },
                { tabLabel: "full_name", required: "true" },
              ],
              signHereTabs: [{ tabLabel: "Sign Here" }],
            },
          },
        ],
        carbonCopies: [{ roleName: "Copy" }],
      },
    })
    assert.deepEqual(result.fields, [
      { name: "full_name", required: true },
      { name: "city", required: false },
    ])
    assert.deepEqual(result.roleNames, ["Signer"])
    assert.deepEqual(result.extraRoles, ["Copy"])
    assert.equal(docusignSingleSignerError(result.roleNames, result.extraRoles), "Use a DocuSign template with one signer and no other recipients.")
    assert.equal(docusignSingleSignerError(["Signer"], []), null)
  })

  it("reads a completed envelope event and checks the login state", () => {
    assert.deepEqual(
      readDocuSignWebhook({ event: "envelope-completed", data: { envelopeId: "env-1" } }),
      { event: "envelope-completed", envelopeId: "env-1" },
    )
    const key = Buffer.alloc(32, 7)
    const state = sealDocuSignState("connection-1", key, 1_000)
    assert.equal(openDocuSignState(state, key, 1_000), "connection-1")
    assert.equal(openDocuSignState(state, key, 1_000 + 11 * 60_000), null)
  })

  it("keeps an older SignNow credential blob readable", () => {
    const credentials = credentialsFromJson({
      basicAuthToken: "app",
      username: "user",
      password: "secret",
      webhookSecret: "hook",
    })
    assert.equal(credentials?.provider, "signnow")
  })
})

describe("template folders", () => {
  it("keeps personal templates and every team folder", () => {
    const folders = signNowTemplateFolders([
      { id: "templates", name: "Templates", template_count: "11" },
      {
        id: "team-templates",
        name: "Team Templates",
        team_id: "team-1",
        team_name: "Sample team",
        template_count: "3",
      },
      {
        id: "team-docs",
        name: "Team Documents",
        team_id: "team-1",
        team_name: "Sample team",
        template_count: "0",
      },
      { id: "docs", name: "Documents", document_count: "74", template_count: "0" },
      { id: "trash", name: "Trash Bin", template_count: "0" },
    ])
    assert.deepEqual(
      folders.map((folder) => folder.id),
      ["templates", "team-templates", "team-docs"],
    )
    assert.equal(folders[2]?.teamName, "Sample team")
  })

  it("reads the team documents folder and template folders from search", () => {
    const seeds = signNowTeamSeeds({
      teams: [
        {
          name: "Sample team",
          team_options: { team_default_document_folder: "team-docs" },
        },
        { name: "Empty team", team_options: {} },
      ],
    })
    assert.deepEqual(seeds, [{ id: "team-docs", name: "Team Documents", teamName: "Sample team" }])

    const ids = signNowSearchFolderIds({
      data: [
        { entity_type: "document", folder_id: "docs" },
        { entity_type: "template", folder_id: "team-templates" },
        { entity_type: "dgt", folder_id: "team-templates" },
        { entity_type: "template", folder_id: "personal-templates" },
      ],
    })
    assert.deepEqual(ids, ["team-templates", "personal-templates"])
    assert.equal(signNowSearchPageCount({ meta: { pagination: { total_pages: 13 } } }), 13)
    assert.equal(signNowSearchPageCount({ meta: { pagination: { total_pages: 80 } } }), 20)
  })
})

describe("SignNow invite links", () => {
  it("uses the invite response link, then a pending invite link", () => {
    assert.equal(signNowInviteUrl({ pendingInviteLink: " https://sign.example/direct " }), "https://sign.example/direct")
    assert.equal(
      signNowInviteUrl({
        pendingInviteLink: null,
        invites: [
          { status: "fulfilled", link: "https://sign.example/done" },
          { status: "pending", link: " https://sign.example/pending " },
        ],
      }),
      "https://sign.example/pending",
    )
    assert.equal(signNowInviteUrl({ pendingInviteLink: null, invites: [] }), null)
  })
})

describe("status mapping", () => {
  it("treats completed and fulfilled as signed", () => {
    assert.equal(isSignedState("completed"), true)
    assert.equal(isSignedState("fulfilled"), true)
    assert.equal(isSignedState("pending"), false)
    assert.equal(isSignedState(null), false)
  })
})
