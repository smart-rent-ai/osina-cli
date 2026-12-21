/**
 * Горячие команды решений: гейты 1–4 и сбои (ALL-73, срез С6; справочник
 * `docs/osina-cli-commands.md` §7–§11).
 *
 * Для читателя-аналитика. Здесь агент делает то, что человек делает кнопками
 * карточек: принимает или возвращает договорённость, PR, итог проверки,
 * принимает задачу, повторяет шаг после сбоя. Почти всё это — «решения
 * человека»: их можно только ключом «полный». Программа:
 *  - сама находит, о чём решение (договорённость, PR, карточку сбоя) по задаче;
 *  - заранее отказывает ключу ниже нужного уровня (код 11) и говорит, к кому
 *    идти — сервер отказал бы так же (403);
 *  - спрашивает «Точно?» (без терминала — только с `--yes`);
 *  - с `--dry-run` ничего не отправляет, а говорит, что случится дальше (план §4.3);
 *  - отвечает строгим видом (`--json`), повтор решения — код 3 `already-decided`,
 *    невлитый PR — код 3 `merge-<исход>`.
 */
import { CLI_ERROR_CODES, CLI_RESPONSE_CHECKS, TRIAGE_STEP_KINDS, cliDecisionExpect, cliExpectByOf, cliExpectChangedCode, cliExpectSourceOf, cliFailureRetryVia, cliRowByName, type CliAttention, type CliLevel, type CliRetryVia, type TriageStepKind } from "@self/shared"
import { readFile } from "node:fs/promises"
import { flagBool, flagList, flagString, type Command, type Ctx, type FlagSpec } from "./command.js"
import { isRecord, stableUrl } from "./contract.js"
import { CliError, EXIT, usageError, type ExitCode } from "./errors.js"
import { asAttention, fetchTaskView, foreignBlock, readPinned, resolveTaskRef } from "./read-commands.js"
import { confirm } from "./respond.js"
import { checkLevel, LEVEL_LABEL } from "./rules.js"
import { openSession, type Session } from "./session.js"

// ── Общее ───────────────────────────────────────────────────────────────

export const short = (id: string): string => id.slice(0, 8)
export const arr = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : [])
export const obj = (v: unknown): Readonly<Record<string, unknown>> => (isRecord(v) ? v : {})
export const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null)
export const num = (v: unknown): number | null => (typeof v === "number" ? v : null)

export const TASK_FLAG: FlagSpec = { name: "task", type: "string", value: "<task>", help: "Task: an id or its first 8 characters (same as the argument)" }
export const PROJECT_FLAG: FlagSpec = { name: "project", type: "string", value: "<project>", help: "Project for a short task id (otherwise OSINA_PROJECT or the folder link)" }
export const FROM_FILE_FLAG: FlagSpec = { name: "from-file", type: "string", value: "<file>", help: "The text from a file instead of the second argument; - reads stdin" }
export const EXPECT_FLAG: FlagSpec = {
  name: "expect",
  type: "string",
  value: "<state-token>",
  help: "The state token of what you read (the expect field of osina task attention; already in the nextDecide hints). Required with --yes and without a terminal",
}
/** `--expect` решений по проекту: отпечаток проекта. */
export const PROJECT_EXPECT_FLAG: FlagSpec = {
  name: "expect",
  type: "string",
  value: "<state-token>",
  help: "The state token of the project you read (the expect field of osina project view or of the section view named in the help: every project view gives the same project token). Required with --yes and without a terminal",
}
/**
 * Откуда брать `--expect` решения по проекту — словами справки. Сервер сверяет
 * один отпечаток проекта (`cliProjectExpectOf`), его отдаёт каждый просмотр из
 * `CLI_PROJECT_EXPECT_VIEWS`; справка команды и флаг называют один источник
 * (живой проход 0.14.6: справка `launch decline` и её флаг расходились).
 */
export const PROJECT_EXPECT_SOURCE = (view: string): string => `the expect field of ${view} or of osina project view: the same project token`
export const NOT_SECRET_FLAG: FlagSpec = { name: "not-a-secret", type: "boolean", help: "“This is not a password” after a secret-in-text refusal (the person decides)" }

/** Что задача и ключ знают до решения: задача, «что нужно», уровень ключа. */
export interface Target {
  /** `null` — пробный запуск без задачи (только `--contract`/`--pr`): ключ не нужен, на сервер не ходим. */
  readonly sess: Session | null
  /** `null` — задача не указана (вызов только с `--contract`/`--pr`, как в С2). */
  readonly taskId: string | null
  readonly attention: CliAttention | null
  /** Последнее решение по каждому гейту (`task view`: "1"…"4" → approved | comments | matched | …). */
  readonly gates: Readonly<Record<string, unknown>>
  /** Закрыта ли задача и как (`task view`: open | accepted | closed | reverted). */
  readonly state: string | null
}

/**
 * Отпечаток задачи, который видел агент: поле `expect` ответа сервера (в нём
 * и версии объектов решения — головной коммит PR и др.); старый сервер — счёт
 * программы по «что задаче нужно».
 */
export const seenExpect = (a: CliAttention): string => a.expect ?? cliDecisionExpect(a)

/** Сессия цели; без неё (пробный запуск без задачи) на сервер не ходим. */
export const sessOf = (t: Target): Session => {
  if (t.sess === null) throw new CliError({ code: "dry-run-no-session", exit: EXIT.unexpected, message: "A dry run without a task does not go to the server", next: "Pass the task" })
  return t.sess
}

/** Задача из аргумента или `--task`; без них, но с явным id (`--contract`, `--pr`) — без задачи. */
export const openTarget = async (ctx: Ctx, command: string, explicitId: string | undefined): Promise<Target> => {
  const hasTask = ctx.positionals[0] !== undefined || flagString(ctx.values, "task") !== undefined
  if (!hasTask && explicitId !== undefined && flagBool(ctx.values, "dry-run")) return { sess: null, taskId: null, attention: null, gates: {}, state: null }
  const sess = await openSession(ctx)
  if (!hasTask && explicitId !== undefined) return { sess, taskId: null, attention: null, gates: {}, state: null }
  const taskId = await resolveTaskRef(ctx, sess, command)
  const view = await fetchTaskView(sess, taskId)
  return { sess, taskId, attention: asAttention(view.attention), gates: obj(view.gates), state: str(view.state) }
}

/**
 * Текст команды (оценка 4, п. 11): второй аргумент или `--from-file <файл>`
 * (`-` — stdin) — что-то одно. Особые имена флагов текста — только у команд
 * с двумя разными текстами (`task create --title … --brief …`).
 */
export const remarksOf = async (ctx: Ctx, command: string): Promise<string | null> => {
  const sources = [ctx.positionals[1], flagString(ctx.values, "from-file")].filter((x) => x !== undefined)
  if (sources.length > 1) throw usageError("Text goes one way only: the second argument or --from-file", command)
  const file = flagString(ctx.values, "from-file")
  let text: string | undefined = ctx.positionals[1]
  if (file !== undefined) {
    if (file === "-") text = await ctx.io.readStdin()
    else {
      try {
        text = await readFile(file, "utf8")
      } catch {
        throw new CliError({ code: "file-not-readable", exit: EXIT.usage, message: `Could not read the file ${file}`, next: "Check the file path" })
      }
    }
  }
  const t = (text ?? "").trim()
  return t === "" ? null : t
}

export const commentRequired = (command: string): CliError =>
  new CliError({ code: "comment-required", exit: EXIT.usage, message: "Comments are required: what is wrong and what to do", next: `osina ${command} <task> "<comments>" (or --from-file <file>; - reads stdin)` })

/**
 * Ранний отказ по уровню: уровень ключа — из прошлого `whoami` или из ответа
 * «что задаче нужно». Неизвестен — решит сервер (403 → код 11).
 */
export const assertLevel = (t: Target, action: string, body: unknown): void => {
  const row = cliRowByName(action)
  if (row === undefined) return
  const current: CliLevel | null = t.sess?.cached?.level ?? t.attention?.keyLevel ?? null
  try {
    checkLevel(action, row, body, current)
  } catch (e) {
    if (!(e instanceof CliError) || t.attention === null) throw e
    throw e.with({
      next: `Ask the person to do it in the browser (${t.attention.webUrl}) or let you sign in with a key of level ${String(e.details?.requiredLevel ?? "decisions")}: osina login --level decisions (the person picks the level and presses “Allow”)`,
      details: { ...e.details, webUrl: t.attention.webUrl },
    })
  }
}

/** Решение: что шлём и что скажем человеку до и после. */
export interface Decision {
  readonly action: string
  readonly params: ReadonlyMap<string, string>
  readonly body: unknown
  /** Что делаем — для «Точно?» и пробного запуска. */
  readonly what: string
  /** Что случится после (план §4.3: «что запустится следующим»). */
  readonly after: readonly string[]
  /** Сведения пробного запуска сверх запроса (готовность PR, что закроется). */
  readonly facts?: Readonly<Record<string, unknown>>
  /** Чужой текст к «Точно?» в терминале (цель договорённости) — строками с меткой, не в `what`. */
  readonly shown?: readonly { readonly label: string; readonly text: string }[]
}

/** Пробный запуск: ничего не отправлено (справочник §1.4, план §4.3). */
const printDryRun = (ctx: Ctx, t: Target, d: Decision): ExitCode => {
  const row = cliRowByName(d.action)
  const level = row?.grant.level ?? "settings+decisions"
  const human = row?.grant.humanDecision === "yes"
  const keyLevel = t.sess?.cached?.level ?? t.attention?.keyLevel ?? null
  const path = stableUrl(d.action, d.params, new URLSearchParams())
  if (ctx.out.json) {
    ctx.out.jsonOk(
      {
        dryRun: true,
        action: d.action,
        method: "POST",
        path,
        body: d.body,
        level,
        humanDecision: human,
        keyLevel,
        what: d.what,
        after: d.after,
        now: t.attention === null ? null : { kind: t.attention.kind, gateNo: t.attention.gateNo, summary: t.attention.summary },
        expect: t.attention === null ? null : seenExpect(t.attention),
        ...(d.facts === undefined ? {} : { facts: d.facts }),
        ...(d.shown === undefined || d.shown.length === 0 ? {} : { shown: d.shown }),
      },
      false,
      // Чужой текст пробного запуска — только в facts и shown (названия находок, имя
      // репозитория, команда на сервере); what/after/now программа пишет своими словами.
      ["facts.openFindings[].title", "facts.pr.repo", "facts.closes[].repoFullName", "shown[].text"],
    )
    return EXIT.ok
  }
  ctx.out.data(
    [
      "Dry run: nothing was sent, nothing was changed.",
      `${d.what}${human ? `: a human decision, needs a ${LEVEL_LABEL[level]} key` : `: ${LEVEL_LABEL[level]} key`} (yours: ${keyLevel === null ? "level unknown" : LEVEL_LABEL[keyLevel]}).`,
      ...(t.attention === null ? [] : [`What the task needs now: ${t.attention.summary}.`]),
      ...d.after.map((l, i) => (i === 0 ? `After this: ${l}` : `  ${l}`)),
      // Чужой текст, по которому решают (команда на сервере, цель договорённости), — с меткой.
      ...(d.shown ?? []).flatMap((x) => foreignBlock(x.text, `${x.label}: `, " ".repeat(x.label.length + 2))),
      `The request would be: POST ${path}`,
      ...(t.attention === null || cliExpectByOf(d.action) !== "task" ? [] : [`Decide on what you read: --expect ${seenExpect(t.attention)}`]),
      ...(human ? ["Without a terminal the real run also needs --yes (only if the person asked for exactly this)."] : []),
    ].join("\n"),
  )
  return EXIT.ok
}

/**
 * Отправить решение и сверить ответ с закреплённым видом. Повтор решения
 * (`already-decided`) дополняется тем, что задаче нужно сейчас.
 */
export const send = async (t: Target, d: Decision, check = d.action, query = new URLSearchParams()): Promise<unknown> => {
  let body: unknown
  try {
    const res = await sessOf(t).client.send({ method: "POST", path: stableUrl(d.action, d.params, query), body: d.body, token: sessOf(t).found.token })
    body = res.body
  } catch (e) {
    if (e instanceof CliError && e.code === "already-decided" && t.taskId !== null) throw await withState(t, e)
    throw e
  }
  const problems = CLI_RESPONSE_CHECKS[check]?.(body) ?? []
  if (problems.length > 0) {
    // Действие уже сделано — ответ не того вида: «сделано, ответ не прочитан».
    throw new CliError({
      code: "write-unconfirmed",
      exit: EXIT.unconfirmed,
      message: "The action ran, but the server response did not match the pinned shape and was not read",
      next: t.taskId === null ? "Check the result with a view command" : `Do not repeat blindly; look: osina task attention ${t.taskId}`,
      details: { action: check, problems: problems.slice(0, 10) },
    })
  }
  return body
}

/** Повтор решения: код 3 и то, что задаче нужно сейчас (`details.state`). */
export const withState = async (t: Target, e: CliError): Promise<CliError> => {
  let state: Readonly<Record<string, unknown>> | null = null
  try {
    const a = asAttention(await readPinned(sessOf(t), "task.attention", new Map([["task", t.taskId ?? ""]])))
    state = { kind: a.kind, gateNo: a.gateNo, summary: a.summary, nextRead: a.nextRead, nextDecide: a.nextDecide }
  } catch {
    state = null
  }
  return new CliError({
    code: "already-decided",
    exit: EXIT.refused,
    message: e.message,
    next: t.taskId === null ? e.next : `What the task needs now: osina task attention ${t.taskId}`,
    details: { ...e.details, state },
    untrusted: [...e.untrusted, "details.state.summary"],
    ...(e.server === undefined ? {} : { server: e.server }),
  })
}

/**
 * РЕШЕНИЕ ТОЛЬКО ПО ВИДЕННОМУ (ревью безопасности С6; оценка дизайна 08.12,
 * находка 3). КАЖДОЕ решение человека несёт `expect` — отпечаток, снятый при
 * чтении. Чем сверяется — поле `expectBy` строки таблицы: отпечаток задачи
 * (`task attention`) или проекта (`project view` и просмотры раздела).
 * С `--yes` и без терминала нужен `--expect`; не совпал с тем, что сейчас, —
 * код 3 `<объект>-changed`, запрос не уходит. В терминале без `--yes` вопрос
 * «Точно?» показывает, что именно сейчас принимается, и отпечаток берётся
 * текущий. Сервер сверяет тот же отпечаток ещё раз (гонка между чтением и
 * решением).
 */
export const expectQueryFor = (
  ctx: Ctx,
  input: {
    readonly action: string
    readonly by: "task" | "project"
    /** Отпечаток того, что программа только что прочитала; `null` — не прочитан. */
    readonly seen: string | null
    /** Задача или проект — для подсказки, где перечитать. */
    readonly id: string | null
    readonly what: string
    /** Что сейчас принимается — строкой к «Точно?» (чужой текст уже с меткой). */
    readonly now: string | null
  },
): { readonly query: URLSearchParams; readonly what: string } => {
  const { action, by, seen, id, what, now } = input
  const query = new URLSearchParams()
  const source = cliExpectSourceOf(by, id ?? undefined)
  const given = flagString(ctx.values, "expect")
  if (given !== undefined) {
    if (seen !== null && given !== seen) {
      throw new CliError({
        code: cliExpectChangedCode(action, by),
        exit: EXIT.changed,
        message: by === "task" ? "The task has changed since you read it; the decision was not made" : "The project has changed since you read it; the decision was not made",
        next: `Read again: ${source}${by === "task" && id !== null ? ` and osina contract view / pr view / check view ${id}` : ""}`,
        details: by === "task" ? { taskId: id } : { projectId: id },
      })
    }
    query.set("expect", given)
    return { query, what }
  }
  const interactive = !flagBool(ctx.values, "yes") && ctx.io.stdinIsTTY && ctx.io.stderrIsTTY
  if (!interactive || seen === null) {
    throw new CliError({
      code: "expect-required",
      exit: EXIT.usage,
      message: "A decision is made only on what you have read: --expect <state-token> is required",
      next: `Read: ${source}; the state token is in the expect field${by === "task" ? " and in the nextDecide hints" : ""}; then repeat with --expect`,
      details: { expectBy: by },
    })
  }
  query.set("expect", seen)
  return { query, what: now === null ? what : `${what}\n${now}` }
}

const expectQuery = (ctx: Ctx, t: Target, d: Decision): { readonly query: URLSearchParams; readonly what: string } => {
  const by = cliExpectByOf(d.action)
  if (by === null) return { query: new URLSearchParams(), what: d.what }
  return expectQueryFor(ctx, {
    action: d.action,
    by,
    seen: by === "task" && t.attention !== null ? seenExpect(t.attention) : null,
    id: by === "task" ? t.taskId : null,
    what: d.what,
    now: t.attention === null ? null : `What the task needs now: ${t.attention.summary}`,
  })
}

/** Общий ход решения: уровень → пробный запуск → отпечаток → «Точно?» → запрос. `null` — пробный запуск (код 0 уже напечатан). */
export const decide = async (ctx: Ctx, t: Target, d: Decision, check?: string): Promise<unknown | null> => {
  assertLevel(t, d.action, d.body)
  if (flagBool(ctx.values, "dry-run")) {
    printDryRun(ctx, t, d)
    return null
  }
  const { query, what } = expectQuery(ctx, t, d)
  const row = cliRowByName(d.action)
  if (row?.grant.humanDecision === "yes") await confirm(ctx, what, d.shown)
  return send(t, d, check, query)
}

export const messageRef = (body: unknown): { readonly id: string; readonly seq: number } | null => {
  const b = obj(body)
  const id = str(b.id)
  const seq = num(b.seq)
  return id === null || seq === null ? null : { id, seq }
}

export const waitHint = (t: Target): string => (t.taskId === null ? "" : `Wait: osina task wait ${t.taskId}`)

export const print = (ctx: Ctx, data: Readonly<Record<string, unknown>>, human: readonly string[]): ExitCode => {
  if (ctx.out.json) ctx.out.jsonOk(data, false)
  else ctx.out.data(human.filter((l) => l !== "").join("\n"))
  return EXIT.ok
}

/**
 * Ручные проверки (сервер подписывает их в ленте «Заявлено агентом…», а не
 * «принято через Osina CLI»): агент заявляет, что человек посмотрел.
 */
const CLAIMED_CHECKS: ReadonlySet<string> = new Set(["project.launch.confirm", "check.approve", "check.decide", "check.return", "task.review.approve", "task.coverage.done", "task.criterion.human-check"])

export const levelLine = (level: CliLevel, human: boolean, action?: string): string =>
  `Key level: ${LEVEL_LABEL[level]}. Human decision: ${
    !human
      ? "no"
      : action !== undefined && CLAIMED_CHECKS.has(action)
        ? "yes; this is a manual check: the task feed will show the line “Claimed by an agent through Osina CLI (key …); you did not confirm this”"
        : "yes; after it the pipeline moves on; the task feed will show the line “Decided through Osina CLI with the key …”"
  }.`

// ── Гейт 1 ──────────────────────────────────────────────────────────────

interface ContractRef {
  readonly id: string
  readonly goal: string | null
  readonly version: number | null
  readonly approved: boolean
  readonly criteria: number
  readonly checkQuestions: string | null
}

/** Договорённость решения: `--contract` или последняя версия задачи. */
const pickContract = async (t: Target, wanted: string | undefined): Promise<ContractRef> => {
  if (t.taskId === null) {
    if (wanted === undefined) throw usageError("No task given", "contract approve", "task-required")
    return { id: wanted, goal: null, version: null, approved: false, criteria: 0, checkQuestions: null }
  }
  const all = arr(obj(await readPinned(sessOf(t), "contract.view", new Map([["task", t.taskId]]))).contracts).map(obj)
  // Без --contract — та договорённость, решения по которой ждёт задача (refs «что
  // нужно»), иначе последняя: подсказка обходится без --contract (оценка 4, п. 10).
  const seen = t.attention?.refs.contractId ?? null
  const k = wanted === undefined ? (all.find((c) => seen !== null && c.id === seen) ?? all[0]) : all.find((c) => c.id === wanted)
  if (k === undefined) {
    if (wanted !== undefined) {
      throw new CliError({ code: "id-mismatch", exit: EXIT.usage, message: `The contract ${short(wanted)} does not belong to task #${short(t.taskId)}`, next: `osina contract view ${t.taskId}` })
    }
    throw new CliError({ code: "no-contract", exit: EXIT.refused, message: `Task #${short(t.taskId)} has no contract yet`, next: `Wait: osina task wait ${t.taskId}` })
  }
  return {
    id: str(k.id) ?? "",
    goal: str(k.goal),
    version: num(k.version),
    approved: k.approved === true,
    criteria: arr(k.criteria).length,
    checkQuestions: str(obj(k.checkQuestions).state),
  }
}

/** Отказ «PR прошлого круга открыт» с командами из «что задаче нужно» сейчас. */
const prevRoundRefusal = async (t: Target, e: CliError): Promise<CliError> => {
  const taskId = t.taskId ?? ""
  let commands: readonly string[] = []
  try {
    commands = asAttention(await readPinned(sessOf(t), "task.attention", new Map([["task", taskId]]))).nextDecide.map((x) => x.command)
  } catch {
    commands = []
  }
  return e.with({
    next:
      commands.length > 0
        ? `Merge or close the previous round PR first (only on the person's instruction): ${commands.join(" or ")}`
        : `Merge or close the previous round PR first: osina task attention ${taskId} shows both commands`,
    details: { ...(e.details ?? {}), taskId, nextDecide: commands },
  })
}

const vOf = (k: ContractRef): string => (k.version === null ? "" : ` v${k.version}`)

const CONTRACT_FLAGS: readonly FlagSpec[] = [TASK_FLAG, PROJECT_FLAG, { name: "contract", type: "string", value: "<id>", help: "This contract version (otherwise the latest)" }, EXPECT_FLAG]

const contractApprove: Command = {
  words: ["contract", "approve"],
  summary: "Approve the contract (Gate 1): then the Developer starts",
  flags: CONTRACT_FLAGS,
  args: "<task>",
  maxPositionals: 1,
  action: "contract.approve",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true),
      "The contract is the task's latest version or --contract <id>. If check questions are open, the Developer waits for the answers (osina contract answer).",
      "Request: POST /api/cli/v1/contract.approve. In --json: contractId, approved, developerRunId, awaiting (test-answers | dev-part | null), deferred.",
      "Already approved: exit code 3 already-decided. A key without the decisions right (read, work, settings): exit code 11 (the program first, then the server). Without --expect with --yes or without a terminal: exit code 2 expect-required; the contract changed: exit code 3 contract-changed.",
    ].join("\n"),
  examples: ["osina contract approve 3f9a1c07 --expect <state-token> --yes", "osina contract approve 3f9a1c07 --dry-run"],
  run: async (ctx) => {
    const wanted = flagString(ctx.values, "contract")
    const t = await openTarget(ctx, "contract approve", wanted)
    const k = await pickContract(t, wanted)
    if (k.approved) {
      throw await withState(t, new CliError({ code: "already-decided", exit: EXIT.refused, message: `The contract${vOf(k)} is already approved (Gate 1)`, next: "", details: { gateNo: 1, reason: "contract-already-approved" } }))
    }
    // Гейт 1 держит PR прошлого круга («что нужно» называет его в refs.prId):
    // сервер всё равно откажет — отказываем до запроса, с командами (Д17).
    if (t.attention?.gateNo === 1 && t.attention.refs.prId !== null && !flagBool(ctx.values, "dry-run")) {
      const info = CLI_ERROR_CODES["previous-round-pr-open"]
      throw await prevRoundRefusal(t, new CliError({ code: "previous-round-pr-open", exit: info?.exit ?? EXIT.refused, message: "The previous round PR is still open; the new contract cannot be approved yet", next: info?.next ?? "" }))
    }
    const body = await decide(ctx, t, {
      action: "contract.approve",
      params: new Map([["contract", k.id]]),
      // Как веб: число смысловых правок человека перед принятием (из программы правок нет).
      body: { semanticEdits: 0 },
      // Цель договорённости пишет Менеджер — в слова программы она не входит; её показывает osina contract view.
      what: `Approve the contract${vOf(k)}${t.taskId === null ? "" : ` of task #${short(t.taskId)}`}${k.criteria > 0 ? ` (criteria: ${k.criteria})` : ""}`,
      shown: k.goal === null ? [] : [{ label: "Goal", text: k.goal }],
      after: [
        k.checkQuestions === "pending" ? "the Developer will wait for answers to the check questions (osina contract answer)" : "the Developer starts work",
        "the approval itself is not withdrawn; the work can still be sent back for changes later: at Gate 2 (osina pr return) or Gate 4 (osina task return)",
      ],
    }).catch(async (e: unknown) => {
      // PR прошлого круга открыт (Д17): подсказка — те же исполнимые команды,
      // что у «что задаче нужно» (влить или закрыть), с номером этой задачи.
      if (!(e instanceof CliError) || e.code !== "previous-round-pr-open" || t.taskId === null) throw e
      throw await prevRoundRefusal(t, e)
    })
    if (body === null) return EXIT.ok
    const b = obj(body)
    const awaiting = str(b.awaiting)
    const deferred = b.deferredUntilRoundEnd === true
    const runId = str(b.developerRunId)
    return print(
      ctx,
      { contractId: str(obj(b.contract).id) ?? k.id, approved: obj(b.contract).approved === true, developerRunId: runId, awaiting, deferred },
      [
        deferred
          ? "Gate 1: the decision is made and deferred until the running round ends."
          : awaiting === "test-answers"
            ? "Gate 1 approved. The Developer is waiting for answers to the check questions: osina contract answer"
            : awaiting !== null
              ? `Gate 1 approved. The Developer is waiting: ${awaiting}.`
              : `Gate 1 approved.${runId === null ? "" : ` The Developer started work (run ${short(runId)}).`}`,
        waitHint(t),
      ],
    )
  },
}

const contractReturn: Command = {
  words: ["contract", "return"],
  summary: "Send the contract back to the Manager for changes, with comments (Gate 1)",
  flags: [...CONTRACT_FLAGS, FROM_FILE_FLAG, NOT_SECRET_FLAG],
  args: '<task> "<comments>"',
  maxPositionals: 2,
  action: "contract.return",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true),
      "The Manager reworks the contract and brings a new version to Gate 1; the Developer does not start.",
      "Request: POST /api/cli/v1/contract.return. In --json: contractId, message (id, seq: the feed entry with the comments).",
    ].join("\n"),
  examples: ['osina contract return 3f9a1c07 "Add a phone number check" --expect <state-token> --yes', "osina contract return 3f9a1c07 --from-file remarks.md --dry-run"],
  run: async (ctx) => {
    const comment = await remarksOf(ctx, "contract return")
    if (comment === null) throw commentRequired("contract return")
    const wanted = flagString(ctx.values, "contract")
    const t = await openTarget(ctx, "contract return", wanted)
    const k = await pickContract(t, wanted)
    if (k.approved) {
      throw await withState(t, new CliError({ code: "already-decided", exit: EXIT.refused, message: `The contract${vOf(k)} is already approved; it cannot be returned`, next: "", details: { gateNo: 1, reason: "contract-already-approved" } }))
    }
    const body = await decide(ctx, t, {
      action: "contract.return",
      params: new Map([["contract", k.id]]),
      body: { comment, ...(flagBool(ctx.values, "not-a-secret") ? { secretConfirmed: true } : {}) },
      what: `Return the contract${vOf(k)} to the Manager with comments (${comment.length} characters)`,
      after: ["the Manager prepares a new contract version; the Developer does not start"],
    })
    if (body === null) return EXIT.ok
    const m = messageRef(body)
    return print(ctx, { contractId: k.id, message: m }, [`Comments sent to the Manager${m === null ? "" : ` (entry ${m.seq})`}. They will prepare a new version.`, waitHint(t)])
  },
}

// ── Гейт 2 ──────────────────────────────────────────────────────────────

interface PrRef {
  readonly id: string
  readonly number: number | null
  readonly repo: string | null
  readonly ciStatus: string | null
  readonly reviewStatus: string | null
  readonly gate2Approved: boolean
  readonly mergeState: string | null
  readonly threads: number
  /** Сведения прочитаны из `pr view` (иначе — только id из `--pr`). */
  readonly known: boolean
  /** Вид PR: `code`, `revert` (PR отката — без Гейта 2), `tests`…; `null` — не прочитан. */
  readonly kind: string | null
}

const prRefOf = (p: Readonly<Record<string, unknown>>): PrRef => ({
  id: str(p.id) ?? "",
  number: num(p.number),
  repo: str(p.repoFullName),
  ciStatus: str(p.ciStatus),
  reviewStatus: str(p.reviewStatus),
  gate2Approved: p.gate2Approved === true,
  mergeState: str(p.mergeState),
  threads: arr(p.unresolvedThreads).length,
  known: true,
  kind: str(p.kind) ?? "code",
})

/**
 * PR решения: `--pr` или единственный подходящий PR кода задачи. Для Гейта 2 —
 * ещё не одобренный; для вливания — любой открытый PR кода, в том числе ещё не
 * принятый на Гейте 2 (тогда `pr merge` предупреждает, что вливание идёт в
 * обход проверки PR человеком, и без терминала требует `--before-gate2`).
 * Несколько — код 2.
 */
const pickPr = async (t: Target, wanted: string | undefined, purpose: "gate2" | "merge"): Promise<PrRef> => {
  if (t.taskId === null) {
    if (wanted === undefined) throw usageError("No task given", "pr", "task-required")
    return { id: wanted, number: null, repo: null, ciStatus: null, reviewStatus: null, gate2Approved: false, mergeState: null, threads: 0, known: false, kind: null }
  }
  const all = arr(obj(await readPinned(sessOf(t), "pr.view", new Map([["task", t.taskId]]))).pullRequests).map(obj)
  if (wanted !== undefined) {
    const p = all.find((x) => x.id === wanted)
    if (p === undefined) throw new CliError({ code: "id-mismatch", exit: EXIT.usage, message: `The PR ${short(wanted)} does not belong to task #${short(t.taskId)}`, next: `osina pr view ${t.taskId}` })
    return prRefOf(p)
  }
  // Без --pr — PR, решения по которому ждёт задача (refs «что нужно»): подсказка
  // обходится без --pr (оценка 4, п. 10); его нет среди открытых — общий выбор.
  const seen = t.attention?.refs.prId ?? null
  const awaited = seen === null ? undefined : all.find((p) => p.id === seen && p.reviewStatus !== "merged" && p.reviewStatus !== "closed")
  if (awaited !== undefined) return prRefOf(awaited)
  const code = all.filter((p) => (str(p.kind) ?? "code") === "code" && p.reviewStatus !== "merged" && p.reviewStatus !== "closed")
  const candidates = purpose === "gate2" ? code.filter((p) => p.gate2Approved !== true) : code
  const pool = candidates.length > 0 ? candidates : code
  if (pool.length === 1) return prRefOf(pool[0]!)
  if (pool.length === 0) {
    throw new CliError({ code: "no-pr", exit: EXIT.refused, message: `Task #${short(t.taskId)} has no open PR`, next: `osina pr view ${t.taskId}` })
  }
  throw new CliError({
    code: "ambiguous-pr",
    exit: EXIT.usage,
    message: `Task #${short(t.taskId)} has several PRs waiting for a decision`,
    next: `Pass --pr: ${pool.map((p) => `${str(p.id) ?? "?"} (#${num(p.number) ?? "?"})`).join(", ")}`,
    details: { candidates: pool.map((p) => ({ id: p.id, number: p.number, repoFullName: p.repoFullName })) },
    untrusted: ["details.candidates[].repoFullName"],
  })
}

/** Имя PR словами программы: номер, без названия репозитория (его пишет человек — оно в facts пробного запуска). */
const prName = (p: PrRef): string => `PR ${p.number === null ? short(p.id) : `#${p.number}`}`
const readiness = (p: PrRef): string =>
  `CI: ${p.ciStatus ?? "—"}; open comments: ${p.threads}; merge state: ${p.mergeState ?? "—"}; Gate 2: ${p.gate2Approved ? "approved" : "not approved"}`

const PR_FLAGS: readonly FlagSpec[] = [TASK_FLAG, PROJECT_FLAG, { name: "pr", type: "string", value: "<id>", help: "This PR (otherwise the task's only PR waiting for a decision)" }, EXPECT_FLAG]

const prApprove: Command = {
  words: ["pr", "approve"],
  summary: "Approve a PR (Gate 2): then the QA check, then Gate 3",
  flags: [...PR_FLAGS, FROM_FILE_FLAG],
  args: '<task> ["<note>"]',
  maxPositionals: 2,
  action: "pr.approve",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true),
      "For a task with a PR set, approving one PR is not Gate 2 yet: it passes once all are approved (setWaiting: true).",
      "Request: POST /api/cli/v1/pr.approve. In --json: prId, message (id, seq), setWaiting. Already approved: exit code 3 already-decided.",
    ].join("\n"),
  examples: ["osina pr approve 3f9a1c07 --expect <state-token> --yes", "osina pr approve 3f9a1c07 --dry-run --json"],
  run: async (ctx) => {
    const wanted = flagString(ctx.values, "pr")
    const t = await openTarget(ctx, "pr approve", wanted)
    const p = await pickPr(t, wanted, "gate2")
    if (p.gate2Approved) {
      throw await withState(t, new CliError({ code: "already-decided", exit: EXIT.refused, message: `${prName(p)} is already approved at Gate 2`, next: "", details: { gateNo: 2, reason: "gate2-already-approved" } }))
    }
    const note = (await remarksOf(ctx, "pr approve")) ?? undefined
    const body = await decide(ctx, t, {
      action: "pr.approve",
      params: new Map([["pr", p.id]]),
      body: { outcome: "approved", ...(note === undefined ? {} : { note }) },
      what: `Approve ${prName(p)} at Gate 2`,
      after: ["the QA check (if the project has one), then Gate 3", "the PR merges according to the project “when to merge” setting (at Gate 2, at Gate 4 or manually)"],
      facts: { pr: p, readiness: readiness(p) },
    })
    if (body === null) return EXIT.ok
    const setWaiting = obj(obj(body).payload).noteKey === "gate2LaneApproved"
    return print(ctx, { prId: p.id, message: messageRef(body), setWaiting }, [
      setWaiting ? `${prName(p)} approved; Gate 2 is waiting for the other task PRs to be approved.` : "Gate 2 approved. Next: the QA check.",
      waitHint(t),
    ])
  },
}

const FIX_CHECKS_TEXT = "Fix the failing CI checks of this PR: find out why they are red and fix the code so that they pass."

const prReturn: Command = {
  words: ["pr", "return"],
  summary: "Send a PR back to the Developer for changes, with comments (Gate 2): a new round",
  flags: [
    ...PR_FLAGS,
    FROM_FILE_FLAG,
    NOT_SECRET_FLAG,
    { name: "fix-checks", type: "boolean", help: "A ready-made “fix the checks” text instead of your own comments" },
    { name: "closed-task-fix", type: "boolean", help: "An accepted but unmerged task: ask to fix the checks so the PR can be merged" },
  ],
  args: '<task> "<comments>"',
  maxPositionals: 2,
  action: "pr.return",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true),
      "Red CI: the server itself adds an instruction to fix the failing checks to the comments.",
      "Request: POST /api/cli/v1/pr.return. In --json: prId, message (id, seq).",
    ].join("\n"),
  examples: ['osina pr return 3f9a1c07 "Validate the phone with a mask" --expect <state-token> --yes', "osina pr return 3f9a1c07 --fix-checks --expect <state-token> --yes"],
  run: async (ctx) => {
    const own = await remarksOf(ctx, "pr return")
    const fixChecks = flagBool(ctx.values, "fix-checks")
    if (own !== null && fixChecks) throw usageError("--fix-checks supplies a ready-made text; your own comments are not needed", "pr return")
    const comment = own ?? (fixChecks ? FIX_CHECKS_TEXT : null)
    if (comment === null) throw commentRequired("pr return")
    const wanted = flagString(ctx.values, "pr")
    const t = await openTarget(ctx, "pr return", wanted)
    const p = await pickPr(t, wanted, "gate2")
    const closedTaskFix = flagBool(ctx.values, "closed-task-fix")
    const body = await decide(ctx, t, {
      action: "pr.return",
      params: new Map([["pr", p.id]]),
      body: { outcome: "comments", comment, ...(closedTaskFix ? { closedTaskFix: true } : {}), ...(flagBool(ctx.values, "not-a-secret") ? { secretConfirmed: true } : {}) },
      what: `Return ${prName(p)} to the Developer with comments (${comment.length} characters)`,
      after: ["the Developer does a new round and updates the PR", ...(p.ciStatus === "failed" ? ["red CI: an instruction to fix the checks will be added to the comments"] : [])],
      facts: { pr: p, readiness: readiness(p) },
    })
    if (body === null) return EXIT.ok
    const m = messageRef(body)
    return print(ctx, { prId: p.id, message: m }, [`Comments sent to the Developer${m === null ? "" : ` (entry ${m.seq})`}. A new round has started.`, waitHint(t)])
  },
}

/**
 * Исход вливания → код завершения (О-8, решение С6). Код 0 — только «влито»:
 * у сервера нет исхода «поставлено в очередь автослияния», а «подождите»,
 * «занято», «влита часть набора» — ещё не влито, и скрипт агента не должен
 * решить иначе. Монитор PR в этих случаях повторит сам — `details.retriesAutomatically`.
 */
const MERGED_OUTCOMES: ReadonlySet<string> = new Set(["merged", "set_merged_all"])
const AUTO_RETRY_OUTCOMES: ReadonlySet<string> = new Set(["waiting", "deferred", "set_partial", "set_deferred", "behind"])

const MERGE_WORD: Readonly<Record<string, string>> = {
  waiting: "GitHub is still computing the checks or mergeability",
  blocked: "merging is blocked",
  conflict: "the PR conflicts with the main branch",
  behind: "the PR branch is behind the main branch",
  deferred: "busy with other work",
  not_applicable: "nothing to merge or nowhere to merge",
  duplicate: "a merge is already running",
  set_partial: "only part of the PR set is merged",
  set_not_started: "the PR set has not started merging",
  set_deferred: "the PR set is waiting: busy with other work",
  set_nothing: "nothing to merge in the set",
}

const prMerge: Command = {
  words: ["pr", "merge"],
  summary: "Merge the task PR now (like “Merge now”); an unmerged outcome gives exit code 3 merge-<outcome>",
  flags: [...PR_FLAGS, { name: "before-gate2", type: "boolean", help: "Merge a PR not yet approved at Gate 2 (bypassing the person's PR review); required without a terminal" }],
  args: "<task>",
  maxPositionals: 1,
  action: "pr.merge",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true),
      "Exit code 0 only means “merged” (merged; for a set, set-merged-all). Other outcomes give exit code 3 and error.code merge-<outcome>",
      "(merge-waiting, merge-blocked, merge-conflict, merge-behind, merge-deferred, merge-set-partial…), the reason is in error.details.reason;",
      "retriesAutomatically: true means the PR monitor will try on its own; you run osina task wait.",
      "--dry-run shows readiness: CI, open comments, merge state, Gate 2. Request: POST /api/cli/v1/pr.merge.",
    ].join("\n"),
  examples: ["osina pr merge 3f9a1c07 --expect <state-token> --yes", "osina pr merge 3f9a1c07 --dry-run"],
  run: async (ctx) => {
    const wanted = flagString(ctx.values, "pr")
    const t = await openTarget(ctx, "pr merge", wanted)
    const p = await pickPr(t, wanted, "merge")
    // PR ещё не принят на Гейте 2: вливание — в обход проверки PR человеком
    // (ревью безопасности С6, п. 5). Вопрос «Точно?» и пробный запуск говорят
    // это прямо; без терминала (или с --yes) нужен отдельный --before-gate2.
    // PR отката Гейта 2 не имеет (Д22б): «Влить откат» — само решение человека.
    const revert = p.kind === "revert"
    const bypass = p.known && !revert && !p.gate2Approved
    const BYPASS = "Gate 2 is not approved yet; the merge bypasses the person's PR review"
    if (bypass && !flagBool(ctx.values, "dry-run") && !flagBool(ctx.values, "before-gate2") && (flagBool(ctx.values, "yes") || !ctx.io.stdinIsTTY || !ctx.io.stderrIsTTY)) {
      // Сначала — что не так (PR не прошёл Гейт 2), а не решение человека
      // «следующим шагом» (оценка 4, п. 1); нужно согласие — код 8 (п. 10).
      throw new CliError({
        code: "before-gate2-required",
        exit: EXIT.confirm,
        message: `${prName(p)} has not passed Gate 2 (the person's PR review): merging it now bypasses that review, so it needs the separate --before-gate2 flag`,
        next:
          t.taskId === null
            ? "Merge before Gate 2 only if the person decided so: repeat with --before-gate2. Otherwise wait for the person's Gate 2 decision"
            : `Merge before Gate 2 only if the person decided so: repeat with --before-gate2. Otherwise wait for the person's Gate 2 decision: osina task wait ${t.taskId}${t.attention?.expect === undefined ? "" : ` --since ${t.attention.expect}`}`,
      })
    }
    const body = await decide(ctx, t, {
      action: "pr.merge",
      params: new Map([["pr", p.id]]),
      // Согласие на вливание до Гейта 2 — явным признаком в запросе: сервер
      // без него отказывает ключу (409 gate2-not-approved, оценка 4, п. 3).
      // Сюда доходит только с --before-gate2 или после «Точно?» в терминале,
      // где вопрос прямо говорит про обход проверки PR человеком.
      body: bypass || flagBool(ctx.values, "before-gate2") ? { beforeGate2: true } : {},
      what: revert ? `Merge the revert ${prName(p)}: removes the task's changes from the main branch` : `Merge ${prName(p)}${bypass ? `. ${BYPASS}` : ""}`,
      after: revert
        ? [
            "the task's code is removed from the main branch; the task becomes “reverted”",
            "then a person decides: return the task to the Manager (osina task return) or close it (osina task revert-close)",
            `CI: ${p.ciStatus ?? "—"}; merge state: ${p.mergeState ?? "—"}`,
          ]
        : [
            ...(bypass ? [BYPASS, "the real run also needs --before-gate2 (only if the person decided to merge before Gate 2)"] : []),
            `readiness: ${readiness(p)}`,
            "if it cannot be merged, nothing is merged; the PR monitor will try again on its own",
          ],
      facts: { pr: p, readiness: readiness(p) },
    })
    if (body === null) return EXIT.ok
    const b = obj(body)
    const outcome = str(b.outcome) ?? "unknown"
    const reason = str(b.reason)
    const merged = num(b.merged)
    const total = num(b.total)
    if (!MERGED_OUTCOMES.has(outcome)) {
      // Код — из перечня таблицы (оценка 3, п. 12): незнакомый исход — merge-other.
      const code = CLI_ERROR_CODES[`merge-${outcome.replace(/_/g, "-")}`] === undefined ? "merge-other" : `merge-${outcome.replace(/_/g, "-")}`
      throw new CliError({
        code,
        exit: CLI_ERROR_CODES[code]?.exit ?? EXIT.refused,
        message: `Not merged: ${MERGE_WORD[outcome] ?? outcome}${reason === null ? "" : ` (${reason})`}`,
        next:
          outcome === "blocked" && reason === "ci-failed" && t.taskId !== null
            ? `Ask for a fix (only on the person's instruction): osina pr return ${t.taskId} --fix-checks --expect <state-token from osina task attention>`
            : t.taskId === null
              ? "See the PR: osina pr view <task>"
              : AUTO_RETRY_OUTCOMES.has(outcome)
                ? `The PR monitor will try on its own; wait: osina task wait ${t.taskId}`
                : `See the PR: osina pr view ${t.taskId}`,
        details: { prId: p.id, outcome: outcome.replace(/_/g, "-"), reason: reason?.replace(/_/g, "-") ?? null, merged, total, retriesAutomatically: AUTO_RETRY_OUTCOMES.has(outcome) },
      })
    }
    // Исходы и причины в --json — одним стилем, через дефис (`set-merged-all`).
    return print(ctx, { prId: p.id, outcome: outcome.replace(/_/g, "-"), reason: reason?.replace(/_/g, "-") ?? null, merged, total }, [
      outcome === "set_merged_all" ? `The whole PR set is merged (${merged ?? "?"} of ${total ?? "?"}).` : `Merged: ${revert ? "the revert " : ""}${prName(p)}.`,
      ...(revert && t.taskId !== null ? [`Then a person decides: return the task to the Manager or close it. See: osina task attention ${t.taskId}`] : []),
    ])
  },
}

// ── Гейт 3 ──────────────────────────────────────────────────────────────

const checkAnswer: Command = {
  words: ["contract", "answer"],
  summary: "Answer the Manager's check questions about the contract (before development, finishing Gate 1) or skip them",
  flags: [
    TASK_FLAG,
    PROJECT_FLAG,
    { name: "contract", type: "string", value: "<id>", help: "The contract with the questions (otherwise the latest)" },
    { name: "answer", type: "string", multiple: true, value: '<no.>="<text>"', help: "Answer to question no.: --answer 1=\"<text>\" (may be repeated)" },
    { name: "skip", type: "boolean", help: "“Skip: check as is”" },
    EXPECT_FLAG,
    NOT_SECRET_FLAG,
  ],
  args: "<task>",
  maxPositionals: 1,
  action: "contract.answer",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true),
      "The answer decides how the work will be checked; after it the Developer starts. Question numbers are as in osina task attention.",
      "Why this is a human decision and task answer is not: the Manager's question (task answer, work key) only shapes the contract the person still approves at Gate 1;",
      "the check questions come after Gate 1 and decide how the person's own acceptance will be checked, so only the person answers them.",
      "Request: POST /api/cli/v1/contract.answer. In --json: developerRunId. Already answered: exit code 3 already-decided.",
    ].join("\n"),
  examples: ['osina contract answer 3f9a1c07 --answer 1="Test phone +1 555 000 0000" --expect <state-token> --yes', "osina contract answer 3f9a1c07 --skip --expect <state-token> --yes"],
  run: async (ctx) => {
    const raw = flagList(ctx.values, "answer")
    const skip = flagBool(ctx.values, "skip")
    if (skip && raw.length > 0) throw usageError("--skip and --answer cannot be combined", "contract answer")
    if (!skip && raw.length === 0) throw usageError("Answers (--answer 1=\"<text>\") or --skip are required", "contract answer", "check-answers-empty")
    const answers = raw.map((a) => {
      const eq = a.indexOf("=")
      const n = Number(a.slice(0, eq))
      const text = a.slice(eq + 1).trim()
      if (eq <= 0 || !Number.isInteger(n) || n < 1 || text === "") throw usageError(`--answer is number=text, not ${a}`, "contract answer")
      return { index: n - 1, answer: text }
    })
    const wanted = flagString(ctx.values, "contract")
    const t = await openTarget(ctx, "contract answer", undefined)
    const k = await pickContract(t, wanted ?? t.attention?.refs.contractId ?? undefined)
    const body = await decide(ctx, t, {
      action: "contract.answer",
      params: new Map([["task", t.taskId ?? ""]]),
      body: { contractId: k.id, ...(skip ? { skip: true } : { answers }), ...(flagBool(ctx.values, "not-a-secret") ? { secretConfirmed: true } : {}) },
      what: skip ? "Skip the check questions: check as is" : `Answer the check questions (${answers.length})`,
      after: ["the answers go into the task check instruction", "the Developer starts work"],
    })
    if (body === null) return EXIT.ok
    const runId = str(obj(body).developerRunId)
    return print(ctx, { developerRunId: runId }, [
      `${skip ? "The check questions are skipped" : "The contract answers are recorded"}.${runId === null ? "" : ` The Developer started work (run ${short(runId)}).`}`,
      waitHint(t),
    ])
  },
}

/**
 * Гейт уже решён, а сейчас его не ждут: последнее решение «принято» и задача
 * не стоит на этом гейте. Сервер на такой повтор отвечает по-разному («карточка
 * устарела», «уже принят»), агенту — один ответ: код 3 `already-decided`.
 */
export const alreadyDecided = async (t: Target, gateNo: 3 | 4, decided: boolean, what: string): Promise<void> => {
  const waiting = t.attention?.kind === "gate" && t.attention.gateNo === gateNo
  if (waiting || !decided) return
  throw await withState(t, new CliError({ code: "already-decided", exit: EXIT.refused, message: what, next: "", details: { gateNo, reason: `gate${gateNo}-already-decided` } }))
}

const DECISIONS: ReadonlySet<string> = new Set(["accept", "fix", "recheck"])

/** Ответ Гейта 3: запись ленты или `{ run }` (перепроверка). */
const gate3Out = (body: unknown): { message: { id: string; seq: number } | null; runId: string | null } => {
  const run = obj(obj(body).run)
  return isRecord(obj(body).run) ? { message: null, runId: str(run.id) } : { message: messageRef(body), runId: null }
}

/** Открытые находки QA — для «Точно?» и пробного запуска решений Гейта 3. */
const openFindings = async (t: Target): Promise<readonly Readonly<Record<string, unknown>>[]> =>
  arr(obj(await readPinned(sessOf(t), "check.view", new Map([["task", t.taskId ?? ""]]))).findings)
    .map(obj)
    .filter((f) => f.resolved !== true)

const CLAIMED_NOTE = "the feed will keep a mark: the check was claimed by an agent through Osina CLI, key …"

const checkAccept: Command = {
  words: ["check", "approve"],
  summary: "Approve the QA check result (Gate 3)",
  flags: [TASK_FLAG, PROJECT_FLAG, FROM_FILE_FLAG, EXPECT_FLAG],
  args: '<task> ["<note>"]',
  maxPositionals: 2,
  action: "check.approve",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true, "check.approve"),
      "To decide per criterion (approve some, send others for rework): osina check decide; to return with general comments: osina check return.",
      "In --json: message (id, seq). Already approved: exit code 3 already-decided.",
    ].join("\n"),
  examples: ["osina check approve 3f9a1c07 --expect <state-token>"],
  run: async (ctx) => {
    const note = (await remarksOf(ctx, "check approve")) ?? undefined
    const t = await openTarget(ctx, "check approve", undefined)
    await alreadyDecided(t, 3, t.gates["3"] === "approved", "The check result is already approved at Gate 3")
    const open = await openFindings(t)
    const body = await decide(ctx, t, {
      action: "check.approve",
      params: new Map([["task", t.taskId ?? ""]]),
      body: { outcome: "approved", ...(note === undefined ? {} : { note }) },
      what: "Approve the QA check result at Gate 3",
      after: ["autotests (if the project has them on), then Gate 4", `open QA findings now: ${open.length}`, CLAIMED_NOTE],
      facts: { openFindings: open.map((f) => ({ id: f.id, title: f.title })) },
    })
    if (body === null) return EXIT.ok
    const out = gate3Out(body)
    return print(ctx, out, ["Gate 3: the result is approved. Next: autotests, then Gate 4.", waitHint(t)])
  },
}

const checkDecide: Command = {
  words: ["check", "decide"],
  summary: "Decide per criterion at Gate 3: approve, send for rework, or recheck",
  flags: [
    TASK_FLAG,
    PROJECT_FLAG,
    FROM_FILE_FLAG,
    { name: "decide", type: "string", multiple: true, value: "<criterion>=accept|fix|recheck", help: "A decision on a criterion (the criterion id from osina check view); at least one, may be repeated" },
    EXPECT_FLAG,
  ],
  args: '<task> ["<what to fix>"]',
  maxPositionals: 2,
  action: "check.decide",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true, "check.decide"),
      "accept: the criterion is approved; fix: the criterion goes to the Developer for rework (what to fix: the second argument or --from-file); recheck: QA rechecks the criterion.",
      "This is how you decide when “decision per criterion” is on for the server: the server then does not accept general comments (osina check return).",
      "In --json: message (id, seq) or null, runId (recheck) or null.",
    ].join("\n"),
  examples: ['osina check decide 3f9a1c07 "the button is too small" --decide k1=accept --decide k2=fix --expect <state-token>'],
  run: async (ctx) => {
    const note = (await remarksOf(ctx, "check decide")) ?? undefined
    const decisions = flagList(ctx.values, "decide").map((d) => {
      const eq = d.indexOf("=")
      const criterionId = d.slice(0, eq)
      const decision = d.slice(eq + 1)
      if (eq <= 0 || !DECISIONS.has(decision)) throw usageError(`--decide is <criterion>=accept|fix|recheck, not ${d}`, "check decide")
      return { criterionId, decision, ...(decision === "fix" && note !== undefined ? { comment: note } : {}) }
    })
    if (decisions.length === 0) throw usageError("At least one --decide <criterion>=accept|fix|recheck is required", "check decide", "missing-param")
    const t = await openTarget(ctx, "check decide", undefined)
    await alreadyDecided(t, 3, t.gates["3"] === "approved", "The check result is already approved at Gate 3")
    const open = await openFindings(t)
    const body = await decide(ctx, t, {
      action: "check.decide",
      params: new Map([["task", t.taskId ?? ""]]),
      body: { outcome: "decisions", decisions },
      what: `Decide per criterion at Gate 3 (${decisions.length})`,
      after: [
        decisions.some((d) => d.decision === "fix")
          ? "the “fix” criteria go to the Developer for rework"
          : decisions.some((d) => d.decision === "recheck")
            ? "QA will recheck the chosen criteria"
            : "autotests (if the project has them on), then Gate 4",
        `open QA findings now: ${open.length}`,
        CLAIMED_NOTE,
      ],
      facts: { openFindings: open.map((f) => ({ id: f.id, title: f.title })) },
    })
    if (body === null) return EXIT.ok
    const out = gate3Out(body)
    return print(ctx, out, [out.runId !== null ? `The recheck started (run ${short(out.runId)}).` : "Gate 3: the per-criterion decisions are sent.", waitHint(t)])
  },
}

const checkReject: Command = {
  words: ["check", "return"],
  summary: "Disagree with the QA check result (Gate 3): comments, a new round",
  flags: [TASK_FLAG, PROJECT_FLAG, FROM_FILE_FLAG, NOT_SECRET_FLAG, EXPECT_FLAG],
  args: '<task> "<comments>"',
  maxPositionals: 2,
  action: "check.return",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true, "check.return"),
      "The work goes to another round: the Developer fixes, QA checks again. With per-criterion decisions the server does not accept general comments;",
      "then use osina check decide <task> \"<what to fix>\" --decide <criterion>=fix. In --json: message (id, seq), runId.",
    ].join("\n"),
  examples: ['osina check return 3f9a1c07 "The form submits with an empty phone" --expect <state-token> --yes'],
  run: async (ctx) => {
    const comment = await remarksOf(ctx, "check return")
    if (comment === null) throw commentRequired("check return")
    const t = await openTarget(ctx, "check return", undefined)
    await alreadyDecided(t, 3, t.gates["3"] === "approved", "The check result is already approved at Gate 3; it cannot be returned")
    const body = await decide(ctx, t, {
      action: "check.return",
      params: new Map([["task", t.taskId ?? ""]]),
      body: { outcome: "comments", comment, ...(flagBool(ctx.values, "not-a-secret") ? { secretConfirmed: true } : {}) },
      what: `Return the check result with comments (${comment.length} characters)`,
      after: ["a new Developer and QA round", CLAIMED_NOTE],
    })
    if (body === null) return EXIT.ok
    const out = gate3Out(body)
    return print(ctx, out, ["The check comments are sent. A new round has started.", waitHint(t)])
  },
}

// ── Гейт 4 ──────────────────────────────────────────────────────────────

const taskAccept: Command = {
  words: ["task", "approve"],
  summary: "“Matches”: accept the task at Gate 4; it closes once its PR is merged",
  flags: [TASK_FLAG, PROJECT_FLAG, { name: "unverified", type: "boolean", help: "“Accept without checking on the test environment” (only for acceptance methods that have it)" }, EXPECT_FLAG],
  args: "<task>",
  maxPositionals: 1,
  action: "task.approve",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true),
      "The PR merges if the project merges at Gate 4. To return for rework (“Does not match”): osina task return.",
      "After accepting, the program reads what the task needs now: if the PR is not merged yet (the project merges by hand, or the merge failed), the task is not closed, and the answer says so with the next command (for example osina pr merge <task> --pr <pr>).",
      "Request: POST /api/cli/v1/task.approve. In --json: taskId, accepted, closed, message (id, seq), now (kind, who, summary, nextRead, nextDecide). Already accepted: exit code 3 already-decided.",
    ].join("\n"),
  examples: ["osina task approve 3f9a1c07 --expect <state-token> --yes", "osina task approve 3f9a1c07 --dry-run"],
  run: async (ctx) => {
    const t = await openTarget(ctx, "task approve", undefined)
    await alreadyDecided(t, 4, t.state === "accepted", "The task is already accepted at Gate 4")
    const taskId = t.taskId ?? ""
    const body = await decide(ctx, t, {
      action: "task.approve",
      params: new Map([["task", taskId]]),
      body: { outcome: "matched", ...(flagBool(ctx.values, "unverified") ? { acceptUnverified: true } : {}) },
      what: `Accept task #${short(taskId)} (Gate 4)`,
      after: ["the task is accepted; the PR merges if the project merges at Gate 4, otherwise it waits for a merge (osina pr merge), and the task closes after the merge", `only a revert undoes it: osina task revert --task ${taskId}`],
    })
    if (body === null) return EXIT.ok
    // Что с задачей после «Принять» — по ответу сервера «что задаче нужно»,
    // а не заранее заготовленной фразой (Д15): PR может остаться невлитым
    // (проект вливает вручную или вливание не удалось), и тогда задача не
    // закрыта — нужен следующий шаг.
    let after: CliAttention | null = null
    try {
      after = asAttention(await readPinned(sessOf(t), "task.attention", new Map([["task", taskId]])))
    } catch {
      after = null
    }
    const closed = after?.kind === "closed"
    const next = after === null ? [] : [...after.nextDecide.map((x) => x.command), ...(after.nextDecide.length === 0 ? after.nextRead : [])]
    return print(
      ctx,
      {
        taskId,
        accepted: true,
        closed: after === null ? null : closed,
        message: messageRef(body),
        now: after === null ? null : { kind: after.kind, who: after.who, summary: after.summary, nextRead: after.nextRead, nextDecide: after.nextDecide },
      },
      after === null
        ? ["The task is accepted. Its state after that could not be read.", `See: osina task attention ${taskId}`]
        : closed
          ? ["The task is accepted and closed.", `See: osina task view ${taskId}`]
          : [
              after.summary.startsWith("The task is accepted") ? `${after.summary}.` : `The task is accepted; it is not finished yet: ${after.summary}.`,
              ...next.map((c, i) => `${i === 0 ? "Next" : "  or"}: ${c}`),
            ],
    )
  },
}

const taskVerify: Command = {
  words: ["task", "verify"],
  summary: "Verify what is done without a new development round (the web button “Check what is done”)",
  flags: [TASK_FLAG, PROJECT_FLAG, EXPECT_FLAG],
  args: "<task>",
  maxPositionals: 1,
  action: "task.verify",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true),
      "When the Developer found nothing to change. Not to be confused with the same label on the Gate 1 card (osina x contract verify).",
      "Request: POST /api/cli/v1/task.verify. In --json: runId.",
    ].join("\n"),
  examples: ["osina task verify 3f9a1c07 --expect <state-token> --yes"],
  run: async (ctx) => {
    const t = await openTarget(ctx, "task verify", undefined)
    const taskId = t.taskId ?? ""
    const body = await decide(ctx, t, {
      action: "task.verify",
      params: new Map([["task", taskId]]),
      body: {},
      what: `Check what is done in task #${short(taskId)} without development`,
      after: ["a check without a new development round; the result comes to a gate"],
    })
    if (body === null) return EXIT.ok
    const runId = str(obj(body).runId)
    return print(ctx, { runId }, [`The check started${runId === null ? "" : ` (run ${short(runId)})`}.`, waitHint(t)])
  },
}

const VERIFY_CLOSE_MODES: Readonly<Record<string, { readonly server: string; readonly word: string }>> = {
  all: { server: "all", word: "“Close the task”: everything matches" },
  "as-is": { server: "as_is", word: "“Close as is”: with reservations" },
  history: { server: "history", word: "“Close: merged earlier”" },
}

const taskVerifyClose: Command = {
  words: ["task", "verify-close"],
  summary: "Close a verify-only task by the verify result: --mode all | as-is | history",
  flags: [TASK_FLAG, PROJECT_FLAG, { name: "mode", type: "string", value: "all|as-is|history", help: "How to close" }, EXPECT_FLAG],
  args: "<task> --mode <how>",
  maxPositionals: 1,
  action: "task.verify-close",
  hot: true,
  supportsDryRun: true,
  details: () => [levelLine("decisions", true), "Request: POST /api/cli/v1/task.verify-close. In --json: taskId, closed, mode."].join("\n"),
  examples: ["osina task verify-close 3f9a1c07 --mode as-is --expect <state-token> --yes"],
  run: async (ctx) => {
    const mode = flagString(ctx.values, "mode")
    const m = mode === undefined ? undefined : VERIFY_CLOSE_MODES[mode]
    if (m === undefined) throw usageError(`--mode is all, as-is or history${mode === undefined ? "" : `, not ${mode}`}`, "task verify-close", "bad-mode")
    const t = await openTarget(ctx, "task verify-close", undefined)
    const taskId = t.taskId ?? ""
    const body = await decide(ctx, t, {
      action: "task.verify-close",
      params: new Map([["task", taskId]]),
      body: { mode: m.server },
      what: `Close task #${short(taskId)}: ${m.word}`,
      after: ["the task will close; there will be no new rounds"],
    })
    if (body === null) return EXIT.ok
    return print(ctx, { taskId, closed: true, mode }, [`The task is closed: ${m.word}.`])
  },
}

// ── Сбои ────────────────────────────────────────────────────────────────

export interface TriageRef {
  readonly triageId: string
  readonly stepKind: string
  readonly retry: string | null
  readonly resetsAt: string | null
  readonly buttons: readonly string[]
}

/**
 * Карточка сбоя задачи. `null` — разбор выключен на стенде или карточки нет:
 * тогда повтор идёт ручкой «Запустить задачу заново», как кнопка «Повторить».
 */
export const readTriage = async (t: Target, wanted: string | undefined): Promise<TriageRef | null> => {
  let body: Readonly<Record<string, unknown>>
  try {
    body = obj(await readPinned(sessOf(t), "failure.view", new Map([["task", t.taskId ?? ""]])))
  } catch (e) {
    if (e instanceof CliError && e.exit === EXIT.notFound) return null
    throw e
  }
  const c = isRecord(body.triage) ? body.triage : null
  if (c === null) return null
  const ref: TriageRef = {
    triageId: str(c.triageId) ?? "",
    stepKind: str(c.stepKind) ?? "",
    retry: str(c.retry),
    resetsAt: str(c.resetsAt),
    buttons: arr(c.buttons).filter((b): b is string => typeof b === "string"),
  }
  if (wanted !== undefined && wanted !== ref.triageId) {
    throw new CliError({ code: "triage-stale", exit: EXIT.changed, message: `The card ${short(wanted)} is no longer the task's latest`, next: `osina failure view ${t.taskId ?? ""}` })
  }
  return ref
}

export const TRIAGE_FLAG: FlagSpec = { name: "triage", type: "string", value: "<id>", help: "Failure card (otherwise the latest; outdated gives exit code 3 triage-stale)" }

/** Вывод повтора: `{ id, taskId, resumedStep }` или новый прогон. */
export const retryOut = (ctx: Ctx, t: Target, body: unknown, what: string, retryVia?: CliRetryVia): ExitCode => {
  const b = obj(body)
  const runId = str(b.id)
  const resumedStep = str(b.resumedStep)
  return print(ctx, { runId, resumedStep, ...(retryVia === undefined ? {} : { retryVia }) }, [
    resumedStep === "developer" ? `${what}: the Developer step repeats (run ${short(runId ?? "")}).` : `${what}: a new turn started (run ${short(runId ?? "")}).`,
    waitHint(t),
  ])
}

/** Что запускает повтор каждой ручкой — словами для пробного запуска и вывода. */
const RETRY_WHAT: Readonly<Record<Exclude<CliRetryVia, "task.say">, string>> = {
  "failure.retry": "the failed step repeats (the “Retry the step” button of the “Something went wrong” card)",
  "task.aqa": "the AQA autotests start again in the same round (the “Start AQA” button)",
  "task.qa": "the QA check starts again in the same round (the “Start QA” button)",
  "task.run": "the failed step repeats (the “Retry” button): the Developer step of an approved round repeats on its own; otherwise a new turn starts",
}

/**
 * Что именно повторит `task.run` — по упавшему шагу карточки (живой проход
 * r15, п. 4): пробный запуск говорит одно, а не «или то, или это».
 */
const runRetryWhat = (step: TriageStepKind | null): string => {
  switch (step) {
    case "coder":
    case "reviewer":
      return "retries the Developer step of the approved round in the same run (the “Retry” button); the Manager does not start over"
    case "pm":
      return "a new turn with the task text: the Manager reads the task again and brings a contract to Gate 1 (the “Retry” button)"
    default:
      return RETRY_WHAT["task.run"]
  }
}

/** Что повторит ручка `via` — одной строкой для пробного запуска и вывода. */
const retryWhatOf = (via: Exclude<CliRetryVia, "task.say">, step: TriageStepKind | null): string => {
  switch (via) {
    case "task.aqa":
      return "retries the AQA step: the AQA autotests start again in the same round (the “Start AQA” button)"
    case "task.qa":
      return "retries the QA check in the same round (the “Start QA” button)"
    case "failure.retry":
      return `retries the failed step${step === null || step === "generic" ? "" : ` (${step})`} (the “Retry the step” button of the “Something went wrong” card)`
    case "task.run":
      return runRetryWhat(step)
  }
}

const failureRetry: Command = {
  words: ["failure", "retry"],
  summary: "Retry the failed step with the same role, the way the web button does",
  flags: [TASK_FLAG, PROJECT_FLAG, TRIAGE_FLAG],
  args: "<task>",
  maxPositionals: 1,
  action: "failure.retry",
  actions: ["task.aqa", "task.qa", "task.run"],
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("work", false) + " A retry approves nothing for the person: the result goes through the gates.",
      "The program repeats the failed STEP by the same route as the web (retryVia in osina task attention --json):",
      "  failed AQA autotests (or the preview lift before them): POST /api/cli/v1/task.aqa, the “Start AQA” button;",
      "  failed QA check (or the preview lift before it): POST /api/cli/v1/task.qa, the “Start QA” button;",
      "  the generic “Something went wrong” card: POST /api/cli/v1/failure.retry (failure-card);",
      "  a failed Manager or Developer step: POST /api/cli/v1/task.run with an empty body (the “Retry” button).",
      "A failed Assistant turn is not retried here: a retry is a new message (osina task say), exit code 3 retry-by-message.",
      "The triage advises waiting until resetsAt: exit code 3 retry-not-yet, nothing is sent. This card was already acted on: exit code 3 triage-acted.",
      "In --json: runId, resumedStep (developer | null), retryVia.",
      "--dry-run sends nothing: it shows the ONE route the program chose (retryVia) and what exactly it retries (in --json: path, facts.retryVia, facts.failedStep).",
    ].join("\n"),
  examples: ["osina failure retry 3f9a1c07", "osina failure retry 3f9a1c07 --dry-run", "osina failure retry 3f9a1c07 --json"],
  run: async (ctx) => {
    const t = await openTarget(ctx, "failure retry", undefined)
    const taskId = t.taskId ?? ""
    const card = await readTriage(t, flagString(ctx.values, "triage"))
    if (card !== null && card.retry === "after" && card.resetsAt !== null && Date.parse(card.resetsAt) > Date.now()) {
      throw new CliError({ code: "retry-not-yet", exit: EXIT.refused, message: `The triage advises retrying no earlier than ${card.resetsAt}`, next: "Retry after the given time", details: { resetsAt: card.resetsAt } })
    }
    // Ручку выбирает сервер по упавшему шагу (Д25); у старого сервера — по шагу карточки.
    const step = card === null ? null : (TRIAGE_STEP_KINDS.find((k): k is TriageStepKind => k === card.stepKind) ?? null)
    // Новый сервер сказал «повторять нечего» (идёт работа, задача ждёт другого) —
    // повтор «наугад» завёл бы новый прогон с брифом; не шлём ничего.
    if (t.attention?.retryVia === null) {
      throw new CliError({ code: "step-not-retryable", exit: EXIT.refused, message: "There is no failed step to retry now", next: `What the task needs now: osina task attention ${taskId}` })
    }
    const via: CliRetryVia = t.attention?.retryVia ?? cliFailureRetryVia(step, null)
    if (via === "task.say") {
      throw new CliError({ code: "retry-by-message", exit: EXIT.refused, message: "The Assistant's turn failed; a retry is a new message, not a step retry", next: `Write the last message again: osina task say ${taskId} "<your last message again>"` })
    }
    const params = new Map([["task", taskId]])
    const d: Decision =
      via === "failure.retry"
        ? { action: "failure.retry", params, body: { triageId: card?.triageId ?? "", action: "retry" }, what: "Retry after a failure", after: [] }
        : { action: via, params, body: {}, what: "Retry after a failure", after: [] }
    assertLevel(t, d.action, d.body)
    // Пробный запуск — ОДИН путь, выбранный по retryVia ответа «что нужно»
    // (живой проход r15, п. 4), а не все четыре возможных.
    if (flagBool(ctx.values, "dry-run")) {
      return printDryRun(ctx, t, { ...d, what: "Retry the failed step", after: [retryWhatOf(via, step)], facts: { retryVia: via, failedStep: step } })
    }
    // Ответ ручки task.run сверяется тем же описанием, что у failure.fix (одна ручка).
    const body = await send(t, d, via === "task.run" ? "failure.fix" : via)
    if (via === "task.aqa" || via === "task.qa") {
      const runId = str(obj(obj(body).run).id)
      return print(ctx, { runId, resumedStep: null, retryVia: via }, [`Retry started: ${RETRY_WHAT[via]}${runId === null ? "" : ` (run ${short(runId)})`}.`, waitHint(t)])
    }
    return retryOut(ctx, t, body, "Retry started", via)
  },
}

const failureFix: Command = {
  words: ["failure", "fix"],
  summary: "Retry the failed Developer step differently: with the triage hint or your own instruction",
  flags: [
    TASK_FLAG,
    PROJECT_FLAG,
    TRIAGE_FLAG,
    { name: "from-file", type: "string", value: "<file>", help: "Your own instruction from a file instead of the second argument; - reads stdin" },
    { name: "not-a-secret", type: "boolean", help: "“This is not a password” after a secret-in-text refusal: needs a decisions key" },
  ],
  args: '<task> ["<instruction>"]',
  maxPositionals: 2,
  action: "failure.fix",
  hot: true,
  details: () =>
    [
      levelLine("work", false) + " With --not-a-secret a decisions key is needed.",
      "Your own instruction for the retry (the “Restart the step” button): the second argument or --from-file. Without it, with the triage hint (the “Fix by the hint” button); the request carries no text, only the triage number.",
      "Request: POST /api/cli/v1/failure.fix, the second name of the “Run the task again” action (task.run), body { stepOnly, triageId } or { stepOnly, instruction }.",
      "Nothing to retry: exit code 3 step-not-retryable. In --json: runId, resumedStep.",
    ].join("\n"),
  examples: ["osina failure fix 3f9a1c07", 'osina failure fix 3f9a1c07 "Use port 5174"'],
  run: async (ctx) => {
    const instruction = (await remarksOf(ctx, "failure fix")) ?? undefined
    const t = await openTarget(ctx, "failure fix", undefined)
    const taskId = t.taskId ?? ""
    let body: Record<string, unknown>
    if (instruction !== undefined && instruction !== "") body = { stepOnly: true, instruction }
    else {
      const card = await readTriage(t, flagString(ctx.values, "triage"))
      if (card === null) {
        throw new CliError({ code: "no-failure", exit: EXIT.refused, message: "There is no failure card, so there is no triage hint", next: `Your own instruction: osina failure fix ${taskId} "<instruction>"; or a retry: osina failure retry ${taskId}` })
      }
      body = { stepOnly: true, triageId: card.triageId }
    }
    if (flagBool(ctx.values, "not-a-secret")) body = { ...body, secretConfirmed: true }
    const d: Decision = { action: "failure.fix", params: new Map([["task", taskId]]), body, what: "Fix", after: [] }
    assertLevel(t, d.action, d.body)
    return retryOut(ctx, t, await send(t, d), "The fix started")
  },
}

const failureAbandon: Command = {
  words: ["failure", "abandon"],
  summary: "Give up fixing a merged task: the fix PR closes without merging",
  flags: [TASK_FLAG, PROJECT_FLAG, EXPECT_FLAG],
  args: "<task>",
  maxPositionals: 1,
  action: "failure.abandon",
  hot: true,
  supportsDryRun: true,
  details: () =>
    [
      levelLine("decisions", true),
      "The roles working on the fix stop; the unapproved contract draft is deleted; the task returns to the merged version.",
      "--dry-run shows what will close. Request: POST /api/cli/v1/failure.abandon. In --json: prNumber.",
    ].join("\n"),
  examples: ["osina failure abandon 3f9a1c07 --dry-run", "osina failure abandon 3f9a1c07 --expect <state-token> --yes"],
  run: async (ctx) => {
    const t = await openTarget(ctx, "failure abandon", undefined)
    const taskId = t.taskId ?? ""
    const prs = arr(obj(await readPinned(sessOf(t), "pr.view", new Map([["task", taskId]]))).pullRequests).map(obj)
    const open = prs.filter((p) => (str(p.kind) ?? "code") === "code" && p.reviewStatus !== "merged" && p.reviewStatus !== "closed")
    const contracts = arr(obj(await readPinned(sessOf(t), "contract.view", new Map([["task", taskId]]))).contracts).map(obj)
    const draft = contracts[0] !== undefined && contracts[0].approved !== true ? contracts[0] : undefined
    const body = await decide(ctx, t, {
      action: "failure.abandon",
      params: new Map([["task", taskId]]),
      body: {},
      what: `Give up the fix of task #${short(taskId)}`,
      after: [
        open.length === 0 ? "no open fix PR is visible; the server will most likely refuse (fix-pr-absent)" : `will close without merging: ${open.map((p) => `PR #${num(p.number) ?? "?"}`).join(", ")} (the branch stays)`,
        ...(t.attention?.runId === null || t.attention === null ? [] : [`the roles working on the fix will stop (run ${short(t.attention.runId)})`]),
        ...(draft === undefined ? [] : [`the unapproved contract v${num(draft.version) ?? "?"} will be deleted`]),
        "the task will return to the latest merged version",
      ],
      facts: { closes: open.map((p) => ({ id: p.id, number: p.number, repoFullName: p.repoFullName })), dropsContract: draft === undefined ? null : draft.id },
    })
    if (body === null) return EXIT.ok
    const prNumber = num(obj(body).prNumber)
    return print(ctx, { prNumber }, [`PR${prNumber === null ? "" : ` #${prNumber}`} closed without merging. The task is back at the merged version.`])
  },
}

const failureTriage: Command = {
  words: ["failure", "triage"],
  summary: "Investigate the failure: create the “What happened” card (--again investigates once more)",
  flags: [TASK_FLAG, PROJECT_FLAG, { name: "again", type: "boolean", help: "“Investigate again”: a repeat triage, once per failure" }],
  args: "<task>",
  maxPositionals: 1,
  action: "failure.triage",
  hot: true,
  details: () =>
    [
      levelLine("work", false) + " Changes nothing in the code or in the task.",
      "Request: POST /api/cli/v1/failure.triage. In --json: triage (fields as in osina failure view). Triage turned off on the server: exit code 3 triage-off.",
    ].join("\n"),
  examples: ["osina failure triage 3f9a1c07", "osina failure triage 3f9a1c07 --again"],
  run: async (ctx) => {
    const t = await openTarget(ctx, "failure triage", undefined)
    const taskId = t.taskId ?? ""
    const d: Decision = { action: "failure.triage", params: new Map([["task", taskId]]), body: flagBool(ctx.values, "again") ? { again: true } : {}, what: "Failure triage", after: [] }
    assertLevel(t, d.action, d.body)
    let body: unknown
    try {
      body = await send(t, d)
    } catch (e) {
      // После проверки задачи «не найдено» у разбора значит «разбор выключен» (как у failure view).
      if (e instanceof CliError && e.code === "not-found") {
        throw new CliError({ code: "triage-off", exit: EXIT.refused, message: "Failure triage is turned off on the server", next: `Retry the step: osina failure retry ${taskId}` })
      }
      throw e
    }
    const triage = obj(body).triage
    return print(ctx, { triage: triage ?? null }, [isRecord(triage) ? `The “What happened” card is created. See: osina failure view ${taskId}` : "Triage started.", waitHint(t)])
  },
}

/** Горячие команды решений среза С6. */
export const GATE_COMMANDS: readonly Command[] = [
  contractApprove,
  contractReturn,
  prApprove,
  prReturn,
  prMerge,
  checkAnswer,
  checkAccept,
  checkDecide,
  checkReject,
  taskAccept,
  taskVerify,
  taskVerifyClose,
  failureRetry,
  failureFix,
  failureAbandon,
  failureTriage,
]
