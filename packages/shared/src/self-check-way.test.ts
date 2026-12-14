import { describe, expect, it } from "vitest"
import { allowedMethods, methodSavable } from "./acceptance-rules.js"
import {
  isExternalTarget,
  isSelfCheckMark,
  mergesBeforeCheck,
  noOurBrowser,
  selfCheckFormRefusal,
} from "./acceptance-staging.js"
import { rawMarksMeaning, verificationFor } from "./domain.js"
import {
  ACCEPTANCE_VARIANTS_READY,
  acceptanceVariantsOn,
  selfCheckConfirmable,
  type AcceptanceCheckView,
} from "./onboarding.js"

/**
 * СПОСОБ Д «ПРОВЕРЯЮ САМ НА СВОЁМ СТЕНДЕ» — ОБЩИЕ ПРАВИЛА СЕРВЕРА И ЭКРАНА
 * (`.omc/plans/self-check-way.md` §6.0, §6.2, срез 1).
 *
 * Что доказывается человеческими словами:
 * 1. Д вливает код до проверки, как В, и не открывает наш браузер, как Г; при
 *    этом Д — не «сайт заказчика, который открывает наш QA» (не внешняя цель).
 * 2. Критерий «на экране» при Д читается как «проверите вы» — тем же
 *    читателем, что при Г; «на экране» выбрать в правилах нельзя.
 * 3. Панель Д пока не показывает: способа нет в списке готовых, даже при
 *    включённом рычаге.
 * 4. Проверку Д можно начать по одному адресу стенда; подтвердить — по
 *    найденной выкладке или с отметкой «вы не узнаете, когда стенд обновится».
 */

describe("общие предикаты способов", () => {
  it("вливание до проверки — В и Д; без нашего браузера — Г и Д; внешняя цель — только Б и В", () => {
    const modes = ["ours", "their_pr", "staging", "none", "self_check", null] as const
    expect(modes.filter((m) => mergesBeforeCheck(m))).toEqual(["staging", "self_check"])
    expect(modes.filter((m) => noOurBrowser(m))).toEqual(["none", "self_check"])
    expect(modes.filter((m) => isExternalTarget(m))).toEqual(["their_pr", "staging"])
  })

  it("отметки Д узнаются, коды В — нет", () => {
    expect(isSelfCheckMark("self_check_waiting")).toBe(true)
    expect(isSelfCheckMark("self_check_ready")).toBe(true)
    expect(isSelfCheckMark("staging_waiting")).toBe(false)
    expect(isSelfCheckMark(null)).toBe(false)
  })
})

describe("критерий «на экране» при Д — «вы»", () => {
  it("verificationFor и обратный вопрос для запросов", () => {
    expect(verificationFor("screen", "self_check")).toBe("human")
    expect(verificationFor(null, "self_check")).toBe("human")
    expect(verificationFor("test", "self_check")).toBe("test")
    expect(verificationFor("screen", "staging")).toBe("screen")
    expect(rawMarksMeaning("human", "self_check")).toEqual([null, "screen", "human"])
    expect(rawMarksMeaning("screen", "self_check")).toEqual([])
  })

  it("правила: «на экране» нельзя выбрать, но старое правило «интерфейс — браузер» сохраняется", () => {
    expect(allowedMethods("self_check", "interface")).toEqual(["test", "human", "auto"])
    expect(allowedMethods("self_check", "logic")).toEqual(["test", "human", "auto"])
    expect(methodSavable("self_check", "interface", "screen")).toBe(true)
    expect(methodSavable("self_check", "logic", "screen")).toBe(false)
  })
})

describe("выбор способа Д", () => {
  it("срез 3: способ в списке готовых — панель показывает его только при включённом рычаге Д", () => {
    expect(ACCEPTANCE_VARIANTS_READY).toContain("self_check")
    expect(acceptanceVariantsOn(true, true, true)).toEqual(["their_pr", "staging", "none", "self_check"])
    expect(acceptanceVariantsOn(true, true, false)).toEqual(["their_pr", "staging", "none"])
  })

  it("проверку начинают по одному адресу стенда; секрет в адресе и пустой адрес — отказ", () => {
    expect(selfCheckFormRefusal({ stagingUrl: "https://shop-stage.example.com" })).toBeNull()
    expect(selfCheckFormRefusal({ stagingUrl: "https://shop-stage.example.com", environment: "stage" })).toBeNull()
    expect(selfCheckFormRefusal({})).toBe("staging_url_missing")
    expect(selfCheckFormRefusal(null)).toBe("staging_url_missing")
    expect(selfCheckFormRefusal({ stagingUrl: "javascript:alert(1)" })).toBe("staging_url_missing")
    expect(selfCheckFormRefusal({ stagingUrl: "https://user:pass@shop-stage.example.com" })).toBe(
      "staging_url_has_secret",
    )
  })

  it("подтверждение: с найденной выкладкой — сразу; без окружения — только с отметкой человека", () => {
    const check: AcceptanceCheckView = {
      id: "c1",
      variant: "self_check",
      status: "ok",
      startedAt: "2026-10-15T10:00:00.000Z",
      stagingOutcome: "found",
      formCurrent: true,
      deployDetect: true,
    }
    expect(selfCheckConfirmable(check, false)).toBe(true)
    const blind = { ...check, deployDetect: false }
    expect(selfCheckConfirmable(blind, false)).toBe(false)
    expect(selfCheckConfirmable(blind, true)).toBe(true)
    expect(selfCheckConfirmable({ ...check, formCurrent: false }, true)).toBe(false)
    expect(selfCheckConfirmable({ ...check, variant: "staging" }, true)).toBe(false)
    expect(selfCheckConfirmable(null, true)).toBe(false)
  })
})
