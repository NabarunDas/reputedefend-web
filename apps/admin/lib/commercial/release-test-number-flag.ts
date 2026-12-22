/**
 * Audited Admin release of a DEV test telephone number.
 *
 * Exactly "true" is required together with the paid setup queue flag and a
 * DEV provider lane before the setup journey offers the command. The route
 * does not call the database when the flag is off. This flag does not buy or
 * delete a number, turn routing on, or activate a receptionist.
 * 20261222210000 is source-only and must not be applied from this change.
 */
export function commercialReleaseTestNumberEnabled() {
  return process.env.ADMIN_COMMERCIAL_RELEASE_TEST_NUMBER_ENABLED === "true"
}
