/**
 * ЗАКРЕПЛЁННЫЙ ВИД ОТВЕТА ГОРЯЧИХ РЕШЕНИЙ: ГЕЙТЫ И СБОИ (ALL-73, срез С6).
 *
 * Для читателя-аналитика. Агент человека, принявший договорённость или PR
 * ключом, строит следующий шаг на ответе: «какой прогон начался», «влит ли
 * PR». Если сервер после обновления ответит иначе, агент не должен тихо
 * решить, что всё прошло. Поэтому у этих действий вид ответа закреплён: сервер
 * сверяет СВОЙ ответ (тот же, что видит веб) с описанием ниже. Расхождение у
 * записи — не отказ: действие уже сделано, ответ уходит как есть с заголовком
 * `X-Osina-Contract-Drift`, программа говорит «сделано, ответ не прочитан»
 * (код 10) и не повторяет.
 *
 * Описывается ответ ручки веба, а не вывод программы: программа сама
 * переводит его в свои поля (справочник `docs/osina-cli-commands.md` §7–§11).
 *
 * Описания подключаются к общему `CLI_RESPONSE_CHECKS` (`cli-key-rules.ts`).
 */
import type { CliShapeCheck } from "./cli-read-checks.js"

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === "object" && v !== null && !Array.isArray(v)

type Want = "string" | "number" | "boolean" | "string?" | "number?" | "boolean?" | "object" | "object?"

const fields = (path: string, o: unknown, want: Readonly<Record<string, Want>>): string[] => {
  if (!isObj(o)) return [`${path}: expected an object`]
  const out: string[] = []
  for (const [k, w] of Object.entries(want)) {
    const v = o[k]
    const optional = w.endsWith("?")
    if (optional && (v === null || v === undefined)) continue
    const base = optional ? w.slice(0, -1) : w
    const ok = base === "object" ? isObj(v) : typeof v === base
    if (!ok) out.push(`${path}.${k}: expected ${w}`)
  }
  return out
}

const field = (o: unknown, k: string): unknown => (isObj(o) ? o[k] : undefined)

/** Запись ленты (`RunMessage`): решение на гейте отвечает ею с кодом 201. */
const runMessage =
  (path: string): CliShapeCheck =>
  (body) =>
    fields(path, body, { id: "string", seq: "number", runId: "string" })

/** Повтор шага (`{ id, taskId, resumedStep }`) или новый прогон (`Run`) — у обоих есть `id`. */
const runStarted =
  (path: string): CliShapeCheck =>
  (body) =>
    fields(path, body, { id: "string", resumedStep: "string?" })

/** Описания ответов горячих решений среза С6 — по стабильному имени. */
export const CLI_GATE_RESPONSE_CHECKS: Readonly<Record<string, CliShapeCheck>> = {
  // Гейт 1: `{ contract, developerRunId, awaiting?, deferredUntilRoundEnd? }`.
  "contract.approve": (body) => [
    ...fields("contract.approve", body, { contract: "object", developerRunId: "string?", awaiting: "string?", deferredUntilRoundEnd: "boolean?" }),
    ...fields("contract.approve.contract", field(body, "contract"), { id: "string", approved: "boolean" }),
  ],
  "contract.return": runMessage("contract.return"),
  // Ответы о проверке: `{ developerRunId }` (null — разработка не началась сразу).
  "contract.answer": (body) => fields("contract.answer", body, { developerRunId: "string?" }),
  // Гейт 2: запись ленты (одобрение, ожидание остальных PR набора, замечания).
  "pr.approve": runMessage("pr.approve"),
  "pr.return": runMessage("pr.return"),
  // Вливание: `{ outcome, reason? }`, у набора — `{ outcome: "set_…", merged?, total?, holder? }`.
  "pr.merge": (body) => fields("pr.merge", body, { outcome: "string", reason: "string?", merged: "number?", total: "number?" }),
  // Гейт 3: запись ленты; при решении «перепроверить» — `{ run }`.
  "check.approve": (body) => (isObj(field(body, "run")) ? fields("check.approve.run", field(body, "run"), { id: "string" }) : runMessage("check.approve")(body)),
  "check.return": runMessage("check.return"),
  "check.decide": (body) => (isObj(field(body, "run")) ? fields("check.decide.run", field(body, "run"), { id: "string" }) : runMessage("check.decide")(body)),
  // Гейт 4: запись ленты; повтор («уже принята») стабильное имя переводит в отказ `already-decided`.
  "task.approve": runMessage("task.approve"),
  "task.verify": (body) => fields("task.verify", body, { runId: "string" }),
  "task.verify-close": (body) => fields("task.verify-close", body, { ok: "boolean" }),
  // Сбои.
  "failure.retry": runStarted("failure.retry"),
  "failure.fix": runStarted("failure.fix"),
  "failure.abandon": (body) => fields("failure.abandon", body, { prNumber: "number?" }),
  "failure.triage": (body) => fields("failure.triage", body, { triage: "object?" }),
}

// ── Второе имя строки — по телу запроса (ревью безопасности С6) ─────────

const bodyField = (body: unknown, k: string): unknown => (isObj(body) ? body[k] : undefined)

/**
 * ИМЯ → УСЛОВИЕ НА ТЕЛО. У строки таблицы с несколькими именами (одна ручка,
 * разные кнопки) имя должно совпадать с тем, что делает тело: `task.return`
 * с `outcome: "matched"` — это «Сошлось», а не возврат. Иначе агент получил бы
 * след решения с чужой подписью и без пометки «заявлено агентом». Вызов по
 * имени, которому тело не соответствует, сервер отвергает (400
 * `alias-body-mismatch`); след и сведение исходов считаются по телу.
 */
export const CLI_ALIAS_BODY: Readonly<Record<string, { readonly when: string; readonly test: (body: unknown) => boolean }>> = {
  "pr.approve": { when: 'outcome = "approved"', test: (b) => bodyField(b, "outcome") === "approved" },
  "pr.return": { when: 'outcome = "comments"', test: (b) => bodyField(b, "outcome") === "comments" },
  "check.approve": { when: 'outcome = "approved"', test: (b) => bodyField(b, "outcome") === "approved" },
  "check.decide": { when: 'outcome = "decisions"', test: (b) => bodyField(b, "outcome") === "decisions" },
  "check.return": { when: 'outcome = "comments"', test: (b) => bodyField(b, "outcome") === "comments" },
  "task.approve": { when: 'outcome = "matched"', test: (b) => bodyField(b, "outcome") === "matched" },
  "task.return": { when: 'outcome = "not_matched"', test: (b) => bodyField(b, "outcome") === "not_matched" },
  "task.review.approve": { when: 'action = "accept"', test: (b) => bodyField(b, "action") === "accept" },
  "task.review.return": { when: 'action = "fix"', test: (b) => bodyField(b, "action") === "fix" },
  "task.review.close": { when: 'action = "close"', test: (b) => bodyField(b, "action") === "close" },
  "failure.retry": { when: 'action = "retry"', test: (b) => bodyField(b, "action") === "retry" },
  "failure.to-manager": { when: 'action = "pm"', test: (b) => bodyField(b, "action") === "pm" },
  "failure.to-developer": { when: 'action = "developer"', test: (b) => bodyField(b, "action") === "developer" },
  // Поле `action` у этой ручки не читается: так слала старая программа (С2)
  // «Поручить Разработчику» — без отказа она начала бы новый ход.
  "task.ssh-request.approve": { when: 'decision = "approve"', test: (b) => bodyField(b, "decision") === "approve" },
  "task.ssh-request.deny": { when: 'decision = "reject"', test: (b) => bodyField(b, "decision") === "reject" },
  "task.program-drift.add": { when: 'decision = "added"', test: (b) => bodyField(b, "decision") === "added" },
  "task.program-drift.keep": { when: 'decision = "kept"', test: (b) => bodyField(b, "decision") === "kept" },
  "task.repo-unpublished.keep": { when: 'decision = "kept"', test: (b) => bodyField(b, "decision") === "kept" },
  "task.repo-unpublished.discard": { when: 'decision = "discarded"', test: (b) => bodyField(b, "decision") === "discarded" },
  "task.qa-seeds.confirm": { when: 'action = "ready" | "confirm"', test: (b) => bodyField(b, "action") === "ready" || bodyField(b, "action") === "confirm" },
  "task.qa-seeds.skip": { when: 'action = "skip"', test: (b) => bodyField(b, "action") === "skip" },
  "task.qa-seeds.report-missing": { when: 'action = "missing"', test: (b) => bodyField(b, "action") === "missing" },
  "task.run": { when: "no action field", test: (b) => bodyField(b, "action") === undefined },
  "failure.fix": { when: "stepOnly = true, no action field", test: (b) => bodyField(b, "stepOnly") === true && bodyField(b, "action") === undefined },
}

/** Строки с несколькими именами одного смысла: условие на тело не нужно (поимённо, с причиной). */
export const CLI_ALIAS_SAME_MEANING: Readonly<Record<string, string>> = {
  "task.say": "“write to the feed” and “answer the Manager” are the same message; its content tells them apart, not a field",
}

/** Имя действия по телу запроса: первое имя строки, чьё условие выполнено; иначе — основное. */
export const cliNameByBody = (names: readonly string[], body: unknown): string =>
  names.find((n) => CLI_ALIAS_BODY[n]?.test(body) === true) ?? names[0] ?? ""

/**
 * Решения, которые ключ по стабильному имени принимает только по виденному
 * (ревью безопасности С6): в строке запроса — `expect`, отпечаток «что задаче
 * нужно» (`cliDecisionExpect`); значение — код отказа, если задача изменилась.
 */
export const CLI_EXPECT_ACTIONS: Readonly<Record<string, string>> = {
  "contract.approve": "contract-changed",
  "contract.return": "contract-changed",
  "contract.answer": "check-changed",
  "check.approve": "check-changed",
  "check.return": "check-changed",
  "check.decide": "check-changed",
  "pr.approve": "pr-changed",
  "pr.return": "pr-changed",
  "pr.merge": "pr-changed",
  "task.approve": "task-changed",
}

/**
 * Код отказа «изменилось» для решения: прежние девять — свои коды
 * (`CLI_EXPECT_ACTIONS`), остальные — по тому, чем решение сверяется
 * (`task-changed` / `project-changed`). Один и тот же у сервера и программы.
 */
export const cliExpectChangedCode = (action: string, by: "task" | "project"): string =>
  CLI_EXPECT_ACTIONS[action] ?? (by === "project" ? "project-changed" : "task-changed")
