import { redirect } from "next/navigation"
import { AccountShell } from "@/components/account/account-shell"
import { loadCustomerAccount } from "@/lib/account-portal"

export default async function CustomerAccountLayout({ children }: { children: React.ReactNode }) {
  const account = await loadCustomerAccount()
  if (!account) redirect("/account/login")
  return <AccountShell account={account}>{children}</AccountShell>
}
