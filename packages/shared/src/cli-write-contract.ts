/**
 * ЗАПИСЬ КЛЮЧОМ: ЗАЩИТА ОТ ПОВТОРОВ И ЗАКРЕПЛЁННЫЙ ВИД ОТВЕТА (ALL-73, срез С5).
 *
 * Для читателя-аналитика. Агент человека ставит задачи, пишет в ленту и
 * останавливает работу программой `osina`. Связь может оборваться в момент,
 * когда сервер уже сделал дело, а ответ не дошёл. Чтобы повтор не завёл вторую
 * задачу и не отправил сообщение дважды, программа к каждой записи прикладывает
 * МЕТКУ ПОВТОРА (заголовок `Idempotency-Key`): тот же запрос с той же меткой
 * сервер не выполняет второй раз, а возвращает сохранённый исход первого.
 * Устройство на сервере — `packages/server/src/cli-idempotency.ts`, контракт
 * для программы — `docs/osina-cli.md`, раздел «Защита от повторов (С5)».
 *
 * Здесь же — закреплённый вид ответа горячих действий записи `task.create`,
 * `task.say`/`task.answer`, `task.stop`: сервер сверяет ответ на выходе, а
 * программа той же функцией у себя (правило описаний — как у чтения: лишние
 * поля можно, пропавшее или не того типа — расхождение).
 */

/** Заголовок метки повтора (как у Stripe и черновика IETF). */
export const CLI_IDEMPOTENCY_HEADER = "idempotency-key"

/** Заголовок ответа, отданного из сохранённого исхода, а не выполнением. */
export const CLI_IDEMPOTENT_REPLAY_HEADER = "idempotent-replayed"

/** Заголовок ответа ключу: сервер понимает метки повтора — повторять запись с меткой безопасно. */
export const CLI_IDEMPOTENCY_SUPPORTED_HEADER = "idempotency-supported"

/** Заголовок ответа: метка не применялась (тело не JSON или ручка загрузки файла). */
export const CLI_IDEMPOTENCY_IGNORED_HEADER = "idempotency-ignored"

/** Вид метки: 8–200 знаков латиницы, цифр и `_ . : -` (UUID подходит). */
export const CLI_IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_.:-]{8,200}$/

/** Сколько часов сервер помнит исход по метке. */
export const CLI_IDEMPOTENCY_TTL_HOURS = 24

// ── Закреплённый вид ответа ──────────────────────────────────────────────

type Check = (body: unknown) => readonly string[]

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === "object" && v !== null && !Array.isArray(v)

const want = (path: string, v: unknown, type: "string" | "number" | "boolean", optional = false): string[] =>
  (optional && (v === undefined || v === null)) || typeof v === type ? [] : [`${path}: expected ${type}${optional ? "?" : ""}`]

const at = (o: unknown, k: string): unknown => (isObj(o) ? o[k] : undefined)

/** Запись ленты в ответе «написать»: сама запись `RunMessage`; у вставшей в очередь — `queued: true`. */
const sayCheck: Check = (body) =>
  isObj(body)
    ? [...want("id", body.id, "string"), ...want("seq", body.seq, "number"), ...want("createdAt", body.createdAt, "string"), ...want("queued", body.queued, "boolean", true)]
    : ["expected a feed entry object"]

/** Описания ответа горячих действий записи; подключены к `CLI_RESPONSE_CHECKS`. */
export const CLI_WRITE_RESPONSE_CHECKS: Readonly<Record<string, Check>> = {
  "task.create": (body) => {
    const task = at(body, "task")
    const run = at(body, "run")
    return [
      ...(isObj(task) ? [] : ["task: expected an object"]),
      ...want("task.id", at(task, "id"), "string"),
      ...want("task.title", at(task, "title"), "string"),
      ...want("task.mode", at(task, "mode"), "string"),
      ...want("task.createdAt", at(task, "createdAt"), "string"),
      ...(isObj(run) ? [] : ["run: expected an object"]),
      ...want("run.id", at(run, "id"), "string"),
      ...want("run.status", at(run, "status"), "string"),
      ...want("reused", at(body, "reused"), "boolean"),
    ]
  },
  "task.say": sayCheck,
  "task.answer": sayCheck,
  "task.stop": (body) => [...(at(body, "ok") === true ? [] : ["ok: expected true"]), ...want("aborted", at(body, "aborted"), "number")],
}
