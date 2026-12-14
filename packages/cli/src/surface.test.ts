/**
 * Таблица ↔ команды (приёмка С2): каждое действие ключа имеет команду, имена
 * не сталкиваются, у каждой команды есть справка и пример, и каждый пример
 * из справки разбирается программой.
 */
import { readFileSync } from "node:fs"
import { CLI_EXPERIMENTAL_WORD, CLI_MANUAL_ACTIONS, CLI_HOT_ACTIONS, CLI_PLANNED_ACTIONS, CLI_SURFACE, cliCommandOf, cliNamesOf, cliParamsOf, cliRowByName } from "@self/shared"
import { describe, expect, it } from "vitest"
import { COMMON_FLAGS, findCommand, parseCommandArgs } from "./command.js"
import { GUIDE_TEXT } from "./guide.js"
import { commandHelp, groupHelp, isHumanDecision, levelBadge, topHelp } from "./help.js"
import { allCommands } from "./run.js"
import { HANDWRITTEN_ACTIONS } from "./service.js"
import { shellSplit } from "./test-helpers.js"
import { CLI_VERSION } from "./version.js"

const commands = allCommands()
const keyNames = CLI_SURFACE.flatMap((r) => (r.kind === "key" ? cliNamesOf(r) : []))

describe("таблица ↔ команды", () => {
  it("каждое действие, доступное ключу, имеет ровно одну команду с тем же действием", () => {
    for (const name of keyNames) {
      const matching = commands.filter((c) => c.action === name)
      expect(matching.map((c) => c.words.join(" ")), name).toHaveLength(1)
    }
  })

  it("один набор имён: у ручной команды слова — это имя действия через пробел, у остальных — osina x <те же слова>", () => {
    for (const c of commands) {
      if (c.action === undefined) continue
      const words = c.action.split(".")
      expect(c.words, c.action).toEqual(HANDWRITTEN_ACTIONS.has(c.action) ? words : [CLI_EXPERIMENTAL_WORD, ...words])
      expect(c.words.join(" "), c.action).toBe(cliCommandOf(c.action))
    }
  })

  it("CLI_MANUAL_ACTIONS — ровно ручные команды: каждое имя — действие таблицы с ручной командой, и наоборот", () => {
    for (const name of CLI_MANUAL_ACTIONS) {
      expect(keyNames, name).toContain(name)
      expect(HANDWRITTEN_ACTIONS.has(name), name).toBe(true)
    }
    for (const name of HANDWRITTEN_ACTIONS) expect(CLI_MANUAL_ACTIONS, name).toContain(name)
  })

  it("один разделитель уровней: точка; внутри уровня — только латиница и дефис", () => {
    for (const name of keyNames) expect(name, name).toMatch(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/)
  })

  it("собранные из таблицы команды — только под osina x, с пометкой «экспериментальное»; обычная справка их не показывает", () => {
    const generated = commands.filter((c) => c.action !== undefined && !HANDWRITTEN_ACTIONS.has(c.action))
    expect(generated.length).toBeGreaterThan(0)
    for (const c of generated) {
      expect(c.words[0], c.words.join(" ")).toBe(CLI_EXPERIMENTAL_WORD)
      expect(commandHelp(c)).toContain("Experimental")
    }
    for (const c of commands.filter((x) => x.words[0] === CLI_EXPERIMENTAL_WORD)) expect(generated).toContain(c)
    const top = topHelp(commands, new Set(["login"]))
    const all = topHelp(commands, new Set(["login"]), true)
    // --help --all сворачивает экспериментальные по группам (оценка 3, п. 12): строка на группу, не на команду.
    const groups = new Set(generated.map((c) => c.words.slice(0, 2).join(" ")))
    for (const g of groups) expect(all).toContain(`  ${g} `)
    expect(all.split("\n").length).toBeLessThan(generated.length)
    expect(top).not.toContain(" revert-merged")
    expect(top).toContain("osina --help --all")
    expect(GUIDE_TEXT).not.toMatch(/osina x [a-z]/)
  })

  it("горячие действия с ручкой — команды; горячие без ручки — только запланированные", () => {
    for (const hot of CLI_HOT_ACTIONS) {
      const has = commands.some((c) => c.action === hot)
      if (!has) expect(Object.keys(CLI_PLANNED_ACTIONS), hot).toContain(hot)
    }
  })

  it("«только веб» и «никогда через ключ» команд не дают", () => {
    const keyed = new Set(keyNames)
    const actions = new Set(commands.flatMap((c) => (c.action === undefined ? [] : [c.action])))
    for (const a of actions) expect(keyed.has(a), a).toBe(true)
  })

  it("имена команд не сталкиваются, и ни одна команда не совпадает с названием группы", () => {
    const names = commands.map((c) => c.words.join(" "))
    expect(new Set(names).size).toBe(names.length)
    const groups = new Set(commands.filter((c) => c.words.length > 1).map((c) => c.words[0]))
    for (const c of commands) if (c.words.length === 1) expect(groups.has(c.words[0]), c.words[0]).toBe(false)
    // Ни одна команда не начинается словами другой команды: иначе длинную не вызвать.
    for (const a of commands) {
      for (const b of commands) {
        if (a === b || b.words.length <= a.words.length) continue
        expect(a.words.every((w, i) => b.words[i] === w), `${a.words.join(" ")} / ${b.words.join(" ")}`).toBe(false)
      }
    }
  })

  it("параметры пути у каждой строки названы, не повторяются и не совпадают с общими флагами", () => {
    const common = new Set(COMMON_FLAGS.map((f) => f.name))
    for (const r of CLI_SURFACE) {
      if (r.kind !== "key") continue
      const params = cliParamsOf(r.path)
      expect(params, r.path).not.toContain(null)
      expect(new Set(params).size, r.path).toBe(params.length)
      for (const p of params) expect(common.has(p ?? ""), `${r.path}: --${p}`).toBe(false)
    }
  })

  it("флаги каждой команды не повторяются", () => {
    for (const c of commands) {
      const names = [...COMMON_FLAGS, ...c.flags].map((f) => f.name)
      expect(new Set(names).size, c.words.join(" ")).toBe(names.length)
    }
  })

  it("у каждой команды есть описание, справка и хотя бы один пример", () => {
    for (const c of commands) {
      const name = c.words.join(" ")
      expect(c.summary.length, name).toBeGreaterThan(0)
      expect(c.examples.length, name).toBeGreaterThan(0)
      const help = commandHelp(c)
      expect(help, name).toContain(`osina ${name}`)
      expect(help, name).toContain("Example")
    }
  })

  it("справка сгенерированной команды называет уровень ключа и решение человека", () => {
    for (const c of commands) {
      if (c.action === undefined) continue
      const help = commandHelp(c)
      expect(help, c.action).toMatch(/Key level: (settings\+decisions|read|work|settings|decisions)/)
      expect(help, c.action).toMatch(/Human decision: (yes|no)/)
    }
  })

  it("каждый пример из справки разбирается программой в ту же команду", () => {
    for (const c of commands) {
      for (const example of c.examples) {
        const words = shellSplit(example)
        expect(words[0], example).toBe("osina")
        const found = findCommand(commands, words.slice(1))
        expect(found?.command, example).toBe(c)
        if (found === null) continue
        expect(() => parseCommandArgs(found.command, found.rest), example).not.toThrow()
      }
    }
  })

  it("версия программы совпадает с package.json", () => {
    const pkg: unknown = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
    expect(typeof pkg === "object" && pkg !== null && "version" in pkg ? pkg.version : null).toBe(CLI_VERSION)
  })
})

describe("пометка уровня в справке — из таблицы действий (оценка 3, п. 5–6)", () => {
  const rowsOf = (c: (typeof commands)[number]) =>
    [c.action, ...(c.actions ?? [])].flatMap((n) => {
      const r = n === undefined ? undefined : cliRowByName(n)
      return r === undefined ? [] : [r]
    })

  it("у каждой команды с действием таблицы пометка в списке и в справке — уровни её действий; составная — все разные", () => {
    for (const c of commands) {
      const rows = rowsOf(c)
      const b = levelBadge(c)
      if (rows.length === 0) {
        expect(b, c.words.join(" ")).toBeNull()
        continue
      }
      for (const r of rows) {
        const want = r.grant.humanDecision === "yes" ? `human decision · ${r.grant.level}` : `${r.grant.level}${r.grant.changesWhoDecides ? " · changes who decides" : ""}`
        expect(b?.split(" | "), c.words.join(" ")).toContain(want)
      }
      expect(commandHelp(c), c.words.join(" ")).toContain(`Key: [${b ?? ""}]`)
    }
    // Находка оценки: task delete — «решения» по таблице (стирает решения человека), и справка говорит то же.
    const del = commands.find((c) => c.words.join(" ") === "task delete")
    expect(del === undefined ? null : levelBadge(del)).toBe("decisions")
    expect(del?.details()).toContain("Key level: decisions")
    // Удаление проекта — оба права.
    const projectDelete = commands.find((c) => c.words.join(" ") === "project delete")
    expect(projectDelete === undefined ? null : levelBadge(projectDelete)).toBe("settings+decisions")
    // Составная команда показывает оба уровня.
    const github = commands.find((c) => c.words.join(" ") === "project github view")
    expect(github === undefined ? null : levelBadge(github)).toBe("read")
    const secretSet = commands.find((c) => c.words.join(" ") === "project secret set")
    expect(secretSet === undefined ? "" : (levelBadge(secretSet) ?? "")).toContain("settings")
    expect(secretSet === undefined ? "" : (levelBadge(secretSet) ?? "")).not.toContain("decisions")
  })

  it("строка «Key level:» в подробной справке называет уровень действия команды из таблицы", () => {
    const bad: string[] = []
    for (const c of commands) {
      const rows = rowsOf(c)
      if (rows.length === 0) continue
      const m = /Key level: (settings\+decisions|read|work|settings|decisions)/.exec(c.details())
      if (m === null) continue
      if (!rows.some((r) => r.grant.level === m[1])) bad.push(`${c.words.join(" ")}: в справке ${m[1]}, в таблице ${rows.map((r) => r.grant.level).join("/")}`)
    }
    expect(bad).toEqual([])
  })

  it("у решений человека нет звёздочки «что агент делает каждый день», и пометка — [human decision · decisions]", () => {
    for (const c of commands.filter((x) => x.words[0] !== CLI_EXPERIMENTAL_WORD)) {
      if (!isHumanDecision(c)) continue
      const help = groupHelp([c.words[0] ?? ""], commands)
      const line = help.split("\n").find((l) => l.trimStart().startsWith(`${c.words.slice(1).join(" ")}`) && l.includes(c.summary))
      expect(line, c.words.join(" ")).toBeDefined()
      expect(line, c.words.join(" ")).not.toMatch(/^\s+\S[^\s]*\*/)
      expect(line, c.words.join(" ")).toContain("[human decision · decisions")
    }
    for (const name of ["contract approve", "pr merge", "task approve", "failure abandon"]) {
      const c = commands.find((x) => x.words.join(" ") === name)
      expect(c === undefined ? false : isHumanDecision(c), name).toBe(true)
    }
  })
})
