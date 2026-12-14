import { describe, expect, it } from "vitest"
import {
  acceptanceFormCanonical,
  DEFAULT_FORBIDDEN_PATHS,
  isForbiddenPath,
  STAND_ACTION_FORBIDDEN_PATHS,
  type ProfileAcceptance,
} from "./acceptance-preview.js"
import {
  acceptanceFormDraftRefusal,
  isExternalTarget,
  mergeAcceptanceFormDraft,
  isProductionEnvironment,
  pathMatchesGlob,
  stagingFormRefusal,
  stagingWaitDefault,
  stagingWaitMinutesOf,
  touchesChecker,
} from "./acceptance-staging.js"
import { acceptanceVariantsOn } from "./onboarding.js"

/**
 * ВАРИАНТ В — ОБЩИЕ ПРАВИЛА СЕРВЕРА И ЭКРАНА (`.omc/plans/acceptance-staging.md`
 * §3.1, §3.2, §3.8, решения заказчика 28.09).
 */

const FORM: ProfileAcceptance = {
  stagingUrl: "https://staging.shop.test",
  environment: "stage",
  previewData: "test",
  noProduction: true,
}

describe("stagingFormRefusal", () => {
  it.each([
    [{ ...FORM, stagingUrl: undefined }, "staging_url_missing"],
    [{ ...FORM, stagingUrl: "http://staging.shop.test" }, "staging_url_missing"],
    [{ ...FORM, stagingUrl: "https://qa:secret@staging.shop.test" }, "staging_url_has_secret"],
    [{ ...FORM, stagingUrl: "https://staging.shop.test/?token=abc" }, "staging_url_has_secret"],
    [{ ...FORM, environment: undefined }, "environment_missing"],
    [{ ...FORM, previewData: undefined }, "data_unanswered"],
    [{ ...FORM, previewData: "real_or_unknown" as const }, "real_data"],
    [{ ...FORM, previewData: "isolated" as const }, "isolated_without_account"],
    [{ ...FORM, noProduction: undefined }, "production_missing"],
    [{ ...FORM, noProduction: undefined, productionHost: "shop.test" }, "staging_is_production"],
    [{ ...FORM, noProduction: undefined, productionHost: "www.staging.shop.test" }, "staging_is_production"],
  ])("%o → %s", (form, refusal) => {
    expect(stagingFormRefusal(form)).toBe(refusal)
  })

  it("«есть настоящие» с учёткой — можно; боевой другой — можно", () => {
    expect(stagingFormRefusal({ ...FORM, previewData: "isolated", access: { testAccountCredential: "QA" } })).toBeNull()
    expect(stagingFormRefusal({ ...FORM, noProduction: undefined, productionHost: "prod.test" })).toBeNull()
  })
})

describe("рычаги и умолчания", () => {
  it("варианты стенда по рычагам", () => {
    expect(acceptanceVariantsOn(false, false, false)).toEqual(["none"])
    expect(acceptanceVariantsOn(true, false, false)).toEqual(["their_pr", "none"])
    expect(acceptanceVariantsOn(false, true, false)).toEqual(["staging", "none"])
    expect(acceptanceVariantsOn(true, true, false)).toEqual(["their_pr", "staging", "none"])
  })

  it("потолок ожидания: 2 ч заказчикам, 1 ч своему стенду, ответ человека главнее", () => {
    expect(stagingWaitDefault(false)).toBe(120)
    expect(stagingWaitDefault(true)).toBe(60)
    expect(stagingWaitMinutesOf(FORM, true)).toBe(60)
    expect(stagingWaitMinutesOf({ ...FORM, stagingWaitMinutes: 240 }, true)).toBe(240)
  })

  it("внешняя цель — Б или В", () => {
    expect(isExternalTarget("their_pr")).toBe(true)
    expect(isExternalTarget("staging")).toBe(true)
    expect(isExternalTarget("ours")).toBe(false)
    expect(isExternalTarget(null)).toBe(false)
  })

  it("отпечаток ответов Б не меняется от появления полей В", () => {
    const b: ProfileAcceptance = { previewData: "test", noProduction: true }
    expect(acceptanceFormCanonical(b)).toBe('[["noProduction","true"],["previewData","test"]]')
    expect(acceptanceFormCanonical({ ...b, stagingUrl: "https://x.test" })).not.toBe(acceptanceFormCanonical(b))
  })
})

describe("пути", () => {
  it("запрещённый путь — сам и всё под ним", () => {
    const f = ["/settings", "/logout"]
    expect(isForbiddenPath("/settings", f)).toBe(true)
    expect(isForbiddenPath("/settings/password?x=1", f)).toBe(true)
    expect(isForbiddenPath("/Settings/", f)).toBe(true)
    expect(isForbiddenPath("/settingsx", f)).toBe(false)
    expect(isForbiddenPath("/", f)).toBe(false)
    // Закодированный и «обходной» путь — тот же запрет.
    expect(isForbiddenPath("/%73ettings", f)).toBe(true)
    expect(isForbiddenPath("/%2573ettings", f)).toBe(true)
    expect(isForbiddenPath("/a/../settings", f)).toBe(true)
    expect(isForbiddenPath("//settings", f)).toBe(true)
    expect(isForbiddenPath("/%5Csettings", f)).toBe(true)
    expect(isForbiddenPath("/%255Csettings", f)).toBe(true)
    expect(isForbiddenPath("/settings;x", f)).toBe(true)
    expect(isForbiddenPath("/settings;jsessionid=1/password", f)).toBe(true)
    expect(isForbiddenPath("/settings%3Bx", f)).toBe(true)
  })

  it("ключи учётки своего стенда закрыты набором стенда, а не общими запретами любой площадки", () => {
    for (const path of [
      "/api/me/claude-token",
      "/api/me/claude-token/account",
      "/api/me/github-token",
      "/api/me/github-ssh-key",
      "/api/me/github-ssh-key/generate",
      "/api/me/github-ssh-key/check",
    ]) {
      // Площадка заказчика: его `/api/me/…` — обычные страницы его сайта.
      expect(isForbiddenPath(path, DEFAULT_FORBIDDEN_PATHS, "PUT")).toBe(false)
      for (const method of ["PUT", "DELETE", "POST", "PATCH"]) {
        expect(isForbiddenPath(path, STAND_ACTION_FORBIDDEN_PATHS, method)).toBe(true)
      }
      // Чтение статуса («ключ задан?», без значения ключа) открыто: его
      // делает главная страница стенда при каждом открытии.
      expect(isForbiddenPath(path, STAND_ACTION_FORBIDDEN_PATHS, "GET")).toBe(false)
      expect(isForbiddenPath(path, STAND_ACTION_FORBIDDEN_PATHS)).toBe(false)
    }
    expect(isForbiddenPath("/api/me/github-ssh-key/generate", STAND_ACTION_FORBIDDEN_PATHS, "POST")).toBe(true)
    expect(isForbiddenPath("/api/me/github-ssh-key/check", STAND_ACTION_FORBIDDEN_PATHS, "POST")).toBe(true)
    expect(isForbiddenPath("/api/me", STAND_ACTION_FORBIDDEN_PATHS)).toBe(false)
    expect(isForbiddenPath("/api/session", STAND_ACTION_FORBIDDEN_PATHS)).toBe(false)
    // Паспорт: запись закрыта (стенд 15.10), чтение и учётки проекта открыты.
    expect(isForbiddenPath("/api/projects/p1/profile", STAND_ACTION_FORBIDDEN_PATHS, "PUT")).toBe(true)
    expect(isForbiddenPath("/api/projects/p1/profile/confirm", STAND_ACTION_FORBIDDEN_PATHS, "POST")).toBe(true)
    expect(isForbiddenPath("/api/projects/p1/profile", STAND_ACTION_FORBIDDEN_PATHS)).toBe(false)
    expect(isForbiddenPath("/api/projects/p1/credentials", STAND_ACTION_FORBIDDEN_PATHS, "POST")).toBe(false)
  })

  it("шаблоны путей выкладки и код проверяющего", () => {
    expect(pathMatchesGlob("packages/web/src/a.ts", "packages/**")).toBe(true)
    expect(pathMatchesGlob("Dockerfile.stage", "Dockerfile*")).toBe(true)
    expect(pathMatchesGlob("docs/a.md", "packages/**")).toBe(false)
    expect(pathMatchesGlob("src/a/b.ts", "src/")).toBe(true)
    expect(touchesChecker(["packages/server/src/_orchestrator/core.ts"])).toBe(true)
    expect(touchesChecker(["docs/orchestrator.md"])).toBe(false)
  })
})

describe("боевое окружение по имени", () => {
  it.each([
    ["production", true],
    ["Prod", true],
    ["prod-eu", true],
    ["production_2", true],
    ["LIVE", true],
    ["live-shop", true],
    ["stage", false],
    ["preproduction", false],
    ["products", false],
  ])("%s → %s", (name, expected) => {
    expect(isProductionEnvironment(name)).toBe(expected)
  })
})

describe("черновик полей «Приёмки» от роли", () => {
  it("новая запись дополняет черновик по полям, доступы — по отдельности", () => {
    const first = mergeAcceptanceFormDraft(null, { stagingUrl: "https://stage.shop.test", variant: "staging" })
    const second = mergeAcceptanceFormDraft(first, {
      environment: "staging",
      access: { testAccountCredential: "QA_BOT_LOGIN" },
    })
    const third = mergeAcceptanceFormDraft(second, { access: { loginPath: "/signin" }, stagingUrl: "https://qa.shop.test" })
    expect(third).toEqual({
      variant: "staging",
      stagingUrl: "https://qa.shop.test",
      environment: "staging",
      access: { testAccountCredential: "QA_BOT_LOGIN", loginPath: "/signin" },
    })
  })

  it("взаимоисключающие ответы снимают друг друга", () => {
    const withHost = mergeAcceptanceFormDraft({ noProduction: true, externalHosting: true }, {
      productionHost: "shop.test",
      deployWorkflow: "deploy-stage.yml",
    })
    expect(withHost).toEqual({ productionHost: "shop.test", deployWorkflow: "deploy-stage.yml" })
    const back = mergeAcceptanceFormDraft(withHost, { noProduction: true, externalHosting: true })
    expect(back).toEqual({ noProduction: true, externalHosting: true })
    // Не названное заново — остаётся как было.
    expect(mergeAcceptanceFormDraft(withHost, { environment: "qa" })).toEqual({ ...withHost, environment: "qa" })
  })

  const cases: readonly [string, Parameters<typeof acceptanceFormDraftRefusal>[0], string | null][] = [
    ["пустой черновик", {}, null],
    ["«у нас» доступен всегда", { variant: "ours" }, null],
    ["вариант В выключен на стенде", { variant: "staging" }, "variant_unavailable"],
    ["адрес не https", { stagingUrl: "http://stage.shop.test" }, "staging_url_not_https"],
    ["не адрес вовсе", { stagingUrl: "stage.shop.test" }, "staging_url_not_https"],
    ["тестовое окружение — боевой сайт", { stagingUrl: "https://www.shop.test/", productionHost: "shop.test" }, "staging_is_production"],
    ["поддомен боевого — тоже боевой", { stagingUrl: "https://stage.shop.test", productionHost: "shop.test" }, "staging_is_production"],
    ["разные сайты", { stagingUrl: "https://shop-stage.test", productionHost: "shop.test" }, null],
    ["логин и пароль в адресе", { stagingUrl: "https://qa:secret@stage.shop.test" }, "staging_url_has_secret"],
    ["параметры в адресе", { stagingUrl: "https://stage.shop.test/?token=abc" }, "staging_url_has_secret"],
    ["якорь в адресе", { stagingUrl: "https://stage.shop.test/#k=1" }, "staging_url_has_secret"],
    ["путь без параметров — можно", { stagingUrl: "https://stage.shop.test/app" }, null],
  ]
  it.each(cases)("%s", (_name, draft, refusal) => {
    expect(acceptanceFormDraftRefusal(draft, ["none"])).toBe(refusal)
  })

  it("включённый вариант принимается", () => {
    expect(acceptanceFormDraftRefusal({ variant: "staging" }, ["staging", "none"])).toBeNull()
  })

  it("вариант проверяется, только если его назвала эта запись", () => {
    const stored = { variant: "staging" as const, environment: "stage" }
    // Прежний вариант выключили на стенде — запись другого поля проходит.
    expect(acceptanceFormDraftRefusal(stored, ["none"], { incoming: { environment: "stage" } })).toBeNull()
    expect(acceptanceFormDraftRefusal(stored, ["none"], { incoming: { variant: "staging" } })).toBe("variant_unavailable")
  })

  it("боевой сайт из сохранённого раздела тоже в счёт", () => {
    expect(
      acceptanceFormDraftRefusal({ stagingUrl: "https://shop.test" }, [], { savedProductionHost: "shop.test" }),
    ).toBe("staging_is_production")
    expect(
      acceptanceFormDraftRefusal({ stagingUrl: "https://stage.other.test" }, [], { savedProductionHost: "shop.test" }),
    ).toBeNull()
  })
})
