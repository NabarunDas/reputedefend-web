/**
 * Managed Business Number connection methods and release control.
 *
 * Prices live in pricing.ts. Enquiry interest is not a charge. Admin
 * commercial selection is separate from the customer's enquiry preference.
 */

import {
  formatGbpPrice,
  managedBusinessNumberAddon as catalogueAddon,
  relaunchGuardAddon,
} from "./pricing"

export const TELLOYA_MANAGED_BUSINESS_NUMBER_FLAG = "TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED"

export type TelloyaConnectionMethod = "existing_forwarding" | "managed_business_number" | "unknown"

export type TelloyaEnquiryConnectionPreference = "existing" | "managed" | "unsure" | ""
export type TelloyaEnquiryForwardingSupport = "yes" | "no" | "unsure" | ""

export const telloyaConnectionMethods = ["existing_forwarding", "managed_business_number", "unknown"] as const
export const telloyaEnquiryConnectionPreferences = ["existing", "managed", "unsure", ""] as const
export const telloyaEnquiryForwardingSupportValues = ["yes", "no", "unsure", ""] as const

export const managedBusinessNumberAddon = {
  ...catalogueAddon,
  monthlyPricePence: Math.round(catalogueAddon.monthlyPriceGbp * 100),
  quantityPerSubscription: 1,
  enquireHref: "/enquire?connection=managed",
} as const

export const managedBusinessNumberExhaustionCopy =
  "Once all included mobile routing minutes are exhausted, incoming calls go directly to your Telloya AI receptionist for the remainder of your billing period, subject to your AI receptionist allowance."

export const managedBusinessNumberAdvertiseCopy =
  "Callers must dial the new managed business number to benefit from Telloya's routing. Calls made directly to the original mobile are not intercepted."

export const managedBusinessNumberFreephoneCopy = {
  question: "Interested in an 0800 Freephone number?",
  invitation: "Ask us to check availability and prepare an individual quote.",
  boundary:
    `An 0800 or freephone number is not included in the ${formatGbpPrice(catalogueAddon.monthlyPriceGbp)} Managed Business Number add-on, is not a standard entitlement, and is not promised on current Production. Provisioning, inbound tariff, routing and availability still need to be confirmed.`,
} as const

/**
 * Fail-closed public release control. Exactly "true" enables Managed Business
 * Number marketing, enquiry questions, Admin composer, and Customer surfaces.
 * Absent, empty, or any other value keeps the existing MVP journey unchanged.
 *
 * Evaluate on the server and pass the boolean into client components.
 * TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED is not NEXT_PUBLIC_, so a client
 * call fails closed even when the deployment flag is true.
 */
export function telloyaManagedBusinessNumberEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED?.trim() === "true"
}

export function isTelloyaConnectionMethod(value: unknown): value is TelloyaConnectionMethod {
  return typeof value === "string" && (telloyaConnectionMethods as readonly string[]).includes(value)
}

export function isTelloyaEnquiryConnectionPreference(
  value: unknown,
): value is Exclude<TelloyaEnquiryConnectionPreference, ""> {
  return value === "existing" || value === "managed" || value === "unsure"
}

export function isTelloyaEnquiryForwardingSupport(
  value: unknown,
): value is Exclude<TelloyaEnquiryForwardingSupport, ""> {
  return value === "yes" || value === "no" || value === "unsure"
}

export function parseConnectionQueryParam(value: string | string[] | undefined): TelloyaEnquiryConnectionPreference {
  const raw = Array.isArray(value) ? value[0] : value
  if (raw === "managed" || raw === "existing" || raw === "unsure") return raw
  return ""
}

export function enquiryPreferenceToConnectionMethod(
  preference: TelloyaEnquiryConnectionPreference | undefined,
): TelloyaConnectionMethod {
  if (preference === "existing") return "existing_forwarding"
  if (preference === "managed") return "managed_business_number"
  return "unknown"
}

export function connectionMethodLabel(method: TelloyaConnectionMethod): string {
  if (method === "existing_forwarding") return "Existing number"
  if (method === "managed_business_number") return managedBusinessNumberAddon.name
  return "Not decided"
}

export function telloyaMonthlyTotalPence(input: {
  planAmountPence: number
  guardLocations?: number
  managedBusinessNumber?: boolean
}): number {
  const guards = Number.isInteger(input.guardLocations) && (input.guardLocations ?? 0) >= 0
    ? input.guardLocations ?? 0
    : 0
  return input.planAmountPence
    + Math.round(relaunchGuardAddon.pricePerLocationGbp * 100) * guards
    + managedBusinessNumberChargePence(input.managedBusinessNumber === true)
}

export function managedBusinessNumberChargePence(included: boolean): number {
  return included ? managedBusinessNumberAddon.monthlyPricePence : 0
}
