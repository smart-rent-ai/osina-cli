/**
 * Язык программы `osina` — только английский (ALL-73, решение заказчика 09.12.2026).
 * Страж таблиц shared, из которых собираются тексты программы и ответы сервера ключу:
 * коды отказов, коды завершения, английская пара таблицы действий.
 */
import { describe, expect, it } from "vitest"
import { CLI_ERROR_CODES, CLI_EXIT_MEANING, CLI_EXIT_MEANING_RU } from "./cli-error-codes.js"
import { CLI_SURFACE } from "./cli-surface.js"
import { CLI_SURFACE_EN_TEXTS, cliSurfaceEnGaps, cliTitleEn } from "./cli-surface-en.js"

const CYRILLIC = /[А-Яа-яЁё]/

describe("английские тексты программы в shared", () => {
  it("у каждой строки таблицы действий есть английская пара (заголовок, второе имя, причины, условия)", () => {
    expect(cliSurfaceEnGaps(CLI_SURFACE)).toEqual([])
  })

  it("в английской паре таблицы действий нет кириллицы", () => {
    expect(CLI_SURFACE_EN_TEXTS.filter((t) => CYRILLIC.test(t))).toEqual([])
    expect(CLI_SURFACE.map((r) => cliTitleEn(r)).filter((t) => CYRILLIC.test(t))).toEqual([])
  })

  it("в таблице кодов отказов и кодов завершения нет кириллицы", () => {
    const bad = [
      ...Object.entries(CLI_ERROR_CODES).flatMap(([code, i]) => [i.meaning, i.next].filter((t) => CYRILLIC.test(t)).map((t) => `${code}: ${t}`)),
      ...Object.values(CLI_EXIT_MEANING).flatMap((m) => [m.title, m.agent].filter((t) => CYRILLIC.test(t))),
    ]
    expect(bad).toEqual([])
  })

  it("русская таблица кодов завершения — для проектного документа, с теми же кодами", () => {
    expect(Object.keys(CLI_EXIT_MEANING_RU)).toEqual(Object.keys(CLI_EXIT_MEANING))
  })
})
