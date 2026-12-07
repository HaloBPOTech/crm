export type ClientPaymentMethods = "card" | "bank" | "both" | "none"
export type ChargeStatus = "draft" | "due" | "processing" | "paid" | "void"
export type PaidVia = "stripe" | "manual"
export type PaidMethod = "card" | "bank" | "check" | "wire" | "cash" | "other"

export type AccountCharge = {
  id: string
  label: string
  amountCents: number
  status: ChargeStatus
  dueOn: string
  createdAt: string
  paidAt: string | null
  paidVia: PaidVia | null
  paidMethod: PaidMethod | null
  paidNote: string | null
}

export function dollarsToCents(input: string) {
  const trimmed = input.trim().replace(/[$,]/g, "")
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null
  const [whole, fraction = ""] = trimmed.split(".")
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 1_000_000_00) return null
  return cents
}

export function formatDollars(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100)
}

export function parseDueOn(input: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) return null
  const [year, month, day] = input.split("-").map(Number)
  if (!year || !month || !day) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return input
}

export function formatDueOn(value: string) {
  const parsed = parseDueOn(value)
  if (!parsed) return value
  const [year, month, day] = parsed.split("-").map(Number)
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)))
}

export function asClientPaymentMethods(value: string | null | undefined): ClientPaymentMethods {
  if (value === "card" || value === "bank" || value === "both" || value === "none") return value
  return "both"
}

export function clientPaymentMethodsLabel(methods: ClientPaymentMethods) {
  if (methods === "card") return "Card"
  if (methods === "bank") return "Bank"
  if (methods === "both") return "Card and bank"
  return "None"
}

export function clientPaymentDescription(methods: ClientPaymentMethods) {
  if (methods === "card") return "Pay by card. No card is stored here."
  if (methods === "bank") return "Pay by bank. A bank payment can take a few days to clear."
  if (methods === "both") return "Pay by card or bank. A bank payment can take a few days to clear. No card is stored here."
  return "Online payment is off. Pay another way, and the firm can mark it paid."
}

export function paidMethodLabel(method: PaidMethod | null) {
  if (method === "card") return "Card"
  if (method === "bank") return "Bank"
  if (method === "check") return "Check"
  if (method === "wire") return "Wire"
  if (method === "cash") return "Cash"
  if (method === "other") return "Other"
  return null
}

export function chargeStatusLabel(status: ChargeStatus, method: PaidMethod | null = null) {
  if (status === "draft") return "Draft"
  if (status === "due") return "Due"
  if (status === "processing") return "Bank payment processing"
  if (status === "paid") {
    const how = paidMethodLabel(method)
    return how ? `Paid · ${how}` : "Paid"
  }
  return "Void"
}

export function asChargeStatus(value: string): ChargeStatus {
  if (value === "draft" || value === "due" || value === "processing" || value === "paid" || value === "void") return value
  return "void"
}

export function asPaidVia(value: string | null): PaidVia | null {
  if (value === "stripe" || value === "manual") return value
  return null
}

export function asPaidMethod(value: string | null): PaidMethod | null {
  if (value === "card" || value === "bank" || value === "check" || value === "wire" || value === "cash" || value === "other") {
    return value
  }
  return null
}

export function asManualMethod(value: string): PaidMethod | null {
  if (value === "card" || value === "bank" || value === "check" || value === "wire" || value === "cash" || value === "other") {
    return value
  }
  return null
}
