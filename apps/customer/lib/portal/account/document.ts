import { invitedContinuePath } from "../invited-continue"

export type AuthenticatedDocument = "portal" | "login"

const paths = {
  portal: "/portal",
  login: "/login",
} as const

export function authenticatedDocumentPath(target: AuthenticatedDocument): string {
  return paths[target]
}

/** Login after the server has rejected the portal session. The token stays out of the URL. */
export function expiredPortalLoginPath(): string {
  return "/login?ended=security"
}

/**
 * The root layout is shared by the login page and the portal. A client-side
 * navigation keeps the layout from the previous request, so the header would
 * keep a missing name or the previous customer's name. Replacing the document
 * loads `customer_portal_account_v1` for the current session and drops this
 * history entry. `navigate` is the browser default; tests can observe the path.
 */
export function replaceAuthenticatedDocument(
  target: AuthenticatedDocument,
  navigate: (path: string) => void = defaultNavigate,
) {
  navigate(authenticatedDocumentPath(target))
}

/** Invitation sign-in may continue to one server-validated offer path. */
export function replaceInvitedContinueDocument(
  path: string,
  navigate: (path: string) => void = defaultNavigate,
) {
  navigate(invitedContinuePath(path))
}

/** Conceal private portal content before replacing the expired document. */
export function concealExpiredPortalDocument() {
  if (typeof document === "undefined") return
  document.documentElement.dataset.portalSession = "held"
  for (const root of [document.querySelector(".portal-private"), document.querySelector(".customer-header-context")]) {
    root?.setAttribute("inert", "")
    root?.setAttribute("aria-hidden", "true")
  }
}

export function replaceExpiredPortalDocument(navigate: (path: string) => void = defaultNavigate) {
  concealExpiredPortalDocument()
  navigate(expiredPortalLoginPath())
}

/** A back-forward cache restore can paint a document from another session. */
export function reloadAuthenticatedDocument(reload: () => void = defaultReload) {
  reload()
}

function defaultNavigate(path: string) {
  window.location.replace(path)
}

function defaultReload() {
  window.location.reload()
}
