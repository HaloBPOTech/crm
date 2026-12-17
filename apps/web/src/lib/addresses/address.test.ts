import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  emptyAddress,
  formatAddress,
  geocodeUpdate,
  planAddressWrite,
  type StructuredAddress,
} from "./model.ts"
import { parseCensusMatch, parsePlaceAddress, parsePlaceSuggestions } from "./parse.ts"

const home: StructuredAddress = {
  addressLine1: "1 Main St",
  addressLine2: "",
  city: "Austin",
  state: "TX",
  postalCode: "78701",
  countryCode: "US",
}

describe("address formatting", () => {
  it("joins the lines that are filled in", () => {
    assert.equal(formatAddress({ ...home, addressLine2: "Apt 2" }), "1 Main St, Apt 2, Austin, TX 78701")
    assert.equal(formatAddress(emptyAddress()), "")
  })
})

describe("address writes", () => {
  it("keeps coordinates when only line 2 changes", () => {
    const plan = planAddressWrite(
      { generation: 3, status: "resolved" },
      home,
      { ...home, addressLine2: "Unit 4" },
    )
    assert.equal(plan.changed, true)
    assert.equal(plan.geocode, false)
    assert.equal(plan.clearCoordinates, false)
    assert.equal(plan.generation, 3)
    assert.equal(plan.status, "resolved")
  })

  it("clears coordinates when the street or city changes", () => {
    const street = planAddressWrite(
      { generation: 2, status: "resolved" },
      home,
      { ...home, addressLine1: "9 Oak Ave" },
    )
    const city = planAddressWrite(
      { generation: 2, status: "resolved" },
      home,
      { ...home, city: "Dallas" },
    )
    assert.equal(street.geocode, true)
    assert.equal(street.clearCoordinates, true)
    assert.equal(street.generation, 3)
    assert.equal(street.status, "pending")
    assert.equal(city.geocode, true)
    assert.equal(city.clearCoordinates, true)
    assert.equal(city.generation, 3)
  })

  it("does not geocode an unchanged address", () => {
    const plan = planAddressWrite({ generation: 2, status: "resolved" }, home, { ...home })
    assert.equal(plan.changed, false)
    assert.equal(plan.geocode, false)
    assert.equal(plan.generation, 2)
  })
})

describe("geocode results", () => {
  it("ignores a result from an older save", () => {
    assert.equal(
      geocodeUpdate(1, 2, { latitude: 30, longitude: -97, precision: "interpolated" }),
      null,
    )
  })

  it("stores a census match for the current save", () => {
    assert.deepEqual(geocodeUpdate(4, 4, { latitude: 30.2, longitude: -97.7, precision: "interpolated" }), {
      status: "resolved",
      latitude: 30.2,
      longitude: -97.7,
      provider: "census",
      precision: "interpolated",
    })
  })
})

describe("provider payloads", () => {
  it("reads only the suggestion text and place id", () => {
    const suggestions = parsePlaceSuggestions({
      suggestions: [
        {
          placePrediction: {
            placeId: "abc",
            text: { text: "1 Main St, Austin, TX" },
            location: { latitude: 1, longitude: 2 },
          },
        },
      ],
    })
    assert.deepEqual(suggestions, [{ id: "abc", label: "1 Main St, Austin, TX" }])
  })

  it("reads address lines and ignores coordinates on a place", () => {
    const address = parsePlaceAddress({
      location: { latitude: 30, longitude: -97 },
      addressComponents: [
        { longText: "1", shortText: "1", types: ["street_number"] },
        { longText: "Main Street", shortText: "Main St", types: ["route"] },
        { longText: "Austin", shortText: "Austin", types: ["locality"] },
        { longText: "Texas", shortText: "TX", types: ["administrative_area_level_1"] },
        { longText: "78701", shortText: "78701", types: ["postal_code"] },
        { longText: "United States", shortText: "US", types: ["country"] },
      ],
    })
    assert.deepEqual(address, {
      addressLine1: "1 Main Street",
      addressLine2: "",
      city: "Austin",
      state: "TX",
      postalCode: "78701",
      countryCode: "US",
    })
  })

  it("reads census longitude from x and latitude from y", () => {
    assert.deepEqual(
      parseCensusMatch({
        result: { addressMatches: [{ coordinates: { x: -97.7, y: 30.2 } }] },
      }),
      { latitude: 30.2, longitude: -97.7, precision: "interpolated" },
    )
    assert.equal(parseCensusMatch({ result: { addressMatches: [] } }), null)
  })
})
