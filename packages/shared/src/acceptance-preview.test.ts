import { describe, expect, it } from "vitest"
import { Schema } from "effect"
import {
  acceptanceFormCanonical,
  acceptanceFormRefusal,
  isProductionHost,
  normalizeProductionHost,
  ProfileAcceptance,
} from "./acceptance-preview.js"
import { requiredProfileSchema, theirPrConfirmable, type AcceptanceCheckView } from "./onboarding.js"

/**
 * ВАРИАНТ Б — ОБЩИЕ ПРАВИЛА СЕРВЕРА И ЭКРАНА (`.omc/plans/acceptance-mode.md`
 * §1.4, §3.1, С4): боевой адрес, готовность ответов к проверке, отпечаток
 * ответов и «можно ли подтвердить».
 */

describe("боевой адрес — к хосту", () => {
  it.each([
    ["https://Shop.com/cart", "shop.com"],
    ["shop.com", "shop.com"],
    ["www.shop.com.", "www.shop.com"],
    ["http://shop.ru:8080/", "shop.ru"],
  ])("%s → %s", (input, host) => {
    expect(normalizeProductionHost(input)).toBe(host)
  })

  it.each(["", "   ", "10.0.0.5", "localhost", "https://[::1]/", "не адрес"])("«%s» — не адрес сайта", (input) => {
    expect(normalizeProductionHost(input)).toBeNull()
  })
})

describe("боевой сайт: хост, поддомены и www", () => {
  it.each([
    ["shop.com", "shop.com", true],
    ["www.shop.com", "shop.com", true],
    ["api.shop.com", "shop.com", true],
    ["shop.com", "www.shop.com", true],
    ["api.shop.com", "www.shop.com", true],
    ["SHOP.com.", "shop.com", true],
    ["myshop.com", "shop.com", false],
    ["shop.com.evil.io", "shop.com", false],
    ["app-git-x.vercel.app", "shop.com", false],
  ])("%s при боевом %s → %s", (host, prod, expected) => {
    expect(isProductionHost(host, prod)).toBe(expected)
  })
  it("боевого нет — ничего не боевое", () => {
    expect(isProductionHost("shop.com", undefined)).toBe(false)
  })
})

describe("готовность ответов к проверке Б", () => {
  it("«да / не знаю» о боевых данных закрывает Б", () => {
    expect(acceptanceFormRefusal({ previewData: "real_or_unknown", noProduction: true })).toBe("real_data")
  })
  it("без ответа о данных — не начинаем", () => {
    expect(acceptanceFormRefusal(null)).toBe("data_unanswered")
    expect(acceptanceFormRefusal({ noProduction: true })).toBe("data_unanswered")
  })
  it("нужен боевой адрес или «сайта нет»", () => {
    expect(acceptanceFormRefusal({ previewData: "test" })).toBe("production_missing")
    expect(acceptanceFormRefusal({ previewData: "test", noProduction: true })).toBeNull()
    expect(acceptanceFormRefusal({ previewData: "test", productionHost: "shop.com" })).toBeNull()
  })
})

describe("раздел паспорта «Приёмка»", () => {
  it("строгая форма: порт, схема или IP в боевом адресе не принимаются", () => {
    const decode = Schema.decodeUnknownEither(ProfileAcceptance)
    expect(decode({ productionHost: "shop.com" })._tag).toBe("Right")
    for (const bad of ["https://shop.com", "shop.com:443", "10.0.0.5", "localhost"]) {
      expect(decode({ productionHost: bad })._tag).toBe("Left")
    }
    expect(decode({ access: { bypassCredential: "lower" } })._tag).toBe("Left")
  })

  it("раздел поднимает версию паспорта до 4, без раздела — прежняя", () => {
    const base = { knowledge: [], infra: [], run: { confidence: "stated" as const }, answers: {} }
    expect(requiredProfileSchema(base)).toBe(2)
    expect(requiredProfileSchema({ ...base, acceptance: { previewData: "test" } })).toBe(4)
  })

  it("отпечаток не зависит от порядка ключей и пустых полей, но меняется от любого ответа", () => {
    const a = acceptanceFormCanonical({ previewData: "test", productionHost: "shop.com", access: {} })
    const b = acceptanceFormCanonical({ productionHost: "shop.com", previewData: "test" })
    expect(a).toBe(b)
    expect(acceptanceFormCanonical({ previewData: "test", productionHost: "shop.ru" })).not.toBe(a)
    expect(
      acceptanceFormCanonical({ previewData: "test", productionHost: "shop.com", access: { bypassCredential: "K" } }),
    ).not.toBe(a)
  })
})

describe("можно ли подтвердить Б", () => {
  const check: AcceptanceCheckView = {
    id: "c",
    variant: "their_pr",
    status: "ok",
    outcome: "found",
    prAuthor: "ours",
    formCurrent: true,
    startedAt: "2026-09-27T00:00:00.000Z",
  }
  it("наш PR с выкладкой — сразу", () => {
    expect(theirPrConfirmable(check, false)).toBe(true)
  })
  it("PR человека — только с галочкой риска", () => {
    expect(theirPrConfirmable({ ...check, prAuthor: "human" }, false)).toBe(false)
    expect(theirPrConfirmable({ ...check, prAuthor: "human" }, true)).toBe(true)
  })
  it("ответы изменились после проверки, проверка не нашла выкладку, проверки нет — нельзя", () => {
    expect(theirPrConfirmable({ ...check, formCurrent: false }, true)).toBe(false)
    expect(theirPrConfirmable({ ...check, status: "failed", outcome: "no_previews" }, true)).toBe(false)
    expect(theirPrConfirmable(null, true)).toBe(false)
  })
})
