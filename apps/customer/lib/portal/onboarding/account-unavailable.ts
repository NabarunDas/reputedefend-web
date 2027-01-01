/** Neutral copy for a destination that is missing or not authorised for this account. */
export const ACCOUNT_UNAVAILABLE_PAGE_COPY =
  "This page isn’t available for your account. You can return to your setup or contact support."

export const ACCOUNT_UNAVAILABLE_PAGE_TITLE = "This page isn’t available"

export type AccountDestination = "login" | "unavailable" | "ready"

export function accountDestinationFromLoadedStatus(
  status: "unauthenticated" | "unavailable" | "ready" | string,
): AccountDestination {
  if (status === "unauthenticated") return "login"
  if (status === "ready") return "ready"
  return "unavailable"
}
