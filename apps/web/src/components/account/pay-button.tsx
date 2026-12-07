"use client"

import { useState } from "react"
import { toast } from "sonner"
import { startAccountPayment } from "@/app/actions/account-payments"
import { Button } from "@/components/ui/button"

export function PayButton({ chargeId, connected }: { chargeId: string; connected: boolean }) {
  const [pending, setPending] = useState(false)

  return (
    <Button
      type="button"
      disabled={!connected || pending}
      onClick={() => {
        setPending(true)
        void startAccountPayment(chargeId).then((result) => {
          if (!result.ok) {
            setPending(false)
            toast.error(result.error)
            return
          }
          window.location.assign(result.url)
        })
      }}
    >
      {pending ? "Opening payment" : "Pay"}
    </Button>
  )
}
