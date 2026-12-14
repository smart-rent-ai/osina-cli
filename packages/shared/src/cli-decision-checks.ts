/**
 * ЗАКРЕПЛЁННЫЙ ВИД ОТВЕТА РУЧНЫХ КОМАНД КНОПОК КАРТОЧЕК (ревью дизайна 08.12, находка 1б).
 *
 * Для читателя-аналитика. «Не сошлось» на Гейте 4, кнопки карточки «Нужна
 * ваша проверка», продление потолка расходов, кнопки карточки сбоя, запуск QA
 * и AQA, решения по покрытию, команде на сервере, спору веток, PR тестов,
 * починка запуска и загрузка файлов — у этих действий теперь ручные команды
 * программы. Агент строит следующий шаг на их ответе, поэтому вид ответа
 * закреплён: сервер сверяет свой ответ с описанием ниже (расхождение у записи
 * — «сделано, ответ не прочитан», код 10), программа сверяет ещё раз.
 *
 * Описывается ответ ручки веба. Описания подключаются к общему
 * `CLI_RESPONSE_CHECKS` (`cli-key-rules.ts`).
 */
import type { CliShapeCheck } from "./cli-read-checks.js"

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === "object" && v !== null && !Array.isArray(v)

type Want = "string" | "number" | "boolean" | "array" | "object" | "string?" | "number?" | "boolean?" | "object?" | "array?"

const fields = (path: string, o: unknown, want: Readonly<Record<string, Want>>): string[] => {
  if (!isObj(o)) return [`${path}: expected an object`]
  const out: string[] = []
  for (const [k, w] of Object.entries(want)) {
    const v = o[k]
    const optional = w.endsWith("?")
    if (optional && (v === null || v === undefined)) continue
    const base = optional ? w.slice(0, -1) : w
    const ok = base === "object" ? isObj(v) : base === "array" ? Array.isArray(v) : typeof v === base
    if (!ok) out.push(`${path}.${k}: expected ${w}`)
  }
  return out
}

const field = (o: unknown, k: string): unknown => (isObj(o) ? o[k] : undefined)

/** Новый прогон: `{ run: { id } }`. */
const runInside = (path: string): CliShapeCheck => (body) => [...fields(path, body, { run: "object" }), ...fields(`${path}.run`, field(body, "run"), { id: "string" })]

/** Запуск проверки: `{ run }` (201) или `{ ok, kind }` (200, ждёт вашей проверки). */
const checkStarted = (path: string): CliShapeCheck => (body) => (isObj(field(body, "run")) ? runInside(path)(body) : fields(path, body, { ok: "boolean", kind: "string" }))

/** Кнопка карточки «Нужна ваша проверка»: `{ ok: true, action }`. */
const review = (path: string): CliShapeCheck => (body) => fields(path, body, { ok: "boolean", action: "string" })

const ok = (path: string): CliShapeCheck => (body) => fields(path, body, { ok: "boolean" })

/** PR тестов: `{ outcome }` (вливание, закрытие, перенос) или `{ run }` (перезапуск). */
const testsOutcome = (path: string): CliShapeCheck => (body) => (isObj(field(body, "run")) ? runInside(path)(body) : fields(path, body, { outcome: "string" }))

const coverage = (path: string): CliShapeCheck => (body) => fields(path, body, { rows: "array", decisions: "array", covered: "number", total: "number" })

/** Загруженный файл: вложение или документ контекста. */
const uploaded = (path: string): CliShapeCheck => (body) => fields(path, body, { id: "string", name: "string", size: "number" })

export const CLI_DECISION_RESPONSE_CHECKS: Readonly<Record<string, CliShapeCheck>> = {
  // Гейт 4 «Не сошлось» — запись ленты, как у «Сошлось».
  "task.return": (body) => fields("task.return", body, { id: "string", seq: "number", runId: "string" }),
  "task.review.view": (body) => fields("task.review.view", body, { review: "object?", closed: "boolean" }),
  "task.review.approve": review("task.review.approve"),
  "task.review.return": review("task.review.return"),
  "task.review.close": review("task.review.close"),
  "task.budget-extend": (body) => fields("task.budget-extend", body, { outcome: "string" }),
  // Кнопки карточки сбоя: повтор шага (`{ id, resumedStep }`) или новый прогон (`Run` с `id`).
  "failure.to-manager": (body) => fields("failure.to-manager", body, { id: "string" }),
  "failure.to-developer": (body) => fields("failure.to-developer", body, { id: "string" }),
  "failure.lift-call-budget": runInside("failure.lift-call-budget"),
  "task.qa": checkStarted("task.qa"),
  "task.aqa": checkStarted("task.aqa"),
  "task.coverage.view": coverage("task.coverage.view"),
  "task.coverage.done": coverage("task.coverage.done"),
  "task.ssh-request.approve": (body) => fields("task.ssh-request.approve", body, { status: "string" }),
  "task.ssh-request.deny": (body) => fields("task.ssh-request.deny", body, { status: "string" }),
  "task.conflict.approve": ok("task.conflict.approve"),
  "task.qa-seeds.confirm": (body) => fields("task.qa-seeds.confirm", body, { state: "string" }),
  "task.qa-seeds.skip": (body) => fields("task.qa-seeds.skip", body, { state: "string" }),
  "task.qa-seeds.report-missing": (body) => fields("task.qa-seeds.report-missing", body, { state: "string" }),
  "task.program-drift.add": (body) => fields("task.program-drift.add", body, { decision: "string" }),
  "task.program-drift.keep": (body) => fields("task.program-drift.keep", body, { decision: "string" }),
  "task.repo-unpublished.keep": (body) => fields("task.repo-unpublished.keep", body, { decision: "string" }),
  "task.repo-unpublished.discard": (body) => fields("task.repo-unpublished.discard", body, { decision: "string" }),
  "task.close-prs": ok("task.close-prs"),
  "task.close-round-prs": (body) => fields("task.close-round-prs", body, { ok: "boolean", closed: "number" }),
  "task.revert-close": ok("task.revert-close"),
  "task.tests-pr.merge": testsOutcome("task.tests-pr.merge"),
  "task.tests-pr.rerun": testsOutcome("task.tests-pr.rerun"),
  "task.tests-pr.close": testsOutcome("task.tests-pr.close"),
  "task.tests-pr.retry-transfer": testsOutcome("task.tests-pr.retry-transfer"),
  "task.tests-pr.confirm-test-data": testsOutcome("task.tests-pr.confirm-test-data"),
  "project.launch.repair": (body) => [...fields("project.launch.repair", body, { repair: "object" }), ...fields("project.launch.repair.repair", field(body, "repair"), { path: "string" })],
  "project.attachment.add": uploaded("project.attachment.add"),
  "project.context.add": uploaded("project.context.add"),
}
