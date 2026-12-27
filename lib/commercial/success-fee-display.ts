/**
 * Shared Managed success-fee presentation.
 *
 * Before verified success, a Managed quotation is not an amount due, an
 * outstanding balance, an overdue invoice or collectible debt. Guided
 * upfront prices keep their own payable-today behaviour.
 */

export const PAYABLE_TODAY_LABEL = "Payable today"
export const CONDITIONAL_SUCCESS_FEE_LABEL = "Conditional success fee"
export const PAYABLE_TODAY_ZERO = "£0.00"

export const SUCCESS_FEE_WHEN_DUE =
  "Payable only following the verified successful outcome defined in your agreement."

export function isSuccessFeePaymentModel(value: string | null | undefined): boolean {
  return value === "SUCCESS_FEE"
}

export function managedQuotationSummaryTitle(serviceName: string): string {
  const name = serviceName.trim() || "Managed service"
  return `${name} — quotation summary`
}
