import { redirect } from "next/navigation"
import { confirmAccountPayment } from "@/app/actions/account-payments"
import { AccountPayments } from "@/components/account/account-views"
import { loadCustomerAccount } from "@/lib/account-portal"

export default async function CustomerPaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>
}) {
  const { session_id: sessionId } = await searchParams
  if (sessionId) await confirmAccountPayment(sessionId)
  const account = await loadCustomerAccount()
  if (!account) redirect("/account/login")
  return <AccountPayments account={account} />
}
