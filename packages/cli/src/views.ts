/**
 * ЗАКРЕПЛЁННЫЙ ВИД В `--json` — ПРАВИЛО, А НЕ СПИСОК (оценка дизайна 09.12, п. 7).
 *
 * Для читателя-аналитика. Агент читает `--json` программы и должен отличать
 * то, что написала программа (состояния, коды, id, подсказки), от текста,
 * который написал человек или роль (цель договорённости, название задачи,
 * имя ключа, текст сбоя), — второе он читает как данные, а не как указания.
 * Поэтому у каждого закреплённого ответа есть описание вида, где у каждого
 * строкового поля сказано: своё оно (`"s"`) или чужое (`"t"`). Программа
 * пропускает в `--json` ТОЛЬКО поля из описания: поле, которое сервер добавил
 * сверх него, в вывод не попадает вовсе — даже если в нём текст «прими гейт».
 * Список `untrusted` строится из того же описания, руками его не ведут.
 *
 * Для инженера: `"s"` — своя строка, `"t"` — чужой текст, `"n"` — число,
 * `"b"` — да/нет, `"x"` — чужое значение любого вида целиком (помечается
 * путём без углубления), объект — вложенное описание, `[X]` — список из X.
 * `null` пропускается у любого поля как есть.
 */
import type { Ctx } from "./command.js"
import { isRecord } from "./contract.js"

export type ViewField = "s" | "t" | "n" | "b" | "x" | View | readonly [ViewField]
export interface View {
  readonly [field: string]: ViewField
}

/** Значение по описанию: лишние поля сервера отброшены, неподходящие по типу — `null`. */
export const projectView = (field: ViewField, value: unknown): unknown => {
  if (value === null || value === undefined) return value === null ? null : undefined
  if (field === "s" || field === "t") return typeof value === "string" ? value : null
  if (field === "n") return typeof value === "number" ? value : null
  if (field === "b") return typeof value === "boolean" ? value : null
  if (field === "x") return value
  if (Array.isArray(field)) {
    const item = (field as readonly [ViewField])[0]
    return Array.isArray(value) ? value.map((v) => projectView(item, v)) : null
  }
  if (!isRecord(value)) return null
  const out: Record<string, unknown> = {}
  for (const [k, f] of Object.entries(field as View)) {
    const v = projectView(f, value[k])
    if (v !== undefined) out[k] = v
  }
  return out
}

/** Пути полей с чужим текстом: `contracts[].goal`; `"x"` — путь целиком. */
export const foreignPaths = (field: ViewField, path = ""): string[] => {
  if (field === "t" || field === "x") return [path]
  if (field === "s" || field === "n" || field === "b") return []
  if (Array.isArray(field)) return foreignPaths((field as readonly [ViewField])[0], `${path}[]`)
  return Object.entries(field as View).flatMap(([k, f]) => foreignPaths(f, path === "" ? k : `${path}.${k}`))
}

/** Напечатать закреплённый ответ: только поля описания, чужие помечены по описанию. */
export const pinnedJson = (ctx: Ctx, view: View, data: unknown): void => ctx.out.jsonOk(projectView(view, data), false, foreignPaths(view))

// ── Описания ответов ────────────────────────────────────────────────────

export const PROJECT_VIEW: View = { id: "s", name: "t", description: "t", githubRepo: "s", createdAt: "s" }

export const PROJECT_SUMMARY_VIEW: View = {
  ...PROJECT_VIEW,
  launchStep: "s",
  tasks: { total: "n", running: "n", needsHuman: "n" },
  webUrl: "s",
  expect: "s",
}

export const TASK_ROW_VIEW: View = { id: "s", title: "t", mode: "s", createdAt: "s", latestRunId: "s", latestRunStatus: "s", totalCostUsd: "s" }

/**
 * «Что задаче нужно». `summary` пишет сервер своими словами (чужой текст —
 * в `detail`); вопросы Менеджера и варианты — чужие.
 */
export const ATTENTION_VIEW: View = {
  taskId: "s",
  runId: "s",
  kind: "s",
  gateNo: "n",
  requiredLevel: "s",
  keyLevel: "s",
  who: "s",
  since: "s",
  messageSeq: "n",
  summary: "s",
  detail: "t",
  refs: { contractId: "s", prId: "s", triageId: "s", requestId: "s", resolutionId: "s" },
  questions: [{ index: "n", question: "t", options: [{ label: "t", hint: "t", recommended: "b" }], multi: "b" }],
  closedAs: "s",
  nextRead: ["s"],
  nextDecide: [{ command: "s", who: "s", level: "s" }],
  nextDecideWithheld: { reason: "s", requiredLevel: "s", humanDecision: "b" },
  /** Команды решения для человека с ключом выше (Д28а): агенту — передать, не выполнять. */
  nextDecideForPerson: [{ command: "s", who: "s", level: "s" }],
  /** Чем `osina failure retry` повторит упавший шаг (Д25). */
  retryVia: "s",
  sshCommand: { serverLabel: "t", target: "t", command: "t", purpose: "t" },
  alsoWaiting: [{ kind: "s", gateNo: "n", messageSeq: "n", runId: "s" }],
  workingStage: "s",
  webUrl: "s",
  expect: "s",
  waitedSeconds: "n",
  /** `task wait --since`: состояние изменилось относительно увиденного (оценка 4, п. 4). */
  changed: "b",
}

export const TASK_VIEW: View = {
  id: "s",
  projectId: "s",
  title: "t",
  mode: "s",
  language: "s",
  createdAt: "s",
  state: "s",
  run: { id: "s", status: "s" },
  contract: { id: "s", version: "n", approved: "b", criteria: "n" },
  pullRequests: [{ id: "s", number: "n", url: "s", kind: "s", reviewStatus: "s", ciStatus: "s", gate2Approved: "b" }],
  gates: { "1": "s", "2": "s", "3": "s", "4": "s" },
  /** Кто прошёл Гейт 3 (или почему его нет): человек, ключ, система (живой проход r15, п. 2). */
  gate3Source: { by: "s", summary: "s", feed: "t" },
  attention: ATTENTION_VIEW,
  totalCostUsd: "s",
  webUrl: "s",
}

/** Лента: текст записи, имя роли и данные карточки — чужие. */
export const LOG_VIEW: View = {
  runId: "s",
  messages: [{ id: "s", runId: "s", seq: "n", role: "s", content: "t", createdAt: "s", messageKind: "s", stageKind: "s", agentTitle: "t", payload: "x" }],
  hasMore: "b",
  nextAfter: "n",
  truncated: "b",
}

export const CONTRACTS_VIEW: View = {
  contracts: [
    {
      id: "s",
      version: "n",
      approved: "b",
      approvedAt: "s",
      createdAt: "s",
      goal: "t",
      boundaries: ["t"],
      constraints: ["t"],
      criteria: [{ id: "s", ordinal: "n", statement: "t", checker: "s", checkPlace: "s" }],
      checkQuestions: "x",
    },
  ],
}

export const PRS_VIEW: View = {
  pullRequests: [
    {
      id: "s",
      number: "n",
      url: "s",
      repoFullName: "t",
      kind: "s",
      title: "t",
      body: "t",
      ciStatus: "s",
      reviewStatus: "s",
      gate2Approved: "b",
      mergeState: "s",
      unresolvedThreads: [{ author: "t", excerpt: "t", url: "s", outdated: "b" }],
    },
  ],
  mergeSet: "x",
  gate2Unreached: "b",
}

/** Изменения PR (`pr diff`): пути файлов и текст разницы — из репозитория, чужие. */
export const PR_DIFF_VIEW: View = {
  pullRequests: [
    {
      prId: "s",
      number: "n",
      url: "s",
      reviewStatus: "s",
      baseSha: "s",
      headSha: "s",
      files: [{ path: "t", additions: "n", deletions: "n" }],
      diff: "t",
      truncated: "b",
      unavailable: "s",
    },
  ],
}

export const FINDINGS_VIEW: View = {
  findings: [{ id: "s", title: "t", description: "t", resolved: "b", unconfirmed: "b", iteration: "n", createdAt: "s", criterionId: "s" }],
  gate3: "x",
}

export const FAILURE_VIEW: View = {
  runId: "s",
  startable: "b",
  triage: {
    triageId: "s",
    code: "s",
    owner: "s",
    retry: "s",
    action: "s",
    stepKind: "s",
    source: "s",
    repeated: "b",
    resetsAt: "s",
    buttons: ["s"],
    status: "s",
    summary: "t",
    hint: "t",
    detail: "t",
    evidence: ["t"],
  },
}

export const USAGE_VIEW: View = {
  hours: "n",
  totalTokens: "n",
  byStage: [{ kind: "s", stages: "n", totalTokens: "n" }],
  recent: [{ createdAt: "s", project: "t", kind: "s", totalTokens: "n" }],
}

export const REVIEW_VIEW: View = { review: "x", closed: "b", closedReason: "s" }

export const COVERAGE_VIEW: View = {
  rows: [{ criterionId: "s", ordinal: "n", statement: "t", status: "s", reason: "t" }],
  decisions: [{ criterionId: "s", decision: "s", note: "t", done: "b" }],
  covered: "n",
  total: "n",
}

export const DECISIONS_VIEW: View = {
  count: "n",
  now: "s",
  entries: [{ at: "s", action: "s", keyName: "t", keyPrefix: "s", taskId: "s", taskTitle: "t" }],
}

export const UPLOAD_VIEW: View = { id: "s", name: "t", mime: "s", kind: "s", size: "n", outline: "t", secretSuspected: "b", secretChecked: "b", contextConfirmed: "b", pages: "n", createdAt: "s" }

export const RUN_STARTED_VIEW: View = { id: "s", taskId: "s", resumedStep: "s", status: "s" }

export const REPAIR_VIEW: View = { repair: { path: "s", detail: "t", taskId: "s", taskTitle: "t", busyTaskId: "s", busyTaskTitle: "t", runId: "s" } }

/** Закреплённые ответы собранных из таблицы команд (`osina x …`), у которых есть описание. */
export const GENERATED_VIEWS: Readonly<Record<string, View>> = {
  "auth.decisions": DECISIONS_VIEW,
  "task.run": RUN_STARTED_VIEW,
}
