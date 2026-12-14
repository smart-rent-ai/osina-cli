/**
 * ВЛОЖЕНИЯ В РАЗГОВОРЕ — общие правила для сервера и веба (план
 * `.omc/plans/file-attachments.md`, §1 и Р-3).
 *
 * Для читателя-аналитика. Человек может приложить к сообщению файл: картинку,
 * PDF или текст. Здесь записано, КАКИЕ файлы принимаются, как они называются в
 * хранилище и какие отказы бывают. Правила общие на обе стороны: веб по ним
 * заранее говорит «такой файл не возьмём», а сервер проверяет то же самое ещё
 * раз уже по содержимому — веб можно обойти, сервер нет.
 *
 * Модуль чистый: ни сети, ни диска, ни базы. Поэтому он целиком проверяется
 * таблицей примеров (`attachments.test.ts`).
 */
import { Schema } from "effect"

/** Род вложения: от него зависит, как файл показывается и кто его читает.
 * Картинку и PDF роль «видит» встроенным инструментом чтения Claude Code; текст
 * читает любой провайдер ролей. */
export type AttachmentKind = "image" | "pdf" | "text"

/** Одна строка белого списка: какой тип отдаём браузеру и какого рода файл. */
export interface AttachmentType {
  readonly kind: AttachmentKind
  /** Тип содержимого при отдаче. Берётся ОТСЮДА, а не из заголовка браузера:
   * браузер присылает то, что ему сказала операционная система, и это не
   * доказательство. */
  readonly mime: string
  /** Файл принимается не как есть, а переводится в текст при приёме:
   * `docx` — документ Word становится Markdown (план `context-import`, §4.3),
   * хранится «имя.docx.md», оригинал не хранится. */
  readonly convert?: "docx"
}

const IMAGE_TYPES: Readonly<Record<string, AttachmentType>> = {
  png: { kind: "image", mime: "image/png" },
  jpg: { kind: "image", mime: "image/jpeg" },
  jpeg: { kind: "image", mime: "image/jpeg" },
  gif: { kind: "image", mime: "image/gif" },
  webp: { kind: "image", mime: "image/webp" },
}

/** Тексты и код. Отдаются всегда как обычный текст — даже `.html`: файл,
 * который человек приложил, не должен исполняться на домене приложения. */
const TEXT_EXTENSIONS = [
  "txt", "md", "markdown", "csv", "tsv", "json", "yaml", "yml", "xml", "html", "htm", "log",
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "vue", "svelte", "py", "rb", "go", "rs", "java", "kt",
  "swift", "c", "h", "cpp", "hpp", "cs", "php", "sql", "sh", "bash", "css", "scss", "less",
  "toml", "ini", "cfg", "conf", "env", "graphql", "proto", "diff", "patch", "rst", "tex",
] as const

const TEXT_TYPE: AttachmentType = { kind: "text", mime: "text/plain; charset=utf-8" }
const PDF_TYPE: AttachmentType = { kind: "pdf", mime: "application/pdf" }
/** Word: на входе архив `.docx`, в хранилище — текст Markdown. */
const DOCX_TYPE: AttachmentType = { kind: "text", mime: "text/plain; charset=utf-8", convert: "docx" }

/** Потолок текста, в который превращается документ Word. Больше — отказ
 * `docx_too_large`: такой документ роль всё равно не прочитала бы целиком. */
export const DOCX_MARKDOWN_MAX_BYTES = 1024 * 1024

/** Имена без расширения, которые всё равно являются текстом. `.env` — нарочно:
 * человек приложит его по ошибке, и именно на нём должно сработать
 * предупреждение о секрете (сценарий ВЛ3), а не отказ по типу. */
const TEXT_BASENAMES = new Set([
  "dockerfile", "makefile", ".env", ".gitignore", ".editorconfig",
  // `.env.*` — только с известными окончаниями (ревью безопасности, L5):
  // произвольное `.env.<что угодно>` было бы лазейкой мимо белого списка.
  ".env.local", ".env.example", ".env.development", ".env.production", ".env.test",
])

/** Расширения, которые отвергаются с СОБСТВЕННЫМ объяснением, а не общим
 * «тип не поддерживается»: человеку важно знать, что делать дальше. */
const OFFICE_EXTENSIONS = new Set(["doc", "ppt", "pptx", "odt", "odp", "rtf"])
/** Таблицы — отказ со своим советом «сохраните как CSV»: CSV роль читает. */
const SPREADSHEET_EXTENSIONS = new Set(["xls", "xlsx", "xlsm", "ods"])
/** Офисные форматы, на которые чат без «Контекста проекта» отвечает
 * `office_deferred` — ровно прежний список, чтобы выключенный рычаг ничего не
 * менял (ревью З4, М-1). */
const OFFICE_DEFERRED_EXTENSIONS = new Set(["doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf"])
const HEIC_EXTENSIONS = new Set(["heic", "heif"])

/** Коды отказа. Веб превращает их в фразу с цифрами (`chat.attachments.refusal.*`),
 * сервер отдаёт их полем `error` вместе с цифрами предела. */
export const ATTACHMENT_REFUSALS = [
  /** Тип не из белого списка (архив, исполняемый файл, видео…). */
  "type_not_allowed",
  /** Word/Excel/PowerPoint — отложено (срез 8): «сохраните как PDF или CSV».
   * Так отвечает чат, пока «Контекст проекта» выключен (ревью З4, М-1). */
  "office_deferred",
  /** Старый Word (`.doc`), PowerPoint, OpenDocument, RTF — «сохраните как PDF
   * или .docx». Так отвечают раздел контекста и чат при включённом контексте:
   * там Word `.docx` принимается и переводится в текст. */
  "office_legacy",
  /** Excel и другие таблицы — «сохраните как CSV» (при включённом контексте). */
  "spreadsheet_as_csv",
  /** Документ Word не перевёлся в текст: повреждён или не уложился во время. */
  "docx_unreadable",
  /** Текст документа Word больше {@link DOCX_MARKDOWN_MAX_BYTES}, или архив
   * распаковывается в нарочито большой объём («zip-бомба»). */
  "docx_too_large",
  /** В документе Word нет текста (например, одни картинки) — роли читать
   * нечего; совет — приложить его как PDF. */
  "docx_no_text",
  /** Фото HEIC с iPhone, если браузер не перевёл его в JPEG сам. */
  "heic",
  /** SVG — документ со скриптом, а не картинка. */
  "svg",
  /** Расширение обещает одно, первые байты говорят другое. */
  "bytes_mismatch",
  /** Текстовый файл не в UTF-8 или с нулевыми байтами. */
  "not_utf8",
  /** Пустой файл. */
  "empty_file",
  /** Больше предела на файл. */
  "too_large",
  /** Больше предела файлов в одном сообщении. */
  "too_many",
  /** Квота проекта исчерпана. */
  "project_quota",
  /** PDF длиннее предела страниц. */
  "pdf_too_many_pages",
  /** PDF не разобрался за отведённое время или повреждён: ни число страниц,
   * ни ключи в тексте проверить нельзя — такой файл не принимается. */
  "pdf_unreadable",
  /** Квота всех проектов человека исчерпана. */
  "user_quota",
  /** Сервер занят приёмом других файлов этого человека — повторить чуть позже. */
  "busy",
  /** Имя файла непригодно (после очистки от управляющих знаков пусто или
   * база его не приняла). */
  "bad_name",
  /** Хранилище не ответило — загрузка честно не состоялась. */
  "storage_unavailable",
  /** Вложение в сообщении чужое, удалённое или уже отправленное. */
  "attachment_not_available",
] as const
export type AttachmentRefusal = (typeof ATTACHMENT_REFUSALS)[number]

export const isAttachmentRefusal = (value: unknown): value is AttachmentRefusal =>
  typeof value === "string" && (ATTACHMENT_REFUSALS as readonly string[]).includes(value)

/** Пределы по умолчанию (решение заказчика В-2). На стенде меняются
 * настройками `ATTACHMENTS_MAX_FILE_MB`, `ATTACHMENTS_MAX_PER_MESSAGE`,
 * `ATTACHMENTS_MAX_PROJECT_MB`. */
export const ATTACHMENT_DEFAULT_LIMITS = {
  maxFileMb: 10,
  maxPerMessage: 5,
  maxProjectMb: 200,
} as const

/** PDF длиннее этого — отказ (§5 «Место и деньги»): каждая страница стоит
 * роли полторы-три тысячи токенов при каждом перечитывании. */
export const ATTACHMENT_PDF_MAX_PAGES = 100

/** С этой длины роль получает подсказку «читай по диапазонам страниц». */
export const ATTACHMENT_PDF_RANGE_HINT_PAGES = 10

/** Расширение имени в нижнем регистре, без точки; `""` — расширения нет. */
export const attachmentExtension = (name: string): string => {
  const base = name.split(/[\\/]/).at(-1) ?? ""
  const dot = base.lastIndexOf(".")
  if (dot <= 0) return ""
  return base.slice(dot + 1).toLowerCase()
}

/** Что делать с файлом по одному только имени: тип из белого списка или код
 * отказа. Решение по имени — ПЕРВАЯ из двух проверок; вторая —
 * {@link checkAttachmentBytes} по содержимому.
 *
 * `docx` — принимается ли Word `.docx` (план `context-import`). Он
 * принимается в разделе «Контекст проекта» и в чате, ТОЛЬКО когда контекст
 * включён на стенде (ревью З4, М-1). Без него — ответы до контекста: Word,
 * Excel и PowerPoint одинаково получают `office_deferred`. */
export const attachmentTypeByName = (
  name: string,
  opts: { readonly docx?: boolean } = {},
): { readonly ok: true; readonly type: AttachmentType } | { readonly ok: false; readonly refusal: AttachmentRefusal } => {
  const base = (name.split(/[\\/]/).at(-1) ?? "").toLowerCase()
  if (TEXT_BASENAMES.has(base)) return { ok: true, type: TEXT_TYPE }
  const ext = attachmentExtension(name)
  const image = IMAGE_TYPES[ext]
  if (image) return { ok: true, type: image }
  if (ext === "pdf") return { ok: true, type: PDF_TYPE }
  if ((TEXT_EXTENSIONS as readonly string[]).includes(ext)) return { ok: true, type: TEXT_TYPE }
  if (opts.docx === true) {
    if (ext === "docx") return { ok: true, type: DOCX_TYPE }
    if (SPREADSHEET_EXTENSIONS.has(ext)) return { ok: false, refusal: "spreadsheet_as_csv" }
    if (OFFICE_EXTENSIONS.has(ext)) return { ok: false, refusal: "office_legacy" }
  } else if (OFFICE_DEFERRED_EXTENSIONS.has(ext)) {
    return { ok: false, refusal: "office_deferred" }
  }
  if (HEIC_EXTENSIONS.has(ext)) return { ok: false, refusal: "heic" }
  if (ext === "svg") return { ok: false, refusal: "svg" }
  return { ok: false, refusal: "type_not_allowed" }
}

/** Управляющие знаки (включая нулевой байт и переводы строк) и знаки смены
 * направления письма (U+202A–U+202E, U+2066–U+2069) — их в имени файла быть не
 * должно (ревью безопасности, L4). Второе — классическая подделка: «отчёт‮fdp.exe»
 * на экране читается как «отчётexe.pdf». */
// eslint-disable-next-line no-control-regex
const NAME_JUNK = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g

/** Имя файла после очистки: без управляющих и «направляющих» знаков, без
 * крайних пробелов, не длиннее 255 знаков. Пустой результат — имя непригодно. */
export const cleanAttachmentName = (name: string): string => name.replace(NAME_JUNK, "").trim().slice(0, 255)

/** Расширения, которые операционная система человека может ИСПОЛНИТЬ двойным
 * щелчком (или браузер — открыв локальный файл). Такой файл скачивается с
 * дописанным `.txt` (ревью безопасности, L5): содержимое то же, но щелчок по
 * нему откроет текстовый редактор, а не запустит сценарий. */
const RUNNABLE_EXTENSIONS = new Set([
  "js", "mjs", "cjs", "jsx", "sh", "bash", "bat", "cmd", "ps1", "hta", "vbs", "wsf",
  "py", "rb", "pl", "php", "html", "htm",
])

/** Имя, под которым файл отдаётся на скачивание. */
export const attachmentDownloadName = (name: string): string =>
  RUNNABLE_EXTENSIONS.has(attachmentExtension(name)) ? `${name}.txt` : name

/** Значение атрибута `accept` у выбора файла. На телефоне по нему система
 * предлагает «Фото» и «Файлы», а не всё подряд. */
export const ATTACHMENT_ACCEPT = [
  "image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/*",
  ...Object.keys(IMAGE_TYPES).map((e) => `.${e}`),
  ".pdf",
  ...TEXT_EXTENSIONS.map((e) => `.${e}`),
].join(",")

/** То же с Word `.docx` — для чата при включённом «Контексте проекта». */
export const ATTACHMENT_ACCEPT_WITH_DOCX = [
  ATTACHMENT_ACCEPT,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".docx",
].join(",")

const startsWith = (bytes: Uint8Array, sig: readonly number[], offset = 0): boolean =>
  bytes.length >= offset + sig.length && sig.every((b, i) => bytes[offset + i] === b)

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0))

/** Первые байты каждого рода картинки. */
const imageMagicOk = (mime: string, bytes: Uint8Array): boolean => {
  switch (mime) {
    case "image/png":
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    case "image/jpeg":
      return startsWith(bytes, [0xff, 0xd8, 0xff])
    case "image/gif":
      return startsWith(bytes, ascii("GIF87a")) || startsWith(bytes, ascii("GIF89a"))
    case "image/webp":
      return startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)
    default:
      return false
  }
}

/** Корректный ли это UTF-8 без нулевых байт. Нулевой байт в «тексте» — почти
 * всегда двоичный файл с текстовым расширением. */
export const isCleanUtf8 = (bytes: Uint8Array): boolean => {
  if (bytes.includes(0)) return false
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    return true
  } catch {
    return false
  }
}

/** Вторая проверка — по содержимому. `null` — файл тот, за кого себя выдаёт. */
export const checkAttachmentBytes = (type: AttachmentType, bytes: Uint8Array): AttachmentRefusal | null => {
  if (bytes.length === 0) return "empty_file"
  if (type.kind === "image") return imageMagicOk(type.mime, bytes) ? null : "bytes_mismatch"
  if (type.kind === "pdf") return startsWith(bytes, ascii("%PDF-")) ? null : "bytes_mismatch"
  // `.docx` — это zip-архив: первые байты «PK\x03\x04».
  if (type.convert === "docx") return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ? null : "bytes_mismatch"
  return isCleanUtf8(bytes) ? null : "not_utf8"
}

const CYRILLIC: Readonly<Record<string, string>> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
}

/**
 * Безопасная форма имени — для ключа в хранилище, пути в рабочем месте и
 * латинского запасного имени при скачивании. ИСХОДНОЕ имя при этом не теряется:
 * оно хранится в таблице, и человек и роль видят именно его (§2а п.2).
 *
 * Кириллица переводится в латиницу («ТЗ на доработку.pdf» →
 * «TZ-na-dorabotku.pdf»), всё прочее, кроме букв, цифр, точки, дефиса и
 * подчёркивания, — в дефис. Ведущие точки убираются (скрытых файлов не нужно),
 * расширение сохраняется. Пустая основа заменяется на `file`.
 */
export const safeAttachmentName = (name: string): string => {
  const base = name.split(/[\\/]/).at(-1) ?? ""
  const ext = attachmentExtension(base).replace(/[^a-z0-9]/g, "").slice(0, 16)
  const rawStem = ext === "" ? base : base.slice(0, base.lastIndexOf("."))
  const translit = [...rawStem]
    .map((ch) => {
      const lower = ch.toLowerCase()
      const mapped = CYRILLIC[lower]
      if (mapped === undefined) return ch
      return ch === lower ? mapped : mapped.charAt(0).toUpperCase() + mapped.slice(1)
    })
    .join("")
  const stem = translit
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80)
    .replace(/[.-]+$/, "")
  const safeStem = stem === "" ? "file" : stem
  return ext === "" ? safeStem : `${safeStem}.${ext}`
}

/** Состояние вложения. `uploading` — место в квоте занято, файл пишется в
 * хранилище; `uploaded` — загружено, но ещё ни к чему не привязано
 * (чип над полем ввода); `attached` — ушло вместе с сообщением; `deleted` —
 * удалено человеком (строка остаётся, чтобы лента сказала «вложение удалено»). */
export const AttachmentState = Schema.Literal("uploading", "uploaded", "attached", "deleted")
export type AttachmentState = typeof AttachmentState.Type

/** Как вложение видят лента, чип и вкладка «Документы». */
export const AttachmentView = Schema.Struct({
  id: Schema.String,
  /** Исходное имя — как его назвал человек, в том числе по-русски. */
  name: Schema.String,
  mime: Schema.String,
  kind: Schema.Literal("image", "pdf", "text"),
  size: Schema.Number,
  state: AttachmentState,
  /** Фильтр нашёл в тексте что-то похожее на ключ или пароль. Картинки не
   * проверяются, и для них здесь всегда `false`. */
  secretSuspected: Schema.Boolean,
  /** Прошёл ли фильтр секретов по содержимому на самом деле. `false` у
   * картинок (их фильтр не читает) и у PDF, текст которого не успел
   * извлечься (ревью безопасности, L3): такой файл показывается с пометкой
   * «не проверен на секреты», а не как «чистый». */
  secretChecked: Schema.Boolean,
  /** Число страниц PDF; `null` у остальных родов. */
  pages: Schema.NullOr(Schema.Number),
  createdAt: Schema.String,
  messageId: Schema.NullOr(Schema.String),
  runId: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  /** Название задачи — для раздела «Вложения» на вкладке «Документы». */
  taskTitle: Schema.optional(Schema.NullOr(Schema.String)),
})
export type AttachmentView = typeof AttachmentView.Type

/** Документ раздела «Контекст проекта» (план `context-import`): файл, который
 * роли видят во всех задачах проекта. Живёт в той же таблице вложений, но
 * не принадлежит ни сообщению, ни задаче. */
export const ContextDocumentView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  mime: Schema.String,
  kind: Schema.Literal("image", "pdf", "text"),
  size: Schema.Number,
  /** Первый заголовок или первая строка текста (у PDF — извлечённого), до
   * 120 знаков; `null` — у картинок, у PDF без текста и там, где строка похожа
   * на секрет. */
  outline: Schema.NullOr(Schema.String),
  /** Фильтр нашёл похожее на ключ или пароль: роли документ не получают,
   * пока человек не нажмёт «Оставить, я проверил». */
  secretSuspected: Schema.Boolean,
  secretChecked: Schema.Boolean,
  /** Человек нажал «Оставить, я проверил». */
  contextConfirmed: Schema.Boolean,
  pages: Schema.NullOr(Schema.Number),
  createdAt: Schema.String,
  /** Откуда документ (задача ALL-9): из подключённого источника — его id,
   * вид и ссылка на оригинал; загруженный файлом — `null` или поля нет. */
  source: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        sourceId: Schema.String,
        kind: Schema.Literal("confluence", "figma", "gdrive"),
        url: Schema.NullOr(Schema.String),
      }),
    ),
  ),
})
export type ContextDocumentView = typeof ContextDocumentView.Type

/** Ответ списка контекста: документы и занятое место — общее с вложениями
 * чата («занято X из 200 МБ»). */
export interface ContextListView {
  readonly documents: readonly ContextDocumentView[]
  readonly usedBytes: number
  readonly maxBytes: number
}

/** Что знает о вложениях веб: включены ли они на стенде и с какими пределами.
 * `textOnly` — стенд переключён на запасной провайдер ролей, который картинки и
 * PDF не читает (§2 Р-2): лента об этом честно предупреждает. */
export interface AttachmentsClientConfig {
  readonly enabled: boolean
  readonly maxFileMb: number
  readonly maxPerMessage: number
  readonly maxProjectMb: number
  readonly textOnly: boolean
}

/** Текст сообщения, когда человек прислал одни файлы (§2а п.5): им становятся
 * исходные имена через запятую. Из него же выводится заголовок задачи. */
export const attachmentOnlyMessageText = (names: readonly string[]): string => names.join(", ")
