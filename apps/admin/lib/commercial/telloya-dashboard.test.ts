import { describe, expect, it } from "vitest"
import { telloyaAttentionFigure, telloyaLiveFigure, telloyaSalesFigure, telloyaSetupFigure } from "./telloya-dashboard"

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
    expect(telloyaLiveFigure().value).toBe("Unavailable")
    expect(telloyaLiveFigure({ unavailable: false, count: 0 }).value).toBe("0")
    expect(telloyaLiveFigure({ unavailable: false, count: 2 }).hint).toBe("Active and suspended Telloya services")
  })

  it("keeps an unread operations list off the attention count", () => {
    expect(telloyaAttentionFigure({ unavailable: true, count: 0 }).value).toBe("Unavailable")
    expect(telloyaAttentionFigure({ unavailable: false, count: 0 }).value).toBe("0")
  })
})
