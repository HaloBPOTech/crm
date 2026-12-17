"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { formatDistanceToNow } from "date-fns"
import { flexRender } from "@tanstack/react-table"
import {
  getCoreRowModel,
  useLegacyTable,
  type LegacyColumnDef,
} from "@tanstack/react-table/legacy"
import { useEffect, useMemo, useState } from "react"
import { ArrowUpRight, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { deleteAccount, listAccounts, startDraft } from "@/app/actions/accounts"
import { ChoiceSelect } from "@/components/choice-select"
import { InfoNote } from "@/components/info-note"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { useWorkspace } from "@/stores/workspace"

type AccountRow = {
  id: string
  full_name: string
  phone: string
  email: string
  state: string
  status_id: string | null
  assignee_id: string | null
  vertical_id: string
  updated_at: string
  location: {
    latitude: number
    longitude: number
    precision: string | null
    label: string
  } | null
}

export function AccountList({
  verticalId,
  statuses,
  people,
  canEdit,
}: {
  verticalId: string
  statuses: { id: string; vertical_id: string; label: string }[]
  people: { id: string; full_name: string }[]
  canEdit: boolean
}) {
  const router = useRouter()
  const search = useWorkspace((state) => state.search)
  const setSearch = useWorkspace((state) => state.setSearch)
  const statusFilter = useWorkspace((state) => state.statusFilter)
  const setStatusFilter = useWorkspace((state) => state.setStatusFilter)
  const assigneeFilter = useWorkspace((state) => state.assigneeFilter)
  const setAssigneeFilter = useWorkspace((state) => state.setAssigneeFilter)
  const setVerticalId = useWorkspace((state) => state.setVerticalId)
  const [creating, setCreating] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<AccountRow | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (useWorkspace.getState().verticalId === verticalId) return
    setVerticalId(verticalId)
  }, [setVerticalId, verticalId])

  const accounts = useQuery({
    queryKey: ["accounts", verticalId],
    queryFn: async () => {
      const result = await listAccounts(verticalId)
      if (!result.ok) throw new Error(result.error)
      return result.data
    },
  })

  const statusName = useMemo(() => {
    return new Map(statuses.map((status) => [status.id, status.label]))
  }, [statuses])
  const personName = useMemo(() => {
    return new Map(people.map((person) => [person.id, person.full_name]))
  }, [people])

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return (accounts.data ?? []).filter((account) => {
      if (statusFilter && account.status_id !== statusFilter) return false
      if (assigneeFilter === "unassigned" && account.assignee_id) return false
      if (assigneeFilter && assigneeFilter !== "unassigned" && account.assignee_id !== assigneeFilter) {
        return false
      }
      if (!query) return true
      return [account.full_name, account.phone, account.email, account.state]
        .join(" ")
        .toLowerCase()
        .includes(query)
    })
  }, [accounts.data, assigneeFilter, search, statusFilter])

  const columns = useMemo<LegacyColumnDef<AccountRow>[]>(
    () => [
      {
        accessorKey: "full_name",
        header: "Name",
        cell: ({ row }) => (
          <span className="font-medium">{row.original.full_name || "Untitled account"}</span>
        ),
      },
      { accessorKey: "phone", header: "Phone" },
      { accessorKey: "state", header: "State" },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) =>
          (row.original.status_id && statusName.get(row.original.status_id)) ||
          "—",
      },
      {
        id: "assignee",
        header: "Assigned",
        cell: ({ row }) =>
          (row.original.assignee_id &&
            personName.get(row.original.assignee_id)) ||
          "Unassigned",
      },
      {
        id: "updated",
        header: "Updated",
        cell: ({ row }) =>
          formatDistanceToNow(new Date(row.original.updated_at), {
            addSuffix: true,
          }),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Link
              href={`/accounts/${row.original.id}`}
              aria-label={`Open ${row.original.full_name || "account"}`}
              className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
            >
              <ArrowUpRight />
            </Link>
            {canEdit ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Delete ${row.original.full_name || "account"}`}
                onClick={() => setPendingDelete(row.original)}
              >
                <Trash2 />
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [canEdit, personName, statusName],
  )

  const table = useLegacyTable({
    data: rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
  })

  const verticalStatuses = statuses.filter(
    (status) => status.vertical_id === verticalId,
  )

  async function onCreate() {
    setCreating(true)
    const result = await startDraft(verticalId)
    setCreating(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.push(`/accounts/draft/${result.data.id}`)
  }

  async function onDelete() {
    if (!pendingDelete) return
    setDeleting(true)
    const result = await deleteAccount(pendingDelete.id)
    setDeleting(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setPendingDelete(null)
    toast.success("Account deleted")
    await accounts.refetch()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
            Accounts
            <InfoNote>Start a draft with the basics, then confirm it to open the full account.</InfoNote>
          </h1>
        </div>
        {canEdit ? (
          <Button onClick={onCreate} disabled={creating}>
            {creating ? "Creating…" : "New account"}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name, phone, or state"
          className="h-10 sm:max-w-xs"
        />
        <ChoiceSelect
          value={statusFilter ?? "all"}
          onChange={(value) => setStatusFilter(value === "all" ? null : value)}
          placeholder="Status"
          options={[
            { value: "all", label: "All statuses" },
            ...verticalStatuses.map((status) => ({
              value: status.id,
              label: status.label,
            })),
          ]}
        />
        <ChoiceSelect
          value={assigneeFilter ?? "all"}
          onChange={(value) => setAssigneeFilter(value === "all" ? null : value)}
          placeholder="Assigned"
          options={[
            { value: "all", label: "All people" },
            { value: "unassigned", label: "Unassigned" },
            ...people.map((person) => ({
              value: person.id,
              label: person.full_name,
            })),
          ]}
        />
      </div>

      {accounts.isError ? (
        <p className="text-sm text-destructive">
          {(accounts.error as Error).message}
        </p>
      ) : null}

      <div className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  {accounts.isLoading
                    ? "Loading accounts…"
                    : "No accounts match."}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setPendingDelete(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this account?</DialogTitle>
            <DialogDescription>
              {pendingDelete?.full_name || "This account"} and its documents will
              be removed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setPendingDelete(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={onDelete}
            >
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
