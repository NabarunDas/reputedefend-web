"use client"
import { formatGbpPence } from "@/lib/commercial/telloya-offer"

export type TelloyaGuardLocationOption = {
  id: string
  name: string
  operating?: boolean
}

export function telloyaAddonPreviewMinor(
  planAmountMinor: number | null,
  guardCount: number,
  guardUnitMinor: number,
  managedAmountMinor: number,
): number | null {
  if (planAmountMinor == null) return null
  return planAmountMinor
    + guardUnitMinor * Math.max(0, guardCount)
    + Math.max(0, managedAmountMinor)
}

export function telloyaGuardSummaryCopy(input: {
  selectedCount: number
  guardUnitMinor: number
  planAmountMinor: number | null
  managedAmountMinor: number
}): string {
  const count = Math.max(0, input.selectedCount)
  const guardAmount = input.guardUnitMinor * count
  const total = telloyaAddonPreviewMinor(
    input.planAmountMinor,
    count,
    input.guardUnitMinor,
    input.managedAmountMinor,
  )
  if (count === 0) {
    return total == null
      ? `Relaunch Guard is an optional add-on. 0 locations selected · not included.`
      : `Relaunch Guard is an optional add-on. 0 locations selected · not included. Subscription total ${formatGbpPence(total)}.`
  }
  const locationLabel = count === 1 ? "1 location" : `${count} locations`
  return total == null
    ? `Relaunch Guard selected for ${locationLabel} · ${formatGbpPence(guardAmount)}.`
    : `Relaunch Guard selected for ${locationLabel} · ${formatGbpPence(guardAmount)}. Subscription total ${formatGbpPence(total)}.`
}

export function TelloyaGuardLocationPicker({
  locations,
  selectedIds,
  onChange,
  disabled = false,
  guardUnitMinor,
  planAmountMinor,
  managedAmountMinor,
}: {
  locations: readonly TelloyaGuardLocationOption[]
  selectedIds: readonly string[]
  onChange: (ids: string[]) => void
  disabled?: boolean
  guardUnitMinor: number
  planAmountMinor: number | null
  managedAmountMinor: number
}) {
  const selected = new Set(selectedIds)

  function setIncluded(id: string, include: boolean) {
    if (include === selected.has(id)) return
    onChange(include ? [...selectedIds, id] : selectedIds.filter(current => current !== id))
  }

  return (
    <div className="telloya-guard-picker">
      <ul className="telloya-guard-locations">
        {locations.map(location => {
          const included = selected.has(location.id)
          const name = location.name || "Unnamed location"
          return (
            <li
              key={location.id}
              className={included ? "telloya-guard-location is-selected" : "telloya-guard-location"}
            >
              <div>
                <p className="telloya-guard-location-name">{name}</p>
                <p className="muted">
                  {included ? "Guard selected" : "Guard not selected"}
                  {location.operating ? " · Telloya operating location" : " · Guard-only (no extra receptionist)"}
                </p>
              </div>
              <div
                className="choice-toggle"
                role="radiogroup"
                aria-label={`Include ${name} in Relaunch Guard`}
              >
                <label className={included ? "is-selected" : undefined}>
                  <input
                    className="sr-only"
                    type="radio"
                    name={`guard-${location.id}`}
                    value="yes"
                    checked={included}
                    disabled={disabled}
                    onChange={() => setIncluded(location.id, true)}
                  />
                  Yes
                </label>
                <label className={!included ? "is-selected" : undefined}>
                  <input
                    className="sr-only"
                    type="radio"
                    name={`guard-${location.id}`}
                    value="no"
                    checked={!included}
                    disabled={disabled}
                    onChange={() => setIncluded(location.id, false)}
                  />
                  No
                </label>
              </div>
            </li>
          )
        })}
      </ul>
      <p className="telloya-guard-summary" role="status">
        {telloyaGuardSummaryCopy({
          selectedCount: selectedIds.length,
          guardUnitMinor,
          planAmountMinor,
          managedAmountMinor,
        })}
      </p>
    </div>
  )
}
