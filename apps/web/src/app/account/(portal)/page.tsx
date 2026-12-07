import { redirect } from "next/navigation"
import { AccountHome } from "@/components/account/account-views"
import { loadCustomerAccount } from "@/lib/account-portal"

export default async function CustomerAccountPage() {
  const account = await loadCustomerAccount()
  if (!account) redirect("/account/login")
  return <AccountHome account={account} />
}
