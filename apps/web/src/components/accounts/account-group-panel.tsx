"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { addGroupAccount } from "@/app/actions/accounts"
import { ChoiceSelect } from "@/components/choice-select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export type AccountGroupMember = {
  accountId: string
  fullName: string
  role: "primary" | "co_primary" | "sub"
  relationshipLabel: string | null
}

export type AccountGroupView = {
  label: string
  relationships: { id: string; label: string; role: "co_primary" | "sub" }[]
  members: AccountGroupMember[]
}

function roleName(role: AccountGroupMember["role"]) {
  if (role === "co_primary") return "Co-primary"
  if (role === "sub") return "Sub"
  return "Primary"
}

export function AccountGroupPanel({
  accountId,
  accountName,
  canEdit,
  group,
}: {
  accountId: string
  accountName: string
  canEdit: boolean
  group: AccountGroupView
}) {
  const router = useRouter()
  const [name, setName] = useState("")
  const [relationshipId, setRelationshipId] = useState(group.relationships[0]?.id ?? "")
  const [pending, setPending] = useState(false)
  const listed = group.members.some((member) => member.accountId === accountId)
  const members = listed
    ? group.members
    : [
        {
          accountId,
          fullName: accountName,
          role: "primary" as const,
          relationshipLabel: null,
        },
        ...group.members,
      ]
  const ordered = [...members].sort((a, b) => {
    if (a.role === "primary") return -1
    if (b.role === "primary") return 1
    return a.fullName.localeCompare(b.fullName)
  })

  return (
    <section className="rounded-xl border bg-card p-4 md:p-5">
      <div className="space-y-1">
        <h2 className="text-sm font-medium">{group.label}</h2>
        <p className="text-sm text-muted-foreground">Accounts in this account group.</p>
      </div>
      <ul className="mt-4 divide-y rounded-lg border">
        {ordered.map((member) => {
          const here = member.accountId === accountId
          const detail = member.relationshipLabel
            ? `${member.relationshipLabel} · ${roleName(member.role)}`
            : roleName(member.role)
          return (
            <li key={member.accountId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <div className="min-w-0">
                {here ? (
                  <p className="truncate font-medium">{member.fullName || "Account"}</p>
                ) : (
                  <Link href={`/accounts/${member.accountId}`} className="truncate font-medium hover:underline">
                    {member.fullName || "Account"}
                  </Link>
                )}
                <p className="text-muted-foreground">{detail}</p>
              </div>
              {here ? <span className="shrink-0 text-xs text-muted-foreground">This account</span> : null}
            </li>
          )
        })}
      </ul>
      {canEdit && group.relationships.length > 0 ? (
        <form
          className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault()
            setPending(true)
            void addGroupAccount(accountId, relationshipId, name).then((result) => {
              setPending(false)
              if (!result.ok) {
                toast.error(result.error)
                return
              }
              setName("")
              router.refresh()
            })
          }}
        >
          <div className="min-w-0 flex-1 space-y-2">
            <Label htmlFor="group-account-name">New account</Label>
            <Input
              id="group-account-name"
              value={name}
              maxLength={120}
              placeholder="Name"
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="w-full space-y-2 sm:w-56">
            <Label>Entry</Label>
            <ChoiceSelect
              value={relationshipId}
              placeholder="Entry"
              options={group.relationships.map((entry) => ({
                value: entry.id,
                label: entry.label,
              }))}
              onChange={setRelationshipId}
            />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? "Adding" : "Add account"}
          </Button>
        </form>
      ) : null}
    </section>
  )
}
