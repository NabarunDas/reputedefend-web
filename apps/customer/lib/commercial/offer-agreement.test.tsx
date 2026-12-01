// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import {
  telloyaApprovedAgreementBody,
  telloyaApprovedAgreementCancellation,
  telloyaApprovedAgreementConfirmations,
  telloyaApprovedAgreementTitle,
  telloyaApprovedAgreementVersionRef,
} from "../../../../lib/commercial/telloya-approved-agreement-fixture"
import { OfferAgreementDocument } from "./offer-agreement"

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const simpleAgreement = {
  title: "Telloya service agreement",
  body: "## Formation\n\nThis agreement covers Telloya for the named locations.\n\n- First duty",
  cancellation: "Cancel in writing before the next billing date.",
  versionRef: "TELLOYA-TERMS-1",
  confirmations: [{ key: "business_authority", label: "I can accept this offer for the business." }],
}

const telloyaAgreement = {
  title: telloyaApprovedAgreementTitle,
  body: telloyaApprovedAgreementBody,
  cancellation: telloyaApprovedAgreementCancellation,
  versionRef: telloyaApprovedAgreementVersionRef,
  confirmations: telloyaApprovedAgreementConfirmations.map(item => ({ ...item })),
}

describe("OfferAgreementDocument", () => {
  it("keeps the full agreement in the document for print even when collapsed", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {})
    render(<OfferAgreementDocument agreement={simpleAgreement} />)

    const collapsed = document.querySelector(".offer-agreement-document")
    expect(collapsed).toBeTruthy()
    expect(collapsed).toHaveAttribute("hidden")
    expect(collapsed?.textContent).toMatch(/First duty/)
    expect(collapsed?.textContent).toMatch(/Cancel in writing/)

    fireEvent.click(screen.getByRole("button", { name: "Print / save" }))
    expect(print).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("heading", { name: "Formation" })).toBeTruthy()
    expect(document.querySelector(".offer-agreement-document")).not.toHaveAttribute("hidden")
  })

  it("does not duplicate cancellation when it is already embedded in the Telloya body", () => {
    render(<OfferAgreementDocument agreement={telloyaAgreement} defaultOpen />)
    expect(screen.getAllByRole("heading", { name: telloyaApprovedAgreementTitle }).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/^1\.1 Telloya is an AI receptionist/)).toBeTruthy()
    expect(screen.getByText(new RegExp(`6\\.2 ${telloyaApprovedAgreementCancellation.slice(0, 40)}`))).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Cancellation" })).toBeNull()
    expect(screen.getByRole("heading", { name: /Billing, renewal, and cancellation/ })).toHaveAttribute(
      "id",
      "offer-agreement-cancellation",
    )
    expect(screen.getByText(/Cancellation arrangements are included in the agreement wording above/)).toBeTruthy()
    expect(document.body.textContent?.split(telloyaApprovedAgreementCancellation).length).toBe(2)
  })
})
