// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TelloyaGuardLocationPicker, telloyaGuardSummaryCopy } from "./telloya-guard-location-picker"

afterEach(() => cleanup())

describe("Telloya Guard location picker", () => {
  it("summarises count, Guard price and subscription total from catalogue amounts", () => {
    expect(telloyaGuardSummaryCopy({
      selectedCount: 0,
      guardUnitMinor: 999,
      planAmountMinor: 7900,
      managedAmountMinor: 0,
    })).toMatch(/0 locations selected · not included\. Subscription total £79\.00/)
    expect(telloyaGuardSummaryCopy({
      selectedCount: 2,
      guardUnitMinor: 999,
      planAmountMinor: 7900,
      managedAmountMinor: 999,
    })).toMatch(/2 locations · £19\.98\. Subscription total £108\.97/)
  })

  it("selects and deselects locations without adding Guard automatically", () => {
    const selected: string[] = []
    function View() {
      return (
        <TelloyaGuardLocationPicker
          locations={[
            { id: "loc-a", name: "Workshop", operating: true },
            { id: "loc-b", name: "Depot" },
          ]}
          selectedIds={selected}
          onChange={ids => {
            selected.splice(0, selected.length, ...ids)
          }}
          guardUnitMinor={999}
          planAmountMinor={7900}
          managedAmountMinor={0}
        />
      )
    }
    const view = render(<View />)
    expect(screen.getByText(/Guard not selected · Telloya operating location/)).toBeTruthy()
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Include Workshop in Relaunch Guard" })).getByRole("radio", { name: "Yes" }))
    view.rerender(<View />)
    expect(selected).toEqual(["loc-a"])
    expect(screen.getByText(/Guard selected · Telloya operating location/)).toBeTruthy()
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Include Workshop in Relaunch Guard" })).getByRole("radio", { name: "No" }))
    view.rerender(<View />)
    expect(selected).toEqual([])
  })
})
