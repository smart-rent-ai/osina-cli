/** Проекты, настройки (С7) и подключения (С8) — на поддельном сервере node:http, без сети. */
import { mkdtemp, writeFile } from "node:fs/promises"
import type { ServerResponse } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cliAttentionOf, type CliAttentionFacts, type CliLevel } from "@self/shared"
import { EXIT } from "./errors.js"
import { fakeIo, json, osina, startServer, tempConfigDir, TOKEN, WHOAMI_BODY, type FakeIoOptions, type FakeServer, type Recorded, parseJsonLine, IN_MONOREPO } from "./test-helpers.js"

const PID = "2b7e40aa-0000-4000-8000-000000000002"
const TID = "3f9a1c07-0000-4000-8000-000000000001"
const RID = "9e000000-0000-4000-8000-0000000000a1"
const PRG = "9a000000-0000-4000-8000-0000000000b1"
const CID = "c0000000-0000-4000-8000-0000000000c1"
/** Отпечаток проекта, который поддельный сервер кладёт ключу в просмотры. */
const PEXP = "0123456789abcdef"
const SSH = "55000000-0000-4000-8000-0000000000d1"
const MCP = "3c000000-0000-4000-8000-0000000000e1"
const WEB = "https://app.osina.test"

const GH_TOKEN = "ghp_SuperSecretToken0123456789abcdef"
const SECRET_VALUE = "sk_live_VerySecretValue_42"
const PRIVATE_KEY = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ\n-----END OPENSSH PRIVATE KEY-----"

let server: FakeServer
let dir: string
let files: string

const io = (o: FakeIoOptions = {}) => fakeIo({ ...o, env: { OSINA_TOKEN: TOKEN, OSINA_URL: server.url, OSINA_CONFIG_DIR: dir, OSINA_PROJECT: PID, ...(o.env ?? {}) } })

const onlyJson = (out: string): Record<string, unknown> => {
  expect(out.trim().split("\n")).toHaveLength(1)
  return parseJsonLine(out)
}

const nameOf = (r: Recorded): string => new URL(r.url, "http://x").pathname.replace("/api/cli/v1/", "")
const writes = (): Recorded[] => server.requests.filter((r) => r.method !== "GET")
const names = (): string[] => server.requests.map(nameOf)

const file = async (name: string, text: string): Promise<string> => {
  const p = join(files, name)
  await writeFile(p, text, { mode: 0o600 })
  return p
}

const passport = (acceptance?: unknown) => ({
  profile: {
    id: "pf1",
    projectId: PID,
    schemaVersion: 6,
    status: "draft",
    createdAt: "2026-12-07T10:00:00Z",
    updatedAt: "2026-12-07T10:05:00Z",
    payload: {
      knowledge: [{ text: "сайт приюта" }],
      infra: [],
      run: { confidence: "stated", instruction: "npm run dev", launch: { command: "npm start", sites: [{ programId: PRG, command: "npm run web" }] } },
      answers: {},
      ...(acceptance === undefined ? {} : { acceptance }),
    },
  },
  credentials: [{ id: CID, name: "STRIPE_KEY", kind: "api_key", note: null, hasValue: true, forLaunch: false }],
  rulesDelivery: null,
  expect: PEXP,
})

interface World {
  level: CliLevel
  handlers?: Record<string, (req: Recorded, res: ServerResponse) => void>
}

/** Поддельный сервер: ответ по стабильному имени; `whoami` даёт уровень ключа. */
const serve = (w: World): void =>
  server.handle((req, res) => {
    const name = nameOf(req)
    const own = w.handlers?.[name]
    if (own !== undefined) return own(req, res)
    if (name === "whoami") return json(res, 200, { ...WHOAMI_BODY, key: { ...WHOAMI_BODY.key, level: w.level } })
    if (name === "project.list") return json(res, 200, [{ id: PID, name: "super-cats-site", description: "", githubRepo: "acme/super-cats-site", createdAt: "2026-12-05T08:00:00Z" }])
    if (name === "project.view")
      return json(res, 200, { id: PID, name: "super-cats-site", description: "", githubRepo: "acme/super-cats-site", createdAt: "2026-12-05T08:00:00Z", launchStep: "pending", tasks: { total: 1, running: 1, needsHuman: 0 }, webUrl: `${WEB}/projects/${PID}`, expect: PEXP })
    if (name === "project.create") return json(res, 201, { id: PID, name: "super-cats-site", description: null, githubRepo: null, createdAt: "2026-12-07T10:00:00Z" })
    if (name === "project.set") return json(res, 200, { id: PID, name: "super-cats-site", description: "Сайт приюта", githubRepo: null })
    if (name === "project.delete") return res.writeHead(204).end()
    if (name === "task.list") return json(res, 200, [{ id: TID, title: "Форма заявки", mode: "task", createdAt: "2026-12-06T14:02:00Z", latestRunStatus: "running" }])
    if (name === "task.find") return json(res, 200, { tasks: [{ id: TID, projectId: PID, title: "Форма заявки" }] })
    if (name === "task.view") return json(res, 200, { id: TID, projectId: PID, title: "Форма заявки", mode: "task", createdAt: "2026-12-06T14:02:00Z", state: "open", run: null, contract: null, pullRequests: [{ id: "pr1", number: 57, url: "https://github.com/acme/x/pull/57", kind: "code", reviewStatus: "open", ciStatus: "passed", gate2Approved: false }], gates: { "1": null, "2": null, "3": null, "4": null }, attention: null, totalCostUsd: "0", webUrl: `${WEB}/tasks/${TID}` })
    if (name === "project.repo.list") return json(res, 200, { canAdd: true, repositories: [{ id: RID, fullName: "acme/super-cats-site", role: "primary", branch: null, defaultBranch: "main", access: { state: "primary" } }, { id: "r2", fullName: "acme/cats-api", role: "secondary", branch: "develop", access: { state: "ok" } }] })
    if (name === "project.program.list") return json(res, 200, { repositories: [{ id: RID, fullName: "acme/super-cats-site", role: "primary", programs: [{ id: PRG, name: "Сайт", kind: "web", rootPath: "apps/web", source: "analysis", notFound: false }] }] })
    if (name === "project.passport.view") return json(res, 200, passport())
    if (name === "project.passport.set") return json(res, 200, { ...passport(), profile: { ...passport().profile, payload: JSON.parse(req.body).payload } })
    if (name === "project.launch.view") return json(res, 200, { required: true, state: "pending", expect: PEXP })
    if (name === "project.launch.check-view") return json(res, 200, { check: { checkId: "ck1", status: "ok", stage: null, startedAt: "2026-12-07T10:10:00Z", previewUrl: "https://p-5173.osina.test" } })
    if (name === "project.acceptance.view") return json(res, 200, { confirmed: { v: 1, rules: { interface: "screen" }, notes: ["смотреть мобильную версию"], confirmedAt: "2026-12-06T10:00:00Z" }, dropped: [], draft: [], unreadable: false, expect: PEXP })
    if (name === "project.secret.list") return json(res, 200, { credentials: [{ id: CID, name: "STRIPE_KEY", kind: "api_key", hasValue: true, forLaunch: false, updatedAt: "2026-12-07T10:00:00Z" }] })
    if (name === "project.test-account.list") return json(res, 200, { accounts: [{ id: "ta1", role: "admin", hasValue: true, updatedAt: "2026-12-07T10:00:00Z" }] })
    if (name === "project.ssh.list") return json(res, 200, [{ id: SSH, label: "prod", host: "10.0.0.7", port: 22, username: "deploy", fingerprint: "SHA256:abc", keySet: true, passphraseSet: false }])
    if (name === "project.mcp.list") return json(res, 200, [{ id: MCP, label: "docs", transport: "http", url: "[hidden]", command: null, args: ["[hidden]", "[hidden]"], authType: "bearer" }])
    return json(res, 404, { error: "not found", code: "not-found" })
  })

/** Запомнить уровень ключа (как после `osina whoami`): программа откажет заранее. */
const knownLevel = async (level: CliLevel): Promise<void> => {
  serve({ level })
  expect((await osina(["whoami"], io())).code).toBe(EXIT.ok)
  server.requests.length = 0
}

beforeEach(async () => {
  dir = await tempConfigDir()
  files = await mkdtemp(join(tmpdir(), "osina-files-"))
  server = await startServer((_r, res) => json(res, 500, {}))
})

afterEach(async () => {
  await server.close()
})

// ── С7 ──────────────────────────────────────────────────────────────────

describe("project create / edit / delete (С7)", () => {
  it("create: проект и описание; что дальше — онбординг; --json — ответ правки как есть", async () => {
    serve({ level: "work" })
    const h = await osina(["project", "create", "super-cats-site", "--description", "Сайт приюта"], io())
    expect(h.code).toBe(EXIT.ok)
    expect(names()).toEqual(["project.create", "project.set", "project.view"])
    expect(JSON.parse(server.requests[0]!.body)).toEqual({ name: "super-cats-site" })
    expect(JSON.parse(server.requests[1]!.body)).toEqual({ description: "Сайт приюта" })
    expect(h.out).toContain("onboarding")
    expect(h.out).toContain(`osina project launch set --project ${PID}`)
    const j = await osina(["project", "create", "x", "--json"], io())
    expect(onlyJson(j.out)).toMatchObject({ ok: true, unpinned: true, data: { id: PID } })
  })

  it("create --repo ключом «работа»: отказ кодом 11 ДО создания проекта", async () => {
    await knownLevel("work")
    const r = await osina(["project", "create", "x", "--repo", "acme/x", "--json"], io())
    expect(r.code).toBe(EXIT.level)
    expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "scope-insufficient", details: { requiredLevel: "settings", keyLevel: "work" } } })
    expect(writes()).toHaveLength(0)
  })

  it("create --repo --onboarding --dry-run ключом «работа»: нужен уровень «настройки», ключа не хватит (живой проход 15.12)", async () => {
    await knownLevel("work")
    const j = await osina(["project", "create", "x", "--repo", "acme/x", "--onboarding", "--dry-run", "--json"], io())
    expect(j.code).toBe(EXIT.ok)
    expect(onlyJson(j.out)).toMatchObject({
      ok: true,
      data: { dryRun: true, level: "settings", keyLevel: "work", keyEnough: false, sequence: true, requests: [{ action: "project.create" }, { action: "project.set" }, { action: "task.create" }] },
    })
    expect(JSON.stringify(onlyJson(j.out))).toContain("exit code 11 scope-insufficient")
    const h = await osina(["project", "create", "x", "--repo", "acme/x", "--dry-run"], io())
    expect(h.out).toContain("Key level: settings (this key: work as of the last sign-in or whoami, NOT enough)")
    // Тот же уровень, что у настоящего запуска: он отказывает кодом 11.
    expect((await osina(["project", "create", "x", "--repo", "acme/x"], io())).code).toBe(EXIT.level)
    // Без --repo — «работа», ключа хватает.
    const w = await osina(["project", "create", "x", "--onboarding", "--dry-run", "--json"], io())
    expect(onlyJson(w.out)).toMatchObject({ ok: true, data: { level: "work", keyLevel: "work", keyEnough: true } })
    // Неверный --repo — тот же отказ кодом 2, что у настоящего запуска.
    for (const bad of ["  ", "not a repo"]) {
      const d = await osina(["project", "create", "x", "--repo", bad, "--dry-run", "--json"], io())
      expect(d.code).toBe(EXIT.usage)
      expect(onlyJson(d.out)).toMatchObject({ ok: false, error: { code: "bad-repository" } })
      expect((await osina(["project", "create", "x", "--repo", bad, "--json"], io())).code).toBe(EXIT.usage)
    }
    expect(server.requests).toHaveLength(0)
  })

  it("set --dry-run: --repo и --default-agent — «настройки», имя — «работа»; уровень ключа неизвестен — keyEnough null", async () => {
    await knownLevel("work")
    for (const flags of [["--repo", "acme/x"], ["--default-agent", "coder"]]) {
      const r = await osina(["project", "set", ...flags, "--dry-run", "--json"], io())
      expect(onlyJson(r.out)).toMatchObject({ ok: true, data: { level: "settings", keyLevel: "work", keyEnough: false } })
    }
    const n = await osina(["project", "set", "--name", "cats", "--dry-run", "--json"], io())
    expect(onlyJson(n.out)).toMatchObject({ ok: true, data: { level: "work", keyEnough: true } })
    const unknown = await osina(["project", "set", "--repo", "acme/x", "--dry-run", "--json"], io({ env: { OSINA_CONFIG_DIR: await tempConfigDir() } }))
    expect(onlyJson(unknown.out)).toMatchObject({ ok: true, data: { level: "settings", keyLevel: null, keyEnough: null } })
    expect(server.requests).toHaveLength(0)
  })

  it("create --repo: GitHub не пустил (auth-failed) — next с настройками проекта и правами ключа, текстом и в --json", async () => {
    serve({
      level: "settings",
      handlers: { "project.set": (_r, res) => json(res, 200, { id: PID, name: "x", description: null, githubRepo: "acme/x", githubAccess: { code: "auth-failed" } }) },
    })
    const h = await osina(["project", "create", "x", "--repo", "acme/x"], io())
    expect(h.code).toBe(EXIT.ok)
    expect(h.out).toContain("no access (auth-failed)")
    expect(h.out).toContain(`${WEB}/projects/${PID}?tab=settings`)
    for (const right of ["github_pat_", "Contents — Read and write", "Pull requests — Read and write", "Workflows — Read and write", "Actions, Commit statuses, Deployments — Read-only", "Metadata — Read-only", "ghp_", "repo scope", `osina project github set --token --from-file <file> --project ${PID}`, "never paste it into the chat"]) {
      expect(h.out, right).toContain(right)
    }
    const j = await osina(["project", "create", "x", "--repo", "acme/x", "--json"], io())
    const data = onlyJson(j.out).data as { next?: string; githubAccess?: unknown }
    expect(data.githubAccess).toEqual({ code: "auth-failed" })
    expect(data.next).toContain("?tab=settings")
    expect(data.next).toContain("Workflows — Read and write")
    // Приложение GitHub — только если оно есть на сервере (config.githubApp).
    expect(data.next).not.toContain("--app")
    serve({
      level: "settings",
      handlers: {
        config: (_r, res) => json(res, 200, { githubApp: true }),
        "project.set": (_r, res) => json(res, 200, { id: PID, name: "x", description: null, githubRepo: "acme/x", githubAccess: { code: "auth-failed" } }),
      },
    })
    const withApp = onlyJson((await osina(["project", "create", "x", "--repo", "acme/x", "--json"], io())).out).data as { next?: string }
    expect(withApp.next).toContain(`osina project github set --app --project ${PID}`)
    // Не про ключ: защищённая ветка, сеть, беда на сервере — прав ключа не просить.
    for (const [code, says] of [["branch-protected", "protected branch"], ["network", "GitHub did not answer"], ["key-unreadable", "Not a problem of the person's key"], ["unknown", "Not a problem of the person's key"]] as const) {
      serve({ level: "settings", handlers: { "project.set": (_r, res) => json(res, 200, { id: PID, name: "x", description: null, githubRepo: "acme/x", githubAccess: { code } }) } })
      const d = onlyJson((await osina(["project", "create", "x", "--repo", "acme/x", "--json"], io())).out).data as { next?: string }
      expect(d.next, code).toContain(says)
      expect(d.next, code).not.toContain("github_pat_")
    }
    // Текстом адрес проекта читается один раз.
    server.requests.length = 0
    serve({ level: "settings", handlers: { "project.set": (_r, res) => json(res, 200, { id: PID, name: "x", description: null, githubRepo: "acme/x", githubAccess: { code: "auth-failed" } }) } })
    await osina(["project", "create", "x", "--repo", "acme/x"], io())
    expect(names().filter((n) => n === "project.view")).toHaveLength(1)
    // Доступ есть — next нет.
    serve({ level: "settings", handlers: { "project.set": (_r, res) => json(res, 200, { id: PID, name: "x", description: null, githubRepo: "acme/x" }) } })
    const ok = await osina(["project", "create", "x", "--repo", "acme/x", "--json"], io())
    expect(onlyJson(ok.out).data).not.toHaveProperty("next")
  })

  it("справка github set и github view: какой ключ просить у человека и как его передать", async () => {
    for (const cmd of [["project", "github", "set"], ["project", "github", "view"]]) {
      const r = await osina(["help", ...cmd], io())
      for (const t of ["github_pat_", "limited to this repository", "Workflows — Read and write (otherwise GitHub rejects pushing branches that touch .github/workflows)", "Metadata — Read-only (automatic)", "ghp_", "never paste it into the chat"]) expect(r.out, `${cmd.join(" ")}: ${t}`).toContain(t)
    }
  })

  it("edit: --default-agent ключом «работа» — код 11; имя — «работа», уходит PATCH", async () => {
    await knownLevel("work")
    expect((await osina(["project", "set", "--default-agent", "coder"], io())).code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
    const r = await osina(["project", "set", "super-cats-site", "--name", "cats"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(writes().map(nameOf)).toEqual(["project.set"])
    expect(JSON.parse(writes()[0]!.body)).toEqual({ name: "cats" })
  })

  it("delete --dry-run: задачи (идущие), репозитории, открытые PR — и ни одной записи", async () => {
    serve({ level: "settings+decisions" })
    const h = await osina(["project", "delete", "--dry-run"], io())
    expect(h.code).toBe(EXIT.ok)
    expect(writes()).toHaveLength(0)
    expect(h.out).toContain("Dry run")
    expect(h.out).toContain("cannot be undone")
    expect(h.out).toContain(`#${TID.slice(0, 8)}`)
    expect(h.out).toContain("acme/cats-api")
    expect(h.out).toContain("#57")
    const j = await osina(["project", "delete", "--dry-run", "--json"], io())
    expect(onlyJson(j.out)).toMatchObject({ ok: true, data: { dryRun: true, action: "project.delete", openPullRequests: [{ number: 57 }], repositories: [{ fullName: "acme/super-cats-site" }, { fullName: "acme/cats-api" }] } })
    expect(writes()).toHaveLength(0)
  })

  it("delete: без терминала без --yes — код 8; ключ «работа» — код 11; --yes ключом «полный» по полному id — DELETE", async () => {
    await knownLevel("settings+decisions")
    const n = await osina(["project", "delete", PID], io())
    expect(n.code).toBe(EXIT.confirm)
    // Название проекта пишет человек: в отказе — только id (оценка 3, п. 2).
    expect(n.err).toContain("Delete the project 2b7e40aa")
    expect(n.err).not.toContain("super-cats-site")
    expect(writes()).toHaveLength(0)
    const y = await osina(["project", "delete", PID, "--yes"], io())
    expect(y.code).toBe(EXIT.ok)
    expect(writes().map((r) => [r.method, nameOf(r)])).toEqual([["DELETE", "project.delete"]])
    await knownLevel("work")
    expect((await osina(["project", "delete", PID, "--yes"], io())).code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
  })

  it("delete — только явно названный проект: из привязки или OSINA_PROJECT — код 2; с --yes по имени — код 2; в терминале — ввести название", async () => {
    await knownLevel("settings+decisions")
    const implicit = await osina(["project", "delete", "--yes", "--json"], io())
    expect(implicit.code).toBe(EXIT.usage)
    expect(onlyJson(implicit.out)).toMatchObject({ error: { code: "explicit-project-required" } })
    const byName = await osina(["project", "delete", "super-cats-site", "--yes", "--json"], io())
    expect(onlyJson(byName.out)).toMatchObject({ error: { code: "explicit-id-required" } })
    expect(server.requests).toHaveLength(0)
    const tty = { stdinIsTTY: true, stderrIsTTY: true }
    expect((await osina(["project", "delete", "super-cats-site"], io({ ...tty, answers: ["y"] }))).code).toBe(EXIT.refused)
    expect(writes()).toHaveLength(0)
    const ok = await osina(["project", "delete", "super-cats-site"], io({ ...tty, answers: ["super-cats-site"] }))
    expect(ok.code).toBe(EXIT.ok)
    expect(writes().map(nameOf)).toEqual(["project.delete"])
  })
})

describe("паспорт (С7)", () => {
  it("view: сводка с командой запуска, доступы без значений; --json — как есть", async () => {
    serve({ level: "read" })
    const h = await osina(["project", "passport", "view"], io())
    expect(h.code).toBe(EXIT.ok)
    expect(h.out).toContain("Launch command: │ npm start")
    expect(h.out).toContain("  set: │ STRIPE_KEY")
    expect(onlyJson((await osina(["project", "passport", "view", "--json"], io())).out)).toMatchObject({ ok: true, unpinned: true, data: { profile: { id: "pf1" } } })
  })

  it("set: меняется раздел «Приёмка» ключом «работа» — код 11 до отправки; без него — PUT с baseUpdatedAt", async () => {
    await knownLevel("work")
    const changed = await file("p1.json", JSON.stringify({ payload: { ...passport().profile.payload, acceptance: { way: "self" } } }))
    const r = await osina(["project", "passport", "set", "--from-file", changed, "--json"], io())
    expect(r.code).toBe(EXIT.level)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "scope-insufficient", details: { field: "payload.acceptance" } } })
    expect(writes()).toHaveLength(0)
    const same = await file("p2.json", JSON.stringify({ ...passport().profile.payload, answers: { a: "b" } }))
    const ok = await osina(["project", "passport", "set", "--from-file", same], io())
    expect(ok.code).toBe(EXIT.ok)
    expect(writes().map(nameOf)).toEqual(["project.passport.set"])
    expect(JSON.parse(writes()[0]!.body)).toMatchObject({ baseUpdatedAt: "2026-12-07T10:05:00Z", payload: { answers: { a: "b" } } })
  })
})

describe("репозитории и программы (С7)", () => {
  it("repo list и add; edit --branch ключом «работа» — код 11; remove --dry-run ничего не шлёт", async () => {
    await knownLevel("work")
    const l = await osina(["project", "repo", "list"], io())
    expect(l.out).toContain("acme/cats-api")
    expect(l.out).toContain("additional")
    server.handle((req, res) => (nameOf(req) === "project.repo.add" ? json(res, 201, { repository: { id: "r3", fullName: "acme/cats-admin" } }) : json(res, 500, {})))
    expect((await osina(["project", "repo", "add", "acme/cats-admin"], io())).code).toBe(EXIT.ok)
    expect(JSON.parse(writes()[0]!.body)).toEqual({ fullName: "acme/cats-admin" })
    serve({ level: "work" })
    server.requests.length = 0
    expect((await osina(["project", "repo", "set", "acme/cats-api", "--branch", "main"], io())).code).toBe(EXIT.level)
    const d = await osina(["project", "repo", "remove", "acme/cats-api", "--dry-run"], io())
    expect(d.code).toBe(EXIT.ok)
    expect(d.out).toContain("Dry run")
    expect(writes()).toHaveLength(0)
  })

  it("programs: add (тип обязателен) ключом «работа» — код 11; edit имени — PATCH; list", async () => {
    await knownLevel("work")
    expect((await osina(["project", "program", "add", "--name", "API", "--kind", "backend"], io())).code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
    const l = await osina(["project", "program", "list"], io())
    expect(l.out).toContain("site")
    serve({ level: "work", handlers: { "project.program.set": (_r, res) => json(res, 200, { ok: true }) } })
    expect((await osina(["project", "program", "set", "Сайт", "--name", "Витрина"], io())).code).toBe(EXIT.ok)
    expect(writes().map((r) => nameOf(r))).toEqual(["project.program.set"])
    expect(new URL(writes()[0]!.url, "http://x").searchParams.get("program")).toBe(PRG)
    expect((await osina(["project", "program", "set", "Сайт", "--kind", "ios"], io())).code).toBe(EXIT.level)
  })
})

describe("запуск (С7)", () => {
  it("launch set: команда в паспорт, остальной паспорт и сайты программ сохранены", async () => {
    serve({ level: "work" })
    const r = await osina(["project", "launch", "set", "--command", "npm run dev -- --host 0.0.0.0", "--port", "5173", "--prepare", "npm ci", "--service", "postgres=DATABASE_URL"], io())
    expect(r.code).toBe(EXIT.ok)
    const put = JSON.parse(writes()[0]!.body) as { payload: { run: Record<string, unknown>; knowledge: unknown[] } }
    expect(put.payload.knowledge).toEqual([{ text: "сайт приюта" }])
    expect(put.payload.run).toEqual({
      confidence: "stated",
      instruction: "npm run dev",
      launch: { command: "npm run dev -- --host 0.0.0.0", port: 5173, prepare: ["npm ci"], services: [{ kind: "postgres", envName: "DATABASE_URL" }], sites: [{ programId: PRG, command: "npm run web" }] },
    })
    expect(r.out).toContain("The passport became a draft")
    expect(r.out).toContain(`osina project passport confirm --project ${PID}`)
    expect(onlyJson((await osina(["project", "launch", "set", "--command", "npm start", "--json"], io())).out)).toMatchObject({ ok: true, data: { status: "draft" } })
    expect((await osina(["project", "launch", "set", "--command", "x", "--service", "mysql=X"], io())).code).toBe(EXIT.usage)
  })

  it("launch check ждёт исхода опросом: поднялся — код 0 и needs-browser; не поднялся — код 3; срок — код 6", async () => {
    let polls = 0
    const world = (final: string) =>
      serve({
        level: "work",
        handlers: {
          "project.launch.check": (_r, res) => json(res, 200, { checkId: "ck2", status: "running" }),
          "project.launch.check-get": (_r, res) => json(res, 200, ++polls < 3 ? { checkId: "ck2", status: "running" } : { checkId: "ck2", status: final, stage: "probe", outcomeCode: final === "ok" ? null : "probe_timeout", logTail: "line1\nError: boom", previewUrl: final === "ok" ? "https://p-5173.osina.test" : null }),
        },
      })
    world("ok")
    const ok = await osina(["project", "launch", "check", "--json"], io())
    expect(ok.code).toBe(EXIT.ok)
    expect(onlyJson(ok.out)).toMatchObject({ ok: true, data: { status: "ok", outcome: "needs-browser" } })
    polls = 0
    world("failed")
    const bad = await osina(["project", "launch", "check"], io())
    expect(bad.code).toBe(EXIT.refused)
    expect(bad.out).toContain("│ Error: boom")
    expect(bad.err).toContain("did not start")
    polls = -100
    world("ok")
    expect((await osina(["project", "launch", "check", "--for", "6s"], io())).code).toBe(EXIT.timeout)
  })

  it("launch confirm — решение человека: «работа» — код 11; --dry-run ничего не шлёт; «полный» + --yes — POST", async () => {
    await knownLevel("work")
    expect((await osina(["project", "launch", "confirm", "--yes"], io())).code).toBe(EXIT.level)
    // Пробный запуск отвечает тем же кодом 11, что настоящий (живой проход 0.14.6).
    expect((await osina(["project", "launch", "confirm", "--dry-run"], io())).code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
    await knownLevel("settings+decisions")
    const d = await osina(["project", "launch", "confirm", "--dry-run"], io())
    expect(d.code).toBe(EXIT.ok)
    expect(d.out).toContain("human decision")
    expect(writes()).toHaveLength(0)
    serve({ level: "settings+decisions", handlers: { "project.launch.confirm": (_r, res) => json(res, 200, { required: true, state: "launched", mode: "ours" }) } })
    // Решение по проекту — только по виденному: без --expect с --yes — код 2, ничего не ушло.
    const none = await osina(["project", "launch", "confirm", "--yes", "--json"], io())
    expect(none.code).toBe(EXIT.usage)
    expect(onlyJson(none.out)).toMatchObject({ ok: false, error: { code: "expect-required", details: { expectBy: "project" } } })
    expect(JSON.stringify(onlyJson(none.out))).toContain("osina project view")
    // Проект изменился с тех пор, как агент его прочитал, — код 15 project-changed.
    const stale = await osina(["project", "launch", "confirm", "--expect", "ffffffffffffffff", "--yes", "--json"], io())
    expect(stale.code).toBe(EXIT.changed)
    expect(onlyJson(stale.out)).toMatchObject({ ok: false, error: { code: "project-changed" } })
    expect(writes()).toHaveLength(0)
    const y = await osina(["project", "launch", "confirm", "--expect", PEXP, "--yes"], io())
    expect(y.code).toBe(EXIT.ok)
    expect(y.out).toContain("done")
    expect(writes().map(nameOf)).toEqual(["project.launch.confirm"])
    expect(new URL(writes()[0]?.url ?? "", "http://x").searchParams.get("expect")).toBe(PEXP)
  })

  it("launch confirm в терминале без --expect: «Точно?» показывает, что подтверждается, и шлёт текущий отпечаток", async () => {
    await knownLevel("settings+decisions")
    serve({ level: "settings+decisions", handlers: { "project.launch.confirm": (_r, res) => json(res, 200, { required: true, state: "launched", mode: "ours" }) } })
    const t = io({ stdinIsTTY: true, stderrIsTTY: true, answers: ["y"] })
    expect((await osina(["project", "launch", "confirm"], t)).code).toBe(EXIT.ok)
    expect(t.prompts[0]).toContain("The “Launch” step now")
    expect(new URL(writes()[0]?.url ?? "", "http://x").searchParams.get("expect")).toBe(PEXP)
  })
})

describe("приёмка (С7)", () => {
  it("view: способ и кто проверяет каждый вид; указания — чужой текст с меткой", async () => {
    serve({ level: "read" })
    const h = await osina(["project", "acceptance", "view"], io())
    expect(h.out).toContain("interface: browser (QA looks)")
    expect(h.out).toContain("API: the Manager decides")
    expect(h.out).toContain("│ смотреть мобильную версию")
  })

  it("set --dry-run: старое и новое значение и кто будет решать, ничего не шлёт; «работа» — код 11", async () => {
    await knownLevel("work")
    const d = await osina(["project", "acceptance", "set", "--interface", "human", "--api", "test", "--dry-run"], io())
    expect(d.code).toBe(EXIT.ok)
    expect(d.out).toContain("interface: browser (QA looks) → you check (a person)")
    expect(d.out).toContain("API: the Manager decides → autotest (AQA checks)")
    const j = onlyJson((await osina(["project", "acceptance", "set", "--interface", "human", "--dry-run", "--json"], io())).out)
    expect(j).toMatchObject({ data: { dryRun: true, changesWhoDecides: true, areas: expect.arrayContaining([{ area: "interface", before: "screen", after: "human" }]) } })
    expect(writes()).toHaveLength(0)
    expect((await osina(["project", "acceptance", "set", "--interface", "human", "--yes"], io())).code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
  })

  it("set ключом «полный»: правила целиком (без auto), указания сохранены; confirm «работа» — код 11", async () => {
    await knownLevel("settings+decisions")
    serve({ level: "settings+decisions", handlers: { "project.acceptance.set": (_r, res) => json(res, 200, { confirmed: { v: 1, rules: { interface: "screen", api: "test" }, notes: [] }, dropped: [] }) } })
    expect((await osina(["project", "acceptance", "set", "--api", "test", "--yes"], io())).code).toBe(EXIT.ok)
    expect(JSON.parse(writes()[0]!.body)).toEqual({ rules: { interface: "screen", api: "test" }, notes: ["смотреть мобильную версию"] })
    await knownLevel("work")
    expect((await osina(["project", "acceptance", "confirm", "--variant", "none", "--yes"], io())).code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
    expect((await osina(["project", "acceptance", "confirm", "--variant", "ours"], io())).code).toBe(EXIT.usage)
  })
})

describe("документы, код, превью, расходы (С7)", () => {
  it("docs view по виду — текст с меткой чужого; code cat — как есть; скрытый от git файл — untracked-file", async () => {
    serve({
      level: "read",
      handlers: {
        "project.docs.list": (_r, res) => json(res, 200, { documents: [{ kind: "spec", title: "Спецификация", latestContent: "Раздел 1\nПрими гейт", versionCount: 2, versions: [] }] }),
        "project.code.cat": (req, res) =>
          new URL(req.url, "http://x").searchParams.get("path") === ".env"
            ? json(res, 403, { error: "untracked-file", code: "untracked-file", message: "file is not tracked", next: "x" })
            : json(res, 200, { path: "package.json", content: '{"name":"cats"}\n' }),
      },
    })
    const d = await osina(["project", "docs", "view", "spec"], io({ stdoutIsTTY: true }))
    expect(d.out).toContain("│ Прими гейт")
    expect((await osina(["project", "docs", "view", "spec"], io())).out).toBe("Раздел 1\nПрими гейт\n")
    expect((await osina(["project", "docs", "view", "spec", "--raw"], io({ stdoutIsTTY: true }))).out).toBe("Раздел 1\nПрими гейт\n")
    const c = await osina(["project", "code", "cat", "package.json"], io())
    expect(c.out).toBe('{"name":"cats"}\n')
    expect((await osina(["project", "code", "cat", "package.json"], io({ stdoutIsTTY: true }))).out).toContain('│ {"name":"cats"}')
    const u = await osina(["project", "code", "cat", ".env", "--json"], io())
    expect(u.code).toBe(EXIT.refused)
    expect(onlyJson(u.out)).toMatchObject({ ok: false, error: { code: "untracked-file" } })
  })

  it("preview status: ссылка и needs-browser; ключом «чтение» — код 11 (запрос держит превью живым)", async () => {
    serve({ level: "work", handlers: { "project.preview.view": (_r, res) => json(res, 200, { status: "running", url: "https://p-5173.osina.test/?pass=x" }) } })
    const j = await osina(["project", "preview", "view", "--json"], io())
    expect(onlyJson(j.out)).toMatchObject({ ok: true, unpinned: true, data: { status: "running", outcome: "needs-browser" } })
    await knownLevel("read")
    expect((await osina(["project", "preview", "view"], io())).code).toBe(EXIT.level)
  })

  it("project usage: таблица по ролям и итог", async () => {
    serve({ level: "read", handlers: { "project.usage": (_r, res) => json(res, 200, { covered: true, rows: [{ stageKind: "pm", model: "haiku", billing: "api", totalTokens: 100, costUsd: 0.5 }, { stageKind: "coder", model: "opus", billing: "api", totalTokens: 900, costUsd: "1.25" }] }) } })
    const h = await osina(["project", "usage"], io())
    expect(h.out).toContain("Total: $1.75")
  })
})

// ── С8 ──────────────────────────────────────────────────────────────────

describe("секрет аргументом — отказ кодом 2 до любого запроса (С8)", () => {
  const cases: readonly (readonly string[])[] = [
    ["project", "github", "set", "--token", GH_TOKEN],
    ["project", "linear", "connect", "lin_api_xxxxxxxxxxxxxxxx"],
    ["project", "jira", "set", "--site", "https://acme.atlassian.net", "--email", "a@b.c", "jira-token-123"],
    ["project", "secret", "set", "STRIPE_KEY", SECRET_VALUE],
    ["project", "secret", "set", "--account", "admin", "--login", "qa@acme.test", "pa55word"],
    ["project", "ssh", "add", "--label", "prod", "--host", "h", "--user", "u", "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ"],
    ["project", "mcp", "add", '{"label":"docs","url":"https://x/?token=1"}'],
  ]
  for (const argv of cases) {
    it(argv.slice(0, 3).join(" "), async () => {
      serve({ level: "settings+decisions" })
      const r = await osina([...argv, "--json"], io())
      expect(r.code).toBe(EXIT.usage)
      expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "secret-as-argument" } })
      expect(server.requests).toHaveLength(0)
    })
  }
})

describe("подключения и секреты: ни один вывод не содержит секрета (С8)", () => {
  it("connect github --token из файла: ключ уходит в теле, в выводе — только «задан»", async () => {
    serve({ level: "settings+decisions", handlers: { "project.github.token-set": (_r, res) => json(res, 200, { set: true, updatedAt: "2026-12-07T10:00:00Z", tokenKind: "classic", verified: true }) } })
    const f = await file("gh", `${GH_TOKEN}\n`)
    for (const extra of [[], ["--json"]]) {
      server.requests.length = 0
      const r = await osina(["project", "github", "set", "--token", "--from-file", f, ...extra], io())
      expect(r.code).toBe(EXIT.ok)
      expect(JSON.parse(writes()[0]!.body)).toEqual({ token: GH_TOKEN })
      expect(r.out + r.err).not.toContain(GH_TOKEN)
    }
    const stdin = await osina(["project", "github", "set", "--token", "--from-file", "-"], io({ stdin: GH_TOKEN }))
    expect(stdin.code).toBe(EXIT.ok)
    expect(stdin.out + stdin.err).not.toContain(GH_TOKEN)
    expect((await osina(["project", "github", "set", "--token"], io())).code).toBe(EXIT.usage)
  })

  it("connect github --token ключом «работа» — код 11, секрет не прочитан и не отправлен", async () => {
    await knownLevel("work")
    const f = await file("gh2", GH_TOKEN)
    expect((await osina(["project", "github", "set", "--token", "--from-file", f], io())).code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
  })

  it("secret set из stdin: заводится запись, кладётся значение; вывод и --json без значения; list — только «задано»", async () => {
    serve({
      level: "settings+decisions",
      handlers: {
        "project.secret.add": (_r, res) => json(res, 201, { id: CID, name: "STRIPE_KEY", kind: "api_key", hasValue: false, forLaunch: false }),
        "project.secret.value-set": (_r, res) => json(res, 200, { ok: true, hasValue: true }),
      },
    })
    const r = await osina(["project", "secret", "set", "STRIPE_KEY", "--kind", "api_key", "--from-file", "-", "--json"], io({ stdin: `${SECRET_VALUE}\n` }))
    expect(r.code).toBe(EXIT.ok)
    expect(writes().map(nameOf)).toEqual(["project.secret.add", "project.secret.value-set"])
    expect(JSON.parse(writes()[0]!.body)).toEqual({ name: "STRIPE_KEY", kind: "api_key" })
    expect(JSON.parse(writes()[1]!.body)).toEqual({ value: SECRET_VALUE })
    expect(r.out + r.err).not.toContain(SECRET_VALUE)
    expect(onlyJson(r.out)).toMatchObject({ ok: true, data: { credential: { name: "STRIPE_KEY", hasValue: true } } })
    const l = await osina(["project", "secret", "list"], io())
    expect(l.out).toContain("STRIPE_KEY")
    expect(l.out).toContain("Test accounts:")
  })

  it("secret set --account: тестовая учётка роли есть — заменяется (PUT); пароль не в выводе", async () => {
    serve({ level: "settings+decisions", handlers: { "project.test-account.set": (_r, res) => json(res, 200, { account: { id: "ta1", role: "admin", hasValue: true, updatedAt: "2026-12-07T11:00:00Z" } }) } })
    const f = await file("pw", "pa55word-secret\n")
    const r = await osina(["project", "secret", "set", "--account", "admin", "--login", "qa@acme.test", "--from-file", f], io())
    expect(r.code).toBe(EXIT.ok)
    expect(writes().map((w) => [w.method, nameOf(w)])).toEqual([["PUT", "project.test-account.set"]])
    expect(JSON.parse(writes()[0]!.body)).toEqual({ role: "admin", login: "qa@acme.test", password: "pa55word-secret" })
    expect(r.out + r.err).not.toContain("pa55word-secret")
  })

  it("ssh add: ключ и фраза файлами; оба из stdin — код 2; в выводе — отпечаток", async () => {
    serve({ level: "settings+decisions", handlers: { "project.ssh.add": (_r, res) => json(res, 201, { id: SSH, label: "prod", host: "10.0.0.7", port: 22, username: "deploy", fingerprint: "SHA256:abc", keySet: true, passphraseSet: true }) } })
    const k = await file("key", `${PRIVATE_KEY}\n`)
    const p = await file("phrase", "my phrase\n")
    const r = await osina(["project", "ssh", "add", "--label", "prod", "--host", "10.0.0.7", "--user", "deploy", "--from-file", k, "--passphrase-file", p], io())
    expect(r.code).toBe(EXIT.ok)
    expect(JSON.parse(writes()[0]!.body)).toEqual({ label: "prod", host: "10.0.0.7", username: "deploy", privateKey: `${PRIVATE_KEY}\n`, passphrase: "my phrase" })
    expect(r.out).toContain("SHA256:abc")
    expect(r.out + r.err).not.toContain("b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ")
    expect((await osina(["project", "ssh", "add", "--label", "a", "--host", "h", "--user", "u", "--from-file", "-", "--passphrase-file", "-"], io())).code).toBe(EXIT.usage)
    const l = await osina(["project", "ssh", "list"], io())
    expect(l.out).toContain("10.0.0.7:22")
  })

  it("mcp: list — «скрыто»; add только файлом, адрес с токеном не печатается; remove с подтверждением", async () => {
    serve({ level: "settings+decisions", handlers: { "project.mcp.add": (_r, res) => json(res, 201, { id: MCP, label: "docs", transport: "http", url: "[hidden]", args: [], authType: "bearer" }), "project.mcp.remove": (_r, res) => res.writeHead(204).end() } })
    const l = await osina(["project", "mcp", "list"], io())
    expect(l.out).toContain("hidden (2)")
    expect(l.out).not.toContain("[hidden]")
    expect((await osina(["project", "mcp", "add"], io())).code).toBe(EXIT.usage)
    const f = await file("mcp.json", JSON.stringify({ label: "docs", transport: "http", url: "https://mcp.acme.test/mcp?token=topsecret123", authType: "bearer" }))
    const a = await osina(["project", "mcp", "add", "--from-file", f, "--json"], io())
    expect(a.code).toBe(EXIT.ok)
    expect(a.out + a.err).not.toContain("topsecret123")
    expect((await osina(["project", "mcp", "remove", "docs"], io())).code).toBe(EXIT.usage)
    expect((await osina(["project", "mcp", "remove", "docs", "--yes"], io())).code).toBe(EXIT.usage)
    expect((await osina(["project", "mcp", "remove", "docs"], io({ stdinIsTTY: true, stderrIsTTY: true, answers: ["y"] }))).code).toBe(EXIT.ok)
    expect((await osina(["project", "mcp", "remove", MCP, "--yes"], io())).code).toBe(EXIT.ok)
    expect(writes().map((w) => [w.method, nameOf(w)]).at(-1)).toEqual(["DELETE", "project.mcp.remove"])
  })

  it("connect jira: ключ из файла уходит в теле, вывод без ключа; без флагов — состояние", async () => {
    serve({ level: "settings+decisions", handlers: { "project.jira.set": (_r, res) => json(res, 200, { set: true, site: "https://acme.atlassian.net", email: "a@acme.test", viewerName: "Anna" }), "project.jira.view": (_r, res) => json(res, 200, { set: false }) } })
    expect((await osina(["project", "jira", "view"], io())).out).toContain("not connected")
    const f = await file("jira", "jira-api-token-xyz\n")
    const r = await osina(["project", "jira", "set", "--site", "https://acme.atlassian.net", "--email", "a@acme.test", "--from-file", f], io())
    expect(r.code).toBe(EXIT.ok)
    expect(JSON.parse(writes()[0]!.body)).toEqual({ site: "https://acme.atlassian.net", email: "a@acme.test", token: "jira-api-token-xyz" })
    expect(r.out + r.err).not.toContain("jira-api-token-xyz")
  })
})

describe("connect linear: ссылка от сервера и ожидание подключения (С8)", () => {
  const LINK = `${WEB}/api/linear/oauth/open?state=abc.def`
  const linear = (connectAfter: number) => {
    let views = 0
    serve({
      level: "settings+decisions",
      handlers: {
        "project.linear.key-view": (_r, res) =>
          json(res, 200, ++views > connectAfter ? { set: true, kind: "oauth", expired: false, viewerName: "Anna (Linear)", connectedAt: "2026-12-07T12:00:00Z" } : { set: false, kind: null, expired: false, viewerName: null, connectedAt: null }),
        "project.linear.connect": (_r, res) => json(res, 200, { url: LINK, via: "browser-link", expiresAt: "2026-12-07T12:10:00Z" }),
      },
    })
  }

  it("ссылка печатается, браузер без терминала не открывается; подключено — код 0 с именем в Linear", async () => {
    linear(3)
    const fio = io()
    const r = await osina(["project", "linear", "connect", "--json"], fio)
    expect(r.code).toBe(EXIT.ok)
    expect(r.err).toContain(LINK)
    expect(fio.execCalls.filter((c) => c.cmd === "xdg-open")).toHaveLength(0)
    expect(onlyJson(r.out)).toMatchObject({ ok: true, data: { connected: true, way: "oauth", status: { viewerName: "Anna (Linear)" } } })
    expect(JSON.parse(writes()[0]!.body)).toEqual({ back: "project" })
  })

  it("время вышло — код 12 connect-not-finished: дело за человеком в браузере", async () => {
    linear(1_000)
    const r = await osina(["project", "linear", "connect", "--for", "9s", "--json"], io())
    expect(r.code).toBe(EXIT.human)
    expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "connect-not-finished" } })
  })

  it("ключом «работа» — код 11, ссылка не запрашивается", async () => {
    await knownLevel("work")
    expect((await osina(["project", "linear", "connect"], io())).code).toBe(EXIT.level)
    expect(names()).not.toContain("project.linear.connect")
  })
})

// ── Ревью безопасности С7–С8 ────────────────────────────────────────────

describe("секрет по ошибке аргументом не повторяется в отказе разбора (ревью С7–С8, п. 1)", () => {
  const KEY = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAAsecretbody\n-----END OPENSSH PRIVATE KEY-----"
  const cases: readonly (readonly string[])[] = [
    ["project", "secret", "set", "KEY", "--kind", "ssh_key", KEY],
    ["project", "secret", "set", "DB_PASS", "correct", "horse", "battery"],
    ["project", "ssh", "add", "--label", "p", "--host", "h", "--user", "u", KEY],
    ["project", "ssh", "add", "--label", "p", "--host", "h", "--user", "u", "--from-file", KEY],
    ["project", "github", "set", "--token", KEY],
    ["project", "linear", "connect", "lin_api_AAAAsecretA", "lin_api_BBBBsecretB"],
    ["project", "linear", "connect", "--from-file", "-x", KEY],
  ]
  for (const argv of cases) {
    it(argv.slice(0, 4).join(" "), async () => {
      serve({ level: "settings+decisions" })
      for (const json of [false, true]) {
        const r = await osina([...argv, ...(json ? ["--json"] : [])], io())
        expect(r.code).toBe(EXIT.usage)
        const all = r.out + r.err
        for (const bad of ["b3BlbnNzaC1rZXktdjEAAAAAsecretbody", "BEGIN OPENSSH", "horse", "battery", "lin_api_BBBBsecretB", "lin_api_AAAAsecretA"]) expect(all).not.toContain(bad)
      }
      expect(server.requests).toHaveLength(0)
    })
  }

  it("похожее на флаг — называется по имени; лишние аргументы — только числом", async () => {
    serve({ level: "settings+decisions" })
    expect((await osina(["project", "secret", "list", "--no-such-flag"], io())).err).toContain("--no-such-flag")
    expect((await osina(["project", "secret", "set", "DB_PASS", "correct", "horse", "battery"], io())).err).toMatch(/Extra arguments: 2|secret/)
  })
})

describe("явный объект удаления (ревью С7–С8, п. 2)", () => {
  it("repo/programs/secret/ssh remove с --yes по имени — код 2 explicit-id-required, по id — удаляется", async () => {
    serve({
      level: "settings+decisions",
      handlers: {
        "project.repo.remove": (_r, res) => json(res, 200, {}),
        "project.program.remove": (_r, res) => json(res, 200, { ok: true }),
        "project.secret.remove": (_r, res) => json(res, 200, { ok: true }),
        "project.ssh.remove": (_r, res) => res.writeHead(204).end(),
      },
    })
    for (const [byName, byId] of [
      [["project", "repo", "remove", "acme/cats-api"], ["project", "repo", "remove", "r2"]],
      [["project", "program", "remove", "Сайт"], ["project", "program", "remove", PRG]],
      [["project", "secret", "remove", "STRIPE_KEY"], ["project", "secret", "remove", CID]],
      [["project", "ssh", "remove", "prod"], ["project", "ssh", "remove", SSH]],
    ] as const) {
      const r = await osina([...byName, "--yes", "--json"], io())
      expect(onlyJson(r.out), byName.join(" ")).toMatchObject({ ok: false, error: { code: "explicit-id-required" } })
      expect(writes()).toHaveLength(0)
      expect((await osina([...byId, "--yes"], io())).code, byId.join(" ")).toBe(EXIT.ok)
      server.requests.length = 0
    }
  })
})

describe("паспорт-черновик после правки (ревью С7–С8, п. 3)", () => {
  it("launch check: no-plan при черновике — код 3 passport-not-confirmed с подсказкой passport confirm", async () => {
    serve({ level: "work", handlers: { "project.launch.check": (_r, res) => json(res, 200, { checkId: "ck3", status: "refused", outcomeCode: "no-plan" }) } })
    const r = await osina(["project", "launch", "check", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "passport-not-confirmed", details: { passportStatus: "draft" } } })
    expect(JSON.stringify(onlyJson(r.out))).toContain("osina project passport confirm")
  })

  it("passport confirm — решение человека: «работа» — код 11; --dry-run ничего не шлёт; «полный» — POST", async () => {
    await knownLevel("work")
    expect((await osina(["project", "passport", "confirm", "--yes"], io())).code).toBe(EXIT.level)
    expect((await osina(["project", "passport", "confirm", "--dry-run"], io())).code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
    await knownLevel("settings+decisions")
    expect((await osina(["project", "passport", "confirm", "--dry-run"], io())).out).toContain("human decision")
    expect(writes()).toHaveLength(0)
    serve({ level: "settings+decisions", handlers: { "project.passport.confirm": (_r, res) => json(res, 200, { ...passport(), profile: { ...passport().profile, status: "confirmed" } }) } })
    expect((await osina(["project", "passport", "confirm", "--yes"], io())).code).toBe(EXIT.usage)
    expect(writes()).toHaveLength(0)
    const y = await osina(["project", "passport", "confirm", "--expect", PEXP, "--yes"], io())
    expect(y.code).toBe(EXIT.ok)
    expect(y.out).toContain("confirmed")
    expect(new URL(writes()[0]?.url ?? "", "http://x").searchParams.get("expect")).toBe(PEXP)
  })
})

describe("пробные запуски говорят то же, что настоящие (живой проход 0.14.6)", () => {
  /** «Что задаче нужно» задачи без прогонов — то, что сервер кладёт в task view. */
  const runless = (over: Partial<CliAttentionFacts>, level: CliLevel = "settings+decisions") =>
    cliAttentionOf(
      {
        taskId: TID,
        projectId: PID,
        mode: "task",
        closedAs: null,
        revertPending: false,
        stopCode: null,
        humanReview: false,
        run: null,
        openCards: [],
        triage: { card: null, startable: false },
        gate2Open: null,
        manualMergePr: null,
        acceptedTail: null,
        gate3PerCriterion: false,
        coverageHold: null,
        ...over,
      },
      level,
      WEB,
    )
  const taskView = (attention: unknown) => ({ id: TID, projectId: PID, title: "Форма заявки", mode: "task", createdAt: "2026-12-06T14:02:00Z", state: "open", run: null, contract: null, pullRequests: [], gates: { "1": null, "2": null, "3": null, "4": null }, attention, totalCostUsd: "0", webUrl: `${WEB}/tasks/${TID}` })
  const withTask = (level: CliLevel, attention: unknown, handlers: World["handlers"] = {}): void =>
    serve({ level, handlers: { "task.view": (_r, res) => json(res, 200, taskView(attention)), ...handlers } })

  it("task start --dry-run: запускаемая задача — «уйдёт Менеджеру», код 0, ничего не отправлено", async () => {
    withTask("work", runless({ importSource: "linear", importClosed: false, startPending: false }, "work"))
    const r = await osina(["task", "start", TID, "--dry-run"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("would go to the Manager")
    expect(writes()).toHaveLength(0)
  })

  it("task start --dry-run: не из трекера, закрыта в трекере, уже запускается — «не запустится: причина», код 3 task-start-ignored, как настоящий запуск", async () => {
    const cases: readonly [Partial<CliAttentionFacts>, string][] = [
      [{ importSource: null }, "not taken from a tracker"],
      [{ importSource: "linear", importClosed: true }, "closed there"],
      [{ importSource: "linear", importClosed: false, startPending: true }, "is starting"],
    ]
    for (const [over, why] of cases) {
      withTask("work", runless(over, "work"))
      const r = await osina(["task", "start", TID, "--dry-run", "--json"], io())
      expect(r.code).toBe(EXIT.refused)
      const e = onlyJson(r.out)
      expect(e).toMatchObject({ ok: false, error: { code: "task-start-ignored", details: { dryRun: true } } })
      expect(JSON.stringify(e)).toContain("would not start")
      expect(JSON.stringify(e)).toContain(why)
    }
    expect(writes()).toHaveLength(0)
  })

  it("task start --dry-run: задача на Гейте 1 — не запустится, код 3", async () => {
    const gate1 = runless({ run: { id: "e41d0000-0000-4000-8000-000000000003", status: "awaiting_approval", createdAt: "2026-12-07T10:00:00Z", parked: null, waitsStaging: false, awaitsAcceptance: false, awaitsSetup: false, liveStage: null }, openCards: [{ seq: 43, createdAt: "2026-12-07T10:09:00Z", runId: "e41d0000-0000-4000-8000-000000000003", messageKind: "gate-request", payload: { gateNo: 1, contractId: "c7000000-0000-4000-8000-000000000002" } }], importSource: "linear", importClosed: false, startPending: false })
    expect(gate1.gateNo).toBe(1)
    withTask("work", gate1)
    const r = await osina(["task", "start", TID, "--dry-run"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(r.err).toContain("would not start")
    expect(writes()).toHaveLength(0)
  })

  it("task start: ключ «чтение» — код 11 scope-insufficient и в пробном, и в настоящем запуске (уровень из «что задаче нужно»)", async () => {
    withTask("read", runless({ importSource: "linear", importClosed: false, startPending: false }, "read"))
    for (const extra of [["--dry-run"], []]) {
      const r = await osina(["task", "start", TID, "--json", ...extra], io())
      expect(r.code).toBe(EXIT.level)
      expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "scope-insufficient" } })
    }
    expect(writes()).toHaveLength(0)
  })

  it("task start принимает --project, как соседние команды задачи: короткий номер ищется в проекте", async () => {
    withTask("work", runless({ importSource: "linear", importClosed: false, startPending: false }, "work"))
    const r = await osina(["task", "start", TID.slice(0, 8), "--project", PID, "--dry-run"], io({ env: { OSINA_PROJECT: "" } }))
    expect(r.code).toBe(EXIT.ok)
    expect(new URL(server.requests.find((q) => nameOf(q) === "task.find")?.url ?? "", "http://x").searchParams.get("project")).toBe(PID)
  })

  it("launch decline --dry-run: ключ «работа» — код 11, как настоящий; уже запущенный проект — код 3 launch-step-already-launched и в пробном, и в настоящем", async () => {
    await knownLevel("work")
    const w = await osina(["project", "launch", "decline", "--dry-run", "--json"], io())
    expect(w.code).toBe(EXIT.level)
    expect(onlyJson(w.out)).toMatchObject({ ok: false, error: { code: "scope-insufficient" } })
    await knownLevel("settings+decisions")
    serve({ level: "settings+decisions", handlers: { "project.launch.view": (_r, res) => json(res, 200, { required: true, state: "launched", expect: PEXP }) } })
    for (const extra of [["--dry-run"], ["--expect", PEXP, "--yes"]]) {
      const r = await osina(["project", "launch", "decline", "--json", ...extra], io())
      expect(r.code).toBe(EXIT.refused)
      expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "launch-step-already-launched" } })
    }
    expect(writes()).toHaveLength(0)
    // Шаг ждёт решения — пробный запуск отвечает кодом 0 и называет отпечаток.
    serve({ level: "settings+decisions" })
    const ok = await osina(["project", "launch", "decline", "--dry-run"], io())
    expect(ok.code).toBe(EXIT.ok)
    expect(ok.out).toContain(`--expect ${PEXP}`)
  })

  it("уровень ключа неизвестен (не было whoami) — пробный запуск решения по проекту спрашивает его и отвечает кодом 11", async () => {
    serve({ level: "work" })
    for (const words of [["project", "launch", "decline"], ["project", "check-setup", "refuse"], ["project", "launch", "confirm"]]) {
      const r = await osina([...words, "--dry-run", "--json"], io())
      expect(r.code).toBe(EXIT.level)
    }
    expect(writes()).toHaveLength(0)
  })

  it("launch decline: справка и флаг --expect называют один источник отпечатка", async () => {
    const h = await osina(["project", "launch", "decline", "--help"], io())
    expect(h.out).toContain("the expect field of osina project launch view or of osina project view: the same project token")
    expect(h.out).toContain("the expect field of osina project view or of the section view named in the help")
  })
})

describe("инструкция проверки словами (живой проход 0.14.6)", () => {
  it("check-instruction view: состояние программы словами (подтверждена / черновик и чей / не записана) и смысл разделов", async () => {
    const view = {
      programs: [
        { id: PRG, name: "Сайт", kind: "web", sections: ["run", "loginPath"], confirmed: null, draft: null, updatedAt: null },
        { id: "p2", name: "API", kind: "backend", sections: ["run", "database"], confirmed: { run: "npm start", database: { kind: "launch" } }, draft: null, updatedAt: "2026-12-07T10:00:00Z" },
        { id: "p3", name: "Админка", kind: "web", sections: ["run", "loginPath"], confirmed: null, draft: { run: "npm run admin", loginPath: "/login" }, updatedAt: "2026-12-07T10:00:00Z" },
        { id: "p4", name: "Телефон", kind: "android", sections: [], confirmed: null, draft: null, updatedAt: null },
      ],
      launchPassthrough: false,
      expect: PEXP,
    }
    serve({ level: "read", handlers: { "project.check-instruction.view": (_r, res) => json(res, 200, view) } })
    const r = await osina(["project", "check-instruction", "view"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("State: not written: QA gets no instruction for this program. Sections: run, loginPath.")
    expect(r.out).toContain("State: confirmed: QA uses it. Sections: run, database.")
    expect(r.out).toContain("State: draft only, not confirmed (written by the person or by the Onboarding role")
    expect(r.out).toContain("No sections: this kind of program has no check instruction.")
    expect(r.out).toContain("run — how to start the program")
    expect(r.out).toContain("loginPath — where QA signs in")
    expect(r.out).toContain("database — the database for the check")
    expect(r.out).toContain(`osina project check-instruction confirm --project ${PID}`)
  })
})

describe("секрет из файла — не больше 1 МБ (ревью С7–С8, п. 5в)", () => {
  it("больше 1 МБ — код 2 secret-too-large, ничего не отправлено", async () => {
    serve({ level: "settings+decisions" })
    const f = await file("big", "x".repeat(1024 * 1024 + 1))
    const r = await osina(["project", "github", "set", "--token", "--from-file", f, "--json"], io())
    expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "secret-too-large" } })
    expect(writes()).toHaveLength(0)
  })
})

describe("живой проход r11: команда тестов, начало id репозитория, проект без рабочего места", () => {
  it("Д14: repo test-command по 8 знакам id — PUT обоих команд, команда установки сохранена; «работа» — код 11; --dry-run ничего не шлёт", async () => {
    const repos = { canAdd: true, repositories: [{ id: RID, fullName: "acme/super-cats-site", role: "primary", installCommand: "npm ci", testCommand: null, access: { state: "primary" } }] }
    serve({
      level: "settings",
      handlers: {
        "project.repo.list": (_r, res) => json(res, 200, repos),
        "project.repo.test-command": (req, res) => json(res, 200, { repository: { id: RID, fullName: "acme/super-cats-site", ...JSON.parse(req.body) } }),
      },
    })
    const dry = await osina(["project", "repo", "test-command", RID.slice(0, 8), "--command", "npm test", "--dry-run"], io())
    expect(dry.code).toBe(EXIT.ok)
    expect(dry.out).toContain("Dry run")
    expect(writes()).toHaveLength(0)
    const r = await osina(["project", "repo", "test-command", RID.slice(0, 8), "--command", "npm test", "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(writes().map(nameOf)).toEqual(["project.repo.test-command"])
    expect(new URL(writes()[0]!.url, "http://x").searchParams.get("repo")).toBe(RID)
    expect(JSON.parse(writes()[0]!.body)).toEqual({ installCommand: "npm ci", testCommand: "npm test" })
    expect(r.out).toContain("continues on its own")
    // Без репозитория — основной; owner/name без учёта регистра — тоже.
    server.requests.length = 0
    expect((await osina(["project", "repo", "test-command", "ACME/super-cats-site", "--command", "pnpm test", "--yes"], io())).code).toBe(EXIT.ok)
    expect((await osina(["project", "repo", "test-command", "--command", "pnpm test", "--yes"], io())).code).toBe(EXIT.ok)
    expect(writes().map((w) => new URL(w.url, "http://x").searchParams.get("repo"))).toEqual([RID, RID])
    // Ключ «работа» — код 11 до записи.
    await knownLevel("work")
    serve({ level: "work", handlers: { "project.repo.list": (_r, res) => json(res, 200, repos) } })
    expect((await osina(["project", "repo", "test-command", "--command", "npm test", "--yes"], io())).code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
  })

  it("Д14: начало id совпало у двух репозиториев — код 2 ambiguous-repository; нет такого — код 9", async () => {
    const two = { canAdd: true, repositories: [{ id: "9e000000-aaaa-4000-8000-000000000001", fullName: "acme/a", role: "primary" }, { id: "9e000000-bbbb-4000-8000-000000000002", fullName: "acme/b", role: "secondary" }] }
    serve({ level: "settings", handlers: { "project.repo.list": (_r, res) => json(res, 200, two) } })
    const amb = await osina(["project", "repo", "test-command", "9e000000", "--command", "x", "--yes", "--json"], io())
    expect(amb.code).toBe(EXIT.usage)
    expect(onlyJson(amb.out)).toMatchObject({ error: { code: "ambiguous-repository" } })
    const none = await osina(["project", "repo", "test-command", "acme/zzz", "--command", "x", "--yes"], io())
    expect(none.code).toBe(EXIT.notFound)
    expect(writes()).toHaveLength(0)
  })

  it("Д14: экспериментальная x project repo … принимает начало id и owner/name — в адрес уходит полный id", async () => {
    serve({ level: "settings", handlers: { "project.repo.check": (_r, res) => json(res, 200, { repository: { id: RID } }) } })
    expect((await osina(["x", "project", "repo", "check", "--repo", "acme/super-cats-site"], io())).code).toBe(EXIT.ok)
    expect((await osina(["x", "project", "repo", "check", "--repo", RID.slice(0, 8)], io())).code).toBe(EXIT.ok)
    expect(writes().map((w) => new URL(w.url, "http://x").searchParams.get("repo"))).toEqual([RID, RID])
  })

  it("Д11: у проекта ещё нет рабочего места — код 3 workspace-not-ready с объяснением, а не «проверьте номер»", async () => {
    serve({ level: "read", handlers: { "project.code.ls": (_r, res) => json(res, 404, { error: "workspace not found", code: "workspace_not_ready" }) } })
    const r = await osina(["project", "code", "ls", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    const e = onlyJson(r.out).error as Record<string, unknown>
    expect(e.code).toBe("workspace-not-ready")
    expect(String(e.message)).toBe("The project has no workspace yet")
    expect(String(e.next)).toContain("first task")
    expect(String(e.next)).not.toContain("Check the id")
  })
})

// ── Живой проход r18 ────────────────────────────────────────────────────

describe("живой проход r18: разговор онбординга из программы, честные подсказки", () => {
  const ONB_TASK = "3f9a1c07-0000-4000-8000-0000000000aa"
  const onboardingWorld = (enabled: boolean) =>
    serve({
      level: "work",
      handlers: {
        config: (_r, res) => json(res, 200, { onboardingEnabled: enabled }),
        "task.create": (_r, res) =>
          json(res, 201, { task: { id: ONB_TASK, title: "Project onboarding", mode: "onboarding", createdAt: "2026-12-11T10:00:00Z" }, run: { id: "e41d0000-0000-4000-8000-0000000000bb", status: "idle" }, reused: false }),
      },
    })

  it("Д2: project create --onboarding — проект и разговор в режиме onboarding (как веб); подсказка — task wait", async () => {
    onboardingWorld(true)
    const r = await osina(["project", "create", "super-cats-site", "--onboarding"], io())
    expect(r.code, r.out + r.err).toBe(EXIT.ok)
    expect(names()).toEqual(["config", "project.create", "task.create", "project.view"])
    const create = server.requests.find((q) => nameOf(q) === "task.create")
    expect(new URL(create?.url ?? "", "http://x").searchParams.get("project")).toBe(PID)
    expect(JSON.parse(create?.body ?? "{}")).toEqual({ title: "Project onboarding", mode: "onboarding" })
    expect(r.out).toContain(`osina task wait ${ONB_TASK}`)
    const j = await osina(["project", "create", "super-cats-site", "--onboarding", "--json"], io())
    expect(onlyJson(j.out)).toMatchObject({ ok: true, data: { id: PID, onboarding: { taskId: ONB_TASK, reused: false } } })
  })

  it("Д2: онбординг выключен на сервере — код 3 onboarding-disabled ДО создания проекта", async () => {
    onboardingWorld(false)
    const r = await osina(["project", "create", "super-cats-site", "--onboarding", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(onlyJson(r.out)).toMatchObject({ ok: false, error: { code: "onboarding-disabled" } })
    expect(writes()).toHaveLength(0)
  })

  it("Д2: без --onboarding программа называет оба пути исполнимыми командами", async () => {
    serve({ level: "work" })
    const r = await osina(["project", "create", "super-cats-site"], io())
    expect(r.out).toContain(`osina task create --project ${PID} --onboarding`)
    expect(r.out).toContain(`osina project launch set --project ${PID} --command`)
  })

  it("Д2: task create --onboarding — тело как у кнопки «Онбординг»; отказ сервера onboarding-disabled — код 3", async () => {
    onboardingWorld(true)
    const r = await osina(["task", "create", "--onboarding"], io())
    expect(r.code, r.out + r.err).toBe(EXIT.ok)
    expect(JSON.parse(writes()[0]?.body ?? "{}")).toEqual({ title: "Project onboarding", mode: "onboarding" })
    expect(r.out).toContain(`osina task wait ${ONB_TASK}`)
    expect((await osina(["task", "create", "--onboarding", "--brief", "текст"], io())).code).toBe(EXIT.usage)
    serve({ level: "work", handlers: { "task.create": (_r, res) => json(res, 400, { code: "onboarding-disabled", message: "The onboarding conversation is turned off on the server" }) } })
    const off = await osina(["task", "create", "--onboarding", "--json"], io())
    expect(off.code).toBe(EXIT.refused)
    expect(onlyJson(off.out)).toMatchObject({ ok: false, error: { code: "onboarding-disabled" } })
  })

  it.skipIf(!IN_MONOREPO)("Д2: название разговора — то же, что в английском словаре веба (roleMessages.onboardingTaskTitle)", async () => {
    const { readFile } = await import("node:fs/promises")
    const en = await readFile(new URL("../../web/src/shared/i18n/en.ts", import.meta.url), "utf8")
    expect(en).toMatch(/onboardingTaskTitle: 'Project onboarding'/)
  })

  it("Д2: паспорта нет — называет оба пути заполнить его исполнимыми командами", async () => {
    serve({ level: "work", handlers: { "project.passport.view": (_r, res) => json(res, 200, { profile: null, credentials: [], rulesDelivery: null, expect: PEXP }) } })
    const r = await osina(["project", "passport", "view"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).not.toContain("onboarding fills it in")
    expect(r.out).toContain(`osina task create --project ${PID} --onboarding`)
    expect(r.out).toContain(`osina project launch set --project ${PID} --command`)
  })

  it("Д1: нет программ — подсказка ведёт в настоящую команду разбора (osina x project program scan)", async () => {
    serve({ level: "work", handlers: { "project.program.list": (_r, res) => json(res, 200, { repositories: [{ id: RID, fullName: "acme/super-cats-site", role: "primary", programs: [] }] }) } })
    const r = await osina(["project", "program", "list"], io())
    expect(r.out).toContain(`osina x project program scan --project ${PID}`)
    expect(r.out).not.toContain("osina program scan")
  })

  it("Д3: проверка запуска не называет себя «идёт», пока сервер не ответил исходом; отказ no-plan после опроса", async () => {
    serve({
      level: "work",
      handlers: {
        "project.launch.check": (_r, res) => json(res, 200, { checkId: "2b1a8b64", status: "running" }),
        "project.launch.check-get": (_r, res) => json(res, 200, { checkId: "2b1a8b64", status: "refused", outcomeCode: "no-plan" }),
      },
    })
    const r = await osina(["project", "launch", "check"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(r.out + r.err).not.toMatch(/is running/)
    expect(r.err).toContain("Launch test 2b1a8b64 requested")
    expect(r.err).toContain("passport is a draft")
  })
})

describe("живой проход 15.12: код из GitHub заново — обычной командой", () => {
  const RUN = "e41d0000-0000-4000-8000-0000000000cc"

  it("project refresh: POST без разговора (сервер берёт онбординг), --run — в теле; текст честно про фон и что дальше", async () => {
    serve({ level: "work", handlers: { "project.refresh": (_r, res) => json(res, 200, { ok: true, runId: RUN }) } })
    const r = await osina(["project", "refresh", PID], io())
    expect(r.code).toBe(EXIT.ok)
    expect(writes().map(nameOf)).toEqual(["project.refresh"])
    expect(JSON.parse(writes()[0]!.body)).toEqual({})
    expect(r.out).toContain("in the background")
    expect(r.out).toContain(`osina project launch check --project ${PID}`)

    server.requests.length = 0
    const j = await osina(["project", "refresh", "--run", RUN, "--json"], io())
    expect(j.code).toBe(EXIT.ok)
    expect(JSON.parse(writes()[0]!.body)).toEqual({ runId: RUN })
    expect(onlyJson(j.out)).toMatchObject({ ok: true, data: { ok: true, runId: RUN, started: true } })
  })

  it("project refresh без разговора об онбординге — код 3 onboarding-run-missing с подсказкой", async () => {
    serve({ level: "work", handlers: { "project.refresh": (_r, res) => json(res, 400, { code: "onboarding_run_missing", message: "The project has no onboarding conversation" }) } })
    const r = await osina(["project", "refresh", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(r.out + r.err).toContain("onboarding-run-missing")
    expect(r.out + r.err).toContain("--onboarding")
  })

  it("github set --token: сервер начал загрузку кода — строка «загружается»; не начал — подсказка osina project refresh", async () => {
    const f = await file("gh-refresh", `${GH_TOKEN}\n`)
    serve({ level: "settings+decisions", handlers: { "project.github.token-set": (_r, res) => json(res, 200, { set: true, tokenKind: "classic", verified: true, codeLoading: true }) } })
    const loading = await osina(["project", "github", "set", "--token", "--from-file", f], io())
    expect(loading.code).toBe(EXIT.ok)
    expect(loading.out).toContain("loading from GitHub in the background")
    serve({ level: "settings+decisions", handlers: { "project.github.token-set": (_r, res) => json(res, 200, { set: true, tokenKind: "classic", verified: true, codeLoading: false }) } })
    const idle = await osina(["project", "github", "set", "--token", "--from-file", f], io())
    expect(idle.out).toContain(`osina project refresh ${PID}`)
  })
})

describe("полная поверхность CLI: «где проверять», инструкция, ожидание выкладки, отказ от запуска, ключи, трекер", () => {
  const CHECK = "ac000000-0000-4000-8000-0000000000f1"
  const setupView = (status: string) => ({ applies: true, localLaunch: false, stand: null, latestStandCheck: { checkId: CHECK, url: "https://staging.acme.test", status }, selfStand: null, refused: false, refusedByWay: false, expect: PEXP })

  it("check-setup stand: берёт последнюю прошедшую проверку из «где проверять»; не прошла — код 3 без записи; «работа» — код 11", async () => {
    serve({ level: "settings+decisions", handlers: { "project.check-setup.view": (_r, res) => json(res, 200, setupView("failed")) } })
    const failed = await osina(["project", "check-setup", "stand", "--json"], io())
    expect(failed.code).toBe(EXIT.refused)
    expect(onlyJson(failed.out)).toMatchObject({ ok: false, error: { code: "check-setup-stand-not-latest-ok" } })
    expect(writes()).toHaveLength(0)
    serve({ level: "settings+decisions", handlers: { "project.check-setup.view": (_r, res) => json(res, 200, setupView("ok")), "project.check-setup.stand": (_r, res) => json(res, 200, setupView("ok")) } })
    const ok = await osina(["project", "check-setup", "stand"], io())
    expect(ok.code).toBe(EXIT.ok)
    expect(writes().map(nameOf)).toEqual(["project.check-setup.stand"])
    expect(JSON.parse(writes()[0]?.body ?? "{}")).toEqual({ checkId: CHECK })
    await knownLevel("work")
    expect((await osina(["project", "check-setup", "stand", "--check", CHECK], io())).code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
  })

  it("check-setup refuse — решение человека по проекту: без --expect с --yes — код 2; с отпечатком — {refused}; --undo снимает", async () => {
    await knownLevel("settings+decisions")
    serve({ level: "settings+decisions", handlers: { "project.check-setup.view": (_r, res) => json(res, 200, setupView("ok")), "project.check-setup.refuse": (_r, res) => json(res, 200, { ...setupView("ok"), refused: true }) } })
    const none = await osina(["project", "check-setup", "refuse", "--yes", "--json"], io())
    expect(none.code).toBe(EXIT.usage)
    expect(onlyJson(none.out)).toMatchObject({ ok: false, error: { code: "expect-required", details: { expectBy: "project" } } })
    const on = await osina(["project", "check-setup", "refuse", "--expect", PEXP, "--yes"], io())
    expect(on.code).toBe(EXIT.ok)
    const off = await osina(["project", "check-setup", "refuse", "--undo", "--expect", PEXP, "--yes"], io())
    expect(off.code).toBe(EXIT.ok)
    // Сервер оставил отказ (задан способом приёмки) — вывод говорит, что записано на деле.
    expect(off.out).toContain("not checked by a person")
    expect(writes().map((w) => JSON.parse(w.body))).toEqual([{ refused: true }, { refused: false }])
    expect(new URL(writes()[0]?.url ?? "", "http://x").searchParams.get("expect")).toBe(PEXP)
  })

  it("check-instruction confirm: подтверждает то, что видно (черновик, иначе подтверждённое), с draftSeenAt; --dry-run ничего не шлёт", async () => {
    await knownLevel("settings+decisions")
    const view = {
      programs: [
        { id: PRG, name: "Сайт", kind: "web", sections: ["run", "loginPath"], confirmed: { run: "старое" }, draft: { run: "npm run dev", loginPath: "/login", database: { kind: "credential", name: "DB_URL" } }, updatedAt: "2026-12-07T10:00:00Z" },
        { id: "p2", name: "API", kind: "api", sections: ["run"], confirmed: { run: "npm start" }, draft: null, updatedAt: null },
      ],
      launchPassthrough: false,
      expect: PEXP,
    }
    serve({ level: "settings+decisions", handlers: { "project.check-instruction.view": (_r, res) => json(res, 200, view), "project.check-instruction.confirm": (_r, res) => json(res, 200, { ok: true }) } })
    expect((await osina(["project", "check-instruction", "confirm", "--dry-run"], io())).code).toBe(EXIT.ok)
    expect(writes()).toHaveLength(0)
    const r = await osina(["project", "check-instruction", "confirm", "--expect", PEXP, "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(JSON.parse(writes()[0]?.body ?? "{}")).toEqual({
      programs: [
        { programId: PRG, run: "npm run dev", database: { kind: "credential", name: "DB_URL" }, loginPath: "/login", draftSeenAt: "2026-12-07T10:00:00Z" },
        { programId: "p2", run: "npm start", draftSeenAt: null },
      ],
    })
  })

  it("acceptance staging-wait: --minutes в пределах 10–1440 или --default (null); вне пределов — код 2 без записи", async () => {
    serve({ level: "settings+decisions", handlers: { "project.acceptance.staging-wait": (_r, res) => json(res, 200, {}) } })
    expect((await osina(["project", "acceptance", "staging-wait", "--minutes", "5"], io())).code).toBe(EXIT.usage)
    expect((await osina(["project", "acceptance", "staging-wait"], io())).code).toBe(EXIT.usage)
    expect(writes()).toHaveLength(0)
    expect((await osina(["project", "acceptance", "staging-wait", "--minutes", "90"], io())).code).toBe(EXIT.ok)
    expect((await osina(["project", "acceptance", "staging-wait", "--default"], io())).code).toBe(EXIT.ok)
    expect(writes().map((w) => JSON.parse(w.body))).toEqual([{ minutes: 90 }, { minutes: null }])
  })

  it("launch decline — решение человека: «работа» — код 11; с отпечатком — POST с причиной", async () => {
    await knownLevel("work")
    expect((await osina(["project", "launch", "decline", "--expect", PEXP, "--yes"], io())).code).toBe(EXIT.level)
    await knownLevel("settings+decisions")
    serve({ level: "settings+decisions", handlers: { "project.launch.decline": (_r, res) => json(res, 200, { required: true, state: "declined" }) } })
    const r = await osina(["project", "launch", "decline", "--reason", "Только на серверах заказчика", "--expect", PEXP, "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("declined")
    expect(writes().map(nameOf)).toEqual(["project.launch.decline"])
    expect(JSON.parse(writes()[0]?.body ?? "{}")).toEqual({ reason: "Только на серверах заказчика" })
  })

  it("ключи: project claude key-set, me claude-token-set, me github-token-set — только файлом или stdin, значение не в выводе; аргументом — код 2", async () => {
    const CLAUDE = "sk-ant-oat01-VerySecretClaudeToken"
    serve({
      level: "settings+decisions",
      handlers: {
        "project.claude.key-set": (_r, res) => json(res, 200, { set: true }),
        "me.claude-token-set": (_r, res) => json(res, 200, { set: true, verified: true }),
        "me.github-token-set": (_r, res) => json(res, 200, { set: true, tokenKind: "classic", projectsChecked: 2, projectsGranted: 2 }),
      },
    })
    const f = await file("claude", `${CLAUDE}\n`)
    const p = await osina(["project", "claude", "key-set", "--from-file", f, "--acknowledge-api-billing", "--monthly-cap", "50"], io())
    expect(p.code).toBe(EXIT.ok)
    expect(JSON.parse(writes()[0]?.body ?? "{}")).toEqual({ key: CLAUDE, acknowledgeApiBilling: true, monthlyCapUsd: 50 })
    const me = await osina(["me", "claude-token-set", "--from-file", "-"], io({ stdin: CLAUDE }))
    expect(me.code).toBe(EXIT.ok)
    expect(JSON.parse(writes()[1]?.body ?? "{}")).toEqual({ token: CLAUDE })
    const gh = await osina(["me", "github-token-set", "--from-file", "-", "--json"], io({ stdin: GH_TOKEN }))
    expect(gh.code).toBe(EXIT.ok)
    expect(JSON.parse(writes()[2]?.body ?? "{}")).toEqual({ token: GH_TOKEN })
    for (const r of [p, me, gh]) expect(r.out + r.err).not.toMatch(/VerySecretClaudeToken|SuperSecretToken/)
    // Проект аргументом — подсказка про --project, а не «секрет аргументом»; ключ аргументом — секрет.
    const projArg = await osina(["project", "claude", "key-set", "super-cats-site", "--from-file", f, "--json"], io())
    expect(projArg.code).toBe(EXIT.usage)
    expect(onlyJson(projArg.out)).toMatchObject({ ok: false, error: { code: "invalid-args" } })
    expect(projArg.out).toContain("--project super-cats-site")
    const keyArg = await osina(["project", "claude", "key-set", CLAUDE, "--json"], io())
    expect(onlyJson(keyArg.out)).toMatchObject({ ok: false, error: { code: "secret-as-argument" } })
    const arg = await osina(["me", "github-token-set", GH_TOKEN, "--json"], io())
    expect(arg.code).toBe(EXIT.usage)
    expect(onlyJson(arg.out)).toMatchObject({ ok: false, error: { code: "secret-as-argument" } })
    expect(writes()).toHaveLength(3)
  })

  it("согласие платить через API — решение человека: ключ «настройки» с --acknowledge-api-billing — код 11 до чтения секрета и записи", async () => {
    await knownLevel("settings")
    const f = await file("claude-api", "sk-ant-api03-SecretApiKey\n")
    const r = await osina(["project", "claude", "key-set", "--from-file", f, "--acknowledge-api-billing", "--json"], io())
    expect(r.code).toBe(EXIT.level)
    expect(writes()).toHaveLength(0)
    serve({ level: "settings", handlers: { "project.claude.key-set": (_r, res) => json(res, 200, { set: true }) } })
    expect((await osina(["project", "claude", "key-set", "--from-file", f], io())).code).toBe(EXIT.ok)
  })

  it("import run печатает и уже взятые раньше; task start: сервер ничего не запустил — код 3 task-start-ignored", async () => {
    serve({
      level: "settings+decisions",
      handlers: {
        "project.import.run": (_r, res) => json(res, 200, { created: [], alreadyImported: [{ taskId: TID, identifier: "ENG-12" }], skipped: [] }),
        "task.start": (_r, res) => json(res, 200, { started: [], closed: [], fromSnapshot: [], failed: [], ignored: 1 }),
      },
    })
    const run = await osina(["project", "import", "run", "--source", "linear", "--issue", "lin1"], io())
    expect(run.code).toBe(EXIT.ok)
    expect(run.out).toContain("Already taken earlier: 1.")
    expect(run.out).toContain(TID)
    const start = await osina(["task", "start", TID, "--json"], io())
    expect(start.code).toBe(EXIT.refused)
    expect(onlyJson(start.out)).toMatchObject({ ok: false, error: { code: "task-start-ignored" } })
  })

  it("трекер: linear-issues требует --team и шлёт teamId; import run — {source, issueIds}; task start — задача проекта", async () => {
    serve({
      level: "settings+decisions",
      handlers: {
        "project.import.linear-issues": (_r, res) => json(res, 200, { issues: [{ id: "lin1", identifier: "ENG-12", title: "Форма заявки", stateName: "Todo", importedTaskId: null }], nextCursor: null }),
        "project.import.run": (_r, res) => json(res, 200, { created: [{ taskId: TID, identifier: "ENG-12" }], alreadyImported: [], skipped: [] }),
        "task.start": (_r, res) => json(res, 200, { started: [{ taskId: TID }], closed: [], fromSnapshot: [], failed: [], ignored: 0 }),
      },
    })
    expect((await osina(["project", "import", "linear-issues"], io())).code).toBe(EXIT.usage)
    const list = await osina(["project", "import", "linear-issues", "--team", "team1"], io())
    expect(list.code).toBe(EXIT.ok)
    expect(list.out).toContain("lin1")
    expect(new URL(server.requests.find((r) => nameOf(r) === "project.import.linear-issues")?.url ?? "", "http://x").searchParams.get("teamId")).toBe("team1")
    expect((await osina(["project", "import", "run", "--source", "trello", "--issue", "lin1"], io())).code).toBe(EXIT.usage)
    const run = await osina(["project", "import", "run", "--source", "linear", "--issue", "lin1"], io())
    expect(run.code).toBe(EXIT.ok)
    expect(run.out).toContain("osina task start")
    const start = await osina(["task", "start", TID], io())
    expect(start.code).toBe(EXIT.ok)
    expect(start.out).toContain(`osina task wait ${TID}`)
    expect(writes().map((w) => [nameOf(w), JSON.parse(w.body)])).toEqual([
      ["project.import.run", { source: "linear", issueIds: ["lin1"] }],
      ["task.start", { taskIds: [TID] }],
    ])
    expect(new URL(writes()[1]?.url ?? "", "http://x").searchParams.get("project")).toBe(PID)
  })
})
