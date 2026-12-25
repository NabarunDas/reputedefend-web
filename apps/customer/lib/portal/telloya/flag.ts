/**
 * Session-scoped Telloya operational workspace.
 *
 * Exactly "true" allows authorized active, pilot, or previously activated
 * suspended Telloya dashboards to open.
 * Every other value keeps offer/setup/progress CTAs and does not invent a
 * live command centre. Preview and Production do not inherit a DEV value.
 */
export function telloyaWorkspaceEnabled() {
  return process.env.CUSTOMER_TELLOYA_WORKSPACE_ENABLED === "true"
}
