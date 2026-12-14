/**
 * РАЗДЕЛЫ ПРОГРАММ В ОБЩЕЙ ИНСТРУКЦИИ ПО ПРОВЕРКЕ (план
 * `.omc/plans/qa-programs-instructions.md`, срез С3, рычаг `CHECK_INSTRUCTIONS`).
 *
 * Для читателя-аналитика. Общая инструкция по проверке — это нынешний шаг
 * «Как проверять работу» плюс по разделу на каждую программу проекта:
 * - у сервера — «Как поднять» и «База данных»;
 * - у сайта — «Как поднять» и «Куда входить»;
 * - у «другого» — «Как поднять»;
 * - у Android и iOS разделов нет: их проверка — в следующей фазе.
 *
 * «База данных» — это ИМЯ доступа из вкладки «Доступы» (например,
 * `DATABASE_URL`) или отметка «поднимается при запуске проекта». Адрес базы с
 * паролем сюда не пишется никогда: значение доступа хранится зашифрованным и
 * получает его только запущенное приложение.
 *
 * Здесь — общие для сервера и экрана правила: какие разделы у какой
 * программы, что считается заполненным ({@link missingInstructionSections}) и
 * как читается выбор базы. Чистые функции, без базы и без сети.
 */
import { Schema } from "effect"

/** Тип программы продукта (тот же набор, что у блока «Программы», срез С2).
 * Программа «Автотесты» (ALL-66) сюда не входит: это не часть продукта, и
 * разделов инструкции («Как поднять» и т. п.) у неё нет. */
export type InstructionProgramKind = "backend" | "web" | "android" | "ios" | "other"

/** Раздел программы: «Как поднять», «База данных», «Куда входить». */
export type InstructionSection = "run" | "database" | "loginPath"

/** Какие разделы есть у программы какого типа. Android/iOS — пусто:
 * проверка мобильных программ в следующей фазе. */
export const INSTRUCTION_SECTIONS: Readonly<Record<InstructionProgramKind, readonly InstructionSection[]>> = {
  backend: ["run", "database"],
  web: ["run", "loginPath"],
  other: ["run"],
  android: [],
  ios: [],
}

/** Тип программы продукта, у которой бывают разделы инструкции. */
export const isInstructionProgramKind = (kind: string): kind is InstructionProgramKind =>
  Object.hasOwn(INSTRUCTION_SECTIONS, kind)

/**
 * Разделы программы по типу, прочитанному из базы или ответа сервера. Тип,
 * которого здесь нет (например, «Автотесты», ALL-66, или тип из будущей версии),
 * — пусто: у такой программы разделов нет, и чтение не падает.
 */
export const sectionsOfKind = (kind: string): readonly InstructionSection[] =>
  isInstructionProgramKind(kind) ? INSTRUCTION_SECTIONS[kind] : []

/** База программы: поднимается при запуске проекта или доступ из «Доступов»
 * по имени. Значения доступа здесь нет и быть не может. */
export type DatabaseChoice = { readonly kind: "launch" } | { readonly kind: "credential"; readonly name: string }

/** Заполненные разделы одной программы. Пустой раздел — отсутствие поля. */
export interface ProgramInstructionFields {
  readonly run?: string
  readonly database?: DatabaseChoice
  readonly loginPath?: string
}

/** Наибольшая длина «Как поднять» и «Куда входить» — это записка, а не документ. */
export const INSTRUCTION_RUN_MAX = 500
export const INSTRUCTION_LOGIN_PATH_MAX = 200

/** Имя доступа — как имя переменной окружения (то же правило, что у
 * фрагмента `credential`). */
export const CREDENTIAL_NAME_PATTERN = /^[A-Z0-9_]{1,64}$/

/** Слово роли и экрана для «поднимается при запуске». */
export const DATABASE_AT_LAUNCH = "launch"

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

/**
 * Выбор базы из того, что прислали: `"launch"`, имя доступа строкой или
 * `{ kind, name }`. `null` — это не имя доступа и не «при запуске» (например,
 * адрес `postgres://user:pw@…`): такое не записывается нигде.
 */
export const parseDatabaseChoice = (raw: unknown): DatabaseChoice | null => {
  if (typeof raw === "string") {
    const v = raw.trim()
    if (v === DATABASE_AT_LAUNCH) return { kind: "launch" }
    return CREDENTIAL_NAME_PATTERN.test(v) ? { kind: "credential", name: v } : null
  }
  if (!isRecord(raw)) return null
  if (raw.kind === "launch") return { kind: "launch" }
  if (raw.kind === "credential" && typeof raw.name === "string" && CREDENTIAL_NAME_PATTERN.test(raw.name)) {
    return { kind: "credential", name: raw.name }
  }
  return null
}

const cleanText = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined
  const text = v.replace(/\s+/g, " ").trim()
  return text === "" ? undefined : text.slice(0, max)
}

/** Разделы из сохранённого тела (чтение, мягко: чужая форма — пусто). */
export const parseProgramInstructionFields = (raw: unknown): ProgramInstructionFields => {
  if (!isRecord(raw)) return {}
  const run = cleanText(raw.run, INSTRUCTION_RUN_MAX)
  const loginPath = cleanText(raw.loginPath, INSTRUCTION_LOGIN_PATH_MAX)
  const database = raw.database === undefined ? null : parseDatabaseChoice(raw.database)
  return {
    ...(run === undefined ? {} : { run }),
    ...(database === null ? {} : { database }),
    ...(loginPath === undefined ? {} : { loginPath }),
  }
}

/** Только разделы, которые есть у программы этого типа. */
export const fieldsForKind = (
  fields: ProgramInstructionFields,
  kind: InstructionProgramKind,
): ProgramInstructionFields => {
  const allowed = sectionsOfKind(kind)
  return {
    ...(allowed.includes("run") && fields.run !== undefined ? { run: fields.run } : {}),
    ...(allowed.includes("database") && fields.database !== undefined ? { database: fields.database } : {}),
    ...(allowed.includes("loginPath") && fields.loginPath !== undefined ? { loginPath: fields.loginPath } : {}),
  }
}

/** Раздел программы — подтверждённое и черновик. Черновик — ПОЛНЫЙ снимок
 * разделов программы (не поправка поверх подтверждённого): так человек может
 * и очистить раздел. */
export interface ProgramInstructionState {
  readonly programId: string
  readonly confirmed: ProgramInstructionFields | null
  readonly draft: ProgramInstructionFields | null
}

/** Что видно сейчас: черновик, а без него — подтверждённое. */
export const currentInstructionFields = (state: ProgramInstructionState | undefined): ProgramInstructionFields =>
  state?.draft ?? state?.confirmed ?? {}

export interface InstructionProgram {
  readonly id: string
  readonly name: string
  readonly kind: InstructionProgramKind
}

export interface MissingInstructionSections {
  readonly programId: string
  readonly name: string
  readonly kind: InstructionProgramKind
  readonly missing: readonly InstructionSection[]
}

/**
 * КАКИЕ РАЗДЕЛЫ ЕЩЁ НЕ ЗАПОЛНЕНЫ — решает эта функция, а не модель.
 * Заполненным считается раздел, у которого есть значение в том, что видно
 * сейчас ({@link currentInstructionFields}: черновик или подтверждённое). Программы без незаполненных разделов (и Android/iOS) в ответ
 * не попадают. Порядок — порядок программ.
 */
export const missingInstructionSections = (
  instruction: readonly ProgramInstructionState[],
  programs: readonly InstructionProgram[],
): MissingInstructionSections[] =>
  programs.flatMap((program) => {
    const fields = currentInstructionFields(instruction.find((s) => s.programId === program.id))
    const missing = sectionsOfKind(program.kind).filter((section) => fields[section] === undefined)
    return missing.length === 0 ? [] : [{ programId: program.id, name: program.name, kind: program.kind, missing }]
  })

/**
 * Содержимое фрагмента `check_instruction_draft` — черновик разделов одной
 * программы от роли «Онбординг». Все поля, кроме программы, необязательны:
 * роль присылает только то, что узнала. `database` — `"launch"` или ИМЯ
 * доступа; лишнее поле — отказ всего конверта (как у остальных видов).
 */
export const CheckInstructionDraftPayload = Schema.Struct({
  programId: Schema.String.pipe(Schema.maxLength(64)),
  run: Schema.optional(Schema.String.pipe(Schema.maxLength(INSTRUCTION_RUN_MAX))),
  database: Schema.optional(Schema.String.pipe(Schema.maxLength(200))),
  loginPath: Schema.optional(Schema.String.pipe(Schema.maxLength(INSTRUCTION_LOGIN_PATH_MAX))),
})
export type CheckInstructionDraftPayload = typeof CheckInstructionDraftPayload.Type

/**
 * Содержимое фрагмента `check_instruction_skip`: роль спросила о разделе, а
 * человек не знает или не стал отвечать — больше сама не спрашивает. Раздел
 * остаётся пустым и на экране так и показан. Свободного текста нет: только номер
 * программы и названия разделов, поэтому положить сюда секрет негде.
 */
export const CheckInstructionSkipPayload = Schema.Struct({
  programId: Schema.String.pipe(Schema.maxLength(64)),
  sections: Schema.Array(Schema.Literal("run", "database", "loginPath")).pipe(Schema.minItems(1), Schema.maxItems(3)),
})
export type CheckInstructionSkipPayload = typeof CheckInstructionSkipPayload.Type
