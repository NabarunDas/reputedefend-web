import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const homepage = readFileSync(new URL("./homepage.module.css", import.meta.url), "utf8")
const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8")
const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8")
const directory = readFileSync(new URL("./call-forwarding/call-forwarding.module.css", import.meta.url), "utf8")

describe("telloya premium motion", () => {
  it("imports the shared motion contract", () => {
    expect(layout).toContain('import "../../../styles/motion.css"')
  })

  it("keeps magnetic travel on the inner CTA label, not the hit area", () => {
    expect(page).toContain("styles.ctaMagnet")
    expect(homepage).toContain(".ctaMagnet")
    expect(homepage).toContain("@media (hover: hover) and (pointer: fine)")
    expect(homepage).toContain(".primaryCta:hover .ctaMagnet { transform: translateY(-2px); }")
    expect(homepage).not.toContain(".primaryCta:hover, .glassCta:hover { transform: translateY(-3px); }")
  })

  it("tilts decorative cards only for fine hover pointers", () => {
    expect(homepage).toContain(".processSteps li:hover, .benefitCard:hover, .industryTile:hover { transform: translateY(-4px);")
    expect(homepage).not.toContain(".benefitCard:hover { transform: translateY(-4px) rotate(-0.35deg); }")
    expect(homepage).not.toContain(".industryTile:hover { transform: translateY(-4px) rotate(0.35deg); }")
    expect(homepage).toContain(".benefitCard:hover .benefitIcon { transform: rotate(-0.35deg); }")
    expect(homepage).toContain(".industryTile:hover .industryArt { transform: rotate(0.35deg); }")
    expect(homepage).toContain(".processSteps li:hover, .benefitCard:hover, .industryTile:hover, .benefitCard:hover .benefitIcon, .industryTile:hover .industryArt, .primaryCta:hover .ctaMagnet { transform: none !important; }")
  })

  it("glides directory filter pills with the shared duration tokens", () => {
    expect(directory).toContain("transition: background-color var(--motion-fast) var(--motion-ease), color var(--motion-fast) var(--motion-ease), border-color var(--motion-fast) var(--motion-ease)")
  })
})

describe("telloya directory empty results", () => {
  it("keeps a reset control next to the zero-match copy", () => {
    const source = readFileSync(new URL("./call-forwarding/directory.tsx", import.meta.url), "utf8")
    expect(source).toContain("Reset filters")
    expect(source).toContain("No provider matches that search. Try another name, choose All, or reset filters.")
  })
})
