/** Горячие команды решений (С6): гейты и сбои — на поддельном сервере node:http, без сети. */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { CLI_REVERTED_RETURN_TEXT, cliAttentionOf, cliDecisionExpect, type CliAttentionFacts, type CliLevel, type TriageCardRef } from "@self/shared"
import type { ServerResponse } from "node:http"
import { EXIT } from "./errors.js"
import { fakeIo, json, osina, startServer, tempConfigDir, TOKEN, type FakeIoOptions, type FakeServer, type Recorded, parseJsonLine } from "./test-helpers.js"

const PID = "2b7e40aa-0000-4000-8000-000000000002"
const TID = "3f9a1c07-0000-4000-8000-000000000001"
const RUN = "e41d0000-0000-4000-8000-000000000003"
const K1 = "c7000000-0000-4000-8000-000000000001"
const K2 = "c7000000-0000-4000-8000-000000000002"
const PR = "a5700000-0000-4000-8000-000000000057"
const PR2 = "a5700000-0000-4000-8000-000000000058"
const TRIAGE = "79000000-0000-4000-8000-000000000009"

let server: FakeServer
let dir: string

const io = (o: FakeIoOptions = {}) => fakeIo({ ...o, env: { OSINA_TOKEN: TOKEN, OSINA_URL: server.url, OSINA_CONFIG_DIR: dir, OSINA_PROJECT: PID, ...(o.env ?? {}) } })

const onlyJson = (out: string): Record<string, unknown> => {
  expect(out.trim().split("\n")).toHaveLength(1)
  return parseJsonLine(out)
}

const idleRun = { id: RUN, status: "awaiting_approval" as const, createdAt: "2026-12-07T10:00:00Z", parked: null, waitsStaging: false, awaitsAcceptance: false, awaitsSetup: false, liveStage: null }
const facts = (over: Partial<CliAttentionFacts> = {}): CliAttentionFacts => ({
  taskId: TID,
  projectId: PID,
  mode: "task",
  closedAs: null,
  revertPending: false,
  stopCode: null,
  humanReview: false,
  run: idleRun,
  openCards: [{ seq: 43, createdAt: "2026-12-07T10:09:00Z", runId: RUN, messageKind: "gate-request", payload: { gateNo: 1, contractId: K2 } }],
  triage: { card: null, startable: false },
  gate2Open: null,
  manualMergePr: null,
  acceptedTail: null,
  gate3PerCriterion: false,
  coverageHold: null,
  ...over,
})

const attention = (level: CliLevel) => cliAttentionOf(facts(), level, "https://app.osina.test")
/** Отпечаток того, что «прочитал» агент: «что задаче нужно» обычного мира. */
const EXP = cliDecisionExpect(attention("settings+decisions"))

const taskView = (level: CliLevel, gates: Record<string, string | null> = {}, state = "open", att: unknown = attention(level)) => ({
  id: TID,
  projectId: PID,
  title: "Форма заявки",
  mode: "task",
  createdAt: "2026-12-06T14:02:00Z",
  state,
  run: { id: RUN, status: "awaiting_approval" },
  contract: { id: K2, version: 2, approved: false, criteria: 2 },
  pullRequests: [],
  gates: { "1": null, "2": null, "3": null, "4": null, ...gates },
  attention: att,
  totalCostUsd: "1.84",
  webUrl: `https://app.osina.test/tasks/${TID}`,
})

const contract = (id: string, version: number, approved: boolean) => ({
  id,
  version,
  approved,
  approvedAt: approved ? "2026-12-06T15:00:00Z" : null,
  createdAt: "2026-12-06T14:09:00Z",
  goal: "посетитель подаёт заявку",
  criteria: [{ id: "k1", statement: "есть кнопка" }, { id: "k2", statement: "нужен телефон" }],
  checkQuestions: null,
})

const pr = (id: string, number: number, over: Record<string, unknown> = {}) => ({
  id,
  number,
  url: `https://github.com/acme/x/pull/${number}`,
  repoFullName: "acme/x",
  kind: "code",
  ciStatus: "passed",
  reviewStatus: "open",
  gate2Approved: false,
  mergeState: "clean",
  unresolvedThreads: [{ author: "ivan", excerpt: "маска телефона", url: "u", outdated: false }],
  ...over,
})

const runMessage = (seq: number, payload: unknown = null) => ({ id: `m${seq}`, runId: RUN, seq, role: "system", content: "…", createdAt: "2026-12-07T11:00:00Z", payload })

interface World {
  level: CliLevel
  contracts: unknown[]
  prs: unknown[]
  triage: unknown
  /** `null` — разбор выключен (404). */
  triageOn: boolean
  gates: Record<string, string | null>
  state: string
  /** «Что нужно» не про гейт (задача работает дальше). */
  working: boolean
  post: (name: string, req: Recorded, res: ServerResponse) => void
  /** «Что нужно» после первой записи (что сервер ответит, когда решение принято). */
  afterPost?: Partial<CliAttentionFacts>
  /** «Что нужно» вместо обычного мира (свои факты). */
  facts?: Partial<CliAttentionFacts>
}

const world = (over: Partial<World> = {}): World => ({
  level: "settings+decisions",
  contracts: [contract(K2, 2, false), contract(K1, 1, false)],
  prs: [pr(PR, 57)],
  triage: null,
  triageOn: true,
  gates: {},
  state: "open",
  working: false,
  post: (_n, _r, res) => json(res, 500, { error: "не ждали записи" }),
  ...over,
})

const serve = (w: World) =>
  server.handle((req, res) => {
    const u = new URL(req.url, "http://x")
    const name = u.pathname.replace("/api/cli/v1/", "")
    if (req.method === "POST") return w.post(name, req, res)
    if (name === "task.list") return json(res, 200, [{ id: TID, title: "Форма заявки", mode: "task", createdAt: "x", latestRunId: RUN, latestRunStatus: "awaiting_approval", totalCostUsd: null }])
    if (name === "task.find") return json(res, 200, { tasks: [{ id: TID, projectId: PID, title: "Форма заявки" }] })
    const att =
      w.afterPost !== undefined && posts().length > 0
        ? cliAttentionOf(facts(w.afterPost), w.level, "https://app.osina.test")
        : w.facts !== undefined
          ? cliAttentionOf(facts(w.facts), w.level, "https://app.osina.test")
          : w.working
            ? cliAttentionOf(facts({ openCards: [], run: { ...idleRun, status: "running", liveStage: "aqa" } }), w.level, "https://app.osina.test")
            : attention(w.level)
    if (name === "task.view") return json(res, 200, taskView(w.level, w.gates, w.state, att))
    if (name === "task.attention") return json(res, 200, att)
    if (name === "contract.view") return json(res, 200, { contracts: w.contracts })
    if (name === "pr.view") return json(res, 200, { pullRequests: w.prs, mergeSet: null, gate2Unreached: false })
    if (name === "check.view") return json(res, 200, { findings: [{ id: "f1", title: "пустой телефон", resolved: false, unconfirmed: false, iteration: 2, createdAt: "x" }] })
    if (name === "failure.view") return w.triageOn ? json(res, 200, { runId: RUN, startable: false, triage: w.triage }) : json(res, 404, { code: "not-found" })
    return json(res, 404, { error: "not found" })
  })

const posts = (): Recorded[] => server.requests.filter((r) => r.method === "POST")

beforeEach(async () => {
  server = await startServer((_req, res) => json(res, 500, {}))
  dir = await tempConfigDir()
})
afterEach(async () => {
  await server.close()
})

describe("Гейт 1: contract approve | return", () => {
  it("по короткому id задачи находит последнюю версию, шлёт решение и отвечает закреплёнными полями", async () => {
    serve(world({ post: (n, _r, res) => (n === "contract.approve" ? json(res, 200, { contract: { id: K2, approved: true }, developerRunId: "d0000000-0000-4000-8000-000000000001" }) : json(res, 500, {})) }))
    const r = await osina(["contract", "approve", "3f9a1c07", "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toEqual({ ok: true, data: { contractId: K2, approved: true, developerRunId: "d0000000-0000-4000-8000-000000000001", awaiting: null, deferred: false } })
    expect(posts().map((p) => p.url)).toEqual([`/api/cli/v1/contract.approve?contract=${K2}&expect=${EXP}`])
  })

  it("ключ «работа» — код 11 до запроса записи, в details — ссылка на задачу в браузере", async () => {
    serve(world({ level: "work" }))
    const r = await osina(["contract", "approve", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.level)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "scope-insufficient", details: { requiredLevel: "decisions", keyLevel: "work", webUrl: `https://app.osina.test/tasks/${TID}` } } })
    expect(posts()).toHaveLength(0)
  })

  it("уже принята — код 3 already-decided с тем, что задаче нужно сейчас; запрос записи не уходит", async () => {
    serve(world({ contracts: [contract(K2, 2, true)] }))
    const r = await osina(["contract", "approve", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "already-decided", details: { gateNo: 1, state: { kind: "gate", gateNo: 1 } } } })
    expect(posts()).toHaveLength(0)
  })

  it("сервер ответил already-decided (гонка) — код 3 и текущее состояние", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 409, { error: "already-decided", code: "already-decided", message: "Это решение уже принято (Гейт 1)", details: { gateNo: 1, reason: "contract_already_approved" } }) }))
    const r = await osina(["contract", "approve", TID, "--contract", K1, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "already-decided", details: { reason: "contract-already-approved", state: { kind: "gate" } } } })
    expect(posts()[0]?.url).toBe(`/api/cli/v1/contract.approve?contract=${K1}&expect=${EXP}`)
  })

  it("--dry-run: что запустится следующим; ни одного запроса записи", async () => {
    serve(world())
    const r = await osina(["contract", "approve", TID, "--dry-run", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    const data = onlyJson(r.out).data as Record<string, unknown>
    expect(data).toMatchObject({ dryRun: true, action: "contract.approve", humanDecision: true, keyLevel: "settings+decisions", now: { kind: "gate", gateNo: 1 } })
    expect((data.after as string[])[0]).toContain("Developer")
    expect(posts()).toHaveLength(0)
    const human = await osina(["contract", "approve", TID, "--dry-run"], io())
    expect(human.out).toContain("Dry run: nothing was sent")
    expect(human.out).toContain("After this: the Developer starts work")
  })

  it("return: замечания вторым аргументом; пустые — код 2 comment-required без запросов", async () => {
    serve(world({ post: (n, r, res) => (n === "contract.return" ? json(res, 201, runMessage(47)) : json(res, 500, { body: r.body })) }))
    const r = await osina(["contract", "return", TID, "Добавьте проверку телефона", "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toEqual({ ok: true, data: { contractId: K2, message: { id: "m47", seq: 47 } } })
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({ comment: "Добавьте проверку телефона" })
    server.requests.length = 0
    const empty = await osina(["contract", "return", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(empty.code).toBe(EXIT.usage)
    expect(onlyJson(empty.out)).toMatchObject({ error: { code: "comment-required" } })
    expect(server.requests).toHaveLength(0)
  })

  it("каждая запись несёт свой случайный Idempotency-Key; чтение — без него", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 200, { contract: { id: K2, approved: true }, developerRunId: null }) }))
    await osina(["contract", "approve", TID, "--expect", EXP, "--yes"], io())
    await osina(["contract", "approve", TID, "--expect", EXP, "--yes"], io())
    const keys = posts().map((p) => p.headers["idempotency-key"])
    expect(keys).toHaveLength(2)
    for (const k of keys) expect(k).toMatch(/^[0-9a-f-]{36}$/)
    expect(keys[0]).not.toBe(keys[1])
    expect(server.requests.filter((r) => r.method === "GET").every((r) => r.headers["idempotency-key"] === undefined)).toBe(true)
  })

  it("ответ записи не того вида — код 10 «сделано, ответ не прочитан»", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 200, { something: "else" }) }))
    const r = await osina(["contract", "approve", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.unconfirmed)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "write-unconfirmed" } })
  })
})

describe("Гейт 2: pr approve | return | merge", () => {
  it("approve: единственный PR задачи, ждущий решения; setWaiting — у одобрения одного PR набора", async () => {
    serve(world({ post: (n, _r, res) => (n === "pr.approve" ? json(res, 201, runMessage(50, { level: "info", noteKey: "gate2LaneApproved" })) : json(res, 500, {})) }))
    const r = await osina(["pr", "approve", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toEqual({ ok: true, data: { prId: PR, message: { id: "m50", seq: 50 }, setWaiting: true } })
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({ outcome: "approved" })
  })

  it("approve: уже одобрен — код 3 already-decided; два PR ждут — код 2 ambiguous-pr со списком", async () => {
    serve(world({ prs: [pr(PR, 57, { gate2Approved: true })] }))
    const a = await osina(["pr", "approve", TID, "--pr", PR, "--expect", EXP, "--yes", "--json"], io())
    expect(a.code).toBe(EXIT.refused)
    expect(onlyJson(a.out)).toMatchObject({ error: { code: "already-decided", details: { gateNo: 2 } } })
    serve(world({ prs: [pr(PR, 57), pr(PR2, 58)] }))
    const b = await osina(["pr", "approve", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(b.code).toBe(EXIT.usage)
    expect(onlyJson(b.out)).toMatchObject({ error: { code: "ambiguous-pr" } })
    expect(posts()).toHaveLength(0)
  })

  it("return --fix-checks: готовый текст «почини проверки» вместо своих замечаний", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 201, runMessage(51)) }))
    const r = await osina(["pr", "return", TID, "--fix-checks", "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    const body = JSON.parse(posts()[0]?.body ?? "{}") as { outcome: string; comment: string }
    expect(body.outcome).toBe("comments")
    expect(body.comment).toContain("Fix the failing CI checks")
  })

  it("merge: влито — код 0; невлитые исходы — коды из перечня таблицы: система повторит сама — 6, иначе 3 (оценка 3, п. 12)", async () => {
    let answer: unknown = { outcome: "merged" }
    serve(world({ prs: [pr(PR, 57, { gate2Approved: true })], post: (_n, _r, res) => json(res, 200, answer) }))
    const ok = await osina(["pr", "merge", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(ok.code).toBe(EXIT.ok)
    expect(onlyJson(ok.out)).toEqual({ ok: true, data: { prId: PR, outcome: "merged", reason: null, merged: null, total: null } })
    answer = { outcome: "blocked", reason: "ci-failed" }
    const blocked = await osina(["pr", "merge", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(blocked.code).toBe(EXIT.refused)
    expect(onlyJson(blocked.out)).toMatchObject({
      error: { code: "merge-blocked", next: `Ask for a fix (only on the person's instruction): osina pr return ${TID} --fix-checks --expect <state-token from osina task attention>`, details: { reason: "ci-failed", retriesAutomatically: false } },
    })
    answer = { outcome: "set_partial", merged: 1, total: 2, holder: { repo: "acme/api", number: 9 } }
    const part = await osina(["pr", "merge", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(part.code).toBe(EXIT.timeout)
    expect(onlyJson(part.out)).toMatchObject({ error: { code: "merge-set-partial", details: { outcome: "set-partial", merged: 1, total: 2, retriesAutomatically: true } } })
    answer = { outcome: "waiting", reason: "checks-pending" }
    expect(onlyJson((await osina(["pr", "merge", TID, "--expect", EXP, "--yes", "--json"], io())).out)).toMatchObject({ error: { code: "merge-waiting" } })
    // Исход, которого программа не знает, — не имя на лету, а merge-other.
    answer = { outcome: "brand_new_outcome" }
    const odd = await osina(["pr", "merge", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(odd.code).toBe(EXIT.refused)
    expect(onlyJson(odd.out)).toMatchObject({ error: { code: "merge-other", details: { outcome: "brand-new-outcome" } } })
  })

  it("merge --dry-run — готовность (CI, замечания, состояние слияния, Гейт 2) без записи", async () => {
    serve(world({ prs: [pr(PR, 57, { gate2Approved: true })] }))
    const r = await osina(["pr", "merge", TID, "--dry-run"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("CI: passed; open comments: 1; merge state: clean; Gate 2: approved")
    expect(posts()).toHaveLength(0)
  })
})

describe("Гейт 3 и Гейт 4", () => {
  it("check decide: решения по критериям; ответ {run} — runId перепроверки", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 201, { run: { id: "r2000000-0000-4000-8000-000000000002" } }) }))
    const r = await osina(["check", "decide", TID, "--decide", "k1=accept", "--decide", "k2=recheck", "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toEqual({ ok: true, data: { message: null, runId: "r2000000-0000-4000-8000-000000000002" } })
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({ outcome: "decisions", decisions: [{ criterionId: "k1", decision: "accept" }, { criterionId: "k2", decision: "recheck" }] })
  })

  it("check approve --dry-run говорит про открытые находки и пометку «заявлено агентом»", async () => {
    serve(world())
    const r = await osina(["check", "approve", TID, "--dry-run"], io())
    expect(r.out).toContain("open QA findings now: 1")
    expect(r.out).toContain("the check was claimed by an agent")
    expect(posts()).toHaveLength(0)
  })

  it("повтор: Гейт 3 уже принят и задача на нём не стоит — код 3 already-decided; задача уже принята — то же у task approve", async () => {
    serve(world({ gates: { "3": "approved" }, working: true }))
    const r = await osina(["check", "approve", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "already-decided", details: { gateNo: 3, state: { kind: "working" } } } })
    serve(world({ state: "accepted", working: true }))
    const a = await osina(["task", "approve", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(a.code).toBe(EXIT.refused)
    expect(onlyJson(a.out)).toMatchObject({ error: { code: "already-decided", details: { gateNo: 4 } } })
    expect(posts()).toHaveLength(0)
  })

  it("contract answer: номера с единицы → index с нуля; --skip", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 200, { developerRunId: null }) }))
    expect((await osina(["contract", "answer", TID, "--answer", "1=телефон +7 900", "--expect", EXP, "--yes"], io())).code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({ contractId: K2, answers: [{ index: 0, answer: "телефон +7 900" }] })
    expect((await osina(["contract", "answer", TID, "--skip", "--expect", EXP, "--yes"], io())).code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[1]?.body ?? "{}")).toEqual({ contractId: K2, skip: true })
  })

  it("task approve: matched, ответ — taskId и запись ленты; verify-close as-is → as_is", async () => {
    serve(world({ post: (n, _r, res) => (n === "task.approve" ? json(res, 201, runMessage(70)) : json(res, 201, { ok: true })) }))
    const r = await osina(["task", "approve", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(onlyJson(r.out)).toMatchObject({ ok: true, data: { taskId: TID, accepted: true, message: { id: "m70", seq: 70 } } })
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({ outcome: "matched" })
    // Без отпечатка решение не уходит (оценка дизайна 08.12, находка 3).
    expect((await osina(["task", "verify-close", TID, "--mode", "as-is", "--yes", "--json"], io())).code).toBe(EXIT.usage)
    const c = await osina(["task", "verify-close", TID, "--mode", "as-is", "--expect", EXP, "--yes", "--json"], io())
    expect(onlyJson(c.out)).toEqual({ ok: true, data: { taskId: TID, closed: true, mode: "as-is" } })
    expect(JSON.parse(posts()[1]?.body ?? "{}")).toEqual({ mode: "as_is" })
  })

  it("ключ «работа» на каждом решении человека — код 11 до записи", async () => {
    serve(world({ level: "work", prs: [pr(PR, 57, { gate2Approved: true })] }))
    for (const argv of [
      ["contract", "return", TID, "x"],
      ["pr", "return", TID, "x"],
      ["pr", "merge", TID],
      ["check", "approve", TID],
      ["check", "return", TID, "x"],
      ["contract", "answer", TID, "--skip"],
      ["task", "approve", TID],
      ["task", "verify", TID],
      ["task", "verify-close", TID, "--mode", "all"],
      ["failure", "abandon", TID],
    ]) {
      const r = await osina([...argv, "--yes", "--json"], io())
      expect(r.code, argv.join(" ")).toBe(EXIT.level)
    }
    expect(posts()).toHaveLength(0)
  })
})

describe("сбои: failure retry | fix | abandon | triage", () => {
  const card = (over: Record<string, unknown> = {}) => ({
    triageId: TRIAGE,
    code: "model-disconnect",
    owner: "environment",
    retry: "as_is",
    action: "none",
    stepKind: "developer",
    status: "done",
    summary: "обрыв связи",
    hint: null,
    confidence: "high",
    resetsAt: null,
    buttons: ["retry_as_is"],
    ...over,
  })
  const started = { id: RUN, taskId: TID, resumedStep: "developer" }
  /** Та же карточка — в «что задаче нужно»: сервер выбирает ручку повтора по упавшему шагу (Д25). */
  const typed = (over: Partial<TriageCardRef> = {}): TriageCardRef => ({
    triageId: TRIAGE, code: "model-disconnect", owner: "environment", retry: "as_is", action: "none", stepKind: "coder",
    source: "classifier", repeated: false, resetsAt: null, buttons: ["retry_as_is"], status: "done", summary: "обрыв связи", ...over,
  })
  const failed = (c: TriageCardRef | null, over: Partial<CliAttentionFacts> = {}): Partial<CliAttentionFacts> => ({
    openCards: [], run: { ...idleRun, status: "failed" }, triage: c === null ? null : { card: c, startable: false }, ...over,
  })

  it("общая карточка — failure-card {triageId, action:retry}; остальные — task.run с пустым телом; ключ «работа» может", async () => {
    serve(world({ level: "work", facts: failed(typed({ stepKind: "generic", buttons: ["retry_as_is", "return_to_pm"] })), triage: card({ stepKind: "generic", buttons: ["retry_as_is", "return_to_pm"] }), post: (_n, _r, res) => json(res, 201, started) }))
    const a = await osina(["failure", "retry", TID, "--json"], io())
    expect(a.code).toBe(EXIT.ok)
    expect(onlyJson(a.out)).toEqual({ ok: true, data: { runId: RUN, resumedStep: "developer", retryVia: "failure.retry" } })
    expect(posts()[0]?.url).toBe(`/api/cli/v1/failure.retry?task=${TID}`)
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({ triageId: TRIAGE, action: "retry" })
    serve(world({ level: "work", facts: failed(typed()), triage: card(), post: (_n, _r, res) => json(res, 201, started) }))
    expect((await osina(["failure", "retry", TID], io())).code).toBe(EXIT.ok)
    expect(posts()[1]?.url).toBe(`/api/cli/v1/task.run?task=${TID}`)
    expect(JSON.parse(posts()[1]?.body ?? "null")).toEqual({})
  })

  it("разбор советует подождать — код 3 retry-not-yet без запроса; разбор выключен — повтор через task.run", async () => {
    serve(world({ triage: card({ retry: "after", resetsAt: "2999-01-01T00:00:00Z", buttons: ["retry_after"] }) }))
    const r = await osina(["failure", "retry", TID, "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "retry-not-yet", details: { resetsAt: "2999-01-01T00:00:00Z" } } })
    expect(posts()).toHaveLength(0)
    serve(world({ triageOn: false, facts: failed(null), post: (_n, _r, res) => json(res, 201, { id: "r9", status: "queued" }) }))
    const off = await osina(["failure", "retry", TID, "--json"], io())
    expect(off.code).toBe(EXIT.ok)
    expect(onlyJson(off.out)).toEqual({ ok: true, data: { runId: "r9", resumedStep: null, retryVia: "task.run" } })
    expect(posts()[0]?.url).toBe(`/api/cli/v1/task.run?task=${TID}`)
  })

  it("Д25: упали автотесты AQA — повтор запуском AQA (task.aqa, пустое тело), а не новый прогон задачи с брифом", async () => {
    const aqa = { owner: "unknown", retry: "as_is", stepKind: "aqa", source: "no_model", code: null, buttons: [] } as const
    serve(world({ level: "work", facts: failed(typed(aqa), { failedCheck: "aqa" }), triage: card(aqa), post: (_n, _r, res) => json(res, 201, { run: { id: "r10" } }) }))
    const r = await osina(["failure", "retry", TID], io())
    expect(r.code).toBe(EXIT.ok)
    expect(posts().map((p) => p.url)).toEqual([`/api/cli/v1/task.aqa?task=${TID}`])
    expect(JSON.parse(posts()[0]?.body ?? "null")).toEqual({})
    expect(r.out).toContain("Retry started: the AQA autotests start again in the same round (the “Start AQA” button) (run r10).")
  })

  it("Д25: упал подъём превью перед QA — повтор запуском QA (task.qa)", async () => {
    const lift = { owner: "unknown", retry: "as_is", stepKind: "preview_lift", source: "no_model", code: null, buttons: [] } as const
    serve(world({ level: "work", facts: failed(typed(lift), { failedCheck: "qa" }), triage: card(lift), post: (_n, _r, res) => json(res, 201, { run: { id: "r11" } }) }))
    const r = await osina(["failure", "retry", TID, "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toEqual({ ok: true, data: { runId: "r11", resumedStep: null, retryVia: "task.qa" } })
    expect(posts()[0]?.url).toBe(`/api/cli/v1/task.qa?task=${TID}`)
  })

  it("--dry-run (живой проход r15, п. 4): один путь по retryVia и что именно повторится; ничего не отправлено", async () => {
    const aqa = { owner: "unknown", retry: "as_is", stepKind: "aqa", source: "no_model", code: null, buttons: [] } as const
    serve(world({ level: "work", facts: failed(typed(aqa), { failedCheck: "aqa" }), triage: card(aqa) }))
    const r = await osina(["failure", "retry", TID, "--dry-run"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain(`The request would be: POST /api/cli/v1/task.aqa?task=${TID}`)
    expect(r.out).not.toMatch(/ or POST /)
    expect(r.out).toContain("After this: retries the AQA step: the AQA autotests start again in the same round")
    const j = onlyJson((await osina(["failure", "retry", TID, "--dry-run", "--json"], io())).out)
    expect(j).toMatchObject({ ok: true, data: { dryRun: true, action: "task.aqa", path: `/api/cli/v1/task.aqa?task=${TID}`, facts: { retryVia: "task.aqa", failedStep: "aqa" } } })
    // Упал Менеджер — новый ход с текстом задачи; упал Разработчик — его шаг того же круга.
    serve(world({ level: "work", facts: failed(typed({ stepKind: "pm" })), triage: card({ stepKind: "pm" }) }))
    const pm = await osina(["failure", "retry", TID, "--dry-run"], io())
    expect(pm.out).toContain(`The request would be: POST /api/cli/v1/task.run?task=${TID}`)
    expect(pm.out).toContain("After this: a new turn with the task text: the Manager reads the task again")
    serve(world({ level: "work", facts: failed(typed()), triage: card({ stepKind: "coder" }) }))
    const dev = await osina(["failure", "retry", TID, "--dry-run"], io())
    expect(dev.out).toContain("After this: retries the Developer step of the approved round in the same run")
    serve(world({ level: "work", facts: failed(typed({ stepKind: "generic", buttons: ["retry_as_is"] })), triage: card({ stepKind: "generic", buttons: ["retry_as_is"] }) }))
    const gen = await osina(["failure", "retry", TID, "--dry-run"], io())
    expect(gen.out).toContain(`The request would be: POST /api/cli/v1/failure.retry?task=${TID}`)
    expect(posts()).toHaveLength(0)
  })

  it("Д25 (r9): упал ход Ассистента — код 3 retry-by-message, подсказка task say, ничего не отправлено", async () => {
    const chat = { kind: "failed", seq: 6, createdAt: "2026-12-07T10:06:00Z", stageKind: "assistant", reason: null } as const
    serve(world({ level: "work", facts: { openCards: [], run: { ...idleRun, status: "idle", chat }, triage: { card: null, startable: false } } }))
    const r = await osina(["failure", "retry", TID, "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "retry-by-message", next: `Write the last message again: osina task say ${TID} "<your last message again>"` } })
    expect(posts()).toHaveLength(0)
  })

  it("Д25: повторять нечего (задача на гейте) — код 3 step-not-retryable, ничего не отправлено (раньше — новый прогон с брифом)", async () => {
    serve(world({ level: "work" }))
    const r = await osina(["failure", "retry", TID, "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "step-not-retryable" } })
    expect(posts()).toHaveLength(0)
  })

  it("Д25: старый сервер (поля retryVia нет) — ручка по шагу карточки: AQA — task.aqa", async () => {
    const aqa = { owner: "unknown", retry: "as_is", stepKind: "aqa", source: "no_model", code: null, buttons: [] } as const
    const att = cliAttentionOf(facts(failed(typed(aqa))), "work", "https://app.osina.test")
    const { retryVia: _drop, ...old } = att
    server.handle((req, res) => {
      const name = new URL(req.url, "http://x").pathname.replace("/api/cli/v1/", "")
      if (req.method === "POST") return json(res, 201, { run: { id: "r12" } })
      if (name === "task.view") return json(res, 200, taskView("work", {}, "open", old))
      if (name === "failure.view") return json(res, 200, { runId: RUN, startable: false, triage: card(aqa) })
      return json(res, 404, { error: "not found" })
    })
    expect((await osina(["failure", "retry", TID], io())).code).toBe(EXIT.ok)
    expect(posts()[0]?.url).toBe(`/api/cli/v1/task.aqa?task=${TID}`)
  })

  it("fix: по подсказке — {stepOnly, triageId}; своё указание (вторым аргументом, оценка 4, п. 11) — {stepOnly, instruction}; оба — имя failure.fix", async () => {
    serve(world({ level: "work", triage: card({ retry: "with_hint", buttons: ["triage_fix"] }), post: (_n, _r, res) => json(res, 201, started) }))
    expect((await osina(["failure", "fix", TID], io())).code).toBe(EXIT.ok)
    expect(posts()[0]?.url).toBe(`/api/cli/v1/failure.fix?task=${TID}`)
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({ stepOnly: true, triageId: TRIAGE })
    expect((await osina(["failure", "fix", TID, "Возьми порт 5174"], io())).code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[1]?.body ?? "{}")).toEqual({ stepOnly: true, instruction: "Возьми порт 5174" })
    // «Это не пароль» — только ключом «полный»: у «работы» отказ до запроса.
    expect((await osina(["failure", "fix", TID, "x", "--not-a-secret"], io())).code).toBe(EXIT.level)
    expect(posts()).toHaveLength(2)
  })

  it("abandon --dry-run — что закроется: PR, черновик договорённости; без записи", async () => {
    serve(world())
    const r = await osina(["failure", "abandon", TID, "--dry-run", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    const data = onlyJson(r.out).data as { after: string[]; facts: { closes: { id: string }[]; dropsContract: string } }
    expect(data.facts.closes.map((c) => c.id)).toEqual([PR])
    expect(data.facts.dropsContract).toBe(K2)
    // Имя репозитория пишет человек: в словах программы его нет, оно в facts (оценка 3, п. 2).
    expect(data.after.join("\n")).toContain("PR #57 (the branch stays)")
    expect(data.after.join("\n")).not.toContain("acme/x")
    expect(posts()).toHaveLength(0)
  })

  it("triage --again: тело {again:true}; «не найдено» после проверки задачи — разбор выключен (код 3 triage-off)", async () => {
    serve(world({ level: "work", post: (_n, _r, res) => json(res, 200, { triage: card() }) }))
    expect((await osina(["failure", "triage", TID, "--again"], io())).code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({ again: true })
    serve(world({ post: (_n, _r, res) => json(res, 404, { code: "not-found" }) }))
    const off = await osina(["failure", "triage", TID, "--json"], io())
    expect(off.code).toBe(EXIT.refused)
    expect(onlyJson(off.out)).toMatchObject({ error: { code: "triage-off" } })
  })
})

describe("ревью безопасности С6: решение только по виденному", () => {
  it("--yes без --expect — код 2 expect-required, запрос записи не уходит", async () => {
    serve(world())
    const r = await osina(["contract", "approve", TID, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.usage)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "expect-required" } })
    expect(posts()).toHaveLength(0)
  })

  it("гонка «человек вернул — Менеджер выложил v3»: агент с отпечатком v2 получает код 3 contract-changed, v3 не принята", async () => {
    const seenV2 = EXP
    // Пока агент думал, карточка сменилась: новая версия, новая запись ленты.
    const v3 = cliAttentionOf(
      facts({ openCards: [{ seq: 51, createdAt: "2026-12-07T11:00:00Z", runId: RUN, messageKind: "gate-request", payload: { gateNo: 1, contractId: "c7000000-0000-4000-8000-000000000003" } }] }),
      "settings+decisions",
      "https://app.osina.test",
    )
    server.handle((req, res) => {
      const name = new URL(req.url, "http://x").pathname.replace("/api/cli/v1/", "")
      if (req.method === "POST") return json(res, 200, { contract: { id: "x", approved: true }, developerRunId: null })
      if (name === "task.list") return json(res, 200, [{ id: TID, title: "Форма заявки", mode: "task", createdAt: "x", latestRunId: RUN, latestRunStatus: "awaiting_approval", totalCostUsd: null }])
    if (name === "task.find") return json(res, 200, { tasks: [{ id: TID, projectId: PID, title: "Форма заявки" }] })
      if (name === "task.view") return json(res, 200, taskView("settings+decisions", {}, "open", v3))
      if (name === "contract.view") return json(res, 200, { contracts: [contract("c7000000-0000-4000-8000-000000000003", 3, false), contract(K2, 2, false)] })
      return json(res, 404, {})
    })
    const r = await osina(["contract", "approve", TID, "--expect", seenV2, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.changed)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "contract-changed" } })
    expect(onlyJson(r.out).error).toHaveProperty("next", expect.stringContaining("osina task attention"))
    expect(posts()).toHaveLength(0)
  })

  it("сервер увидел изменение позже программы — 409 contract-changed → код 15", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 409, { error: "contract-changed", code: "contract-changed", message: "изменилась" }) }))
    const r = await osina(["contract", "approve", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.changed)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "contract-changed" } })
  })

  it("в терминале без --yes: вопрос показывает версию и цель, отпечаток — текущий", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 200, { contract: { id: K2, approved: true }, developerRunId: null }) }))
    const tty = io({ stdinIsTTY: true, stderrIsTTY: true, answers: ["y"] })
    expect((await osina(["contract", "approve", TID], tty)).code).toBe(EXIT.ok)
    expect(tty.prompts[0]).toContain("contract v2")
    expect(tty.prompts[0]).toContain("посетитель подаёт заявку")
    expect(posts()[0]?.url).toContain(`expect=${EXP}`)
  })

  it("pr merge до Гейта 2: без --before-gate2 с --yes — код 8; пробный запуск говорит про обход", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 200, { outcome: "merged" }) }))
    const r = await osina(["pr", "merge", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.confirm)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "before-gate2-required" } })
    expect(posts()).toHaveLength(0)
    // Подсказка сначала объясняет, что PR не прошёл Гейт 2, и не предлагает решение человека «следующим шагом».
    const h = await osina(["pr", "merge", TID, "--expect", EXP, "--yes"], io())
    expect(h.err).toMatch(/Error: PR #\d+ has not passed Gate 2/)
    expect(h.err).not.toContain("pr approve")
    expect(h.err).toContain(`osina task wait ${TID}`)
    const dry = await osina(["pr", "merge", TID, "--dry-run"], io())
    expect(dry.out).toContain("Gate 2 is not approved yet; the merge bypasses the person's PR review")
    expect((await osina(["pr", "merge", TID, "--expect", EXP, "--before-gate2", "--yes"], io())).code).toBe(EXIT.ok)
    // Согласие уходит серверу явным признаком: без него сервер отказывает ключу сам.
    expect(JSON.parse(posts().at(-1)?.body ?? "{}")).toEqual({ beforeGate2: true })
  })
})

describe("PR отката (живой проход r12, Д22б): Гейта 2 нет — согласие «до Гейта 2» не спрашивается", () => {
  const RV = "a1000000-0000-4000-8000-0000000000aa"
  const revertWorld = (post: World["post"]) =>
    world({
      prs: [pr(PR, 57, { reviewStatus: "merged" }), pr(RV, 58, { kind: "revert" })],
      state: "accepted",
      facts: { closedAs: "accepted", revertOpen: { prId: RV, number: 58, state: "ready", manual: false } },
      post,
    })

  it("подсказка «что нужно» — pr merge --pr <PR отката>; с --yes без --before-gate2 вливает, без признака beforeGate2", async () => {
    serve(revertWorld((_n, _r, res) => json(res, 200, { outcome: "merged" })))
    const a = cliAttentionOf(facts({ closedAs: "accepted", revertOpen: { prId: RV, number: 58, state: "ready", manual: false } }), "settings+decisions", "https://app.osina.test")
    const merge = a.nextDecide[0]?.command ?? ""
    expect(merge).toBe(`osina pr merge ${TID} --pr ${RV} --expect ${a.expect ?? ""}`)
    const r = await osina(["pr", "merge", TID, "--pr", RV, "--expect", a.expect ?? "", "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("Merged: the revert PR #58.")
    expect(r.out).toContain(`osina task attention ${TID}`)
    expect(posts()[0]?.url).toContain(`pr=${RV}`)
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({})
  })

  it("пробный запуск говорит, что сделает вливание отката, и ни слова про Гейт 2", async () => {
    serve(revertWorld((_n, _r, res) => json(res, 500, {})))
    const dry = await osina(["pr", "merge", TID, "--pr", RV, "--dry-run"], io())
    expect(dry.code).toBe(EXIT.ok)
    expect(dry.out).toContain("Merge the revert PR #58: removes the task's changes from the main branch")
    expect(dry.out).not.toMatch(/Gate 2|before-gate2/)
    expect(posts()).toHaveLength(0)
  })
})

describe("после влитого отката (Д23, Д24)", () => {
  it("revert-close закрывает задачу — подсказка «посмотреть», не «ждать» (ждать закрытую задачу — код 14)", async () => {
    const f = { revertPending: true, run: { ...idleRun, status: "done" as const } }
    serve(world({ facts: f, post: (_n, _r, res) => json(res, 200, { ok: true }) }))
    const a = cliAttentionOf(facts(f), "settings+decisions", "https://app.osina.test")
    const r = await osina(["task", "revert-close", TID, "--expect", a.expect ?? "", "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("The task is closed after the revert.")
    expect(r.out).toContain(`See: osina task view ${TID}`)
    expect(r.out).not.toContain("task wait")
  })

  it("«Вернуть Менеджеру» — task return из подсказки доходит до Гейта 4 «не сошлось» с текстом про откат", async () => {
    const f = { revertPending: true, run: { ...idleRun, status: "done" as const } }
    serve(world({ facts: f, post: (_n, _r, res) => json(res, 200, { id: "m1", seq: 9, runId: RUN }) }))
    const a = cliAttentionOf(facts(f), "settings+decisions", "https://app.osina.test")
    const ret = a.nextDecide.find((x) => x.command.startsWith(`osina task return ${TID} `))
    expect(ret?.who).toBe("human-decision")
    const r = await osina(["task", "return", TID, CLI_REVERTED_RETURN_TEXT, "--expect", a.expect ?? "", "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toMatchObject({ outcome: "not_matched", comment: CLI_REVERTED_RETURN_TEXT })
  })
})

describe("текст команды — вторым аргументом или --from-file (оценка 4, п. 11)", () => {
  it("--note больше не принят (код 2); текст и --from-file вместе — код 2", async () => {
    expect((await osina(["contract", "return", TID, "--note", "x", "--expect", EXP, "--yes"], io())).code).toBe(EXIT.usage)
    expect((await osina(["failure", "fix", TID, "--instruction", "x"], io())).code).toBe(EXIT.usage)
    expect((await osina(["contract", "return", TID, "x", "--from-file", "-", "--expect", EXP, "--yes"], io({ stdin: "y" }))).code).toBe(EXIT.usage)
  })
})

describe("живой проход r11: тупик Гейта 1 v2 и ответ «Принять» по факту", () => {
  /** Гейт 1 нового круга, а PR прошлого круга #57 ещё открыт (Д17). */
  const heldFacts = (): Partial<CliAttentionFacts> => ({ prevRoundOpenPrs: [{ prId: PR, number: 57, gate2Approved: true }] })

  it("Д17: «что нужно» не предлагает contract approve, а даёт pr merge --pr и task close-round-prs", () => {
    const a = cliAttentionOf(facts(heldFacts()), "settings+decisions", "https://app.osina.test")
    expect(a.kind).toBe("gate")
    expect(a.gateNo).toBe(1)
    expect(a.summary).toContain("previous round PR #57 is still open")
    const cmds = a.nextDecide.map((d) => d.command)
    expect(cmds.some((c) => c.startsWith(`osina pr merge ${TID} --pr ${PR} --expect `))).toBe(true)
    expect(cmds.some((c) => c.startsWith(`osina task close-round-prs ${TID} --expect `))).toBe(true)
    expect(cmds.some((c) => c.includes("contract approve"))).toBe(false)
    expect(a.nextDecide.every((d) => d.who === "human-decision" && d.level === "decisions")).toBe(true)
    // PR прошлого круга без Гейта 2 — вливание только с явным --before-gate2.
    const b = cliAttentionOf(facts({ prevRoundOpenPrs: [{ prId: PR, number: 57, gate2Approved: false }] }), "settings+decisions", "https://app.osina.test")
    expect(b.nextDecide[0]?.command).toContain(" --before-gate2")
  })

  it("Д17: contract approve в этом состоянии — код 3 previous-round-pr-open до запроса, подсказка — исполнимые команды с номером задачи", async () => {
    serve(world({ facts: heldFacts() }))
    const exp = cliDecisionExpect(cliAttentionOf(facts(heldFacts()), "settings+decisions", "https://app.osina.test"))
    const r = await osina(["contract", "approve", TID, "--expect", exp, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    const e = onlyJson(r.out).error as Record<string, unknown>
    expect(e.code).toBe("previous-round-pr-open")
    expect(String(e.next)).toContain(`osina task close-round-prs ${TID} --expect `)
    expect(String(e.next)).toContain(`osina pr merge ${TID} --pr ${PR}`)
    expect(String(e.next)).not.toMatch(/<task>/)
    expect(posts()).toHaveLength(0)
  })

  it("Д17: сервер отказал previous-round-pr-open (старое «что нужно» не знало) — подсказка с номером задачи, без заглушки", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 409, { code: "previous_round_pr_open", prNumber: 57, prUrl: null }) }))
    const r = await osina(["contract", "approve", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    const e = onlyJson(r.out).error as Record<string, unknown>
    expect(e.code).toBe("previous-round-pr-open")
    expect(String(e.next)).toContain(TID)
    expect(String(e.next)).not.toMatch(/<task>/)
  })

  it("Д17: task close-round-prs — --dry-run без записи; настоящий — POST с expect, ответ closed", async () => {
    serve(world({ facts: heldFacts(), post: (_n, _r, res) => json(res, 200, { ok: true, closed: 1 }), afterPost: { openCards: [{ seq: 43, createdAt: "2026-12-07T10:09:00Z", runId: RUN, messageKind: "gate-request", payload: { gateNo: 1, contractId: K2 } }] } }))
    const exp = cliDecisionExpect(cliAttentionOf(facts(heldFacts()), "settings+decisions", "https://app.osina.test"))
    const dry = await osina(["task", "close-round-prs", TID, "--dry-run"], io())
    expect(dry.code).toBe(EXIT.ok)
    expect(dry.out).toContain("Dry run")
    expect(posts()).toHaveLength(0)
    const r = await osina(["task", "close-round-prs", TID, "--expect", exp, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toEqual({ ok: true, data: { taskId: TID, closed: 1 } })
    expect(posts()[0]?.url).toContain("/api/cli/v1/task.close-round-prs?")
    expect(posts()[0]?.url).toContain(`expect=${exp}`)
  })

  it("Д15: task approve, а PR не влит — ответ не «closed», а следующий шаг pr merge --pr; влит и закрыта — «accepted and closed»", async () => {
    const gate4: Partial<CliAttentionFacts> = { openCards: [{ seq: 50, createdAt: "2026-12-07T11:00:00Z", runId: RUN, messageKind: "gate-request", payload: { gateNo: 4, contractId: K2 } }] }
    const exp4 = cliDecisionExpect(cliAttentionOf(facts(gate4), "settings+decisions", "https://app.osina.test"))
    serve(world({ facts: gate4, post: (_n, _r, res) => json(res, 201, runMessage(71)), afterPost: { closedAs: "accepted", openCards: [], acceptedTail: { kind: "unmerged", prId: PR, ciRed: false, conflict: false } } }))
    const r = await osina(["task", "approve", TID, "--expect", exp4, "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).not.toContain("accepted and closed")
    expect(r.out).toContain("The task is accepted, but the PR is not merged into the main branch yet.")
    expect(r.out).toContain(`Next: osina pr merge ${TID} --pr ${PR} --expect `)
    server.requests.length = 0
    const j = await osina(["task", "approve", TID, "--expect", exp4, "--yes", "--json"], io())
    expect(onlyJson(j.out)).toMatchObject({ ok: true, data: { accepted: true, closed: false, now: { kind: "decision" } } })
    serve(world({ facts: gate4, post: (_n, _r, res) => json(res, 201, runMessage(72)), afterPost: { closedAs: "accepted", openCards: [] } }))
    server.requests.length = 0
    const c = await osina(["task", "approve", TID, "--expect", exp4, "--yes"], io())
    expect(c.out).toContain("The task is accepted and closed.")
  })
})

describe("полная поверхность CLI: решения, которые раньше были только в браузере или под osina x", () => {
  const CRIT = "5d2e0b1a-0000-4000-8000-000000000001"

  it("task coverage decide: --leave и --will-do — тело кнопок карточки покрытия; ни одного или оба — код 2 без записи", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 200, { rows: [], decisions: [], covered: 0, total: 1 }) }))
    expect((await osina(["task", "coverage", "decide", TID, "--criterion", CRIT, "--expect", EXP, "--yes"], io())).code).toBe(EXIT.usage)
    expect((await osina(["task", "coverage", "decide", TID, "--criterion", CRIT, "--leave", "--will-do", "x", "--expect", EXP, "--yes"], io())).code).toBe(EXIT.usage)
    expect(posts()).toHaveLength(0)
    const leave = await osina(["task", "coverage", "decide", TID, "--criterion", CRIT, "--leave", "--expect", EXP, "--yes"], io())
    expect(leave.code).toBe(EXIT.ok)
    expect(new URL(posts()[0]?.url ?? "", "http://x").pathname).toBe("/api/cli/v1/task.coverage.decide")
    expect(new URL(posts()[0]?.url ?? "", "http://x").searchParams.get("criterion")).toBe(CRIT)
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({ decision: "leave" })
    const will = await osina(["task", "coverage", "decide", TID, "--criterion", CRIT, "--will-do", "Добавлю e2e-тест формы", "--expect", EXP, "--yes"], io())
    expect(will.code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[1]?.body ?? "{}")).toEqual({ decision: "human_action", note: "Добавлю e2e-тест формы" })
  })

  it("task criterion human-check: «Сошлось» по id критерия, решение человека — ключ «работа» получает код 11 до записи", async () => {
    serve(world({ level: "work" }))
    expect((await osina(["task", "criterion", "human-check", TID, "--criterion", CRIT, "--expect", EXP, "--yes"], io())).code).toBe(EXIT.level)
    expect(posts()).toHaveLength(0)
    serve(world({ post: (_n, _r, res) => json(res, 200, { criterionId: CRIT, verdict: "ok" }) }))
    const r = await osina(["task", "criterion", "human-check", TID, "--criterion", CRIT, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toMatchObject({ ok: true, data: { criterionId: CRIT, verdict: "ok" } })
    const u = new URL(posts()[0]?.url ?? "", "http://x")
    expect(u.pathname).toBe("/api/cli/v1/task.criterion.human-check")
    expect(u.searchParams.get("criterion")).toBe(CRIT)
    expect(u.searchParams.get("expect")).toBe(EXP)
    expect(JSON.parse(posts()[0]?.body ?? "{}")).toEqual({ verdict: "ok" })
  })

  it("task criterion human-check: справка, таблица действий и отказ сервера говорят одно — здесь только «Сошлось», «Не сошлось» — возвратом с --criterion", async () => {
    const h = await osina(["task", "criterion", "human-check", "--help"], io())
    expect(h.out).toContain("The server takes only “Matches” here")
    expect(h.out).toContain("osina task review return <task> \"<what does not match>\" --criterion <id>")
    expect(h.out).toContain("osina task return <task> \"<what does not match>\" --criterion <id>")
    expect(h.out).not.toContain("Matches / Does not match")
    // Отказ сервера «непонятная отметка» — тот же смысл и исполнимая подсказка.
    serve(world({ post: (_n, _r, res) => json(res, 400, { code: "bad_verdict" }) }))
    const r = await osina(["task", "criterion", "human-check", TID, "--criterion", CRIT, "--expect", EXP, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.usage)
    const e = onlyJson(r.out)
    expect(e).toMatchObject({ ok: false, error: { code: "bad-verdict" } })
    expect(JSON.stringify(e)).toContain("only “Matches”")
    expect(JSON.stringify(e)).toContain("osina task review return")
  })

  it("task external-wait-cancel и task revert-merged: POST с отпечатком; без --expect с --yes — код 2", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 200, { ok: true, kind: "self_check_ready" }) }))
    expect((await osina(["task", "external-wait-cancel", TID, "--yes"], io())).code).toBe(EXIT.usage)
    const r = await osina(["task", "external-wait-cancel", TID, "--expect", EXP, "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("check it yourself")
    const m = await osina(["task", "revert-merged", TID, "--expect", EXP, "--yes"], io())
    expect(m.code).toBe(EXIT.ok)
    expect(posts().map((p) => new URL(p.url, "http://x").pathname)).toEqual(["/api/cli/v1/task.external-wait-cancel", "/api/cli/v1/task.revert-merged"])
  })

  it("task revert-merged: ответ сервера по состоянию — created и waiting — код 0 с state/code; stopped — код 3 revert-stopped с кодом причины", async () => {
    serve(world({ post: (_n, _r, res) => json(res, 202, { state: "waiting", code: "monitor" }) }))
    const w = await osina(["task", "revert-merged", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(w.code).toBe(EXIT.ok)
    expect(onlyJson(w.out)).toMatchObject({ ok: true, data: { state: "waiting", code: "monitor" } })
    serve(world({ post: (_n, _r, res) => json(res, 202, { state: "stopped", code: "timed_out" }) }))
    const st = await osina(["task", "revert-merged", TID, "--expect", EXP, "--yes", "--json"], io())
    expect(st.code).toBe(EXIT.refused)
    expect(onlyJson(st.out)).toMatchObject({ ok: false, error: { code: "revert-stopped", details: { state: "stopped", code: "timed_out" } } })
    serve(world({ post: (_n, _r, res) => json(res, 201, { state: "created" }) }))
    const c = await osina(["task", "revert-merged", TID, "--expect", EXP, "--yes"], io())
    expect(c.code).toBe(EXIT.ok)
    expect(c.out).toContain("the revert PRs are opened")
  })

  it("task review close у хвоста «откат невозможен» — без карточки «Нужна ваша проверка», потому что «что нужно» сам её называет", async () => {
    const f: Partial<CliAttentionFacts> = { closedAs: "accepted", acceptedTail: { kind: "revert_stopped", revertCode: null, revertOff: true }, openCards: [] }
    serve(world({ facts: f, state: "accepted", post: (_n, _r, res) => json(res, 200, { ok: true, action: "close" }) }))
    const a = cliAttentionOf(facts(f), "settings+decisions", "https://app.osina.test")
    const r = await osina(["task", "review", "close", TID, "--expect", a.expect ?? "", "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(posts().map((p) => new URL(p.url, "http://x").pathname)).toEqual(["/api/cli/v1/task.review.close"])
  })
})
