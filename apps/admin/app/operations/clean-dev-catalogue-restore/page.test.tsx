import { afterEach, describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

vi.mock("@/lib/require-staff", () => ({ requireStaff: vi.fn(async () => undefined) }))
vi.mock("@/lib/ops/dev-clean-r2-restore-gate", () => ({
  cleanDevCatalogueRestoreBlock: vi.fn(),
}))

import { cleanDevCatalogueRestoreBlock } from "@/lib/ops/dev-clean-r2-restore-gate"
import CleanDevCatalogueRestorePage from "./page"

afterEach(() => vi.mocked(cleanDevCatalogueRestoreBlock).mockReset())

describe("Clean DEV catalogue restore page", () => {
  it("shows capability-disabled copy when the restore opt-in is absent", async () => {
    vi.mocked(cleanDevCatalogueRestoreBlock).mockReturnValue("restore_disabled")
    const html = renderToStaticMarkup(await CleanDevCatalogueRestorePage())
    expect(html).toContain("Catalogue restore is not available in this environment.")
    expect(html).toContain("restore_disabled")
    expect(html).not.toContain("Restore approved catalogue")
  })

  it("renders the confirmation form when the Preview restore gate is open", async () => {
    vi.mocked(cleanDevCatalogueRestoreBlock).mockReturnValue(null)
    const html = renderToStaticMarkup(await CleanDevCatalogueRestorePage())
    expect(html).toContain("Restore approved catalogue")
    expect(html).toContain("zxrpyhqjlkkyjphctiam")
    expect(html).toContain("TELLOYA-REVIEW-2026-11-28-B")
  })
})
