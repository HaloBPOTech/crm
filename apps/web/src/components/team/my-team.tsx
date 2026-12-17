"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { LayoutList, Network } from "lucide-react"
import { toast } from "sonner"
import { createDirectReport, setDirectTeamLead } from "@/app/actions/team"
import { OrgChart } from "@/components/admin/org-chart"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

type TeamView = "list" | "chart"

type Person = {
  id: string
  fullName: string
  email: string
  teamLead: boolean
  reportsTo: string | null
}

export function MyTeam({ viewerId, people }: { viewerId: string; people: Person[] }) {
  const [view, setView] = useState<TeamView>("list")
  const me = people.find((person) => person.id === viewerId)
  const directs = people.filter((person) => person.reportsTo === viewerId)

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
          My team
          <InfoNote>
            You can add people who report directly to you. If one of them is a team lead, their team is theirs. You can still see everyone under you.
          </InfoNote>
        </h1>
        <TeamViewToggle value={view} onChange={setView} />
      </div>
      {view === "chart" ? (
        <OrgChart
          embedded
          lockedVerticalId="mine"
          description=""
          emptyLabel="No one reports to you yet."
          verticals={[{ id: "mine", name: "My team" }]}
          tiers={[]}
          people={people.map((person) => ({
            id: person.id,
            fullName: person.fullName,
            email: person.email,
            salesTierId: null,
            reportsTo: person.reportsTo,
            verticalIds: ["mine"],
          }))}
        />
      ) : null}
      {view === "list" ? (
        <>
          <section className="rounded-xl border bg-background px-4 py-3">
            <p className="text-sm font-medium">{me?.fullName ?? "You"}</p>
            <p className="text-xs text-muted-foreground">{me?.email}</p>
          </section>
          <section className="space-y-3">
            <h2 className="text-sm font-medium">Your team</h2>
            {directs.length === 0 ? (
              <p className="text-sm text-muted-foreground">No one reports to you yet.</p>
            ) : (
              <ul className="space-y-3">
                {directs.map((person) => (
                  <DirectReport key={person.id} person={person} people={people} />
                ))}
              </ul>
            )}
          </section>
          <AddPerson />
        </>
      ) : null}
    </div>
  )
}

function TeamViewToggle({
  value,
  onChange,
}: {
  value: TeamView
  onChange: (value: TeamView) => void
}) {
  const options = [
    { value: "list" as const, label: "List", icon: LayoutList },
    { value: "chart" as const, label: "Chart", icon: Network },
  ]
  return (
    <div role="group" aria-label="Team view" className="inline-flex shrink-0 rounded-lg bg-muted p-0.5">
      {options.map((option) => {
        const selected = value === option.value
        const Icon = option.icon
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium",
              selected
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3.5" />
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

function DirectReport({ person, people }: { person: Person; people: Person[] }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const nested = people.filter((item) => item.reportsTo === person.id)

  async function onToggle(checked: boolean) {
    setPending(true)
    const result = await setDirectTeamLead(person.id, checked)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.refresh()
  }

  return (
    <li className="rounded-xl border bg-background px-4 py-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium">{person.fullName}</p>
          <p className="text-xs text-muted-foreground">{person.email}</p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={person.teamLead}
            disabled={pending}
            onCheckedChange={(checked) => void onToggle(checked === true)}
          />
          Team lead
        </label>
      </div>
      {nested.length > 0 ? <Nested people={people} parentId={person.id} /> : null}
    </li>
  )
}

function Nested({ people, parentId }: { people: Person[]; parentId: string }) {
  const children = people.filter((person) => person.reportsTo === parentId)
  if (children.length === 0) return null
  return (
    <ul className="mt-3 space-y-2 border-l pl-4">
      {children.map((person) => (
        <li key={person.id}>
          <p className="text-sm">{person.fullName}</p>
          <p className="text-xs text-muted-foreground">
            {person.email}
            {person.teamLead ? " · Team lead" : ""}
          </p>
          <Nested people={people} parentId={person.id} />
        </li>
      ))}
    </ul>
  )
}

function AddPerson() {
  const router = useRouter()
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [teamLead, setTeamLead] = useState(false)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setPending(true)
    const result = await createDirectReport({ fullName, email, password, teamLead })
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setFullName("")
    setEmail("")
    setPassword("")
    setTeamLead(false)
    toast.success("Person added")
    router.refresh()
  }

  return (
    <form className="space-y-3 rounded-xl border bg-card p-4" onSubmit={(event) => void onSubmit(event)}>
      <h2 className="text-sm font-medium">Add person</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="team-name">Name</Label>
          <Input id="team-name" value={fullName} onChange={(event) => setFullName(event.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="team-email">Email</Label>
          <Input
            id="team-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="team-password">Password</Label>
          <Input
            id="team-password"
            type="text"
            value={password}
            minLength={8}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <Checkbox checked={teamLead} onCheckedChange={(checked) => setTeamLead(checked === true)} />
          Team lead
        </label>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Adding" : "Add person"}
      </Button>
    </form>
  )
}
