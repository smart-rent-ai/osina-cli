import { describe, expect, it } from "vitest"
import { cliNextForMissing } from "./cli-key-rules.js"

/**
 * ЧТО ПРОСИТЬ, КОГДА КЛЮЧУ НЕ ХВАТАЕТ ПРАВ. Новый вход заменяет текущий ключ,
 * поэтому совет называет уровень, который сохранит уже имеющиеся «settings» и
 * «decisions». Живой онбординг 18.12: совет без текущего уровня водил агента
 * settings → decisions (настройки потеряны) → settings+decisions — четыре
 * «Разрешить» вместо двух.
 */
describe("cliNextForMissing", () => {
  it("ключу settings не хватает decisions — просить settings+decisions, а не decisions", () => {
    const next = cliNextForMissing(["decisions"], "settings")
    expect(next).toContain("osina login --level settings+decisions")
    expect(next).toContain("keeps the settings right your current key has")
  })

  it("ключу decisions не хватает settings — тоже settings+decisions", () => {
    expect(cliNextForMissing(["settings"], "decisions")).toContain("osina login --level settings+decisions")
  })

  it("ключу work не хватает settings — просто settings, без оговорки", () => {
    const next = cliNextForMissing(["settings"], "work")
    expect(next).toContain("osina login --level settings ")
    expect(next).not.toContain("keeps")
  })

  it("уровень неизвестен — как раньше: по одним недостающим правам", () => {
    expect(cliNextForMissing(["decisions"])).toContain("osina login --level decisions ")
    expect(cliNextForMissing(["work"], "read")).toContain("osina login --level work")
  })
})
