/**
 * Isolated dual-product DEV fixture identity.
 *
 * Meadow RV-26-KVCR8E only proves Recovery. This fixture is the safe
 * presentational identity for a customer entitled to Telloya and Recovery
 * without activating Guard monitoring.
 */
export const DUAL_PRODUCT_DEV_FIXTURE = {
  id: "dev-qa-dual-product-v1",
  businessName: "North Harbour Clinic",
  recoveryCaseRef: "RV-26-QATEST",
  telloyaReference: "VC-26-QATEST",
  products: {
    recovery: "open",
    telloya: "open",
    guard: "not_subscribed",
  },
  note: "Fictional isolated fixture. Not Meadow. Not live customer data. Guard monitoring stays closed.",
} as const
