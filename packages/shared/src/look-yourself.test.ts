import { describe, expect, it } from "vitest"
import { lookYourselfLink } from "./look-yourself.js"

describe("lookYourselfLink — где человеку посмотреть продукт (срез 0)", () => {
  it("В: адрес тестового окружения и версия", () => {
    expect(lookYourselfLink("staging", { stagingUrl: "https://shop-stage.example.com", stagingSha: "a1b2c3d4" })).toEqual({
      kind: "link",
      where: "staging",
      url: "https://shop-stage.example.com/",
      sha: "a1b2c3d4",
    })
  })

  it("В: версия неизвестна — ссылка всё равно есть", () => {
    expect(lookYourselfLink("staging", { stagingUrl: "https://s.example.com/app" })).toEqual({
      kind: "link",
      where: "staging",
      url: "https://s.example.com/app",
      sha: null,
    })
  })

  it("В: адреса нет — честное «адрес неизвестен»", () => {
    expect(lookYourselfLink("staging", {})).toEqual({ kind: "none", reason: "address_unknown" })
    expect(lookYourselfLink("staging", { stagingUrl: "  " })).toEqual({ kind: "none", reason: "address_unknown" })
  })

  it("Б: превью PR заказчика этой версии", () => {
    expect(lookYourselfLink("their_pr", { theirPrUrl: "https://pr-57.preview.example.com", theirPrSha: "ffee001" })).toEqual({
      kind: "link",
      where: "their_pr",
      url: "https://pr-57.preview.example.com/",
      sha: "ffee001",
    })
  })

  it("Б: проверки на превью ещё не было — адрес неизвестен", () => {
    expect(lookYourselfLink("their_pr", { theirPrUrl: null })).toEqual({ kind: "none", reason: "address_unknown" })
  })

  it("А: кнопка превью включена — вкладка превью задачи", () => {
    expect(lookYourselfLink("ours", { previewButton: true, ourPreviewHref: "?tab=preview" })).toEqual({
      kind: "link",
      where: "our_preview",
      url: "?tab=preview",
      sha: null,
    })
  })

  it("А без записанного способа (null) читается как А", () => {
    expect(lookYourselfLink(null, { previewButton: true, ourPreviewHref: "?tab=preview" })).toMatchObject({
      kind: "link",
      where: "our_preview",
    })
  })

  it("А: кнопка превью выключена — «посмотреть негде, сверьтесь с описанием PR»", () => {
    expect(lookYourselfLink("ours", { previewButton: false, ourPreviewHref: "?tab=preview" })).toEqual({
      kind: "none",
      reason: "preview_off",
    })
    expect(lookYourselfLink(null, {})).toEqual({ kind: "none", reason: "preview_off" })
  })

  it("Г: посмотреть негде, даже если адреса известны", () => {
    expect(
      lookYourselfLink("none", { stagingUrl: "https://s.example.com", previewButton: true, ourPreviewHref: "?tab=preview" }),
    ).toEqual({ kind: "none", reason: "no_screen" })
  })

  it("Д: адрес стенда заказчика и версия на нём — не наше превью", () => {
    expect(
      lookYourselfLink("self_check", {
        stagingUrl: "https://s.example.com",
        stagingSha: "a1b2c3d",
        previewButton: true,
        ourPreviewHref: "?tab=preview",
      }),
    ).toEqual({ kind: "link", where: "self_check", url: "https://s.example.com/", sha: "a1b2c3d" })
  })

  it("Д: версию не подтвердили — ссылка без версии; адреса нет или он не http(s) — «адрес неизвестен»", () => {
    expect(lookYourselfLink("self_check", { stagingUrl: "https://s.example.com", stagingSha: null })).toMatchObject({
      kind: "link",
      sha: null,
    })
    expect(lookYourselfLink("self_check", { previewButton: true, ourPreviewHref: "?tab=preview" })).toEqual({
      kind: "none",
      reason: "address_unknown",
    })
    expect(lookYourselfLink("self_check", { stagingUrl: "javascript:alert(1)" })).toEqual({
      kind: "none",
      reason: "address_unknown",
    })
  })

  it("адрес не http(s) — ссылки нет (подмена на javascript: не проходит)", () => {
    expect(lookYourselfLink("staging", { stagingUrl: "javascript:alert(1)" })).toEqual({ kind: "none", reason: "address_unknown" })
    expect(lookYourselfLink("their_pr", { theirPrUrl: "ftp://x.example.com" })).toEqual({ kind: "none", reason: "address_unknown" })
    expect(lookYourselfLink("staging", { stagingUrl: "не адрес" })).toEqual({ kind: "none", reason: "address_unknown" })
  })
})
