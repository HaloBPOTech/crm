"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { deleteTeamMember, saveTeamMember } from "@/app/actions/admin"
import { ChoiceSelect } from "@/components/choice-select"
import { InfoNote } from "@/components/info-note"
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
import { ROLE_LABELS } from "@/lib/crm"
import type { UserRole } from "@/lib/database.types"
import type { TeamModel } from "@/lib/team-model"

type Tier = { id: string; name: string; rank: number }
type Vertical = { id: string; name: string }
type Person = {
  id: string
  full_name: string
  email: string
  role: UserRole
  sales_tier_id: string | null
  reports_to: string | null
  team_lead: boolean
  verticalIds: string[]
}

const emptyForm = {
  id: undefined as string | undefined,
  fullName: "",
  email: "",
  password: "",
  role: "sales" as UserRole,
  salesTierId: null as string | null,
  reportsTo: null as string | null,
  teamLead: false,
  verticalIds: [] as string[],
}

export function TeamManager({
  people,
  tiers,
  verticals,
  serviceRoleReady,
  actorRole,
  activeVerticalId,
  teamModel,
  heading = "Team",
  lede = "Roles decide what someone can open. Sales tiers decide whose accounts they can see.",
  variant = "tree",
}: {
  people: Person[]
  tiers: Tier[]
  verticals: Vertical[]
  serviceRoleReady: boolean
  actorRole: UserRole
  activeVerticalId: string | null
  teamModel: TeamModel
  heading?: string
  lede?: string
  variant?: "tree" | "roster"
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [pending, setPending] = useState(false)
  const orderedTiers = [...tiers].sort((a, b) => a.rank - b.rank)
  const topRank = orderedTiers[0]?.rank
  const selectedTier = orderedTiers.find((tier) => tier.id === form.salesTierId)
  const teams = teamModel === "teams"
  const managers = people.filter((person) => {
    if (person.role !== "sales" || person.id === form.id) return false
    if (teams) return person.team_lead
    const tier = orderedTiers.find((item) => item.id === person.sales_tier_id)
    if (!tier || !selectedTier) return false
    return tier.rank < selectedTier.rank
  })

  const grouped = useMemo(() => {
    return orderedTiers.map((tier) => ({
      tier,
      people: people.filter((person) => person.sales_tier_id === tier.id),
    }))
  }, [orderedTiers, people])

  const sales = people.filter((person) => person.role === "sales")

  const others = people.filter((person) => person.role !== "sales")

  function openCreate() {
    setForm({
      ...emptyForm,
      salesTierId: teams ? null : orderedTiers.at(-1)?.id ?? null,
      verticalIds: activeVerticalId ? [activeVerticalId] : [],
    })
    setOpen(true)
  }

  function openEdit(person: Person) {
    setForm({
      id: person.id,
      fullName: person.full_name,
      email: person.email,
      password: "",
      role: person.role,
      salesTierId: person.sales_tier_id,
      reportsTo: person.reports_to,
      teamLead: person.team_lead,
      verticalIds: person.verticalIds,
    })
    setOpen(true)
  }

  async function onSave(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    const result = await saveTeamMember({
      id: form.id,
      fullName: form.fullName,
      email: form.email,
      password: form.password || undefined,
      role: form.role,
      salesTierId: form.salesTierId,
      reportsTo: teams || selectedTier?.rank !== topRank ? form.reportsTo : null,
      teamLead: form.role === "sales" ? form.teamLead : false,
      verticalIds: form.verticalIds,
    })
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setOpen(false)
    router.refresh()
  }

  async function onDelete() {
    if (!form.id) return
    setPending(true)
    const result = await deleteTeamMember(form.id)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setOpen(false)
    router.refresh()
  }

  const roleOptions = (
    ["sales", "accounting", "admin", "super_admin"] as UserRole[]
  ).filter((role) => actorRole === "super_admin" || role !== "super_admin")

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
            {heading}
            <InfoNote>{lede}</InfoNote>
          </h1>
        </div>
        <Button onClick={openCreate}>Add person</Button>
      </div>

      {!serviceRoleReady ? (
        <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
          Creating logins needs SUPABASE_SECRET_KEY in the environment.
        </p>
      ) : null}

      {variant === "roster" ? (
        <ul className="space-y-3">
          {people.length === 0 ? (
            <li className="text-sm text-muted-foreground">No one yet.</li>
          ) : (
            people.map((person) => (
              <li key={person.id}>
                <RosterRow
                  person={person}
                  verticals={verticals}
                  tiers={orderedTiers}
                  teams={teams}
                  onEdit={openEdit}
                />
              </li>
            ))
          )}
        </ul>
      ) : (
        <div className="space-y-5">
          {teams ? (
            <section className="space-y-2">
              <h2 className="text-sm font-medium">Sales</h2>
              {sales.length === 0 ? (
                <p className="text-sm text-muted-foreground">No sales people yet.</p>
              ) : (
                sales.map((person) => (
                  <PersonRow key={person.id} person={person} people={people} teams onEdit={openEdit} />
                ))
              )}
            </section>
          ) : (
            grouped.map(({ tier, people: members }) => (
              <section key={tier.id} className="space-y-2">
                <h2 className="text-sm font-medium">{tier.name}</h2>
                {members.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nobody on this tier yet.</p>
                ) : (
                  members.map((person) => (
                    <PersonRow key={person.id} person={person} people={people} onEdit={openEdit} />
                  ))
                )}
              </section>
            ))
          )}
          <section className="space-y-2">
            <h2 className="text-sm font-medium">Admin and accounting</h2>
            {others.length === 0 ? (
              <p className="text-sm text-muted-foreground">No one yet.</p>
            ) : (
              others.map((person) => (
                <PersonRow key={person.id} person={person} people={people} onEdit={openEdit} />
              ))
            )}
          </section>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit person" : "Add person"}</DialogTitle>
            <DialogDescription>
              {teams
                ? "Sales people report to a team lead. Everyone else uses their role only."
                : "Sales users need a tier. Everyone else uses their role only."}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={onSave}>
            <div className="space-y-2">
              <Label htmlFor="member-name">Name</Label>
              <Input
                id="member-name"
                value={form.fullName}
                onChange={(event) =>
                  setForm({ ...form, fullName: event.target.value })
                }
                required
                className="h-10"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="member-email">Email</Label>
              <Input
                id="member-email"
                type="email"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
                required
                className="h-10"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="member-password">
                {form.id ? "New password" : "Password"}
              </Label>
              <Input
                id="member-password"
                type="text"
                value={form.password}
                onChange={(event) =>
                  setForm({ ...form, password: event.target.value })
                }
                placeholder={form.id ? "Leave blank to keep the current password" : ""}
                required={!form.id}
                minLength={form.id ? undefined : 8}
                className="h-10"
              />
            </div>
            <div className="space-y-2">
              <Label>Role</Label>
              <ChoiceSelect
                value={form.role}
                onChange={(role) =>
                  setForm({
                    ...form,
                    role: role as UserRole,
                    salesTierId: role === "sales" ? form.salesTierId : null,
                    reportsTo: role === "sales" ? form.reportsTo : null,
                  })
                }
                placeholder="Role"
                options={roleOptions.map((role) => ({
                  value: role,
                  label: ROLE_LABELS[role],
                }))}
              />
            </div>
            {form.role === "sales" ? (
              teams ? (
                <>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={form.teamLead}
                      onCheckedChange={(checked) =>
                        setForm({ ...form, teamLead: checked === true })
                      }
                    />
                    Team lead
                  </label>
                  <div className="space-y-2">
                    <Label>Reports to</Label>
                    <ChoiceSelect
                      value={form.reportsTo ?? "none"}
                      onChange={(reportsTo) =>
                        setForm({ ...form, reportsTo: reportsTo === "none" ? null : reportsTo })
                      }
                      placeholder="Team lead"
                      options={[
                        { value: "none", label: "No one" },
                        ...managers.map((person) => ({
                          value: person.id,
                          label: person.full_name,
                        })),
                      ]}
                    />
                  </div>
                </>
              ) : (
              <>
                <div className="space-y-2">
                  <Label>Tier</Label>
                  <ChoiceSelect
                    value={form.salesTierId}
                    onChange={(salesTierId) =>
                      setForm({ ...form, salesTierId, reportsTo: null })
                    }
                    placeholder="Tier"
                    options={orderedTiers.map((tier) => ({
                      value: tier.id,
                      label: tier.name,
                    }))}
                  />
                </div>
                {selectedTier && selectedTier.rank !== topRank ? (
                  <div className="space-y-2">
                    <Label>Reports to</Label>
                    <ChoiceSelect
                      value={form.reportsTo}
                      onChange={(reportsTo) => setForm({ ...form, reportsTo })}
                      placeholder="Manager"
                      options={managers.map((person) => ({
                        value: person.id,
                        label: person.full_name,
                      }))}
                    />
                  </div>
                ) : null}
              </>
              )
            ) : null}
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Verticals</legend>
              {verticals.map((vertical) => (
                <label key={vertical.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.verticalIds.includes(vertical.id)}
                    onCheckedChange={(checked) => {
                      setForm({
                        ...form,
                        verticalIds:
                          checked === true
                            ? [...form.verticalIds, vertical.id]
                            : form.verticalIds.filter((id) => id !== vertical.id),
                      })
                    }}
                  />
                  {vertical.name}
                </label>
              ))}
            </fieldset>
            <DialogFooter>
              {form.id ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={onDelete}
                >
                  Remove
                </Button>
              ) : null}
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function RosterRow({
  person,
  verticals,
  tiers,
  teams,
  onEdit,
}: {
  person: Person
  verticals: Vertical[]
  tiers: Tier[]
  teams: boolean
  onEdit: (person: Person) => void
}) {
  const tier = tiers.find((item) => item.id === person.sales_tier_id)
  const places = verticals.filter((vertical) => person.verticalIds.includes(vertical.id))
  const countLabel = places.length === 1 ? "1 vertical" : `${places.length} verticals`

  return (
    <button
      type="button"
      onClick={() => onEdit(person)}
      className="w-full rounded-xl border bg-background px-4 py-3 text-left hover:bg-muted/50"
    >
      <span className="flex items-start justify-between gap-3">
        <span>
          <span className="block text-sm font-medium">{person.full_name}</span>
          <span className="block text-xs text-muted-foreground">{person.email}</span>
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {ROLE_LABELS[person.role]} · {countLabel}
        </span>
      </span>
      {places.length === 0 ? (
        <span className="mt-2 block text-sm text-muted-foreground">Not on a vertical</span>
      ) : (
        <ul className="mt-2 space-y-1">
          {places.map((vertical) => (
            <li key={vertical.id} className="text-sm">
              {vertical.name}
              {person.role === "sales"
                ? teams
                  ? ` · ${person.team_lead ? "Team lead" : "Sales"}`
                  : ` · ${tier?.name ?? "No tier"}`
                : ""}
            </li>
          ))}
        </ul>
      )}
    </button>
  )
}

function PersonRow({
  person,
  people,
  teams = false,
  onEdit,
}: {
  person: Person
  people: Person[]
  teams?: boolean
  onEdit: (person: Person) => void
}) {
  const manager = people.find((item) => item.id === person.reports_to)
  const salesLabel = teams
    ? person.team_lead
      ? "Team lead"
      : "Sales"
    : null
  return (
    <button
      type="button"
      onClick={() => onEdit(person)}
      className="flex w-full items-center justify-between rounded-xl border bg-background px-3 py-3 text-left hover:bg-muted/50"
    >
      <span>
        <span className="block text-sm font-medium">{person.full_name}</span>
        <span className="block text-xs text-muted-foreground">{person.email}</span>
      </span>
      <span className="text-xs text-muted-foreground">
        {person.role === "sales"
          ? [salesLabel, manager ? `Reports to ${manager.full_name}` : teams ? "No one above" : "Top of the tree"]
              .filter(Boolean)
              .join(" · ")
          : ROLE_LABELS[person.role]}
      </span>
    </button>
  )
}
