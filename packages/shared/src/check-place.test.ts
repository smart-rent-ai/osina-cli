import { describe, expect, it } from "vitest"
import {
  allowedCheckPlaces,
  checkPlaceAllowed,
  checkPlaceMatters,
  checkPlaceOfPass,
  checkPlacePlan,
  criterionCheckPlaceOf,
  defaultCheckPlaceFor,
  roundModeForCheckPlace,
  stagingPlaceAvailable,
} from "./check-place.js"

/**
 * МЕСТО РУЧНОЙ ПРОВЕРКИ У КРИТЕРИЯ (задача ALL-31, часть 3) — правила без базы.
 *
 * Сторож трёх обещаний: «на стенде» доступно только проекту с тестовым
 * окружением; пустая колонка значит сегодняшнее поведение; задача со
 * смешанными местами начинается локальным проходом (до слияния), а на стенд
 * уходит то, что осталось.
 */

describe("stagingPlaceAvailable / allowedCheckPlaces", () => {
  it("«на стенде» можно выбрать только у проекта, который проверяется на тестовом окружении", () => {
    expect(stagingPlaceAvailable("staging")).toBe(true)
    for (const mode of ["ours", "their_pr", "none", "self_check", null, undefined] as const) {
      expect(stagingPlaceAvailable(mode)).toBe(false)
      expect(checkPlaceAllowed("staging", mode)).toBe(false)
      // «Локально» доступно всегда: копию поднимаем мы сами.
      expect(checkPlaceAllowed("local", mode)).toBe(true)
    }
  })

  it("у проекта без стенда вариант «на стенде» серый с названной причиной", () => {
    expect(allowedCheckPlaces("ours")).toEqual([
      { place: "local", blocked: null },
      { place: "staging", blocked: "staging_off" },
    ])
    expect(allowedCheckPlaces("staging")).toEqual([
      { place: "local", blocked: null },
      { place: "staging", blocked: null },
    ])
  })
})

describe("criterionCheckPlaceOf / defaultCheckPlaceFor", () => {
  it("пустая колонка — умолчание проекта: стенд у способа В, иначе локально", () => {
    expect(criterionCheckPlaceOf(null, "staging")).toBe("staging")
    expect(criterionCheckPlaceOf(undefined, "staging")).toBe("staging")
    expect(criterionCheckPlaceOf(null, "ours")).toBe("local")
    expect(defaultCheckPlaceFor("staging")).toBe("staging")
    expect(defaultCheckPlaceFor("ours")).toBe("local")
    expect(defaultCheckPlaceFor(null)).toBe("local")
  })

  it("выбор человека читается как есть — но только там, где стенд вообще есть", () => {
    expect(criterionCheckPlaceOf("local", "staging")).toBe("local")
    expect(criterionCheckPlaceOf("staging", "staging")).toBe("staging")
    // Проект ушёл со стенда: «на стенде» читается как «локально», колонку в
    // базе за человека никто не переписывает.
    expect(criterionCheckPlaceOf("staging", "ours")).toBe("local")
    // Чужое значение — умолчание, а не поломка.
    expect(criterionCheckPlaceOf("на стенде", "staging")).toBe("staging")
  })
})

describe("checkPlaceOfPass / roundModeForCheckPlace", () => {
  it("круг «у нас» — проход локальных критериев, круг «на окружении» — проход стенда", () => {
    expect(checkPlaceOfPass("staging", "ours")).toBe("local")
    expect(checkPlaceOfPass("staging", "staging")).toBe("staging")
    expect(checkPlaceOfPass("staging", null)).toBe("local")
  })

  it("у проекта без стенда делить нечего — фильтра нет", () => {
    expect(checkPlaceOfPass("ours", "ours")).toBeNull()
    expect(checkPlaceOfPass(null, null)).toBeNull()
  })

  it("место прохода и способ круга — одно и то же, сказанное с двух сторон", () => {
    expect(roundModeForCheckPlace("local")).toBe("ours")
    expect(roundModeForCheckPlace("staging")).toBe("staging")
  })
})

describe("checkPlacePlan: порядок смешанной задачи", () => {
  const mixed = [
    { id: "c1", place: "local", verification: "screen", status: "pending" },
    { id: "c2", place: "staging", verification: "screen", status: "pending" },
    // Критерий «автотестом» места не имеет: его закрывает AQA.
    { id: "c3", place: "staging", verification: "test", status: "pending" },
    // Критерий «вы сами» — тоже: его смотрит человек.
    { id: "c4", place: "local", verification: "human", status: "pending" },
  ]

  it("делит только экранные критерии и начинает локальным проходом", () => {
    const plan = checkPlacePlan(mixed, "staging")
    expect(plan.local).toEqual(["c1"])
    expect(plan.staging).toEqual(["c2"])
    expect(plan.mixed).toBe(true)
    expect(plan.firstPass).toBe("local")
    expect(plan.stagingPending).toBe(true)
  })

  it("критерии стенда проверены — второго прохода больше не ждём", () => {
    const plan = checkPlacePlan(
      [
        { id: "c1", place: "local", verification: "screen", status: "passed" },
        { id: "c2", place: "staging", verification: "screen", status: "passed" },
      ],
      "staging",
    )
    expect(plan.stagingPending).toBe(false)
  })

  it("«тесты написаны» у критерия стенда — это ещё не проверено", () => {
    const plan = checkPlacePlan(
      [{ id: "c2", place: "staging", verification: "screen", status: "tests_written" }],
      "staging",
    )
    expect(plan.stagingPending).toBe(true)
    expect(plan.firstPass).toBe("staging")
    expect(plan.mixed).toBe(false)
  })

  it("без локальных критериев круг начинается на стенде — как сегодня", () => {
    const plan = checkPlacePlan(
      [{ id: "c2", place: null, verification: "screen", status: "pending" }],
      "staging",
    )
    expect(plan.staging).toEqual(["c2"])
    expect(plan.firstPass).toBe("staging")
  })

  it("у проекта без стенда все критерии локальные и делить нечего", () => {
    const plan = checkPlacePlan(mixed, "ours")
    expect(plan.local).toEqual(["c1", "c2"])
    expect(plan.staging).toEqual([])
    expect(plan.mixed).toBe(false)
    expect(plan.firstPass).toBeNull()
    expect(plan.stagingPending).toBe(false)
  })
})

describe("checkPlaceMatters", () => {
  it("место есть только у критериев, которые смотрят глазами на живом продукте", () => {
    // Пустая и незнакомая пометка — «на экране» (контракт постарше): умолчание
    // в сторону «как было».
    for (const v of ["screen", null, undefined, "whatever"]) expect(checkPlaceMatters(v)).toBe(true)
    // «Автотестом» закрывает AQA, «я сам» смотрит человек — им место не нужно,
    // и кнопок места у таких критериев нет.
    expect(checkPlaceMatters("test")).toBe(false)
    expect(checkPlaceMatters("human")).toBe(false)
  })
})
