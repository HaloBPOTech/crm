import { redirect } from "next/navigation"
import { AccountInformation } from "@/components/account/account-views"
import { loadCustomerAccount } from "@/lib/account-portal"

export default async function CustomerInformationPage() {
  const account = await loadCustomerAccount()
  if (!account) redirect("/account/login")
  return <AccountInformation account={account} />
}