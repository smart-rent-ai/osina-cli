/**
 * ИСТОЧНИКИ КОНТЕКСТА — общие правила для сервера и веба (задача ALL-9,
 * «Контекст проекта из Confluence, Figma и Google Drive»).
 *
 * Для читателя-аналитика. Кроме загрузки файлом, документы в «Контекст
 * проекта» можно взять из внешнего сервиса: страницы Confluence, кадры Figma,
 * файлы папки Google Drive. Человек вставляет ссылку, видит список документов
 * по ней и отмечает нужные — в контекст попадают только отмеченные, снимком.
 * Изменения в источнике подтягивает кнопка «Обновить»; сама система источник
 * не отслеживает.
 *
 * Здесь записано то, что обе стороны обязаны понимать одинаково: какие ссылки
 * подходят какому сервису, сколько документов можно взять за раз, как
 * называется файл с кодом проекта для папки Drive и в каком виде сервер
 * отвечает. Веб по этим правилам сразу говорит «ссылка не подходит», сервер
 * проверяет то же самое ещё раз — веб можно обойти, сервер нет.
 *
 * Модуль чистый: ни сети, ни базы. Проверяется `context-sources.test.ts`.
 */

/** Вид источника. */
export type ContextSourceKind = "confluence" | "figma" | "gdrive"

export const CONTEXT_SOURCE_KINDS: readonly ContextSourceKind[] = ["confluence", "figma", "gdrive"]

export const isContextSourceKind = (v: unknown): v is ContextSourceKind =>
  typeof v === "string" && (CONTEXT_SOURCE_KINDS as readonly string[]).includes(v)

/**
 * ТИП ИСТОЧНИКА: документация или дизайны (задача ALL-23, часть 2).
 *
 * Для читателя-аналитика. Confluence и Google Drive — это документация
 * проекта: текст, который роли читают и в который система умеет писать.
 * Figma — не документация, а дизайны: оттуда берутся картинки макетов.
 * Разница не косметическая: контракт фичи публикуется в документацию, и
 * Figma хранилищем спецификации быть не может ни при каких условиях.
 */
export type ContextSourceCategory = "docs" | "designs"

export const contextSourceCategory = (kind: ContextSourceKind): ContextSourceCategory =>
  kind === "figma" ? "designs" : "docs"

/** Может ли источник этого вида быть хранилищем спецификации — местом, куда
 * публикуется контракт фичи. Только документация; Figma — никогда. */
export const canHoldSpec = (kind: ContextSourceKind): boolean => contextSourceCategory(kind) === "docs"

/**
 * ХРАНИЛИЩЕ СПЕЦИФИКАЦИИ — куда ложится контракт фичи (задача ALL-23, часть 2).
 *
 * Для читателя-аналитика. В корне подключённой папки (Google Drive) или
 * пространства (Confluence) система держит одно место для контрактов —
 * `feature-spec`. Внутри — по папке (или странице) на фичу, а в ней три
 * документа: `product` (продуктовая часть), `dev` (часть разработки) и
 * `qa` (тест-план). Повторная публикация по той же фиче находит то же место
 * по имени и обновляет те же три документа, а не плодит новые.
 */
export const SPEC_STORE_ROOT = "feature-spec"

export const SPEC_CONTRACT_PARTS = ["product", "dev", "qa"] as const
export type SpecContractPart = (typeof SPEC_CONTRACT_PARTS)[number]

/** Имя фичи в пути: без знаков, которые ломают имя папки или заголовок
 * страницы, не длиннее 120 знаков. Пусто — `feature`. */
export const specFeatureName = (raw: string): string => {
  const base = raw
    .replace(/[\u0000-\u001f\u007f/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
    .trim()
  return base === "" ? "feature" : base
}

/** Путь папки фичи: `feature-spec/<фича>`. */
export const specFeaturePath = (feature: string): string => `${SPEC_STORE_ROOT}/${specFeatureName(feature)}`

/** Путь документа контракта: `feature-spec/<фича>/product`. */
export const specDocPath = (feature: string, part: SpecContractPart): string => `${specFeaturePath(feature)}/${part}`

/** Сколько документов можно отметить за один импорт или одно «Изменить
 * выбор». Больше — отказ целиком, ничего не импортируется. */
export const CONTEXT_SOURCE_MAX_DOCS = 50

/** Расширения файлов, которые раздел «Контекст проекта» принимает как есть —
 * для обычных файлов папки Drive. Остальные показываются в списке
 * недоступными для выбора. Тот же набор, что у загрузки файлом. */
export const CONTEXT_FILE_EXTENSIONS: readonly string[] = [
  "md", "markdown", "txt", "csv", "json", "docx", "pdf", "png", "jpg", "jpeg", "gif", "webp",
]

/**
 * Имя файла с кодом проекта, который человек кладёт в папку Drive.
 *
 * Зачем он нужен. «Робот» (служебный аккаунт Google стенда) один на все
 * проекты, и любая папка, которой с ним поделились, видна ему целиком. Без
 * проверки один проект мог бы забрать документы чужой папки, просто вставив
 * её ссылку. Положить файл в папку может только тот, у кого есть право
 * записи в неё, — значит, файл с кодом ЭТОГО проекта доказывает, что папку
 * подключает её хозяин.
 */
export const driveCodeFileName = (code: string): string => `sdai-${code}.txt`

/** Отказ разбора ссылки. `bad_link` — ссылка не этого сервиса;
 * `gdrive_not_folder` — ссылка Google, но на отдельный файл, а не на папку. */
export type SourceLinkRefusal = "bad_link" | "gdrive_not_folder"

/** Разобранная ссылка. */
export type ParsedSourceLink =
  | {
      readonly ok: true
      readonly kind: "confluence"
      /** Адрес сайта Atlassian Cloud без хвоста: `https://acme.atlassian.net`. */
      readonly site: string
      readonly spaceKey: string
      /** Ссылка на страницу — её номер; на пространство — `null`. */
      readonly pageId: string | null
    }
  | { readonly ok: true; readonly kind: "figma"; readonly fileKey: string }
  | { readonly ok: true; readonly kind: "gdrive"; readonly folderId: string }
  | { readonly ok: false; readonly refusal: SourceLinkRefusal }

const asUrl = (raw: string): URL | null => {
  try {
    const u = new URL(raw.trim())
    return u.protocol === "https:" ? u : null
  } catch {
    return null
  }
}

/** Сайт Atlassian Cloud. Только `*.atlassian.net`: ключ из «Доступов» уходит
 * на этот адрес, и произвольный адрес означал бы отдать ключ чужому серверу. */
const ATLASSIAN_HOST = /^[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$/i
const SPACE_KEY = /^~?[A-Za-z0-9_-]{1,255}$/
const FIGMA_HOSTS = new Set(["figma.com", "www.figma.com"])
const FIGMA_KEY = /^[A-Za-z0-9]{10,64}$/
const DRIVE_ID = /^[A-Za-z0-9_-]{10,128}$/

const parseConfluence = (u: URL): ParsedSourceLink => {
  if (!ATLASSIAN_HOST.test(u.hostname)) return { ok: false, refusal: "bad_link" }
  // /wiki/spaces/<KEY>[/overview|/pages/<id>[/<title>]]
  const parts = u.pathname.split("/").filter((p) => p !== "")
  if (parts[0] !== "wiki" || parts[1] !== "spaces" || parts[2] === undefined) return { ok: false, refusal: "bad_link" }
  const spaceKey = decodeURIComponent(parts[2])
  if (!SPACE_KEY.test(spaceKey)) return { ok: false, refusal: "bad_link" }
  let pageId: string | null = null
  if (parts[3] === "pages") {
    const id = parts[4] === "edit-v2" ? parts[5] : parts[4]
    if (id === undefined || !/^\d{1,20}$/.test(id)) return { ok: false, refusal: "bad_link" }
    pageId = id
  }
  return { ok: true, kind: "confluence", site: `https://${u.hostname.toLowerCase()}`, spaceKey, pageId }
}

const parseFigma = (u: URL): ParsedSourceLink => {
  if (!FIGMA_HOSTS.has(u.hostname.toLowerCase())) return { ok: false, refusal: "bad_link" }
  // /file/<key>/…, /design/<key>/…, ветка: /design/<key>/branch/<branchKey>/…
  const parts = u.pathname.split("/").filter((p) => p !== "")
  if ((parts[0] !== "file" && parts[0] !== "design") || parts[1] === undefined) return { ok: false, refusal: "bad_link" }
  const key = parts[2] === "branch" && parts[3] !== undefined ? parts[3] : parts[1]
  if (!FIGMA_KEY.test(key)) return { ok: false, refusal: "bad_link" }
  return { ok: true, kind: "figma", fileKey: key }
}

const parseDrive = (u: URL): ParsedSourceLink => {
  const host = u.hostname.toLowerCase()
  const parts = u.pathname.split("/").filter((p) => p !== "")
  if (host === "docs.google.com") {
    // Документ, таблица или презентация по отдельности — это файл, не папка.
    return ["document", "spreadsheets", "presentation", "forms", "drawings"].includes(parts[0] ?? "")
      ? { ok: false, refusal: "gdrive_not_folder" }
      : { ok: false, refusal: "bad_link" }
  }
  if (host !== "drive.google.com") return { ok: false, refusal: "bad_link" }
  // /drive/folders/<id>, /drive/u/<n>/folders/<id>
  const at = parts.indexOf("folders")
  if (parts[0] === "drive" && at > 0) {
    const id = parts[at + 1]
    return id !== undefined && DRIVE_ID.test(id) ? { ok: true, kind: "gdrive", folderId: id } : { ok: false, refusal: "bad_link" }
  }
  // /file/d/<id>, /open?id=<id> — отдельный файл.
  if (parts[0] === "file" || parts[0] === "open" || parts[0] === "uc") return { ok: false, refusal: "gdrive_not_folder" }
  return { ok: false, refusal: "bad_link" }
}

/** Разобрать ссылку для выбранного вида источника. */
export const parseSourceLink = (kind: ContextSourceKind, raw: string): ParsedSourceLink => {
  const u = asUrl(raw)
  if (!u) return { ok: false, refusal: "bad_link" }
  if (kind === "confluence") return parseConfluence(u)
  if (kind === "figma") return parseFigma(u)
  return parseDrive(u)
}

/** Во что документ превращается при импорте. `file` — файл Drive как есть. */
export type SourceDocFormat = "markdown" | "png" | "csv" | "pdf" | "file"

/** Почему документ нельзя отметить. */
export type SourceDocUnavailable = "unsupported_type" | "subfolder"

/** Строка списка документов по ссылке. */
export interface SourceDocumentEntryView {
  /** Идентификатор документа в самом сервисе. */
  readonly id: string
  readonly title: string
  /** Группа в списке: страница файла Figma; у остальных — `null`. */
  readonly group: string | null
  /** Ссылка на оригинал. */
  readonly url: string | null
  readonly format: SourceDocFormat
  readonly available: boolean
  readonly reason: SourceDocUnavailable | null
  /** Документ уже в контексте (для «Изменить выбор»). */
  readonly selected: boolean
}

/** Ответ предпросмотра: название источника и его документы. */
export interface SourcePreviewView {
  readonly title: string
  readonly documents: readonly SourceDocumentEntryView[]
}

/** Подключённый источник — строка раздела «Контекст проекта». */
export interface ContextSourceView {
  readonly id: string
  readonly kind: ContextSourceKind
  /** Пространство, страница, файл или папка — как названо в сервисе. */
  readonly title: string
  readonly url: string
  readonly documentCount: number
  /** Когда снимок брался последний раз (подключение, «Изменить выбор»,
   * «Обновить»). */
  readonly refreshedAt: string | null
  /** Код причины последнего отказа «Обновить»; `null` — всё прошло. */
  readonly lastError: string | null
  readonly lastErrorAt: string | null
  /** Имя записи «Доступов», которой источник ходит в сервис (само значение
   * ключа никогда не покидает сервер). У Drive — `null`. */
  readonly credentialName: string | null
  readonly accountEmail: string | null
  readonly createdAt: string
}

/** Ключ из «Доступов», который можно выбрать в форме Confluence или Figma. */
export interface SourceCredentialOption {
  readonly id: string
  readonly name: string
  readonly kind: string
}

/** Выбор хранилища спецификации у проекта (задача ALL-23, часть 2). */
export interface SpecStoreChoiceView {
  /** Что выбрал человек; `null` — не выбирал. */
  readonly chosenSourceId: string | null
  /** Какой источник действует СЕЙЧАС: выбор человека, а при единственном
   * подходящем источнике — он сам. `null` — писать некуда. */
  readonly activeSourceId: string | null
  /** Подключённые источники, которые можно выбрать хранилищем (документация;
   * Figma здесь не бывает). */
  readonly candidateIds: readonly string[]
}

/** Всё, что раздел знает об источниках проекта. */
export interface ContextSourcesStateView {
  readonly sources: readonly ContextSourceView[]
  readonly credentials: readonly SourceCredentialOption[]
  readonly specStore: SpecStoreChoiceView
  readonly drive: {
    /** На стенде настроен «робот» — служебный аккаунт Google. */
    readonly configured: boolean
    /** Адрес робота, с которым человек делится папкой. */
    readonly robotEmail: string | null
    /** Код проекта: свой у каждого проекта. */
    readonly code: string
    /** Имя файла, который нужно положить в папку: `sdai-<код>.txt`. */
    readonly fileName: string
  }
}

/** Итог «Обновить». */
export interface SourceRefreshView {
  readonly updated: number
  readonly unchanged: number
  readonly removed: number
  /** Изменённые документы, которые не прошли проверки приёма (например,
   * выросли больше предела) — у них осталась прежняя версия. */
  readonly failed: number
  readonly source: ContextSourceView
}

/** Документ, который не прошёл приём при импорте, с кодом причины. */
export interface SourceSkippedView {
  readonly id: string
  readonly title: string
  readonly error: string
}
