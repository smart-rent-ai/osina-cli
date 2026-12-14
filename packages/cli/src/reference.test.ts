/** Справочник команд совпадает с программой (ревью дизайна 08.12, находка 10). */
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { commandsReference, exitCodesTable, pinnedCount } from "./reference.js"
import { IN_MONOREPO } from "./test-helpers.js"

const doc = readFileSync(new URL("../../../docs/osina-cli-commands.md", import.meta.url), "utf8")

describe("docs/osina-cli-commands.md", () => {
  it("собран из программы: совпадает с commandsReference() (обновить — pnpm --filter @self/cli docs)", () => {
    expect(doc).toBe(commandsReference())
  })

  it("число закреплённых ответов — одно и совпадает с таблицей действий", () => {
    const numbers = [...doc.matchAll(/strict \(pinned\) response shape: (\d+)/g)].map((m) => Number(m[1]))
    expect(numbers).toEqual([pinnedCount()])
  })

  it.skipIf(!IN_MONOREPO)("таблица кодов завершения в docs/osina-cli.md собрана из общей таблицы", () => {
    const principles = readFileSync(new URL("../../../docs/osina-cli.md", import.meta.url), "utf8")
    expect(principles).toContain(exitCodesTable("ru"))
  })

  it("без журнала разработки и внутреннего словаря", () => {
    expect(doc).not.toMatch(/срез[ае]? С\d|ручка веба|рычаг|\bslice C\d|\bweb route\b/i)
  })
})
