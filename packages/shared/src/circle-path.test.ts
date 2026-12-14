import { describe, expect, it } from "vitest"
import { checkPlacePlan } from "./check-place.js"
import {
  checkPlaceOfPassByRule,
  checkPlacePlanByRule,
  circleCasesOf,
  circlePathOf,
  defaultCheckPlaceOf,
  placeOfCase,
  screenCasesBySelfStand,
  type CheckSetup,
  type CircleCases,
} from "./circle-path.js"

/**
 * ПУТЬ КРУГА ПО МЕСТАМ КЕЙСОВ — таблица §2 плана «Manual QA и AQA как два
 * агента», срез 5. Каждая строка таблицы — свой тест (критерий 10). Строка 15
 * («нет команды тестов») — не путь, а остановка AQA посреди круга: путь от неё
 * не зависит, это и проверяется.
 */

const NOTHING: CheckSetup = { localLaunch: false, launchBroken: false, stagingCheckId: null, selfCheckId: null, refused: false }
const LAUNCH: CheckSetup = { ...NOTHING, localLaunch: true }
const STAND: CheckSetup = { ...NOTHING, stagingCheckId: "check-staging" }
const BOTH: CheckSetup = { ...LAUNCH, stagingCheckId: "check-staging" }
const SELF: CheckSetup = { ...NOTHING, selfCheckId: "check-self" }
const cases = (c: Partial<CircleCases>): CircleCases => ({ local: 0, staging: 0, human: 0, test: 0, ...c })

describe("circlePathOf — таблица §2", () => {
  it("1. только Л (+Т), запуск: наша сборка, вливание после Гейта 4", () => {
    expect(circlePathOf(cases({ local: 2, test: 1 }), LAUNCH, true)).toEqual({
      kind: "path", mode: "ours", firstPassMode: null, hunt: true, mergeAt: "gate4", stagingWait: false, aqa: true, aqaLocalBuild: true,
    })
  })

  it("2. Л + Ч, запуск: как 1 — у Ч кнопки на Гейте 4", () => {
    expect(circlePathOf(cases({ local: 1, human: 2 }), LAUNCH, true)).toMatchObject({ mode: "ours", hunt: true, mergeAt: "gate4" })
  })

  it("3. только С, стенд: вливание после Гейта 2, ожидание выкладки, охота по стенду", () => {
    expect(circlePathOf(cases({ staging: 2 }), STAND, true)).toEqual({
      kind: "path", mode: "staging", firstPassMode: null, hunt: true, mergeAt: "gate2", stagingWait: true, aqa: true, aqaLocalBuild: false,
    })
  })

  it("4. Л + С, запуск и стенд: проход 1 у нас, вливание после него, проход 2 на стенде", () => {
    expect(circlePathOf(cases({ local: 1, staging: 1 }), BOTH, true)).toEqual({
      kind: "path", mode: "staging", firstPassMode: "ours", hunt: true, mergeAt: "after_first_pass", stagingWait: true, aqa: true,
      aqaLocalBuild: true,
    })
  })

  it("5. С + Ч, стенд: как 3", () => {
    expect(circlePathOf(cases({ staging: 1, human: 1 }), STAND, true)).toMatchObject({ mode: "staging", mergeAt: "gate2", stagingWait: true })
  })

  it("6. только Ч, стенд Д: путь Д, без охоты", () => {
    expect(circlePathOf(cases({ human: 2 }), SELF, true)).toEqual({
      kind: "path", mode: "self_check", firstPassMode: null, hunt: false, mergeAt: "gate2", stagingWait: true, aqa: true,
      aqaLocalBuild: false,
    })
  })

  it("7. только Ч, запуск, стенда Д нет: наша сборка без охоты и без ожидания выкладки", () => {
    expect(circlePathOf(cases({ human: 2 }), LAUNCH, true)).toEqual({
      kind: "path", mode: "ours", firstPassMode: null, hunt: false, mergeAt: "gate4", stagingWait: false, aqa: true, aqaLocalBuild: true,
    })
  })

  it("8. только Т (смотреть нечего): идёт раньше блокировки, при любой настройке", () => {
    for (const setup of [NOTHING, LAUNCH, STAND]) {
      expect(circlePathOf(cases({ test: 3 }), setup, true)).toMatchObject({ kind: "path", mode: "none", hunt: false, mergeAt: "gate4" })
    }
    // Договорённость «смотреть нечего» (кейсы «вы» без экрана) — тоже строка 8.
    expect(circlePathOf(cases({ human: 1, nothingToSee: true }), NOTHING, true)).toMatchObject({ mode: "none" })
  })

  it("9. отказ проекта: без Manual QA, AQA есть, вливание после Гейта 4", () => {
    expect(circlePathOf(cases({ local: 2, staging: 1 }), { ...NOTHING, refused: true }, true)).toEqual({
      kind: "path", mode: "none", firstPassMode: null, hunt: false, mergeAt: "gate4", stagingWait: false, aqa: true, aqaLocalBuild: false,
    })
    // В-9: отказ от ручной проверки, а запуск настроен — сборка для автотестов интерфейса поднимается.
    expect(circlePathOf(cases({ local: 1 }), { ...LAUNCH, refused: true }, true)).toMatchObject({ mode: "none", aqaLocalBuild: true })
  })

  it("10. Л или С есть, ничего не настроено, отказа нет — блокировка (при любой AQA)", () => {
    for (const aqa of [true, false]) {
      expect(circlePathOf(cases({ local: 1 }), NOTHING, aqa)).toEqual({ kind: "block" })
      expect(circlePathOf(cases({ staging: 1 }), NOTHING, aqa)).toEqual({ kind: "block" })
    }
  })

  it("11. только Ч, стенда Д нет, AQA выкл: Гейт 4 сразу с предупреждением", () => {
    expect(circlePathOf(cases({ human: 1 }), LAUNCH, false)).toEqual({
      kind: "path", mode: "ours", firstPassMode: null, hunt: false, mergeAt: "gate4", stagingWait: false, aqa: false,
      nothingCheckedAfterCode: true, aqaLocalBuild: true,
    })
  })

  it("12. только Ч, стенд Д, AQA выкл: ожидание выкладки и «Проверьте на своём стенде»", () => {
    expect(circlePathOf(cases({ human: 1 }), SELF, false)).toMatchObject({ mode: "self_check", stagingWait: true, aqa: false })
  })

  it("13. Л есть, запуск не настроен, стенд есть — блокировка", () => {
    expect(circlePathOf(cases({ local: 1, staging: 1 }), STAND, true)).toEqual({ kind: "block" })
    expect(circlePathOf(cases({ local: 1 }), STAND, true)).toEqual({ kind: "block" })
  })

  it("14. AQA выкл: путь как в строках 1–9, только без автотестов", () => {
    expect(circlePathOf(cases({ local: 1 }), LAUNCH, false)).toMatchObject({ mode: "ours", hunt: true, aqa: false })
    expect(circlePathOf(cases({ staging: 1 }), STAND, false)).toMatchObject({ mode: "staging", aqa: false })
    expect(circlePathOf(cases({ local: 1 }), LAUNCH, false)).not.toHaveProperty("nothingCheckedAfterCode")
  })

  it("15. нет команды тестов: путь тот же (остановка AQA — посреди круга, не здесь)", () => {
    expect(circlePathOf(cases({ local: 1, test: 2 }), LAUNCH, true)).toEqual(circlePathOf(cases({ local: 1 }), LAUNCH, true))
  })

  it("16. только Ч (веб), ничего не настроено, отказа нет — блокировка", () => {
    expect(circlePathOf(cases({ human: 2 }), NOTHING, true)).toEqual({ kind: "block" })
  })

  it("16а (В-12). только Ч, стенд В, без запуска и без стенда Д — путь Д на стенде заказчика", () => {
    expect(circlePathOf(cases({ human: 2 }), STAND, true)).toEqual({
      kind: "path",
      mode: "self_check",
      firstPassMode: null,
      hunt: false,
      mergeAt: "gate2",
      stagingWait: true,
      aqa: true,
      aqaLocalBuild: false,
    })
  })
})

describe("проект «проверяю сам на своём стенде» (Н-B04): кейсы «на экране» — у человека", () => {
  const crit = (place: string | null, verification: string) => ({ place, verification })
  const L = crit("local", "screen")
  const S = crit("staging", "screen")
  const N = crit(null, "screen")
  const H = crit(null, "human")
  const T = crit(null, "test")
  const withLaunch = { ...SELF, localLaunch: true }
  const withStand = { ...SELF, stagingCheckId: "check-staging" }
  const withBoth = { ...SELF, localLaunch: true, stagingCheckId: "check-staging" }
  // Таблица: настройка × кейсы → путь. Свой стенд есть всегда — путь Д.
  const rows: readonly [string, CheckSetup, readonly { place: string | null; verification: string }[]][] = [
    ["свой стенд, ничего больше; Л", SELF, [L, T]],
    ["свой стенд, ничего больше; Л + С", SELF, [L, S]],
    ["свой стенд + запуск; Л + С", withLaunch, [L, S]],
    ["свой стенд + запуск; только Л", withLaunch, [L]],
    ["свой стенд + стенд заказчика; Л + С", withStand, [L, S, H]],
    ["свой стенд + всё; пустое место", withBoth, [N]],
  ]
  for (const [name, setup, criteria] of rows) {
    it(name, () => {
      const self = screenCasesBySelfStand(setup)
      expect(self).toBe(true)
      const c = circleCasesOf(criteria, "places", "self_check", self)
      expect(c.local + c.staging).toBe(0)
      expect(c.human).toBe(criteria.filter((x) => x.verification !== "test").length)
      expect(circlePathOf(c, setup, true)).toMatchObject({ kind: "path", mode: "self_check", hunt: false, mergeAt: "gate2", stagingWait: true })
      // Делить по местам нечего: ни удержания вливания, ни прохода «на стенде».
      const plan = checkPlacePlanByRule(
        criteria.map((x, i) => ({ id: `c${i}`, ...x })),
        "places",
        "self_check",
        self,
      )
      expect(plan).toMatchObject({ local: [], staging: [], mixed: false, firstPass: null, stagingPending: false })
    })
  }

  it("отказ проекта при своём стенде — путь без проверки, как раньше (отказ раньше всего)", () => {
    const refused = { ...SELF, refused: true }
    const c = circleCasesOf([L, S], "places", "self_check", screenCasesBySelfStand(refused))
    expect(circlePathOf(c, refused, true)).toMatchObject({ kind: "path", mode: "none", hunt: false })
  })

  it("без своего стенда — как раньше: Л без запуска — блокировка, места делятся", () => {
    expect(screenCasesBySelfStand(NOTHING)).toBe(false)
    const c = circleCasesOf([L, S], "places", "ours", screenCasesBySelfStand(NOTHING))
    expect(c).toEqual(cases({ local: 1, staging: 1 }))
    expect(circlePathOf(c, NOTHING, true)).toEqual({ kind: "block" })
    expect(checkPlacePlanByRule([{ id: "a", ...L }, { id: "b", ...S }], "places", "ours").mixed).toBe(true)
  })
})

describe("место кейса по правилу круга", () => {
  it("умолчание нового кейса: проект В — «на стенде», иначе «локально»", () => {
    expect(defaultCheckPlaceOf("staging")).toBe("staging")
    for (const mode of ["ours", "their_pr", "none", "self_check", null, undefined] as const)
      expect(defaultCheckPlaceOf(mode)).toBe("local")
  })

  it("новое правило: записанное место как есть, у любого проекта; пустое — умолчание проекта", () => {
    expect(placeOfCase("staging", "places", "ours")).toBe("staging")
    expect(placeOfCase("local", "places", "staging")).toBe("local")
    expect(placeOfCase(null, "places", "staging")).toBe("staging")
    expect(placeOfCase(null, "places", "ours")).toBe("local")
  })

  it("прежнее правило (круг без отметки): «спящий» staging у проекта не-В читается «локально»", () => {
    expect(placeOfCase("staging", null, "ours")).toBe("local")
    expect(placeOfCase(null, null, "staging")).toBe("staging")
  })

  it("раскладка кейсов: «проверяю сам» и «автотестом» — не места", () => {
    const criteria = [
      { place: "staging", verification: "screen" },
      { place: null, verification: null },
      { place: "staging", verification: "human" },
      { place: "local", verification: "test" },
    ]
    expect(circleCasesOf(criteria, "places", "ours")).toEqual({ local: 1, staging: 1, human: 1, test: 1 })
    expect(circleCasesOf(criteria, null, "ours")).toEqual({ local: 2, staging: 0, human: 1, test: 1 })
  })
})

describe("проходы задачи по правилу круга", () => {
  const criteria = [
    { id: "s", place: "staging", verification: "screen", status: "pending" },
    { id: "l", place: "local", verification: "screen", status: "pending" },
    { id: "h", place: "staging", verification: "human", status: "pending" },
  ]

  it("прежнее правило — прежний план байт в байт", () => {
    for (const mode of ["ours", "staging", null] as const)
      expect(checkPlacePlanByRule(criteria, null, mode)).toEqual(checkPlacePlan(criteria, mode))
  })

  it("новое правило: место у любого проекта, «проверяю сам» — не место, проход 1 — «локально»", () => {
    expect(checkPlacePlanByRule(criteria, "places", "ours")).toEqual({
      local: ["l"], staging: ["s"], mixed: true, firstPass: "local", stagingPending: true,
    })
  })

  it("новое правило без кейсов «на стенде» — делить нечего", () => {
    const plan = checkPlacePlanByRule([criteria[1]!], "places", "staging")
    expect(plan.firstPass).toBeNull()
    expect(checkPlaceOfPassByRule("places", "staging", "ours", plan)).toBeNull()
  })

  it("проход по способу круга: «на стенде» — второй проход, иначе — «локально»", () => {
    const plan = checkPlacePlanByRule(criteria, "places", "ours")
    expect(checkPlaceOfPassByRule("places", "ours", "ours", plan)).toBe("local")
    expect(checkPlaceOfPassByRule("places", "ours", "staging", plan)).toBe("staging")
    // Прежнее правило у проекта не-В — делить нечего.
    expect(checkPlaceOfPassByRule(null, "ours", "staging", plan)).toBeNull()
  })
})
