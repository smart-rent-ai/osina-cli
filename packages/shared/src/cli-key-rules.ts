/**
 * ПРАВИЛА КЛЮЧА OSINA CLI — исполнимая часть таблицы действий (ALL-73, срез С1а).
 *
 * Для читателя-аналитика. Таблица `cli-surface.ts` говорит человеческими
 * словами, какой уровень ключа нужен для каждого действия и какие поля запроса
 * поднимают уровень до «настроек» или «решений». Здесь те же правила записаны так, чтобы их
 * мог исполнить компьютер: сервер решает по ним, пропустить ли запрос ключом,
 * а программа `osina` (срез С2) — заранее предупредить агента, что ключа не
 * хватит. Обе стороны зовут ОДНИ И ТЕ ЖЕ функции отсюда, поэтому не могут
 * разойтись.
 *
 * Что здесь есть:
 *  - перевод стабильного имени `/api/cli/v1/<имя>?<параметры>` в адрес ручки
 *    веба с проверкой вида каждого параметра;
 *  - разбор сообщения в ленту («обычное», «конвейер», «выбранный агент») —
 *    та же проверка слов, что у сервера (`mentionsPipelineExplicitly`);
 *  - исполнимые «условия по телу запроса» для каждой строки, где они есть;
 *  - решение прослойки прав: пропустить или отказать, с машинным кодом и
 *    подсказкой, что делать дальше;
 *  - проверка вида ответа у закреплённых («горячих») действий.
 *
 * Чистые функции без сети и базы: их проверяет `cli-scope-matrix.test.ts`.
 */
import {
  CLI_LEVEL_RIGHTS,
  CLI_LEVELS,
  CLI_SURFACE,
  cliLevelCovers,
  cliLevelJoin,
  cliMissingRights,
  cliNamesOf,
  cliParamsOf,
  type CliBodyCondition,
  type CliKeyRoute,
  type CliLevel,
  type CliRight,
  type CliRoute,
} from "./cli-surface.js"
import { cliTitleEn, cliWhyEn } from "./cli-surface-en.js"
import { CLI_READ_RESPONSE_CHECKS } from "./cli-read-checks.js"
import { CLI_WRITE_RESPONSE_CHECKS } from "./cli-write-contract.js"
import { CLI_GATE_RESPONSE_CHECKS } from "./cli-gate-checks.js"
import { CLI_DECISION_RESPONSE_CHECKS } from "./cli-decision-checks.js"

/** Начало ключа: по нему ключ отличается от пропуска браузера и находится в утечках. */
export const CLI_KEY_PREFIX = "osk_"

/** Стабильные имена действий: `/api/cli/v1/<имя>?<параметры>`. */
export const CLI_STABLE_PREFIX = "/api/cli/v1/"

export const isCliLevel = (value: unknown): value is CliLevel => typeof value === "string" && (CLI_LEVELS as readonly string[]).includes(value)

/**
 * Уровень ключа из базы. До разделения уровней (09.12) выпускался «полный»
 * (`full`) — он значил и настройки, и решения; такой ключ читается как оба
 * права (`settings+decisions`): прав не прибавляется и не убавляется. Новых
 * ключей `full` не выпускается. Незнакомое значение — `null` (ключ не
 * работает: отказ в безопасную сторону).
 */
export const cliLevelFromStored = (value: unknown): CliLevel | null =>
  value === "full" ? "settings+decisions" : isCliLevel(value) ? value : null

// ── Разбор сообщения в ленту ─────────────────────────────────────────────

/** Слова, которыми человек называет конвейер. Закрытый список — это не разбор
 * намерения, а то же правило, что в подсказке ассистента: «только когда
 * человек назвал явно». Перенесено сюда из `_orchestrator/util.ts` без
 * изменений, чтобы сервер и прослойка прав видели одно и то же. */
const PIPELINE_TOKENS = ["autopilot", "автопилот", "loop", "пайплайн", "pipeline"] as const

/**
 * Назвал ли человек конвейер явно?
 *
 * По границе слова: «looping» и «пайплайны» считаются, слово внутри чужого
 * слова — нет. Пробелы в начале не мешают (`/autopilot` после пробела тоже
 * найдётся): проверка идёт по всему тексту.
 */
export const mentionsPipelineExplicitly = (userContent: string): boolean => {
  const text = userContent.toLowerCase()
  return PIPELINE_TOKENS.some((t) => new RegExp(`(^|[^\\p{L}])${t}`, "u").test(text))
}

/**
 * ЯВНЫЙ ЗАПУСК КОНВЕЙЕРА В НАЧАЛЕ СООБЩЕНИЯ (оценка 3, п. 4; вопрос К-1 —
 * вариант Б «мягкий»). Для ключа без права «решения» прослойка прав отказывает
 * только на то, по чему сервер САМ запускает конвейер: префикс `/autopilot`
 * или `/loop` в начале текста (пробелы до него не мешают — обработчик
 * обрезает текст по краям). Слова «loop», «pipeline», «autopilot» в обычной
 * речи («The redirect loop is still there», «Fix the CI pipeline») сообщение
 * не останавливают: ход ассистента по сообщению ключа без права «решения» идёт без
 * инструментов `run_pipeline` и `delegate` к своим агентам (второй замок,
 * обязательство ASSISTANT_LOCK). Вернуть строгий вариант — одна правка:
 * условие `content` в `CLI_BODY_TESTS` снова на `mentionsPipelineExplicitly`.
 */
export const startsPipelineExplicitly = (userContent: string): boolean => /^\/(autopilot|loop)(\s|$)/i.test(userContent.trim())

/** Вид сообщения в ленту: обычное, запуск конвейера, выбранный агент. */
export type CliSayKind = "plain" | "pipeline" | "agent"

const nonBlank = (value: unknown): boolean =>
  value !== undefined && value !== null && !(typeof value === "string" && value.trim() === "")

/**
 * Разобрать тело `POST /api/runs/:id/messages` так же, как обработчик:
 * текст обрезается по краям, `mode` и `agentId` читаются из тела. «Конвейер» —
 * поле `mode` или префикс `/autopilot`/`/loop` в начале текста (явный запуск);
 * слова конвейера в обычной речи — «обычное» (их держит второй замок).
 */
export const classifySayMessage = (body: Readonly<Record<string, unknown>>): CliSayKind => {
  const content = typeof body.content === "string" ? body.content.trim() : ""
  if (nonBlank(body.mode) || startsPipelineExplicitly(content)) return "pipeline"
  if (nonBlank(body.agentId)) return "agent"
  return "plain"
}

// ── Условия по телу запроса — исполнимая форма ───────────────────────────

/**
 * Проверка одного поля запроса. `true` — поле поднимает уровень (до права `to`
 * условия: «настройки» или «решения»). Видит и
 * тело, и параметры адреса: часть ручек читает флаги из адреса
 * (`DELETE …/worktree?force=1`), и проверка обязана смотреть туда же, куда
 * смотрит ручка.
 */
export type CliBodyTest = (body: Readonly<Record<string, unknown>>, query: URLSearchParams) => boolean

/** Проверку делает сама ручка: ей нужно сохранённое значение из базы. */
export const CLI_BODY_IN_HANDLER = "in-handler" as const

const has = (field: string): CliBodyTest => (body) => Object.prototype.hasOwnProperty.call(body, field)
const given = (field: string): CliBodyTest => (body) => nonBlank(body[field])
const equals = (field: string, value: unknown): CliBodyTest => (body) => body[field] === value
/** Флаг в адресе — ровно как его читает ручка: `1` или `true` без учёта регистра.
 * Значение в теле тоже считается (ручка его не читает, но отказ в безопасную сторону). */
const queryFlag = (field: string): CliBodyTest => (body, query) =>
  ["1", "true"].includes((query.get(field) ?? "").toLowerCase()) || body[field] === true

/**
 * Исполнимые условия по телу: «МЕТОД путь» → поле → проверка. Ключи полей
 * совпадают с `field` строк таблицы; страж (`cli-scope-matrix.test.ts`)
 * требует, чтобы у каждого условия таблицы была проверка здесь и наоборот.
 *
 * Как читать слова таблицы:
 *  - «задано» — поле есть и не пустое (пустая строка после обрезки — не
 *    задано, ровно как у обработчиков: `body.agentId?.trim() || undefined`);
 *    `null` — задано (явное «сбросить» — тоже смена);
 *  - «есть в теле» — ключ присутствует, какое угодно значение;
 *  - «= true» / «= false» / «= "role_action"» — ровно это значение.
 */
export const CLI_BODY_TESTS: Readonly<Record<string, Readonly<Record<string, CliBodyTest | typeof CLI_BODY_IN_HANDLER>>>> = {
  "PATCH /api/projects/:id": { defaultAgentId: given("defaultAgentId"), githubRepo: given("githubRepo") },
  "PUT /api/projects/:id/profile": {
    // Ручка принимает паспорт ЦЕЛИКОМ: «раздел меняется» видно только по
    // сравнению с сохранённым паспортом — сравнивает сама ручка
    // (`acceptanceSectionChanged`), прослойка прав базу не читает.
    "payload.acceptance": CLI_BODY_IN_HANDLER,
    secretConfirmed: equals("secretConfirmed", true),
  },
  "PATCH /api/projects/:id/repositories/:rid": { branch: has("branch"), versionCheck: has("versionCheck") },
  "POST /api/projects/:id/programs": { kind: given("kind") },
  "PATCH /api/projects/:id/programs/:pid": { kind: given("kind") },
  "POST /api/projects/:id/tasks": {
    agentId: given("agentId"),
    secretConfirmed: equals("secretConfirmed", true),
    origin: equals("origin", "role_action"),
    // «Починить запуск»: ручка превращает это в источник «починка запуска» —
    // перехват паролей снят, шаг «Запуск» не требуется.
    purpose: equals("purpose", "launch-fix"),
  },
  "POST /api/tasks/:id/runs": { agentId: given("agentId"), secretConfirmed: equals("secretConfirmed", true) },
  "POST /api/runs/:id/messages": {
    content: (body) => startsPipelineExplicitly(typeof body.content === "string" ? body.content : ""),
    mode: given("mode"),
    agentId: given("agentId"),
    secretConfirmed: equals("secretConfirmed", true),
  },
  "POST /api/projects/:id/documents/save": { secretConfirmed: equals("secretConfirmed", true) },
  "PUT /api/projects/:id/claude-key": { acknowledgeApiBilling: equals("acknowledgeApiBilling", true) },
  // Ручка читает оба флага из АДРЕСА (`c.req.query`), веб шлёт их так же.
  "DELETE /api/tasks/:id/worktree": { force: queryFlag("force"), ignorePreview: queryFlag("ignorePreview") },
  "PUT /api/preferences/ask-dev-questions": { askDevQuestions: equals("askDevQuestions", false) },
}

export const cliRouteKey = (row: Pick<CliRoute, "method" | "path">): string => `${row.method} ${row.path}`

/** Тело запроса глазами прослойки: не было, JSON-объект, или прочитать нельзя. */
export type CliRequestBody =
  | { readonly kind: "none" }
  | { readonly kind: "json"; readonly value: Readonly<Record<string, unknown>> }
  /** Не JSON-объект (текст, форма, массив, битый JSON). Условия по телу не
   * проверить — строка с условиями требует всех прав своих условий (отказ в безопасную сторону). */
  | { readonly kind: "unreadable" }

/** Разобрать сырой текст тела. Пустое тело — «не было». */
export const cliReadBody = (text: string): CliRequestBody => {
  if (text.trim() === "") return { kind: "none" }
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return { kind: "json", value: value as Readonly<Record<string, unknown>> }
    }
  } catch {
    // ниже — «прочитать нельзя»
  }
  return { kind: "unreadable" }
}

/** Почему уровень поднят: поле тела (с правом, которое оно требует) или нечитаемое тело. */
export type CliRaise =
  | { readonly kind: "field"; readonly condition: CliBodyCondition }
  | { readonly kind: "unreadable-body"; readonly to: CliLevel }

/**
 * Какие поля тела поднимают уровень строки. Проверки «в ручке» здесь
 * пропускаются — их исполняет сама ручка. Нечитаемое тело поднимает до всех
 * прав исполнимых условий строки.
 */
export const cliBodyRaises = (
  row: CliKeyRoute,
  body: CliRequestBody,
  query: URLSearchParams = new URLSearchParams(),
): readonly CliRaise[] => {
  if (row.bodyRaises.length === 0) return []
  const tests = CLI_BODY_TESTS[cliRouteKey(row)] ?? {}
  const executable = row.bodyRaises.filter((cond) => tests[cond.field] !== CLI_BODY_IN_HANDLER)
  if (executable.length === 0) return []
  if (body.kind === "unreadable") {
    return [{ kind: "unreadable-body", to: executable.reduce<CliLevel>((m, c) => cliLevelJoin(m, c.to), "read") }]
  }
  const value = body.kind === "json" ? body.value : {}
  return executable.flatMap((condition): CliRaise[] => {
    const test = tests[condition.field]
    // Условие без исполнимой проверки поднимает уровень (страж такого не допускает).
    return test === undefined || test === CLI_BODY_IN_HANDLER || test(value, query) ? [{ kind: "field", condition }] : []
  })
}

/** Первое поле тела, поднимающее уровень (или `null`). */
export const cliBodyRaise = (row: CliKeyRoute, body: CliRequestBody, query: URLSearchParams = new URLSearchParams()): CliRaise | null =>
  cliBodyRaises(row, body, query)[0] ?? null

/** Право, до которого поднимает одна причина. */
export const cliRaiseTo = (raise: CliRaise): CliLevel => (raise.kind === "field" ? raise.condition.to : raise.to)

/** Что нужно запросу: уровень строки вместе со всеми правами, которые поднимает тело. */
export const cliNeededLevel = (row: CliKeyRoute, body: CliRequestBody, query: URLSearchParams = new URLSearchParams()): CliLevel =>
  cliBodyRaises(row, body, query).reduce<CliLevel>((m, r) => cliLevelJoin(m, cliRaiseTo(r)), row.grant.level)

/** Сравнение двух значений JSON без учёта порядка ключей. */
const sameJson = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameJson(x, b[i]))
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  const ka = Object.keys(ra).filter((k) => ra[k] !== undefined)
  const kb = Object.keys(rb).filter((k) => rb[k] !== undefined)
  return ka.length === kb.length && ka.every((k) => sameJson(ra[k], rb[k]))
}

/**
 * Меняет ли сохранение паспорта раздел «Приёмка». Паспорт приходит целиком,
 * поэтому пропавший раздел — тоже смена (сохранение стёрло бы его).
 */
export const acceptanceSectionChanged = (sentPayload: unknown, storedPayload: unknown): boolean => {
  const pick = (p: unknown): unknown =>
    typeof p === "object" && p !== null ? (p as Record<string, unknown>).acceptance : undefined
  return !sameJson(pick(sentPayload), pick(storedPayload))
}

// ── Стабильные имена → адрес ручки ───────────────────────────────────────

/** Вид параметра по сегменту пути перед ним. Нет в списке — «слово». */
const UUID_SEGMENTS: ReadonlySet<string> = new Set([
  "projects",
  "tasks",
  "runs",
  "contracts",
  "criteria",
  "repositories",
  "programs",
  "artifacts",
  "pull-requests",
  "ssh-servers",
  "mcp-servers",
  "credentials",
  "context-sources",
  "attachments",
  "agents",
  "checks",
  "launch-check",
])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SHA_RE = /^[0-9a-f]{4,64}$/i
/** «Слово»: номер критерия, имя навыка, роль, идентификатор материала. Без
 * косой черты, процента и точек в начале — подставить чужой путь нельзя. */
const SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9._:-]{0,199}$/

export type CliParamKind = "uuid" | "sha" | "segment"

export const cliParamKind = (segmentBefore: string): CliParamKind =>
  UUID_SEGMENTS.has(segmentBefore) ? "uuid" : segmentBefore === "commits" ? "sha" : "segment"

const paramOk = (kind: CliParamKind, value: string): boolean =>
  kind === "uuid" ? UUID_RE.test(value) : kind === "sha" ? SHA_RE.test(value) : SEGMENT_RE.test(value)

const KEY_ROWS: readonly CliKeyRoute[] = CLI_SURFACE.filter((r): r is CliKeyRoute => r.kind === "key")

const BY_NAME: ReadonlyMap<string, CliKeyRoute> = new Map(KEY_ROWS.flatMap((row) => cliNamesOf(row).map((n) => [n, row] as const)))

const BY_ROUTE: ReadonlyMap<string, CliRoute> = new Map(CLI_SURFACE.map((row) => [cliRouteKey(row), row] as const))

/** Строка таблицы по стабильному имени (основному или второму). */
export const cliRowByName = (name: string): CliKeyRoute | undefined => BY_NAME.get(name)

/**
 * Чем сверяется решение человека, принятое ключом (`expectBy` строки
 * таблицы): `"task"` — отпечаток задачи (`task.attention` → `expect`),
 * `"project"` — отпечаток проекта (`project.view` и просмотры раздела →
 * `expect`). `null` — не решение человека или не сверяется (с причиной в
 * таблице). Программа и подсказки берут источник отсюда, а не из своего списка.
 */
export const cliExpectByOf = (name: string): "task" | "project" | null => {
  const row = BY_NAME.get(name)
  if (row === undefined || row.grant.humanDecision !== "yes") return null
  return row.expectBy === "task" || row.expectBy === "project" ? row.expectBy : null
}

/** Откуда агент берёт отпечаток: команда просмотра с полем `expect`. */
export const cliExpectSourceOf = (by: "task" | "project", id?: string): string =>
  by === "task" ? `osina task attention ${id ?? "<task>"}` : `osina project view ${id ?? "<project>"}`

/** Строка таблицы по найденной ручке. */
export const cliRowByRoute = (method: string, path: string): CliRoute | undefined => BY_ROUTE.get(`${method} ${path}`)

export type CliStableResolution =
  /** Адрес не стабильное имя — запрос идёт как есть. */
  | { readonly kind: "not-stable" }
  | { readonly kind: "ok"; readonly name: string; readonly path: string }
  /** Имени нет в таблице (программа новее сервера или опечатка). */
  | { readonly kind: "unknown-action"; readonly name: string }
  /** Параметра нет или он не того вида. */
  | { readonly kind: "bad-param"; readonly name: string; readonly param: string; readonly expected: CliParamKind | "present" }

/**
 * Стабильное имя → адрес ручки. Параметры пути берутся из строки запроса под
 * именами из таблицы (`task.list?project=<id>`); вид каждого проверяется
 * (`uuid`, хеш коммита или «слово» без косой черты). Чистая функция.
 */
export const cliResolveStable = (path: string, query: URLSearchParams): CliStableResolution => {
  if (!path.startsWith(CLI_STABLE_PREFIX)) return { kind: "not-stable" }
  const name = path.slice(CLI_STABLE_PREFIX.length)
  const row = BY_NAME.get(name)
  if (row === undefined) return { kind: "unknown-action", name }
  const segments = row.path.split("/")
  const params = cliParamsOf(row.path)
  let i = 0
  const out: string[] = []
  for (let s = 0; s < segments.length; s++) {
    const segment = segments[s]!
    if (!segment.startsWith(":")) {
      out.push(segment)
      continue
    }
    const param = params[i++] ?? segment.slice(1)
    const value = query.get(param)
    if (value === null || value === "") return { kind: "bad-param", name, param, expected: "present" }
    const kind = cliParamKind(segments[s - 1] ?? "")
    if (!paramOk(kind, value)) return { kind: "bad-param", name, param, expected: kind }
    out.push(encodeURIComponent(value))
  }
  return { kind: "ok", name, path: out.join("/") }
}

// ── Решение прослойки прав ───────────────────────────────────────────────

export type CliRefusalCode =
  | "no-route"
  | "not-in-table"
  | "method-mismatch"
  | "never-via-key"
  | "web-only"
  | "scope-insufficient"
  | "pipeline-needs-decisions"

export type CliDecision =
  | { readonly kind: "pass"; readonly row: CliKeyRoute; readonly needed: CliLevel }
  | {
      readonly kind: "refuse"
      readonly status: 403 | 404
      readonly code: CliRefusalCode
      readonly message: string
      readonly next: string
      readonly needed?: CliLevel
      /** Права, которых ключу не хватает (`settings`, `decisions`, …). */
      readonly missing?: readonly CliRight[]
      readonly raise?: CliRaise
    }

/** Уровень словами для текста отказа (имена уровней — английские, как в `--level`). */
export const CLI_LEVEL_WORD: Readonly<Record<CliLevel, string>> = {
  read: "read",
  work: "work",
  settings: "settings",
  decisions: "decisions",
  "settings+decisions": "settings+decisions",
}

/** HEAD сервер обрабатывает как GET (поправка П-4): тот же маршрут, то же право. */
export const cliNormalizeMethod = (method: string): string => {
  const m = method.toUpperCase()
  return m === "HEAD" ? "GET" : m
}

/**
 * Решить, пропустить ли запрос ключом. ПРАВА РЕШАЕТ НАЙДЕННАЯ РУЧКА: имя
 * действия только сверяется с методом и ручкой — само по себе прав не даёт.
 *
 * `route` — ручка, которую сервер действительно вызовет (`matchedRoutes`), или
 * `null`, если такой нет. `stableName` — имя из исходного адреса
 * `/api/cli/v1/<имя>`, если вызов шёл по нему.
 */
export const cliDecide = (input: {
  readonly scope: CliLevel
  readonly method: string
  readonly route: { readonly method: string; readonly path: string } | null
  readonly stableName: string | null
  readonly body: CliRequestBody
  /** Параметры адреса — для условий, которые ручка читает из адреса. */
  readonly query?: URLSearchParams
}): CliDecision => {
  const method = cliNormalizeMethod(input.method)
  if (input.stableName !== null) {
    const named = BY_NAME.get(input.stableName)
    if (named === undefined || named.method !== method || input.route === null || input.route.path !== named.path || input.route.method !== named.method) {
      return {
        kind: "refuse",
        status: 403,
        code: "method-mismatch",
        message: `The action “${input.stableName}” is called with ${named?.method ?? "?"}, but ${method} arrived`,
        next: "Call the action with its method; the route decides the rights, not the name",
      }
    }
  }
  if (input.route === null) {
    return { kind: "refuse", status: 404, code: "no-route", message: "The server has no such route", next: "Check the path: osina api <method> <path>" }
  }
  const row = cliRowByRoute(input.route.method, input.route.path)
  if (row === undefined) {
    return {
      kind: "refuse",
      status: 403,
      code: "not-in-table",
      message: "This route is not in the action table; it is not available with a key",
      next: "Do it in the browser",
    }
  }
  if (row.kind === "never") {
    return {
      kind: "refuse",
      status: 403,
      code: "never-via-key",
      message: `${cliTitleEn(row)}: never with a key`,
      next: "This is done only in the browser, with the person's own sign-in",
    }
  }
  if (row.kind === "web-only") {
    return { kind: "refuse", status: 403, code: "web-only", message: `${cliTitleEn(row)}: browser only`, next: "Open the app in the browser" }
  }
  const raises = cliBodyRaises(row, input.body, input.query)
  const needed: CliLevel = raises.reduce<CliLevel>((m, r) => cliLevelJoin(m, cliRaiseTo(r)), row.grant.level)
  if (!cliLevelCovers(input.scope, needed)) {
    const missing = cliMissingRights(input.scope, needed)
    // Причина — первое поле, которое требует недостающего права.
    const raise = raises.find((r) => missing.some((m) => cliLevelCovers(cliRaiseTo(r), m))) ?? null
    const why =
      raise === null
        ? ""
        : raise.kind === "unreadable-body"
          ? " (the request body is not a JSON object, so its conditions cannot be checked)"
          : ` (field ${raise.condition.field}: ${cliWhyEn(raise.condition)})`
    // Явный запуск конвейера (префикс /autopilot, /loop, поле mode) — свой код:
    // агенту нужен не «ключ выше вообще», а ответ «конвейер запускает человек».
    const pipeline = raise?.kind === "field" && row.name === "task.say" && (raise.condition.field === "content" || raise.condition.field === "mode")
    return {
      kind: "refuse",
      status: 403,
      code: pipeline ? "pipeline-needs-decisions" : "scope-insufficient",
      message: `${row.name} (${cliTitleEn(row)}) needs a ${CLI_LEVEL_WORD[needed]} key; this key's level is ${CLI_LEVEL_WORD[input.scope]}, it lacks ${missing.join(" and ")}${why}`,
      next: cliNextForMissing(missing, input.scope),
      needed,
      missing,
      ...(raise === null ? {} : { raise }),
    }
  }
  return { kind: "pass", row, needed }
}

/**
 * Что делать, когда ключу не хватает прав. Решения — только человек: в
 * браузере или ключом «decisions»; настройки — ключом «settings»; работа —
 * ключом «work». Ключ любого уровня человек выдаёт кнопкой «Разрешить», без
 * пароля (20.12): уровень он выбирает сам на странице.
 */
export const cliNextForMissing = (missing: readonly CliRight[], have: CliLevel | null = null): string => {
  // Новый вход заменяет текущий ключ, поэтому просить надо уровень, который
  // сохранит и уже имеющиеся права «settings»/«decisions». Иначе агент ходит по
  // кругу: settings → decisions (настройки потеряны) → settings+decisions — на
  // живом онбординге 18.12 так вышло четыре «Разрешить» вместо двух.
  const kept = have === null ? [] : CLI_LEVEL_RIGHTS[have].filter((r) => (r === "settings" || r === "decisions") && !missing.includes(r))
  const want = [...missing, ...kept]
  const keepNote = kept.length === 0 ? "" : ` — this level keeps the ${kept.join(" and ")} right your current key has (a new sign-in replaces the current key)`
  return want.includes("decisions")
    ? want.includes("settings")
      ? `Ask the person to do it in the browser, or to let you sign in with both rights: osina login --level settings+decisions (the person picks the level and presses “Allow”)${keepNote}`
      : `This is the person's decision: ask them to do it in the browser, or to let you sign in with a decisions key: osina login --level decisions (the person picks the level and presses “Allow”)${keepNote}`
    : want.includes("settings")
      ? `Ask the person to do it in the browser, or to let you sign in with a settings key: osina login --level settings (the person picks the level and presses “Allow”)${keepNote}`
      : `A ${want.includes("work") ? "work" : "read"} key is needed: osina login --level ${want.includes("work") ? "work" : "read"} (the person presses “Allow”)`
}

// ── Вид ответа у закреплённых действий ───────────────────────────────────

/** Проверка вида ответа: список расхождений, пустой — вид верный. Лишние
 * поля допустимы; пропавшее или не того типа — расхождение. */
export type CliResponseCheck = (body: unknown) => readonly string[]

const field = (o: unknown, key: string): unknown =>
  typeof o === "object" && o !== null ? (o as Record<string, unknown>)[key] : undefined

const expectString = (path: string, v: unknown): readonly string[] => (typeof v === "string" ? [] : [`${path}: expected a string`])

/**
 * Закреплённые описания ответа по стабильному имени. Срез С1а заводит каркас и
 * описание `whoami`, С1б — `auth.keys`; остальные горячие действия добавляют
 * срезы С2, С3, С5, С6. У строки таблицы с описанием здесь стоит `pinned`.
 */
export const CLI_RESPONSE_CHECKS: Readonly<Partial<Record<string, CliResponseCheck>>> = {
  whoami: (body) => {
    const user = field(body, "user")
    const key = field(body, "key")
    return [
      ...expectString("user.id", field(user, "id")),
      ...expectString("user.email", field(user, "email")),
      ...expectString("key.id", field(key, "id")),
      // Прежний «full» (сервер до разделения уровней 09.12) — тоже уровень: программа читает его как оба права.
      ...(cliLevelFromStored(field(key, "level")) !== null ? [] : ["key.level: expected read | work | settings | decisions | settings+decisions"]),
      ...expectString("key.name", field(key, "name")),
      ...expectString("key.expiresAt", field(key, "expiresAt")),
    ]
  },
  // Свои ключи (С1б). Уровень — любая строка: сервер может ввести новый
  // уровень, и старая программа должна показать список, а не упасть.
  "auth.keys": (body) => {
    const keys = field(body, "keys")
    if (!Array.isArray(keys)) return ["keys: expected a list"]
    return keys.flatMap((k: unknown, i) => [
      ...(["id", "name", "level", "prefix", "createdAt", "expiresAt"] as const).flatMap((name) =>
        expectString(`keys[${i}].${name}`, field(k, name)),
      ),
      ...(field(k, "lastUsedAt") === null ? [] : expectString(`keys[${i}].lastUsedAt`, field(k, "lastUsedAt"))),
      ...(typeof field(k, "current") === "boolean" ? [] : [`keys[${i}].current: expected true | false`]),
      // Ключу адрес и браузер выпуска не отдаются (ревью С1б, З-1).
      ...(field(k, "issuedFrom") === null || field(k, "issuedFrom") === undefined ? [] : [`keys[${i}].issuedFrom: expected null for a key`]),
    ])
  },
  // Решения, принятые моими ключами после визита (оценка дизайна 08.12, находка 3) — плашка веба.
  "auth.decisions": (body) => {
    const entries = field(body, "entries")
    return [
      ...(typeof field(body, "count") === "number" ? [] : ["count: expected a number"]),
      ...expectString("now", field(body, "now")),
      ...(Array.isArray(entries)
        ? entries.flatMap((e: unknown, i) => [
            ...expectString(`entries[${i}].at`, field(e, "at")),
            ...expectString(`entries[${i}].action`, field(e, "action")),
            ...(["keyName", "keyPrefix", "taskId", "taskTitle"] as const).flatMap((k) => (field(e, k) === null ? [] : expectString(`entries[${i}].${k}`, field(e, k)))),
          ])
        : ["entries: expected a list"]),
    ]
  },
  // Горячие действия чтения среза С3 — `cli-read-checks.ts`.
  ...CLI_READ_RESPONSE_CHECKS,
  // Горячие действия записи среза С5 — `cli-write-contract.ts`.
  ...CLI_WRITE_RESPONSE_CHECKS,
  // Гейты и сбои среза С6 — `cli-gate-checks.ts`.
  ...CLI_GATE_RESPONSE_CHECKS,
  // Ручные команды кнопок карточек (ревью дизайна 08.12) — `cli-decision-checks.ts`.
  ...CLI_DECISION_RESPONSE_CHECKS,
}

// ── Совместимость версий программы ───────────────────────────────────────

/**
 * Заголовок, в котором программа `osina` называет свою версию. Сервер по нему
 * решает, не устарела ли программа (architecture §7): устаревшей — 426
 * `cli-outdated` «обновитесь: `osina update`», действие не выполняется.
 * Нет заголовка (скрипт, `curl`) — проверки нет.
 */
export const CLI_VERSION_HEADER = "x-osina-cli-version"

/**
 * МИНИМАЛЬНАЯ СОВМЕСТИМАЯ ВЕРСИЯ ПРОГРАММЫ. Поднимается, когда сервер меняет
 * то, на что опираются уже выпущенные программы (закреплённый вид ответа,
 * смысл стабильного имени). Программа ниже — 426 `cli-outdated`.
 *
 * После С5+С6 программа — 0.3.0 (решения на гейтах требуют `--expect`), а
 * минимум оставлен 0.1.0 сознательно: программу ещё никто не скачивал со
 * стенда, чтение и запись старой программой работают как раньше, а решение
 * без отпечатка получает понятный отказ 400 `expect-required` с советом
 * обновиться — запирать ей и чтение незачем.
 */
export const CLI_MIN_VERSION = "0.1.0"

/**
 * С какой версии программа умеет вход агента в два шага без кода (`osina
 * login --no-wait` → человек жмёт «Разрешить» → `--resume`, программа ждёт
 * нажатия сама; 0.14.0). Инструкция для агента (`/cli/agent.md`) велит
 * обновить программу старее этой; общий минимум `CLI_MIN_VERSION` не
 * поднимается — старая программа работает как раньше (0.13.0 — `--resume
 * --code`, ещё старее — вход по коду на `/cli/login`).
 */
export const CLI_AGENT_LOGIN_MIN_VERSION = "0.14.0"

/** Версия `a.b.c` по частям; хвост `-…` (пререлиз) не учитывается. `null` — не версия. */
const versionParts = (v: string): readonly number[] | null => {
  const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:[-+][0-9A-Za-z.-]*)?$/.exec(v.trim())
  return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])]
}

/** Сравнить версии `a.b.c`: <0, 0, >0. Не-версия считается `0.0.0`. */
export const cliCompareVersions = (a: string, b: string): number => {
  const pa = versionParts(a) ?? [0, 0, 0]
  const pb = versionParts(b) ?? [0, 0, 0]
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/**
 * Устарела ли программа. Нет заголовка — «не знаем», не устарела (скрипты и
 * `curl` версию не шлют). Заголовок не похож на версию — устарела: так
 * назвать себя может только очень старая или сломанная программа.
 */
export const cliVersionOutdated = (header: string | undefined | null, minimum: string = CLI_MIN_VERSION): boolean => {
  if (header === undefined || header === null || header.trim() === "") return false
  if (versionParts(header) === null) return true
  return cliCompareVersions(header, minimum) < 0
}
