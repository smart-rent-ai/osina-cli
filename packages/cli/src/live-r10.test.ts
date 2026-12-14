/**
 * ЖИВОЙ ПРОХОД НА ЛОКАЛЬНОМ СТЕНДЕ 10.12 (ALL-73, r10): дефекты программы.
 *
 *  - Д3: проект аргументом — у каждой команды `osina project …`, где он
 *    единственный объект; аргумент и `--project` с разными значениями — код 2;
 *  - Д5: пустой отпечаток `--expect ""` — неверный вызов (код 2), а не
 *    «состояние изменилось» (код 15), и ничего не уходит на сервер;
 *  - Д6: описание `--url` называет адрес по умолчанию этой сборки;
 *  - неизвестная команда не повторяет значения аргументов.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { findCommand, urlFlagHelp } from "./command.js"
import { EXIT } from "./errors.js"
import { allCommands } from "./run.js"
import { fakeIo, json, osina, parseJsonLine, startServer, tempConfigDir, TOKEN, type FakeServer } from "./test-helpers.js"

const PID = "2b7e40aa-0000-4000-8000-000000000002"
const OTHER = "2b7e40aa-0000-4000-8000-0000000000ff"
const TID = "3f9a1c07-0000-4000-8000-000000000001"

const commands = allCommands()

/** Команды `project …` без своего аргумента (проект — единственный объект). */
const PROJECT_ONLY = [
  "project acceptance view",
  "project launch view",
  "project github view",
  "project passport view",
  "project repo list",
  "project program list",
  "project docs list",
  "project secret list",
  "project ssh list",
  "project mcp list",
  "project jira view",
  "project preview view",
  "project usage",
  "project context list",
]

describe("Д3: проект аргументом у команд project …", () => {
  let server: FakeServer
  let dir: string
  const io = () => fakeIo({ env: { OSINA_TOKEN: TOKEN, OSINA_URL: server.url, OSINA_CONFIG_DIR: dir } })

  beforeEach(async () => {
    dir = await tempConfigDir()
    server = await startServer((_req, res) => json(res, 200, {}))
  })
  afterEach(async () => {
    await server.close()
  })

  it("каждая команда project … без своего аргумента принимает проект аргументом (Usage: [<project>])", () => {
    const bad: string[] = []
    for (const c of commands.filter((x) => x.words[0] === "project" && x.flags.some((f) => f.name === "project"))) {
      const own = c.args !== undefined && c.args !== "" && c.args !== "[<project>]"
      // Лишний аргумент у команды с секретом (github set, ssh add …) — признак секрета: проект там только --project.
      const secretGuard = c.args === undefined && c.maxPositionals > 0
      if (own || secretGuard) continue
      if (c.maxPositionals !== 1 || c.args !== "[<project>]") bad.push(c.words.join(" "))
    }
    expect(bad).toEqual([])
    for (const name of PROJECT_ONLY) expect(findCommand(commands, name.split(" "))?.command.args, name).toBe("[<project>]")
  })

  it.each(PROJECT_ONLY)("osina %s <id> — тот же запрос, что с --project <id>", async (name) => {
    const words = name.split(" ")
    const a = await osina([...words, PID, "--json"], io())
    expect(a.code, a.out + a.err).not.toBe(EXIT.usage)
    const byArg = server.requests.map((r) => r.url)
    server.requests.length = 0
    const b = await osina([...words, "--project", PID, "--json"], io())
    expect(b.code, b.out + b.err).not.toBe(EXIT.usage)
    expect(byArg).toEqual(server.requests.map((r) => r.url))
    expect(byArg.some((u) => u.includes(PID))).toBe(true)
  })

  it("аргумент и --project с разными значениями — код 2 до отправки; с одинаковыми — как одно", async () => {
    for (const words of [["project", "acceptance", "view"], ["project", "view"], ["project", "launch", "check"]]) {
      server.requests.length = 0
      const r = await osina([...words, PID, "--project", OTHER, "--json"], io())
      expect(r.code, words.join(" ")).toBe(EXIT.usage)
      expect(parseJsonLine(r.out)).toMatchObject({ ok: false, error: { message: "The project is given twice and differently (as an argument and with --project)" } })
      expect(server.requests).toHaveLength(0)
    }
    const same = await osina(["project", "acceptance", "view", PID, "--project", PID, "--json"], io())
    expect(same.code).toBe(EXIT.ok)
  })

  it("у команды со своим аргументом проект — только --project (code cat <path>, repo set <repository>)", () => {
    expect(findCommand(commands, ["project", "code", "cat"])?.command.args).toBe("<path>")
    expect(findCommand(commands, ["project", "repo", "set"])?.command.args).toBe("<repository>")
    // Лишний аргумент у команды с секретом — по-прежнему отказ «секрет аргументом», а не проект.
    expect(findCommand(commands, ["project", "github", "set"])?.command.args).toBe(undefined)
  })

  it("команда с секретом не принимает аргумент за проект: секрет аргументом — отказ без повтора текста", async () => {
    const r = await osina(["project", "github", "set", "ghp_secretvalue123", "--token", "--json"], io())
    expect(r.code).toBe(EXIT.usage)
    expect(parseJsonLine(r.out)).toMatchObject({ ok: false, error: { code: "secret-as-argument" } })
    expect(r.out + r.err).not.toContain("ghp_secretvalue123")
    expect(server.requests).toHaveLength(0)
  })
})

describe("Д5: пустой отпечаток --expect", () => {
  let server: FakeServer
  let dir: string
  const io = () => fakeIo({ env: { OSINA_TOKEN: TOKEN, OSINA_URL: server.url, OSINA_CONFIG_DIR: dir, OSINA_PROJECT: PID } })

  beforeEach(async () => {
    dir = await tempConfigDir()
    server = await startServer((_req, res) => json(res, 200, { expect: "0123456789abcdef" }))
  })
  afterEach(async () => {
    await server.close()
  })

  it("каждая команда с --expect: пустое и из пробелов — код 2 expect-empty, ни одного запроса", async () => {
    const withExpect = commands.filter((c) => c.flags.some((f) => f.name === "expect"))
    expect(withExpect.length).toBeGreaterThan(30)
    const bad: string[] = []
    for (const c of withExpect) {
      for (const empty of ["", "  "]) {
        server.requests.length = 0
        const target = c.args?.startsWith("<task>") === true ? [TID] : c.flags.some((f) => f.name === "task") ? ["--task", TID] : []
        const argv = [...c.words, ...target, "--expect", empty, "--yes", "--json"]
        const r = await osina(argv, io())
        const e = parseJsonLine(r.out) as { error?: { code?: string } }
        if (r.code !== EXIT.usage || e.error?.code !== "expect-empty" || server.requests.length > 0) bad.push(`${c.words.join(" ")} [${JSON.stringify(empty)}]: код ${r.code} ${e.error?.code ?? ""}, запросов ${server.requests.length}`)
      }
    }
    expect(bad).toEqual([])
  })
})

describe("Д6: --url называет адрес по умолчанию этой сборки", () => {
  it("сборка из исходников — «a development build has no default»; выпуск — свой адрес, не жёстко app.osina.ai", () => {
    expect(urlFlagHelp(null)).toContain("a development build has no default")
    expect(urlFlagHelp("https://osina.example.test")).toContain("this build's default https://osina.example.test")
    expect(urlFlagHelp("https://osina.example.test")).not.toContain("app.osina.ai")
  })

  it("справка программы из исходников не обещает адрес выпуска", async () => {
    const r = await osina(["whoami", "--help"], fakeIo({}))
    expect(r.out).toContain("a development build has no default")
    expect(r.out).not.toContain("https://app.osina.ai")
  })
})

describe("неизвестная команда не повторяет значения аргументов", () => {
  it("osina failure list --task <id>: в сообщении только слова команды", async () => {
    const r = await osina(["failure", "list", "--task", "422b0dcb", "--json"], fakeIo({}))
    expect(r.code).toBe(EXIT.usage)
    const e = parseJsonLine(r.out) as { error: { code: string; message: string } }
    expect(e.error.code).toBe("unknown-command")
    expect(e.error.message).toBe("No command “osina failure list …”")
    expect(r.out + r.err).not.toContain("422b0dcb")
  })

  it("слово вне словаря команд не печатается (оно может быть секретом)", async () => {
    const r = await osina(["task", "ghp_secretvalue123"], fakeIo({}))
    expect(r.out + r.err).not.toContain("ghp_secretvalue123")
  })
})
