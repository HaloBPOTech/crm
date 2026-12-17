"use client"

import { useEffect, useRef, useState } from "react"
import { isApproximatePrecision } from "@/lib/addresses/model"

type Place = {
  id: string
  label: string
  latitude: number | null
  longitude: number | null
  precision: string | null
}

type GoogleMaps = {
  maps: {
    Map: new (element: HTMLElement, options: Record<string, unknown>) => GoogleMap
    Marker: new (options: Record<string, unknown>) => GoogleMarker
    LatLngBounds: new () => { extend: (point: { lat: number; lng: number }) => void }
  }
}

type GoogleMap = {
  fitBounds: (bounds: object) => void
  setCenter: (point: { lat: number; lng: number }) => void
  setZoom: (zoom: number) => void
}

type GoogleMarker = {
  setMap: (map: GoogleMap | null) => void
  addListener: (event: string, handler: () => void) => void
}

const loaders = new Map<string, Promise<void>>()

function browserKey() {
  return process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY?.trim() || ""
}

function loadMaps(key: string) {
  const cached = loaders.get(key)
  if (cached) return cached
  const promise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-google-maps]")
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true })
      existing.addEventListener("error", () => reject(new Error("map")), { once: true })
      if ((window as unknown as { google?: GoogleMaps }).google?.maps) resolve()
      return
    }
    const script = document.createElement("script")
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}`
    script.async = true
    script.dataset.googleMaps = "true"
    script.onload = () => resolve()
    script.onerror = () => reject(new Error("map"))
    document.head.appendChild(script)
  })
  loaders.set(key, promise)
  return promise
}

export function LocationMap({
  places,
  onSelect,
  showDetails = true,
}: {
  places: Place[]
  onSelect?: (id: string) => void
  showDetails?: boolean
}) {
  const located = places.filter(
    (place): place is Place & { latitude: number; longitude: number } =>
      place.latitude != null && place.longitude != null,
  )
  const node = useRef<HTMLDivElement>(null)
  const select = useRef(onSelect)
  const points = useRef(located)
  const [failed, setFailed] = useState(false)
  const key = browserKey()
  const markerKey = located.map((place) => `${place.id}:${place.latitude}:${place.longitude}`).join("|")

  useEffect(() => {
    select.current = onSelect
    points.current = located
  }, [located, onSelect])

  useEffect(() => {
    const current = points.current
    if (!key || !node.current || current.length === 0) return
    let cancelled = false
    const markers: GoogleMarker[] = []
    void loadMaps(key)
      .then(() => {
        if (cancelled || !node.current) return
        const google = (window as unknown as { google?: GoogleMaps }).google
        if (!google?.maps) {
          setFailed(true)
          return
        }
        const map = new google.maps.Map(node.current, {
          center: { lat: current[0].latitude, lng: current[0].longitude },
          zoom: 14,
          mapTypeControl: false,
          streetViewControl: false,
        })
        const bounds = new google.maps.LatLngBounds()
        for (const place of current) {
          const position = { lat: place.latitude, lng: place.longitude }
          bounds.extend(position)
          const marker = new google.maps.Marker({ map, position, title: place.label })
          markers.push(marker)
          marker.addListener("click", () => select.current?.(place.id))
        }
        if (current.length === 1) {
          map.setCenter({ lat: current[0].latitude, lng: current[0].longitude })
          map.setZoom(15)
        } else {
          map.fitBounds(bounds)
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
      for (const marker of markers) marker.setMap(null)
    }
  }, [key, markerKey])

  if (places.length === 0) return null

  return (
    <div className="space-y-3">
      {located.length === 0 ? (
        <p className="text-sm text-muted-foreground">This address does not have a map location yet.</p>
      ) : key && !failed ? (
        <div ref={node} className="h-72 w-full overflow-hidden rounded-xl border" />
      ) : (
        <p className="text-sm text-muted-foreground">
          {failed ? "The map could not be loaded." : "A browser map key is not set."}
        </p>
      )}
      <ul className="space-y-2 text-sm">
        {showDetails
          ? places.map((place) => {
          const approximate = place.latitude != null && isApproximatePrecision(place.precision)
          const href =
            place.latitude != null && place.longitude != null
              ? `https://www.google.com/maps/search/?api=1&query=${place.latitude},${place.longitude}`
              : null
          return (
            <li key={place.id}>
              <p>{place.label || "Address"}</p>
              {approximate ? <p className="text-muted-foreground">Approximate location</p> : null}
              {href ? (
                <a className="text-muted-foreground underline" href={href} target="_blank" rel="noopener noreferrer">
                  Open in Maps
                </a>
              ) : null}
            </li>
          )
        })
          : null}
      </ul>
    </div>
  )
}
