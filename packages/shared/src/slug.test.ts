import { describe, expect, it } from "vitest"
import { slug } from "./slug.js"

describe("slug", () => {
  it("lowercases and hyphenates a latin title", () => {
    expect(slug("Market Overview")).toBe("market-overview")
  })

  it("transliterates a cyrillic title", () => {
    expect(slug("обзор рынка")).toBe("obzor-rynka")
  })

  it("collapses punctuation runs into a single hyphen", () => {
    expect(slug("Q1 2026: Growth, Risks & Plans!!!")).toBe("q1-2026-growth-risks-plans")
  })

  it("produces identical output for two titles differing only by punctuation/case", () => {
    expect(slug("Roadmap v2")).toBe(slug("ROADMAP -- V2!!"))
  })

  it("falls back to a deterministic non-empty slug for empty input", () => {
    expect(slug("")).toBe("doc")
  })

  it("falls back to a deterministic non-empty slug for symbol-only input", () => {
    expect(slug("!!!???***")).toBe("doc")
  })
})
