import { Schema } from "effect"
import { AcceptanceDraftPayload, AcceptanceRuleMap, AcceptanceRulesInput } from "./acceptance-rules.js"
import { AcceptanceFormDraft, PreviewPrAuthor, ProfileAcceptance, TheirPrOutcome } from "./acceptance-preview.js"
import { StagingDeployHint, StagingOutcome } from "./acceptance-staging.js"
import { CheckInstructionDraftPayload, CheckInstructionSkipPayload } from "./check-instruction.js"

/**
 * Онбординг проекта — общий контракт между анкетой «Паспорт проекта» (@self/web),
 * оркестратором (@self/server) и будущей ролью онбординга.
 *
 * Главная мысль контракта: ни анкета, ни роль не решают, куда попадёт то, что им
 * рассказал человек. Оба отдают серверу один и тот же **конверт** — бланк, внутри
 * которого лежит вид порции знания и её содержимое. Куда это ляжет, решает таблица
 * маршрутов на сервере (`packages/server/src/onboarding/fragment-routes.ts`).
 * Здесь описана только форма конверта и форма паспорта — то, о чём стороны обязаны
 * договориться, чтобы понимать друг друга.
 *
 * План: `.omc/plans/onboarding-agent.md` §3 (конверт и маршруты), §4 (модель данных).
 */

// ---- конверт фрагмента ----------------------------------------------------

/**
 * Одиннадцать видов порций знания (девятый — черновик особых указаний шага «Приёмка»,
 * десятый — черновик полей карточки «Приёмка», одиннадцатый — черновик разделов
 * программ в общей инструкции по проверке, срез С3 `qa-programs-instructions`). Вид — это ключ в таблице маршрутов: по нему сервер
 * находит и проверку содержимого, и адрес записи. Новый вид добавляется тремя
 * шагами и ни один из них не трогает существующие (план §3.2).
 */
export const FragmentType = Schema.Literal(
  "run_instruction",
  "launch_draft",
  "knowledge_link",
  "infra_requirement",
  "infra_option",
  "credential",
  "preference",
  "observation",
  "acceptance_draft",
  "acceptance_form_draft",
  "check_instruction_draft",
  "check_instruction_skip",
)
export type FragmentType = typeof FragmentType.Type

/**
 * Тот же перечень массивом. Нужен серверу, чтобы тест полноты мог пройти по всем
 * видам и убедиться, что у каждого есть маршрут, а у каждого маршрута — вид:
 * забытый маршрут иначе даёт тихий отказ записи, а лишний — мёртвую строку.
 *
 * Берётся из самой схемы, а не переписывается второй раз руками: вид, добавленный
 * в `FragmentType` и забытый в этом списке, был бы невидим для теста полноты —
 * маршрута у него нет, а проверка по списку об этом не узнала бы.
 */
export const FRAGMENT_TYPES = FragmentType.literals

/**
 * Откуда пришёл фрагмент: из анкеты, которую заполнял человек, или от роли внутри
 * разговора. Ссылки на ран/стадию/сообщение нужны, чтобы потом показать человеку,
 * в каком месте разговора система это услышала.
 */
export const FragmentSource = Schema.Struct({
  kind: Schema.Literal("form", "agent"),
  runId: Schema.optional(Schema.String),
  stageId: Schema.optional(Schema.String),
  messageSeq: Schema.optional(Schema.Number),
})
export type FragmentSource = typeof FragmentSource.Type

/**
 * Человек сказал это прямо (`stated`) или роль домыслила (`inferred`).
 * Не украшение: домысленное показывается человеку отдельным блоком «я так понял —
 * поправьте», а учётные данные с пометкой `inferred` сервер отклоняет — пароль
 * нельзя домыслить.
 */
export const FragmentConfidence = Schema.Literal("stated", "inferred")
export type FragmentConfidence = typeof FragmentConfidence.Type

// ---- потолки раздела «Как запускать» --------------------------------------

/**
 * Инструкция запуска попадает в файл правил проекта, который Разработчик
 * перечитывает перед каждым своим ходом, а бюджет этого файла — 60 строк.
 * Отсюда жёсткие потолки: развёрнутое описание запуска — это документ, и ему место
 * в базе знаний, ссылка на которую и есть `knowledge_link` (план §4.4).
 */
export const RUN_INSTRUCTION_MAX_CHARS = 300
/** Одна особенность запуска — одна строка файла правил, не абзац. */
export const RUN_QUIRK_MAX_CHARS = 100
/** Больше трёх особенностей в файл правил не помещается по бюджету строк. */
export const RUN_QUIRKS_MAX = 3
/** Наблюдение о ходе разговора читает только следующий разговор — длинным ему быть незачем. */
export const OBSERVATION_MAX_CHARS = 500

// ---- содержимое фрагментов по видам ---------------------------------------

/** Как запускать проект: одна короткая инструкция и до трёх особенностей. */
export const RunInstructionPayload = Schema.Struct({
  text: Schema.String.pipe(Schema.maxLength(RUN_INSTRUCTION_MAX_CHARS)),
  quirks: Schema.optional(
    Schema.Array(Schema.String.pipe(Schema.maxLength(RUN_QUIRK_MAX_CHARS))).pipe(
      Schema.maxItems(RUN_QUIRKS_MAX),
    ),
  ),
})
export type RunInstructionPayload = typeof RunInstructionPayload.Type

/** Вид ссылки в базе знаний: документация, репозиторий, трекер задач или прочее. */
export const KnowledgeKind = Schema.Literal("docs", "repo", "tracker", "other")
export type KnowledgeKind = typeof KnowledgeKind.Type

/** Ссылка на внешний источник знаний о проекте. */
export const KnowledgeLinkPayload = Schema.Struct({
  title: Schema.String,
  url: Schema.String,
  kind: KnowledgeKind,
  note: Schema.optional(Schema.String),
})
export type KnowledgeLinkPayload = typeof KnowledgeLinkPayload.Type

/** Род требования к инфраструктуре: база, очередь, хранилище, внешний сервис, среда. */
export const InfraCategory = Schema.Literal(
  "db",
  "queue",
  "storage",
  "external-api",
  "runtime",
  "other",
)
export type InfraCategory = typeof InfraCategory.Type

/** «Что проекту нужно, чтобы работать» — одной строкой, категория необязательна. */
export const InfraRequirementPayload = Schema.Struct({
  text: Schema.String,
  category: Schema.optional(InfraCategory),
})
export type InfraRequirementPayload = typeof InfraRequirementPayload.Type

/**
 * Вариант закрытия требования к инфраструктуре: чем это можно сделать, что
 * приобретаем, чем платим. Хранится внутри требования, которому отвечает, —
 * в отрыве от него вариант бессмыслен.
 */
export const ProfileInfraOption = Schema.Struct({
  title: Schema.String,
  pros: Schema.Array(Schema.String),
  cons: Schema.Array(Schema.String),
  cost: Schema.optional(Schema.String),
  chosen: Schema.optional(Schema.Boolean),
})
export type ProfileInfraOption = typeof ProfileInfraOption.Type

/**
 * Тот же вариант, но по дороге к серверу: он обязан назвать требование, к которому
 * относится (`requirementRef`), иначе сервер не знает, в какое из требований его класть.
 * Принимается со среза 3.
 */
export const InfraOptionPayload = Schema.Struct({
  requirementRef: Schema.String,
  ...ProfileInfraOption.fields,
})
export type InfraOptionPayload = typeof InfraOptionPayload.Type

/** Род доступа: пароль, токен, ключ API, ключ SSH или прочее. */
export const CredentialKind = Schema.Literal(
  "password",
  "token",
  "api_key",
  "ssh_key",
  "other",
  /** Ключ обхода защиты превью на хостинге (Vercel «Protection Bypass for
   * Automation») — вариант Б шага «Приёмка». */
  "preview_bypass",
)
export type CredentialKind = typeof CredentialKind.Type

/**
 * Учётные данные проекта — **только имя, род и заметка. Поля `value` здесь нет,
 * и это не забывчивость.**
 *
 * Конверт — общая дорога для анкеты и для роли, а всё, что по ней проехало, живёт
 * в паспорте: паспорт читают роли, рендерят на экран и кладут в файл правил, который
 * уезжает в репозиторий человека. Само значение доступа идёт отдельной ручкой
 * (`POST …/credentials/:id/value`), минуя ленту, промпт и модель, и ложится в базу
 * уже зашифрованным. Отсутствие поля в схеме делает утечку этой дорогой невозможной,
 * а не запрещённой (план §3.2, §4.3).
 */
export const CredentialPayload = Schema.Struct({
  /** Имя переменной окружения: заглавные латинские, цифры и подчёркивание. */
  name: Schema.String.pipe(Schema.pattern(/^[A-Z0-9_]{1,64}$/)),
  kind: CredentialKind,
  note: Schema.optional(Schema.String),
})
export type CredentialPayload = typeof CredentialPayload.Type

/**
 * Предпочтение принадлежит человеку, а не проекту: язык интерфейса один на все его
 * проекты. Читателей в срезе 1 нет, хранилище заведено заранее (план §4.5).
 */
export const PreferenceKey = Schema.Literal("language", "billing_mode", "api_key_mode")
export type PreferenceKey = typeof PreferenceKey.Type

export const PreferencePayload = Schema.Struct({
  key: PreferenceKey,
  value: Schema.String,
})
export type PreferencePayload = typeof PreferencePayload.Type

/** Наблюдение о том, как прошёл разговор: удача, неудача, урок. Принимается со среза 3. */
export const ObservationPayload = Schema.Struct({
  text: Schema.String.pipe(Schema.maxLength(OBSERVATION_MAX_CHARS)),
  kind: Schema.Literal("success", "failure", "lesson"),
})
export type ObservationPayload = typeof ObservationPayload.Type

/**
 * Черновик исполняемых полей раздела «Запуск» — то, что роль-собеседник нашла в
 * репозитории или услышала от человека: команда, каталог, порт, шаги подготовки,
 * стартовая страница.
 *
 * Форма содержимого — ровно {@link ProfileLaunch}, второй записи правил у
 * исполняемых полей нет и быть не должно: одну и ту же границу (потолки длины,
 * проверку каталога и стартовой страницы) обязаны применять и анкета, и роль.
 * `Schema.suspend` здесь только из-за порядка объявлений в файле: сам блок
 * «Запуск» описан ниже, в разделе паспорта.
 *
 * ГЛАВНОЕ ПРО ЭТОТ ВИД: он пишет ЧЕРНОВИК, а не команду к исполнению. Любая
 * запись фрагмента сбрасывает паспорт в черновик, а исполняется только паспорт,
 * подтверждённый человеком (И-15, вторая опора). То есть роль может ПРЕДЛОЖИТЬ
 * значения, но действовать они начинают только после «Всё верно» человека —
 * и карточка подтверждения обязана показывать эти поля явно.
 */
export const LaunchDraftPayload = Schema.suspend((): typeof ProfileLaunch => ProfileLaunch)
export type LaunchDraftPayload = ProfileLaunch

/**
 * Черновик полей карточки «Приёмка» — то, что человек рассказал роли о
 * тестовом окружении, боевом сайте, данных и входе. Форма — ровно
 * {@link AcceptanceFormDraft} без метки `variantBy` (её ставит сервер: запись
 * роли — `role`): все поля необязательны, лишнее поле — отказ
 * всего конверта (как у остальных видов). Черновик ничего не меняет, пока
 * человек не нажмёт «Проверить» на карточке (`.omc/plans/acceptance-chat-fill.md`).
 */
export const AcceptanceFormDraftPayload = AcceptanceFormDraft.omit("variantBy")
export type AcceptanceFormDraftPayload = typeof AcceptanceFormDraftPayload.Type

/**
 * Карта «вид → форма содержимого». Тот же набор, что и в конверте ниже, но доступный
 * по ключу: сервер обходит её в тесте полноты таблицы маршрутов и проверяет содержимое,
 * когда вид уже известен.
 */
export const FRAGMENT_PAYLOAD_SCHEMAS = {
  run_instruction: RunInstructionPayload,
  launch_draft: LaunchDraftPayload,
  knowledge_link: KnowledgeLinkPayload,
  infra_requirement: InfraRequirementPayload,
  infra_option: InfraOptionPayload,
  credential: CredentialPayload,
  preference: PreferencePayload,
  observation: ObservationPayload,
  acceptance_draft: AcceptanceDraftPayload,
  acceptance_form_draft: AcceptanceFormDraftPayload,
  check_instruction_draft: CheckInstructionDraftPayload,
  check_instruction_skip: CheckInstructionSkipPayload,
} as const satisfies Record<FragmentType, Schema.Schema.AnyNoContext>

// ---- конверт --------------------------------------------------------------

/** Версия конверта. Растёт, когда меняется его форма, а не набор видов. */
export const CURRENT_ENVELOPE_SCHEMA = 1

const envelopeOf = <T extends FragmentType, P extends Schema.Schema.AnyNoContext>(
  type: T,
  payload: P,
) =>
  Schema.Struct({
    schema: Schema.Literal(CURRENT_ENVELOPE_SCHEMA),
    type: Schema.Literal(type),
    payload,
    source: FragmentSource,
    confidence: FragmentConfidence,
  })

/**
 * Конверт фрагмента — единственная форма, в которой знание о проекте попадает на
 * сервер. Вид (`type`) жёстко связан с формой содержимого (`payload`): конверт с
 * незнакомым видом или с содержимым не той формы не разбирается вовсе, и тогда не
 * записывается **ничего** — половина фрагмента хуже, чем отказ.
 */
export const FragmentEnvelope = Schema.Union(
  envelopeOf("run_instruction", RunInstructionPayload),
  envelopeOf("launch_draft", LaunchDraftPayload),
  envelopeOf("knowledge_link", KnowledgeLinkPayload),
  envelopeOf("infra_requirement", InfraRequirementPayload),
  envelopeOf("infra_option", InfraOptionPayload),
  envelopeOf("credential", CredentialPayload),
  envelopeOf("preference", PreferencePayload),
  envelopeOf("observation", ObservationPayload),
  envelopeOf("acceptance_draft", AcceptanceDraftPayload),
  envelopeOf("acceptance_form_draft", AcceptanceFormDraftPayload),
  envelopeOf("check_instruction_draft", CheckInstructionDraftPayload),
  envelopeOf("check_instruction_skip", CheckInstructionSkipPayload),
)
export type FragmentEnvelope = typeof FragmentEnvelope.Type

/**
 * Строгий разбор конверта: лишнее поле — это ошибка, а не мусор, который можно
 * молча выбросить. Именно так конверт с полем `value` у учётных данных получает
 * громкий отказ: тихое отбрасывание значения выглядело бы для отправителя как
 * «приняли», и он бы не узнал, что секрет никуда не сохранился.
 */
export const decodeFragmentEnvelope = Schema.decodeUnknownEither(FragmentEnvelope, {
  onExcessProperty: "error",
  errors: "all",
})

// ---- паспорт проекта ------------------------------------------------------

/**
 * Версия формы паспорта. Объявлена **ровно здесь**, все читатели сверяются с ней.
 * Читатель, встретивший версию больше своей, отказывает громко и не пытается угадать,
 * чего в паспорте недостаёт: иначе откат сервера на прошлую версию тихо потерял бы
 * часть паспорта (план §3.3).
 */
export const CURRENT_PROFILE_SCHEMA = 6

// Версия 2 (срез 2′-А): в разделе «Запуск» появился блок `launch` — первое
// содержимое паспорта, которое система не показывает, а ИСПОЛНЯЕТ. Версия растёт
// именно поэтому: старый читатель молча пропустил бы незнакомое поле и поднял бы
// превью по-своему, а человек видел бы подтверждённый паспорт с командой, которая
// нигде не применяется. Данные при этом не мигрируют: `launch` необязателен, и
// строка версии 1 разбирается схемой версии 2 как есть (план §3.2).
//
// Срез 5 меняет, ЧТО означает число у СТРОКИ (не у константы выше — она остаётся
// «максимальная версия, которую понимает эта сборка кода»). До среза 5 строка при
// каждой записи получала именно это число: «в какой форме код это записал». После
// среза 5 строка получает то, что вычисляет `requiredProfileSchema` ниже: «какая
// минимальная версия читателя нужна, чтобы прочитать ИМЕННО ЭТО содержимое». Разница
// заметна не сегодня, а в день, когда появится поле версии 3: паспорт без этого поля
// по-прежнему запишется версией 2, и откат кода на предыдущую версию не отнимет ничего
// у проектов, которые этим полем не пользовались (план §5, срез 5).

/**
 * Признак содержимого, из-за которого читателю понадобится версия схемы не ниже
 * `version`.
 */
interface ProfileSchemaLevel {
  readonly version: number
  readonly matches: (payload: ProfilePayload) => boolean
}

// Таблица «признак содержимого → минимальная версия».
//
// Версия 3 (срез 6): в разделе «Запуск» появился список соседних сервисов
// (`services` — Postgres/Redis, поднимаемые рядом с проектом). Признаком служит
// НЕПУСТОЙ список, а не наличие поля: паспорт, у которого список записан пустым,
// ничего нового не просит и обязан остаться читаемым старым сервером.
//
// Версия 4 (шаг «Приёмка», вариант Б, `.omc/plans/acceptance-mode.md` §3.1):
// раздел `acceptance` — параметры превью заказчика. Старый читатель молча
// выбросил бы раздел, и отпечаток пройденной проверки Б перестал бы совпадать.
//
// Версия 5 (срез С6 плана `qa-programs-instructions`): список сайтов превью
// (`run.launch.sites`). Признак — НЕПУСТОЙ список: старый сервер видит такой
// паспорт «более новым» и поднимает превью одним сайтом, как сегодня.
//
// Версия 6 (срез М7 плана `qa-programs-instructions`): серверы превью
// (`run.launch.servers`) — программы «сервер», которые превью поднимает рядом
// с сайтами, в том числе из дополнительных репозиториев. Признак — НЕПУСТОЙ
// список: старый сервер поднимает превью без них, как после С6.
const PROFILE_SCHEMA_LEVELS: ReadonlyArray<ProfileSchemaLevel> = [
  { version: 3, matches: (payload) => (payload.run.launch?.services?.length ?? 0) > 0 },
  { version: 4, matches: (payload) => payload.acceptance !== undefined },
  { version: 5, matches: (payload) => (payload.run.launch?.sites?.length ?? 0) > 0 },
  { version: 6, matches: (payload) => (payload.run.launch?.servers?.length ?? 0) > 0 },
]

// База — минимальная версия, которую требует ЛЮБОЕ содержимое: НЕ то же самое,
// что `CURRENT_PROFILE_SCHEMA`, и намеренно не связана с ней присваиванием.
// `CURRENT_PROFILE_SCHEMA` — «максимальная версия, которую понимает эта сборка
// кода при ЧТЕНИИ»; она растёт, когда читатели обучаются новой версии, а не
// когда меняется содержимое. Если бы база была равна этой константе, то в
// день, когда срез 6 поднимет её до 3 (готовя читателей принимать новую
// версию), `requiredProfileSchema` начала бы возвращать 3 для ЛЮБОГО
// содержимого, включая паспорты без единого нового поля, — то есть ровно ту
// массовую штамповку при выкатке, ради устранения которой затевался этот срез.
const PROFILE_SCHEMA_BASE = 2

/**
 * Минимальная версия схемы, которую должен понимать читатель, чтобы прочитать
 * ЭТО содержимое паспорта.
 *
 * Параметр `levels` существует ради теста устройства таблицы (без него нельзя
 * было бы честно проверить расширяемость, пока строк версии 3 в таблице ещё
 * нет) — production-код всегда зовёт функцию с одним аргументом и получает
 * `PROFILE_SCHEMA_LEVELS`.
 */
export function requiredProfileSchema(
  payload: ProfilePayload,
  levels: ReadonlyArray<ProfileSchemaLevel> = PROFILE_SCHEMA_LEVELS,
): number {
  let required = PROFILE_SCHEMA_BASE
  for (const level of levels) {
    if (level.matches(payload)) required = Math.max(required, level.version)
  }
  return required
}

/** Ссылка на источник знаний, как она лежит в паспорте. */
export const ProfileKnowledgeItem = Schema.Struct({
  ...KnowledgeLinkPayload.fields,
  confidence: FragmentConfidence,
})
export type ProfileKnowledgeItem = typeof ProfileKnowledgeItem.Type

/** Требование к инфраструктуре вместе с вариантами его закрытия (варианты — со среза 3). */
export const ProfileInfraItem = Schema.Struct({
  ...InfraRequirementPayload.fields,
  confidence: FragmentConfidence,
  options: Schema.optional(Schema.Array(ProfileInfraOption)),
})
export type ProfileInfraItem = typeof ProfileInfraItem.Type

// ---- раздел «Запуск»: исполняемая часть -----------------------------------

/**
 * Потолки исполняемых полей раздела «Запуск».
 *
 * Они защищают не экран, а исполнение: строка, которую человек написал в
 * паспорте, дословно уезжает в команду запуска превью, а путь — в имя каталога,
 * из которого эта команда пойдёт. Поэтому потолки объявлены здесь, в общем
 * контракте: одну и ту же границу обязаны применять и форма (мгновенная
 * подсказка человеку), и сервер (последнее слово).
 */
export const LAUNCH_COMMAND_MAX_CHARS = 500
/** Каталог запуска — путь вида `apps/web`, а не документ. */
export const LAUNCH_DIR_MAX_CHARS = 200
/** Больше пяти подготовительных шагов — это уже сценарий, ему место в скрипте проекта. */
export const LAUNCH_PREPARE_MAX_STEPS = 5
/** Один шаг подготовки — одна команда. */
export const LAUNCH_PREPARE_STEP_MAX_CHARS = 300
/** Стартовая страница — адрес внутри приложения, например `/admin`. */
export const LAUNCH_START_PATH_MAX_CHARS = 200
/** Наименьший существующий порт. */
export const LAUNCH_PORT_MIN = 1
/** Наибольший существующий порт. */
export const LAUNCH_PORT_MAX = 65535

// ---- сайты превью (план `qa-programs-instructions`, срез С6) -----------------

/**
 * СКОЛЬКО САЙТОВ ПОДНИМАЕТ ОДНО ПРЕВЬЮ. Первый сайт — это сегодняшний запуск
 * (команда, каталог и порт раздела «Запуск»), второй и третий — дополнительные
 * сайты из того же репозитория (например, витрина и админка).
 */
export const PREVIEW_SITES_MAX = 3

/**
 * МЕСТА САЙТОВ 2–3 ВНУТРИ КОНТЕЙНЕРА ПРЕВЬЮ — их назначает система, а не
 * человек (план §3.11, ревью-4 О-5). Порт наружу публикуется только в момент
 * создания контейнера, а контейнер общий для параллельных задач проекта:
 * поэтому все места должны быть известны заранее, и добавление второго сайта
 * позже контейнер не пересоздаёт. Команда сайта узнаёт свой порт из
 * переменной окружения `PORT`.
 *
 * Список на одно место длиннее нужного: если порт первого сайта совпал с
 * местом, берётся следующий номер. Тот же список читают песочница
 * (`@self/sandbox`, рядом с `port.ts`), сервер и форма паспорта.
 */
export const PREVIEW_SITE_SLOT_PORTS = [4101, 4102, 4103] as const

/** Места сайтов 2 и 3 при данном порте первого сайта (по порядку). */
export const previewSiteSlots = (firstPort: number): readonly number[] =>
  PREVIEW_SITE_SLOT_PORTS.filter((port) => port !== firstPort).slice(0, PREVIEW_SITES_MAX - 1)

/**
 * СКОЛЬКО СЕРВЕРОВ ПОДНИМАЕТ ОДНО ПРЕВЬЮ (срез М7, рычаг `MULTI_REPO_PREVIEW`).
 * Сервер — программа типа «сервер» (бэкенд), в том числе из другого
 * репозитория проекта: превью поднимает его в том же контейнере, рядом с
 * сайтами, чтобы сайт ходил в сервер той же задачи. Своего адреса у сервера
 * нет — сайты обращаются к нему внутри контейнера по его порту.
 */
export const PREVIEW_SERVERS_MAX = 3

// ---- соседние сервисы проекта (срез 6) -------------------------------------

/**
 * ЧТО СИСТЕМА УМЕЕТ ПОДНЯТЬ РЯДОМ С ПРОЕКТОМ — закрытый набор из двух служб.
 *
 * Набор закрыт нарочно, и это не осторожность, а устройство: каждая служба
 * здесь — это образ, который стенд обязан уметь скачать, порт, который надо
 * развести с портом приложения, и переменная окружения, которую придётся
 * собрать. Открытый список означал бы, что роль (или человек) может назвать
 * что угодно, а система молча не поднимет ничего.
 *
 * Версия образа ЗАФИКСИРОВАНА и выбором не является: «версии сервисов на
 * выбор» сознательно вырезаны из PoC (`.omc/plans/flexible-launch.md`, §3).
 * Закреплена не только версия, но и содержимое — отпечатком образа (digest):
 * плавающий тег `postgres:16` однажды молча приехал бы другим образом, и
 * поведение базы у одного и того же паспорта разошлось бы между стендами.
 * Значения сняты в разведке Р0 (`.omc/plans/client-launch-r0.md`) и тем же
 * отпечатком стягиваются при выкатке (`infra/stage/deploy.sh`), чтобы первое
 * «Проверить запуск» не ждало трёхминутного скачивания.
 */
export const INFRA_SERVICE_SPECS = {
  postgres: {
    image: "postgres:16.15@sha256:65b16a8b326e0cfbdf33fa7e783f2a0cb352a61448616ccccfd616ef42aa0f65",
    port: 5432,
    name: "Postgres",
    label: "Postgres 16",
  },
  redis: {
    image: "redis:7.4.11@sha256:4fa24486b8bcca8eec45ee0eb166edc674795e53a2b53d1a9ef263eecebaac85",
    port: 6379,
    name: "Redis",
    label: "Redis 7",
  },
} as const

/** Вид соседнего сервиса — ключ {@link INFRA_SERVICE_SPECS}. */
export type InfraServiceKind = keyof typeof INFRA_SERVICE_SPECS

/** Список видов для перебора: та же тройка порядка, что и в таблице выше. */
export const INFRA_SERVICE_KINDS = ["postgres", "redis"] as const satisfies
  readonly InfraServiceKind[]

/**
 * Больше двух служб на проект в PoC не бывает: набор закрыт, и каждый вид
 * осмысленно назвать ровно один раз (две базы Postgres рядом — это уже не
 * «проекту нужна база», а архитектура, которую человек должен описать сам).
 */
export const LAUNCH_SERVICES_MAX = 2

/** Знаем ли мы такую службу. Нужна там, где вид приходит СТРОКОЙ из другого
 * пакета (события песочницы): незнакомая строка не имеет права ни уронить
 * показ, ни превратиться в пустое место. */
export const isInfraServiceKind = (value: string): value is InfraServiceKind =>
  Object.prototype.hasOwnProperty.call(INFRA_SERVICE_SPECS, value)

/**
 * Один соседний сервис так, как он записан в паспорте: ЧТО поднять и КУДА
 * положить адрес.
 *
 * Имя переменной проверяется тем же правилом, что имя доступа
 * ({@link CredentialPayload}): это буквально имя переменной окружения, которое
 * приложение прочитает, и разойтись эти два правила не имеют права — иначе
 * доступ `DATABASE_URL` и адрес базы `DATABASE_URL` оказались бы разными
 * сущностями с разными допустимыми написаниями.
 *
 * Пароля здесь нет и быть не может: его генерирует система при запуске
 * (`server/src/onboarding/launch-env.ts`), в паспорт он не попадает, человеку
 * не показывается и в ленту не уезжает.
 */
export const ProfileLaunchService = Schema.Struct({
  /** Какую службу поднять. Закрытый набор — см. {@link INFRA_SERVICE_SPECS}. */
  kind: Schema.Literal("postgres", "redis"),
  /** Имя переменной окружения, в которую приедет адрес: `DATABASE_URL`. */
  envName: Schema.String.pipe(Schema.pattern(/^[A-Z0-9_]{1,64}$/)),
})
export type ProfileLaunchService = typeof ProfileLaunchService.Type

/**
 * Исход проверки того, что человек ввёл: либо готовое к записи значение, либо
 * причина отказа словами, которые можно показать человеку без перевода.
 *
 * Отдельный тип, а не исключение: форма показывает причину рядом с полем в тот
 * момент, когда человек ещё печатает, и падение здесь было бы неуместно.
 */
export type LaunchFieldCheck<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: LaunchFieldErrorCode; readonly reason: string }

/**
 * ПРИЧИНА ОТКАЗА МАШИННЫМ ИМЕНЕМ — рядом с той же причиной словами.
 *
 * Зачем два поля на одну мысль. Слова здесь написаны по-русски и написаны
 * однажды, а форму паспорта читает и человек с английским интерфейсом: показав
 * ему `reason` как есть, мы показали бы русскую фразу посреди английского
 * экрана (так и было до этой правки). Имя причины языка не имеет — по нему
 * экран берёт свою формулировку из словаря (`passport.errDir*`,
 * `passport.errStartPath*`), а `reason` остаётся тем, чем был: готовой фразой
 * для отказа сервера и для клиентов, словаря не знающих.
 *
 * Набор закрыт намеренно: незнакомое имя на экране означало бы молчание вместо
 * причины, поэтому новая причина обязана добавляться сюда, а не появляться
 * строкой на месте.
 */
export type LaunchFieldErrorCode =
  | "dir_relative"
  | "dir_up"
  | "dir_backslash"
  | "dir_control"
  | "dir_too_long"
  | "start_path_slash"
  | "start_path_control"
  | "start_path_too_long"

/** Отказы каталога запуска — по одной фразе на причину, языком человека. */
export const LAUNCH_DIR_RELATIVE_MESSAGE =
  "каталог указывается относительно корня проекта — например apps/web"
export const LAUNCH_DIR_UP_MESSAGE =
  "из каталога проекта нельзя выходить вверх: уберите «..» — каталог указывается относительно корня проекта, например apps/web"
export const LAUNCH_DIR_BACKSLASH_MESSAGE = "разделитель каталогов — прямая косая черта: apps/web"
export const LAUNCH_DIR_CONTROL_MESSAGE =
  "в пути к каталогу есть непечатаемые символы — оставьте только имя каталога, например apps/web"
export const LAUNCH_DIR_TOO_LONG_MESSAGE = `путь к каталогу длиннее ${LAUNCH_DIR_MAX_CHARS} символов`

/** Отказы стартовой страницы. */
export const LAUNCH_START_PATH_SLASH_MESSAGE =
  "стартовая страница указывается от начала адреса — например /admin"
export const LAUNCH_START_PATH_CONTROL_MESSAGE =
  "в адресе стартовой страницы есть непечатаемые символы — оставьте только сам адрес, например /admin"
export const LAUNCH_START_PATH_TOO_LONG_MESSAGE = `адрес стартовой страницы длиннее ${LAUNCH_START_PATH_MAX_CHARS} символов`

/** Отказ пустой команды — тот же текст говорит и форма, и сервер. */
export const LAUNCH_COMMAND_EMPTY_MESSAGE =
  "сначала укажите команду запуска — без неё остальные поля системе нечего исполнять"

/**
 * Отказ пустого шага подготовки.
 *
 * Почему пустой шаг — это не мелочь. Шаги подготовки ЗАМЕЩАЮТ сегодняшнюю
 * страховку «поставить зависимости перед первым запуском»: сказал человек, чем
 * готовить проект, — угадывать больше нечего. Список из одних пробелов при
 * этом непуст по длине, то есть страховку он снимает, а делает ноль работы: у
 * проекта не встанут зависимости, и превью умрёт с невнятной ошибкой сборки.
 * Поэтому пустой шаг отвергается на записи, а не молча выбрасывается: человек
 * должен узнать, что строка ничего не значит, в тот момент, когда он её пишет.
 */
export const LAUNCH_PREPARE_STEP_EMPTY_MESSAGE =
  "шаг подготовки не может быть пустым — впишите команду или уберите строку"

/** Управляющие символы: на экране их не видно, а исполнение они меняют. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/

/**
 * Привести каталог запуска к тому виду, в котором его можно приклеить к корню
 * рабочего места, — или назвать причину, по которой этого делать нельзя.
 *
 * Пустая строка — законный ответ «каталога нет»: тогда запуск идёт из корня
 * проекта, как сегодня. Всё остальное — про то, чтобы команда не ушла исполняться
 * куда-то ещё: ведущая косая черта увела бы её в корень контейнера, «..» — выше
 * проекта, обратная косая и непечатаемые символы означают, что человек вставил
 * путь из другого мира и мы не понимаем, что он имел в виду.
 */
export const normalizeLaunchDir = (raw: string): LaunchFieldCheck<string | undefined> => {
  const trimmed = raw.trim()
  if (trimmed === "") return { ok: true, value: undefined }
  if (trimmed.startsWith("/"))
    return { ok: false, code: "dir_relative", reason: LAUNCH_DIR_RELATIVE_MESSAGE }
  if (trimmed.includes("\\"))
    return { ok: false, code: "dir_backslash", reason: LAUNCH_DIR_BACKSLASH_MESSAGE }
  if (CONTROL_CHARS.test(trimmed))
    return { ok: false, code: "dir_control", reason: LAUNCH_DIR_CONTROL_MESSAGE }
  const value = trimmed.replace(/\/+$/, "")
  if (value === "") return { ok: true, value: undefined }
  if (value.split("/").includes(".."))
    return { ok: false, code: "dir_up", reason: LAUNCH_DIR_UP_MESSAGE }
  if (value.length > LAUNCH_DIR_MAX_CHARS)
    return { ok: false, code: "dir_too_long", reason: LAUNCH_DIR_TOO_LONG_MESSAGE }
  return { ok: true, value }
}

/**
 * Привести адрес стартовой страницы к виду, по которому система решает, что
 * приложение поднялось. Пустая строка — это корень `/`: страницу не назвали,
 * значит проверяем главную.
 */
export const normalizeStartPath = (raw: string): LaunchFieldCheck<string> => {
  const trimmed = raw.trim()
  if (trimmed === "") return { ok: true, value: "/" }
  if (!trimmed.startsWith("/"))
    return { ok: false, code: "start_path_slash", reason: LAUNCH_START_PATH_SLASH_MESSAGE }
  if (CONTROL_CHARS.test(trimmed))
    return { ok: false, code: "start_path_control", reason: LAUNCH_START_PATH_CONTROL_MESSAGE }
  if (trimmed.length > LAUNCH_START_PATH_MAX_CHARS) {
    return { ok: false, code: "start_path_too_long", reason: LAUNCH_START_PATH_TOO_LONG_MESSAGE }
  }
  return { ok: true, value: trimmed }
}

/**
 * Проверка поля схемой и проверка поля формой — это одна и та же проверка.
 * Схема не переписывает правила второй раз, а спрашивает у нормализатора: иначе
 * форма и сервер разошлись бы в том, что считать допустимым путём, и человек
 * получил бы «сохранено» на экране и отказ в базе.
 */
const checkedBy = <T>(check: (raw: string) => LaunchFieldCheck<T>) =>
  Schema.String.pipe(
    Schema.filter((raw) => {
      const result = check(raw)
      return result.ok ? undefined : result.reason
    }),
  )

/**
 * Раздел «Запуск», исполняемая часть: то, чем система на самом деле поднимает
 * превью проекта.
 *
 * Зачем этот блок. Рассказ словами (`instruction`, `quirks`) читает Разработчик —
 * это человекочитаемая подсказка. Этот блок читает система: команду она
 * исполняет дословно, каталог делает рабочим, порт публикует наружу, шаги
 * подготовки проходит по порядку, стартовую страницу дёргает, чтобы понять,
 * поднялось ли приложение.
 *
 * **Целостность: без команды блока нет.** Каталог, порт, шаги и стартовая
 * страница без команды — четыре заполненных поля, не делающие ничего: системе
 * нечего исполнять. Поэтому `command` внутри блока обязательна, а сам блок
 * необязателен: он либо есть целиком, либо его нет вовсе. Форма отказывает
 * фразой `LAUNCH_COMMAND_EMPTY_MESSAGE`, сервер повторяет ту же проверку
 * последним словом.
 *
 * **`confidence` к блоку `launch` НЕ относится.** У `ProfileRun` есть
 * обязательная пометка «сказано человеком / домыслено моделью», и относится она
 * только к цитате и особенностям. К исполняемым полям такая пометка
 * бессмысленна и опасна: `launch` с пометкой `inferred` означал бы, что система
 * исполняет то, что домыслила модель, — ровно то, что запрещает принцип 2 плана.
 * Поэтому поля `confidence` у `ProfileLaunch` нет и быть не должно: отсутствие
 * поля делает домысленный запуск невыразимым, а не запрещённым.
 *
 * План: `.omc/plans/onboarding-preview.md` §3.2.
 */
/**
 * ОДИН САЙТ ПРЕВЬЮ в разделе «Запуск» (срез С6): какая программа проекта
 * (типа «сайт») поднимается, чем, из какого каталога, на каком порту и какую
 * страницу проверять.
 *
 * Первый сайт списка — это сам раздел «Запуск»: его команда, каталог, порт и
 * стартовая страница совпадают с полями раздела (сервер выравнивает их при
 * сохранении), поэтому все сегодняшние читатели раздела не меняются. Порт
 * сайтов 2–3 назначает система ({@link previewSiteSlots}): в паспорте он
 * только для чтения.
 */
export const ProfileLaunchSite = Schema.Struct({
  /** Программа проекта из блока «Программы» (тип «сайт»). */
  programId: Schema.String.pipe(
    Schema.pattern(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
  ),
  /** Чем запускается сайт; исполняется дословно, порт приходит в `PORT`. */
  command: Schema.String.pipe(
    Schema.maxLength(LAUNCH_COMMAND_MAX_CHARS),
    Schema.filter((raw) => (raw.trim() === "" ? LAUNCH_COMMAND_EMPTY_MESSAGE : undefined)),
  ),
  dir: Schema.optional(checkedBy(normalizeLaunchDir)),
  port: Schema.optional(
    Schema.Number.pipe(Schema.int(), Schema.between(LAUNCH_PORT_MIN, LAUNCH_PORT_MAX)),
  ),
  startPath: Schema.optional(checkedBy(normalizeStartPath)),
})
export type ProfileLaunchSite = typeof ProfileLaunchSite.Type

/**
 * ОДИН СЕРВЕР ПРЕВЬЮ в разделе «Запуск» (срез М7, рычаг `MULTI_REPO_PREVIEW`):
 * какая программа проекта типа «сервер» поднимается вместе с сайтами, чем, из
 * какого каталога её репозитория и на каком порту она слушает ВНУТРИ
 * контейнера превью (этот порт сайт и вызывает, например `localhost:3000`).
 * Наружу порт сервера не публикуется: страницы у сервера нет. Порт приходит
 * команде в переменной `PORT`.
 */
export const ProfileLaunchServer = Schema.Struct({
  /** Программа проекта из блока «Программы» (тип «сервер»). */
  programId: Schema.String.pipe(
    Schema.pattern(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
  ),
  /** Чем запускается сервер; исполняется дословно из каталога его репозитория. */
  command: Schema.String.pipe(
    Schema.maxLength(LAUNCH_COMMAND_MAX_CHARS),
    Schema.filter((raw) => (raw.trim() === "" ? LAUNCH_COMMAND_EMPTY_MESSAGE : undefined)),
  ),
  /** Каталог внутри репозитория программы; пусто — корень репозитория. */
  dir: Schema.optional(checkedBy(normalizeLaunchDir)),
  /** Порт, который сервер слушает внутри контейнера превью. */
  port: Schema.Number.pipe(Schema.int(), Schema.between(LAUNCH_PORT_MIN, LAUNCH_PORT_MAX)),
})
export type ProfileLaunchServer = typeof ProfileLaunchServer.Type

export const ProfileLaunch = Schema.Struct({
  /** Чем запускается проект. Исполняется дословно, без приклеенных флагов. */
  command: Schema.String.pipe(
    Schema.maxLength(LAUNCH_COMMAND_MAX_CHARS),
    Schema.filter((raw) => (raw.trim() === "" ? LAUNCH_COMMAND_EMPTY_MESSAGE : undefined)),
  ),
  /** Из какого каталога — для монорепо, например `apps/web`. Пусто — корень проекта. */
  dir: Schema.optional(checkedBy(normalizeLaunchDir)),
  /** На каком порту приложение слушает внутри контейнера. Пусто — сегодняшние 5173. */
  port: Schema.optional(
    Schema.Number.pipe(Schema.int(), Schema.between(LAUNCH_PORT_MIN, LAUNCH_PORT_MAX)),
  ),
  /** Что сделать перед первым запуском: установка, миграции, тестовые данные. */
  prepare: Schema.optional(
    Schema.Array(
      Schema.String.pipe(
        Schema.maxLength(LAUNCH_PREPARE_STEP_MAX_CHARS),
        // Пустой шаг (в том числе из одних пробелов) снимал бы страховку
        // `pnpm install`, не делая при этом ничего — см.
        // `LAUNCH_PREPARE_STEP_EMPTY_MESSAGE`.
        Schema.filter((raw) => (raw.trim() === "" ? LAUNCH_PREPARE_STEP_EMPTY_MESSAGE : undefined)),
      ),
    ).pipe(Schema.maxItems(LAUNCH_PREPARE_MAX_STEPS)),
  ),
  /** Какую страницу открыть и по какой проверять живость. Пусто — `/`. */
  startPath: Schema.optional(checkedBy(normalizeStartPath)),
  /**
   * Какие службы поднять рядом с проектом и куда положить их адреса (срез 6).
   *
   * Поле НЕОБЯЗАТЕЛЬНОЕ, и это главное его свойство: паспорт без него — это
   * сегодняшний паспорт слово в слово, версии 2, читаемый сервером без этого
   * среза. Непустой список поднимает требуемую версию читателя до 3
   * ({@link requiredProfileSchema}) — но только у тех паспортов, где он реально
   * появился.
   *
   * Как и вся остальная исполняемая часть, список действует лишь после того,
   * как человек подтвердил паспорт: роль предлагает черновиком, исполняет —
   * подтверждение.
   */
  services: Schema.optional(
    Schema.Array(ProfileLaunchService).pipe(Schema.maxItems(LAUNCH_SERVICES_MAX)),
  ),
  /**
   * Сайты превью (срез С6, рычаг `PREVIEW_SITES`): до трёх сайтов в одном
   * превью проекта. Поле необязательное: без него — один сайт, как сегодня.
   * Непустой список поднимает требуемую версию читателя до 5.
   */
  sites: Schema.optional(Schema.Array(ProfileLaunchSite).pipe(Schema.maxItems(PREVIEW_SITES_MAX))),
  /**
   * Серверы превью (срез М7, рычаг `MULTI_REPO_PREVIEW`): до трёх программ
   * «сервер», которые превью поднимает рядом с сайтами — каждая из своего
   * репозитория, у задачи — из её копии на ветке задачи. Поле необязательное:
   * без него превью как после С6. Непустой список поднимает версию до 6.
   */
  servers: Schema.optional(Schema.Array(ProfileLaunchServer).pipe(Schema.maxItems(PREVIEW_SERVERS_MAX))),
})
export type ProfileLaunch = typeof ProfileLaunch.Type

/**
 * Раздел «Запуск»: то, что попадёт в файл правил проекта, и то, чем система
 * поднимает превью.
 *
 * Две половины живут рядом, но читаются по-разному. `instruction` и `quirks` —
 * рассказ человека словами: его читает Разработчик, и пометка `confidence`
 * относится ровно к нему (рассказ мог домыслить собеседник, и тогда человеку
 * показывается «я так понял — поправьте»). `launch` — исполняемая часть, и
 * пометки домысла у неё нет по устройству (см. `ProfileLaunch`).
 */
export const ProfileRun = Schema.Struct({
  instruction: Schema.optional(Schema.String.pipe(Schema.maxLength(RUN_INSTRUCTION_MAX_CHARS))),
  quirks: Schema.optional(
    Schema.Array(Schema.String.pipe(Schema.maxLength(RUN_QUIRK_MAX_CHARS))).pipe(
      Schema.maxItems(RUN_QUIRKS_MAX),
    ),
  ),
  confidence: FragmentConfidence,
  /** Исполняемая часть раздела. Нет блока — превью поднимается как сегодня. */
  launch: Schema.optional(ProfileLaunch),
})
export type ProfileRun = typeof ProfileRun.Type

/**
 * Содержимое паспорта, версия 1.
 *
 * Списка учётных данных здесь намеренно нет: имена доступов показываются запросом к
 * их собственной таблице в момент чтения. Копия «для скорости» — это ровно тот способ,
 * которым имя удалённого доступа переживает своё значение (план §4.2).
 *
 * `answers` — сырые ответы человека на вопросы анкеты, они нужны, чтобы повторный
 * разговор не спрашивал заново то, на что уже отвечали.
 */
export const ProfilePayload = Schema.Struct({
  knowledge: Schema.Array(ProfileKnowledgeItem),
  infra: Schema.Array(ProfileInfraItem),
  run: ProfileRun,
  answers: Schema.Record({ key: Schema.String, value: Schema.String }),
  /** Раздел «Приёмка» — параметры варианта Б (превью заказчика на каждый PR).
   * Пишет панель «Приёмка»; нет — вариант Б не настраивали. */
  acceptance: Schema.optional(ProfileAcceptance),
})
export type ProfilePayload = typeof ProfilePayload.Type

/** Строгий разбор содержимого паспорта — теми же правилами, что и конверт.
 * Для ЗАПИСИ: присланное с лишним полем (например, `credentials`) не
 * сохраняется. */
export const decodeProfilePayload = Schema.decodeUnknownEither(ProfilePayload, {
  onExcessProperty: "error",
  errors: "all",
})

/**
 * Разбор паспорта, УЖЕ лежащего в базе. Лишнее поле пропускается (ALL-61,
 * срез 2.1): паспорт, в который более новая версия системы дописала поле,
 * прежняя версия после отката читает, а не падает. Пропущенное поле наружу не
 * выходит — в том числе случайно попавшее `credentials`. Форма известных
 * полей проверяется строго, версия схемы — отдельно (`profile_schema_version`).
 */
export const decodeStoredProfilePayload = Schema.decodeUnknownEither(ProfilePayload, {
  errors: "all",
})

/**
 * Черновик человек ещё заполняет — его не читает никто, кроме экрана, поэтому
 * недозаполненный паспорт не может испортить работу Разработчика. Подтверждённый —
 * человек сказал «всё верно», и только он попадает в правила проекта.
 */
export const ProfileStatus = Schema.Literal("draft", "confirmed")
export type ProfileStatus = typeof ProfileStatus.Type

/** Паспорт проекта — одна карточка на проект. */
export const ProjectProfile = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  /** Версия формы содержимого; сверяется с CURRENT_PROFILE_SCHEMA при каждом чтении. */
  schemaVersion: Schema.Number,
  payload: ProfilePayload,
  status: ProfileStatus,
  confirmedAt: Schema.optional(Schema.NullOr(Schema.String)),
  confirmedBy: Schema.optional(Schema.NullOr(Schema.String)),
  createdAt: Schema.String,
  updatedAt: Schema.String,
})
export type ProjectProfile = typeof ProjectProfile.Type

// ---- доставка правил проекта ----------------------------------------------

/**
 * Что стало с правилами проекта — файлом, который Разработчик перечитывает перед
 * каждым своим ходом (план §4.4):
 *
 * - `none` — подтверждённого паспорта нет, доставлять нечего;
 * - `pending` — паспорт подтверждён, но до рабочей копии он ещё не доехал; доедет
 *   перед первой стадией Разработчика следующей задачи;
 * - `delivered` — раздел записан и закоммичен;
 * - `refused` — файл правили руками, и мы не стали затирать чужую правку; человеку
 *   показывается текст раздела, который стоит добавить самому (`sectionText`);
 * - `unreachable` — доехать некуда: проект работает из репозитория на GitHub, и пока
 *   раздел не опубликован в основную ветку, Разработчик его не увидит.
 *
 * `pending` в базе не хранится: он вычисляется при чтении, потому что зависит и от
 * настроек стенда, и от того, заведена ли вообще рабочая копия проекта.
 */
export const RulesDeliveryState = Schema.Literal(
  "none",
  "pending",
  "delivered",
  "refused",
  "unreachable",
)
export type RulesDeliveryState = typeof RulesDeliveryState.Type

/** Состояние доставки так, как оно показывается человеку на вкладке «Паспорт». */
export const RulesDeliveryView = Schema.Struct({
  state: RulesDeliveryState,
  /** Готовая фраза для человека — сервер решает формулировку, экран её только показывает. */
  message: Schema.String,
  /** Текст раздела «Как запускать» — отдаётся при `refused` и `unreachable`, чтобы человек мог добавить его сам. */
  sectionText: Schema.optional(Schema.String),
})
export type RulesDeliveryView = typeof RulesDeliveryView.Type

// ---- учётные данные -------------------------------------------------------

/**
 * Строка списка доступов. Значения здесь нет и маршрута его чтения в API не
 * существует вовсе — это сильнее маскирования: маскировать можно забыть, а
 * отсутствующего маршрута нет. `hasValue` отвечает только на вопрос «значение
 * введено или имя пока пустое».
 */
export const CredentialListItem = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  kind: CredentialKind,
  note: Schema.NullOr(Schema.String),
  hasValue: Schema.Boolean,
  /** Галочка человека «нужен для запуска проекта» (план `.omc/plans/onboarding-preview.md`
   * §5.3, срез 2′-В). По умолчанию — нет, у всех доступов, включая заведённые
   * до этого среза: отмеченные едут в контейнер при превью и проверке
   * запуска, неотмеченные — никогда, даже если значение введено. */
  forLaunch: Schema.Boolean,
  /** Доступ назван в разделе «Приёмка» как ключ или пароль к превью
   * заказчика (вариант Б). Ставит только сохранение этого раздела: значение
   * такого доступа уходит только в браузер, открывающий превью, и только на
   * его адрес. */
  forPreview: Schema.Boolean,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  lastUsedAt: Schema.NullOr(Schema.String),
  /** Подпись роли тестовой учётки («администратор», «покупатель») — у
   * записи, заведённой блоком «Тестовые учётки» (ALL-11). Нет или `null` —
   * обычный доступ проекта. Необязательное: прежние сборки его не несут. */
  accountRole: Schema.optional(Schema.NullOr(Schema.String)),
})
export type CredentialListItem = typeof CredentialListItem.Type

// ---- карточки онбординга в ленте ------------------------------------------

/**
 * КАРТОЧКА ОНБОРДИНГА — единственный вид сообщения ленты, которым онбординг
 * разговаривает с человеком не словами, а экраном (план §5.4).
 *
 * **Почему вид один на весь онбординг (Р-4).** Новый вид сообщения — это код в
 * трёх местах сразу: литерал `message_kind` в общем контракте
 * (`domain.ts`), разбор строки базы в `run-messages.ts` и перечень видов на
 * записи в `lifecycle.ts`. Пропуск любого из трёх даёт **тихий** отказ: карточка
 * запишется и не покажется, и никто об этом не узнает. Поэтому литерал заводится
 * один-единственный — `onboarding-card`, — а что именно за карточка, лежит
 * дискриминатором `card` внутри содержимого. Так срез 2 платит за литерал один
 * раз, а следующие срезы (варианты инфраструктуры, история) добавляют ветвь
 * объединения и не трогают ни общий контракт, ни мапперы вовсе. Тем же приёмом
 * живёт карточка гейта: один вид сообщения, номер гейта внутри содержимого.
 *
 * **Условие, без которого лечение возвращает болезнь: разбор обязан быть
 * исчерпывающим.** Если экран разбирает дискриминатор «как получится», мы просто
 * меняем громкий отказ компилятора на тихий отказ в браузере. Поэтому:
 * объединение объявлено ЗДЕСЬ, в общем контракте, все ветви перечислены, а на
 * чтении незнакомая ветвь обязана иметь **явную** ветку «не умею показать эту
 * карточку — обновите систему», а не пустое место. Форму для такой ветки даёт
 * {@link tryDecodeOnboardingCard}.
 */

/**
 * «Введите значение доступа» — карточка несёт РОВНО имя, род и заметку.
 *
 * Поля `value` здесь нет, и это не забывчивость: карточка едет лентой, а ленту
 * читают роли и показывает экран. Значение вводится отдельной ручкой
 * (`POST …/credentials/:id/value`), минуя ленту. Поля берутся у
 * {@link CredentialPayload} целиком — так «только имя, род и заметка»
 * гарантирует одна схема, а не два списка полей, которые разойдутся.
 */
export const OnboardingCredentialRequestCard = Schema.Struct({
  card: Schema.Literal("credential-request"),
  ...CredentialPayload.fields,
})
export type OnboardingCredentialRequestCard = typeof OnboardingCredentialRequestCard.Type

/**
 * ПОЧЕМУ ключ GitHub спрашивают отдельной карточкой, а не карточкой доступа.
 *
 * Карточка доступа выше заводит строку в разделе «Доступы» паспорта — это
 * переменные окружения ЗАПУСКАЕМОГО приложения, и их значение подставляется в
 * процесс, который пишет сам агент. Ключ записи в GitHub туда класть нельзя:
 * это значило бы отдать право писать в репозиторий человека тому коду, который
 * мы же и сгенерировали. Поэтому род карточки отдельный, и значение из него
 * уезжает своей ручкой (`PUT /api/projects/:id/github-token`) — с её проверкой
 * права записи и её шифрованием (план `project-github-token.md`, §2.6, срез 4).
 */

/** Почему ключ понадобился — теми же словами, которыми объясняет себя отказ
 * привязки и отказ публикации: один перечень причин на все три места, иначе
 * человек читал бы об одной беде тремя разными текстами. */
export const OnboardingGithubTokenReason = Schema.Literal(
  /** Репозиторий виден, писать нельзя. */
  "permission-denied",
  /** Репозитория не видно: приватный либо адрес неверен. */
  "repo-not-found",
  /** GitHub не признал тот ключ, которым мы ходили. */
  "auth-failed",
  /** Спросить не удалось — сеть. */
  "network",
  /** Прочее, включая нечитаемый ключ стенда. */
  "unknown",
)
export type OnboardingGithubTokenReason = typeof OnboardingGithubTokenReason.Type

/**
 * «Дайте ключ доступа к этому репозиторию» — карточка несёт РОВНО имя
 * репозитория (из наших данных, а не из текста GitHub) и причину.
 *
 * Поля значения здесь нет по тому же правилу, что у карточки доступа: карточка
 * едет лентой, а лента не защищённое место. Значение живёт только в поле ввода
 * и уходит прямо в ручку ключа проекта.
 */
export const OnboardingGithubTokenRequestCard = Schema.Struct({
  card: Schema.Literal("github-token-request"),
  /** «owner/name» — так, как репозиторий записан у проекта. */
  repo: Schema.String,
  reason: OnboardingGithubTokenReason,
})
export type OnboardingGithubTokenRequestCard = typeof OnboardingGithubTokenRequestCard.Type

/** Раздел паспорта, к которому относится домысел из блока «я так понял». */
export const OnboardingProfileSection = Schema.Literal("knowledge", "infra", "run")
export type OnboardingProfileSection = typeof OnboardingProfileSection.Type

/** Одна догадка собеседника: в каком разделе паспорта и что именно он домыслил. */
export const OnboardingInferredItem = Schema.Struct({
  section: OnboardingProfileSection,
  text: Schema.String,
})
export type OnboardingInferredItem = typeof OnboardingInferredItem.Type

/** Строка списка доступов в карточке: имя, род и введено ли значение. Значения нет. */
export const OnboardingCredentialDigestItem = Schema.Struct({
  name: Schema.String,
  kind: CredentialKind,
  hasValue: Schema.Boolean,
})
export type OnboardingCredentialDigestItem = typeof OnboardingCredentialDigestItem.Type

/**
 * СРЕЗ ПАСПОРТА ДЛЯ ПОКАЗА — то, что человек видит в карточке «всё верно?».
 *
 * Это отдельная форма, а не {@link ProfilePayload} целиком, по трём причинам.
 * Первая: карточка живёт в ленте вечно, а паспорт меняется — снимок на момент
 * вопроса и есть то, на что человек ответил «да». Вторая: экран не должен
 * пересобирать показ из сырого паспорта (иначе правила показа разойдутся между
 * лентой и вкладкой «Паспорт»); сервер присылает готовые к показу строки.
 * Третья и главная: сюда осознанно НЕ входят сырые ответы `answers` — это
 * черновик разговора, а не то, что подтверждают. Блок `launch` раздела
 * «Запуск», наоборот, ПОКАЗЫВАЕТСЯ, как только записан: с видом фрагмента
 * `launch_draft` роль может предложить исполняемые поля, и подтверждение
 * обязано быть информированным — человек видит команду, которую система будет
 * исполнять, до нажатия «Всё верно».
 *
 * Домыслы собраны в отдельный список `inferred` («я так понял — поправьте»), а
 * не помечены галочкой внутри разделов: человеку нужно видеть их одним местом,
 * иначе он подтвердит паспорт, не заметив догадки.
 */
export const OnboardingProfileDigest = Schema.Struct({
  /** База знаний: что читать о проекте. */
  knowledge: Schema.Array(
    Schema.Struct({ title: Schema.String, url: Schema.String, kind: KnowledgeKind }),
  ),
  /** Инфраструктура: что проекту нужно, чтобы работать. */
  infra: Schema.Array(
    Schema.Struct({ text: Schema.String, category: Schema.optional(InfraCategory) }),
  ),
  /** Запуск словами — рассказ человека. */
  run: Schema.Struct({
    instruction: Schema.optional(Schema.String),
    quirks: Schema.optional(Schema.Array(Schema.String)),
  }),
  /**
   * Исполняемые поля раздела «Запуск», если они записаны в черновике, — на показ.
   * Раньше их здесь не было по построению (роль их не заполняла); с видом
   * `launch_draft` роль может их предложить, и тогда прятать их из карточки
   * нельзя: человек обязан увидеть, ЧТО система будет исполнять, прежде чем
   * нажать «Всё верно» — иначе подтверждение стало бы формальностью.
   * Поля продублированы простыми типами, а не ссылкой на `ProfileLaunch`:
   * карточка только показывает, ей не нужны правила нормализации.
   */
  launch: Schema.optional(
    Schema.Struct({
      command: Schema.String,
      dir: Schema.optional(Schema.String),
      port: Schema.optional(Schema.Number),
      prepare: Schema.optional(Schema.Array(Schema.String)),
      startPath: Schema.optional(Schema.String),
      /** Соседние службы (срез 6) — по тому же доводу, что и вся эта ветвь:
       * «Всё верно» здесь означает согласие на появление ещё одного контейнера
       * рядом с проектом, и прятать это до подтверждения нельзя. */
      services: Schema.optional(Schema.Array(ProfileLaunchService)),
      /** Сайты превью (срез С6) — по тому же доводу: человек видит, какие
       * сайты поднимутся, до «Всё верно». */
      sites: Schema.optional(
        Schema.Array(
          Schema.Struct({
            programId: Schema.String,
            command: Schema.String,
            dir: Schema.optional(Schema.String),
            port: Schema.optional(Schema.Number),
            startPath: Schema.optional(Schema.String),
          }),
        ),
      ),
    }),
  ),
  /** «Я так понял — поправьте»: всё, что собеседник домыслил, одним списком. */
  inferred: Schema.Array(OnboardingInferredItem),
  /** Доступы: имена и виды. Значений в схеме нет — их нет и в ленте. */
  credentials: Schema.Struct({
    names: Schema.Array(OnboardingCredentialDigestItem),
  }),
})
export type OnboardingProfileDigest = typeof OnboardingProfileDigest.Type

/**
 * «Вот что я понял — всё верно?» — карточка завершения разговора: срез паспорта
 * по разделам, отдельным блоком домыслы и две кнопки.
 *
 * `confirmed` — отметка «по этой карточке уже нажали „Всё верно“»: карточка
 * остаётся в ленте навсегда, и без отметки человек, вернувшийся в задачу,
 * увидел бы живые кнопки у вопроса, на который давно ответил.
 */
export const OnboardingProfileRequestCard = Schema.Struct({
  card: Schema.Literal("profile-request"),
  profile: OnboardingProfileDigest,
  confirmed: Schema.optional(Schema.Boolean),
})
export type OnboardingProfileRequestCard = typeof OnboardingProfileRequestCard.Type

/**
 * «Чем закроем это требование» — заготовка среза 3 (варианты инфраструктуры).
 *
 * Ветвь объявлена заранее НЕ впрок, а чтобы срез 3 не трогал общий контракт и
 * мапперы: сегодня её никто не постит, но и незнакомой она уже не будет — старый
 * экран покажет её ветвью «не умею показать», а не пустотой.
 */
export const OnboardingInfraOptionsCard = Schema.Struct({
  card: Schema.Literal("infra-options"),
  /** Требование, к которому предлагаются варианты, — так, как оно записано в паспорте. */
  requirement: Schema.String,
  options: Schema.Array(ProfileInfraOption),
})
export type OnboardingInfraOptionsCard = typeof OnboardingInfraOptionsCard.Type

// ---- быстрые действия -----------------------------------------------------

/** Не больше четырёх кнопок: пятая превращает выбор в меню, а меню — это
 * снова «прочитайте и разберитесь», от чего кнопки и спасают. */
export const QUICK_ACTIONS_MAX = 4
export const QUICK_ACTION_LABEL_MAX_CHARS = 60
/** Готовый ответ — короткая реплика, а не письмо: длинное человек напишет сам. */
export const QUICK_ACTION_MESSAGE_MAX_CHARS = 500
export const QUICK_ACTION_TASK_TITLE_MAX_CHARS = 120
export const QUICK_ACTION_TASK_BRIEF_MAX_CHARS = 4000

const quickActionLabel = Schema.String.pipe(
  Schema.minLength(1),
  Schema.maxLength(QUICK_ACTION_LABEL_MAX_CHARS),
)

/**
 * Одно быстрое действие — кнопка под ответом роли «Онбординг».
 *
 * Набор видов ЗАКРЫТ, и это главное свойство контракта: роль выбирает, какие
 * кнопки показать и с какими подписями, но каждая кнопка ведёт на УЖЕ
 * существующую дорогу человека — отправить реплику, нажать «Проверить запуск»,
 * создать задачу той же ручкой, что и кнопки экрана, открыть вкладку «Паспорт».
 * Никакая кнопка не даёт модели действия, которого у неё не было: нажатие —
 * это решение человека, увидевшего подпись и содержимое.
 *
 * - `reply` — готовый ответ: нажатие отправляет `message` ОТ ИМЕНИ человека,
 *   и реплика видна в ленте — как если бы он напечатал её сам.
 * - `launch_check` — та же проверка запуска, что кнопкой у поля ввода.
 * - `create_task` — задача с готовыми заголовком и брифом через обычную ручку
 *   создания задач; человек попадает в созданную задачу и видит текст.
 * - `open_passport` — переход на вкладку «Паспорт» проекта.
 * - `confirm_passport` — «Всё верно» прямо в ленте: та же ручка подтверждения,
 *   что у карточки паспорта, и та же граница — исполняет НАЖАТИЕ человека.
 *   Вид заведён 2026-08-24 по живому прогону: роль записывала раздел «Запуск»
 *   черновиком и просила «нажмите „Всё верно“ на карточке паспорта», а карточки
 *   в ленте не было (она появляется только в конце разговора). Единственной
 *   дорогой оставалась вкладка «Паспорт», где кнопка сперва сохраняет форму — и
 *   форма, открытая до записи роли, затирала эту запись. Кнопка в ленте формы
 *   не имеет вовсе, поэтому затирать ей нечем.
 * - `refresh_workspace` — «Обновить копию»: скачать в рабочую копию свежий код
 *   из GitHub. Вид заведён 2026-08-27 срезом 2 плана `durable-preview`. Он —
 *   вторая половина решения «живое превью не гасят молча»: когда копия отстала,
 *   а превью работает и поднять его заново нечем (подтверждённого раздела
 *   «Запуск» у проекта нет), система НЕ ТРОГАЕТ копию сама и оставляет выбор
 *   человеку. Нажатие обновляет копию тем же путём, что и лечение по событию, и
 *   ГАСИТ превью — поэтому оно и осталось нажатием человека, а не решением
 *   системы.
 */
export const OnboardingQuickAction = Schema.Union(
  Schema.Struct({
    kind: Schema.Literal("reply"),
    label: quickActionLabel,
    message: Schema.String.pipe(
      Schema.minLength(1),
      Schema.maxLength(QUICK_ACTION_MESSAGE_MAX_CHARS),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("launch_check"),
    label: quickActionLabel,
  }),
  Schema.Struct({
    kind: Schema.Literal("create_task"),
    label: quickActionLabel,
    title: Schema.String.pipe(
      Schema.minLength(1),
      Schema.maxLength(QUICK_ACTION_TASK_TITLE_MAX_CHARS),
    ),
    brief: Schema.String.pipe(
      Schema.minLength(1),
      Schema.maxLength(QUICK_ACTION_TASK_BRIEF_MAX_CHARS),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("open_passport"),
    label: quickActionLabel,
  }),
  Schema.Struct({
    kind: Schema.Literal("confirm_passport"),
    label: quickActionLabel,
  }),
  Schema.Struct({
    kind: Schema.Literal("refresh_workspace"),
    label: quickActionLabel,
  }),
)
export type OnboardingQuickAction = typeof OnboardingQuickAction.Type

/** Виды кнопок быстрых действий — из самой схемы, а не второй копией руками:
 * по ним собирается текст отказа роли (`QUICK_ACTIONS_REFUSAL`), и забытый в
 * тексте вид роль не узнала бы. */
export const QUICK_ACTION_KINDS: readonly OnboardingQuickAction["kind"][] =
  OnboardingQuickAction.members.map((m) => m.fields.kind.literals[0])

/**
 * Карточка «быстрые действия»: роль сама решает, когда предложить кнопки,
 * и публикует их инструментом `offer_actions` — карточка едет лентой рядом
 * с её ответом. До этой карточки роль писала «поставьте задачу кнопкой
 * здесь», а кнопки не существовало (стенд 2026-08-21) — теперь предложение
 * действия и само действие не могут разойтись.
 */
export const OnboardingQuickActionsCard = Schema.Struct({
  card: Schema.Literal("quick-actions"),
  actions: Schema.Array(OnboardingQuickAction).pipe(
    Schema.minItems(1),
    Schema.maxItems(QUICK_ACTIONS_MAX),
  ),
})
export type OnboardingQuickActionsCard = typeof OnboardingQuickActionsCard.Type

// ---- подтверждение запуска -------------------------------------------------

/**
 * «Вот чем система запустит проект — подтвердите» — карточка, которую сервер
 * кладёт в ленту САМ, сразу после того как роль записала исполняемые поля.
 *
 * Зачем она есть. Записанное ролью — черновик, и проверка запуска по нему не
 * пойдёт; подтверждение же снимается КАЖДОЙ правкой, поэтому в разговоре, где
 * команду чинят по кругу, человек подтверждает снова и снова. До этой карточки
 * он делал это вслепую и в два нажатия: роль пересказывала команду словами
 * («записал исправленную команду»), а сама команда оставалась в базе
 * невидимой (стенд 2026-08-25, ран 10e9e74a — «я уже подтверждал паспорт»).
 *
 * Поэтому карточка несёт РЕАЛЬНО ЗАПИСАННЫЕ поля, прочитанные из базы, а не
 * пересказ роли, и ведёт одним нажатием: подтвердить и сразу проверить запуск.
 * Сервер показывает её сам — роль не может забыть, а лишнего инструмента для
 * этого не появляется.
 */
export const OnboardingLaunchConfirmCard = Schema.Struct({
  card: Schema.Literal("launch-confirm"),
  /** То, что лежит в черновике паспорта прямо сейчас, — на показ. */
  launch: Schema.Struct({
    command: Schema.String,
    dir: Schema.optional(Schema.String),
    port: Schema.optional(Schema.Number),
    prepare: Schema.optional(Schema.Array(Schema.String)),
    startPath: Schema.optional(Schema.String),
    /** Соседние службы: ЧТО поднимется и в какую переменную приедет адрес.
     * Пароля в карточке нет — его ещё не существует в момент показа, он
     * рождается при запуске и в ленту не уезжает никогда. */
    services: Schema.optional(Schema.Array(ProfileLaunchService)),
  }),
  /** По этой карточке уже ответили — кнопка больше не живая. Ставит сервер. */
  confirmed: Schema.optional(Schema.Boolean),
  /** Д-16: запись раздела вернула ПОДТВЕРЖДЁННЫЙ паспорт в черновик. Карточка
   * говорит это прямо — «паспорт снова черновик, подтвердите его», — иначе
   * человек считает, что подтверждал не зря. Ставит сервер. */
  draftAgain: Schema.optional(Schema.Boolean),
})
export type OnboardingLaunchConfirmCard = typeof OnboardingLaunchConfirmCard.Type

// ---- исход автопетли проверки запуска ---------------------------------------

/**
 * ЗАКРЫТЫЙ ПЕРЕЧЕНЬ ПРИЧИН, по которым автоматическая проверка запуска
 * закончилась досрочно.
 *
 * Зачем список объявлен ЗДЕСЬ, а не только на сервере. У каждой причины есть
 * своя человеческая фраза и свой один следующий шаг, и живут они на экране —
 * потому что пишутся на языке человека, а не проекта. Список, известный обеим
 * сторонам, и есть то, что превращает «новую причину забыли перевести» из
 * молчаливой пустоты в упавший тест: сервер сопоставляет свой перечень с этим
 * (несовпадение ловит компилятор), а экран перебирает этот же массив и требует
 * фразу для каждого имени.
 *
 * План: `.omc/plans/launch-check-autoloop.md` §3 срез 5, §7 п. 3.
 */
export const LAUNCH_LOOP_STOP_REASONS = [
  "quota_exhausted",
  "personal_key_required",
  "project_key_refused",
  "turn_failed",
  "turn_never_started",
  "role_changed_nothing",
  "passport_changed",
  "fields_out_of_scope",
  "credentials",
  "preview_pool_exhausted",
  "infra_failed",
  "infra_capacity",
  "workspace",
  "internal",
  "profile_schema_newer",
  "workspace_busy",
  "run_missing",
  "stopped_by_human",
  "time_limit",
  "check_interrupted",
  "acceptance_changed",
] as const
export type LaunchLoopStopReasonName = (typeof LAUNCH_LOOP_STOP_REASONS)[number]
export const OnboardingLaunchLoopReason = Schema.Literal(...LAUNCH_LOOP_STOP_REASONS)

/**
 * ВСЕ ТЕРМИНАЛЬНЫЕ ИСХОДЫ ПЕТЛИ ОДНИМ ИМЕНЕМ — то, по чему экран выбирает
 * фразу. Успех и исчерпание кругов причины остановки не имеют (петля дошла до
 * конца сама), но человеку они обязаны сказать столько же, сколько ранняя
 * остановка, — поэтому в перечне текстов они стоят рядом с причинами.
 */
export const LAUNCH_LOOP_OUTCOME_KEYS = [
  "success",
  "exhausted",
  ...LAUNCH_LOOP_STOP_REASONS,
] as const
export type LaunchLoopOutcomeKey = (typeof LAUNCH_LOOP_OUTCOME_KEYS)[number]

/**
 * «ЧЕМ ЗАКОНЧИЛАСЬ АВТОМАТИЧЕСКАЯ ПРОВЕРКА ЗАПУСКА» — одна карточка на любой
 * конец петли: успех, исчерпание кругов и КАЖДУЮ раннюю остановку.
 *
 * Ради чего она есть. Петля тратит деньги человека и работает при закрытой
 * вкладке; кончиться молча она не имеет права ни в одном из семнадцати
 * исходов. До этой карточки девять ранних остановок не говорили человеку
 * ничего вовсе (замечание Б-3 ревью плана).
 *
 * Текста карточка НЕ несёт: в ней машинный исход и числа, а фразу и один
 * следующий шаг пишет экран на языке человека. Так одна и та же остановка
 * читается одинаково в ленте и где угодно ещё, а перевод не приходится
 * догонять правкой уже записанных строк.
 *
 * `previewPort` есть только у успеха: это порт, на котором приложение
 * ответило. Готового адреса в карточке нет намеренно — ссылка на превью
 * подписывается коротко живущим ключом, и, положив её в ленту, мы бы записали
 * туда протухающий секрет. Экран ведёт человека на вкладку превью, где адрес
 * выдаётся свежим.
 */
export const OnboardingLaunchLoopOutcomeCard = Schema.Struct({
  card: Schema.Literal("launch-loop-outcome"),
  outcome: Schema.Literal("success", "exhausted", "stopped"),
  /** Причина ранней остановки; у успеха и исчерпания её нет. */
  reason: Schema.optional(OnboardingLaunchLoopReason),
  /** Потрачено кругов правки из скольких — цена работы человеческими числами. */
  attempt: Schema.Number,
  attemptLimit: Schema.Number,
  /** Порт, на котором приложение ответило (только у успеха). */
  previewPort: Schema.optional(Schema.Number),
})
export type OnboardingLaunchLoopOutcomeCard = typeof OnboardingLaunchLoopOutcomeCard.Type

/** Имя текста для этой карточки: у остановки — её причина, у успеха и
 * исчерпания — сам исход. Одно правило выбора на сервер и на экран. */
export const launchLoopOutcomeKey = (card: OnboardingLaunchLoopOutcomeCard): LaunchLoopOutcomeKey =>
  card.outcome === "stopped" ? (card.reason ?? "internal") : card.outcome

/**
 * «ПРИЁМКА ЖДЁТ РЕШЕНИЯ» — место в ленте разговора, где экран рисует панель
 * «Приёмка»: где смотреть продукт, как проверяются требования, особые
 * указания и вложенный шаг «Запуск проекта».
 *
 * Зачем карточка, а не панель, прибитая над полем ввода. Прибитая панель
 * занимала до трети высоты экрана на всё время онбординга: на экране 1200 px
 * ленте разговора оставалось около 230 px. Карточка стоит в ленте там, где
 * вопрос возник, — как карточка контракта Гейта 1, — и уезжает вверх вместе
 * с разговором; вернуться к ней помогают строка-напоминание над полем ввода
 * и колонка «Следующий шаг».
 *
 * Состояния карточка НЕ несёт: варианты, матрицу правил и подсказки панель
 * читает сама из действующих точек `/launch-step`, `/acceptance/rules`,
 * `/acceptance/hints`. Поэтому в ленте живая только ПОСЛЕДНЯЯ такая
 * карточка, а ранние экран показывает пунктирной заглушкой истории.
 *
 * `reason` — отчего карточка появилась: роль записала указания о проверке
 * (`draft`), роль записала черновик полей карточки из разговора
 * (`form_draft`), роль записала черновик разделов программ общей инструкции
 * (`instruction_draft`, срез С3 `qa-programs-instructions`) или человек
 * подтвердил паспорт (`passport_confirmed`).
 */
export const OnboardingAcceptanceRequestCard = Schema.Struct({
  card: Schema.Literal("acceptance-request"),
  reason: Schema.Literal("draft", "form_draft", "instruction_draft", "passport_confirmed"),
})
export type OnboardingAcceptanceRequestCard = typeof OnboardingAcceptanceRequestCard.Type

/**
 * «ПРЕДЛОЖЕНИЕ ПОПРАВИТЬ ИНСТРУКЦИЮ ПРОВЕРКИ» (`.omc/plans/qa-form.md` §3.6) —
 * компактная карточка в ленте у проектов в режиме формы (`ACCEPTANCE_IN_FORM`).
 *
 * Для читателя-аналитика. В этом режиме инструкцию проверки человек заполняет
 * сам в форме, а роль «Онбординг» может только ПОПРОСИТЬ её поправить: она
 * записывает предложение черновиком, а сервер кладёт в ленту эту карточку с
 * кнопкой «Открыть форму». Ничего не меняется, пока человек не проверит и не
 * подтвердит в форме. Панели «Приёмка» эта карточка НЕ несёт — живая панель в
 * ленте по-прежнему стоит только на карточке `acceptance-request`, иначе
 * просьба «съела» бы кнопки запуска.
 *
 * `what` — что предложено: поля карточки (`fields`, черновик
 * `acceptance_form_draft`), особые указания (`notes`, `acceptance_draft`) или
 * разделы программ общей инструкции (`instruction`, `check_instruction_draft`).
 * Сами значения карточка не несёт: экран читает текущий черновик сам.
 */
export const OnboardingAcceptanceChangeCard = Schema.Struct({
  card: Schema.Literal("acceptance-change"),
  what: Schema.Literal("fields", "notes", "instruction"),
})
export type OnboardingAcceptanceChangeCard = typeof OnboardingAcceptanceChangeCard.Type

/**
 * «НАШЛИ ПРОГРАММЫ — РАССКАЖИТЕ, КАК ИХ ПРОВЕРЯТЬ» (план `all8-finish`, срез 3).
 *
 * Для читателя-аналитика. Разбор кода нашёл программы, о проверке которых
 * человек ещё ничего не рассказал. Карточка в ленте предлагает ответить
 * помощнику на 2–3 вопроса или отложить. Пишется только в чат, который завела
 * сама форма (разговор онбординга или рабочий чат финала формы), и не больше
 * одной на один и тот же набор программ.
 *
 * Карточка несёт только номера программ: имена, типы и «уже ответили / отложено»
 * экран читает сам из списка программ проекта (`GET …/programs`), поэтому
 * карточка в ленте и полоса наверху страницы проекта не расходятся.
 */
export const OnboardingProgramsFoundCard = Schema.Struct({
  card: Schema.Literal("programs-found"),
  programIds: Schema.Array(Schema.String.pipe(Schema.maxLength(64))).pipe(Schema.maxItems(50)),
})
export type OnboardingProgramsFoundCard = typeof OnboardingProgramsFoundCard.Type

/**
 * Содержимое сообщения ленты вида `onboarding-card` — объединение по
 * дискриминатору `card`. Читатель обязан разобрать его исчерпывающе (см. большой
 * комментарий выше).
 */
export const OnboardingCard = Schema.Union(
  OnboardingCredentialRequestCard,
  OnboardingGithubTokenRequestCard,
  OnboardingProfileRequestCard,
  OnboardingInfraOptionsCard,
  OnboardingQuickActionsCard,
  OnboardingLaunchConfirmCard,
  OnboardingLaunchLoopOutcomeCard,
  OnboardingAcceptanceRequestCard,
  OnboardingAcceptanceChangeCard,
  OnboardingProgramsFoundCard,
)
export type OnboardingCard = typeof OnboardingCard.Type

/**
 * Строгий разбор карточки — теми же правилами, что конверт фрагмента: лишнее
 * поле это ошибка, а не мусор. Так карточка доступа с приклеенным полем значения
 * получает громкий отказ вместо тихой публикации секрета в ленту.
 */
export const decodeOnboardingCard = Schema.decodeUnknownEither(OnboardingCard, {
  onExcessProperty: "error",
  errors: "all",
})

/** Разбор карточки быстрых действий отдельно: мост собирает её из аргументов
 * инструмента роли и обязан отказать словами ДО записи в ленту. */
export const decodeQuickActionsCard = Schema.decodeUnknownEither(OnboardingQuickActionsCard, {
  onExcessProperty: "error",
  errors: "all",
})

/**
 * Разбор для экрана: «показать эту карточку» либо «не умею показать».
 *
 * Отдельная функция, а не разбор ошибки на месте, потому что у читающей стороны
 * ровно два исхода, и второй обязан быть ЯВНЫМ: карточка незнакомой ветви (её
 * запостила версия сервера новее нашей) должна дать человеку фразу «не умею
 * показать эту карточку — обновите систему», а не пустое место в ленте. Причину
 * отказа функция не возвращает намеренно: показывать человеку текст ошибки схемы
 * бессмысленно, а решение у него одно и то же.
 */
export const tryDecodeOnboardingCard = (
  raw: unknown,
): { readonly ok: true; readonly card: OnboardingCard } | { readonly ok: false } => {
  const decoded = decodeOnboardingCard(raw)
  return decoded._tag === "Right" ? { ok: true, card: decoded.right } : { ok: false }
}

// ---- ответы и запросы API -------------------------------------------------

/**
 * ПРЕДЛОЖЕНИЕ ЗАПУСКА — то, что система нашла в коде проекта сама, ещё до того,
 * как человек что-то написал.
 *
 * Это подсказка, а не решение: пока человек не нажал «Подставить» и не
 * подтвердил паспорт, ничего не сохранено и превью работает по-старому.
 * Автоматически заполнять поля догадкой нельзя — подтверждение паспорта и есть
 * то основание, по которому система получает право исполнять команду.
 *
 * `source` отвечает на вопрос «откуда это взялось» и различает два состояния,
 * которые иначе выглядели бы одинаково: `package.json` — нашли и предлагаем;
 * `none` — предложить нечего (кода мы ещё не видели, файла нет, скриптов в нём
 * нет). Второе — законный ответ, а не ошибка.
 *
 * План: `.omc/plans/onboarding-preview.md` §4.6.
 */
export const LaunchSuggestion = Schema.Struct({
  /** Готовая строка запуска — ровно та, что подставится в поле «Команда». */
  command: Schema.optional(Schema.String),
  /** Каталог относительно корня проекта; отсутствует — корень. */
  dir: Schema.optional(Schema.String),
  /** Порт, который подставится в поле «Порт». */
  port: Schema.optional(Schema.Number),
  // Срез 3 плана `flexible-launch.md`: подсказка смотрит не только на
  // package.json. Каждый новый литерал — имя файла, который её вызвал, а не
  // название языка/фреймворка: человеку понятнее «нашли pyproject.toml», чем
  // «нашли Python». `docker-compose.yml` в списке нет и не будет без среза 6
  // плана — подсказка про Postgres, который система поднять не умеет, была бы
  // шагом назад.
  //
  // `scripts/preview.sh` (план `client-launch`, §3.5): скрипт превью, который
  // проект держит у себя в корне, — прямое слово автора «вот как меня
  // показывать», поэтому он сильнее всех догадок по остальным файлам.
  source: Schema.Literal(
    "scripts/preview.sh",
    "package.json",
    "pyproject.toml",
    "requirements.txt",
    "Makefile",
    "Procfile",
    // Запуск по `Dockerfile` (план `docker-launch-simple`): только там, где
    // нет `package.json`, и только при включённом рычаге `DOCKERFILE_LAUNCH`.
    "Dockerfile",
    "none"
  ),
})
export type LaunchSuggestion = typeof LaunchSuggestion.Type

/**
 * СОСТОЯНИЕ РАЗДЕЛА «ЗАПУСК» — то, что вкладка «Паспорт» показывает строками под
 * полями, а не то, что она в них правит.
 *
 * Все три ответа считает СЕРВЕР, а не экран, и это не удобство, а необходимость:
 * экран не знает ни настроек стенда (`LAUNCH_FROM_PASSPORT`), ни какой порт
 * контейнер публикует прямо сейчас, ни что лежит в `package.json` проекта.
 * Вторая копия этих правил в вебе разошлась бы с первой на первой же правке, и
 * человек читал бы уверенное «порт применён» там, где ничего не применилось.
 *
 * План: `.omc/plans/onboarding-preview.md` §4.4 (порт), критерий 12 (расхождение),
 * §7.0 (при выключенном рубильнике на вкладке нет ни подсказки, ни строки).
 */
export const LaunchStateView = Schema.Struct({
  /** Действует ли раздел «Запуск» на этом стенде (`LAUNCH_FROM_PASSPORT`).
   * Выключен — остальные поля всегда `false`, а экран не показывает ни полей
   * запуска, ни подсказки, ни строк состояния. */
  enabled: Schema.Boolean,
  /** Паспортный порт ещё не применён: контейнер публикует не его (или контейнера
   * пока нет вовсе). Применит первый же подъём превью. */
  portPending: Schema.Boolean,
  /** Паспорт разошёлся с кодом проекта: команда ссылается на скрипт, которого в
   * `package.json` больше нет. */
  stale: Schema.Boolean,
  /** Чем именно разошёлся — фраза для человека, есть только при `stale`. */
  staleReason: Schema.optional(Schema.String),
  /**
   * РАЗДЕЛ РАЗОБРАН, НО ИСПОЛНЯТЬ ЕГО НЕЛЬЗЯ — фраза для человека с тем, что
   * именно поправить (сегодня единственная причина: порт приложения совпал с
   * портом соседней службы, срез 6).
   *
   * Поле отдельное от `staleReason`, потому что состояния разные по
   * последствиям. `stale` — «система всё равно исполнит подтверждённое, но
   * предупреждает»; `refusedReason` — «система НЕ исполнит НИЧЕГО, пока это не
   * поправят». Свалив их в одно поле, мы бы говорили человеку «проверьте
   * раздел» там, где надо сказать «превью не поднимется, смените порт».
   *
   * Поля нет — исполнять можно.
   */
  refusedReason: Schema.optional(Schema.String),
})
export type LaunchStateView = typeof LaunchStateView.Type

/**
 * Ответ на чтение вкладки «Паспорт».
 *
 * `schemaTooNew` — честный ответ на случай, когда паспорт собран более новой версией
 * системы: тогда `profile` не отдаётся вовсе (угадывать, чего в нём недостаёт, нельзя),
 * а экран показывает объяснение вместо пустого места. Отдельное поле, а не пустой
 * `profile`, потому что «паспорта нет» и «паспорт есть, но мы его не понимаем» —
 * разные вещи, и человеку нужно сказать разное.
 */
export const ProfileView = Schema.Struct({
  profile: Schema.NullOr(ProjectProfile),
  credentials: Schema.Array(CredentialListItem),
  rulesDelivery: RulesDeliveryView,
  schemaTooNew: Schema.optional(Schema.Boolean),
  /** Состояние раздела «Запуск» (см. {@link LaunchStateView}). Поле
   * необязательно, потому что версия сервера без раздела «Запуск» его не
   * присылает, а экран обязан работать и с таким ответом. */
  launchState: Schema.optional(LaunchStateView),
})
export type ProfileView = typeof ProfileView.Type

/**
 * ШАГ «ЗАПУСК» ОНБОРДИНГА (`.omc/plans/launch-step-required.md`).
 *
 * Результат онбординга — запущенный проект. Три состояния: шаг не пройден
 * (`pending`), проект поднят у нас и человек подтвердил «проект работает»
 * (`launched`), человек осознанно отказался от запуска (`declined`).
 *
 * Четвёртое — **запуск сломан** (`broken`, `.omc/plans/launch-repair.md`):
 * проект уже подтверждали работающим, но с тех пор превью задач перестало
 * подниматься так, что виноват общий код, а не одна задача. Онбординг заново
 * проходить не нужно; снимает «сломан» только человек словами «Проект снова
 * работает». Бывает только при включённом рычаге `LAUNCH_REPAIR`.
 */
export const LaunchStepState = Schema.Literal("pending", "launched", "declined", "broken")
export type LaunchStepState = typeof LaunchStepState.Type

/**
 * «ПОЧИНИТЬ ЗАПУСК» — КУДА ИДЁТ ПОЧИНКА (`.omc/plans/launch-repair.md` §4.4).
 *
 * Для читателя-аналитика. У сломанного запуска одна кнопка «Починить запуск»,
 * и система сама выбирает путь. Путь — машинное имя, фразу пишет экран:
 * - `press` — кнопку ещё не нажимали, ждём человека;
 * - `diagnosing` — идёт проверка на основной ветке, выясняем причину;
 * - `wait` — стенд занят (идёт работа Разработчика или другая проверка);
 * - `retry` — проверку прервал перезапуск сервера, нажать ещё раз;
 * - `ok` — на основной ветке запуск поднимается, можно «Проект снова работает»;
 * - `config` — роль «Онбординг» чинит раздел «Запуск» (петля);
 * - `config-chat` — превью поднимается, но приложение не работает: причина
 *   уходит в разговор с ролью;
 * - `code` — задача «Починить запуск» Разработчику;
 * - `stand` — дело в стенде, а не в проекте.
 */
export const LaunchRepairPath = Schema.Literal(
  "press",
  "diagnosing",
  "wait",
  "retry",
  "ok",
  "config",
  "config-chat",
  "code",
  "stand",
)
export type LaunchRepairPath = typeof LaunchRepairPath.Type

/** Путь починки с подробностями для экрана. Заполняется только ручками
 * `GET /launch-step` (у сломанного проекта) и `POST /launch-repair`. */
export const LaunchRepairView = Schema.Struct({
  path: LaunchRepairPath,
  /** Код причины, по которому выбран путь (итог проверки или причина поломки). */
  code: Schema.optional(Schema.String),
  /** Что именно сделало нажатие: завело проверку, дождётся уже идущей,
   * упёрлось в чужую проверку или в работу Разработчика, завело перепроверку
   * после влитой задачи, поставило задачу или вернуло уже открытую. */
  detail: Schema.optional(
    Schema.Literal(
      "check-started",
      "check-reused",
      "other-check",
      "busy",
      "recheck",
      "task-created",
      "task-open",
    ),
  ),
  /** Проверка, по которой выбран путь. */
  checkId: Schema.optional(Schema.String),
  /** Задача «Починить запуск» и её состояние. */
  taskId: Schema.optional(Schema.String),
  taskTitle: Schema.optional(Schema.String),
  taskState: Schema.optional(Schema.Literal("open", "merged", "closed")),
  /** Стенд занят (`wait` + `busy`): название задачи, чья стадия сейчас идёт, —
   * чтобы человек знал, чего ждать. Нет — прочитать не удалось. */
  busyTaskTitle: Schema.optional(Schema.String),
  /** Петля починки раздела «Запуск»: что сделало нажатие (`press`) и где она
   * сейчас. `press: "no-run"` — петли нет (выключена или некого будить):
   * раздел правит человек. */
  loop: Schema.optional(
    Schema.Struct({
      press: Schema.optional(Schema.Literal("started", "live", "unchanged", "no-run")),
      status: Schema.optional(Schema.String),
      attempt: Schema.optional(Schema.Number),
      attemptLimit: Schema.optional(Schema.Number),
      stopReason: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
})
export type LaunchRepairView = typeof LaunchRepairView.Type

/** Тело `POST /api/projects/:id/launch-repair`. `choose: "code"` — человек сам
 * выбрал «Поставить задачу Разработчику». */
export const LaunchRepairRequest = Schema.Struct({
  choose: Schema.optional(Schema.Literal("code")),
})
export type LaunchRepairRequest = typeof LaunchRepairRequest.Type

/**
 * ШАГ «ПРИЁМКА» — ГДЕ СМОТРЕТЬ ПРОДУКТ (слой 1, `.omc/plans/acceptance-mode.md`).
 *
 * Для читателя-аналитика. Шаг «Приёмка» обобщает шаг «Запуск»: человек
 * выбирает, где QA открывает работающий продукт:
 * - `ours` — вариант А: проект поднимается в нашем превью (сегодняшний шаг
 *   «Запуск» с «Починкой запуска»);
 * - `their_pr` — вариант Б: превью заказчика на каждый PR;
 * - `staging` — вариант В: тестовое окружение заказчика после вливания
 *   (`.omc/plans/acceptance-staging.md`);
 * - `none` — вариант Г: смотреть нечего, проверяют автотесты, CI и человек;
 * - `self_check` — способ Д «проверяю сам на своём стенде»: код вливается на
 *   Гейте 2, CI заказчика выкладывает его на стенд, а смотрит и принимает сам
 *   человек (`.omc/plans/self-check-way.md`). Наш браузер не участвует.
 */
export const AcceptanceQa = Schema.Literal("ours", "their_pr", "staging", "none", "self_check")
export type AcceptanceQa = typeof AcceptanceQa.Type

/**
 * Какие варианты без нашего превью сервер уже умеет проверить и подтвердить.
 * Вариант, конвейер которого не готов, подтвердить нельзя: ручка отвечает 409
 * `acceptance_variant_unavailable`, панель показывает «скоро»
 * (`.omc/plans/acceptance-mode.md` §4). Один список на сервер и экран; растёт
 * по срезам: Г — С2, Б — С5 (вместе с конвейером Б). Способ Д
 * (`self_check`) — с среза 3 плана `self-check-way.md`, когда конвейер Д
 * замкнут (ожидание → карточка → кнопки); показывает его панель и принимает
 * подтверждение только под рычагом `ACCEPTANCE_SELF_CHECK`.
 */
export const ACCEPTANCE_VARIANTS_READY: readonly ElsewhereQa[] = ["their_pr", "staging", "none", "self_check"]

/** Вариант приёмки без нашего превью: Б, В, Г или Д. */
export type ElsewhereQa = "their_pr" | "staging" | "none" | "self_check"

/**
 * Какие варианты без нашего превью доступны НА ЭТОМ СТЕНДЕ: вариант Б «В вашем
 * превью на каждый PR» — только при включённом рычаге `ACCEPTANCE_THEIR_PR`
 * (выпуск 2), вариант В «На тестовом окружении после вливания» — только при
 * рычаге `ACCEPTANCE_STAGING`, способ Д «Проверяю сам на своём стенде» —
 * только при рычаге `ACCEPTANCE_SELF_CHECK` (и только после того, как он
 * войдёт в {@link ACCEPTANCE_VARIANTS_READY}). Один ответ на сервер (ручки
 * проверки и подтверждения) и экран (поле `variants` ответа шага): выключенный
 * вариант панель показывает «скоро».
 */
export const acceptanceVariantsOn = (
  theirPr: boolean,
  staging: boolean,
  selfCheck: boolean,
): readonly ElsewhereQa[] =>
  ACCEPTANCE_VARIANTS_READY.filter(
    (v) => (v !== "their_pr" || theirPr) && (v !== "staging" || staging) && (v !== "self_check" || selfCheck),
  )

/** Причина отказа, которую пишет СИСТЕМА, а не человек: у проекта выбран
 * вариант Б или Г, а настройка «Приёмка» (или шаг «Запуск») на стенде
 * выключена. Задачи ставятся, проверки не запускаются. */
export const ACCEPTANCE_MODE_OFF_REASON = "acceptance_mode_off"

/** Поля ответа, общие для всех состояний шага. */
/**
 * Кнопка «Добавить Dockerfile» на панели шага «Запуск» (план
 * `docker-launch-simple`, срез 3). Поле есть — кнопку показать; `taskId` —
 * задача уже поставлена и открыта, вместо кнопки — ссылка на неё.
 */
export const DockerfileOfferView = Schema.Struct({
  taskId: Schema.optional(Schema.String),
})
export type DockerfileOfferView = typeof DockerfileOfferView.Type

const launchStepViewFields = {
  required: Schema.Boolean,
  /** Когда шаг пройден (запуск или отказ). Нет — не пройден. */
  at: Schema.optional(Schema.String),
  /** Причина отказа своими словами человека. Есть только у `declined`, и то
   * если человек её написал. У проекта с вариантом Б/Г при выключенной
   * настройке — машинное {@link ACCEPTANCE_MODE_OFF_REASON}. */
  reason: Schema.optional(Schema.String),
  /** Последняя законченная проверка запуска по подтверждённому паспорту прошла.
   * Открывает кнопку «Проект работает — завершить онбординг»: шаг закрывает
   * человек, посмотрев на проект, а не сама проверка. У запущенного у нас
   * проекта поля нет. У сломанного — это проверка на опорном месте, начатая
   * после поломки: она открывает «Проект снова работает». У проекта с
   * вариантом Б/Г — проверка, начатая после выбора варианта: она открывает
   * переход обратно на «Запустить у нас». */
  lastCheckOk: Schema.optional(Schema.Boolean),
  /** С какого момента запуск сломан. Есть только у `broken`. */
  brokenAt: Schema.optional(Schema.String),
  /** Код причины: почему не поднялось превью задачи (например
   * `not-answering`). Есть только у `broken`. */
  brokenCode: Schema.optional(Schema.String),
  /** Чем доказано, что сломан проект, а не одна задача: `task-lift` — у
   * проекта без GitHub не поднялась задача, чья работа уже в основной копии;
   * `two-tasks` — не поднялись две разные задачи. Есть только у `broken`. */
  brokenSource: Schema.optional(Schema.Literal("task-lift", "two-tasks")),
  /** Путь починки. Только у `broken` и только в ответе `GET /launch-step`:
   * горячий путь (старт QA/AQA) его не считает. */
  repair: Schema.optional(LaunchRepairView),
  /** Шаг идёт как «Приёмка»: проект заведён при включённой настройке
   * `ACCEPTANCE_MODE`, и она сейчас включена. Экран показывает панель
   * «Приёмка» (выбор варианта) вместо одного шага «Запуск». Нет — как было. */
  acceptance: Schema.optional(Schema.Boolean),
  /** Какие варианты без нашего превью можно выбрать на этом стенде
   * ({@link acceptanceVariantsOn}). Есть вместе с `acceptance: true`; нет —
   * экран берёт полный список (ответ сервера до рычага варианта Б). */
  variants: Schema.optional(Schema.Array(Schema.Literal("their_pr", "staging", "none", "self_check"))),
  /** Предлагать ли способ «Запустить у нас» (срез С4 `all32-slots`, правило
   * `acceptanceOursOffered`, `premium.ts`): без премиума — только проекту, у которого
   * он уже действует. Есть вместе с `acceptance: true`; нет — предлагать (ответ
   * сервера до среза). */
  oursOffered: Schema.optional(Schema.Boolean),
  /** Проект в режиме формы «как проверять» (`.omc/plans/qa-form.md`, рычаг
   * `ACCEPTANCE_IN_FORM`): инструкцию проверки человек заполняет в форме или
   * на вкладке «Паспорт», роль только просит её поправить. Есть только в
   * ответе `GET /launch-step`; нет — режима нет (как было). */
  acceptanceInForm: Schema.optional(Schema.Boolean),
  /** «Добавить Dockerfile» — только при рычаге `DOCKERFILE_LAUNCH`, у
   * непройденного или сломанного шага и проекта без Dockerfile и package.json. */
  dockerfileOffer: Schema.optional(DockerfileOfferView),
}

/**
 * Ответ `GET /api/projects/:id/launch-step` и ручки отказа.
 *
 * `required: false` — рычаг шага на стенде выключен: экран панели шага не
 * показывает, задачи и проверки идут как раньше, `state` значения не имеет.
 *
 * Объединение по `state`: у пройденного шага (`launched`) способ приёмки
 * `mode` ОБЯЗАТЕЛЕН — компилятор проводит по каждому месту, которое решает по
 * «шаг пройден», и ни одно не забудет, что «пройден» бывает и без нашего
 * превью. Старые проекты получают `mode: 'ours'`. У отказа `mode` есть только
 * у проекта с вариантом Б/Г при выключенной настройке.
 */
export const LaunchStepView = Schema.Union(
  Schema.Struct({
    ...launchStepViewFields,
    state: Schema.Literal("launched"),
    mode: AcceptanceQa,
  }),
  Schema.Struct({
    ...launchStepViewFields,
    state: Schema.Literal("pending", "declined", "broken"),
    mode: Schema.optional(AcceptanceQa),
  }),
)
export type LaunchStepView = typeof LaunchStepView.Type

/**
 * Запирает ли шаг «Запуск» постановку обычной задачи — ДОСЛОВНО условие отказа
 * сервера при создании задачи (409 `launch_step_pending` /
 * `acceptance_step_pending`). Одна функция на обе стороны: форма первого входа
 * (`.omc/plans/first-login.md` §3.3) решает по ней, вести ли человека в рабочий
 * чат или в разговор онбординга, и не должна разойтись с сервером.
 * `broken` задачи не запирает — его форма обрабатывает отдельно.
 */
export const taskBlockedByLaunchStep = (
  view: Pick<LaunchStepView, "required" | "state">,
): boolean => view.required && view.state === "pending"

/** Проект с вариантом Б/Г, у которого настройка «Приёмка» (или шаг «Запуск»)
 * на стенде сейчас выключена: задачи ставятся, QA и AQA не запускаются. */
export const acceptanceModeOff = (view: LaunchStepView | null): boolean =>
  view !== null &&
  view.state === "declined" &&
  view.reason === ACCEPTANCE_MODE_OFF_REASON &&
  view.mode !== undefined &&
  view.mode !== "ours"

/**
 * Тело `POST /api/projects/:id/acceptance/confirm` — подтвердить вариант
 * приёмки Б или Г (`.omc/plans/acceptance-mode.md` §3.3). `checkId` — проверка
 * варианта, по которой человек подтверждает; без неё подтверждать нечего.
 */
export const AcceptanceConfirmRequest = Schema.Struct({
  variant: Schema.Literal("their_pr", "staging", "none", "self_check"),
  /** Опознаватель проверки — uuid: иное отвергается разбором (400), а не
   * падением запроса к базе. */
  checkId: Schema.optional(Schema.UUID),
  /** Вариант Г: человек подтверждает «CI у нас нет» — проверка не нашла
   * проверок CI на основной ветке или нашла красные. */
  noCi: Schema.optional(Schema.Boolean),
  /** Вариант Г: CI прочитать не удалось (нет доступа к GitHub, сеть), и
   * человек подтверждает, что принимает работу без этого сведения. */
  ciUnreadableAccepted: Schema.optional(Schema.Boolean),
  /** Вариант Б: выкладка нашлась только у PR людей, и человек подтверждает
   * «понимаю: если хостинг не собирает PR нашего бота, каждая проверка
   * остановится с „выкладки нет“». */
  riskAccepted: Schema.optional(Schema.Boolean),
  /** Вариант В: кто вливает работу после одобрения — «система сразу»
   * (`gate2`) или «вы сами» (`manual`). Пишется тем же нажатием, что и
   * вариант: до подтверждения выбор на панели — только черновик. */
  mergeAt: Schema.optional(Schema.Literal("gate2", "manual")),
  /** Способ Д: окружение GitHub не названо, и человек подтверждает «понимаю:
   * вы не узнаете, когда мой стенд обновится, — карточка придёт сразу после
   * вливания, версию на стенде я сверю сам» (`.omc/plans/self-check-way.md`
   * С-3). Без этой отметки способ Д без окружения не подтверждается. */
  acknowledgeNoDetect: Schema.optional(Schema.Boolean),
  /** Правила проверки и особые указания (слои 2–3) в том же нажатии. Без них
   * вариант подтверждается, только если правила уже подтверждены
   * (`.omc/plans/acceptance-mode.md` §11 п. 1), иначе 409
   * `acceptance_rules_unconfirmed`. */
  rules: Schema.optional(AcceptanceRulesInput),
})
export type AcceptanceConfirmRequest = typeof AcceptanceConfirmRequest.Type

/**
 * ИТОГ ПРОВЕРКИ CI ОСНОВНОЙ ВЕТКИ — чем подтверждается вариант Г «Смотреть
 * нечего» (`.omc/plans/acceptance-mode.md` §1.2, §4 С2).
 *
 * - `green` — все проверки CI на последнем коммите основной ветки прошли;
 * - `red` — хотя бы одна упала;
 * - `no_ci` — проверок CI на основной ветке нет вовсе;
 * - `ci_unreadable` — прочитать не удалось: у проекта нет репозитория или
 *   ключа GitHub, GitHub не ответил, или CI ещё идёт.
 */
export const AcceptanceCiOutcome = Schema.Literal("green", "red", "no_ci", "ci_unreadable")
export type AcceptanceCiOutcome = typeof AcceptanceCiOutcome.Type

/**
 * ПОДСКАЗКА ВАРИАНТА ПРИЁМКИ ИЗ КОДА (`.omc/plans/acceptance-mode.md` §1.3, §3.9).
 *
 * Для читателя-аналитика. Онбординг сам выясняет, какой вариант подходит
 * проекту: система смотрит код репозитория (есть ли интерфейс, настройки
 * хостинга, сервер, тесты, оплата, почта) и выделяет вариант звёздочкой.
 * Выбирает всё равно человек. Если код ещё не загружен (или в копии лежит
 * только заготовка), ничего не выделяется — «смотреть нечего» по пустой копии
 * не предлагается никогда. Сведения — только из кода, GitHub не спрашивается.
 */
export const AcceptanceCodeSigns = Schema.Struct({
  /** Интерфейс: Vue/React/Next/Svelte/… в `package.json` или `index.html`. */
  frontend: Schema.Boolean,
  /** Настройки хостинга превью: `vercel.json`/`.vercel/` или `netlify.toml`. */
  hosting: Schema.NullOr(Schema.Literal("vercel", "netlify")),
  /** Сервер: hono/express/fastify/…, FastAPI/Django/Flask. */
  server: Schema.Boolean,
  /** Тесты: vitest/jest/mocha/pytest. */
  tests: Schema.Boolean,
  /** Оплата: stripe/yookassa/cloudpayments. */
  payments: Schema.Boolean,
  /** Почта: nodemailer/resend/… */
  mail: Schema.Boolean,
  /** База данных (`.omc/plans/user-path.md` §3.2, П2): драйвер или ORM в
   * зависимостях (pg, prisma, drizzle, typeorm, knex, mongoose, ioredis…,
   * psycopg/sqlalchemy), служба postgres/mysql/mongo/redis в
   * `docker-compose*.yml`, `DATABASE_URL` в `.env.example` или папка
   * миграций. Превью у нас без соседних служб поднимает только интерфейс —
   * экраны с данными будут пустыми. */
  database: Schema.Boolean,
})
export type AcceptanceCodeSigns = typeof AcceptanceCodeSigns.Type

/** Почему подсказан вариант (или почему ничего). */
export const AcceptanceSuggestReason = Schema.Literal(
  /** Код не загружен или в копии только заготовка — выделять нечего. */
  "code_not_loaded",
  /** Интерфейс и настройки хостинга превью — вероятно, превью на каждый PR. */
  "frontend_with_hosting",
  /** Интерфейс без настроек хостинга — запустить у нас. */
  "frontend",
  /** Интерфейса нет, есть сервер или тесты — смотреть нечего. */
  "no_frontend",
  /** Ничего узнаваемого — выбирает человек. */
  "nothing_found",
  /** Интерфейс и выкладка основной ветки в окружение GitHub — вероятно,
   * тестовое окружение после вливания (вариант В). */
  "frontend_with_staging",
  /** Интерфейс на внешнем хостинге (Vercel, Netlify), и ветка вливания
   * выкладывается им в окружение не-production (выкладка ветки по workflow
   * или по признакам хостинга в коде) — тоже вариант В. */
  "frontend_with_hosting_staging",
  /** Интерфейс и база, соседние службы на стенде выключены
   * (`PROJECT_INFRA_ENABLED`): превью у нас поднимет только интерфейс, экраны
   * с данными будут пустыми. Звёздочки нет — выбирает человек (Р-2). */
  "frontend_needs_database",
  /** Интерфейс и база, соседние службы включены: «Запустить у нас», базу
   * записывают в раздел «Запуск». */
  "frontend_with_database",
  /** Интерфейс и сервер без базы: «Запустить у нас», но если сервер — отдельная
   * служба, его экраны будут пустыми (мягкая строка, К-5). */
  "frontend_with_server",
)
export type AcceptanceSuggestReason = typeof AcceptanceSuggestReason.Type

/** Ответ `GET /api/projects/:id/acceptance/hints`. */
export const AcceptanceHintsView = Schema.Struct({
  /** Код загружен и в нём есть что-то кроме заготовки. */
  loaded: Schema.Boolean,
  /** Признаки из кода; у незагруженного кода все пусты. */
  signs: AcceptanceCodeSigns,
  /** Подсказанный вариант; `null` — не подсказываем. */
  suggested: Schema.NullOr(AcceptanceQa),
  because: AcceptanceSuggestReason,
  /** Предвыбор правил проверки по коду (слой 2, `suggestRules`). Только
   * предвыбор кнопок: действует после «Подтвердить правила». */
  rules: AcceptanceRuleMap,
  /** Вариант В: в коде найдена выкладка основной ветки в окружение GitHub
   * (workflow на push с `environment:`). Нет / `null` — не нашли. */
  stagingDeploy: Schema.optional(Schema.NullOr(StagingDeployHint)),
  /** Код ещё читается с GitHub (`.omc/plans/chat-acceptance.md` срез 2): у
   * проекта, привязанного к GitHub, подсказка ждёт первого обновления копии
   * репозитория на сервере. Экран пишет «читаем код…» и переспрашивает.
   * Нет — не читается. */
  reading: Schema.optional(Schema.Literal(true)),
  /** Код прочитать не удалось — с причиной (срез 2). `code` — машинный код
   * причины (`auth-failed`, `repo-not-found`, `branch-missing`, `network`, …),
   * фразу подбирает экран; `text` — та же причина словами, запасной вариант.
   * Нет — причины нет. */
  unreadable: Schema.optional(Schema.Struct({ code: Schema.String, text: Schema.String })),
})
export type AcceptanceHintsView = typeof AcceptanceHintsView.Type

/** Признаков нет — у незагруженного кода и у пустой копии. */
export const NO_CODE_SIGNS: AcceptanceCodeSigns = {
  frontend: false,
  hosting: null,
  server: false,
  tests: false,
  payments: false,
  mail: false,
  database: false,
}

/** Тело `POST /api/projects/:id/acceptance/checks` — запустить проверку
 * варианта: Г читает CI основной ветки, Б открывает превью PR заказчика. */
export const AcceptanceCheckRequest = Schema.Struct({
  variant: Schema.Literal("their_pr", "staging", "none", "self_check"),
})
export type AcceptanceCheckRequest = typeof AcceptanceCheckRequest.Type

/** Проверка варианта приёмки — ответ ручек проверки. */
export const AcceptanceCheckView = Schema.Struct({
  id: Schema.String,
  variant: Schema.Literal("their_pr", "staging", "none", "self_check"),
  status: Schema.Literal("running", "ok", "failed"),
  /** Итог CI у варианта Г; нет — проверка ещё идёт или вариант не Г. */
  ci: Schema.optional(AcceptanceCiOutcome),
  /** Основная ветка, которую читали (у Г). */
  branch: Schema.optional(Schema.String),
  /** Коммит основной ветки, чей CI читали (у Г). */
  sha: Schema.optional(Schema.String),
  /** Машинная уточняющая причина (`no_repo`, `no_key`, `github_error`,
   * `ci_running`) — для подсказки на экране. */
  detail: Schema.optional(Schema.String),
  startedAt: Schema.String,
  /** Итог проверки варианта Б; нет — проверка идёт или вариант не Б. */
  outcome: Schema.optional(TheirPrOutcome),
  /** Б: PR, на выкладке которого прошла проверка. */
  prNumber: Schema.optional(Schema.Number),
  /** Б: кто открыл этот PR — наш бот или человек. */
  prAuthor: Schema.optional(PreviewPrAuthor),
  /** Б: адрес выкладки, которую открыл наш браузер. */
  url: Schema.optional(Schema.String),
  /** Б: снимок экрана выкладки есть (отдаётся своей ручкой). */
  screenshot: Schema.optional(Schema.Boolean),
  /** Б и В: ответы раздела «Приёмка» не менялись после этой проверки. */
  formCurrent: Schema.optional(Schema.Boolean),
  /** В: итог проверки тестового окружения; нет — идёт или вариант не В. */
  stagingOutcome: Schema.optional(StagingOutcome),
  /** В: окружение GitHub, чьи выкладки читали. */
  environment: Schema.optional(Schema.String),
  /** В: когда выложена найденная версия staging (ISO). */
  deployedAt: Schema.optional(Schema.String),
  /** В: наш браузер вошёл отдельной учёткой для проверок. */
  loggedIn: Schema.optional(Schema.Boolean),
  /** В: учётки не было, а открылась страница входа (мягкий признак,
   * `StagingCheckMarks.loginWall`). Нет — признака нет (и у старых снимков). */
  loginWall: Schema.optional(Schema.Boolean),
  /** В: площадка — наш собственный стенд (`StagingCheckMarks.ownStand`). */
  ownStand: Schema.optional(Schema.Boolean),
  /** Д: названо окружение GitHub, и по его выкладкам мы узнаём, что код уже
   * на стенде (`SelfCheckMarks.deployDetect`). `false` — не узнаем:
   * подтверждение только с `acknowledgeNoDetect`. Нет — проверка не Д. */
  deployDetect: Schema.optional(Schema.Boolean),
})
export type AcceptanceCheckView = typeof AcceptanceCheckView.Type

/**
 * Можно ли подтвердить вариант В по последней проверке — одно правило на
 * сервер и экран: версия staging найдена и есть в ветке вливания проекта,
 * наш браузер открыл staging, ответы раздела с тех пор не менялись.
 */
export const stagingConfirmable = (check: AcceptanceCheckView | null): boolean =>
  check !== null &&
  check.variant === "staging" &&
  check.status === "ok" &&
  check.stagingOutcome === "found" &&
  check.formCurrent === true

/**
 * Можно ли подтвердить способ Д «проверяю сам на своём стенде» по последней
 * проверке — одно правило на сервер и экран (`.omc/plans/self-check-way.md`
 * §6.2): проверка прошла по текущим ответам раздела, и либо по окружению
 * GitHub нашлась версия стенда, либо окружения нет и человек подтвердил «вы не
 * узнаете, когда стенд обновится» (`acknowledgeNoDetect`).
 */
export const selfCheckConfirmable = (
  check: AcceptanceCheckView | null,
  acknowledgeNoDetect: boolean,
): boolean =>
  check !== null &&
  check.variant === "self_check" &&
  check.status === "ok" &&
  check.stagingOutcome === "found" &&
  check.formCurrent === true &&
  (check.deployDetect === true || acknowledgeNoDetect)

/**
 * Можно ли подтвердить вариант Б по последней проверке — одно правило на
 * сервер и экран: проверка нашла выкладку, ответы раздела с тех пор не
 * менялись, и PR был нашим — или человек принял риск «хостинг может не
 * собирать PR нашего бота».
 */
export const theirPrConfirmable = (
  check: AcceptanceCheckView | null,
  riskAccepted: boolean,
): boolean =>
  check !== null &&
  check.variant === "their_pr" &&
  check.status === "ok" &&
  check.outcome === "found" &&
  check.formCurrent === true &&
  (check.prAuthor === "ours" || riskAccepted)

/**
 * Ответ `GET /api/projects/:id/acceptance/preview` — всё, что нужно блоку
 * «В вашем превью» на панели «Приёмка».
 */
export const AcceptancePreviewView = Schema.Struct({
  /** У проекта есть репозиторий на GitHub. Нет — вариант Б недоступен. */
  github: Schema.Boolean,
  /** Раздел «Приёмка» паспорта; `null` — его ещё не заполняли. */
  form: Schema.NullOr(ProfileAcceptance),
  /** Паспорт не прочитан (записан в незнакомой форме). */
  formUnreadable: Schema.Boolean,
  /** Слияние настроено «на Гейте 2»: при нём вариант Б невозможен (PR влит
   * до проверок, превью показывало бы коммит слияния). */
  mergeAtGate2: Schema.Boolean,
  /** Последняя проверка варианта Б. */
  check: Schema.NullOr(AcceptanceCheckView),
  /** Когда вливается работа проекта (`gate4`, `manual`, `gate2`). Вариант В
   * требует `gate2` (при включённом `AUTO_MERGE_PR`) или `manual`. */
  mergeAt: Schema.optional(Schema.Literal("gate4", "manual", "gate2")),
  /** Система вправе вливать сама (`AUTO_MERGE_PR`): без этого «вливать сразу
   * после одобрения» при варианте В недоступно. */
  autoMerge: Schema.optional(Schema.Boolean),
  /** Ветка, куда система вливает работу проекта: staging обязан выкладываться
   * из неё же. */
  baseBranch: Schema.optional(Schema.String),
  /** Последняя проверка варианта В. */
  stagingCheck: Schema.optional(Schema.NullOr(AcceptanceCheckView)),
  /** Потолок ожидания выкладки по умолчанию, минут (2 ч; 1 ч — когда staging
   * и есть этот стенд). */
  stagingWaitDefault: Schema.optional(Schema.Number),
  /** Хост самого стенда (`PUBLIC_SERVER_URL`). Панель сравнивает с ним адрес
   * тестового окружения ещё до проверки: совпал — это наша система, данные на
   * ней настоящие, и ответ о данных сразу «отдельная учётка». Нет — неизвестен. */
  ownStandHost: Schema.optional(Schema.String),
  /** Все имена своего стенда (адрес приложения и имена сайта-лендинга). */
  ownStandHosts: Schema.optional(Schema.Array(Schema.String)),
  /** Черновик полей карточки, который роль онбординга записала из разговора
   * (`acceptance_form_draft`). Карточка показывает его поверх сохранённых
   * ответов с пометкой «предложено ролью»; `null` — черновика нет. Нажатие
   * «Проверить» (сохранение ответов) его очищает. */
  formDraft: Schema.optional(Schema.NullOr(AcceptanceFormDraft)),
  /** В черновике, записанном до среза С4, роль записала «вливаю сам»
   * (`onboarding-min.md` С4, ревью HIGH-2): умолчание вливания карточки ему
   * уступает. Нет — такого ответа нет. */
  draftMergeManual: Schema.optional(Schema.Literal(true)),
})
export type AcceptancePreviewView = typeof AcceptancePreviewView.Type

/** Тело `PUT /api/projects/:id/acceptance/staging-wait` — поле «Ждать
 * выкладку» в настройках проекта (`onboarding-min.md` С4, Sec L-3): меняется
 * только оно. `null` — по умолчанию стенда. */
export const AcceptanceStagingWaitRequest = Schema.Struct({
  minutes: Schema.NullOr(
    Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(10), Schema.lessThanOrEqualTo(1440)),
  ),
})
export type AcceptanceStagingWaitRequest = typeof AcceptanceStagingWaitRequest.Type

/**
 * Тело `PUT /api/projects/:id/acceptance/way-draft` — выбор ответа «Где QA
 * смотрит продукт?» в форме (`.omc/plans/onboarding-min.md` С3, М-8).
 *
 * Для читателя-аналитика. Человек выбрал «У нас» на шаге формы и нажал
 * «Дальше». Подтверждать «у нас» в форме нечем — запуск проверяется в
 * разговоре, — но выбор должен дожить до разговора: роль по нему начинает с
 * запуска, а не спрашивает способ заново. Поэтому выбор пишется черновиком
 * полей карточки (тем же, что пишет роль) с меткой «выбрал человек».
 */
export const AcceptanceWayDraftRequest = Schema.Struct({
  variant: AcceptanceQa,
})
export type AcceptanceWayDraftRequest = typeof AcceptanceWayDraftRequest.Type

/** Тело `PUT /api/projects/:id/acceptance/preview` — сохранить ответы
 * варианта Б в раздел «Приёмка». */
export const AcceptancePreviewFormRequest = Schema.Struct({
  form: ProfileAcceptance,
  /** Черновик полей от роли, который человек видел на карточке, когда нажал
   * «Проверить». Сервер очищает черновик, только если в колонке лежит ровно
   * он (`acceptanceFormDraftCanonical`); нет поля — черновик не трогается
   * (сохранение не из карточки). */
  seenDraft: Schema.optional(AcceptanceFormDraft),
  /** Хост тестового окружения, который человек явно подтвердил кнопкой «Да,
   * это наш сайт» (`.omc/plans/chat-acceptance.md`, ревью безопасности M1).
   * Нужен, когда адрес пришёл из черновика роли и его хост новый: без него
   * сервер отвечает 409 `host_unconfirmed`. */
  confirmedStagingHost: Schema.optional(Schema.String.pipe(Schema.maxLength(253))),
})
export type AcceptancePreviewFormRequest = typeof AcceptancePreviewFormRequest.Type

/** Отказ `PUT /acceptance/preview`: адрес тестового окружения предложила
 * роль, его хост новый — человек должен сам подтвердить, что это его сайт. */
export const ACCEPTANCE_HOST_UNCONFIRMED = "host_unconfirmed"

/** Ответ `GET /api/projects/:id/acceptance/checks/latest?variant=none`. */
export const AcceptanceLatestCheckResponse = Schema.Struct({
  check: Schema.NullOr(AcceptanceCheckView),
})
export type AcceptanceLatestCheckResponse = typeof AcceptanceLatestCheckResponse.Type

/**
 * Можно ли подтвердить вариант Г по итогу проверки CI и отметкам человека —
 * одно правило на сервер и экран: зелёный CI — сразу; нет CI или он красный —
 * только с «CI у нас нет»; не прочитан — только с «принимаю без CI».
 */
export const noneConfirmable = (
  ci: AcceptanceCiOutcome,
  marks: { readonly noCi?: boolean; readonly ciUnreadableAccepted?: boolean },
): boolean =>
  ci === "green" ||
  ((ci === "no_ci" || ci === "red") && marks.noCi === true) ||
  (ci === "ci_unreadable" && marks.ciUnreadableAccepted === true)

/** Тело `POST /api/projects/:id/launch-step/decline`. Причина необязательна:
 * решение осознанное и без неё — предупреждение человек прочитал. */
export const LaunchStepDeclineRequest = Schema.Struct({
  reason: Schema.optional(Schema.String),
})
export type LaunchStepDeclineRequest = typeof LaunchStepDeclineRequest.Type

/**
 * КУДА ВЛИВАТЬ РАБОТУ (срез 1 плана `.omc/plans/auto-merge.md`).
 *
 * Настройка проекта, а не поле паспорта: она живёт своей колонкой в проекте, и
 * анкета её только показывает. Отсюда и отдельный контракт — черновик паспорта
 * присылается целиком, а эту настройку человек меняет одним осознанным
 * действием.
 */
export const IntegrationBranchOpenPr = Schema.Struct({
  /** Название задачи — тем, чем человек её узнаёт в списке. */
  taskTitle: Schema.String,
  /** Номер PR на GitHub; `null` — публикация отложена, номера ещё нет. */
  number: Schema.NullOr(Schema.Number),
  /** Два разных последствия: `open` — pull request уже открыт и останется
   * против прежней ветки; `pendingPublish` — публикация задачи отложена и
   * уедет уже против НОВОЙ ветки. */
  kind: Schema.Literal("open", "pendingPublish"),
})
export type IntegrationBranchOpenPr = typeof IntegrationBranchOpenPr.Type

export const IntegrationBranchView = Schema.Struct({
  /** Основная ветка репозитория — первый из двух вариантов. */
  defaultBranch: Schema.String,
  /** Выбранная ветка сервиса либо `null` («вливать в основную»). */
  integrationBranch: Schema.NullOr(Schema.String),
  /** Что подставить в поле имени, выбрав «отдельная ветка сервиса». */
  suggested: Schema.String,
  /** Задачи, которых касается смена настройки: с открытым pull request
   * (останется на месте) и с отложенной публикацией (уедет в новую ветку). */
  openPrs: Schema.Array(IntegrationBranchOpenPr),
  /** Каким способом вливается работа: `squash` (умолчание — круг задачи одним
   * коммитом), `merge` (коммит слияния), `rebase`. */
  mergeMethod: Schema.Literal("squash", "merge", "rebase"),
  /** Когда вливается: `gate4` (умолчание — на приёмке работы), `manual`
   * (только по нажатию человека) либо `gate2` (отдельный режим конвейера,
   * срез 7: вливаем сразу, как только код одобрен, — до охоты и тестов; каждый
   * следующий ход задачи открывает новый pull request и новую карточку). */
  mergeAt: Schema.Literal("gate4", "manual", "gate2"),
  /** Что делать со спором о слиянии: `auto` (умолчание — система разбирает
   * сама и объясняет заметкой) либо `ask` (останавливается и спрашивает
   * карточкой). Срез 4 плана `auto-merge.md`. */
  conflictApproval: Schema.Literal("auto", "ask"),
  /** Наблюдение: ветка сервиса отстала от основной — готовой строкой либо
   * `null`, когда говорить не о чем. Система по ней ничего не делает. */
  lagLine: Schema.NullOr(Schema.String),
})
export type IntegrationBranchView = typeof IntegrationBranchView.Type

/** `branch: null` — «вливать в основную ветку репозитория». */
export const IntegrationBranchUpdate = Schema.Struct({
  branch: Schema.optional(Schema.NullOr(Schema.String)),
  /** «Да, я видел, что у проекта есть открытые PR, и согласен». */
  acknowledgeOpenPrs: Schema.optional(Schema.Boolean),
  /** Способ и момент слияния. Не присланы — не меняются. */
  mergeMethod: Schema.optional(Schema.Literal("squash", "merge", "rebase")),
  mergeAt: Schema.optional(Schema.Literal("gate4", "manual", "gate2")),
  /** Разрешать спор самой или спрашивать. Не прислано — не меняется. */
  conflictApproval: Schema.optional(Schema.Literal("auto", "ask")),
})
export type IntegrationBranchUpdate = typeof IntegrationBranchUpdate.Type

/** Имя, которое форма предлагает, выбрав «отдельная ветка сервиса». Живёт в
 * общем контракте: его показывает экран и его же подставляет сервер. */
export const DEFAULT_INTEGRATION_BRANCH = "sdai/develop"

/** Одна фраза на два места — сервер отвечает ею, экран её же и показывает. */
export const INTEGRATION_BRANCH_OPEN_PRS_MESSAGE =
  "У проекта есть открытые pull request. Они останутся против той ветки, " +
  "против которой были открыты; в новую ветку пойдут только следующие задачи."

/** Сохранение черновика: анкета присылает содержимое паспорта целиком. */
export const ProfileDraftUpdate = Schema.Struct({
  payload: ProfilePayload,
  /**
   * Отметка времени паспорта, который экран держал перед глазами, когда человек
   * начинал править форму. Сервер сравнивает её с тем, что в базе, и отказывает,
   * если паспорт успел измениться.
   *
   * Зачем это поле. Анкета присылает содержимое ЦЕЛИКОМ, и до этой проверки
   * старая форма молча затирала всё, что записала роль-собеседник в разговоре:
   * человек открывал вкладку, роль записывала раздел «Запуск», человек жал
   * «Подтвердить» — и подтверждал пустоту поверх записанного (стенд 2026-08-24,
   * ран 5da4349d: круг «раздел Запуск пуст» повторялся четырежды).
   *
   * Поле НЕОБЯЗАТЕЛЬНОЕ намеренно: экран прошлой версии его не присылает, и для
   * него всё работает как раньше — проверка включается там, где её попросили.
   */
  baseUpdatedAt: Schema.optional(Schema.NullOr(Schema.String)),
})
export type ProfileDraftUpdate = typeof ProfileDraftUpdate.Type

/** Заведение доступа: имя, род, заметка и (необязательно) галочка «нужен для
 * запуска». Значение — отдельной ручкой, см. ниже. Галочка необязательна:
 * анкета, ещё не знающая о ней, заводит доступ без отметки — она снимается по
 * умолчанию колонкой в базе, а не здесь. */
export const CredentialCreate = Schema.Struct({
  name: Schema.String.pipe(Schema.pattern(/^[A-Z0-9_]{1,64}$/)),
  kind: CredentialKind,
  note: Schema.optional(Schema.String),
  forLaunch: Schema.optional(Schema.Boolean),
})
export type CredentialCreate = typeof CredentialCreate.Type

/** Правка галочки «нужен для запуска» у уже заведённого доступа. Отдельная
 * ручка (`PATCH .../credentials/:cid`) — а не только поле в `CredentialCreate` —
 * потому что менять отметку человек может, не трогая имя, род и заметку, и
 * без риска случайно завести второй доступ повторным `POST`. */
export const CredentialForLaunchSet = Schema.Struct({
  forLaunch: Schema.Boolean,
})
export type CredentialForLaunchSet = typeof CredentialForLaunchSet.Type

/**
 * Ввод значения доступа — единственное место, где значение вообще произносится.
 * Тело этого запроса исключается из журнала запросов, а ответ значения не содержит.
 */
export const CredentialValueSet = Schema.Struct({
  value: Schema.String.pipe(Schema.minLength(1)),
})
export type CredentialValueSet = typeof CredentialValueSet.Type

// ---- тестовые учётки пользователя (ALL-11) ---------------------------------

/**
 * Тестовая учётка в списке: роль, отметка «значение введено» и даты. Ни
 * логина, ни пароля здесь нет — после сохранения их не показывает ни одна
 * ручка и ни один экран. Учётка принадлежит сохранившему её человеку: в
 * список попадают только его собственные.
 */
export const TestAccountItem = Schema.Struct({
  id: Schema.String,
  role: Schema.String,
  hasValue: Schema.Boolean,
  /** Учётка выбрана в «Приёмке» как учётка для проверок проекта. */
  forPreview: Schema.Boolean,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  lastUsedAt: Schema.NullOr(Schema.String),
  /** Только в списке: логин учётки совпадает с почтой самого владельца — QA
   * увидит всё, что видит он. Сам логин наружу не выходит. */
  matchesOwner: Schema.optional(Schema.Boolean),
})
export type TestAccountItem = typeof TestAccountItem.Type

/** Подпись роли: свободный текст в одну строку, до 60 знаков. */
export const TestAccountRole = Schema.Trim.pipe(
  Schema.minLength(1),
  Schema.maxLength(60),
  Schema.pattern(/^[^\n\r]*$/),
)

/** Логин без двоеточия: значение хранится одной строкой «логин:пароль», и
 * двоеточие в логине разрезало бы её не там. */
export const TestAccountLogin = Schema.String.pipe(
  Schema.minLength(1),
  Schema.maxLength(256),
  Schema.pattern(/^[^:\n\r]+$/),
)

export const TestAccountPassword = Schema.String.pipe(Schema.minLength(1), Schema.maxLength(512))

/** Сохранить новую тестовую учётку. `taskId` — сохранение из блока на Гейте 1:
 * новая учётка сразу выбирается для этой задачи. */
export const TestAccountCreate = Schema.Struct({
  role: TestAccountRole,
  login: TestAccountLogin,
  password: TestAccountPassword,
  taskId: Schema.optional(Schema.String),
})
export type TestAccountCreate = typeof TestAccountCreate.Type

/** Заменить логин и пароль у своей учётки (роль можно поправить заодно). */
export const TestAccountReplace = Schema.Struct({
  role: Schema.optional(TestAccountRole),
  login: TestAccountLogin,
  password: TestAccountPassword,
})
export type TestAccountReplace = typeof TestAccountReplace.Type

/** Выбрать свою учётку для задачи («Использовать» на Гейте 1). */
export const TaskTestAccountSelect = Schema.Struct({
  accountId: Schema.String,
})
export type TaskTestAccountSelect = typeof TaskTestAccountSelect.Type

/**
 * Блок учётки на карточке контракта (Гейт 1). `loginRole` — роль, под которой
 * Менеджер отметил нужный вход (`null` — вход не нужен, блока нет).
 * `accounts` — свои учётки человека, первой стоит учётка с нужной ролью.
 * `loginCheckEnabled` — у проекта выбран способ проверки на тестовом
 * окружении со входом; нет — блок показывает честное предупреждение.
 */
export const TaskTestAccountView = Schema.Struct({
  /** Проект задачи — куда сохранять новую учётку из блока. */
  projectId: Schema.String,
  loginRole: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Struct({ id: Schema.String, role: Schema.String })),
  accounts: Schema.Array(TestAccountItem),
  loginCheckEnabled: Schema.Boolean,
})
export type TaskTestAccountView = typeof TaskTestAccountView.Type
