/** Команды ведения задачи (С5) и метка повтора записи — на поддельном сервере node:http, без сети. */
import type { ServerResponse } from "node:http"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cliAttentionOf, pmBuildAnswerText, type CliAttentionFacts } from "@self/shared"
import { EXIT } from "./errors.js"
import { HttpClient, objectHint } from "./http.js"
import { answerDrafts } from "./write-commands.js"
import { fakeIo, json, osina, startServer, tempConfigDir, TOKEN, WHOAMI_BODY, type FakeIoOptions, type FakeServer, type Recorded, parseJsonLine } from "./test-helpers.js"

const PID = "2b7e40aa-0000-4000-8000-000000000002"
const TID = "3f9a1c07-0000-4000-8000-000000000001"
const RUN = "e41d0000-0000-4000-8000-000000000003"
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

let server: FakeServer
let dir: string

const io = (o: FakeIoOptions = {}) => fakeIo({ ...o, env: { OSINA_TOKEN: TOKEN, OSINA_URL: server.url, OSINA_CONFIG_DIR: dir, ...(o.env ?? {}) } })

const onlyJson = (out: string): Record<string, unknown> => {
  expect(out.trim().split("\n")).toHaveLength(1)
  return parseJsonLine(out)
}

const parked = { id: RUN, status: "awaiting_approval" as const, createdAt: "2026-12-07T10:00:00Z", parked: null, waitsStaging: false, awaitsAcceptance: false, awaitsSetup: false, liveStage: null }
const facts = (over: Partial<CliAttentionFacts> = {}): CliAttentionFacts => ({
  taskId: TID,
  projectId: PID,
  mode: "session",
  closedAs: null,
  revertPending: false,
  stopCode: null,
  humanReview: false,
  run: { ...parked, status: "running", liveStage: "coder" },
  openCards: [],
  triage: { card: null, startable: false },
  gate2Open: null,
  manualMergePr: null,
  acceptedTail: null,
  gate3PerCriterion: false,
  coverageHold: null,
  ...over,
})
const WEB = "https://app.osina.test"
const QUESTIONS = {
  questions: ["Нужна ли проверка возраста?", "Куда уходит заявка?"],
  items: [
    { question: "Нужна ли проверка возраста?", options: [{ label: "да", recommended: true }, { label: "нет" }] },
    { question: "Куда уходит заявка?", options: [{ label: "на почту приюта", recommended: true }, { label: "в таблицу" }] },
  ],
}
const OLD_RUN = "e41d0000-0000-4000-8000-0000000000aa"
const working = cliAttentionOf(facts(), "work", WEB)
const question = cliAttentionOf(facts({ run: parked, openCards: [{ seq: 42, createdAt: "2026-12-07T10:03:00Z", runId: OLD_RUN, messageKind: "question", payload: QUESTIONS }] }), "work", WEB)
const gate1 = cliAttentionOf(facts({ run: parked, openCards: [{ seq: 43, createdAt: "2026-12-07T10:09:00Z", runId: RUN, messageKind: "gate-request", payload: { gateNo: 1, contractId: "c7" } }] }), "work", WEB)

const view = (attention: unknown) => ({
  id: TID,
  projectId: PID,
  title: "Форма заявки",
  mode: "session",
  createdAt: "2026-12-06T14:02:00Z",
  state: "open",
  run: { id: RUN, status: "running" },
  contract: null,
  pullRequests: [{ id: "pr1", number: 57, url: "https://github.com/acme/x/pull/57", kind: "code", reviewStatus: "open", ciStatus: "passed", gate2Approved: false }],
  gates: { "1": null, "2": null, "3": null, "4": null },
  attention,
  totalCostUsd: "1.84",
  webUrl: `${WEB}/tasks/${TID}`,
})

const CREATED = {
  task: { id: TID, title: "Форма заявки", mode: "session", createdAt: "2026-12-07T10:15:00Z", brief: "x" },
  run: { id: RUN, status: "queued" },
  reused: false,
}
const MESSAGE = { id: "m44", seq: 44, createdAt: "2026-12-07T10:20:00Z", role: "user", content: "x" }

type Route = (req: Recorded, res: ServerResponse) => boolean
const name = (req: Recorded): string => new URL(req.url, "http://x").pathname.replace("/api/cli/v1/", "")

/** Сервер по стабильным именам; `extra` — обработчики, проверяемые первыми. */
const serve = (attention: unknown = working, ...extra: Route[]) =>
  server.handle((req, res) => {
    for (const r of extra) if (r(req, res)) return
    const n = name(req)
    if (n === "whoami") return json(res, 200, WHOAMI_BODY)
    if (n === "project.list") return json(res, 200, [{ id: PID, name: "super-cats-site", description: "", githubRepo: null, createdAt: "2026-12-05T08:00:00Z" }])
    if (n === "task.list") return json(res, 200, [{ id: TID, title: "Форма заявки", mode: "session", createdAt: "2026-12-06T14:02:00Z", latestRunId: RUN, latestRunStatus: "running", totalCostUsd: null, language: "ru" }])
    if (n === "task.find") return json(res, 200, { tasks: [{ id: TID, projectId: PID, title: "Форма заявки" }] })
    if (n === "task.view") return json(res, 200, view(attention))
    if (n === "task.runs") return json(res, 200, [{ id: RUN, status: "running" }])
    if (n === "task.create") return json(res, 201, CREATED)
    if (n === "task.say" || n === "task.answer") return json(res, 202, { ...MESSAGE, queued: true })
    if (n === "task.stop") return json(res, 202, { ok: true, aborted: 1 })
    return json(res, 404, { error: "not found" })
  })

const posts = (): Recorded[] => server.requests.filter((r) => r.method !== "GET")

/** Программа запомнила уровень ключа «работа» (после whoami). */
const rememberWork = async (): Promise<void> => {
  expect((await osina(["whoami"], io())).code).toBe(EXIT.ok)
  server.requests.length = 0
}

beforeEach(async () => {
  server = await startServer((_req, res) => json(res, 500, {}))
  dir = await tempConfigDir()
})
afterEach(async () => {
  await server.close()
})

describe("task create", () => {
  it("тело — заголовок и текст; закреплённые поля; метка повтора — новая на запись", async () => {
    serve()
    const r = await osina(["task", "create", "--project", PID, "--title", "Форма заявки", "--brief", "Нужна форма", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toEqual({
      ok: true,
      data: { task: { id: TID, title: "Форма заявки", mode: "session", createdAt: "2026-12-07T10:15:00Z" }, run: { id: RUN, status: "queued" }, reused: false, replayed: false },
      untrusted: ["task.title"],
    })
    const [req] = posts()
    expect(req?.url).toBe(`/api/cli/v1/task.create?project=${PID}`)
    expect(JSON.parse(req?.body ?? "")).toEqual({ title: "Форма заявки", brief: "Нужна форма" })
    expect(req?.headers["idempotency-key"]).toMatch(UUID_RE)
    const again = await osina(["task", "create", "--project", PID, "--title", "Форма заявки", "--brief", "Нужна форма"], io())
    expect(again.out).toContain(`osina task wait ${TID}`)
    // r14, Д28г: «you» в программе — агент; ждут не «человека», а того, что задаче что-то понадобится.
    expect(again.out).toContain("Wait until the task needs something:")
    expect(again.out).not.toContain("a person is needed")
    expect(posts()[1]?.headers["idempotency-key"]).not.toBe(req?.headers["idempotency-key"])
  })

  it("--idempotency-key уходит как есть; ответ-повтор — пометка replayed и строка в stderr", async () => {
    serve(working, (req, res) => {
      if (name(req) !== "task.create") return false
      res.writeHead(201, { "content-type": "application/json", "idempotent-replayed": "true" })
      res.end(JSON.stringify(CREATED))
      return true
    })
    const r = await osina(["task", "create", "--project", PID, "--title", "x", "--brief", "y", "--idempotency-key", "agent-run-0001", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(posts()[0]?.headers["idempotency-key"]).toBe("agent-run-0001")
    expect(onlyJson(r.out)).toMatchObject({ data: { replayed: true } })
    const human = await osina(["task", "create", "--project", PID, "--title", "x", "--brief", "y", "--idempotency-key", "agent-run-0001"], io())
    expect(human.err).toContain("nothing ran a second time")
    const bad = await osina(["task", "create", "--project", PID, "--title", "x", "--idempotency-key", "ой ой", "--json"], io())
    expect(bad.code).toBe(EXIT.usage)
  })

  it("--agent при известном уровне «работа» — код 11 до запроса; пустой вызов — код 2", async () => {
    serve()
    await rememberWork()
    const r = await osina(["task", "create", "--project", PID, "--title", "x", "--brief", "y", "--agent", "planner", "--json"], io())
    expect(r.code).toBe(EXIT.level)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "scope-insufficient", details: { requiredLevel: "decisions", keyLevel: "work" } } })
    expect(posts()).toHaveLength(0)
    expect((await osina(["task", "create", "--project", PID], io())).code).toBe(EXIT.usage)
  })

  it("отказ сервера «шаг Запуск не пройден» — код 3 с машинной причиной", async () => {
    serve(working, (req, res) => (name(req) === "task.create" ? (json(res, 409, { code: "launch-step-pending" }), true) : false))
    const r = await osina(["task", "create", "--project", PID, "--title", "x", "--brief", "y", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "launch-step-pending" } })
  })

  it("ответ не того вида — код 10 (сделано, ответ не прочитан), без повтора", async () => {
    serve(working, (req, res) => (name(req) === "task.create" ? (json(res, 201, { task: { id: TID } }), true) : false))
    const r = await osina(["task", "create", "--project", PID, "--title", "x", "--brief", "y", "--json"], io())
    expect(r.code).toBe(EXIT.unconfirmed)
    expect(posts()).toHaveLength(1)
  })
})

describe("task say", () => {
  it("в последний прогон задачи (короткий id ищется в проекте); закреплённые поля; queued", async () => {
    serve()
    const r = await osina(["task", "say", "3f9a1c07", "Добавь поле телефона", "--project", PID, "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toEqual({ ok: true, data: { runId: RUN, message: { id: "m44", seq: 44, createdAt: "2026-12-07T10:20:00Z" }, queued: true, replayed: false } })
    const [req] = posts()
    expect(req?.url).toBe(`/api/cli/v1/task.say?run=${RUN}`)
    expect(JSON.parse(req?.body ?? "")).toEqual({ content: "Добавь поле телефона" })
    expect(req?.headers["idempotency-key"]).toMatch(UUID_RE)
  })

  it.each([[" /autopilot сделай каталог"], ["/loop fix the form"], ["  /LOOP"]])(
    "явный запуск конвейера %j при известном уровне «работа» — код 11 pipeline-needs-decisions до отправки (оценка 3, п. 4)",
    async (text) => {
      serve()
      await rememberWork()
      const r = await osina(["task", "say", TID, text, "--json"], io())
      expect(r.code).toBe(EXIT.level)
      expect(onlyJson(r.out)).toMatchObject({ error: { code: "pipeline-needs-decisions", details: { requiredLevel: "decisions", missing: ["decisions"] } } })
      expect(posts()).toHaveLength(0)
    },
  )

  it.each([["The redirect loop is still there"], ["check loopback config"], ["Fix the CI pipeline"], ["запусти автопилот"], ["what does /autopilot do?"]])(
    "слова конвейера в обычной речи %j ключом «работа» — уходят (их держит второй замок сервера)",
    async (text) => {
      serve()
      await rememberWork()
      const r = await osina(["task", "say", TID, text, "--json"], io())
      expect(r.code).toBe(EXIT.ok)
      expect(JSON.parse(posts()[0]?.body ?? "")).toEqual({ content: text })
    },
  )

  it("уровень неизвестен — предупреждение, решает сервер (его 403 — код 11)", async () => {
    serve(working, (req, res) => (name(req) === "task.say" ? (json(res, 403, { code: "pipeline-needs-decisions", have: "work", needed: "decisions", message: "м", next: "н" }), true) : false))
    const r = await osina(["task", "say", TID, "/autopilot каталог"], io())
    expect(r.err).toContain("a key with the decisions right is needed; the server decides")
    expect(r.code).toBe(EXIT.level)
    expect(posts()).toHaveLength(1)
  })

  it("задача на гейте: уровень «работа» (из ответа «что нужно» или известный) — код 11 gate-pending без отправки (это «вернуть с замечаниями»)", async () => {
    serve(gate1)
    const fromAttention = await osina(["task", "say", TID, "Поправь критерий 2"], io())
    expect(fromAttention.code).toBe(EXIT.level)
    expect(posts()).toHaveLength(0)
    await rememberWork()
    const r = await osina(["task", "say", TID, "Поправь критерий 2", "--json"], io())
    expect(r.code).toBe(EXIT.level)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "gate-pending", details: { gateNo: 1, requiredLevel: "decisions" } } })
    expect(posts()).toHaveLength(0)
  })

  it("ревью безопасности 08.12, п. 3: ключ «полный» на гейте — без --expect код 2 (подсказка «… return»), с ним — уходит с ?expect=", async () => {
    const gateFull = cliAttentionOf(facts({ run: parked, openCards: [{ seq: 43, createdAt: "2026-12-07T10:09:00Z", runId: RUN, messageKind: "gate-request", payload: { gateNo: 1, contractId: "c7" } }] }), "settings+decisions", WEB)
    serve(gateFull)
    const none = await osina(["task", "say", TID, "Поправь критерий 2", "--yes", "--json"], io())
    expect(none.code).toBe(EXIT.usage)
    expect(onlyJson(none.out)).toMatchObject({ error: { code: "expect-required" } })
    expect(posts()).toHaveLength(0)
    const stale = await osina(["task", "say", TID, "Поправь критерий 2", "--expect", "ffffffffffffffff", "--yes", "--json"], io())
    expect(stale.code).toBe(EXIT.changed)
    expect(onlyJson(stale.out)).toMatchObject({ error: { code: "task-changed" } })
    const ok = await osina(["task", "say", TID, "Поправь критерий 2", "--expect", String(gateFull.expect), "--yes"], io())
    expect(ok.code).toBe(EXIT.ok)
    expect(posts()[0]?.url).toBe(`/api/cli/v1/task.say?run=${RUN}&expect=${String(gateFull.expect)}`)
  })

  it("ответ сервера 403 gate-pending — код 11 (нехватка уровня); подсказка сервера — отдельно, в error.server", async () => {
    serve(working, (req, res) => (name(req) === "task.say" ? (json(res, 403, { code: "gate-pending", message: "м", next: "вернуть: osina pr return …" }), true) : false))
    const r = await osina(["task", "say", TID, "x", "--json"], io())
    expect(r.code).toBe(EXIT.level)
    const body = onlyJson(r.out) as { error: { next: string } }
    expect(body).toMatchObject({ error: { code: "gate-pending", server: { message: "м", next: "вернуть: osina pr return …" } } })
    expect(JSON.stringify(body.error.next)).not.toContain("osina pr return")
  })

  it("повтор метки без сохранённого ответа (idempotent-replay) — код 0 «уже выполнено», без расхождения", async () => {
    serve(working, (req, res) => {
      if (name(req) !== "task.say") return false
      res.writeHead(202, { "content-type": "application/json", "idempotent-replayed": "true" })
      res.end(JSON.stringify({ code: "idempotent-replay", replayed: true, status: 202 }))
      return true
    })
    const r = await osina(["task", "say", TID, "x", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toMatchObject({ ok: true, data: { replayed: true, alreadyDone: true, taskId: TID } })
  })

  it("пустой текст — код 2; текст и --from-file вместе — код 2; --task и текст аргументом", async () => {
    serve()
    expect((await osina(["task", "say", TID, "   "], io())).code).toBe(EXIT.usage)
    expect((await osina(["task", "say", TID, "x", "--from-file", "-"], io())).code).toBe(EXIT.usage)
    const r = await osina(["task", "say", "--task", TID, "привет"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[0]?.body ?? "")).toEqual({ content: "привет" })
  })
})

describe("task answer", () => {
  it("--pick собирает реплику той же функцией, что веб; уходит в прогон КАРТОЧКИ; questionSeq", async () => {
    serve(question)
    const r = await osina(["task", "answer", TID, "--pick", "1=2", "--pick", "2=1", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    const items = QUESTIONS.items
    const expected = pmBuildAnswerText(items, [{ chosen: [1], own: "" }, { chosen: [0], own: "" }], "ru")
    expect(expected).toBe("Вопрос: Нужна ли проверка возраста? — выбрано: нет\nВопрос: Куда уходит заявка? — выбрано: на почту приюта")
    const [req] = posts()
    expect(req?.url).toBe(`/api/cli/v1/task.answer?run=${OLD_RUN}`)
    expect(JSON.parse(req?.body ?? "")).toEqual({ content: expected })
    expect(onlyJson(r.out)).toMatchObject({ data: { runId: OLD_RUN, questionSeq: 42, message: { seq: 44 } } })
  })

  it("--recommended + текст: текст строкой перед собранным ответом; --own — свой ответ", async () => {
    serve(question)
    const r = await osina(["task", "answer", TID, "Спасибо", "--recommended", "--own", "2=и копию мне"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[0]?.body ?? "")).toEqual({
      content: "Спасибо\nВопрос: Нужна ли проверка возраста? — выбрано: да\nВопрос: Куда уходит заявка? — выбрано: на почту приюта; свой ответ: и копию мне",
    })
    expect(r.out).toContain("│ Вопрос: Нужна ли проверка возраста? — выбрано: да")
  })

  it("Д16: --dry-run печатает собранный ответ (как его увидит Менеджер) и ничего не отправляет; --json — content помечен чужим", async () => {
    serve(question)
    const expected = pmBuildAnswerText(QUESTIONS.items, [{ chosen: [1], own: "" }, { chosen: [0], own: "" }], "ru")
    const r = await osina(["task", "answer", TID, "--pick", "1=2", "--pick", "2=1", "--dry-run"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("Dry run: nothing was sent.")
    for (const line of expected.split("\n")) expect(r.out).toContain(`│ ${line}`)
    expect(posts()).toHaveLength(0)
    const j = await osina(["task", "answer", TID, "--pick", "1=2", "--pick", "2=1", "--dry-run", "--json"], io())
    expect(onlyJson(j.out)).toMatchObject({ ok: true, data: { dryRun: true, action: "task.answer", runId: OLD_RUN, questionSeq: 42, content: expected }, untrusted: ["content"] })
    expect(posts()).toHaveLength(0)
  })

  it("нет открытых вопросов — код 3 no-open-question; вариант вне списка — код 2; ответ не на все вопросы — код 2", async () => {
    serve(working)
    const none = await osina(["task", "answer", TID, "--recommended", "--json"], io())
    expect(none.code).toBe(EXIT.refused)
    expect(onlyJson(none.out)).toMatchObject({ error: { code: "no-open-question" } })
    serve(question)
    const range = await osina(["task", "answer", TID, "--pick", "1=5", "--json"], io())
    expect(onlyJson(range.out)).toMatchObject({ error: { code: "pick-out-of-range" } })
    const part = await osina(["task", "answer", TID, "--pick", "1=1", "--json"], io())
    expect(part.code).toBe(EXIT.usage)
    expect(onlyJson(part.out)).toMatchObject({ error: { code: "answer-incomplete", details: { missing: [2] } } })
    expect(posts()).toHaveLength(0)
  })

  it("слово конвейера в подписи выбранного варианта — ключом «работа» ответ уходит (обычная речь, оценка 3, п. 4)", async () => {
    const piped = cliAttentionOf(
      facts({ run: parked, openCards: [{ seq: 9, createdAt: "2026-12-07T10:03:00Z", runId: RUN, messageKind: "question", payload: { questions: ["Как?"], items: [{ question: "Как?", options: [{ label: "через autopilot" }] }] } }] }),
      "work",
      WEB,
    )
    serve(piped)
    await rememberWork()
    const r = await osina(["task", "answer", TID, "--pick", "1=1"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(posts()).toHaveLength(1)
    expect(JSON.parse(posts()[0]?.body ?? "").content).toContain("через autopilot")
  })

  it("вопрос Менеджера ждёт рядом с главным (alsoWaiting) — answer находит его в ленте его прогона", async () => {
    const both = cliAttentionOf(
      facts({
        run: parked,
        openCards: [
          { seq: 40, createdAt: "2026-12-07T10:00:00Z", runId: RUN, messageKind: "gate-request", payload: { gateNo: 1, contractId: "c7" } },
          { seq: 41, createdAt: "2026-12-07T10:01:00Z", runId: OLD_RUN, messageKind: "question", payload: QUESTIONS },
        ],
      }),
      "settings+decisions",
      WEB,
    )
    expect(both.kind).toBe("gate")
    serve(both, (req, res) => {
      if (name(req) !== "task.log") return false
      expect(req.url).toContain(`run=${OLD_RUN}`)
      json(res, 200, { runId: OLD_RUN, messages: [{ seq: 41, id: "q", role: "agent", messageKind: "question", stageKind: "pm", agentTitle: "Менеджер", content: "?", createdAt: "2026-12-07T10:01:00Z", payload: QUESTIONS }], hasMore: false, nextAfter: 41 })
      return true
    })
    // Рядом открыт гейт: ответ ключом «полный» — только по виденному (п. 3).
    expect((await osina(["task", "answer", TID, "--recommended", "--json"], io())).code).toBe(EXIT.usage)
    const r = await osina(["task", "answer", TID, "--recommended", "--expect", String(both.expect), "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(posts()[0]?.url).toBe(`/api/cli/v1/task.answer?run=${OLD_RUN}&expect=${String(both.expect)}`)
    expect(onlyJson(r.out)).toMatchObject({ data: { questionSeq: 41 } })
  })

  it("язык задачи не определён — связки на языке интерфейса человека (settings.language), как у веба", async () => {
    serve(question, (req, res) => {
      if (name(req) === "task.list") return (json(res, 200, [{ id: TID, title: "x", mode: "session", createdAt: "2026-12-06T14:02:00Z", latestRunId: RUN, latestRunStatus: "running", totalCostUsd: null, language: null }]), true)
      if (name(req) === "settings.language") return (json(res, 200, { language: "en" }), true)
      return false
    })
    expect((await osina(["task", "answer", TID, "--recommended"], io())).code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[0]?.body ?? "").content).toMatch(/^Question: Нужна ли проверка возраста\? — chosen: да/)
  })

  it("язык не прочитался ни у задачи, ни у человека — ответ собирается по-английски, а не по-русски (оценка 4, п. 10)", async () => {
    serve(question, (req, res) => {
      if (name(req) === "task.list") return (json(res, 200, [{ id: TID, title: "x", mode: "session", createdAt: "2026-12-06T14:02:00Z", latestRunId: RUN, latestRunStatus: "running", totalCostUsd: null, language: null }]), true)
      if (name(req) === "settings.language") return (json(res, 500, {}), true)
      return false
    })
    expect((await osina(["task", "answer", TID, "--recommended"], io())).code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[0]?.body ?? "").content).toMatch(/^Question: /)
  })

  it("черновики: одиночный вопрос — два --pick — код 2; множественный копит по порядку карточки", () => {
    const items = [{ question: "A?", options: [{ label: "x" }, { label: "y" }] }, { question: "B?", multi: true, options: [{ label: "p" }, { label: "q" }, { label: "r" }] }]
    expect(() => answerDrafts(items, ["1=1", "1=2"], [], false, TID)).toThrow(/one option/)
    expect(answerDrafts(items, ["2=3", "2=1"], [], false, TID)[1]).toEqual({ chosen: [0, 2], own: "" })
  })
})

describe("task stop", () => {
  it("без терминала без --yes — код 8; с --yes — прогон задачи, закреплённые поля", async () => {
    serve()
    const no = await osina(["task", "stop", TID, "--json"], io())
    expect(no.code).toBe(EXIT.confirm)
    expect(posts()).toHaveLength(0)
    const r = await osina(["task", "stop", TID, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJson(r.out)).toEqual({ ok: true, data: { runId: RUN, stopped: true, aborted: 1, replayed: false } })
    expect(posts()[0]?.url).toBe(`/api/cli/v1/task.stop?run=${RUN}`)
  })

  it("--dry-run — что остановится, ничего не отправлено; прогон не идёт — код 3", async () => {
    serve()
    const d = await osina(["task", "stop", TID, "--dry-run", "--json"], io())
    expect(onlyJson(d.out)).toMatchObject({ data: { dryRun: true, runId: RUN, workingStage: "coder" } })
    expect(posts()).toHaveLength(0)
    serve(working, (req, res) => (name(req) === "task.stop" ? (json(res, 409, { code: "run-not-running" }), true) : false))
    const r = await osina(["task", "stop", TID, "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(onlyJson(r.out)).toMatchObject({ error: { code: "run-not-running" } })
  })
})

describe("разбить, откатить, удалить, язык", () => {
  it("revert --dry-run — серверный предпросмотр, без записи; --yes — PR отката, ответ не закреплён", async () => {
    serve(working, (req, res) => {
      if (name(req) === "task.revert-preview") {
        json(res, 200, { baseBranch: "main", defaultBranch: "main", isIntegration: false, merges: [{ prNumber: 57, sha: "abcdef1234", title: "Форма", method: "squash" }], files: ["a.ts", "db/001.sql"], schemaFiles: ["db/001.sql"], neighbours: [], forecast: { kind: "clean" } })
        return true
      }
      if (name(req) === "task.revert") return (json(res, 201, { prId: "p", number: 58, url: "https://github.com/acme/x/pull/58" }), true)
      return false
    })
    const d = await osina(["task", "revert", TID, "--dry-run"], io())
    expect(d.code).toBe(EXIT.ok)
    expect(d.out).toContain("PR #57")
    expect(d.out).toContain("the database schema will NOT be reverted")
    expect(posts()).toHaveLength(0)
    const noYes = await osina(["task", "revert", TID], io())
    expect(noYes.code).toBe(EXIT.confirm)
    // Отказ называет задачу номером; название пишет человек — в отказ оно не входит (оценка 3, п. 2).
    expect(noYes.err).toContain("Revert task #3f9a1c07")
    expect(noYes.err).not.toContain("Форма заявки")
    const r = await osina(["task", "revert", TID, "--yes", "--json"], io())
    expect(onlyJson(r.out)).toMatchObject({ ok: true, unpinned: true, data: { number: 58 } })
  })

  it("revert: ответ не обещает гейтов — проверки PR отката и решение человека (Д22)", async () => {
    serve(working, (req, res) => (name(req) === "task.revert" ? (json(res, 201, { prId: "p", number: 58, url: "https://github.com/acme/x/pull/58" }), true) : false))
    const r = await osina(["task", "revert", TID, "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("The revert is open: PR #58")
    expect(r.out).not.toContain("usual gates")
    expect(r.out).toContain("There are no gates for a revert")
    expect(r.out).toContain("osina task revert-cancel")
  })

  it("revert --retry — PR отката не открылся: повтор той же строки ({retryPrId}); открытого отката нет — код 3", async () => {
    const RV = "a1000000-0000-4000-8000-0000000000aa"
    const failed = cliAttentionOf(facts({ closedAs: "accepted", run: parked, revertOpen: { prId: RV, number: null, state: "publish-failed", manual: false } }), "work", WEB)
    serve(failed, (req, res) => {
      if (name(req) === "task.attention") return (json(res, 200, failed), true)
      if (name(req) === "task.revert") return (json(res, 201, { prId: RV, number: 59, url: "https://github.com/acme/x/pull/59" }), true)
      return false
    })
    const r = await osina(["task", "revert", TID, "--retry"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[0]?.body ?? "")).toEqual({ retryPrId: RV })
    expect(r.out).toContain("PR #59")
    serve(working, (req, res) => (name(req) === "task.attention" ? (json(res, 200, working), true) : false))
    const none = await osina(["task", "revert", TID, "--retry", "--json"], io())
    expect(none.code).toBe(EXIT.refused)
    expect(onlyJson(none.out)).toMatchObject({ error: { code: "revert-absent" } })
  })

  it("revert-cancel — ручная команда: POST task.revert-cancel по задаче; пробный запуск ничего не шлёт", async () => {
    serve(working, (req, res) => (name(req) === "task.revert-cancel" ? (json(res, 200, { ok: true }), true) : false))
    const d = await osina(["task", "revert-cancel", TID, "--dry-run"], io())
    expect(d.code).toBe(EXIT.ok)
    expect(posts()).toHaveLength(0)
    const r = await osina(["task", "revert-cancel", TID], io())
    expect(r.code).toBe(EXIT.ok)
    expect(posts()[0]).toMatchObject({ method: "POST", url: `/api/cli/v1/task.revert-cancel?task=${TID}` })
    expect(r.out).toContain("The revert is cancelled")
  })

  it("delete ключом «работа» (Д21): отказ до запроса — действие и фактические уровни, без error.details", async () => {
    serve(working)
    await rememberWork()
    const r = await osina(["task", "delete", TID, "--yes"], io())
    expect(r.code).toBe(EXIT.level)
    expect(r.err).toContain("task.delete")
    expect(r.err).toContain("needs a decisions key, this key's level is work")
    expect(r.err).not.toContain("error.details")
    expect(posts()).toHaveLength(0)
  })

  it("delete --dry-run — задача, прогоны, PR; --yes — DELETE", async () => {
    serve(working, (req, res) => (name(req) === "task.delete" ? (json(res, 200, { ok: true }), true) : false))
    const d = await osina(["task", "delete", TID, "--dry-run", "--json"], io())
    expect(onlyJson(d.out)).toMatchObject({ data: { dryRun: true, runs: [{ id: RUN, status: "running" }], pullRequests: [{ number: 57 }] } })
    expect(posts()).toHaveLength(0)
    const r = await osina(["task", "delete", TID, "--yes"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(posts()[0]).toMatchObject({ method: "DELETE", url: `/api/cli/v1/task.delete?task=${TID}` })
  })

  it("split и language — тело и адрес", async () => {
    serve(working, (req, res) => {
      if (name(req) === "task.split") return (json(res, 201, { parts: [{ taskId: "aaaaaaaa-0000-4000-8000-000000000001", title: "Часть 1" }] }), true)
      if (name(req) === "task.language.set") return (json(res, 200, { language: "en" }), true)
      return false
    })
    const s = await osina(["task", "split", TID], io())
    expect(s.out).toContain("#aaaaaaaa")
    const l = await osina(["task", "language", "set", TID, "en"], io())
    expect(l.code).toBe(EXIT.ok)
    expect(JSON.parse(posts()[1]?.body ?? "")).toEqual({ language: "en" })
    expect((await osina(["task", "language", "set", TID, "de"], io())).code).toBe(EXIT.usage)
  })
})

describe("метка повтора в HTTP-клиенте", () => {
  /** Сервер, понимающий метки: заголовок `Idempotency-Supported` на ответах ключу. */
  const supported = (res: ServerResponse, status: number, body: unknown): void => {
    res.writeHead(status, { "content-type": "application/json", "idempotency-supported": "1" })
    res.end(JSON.stringify(body))
  }
  const client = (opts: { retryWrites?: boolean; idempotencyKey?: string } = {}) => new HttpClient(fakeIo(), { server: server.url, timeoutMs: 5_000, ...opts })
  const caught = async (p: Promise<unknown>): Promise<{ code: string; exit: number; next: string; details?: Readonly<Record<string, unknown>> }> => {
    try {
      await p
    } catch (e) {
      return e as { code: string; exit: number; next: string }
    }
    throw new Error("ожидался отказ")
  }

  it("у чтения метки нет; у записи — есть", async () => {
    server.handle((_req, res) => json(res, 200, {}))
    await client().send({ method: "GET", path: "/x", token: TOKEN })
    await client().send({ method: "POST", path: "/x", body: {}, token: TOKEN })
    expect(server.requests[0]?.headers["idempotency-key"]).toBeUndefined()
    expect(server.requests[1]?.headers["idempotency-key"]).toMatch(UUID_RE)
  })

  const writes = (): Recorded[] => server.requests.filter((r) => r.method === "POST")

  it("502 у записи, сервер понимает метки — программа сама повторяет той же меткой (оценка 3, п. 16: флага --retry нет); не вышло — код 10, метка и подсказка", async () => {
    server.handle((req, res) => (req.method === "GET" ? supported(res, 200, WHOAMI_BODY) : json(res, 502, {})))
    const e = await caught(client().send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
    expect(e.exit).toBe(EXIT.unconfirmed)
    const key = writes()[0]?.headers["idempotency-key"]
    expect(e.details?.idempotencyKey).toBe(key)
    expect(e.next).toContain(`--idempotency-key ${String(key)}`)
    expect(writes()).toHaveLength(3)
    expect(new Set(writes().map((w) => w.headers["idempotency-key"])).size).toBe(1)
    // Одиночный запрос (retryWrites: false) — без повторов.
    server.requests.length = 0
    await caught(client({ retryWrites: false }).send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
    expect(writes()).toHaveLength(1)
  })

  it("502 у записи, сервер метки не понимает (нет Idempotency-Supported) — код 10 без совета повторить; --retry не повторяет", async () => {
    server.handle((req, res) => (req.method === "GET" ? json(res, 200, WHOAMI_BODY) : json(res, 502, {})))
    const e = await caught(client({ retryWrites: true }).send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
    expect(e.exit).toBe(EXIT.unconfirmed)
    expect(e.next).not.toContain("--idempotency-key")
    expect(e.details?.idempotencyKey).toBeUndefined()
    expect(writes()).toHaveLength(1)
  })

  it("обрыв, затем успех — повтор той же меткой", async () => {
    let n = 0
    server.handle((req, res) => (req.method === "GET" ? supported(res, 200, WHOAMI_BODY) : n++ === 0 ? json(res, 504, {}) : supported(res, 201, { ok: 1 })))
    const res = await client({ retryWrites: true }).send({ method: "POST", path: "/x", body: { a: 1 }, token: TOKEN })
    expect(res.status).toBe(201)
    expect(writes()).toHaveLength(2)
    expect(writes()[1]?.headers["idempotency-key"]).toBe(writes()[0]?.headers["idempotency-key"])
  })

  it("повтор не трогает 503 от ручки (она могла начать дело), а idempotency-unavailable (до ручки) — повторяет", async () => {
    server.handle((req, res) => (req.method === "GET" ? supported(res, 200, WHOAMI_BODY) : supported(res, 503, { code: "boom", message: "м" })))
    const e = await caught(client({ retryWrites: true }).send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
    expect(e.exit).toBe(EXIT.unavailable)
    expect(writes()).toHaveLength(1)
    let n = 0
    server.requests.length = 0
    server.handle((req, res) =>
      req.method === "GET" ? supported(res, 200, WHOAMI_BODY) : n++ === 0 ? supported(res, 503, { code: "idempotency-unavailable", message: "м" }) : supported(res, 201, {}),
    )
    expect((await client({ retryWrites: true }).send({ method: "POST", path: "/x", body: {}, token: TOKEN })).status).toBe(201)
    expect(writes()).toHaveLength(2)
  })

  it("409 idempotency-outcome-unknown — код 10 (исход неизвестен), не повторяется", async () => {
    server.handle((_req, res) => supported(res, 409, { code: "idempotency-outcome-unknown", message: "м", next: "проверьте" }))
    const e = await caught(client({ retryWrites: true }).send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
    expect(e.exit).toBe(EXIT.unconfirmed)
    expect(e.code).toBe("idempotency-outcome-unknown")
    expect(writes()).toHaveLength(1)
  })

  it("повтор не трогает отказ по существу и «метка для другого запроса» (код 2)", async () => {
    server.handle((_req, res) => json(res, 422, { code: "idempotency-key-reused", message: "м", next: "н" }))
    const e = await caught(client({ retryWrites: true, idempotencyKey: "fixed-key-01" }).send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
    expect(e.exit).toBe(EXIT.usage)
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0]?.headers["idempotency-key"]).toBe("fixed-key-01")
  })

  it("409 «метка ещё выполняется» — без повтора код 5; по умолчанию — повтор той же меткой", async () => {
    let n = 0
    server.handle((_req, res) => (n++ === 0 ? supported(res, 409, { code: "idempotency-in-progress", message: "м", next: "н", retryAfter: 2 }) : supported(res, 200, {})))
    const plain = await caught(client({ retryWrites: false }).send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
    expect(plain.exit).toBe(EXIT.unavailable)
    n = 0
    server.requests.length = 0
    const ok = await client({ retryWrites: true }).send({ method: "POST", path: "/x", body: {}, token: TOKEN })
    expect(ok.status).toBe(200)
    expect(writes()[1]?.headers["idempotency-key"]).toBe(writes()[0]?.headers["idempotency-key"])
  })
})

describe("подсказки без тупиков (оценка 3, п. 9)", () => {
  it("по виду объекта: новая задача — список задач проекта; задача — task list; проект — project list; PR — pr view", () => {
    expect(objectHint("/api/cli/v1/task.create?project=p1", EXIT.unconfirmed)).toBe("Do not repeat blindly: check whether the task appeared: osina task list --project p1")
    expect(objectHint("/api/cli/v1/task.view?task=t1", EXIT.notFound)).toBe("Check the task id: osina task list --project <project>")
    expect(objectHint("/api/cli/v1/project.view?project=p1", EXIT.notFound)).toContain("osina project list")
    expect(objectHint("/api/cli/v1/pr.view?task=t1", EXIT.notFound)).toBe("Check the PR id: osina pr view t1")
    expect(objectHint("/api/cli/v1/contract.approve?contract=c1&task=t1", EXIT.notFound)).toBe("Check the contract id: osina contract view t1")
    expect(objectHint("/x", EXIT.notFound)).toBeNull()
  })
})
