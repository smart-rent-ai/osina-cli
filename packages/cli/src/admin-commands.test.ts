/** Администрирование — только просмотр (С9): `admin user list`, `admin overview`, `admin audit` на поддельном сервере. */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { EXIT } from "./errors.js"
import { fakeIo, json, osina, startServer, tempConfigDir, TOKEN, WHOAMI_BODY, type FakeIoOptions, type FakeServer, type Recorded, parseJsonLine } from "./test-helpers.js"
import type { ServerResponse } from "node:http"

const ANNA = "6c1e0000-0000-4000-8000-000000000001"
const BORIS = "6c1e0000-0000-4000-8000-000000000002"

const USERS = {
  users: [
    { id: ANNA, email: "anna@example.com", role: "admin", blocked: false, createdAt: "2026-11-01T00:00:00Z", projectCount: 3, monthlyTokenLimit: null, spentOwn: 1_200_000, spentShared: 3400, spentProject: 0, isOwner: true, hasPassword: true },
    { id: BORIS, email: "boris@example.com", role: "user", blocked: true, createdAt: "2026-11-02T00:00:00Z", projectCount: 0, monthlyTokenLimit: 5_000_000, spentOwn: 0, spentShared: 0, spentProject: 0, isOwner: false, hasPassword: false },
  ],
}

const OVERVIEW = {
  spend: { kind: "ok", value: { own: 1_200_000, shared: 3400, project: 0, payers: 1, top: [] } },
  levers: { kind: "ok", value: { multiUser: true, taskWorktrees: true, onboardingEnabled: true, taskBudgetUsd: 15, runBudgetUsd: 50 } },
  work: { kind: "ok", value: { running: 2, lastDay: 9, lastDayFailed: 1 } },
  health: { kind: "unreadable", reason: "служба входа не ответила" },
}

const AUDIT = {
  entries: [
    { id: "1201", at: "2026-12-07T10:05:00Z", userId: BORIS, email: "boris@example.com", keyId: "k2", keyName: "ci", keyPrefix: "osk_0000beef", action: "task.list", status: 200, code: null, ip: "10.0.0.2", agent: "osina/0.3.0" },
    { id: "1200", at: "2026-12-07T10:00:00Z", userId: ANNA, email: "anna@example.com", keyId: null, keyName: null, keyPrefix: null, action: "web:key.issue", status: 201, code: null, ip: null, agent: null },
  ],
  next: "1200",
}

let server: FakeServer
let dir: string

const io = (o: FakeIoOptions = {}) => fakeIo({ ...o, env: { OSINA_TOKEN: TOKEN, OSINA_URL: server.url, OSINA_CONFIG_DIR: dir, ...(o.env ?? {}) } })

const onlyJson = (out: string): Record<string, unknown> => {
  expect(out.trim().split("\n")).toHaveLength(1)
  return parseJsonLine(out)
}

const nameOf = (req: Recorded): string => new URL(req.url, "http://x").pathname.replace("/api/cli/v1/", "")

/** Сервер администратора: обзоры отдаются, `whoami` — с заданным уровнем. */
const adminServer = (scope: string) => (req: Recorded, res: ServerResponse) => {
  const name = nameOf(req)
  if (name === "whoami") return json(res, 200, { ...WHOAMI_BODY, key: { ...WHOAMI_BODY.key, level: scope } })
  if (name === "admin.user.list") return json(res, 200, USERS)
  if (name === "admin.overview") return json(res, 200, OVERVIEW)
  if (name === "admin.audit") return json(res, 200, AUDIT)
  return json(res, 404, { error: "not found" })
}

beforeEach(async () => {
  dir = await tempConfigDir()
  server = await startServer(adminServer("settings+decisions"))
})

afterEach(async () => {
  await server.close()
})

describe("admin user list", () => {
  it("человеку — таблица людей; ключ едет заголовком, запрос — стабильное имя", async () => {
    const r = await osina(["admin", "user", "list"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("anna@example.com")
    expect(r.out).toContain("administrator (owner)")
    expect(r.out).toContain("boris@example.com")
    expect(r.out).toContain("closed")
    expect(r.out).toContain("1.2M / 3.4K / 0")
    expect(r.out).toContain("5.0M")
    expect(r.out).toContain("browser only")
    const req = server.requests.find((q) => nameOf(q) === "admin.user.list")
    expect(req?.method).toBe("GET")
    expect(req?.headers.authorization).toBe(`Bearer ${TOKEN}`)
  })

  it("--json — один объект, данные как отдал сервер, unpinned", async () => {
    const r = await osina(["admin", "user", "list", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toEqual({ ok: true, unpinned: true, data: USERS })
  })

  it("обычный человек: сервер отвечает «не найдено», как его браузеру — код 9", async () => {
    server.handle((_req, res) => json(res, 404, { error: "not found" }))
    const r = await osina(["admin", "user", "list", "--json"], io())
    expect(r.code).toBe(EXIT.notFound)
    expect(onlyJson(r.out)).toMatchObject({ ok: false })
  })
})

describe("admin overview", () => {
  it("человеку — блоки обзора; непрочитанный блок так и помечен", async () => {
    const r = await osina(["admin", "overview"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("Spend this month")
    expect(r.out).toContain("running now: 2; last 24 hours: 9, of them failed: 1")
    expect(r.out).toContain("could not read: служба входа не ответила")
    expect(r.out).toContain("cap share per task: $15")
  })

  it("--json — обзор как есть", async () => {
    const r = await osina(["admin", "overview", "--json"], io())
    expect(onlyJson(r.out)).toEqual({ ok: true, unpinned: true, data: OVERVIEW })
  })
})

describe("admin audit", () => {
  it("человеку — строки журнала и подсказка продолжения", async () => {
    const r = await osina(["admin", "audit", "--limit", "2"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("boris@example.com")
    expect(r.out).toContain("“ci”")
    expect(r.out).toContain("browser")
    expect(r.out).toContain("web:key.issue")
    expect(r.out).toContain("osina admin audit --before 1200")
    const req = server.requests.find((q) => nameOf(q) === "admin.audit")
    expect(new URL(req?.url ?? "", "http://x").searchParams.get("limit")).toBe("2")
  })

  it("--user почтой — id человека находится по списку людей", async () => {
    const r = await osina(["admin", "audit", "--user", "Boris@Example.com", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    const req = server.requests.find((q) => nameOf(q) === "admin.audit")
    expect(new URL(req?.url ?? "", "http://x").searchParams.get("user")).toBe(BORIS)
  })

  it("--user с неизвестной почтой — код 9, журнал не запрашивается", async () => {
    const r = await osina(["admin", "audit", "--user", "nobody@example.com"], io())
    expect(r.code).toBe(EXIT.notFound)
    expect(server.requests.some((q) => nameOf(q) === "admin.audit")).toBe(false)
  })

  it("неверные --limit и --before — код 2 до запроса", async () => {
    expect((await osina(["admin", "audit", "--limit", "0"], io())).code).toBe(EXIT.usage)
    expect((await osina(["admin", "audit", "--before", "abc"], io())).code).toBe(EXIT.usage)
    expect(server.requests).toHaveLength(0)
  })
})

describe("уровень ключа: обзоры — только «полный» (вопрос А-3, вариант Б)", () => {
  it("известный уровень «работа» — код 11 scope-insufficient до запроса обзора", async () => {
    server.handle(adminServer("work"))
    expect((await osina(["whoami"], io())).code).toBe(EXIT.ok)
    const before = server.requests.length
    for (const argv of [["admin", "user", "list"], ["admin", "overview"], ["admin", "audit"]]) {
      const r = await osina([...argv, "--json"], io())
      expect(r.code, argv.join(" ")).toBe(EXIT.level)
      expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "scope-insufficient" } })
    }
    expect(server.requests.length).toBe(before)
  })

  it("уровень неизвестен — решает сервер: 403 scope-insufficient → код 11", async () => {
    server.handle((_req, res) => json(res, 403, { error: "scope-insufficient", code: "scope-insufficient", have: "read", needed: "settings+decisions" }))
    const r = await osina(["admin", "overview", "--json"], io())
    expect(r.code).toBe(EXIT.level)
    expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "scope-insufficient", details: { requiredLevel: "settings+decisions", keyLevel: "read" } } })
  })
})

describe("запись в администрировании ключом невозможна", () => {
  it("команд записи нет: «admin user invite» — неизвестная команда, код 2", async () => {
    const r = await osina(["admin", "user", "invite", "x@example.com"], io())
    expect(r.code).toBe(EXIT.usage)
  })

  it("через osina api сервер отвечает 403 never-via-key — код 12 с подсказкой «только в браузере»", async () => {
    server.handle((_req, res) => json(res, 403, { error: "never-via-key", code: "never-via-key", reason: "admin-write" }))
    const r = await osina(["api", "POST", "/api/admin/users/invite", "--data", '{"email":"x@example.com"}', "--json"], io())
    expect(r.code).toBe(EXIT.human)
    expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "never-via-key", next: "This is done in the browser: call the person" } })
  })
})
