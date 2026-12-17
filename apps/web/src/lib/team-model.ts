export type TeamModel = "tiers" | "teams"

export function teamModel(value: string | null | undefined): TeamModel {
  return value === "teams" ? "teams" : "tiers"
}
