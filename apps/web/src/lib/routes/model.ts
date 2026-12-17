export type MatchMode = "and" | "or"
export type RuleKind = "text" | "boolean" | "list"
export type RoutingValue = string | boolean | string[]

export type RouteRuleView = {
  id: string
  key: string
  value: RoutingValue
}

export type RouteTemplateView = {
  templateId: string
  priority: number
  matchMode: MatchMode
  rules: RouteRuleView[]
}

export type RouteView = {
  id: string
  name: string
  priority: number
  matchMode: MatchMode
  enabled: boolean
  rules: RouteRuleView[]
  templates: RouteTemplateView[]
}

const RULE_KEY = /^[a-z][a-z0-9_]{0,79}$/

export function matchMode(value: string): MatchMode {
  return value === "or" ? "or" : "and"
}

export function routingValue(value: unknown): RoutingValue | null {
  if (typeof value === "string") {
    const text = value.trim()
    return text ? text : null
  }
  if (typeof value === "boolean") return value
  if (Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string" && item.trim())) {
    return value.map((item) => item.trim())
  }
  return null
}

export function formatRoutingValue(value: RoutingValue) {
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (Array.isArray(value)) return value.join(", ")
  return value
}

export function formatRoutingBag(bag: unknown) {
  if (!bag || typeof bag !== "object" || Array.isArray(bag)) return ""
  return Object.entries(bag)
    .map(([key, value]) => {
      const parsed = routingValue(value)
      if (!parsed || !RULE_KEY.test(key)) return null
      return `${key}: ${formatRoutingValue(parsed)}`
    })
    .filter((item): item is string => Boolean(item))
    .join(" · ")
}

export function ruleKeyError(key: string) {
  const trimmed = key.trim()
  if (!RULE_KEY.test(trimmed)) {
    return "Rule keys use lowercase letters, numbers, and underscores."
  }
  return null
}

export function ruleValue(kind: RuleKind, raw: string): { ok: true; value: RoutingValue } | { ok: false; error: string } {
  if (kind === "boolean") {
    if (raw !== "true" && raw !== "false") return { ok: false, error: "Choose yes or no." }
    return { ok: true, value: raw === "true" }
  }
  if (kind === "text") {
    const text = raw.trim()
    if (!text || text.length > 200) return { ok: false, error: "Rule text must be 1 to 200 characters." }
    return { ok: true, value: text }
  }
  const items = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
  if (items.length < 1 || items.length > 20) return { ok: false, error: "A list must have 1 to 20 values." }
  if (items.some((item) => item.length > 200)) {
    return { ok: false, error: "Each list value must be 200 characters or fewer." }
  }
  return { ok: true, value: items }
}

export function assembleRoutes(input: {
  routes: { id: string; name: string; priority: number; match_mode: string; enabled: boolean }[]
  rules: { id: string; route_id: string; key: string; value: unknown; position: number }[]
  templates: { route_id: string; template_id: string; priority: number; match_mode: string }[]
  templateRules: {
    id: string
    route_id: string
    template_id: string
    key: string
    value: unknown
    position: number
  }[]
}): RouteView[] {
  return [...input.routes]
    .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name))
    .map((route) => ({
      id: route.id,
      name: route.name,
      priority: route.priority,
      matchMode: matchMode(route.match_mode),
      enabled: route.enabled,
      rules: input.rules
        .filter((rule) => rule.route_id === route.id)
        .sort((a, b) => a.position - b.position || a.key.localeCompare(b.key))
        .flatMap((rule) => {
          const value = routingValue(rule.value)
          return value ? [{ id: rule.id, key: rule.key, value }] : []
        }),
      templates: input.templates
        .filter((member) => member.route_id === route.id)
        .map((member) => ({
          templateId: member.template_id,
          priority: member.priority,
          matchMode: matchMode(member.match_mode),
          rules: input.templateRules
            .filter((rule) => rule.route_id === route.id && rule.template_id === member.template_id)
            .sort((a, b) => a.position - b.position || a.key.localeCompare(b.key))
            .flatMap((rule) => {
              const value = routingValue(rule.value)
              return value ? [{ id: rule.id, key: rule.key, value }] : []
            }),
        }))
        .sort((a, b) => b.priority - a.priority),
    }))
}
