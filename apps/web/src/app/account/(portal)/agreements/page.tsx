import { redirect } from "next/navigation"
import { AccountAgreements } from "@/components/account/account-views"
import { loadCustomerAccount } from "@/lib/account-portal"

export default async function CustomerAgreementsPage() {
  const account = await loadCustomerAccount()
  if (!account) redirect("/account/login")
  return <AccountAgreements account={account} />
}
