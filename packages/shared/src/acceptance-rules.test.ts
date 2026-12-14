import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import {
  acceptanceRulesRefusal,
  AcceptanceRules,
  allowedMethods,
  checkAcceptanceNote,
  normalizeOverrideReason,
  noteHasSecret,
  OVERRIDE_REASON_HIDDEN,
  resolveCriterionVerification,
  checkWayFor,
  allowedCheckers,
  checkerAllowed,
  checkerBlocked,
  checkerOf,
  checkerVerification,
  CRITERION_CHECKERS,
  carryHumanChoices,
  normalizeCriterionText,
  type AcceptanceRuleMap,
} from "./acceptance-rules.js"
import { verificationFor } from "./domain.js"

/**
 * СЛОИ 2–3 ШАГА «ПРИЁМКА» (`.omc/plans/acceptance-mode.md` §3.10, §3.11, §11
 * пп. 2, 5): монотонное правило пометки критерия и фильтр особых указаний.
 */

describe("resolveCriterionVerification — монотонное правило", () => {
  const rules: AcceptanceRuleMap = {
    interface: "screen",
    logic: "test",
    api: "test",
    external: "human",
    content: "auto",
  }
  const cases: readonly [
    string,
    Parameters<typeof resolveCriterionVerification>[0],
    { verification: string; source: string; ruleVerification: string | null; overrideReason: string | null },
  ][] = [
    [
      "правило «вы» побеждает «браузер» ПМ и игнорирует причину",
      { pmMark: "screen", area: "external", rules, qaMode: "ours", overrideReason: "кнопка" },
      { verification: "human", source: "rule", ruleVerification: "human", overrideReason: null },
    ],
    [
      "правило «вы» побеждает «автотест» ПМ",
      { pmMark: "test", area: "external", rules, qaMode: "ours", overrideReason: undefined },
      { verification: "human", source: "rule", ruleVerification: "human", overrideReason: null },
    ],
    [
      "«человек» ПМ не перекрывается правилом «автотест» — отступление с причиной",
      { pmMark: "human", area: "logic", rules, qaMode: "ours", overrideReason: "тест не написать" },
      { verification: "human", source: "pm_override", ruleVerification: "test", overrideReason: "тест не написать" },
    ],
    [
      "пометка ПМ совпала с правилом → по правилу",
      { pmMark: "test", area: "logic", rules, qaMode: "ours", overrideReason: undefined },
      { verification: "test", source: "rule", ruleVerification: "test", overrideReason: null },
    ],
    [
      "пометка ПМ ≠ правилу «автотест» → пометка ПМ, отступление, причина",
      { pmMark: "screen", area: "logic", rules, qaMode: "ours", overrideReason: "подпись на экране" },
      { verification: "screen", source: "pm_override", ruleVerification: "test", overrideReason: "подпись на экране" },
    ],
    [
      "отступление без причины — причина пустая (экран пишет «не указана»)",
      { pmMark: "test", area: "interface", rules, qaMode: "ours", overrideReason: "  " },
      { verification: "test", source: "pm_override", ruleVerification: "screen", overrideReason: null },
    ],
    [
      "нет пометки ПМ → способ правила, по правилу",
      { pmMark: undefined, area: "api", rules, qaMode: "ours", overrideReason: undefined },
      { verification: "test", source: "rule", ruleVerification: "test", overrideReason: null },
    ],
    [
      "«решает Менеджер» → пометка ПМ",
      { pmMark: "human", area: "content", rules, qaMode: "ours", overrideReason: undefined },
      { verification: "human", source: "pm", ruleVerification: null, overrideReason: null },
    ],
    [
      "нет вида → пометка ПМ",
      { pmMark: "test", area: undefined, rules, qaMode: "ours", overrideReason: undefined },
      { verification: "test", source: "pm", ruleVerification: null, overrideReason: null },
    ],
    [
      "вид other → пометка ПМ",
      { pmMark: undefined, area: "other", rules, qaMode: "ours", overrideReason: undefined },
      { verification: "screen", source: "pm", ruleVerification: null, overrideReason: null },
    ],
    [
      "правила не прочитаны → пометка ПМ",
      { pmMark: "test", area: "external", rules: null, qaMode: "ours", overrideReason: undefined },
      { verification: "test", source: "pm", ruleVerification: null, overrideReason: null },
    ],
    [
      "Г: interface:screen, ПМ test → вы, по правилу",
      { pmMark: "test", area: "interface", rules, qaMode: "none", overrideReason: "x" },
      { verification: "human", source: "rule", ruleVerification: "human", overrideReason: null },
    ],
    [
      "Г: нет пометки ПМ при interface:screen → вы, по правилу",
      { pmMark: undefined, area: "interface", rules, qaMode: "none", overrideReason: undefined },
      { verification: "human", source: "rule", ruleVerification: "human", overrideReason: null },
    ],
  ]
  it.each(cases)("%s", (_name, input, expected) => {
    // Площадка не передана — ответ тот же, что до плана площадок (рычаг
    // ACCEPTANCE_SURFACES выключен), плюс пустая площадка.
    expect(resolveCriterionVerification(input)).toEqual({ ...expected, surface: null })
    expect(resolveCriterionVerification({ ...input, surface: null })).toEqual({ ...expected, surface: null })
  })

  it("Н2: просьба человека «проверь браузером» выполнима для «автотеста», но не для «вы»", () => {
    const v2 = resolveCriterionVerification({
      pmMark: "screen",
      area: "logic",
      rules: { logic: "test" },
      qaMode: "ours",
      overrideReason: "человек попросил браузером",
    })
    expect(v2).toMatchObject({ verification: "screen", source: "pm_override" })
    const locked = resolveCriterionVerification({
      pmMark: "screen",
      area: "external",
      rules: { external: "human" },
      qaMode: "ours",
      overrideReason: "человек попросил браузером",
    })
    expect(locked).toMatchObject({ verification: "human", source: "rule" })
  })

  it("отступление к «браузеру» при Г читается как «вы» (verificationFor)", () => {
    const r = resolveCriterionVerification({
      pmMark: "screen",
      area: "logic",
      rules: { logic: "test" },
      qaMode: "none",
      overrideReason: "x",
    })
    expect(r.source).toBe("pm_override")
    expect(verificationFor(r.verification, "none")).toBe("human")
  })
})

/**
 * ПЛОЩАДКА КРИТЕРИЯ (план `multi-ways.md` §3.2): площадка × вид × правило ×
 * способ проекта × пометка ПМ. Мобильное → «вы» жёстко; СЕРВЕР ИДЁТ ПО ТЕМ ЖЕ
 * ШАГАМ, ЧТО ВЕБ (задача ALL-31, часть 2: ручную проверку серверного критерия
 * делает QA скриптом запросов, прежнее правило «сервер → автотест» снято);
 * программа без адреса (`notLaunched`) — «ручная проверка» читается как
 * «автотест»; веб и пусто — как до плана.
 */
describe("resolveCriterionVerification — площадка критерия", () => {
  const rules: AcceptanceRuleMap = {
    interface: "screen",
    logic: "test",
    api: "test",
    external: "human",
    content: "auto",
  }
  type Row = readonly [
    surface: "server" | "web" | "mobile" | null,
    area: "interface" | "logic" | "external" | "content" | "other" | undefined,
    withRules: boolean,
    qaMode: "ours" | "none" | "their_pr",
    pmMark: "screen" | "test" | "human" | undefined,
    verification: "screen" | "test" | "human",
    source: "rule" | "pm" | "pm_override",
  ]
  const rows: readonly Row[] = [
    // мобильное — «вы» до всех шагов, что бы ни сказали правило и Менеджер
    ["mobile", "interface", true, "ours", "screen", "human", "rule"],
    ["mobile", "logic", true, "ours", "test", "human", "rule"],
    ["mobile", "other", true, "ours", "test", "human", "rule"],
    ["mobile", undefined, false, "ours", undefined, "human", "rule"],
    ["mobile", "content", true, "none", "test", "human", "rule"],
    // сервер: ручная проверка QA скриптом запросов — те же шаги, что у веба
    ["server", "interface", true, "ours", undefined, "screen", "rule"], // правило «браузер» = ручная проверка
    ["server", "interface", true, "ours", "screen", "screen", "rule"],
    ["server", "interface", true, "none", undefined, "human", "rule"], // «смотреть нечего» — «вы»
    ["server", "other", true, "ours", "screen", "screen", "pm"], // шаг «правила вида нет»
    ["server", undefined, false, "ours", undefined, "screen", "pm"],
    ["server", "content", true, "their_pr", "screen", "screen", "pm"], // «решает Менеджер»
    ["server", "logic", true, "ours", "screen", "screen", "pm_override"], // правило вида «автотест» — отступление ПМ
    // Правило вида «автотест» ручную проверку бэкенда НЕ снимает (шаг
    // С-сервер): автотест по критерию пишется и так, а запросами его всё равно
    // проверяют — иначе задача из одних серверных критериев опять шла бы
    // «только автотестом».
    ["server", "logic", true, "ours", undefined, "screen", "rule"],
    ["server", "logic", true, "ours", "test", "screen", "rule"],
    ["server", "content", true, "their_pr", "test", "screen", "rule"], // правила вида нет, пометка ПМ «автотест»
    ["server", "logic", true, "none", undefined, "test", "rule"], // «смотреть нечего»: нашей проверки нет вовсе
    // сервер не понижает «вы»
    ["server", "external", true, "ours", "test", "human", "rule"],
    ["server", "logic", true, "ours", "human", "human", "pm_override"],
    ["server", "other", true, "ours", "human", "human", "pm"],
    // веб и пусто — как до плана
    ["web", "interface", true, "ours", undefined, "screen", "rule"],
    ["web", "interface", true, "none", undefined, "human", "rule"],
    ["web", "logic", true, "ours", "screen", "screen", "pm_override"],
    ["web", "other", true, "ours", undefined, "screen", "pm"],
    [null, "interface", true, "ours", "test", "test", "pm_override"],
    [null, "other", true, "ours", undefined, "screen", "pm"],
  ]
  it.each(rows)(
    "площадка %s, вид %s, правила %s, способ %s, ПМ %s → %s (%s)",
    (surface, area, withRules, qaMode, pmMark, verification, source) => {
      const r = resolveCriterionVerification({
        pmMark,
        area,
        rules: withRules ? rules : null,
        qaMode,
        overrideReason: "причина",
        surface,
      })
      expect(r.verification).toBe(verification)
      expect(r.source).toBe(source)
      expect(r.surface).toBe(surface)
    },
  )

  it("программа без адреса: «ручная проверка» читается как «автотест» (срез С5)", () => {
    // Второй сайт проекта, который запуск не поднимает: открывать нечего и
    // звать нечего — критерий уходит автотесту, как и до ALL-31.
    const base = { pmMark: "screen" as const, area: "interface" as const, rules, qaMode: "ours" as const, overrideReason: null }
    expect(resolveCriterionVerification({ ...base, surface: "web", notLaunched: true })).toMatchObject({
      verification: "test",
      source: "rule",
    })
    expect(resolveCriterionVerification({ ...base, surface: "web", notLaunched: false })).toMatchObject({
      verification: "screen",
    })
    // Выбор человека «Я сам» признак не отменяет — он и так «вы».
    expect(
      resolveCriterionVerification({ ...base, surface: "web", notLaunched: true, humanChoice: "human" }),
    ).toMatchObject({ verification: "human", source: "human" })
    // Сервера без адреса шаг С-сервер тоже не касается: звать некуда.
    expect(
      resolveCriterionVerification({ ...base, pmMark: "test", surface: "server", notLaunched: true }),
    ).toMatchObject({ verification: "test" })
  })

  it("серверный критерий «Я сам» ручной проверки QA не получает (ALL-31 часть 2)", () => {
    // Человек забрал проверку себе — скрипта запросов по этому критерию нет,
    // а автотест по нему пишется всё равно (`criteriaForChecker` отдаёт AQA
    // все критерии договорённости).
    const base = { pmMark: "test" as const, area: "logic" as const, rules, qaMode: "ours" as const, overrideReason: null }
    expect(resolveCriterionVerification({ ...base, surface: "server", humanChoice: "human" })).toMatchObject({
      verification: "human",
      source: "human",
    })
    expect(resolveCriterionVerification({ ...base, surface: "server" })).toMatchObject({ verification: "screen" })
  })

  it("веб и пустая площадка дают ответ байт в байт как без площадки", () => {
    for (const area of ["interface", "logic", "external", "content", "other", undefined] as const) {
      for (const qaMode of ["ours", "none", "their_pr", "staging", null] as const) {
        for (const pmMark of ["screen", "test", "human", undefined] as const) {
          const base = { pmMark, area, rules, qaMode, overrideReason: "x" }
          const before = resolveCriterionVerification(base)
          expect(resolveCriterionVerification({ ...base, surface: "web" })).toEqual({ ...before, surface: "web" })
          expect(resolveCriterionVerification({ ...base, surface: null })).toEqual(before)
        }
      }
    }
  })
})

/**
 * ВЫБОР ЧЕЛОВЕКА «КТО ДЕЛАЕТ РУЧНУЮ ПРОВЕРКУ» (план `criterion-checker-choice.md`,
 * С1; ALL-31 части 1 и 2): матрица «ограничение × выбор × правило × способ».
 * Жёсткие ограничения (мобильное, «другое», способы без нашей проверки) выбор
 * не снимает; сервер ограничением больше не является (ручную проверку бэкенда
 * делает QA скриптом запросов); в остальном выбор у критерия главнее правила
 * вида (Р-2) и пометки Менеджера.
 */
describe("выбор человека «кто проверяет»", () => {
  const rules: AcceptanceRuleMap = { interface: "screen", logic: "test", external: "human", content: "human" }
  const modes = ["ours", "their_pr", "staging", "none", "self_check", null] as const
  const surfaces = ["web", "server", "mobile", null] as const

  it("allowedCheckers: на форме ровно два варианта — «по типу программы» и «Я сам»", () => {
    // ALL-31 часть 1: кнопок «Автотесты (AQA)» и «QA и я вместе» на форме нет.
    expect(CRITERION_CHECKERS).toEqual(["qa", "human"])
    for (const m of modes) {
      for (const sf of [...surfaces, "other" as const]) {
        expect(allowedCheckers(m, sf).map((o) => o.checker)).toEqual(["qa", "human"])
      }
    }
  })

  it("allowedCheckers: веб и бэкенд — оба варианта возможны, причина у серых", () => {
    expect(allowedCheckers("ours", null)).toEqual([
      { checker: "qa", blocked: null },
      { checker: "human", blocked: null },
    ])
    // Веб и сервер: ровно два состояния, ни одно не серое (ALL-31 часть 1).
    expect(allowedCheckers("ours", "web")).toEqual([
      { checker: "qa", blocked: null },
      { checker: "human", blocked: null },
    ])
    // Сервер больше не запрещает умолчание (ALL-31 часть 2): ручная проверка
    // бэкенда есть — скрипт запросов QA, поэтому варианты те же, что у веба.
    expect(allowedCheckers("ours", "server")).toEqual([
      { checker: "qa", blocked: null },
      { checker: "human", blocked: null },
    ])
    expect(allowedCheckers("ours", "server").every((o) => o.blocked === null)).toBe(true)
    // Но способ приёмки сервер не обходит: если нашей проверки нет, запросы
    // QA отправлять некуда — умолчание серое так же, как у веба.
    expect(allowedCheckers("none", "server").map((o) => o.blocked)).toEqual(["no_screen", null])
    expect(allowedCheckers("self_check", "server").map((o) => o.blocked)).toEqual(["self_check", null])
    // Мобильное и «другое»: проверяет только человек.
    expect(allowedCheckers("ours", "mobile").map((o) => o.blocked)).toEqual(["mobile", null])
    expect(allowedCheckers("ours", "other").map((o) => o.blocked)).toEqual(["other", null])
    // Способы без нашего браузера: умолчание недоступно, «Я сам» — всегда.
    expect(allowedCheckers("none", "web").map((o) => o.blocked)).toEqual(["no_screen", null])
    expect(allowedCheckers("self_check", null).map((o) => o.blocked)).toEqual(["self_check", null])
    expect(allowedCheckers("their_pr", null).every((o) => o.blocked === null)).toBe(true)
    expect(allowedCheckers("staging", "web").every((o) => o.blocked === null)).toBe(true)
  })

  it("снятые варианты «Автотесты (AQA)» и «QA и я вместе» невозможны везде", () => {
    for (const m of modes) {
      for (const sf of [...surfaces, "other" as const]) {
        expect(checkerBlocked("aqa", m, sf)).toBe("retired")
        expect(checkerBlocked("both", m, sf)).toBe("retired")
      }
    }
  })

  /**
   * ALL-31 часть 1, критерий 1 и 2: у критерия с программой Android, iOS
   * («мобильное») или «другое» способ ручной проверки — «проверяет
   * пользователь», и это не меняют ни правило проекта для вида требования, ни
   * попытка назначить другого проверяющего.
   */
  it.each(["mobile", "other"] as const)(
    "площадка %s: всегда «вы», ни правило вида, ни выбор проверяющего это не меняют",
    (surface) => {
      for (const m of modes) {
        for (const area of ["interface", "logic", "api", "external", "content", "other"] as const) {
          for (const rule of ["screen", "test", "human", "auto"] as const) {
            for (const pmMark of ["screen", "test", "human", undefined] as const) {
              for (const choice of ["qa", "aqa", "human", "both", null] as const) {
                const r = resolveCriterionVerification({
                  pmMark,
                  area,
                  rules: { interface: rule, logic: rule, api: rule, external: rule, content: rule },
                  qaMode: m,
                  overrideReason: "x",
                  surface,
                  humanChoice: choice,
                })
                expect(r.verification).toBe("human")
                expect(r.humanConfirm ?? false).toBe(false)
              }
            }
          }
        }
      }
    },
  )

  it("«Я сам» возможен всегда", () => {
    for (const m of modes) for (const sf of surfaces) expect(checkerAllowed("human", m, sf)).toBe(true)
  })

  it.each(CRITERION_CHECKERS.flatMap((c) => modes.flatMap((m) => surfaces.map((sf) => [c, m, sf] as const))))(
    "выбор %s, способ %s, площадка %s: возможный — источник «человек», невозможный не действует",
    (choice, qaMode, surface) => {
      for (const area of ["interface", "logic", "external", "content", "other"] as const) {
        for (const pmMark of ["screen", "test", "human", undefined] as const) {
          const base = { pmMark, area, rules, qaMode, overrideReason: "x", surface }
          const r = resolveCriterionVerification({ ...base, humanChoice: choice })
          if (checkerAllowed(choice, qaMode, surface)) {
            expect(r.source).toBe("human")
            expect(r.verification).toBe(checkerVerification(choice, surface).verification)
            expect(r.humanConfirm).toBe(false)
          } else {
            expect(r).toEqual(resolveCriterionVerification(base))
          }
        }
      }
    },
  )

  it("без выбора ответ байт в байт прежний", () => {
    const base = { pmMark: "screen" as const, area: "interface" as const, rules, qaMode: "ours" as const, overrideReason: null }
    expect(resolveCriterionVerification({ ...base, humanChoice: null })).toEqual(resolveCriterionVerification(base))
  })

  it("checkerOf: предвыбор — «Я сам» или «по типу программы»", () => {
    expect(checkerOf({ humanChoice: "human", verification: "human" })).toBe("human")
    expect(checkerOf({ humanChoice: "qa", verification: "screen" })).toBe("qa")
    // Критерий сервера без выбора: умолчание «по типу программы».
    expect(checkerOf({ verification: "test" })).toBe("qa")
    expect(checkerOf({ verification: "human" })).toBe("human")
    expect(checkerOf({ verification: null })).toBe("qa")
    // Снятые варианты у старых строк кнопкой не показываются.
    expect(checkerOf({ humanChoice: "both", verification: "screen", humanConfirm: true })).toBe("qa")
    expect(checkerOf({ humanChoice: "aqa", verification: "test" })).toBe("qa")
  })
})

/**
 * ПЕРЕНОС ВЫБОРА В НОВУЮ ВЕРСИЮ (план `criterion-checker-choice.md`, С2): к
 * критерию с тем же текстом и только если вариант всё ещё возможен; всё
 * прочее — громко «снято».
 */
describe("carryHumanChoices — перенос выбора человека", () => {
  it("тот же текст (регистр, пробелы, точка не важны) — выбор переносится", () => {
    expect(normalizeCriterionText("  Фильтр   по ЦЕНЕ работает. ")).toBe("фильтр по цене работает")
    const r = carryHumanChoices(
      [{ statement: "Фильтр по цене работает", checker: "human" as const }],
      [{ statement: "фильтр  по цене работает.", surface: null }, { statement: "новый", surface: null }],
      "ours",
    )
    expect(r.carried.map((c) => c?.checker ?? null)).toEqual(["human", null])
    expect(r.dropped).toEqual([])
  })

  it("критерий переписан — выбор снят с причиной changed", () => {
    const r = carryHumanChoices(
      [{ statement: "Фильтр по цене", checker: "aqa" as const }],
      [{ statement: "Фильтр по цене и по дате", surface: null }],
      "ours",
    )
    expect(r.carried).toEqual([null])
    expect(r.dropped).toEqual([{ statement: "Фильтр по цене", checker: "aqa", reason: "changed" }])
  })

  it("вариант стал невозможен (способ или площадка) — снят с причиной blocked", () => {
    const r = carryHumanChoices(
      [
        { statement: "экран", checker: "qa" as const },
        { statement: "телефон", checker: "both" as const },
      ],
      [
        { statement: "экран", surface: null },
        { statement: "телефон", surface: "mobile" },
      ],
      "none",
    )
    expect(r.carried).toEqual([null, null])
    expect(r.dropped.map((d) => [d.statement, d.reason])).toEqual([
      ["экран", "blocked"],
      ["телефон", "blocked"],
    ])
  })

  it("один прежний выбор — не более одному новому критерию", () => {
    const r = carryHumanChoices(
      [{ statement: "а", checker: "human" as const }],
      [{ statement: "а", surface: null }, { statement: "а", surface: null }],
      null,
    )
    expect(r.carried.map((c) => c?.checker ?? null)).toEqual(["human", null])
  })
})

describe("checkWayFor — способ задачи из итоговых пометок", () => {
  const c = (surface: "server" | "web" | "mobile" | null, verification: "screen" | "test" | "human") => ({
    surface,
    verification,
  })
  const rows: readonly [string, boolean, ReturnType<typeof c>[], "none" | "project"][] = [
    ["серверная задача: только автотесты", false, [c("server", "test"), c("server", "test")], "none"],
    ["сервер + мобильное", false, [c("server", "test"), c("mobile", "human")], "none"],
    // ALL-31, часть 2: серверный критерий ручной проверки поднимает продукт —
    // скрипту запросов QA нужен работающий бэкенд (стенд или наша копия).
    ["серверный критерий ручной проверки", false, [c("server", "screen")], "project"],
    ["серверный критерий «вы» продукт не поднимает", false, [c("server", "human")], "none"],
    ["только автотесты НЕ снимают серверную ручную проверку", true, [c("server", "screen")], "project"],
    ["веб-задача, где все критерии «тест»", false, [c("web", "test"), c(null, "test")], "none"],
    ["один веб-критерий «браузер»", false, [c("server", "test"), c("web", "screen")], "project"],
    ["веб-критерий «вы» — превью нужно человеку", false, [c("web", "human"), c("server", "test")], "project"],
    ["все критерии без площадки, пометки «вы»", false, [c(null, "human"), c(null, "human")], "project"],
    ["критерий без площадки «браузер»", false, [c(null, "screen")], "project"],
    ["веб + мобильное", false, [c("web", "screen"), c("mobile", "human")], "project"],
    ["только автотесты без экрана", true, [c("server", "test"), c(null, "test")], "none"],
    ["только автотесты НЕ снимают веб-«браузер» (М-1)", true, [c("web", "screen")], "project"],
    ["только автотесты НЕ снимают критерий без площадки «вы»", true, [c(null, "human"), c("server", "test")], "project"],
    ["только автотесты + мобильное — экрана для превью нет", true, [c("mobile", "human")], "none"],
    ["пустой контракт", false, [], "none"],
  ]
  it.each(rows)("%s", (_name, testsOnly, criteria, expected) => {
    expect(checkWayFor({ testsOnly, criteria })).toBe(expected)
  })
})

describe("checkAcceptanceNote — фильтр указаний", () => {
  const refused: readonly [string, string][] = [
    ["зайди на https://shop.com", "note_has_address"],
    ["проверять shop.com/api", "note_has_address"],
    ["ссылка на docs.shop.ru", "note_has_address"],
    ["сервер 10.0.0.5", "note_has_address"],
    ["ходить на [::1]", "note_has_address"],
    ["карта 5100 0000 0000 0008 для оплаты", "note_has_secret"],
    ["ключ sk_live_51HabcDEF", "note_has_secret"],
    ["pk_live_51Habcdef", "note_has_secret"],
    ["токен ghp_abcdefghij1234567890", "note_has_secret"],
    ["пароль: qwerty123", "note_has_secret"],
    ["пароль менеджера: qwerty123", "note_has_secret"],
    ["пароль qwerty123", "note_has_secret"],
    ["password is hunter2", "note_has_secret"],
    ["пароль: qwerty", "note_has_secret"],
    ["логин admin пароль Qwerty!23", "note_has_secret"],
    ["пароль — Qwerty!23", "note_has_secret"],
    ["проверять на localhost:3000", "note_has_address"],
    ["сервис printer.local", "note_has_address"],
    ["ходить в api.internal", "note_has_address"],
    ["роутер gw.lan", "note_has_address"],
    ["password=S3cr3t!", "note_has_secret"],
    ["входить как admin:secret@", "note_has_secret"],
    ["aB3dE5fG7hI9jK1lM3nO5pQ7rS9tU1vW", "note_has_secret"],
    ["первая строка\nвторая", "note_has_newline"],
  ]
  it.each(refused)("отвергает «%s» → %s", (text, code) => {
    expect(checkAcceptanceNote(text)).toBe(code)
  })

  const passed = [
    "проверять на телефоне",
    "версия 1.2",
    "скидка 10% от 5 000 ₽",
    "раздел оплаты не трогать",
    "ошибки API всегда в формате {code, message}",
    "оплату проверять тестовой картой 4242 4242 4242 4242",
    "тестовая карта 4111 1111 1111 1111",
    "в ответе есть поле token: string",
    "поле token: string",
    "password field is required",
    "пароль не короче 8 символов",
    "поле password: required",
    "ключ: не трогать оплату",
  ]
  it.each(passed)("пропускает «%s»", (text) => {
    expect(checkAcceptanceNote(text)).toBeNull()
  })

  it("фильтр секретов для PR пропускает имена файлов и домены, ловит пароль", () => {
    expect(noteHasSecret("обновить README.md")).toBe(false)
    expect(noteHasSecret("точка входа app.py")).toBe(false)
    expect(noteHasSecret("скрипт deploy.sh")).toBe(false)
    expect(noteHasSecret("ссылка на docs.shop.ru")).toBe(false)
    expect(noteHasSecret("пароль: qwerty123")).toBe(true)
    expect(noteHasSecret("sk_live_51HabcDEF")).toBe(true)
  })

  it("причина отступления: только секреты скрываются, адрес остаётся", () => {
    expect(normalizeOverrideReason("проверить на shop.com")).toBe("проверить на shop.com")
    expect(normalizeOverrideReason("пароль: qwerty123")).toBe(OVERRIDE_REASON_HIDDEN)
    expect(normalizeOverrideReason(42)).toBeNull()
    expect(normalizeOverrideReason("x".repeat(400))).toHaveLength(300)
  })
})

describe("acceptanceRulesRefusal / allowedMethods", () => {
  it("потолки, фильтр и способы вне списка", () => {
    const ok = { rules: { interface: "screen" as const }, notes: ["проверять на телефоне"] }
    expect(acceptanceRulesRefusal(ok, "ours")).toBeNull()
    expect(acceptanceRulesRefusal({ rules: {}, notes: Array.from({ length: 9 }, (_, i) => `п${i}`) }, "ours")).toEqual({
      code: "acceptance_notes_too_many",
    })
    expect(acceptanceRulesRefusal({ rules: {}, notes: ["x".repeat(301)] }, "ours")).toEqual({
      code: "acceptance_note_too_long",
      index: 0,
    })
    expect(acceptanceRulesRefusal({ rules: {}, notes: ["ok", "https://shop.com"] }, "ours")).toEqual({
      code: "acceptance_note_refused",
      index: 1,
      reason: "note_has_address",
    })
    expect(acceptanceRulesRefusal({ rules: { api: "screen" }, notes: [] }, "ours")).toEqual({
      code: "acceptance_method_not_allowed",
      area: "api",
      method: "screen",
    })
    // Исключение: «интерфейс — браузер» при Г сохраняется (читается как «вы»).
    expect(acceptanceRulesRefusal({ rules: { interface: "screen" }, notes: [] }, "none")).toBeNull()
    expect(acceptanceRulesRefusal({ rules: { logic: "screen" }, notes: [] }, "none")).toEqual({
      code: "acceptance_method_not_allowed",
      area: "logic",
      method: "screen",
    })
  })

  it("способы видов", () => {
    expect(allowedMethods("none", "interface")).not.toContain("screen")
    expect(allowedMethods("ours", "api")).not.toContain("screen")
    expect(allowedMethods("ours", "content")).toEqual(["human", "auto"])
  })

  it("снимок разбирается строго: лишнее поле — ошибка", () => {
    const decode = Schema.decodeUnknownEither(AcceptanceRules, { onExcessProperty: "error" })
    expect(decode({ v: 1, rules: {}, notes: [] })._tag).toBe("Right")
    expect(decode({ v: 1, rules: { payments: "human" }, notes: [] })._tag).toBe("Left")
  })
})
