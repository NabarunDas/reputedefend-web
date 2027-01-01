import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { calculateCombinedPrice, telloyaPlans } from "./pricing"
import {
  enquiryPreferenceToConnectionMethod,
  managedBusinessNumberAddon,
  managedBusinessNumberChargePence,
  managedBusinessNumberExhaustionCopy,
  managedBusinessNumberFreephoneCopy,
  parseConnectionQueryParam,
  telloyaManagedBusinessNumberEnabled,
  telloyaMonthlyTotalPence,
} from "./managed-business-number"

describe("Managed Business Number catalogue", () => {
  it("keeps the published add-on price and routing allowance", () => {
    expect(managedBusinessNumberAddon.monthlyPriceGbp).toBe(9.99)
    expect(managedBusinessNumberAddon.monthlyPricePence).toBe(999)
    expect(managedBusinessNumberAddon.routingMinutesPerPeriod).toBe(1000)
    expect(managedBusinessNumberAddon.quantityPerSubscription).toBe(1)
    expect(managedBusinessNumberExhaustionCopy).toMatch(/Once all included mobile routing minutes are exhausted/)
    expect(managedBusinessNumberExhaustionCopy).toMatch(/subject to your AI receptionist allowance/)
    expect(managedBusinessNumberExhaustionCopy).not.toMatch(/If you use all/)
    expect(managedBusinessNumberFreephoneCopy.question).toBe("Interested in an 0800 Freephone number?")
    expect(managedBusinessNumberFreephoneCopy.invitation).toMatch(/separate quote/)
    expect(managedBusinessNumberFreephoneCopy.boundary).toMatch(/not included/)
    expect(managedBusinessNumberFreephoneCopy.boundary).toMatch(/confirmed separately/)
    expect(managedBusinessNumberFreephoneCopy.boundary).not.toMatch(/standard entitlement|not promised on current Production|Provisioning, inbound tariff/)
    expect(managedBusinessNumberFreephoneCopy.boundary).not.toMatch(/\bis live\b|available now/i)
  })

  it("matches the agreed Basic, Growth and Pro validation table", () => {
    const basic = telloyaPlans.find(plan => plan.tier === "basic")!.monthlyPriceGbp!
    const growth = telloyaPlans.find(plan => plan.tier === "growth")!.monthlyPriceGbp!
    const pro = telloyaPlans.find(plan => plan.tier === "pro")!.monthlyPriceGbp!
    expect(calculateCombinedPrice(basic, 0)).toBe(49)
    expect(calculateCombinedPrice(basic, 0, true)).toBe(58.99)
    expect(calculateCombinedPrice(basic, 1, true)).toBe(68.98)
    expect(calculateCombinedPrice(growth, 0, true)).toBe(88.99)
    expect(calculateCombinedPrice(growth, 1, true)).toBe(98.98)
    expect(calculateCombinedPrice(pro, 0, true)).toBe(129.99)
    expect(calculateCombinedPrice(pro, 1, true)).toBe(139.98)
  })

  it("uses integer pence for the same totals", () => {
    expect(telloyaMonthlyTotalPence({ planAmountPence: 4900 })).toBe(4900)
    expect(telloyaMonthlyTotalPence({ planAmountPence: 4900, managedBusinessNumber: true })).toBe(5899)
    expect(telloyaMonthlyTotalPence({ planAmountPence: 4900, guardLocations: 1, managedBusinessNumber: true })).toBe(6898)
    expect(telloyaMonthlyTotalPence({ planAmountPence: 7900, managedBusinessNumber: true })).toBe(8899)
    expect(telloyaMonthlyTotalPence({ planAmountPence: 7900, guardLocations: 1, managedBusinessNumber: true })).toBe(9898)
    expect(telloyaMonthlyTotalPence({ planAmountPence: 12000, managedBusinessNumber: true })).toBe(12999)
    expect(telloyaMonthlyTotalPence({ planAmountPence: 12000, guardLocations: 1, managedBusinessNumber: true })).toBe(13998)
  })

  it("does not charge the add-on unless it is explicitly included", () => {
    expect(managedBusinessNumberChargePence(false)).toBe(0)
    expect(managedBusinessNumberChargePence(true)).toBe(999)
  })

  it("fails closed unless the release flag is exactly true", () => {
    expect(telloyaManagedBusinessNumberEnabled({})).toBe(false)
    expect(telloyaManagedBusinessNumberEnabled({ TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED: "TRUE" })).toBe(false)
    expect(telloyaManagedBusinessNumberEnabled({ TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED: "1" })).toBe(false)
    expect(telloyaManagedBusinessNumberEnabled({ TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED: "true" })).toBe(true)
  })

  it("does not evaluate the release flag inside a Telloya client component", () => {
    const walk = (directory: string): string[] => {
      const found: string[] = []
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name)
        if (entry.isDirectory()) found.push(...walk(path))
        else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) found.push(path)
      }
      return found
    }
    const leaking = ["app", "components"].flatMap(walk)
      .filter(file => !file.includes(".test."))
      .filter(file => {
        const source = readFileSync(file, "utf8")
        return /^(?:"use client"|'use client')/.test(source.trimStart())
          && /telloyaManagedBusinessNumberEnabled/.test(source)
      })
    expect(leaking).toEqual([])
  })

  it("maps enquiry URL preselection without treating it as a charge", () => {
    expect(parseConnectionQueryParam("managed")).toBe("managed")
    expect(parseConnectionQueryParam("existing")).toBe("existing")
    expect(parseConnectionQueryParam("unknown")).toBe("")
    expect(enquiryPreferenceToConnectionMethod("managed")).toBe("managed_business_number")
    expect(enquiryPreferenceToConnectionMethod("existing")).toBe("existing_forwarding")
    expect(enquiryPreferenceToConnectionMethod("unsure")).toBe("unknown")
    expect(enquiryPreferenceToConnectionMethod("")).toBe("unknown")
  })
})
