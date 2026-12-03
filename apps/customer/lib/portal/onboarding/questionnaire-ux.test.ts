import { describe, expect, it } from "vitest"
import {
  faqQuestionKey,
  inferBusinessIndustry,
  suggestedFaqQuestions,
} from "./questionnaire-ux"

describe("suggestedFaqQuestions", () => {
  it("returns plumbing caller questions including the required topics", () => {
    const questions = suggestedFaqQuestions("Ashford Plumbing & Heating")
    expect(inferBusinessIndustry("Ashford Plumbing & Heating")).toBe("plumbing")
    expect(questions).toEqual(expect.arrayContaining([
      "What are your opening hours?",
      "Which areas do you cover?",
      "Do you offer emergency callouts?",
      "Do you provide free quotations?",
      "Is there a callout charge?",
      "How soon can you visit?",
      "What services do you provide?",
      "Can I arrange a callback?",
    ]))
  })

  it("infers other industries and falls back to generic", () => {
    expect(inferBusinessIndustry("Bright Spark Electrical")).toBe("electrical")
    expect(inferBusinessIndustry("Riverside Dental Care")).toBe("dental")
    expect(inferBusinessIndustry("Bloom Hair Salon")).toBe("salon")
    expect(inferBusinessIndustry("Town MOT Garage")).toBe("garage")
    expect(inferBusinessIndustry("Clarke Accountants")).toBe("accountant")
    expect(inferBusinessIndustry("Harbour Bakery")).toBe("generic")
    expect(suggestedFaqQuestions("Harbour Bakery")[0]).toBe("What are your opening hours?")
  })

  it("normalises FAQ keys for duplicate checks", () => {
    expect(faqQuestionKey("  Do you offer emergency callouts? ")).toBe(
      "do you offer emergency callouts?",
    )
  })
})
