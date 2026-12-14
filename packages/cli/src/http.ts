/**
 * HTTP-клиент программы: ключ в `Authorization: Bearer`, версия программы в
 * заголовке, общий срок на запрос с повторами, автоповтор только для чтения.
 *
 * Чтение (GET) повторяется до 3 раз при 502/503/504 и обрыве сети. Запись не
 * повторяется никогда: сервер мог её выполнить. Что значит сбой записи:
 *  - соединение не установилось (отказ, DNS, TLS) — запрос не ушёл: код 5;
 *    срок вышел до соединения — код 6;
 *  - соединение было, а ответа нет (обрыв, вышел срок) или ответ 502/504
 *    (прокси не дождался сервера) — запрос мог дойти: код 10 «сделано, но
 *    ответ не прочитан»;
 *  - 503 — сервер отказал до выполнения (выкатка): код 5.
 * 429 `rate-limited` (частота ключа, С1б): чтение ждёт и повторяется ОДИН раз,
 * если сервер просит ждать не дольше `RATE_RETRY_MAX_SECONDS`; запись не
 * повторяется — код 5 с подсказкой «повторите через N с».
 * Переадресации не выполняются: ключ уходит только на адрес из настроек.
 *
 * Защита от повторов (С5): к каждой записи программа прикладывает метку
 * повтора — заголовок `Idempotency-Key` (`--idempotency-key` или новая
 * случайная на каждую запись). Сервер с той же меткой и тем же телом не
 * выполняет запись второй раз, а возвращает исход первой (заголовок
 * `Idempotent-Replayed`). Безопасно это только у сервера, который метки
 * понимает: он ставит `Idempotency-Supported: 1` на каждый ответ ключу.
 * Программа это запоминает (не видела ни одного ответа — спрашивает `whoami`
 * после сбоя). Сервер подтвердил — в отказ с кодом 10 кладётся метка и
 * подсказка «повторите с `--idempotency-key <метка>`»; до этого программа
 * сама повторяет запись, до 2 раз, той же меткой (флага `--retry` нет): при обрыве после отправки, 502/504
 * прокси, «метка ещё выполняется» (409) и отказах ДО выполнения
 * (`idempotency-unavailable`, `key-lookup-unavailable`). 503 от самой ручки не
 * повторяется: ручка могла начать дело. Не подтвердил — код 10 без совета
 * повторить.
 */
import { randomUUID } from "node:crypto"
import { CLI_IDEMPOTENCY_HEADER, CLI_IDEMPOTENCY_SUPPORTED_HEADER, CLI_IDEMPOTENT_REPLAY_HEADER } from "@self/shared"
import {
  authHeader,
  DRIFT_HEADER,
  isRecord,
  MAX_READ_RETRIES,
  RATE_RETRY_MAX_SECONDS,
  refusalFromResponse,
  retryAfterOf,
  RETRYABLE_STATUSES,
  VERSION_HEADER,
} from "./contract.js"
import { CliError, EXIT } from "./errors.js"
import { TransportError, type Io, type TransportResponse } from "./io.js"
import { CLI_VERSION } from "./version.js"

export interface HttpRequest {
  readonly method: string
  /** Путь с строкой запроса: `/api/cli/v1/task.list?project=…`. */
  readonly path: string
  /** Тело (уйдёт как JSON); `undefined` — без тела. */
  readonly body?: unknown
  /** Ключ; `null` — без ключа (например, проверка версии). */
  readonly token: string | null
  /** Метка повтора записи; не задана — `--idempotency-key` или новая случайная. */
  readonly idempotencyKey?: string
  /**
   * Загрузка файла (вложение, документ контекста): байты уходят телом как
   * есть, с типом и заголовками загрузки; `body` тогда не задаётся.
   */
  readonly upload?: { readonly bytes: Uint8Array; readonly contentType: string; readonly headers: Readonly<Record<string, string>> }
}

export interface HttpResponse {
  readonly status: number
  readonly contentType: string
  /** Разобранный JSON, текст или байты (не-текстовый ответ). `undefined` — пустой ответ. */
  readonly body: unknown
  /** Заголовок `X-Osina-Contract-Drift`: у записи ответ не совпал с закреплённым видом. */
  readonly drift: string | null
  /** Заголовок `Retry-After` (у 429) как есть; `null` — нет. */
  readonly retryAfter: string | null
  /** Ответ отдан из сохранённого исхода по метке повтора: запись второй раз не выполнялась. */
  readonly replayed?: boolean
}

export interface HttpClientOptions {
  readonly server: string
  /** Общий срок на запрос вместе с повторами. */
  readonly timeoutMs: number
  /** Метка повтора записей этого вызова (`--idempotency-key`). */
  readonly idempotencyKey?: string
  /**
   * Повторять запись той же меткой при обрыве и «повторите». По умолчанию —
   * да (оценка 3, п. 16: флага `--retry` нет — сервер по метке не выполнит
   * запись дважды); `false` — только в тестах одного запроса.
   */
  readonly retryWrites?: boolean
}

/** Сколько раз запись повторяется той же меткой сама. */
export const WRITE_RETRIES = 2

/** Ответы, после которых запись могла выполниться: прокси не дождался сервера. */
const WRITE_MAYBE_DONE_STATUSES: ReadonlySet<number> = new Set([502, 504])

const decodeBody = (res: TransportResponse): { contentType: string; body: unknown } => {
  const { contentType } = res
  const buf = res.body
  if (buf.byteLength === 0) return { contentType, body: undefined }
  if (contentType.includes("json")) {
    const text = new TextDecoder().decode(buf)
    try {
      return { contentType, body: JSON.parse(text) }
    } catch {
      return { contentType, body: text }
    }
  }
  if (contentType === "" || contentType.startsWith("text/")) return { contentType, body: new TextDecoder().decode(buf) }
  return { contentType, body: buf }
}

/** Сервер кодирует расхождения в заголовке (`encodeURIComponent`): там только ASCII. */
const decodeHeader = (v: string): string => {
  try {
    return decodeURIComponent(v)
  } catch {
    return v
  }
}

export class HttpClient {
  /** Понимает ли сервер метки повтора (`Idempotency-Supported`); `null` — ещё не видели ответа. */
  private idempotencySupported: boolean | null = null

  constructor(
    private readonly io: Io,
    private readonly opts: HttpClientOptions,
    /** Сообщение о повторе (stderr). */
    private readonly onRetry: (text: string) => void = () => {},
  ) {}

  get server(): string {
    return this.opts.server
  }

  /** Запрос без разбора отказа: вернёт ответ с любым статусом. */
  async raw(req: HttpRequest): Promise<HttpResponse> {
    const isRead = req.method === "GET" || req.method === "HEAD"
    const deadline = Date.now() + this.opts.timeoutMs
    const headers: Record<string, string> = {
      accept: "application/json",
      "user-agent": `osina/${CLI_VERSION} (node ${process.versions.node}; ${this.io.platform})`,
      [VERSION_HEADER]: CLI_VERSION,
      ...(req.token === null ? {} : authHeader(req.token)),
      ...(isRead || req.idempotencyKey === undefined ? {} : { [CLI_IDEMPOTENCY_HEADER]: req.idempotencyKey }),
    }
    let payload: string | Uint8Array | undefined
    if (req.upload !== undefined) {
      Object.assign(headers, req.upload.headers, { "content-type": req.upload.contentType })
      payload = req.upload.bytes
    } else if (req.body !== undefined) {
      headers["content-type"] = "application/json"
      payload = JSON.stringify(req.body)
    }
    const url = `${this.opts.server}${req.path}`
    let rateRetried = false
    for (let attempt = 0; ; attempt++) {
      const left = deadline - Date.now()
      if (left <= 0) throw this.timeoutError(isRead, false)
      let res: TransportResponse
      try {
        res = await this.io.request({ url, method: req.method, headers, ...(payload === undefined ? {} : { body: payload }), timeoutMs: left })
      } catch (e) {
        if (!(e instanceof TransportError)) throw e
        if (e.kind === "timeout") throw this.timeoutError(isRead, e.connected)
        if (isRead && attempt < MAX_READ_RETRIES) {
          await this.backoff(attempt, deadline, "no connection to the server")
          continue
        }
        if (!isRead && e.connected) throw unconfirmed()
        throw new CliError({
          code: "service-unavailable",
          exit: EXIT.unavailable,
          message: `No connection to the server ${this.opts.server}${e.errCode === null ? "" : ` (${e.errCode})`}`,
          next: "Check the URL (--url, OSINA_URL) and the network; retry later",
        })
      }
      const { contentType, body } = decodeBody(res)
      // Расхождение вида ответа (502 `cli-contract-drift`) — не сбой выкатки:
      // повтор вернёт то же самое.
      const drifted = isRecord(body) && body.code === "cli-contract-drift"
      if (isRead && RETRYABLE_STATUSES.has(res.status) && !drifted && attempt < MAX_READ_RETRIES) {
        await this.backoff(attempt, deadline, `the server answered ${res.status}`)
        continue
      }
      const retryAfter = res.headers?.["retry-after"] ?? null
      if (isRead && res.status === 429 && !rateRetried) {
        const wait = retryAfterOf(body, retryAfter)
        if (wait !== null && wait <= RATE_RETRY_MAX_SECONDS && Date.now() + wait * 1000 < deadline) {
          rateRetried = true
          this.onRetry(`The server asks to wait ${wait} s (too many requests); retrying once`)
          await this.io.sleep(wait * 1000)
          continue
        }
      }
      const driftRaw = res.headers?.[DRIFT_HEADER]
      const replayed = res.headers?.[CLI_IDEMPOTENT_REPLAY_HEADER] === "true"
      // Заголовок есть — понимает. Удачный ответ без него — не понимает (отказы
      // прослойки прав идут раньше меток и заголовка не несут).
      if (res.headers?.[CLI_IDEMPOTENCY_SUPPORTED_HEADER] === "1") this.idempotencySupported = true
      else if (req.token !== null && res.status >= 200 && res.status < 300 && this.idempotencySupported === null) this.idempotencySupported = false
      return { status: res.status, contentType, body, drift: driftRaw === undefined ? null : decodeHeader(driftRaw), retryAfter, replayed }
    }
  }

  /**
   * Запрос; ответ 4xx/5xx превращается в отказ `{code,message,next}`. У записи —
   * метка повтора; при обрыве запись сама повторяется той же меткой (см. выше).
   */
  async send(req: HttpRequest): Promise<HttpResponse> {
    try {
      return await this.sendKeyed(req)
    } catch (e) {
      throw e instanceof CliError ? withObjectHint(e, req.path) : e
    }
  }

  private async sendKeyed(req: HttpRequest): Promise<HttpResponse> {
    const isRead = req.method === "GET" || req.method === "HEAD"
    if (isRead) return this.sendOnce(req)
    const key = req.idempotencyKey ?? this.opts.idempotencyKey ?? randomUUID()
    const keyed: HttpRequest = { ...req, idempotencyKey: key }
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.sendOnce(keyed)
      } catch (e) {
        if (!(e instanceof CliError)) throw e
        if (!retriableWrite(e)) throw e
        const supported = await this.supportsIdempotency(req.token)
        if (supported && this.opts.retryWrites !== false && attempt < WRITE_RETRIES) {
          this.onRetry(`Retrying the write with the same idempotency key (${attempt + 1} of ${WRITE_RETRIES}): ${e.message}`)
          await this.io.sleep(Math.min(1_000 * 2 ** attempt, 4_000))
          continue
        }
        throw supported ? withIdempotencyKey(e, key) : e
      }
    }
  }

  /**
   * Понимает ли сервер метки. Ответа ключу ещё не было — короткий вопрос
   * `whoami` (его ответ несёт заголовок); не ответил — «не знаем» = нет.
   */
  private async supportsIdempotency(token: string | null): Promise<boolean> {
    if (this.idempotencySupported === null && token !== null) {
      // Одна попытка, коротко: это вопрос «понимает ли», а не работа.
      const res = await this.io
        .request({
          url: `${this.opts.server}/api/cli/v1/whoami`,
          method: "GET",
          headers: { accept: "application/json", [VERSION_HEADER]: CLI_VERSION, ...authHeader(token) },
          timeoutMs: Math.min(this.opts.timeoutMs, 5_000),
        })
        .catch(() => null)
      this.idempotencySupported = res?.headers?.[CLI_IDEMPOTENCY_SUPPORTED_HEADER] === "1"
    }
    return this.idempotencySupported === true
  }

  private async sendOnce(req: HttpRequest): Promise<HttpResponse> {
    const res = await this.raw(req)
    const isRead = req.method === "GET" || req.method === "HEAD"
    if (!isRead && WRITE_MAYBE_DONE_STATUSES.has(res.status)) throw unconfirmed()
    if (res.status >= 400) throw refusalFromResponse(res.status, res.body, res.retryAfter, stableActionOf(req.path))
    // Запись выполнена, но ответ не того вида: «сделано, ответ не прочитан» (код 10), без повтора.
    if (!isRead && res.drift !== null) throw unconfirmed({ drift: res.drift })
    if (res.status >= 300) {
      throw new CliError({
        code: "unexpected-redirect",
        exit: EXIT.unexpected,
        message: `The server answered with a redirect (${res.status}); this does not look like an Osina server, or the URL is wrong`,
        next: "Check the URL (--url, OSINA_URL)",
      })
    }
    return res
  }

  private async backoff(attempt: number, deadline: number, why: string): Promise<void> {
    const wait = Math.min(250 * 2 ** attempt, Math.max(0, deadline - Date.now() - 50))
    this.onRetry(`Retrying the request (${attempt + 1} of ${MAX_READ_RETRIES}): ${why}`)
    await this.io.sleep(wait)
  }

  /**
   * Срок вышел. Запись, у которой было соединение, могла дойти — код 10;
   * иначе — код 5 «сервис недоступен, повторите позже» (оценка 3, п. 3: код 6
   * значит только «ждали задачу, она ещё работает»).
   */
  private timeoutError(isRead: boolean, connected: boolean): CliError {
    if (!isRead && connected) return unconfirmed()
    return new CliError({
      code: "network-timeout",
      exit: EXIT.unavailable,
      message: connected ? "The server did not answer in time" : `Could not connect to ${this.opts.server} in time; the request was not sent`,
      next: "Retry or increase --timeout",
    })
  }
}

/**
 * Можно ли повторить запись той же меткой: ответа не было (обрыв, 502/504
 * прокси), сервер отказал до ручки (метку или ключ не проверить) или первый
 * запрос с меткой ещё идёт (409). Расхождение вида ответа — нет: ответ
 * пришёл. 503 от самой ручки — нет: ручка могла начать дело.
 */
const retriableWrite = (e: CliError): boolean =>
  (e.code === "write-unconfirmed" && e.details?.drift === undefined) ||
  // Соединения не было — запрос не ушёл.
  (e.code === "service-unavailable" && e.details?.status === undefined) ||
  e.code === "idempotency-in-progress" ||
  e.code === "idempotency-unavailable" ||
  e.code === "key-lookup-unavailable"

/**
 * ПОДСКАЗКА ПО ВИДУ ОБЪЕКТА (оценка 3, п. 9). «Не найдено» (9) и «сделано, ответ
 * не прочитан» (10) без своей подсказки сервера получают команду, которая
 * смотрит именно этот объект: задачу — списком задач проекта (номера новой
 * задачи агент не знает), проект — списком проектов, договорённость, PR,
 * проверку, сбой — просмотром по задаче. Своя подсказка сервера не трогается.
 */
export const objectHint = (path: string, exit: number): string | null => {
  const u = new URL(path, "http://x")
  if (!u.pathname.startsWith("/api/cli/v1/")) return null
  const action = u.pathname.slice("/api/cli/v1/".length)
  const task = u.searchParams.get("task")
  const project = u.searchParams.get("project")
  const obj = action.split(".")[0] ?? ""
  const tasks = `osina task list --project ${project ?? "<project>"}`
  if (exit === EXIT.unconfirmed) {
    if (action === "task.create") return `Do not repeat blindly: check whether the task appeared: ${tasks}`
    if (task !== null) return `Do not repeat blindly: check the result: osina task attention ${task}`
    if (project !== null) return `Do not repeat blindly: check the result: osina project view ${project}`
    return null
  }
  if (exit !== EXIT.notFound) return null
  if (["contract", "pr", "check", "failure"].includes(obj) && task !== null) return `Check the ${obj === "pr" ? "PR" : obj === "check" ? "QA check" : obj} id: osina ${obj} view ${task}`
  if (obj === "task" || task !== null) return `Check the task id: ${tasks}`
  if (obj === "project" || project !== null) return project === null ? "Check the project: osina project list" : `Check the id: osina project view ${project}; projects: osina project list`
  if (obj === "admin") return "Check the email or id: osina admin user list"
  return null
}

/** Стабильное имя действия из адреса `/api/cli/v1/<имя>`; иначе `null`. */
const stableActionOf = (path: string): string | null => {
  const u = new URL(path, "http://x")
  return u.pathname.startsWith("/api/cli/v1/") ? u.pathname.slice("/api/cli/v1/".length) : null
}

const withObjectHint = (e: CliError, path: string): CliError => {
  // Подсказку уже дала метка повтора — не трогаем. Слова сервера лежат
  // отдельно (`e.server`): своя подсказка программы их не заменяет.
  if (e.details?.idempotencyKey !== undefined) return e
  const hint = objectHint(path, e.exit)
  return hint === null ? e : e.with({ next: hint })
}

/** В отказ записи — метка повтора: повторить безопасно можно только с ней. */
const withIdempotencyKey = (e: CliError, key: string): CliError => {
  const safeToRepeat = (e.code === "write-unconfirmed" && e.details?.drift === undefined) || e.code === "idempotency-in-progress"
  return e.with({
    next: safeToRepeat
      ? `Repeat the same command with --idempotency-key ${key}: the server will not run the action twice. Or check the result with a view command`
      : e.next,
    details: { ...(e.details ?? {}), idempotencyKey: key },
  })
}

const unconfirmed = (details?: Readonly<Record<string, unknown>>): CliError =>
  new CliError({
    code: "write-unconfirmed",
    exit: EXIT.unconfirmed,
    message:
      details === undefined
        ? "The request was sent, but no response arrived: the action most likely ran"
        : "The action ran, but the server response did not match the pinned shape and was not read",
    next: "Do not repeat blindly; check the result with a view command (for example, `osina task list`)",
    ...(details === undefined ? {} : { details }),
  })
