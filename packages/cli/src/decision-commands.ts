/**
 * Ручные команды решений и кнопок карточек, которых раньше не было в обычной
 * поверхности (ревью дизайна 08.12, находка 1б и тупики находки 2).
 *
 * Для читателя-аналитика. Каждая команда — одна кнопка браузера: «Не сошлось»
 * на Гейте 4, кнопки карточки «Нужна ваша проверка», продление потолка
 * расходов, кнопки карточки сбоя «Менеджеру» / «Разработчику», запуск QA и AQA,
 * решения по покрытию автотестами, по команде на сервере, по спору веток, по
 * PR тестов. Задача — аргументом, о чём решение (карточка, запрос, PR) программа
 * находит сама; `--dry-run` говорит, что случится, ничего не отправляя; ответ
 * сервера сверяется с закреплённым видом.
 */
import { cliRowByName, type CliLevel } from "@self/shared"
import { flagBool, flagList, flagString, type Command, type Ctx, type FlagSpec } from "./command.js"
import { CliError, EXIT, usageError, type ExitCode } from "./errors.js"
import {
  arr,
  assertLevel,
  commentRequired,
  decide,
  EXPECT_FLAG,
  FROM_FILE_FLAG,
  levelLine,
  messageRef,
  NOT_SECRET_FLAG,
  num,
  obj,
  openTarget,
  print,
  PROJECT_FLAG,
  readTriage,
  remarksOf,
  retryOut,
  sessOf,
  short,
  str,
  TASK_FLAG,
  TRIAGE_FLAG,
  waitHint,
  withState,
  type Decision,
  type Target,
} from "./gate-commands.js"
import { FOREIGN_MARK, foreignBlock, foreignInline, readPinned } from "./read-commands.js"
import { COVERAGE_VIEW, REVIEW_VIEW, pinnedJson } from "./views.js"

const CRITERION_FLAG: FlagSpec = { name: "criterion", type: "string", value: "<id>", help: "The contract criterion the comments refer to (an id from osina contract view)" }

interface Spec {
  /** Действие таблицы; слова команды — его имя через пробел (`task.review.approve` → `osina task review approve`). */
  readonly action: string
  readonly summary: string
  readonly args?: string
  readonly maxPositionals?: number
  readonly flags?: readonly FlagSpec[]
  readonly details: readonly string[]
  readonly examples: readonly string[]
  readonly hot?: boolean
  /** Что отправить: решение по задаче (уже прочитанной). */
  readonly build: (ctx: Ctx, t: Target) => Promise<Decision>
  /** Что сказать после ответа сервера. */
  readonly out: (ctx: Ctx, t: Target, body: unknown) => ExitCode
}

const levelOfAction = (action: string): { readonly level: CliLevel; readonly human: boolean } => {
  const row = cliRowByName(action)
  return { level: row?.grant.level ?? "settings+decisions", human: row?.grant.humanDecision === "yes" }
}

/** Команда решения по задаче: уровень → пробный запуск → отпечаток → «Точно?» → запрос → сверка ответа. */
const decision = (s: Spec): Command => {
  const { level, human } = levelOfAction(s.action)
  const words = s.action.split(".")
  const name = words.join(" ")
  return {
    words,
    summary: s.summary,
    flags: [TASK_FLAG, PROJECT_FLAG, ...(human ? [EXPECT_FLAG] : []), ...(s.flags ?? [])],
    args: s.args ?? "<task>",
    maxPositionals: s.maxPositionals ?? 1,
    action: s.action,
    hot: s.hot ?? false,
    supportsDryRun: true,
    details: () => [levelLine(level, human, s.action), ...s.details].join("\n"),
    examples: s.examples,
    run: async (ctx) => {
      const t = await openTarget(ctx, name, undefined)
      // Уровень — до поиска карточки: ключу без уровня незачем читать дальше.
      assertLevel(t, s.action, {})
      const d = await s.build(ctx, t)
      const body = await decide(ctx, t, d)
      if (body === null) return EXIT.ok
      return s.out(ctx, t, body)
    },
  }
}

const taskParam = (t: Target): ReadonlyMap<string, string> => new Map([["task", t.taskId ?? ""]])

// ── Гейт 4: «Не сошлось» ────────────────────────────────────────────────

const taskReturn = decision({
  action: "task.return",
  summary: "“Does not match”: send the task back for changes at Gate 4, with what did not match",
  args: '<task> "<what did not match>"',
  maxPositionals: 2,
  hot: true,
  flags: [FROM_FILE_FLAG, CRITERION_FLAG, NOT_SECRET_FLAG],
  details: [
    "The task goes to a new round: the Developer fixes it, the check repeats, then Gate 4 again.",
    "To accept the task: osina task approve. In --json: taskId, message (id, seq: the feed entry with the comments).",
    "Already accepted: exit code 3 already-decided.",
  ],
  examples: ['osina task return 3f9a1c07 "The phone is not saved after a reload" --dry-run', "osina task return 3f9a1c07 --from-file remarks.md --expect <state-token> --yes"],
  build: async (ctx, t) => {
    const comment = await remarksOf(ctx, "task return")
    if (comment === null) throw commentRequired("task return")
    if (t.state === "accepted") {
      throw await withState(t, new CliError({ code: "already-decided", exit: EXIT.refused, message: "The task is already accepted at Gate 4; it cannot be returned", next: "", details: { gateNo: 4 } }))
    }
    const criterionId = flagString(ctx.values, "criterion")
    return {
      action: "task.return",
      params: taskParam(t),
      body: { outcome: "not_matched", comment, ...(criterionId === undefined ? {} : { criterionId }), ...(flagBool(ctx.values, "not-a-secret") ? { secretConfirmed: true } : {}) },
      what: `Return task #${short(t.taskId ?? "")} for rework: “Does not match” (${comment.length} characters)`,
      after: ["a new round: the Developer fixes it, the check repeats, then Gate 4 again"],
    }
  },
  out: (ctx, t, body) => {
    const m = messageRef(body)
    return print(ctx, { taskId: t.taskId, message: m }, [`“Does not match” sent${m === null ? "" : ` (entry ${m.seq})`}. A new round has started.`, waitHint(t)])
  },
})

// ── «Нужна ваша проверка» ───────────────────────────────────────────────

interface Review {
  readonly review: Readonly<Record<string, unknown>> | null
  readonly closed: boolean
}

const readReview = async (t: Target): Promise<Review> => {
  const b = obj(await readPinned(sessOf(t), "task.review.view", taskParam(t)))
  return { review: b.review === null || b.review === undefined ? null : obj(b.review), closed: b.closed === true }
}

const noReview = (t: Target): CliError =>
  new CliError({
    code: "no-review",
    exit: EXIT.refused,
    message: `Task #${short(t.taskId ?? "")} is not waiting for your check`,
    next: `What the task needs now: osina task attention ${t.taskId ?? "<task>"}`,
  })

const REASON_WORD: Readonly<Record<string, string>> = { ci_red: "the PR checks are red", ci_pending: "the PR checks are still running" }

const reviewView: Command = {
  words: ["task", "review", "view"],
  summary: "The “Your check is needed” card: why the system stopped and what to check",
  flags: [TASK_FLAG, PROJECT_FLAG],
  args: "<task>",
  maxPositionals: 1,
  action: "task.review.view",
  details: () =>
    [
      levelLine("read", false),
      "Decisions on the card: osina task review approve | return | close.",
      "In --json: review (reasons, criteria, prNumber, prUrl, acceptBlocked, …) or null, closed, closedReason.",
    ].join("\n"),
  examples: ["osina task review view 3f9a1c07", "osina task review view 3f9a1c07 --json"],
  run: async (ctx) => {
    const t = await openTarget(ctx, "task review view", undefined)
    const body = obj(await readPinned(sessOf(t), "task.review.view", taskParam(t)))
    if (ctx.out.json) {
      pinnedJson(ctx, REVIEW_VIEW, body)
      return EXIT.ok
    }
    const r = body.review === null || body.review === undefined ? null : obj(body.review)
    if (r === null) {
      ctx.out.data(body.closed === true ? `The card is closed (${str(body.closedReason) ?? "—"}).` : "The task has no “Your check is needed” card.")
      return EXIT.ok
    }
    const reasons = arr(r.reasons).filter((x): x is string => typeof x === "string")
    const criteria = arr(r.criteria).map(obj)
    const blocked = str(r.acceptBlocked)
    ctx.out.data(
      [
        "The person's check is needed (the “Your check is needed” card): the system stopped and asks for a human decision.",
        ...(reasons.length === 0 ? [] : ["Why:", ...reasons.flatMap((x) => foreignBlock(x, "  ", "  "))]),
        ...(criteria.length === 0
          ? []
          : ["Criteria:", ...criteria.flatMap((c) => foreignBlock(str(c.statement) ?? "", `  ${num(c.ordinal) ?? "?"}. [${str(c.status) ?? "—"}] `, "     "))]),
        ...(str(r.prUrl) === null ? [] : [`PR: ${str(r.prUrl)}`]),
        ...(blocked === null ? [] : [`It cannot be accepted now: ${REASON_WORD[blocked] ?? blocked}.`]),
        `Human decisions: osina task review approve | return | close ${t.taskId ?? ""}`,
      ].join("\n"),
    )
    return EXIT.ok
  },
}

const reviewApprove = decision({
  action: "task.review.approve",
  summary: "“Checked, I accept the task” on the “Your check is needed” card",
  flags: [{ name: "no-staging-check", type: "boolean", help: "“Accept without checking on the test environment”, when the card asks for it" }],
  details: ["The task is accepted; the PR is merged according to the project setting. In --json: taskId, action."],
  examples: ["osina task review approve 3f9a1c07 --dry-run"],
  build: async (ctx, t) => {
    const r = await readReview(t)
    if (r.review === null) throw noReview(t)
    const staging = flagBool(ctx.values, "no-staging-check")
    return {
      action: "task.review.approve",
      params: taskParam(t),
      body: { action: "accept", ...(staging ? { noStagingCheck: true } : {}) },
      what: `Accept task #${short(t.taskId ?? "")} from the “Your check is needed” card`,
      after: ["the task closes as accepted; the PR is merged according to the project setting"],
      facts: { acceptBlocked: r.review.acceptBlocked ?? null, needsStagingConfirm: r.review.acceptNeedsStagingConfirm === true },
    }
  },
  out: (ctx, t) => print(ctx, { taskId: t.taskId, action: "accept" }, ["The task is accepted.", `See: osina task view ${t.taskId ?? ""}`]),
})

const reviewReturn = decision({
  action: "task.review.return",
  summary: "“Ask for a fix” on the “Your check is needed” card: comments to the Developer",
  args: '<task> "<what to fix>"',
  maxPositionals: 2,
  flags: [FROM_FILE_FLAG, CRITERION_FLAG, NOT_SECRET_FLAG],
  details: ["The Developer gets the comments and does a new round. In --json: taskId, action."],
  examples: ['osina task review return 3f9a1c07 "The “Pay” button does not respond" --dry-run'],
  build: async (ctx, t) => {
    const comment = await remarksOf(ctx, "task review return")
    if (comment === null) throw commentRequired("task review return")
    const r = await readReview(t)
    if (r.review === null) throw noReview(t)
    const criterionId = flagString(ctx.values, "criterion")
    return {
      action: "task.review.return",
      params: taskParam(t),
      body: { action: "fix", comment, ...(criterionId === undefined ? {} : { criterionId }), ...(flagBool(ctx.values, "not-a-secret") ? { secretConfirmed: true } : {}) },
      what: `Ask for a fix on task #${short(t.taskId ?? "")} (${comment.length} characters)`,
      after: ["a new Developer round on the comments"],
    }
  },
  out: (ctx, t) => print(ctx, { taskId: t.taskId, action: "fix" }, ["The comments were sent to the Developer.", waitHint(t)]),
})

const reviewClose = decision({
  action: "task.review.close",
  summary: "“Close without acceptance” on the “Your check is needed” card or the failure card",
  details: ["The task closes without acceptance; there will be no new rounds. The failure card “What happened” has the same button. In --json: taskId, action."],
  examples: ["osina task review close 3f9a1c07 --dry-run"],
  build: async (_ctx, t) => {
    // Кнопка «Закрыть без принятия» есть и у карточки сбоя — там карточки проверки нет.
    // и у хвоста принятой задачи «откат невозможен» (веб: `mergeSetStep`) — «что нужно» сам называет эту команду.
    const offered = [...(t.attention?.nextDecide ?? []), ...(t.attention?.nextDecideForPerson ?? [])].some((x) => x.command.startsWith("osina task review close "))
    if (t.attention?.kind !== "failure" && !offered && (await readReview(t)).review === null) throw noReview(t)
    return { action: "task.review.close", params: taskParam(t), body: { action: "close" }, what: `Close task #${short(t.taskId ?? "")} without acceptance`, after: ["the task closes without acceptance; there will be no new rounds"] }
  },
  out: (ctx, t) => print(ctx, { taskId: t.taskId, action: "close" }, ["The task is closed without acceptance."]),
})

// ── Потолок расходов ────────────────────────────────────────────────────

/** Карточка паузы по потолку в ленте прогона: последняя запись `budgetPaused` / `budgetStopped`. */
const findBudgetCard = async (t: Target, runId: string): Promise<string | null> => {
  let after = 0
  let found: string | null = null
  for (let page = 0; page < 50; page++) {
    const b = obj(await readPinned(sessOf(t), "task.log", new Map([["run", runId]]), new URLSearchParams({ after: String(after) })))
    for (const m of arr(b.messages).map(obj)) {
      const key = str(obj(m.payload).noteKey)
      if (m.messageKind === "stage-note" && (key === "budgetPaused" || key === "budgetStopped")) found = str(m.id)
    }
    if (b.hasMore !== true) break
    after = num(b.nextAfter) ?? after
  }
  return found
}

const budgetExtend = decision({
  action: "task.budget-extend",
  summary: "Extend the spend cap of a paused task (“Continue” on the pause card)",
  details: [
    "The task has spent its share of the spend cap and is paused. After the extension the work continues from the start of the stage.",
    "The program finds the pause card in the feed itself. The task is not paused: exit code 3 no-budget-pause. In --json: runId, outcome (granted | already).",
  ],
  examples: ["osina task budget-extend 3f9a1c07 --dry-run"],
  build: async (_ctx, t) => {
    const runId = t.attention?.runId ?? null
    if (t.attention?.kind !== "budget" || runId === null) {
      throw new CliError({ code: "no-budget-pause", exit: EXIT.refused, message: `Task #${short(t.taskId ?? "")} is not paused by the spend cap`, next: `What the task needs now: osina task attention ${t.taskId ?? ""}` })
    }
    const messageId = await findBudgetCard(t, runId)
    if (messageId === null) {
      throw new CliError({ code: "no-budget-pause", exit: EXIT.refused, message: "The pause card was not found in the feed", next: `Extend it in the browser: ${t.attention.webUrl}` })
    }
    return {
      action: "task.budget-extend",
      params: new Map([["run", runId]]),
      body: { messageId },
      what: `Extend the spend cap of task #${short(t.taskId ?? "")}`,
      after: ["the task gets one more share of the cap and continues from the start of the stage"],
    }
  },
  out: (ctx, t, body) => {
    const outcome = str(obj(body).outcome)
    return print(ctx, { runId: t.attention?.runId ?? null, outcome }, [outcome === "already" ? "The cap was already extended." : "The cap is extended; the task continues.", waitHint(t)])
  },
})

// ── Сбои: кнопки карточки «Что случилось» ───────────────────────────────

const triageButton = (action: string, serverAction: "pm" | "developer", summary: string, after: string): Command =>
  decision({
    action,
    summary,
    flags: [TRIAGE_FLAG],
    details: [after, "The program finds the failure card itself (or --triage <id>). Outdated: exit code 3 triage-stale. In --json: runId, resumedStep."],
    examples: [`osina ${action.split(".").join(" ")} 3f9a1c07`, `osina ${action.split(".").join(" ")} 3f9a1c07 --dry-run`],
    build: async (ctx, t) => {
      const card = await readTriage(t, flagString(ctx.values, "triage"))
      if (card === null) throw new CliError({ code: "no-failure", exit: EXIT.refused, message: "There is no failure card", next: `Retry the step: osina failure retry ${t.taskId ?? ""}` })
      return { action, params: taskParam(t), body: { triageId: card.triageId, action: serverAction }, what: summary, after: [after] }
    },
    out: (ctx, t, body) => retryOut(ctx, t, body, "Started"),
  })

const failureToManager = triageButton("failure.to-manager", "pm", "Return the task to the Manager after a failure (the “To the Manager” button)", "the Manager starts the task over from the contract")
const failureToDeveloper = triageButton(
  "failure.to-developer",
  "developer",
  "Ask the Developer to investigate the failure (the “To the Developer” button)",
  "the Developer investigates the failure with the triage hint",
)

const liftCallBudget = decision({
  action: "failure.lift-call-budget",
  summary: "Lift the call cap and continue (a failure card button)",
  flags: [TRIAGE_FLAG],
  details: ["The role hit the model call cap; after lifting it the step repeats. In --json: runId."],
  examples: ["osina failure lift-call-budget 3f9a1c07 --dry-run"],
  build: async (ctx, t) => {
    const card = await readTriage(t, flagString(ctx.values, "triage"))
    if (card === null) throw new CliError({ code: "no-failure", exit: EXIT.refused, message: "There is no failure card", next: `osina failure view ${t.taskId ?? ""}` })
    return { action: "failure.lift-call-budget", params: taskParam(t), body: { triageId: card.triageId }, what: "Lift the call cap and retry the step", after: ["the step repeats without the call cap"] }
  },
  out: (ctx, t, body) => print(ctx, { runId: str(obj(obj(body).run).id) }, ["The call cap is lifted; the step repeats.", waitHint(t)]),
})

const failurePublish = decision({
  action: "failure.publish",
  summary: "Retry publishing the work to GitHub (the failure card button “Retry publishing”)",
  details: [
    "The work is ready but was not published (the PR was not created or not updated). The retry publishes the same work again; it approves nothing for the person.",
    "Nothing to publish: exit code 3 publish-not-retryable. In --json: runId.",
  ],
  examples: ["osina failure publish 3f9a1c07"],
  build: async (_ctx, t) => ({ action: "failure.publish", params: taskParam(t), body: {}, what: "Retry publishing the work to GitHub", after: ["the work is published to GitHub again"] }),
  out: (ctx, t, body) => print(ctx, { runId: str(obj(body).runId) }, ["Publishing retried.", waitHint(t)]),
})

// ── Запуск проверок ─────────────────────────────────────────────────────

const runOut = (what: string) => (ctx: Ctx, t: Target, body: unknown): ExitCode => {
  const b = obj(body)
  const runId = str(obj(b.run).id)
  const kind = str(b.kind)
  return print(ctx, { runId, kind: kind?.replace(/_/g, "-") ?? null }, [kind === "self_check_waiting" ? `${what}: waiting for your check on the test environment.` : `${what}${runId === null ? "" : ` (run ${short(runId)})`}.`, waitHint(t)])
}

const taskQa = decision({
  action: "task.qa",
  summary: "Start the QA check (again, or after Gate 2 if it did not start on its own)",
  flags: [{ name: "external", type: "boolean", help: "Recheck on the test environment after it is repaired" }],
  details: ["Refusals: the check is not set up, the task is closed, work is already running (exit code 3). In --json: runId, kind."],
  examples: ["osina task qa 3f9a1c07", "osina task qa 3f9a1c07 --dry-run"],
  build: async (ctx, t) => ({
    action: "task.qa",
    params: taskParam(t),
    body: flagBool(ctx.values, "external") ? { retry: "external" } : {},
    what: `Start the QA check of task #${short(t.taskId ?? "")}`,
    after: ["QA will check the work against the contract; the result comes to Gate 3"],
  }),
  out: runOut("The QA check started"),
})

const taskAqa = decision({
  action: "task.aqa",
  summary: "Run the task autotests (AQA)",
  flags: [
    { name: "external", type: "boolean", help: "A restart after the test environment is repaired" },
    { name: "self-check", type: "boolean", help: "Autotests with the “I check myself” method" },
  ],
  details: ["Refusals: autotests are off, the task is closed, work is already running (exit code 3). In --json: runId, kind."],
  examples: ["osina task aqa 3f9a1c07", "osina task aqa 3f9a1c07 --dry-run"],
  build: async (ctx, t) => {
    const external = flagBool(ctx.values, "external")
    const self = flagBool(ctx.values, "self-check")
    if (external && self) throw usageError("--external and --self-check cannot be combined", "task aqa")
    return {
      action: "task.aqa",
      params: taskParam(t),
      body: external ? { retry: "external" } : self ? { retry: "self_check_aqa" } : {},
      what: `Run the autotests of task #${short(t.taskId ?? "")}`,
      after: ["AQA will write and run autotests by the criteria"],
    }
  },
  out: runOut("The autotests started"),
})

// ── Покрытие автотестами ────────────────────────────────────────────────

const coverageView: Command = {
  words: ["task", "coverage", "view"],
  summary: "Criterion autotest coverage: what is covered and where “I will do…” is promised",
  flags: [TASK_FLAG, PROJECT_FLAG],
  args: "<task>",
  maxPositionals: 1,
  action: "task.coverage.view",
  details: () => [levelLine("read", false), "To mark “Done” on a criterion: osina task coverage done <task> --criterion <id>.", "In --json: rows, decisions, covered, total."].join("\n"),
  examples: ["osina task coverage view 3f9a1c07"],
  run: async (ctx) => {
    const t = await openTarget(ctx, "task coverage view", undefined)
    const b = obj(await readPinned(sessOf(t), "task.coverage.view", taskParam(t)))
    if (ctx.out.json) {
      pinnedJson(ctx, COVERAGE_VIEW, b)
      return EXIT.ok
    }
    const decisions = arr(b.decisions).map(obj)
    ctx.out.data(
      [
        `Covered by autotests: ${num(b.covered) ?? "?"} of ${num(b.total) ?? "?"}.`,
        ...arr(b.rows)
          .map(obj)
          .map((r) => {
            const d = decisions.find((x) => x.criterionId === r.criterionId)
            const mark = r.state === "covered" ? "covered" : d?.decision === "human_action" ? (d.doneAt === null || d.doneAt === undefined ? "“I will do…” without “Done”" : "“Done”") : "not covered"
            return `  ${str(r.ref) ?? "?"} [${mark}] (id ${str(r.criterionId) ?? "?"}) ${FOREIGN_MARK}${foreignInline(str(r.statement) ?? "")}`
          }),
      ].join("\n"),
    )
    return EXIT.ok
  },
}

const coverageDone = decision({
  action: "task.coverage.done",
  summary: "Mark “Done” on a criterion with an “I will do…” promise (unlocks “Approve” at Gate 4)",
  flags: [{ name: "criterion", type: "string", value: "<id>", help: "Criterion (an id from osina task coverage view)" }],
  details: ["After the mark AQA adds the tests, then Gate 4. In --json: rerun (started | no-tests-pr | null)."],
  examples: ["osina task coverage done 3f9a1c07 --criterion 5d2e0b1a-0000-4000-8000-000000000001 --expect <state-token> --yes"],
  build: async (ctx, t) => {
    const criterion = flagString(ctx.values, "criterion")
    if (criterion === undefined || criterion === "") throw usageError("--criterion <id> is required (from osina task coverage view)", "task coverage done", "missing-param")
    return {
      action: "task.coverage.done",
      params: new Map([["task", t.taskId ?? ""], ["criterion", criterion]]),
      body: {},
      what: `Mark “Done” on criterion ${short(criterion)}`,
      after: ["AQA adds the tests by the mark, then Gate 4"],
    }
  },
  out: (ctx, t, body) => print(ctx, { rerun: str(obj(body).rerun)?.replace(/_/g, "-") ?? null }, ["Marked “Done”.", waitHint(t)]),
})

const CRITERION_ID_FLAG: FlagSpec = { name: "criterion", type: "string", value: "<id>", help: "Criterion (an id from osina task coverage view)" }

const criterionOf = (ctx: Ctx, command: string, from: string): string => {
  const criterion = flagString(ctx.values, "criterion")
  if (criterion === undefined || criterion === "") throw usageError(`--criterion <id> is required (from ${from})`, command, "missing-param")
  return criterion
}

const coverageDecide = decision({
  action: "task.coverage.decide",
  summary: "Decide on a criterion autotests do not cover: leave it as is or promise “I will do…”",
  flags: [
    CRITERION_ID_FLAG,
    { name: "leave", type: "boolean", help: "“Leave as is”: the criterion stays without an autotest" },
    { name: "will-do", type: "string", value: "<what you will do>", help: "“I will do…”: what the person will do to cover the criterion" },
  ],
  details: [
    "The buttons of the coverage card at Gate 4. Exactly one of --leave and --will-do. After “I will do…” Gate 4 waits for “Done”: osina task coverage done.",
    "Already covered: exit code 3 coverage-not-uncovered. In --json: taskId, criterionId, decision (leave | human-action).",
  ],
  examples: [
    "osina task coverage decide 3f9a1c07 --criterion 5d2e0b1a-0000-4000-8000-000000000001 --leave --dry-run",
    'osina task coverage decide 3f9a1c07 --criterion 5d2e0b1a-0000-4000-8000-000000000001 --will-do "I will add an end-to-end test for the form" --expect <state-token> --yes',
  ],
  build: async (ctx, t) => {
    const criterion = criterionOf(ctx, "task coverage decide", "osina task coverage view")
    const leave = flagBool(ctx.values, "leave")
    const note = flagString(ctx.values, "will-do")?.trim()
    if (leave === (note !== undefined)) throw usageError("Choose one: --leave or --will-do \"<what you will do>\"", "task coverage decide", "missing-param")
    if (note === "") throw usageError("--will-do needs the text of what you will do", "task coverage decide", "missing-param")
    return {
      action: "task.coverage.decide",
      params: new Map([["task", t.taskId ?? ""], ["criterion", criterion]]),
      body: note === undefined ? { decision: "leave" } : { decision: "human_action", note },
      what: note === undefined ? `Leave criterion ${short(criterion)} without an autotest` : `Promise “I will do…” on criterion ${short(criterion)} (${note.length} characters)`,
      after: [note === undefined ? "the criterion stays uncovered; Gate 4 can be decided" : "Gate 4 waits for “Done” on this criterion: osina task coverage done"],
    }
  },
  out: (ctx, t) => {
    const leave = flagBool(ctx.values, "leave")
    return print(ctx, { taskId: t.taskId, criterionId: flagString(ctx.values, "criterion") ?? null, decision: leave ? "leave" : "human-action" }, [leave ? "Left as is." : "“I will do…” recorded.", `See: osina task coverage view ${t.taskId ?? ""}`])
  },
})

// ── Способ «Проверяю сам»: отметка критерия и «Не ждать» ────────────────

const humanCheck = decision({
  action: "task.criterion.human-check",
  summary: "Mark a criterion “Matches” after checking it yourself (the “I check myself” way)",
  flags: [{ ...CRITERION_ID_FLAG, help: "Criterion (an id from osina contract view <task> --json)" }],
  details: [
    "The person checked the criterion on their own environment and it matches. The server takes only “Matches” here. “Does not match” is comments to the Developer that name the criterion: osina task review return <task> \"<what does not match>\" --criterion <id> on the “Your check is needed” card, osina task return <task> \"<what does not match>\" --criterion <id> at Gate 4.",
    "Only a criterion the person checks, on the current contract of an open task; otherwise the server refuses (exit code 3). In --json: criterionId, verdict.",
  ],
  examples: ["osina task criterion human-check 3f9a1c07 --criterion 5d2e0b1a-0000-4000-8000-000000000001 --dry-run"],
  build: async (ctx, t) => {
    const criterion = criterionOf(ctx, "task criterion human-check", "osina contract view <task> --json")
    return {
      action: "task.criterion.human-check",
      params: new Map([["criterion", criterion]]),
      body: { verdict: "ok" },
      what: `Mark criterion ${short(criterion)} of task #${short(t.taskId ?? "")} “Matches”`,
      after: ["the criterion counts as checked by the person"],
    }
  },
  out: (ctx, t, body) => print(ctx, { criterionId: str(obj(body).criterionId), verdict: "ok" }, ["Marked “Matches”.", waitHint(t)]),
})

const externalWaitCancel = decision({
  action: "task.external-wait-cancel",
  summary: "“Do not wait” for the test environment: stop waiting for the deployment",
  details: [
    "Waiting for the deployment ends: the check stops with “Retry the check” (osina task qa | aqa <task> --external). With “I check myself” the person checks right away, and the version on the environment is marked unconfirmed.",
    "Not waiting: exit code 3 external-wait-absent. In --json: taskId, kind (self-check-ready | null).",
  ],
  examples: ["osina task external-wait-cancel 3f9a1c07 --dry-run"],
  build: async (_ctx, t) => ({
    action: "task.external-wait-cancel",
    params: taskParam(t),
    body: {},
    what: `Stop waiting for the test environment for task #${short(t.taskId ?? "")}`,
    after: ["the check does not wait for the deployment any more"],
  }),
  out: (ctx, t, body) => {
    const kind = str(obj(body).kind)
    return print(ctx, { taskId: t.taskId, kind: kind?.replace(/_/g, "-") ?? null }, [kind === "self_check_ready" ? "Not waiting: check it yourself on your environment." : "Not waiting: the check is stopped.", `What the task needs now: osina task attention ${t.taskId ?? ""}`])
  },
})

// ── Команда на сервере (SSH), спор веток ────────────────────────────────

const sshRequestId = (ctx: Ctx, t: Target): string => {
  const requestId = flagString(ctx.values, "request") ?? t.attention?.refs.requestId ?? null
  if (requestId === null) throw new CliError({ code: "no-open-question", exit: EXIT.refused, message: "The task has no request to run a command on a remote host", next: `osina task attention ${t.taskId ?? ""}` })
  return requestId
}

/** Что видит решающий: куда, какая команда и зачем (чужой текст, оценка 4, п. 8). */
const sshShown = (t: Target): readonly { readonly label: string; readonly text: string }[] => {
  const c = t.attention?.sshCommand ?? null
  if (c === null) return []
  return [
    { label: "Remote host", text: c.serverLabel },
    ...(c.target === "" ? [] : [{ label: "Address", text: c.target }]),
    { label: "Command", text: c.command },
    ...(c.purpose === "" ? [] : [{ label: "Purpose", text: c.purpose }]),
  ]
}

const sshOut = (ctx: Ctx, t: Target, body: unknown): ExitCode =>
  print(ctx, { requestId: t.attention?.refs.requestId ?? null, status: str(obj(body).status) }, [`Command decision: ${str(obj(body).status) ?? "—"}.`, waitHint(t)])

const REQUEST_FLAG: FlagSpec = { name: "request", type: "string", value: "<id>", help: "Request (otherwise the one the task is waiting on)" }

const sshApprove = decision({
  action: "task.ssh-request.approve",
  summary: "Approve a command a role asks to run on a remote host (SSH)",
  flags: [REQUEST_FLAG],
  details: ["The command will run on the project's remote host (SSH), not on the Osina server. The command and its purpose are shown by osina task attention (and in the dry run). To refuse: osina task ssh-request deny.", "In --json: requestId, status."],
  examples: ["osina task ssh-request approve 3f9a1c07 --dry-run"],
  build: async (ctx, t) => ({
    action: "task.ssh-request.approve",
    params: new Map([["request", sshRequestId(ctx, t)]]),
    body: { decision: "approve" },
    what: "Approve the command on the remote host",
    after: ["the command will run on the project's remote host (SSH)"],
    shown: sshShown(t),
  }),
  out: sshOut,
})

const sshReturn = decision({
  action: "task.ssh-request.deny",
  summary: "Refuse a command a role asks to run on a remote host (SSH), with an explanation",
  args: '<task> "<why>"',
  maxPositionals: 2,
  flags: [REQUEST_FLAG, FROM_FILE_FLAG, NOT_SECRET_FLAG],
  details: ["The role gets the refusal with your “why” (required) and continues without this command.", "In --json: requestId, status."],
  examples: ['osina task ssh-request deny 3f9a1c07 "Do not touch production" --dry-run'],
  build: async (ctx, t) => {
    const comment = await remarksOf(ctx, "task ssh-request deny")
    if (comment === null) throw commentRequired("task ssh-request deny")
    return {
      action: "task.ssh-request.deny",
      params: new Map([["request", sshRequestId(ctx, t)]]),
      body: { decision: "reject", comment, ...(flagBool(ctx.values, "not-a-secret") ? { secretConfirmed: true } : {}) },
      what: `Refuse the command on the remote host (${comment.length} characters)`,
      after: ["the role gets the refusal and continues without this command"],
      shown: sshShown(t),
    }
  },
  out: sshOut,
})

const CONFLICT_FLAG: FlagSpec = { name: "conflict", type: "string", value: "<id>", help: "Conflict resolution (otherwise the one the task is waiting on)" }

/** Разрешение спора веток, которого ждёт задача (или `--conflict`). */
const conflictId = (ctx: Ctx, t: Target): string => {
  const id = flagString(ctx.values, "conflict") ?? t.attention?.refs.resolutionId ?? null
  if (id === null) throw new CliError({ code: "no-open-question", exit: EXIT.refused, message: "The task has no branch conflict waiting for approval", next: `osina task attention ${t.taskId ?? ""}` })
  return id
}

const conflictReturn = decision({
  action: "task.conflict.return",
  summary: "Send a role's branch conflict resolution back with comments: the role resolves it again",
  args: '<task> "<comments>"',
  maxPositionals: 2,
  flags: [CONFLICT_FLAG, FROM_FILE_FLAG, NOT_SECRET_FLAG],
  details: [
    "The role gets your comments (required) and resolves the conflict again; the next resolution comes back as a new card.",
    "To hand the conflict to the Developer instead: osina task conflict to-developer. To agree: osina task conflict approve.",
    "Text: the second argument or --from-file <file> (- reads stdin). In --json: conflictId.",
  ],
  examples: ['osina task conflict return 3f9a1c07 "Keep both changes in the config" --dry-run'],
  build: async (ctx, t) => {
    const comment = await remarksOf(ctx, "task conflict return")
    if (comment === null) throw commentRequired("task conflict return")
    return {
      action: "task.conflict.return",
      params: new Map([["conflict", conflictId(ctx, t)]]),
      body: { comment, ...(flagBool(ctx.values, "not-a-secret") ? { secretConfirmed: true } : {}) },
      what: `Send the branch conflict resolution back with comments (${comment.length} characters)`,
      after: ["the role resolves the conflict again with your comments"],
    }
  },
  out: (ctx, t) => print(ctx, { conflictId: t.attention?.refs.resolutionId ?? null }, ["The conflict resolution is sent back with your comments.", waitHint(t)]),
})

const conflictToDeveloper = decision({
  action: "task.conflict.to-developer",
  summary: "Hand a branch conflict to the Developer with an instruction: the Developer merges the fresh main branch in the task",
  args: '<task> "<instruction>"',
  maxPositionals: 2,
  flags: [CONFLICT_FLAG, FROM_FILE_FLAG, NOT_SECRET_FLAG],
  details: [
    "All open conflict cards of the task close; the Developer gets your instruction (required) and a fresh main branch in the task workspace.",
    "Text: the second argument or --from-file <file> (- reads stdin). In --json: conflictId.",
  ],
  examples: ['osina task conflict to-developer 3f9a1c07 "Rebase onto main and keep the new API" --dry-run'],
  build: async (ctx, t) => {
    const comment = await remarksOf(ctx, "task conflict to-developer")
    if (comment === null) throw commentRequired("task conflict to-developer")
    return {
      action: "task.conflict.to-developer",
      params: new Map([["conflict", conflictId(ctx, t)]]),
      body: { comment, ...(flagBool(ctx.values, "not-a-secret") ? { secretConfirmed: true } : {}) },
      what: `Hand the branch conflict to the Developer (${comment.length} characters of instruction)`,
      after: ["the Developer resolves the conflict in the task workspace"],
    }
  },
  out: (ctx, t) => print(ctx, { conflictId: t.attention?.refs.resolutionId ?? null }, ["The conflict is handed to the Developer.", waitHint(t)]),
})

const conflictApprove = decision({
  action: "task.conflict.approve",
  summary: "Agree with how a role resolved a branch conflict",
  flags: [CONFLICT_FLAG],
  details: ["To see the role's decision: osina task log <task>. To send it back: osina task conflict return; to hand it to the Developer: osina task conflict to-developer. In --json: conflictId, sha."],
  examples: ["osina task conflict approve 3f9a1c07 --dry-run"],
  build: async (ctx, t) => ({ action: "task.conflict.approve", params: new Map([["conflict", conflictId(ctx, t)]]), body: {}, what: "Agree with the branch conflict resolution", after: ["the conflict resolution goes to the PR branch"] }),
  out: (ctx, t, body) => print(ctx, { conflictId: t.attention?.refs.resolutionId ?? null, sha: str(obj(body).sha) }, ["The conflict resolution is accepted.", waitHint(t)]),
})

// ── Данные для проверки QA, программа и репозиторий вне договорённости ──

const qaSeedsOut = (ctx: Ctx, t: Target, body: unknown): ExitCode =>
  print(ctx, { state: str(obj(body).state) }, [`Answer sent (${str(obj(body).state) ?? "—"}).`, waitHint(t)])

const qaSeedsConfirm = decision({
  action: "task.qa-seeds.confirm",
  summary: "Confirm to QA that the check data exists on the test server",
  details: ["QA will continue checking the chosen test plan cases. To check without data: osina task qa-seeds skip; to say what is missing: osina task qa-seeds report-missing.", "In --json: state."],
  examples: ["osina task qa-seeds confirm 3f9a1c07 --dry-run"],
  build: async (_ctx, t) => ({ action: "task.qa-seeds.confirm", params: taskParam(t), body: { action: "confirm" }, what: "Confirm the QA check data", after: ["QA will continue the check"] }),
  out: qaSeedsOut,
})

const qaSeedsSkip = decision({
  action: "task.qa-seeds.skip",
  summary: "Tell QA to check without prepared data",
  details: ["QA will check the cases that have data; cases without data will be named unchecked at Gate 3.", "In --json: state."],
  examples: ["osina task qa-seeds skip 3f9a1c07 --dry-run"],
  build: async (_ctx, t) => ({ action: "task.qa-seeds.skip", params: taskParam(t), body: { action: "skip" }, what: "Check without prepared data", after: ["QA will continue the check without the missing data"] }),
  out: qaSeedsOut,
})

const qaSeedsMissing = decision({
  action: "task.qa-seeds.report-missing",
  summary: "Tell QA which check data is missing",
  flags: [{ name: "seed", type: "string", multiple: true, value: "<what is missing>", help: "Which data is missing (required, may be repeated)" }],
  details: ["QA will learn which data is missing and say what to do.", "In --json: state (missing)."],
  examples: ['osina task qa-seeds report-missing 3f9a1c07 --seed "A test buyer with a card" --dry-run'],
  build: async (ctx, t) => {
    const seeds = flagList(ctx.values, "seed").map((x) => x.trim()).filter((x) => x !== "")
    if (seeds.length === 0) throw usageError("At least one --seed is required", "task qa-seeds report-missing", "missing-param")
    return { action: "task.qa-seeds.report-missing", params: taskParam(t), body: { action: "missing", seeds }, what: `Tell QA what is missing (${seeds.length})`, after: ["QA will learn which data is missing and say what to do"] }
  },
  out: qaSeedsOut,
})

/** Решение по карточке «вне договорённости» одним глаголом: тело `{<поле>: id, decision}`. */
const cardChoice = (action: string, flag: FlagSpec, field: string, decision_: string, summary: string, after: string): Command => {
  const name = action.split(".").join(" ")
  return decision({
    action,
    summary,
    flags: [flag],
    details: [after, `--${flag.name} comes from the osina task attention hint (a card in the feed). In --json: taskId, decision.`],
    examples: [`osina ${name} 3f9a1c07 --${flag.name} 5d2e0b1a-0000-4000-8000-000000000001 --dry-run`],
    build: async (ctx, t) => {
      const id = flagString(ctx.values, flag.name)
      if (id === undefined || id === "") throw usageError(`--${flag.name} <id> is required (from the osina task attention hint)`, name, "missing-param")
      return { action, params: taskParam(t), body: { [field]: id, decision: decision_ }, what: summary, after: [after] }
    },
    out: (ctx, t, body) => print(ctx, { taskId: t.taskId, decision: str(obj(body).decision) }, [`Decision recorded: ${str(obj(body).decision) ?? "—"}.`, waitHint(t)]),
  })
}

const PROGRAM_FLAG: FlagSpec = { name: "program", type: "string", value: "<id>", help: "The program from the “changed outside the contract” card" }
const REPO_FLAG: FlagSpec = { name: "repo", type: "string", value: "<id>", help: "The repository from the “will not be published” card" }

const programDriftAdd = cardChoice("task.program-drift.add", PROGRAM_FLAG, "programId", "added", "Include the program change in the task", "the program change becomes part of the task")
const programDriftKeep = cardChoice("task.program-drift.keep", PROGRAM_FLAG, "programId", "kept", "Keep the program as it was (the change is not part of the task)", "the program stays as it was")
const repoUnpublishedKeep = cardChoice("task.repo-unpublished.keep", REPO_FLAG, "repositoryId", "kept", "Keep the unpublished changes in the workspace", "the changes stay in the workspace")
const repoUnpublishedDiscard = cardChoice("task.repo-unpublished.discard", REPO_FLAG, "repositoryId", "discarded", "Discard the changes in the additional repository", "the changes in the additional repository are discarded")

// ── Закрытая задача: PR и откат ─────────────────────────────────────────

/**
 * Простая кнопка по задаче. `closes` — после неё задача закрыта: ждать нечего
 * (`task wait` ответил бы кодом 14), подсказка — посмотреть задачу (Д24).
 */
const simpleTask = (action: string, summary: string, after: string, done: string, closes = false): Command =>
  decision({
    action,
    summary,
    details: [after],
    examples: [`osina ${action.split(".").join(" ")} 3f9a1c07 --dry-run`],
    build: async (_ctx, t) => ({ action, params: taskParam(t), body: {}, what: summary, after: [after] }),
    out: (ctx, t, body) => {
      const b = obj(body)
      return print(ctx, { taskId: t.taskId, outcome: str(b.outcome), runId: str(obj(b.run).id) }, [done, closes ? viewHint(t) : waitHint(t)])
    },
  })

/** Задача закрыта — ждать нечего: посмотреть её. */
const viewHint = (t: Target): string => (t.taskId === null ? "" : `See: osina task view ${t.taskId}`)

const closePrs = simpleTask("task.close-prs", "Close the PRs of a closed task that GitHub did not close itself", "the remaining PRs of the closed task close without merging", "The remaining PRs are closed.", true)
// ── Гейт 1 нового круга: PR прошлого круга (Д17) ────────────────────────

const closeRoundPrs = decision({
  action: "task.close-round-prs",
  summary: "Close the previous round PRs without merging, so the new contract can be approved at Gate 1",
  hot: true,
  details: [
    "When: after “Does not match” (or another return) the Manager brought a new contract version, but a PR of the previous round is still open;",
    "the server does not approve the new contract while it is open (exit code 3 previous-round-pr-open). The other way out is to merge that PR: osina pr merge <task> --pr <id>.",
    "Closes on GitHub, without merging, every open code PR of the task that belongs to an earlier contract; the new round's work starts from the main branch.",
    "Nothing to close: exit code 3 previous-round-nothing; a PR is being published or merged, or a role is working: exit code 3 task-prs-busy; GitHub did not close all: exit code 5.",
    "Request: POST /api/cli/v1/task.close-round-prs. In --json: taskId, closed (how many PRs were closed).",
  ],
  examples: ["osina task close-round-prs 3f9a1c07 --dry-run", "osina task close-round-prs 3f9a1c07 --expect <state-token> --yes"],
  build: async (_ctx, t) => {
    const prs = arr(obj(await readPinned(sessOf(t), "pr.view", taskParam(t))).pullRequests).map(obj)
    const open = prs.filter((p) => (str(p.kind) ?? "code") === "code" && p.reviewStatus !== "merged" && p.reviewStatus !== "closed")
    return {
      action: "task.close-round-prs",
      params: taskParam(t),
      body: {},
      what: `Close the previous round PRs of task #${short(t.taskId ?? "")} without merging`,
      after: ["the PRs close on GitHub without merging; their changes do not reach the main branch", "then the new contract can be approved: osina contract approve"],
      facts: { openPrs: open.map((p) => ({ id: str(p.id), number: num(p.number) })) },
    }
  },
  out: (ctx, t, body) => {
    const closed = num(obj(body).closed) ?? 0
    return print(ctx, { taskId: t.taskId, closed }, [
      `Closed without merging: ${closed} ${closed === 1 ? "PR" : "PRs"} of the previous round. Now the new contract can be approved.`,
      `What the task needs now: osina task attention ${t.taskId ?? ""}`,
    ])
  },
})

const revertClose = simpleTask("task.revert-close", "The revert is merged: close the task", "the task closes after the merged revert", "The task is closed after the revert.", true)
/** Ожидание «Откатить влитое» словами: почему откат ещё не заведён (`RevertMergedOutcome.waiting`). */
const REVERT_WAIT_WORD: Readonly<Record<string, string>> = {
  merge: "a PR is being merged right now",
  busy: "the system is busy with the task's PRs",
  monitor: "GitHub merged a PR, and the system has not seen it yet",
  github: "GitHub did not answer",
  run: "a role is still stopping",
}

const revertMerged = decision({
  action: "task.revert-merged",
  summary: "Revert what is already merged (the PR set revert stopped halfway)",
  details: [
    "The unmerged PRs of the task close on GitHub, and the merged ones get revert PRs. Then the revert goes as usual: its checks, then merge it (osina pr merge) or cancel it (osina task revert-cancel).",
    "The server answers: created (exit code 0); waiting with a reason (exit code 0: the system finishes it on its own, the task feed shows when); stopped with a reason (exit code 3 revert-stopped: the revert cannot start; the feed has a card). Nothing is partly merged: exit code 3 revert-not-partial.",
    "In --json: taskId, state (created | waiting | stopped), code.",
  ],
  examples: ["osina task revert-merged 3f9a1c07 --dry-run"],
  build: async (_ctx, t) => ({
    action: "task.revert-merged",
    params: taskParam(t),
    body: {},
    what: "Revert what is already merged",
    after: ["the unmerged PRs of the task close on GitHub, and the merged ones get revert PRs"],
  }),
  out: (ctx, t, body) => {
    const b = obj(body)
    const state = str(b.state) ?? "created"
    const code = str(b.code)
    if (state === "stopped") {
      throw new CliError({
        code: "revert-stopped",
        exit: EXIT.refused,
        message: `The revert of what is merged cannot start${code === null ? "" : ` (${code})`}; the task feed has a card`,
        next: `What the task needs now: osina task attention ${t.taskId ?? ""}`,
        details: { state, code },
      })
    }
    return print(ctx, { taskId: t.taskId, state, code }, [
      state === "waiting" ? `Reverting what is merged is waiting: ${(code === null ? null : REVERT_WAIT_WORD[code]) ?? code ?? "the system finishes it on its own"}.` : "Reverting what is merged started: the revert PRs are opened.",
      waitHint(t),
    ])
  },
})
const testsMerge = simpleTask("task.tests-pr.merge", "Merge the task's autotests PR", "the autotests PR is merged into the main branch", "Autotests PR: merge sent.")
const testsRerun = simpleTask("task.tests-pr.rerun", "Run the task autotests again", "AQA will run the autotests again", "The autotests started again.")
const testsClose = simpleTask("task.tests-pr.close", "Close the autotests PR without merging", "the autotests PR closes without merging", "The autotests PR is closed.")
const testsRetryTransfer = simpleTask("task.tests-pr.retry-transfer", "Retry moving the autotests into the PR", "moving the autotests is retried", "Moving the autotests retried.")
const testsConfirmData = simpleTask(
  "task.tests-pr.confirm-test-data",
  "“This is test data, move it”: confirm that the autotests hold no real secrets",
  "the autotests move into the PR as is",
  "Confirmed: the move continues.",
)

/** Ручные команды решений и кнопок карточек (ревью дизайна 08.12). */
export const DECISION_COMMANDS: readonly Command[] = [
  taskReturn,
  reviewView,
  reviewApprove,
  reviewReturn,
  reviewClose,
  budgetExtend,
  failureToManager,
  failureToDeveloper,
  liftCallBudget,
  failurePublish,
  taskQa,
  taskAqa,
  coverageView,
  coverageDone,
  coverageDecide,
  humanCheck,
  externalWaitCancel,
  sshApprove,
  sshReturn,
  conflictReturn,
  conflictToDeveloper,
  conflictApprove,
  qaSeedsConfirm,
  qaSeedsSkip,
  qaSeedsMissing,
  programDriftAdd,
  programDriftKeep,
  repoUnpublishedKeep,
  repoUnpublishedDiscard,
  closePrs,
  closeRoundPrs,
  revertClose,
  revertMerged,
  testsMerge,
  testsRerun,
  testsClose,
  testsRetryTransfer,
  testsConfirmData,
]
