/** Customer-facing telephone connection copy on the proposal. Keep one explanation. */

export const EXISTING_NUMBER_HOW_CALLS_ROUTE =
  "Your existing number stays in use. You forward calls only when Telloya asks."

export const MANAGED_NUMBER_HOW_CALLS_ROUTE =
  "Your existing mobile rings first. If you cannot answer, Telloya answers. Once the mobile routing allowance is exhausted, calls route directly to the AI receptionist, subject to your AI receptionist minutes."

export const MANAGED_NUMBER_ALLOWANCES =
  "AI receptionist minutes and mobile routing minutes are separate allowances. Optional extra AI receptionist minutes do not purchase additional mobile routing minutes."

export function offerIncludesManagedNumber(offer: {
  conditions: { managedBusinessNumberIncluded?: boolean }
  services?: readonly string[]
}): boolean {
  return offer.conditions.managedBusinessNumberIncluded === true
    || (offer.services?.includes("Managed Business Number") ?? false)
}
