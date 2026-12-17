"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  addExternalIdentifier,
  createApiKey,
  deleteApiKey,
  regenerateInternalIdentifier,
  removeExternalIdentifier,
} from "@/app/actions/api-access"
import { API_SCOPES, type ApiScope } from "@/lib/api/scopes"
import { ROLE_LABELS } from "@/lib/crm"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export type ApiPerson = {
  id: string
  fullName: string
  email: string
  role: keyof typeof ROLE_LABELS
  internalIdentifier: string | null
  externalIdentifiers: { id: string; value: string }[]
}

export type ApiKeyRow = {
  id: string
  name: string
  prefix: string
  master: boolean
  scopes: string[]
  createdAt: string
  profileIds: string[]
}

export function ApiAccessEditor({
  verticalId,
  people,
  keys,
}: {
  verticalId: string
  people: ApiPerson[]
  keys: ApiKeyRow[]
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [master, setMaster] = useState(true)
  const [selected, setSelected] = useState<string[]>([])
  const [scopes, setScopes] = useState<ApiScope[]>([])
  const [secret, setSecret] = useState<string | null>(null)

  function run(action: () => Promise<{ ok: boolean; error?: string | null }>, done?: string) {
    startTransition(async () => {
      const result = await action()
      if (!result.ok) {
        toast.error(result.error ?? "Could not save.")
        return
      }
      if (done) toast.success(done)
      router.refresh()
    })
  }

  function togglePerson(id: string, checked: boolean) {
    setSelected((current) =>
      checked ? [...current, id] : current.filter((item) => item !== id),
    )
  }

  function toggleScope(id: ApiScope, checked: boolean) {
    setScopes((current) =>
      checked ? [...current, id] : current.filter((item) => item !== id),
    )
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-lg font-semibold">People</h2>
          <p className="text-sm text-muted-foreground">
            Each person has one internal identifier. External identifiers are aliases an outside
            system already uses. A request names the person with either value.
          </p>
        </div>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left">
              <tr>
                <th className="px-3 py-2 font-medium">Person</th>
                <th className="px-3 py-2 font-medium">Internal identifier</th>
                <th className="px-3 py-2 font-medium">External identifiers</th>
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.id} className="border-t align-top">
                  <td className="px-3 py-3">
                    <p className="font-medium">{person.fullName}</p>
                    <p className="text-muted-foreground">
                      {person.email} · {ROLE_LABELS[person.role]}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <p className="font-mono text-xs">{person.internalIdentifier ?? "Missing"}</p>
                    <div className="mt-2 flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!person.internalIdentifier || pending}
                        onClick={() => {
                          if (!person.internalIdentifier) return
                          void navigator.clipboard.writeText(person.internalIdentifier)
                          toast.success("Copied.")
                        }}
                      >
                        Copy
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() =>
                          run(
                            () => regenerateInternalIdentifier(verticalId, person.id),
                            "Internal identifier replaced.",
                          )
                        }
                      >
                        Replace
                      </Button>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <ul className="mb-2 flex flex-col gap-1">
                      {person.externalIdentifiers.map((identifier) => (
                        <li key={identifier.id} className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs">{identifier.value}</span>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={pending}
                            onClick={() =>
                              run(
                                () => removeExternalIdentifier(verticalId, identifier.id),
                                "Identifier removed.",
                              )
                            }
                          >
                            Remove
                          </Button>
                        </li>
                      ))}
                    </ul>
                    <form
                      className="flex gap-2"
                      onSubmit={(event) => {
                        event.preventDefault()
                        const form = event.currentTarget
                        const value = String(new FormData(form).get("value") ?? "")
                        run(async () => {
                          const result = await addExternalIdentifier(verticalId, person.id, value)
                          if (result.ok) form.reset()
                          return result
                        }, "Identifier added.")
                      }}
                    >
                      <Input name="value" placeholder="Outside id" className="h-8" maxLength={80} />
                      <Button type="submit" size="sm" disabled={pending}>
                        Add
                      </Button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-lg font-semibold">API keys</h2>
          <p className="text-sm text-muted-foreground">
            Scopes are what the key can do. A master key can name anyone this vertical allows. A
            scoped key can name only the people you pick. The secret is shown once.
          </p>
        </div>
        <form
          className="flex max-w-xl flex-col gap-3 rounded-lg border p-4"
          onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const name = String(new FormData(form).get("name") ?? "")
            if (scopes.length === 0) {
              toast.error("Choose at least one scope.")
              return
            }
            startTransition(async () => {
              const result = await createApiKey(
                verticalId,
                name,
                master,
                master ? [] : selected,
                scopes,
              )
              if (!result.ok) {
                toast.error(result.error)
                return
              }
              form.reset()
              setMaster(true)
              setSelected([])
              setScopes([])
              setSecret(result.data.secret)
              router.refresh()
            })
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="api-key-name">Name</Label>
            <Input id="api-key-name" name="name" placeholder="Dialer" maxLength={80} required />
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">Scopes</legend>
            {API_SCOPES.map((scope) => (
              <label key={scope.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={scopes.includes(scope.id)}
                  onCheckedChange={(checked) => toggleScope(scope.id, checked === true)}
                />
                {scope.label}
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={master} onCheckedChange={(checked) => setMaster(checked === true)} />
            Master key
          </label>
          {!master ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium">People this key can act as</legend>
              {people.map((person) => (
                <label key={person.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={selected.includes(person.id)}
                    onCheckedChange={(checked) => togglePerson(person.id, checked === true)}
                  />
                  {person.fullName}
                </label>
              ))}
            </fieldset>
          ) : null}
          <Button type="submit" className="self-start" disabled={pending}>
            Create key
          </Button>
        </form>

        {keys.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {keys.map((key) => {
              const names = key.profileIds
                .map((id) => people.find((person) => person.id === id)?.fullName)
                .filter(Boolean)
              return (
                <li key={key.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                  <div>
                    <p className="font-medium">{key.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">{key.prefix}…</p>
                    <p className="text-xs text-muted-foreground">
                      {key.master ? "Master" : names.join(", ") || "No people"}
                      {" · "}
                      {key.scopes.length > 0
                        ? key.scopes
                            .map((scope) => API_SCOPES.find((item) => item.id === scope)?.label ?? scope)
                            .join(", ")
                        : "No scopes"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => run(() => deleteApiKey(verticalId, key.id), "Key deleted.")}
                  >
                    Delete
                  </Button>
                </li>
              )
            })}
          </ul>
        ) : null}
      </section>

      <Dialog open={secret !== null} onOpenChange={(open) => { if (!open) setSecret(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Copy this key</DialogTitle>
            <DialogDescription>
              This is the only time the full secret is shown. Store it now.
            </DialogDescription>
          </DialogHeader>
          <p className="break-all rounded-md bg-muted px-3 py-2 font-mono text-sm">{secret}</p>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                if (!secret) return
                void navigator.clipboard.writeText(secret)
                toast.success("Copied.")
              }}
            >
              Copy
            </Button>
            <Button type="button" variant="outline" onClick={() => setSecret(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
