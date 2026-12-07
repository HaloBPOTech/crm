import { redirect } from "next/navigation"

export default function SigningAdminRedirect() {
  redirect("/admin/integrations/signing")
}
