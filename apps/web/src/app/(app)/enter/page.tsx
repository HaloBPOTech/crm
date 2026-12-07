import { InfoNote } from "@/components/info-note"
import Link from "next/link"
import { redirect } from "next/navigation"
import { openVertical } from "@/app/actions/workspace"
import { isManager } from "@/lib/auth"
import { readWorkspace } from "@/lib/workspace"
import { Button } from "@/components/ui/button"

export default async function EnterPage() {
  const { profile, allowed } = await readWorkspace()
  if (profile.role === "sales" && allowed.length === 1) {
    redirect("/enter/use?next=/")
  }

  const manager = isManager(profile.role)

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <div>
        <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
          Choose a vertical
          <InfoNote>Home, accounts, and the team open after you pick one.</InfoNote>
        </h1>
      </div>
      {allowed.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {manager
            ? "There are no verticals yet."
            : "You are not on a vertical yet. An admin has to add you."}
        </p>
      ) : (
        <ul className="space-y-3">
          {allowed.map((vertical) => (
            <li
              key={vertical.id}
              className="flex flex-col gap-3 rounded-xl border bg-background p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="font-medium">{vertical.name}</p>
              <div className="flex gap-2">
                {manager ? (
                  <Button
                    variant="outline"
                    render={<Link href={`/admin/verticals/${vertical.id}`} />}
                  >
                    Configure
                  </Button>
                ) : null}
                <form action={openVertical}>
                  <input type="hidden" name="verticalId" value={vertical.id} />
                  <Button type="submit">Open</Button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
      {manager ? (
        <Link
          href="/admin"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          Open admin
        </Link>
      ) : null}
    </div>
  )
}