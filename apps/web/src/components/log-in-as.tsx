"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { UserRound } from "lucide-react"
import { toast } from "sonner"
import {
  listImpersonationTargets,
  startImpersonation,
  type ImpersonationPerson,
} from "@/app/actions/impersonation"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

export function LogInAs() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [people, setPeople] = useState<ImpersonationPerson[]>([])
  const [loading, setLoading] = useState(false)
  const [pendingId, setPendingId] = useState<string | null>(null)

  async function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) return
    setLoading(true)
    const result = await listImpersonationTargets()
    setLoading(false)
    if (!result.ok) {
      toast.error(result.error)
      setPeople([])
      return
    }
    setPeople(result.people)
  }

  async function choose(person: ImpersonationPerson) {
    setPendingId(person.id)
    const result = await startImpersonation(person.id)
    setPendingId(null)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setOpen(false)
    router.push("/")
    router.refresh()
  }

  const needle = query.trim().toLowerCase()
  const visible = people.filter((person) => {
    if (!needle) return true
    return (
      person.fullName.toLowerCase().includes(needle) ||
      person.email.toLowerCase().includes(needle) ||
      person.roleLabel.toLowerCase().includes(needle) ||
      (person.tierName ?? "").toLowerCase().includes(needle)
    )
  })

  return (
    <>
      <button
        type="button"
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted"
        onClick={() => onOpenChange(true)}
      >
        <UserRound className="size-4 text-muted-foreground" />
        Log in as
      </button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Log in as</DialogTitle>
            <DialogDescription>
              Pick someone in this company. You will see what they see, and you can return to your own account at any time.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search people"
            aria-label="Search people"
            className="h-10"
          />
          <div className="max-h-80 overflow-y-auto rounded-xl border">
            {loading ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">Loading people…</p>
            ) : visible.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">No one matches.</p>
            ) : (
              <ul className="divide-y">
                {visible.map((person) => (
                  <li key={person.id}>
                    <button
                      type="button"
                      className="flex w-full flex-col items-start gap-0.5 px-4 py-3 text-left hover:bg-muted disabled:opacity-50"
                      disabled={pendingId !== null}
                      onClick={() => choose(person)}
                    >
                      <span className="text-sm font-medium">
                        {pendingId === person.id ? "Switching…" : person.fullName}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {person.tierName ? `${person.tierName} · ${person.roleLabel}` : person.roleLabel}
                        {" · "}
                        {person.email}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
