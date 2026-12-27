import { describe, expect, it } from "vitest"
import {
  CONDITIONAL_SUCCESS_FEE_LABEL,
  PAYABLE_TODAY_LABEL,
  PAYABLE_TODAY_ZERO,
  SUCCESS_FEE_WHEN_DUE,
  isSuccessFeePaymentModel,
  managedQuotationSummaryTitle,
} from "./success-fee-display"

describe("success-fee display", () => {
  it("labels Managed quotations as payable later, not due today", () => {
    expect(isSuccessFeePaymentModel("SUCCESS_FEE")).toBe(true)
    expect(isSuccessFeePaymentModel("UPFRONT")).toBe(false)
    expect(PAYABLE_TODAY_LABEL).toBe("Payable today")
    expect(CONDITIONAL_SUCCESS_FEE_LABEL).toBe("Conditional success fee")
    expect(PAYABLE_TODAY_ZERO).toBe("£0.00")
    expect(SUCCESS_FEE_WHEN_DUE).toContain("verified successful outcome")
    expect(SUCCESS_FEE_WHEN_DUE.toLowerCase()).not.toContain("amount due")
    expect(managedQuotationSummaryTitle("Managed Review")).toBe("Managed Review — quotation summary")
  })
})
