import type { AcceptanceQa } from "./onboarding.js"
import {
  checkPlaceMatters,
  checkPlaceOfPass,
  checkPlacePlan,
  criterionCheckPlaceOf,
  type CheckPlacePlan,
  type CriterionCheckPlace,
  type PlacedCriterion,
} from "./check-place.js"

/**
 * ПУТЬ КРУГА ПРОВЕРОК ПО МЕСТАМ КЕЙСОВ (план «Manual QA и AQA как два агента»,
 * срез 5, §2 «Таблица пути круга»; рычаг `CHECK_PLACE_PER_CASE`).
 *
 * Для читателя-аналитика. Раньше способ проверки выбирался один на проект
 * («проверяем у нас», «на вашем стенде», «проверяю сам»). Новое правило
 * смотрит на каждый кейс договорённости: где его проверять — «локально» (наша
 * сборка) или «на стенде» (ваш сайт после вливания) — и кто проверяет —
 * Manual QA или вы сами. Из набора кейсов и того, что у проекта настроено,
 * следует путь всей задачи: нужна ли наша сборка, когда вливать код, ждать ли
 * выкладки, будет ли проверка Manual QA. Это две РАЗНЫЕ оси: «проверяю сам» —
 * не место и не способ Д; путь Д бывает только у проекта, у которого есть
 * снимок своего стенда (`selfCheckId`).
 *
 * Новое правило действует только у кругов с отметкой `tasks.check_rule =
 * 'places'`; круги без отметки (`NULL`) читаются по-старому. Здесь — только
 * правила без базы и сети; читает базу `readCheckSetup` на сервере.
 */

/** Отметка правила круга: `places` — новое правило мест; `null` — прежнее
 * (способ проекта). Пишут только старты нового круга. */
export type CheckRule = "places" | null

/** Что у проекта настроено для проверки — ответ `readCheckSetup`. */
export interface CheckSetup {
  /** Наша сборка может подняться: шаг «Запуск» пройден («запущен») или, у
   * проекта без шага, подтверждён раздел «Запуск» паспорта. */
  readonly localLaunch: boolean
  /** Запуск записан сломанным: у этого своя остановка «Запуск сломан». */
  readonly launchBroken: boolean
  /** Стенд проекта для кейсов «на стенде» (вариант В): снимок проверки
   * окружения. `null` — стенда нет. */
  readonly stagingCheckId: string | null
  /** Свой стенд проекта для пути Д («проверяю сам на своём стенде»). */
  readonly selfCheckId: string | null
  /** Проект явно отказался от проверки (способ «смотреть нечего»). */
  readonly refused: boolean
}

/**
 * УМОЛЧАНИЕ МЕСТА НОВОГО КЕЙСА: у проекта, который проверяется на стенде
 * (вариант В), — «на стенде», у остальных — «локально».
 */
export const defaultCheckPlaceOf = (projectMode: AcceptanceQa | null | undefined): CriterionCheckPlace =>
  projectMode === "staging" ? "staging" : "local"

/**
 * МЕСТО КЕЙСА ПО ПРАВИЛУ КРУГА. Новое правило: записанное место как есть,
 * пустое — умолчание проекта на момент старта круга. Прежнее правило (`null`):
 * толкование `criterionCheckPlaceOf` — у проекта без стенда всё «локально».
 */
export const placeOfCase = (
  raw: string | null | undefined,
  rule: CheckRule,
  projectMode: AcceptanceQa | null | undefined,
): CriterionCheckPlace =>
  rule === "places"
    ? raw === "local" || raw === "staging"
      ? raw
      : defaultCheckPlaceOf(projectMode)
    : criterionCheckPlaceOf(raw, projectMode)

/** Кейсы круга по группам таблицы §2. Место есть только у кейсов «на экране». */
export interface CircleCases {
  /** «На экране», место «локально» (Л). */
  readonly local: number
  /** «На экране», место «на стенде» (С). */
  readonly staging: number
  /** «Проверяю сам» (Ч). */
  readonly human: number
  /** «Автотестом» (Т). */
  readonly test: number
  /** Договорённость «смотреть нечего» (`checkWayFor` = `none`: продукта на
   * экране нет, например кейсы «вы» только у сервера) — строка 8. */
  readonly nothingToSee?: true
}

/**
 * КЕЙС «НА ЭКРАНЕ» СМОТРИТ ЧЕЛОВЕК НА СВОЁМ СТЕНДЕ (Н-B04) — единственный
 * ответчик на вопрос «где проверяется экранный кейс с учётом настроек
 * проекта». У проекта со способом «Проверяю сам на своём стенде» и
 * сохранённым стендом (`selfCheckId`) каждый кейс «на экране» — кейс «проверяю
 * сам», каким бы ни было его место: так его и показывает карточка
 * договорённости (`verificationFor` при способе `self_check`), и так он
 * читался до правила мест. Место «локально» здесь — лишь умолчание
 * (`defaultCheckPlaceOf`), и без этого правила оно ставило задачу на
 * «Настройте, где проверять», хотя смотреть есть где. Круг, уже начатый
 * другим способом, доводится как начат: для него вызывающий передаёт `false`.
 */
export const screenCasesBySelfStand = (setup: Pick<CheckSetup, "selfCheckId">): boolean => setup.selfCheckId !== null

/** Разложить кейсы договорённости по группам — места читаются по правилу
 * круга. `selfStand` — {@link screenCasesBySelfStand}: кейсы «на экране»
 * считаются «проверяю сам». */
export const circleCasesOf = (
  criteria: readonly { readonly place: string | null | undefined; readonly verification: string | null | undefined }[],
  rule: CheckRule,
  projectMode: AcceptanceQa | null | undefined,
  selfStand: boolean = false,
): CircleCases => {
  let local = 0
  let staging = 0
  let human = 0
  let test = 0
  for (const c of criteria) {
    if (c.verification === "test") test += 1
    else if (c.verification === "human" || selfStand) human += 1
    else if (placeOfCase(c.place, rule, projectMode) === "staging") staging += 1
    else local += 1
  }
  return { local, staging, human, test }
}

/** Когда вливается код задачи. */
export type CircleMergeAt = "gate2" | "after_first_pass" | "gate4"

/** Путь круга: блокировка «Настройте, где проверять» или путь. */
export type CirclePath =
  | { readonly kind: "block" }
  | {
      readonly kind: "path"
      /** Способ круга, который записывается задаче (`tasks.check_mode`). */
      readonly mode: AcceptanceQa
      /** Способ первого прохода смешанной задачи (`ours`), иначе `null`. */
      readonly firstPassMode: "ours" | null
      /** Будет ли проверка Manual QA. */
      readonly hunt: boolean
      readonly mergeAt: CircleMergeAt
      /** Ждать ли выкладки на стенд. */
      readonly stagingWait: boolean
      /** Будут ли автотесты AQA (выключатель проекта/стенда). */
      readonly aqa: boolean
      /** Поднимать ли нашу сборку для автотестов интерфейса (K8, В-9): при
       * любом пути, если запуск настроен, — в том числе при отказе проекта от
       * ручной проверки. Читает старт AQA (срез 2). */
      readonly aqaLocalBuild: boolean
      /** Строка на Гейте 4: «после одобрения кода платформа ничего не
       * проверяла» (кейсы только «проверяю сам», автотесты выключены). */
      readonly nothingCheckedAfterCode?: true
    }

const path = (p: Omit<Extract<CirclePath, { kind: "path" }>, "kind" | "aqaLocalBuild">, localLaunch: boolean): CirclePath => ({
  kind: "path",
  ...p,
  aqaLocalBuild: localLaunch,
})

/**
 * ПУТЬ КРУГА ПО ТАБЛИЦЕ §2 (строки 1–16). Порядок проверок важен:
 * - отказ проекта (строка 9) и договорённость «смотреть нечего» (строка 8)
 *   идут РАНЬШЕ блокировки — вручную проверять нечего;
 * - кейсу «локально» нужен настроенный запуск, кейсу «на стенде» — стенд;
 *   нет — блокировка (строки 10, 13);
 * - кейсы только «проверяю сам»: свой стенд Д — путь Д (6, 12); иначе
 *   настроенный запуск — наша сборка без проверки Manual QA (7, 11); иначе
 *   стенд заказчика (В) — путь Д на стенде заказчика: код вливается на
 *   одобрении кода, после выкладки человек проверяет свои кейсы там и
 *   принимает задачу (решение заказчика В-12); иначе —
 *   блокировка (16): человеку негде смотреть.
 * Строка 15 (нет команды тестов) — не путь, а остановка AQA во время круга.
 */
export const circlePathOf = (cases: CircleCases, setup: CheckSetup, aqa: boolean): CirclePath => {
  if (setup.refused) {
    return path({ mode: "none", firstPassMode: null, hunt: false, mergeAt: "gate4", stagingWait: false, aqa }, setup.localLaunch)
  }
  if (cases.nothingToSee === true || (cases.local === 0 && cases.staging === 0 && cases.human === 0)) {
    return path({ mode: "none", firstPassMode: null, hunt: false, mergeAt: "gate4", stagingWait: false, aqa }, setup.localLaunch)
  }
  if (cases.local > 0 && !setup.localLaunch) return { kind: "block" }
  if (cases.staging > 0 && setup.stagingCheckId === null) return { kind: "block" }
  if (cases.local === 0 && cases.staging === 0) {
    if (setup.selfCheckId !== null)
      return path({ mode: "self_check", firstPassMode: null, hunt: false, mergeAt: "gate2", stagingWait: true, aqa }, setup.localLaunch)
    if (setup.localLaunch)
      return path({
        mode: "ours",
        firstPassMode: null,
        hunt: false,
        mergeAt: "gate4",
        stagingWait: false,
        aqa,
        ...(aqa ? {} : { nothingCheckedAfterCode: true as const }),
      }, setup.localLaunch)
    // В-12: стенд заказчика есть — путь Д на нём: охоты нет, вливание на
    // одобрении кода, ожидание выкладки, человек проверяет свои кейсы и
    // принимает задачу (стенд пути Д читается со стенда проекта —
    // `readSelfCheckPlan`).
    if (setup.stagingCheckId !== null)
      return path({ mode: "self_check", firstPassMode: null, hunt: false, mergeAt: "gate2", stagingWait: true, aqa }, setup.localLaunch)
    return { kind: "block" }
  }
  if (cases.staging === 0)
    return path({ mode: "ours", firstPassMode: null, hunt: true, mergeAt: "gate4", stagingWait: false, aqa }, setup.localLaunch)
  if (cases.local === 0)
    return path({ mode: "staging", firstPassMode: null, hunt: true, mergeAt: "gate2", stagingWait: true, aqa }, setup.localLaunch)
  return path({ mode: "staging", firstPassMode: "ours", hunt: true, mergeAt: "after_first_pass", stagingWait: true, aqa }, setup.localLaunch)
}

/**
 * ВАРИАНТЫ МЕСТА У КЕЙСА ПО НОВОМУ ПРАВИЛУ (срез 5в): «локально» — только при
 * настроенном запуске, «на стенде» — только при стенде проекта. Серый вариант
 * называет причину и ведёт к настройке.
 */
export const placeOptionsBySetup = (
  setup: Pick<CheckSetup, "localLaunch" | "stagingCheckId">,
): readonly { readonly place: CriterionCheckPlace; readonly blocked: "local_off" | "staging_off" | null }[] => [
  { place: "local", blocked: setup.localLaunch ? null : "local_off" },
  { place: "staging", blocked: setup.stagingCheckId !== null ? null : "staging_off" },
]

/**
 * ПЛАН ПРОХОДОВ ЗАДАЧИ ПО ПРАВИЛУ КРУГА. Прежнее правило — `checkPlacePlan`
 * (делить можно только у проекта В). Новое: место каждого кейса по
 * {@link placeOfCase}, делить есть что, когда в задаче есть кейсы «на стенде»
 * (стенд у проекта проверен на старте круга — без него путь был бы
 * блокировкой). Первый проход смешанной задачи — «локально».
 */
export const checkPlacePlanByRule = (
  criteria: readonly PlacedCriterion[],
  rule: CheckRule,
  projectMode: AcceptanceQa | null | undefined,
  /** {@link screenCasesBySelfStand}: кейсы «на экране» смотрит человек на
   * своём стенде — делить по местам нечего. */
  selfStand: boolean = false,
): CheckPlacePlan => {
  if (rule !== "places") return checkPlacePlan(criteria, projectMode)
  const screen = selfStand ? [] : criteria.filter((c) => checkPlaceMatters(c.verification))
  const placeOf = (c: PlacedCriterion) => placeOfCase(c.place, "places", projectMode)
  const local = screen.filter((c) => placeOf(c) === "local").map((c) => c.id)
  const staging = screen.filter((c) => placeOf(c) === "staging").map((c) => c.id)
  const stagingPending = screen.some(
    (c) =>
      placeOf(c) === "staging" &&
      (c.status === undefined || c.status === null || c.status === "pending" || c.status === "tests_written"),
  )
  return {
    local,
    staging,
    mixed: local.length > 0 && staging.length > 0,
    firstPass: staging.length === 0 ? null : local.length > 0 ? "local" : "staging",
    stagingPending,
  }
}

/** Какое место проверяется в этом проходе — по правилу круга. Новое правило:
 * делить нечего, пока в задаче нет кейсов «на стенде». */
export const checkPlaceOfPassByRule = (
  rule: CheckRule,
  projectMode: AcceptanceQa | null | undefined,
  roundMode: AcceptanceQa | null | undefined,
  plan: CheckPlacePlan,
): CriterionCheckPlace | null => {
  if (rule !== "places") return checkPlaceOfPass(projectMode, roundMode)
  if (plan.staging.length === 0) return null
  return roundMode === "staging" ? "staging" : "local"
}
