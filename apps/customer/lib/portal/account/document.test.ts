import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { authenticatedDocumentPath, expiredPortalLoginPath, replaceAuthenticatedDocument, replaceExpiredPortalDocument, replaceInvitedContinueDocument } from "./document"

describe("authenticated document boundary", () => {
  it("replaces the current document with the portal or the login page", () => {
    const navigate = vi.fn()
    replaceAuthenticatedDocument("portal", navigate)
    replaceAuthenticatedDocument("login", navigate)
    expect(authenticatedDocumentPath("portal")).toBe("/portal")
    expect(authenticatedDocumentPath("login")).toBe("/login")
    replaceExpiredPortalDocument(navigate)
    expect(authenticatedDocumentPath("portal")).toBe("/portal")
    expect(authenticatedDocumentPath("login")).toBe("/login")
    expect(expiredPortalLoginPath()).toBe("/login?ended=security")
    replaceInvitedContinueDocument("/portal/onboarding/offer/VC-26-T49EBU", navigate)
    replaceInvitedContinueDocument(`/portal/telloya/enquiries/te-${"ab".repeat(32)}`, navigate)
    replaceInvitedContinueDocument("/portal/account", navigate)
    expect(navigate.mock.calls).toEqual([
      ["/portal"],
      ["/login"],
      ["/login?ended=security"],
      ["/portal/onboarding/offer/VC-26-T49EBU"],
      [`/portal/telloya/enquiries/te-${"ab".repeat(32)}`],
      ["/portal"],
    ])
  })

  it("keeps identity on the server document instead of the client router or storage", () => {
    const documentSource = readFileSync(join(process.cwd(), "lib/portal/account/document.ts"), "utf8")
    const login = readFileSync(join(process.cwd(), "app/login/login-client.tsx"), "utf8")
    const invited = readFileSync(join(process.cwd(), "app/login/invite/[token]/invited-login-client.tsx"), "utf8")
    const signOut = readFileSync(join(process.cwd(), "app/portal/sign-out-button.tsx"), "utf8")
    const header = readFileSync(join(process.cwd(), "components/customer-header.tsx"), "utf8")
    const navigation = readFileSync(join(process.cwd(), "app/portal/portal-nav.tsx"), "utf8")
    const layout = readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8")

    expect(documentSource).toContain("window.location.replace(path)")
    expect(documentSource).toContain("window.location.reload()")
    expect(documentSource).toContain("concealExpiredPortalDocument")
    expect(documentSource).toContain("replaceExpiredPortalDocument")
    expect(documentSource.indexOf("concealExpiredPortalDocument()")).toBeLessThan(
      documentSource.lastIndexOf("navigate(expiredPortalLoginPath())"),
    )
    expect(documentSource).not.toMatch(/localStorage|sessionStorage|router/)
    expect(login).toContain('replaceAuthenticatedDocument("portal")')
    expect(invited).toContain("replaceInvitedContinueDocument(continuePath)")
    expect(login).not.toMatch(/router\.(push|replace)|localStorage|sessionStorage/)
    expect(invited).not.toMatch(/router\.(push|replace)|localStorage|sessionStorage/)
    expect(signOut).toContain('replaceAuthenticatedDocument("login")')
    expect(signOut).not.toMatch(/router\.(push|replace)|localStorage|sessionStorage/)
    expect(header).toContain("reloadAuthenticatedDocument()")
    expect(header).not.toMatch(/localStorage|sessionStorage/)
    expect(header).toContain("PortalAccountMenu")
    expect(navigation).toContain("href={item.href}")
    expect(navigation).not.toMatch(/next\/link|router\.(push|replace)/)
    expect(layout).toContain("loadPortalHeaderName()")
  })
})
