"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { createAccountCharge, markAccountChargePaid, releaseAccountCharge, removeAccountCharge } from "@/app/actions/charges"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  chargeStatusLabel,
  formatDollars,
  formatDueOn,
  type AccountCharge,
  type ClientPaymentMethods,
  type PaidMethod,
} from "@/lib/payments/money"

export function PaymentsPanel({
  accountId,
  canEdit,
  charges,
  paymentMethods,
}: {
  accountId: string
  canEdit: boolean
  charges: AccountCharge[]
  paymentMethods: ClientPaymentMethods
}) {
  const router = useRouter()
  const [label, setLabel] = useState("")
  const [amount, setAmount] = useState("")
  const [dueOn, setDueOn] = useState("")
  const [pending, setPending] = useState<string | null>(null)
  const [markingId, setMarkingId] = useState<string | null>(null)
  const [method, setMethod] = useState<PaidMethod>("check")
  const [note, setNote] = useState("")

  async function run(key: string, action: () => Promise<{ ok: boolean; error?: string }>) {
    setPending(key)
    const result = await action()
    setPending(null)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.refresh()
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border bg-card">
        <div className="border-b px-4 py-3">
          <h2 className="flex items-center gap-1.5 font-medium">
            Charges
            <InfoNote>
              {paymentMethods === "none"
                ? "Release a charge to show it in the client's account. Online payment is off. Mark paid when the money arrives another way."
                : paymentMethods === "card"
                  ? "Release a charge to show it in the client's account. Clients can pay by card. Mark paid when the money arrives another way."
                  : paymentMethods === "bank"
                    ? "Release a charge to show it in the client's account. Clients can pay by bank. Mark paid when the money arrives another way."
                    : "Release a charge to show it in the client's account. Clients can pay by card or bank. Mark paid when the money arrives another way."}
            </InfoNote>
          </h2>
        </div>
        {charges.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">No charges yet.</p>
        ) : (
          <ul className="divide-y">
            {charges.map((charge) => (
              <li key={charge.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium">{charge.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDollars(charge.amountCents)} · Due by {formatDueOn(charge.dueOn)} ·{" "}
                    {chargeStatusLabel(charge.status, charge.paidMethod)}
                    {charge.paidNote ? ` · ${charge.paidNote}` : ""}
                  </p>
                </div>
                {canEdit && (charge.status === "draft" || charge.status === "due") ? (
                  <div className="flex flex-col items-start gap-2 sm:items-end">
                    <div className="flex gap-2">
                      {charge.status === "draft" ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={pending === charge.id}
                          onClick={() => void run(charge.id, () => releaseAccountCharge(accountId, charge.id))}
                        >
                          Release
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pending === charge.id}
                          onClick={() => {
                            setMarkingId(markingId === charge.id ? null : charge.id)
                            setMethod("check")
                            setNote("")
                          }}
                        >
                          Mark paid
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={pending === charge.id}
                        onClick={() => void run(charge.id, () => removeAccountCharge(accountId, charge.id))}
                      >
                        {charge.status === "draft" ? "Remove" : "Void"}
                      </Button>
                    </div>
                    {charge.status === "due" && markingId === charge.id ? (
                      <form
                        className="flex flex-col gap-2 sm:flex-row sm:items-center"
                        onSubmit={(event) => {
                          event.preventDefault()
                          void run(`paid-${charge.id}`, async () => {
                            const result = await markAccountChargePaid(accountId, charge.id, method, note)
                            if (result.ok) setMarkingId(null)
                            return result
                          })
                        }}
                      >
                        <select
                          className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm"
                          value={method}
                          onChange={(event) => setMethod(event.target.value as PaidMethod)}
                        >
                          <option value="check">Check</option>
                          <option value="wire">Wire</option>
                          <option value="cash">Cash</option>
                          <option value="bank">Bank</option>
                          <option value="card">Card</option>
                          <option value="other">Other</option>
                        </select>
                        <Input value={note} placeholder="Note" onChange={(event) => setNote(event.target.value)} />
                        <Button type="submit" size="sm" disabled={pending === `paid-${charge.id}`}>
                          Save
                        </Button>
                      </form>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      {canEdit ? (
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault()
            void run("create", async () => {
              const result = await createAccountCharge(accountId, label, amount, dueOn)
              if (result.ok) {
                setLabel("")
                setAmount("")
                setDueOn("")
              }
              return result
            })
          }}
        >
          <label className="min-w-0 flex-1 space-y-1 text-sm">
            <span className="text-muted-foreground">Description</span>
            <Input value={label} placeholder="Resolution fee" onChange={(event) => setLabel(event.target.value)} />
          </label>
          <label className="w-full space-y-1 text-sm sm:w-36">
            <span className="text-muted-foreground">Amount</span>
            <Input
              value={amount}
              inputMode="decimal"
              placeholder="1500.00"
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <label className="w-full space-y-1 text-sm sm:w-40">
            <span className="text-muted-foreground">Due by</span>
            <Input type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
          </label>
          <Button type="submit" disabled={pending === "create"}>
            Add charge
          </Button>
        </form>
      ) : null}
      {paymentMethods === "none" ? (
        <p className="text-sm text-muted-foreground">
          Online payment is off. A released charge still shows in the client account, and it can be marked paid when the money arrives.
        </p>
      ) : null}
    </div>
  )
}
