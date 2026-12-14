import { Schema } from "effect"
import type { AcceptanceQa } from "./onboarding.js"

/**
 * МЕСТО РУЧНОЙ ПРОВЕРКИ У КРИТЕРИЯ — «на стенде» или «локально» (задача
 * ALL-31, часть 3; рычаг `CRITERION_CHECK_PLACE`).
 *
 * Для читателя-аналитика. У каждого критерия приёмки теперь свой ответ на
 * вопрос «где смотреть, что это работает»:
 * - «локально» (`local`) — систему просят поднять копию программы у себя и
 *   проверить критерий до того, как код задачи попадёт в общую ветку. Цена —
 *   время: копию надо запустить;
 * - «на стенде» (`staging`) — критерий проверяется на тестовом окружении
 *   заказчика, куда код попадает только после слияния и выкладки. Цена —
 *   найденные дефекты оказываются в уже влитом коде.
 *
 * Выбор у КАЖДОГО критерия свой: два критерия одной и той же программы могут
 * проверяться в разных местах, и выбор не запоминается «для вида» — будущие
 * критерии получают умолчание проекта, а не прошлое нажатие человека.
 *
 * Начальное значение — по способу приёмки проекта: у проекта, который
 * проверяется на тестовом окружении после вливания (способ В, `staging`),
 * умолчание «на стенде» — ровно то, как система ведёт себя сегодня; у всех
 * остальных проектов «на стенде» выбрать нельзя вовсе, и место одно —
 * «локально».
 *
 * Здесь — только правила без базы и без сети: что значит пустая колонка, какой
 * вариант доступен и какое место проверяется в текущем проходе задачи. Один
 * ответчик на аспект (И-1): и экран, и сервер, и охота QA спрашивают эти
 * функции, а не повторяют толкование у себя.
 */

/** Место ручной проверки критерия. */
export const CriterionCheckPlace = Schema.Literal("local", "staging")
export type CriterionCheckPlace = typeof CriterionCheckPlace.Type
export const CRITERION_CHECK_PLACES: readonly CriterionCheckPlace[] = CriterionCheckPlace.literals

/**
 * Почему вариант места здесь невозможен (серая кнопка с причиной):
 * `local_off` (срез 5в, правило «место у кейса») — запуск проекта у нас не
 * настроен, поднять копию продукта негде;
 * `staging_off` — у проекта не включена и не настроена проверка на тестовом
 * окружении, так что проверять «на стенде» негде.
 */
export const CheckPlaceBlockReason = Schema.Literal("staging_off", "local_off")
export type CheckPlaceBlockReason = typeof CheckPlaceBlockReason.Type

/** Вариант выбора места: доступен (`blocked: null`) или серый с причиной. */
export const CheckPlaceOption = Schema.Struct({
  place: CriterionCheckPlace,
  blocked: Schema.NullOr(CheckPlaceBlockReason),
})
export type CheckPlaceOption = typeof CheckPlaceOption.Type

/** Способ приёмки проекта в том виде, в каком его читают эти правила; `null` —
 * способ не записан (проект без шага «Приёмка»). */
type QaModeArg = AcceptanceQa | null | undefined

/**
 * МОЖНО ЛИ У ЭТОГО ПРОЕКТА ВЫБРАТЬ «НА СТЕНДЕ». Да — только когда проект
 * проверяется на тестовом окружении после вливания (способ В). Иначе стенда,
 * куда попадает код задачи, у нас просто нет, и единственное место — «локально».
 */
export const stagingPlaceAvailable = (qaMode: QaModeArg): boolean => qaMode === "staging"

/**
 * МЕСТО ПРОВЕРКИ КРИТЕРИЯ: что значит колонка `acceptance_criteria.check_place`.
 *
 * Пусто (критерий записан до появления выбора) — умолчание проекта: у способа В
 * «на стенде», иначе «локально». Проект без стенда читает любое значение как
 * «локально»: проверять на стенде, которого нет, нельзя, и переписывать выбор
 * человека в базе ради этого не нужно — верни проект способ В, и выбор снова
 * значит «на стенде».
 */
export const criterionCheckPlaceOf = (
  raw: string | null | undefined,
  qaMode: QaModeArg,
): CriterionCheckPlace => {
  if (!stagingPlaceAvailable(qaMode)) return "local"
  return raw === "local" ? "local" : "staging"
}

/** Умолчание для нового критерия — значение, которое пишется при записи
 * договорённости. Одно правило с {@link criterionCheckPlaceOf}. */
export const defaultCheckPlaceFor = (qaMode: QaModeArg): CriterionCheckPlace =>
  stagingPlaceAvailable(qaMode) ? "staging" : "local"

/** Два варианта места и причины серых — для кнопок у критерия на Гейте 1. */
export const allowedCheckPlaces = (qaMode: QaModeArg): readonly CheckPlaceOption[] =>
  CRITERION_CHECK_PLACES.map((place) => ({
    place,
    blocked: place === "staging" && !stagingPlaceAvailable(qaMode) ? ("staging_off" as const) : null,
  }))

/** Доступен ли вариант места у этого проекта (см. {@link allowedCheckPlaces}). */
export const checkPlaceAllowed = (place: CriterionCheckPlace, qaMode: QaModeArg): boolean =>
  place === "local" || stagingPlaceAvailable(qaMode)

/**
 * КАКОЕ МЕСТО ПРОВЕРЯЕТСЯ В ЭТОМ ПРОХОДЕ ЗАДАЧИ (порядок смешанной задачи).
 *
 * Для читателя-аналитика. Задача со смешанными местами проверяется в два
 * прохода: сначала критерии «локально» — на копии, поднятой у нас, до слияния;
 * потом, после слияния и выкладки этой же договорённости на тестовое
 * окружение, — критерии «на стенде». Какой проход идёт сейчас, видно по
 * способу круга задачи (`tasks.check_mode`): круг, начатый «у нас», — проход
 * «локально»; круг «на тестовом окружении» — проход «стенд».
 *
 * `null` — делить нечего: у проекта без стенда все критерии локальные, и охота
 * получает их все, как до появления выбора места.
 */
export const checkPlaceOfPass = (
  /** Способ приёмки ПРОЕКТА. */
  qaMode: QaModeArg,
  /** Способ круга задачи (`tasks.check_mode`), `null` — круг ещё не начат. */
  roundMode: AcceptanceQa | null | undefined,
): CriterionCheckPlace | null => {
  if (!stagingPlaceAvailable(qaMode)) return null
  return roundMode === "staging" ? "staging" : "local"
}

/** Способ круга для прохода по этому месту: «локально» — наше превью
 * (`ours`), «на стенде» — тестовое окружение заказчика (`staging`). */
export const roundModeForCheckPlace = (place: CriterionCheckPlace): AcceptanceQa =>
  place === "local" ? "ours" : "staging"

/** Критерий в том виде, в каком его читают правила порядка: место, чем
 * проверяется и проверен ли уже. */
export interface PlacedCriterion {
  readonly id: string
  /** Значение колонки `check_place` (сырое, может быть пустым). */
  readonly place: string | null | undefined
  /** Пометка «чем проверяется» (сырая): место важно только у `screen`. */
  readonly verification: string | null | undefined
  /** Статус критерия; «не проверено» — `pending`. */
  readonly status?: string | null | undefined
}

/** Что делать с задачей: какие места в ней есть и какой проход идёт. */
export interface CheckPlacePlan {
  /** Критерии «локально», которые проверяются охотой/экраном. */
  readonly local: readonly string[]
  /** Критерии «на стенде», которые проверяются охотой/экраном. */
  readonly staging: readonly string[]
  /** Оба места есть в одной задаче — тот самый смешанный случай. */
  readonly mixed: boolean
  /** Место прохода, которым круг задачи начинается: есть локальные критерии —
   * «локально» (их проверяем до слияния), иначе — «стенд». `null` — делить
   * нечего (у проекта нет стенда). */
  readonly firstPass: CriterionCheckPlace | null
  /** Есть ли критерии «на стенде», которые ещё не проверены: по ним проверка
   * запускается после слияния и выкладки. */
  readonly stagingPending: boolean
}

/**
 * ЕСТЬ ЛИ У ЭТОГО КРИТЕРИЯ ВЫБОР МЕСТА — один ответ на вопрос «кому место
 * вообще нужно», и его спрашивают оба берега: порядок проходов на сервере
 * ({@link checkPlacePlan}) и кнопки у критерия на Гейте 1 (`checkPlaceView` в
 * вебе).
 *
 * Место имеет смысл только у критериев, которые кто-то смотрит глазами на
 * живом продукте (`screen`). Критерий «автотестом» закрывает AQA — автотесты
 * по местам не делятся; критерий «я сам» человек смотрит там, где ему удобно,
 * и выбирать ему стенд или наше превью мы не будем. Поэтому у таких критериев
 * кнопок места нет вовсе, а не «есть, но ни на что не влияют».
 *
 * Пустая пометка — это `screen` (контракт, написанный до появления колонки), и
 * чужое значение тоже: умолчание в сторону «как было».
 */
export const checkPlaceMatters = (verification: string | null | undefined): boolean =>
  verification !== "test" && verification !== "human"

/**
 * ПЛАН ПРОВЕРКИ ЗАДАЧИ ПО МЕСТАМ — чистое правило для сервера и охоты.
 *
 * Критерии без выбора места ({@link checkPlaceMatters}) сюда не попадают: они
 * не делают задачу «смешанной», не держат слияние и не ждут выкладки.
 */
export const checkPlacePlan = (
  criteria: readonly PlacedCriterion[],
  qaMode: QaModeArg,
): CheckPlacePlan => {
  const screen = criteria.filter((c) => checkPlaceMatters(c.verification))
  const local = screen.filter((c) => criterionCheckPlaceOf(c.place, qaMode) === "local").map((c) => c.id)
  const staging = screen.filter((c) => criterionCheckPlaceOf(c.place, qaMode) === "staging").map((c) => c.id)
  const pendingStaging = screen.filter(
    (c) =>
      criterionCheckPlaceOf(c.place, qaMode) === "staging" &&
      (c.status === undefined || c.status === null || c.status === "pending" || c.status === "tests_written"),
  )
  return {
    local,
    staging,
    mixed: local.length > 0 && staging.length > 0,
    firstPass: !stagingPlaceAvailable(qaMode) ? null : local.length > 0 ? "local" : "staging",
    stagingPending: pendingStaging.length > 0,
  }
}
