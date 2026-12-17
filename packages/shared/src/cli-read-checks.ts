/**
 * ЗАКРЕПЛЁННЫЙ ВИД ОТВЕТА ГОРЯЧИХ ДЕЙСТВИЙ ЧТЕНИЯ (ALL-73, срез С3).
 *
 * Для читателя-аналитика. Агент человека строит свою работу на полях ответа:
 * «какой прогон у задачи», «что ей нужно», «есть ли ещё записи в ленте». Если
 * сервер после обновления отдаст эти поля иначе, агент тихо сделает не то.
 * Поэтому у горячих действий чтения вид ответа закреплён: сервер на выходе
 * сверяет ответ с описанием ниже и при расхождении отвечает ошибкой
 * `cli-contract-drift` (программа — код 1), а не неверными данными. Ту же
 * проверку зовёт программа `osina` у себя.
 *
 * Правило описаний: лишние поля можно; пропавшее или не того типа —
 * расхождение. Закреплены только поля, перечисленные в справочнике
 * `docs/osina-cli-commands.md` (§3–§12) как «закреплённые».
 *
 * Описания подключаются к общему `CLI_RESPONSE_CHECKS` (`cli-key-rules.ts`).
 */
import { CLI_ATTENTION_KINDS, CLI_WHO } from "./cli-attention.js"

export type CliShapeCheck = (body: unknown) => readonly string[]

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === "object" && v !== null && !Array.isArray(v)

type Want = "string" | "number" | "boolean" | "string?" | "number?" | "boolean?" | "array" | "array?" | "object" | "object?"

/** Проверить поля объекта: `?` — может быть `null` или отсутствовать. */
const fields = (path: string, o: unknown, want: Readonly<Record<string, Want>>): string[] => {
  if (!isObj(o)) return [`${path}: expected an object`]
  const out: string[] = []
  for (const [k, w] of Object.entries(want)) {
    const v = o[k]
    const optional = w.endsWith("?")
    if (optional && (v === null || v === undefined)) continue
    const base = optional ? w.slice(0, -1) : w
    const ok = base === "array" ? Array.isArray(v) : base === "object" ? isObj(v) : typeof v === base
    if (!ok) out.push(`${path}.${k}: expected ${w}`)
  }
  return out
}

const each = (path: string, arr: unknown, check: (item: unknown, at: string) => string[]): string[] => {
  if (!Array.isArray(arr)) return [`${path}: expected an array`]
  return arr.flatMap((item, i) => check(item, `${path}[${i}]`))
}

const oneOf = (path: string, v: unknown, allowed: readonly string[]): string[] =>
  typeof v === "string" && allowed.includes(v) ? [] : [`${path}: expected one of ${allowed.join(" | ")}`]

const field = (o: unknown, k: string): unknown => (isObj(o) ? o[k] : undefined)

const PROJECT: Readonly<Record<string, Want>> = { id: "string", name: "string", description: "string", githubRepo: "string?", createdAt: "string" }

const attentionCheck = (body: unknown, path = "attention"): string[] => [
  ...fields(path, body, {
    taskId: "string",
    runId: "string?",
    kind: "string",
    gateNo: "number?",
    requiredLevel: "string?",
    keyLevel: "string?",
    who: "string?",
    since: "string?",
    messageSeq: "number?",
    summary: "string",
    detail: "string?",
    refs: "object",
    questions: "array?",
    closedAs: "string?",
    nextRead: "array",
    nextDecide: "array",
    // Скрытые от ключа команды решения (оценка 4, п. 1); у старого сервера поля нет.
    nextDecideWithheld: "object?",
    // Скрытые команды текстом для человека (r14, Д28а) и ручка повтора шага (Д25); у старого сервера полей нет.
    nextDecideForPerson: "array?",
    retryVia: "string?",
    // Команда на удалённом сервере (оценка 4, п. 8); у старого сервера поля нет.
    sshCommand: "object?",
    alsoWaiting: "array",
    webUrl: "string",
    // Отпечаток задачи для решений (`task.attention`; во вложенном `task.view` его нет).
    expect: "string?",
  }),
  ...oneOf(`${path}.kind`, field(body, "kind"), CLI_ATTENTION_KINDS),
  ...(field(body, "who") === null || field(body, "who") === undefined ? [] : oneOf(`${path}.who`, field(body, "who"), CLI_WHO)),
  ...each(`${path}.nextDecide`, field(body, "nextDecide") ?? [], (d, at) => [
    ...fields(at, d, { command: "string", who: "string", level: "string" }),
    ...oneOf(`${at}.who`, field(d, "who"), CLI_WHO),
  ]),
]

/** Описания ответов горячих действий чтения среза С3 — по стабильному имени. */
/** Ответ ручек ключа API OpenAI: значение ключа не отдаётся никогда. */
const openAiKeyCheck: CliShapeCheck = (body) =>
  fields("openaiKey", body, { set: "boolean", active: "boolean", keyHint: "string?", updatedAt: "string?" })

/** Ответ ручки поставщика ИИ проекта. */
const aiVendorCheck: CliShapeCheck = (body) => [
  ...fields("aiVendor", body, { openaiAvailable: "boolean", openaiPayable: "boolean", openaiStandPays: "boolean" }),
  ...oneOf("aiVendor.aiVendor", field(body, "aiVendor"), ["anthropic", "openai"]),
]

export const CLI_READ_RESPONSE_CHECKS: Readonly<Record<string, CliShapeCheck>> = {
  // `GET /api/projects` — массив `Project`.
  "project.list": (body) => each("projects", body, (p, at) => fields(at, p, PROJECT)),
  "project.view": (body) => [
    // `expect` — отпечаток проекта для решений по проекту; сервер кладёт его только ключу.
    ...fields("project", body, { ...PROJECT, launchStep: "string", tasks: "object", webUrl: "string", expect: "string?" }),
    ...oneOf("project.launchStep", field(body, "launchStep"), ["done", "pending", "declined", "broken", "off"]),
    ...fields("project.tasks", field(body, "tasks"), { total: "number", running: "number", needsHuman: "number" }),
  ],
  // `GET /api/projects/:id/tasks` — массив `Task`.
  "task.list": (body) =>
    each("tasks", body, (t, at) =>
      fields(at, t, { id: "string", title: "string", mode: "string", createdAt: "string", latestRunId: "string?", latestRunStatus: "string?", totalCostUsd: "string?" }),
    ),
  // `GET /api/task-lookup` — задачи по началу номера среди своих проектов (оценка 3, п. 14).
  "task.find": (body) => [
    ...fields("result", body, { tasks: "array" }),
    ...each("tasks", field(body, "tasks"), (t, at) => fields(at, t, { id: "string", projectId: "string", title: "string" })),
  ],
  "task.view": (body) => [
    ...fields("task", body, {
      id: "string",
      projectId: "string",
      title: "string",
      mode: "string",
      language: "string?",
      createdAt: "string",
      state: "string",
      run: "object?",
      contract: "object?",
      pullRequests: "array",
      gates: "object",
      attention: "object",
      totalCostUsd: "string?",
      webUrl: "string",
    }),
    ...oneOf("task.state", field(body, "state"), ["open", "accepted", "closed", "reverted"]),
    ...attentionCheck(field(body, "attention")),
  ],
  "task.attention": (body) => attentionCheck(body),
  // `GET /api/runs/:id/messages` — `{ messages, hasMore, nextAfter }`.
  "task.log": (body) => [
    ...fields("log", body, { messages: "array", hasMore: "boolean", nextAfter: "number" }),
    ...each("log.messages", field(body, "messages"), (m, at) =>
      fields(at, m, { id: "string", seq: "number", role: "string", content: "string", createdAt: "string", messageKind: "string?", stageKind: "string?", agentTitle: "string?" }),
    ),
  ],
  usage: (body) => [
    ...fields("usage", body, { hours: "number", totalTokens: "number", byStage: "array", recent: "array" }),
    ...each("usage.byStage", field(body, "byStage"), (r, at) => fields(at, r, { kind: "string", stages: "number", totalTokens: "number" })),
    ...each("usage.recent", field(body, "recent"), (r, at) => fields(at, r, { createdAt: "string", project: "string", kind: "string", totalTokens: "number" })),
  ],
  "contract.view": (body) => [
    ...fields("contract", body, { contracts: "array" }),
    ...each("contracts", field(body, "contracts"), (k, at) =>
      fields(at, k, { id: "string", version: "number", approved: "boolean", approvedAt: "string?", createdAt: "string", goal: "string", criteria: "array" }),
    ),
  ],
  "pr.view": (body) => [
    ...fields("pr", body, { pullRequests: "array" }),
    ...each("pullRequests", field(body, "pullRequests"), (p, at) =>
      fields(at, p, { id: "string", number: "number?", url: "string?", kind: "string", ciStatus: "string", reviewStatus: "string", gate2Approved: "boolean" }),
    ),
  ],
  "pr.diff": (body) => [
    ...fields("prDiff", body, { pullRequests: "array" }),
    ...each("pullRequests", field(body, "pullRequests"), (p, at) =>
      fields(at, p, { prId: "string", number: "number?", files: "array", diff: "string", truncated: "boolean", unavailable: "string?" }),
    ),
  ],
  // `gate3` — только при включённом решении по критериям; поле не закрепляется.
  "check.view": (body) => [
    ...fields("check", body, { findings: "array" }),
    ...each("findings", field(body, "findings"), (f, at) =>
      fields(at, f, { id: "string", title: "string", resolved: "boolean", unconfirmed: "boolean", iteration: "number", createdAt: "string" }),
    ),
  ],
  "failure.view": (body) => fields("failure", body, { runId: "string?", startable: "boolean", triage: "object?" }),
  // Поставщик ИИ и ключ API OpenAI (план `chatgpt-subscription`, срез 7):
  // экран решает по этим полям, можно ли выбрать OpenAI.
  "project.ai-vendor.view": aiVendorCheck,
  "project.ai-vendor.set": aiVendorCheck,
  "me.openai-key-view": (body) => [...openAiKeyCheck(body), ...fields("openaiKey", body, { openaiPayable: "boolean" })],
  "me.openai-key-set": openAiKeyCheck,
  "me.openai-key-remove": openAiKeyCheck,
  "project.openai.key-view": openAiKeyCheck,
  "project.openai.key-set": openAiKeyCheck,
  "project.openai.key-remove": openAiKeyCheck,
}
