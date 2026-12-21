/**
 * ДОГОВОР ПРОГРАММЫ С СЕРВЕРОМ — всё, что программа предполагает о сервере, в
 * одном месте.
 *
 * Сверено с сервером среза С1а (`packages/server/src/cli-key.ts`, контракт —
 * `docs/osina-cli.md`, раздел «Контракт сервера для программы»): тело отказа
 * `{ error, code, message, next, … }`, машинные причины прослойки (`key-invalid`,
 * `scope-insufficient` с `have`/`needed`, …), `whoami` =
 * `{ user: { id, email }, key: { id, level, name, expiresAt } }`, заголовок
 * `X-Osina-Contract-Drift` у записи. Где можно, программа зовёт те же функции
 * из `@self/shared`, что сервер: проверку вида ответа (`CLI_RESPONSE_CHECKS`),
 * заголовок и сравнение версий (`CLI_VERSION_HEADER`, `cliCompareVersions`).
 * Ручки ключей С1б (`auth.keys`, `logout`, `auth.audit`, 429
 * `rate-limited`) сверены при сведении со С3. Раздача программы сервером
 * (`/cli/*`) сверена в срезе раздачи (С9).
 */
import { CLI_ERROR_CODES, CLI_LEVEL_WORD, cliLevelFromStored, cliNextForMissing, CLI_RELEASED_RE, CLI_RESPONSE_CHECKS, cliRowByName, cliTitleEn, CLI_VERSION_HEADER, cliNormalizeErrorCode, type CliLevel, type CliRight } from "@self/shared"
import { CliError, EXIT, type ExitCode } from "./errors.js"

// ── Адресация ────────────────────────────────────────────────────────────

/** Стабильные имена: `/api/cli/v1/<имя действия>`. */
export const STABLE_PREFIX = "/api/cli/v1/"

/**
 * Адрес действия по стабильному имени. Параметры пути — в строке запроса под
 * именами из `cliParamsOf` (`?project=…&task=…`), как их читает сервер
 * (`cliResolveStable`). Метод — тот же, что у строки таблицы.
 */
export const stableUrl = (name: string, params: ReadonlyMap<string, string>, extraQuery: URLSearchParams): string => {
  const query = new URLSearchParams()
  for (const [k, v] of params) query.set(k, v)
  for (const [k, v] of extraQuery) query.append(k, v)
  const qs = query.toString()
  return `${STABLE_PREFIX}${name}${qs === "" ? "" : `?${qs}`}`
}

// ── Ключ ─────────────────────────────────────────────────────────────────

/** Начало ключа доступа. */
export const TOKEN_PREFIX = "osk_"

/**
 * Вид ключа. Сервер выпускает `osk_<8 hex>_<43 base64url>`; программа
 * принимает шире (алфавит base64url, 16–256 знаков) — строгую проверку делает
 * сервер, а ключ другого вида (тестовый, будущий) не должен отсекаться здесь.
 */
export const TOKEN_RE = /^osk_[A-Za-z0-9_-]{16,256}$/

/**
 * Начало ключа для опознания — как его хранит сервер (`osk_<8 hex>`, без
 * секрета). Ключ другого вида — первые 6 знаков с многоточием.
 */
export const keyPrefixOf = (token: string): string =>
  /^osk_[0-9a-f]{8}_/.test(token) ? token.split("_").slice(0, 2).join("_") : `${token.slice(0, 6)}…`

/**
 * Ключ в любом тексте — для вымарывания из вывода. Голый номер ключа
 * `osk_<8 hex>` (без `_` и секрета следом) — не ключ, а его несекретное начало,
 * каким его хранит и отдаёт сервер: он остаётся виден, иначе список ключей
 * показывал бы у всех одинаковое «osk_…» (r21). Всё, что идёт за номером, —
 * вымарывается, как и любое другое `osk_…`.
 */
export const TOKEN_ANYWHERE_RE = /osk_(?![0-9a-f]{8}(?![A-Za-z0-9_-]))[A-Za-z0-9_-]{4,}/g

/**
 * Ключ, разорванный после номера (ревью r21, п. 3): перенос строки, пробел,
 * обратная косая или экранированный `\n` между `osk_<8 hex>` и `_<секрет>`.
 * Номер сам по себе виден (правило выше), поэтому разрыв оставлял бы секрет
 * на следующей строке — вымарывается номер вместе с разделителем и хвостом.
 */
export const TOKEN_SPLIT_RE = /osk_[0-9a-f]{8}(?:\\[nrt]|\\|[\s"'+,])+_[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g

/** Заголовок с ключом. Ключ едет только в заголовке, никогда в адресе. */
export const authHeader = (token: string): Readonly<Record<string, string>> => ({ authorization: `Bearer ${token}` })

// ── Версия программы ────────────────────────────────────────────────────

/** Заголовок с версией программы — тот же, что читает сервер (426 `cli-outdated` ниже минимума). */
export const VERSION_HEADER = CLI_VERSION_HEADER

/** Заголовок сервера у записи, ответ которой не совпал с закреплённым видом: «сделано, ответ не прочитан» (код 10). */
export const DRIFT_HEADER = "x-osina-contract-drift"

/**
 * Раздача программы сервером (срез С9/С2, `packages/server/src/cli-dist.ts`),
 * только при включённом рычаге `OSINA_CLI` (иначе 404):
 *  - `/cli/version.json` — `{ version, minVersion, sha256, build }`, без кэша;
 *  - `/cli/osina.mjs` — сама программа одним файлом;
 *  - `/cli/install.sh` — скрипт установки (`curl -fsSL <сервер>/cli/install.sh | sh`).
 */
export const SERVER_VERSION_PATH = "/cli/version.json"
export const PROGRAM_FILE_PATH = "/cli/osina.mjs"
export const INSTALL_SCRIPT_PATH = "/cli/install.sh"

export interface ServerVersion {
  /** Последняя версия программы на сервере. */
  readonly latest: string
  /** Минимальная версия, которую сервер ещё принимает (`CLI_MIN_VERSION` сервера). */
  readonly minimum: string | null
  /** sha256 файла программы на сервере (hex); нет — `null`, обновление тогда не скачивается. */
  readonly sha256: string | null
  /** Отпечаток сборки (та же версия, другая сборка — тоже обновление); нет — `null`. */
  readonly build: string | null
  /** Подпись МАНИФЕСТА сборки (base64 Ed25519, `cliReleaseManifestText`); сборка без подписи — `null`. */
  readonly signature: string | null
  /** Время выпуска сборки (ISO 8601, входит в манифест); старый сервер — `null`. */
  readonly released: string | null
}

/** Ответ `SERVER_VERSION_PATH`: `{ version, minVersion, sha256 }`. */
export const parseServerVersion = (body: unknown): ServerVersion | null => {
  if (!isRecord(body) || typeof body.version !== "string") return null
  return {
    latest: body.version,
    minimum: typeof body.minVersion === "string" ? body.minVersion : null,
    sha256: typeof body.sha256 === "string" && /^[0-9a-f]{64}$/.test(body.sha256) ? body.sha256 : null,
    build: typeof body.build === "string" && /^[0-9a-f]{8,64}$/.test(body.build) ? body.build : null,
    signature: typeof body.signature === "string" && /^[A-Za-z0-9+/]{86}==$/.test(body.signature) ? body.signature : null,
    released: typeof body.released === "string" && CLI_RELEASED_RE.test(body.released) ? body.released : null,
  }
}

// ── Служебные ручки, которых нет в таблице действий ─────────────────────

/**
 * Отозвать текущий ключ (`osina logout`) — действие `logout` таблицы
 * (С1б): `POST /api/cli/v1/logout` → `{ revoked: true, keyId }`.
 */
export const LOGOUT_ACTION = "logout"
export const LOGOUT_REQUEST = { method: "POST", path: `${STABLE_PREFIX}${LOGOUT_ACTION}` } as const

/** Список своих ключей (`osina auth keys`) — горячее действие (С1б). */
export const AUTH_KEYS_ACTION = "auth.keys"

// ── Строгие ответы ──────────────────────────────────────────────────────

export interface KeyInfo {
  readonly id: string | null
  readonly name: string | null
  /** `null` — уровень незнакомый (например, сервер ввёл новый): решает сервер. */
  readonly level: CliLevel | null
  readonly prefix: string | null
  readonly expiresAt: string | null
}

export interface Whoami {
  readonly user: { readonly id: string; readonly email: string }
  /** `null` — сервер не сообщил сведений о ключе. */
  readonly key: KeyInfo | null
}

/** Уровень из ответа сервера; прежний «full» (старый сервер) — оба права. */
const levelOf = (v: unknown): CliLevel | null => cliLevelFromStored(v)

const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null)

/**
 * Закреплённый ответ `whoami` (справочник §2.1) — так отвечает сервер С1а:
 * `{ user: { id, email }, key: { id, level, name, expiresAt } }`. Вид
 * проверяет та же функция, что у сервера на выходе (`CLI_RESPONSE_CHECKS.whoami`):
 * расхождение — `null` (код 1). Начала ключа (`prefix`) сервер не отдаёт —
 * программа берёт его из самого ключа. Незнакомое слово уровня отвергла бы уже
 * проверка вида; поле `level` остаётся `null` только у старых сохранённых
 * сведений.
 */
export const parseWhoami = (body: unknown): Whoami | null => {
  const check = CLI_RESPONSE_CHECKS.whoami
  if (check !== undefined && check(body).length > 0) return null
  if (!isRecord(body) || !isRecord(body.user) || !isRecord(body.key)) return null
  const { id, email } = body.user
  if (typeof id !== "string" || typeof email !== "string") return null
  const rawKey = body.key
  return {
    user: { id, email },
    key: {
      id: strOrNull(rawKey.id),
      name: strOrNull(rawKey.name),
      level: levelOf(rawKey.level),
      prefix: null,
      expiresAt: strOrNull(rawKey.expiresAt),
    },
  }
}

export interface KeyListItem extends KeyInfo {
  readonly createdAt: string | null
  readonly lastUsedAt: string | null
  readonly revokedAt: string | null
  readonly current: boolean
  /** Ключом сервер адрес и браузер выпуска не отдаёт — всегда `null`. */
  readonly issuedFrom: null
}

export interface KeyList {
  readonly keys: readonly KeyListItem[]
  /** Сколько действующих ключей можно держать; `null` — сервер не сообщил. */
  readonly maxActive: number | null
}

/**
 * Закреплённый ответ `auth.keys` (справочник §2.2, сервер С1б):
 * `{ keys: [{ id, name, level, prefix, createdAt, expiresAt, lastUsedAt|null,
 * revokedAt|null, current, issuedFrom }], maxActive }`. Вид проверяет та же
 * функция, что у сервера (`CLI_RESPONSE_CHECKS["auth.keys"]`): расхождение —
 * `null` (код 1). Уровень — любая строка: незнакомый (сервер ввёл новый) у
 * одного ключа не роняет список, у этого ключа `level: null` («неизвестен»).
 */
export const parseKeyList = (body: unknown): KeyList | null => {
  const check = CLI_RESPONSE_CHECKS[AUTH_KEYS_ACTION]
  if (check !== undefined && check(body).length > 0) return null
  if (!isRecord(body) || !Array.isArray(body.keys)) return null
  const keys: KeyListItem[] = []
  for (const k of body.keys) {
    if (!isRecord(k)) return null
    keys.push({
      id: strOrNull(k.id),
      name: strOrNull(k.name),
      level: levelOf(k.level),
      prefix: strOrNull(k.prefix),
      expiresAt: strOrNull(k.expiresAt),
      createdAt: strOrNull(k.createdAt),
      lastUsedAt: strOrNull(k.lastUsedAt),
      revokedAt: strOrNull(k.revokedAt),
      current: k.current === true,
      issuedFrom: null,
    })
  }
  const maxActive = typeof body.maxActive === "number" && Number.isInteger(body.maxActive) ? body.maxActive : null
  return { keys, maxActive }
}

/** Ответ `logout` (С1б): `{ revoked: true, keyId }`. Другой вид — `null`. */
export const parseLogout = (body: unknown): { readonly revoked: boolean; readonly keyId: string } | null =>
  isRecord(body) && typeof body.revoked === "boolean" && typeof body.keyId === "string" ? { revoked: body.revoked, keyId: body.keyId } : null

// ── Повторы ─────────────────────────────────────────────────────────────

/** Ответы, после которых чтение повторяется (выкатка, перезапуск). */
export const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([502, 503, 504])

/** Сколько раз повторять чтение. */
export const MAX_READ_RETRIES = 3

/**
 * 429 `rate-limited`: чтение повторяется ОДИН раз, если сервер просит ждать не
 * дольше стольких секунд; запись не повторяется никогда.
 */
export const RATE_RETRY_MAX_SECONDS = 5

/**
 * Сколько секунд ждать после 429: поле `retryAfter` тела (сервер С1б), иначе
 * заголовок `Retry-After` (секунды). Нет или не число — `null`.
 */
export const retryAfterOf = (body: unknown, header: string | null | undefined): number | null => {
  const fromBody = isRecord(body) ? body.retryAfter : undefined
  if (typeof fromBody === "number" && Number.isFinite(fromBody) && fromBody >= 0) return Math.ceil(fromBody)
  if (header !== undefined && header !== null && /^\s*\d{1,6}\s*$/.test(header)) return Number(header.trim())
  return null
}

// ── Отказы сервера ──────────────────────────────────────────────────────

const RELOGIN = "Ask the person to sign in again: osina login"
const TO_HUMAN =
  "This key cannot do it: ask the person to do it in the browser or to let you sign in with a key of the needed level: osina login --level decisions (or work, or settings)"
const IN_BROWSER = "This is done in the browser: call the person"

export interface KnownCode {
  readonly exit: ExitCode
  readonly next: string
}

/**
 * Код завершения и подсказка «что делать» по машинному коду — из общей
 * таблицы `CLI_ERROR_CODES` (`@self/shared`): один код — один смысл у сервера
 * и у программы, через дефис. `undefined` — кода нет в таблице.
 */
export const knownErrorCode = (code: string): KnownCode | undefined => {
  const info = CLI_ERROR_CODES[code]
  return info === undefined ? undefined : { exit: info.exit, next: info.next }
}

/**
 * Код завершения по статусу HTTP, если машинного кода нет. 429 — код 5 (вопрос
 * О-5: «повторите позже»). 403 без известного кода — код 3 «отказ по
 * существу», а не «нужен ключ выше»: нехватку уровня сервер всегда называет
 * кодом `scope-insufficient` (оценка дизайна 09.12, п. 3).
 */
export const exitForStatus = (status: number): ExitCode => {
  if (status === 400) return EXIT.usage
  if (status === 401) return EXIT.auth
  if (status === 403) return EXIT.refused
  if (status === 404) return EXIT.notFound
  if (status === 409 || status === 422) return EXIT.refused
  if (status === 426) return EXIT.outdated
  if (status === 429) return EXIT.unavailable
  if (status === 502 || status === 503 || status === 504) return EXIT.unavailable
  return EXIT.unexpected
}

const defaultMessage = (status: number): string => {
  if (status === 401) return "The server did not accept the key"
  if (status === 403) return "This key cannot do that"
  if (status === 404) return "Not found (or no access)"
  if (status === 426) return "The program is outdated"
  if (status === 429) return "Too many requests"
  if (status >= 500) return `The server answered with error ${status}`
  return `The server refused (${status})`
}

const defaultNext = (exit: ExitCode): string => {
  if (exit === EXIT.auth) return RELOGIN
  if (exit === EXIT.level) return TO_HUMAN
  if (exit === EXIT.human) return IN_BROWSER
  if (exit === EXIT.denied) return "Signing in again will not help: tell the person"
  if (exit === EXIT.notFound) return "Check the id (for example, `osina project list`)"
  if (exit === EXIT.unavailable) return "Retry later"
  if (exit === EXIT.outdated) return "Update the program: `osina update`"
  if (exit === EXIT.usage) return "Check the call: `osina <command> --help`"
  return "If it is unclear what happened, attach the --json output"
}

/** Поля отказа сервера, которые программа кладёт в `error.details` как есть. */
const DETAIL_FIELDS = ["param", "expected", "action", "problems", "minimum", "reason", "limit", "retryAfter", "missing", "paths", "blockers"] as const

/** Машинный код: строка из латиницы, цифр, `_ . -`, без пробелов. */
const CODE_RE = /^[a-z][a-z0-9_.-]*$/

/** Смысл кода из таблицы — с заглавной буквы, как его же отдаёт сервер (`cliEnglishRefusal`). */
const tableMessage = (meaning: string): string => meaning.charAt(0).toUpperCase() + meaning.slice(1)

/**
 * Разобрать отказ сервера в `{code, message, next, details, server}`.
 *
 * Сервер С1а отвечает `{ error, code, message, next, …поля }`: `code` —
 * машинная причина, `error` — короткая метка (часто совпадает с `code` или
 * старая английская фраза). Старые ручки отдают `{ error: "<код>" }` или
 * `{ error: "<текст для человека>" }`; тогда код — сама метка (если похожа на
 * код) или `server-refused`. Вложенный вид `{ error: { code, message, next } }`
 * тоже понимается. Код приводится к одному стилю — через дефис. У
 * `scope-insufficient` поля сервера `have`/`needed` становятся
 * `details.keyLevel`/`details.requiredLevel` — как в остальных ответах программы.
 * У 429 со сроком (`retryAfter` или заголовок `Retry-After`) подсказка —
 * «повторите через N с», срок — в `details.retryAfter`.
 *
 * СЛОВА ПРОГРАММЫ ОТДЕЛЬНО ОТ СЛОВ СЕРВЕРА (оценка 4, п. 2). `message` и
 * `next` отказа — ТОЛЬКО из своей таблицы по коду (`CLI_ERROR_CODES`), а без
 * известного кода — по статусу HTTP. Текст сервера (`message`, `next`,
 * `detail`) — в `server`: человеку печатается блоком «Server says» с меткой,
 * агенту — `error.server.*` с пометкой `untrusted`. Текст сервера, равный
 * тексту таблицы (сервер берёт английский из той же таблицы), не дублируется.
 */
/** Права ключа словами (`settings`, `decisions`), только известные. */
const RIGHTS: readonly CliRight[] = ["read", "work", "settings", "decisions"]
const rightsOf = (v: unknown): readonly CliRight[] => (Array.isArray(v) ? RIGHTS.filter((r) => v.includes(r)) : [])

/**
 * ОТКАЗ ПО УРОВНЮ КЛЮЧА — СВОИМИ СЛОВАМИ С ФАКТИЧЕСКИМИ УРОВНЯМИ (живой
 * проход r12, Д21). Строка таблицы `scope-insufficient` — описание для
 * справочника, с отсылками `error.details.*`; печатать её как есть нельзя:
 * агент видел «уровня error.details.requiredLevel». Здесь — какое действие,
 * какой уровень ему нужен, какой у ключа, каких прав не хватает (уровни —
 * проверенные словарём слова, не текст сервера).
 */
const scopeWords = (
  details: Readonly<Record<string, unknown>>,
  action: string | null,
): { readonly message: string; readonly next: string } => {
  const required = levelOf(details.requiredLevel)
  const have = levelOf(details.keyLevel)
  const missing = rightsOf(details.missing)
  const row = action === null ? undefined : cliRowByName(action)
  const what = action === null ? "The action" : row === undefined ? action : `${action} (${cliTitleEn(row)})`
  const message =
    required === null
      ? `${what}: this key lacks a right the action needs${missing.length === 0 ? "" : ` (${missing.join(" and ")})`}`
      : `${what} needs a ${CLI_LEVEL_WORD[required]} key; this key's level is ${have === null ? "unknown" : CLI_LEVEL_WORD[have]}${missing.length === 0 ? "" : `, it lacks the ${missing.join(" and ")} right`}`
  const next = missing.length > 0 ? cliNextForMissing(missing, have) : required === null ? "Ask the person to do it in the browser or to issue a key with the needed level" : `Ask the person to do it in the browser or to issue a ${CLI_LEVEL_WORD[required]} key`
  return { message, next }
}

/** Отсылки `error.details.<поле>` в словах таблицы — значениями (только проверенные поля: уровни, права, срок). */
const SAFE_DETAIL_FIELDS = ["requiredLevel", "keyLevel", "missing", "retryAfter"] as const
const fillDetails = (text: string, details: Readonly<Record<string, unknown>>): string =>
  SAFE_DETAIL_FIELDS.reduce((acc, f) => {
    const v = details[f]
    const word = f === "missing" ? (rightsOf(v).length === 0 ? null : rightsOf(v).join(" and ")) : f === "retryAfter" ? (typeof v === "number" ? String(v) : null) : levelOf(v)
    return word === null ? acc : acc.split(`error.details.${f}`).join(word)
  }, text)

/**
 * `action` — стабильное имя действия запроса (`/api/cli/v1/<имя>`), если
 * запрос шёл по нему: для слов отказа по уровню ключа.
 */
export const refusalFromResponse = (status: number, body: unknown, retryAfterHeader: string | null = null, action: string | null = null): CliError => {
  let code: string | null = null
  let message: string | null = null
  let next: string | null = null
  let detail: string | null = null
  let details: Record<string, unknown> = {}
  if (isRecord(body)) {
    const err = body.error
    if (isRecord(err)) {
      code = strOrNull(err.code)
      message = strOrNull(err.message)
      next = strOrNull(err.next)
      detail = strOrNull(err.detail)
      if (isRecord(err.details)) details = { ...err.details }
    } else {
      code = strOrNull(body.code) ?? (typeof err === "string" && CODE_RE.test(err) ? err : null)
      message = strOrNull(body.message) ?? (typeof err === "string" && !CODE_RE.test(err) ? err : null)
      next = strOrNull(body.next)
      detail = strOrNull(body.detail)
      if (isRecord(body.details)) details = { ...body.details }
      for (const f of DETAIL_FIELDS) if (body[f] !== undefined) details[f] = body[f]
    }
  }
  if (detail === null && typeof details.detail === "string") detail = details.detail
  delete details.detail
  // Уровень ключа в --json — одним словом (read | work | settings | decisions |
  // settings+decisions): у сервера `needed`/`have`, у программы —
  // `requiredLevel` (что нужно действию) и `keyLevel` (что есть у ключа);
  // `missing` — каких прав не хватает.
  if (isRecord(body)) {
    const src = isRecord(body.error) ? body.error : body
    const needed = levelOf(src.needed)
    const have = levelOf(src.have)
    if (needed !== null) details.requiredLevel = needed
    if (have !== null) details.keyLevel = have
  }
  delete details.needed
  delete details.have
  if (code !== null) code = cliNormalizeErrorCode(code)
  // Причины и исходы старых обработчиков (`gate3_already_approved`) — тем же
  // стилем, что коды: через дефис (оценка дизайна 09.12, п. 1).
  for (const k of ["reason", "outcome"] as const) {
    const v = details[k]
    if (typeof v === "string" && CODE_RE.test(v)) details[k] = cliNormalizeErrorCode(v)
  }
  const info = code === null ? undefined : CLI_ERROR_CODES[code]
  const exit = info?.exit ?? exitForStatus(status)
  const retryAfter = status === 429 ? retryAfterOf(body, retryAfterHeader) : null
  if (retryAfter !== null) details.retryAfter = retryAfter
  const scope = code === "scope-insufficient" ? scopeWords(details, action) : null
  const ownMessage = scope?.message ?? fillDetails(info === undefined ? defaultMessage(status) : tableMessage(info.meaning), details)
  const ownNext =
    scope?.next ??
    (retryAfter !== null ? `Retry in ${retryAfter} s; to wait for a task use osina task wait, not frequent polling` : fillDetails(info?.next ?? defaultNext(exit), details))
  // Слова сервера: всё, что не совпало с собственным текстом программы.
  const own = new Set([ownMessage, ownNext, ...(info === undefined ? [] : [info.next, tableMessage(info.meaning)])])
  const said = (v: string | null): string | null => (v === null || v.trim() === "" || own.has(v.trim()) ? null : v)
  const sMessage = said(message)
  const sNext = said(next)
  const sDetail = detail !== null && detail !== message ? said(detail) : null
  const server = {
    ...(sMessage === null ? {} : { message: sMessage }),
    ...(sNext === null ? {} : { next: sNext }),
    ...(sDetail === null ? {} : { detail: sDetail }),
  }
  // Поля подробностей, пришедшие от сервера (кроме уровней ключа, проверенных
  // словарём, и чисел), — тоже чужие: `details.reason`, `details.problems`, …
  const serverDetails = Object.entries(details)
    .filter(([k, v]) => k !== "requiredLevel" && k !== "keyLevel" && typeof v !== "number" && typeof v !== "boolean")
    .map(([k]) => `details.${k}`)
  const untrusted = [...Object.keys(server).map((k) => `server.${k}`), ...serverDetails]
  return new CliError({
    code: code ?? "server-refused",
    exit,
    message: ownMessage,
    next: ownNext,
    details: { status, ...details },
    untrusted,
    ...(Object.keys(server).length === 0 ? {} : { server }),
  })
}

// ── Общее ───────────────────────────────────────────────────────────────

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
