import { appUrl } from "@/lib/crm"

export async function notifySigningMovedToPortal(email: string, agreementName: string) {
  const name = agreementName.trim() || "your agreement"
  if (!process.env.RESEND_API_KEY) {
    return { emailed: false, error: "Email is not set up, so the signer was not notified." }
  }
  const { Resend } = await import("resend")
  const resend = new Resend(process.env.RESEND_API_KEY)
  const { error } = await resend.emails.send({
    from: process.env.RESEND_FROM_EMAIL || "Solar Exit <onboarding@resend.dev>",
    to: email,
    subject: `Sign ${name} in your account`,
    text: `The email invite for ${name} is no longer active.\n\nSign in to your account and choose Sign now:\n\n${appUrl()}/account/login`,
  })
  if (error) return { emailed: false, error: "The signer could not be notified by email." }
  return { emailed: true, error: null }
}
