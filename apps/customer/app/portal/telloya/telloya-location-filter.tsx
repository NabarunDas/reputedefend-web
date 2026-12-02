"use client"

import { usePathname, useSearchParams } from "next/navigation"
import type { TelloyaLocationOption } from "@/lib/portal/telloya/types"

export function TelloyaLocationFilter({
  locations,
  selected,
  basePath,
  hint,
}: {
  locations: TelloyaLocationOption[]
  selected: string | null
  basePath: string
  hint?: string
}) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const actionPath = pathname?.startsWith("/portal/telloya") ? pathname : basePath

  if (locations.length <= 1) {
    const only = locations[0]
    if (!only) return null
    return (
      <div className="telloya-location-bar is-single">
        <p className="telloya-location-current">
          <span className="telloya-location-label">Location</span>
          <span>{only.name}</span>
        </p>
        {hint ? <p className="telloya-location-hint">{hint}</p> : null}
      </div>
    )
  }

  const preserved = Array.from(searchParams?.entries() ?? []).filter(([key]) => key !== "location")

  return (
    <form
      className="telloya-location-bar"
      method="get"
      action={actionPath}
      onChange={event => {
        const form = event.currentTarget
        if (form instanceof HTMLFormElement) form.requestSubmit()
      }}
    >
      {preserved.map(([key, value]) => (
        <input key={`${key}:${value}`} type="hidden" name={key} value={value} />
      ))}
      <label className="telloya-location-field">
        <span className="telloya-location-label">Location</span>
        <select name="location" defaultValue={selected ?? locations[0]?.selector} aria-label="Location">
          {locations.map(location => (
            <option key={location.selector} value={location.selector}>
              {location.name}
            </option>
          ))}
        </select>
      </label>
      {hint ? <p className="telloya-location-hint">{hint}</p> : null}
      <noscript>
        <button type="submit" className="portal-button secondary">Show</button>
      </noscript>
    </form>
  )
}
