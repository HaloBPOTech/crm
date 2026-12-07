import { redirect } from "next/navigation"
import { AccountDocuments } from "@/components/account/account-views"
import { loadCustomerAccount } from "@/lib/account-portal"

export default async function CustomerDocumentsPage() {
  const account = await loadCustomerAccount()
  if (!account) redirect("/account/login")
  return <AccountDocuments account={account} />
}
