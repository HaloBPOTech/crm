import { canGeocode, type StructuredAddress } from "@/lib/addresses/model"
import { parseCensusMatch } from "@/lib/addresses/parse"

const CENSUS_URL = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"

export async function geocodeCensus(address: StructuredAddress) {
  if (!canGeocode(address)) return null
  const query = [address.addressLine1, address.city, address.state, address.postalCode]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ")
  const url = new URL(CENSUS_URL)
  url.searchParams.set("address", query)
  url.searchParams.set("benchmark", "Public_AR_Current")
  url.searchParams.set("format", "json")
  const response = await fetch(url)
  if (!response.ok) return null
  return parseCensusMatch(await response.json())
}
