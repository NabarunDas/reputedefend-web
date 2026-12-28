import { describe, expect, it } from "vitest"
import { telloyaActiveFigure, telloyaActiveKpiLabel, telloyaAttentionFigure, telloyaSalesFigure, telloyaSetupFigure, telloyaSuspendedFigure } from "./telloya-dashboard"

describe("Telloya overview figures", () => {
  it("does not turn an unread older page into zero sales", () => {
    expect(telloyaSalesFigure({ telloyaOnPage: 0, pageFull: true })).toEqual({
      value: "Unavailable",
      hint: "This page has no Telloya enquiry. Older pages were not read.",
    })
  })

  it("labels a full page count as this page", () => {
    expect(telloyaSalesFigure({ telloyaOnPage: 4, pageFull: true }).hint).toBe("Telloya enquiries on this page")
  })

  it("reports a genuine empty enquiry list as zero", () => {
    expect(telloyaSalesFigure({ telloyaOnPage: 0, pageFull: false }).value).toBe("0")
  })

  it("keeps a disabled or failed setup queue off the zero", () => {
    expect(telloyaSetupFigure({ enabled: false, unavailable: false, count: 0 }).value).toBe("Unavailable")
    expect(telloyaSetupFigure({ enabled: true, unavailable: true, count: 0 }).value).toBe("Unavailable")
    expect(telloyaSetupFigure({ enabled: true, unavailable: false, count: 0 }).value).toBe("0")
  })

  it("does not invent live receptionists from allocated numbers", () => {
    expect(telloyaActiveFigure().value).toBe("Unavailable")
    expect(telloyaActiveFigure({ unavailable: false, count: 0 })).toEqual({
      value: "0",
      hint: "No Telloya service is active for DEV testing",
    })
    expect(telloyaActiveFigure({ unavailable: false, count: 2 }).hint).toBe(
      "Active for DEV testing. This is not production live answering.",
    )
    expect(telloyaActiveFigure({ unavailable: false, count: 0, lane: "production" }).hint).toBe(
      "No Telloya service is marked active",
    )
    expect(telloyaActiveFigure({ unavailable: false, count: 2, lane: "production" }).hint).toBe(
      "Authorised active services. Live answering stays off until that capability is enabled.",
    )
    expect(telloyaSuspendedFigure({ unavailable: false, count: 1 }).hint).toBe("Suspended Telloya services")
    expect(telloyaSuspendedFigure({ unavailable: false, count: 0 }).hint).toBe("No suspended Telloya service")
  })

  it("labels the active KPI by provider lane", () => {
    expect(telloyaActiveKpiLabel("dev")).toBe("Active for DEV testing")
    expect(telloyaActiveKpiLabel(null)).toBe("Active for DEV testing")
    expect(telloyaActiveKpiLabel("production")).toBe("Active services")
  })

  it("keeps an unread operations list off the attention count", () => {
    expect(telloyaAttentionFigure({ unavailable: true, count: 0 }).value).toBe("Unavailable")
    expect(telloyaAttentionFigure({ unavailable: false, count: 0 }).value).toBe("0")
  })
})
