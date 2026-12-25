/** @vitest-environment jsdom */

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import GetHelpPage from "./page"

vi.mock("next/link", () => ({
  default({ href, children }: { href: string; children: React.ReactNode }) {
    return <a href={href}>{children}</a>
  },
}))

vi.mock("./get-help.module.css", () => ({ default: new Proxy({}, { get: (_target, key) => String(key) }) }))

vi.mock("@/components/case-intake-form", () => ({
  CaseIntakeForm({ initialService }: { initialService: string | undefined }) {
    return <form aria-label="assessment">{initialService || "none"}</form>
  },
}))

const pageSource = readFileSync(join(process.cwd(), "app/get-help/page.tsx"), "utf8")

afterEach(() => {
  cleanup()
})

describe("/get-help assessment", () => {
  it("does not render a Connect Google control", async () => {
    render(await GetHelpPage({ searchParams: Promise.resolve({}) }))
    expect(screen.queryByRole("button", { name: "Connect Google" })).not.toBeInTheDocument()
    expect(screen.getByRole("form", { name: "assessment" })).toHaveTextContent("none")
    expect(pageSource).not.toMatch(/Connect Google|oauth|window\.location|fetch\(/i)
    expect(pageSource).not.toContain("NEXT_PUBLIC_")
    expect(pageSource).toContain("CaseIntakeForm")
    expect(pageSource).toContain("initialService")
    expect(pageSource).toContain("initialSupportModel")
  })

  it("keeps service-query preselection on the assessment form", async () => {
    render(await GetHelpPage({ searchParams: Promise.resolve({ service: "profile-recovery" }) }))
    expect(screen.getByRole("form", { name: "assessment" })).toHaveTextContent("profile-recovery")
  })
})
