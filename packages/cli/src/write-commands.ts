/**
 * Команды ведения задачи (ALL-73, срез С5; справочник
 * `docs/osina-cli-commands.md` §4–§5): поставить, написать в ленту, ответить
 * на вопросы Менеджера, остановить — со строгим видом ответа; разбить,
 * откатить, удалить, сменить язык — с понятным выводом, ответ не закреплён.
 *
 * Задача — позиционно или `--task`, полный id или первые 8 знаков (как в С3).
 * Прогон программа находит по задаче сама. Каждая запись уходит с меткой
 * повтора (`Idempotency-Key`, `http.ts`): повтор той же меткой сервер не
 * выполнит второй раз.
 *
 * Сообщение в ленту программа ДО отправки разбирает той же функцией, что
 * сервер (`classifySayMessage`): слова конвейера, префикс `/autopilot` или
 * выбранный агент требуют ключа «полный» — при известном уровне ниже программа
 * отказывает кодом 11 сама, при неизвестном предупреждает и решает сервер.
 * Ответ на вопросы Менеджера собирается той же функцией, что в вебе
 * (близнец `pmBuildAnswerText` в `@self/shared`).
 */
import { readFile } from "node:fs/promises"
import {
  classifySayMessage,
  cliCanDecide,
  cliLevelFromStored,
  CLI_RESPONSE_CHECKS,
  cliQuestionsOf,
  cliRowByName,
  pmAnswerComplete,
  pmBuildAnswerText,
  pmRecommendedDrafts,
  type CliAttention,
  type CliAttentionQuestion,
  type CliKeyRoute,
  type CliLevel,
  type PmAnswerDraft,
  type PmAnswerLocale,
  type QuestionItem,
} from "@self/shared"
import { flagBool, flagList, flagString, type Command, type Ctx, type FlagSpec } from "./command.js"
import { isRecord, stableUrl } from "./contract.js"
import { CliError, EXIT, usageError, type ExitCode } from "./errors.js"
import type { HttpResponse } from "./http.js"
import { asAttention, fetchTaskView, foreignBlock, foreignInline, FOREIGN_MARK, readPinned, resolveProjectRef, roleWord, resolveTaskRef } from "./read-commands.js"
import { ONBOARDING_TASK_BODY, onboardingOff, uploadFile } from "./project-commands.js"
import { expectQueryFor, seenExpect } from "./gate-commands.js"
import { confirm } from "./respond.js"
import { checkLevel, LEVEL_LABEL } from "./rules.js"
import { openSession, type Session } from "./session.js"

// ── Общее ───────────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const short = (id: string): string => id.slice(0, 8)
const obj = (v: unknown): Readonly<Record<string, unknown>> => (isRecord(v) ? v : {})
const arr = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown, dflt = ""): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : dflt)

const rowOf = (name: string): CliKeyRoute => {
  const row = cliRowByName(name)
  if (row === undefined) throw new Error(`no table row for ${name}`)
  return row
}

const WORK_LINE = "Key level: work. Human decision: no"

const TASK_FLAG: FlagSpec = { name: "task", type: "string", value: "<task>", help: "Task: an id or its first 8 characters (same as the argument)" }
const PROJECT_FLAG: FlagSpec = { name: "project", type: "string", value: "<project>", help: "Project: an id or the exact name (for a short task id; otherwise OSINA_PROJECT or osina link)" }
const RUN_FLAG: FlagSpec = { name: "run", type: "string", value: "<run>", help: "Task run (otherwise the latest)" }
const FILE_FLAG: FlagSpec = { name: "from-file", type: "string", value: "<file>", help: "Text from a file; - reads stdin" }
const GATE_EXPECT_FLAG: FlagSpec = {
  name: "expect",
  type: "string",
  value: "<state-token>",
  help: "Only when the task is at a gate and the key has the decisions right: the message is then gate comments, a human decision; the state token is the expect field of osina task attention",
}
const NOT_A_SECRET: FlagSpec = { name: "not-a-secret", type: "boolean", help: "“The text is not a password” (after a secret-in-text refusal): a human decision, needs a decisions key" }

/** Ctx, в котором первый позиционный — задача (у `say`/`answer` второй — текст). */
const splitTaskAndText = (ctx: Ctx): { readonly taskCtx: Ctx; readonly text: string | undefined } => {
  const flag = flagString(ctx.values, "task")
  const [first, second] = ctx.positionals
  if (flag !== undefined) {
    if (second !== undefined) throw usageError("The task is given with --task; only the text stays as the argument", ctx.command.words.join(" "))
    return { taskCtx: { ...ctx, positionals: [] }, text: first }
  }
  return { taskCtx: { ...ctx, positionals: first === undefined ? [] : [first] }, text: second }
}

const readText = async (ctx: Ctx, path: string): Promise<string> => {
  if (path === "-") return ctx.io.readStdin()
  try {
    return await readFile(path, "utf8")
  } catch {
    throw new CliError({ code: "file-not-readable", exit: EXIT.usage, message: `Could not read the file ${path}`, next: "Check the file path" })
  }
}

/** Текст: аргументом или `--from-file`, не оба. */
const textOf = async (ctx: Ctx, positional: string | undefined, command: string): Promise<string | undefined> => {
  const file = flagString(ctx.values, "from-file")
  if (file !== undefined && positional !== undefined) throw usageError("Text as an argument and --from-file cannot be combined: choose one", command)
  return file !== undefined ? readText(ctx, file) : positional
}

/** Запись горячего действия: ответ сверяется той же функцией, что у сервера; расхождение — код 10. */
const writePinned = async (sess: Session, action: string, params: ReadonlyMap<string, string>, body: unknown, query: URLSearchParams = new URLSearchParams()): Promise<HttpResponse> => {
  const row = rowOf(action)
  // Уровень ключа известен — отказ до запроса, со своими словами (Д21).
  checkLevel(action, row, body, sess.cached?.level ?? null)
  const res = await sess.client.send({ method: row.method, path: stableUrl(action, params, query), body, token: sess.found.token })
  if (alreadyDone(res)) return res
  const problems = CLI_RESPONSE_CHECKS[action]?.(res.body) ?? []
  if (problems.length > 0) {
    throw new CliError({
      code: "write-unconfirmed",
      exit: EXIT.unconfirmed,
      message: "The action ran, but the server response did not match the pinned shape and was not read",
      next: params.get("task") !== undefined ? `Do not repeat; check the result: osina task attention ${params.get("task") ?? ""}` : params.get("project") !== undefined ? `Do not repeat; check whether it appeared: osina task list --project ${params.get("project") ?? ""}` : "Do not repeat; check the result with a view command",
      details: { action, problems: problems.slice(0, 10) },
    })
  }
  return res
}

/** Запись без закреплённого вида: ответ как есть. */
const writeUnpinned = async (sess: Session, action: string, params: ReadonlyMap<string, string>, body: unknown): Promise<HttpResponse> => {
  const row = rowOf(action)
  // Уровень ключа известен — отказ до запроса: какое действие, какой уровень
  // нужен и какой у ключа (живой проход r12, Д21: `task delete` ключом «работа»).
  checkLevel(action, row, body, sess.cached?.level ?? null)
  return sess.client.send({ method: row.method, path: stableUrl(action, params, new URLSearchParams()), body, token: sess.found.token })
}

/**
 * Повтор метки, чей ответ сервер не хранил: «уже выполнено раньше». Это успех
 * (код 0), но полей ответа нет — посмотреть результат командой просмотра.
 */
const alreadyDone = (res: HttpResponse): boolean => res.replayed === true && isRecord(res.body) && res.body.code === "idempotent-replay"

const printAlreadyDone = (ctx: Ctx, taskId: string | null): ExitCode => {
  const look = taskId === null ? "osina task list" : `osina task view ${taskId}`
  if (ctx.out.json) ctx.out.jsonOk({ replayed: true, alreadyDone: true, taskId, next: look }, false)
  else ctx.out.data(`Already done earlier by a request with the same idempotency key; the server did not keep the response. Look: ${look}`)
  return EXIT.ok
}

const replayNote = (ctx: Ctx, res: HttpResponse): void => {
  if (res.replayed === true) ctx.out.info("Repeat: the server returned the outcome of the first request with this key; nothing ran a second time")
}

/**
 * Сообщение в ленту: тот же разбор, что у сервера и прослойки прав. Явный
 * запуск конвейера (префикс `/autopilot`, `/loop` в начале) — обход Гейта 1,
 * нужно право «решения»: уровень известен и права нет — код 11 `pipeline-needs-decisions` до
 * отправки; неизвестен — предупреждение, решит сервер. Слова конвейера в
 * обычной речи проходят (оценка 3, п. 4): их держит второй замок сервера.
 */
const checkSayText = (ctx: Ctx, content: string, level: CliLevel | null, action: string): void => {
  if (classifySayMessage({ content }) === "plain") return
  const why = "the text starts with /autopilot or /loop: the server would start a pipeline, and the work would go without the Manager and Gate 1, which bypasses a gate (a human decision)"
  if (level !== null && !cliCanDecide(level)) {
    throw new CliError({
      code: "pipeline-needs-decisions",
      exit: EXIT.level,
      message: `The message was not sent: ${why}; a key with the decisions right is needed, this key's level is ${LEVEL_LABEL[level]}`,
      next: "Write it without the /autopilot or /loop prefix, or ask the person to start the pipeline in the browser",
      details: { requiredLevel: "decisions", keyLevel: level, missing: ["decisions"], action },
    })
  }
  if (level === null) ctx.out.warn(`${why}; a key with the decisions right is needed; the server decides`)
}

/**
 * Задача на гейте (С5, правка по ревью; ревью безопасности 08.12, п. 3):
 * сообщение подняло бы прогон, и роль вернула бы работу с замечаниями — а это
 * решение человека, право «решения». Ключу без этого права (в том числе
 * «settings») — код 11 (нехватка уровня) `gate-pending` (сервер ответил бы
 * 403). Ключу с правом «решения» — как у команд
 * решений: только по виденному, `--expect` (без терминала и с `--yes`
 * обязателен, иначе код 2; изменилось — код 3); в терминале — «Точно?» с
 * тем, что сейчас на гейте. Уровень неизвестен — программа его спрашивает.
 * Возвращает адресные параметры (`expect`) для запроса.
 */
const gateQuery = async (ctx: Ctx, sess: Session, a: CliAttention, known: CliLevel | null): Promise<URLSearchParams> => {
  const gate = a.kind === "gate" ? a.gateNo : a.alsoWaiting.some((w) => w.kind === "gate") ? (a.alsoWaiting.find((w) => w.kind === "gate")?.gateNo ?? null) : undefined
  if (gate === undefined) return new URLSearchParams()
  let level = known ?? a.keyLevel
  if (level === null) {
    const scope = obj(obj((await sess.client.send({ method: "GET", path: stableUrl("whoami", new Map(), new URLSearchParams()), token: sess.found.token }).catch(() => null))?.body).key).level
    level = cliLevelFromStored(scope)
  }
  if (level !== null && !cliCanDecide(level)) {
    throw new CliError({
      code: "gate-pending",
      exit: EXIT.level,
      message: `The task is waiting for a human decision at Gate ${gate ?? "?"}: a message would return it with comments, bypassing that decision; a key with the decisions right is needed, this key's level is ${LEVEL_LABEL[level]}`,
      next: `Returning with comments is a human decision: ask the person (${a.webUrl}). A key with the decisions right is needed, this key's level is ${LEVEL_LABEL[level]}`,
      details: { gateNo: gate, requiredLevel: "decisions", keyLevel: level, missing: ["decisions"], webUrl: a.webUrl },
    })
  }
  const { query, what } = expectQueryFor(ctx, {
    action: "task.say",
    by: "task",
    seen: seenExpect(a),
    id: a.taskId,
    what: `The task is at Gate ${gate ?? "?"}: this message is gate comments (a human decision). To return with comments, the return command of that gate is clearer: osina contract return, osina pr return or osina check return (osina task attention ${a.taskId})`,
    now: `What the task needs now: ${a.summary}`,
  })
  await confirm(ctx, what)
  return query
}

interface RunMessageOut {
  readonly runId: string
  readonly message: { readonly id: string; readonly seq: number; readonly createdAt: string }
  readonly queued: boolean
  readonly replayed: boolean
}

const messageOut = (runId: string, res: HttpResponse): RunMessageOut => {
  const b = obj(res.body)
  return {
    runId,
    message: { id: str(b.id), seq: typeof b.seq === "number" ? b.seq : 0, createdAt: str(b.createdAt) },
    queued: b.queued === true,
    replayed: res.replayed === true,
  }
}

/** Прогон задачи: явный `--run` (сверяется с задачей) или последний. */
const runOfTask = async (ctx: Ctx, sess: Session, taskId: string, command: string): Promise<{ readonly runId: string; readonly view: Readonly<Record<string, unknown>> }> => {
  const view = await fetchTaskView(sess, taskId)
  const explicit = flagString(ctx.values, "run")
  if (explicit !== undefined) {
    if (!UUID_RE.test(explicit)) throw usageError(`--run is a run id (UUID), not ${explicit}`, command)
    const runs = arr(await readPinned(sess, "task.runs", new Map([["task", taskId]])))
    if (!runs.some((r) => obj(r).id === explicit)) {
      throw new CliError({ code: "id-mismatch", exit: EXIT.usage, message: `The run ${short(explicit)} does not belong to task #${short(taskId)}`, next: "Without --run the program takes the task's latest run" })
    }
    return { runId: explicit, view }
  }
  if (!isRecord(view.run)) {
    throw new CliError({ code: "no-run", exit: EXIT.notFound, message: `Task #${short(taskId)} has no runs yet`, next: `See the task: osina task view ${taskId}` })
  }
  return { runId: str(view.run.id), view }
}

// ── task create ─────────────────────────────────────────────────────────

const taskCreate: Command = {
  words: ["task", "create"],
  summary: "Create a task: with text the work starts right away; without text it is an empty conversation",
  flags: [
    PROJECT_FLAG,
    { name: "title", type: "string", value: "<title>", help: "Task title" },
    { name: "brief", type: "string", value: "<text>", help: "Task text (long text: --from-file)" },
    FILE_FLAG,
    { name: "session", type: "boolean", help: "An empty work conversation: nothing starts until the first task say" },
    { name: "onboarding", type: "boolean", help: "The onboarding conversation (as the web “Onboarding” button): the system asks about the project and fills in the passport; the server may return the one already going" },
    { name: "agent", type: "string", value: "<agent>", help: "Start the chosen custom agent (one the person set up in Osina; not you, the caller) bypassing the assistant and Gate 1; changes who decides: needs a decisions key" },
    NOT_A_SECRET,
  ],
  maxPositionals: 0,
  action: "task.create",
  hot: true,
  details: () =>
    [
      `${WORK_LINE} (starts work; the result still goes through the gates).`,
      "The assistant reads the task text first; usually it hands it to the Manager, who asks questions and brings the contract to Gate 1. Then: osina task wait <task>.",
      "These raise the level to decisions: --agent (agentId), --not-a-secret (secretConfirmed). For a key without the decisions right the words “autopilot”, “pipeline” in the task text do not start the pipeline (the server's second lock).",
      "Repeating the same command with the same --idempotency-key does not create a second task.",
      "--onboarding starts the onboarding conversation (mode onboarding, title “Project onboarding” unless --title): no task text; when onboarding is turned off on the server, exit code 3 onboarding-disabled.",
      "Request: POST /api/cli/v1/task.create?project=…. Response pinned: task.id, task.title, task.mode, task.createdAt, run.id, run.status, reused.",
    ].join("\n"),
  examples: [
    'osina task create --project super-cats-site --title "Request form" --brief "We need an adoption request form"',
    "osina task create --title \"Catalog\" --from-file brief.md --json",
    'osina task create --session --title "Conversation"',
    "osina task create --project super-cats-site --onboarding",
  ],
  run: async (ctx) => {
    const title = (flagString(ctx.values, "title") ?? "").trim()
    const inline = flagString(ctx.values, "brief")
    const file = flagString(ctx.values, "from-file")
    if (inline !== undefined && file !== undefined) throw usageError("--brief and --from-file cannot be combined: choose one", "task create")
    const brief = (file !== undefined ? await readText(ctx, file) : (inline ?? "")).trim()
    const session = flagBool(ctx.values, "session")
    const onboarding = flagBool(ctx.values, "onboarding")
    if (session && brief !== "") throw usageError("--session creates an empty conversation, without --brief and --from-file", "task create")
    const agent = flagString(ctx.values, "agent")
    if (onboarding && (session || brief !== "" || agent !== undefined)) {
      throw usageError("--onboarding starts the onboarding conversation: without --session, --brief, --from-file and --agent", "task create")
    }
    if (!session && !onboarding && brief === "" && title === "") {
      throw usageError("Set --title and the task text (--brief or --from-file), --session for an empty conversation, or --onboarding", "task create", "invalid-body")
    }
    const body: Record<string, unknown> = onboarding
      ? { ...ONBOARDING_TASK_BODY, ...(title === "" ? {} : { title }) }
      : { title, ...(brief === "" ? {} : { brief }), ...(agent === undefined ? {} : { agentId: agent }) }
    if (flagBool(ctx.values, "not-a-secret")) body.secretConfirmed = true
    const sess = await openSession(ctx)
    const project = await resolveProjectRef(ctx, sess)
    checkLevel("task.create", rowOf("task.create"), body, sess.cached?.level ?? null)
    const res = await writePinned(sess, "task.create", new Map([["project", project]]), body).catch((e: unknown) => {
      throw onboarding && e instanceof CliError && e.code === "onboarding-disabled" ? onboardingOff(project) : e
    })
    if (alreadyDone(res)) return printAlreadyDone(ctx, null)
    replayNote(ctx, res)
    const b = obj(res.body)
    const task = obj(b.task)
    const run = obj(b.run)
    const data = {
      task: { id: str(task.id), title: str(task.title), mode: str(task.mode), createdAt: str(task.createdAt) },
      run: { id: str(run.id), status: str(run.status) },
      reused: b.reused === true,
      replayed: res.replayed === true,
    }
    if (ctx.out.json) {
      ctx.out.jsonOk(data, false, ["task.title"])
      return EXIT.ok
    }
    const id = data.task.id
    // Название пишет человек или ассистент — своей строкой с меткой, слова программы — отдельно (оценка 3, п. 2).
    const titleLine = `Title: ${data.task.title === "" ? "(no title)" : `${FOREIGN_MARK}${foreignInline(data.task.title)}`}`
    if (onboarding)
      ctx.out.data(
        `${data.reused ? "The onboarding conversation is already going" : "The onboarding conversation started"}: #${short(id)}.\n${titleLine}\nThe system asks about the project and fills in the passport; wait for its question:\n  osina task wait ${id}`,
      )
    else if (data.reused) ctx.out.data(`The server returned an existing conversation #${short(id)}.\n${titleLine}\nWrite: osina task say ${id} "<text>"`)
    else if (brief === "") ctx.out.data(`Created an empty conversation #${short(id)}. Nothing started.\n${titleLine}\nWrite: osina task say ${id} "<text>"`)
    else ctx.out.data(`Task #${short(id)} created.\n${titleLine}\nThe Assistant started the work (run ${short(data.run.id)}). Wait until the task needs something:\n  osina task wait ${id}`)
    return EXIT.ok
  },
}

// ── task say ────────────────────────────────────────────────────────────

const taskSay: Command = {
  words: ["task", "say"],
  summary: "Write to the task feed, as a person types in the input box (no pipeline: the Manager, the contract and Gate 1 stay in place)",
  flags: [
    TASK_FLAG,
    PROJECT_FLAG,
    RUN_FLAG,
    FILE_FLAG,
    NOT_A_SECRET,
    { name: "attach", type: "string", multiple: true, value: "<file>", help: "Attach a file to the message (like “Attach” in the browser); may be repeated" },
    { name: "agent", type: "string", value: "<agent>", help: "Address the message to a custom agent (one the person set up in Osina; not you, the caller); changes who leads the task: needs a decisions key" },
    GATE_EXPECT_FLAG,
  ],
  args: '<task> "<text>"',
  maxPositionals: 2,
  action: "task.say",
  hot: true,
  details: () =>
    [
      `${WORK_LINE} (conversation content, not consent to a result).`,
      "The role leading the task reads the message; if the roles are busy, it is queued (queued: true).",
      "At a gate a message does NOT approve the gate: it goes to the role as a reply or comments, which is a human decision. A key without the decisions right (read, work, settings) gets exit code 11 gate-pending; a decisions key only with --expect (the expect field of osina task attention; required without a terminal, otherwise exit code 2), and the key log records it as a “human decision”. To return with comments directly, use the return command of that gate: osina contract return, osina pr return or osina check return.",
      "These need the decisions right: the /autopilot or /loop prefix at the start of the text (exit code 11 pipeline-needs-decisions), --not-a-secret, --agent. The words autopilot, loop, pipeline in ordinary text are fine: for a key without the decisions right the assistant cannot start a pipeline from them anyway (the server's second lock).",
      "With a known level that lacks the needed right the program refuses with exit code 11 before sending; with an unknown level it warns and the server decides.",
      "--attach <file>: the file is first uploaded to the project (as in the browser), then goes with the message; with an attachment the text is optional.",
      "Request: POST /api/cli/v1/task.say?run=…. Response pinned: runId, message.id, message.seq, message.createdAt, queued.",
    ].join("\n"),
  examples: [
    'osina task say 3f9a1c07 "Add a phone field"',
    "osina task say 3f9a1c07 --from-file reply.md --json",
    'osina task say 3f9a1c07 "Here is the mockup" --attach ./mockup.png',
  ],
  run: async (ctx) => {
    const { taskCtx, text: positional } = splitTaskAndText(ctx)
    const content = ((await textOf(ctx, positional, "task say")) ?? "").trim()
    const files = flagList(ctx.values, "attach")
    if (content === "" && files.length === 0) throw usageError("Empty message: osina task say <task> \"<text>\" (or --attach <file>)", "task say", "content-required")
    const sess = await openSession(ctx)
    const level = sess.cached?.level ?? null
    const body: Record<string, unknown> = { content }
    if (flagBool(ctx.values, "not-a-secret")) body.secretConfirmed = true
    const agent = flagString(ctx.values, "agent")
    if (agent !== undefined) body.agentId = agent
    checkLevel("task.say", rowOf("task.say"), body, level)
    checkSayText(ctx, content, level, "task.say")
    const taskId = await resolveTaskRef(taskCtx, sess, "task say")
    const { runId, view } = await runOfTask(ctx, sess, taskId, "task say")
    const gateQ = await gateQuery(ctx, sess, asAttention(view.attention), level)
    if (files.length > 0) {
      const projectId = str(view.projectId)
      const ids: string[] = []
      for (const f of files) ids.push(str((await uploadFile(sess, "project.attachment.add", projectId, f, "task say")).id))
      body.attachmentIds = ids
    }
    const res = await writePinned(sess, "task.say", new Map([["run", runId]]), body, gateQ)
    if (alreadyDone(res)) return printAlreadyDone(ctx, taskId)
    replayNote(ctx, res)
    const data = messageOut(runId, res)
    if (ctx.out.json) {
      ctx.out.jsonOk(data, false)
      return EXIT.ok
    }
    ctx.out.data(
      `Sent to #${short(taskId)} (entry ${data.message.seq}).${data.queued ? " The role is busy; it will read it after its turn." : ""}\nWait for the reply: osina task wait ${taskId}`,
    )
    return EXIT.ok
  },
}

// ── task answer ─────────────────────────────────────────────────────────

/** `N=M` → номера с единицы. */
const pairOf = (spec: string, flag: string): { readonly q: number; readonly rest: string } => {
  const eq = spec.indexOf("=")
  const q = Number(spec.slice(0, eq))
  if (eq <= 0 || !Number.isInteger(q) || q < 1) throw usageError(`--${flag} is set as <question no.>=…: ${spec}`, "task answer")
  return { q, rest: spec.slice(eq + 1) }
}

const outOfRange = (message: string, taskId: string): CliError =>
  new CliError({ code: "pick-out-of-range", exit: EXIT.usage, message, next: `Questions and options: osina task attention ${taskId}` })

/**
 * Черновики ответа из флагов: `--recommended` (как «Принять рекомендации»),
 * затем `--pick` (явный выбор заменяет рекомендованный в этом вопросе), затем
 * `--own`. Номера — с единицы, как программа печатает вопросы.
 */
export const answerDrafts = (items: readonly QuestionItem[], picks: readonly string[], owns: readonly string[], recommended: boolean, taskId: string): PmAnswerDraft[] => {
  let drafts: PmAnswerDraft[] = items.map(() => ({ chosen: [], own: "" }))
  if (recommended) drafts = pmRecommendedDrafts(items, drafts)
  const picked = new Map<number, number[]>()
  for (const spec of picks) {
    const { q, rest } = pairOf(spec, "pick")
    const o = Number(rest)
    const item = items[q - 1]
    if (item === undefined) throw outOfRange(`There is no question ${q} (${items.length} in total)`, taskId)
    const options = item.options ?? []
    if (options.length === 0) throw outOfRange(`Question ${q} has no options; answer in your own words: --own ${q}="…"`, taskId)
    if (!Number.isInteger(o) || o < 1 || o > options.length) throw outOfRange(`Question ${q} has no option ${rest} (${options.length} options)`, taskId)
    const list = picked.get(q - 1) ?? []
    if (!list.includes(o - 1)) list.push(o - 1)
    if (list.length > 1 && item.multi !== true) throw usageError(`Question ${q} takes one option, but several are given`, "task answer", "pick-conflict")
    picked.set(q - 1, list)
  }
  for (const [qi, chosen] of picked) drafts[qi] = { ...drafts[qi]!, chosen: [...chosen].sort((a, b) => a - b) }
  for (const spec of owns) {
    const { q, rest } = pairOf(spec, "own")
    if (items[q - 1] === undefined) throw outOfRange(`There is no question ${q} (${items.length} in total)`, taskId)
    drafts[q - 1] = { ...drafts[q - 1]!, own: rest }
  }
  return drafts
}

/**
 * Язык реплики — как у веба (`roleMessageLocale`): язык задачи, а если он ещё
 * не определён — язык интерфейса человека (`settings.language`); не прочитался
 * — английский (оценка 4, п. 10): программа говорит по-английски, и угадывать
 * русский за человека она не должна.
 */
const taskLocale = async (sess: Session, taskId: string, projectId: string): Promise<PmAnswerLocale> => {
  if (projectId !== "") {
    const tasks = arr(await readPinned(sess, "task.list", new Map([["project", projectId]])))
    const lang = obj(tasks.find((t) => obj(t).id === taskId)).language
    if (lang === "en" || lang === "ru") return lang
  }
  const ui = await sess.client
    .send({ method: "GET", path: stableUrl("settings.language", new Map(), new URLSearchParams()), token: sess.found.token })
    .then((r) => obj(r.body).language)
    .catch(() => null)
  return ui === "ru" ? "ru" : "en"
}

/**
 * Открытая карточка вопросов Менеджера: главная («что задаче нужно» —
 * вопрос) или ждущая рядом (`alsoWaiting`, например при открытом гейте) —
 * тогда вопросы читаются из ленты её прогона.
 */
const openQuestion = async (
  sess: Session,
  a: CliAttention,
): Promise<{ readonly runId: string; readonly seq: number; readonly questions: readonly CliAttentionQuestion[] } | null> => {
  if (a.kind === "question" && a.runId !== null && a.messageSeq !== null) return { runId: a.runId, seq: a.messageSeq, questions: a.questions ?? [] }
  const aside = a.alsoWaiting.find((w) => w.kind === "question")
  if (aside === undefined || typeof aside.runId !== "string") return null
  const page = obj(await readPinned(sess, "task.log", new Map([["run", aside.runId]]), new URLSearchParams({ after: String(aside.messageSeq - 1), limit: "1" })))
  const msg = arr(page.messages).map(obj).find((m) => m.seq === aside.messageSeq && m.messageKind === "question")
  return msg === undefined ? null : { runId: aside.runId, seq: aside.messageSeq, questions: cliQuestionsOf(msg.payload) }
}

const taskAnswer: Command = {
  words: ["task", "answer"],
  summary: "Answer the Manager's questions: pick options, accept the recommendations, add your own",
  flags: [
    TASK_FLAG,
    PROJECT_FLAG,
    { name: "pick", type: "string", multiple: true, value: "<question>=<option>", help: "Pick an option: --pick 2=1 picks the first option in the second question (numbers start at 1)" },
    { name: "own", type: "string", multiple: true, value: "<question>=<text>", help: "Your own answer to a question: --own 3=\"10.0.0.7\"" },
    { name: "recommended", type: "boolean", help: "Accept the recommended options (like the “Accept recommendations” button)" },
    FILE_FLAG,
    NOT_A_SECRET,
    GATE_EXPECT_FLAG,
  ],
  args: '<task> ["<text>"]',
  maxPositionals: 2,
  action: "task.answer",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      `${WORK_LINE} (an answer is conversation content; the person still approves the contract at Gate 1).`,
      "Answers the open card of the Manager's questions. The answer is assembled into one reply by the same function as in the web:",
      "one line per question with the question, the chosen option and your own answer; text given as an argument goes on a separate line before them.",
      "With --pick/--own/--recommended EVERY question needs an answer (otherwise exit code 2 answer-incomplete), unless there is text as an argument.",
      "--recommended answers only the questions that have a recommended option; a question without options takes --own <no.>=\"<your answer>\" in the same call",
      "(osina task answer <task> --recommended --own 2=\"<your answer>\"); --pick replaces the recommended option of its question.",
      "Pipeline words in the assembled answer (and in the labels of the chosen options) need a decisions key, as with task say.",
      "No open questions: exit code 3 no-open-question. Request: POST /api/cli/v1/task.answer?run=<card run>.",
      "Response pinned: the same fields as task say, plus questionSeq, the number of the questions card.",
      "--dry-run sends nothing and prints the assembled answer exactly as the Manager will see it (in --json: content, runId, questionSeq).",
    ].join("\n"),
  examples: ["osina task answer 3f9a1c07 --recommended", 'osina task answer 3f9a1c07 --pick 1=1 --own 2="to the shelter email"', 'osina task answer 3f9a1c07 "No age check is needed" --json'],
  run: async (ctx) => {
    const { taskCtx, text: positional } = splitTaskAndText(ctx)
    const free = ((await textOf(ctx, positional, "task answer")) ?? "").trim()
    const picks = flagList(ctx.values, "pick")
    const owns = flagList(ctx.values, "own")
    const recommended = flagBool(ctx.values, "recommended")
    if (free === "" && picks.length === 0 && owns.length === 0 && !recommended) {
      throw usageError("An answer is needed: --pick, --own, --recommended or text", "task answer", "content-required")
    }
    const sess = await openSession(ctx)
    const level = sess.cached?.level ?? null
    const taskId = await resolveTaskRef(taskCtx, sess, "task answer")
    const view = await fetchTaskView(sess, taskId)
    const a = asAttention(view.attention)
    const card = await openQuestion(sess, a)
    if (card === null) {
      throw new CliError({
        code: "no-open-question",
        exit: EXIT.refused,
        message: `Task #${short(taskId)} has no open Manager questions (now: ${a.summary})`,
        next: `Wait for questions: osina task wait ${taskId}`,
      })
    }
    const items: QuestionItem[] = card.questions.map((q) => ({
      question: q.question,
      ...(q.options.length === 0 ? {} : { options: q.options.map((o) => ({ label: o.label, ...(o.hint === null ? {} : { hint: o.hint }), ...(o.recommended ? { recommended: true } : {}) })) }),
      ...(q.multi ? { multi: true } : {}),
    }))
    const drafts = answerDrafts(items, picks, owns, recommended, taskId)
    const structured = picks.length > 0 || owns.length > 0 || recommended
    if (structured && free === "" && !pmAnswerComplete(items, drafts)) {
      const missing = items.flatMap((_, i) => (drafts[i]!.chosen.length > 0 || drafts[i]!.own.trim() !== "" ? [] : [i + 1]))
      throw new CliError({
        code: "answer-incomplete",
        exit: EXIT.usage,
        message: `No answer to ${missing.length === 1 ? "question" : "questions"} ${missing.join(", ")}`,
        next: `Add --pick <question>=<option> or --own <question>="<your answer>" for each, or answer with text: osina task answer ${taskId} "<your answer>"`,
        details: { missing },
      })
    }
    const block = structured ? pmBuildAnswerText(items, drafts, await taskLocale(sess, taskId, str(view.projectId))) : ""
    const content = [free, block].filter((x) => x !== "").join("\n")
    const body: Record<string, unknown> = { content }
    if (flagBool(ctx.values, "not-a-secret")) body.secretConfirmed = true
    checkLevel("task.answer", rowOf("task.answer"), body, level)
    checkSayText(ctx, content, level, "task.answer")
    // Пробный запуск (Д16): собранный ответ — как его увидит Менеджер; ничего не уходит.
    if (flagBool(ctx.values, "dry-run")) {
      const plan = { dryRun: true, action: "task.answer", taskId, runId: card.runId, questionSeq: card.seq, content }
      if (ctx.out.json) {
        ctx.out.jsonOk(plan, false, ["content"])
        return EXIT.ok
      }
      ctx.out.data(
        [
          "Dry run: nothing was sent.",
          `The Manager's questions (entry ${card.seq}); the answer the Manager will see:`,
          ...foreignBlock(content, " ", " "),
          `The real run: the same command without --dry-run (a work key). Request: POST /api/cli/v1/task.answer?run=${card.runId}`,
        ].join("\n"),
      )
      return EXIT.ok
    }
    const gateQ = await gateQuery(ctx, sess, a, level)
    const res = await writePinned(sess, "task.answer", new Map([["run", card.runId]]), body, gateQ)
    if (alreadyDone(res)) return printAlreadyDone(ctx, taskId)
    replayNote(ctx, res)
    const data = { ...messageOut(card.runId, res), questionSeq: card.seq }
    if (ctx.out.json) {
      ctx.out.jsonOk(data, false)
      return EXIT.ok
    }
    ctx.out.data(
      [
        `The Manager's questions (entry ${card.seq}), answer:`,
        ...foreignBlock(content, " ", " "),
        `Answer sent (entry ${data.message.seq}).${data.queued ? " The role is busy; it will read it after its turn." : ""} Wait: osina task wait ${taskId}`,
      ].join("\n"),
    )
    return EXIT.ok
  },
}

// ── task stop ───────────────────────────────────────────────────────────

const taskStop: Command = {
  words: ["task", "stop"],
  summary: "Stop the task's running run: the roles stop working and spending stops",
  flags: [TASK_FLAG, PROJECT_FLAG, RUN_FLAG],
  args: "<task>",
  maxPositionals: 1,
  action: "task.stop",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      `${WORK_LINE} (stopping approves nothing and can be undone: to continue, osina task say).`,
      "Asks for confirmation (without a terminal, only with --yes, otherwise exit code 8). --dry-run shows which run and whose work will stop.",
      "An Assistant turn that is marked as running but has no work going on (stuck) is closed by stop too; then write the last message again (osina task say).",
      "The run is no longer running: exit code 3 run-not-running.",
      "Request: POST /api/cli/v1/task.stop?run=…. Response pinned: runId, stopped, aborted (how many steps were interrupted on this server copy).",
    ].join("\n"),
  examples: ["osina task stop 3f9a1c07 --yes", "osina task stop 3f9a1c07 --dry-run --json"],
  run: async (ctx) => {
    const sess = await openSession(ctx)
    const taskId = await resolveTaskRef(ctx, sess, "task stop")
    const { runId, view } = await runOfTask(ctx, sess, taskId, "task stop")
    const run = obj(view.run)
    const a = asAttention(view.attention)
    const who = a.workingStage === null ? "" : `, working: ${roleWord(a.workingStage)}`
    if (flagBool(ctx.values, "dry-run")) {
      const plan = { dryRun: true, action: "task.stop", taskId, runId, runStatus: run.id === runId ? str(run.status) : null, workingStage: a.workingStage }
      if (ctx.out.json) ctx.out.jsonOk(plan, false)
      else
        ctx.out.data(
          [
            "Dry run: nothing was stopped.",
            `The run ${short(runId)} of task #${short(taskId)} will stop (${plan.runStatus ?? "state not read"}${who}).`,
            "The roles will stop working and spending will stop; nothing approved will be undone. To continue later: osina task say.",
          ].join("\n"),
        )
      return EXIT.ok
    }
    await confirm(ctx, `Stop task #${short(taskId)} (run ${short(runId)}${who})`)
    const res = await writePinned(sess, "task.stop", new Map([["run", runId]]), {})
    if (alreadyDone(res)) return printAlreadyDone(ctx, taskId)
    replayNote(ctx, res)
    const aborted = obj(res.body).aborted
    const data = { runId, stopped: true, aborted: typeof aborted === "number" ? aborted : 0, replayed: res.replayed === true }
    if (ctx.out.json) ctx.out.jsonOk(data, false)
    else ctx.out.data(`Stopped. To continue: osina task say ${taskId} "<what to do next>"`)
    return EXIT.ok
  },
}

// ── Негорячие: разбить, откатить, удалить, язык ─────────────────────────

const printUnpinnedJson = (ctx: Ctx, body: unknown): ExitCode => {
  ctx.out.jsonOk(body ?? null, true)
  return EXIT.ok
}

const taskSplit: Command = {
  words: ["task", "split"],
  summary: "Split a task into parts: the original closes, and the Manager starts over for each part",
  flags: [TASK_FLAG, PROJECT_FLAG],
  args: "<task>",
  maxPositionals: 1,
  action: "task.split",
  details: () =>
    [
      `${WORK_LINE} (starts work; the result still goes through the gates).`,
      "The Manager proposes the parts in the contract; without a proposal, exit code 3. The response is not pinned (--json has \"unpinned\": true).",
      "Request: POST /api/cli/v1/task.split?task=….",
    ].join("\n"),
  examples: ["osina task split 3f9a1c07"],
  run: async (ctx) => {
    const sess = await openSession(ctx)
    const taskId = await resolveTaskRef(ctx, sess, "task split")
    const res = await writeUnpinned(sess, "task.split", new Map([["task", taskId]]), {})
    replayNote(ctx, res)
    if (ctx.out.json) return printUnpinnedJson(ctx, res.body)
    const parts = arr(obj(res.body).parts).map(obj)
    ctx.out.data([`Task #${short(taskId)} is split into ${parts.length}:`, ...parts.map((p) => `  #${short(str(p.taskId))} ${FOREIGN_MARK}${foreignInline(str(p.title))}`), "Wait for each: osina task wait <part>"].join("\n"))
    return EXIT.ok
  },
}

const taskRevert: Command = {
  words: ["task", "revert"],
  summary: "Revert a task: the system opens a revert PR; merging it is then a person's decision (osina pr merge)",
  flags: [TASK_FLAG, PROJECT_FLAG, { name: "retry", type: "boolean", help: "The revert PR did not open on GitHub: try to open it again" }],
  args: "<task>",
  maxPositionals: 1,
  action: "task.revert",
  supportsDryRun: true,
  details: () =>
    [
      `${WORK_LINE} (the revert only opens a revert PR; merging it is a separate human decision).`,
      "A revert has no gates and no roles: the revert PR is opened, its checks run, then a person decides — merge the revert",
      "(osina pr merge <task> --pr <revert PR>, a decisions key) or cancel it (osina task revert-cancel <task>). Follow with osina task attention.",
      "Asks for confirmation (without a terminal, only with --yes). --dry-run shows what will be reverted: merges, files, the database schema, conflicts with later tasks (a server preview).",
      "--retry: the revert PR did not open on GitHub (osina task attention says so) — open it again.",
      "The response is not pinned (--json has \"unpinned\": true). Request: POST /api/cli/v1/task.revert?task=….",
    ].join("\n"),
  examples: ["osina task revert 3f9a1c07 --dry-run", "osina task revert 3f9a1c07 --yes --json", "osina task revert 3f9a1c07 --retry"],
  run: async (ctx) => {
    const sess = await openSession(ctx)
    const taskId = await resolveTaskRef(ctx, sess, "task revert")
    if (flagBool(ctx.values, "retry")) {
      // Повтор открытия PR отката (веб: «Повторить» на карточке «PR отката не открылся»).
      const att = asAttention(await readPinned(sess, "task.attention", new Map([["task", taskId]])))
      const prId = att?.refs.prId ?? null
      if (att === null || att.kind !== "failure" || prId === null || !att.nextDecide.some((x) => x.command.includes("task revert") && x.command.includes("--retry"))) {
        throw new CliError({ code: "revert-absent", exit: EXIT.refused, message: "There is no revert PR that failed to open", next: `What the task needs now: osina task attention ${taskId}` })
      }
      if (flagBool(ctx.values, "dry-run")) {
        if (ctx.out.json) ctx.out.jsonOk({ dryRun: true, action: "task.revert", taskId, body: { retryPrId: prId } }, false)
        else ctx.out.data(`Dry run: nothing was sent. Task #${short(taskId)}: open the revert PR again.\nRetry: osina task revert ${taskId} --retry`)
        return EXIT.ok
      }
      const res = await writeUnpinned(sess, "task.revert", new Map([["task", taskId]]), { retryPrId: prId })
      replayNote(ctx, res)
      if (ctx.out.json) return printUnpinnedJson(ctx, res.body)
      const b = obj(res.body)
      ctx.out.data(`The revert PR is open: PR #${str(b.number, "?")} ${str(b.url)}\n${REVERT_NEXT(taskId)}`)
      return EXIT.ok
    }
    const preview = async () => obj((await sess.client.send({ method: "GET", path: stableUrl("task.revert-preview", new Map([["task", taskId]]), new URLSearchParams()), token: sess.found.token })).body)
    if (flagBool(ctx.values, "dry-run")) {
      const p = await preview()
      if (ctx.out.json) {
        ctx.out.jsonOk({ dryRun: true, action: "task.revert", taskId, preview: p }, true)
        return EXIT.ok
      }
      const merges = arr(p.merges).map(obj)
      const files = arr(p.files)
      const schema = arr(p.schemaFiles)
      const forecast = obj(p.forecast)
      ctx.out.data(
        [
          `Dry run: nothing was reverted. Task #${short(taskId)}.`,
          `The revert removes the code from the ${str(p.baseBranch, "?")} branch${p.isIntegration === true ? ` (this is the integration branch; the code will not be removed from ${str(p.defaultBranch)})` : ""}:`,
          ...merges.map((m) => `  PR #${str(m.prNumber, "?")} ${str(m.sha).slice(0, 7)} ${FOREIGN_MARK}${foreignInline(str(m.title))}`),
          `Files: ${files.length}${schema.length > 0 ? `; of them database schema: ${schema.length}; the database schema will NOT be reverted` : ""}`,
          forecast.kind === "conflict"
            ? `The revert conflicts with later edits (${arr(forecast.paths).length} files); it will not go through automatically`
            : "The revert will go through cleanly.",
          "After this: a revert PR opens; its checks run; then a person decides to merge the revert or cancel it.",
          `Revert: osina task revert ${taskId} --yes`,
        ].join("\n"),
      )
      return EXIT.ok
    }
    const title = str((await fetchTaskView(sess, taskId)).title)
    await confirm(ctx, `Revert task #${short(taskId)} (a revert PR will open)`, [{ label: "Title", text: title }])
    const res = await writeUnpinned(sess, "task.revert", new Map([["task", taskId]]), {})
    replayNote(ctx, res)
    if (ctx.out.json) return printUnpinnedJson(ctx, res.body)
    const b = obj(res.body)
    ctx.out.data(`The revert is open: PR #${str(b.number, "?")} ${str(b.url)}\n${REVERT_NEXT(taskId)}`)
    return EXIT.ok
  },
}

/** Что дальше у открытого отката: гейтов и ролей нет — проверки PR и решение человека (Д22). */
const REVERT_NEXT = (taskId: string): string =>
  `There are no gates for a revert: its checks run, then a person decides to merge the revert (osina pr merge, a decisions key) or cancel it (osina task revert-cancel). Follow: osina task wait ${taskId}`

const taskRevertCancel: Command = {
  words: ["task", "revert-cancel"],
  summary: "Cancel a started revert: the revert PR closes without merging; the task's code stays as it was",
  flags: [TASK_FLAG, PROJECT_FLAG],
  args: "<task>",
  maxPositionals: 1,
  action: "task.revert-cancel",
  supportsDryRun: true,
  details: () =>
    [
      `${WORK_LINE} (nothing is deleted; the revert can be started again).`,
      "Like “Cancel the revert” on the revert cards: the revert PR (all of them, for a set) closes on GitHub with its branch, and the task's code stays in the main branch.",
      "No open revert: exit code 3 revert-absent; the revert PR is being published or merged right now: exit code 3 revert-busy; GitHub did not answer: exit code 5.",
      "The response is not pinned (--json has \"unpinned\": true). Request: POST /api/cli/v1/task.revert-cancel?task=….",
    ].join("\n"),
  examples: ["osina task revert-cancel 3f9a1c07 --dry-run", "osina task revert-cancel 3f9a1c07"],
  run: async (ctx) => {
    const sess = await openSession(ctx)
    const taskId = await resolveTaskRef(ctx, sess, "task revert-cancel")
    if (flagBool(ctx.values, "dry-run")) {
      checkLevel("task.revert-cancel", rowOf("task.revert-cancel"), {}, sess.cached?.level ?? null)
      if (ctx.out.json) ctx.out.jsonOk({ dryRun: true, action: "task.revert-cancel", taskId }, false)
      else ctx.out.data(`Dry run: nothing was sent. Task #${short(taskId)}: the revert PR closes without merging; the task's code stays as it was.\nCancel: osina task revert-cancel ${taskId}`)
      return EXIT.ok
    }
    const res = await writeUnpinned(sess, "task.revert-cancel", new Map([["task", taskId]]), {})
    replayNote(ctx, res)
    if (ctx.out.json) return printUnpinnedJson(ctx, res.body)
    ctx.out.data(`The revert is cancelled: the revert PR is closed without merging. What the task needs now: osina task attention ${taskId}`)
    return EXIT.ok
  },
}

const taskDelete: Command = {
  words: ["task", "delete"],
  summary: "Delete a task with its runs and feed (stop a running one first)",
  flags: [TASK_FLAG, PROJECT_FLAG],
  args: "<task>",
  maxPositionals: 1,
  action: "task.delete",
  supportsDryRun: true,
  details: () =>
    [
      "Key level: decisions (deleting cannot be undone). Human decision: no (deletes your own data; the pipeline does not wait for it).",
      "Asks for confirmation (without a terminal, only with --yes). --dry-run shows what will be deleted: the task, runs, PRs (from the view data).",
      "A running run: exit code 3 task-active-cancel-first (first osina task stop); a live revert: exit code 3 task-has-live-revert.",
      "The response is not pinned. Request: DELETE /api/cli/v1/task.delete?task=….",
    ].join("\n"),
  examples: ["osina task delete 3f9a1c07 --dry-run", "osina task delete 3f9a1c07 --yes"],
  run: async (ctx) => {
    const sess = await openSession(ctx)
    const taskId = await resolveTaskRef(ctx, sess, "task delete")
    if (flagBool(ctx.values, "dry-run")) {
      const view = await fetchTaskView(sess, taskId)
      const runs = arr(await readPinned(sess, "task.runs", new Map([["task", taskId]]))).map(obj)
      const prs = arr(view.pullRequests).map(obj)
      const plan = {
        dryRun: true,
        action: "task.delete",
        task: { id: taskId, title: str(view.title), state: str(view.state) },
        runs: runs.map((r) => ({ id: str(r.id), status: str(r.status) })),
        pullRequests: prs.map((p) => ({ number: p.number ?? null, url: str(p.url), reviewStatus: str(p.reviewStatus) })),
      }
      if (ctx.out.json) ctx.out.jsonOk(plan, false, ["task.title"])
      else {
        const live = plan.runs.filter((r) => r.status === "queued" || r.status === "running")
        ctx.out.data(
          [
            `Dry run: nothing was deleted.`,
            `Task #${short(taskId)} will be deleted, with its feed and runs (${plan.runs.length}).`,
            `Title: ${FOREIGN_MARK}${foreignInline(plan.task.title)}`,
            plan.pullRequests.length === 0
              ? "The task has no PRs."
              : `The PRs on GitHub stay as they are: ${plan.pullRequests.map((p) => `#${str(p.number, "?")} (${p.reviewStatus})`).join(", ")}`,
            ...(live.length > 0 ? [`The run ${short(live[0]!.id)} is running now; the server will refuse: first osina task stop ${taskId}`] : []),
          ].join("\n"),
        )
      }
      return EXIT.ok
    }
    const title = str((await fetchTaskView(sess, taskId)).title)
    await confirm(ctx, `Delete task #${short(taskId)} with its runs and feed`, [{ label: "Title", text: title }])
    const res = await writeUnpinned(sess, "task.delete", new Map([["task", taskId]]), undefined)
    replayNote(ctx, res)
    if (ctx.out.json) return printUnpinnedJson(ctx, res.body)
    ctx.out.data(`Task #${short(taskId)} deleted.`)
    return EXIT.ok
  },
}

const taskLanguageView: Command = {
  words: ["task", "language", "view"],
  summary: "Task language (ru | en): the roles write to the feed in it",
  flags: [TASK_FLAG, PROJECT_FLAG],
  args: "<task>",
  maxPositionals: 1,
  actions: ["task.view"],
  details: () =>
    [
      "Key level: read. Human decision: no (view only).",
      "The language is not set: the roles write in the brief's language or the person's language. Change: osina task language set <task> <ru|en>.",
      "In --json: taskId, language (ru | en | null).",
    ].join("\n"),
  examples: ["osina task language view 3f9a1c07"],
  run: async (ctx) => {
    const sess = await openSession(ctx)
    const taskId = await resolveTaskRef(ctx, sess, "task language view")
    const view = await fetchTaskView(sess, taskId)
    const language = typeof view.language === "string" && view.language !== "" ? view.language : null
    if (ctx.out.json) ctx.out.jsonOk({ taskId, language }, false)
    else ctx.out.data(language === null ? `The language of task #${short(taskId)} is not set: the roles write in the brief's language.` : `Language of task #${short(taskId)}: ${language}.`)
    return EXIT.ok
  },
}

const taskLanguageSet: Command = {
  words: ["task", "language", "set"],
  summary: "Set the task language (ru | en): the roles write to the feed in it",
  flags: [TASK_FLAG, PROJECT_FLAG],
  args: "<task> <ru|en>",
  maxPositionals: 2,
  action: "task.language.set",
  details: () =>
    [
      "Key level: work. Human decision: no (a task setting; the pipeline does not wait for it).",
      "What is already said in the feed is not translated. View: osina task language view <task>.",
      "The response is not pinned. Request: PATCH /api/cli/v1/task.language.set?task=… with the body {language}.",
    ].join("\n"),
  examples: ["osina task language set 3f9a1c07 en"],
  run: async (ctx) => {
    const { taskCtx, text } = splitTaskAndText(ctx)
    const language = (text ?? "").trim()
    if (language !== "ru" && language !== "en") throw usageError(`The language is ru or en, not ${JSON.stringify(language)}`, "task language set")
    const sess = await openSession(ctx)
    const taskId = await resolveTaskRef(taskCtx, sess, "task language set")
    const res = await writeUnpinned(sess, "task.language.set", new Map([["task", taskId]]), { language })
    replayNote(ctx, res)
    if (ctx.out.json) return printUnpinnedJson(ctx, res.body)
    ctx.out.data(`Language of task #${short(taskId)}: ${language}.`)
    return EXIT.ok
  },
}

/** Команды ведения задачи среза С5. */
export const WRITE_COMMANDS: readonly Command[] = [taskCreate, taskSay, taskAnswer, taskStop, taskSplit, taskRevert, taskRevertCancel, taskDelete, taskLanguageView, taskLanguageSet]
