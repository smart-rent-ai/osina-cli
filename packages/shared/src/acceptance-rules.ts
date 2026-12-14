import { Schema } from "effect"
import { noOurBrowser } from "./acceptance-staging.js"
import {
  type CheckerBlockReason,
  type CheckerOption,
  type CriterionArea,
  type CriterionChecker,
  type CriterionSurface,
  type CriterionVerification,
  type VerificationSource,
  verificationFor,
} from "./domain.js"

/**
 * ШАГ «ПРИЁМКА», СЛОИ 2 И 3 — ПРАВИЛА ПРОВЕРКИ ПРОЕКТА И ОСОБЫЕ УКАЗАНИЯ
 * (`.omc/plans/acceptance-mode.md` §1.2, §3.1, §3.10–§3.12, §11).
 *
 * Для читателя-аналитика. На онбординге человек отвечает на два вопроса, кроме
 * «где смотреть продукт»:
 * - слой 2 — каким способом проверяется каждый ВИД требований: интерфейс,
 *   расчёты, API, внешние сервисы, тексты. Способ — браузер (QA), автотест
 *   (AQA), «проверяете вы» или «решает Менеджер»;
 * - слой 3 — особые указания своими словами: до 8 пунктов по 300 знаков.
 *
 * Здесь — общие для сервера и экрана правила: форма подтверждённого снимка,
 * фильтр указаний (адреса и секреты не сохраняются), какие способы доступны
 * какому виду, и главное — МОНОТОННОЕ ПРАВИЛО: как пометка Менеджера у
 * критерия сходится с правилом проекта. Правило «проверяете вы» система держит
 * сама; «браузер/автотест» — умолчание, отступление от которого видно
 * человеку на Гейте 1.
 */

// ---- потолки -----------------------------------------------------------------

/** Сколько особых указаний может быть у проекта. */
export const ACCEPTANCE_NOTES_MAX = 8
/** Сколько знаков в одном указании (и в причине отступления Менеджера). */
export const ACCEPTANCE_NOTE_MAX_CHARS = 300

// ---- виды требований и способы -----------------------------------------------

/** Пять видов, для которых проект задаёт правило (без `other`). */
export const RuleArea = Schema.Literal("interface", "logic", "api", "external", "content")
export type RuleArea = typeof RuleArea.Type
export const RULE_AREAS: readonly RuleArea[] = RuleArea.literals

/** Способ по правилу проекта: браузер (QA), автотест (AQA), вы, решает
 * Менеджер (`auto` — правила нет, как сегодня). */
export const AcceptanceMethod = Schema.Literal("screen", "test", "human", "auto")
export type AcceptanceMethod = typeof AcceptanceMethod.Type

/** Правила по видам. Нет ключа — «решает Менеджер». */
export const AcceptanceRuleMap = Schema.Struct({
  interface: Schema.optional(AcceptanceMethod),
  logic: Schema.optional(AcceptanceMethod),
  api: Schema.optional(AcceptanceMethod),
  external: Schema.optional(AcceptanceMethod),
  content: Schema.optional(AcceptanceMethod),
})
export type AcceptanceRuleMap = typeof AcceptanceRuleMap.Type

/**
 * ПОДТВЕРЖДЁННЫЙ СНИМОК слоёв 2–3 — колонка `projects.acceptance_rules`.
 * Пишет только нажатие человека (A6 или подтверждение варианта с правилами в
 * том же запросе). Разбор строгий: лишнее поле — ошибка.
 */
export const AcceptanceRules = Schema.Struct({
  v: Schema.Literal(1),
  rules: AcceptanceRuleMap,
  notes: Schema.Array(Schema.String),
  confirmedAt: Schema.optional(Schema.String),
  confirmedBy: Schema.optional(Schema.String),
})
export type AcceptanceRules = typeof AcceptanceRules.Type

/**
 * Какие способы можно выбрать виду при способе приёмки `qaMode`
 * (§3.10): при «смотреть нечего» браузера нет; API экраном не показать;
 * тексты и документы — только вы или Менеджер. Порядок — порядок кнопок.
 */
export const allowedMethods = (
  qaMode: "ours" | "their_pr" | "staging" | "none" | "self_check" | null,
  area: RuleArea,
): readonly AcceptanceMethod[] => {
  // Г и Д: наш браузер не открывается — «на экране» выбрать нельзя
  // (`noOurBrowser`, `.omc/plans/self-check-way.md` §6.0).
  const noScreen = noOurBrowser(qaMode)
  switch (area) {
    case "interface":
      return noScreen ? ["test", "human", "auto"] : ["screen", "test", "human", "auto"]
    case "logic":
      return noScreen ? ["test", "human", "auto"] : ["test", "screen", "human", "auto"]
    case "api":
      return ["test", "human", "auto"]
    case "external":
      return ["human", "test", "auto"]
    case "content":
      return ["human", "auto"]
  }
}

/**
 * Можно ли СОХРАНИТЬ такое правило (A6). То же, что {@link allowedMethods}, с
 * одним исключением: «интерфейс — браузер» при «смотреть нечего» сохраняется —
 * его читают как «вы» (§3.3 A6, §3.10), и вернись проект на «у нас», правило
 * снова значит «браузер».
 */
export const methodSavable = (
  qaMode: "ours" | "their_pr" | "staging" | "none" | "self_check" | null,
  area: RuleArea,
  method: AcceptanceMethod,
): boolean =>
  allowedMethods(qaMode, area).includes(method) || (area === "interface" && method === "screen")

/** Первое правило, которое нельзя сохранить; `null` — все можно. */
export const unsavableRule = (
  qaMode: "ours" | "their_pr" | "staging" | "none" | "self_check" | null,
  rules: AcceptanceRuleMap,
): { readonly area: RuleArea; readonly method: AcceptanceMethod } | null => {
  for (const area of RULE_AREAS) {
    const method = rules[area]
    if (method !== undefined && !methodSavable(qaMode, area, method)) return { area, method }
  }
  return null
}

// ---- выбор человека «кто проверяет» ------------------------------------------

/** Способ приёмки, как его читают правила ниже. */
type QaModeArg = "ours" | "their_pr" | "staging" | "none" | "self_check" | null

/**
 * ПОРЯДОК КНОПОК У КРИТЕРИЯ — два состояния (ALL-31 часть 1): «по типу
 * программы» (`qa`, умолчание) и «Я сам» (`human`). Прежних «Автотесты (AQA)»
 * и «QA и я вместе» на форме нет: автотесты пишутся по всем критериям всегда,
 * и выбирать между ручной проверкой и автотестами не из чего.
 */
export const CRITERION_CHECKERS: readonly CriterionChecker[] = ["qa", "human"]

/**
 * КАКИЕ ВАРИАНТЫ «КТО ДЕЛАЕТ РУЧНУЮ ПРОВЕРКУ» ВОЗМОЖНЫ У КРИТЕРИЯ (план
 * `criterion-checker-choice.md`, С1; ALL-31 части 1 и 2) — жёсткие
 * ограничения, которые выбор человека не снимает:
 * - площадка «мобильное» — только «Я сам»: телефон проверяет человек на
 *   Гейте 4, и это не отменяют ни правило проекта, ни выбор проверяющего;
 * - площадка «другое» — только «Я сам» по той же причине: такую программу
 *   ни браузер QA, ни автотест вручную не проверят;
 * - способы, где нашей проверки нет («смотреть нечего», «проверяю сам на своём
 *   стенде») — без умолчания: ни смотреть на сайт, ни звать сервер некому.
 * Площадка «сервер» умолчание НЕ запрещает (задача ALL-31, часть 2). Раньше
 * сервер экраном показать было нельзя — значит, и QA там делать было нечего.
 * Теперь ручная проверка бэкенда есть: QA пишет одноразовый скрипт запросов
 * (HTTP или WebSocket) к серверу задачи и сверяет ответы с ожидаемыми, поэтому
 * «по типу программы» у серверного критерия возможно так же, как у веба.
 * Причина {@link CheckerBlockReason} `server` остаётся в перечне, чтобы
 * сохранённые раньше ответы сервера декодировались, но больше не выдаётся.
 * Ответ — варианты в порядке кнопок, у невозможного — причина.
 */
export const allowedCheckers = (
  qaMode: QaModeArg,
  surface: CriterionSurface | null | undefined,
): readonly CheckerOption[] =>
  CRITERION_CHECKERS.map((checker) => ({ checker, blocked: checkerBlocked(checker, qaMode, surface ?? null) }))

/**
 * Причина, по которой вариант здесь невозможен; `null` — возможен. Один
 * читатель на вопрос «можно ли так» (И-1): его зовут и форма (серые кнопки),
 * и ручка записи выбора (отказ `checker_blocked` с этой же причиной).
 */
export const checkerBlocked = (
  checker: CriterionChecker,
  qaMode: QaModeArg,
  surface: CriterionSurface | null | undefined,
): CheckerBlockReason | null => {
  // Снятые варианты: автотесты пишутся всегда, «вместе» больше нет.
  if (checker === "aqa" || checker === "both") return "retired"
  if (checker === "human") return null
  if (surface === "mobile") return "mobile"
  if (surface === "other") return "other"
  // Сервер (ALL-31, часть 2) идёт дальше вместе с вебом: ручная проверка у
  // него есть — скрипт запросов QA, и ей, как и браузеру, нужен способ
  // приёмки, при котором проверяем мы.
  if (qaMode === "none") return "no_screen"
  if (qaMode === "self_check") return "self_check"
  return null
}

/** Можно ли этот вариант у критерия (см. {@link allowedCheckers}). */
export const checkerAllowed = (
  checker: CriterionChecker,
  qaMode: QaModeArg,
  surface: CriterionSurface | null | undefined,
): boolean => checkerBlocked(checker, qaMode, surface ?? null) === null

/**
 * Пометка критерия из выбора человека. «По типу программы» (`qa`) — это ручная
 * проверка QA: на вебе взглядом в браузере, на сервере одноразовым скриптом
 * запросов (задача ALL-31, часть 2), поэтому пометка одна и та же — `screen`.
 * Площадка на ответ больше не влияет (у сервера она давала «автотест», пока
 * ручной проверки бэкенда не было), но остаётся в подписи: её передают
 * вызывающие, и она пригодится, если у какой-то площадки появится своя
 * пометка. Снятые варианты (`aqa`, `both`) сюда не доходят — их не пропускает
 * {@link checkerAllowed}; ответ для них оставлен прежним, чтобы чтение старых
 * строк не изменилось.
 */
export const checkerVerification = (
  checker: CriterionChecker,
  _surface: CriterionSurface | null | undefined = null,
): { readonly verification: CriterionVerification; readonly humanConfirm: boolean } => {
  switch (checker) {
    case "qa":
      return { verification: "screen", humanConfirm: false }
    case "aqa":
      return { verification: "test", humanConfirm: false }
    case "human":
      return { verification: "human", humanConfirm: false }
    case "both":
      return { verification: "screen", humanConfirm: true }
  }
}

/**
 * Какой вариант предвыбран у критерия. Кнопки две, поэтому ответ тоже из двух:
 * «Я сам» — если человек выбрал его или итоговая пометка «человеком»;
 * иначе «по типу программы». Снятый выбор (`aqa`, `both` у старых строк)
 * показывается не кнопкой, а строкой «ваш выбор снят» (`checkerChoiceView`).
 */
export const checkerOf = (input: {
  readonly humanChoice?: CriterionChecker | null
  readonly verification?: CriterionVerification | null
  readonly humanConfirm?: boolean | null
}): CriterionChecker => {
  if (input.humanChoice === "human") return "human"
  if (input.humanChoice === "qa") return "qa"
  return (input.verification ?? "screen") === "human" ? "human" : "qa"
}

/** Текст критерия для сверки версий: без регистра, лишних пробелов и
 * завершающей точки. Перефразировка — уже другой критерий (выбор снимается
 * громко, а не переносится наугад). */
export const normalizeCriterionText = (text: string): string =>
  text.trim().replace(/\s+/g, " ").replace(/[.!;:]+$/u, "").toLowerCase()

/** Выбор человека прежней версии договорённости. */
export interface PriorHumanChoice {
  readonly statement: string
  readonly checker: CriterionChecker
}

/** Почему выбор не перенесён в новую версию: критерий переписан или вариант
 * стал невозможен (сменились способ или площадка). */
export type DroppedChoiceReason = "changed" | "blocked"

/**
 * ПЕРЕНОС ВЫБОРА «КТО ПРОВЕРЯЕТ» В НОВУЮ ВЕРСИЮ ДОГОВОРЁННОСТИ (план
 * `criterion-checker-choice.md`, С2). Выбор переносится к критерию с тем же
 * текстом (после {@link normalizeCriterionText}) и только если вариант
 * по-прежнему возможен ({@link allowedCheckers}). Всё, что не перенесено,
 * возвращается списком «снятых» — карточка показывает их строкой «ваш выбор
 * снят — выберите снова». Каждый прежний выбор достаётся не более чем одному
 * новому критерию.
 */
export const carryHumanChoices = <P extends PriorHumanChoice>(
  prior: readonly P[],
  next: readonly { readonly statement: string; readonly surface: CriterionSurface | null }[],
  qaMode: QaModeArg,
): {
  readonly carried: readonly (P | null)[]
  readonly dropped: readonly (P & { readonly reason: DroppedChoiceReason })[]
} => {
  const used = new Set<number>()
  const dropped: (P & { reason: DroppedChoiceReason })[] = []
  const carried = next.map((n) => {
    const key = normalizeCriterionText(n.statement)
    const at = prior.findIndex((p, i) => !used.has(i) && normalizeCriterionText(p.statement) === key)
    if (at < 0) return null
    used.add(at)
    const p = prior[at]!
    if (!checkerAllowed(p.checker, qaMode, n.surface)) {
      dropped.push({ ...p, reason: "blocked" })
      return null
    }
    return p
  })
  prior.forEach((p, i) => {
    if (!used.has(i)) dropped.push({ ...p, reason: "changed" })
  })
  return { carried, dropped }
}

// ---- монотонное правило ------------------------------------------------------

export interface ResolvedVerification {
  /** Пометка, которая пишется в критерий. */
  readonly verification: CriterionVerification
  readonly source: VerificationSource
  /** Способ по правилу проекта (после чтения способом приёмки); `null` —
   * правила для вида нет. */
  readonly ruleVerification: CriterionVerification | null
  /** Причина отступления — только у `pm_override`. */
  readonly overrideReason: string | null
  /** Итоговая площадка критерия (план `multi-ways.md` §3.2); `null` — не
   * указана (или рычаг площадок выключен): критерий идёт как веб. */
  readonly surface: CriterionSurface | null
  /** Только у `source: 'human'`: выбор «QA и я вместе» — критерий
   * проверяет QA, а человек отмечает на приёмке. */
  readonly humanConfirm?: boolean
}

/**
 * ПОМЕТКА КРИТЕРИЯ ПО ПРАВИЛУ ПРОЕКТА — монотонное правило (§3.10, §11 п. 2;
 * площадка — план `multi-ways.md` §3.2).
 *
 * Порядок:
 * М. Площадка «мобильное» или «другое» → «вы», `rule` — до всех шагов и
 *    жёстко: робот ни телефон, ни программу «другое» вручную не проверит, и
 *    это не отменяют ни правило вида, ни пометка Менеджера (ALL-31 часть 1).
 * Ч. Выбор человека у критерия (`humanChoice`, план
 *    `criterion-checker-choice.md`) — после жёстких ограничений
 *    ({@link allowedCheckers}) и раньше правила вида: он конкретнее (Р-2),
 *    источник `human`. Невозможный выбор (способ сменился) не действует —
 *    дальше идут нынешние шаги.
 * 0. Правило вида читается способом приёмки: при «смотреть нечего» правило
 *    «браузер» значит «вы» (`verificationFor`) — жёстко.
 * 1. Правило «вы» побеждает любую пометку и игнорирует причину: `human`, `rule`.
 * 2. Правило «браузер/автотест» — умолчание: нет пометки Менеджера → способ
 *    правила, `rule`; пометка совпала → `rule`; не совпала (в том числе
 *    «человек» при правиле «автотест») → пометка Менеджера, `pm_override`
 *    с причиной (нет причины — `null`, экран пишет «причина не указана»).
 * 3. Правила нет (`auto`, нет вида, `other`, правила не прочитаны) → пометка
 *    Менеджера (пусто — `screen`), `pm`.
 * С. У программы, которую запуск не поднимает (`notLaunched`), пометка
 *    «ручная проверка» (в том числе пустая) везде читается как «автотест»:
 *    адреса у такой программы нет — ни открыть, ни запросить.
 * С-сервер. На площадке «сервер» итог «автотест» читается как «ручная
 *    проверка» (`screen`, источник `rule`) — последним шагом, после всех
 *    остальных.
 *
 * ПЛОЩАДКА «СЕРВЕР» БОЛЬШЕ НЕ УВОДИТ КРИТЕРИЙ В АВТОТЕСТ (задача ALL-31,
 * часть 2). Прежнее правило В-2 («сервер экраном не показать — значит
 * автотест») снято: ручная проверка бэкенда теперь есть — QA пишет и выполняет
 * одноразовый скрипт запросов (HTTP/WebSocket) к серверу задачи и сверяет
 * ответы с ожидаемыми.
 *
 * Больше того: у серверного критерия «только автотест» теперь не получается и
 * из правила ВИДА требований. Правило «логика/API — автотестом» писалось для
 * формы, где человек выбирал между QA и автотестом, а ручной проверки бэкенда
 * не существовало; теперь автотест по критерию пишется в любом случае, и
 * «автотестом» у сервера значит «автотест плюс скрипт запросов QA». По прямому
 * требованию человека ни одна задача не проверяется одним автотестом. Ручную
 * проверку серверного критерия снимают только «вы» (выбор «Я сам» или правило
 * вида «проверяете вы»), способ приёмки без нашей проверки («смотреть нечего»,
 * «проверяю сам на своём стенде») и отсутствие адреса у программы.
 *
 * Пометка Менеджера «человек» при правиле «браузер/автотест» остаётся
 * «человеком»: правило не объявит проверку, которой не будет (принцип 1).
 * Площадка «веб» и пустая — правило без изменений.
 *
 * Пометка решает только РУЧНУЮ проверку. Автотесты AQA пишутся по всем
 * критериям без исключений (`criteriaForChecker`, ALL-31 часть 1), в том
 * числе по критериям с пометкой «вы».
 */
export const resolveCriterionVerification = (input: {
  readonly pmMark: CriterionVerification | null | undefined
  readonly area: CriterionArea | null | undefined
  readonly rules: AcceptanceRuleMap | null
  readonly qaMode: "ours" | "their_pr" | "staging" | "none" | "self_check" | null
  readonly overrideReason: string | null | undefined
  /** Площадка критерия; не передана или `null` — как до плана площадок. */
  readonly surface?: CriterionSurface | null | undefined
  /** Выбор человека «кто проверяет»; не передан или `null` — выбора нет. */
  readonly humanChoice?: CriterionChecker | null | undefined
  /** Программу этого критерия запуск проекта не поднимает (второй сайт
   * проекта, срез С5 плана `qa-programs-instructions`): адреса у неё нет, и
   * ручная проверка невозможна — пометка «ручная проверка» читается как
   * «автотест». Не передано — поднимается, как обычно. */
  readonly notLaunched?: boolean | undefined
}): ResolvedVerification => {
  const surface = input.surface ?? null
  const choice = input.humanChoice ?? null
  if (choice !== null && checkerAllowed(choice, input.qaMode, surface)) {
    const chosen = checkerVerification(choice, surface)
    return {
      verification: chosen.verification,
      source: "human",
      ruleVerification: null,
      overrideReason: null,
      surface,
      humanConfirm: chosen.humanConfirm,
    }
  }
  if (surface === "mobile" || surface === "other") {
    return { verification: "human", source: "rule", ruleVerification: "human", overrideReason: null, surface }
  }
  // Программа без адреса (`notLaunched`): «ручная проверка» читается как
  // «автотест» — ни браузером открыть, ни запросом позвать нечего.
  const noAddress = (mark: CriterionVerification): CriterionVerification =>
    input.notLaunched === true && mark === "screen" ? "test" : mark
  // ПЛОЩАДКА «СЕРВЕР» — РУЧНАЯ ПРОВЕРКА ЕСТЬ ВСЕГДА, КОГДА ЕЁ ЕСТЬ КОМУ И КУДА
  // СДЕЛАТЬ (шаг С-сервер, задача ALL-31 часть 2). Правило вида «автотестом»
  // (и такая же пометка Менеджера) серверный критерий в «только автотест»
  // больше не уводит: автотест по нему пишется в любом случае, а выбор «QA ИЛИ
  // автотест» остался от прежней формы, где ручной проверки бэкенда просто не
  // существовало. Снимают ручную проверку только три вещи: «вы» (выбор «Я сам»
  // или правило вида «проверяете вы»), способ приёмки, при котором нашей
  // проверки нет вовсе («смотреть нечего», «проверяю сам на своём стенде»), и
  // отсутствие адреса у программы (`notLaunched`) — звать некуда.
  const serverManual = (r: ResolvedVerification): ResolvedVerification =>
    surface === "server" && r.verification === "test" && input.notLaunched !== true && !noOurBrowser(input.qaMode)
      ? { verification: "screen", source: "rule", ruleVerification: "screen", overrideReason: null, surface }
      : r
  const area = input.area
  const method =
    input.rules === null || area === null || area === undefined || area === "other"
      ? undefined
      : input.rules[area]
  if (method === undefined || method === "auto") {
    return serverManual({
      verification: noAddress(input.pmMark ?? "screen"),
      source: "pm",
      ruleVerification: null,
      overrideReason: null,
      surface,
    })
  }
  const effectiveRule = noAddress(verificationFor(method, input.qaMode))
  if (effectiveRule === "human") {
    return { verification: "human", source: "rule", ruleVerification: "human", overrideReason: null, surface }
  }
  const pmMark = input.pmMark === null || input.pmMark === undefined ? null : noAddress(input.pmMark)
  if (pmMark === null || pmMark === effectiveRule) {
    return serverManual({
      verification: effectiveRule,
      source: "rule",
      ruleVerification: effectiveRule,
      overrideReason: null,
      surface,
    })
  }
  const reason = input.overrideReason?.trim() ?? ""
  return serverManual({
    verification: pmMark,
    source: "pm_override",
    ruleVerification: effectiveRule,
    overrideReason: reason === "" ? null : reason,
    surface,
  })
}

/**
 * СПОСОБ ЗАДАЧИ ИЗ ИТОГОВЫХ ПОМЕТОК (план `multi-ways.md` §3.3) — единственный
 * расчёт; результат хранится на контракте (`contracts.check_way`).
 *
 * `none` («смотреть нечего»: превью и охоты QA нет, одна AQA) — если ни одному
 * критерию задачи не нужен работающий продукт. Нужен он:
 * - критерию с площадкой «веб» или без площадки с пометкой «экран» или «вы» —
 *   веб-критерию «вы» тоже нужно превью, а критерий без площадки идёт как веб;
 * - критерию с площадкой «сервер» с пометкой «экран» — это ручная проверка QA
 *   скриптом запросов (задача ALL-31, часть 2), и ей нужен поднятый сервер
 *   задачи: либо стенд, либо наша локальная копия.
 * Иначе `project` — способ проекта. Пометка — итоговая, уже прочитанная
 * способом приёмки.
 *
 * Серверный критерий «вы» способ НЕ поднимает: как и раньше, такую проверку
 * человек делает на Гейте 4 своими средствами.
 *
 * «Только автотесты» (`testsOnly`) способ НЕ обнуляет (ревью безопасности
 * М-1): признак ставит модель, и снять им проверку экрана нельзя. Есть
 * экранный веб-критерий — способ `project`, а `testsOnly` остаётся только
 * для брифа AQA («новых тестов не писать»); на Гейте 1 человек видит строку,
 * что «только автотесты» проверку экрана не сняли.
 */
export const checkWayFor = (input: {
  readonly testsOnly: boolean
  readonly criteria: readonly {
    readonly surface: CriterionSurface | null
    readonly verification: CriterionVerification
  }[]
}): "none" | "project" => {
  const needsProduct = input.criteria.some((c) =>
    c.surface === "server"
      ? c.verification === "screen"
      : (c.surface === null || c.surface === "web") && (c.verification === "screen" || c.verification === "human"),
  )
  return needsProduct ? "project" : "none"
}

// ---- фильтр указаний -----------------------------------------------------------

/**
 * Почему указание не сохраняется:
 * - `note_has_address` — адрес сайта, домен, IP: адреса задаются в полях
 *   варианта Б, а не в указаниях;
 * - `note_has_secret` — похоже на пароль, ключ, номер карты: секреты хранятся
 *   в «Доступах»;
 * - `note_has_newline` — один пункт — одна строка.
 */
export const AcceptanceNoteRefusal = Schema.Literal("note_has_address", "note_has_secret", "note_has_newline")
export type AcceptanceNoteRefusal = typeof AcceptanceNoteRefusal.Type

/** Домены верхнего уровня, по которым слово с точкой считается адресом.
 * Список, а не «любые буквы»: иначе `README.md`, `app.py`, `deploy.sh` в
 * тексте считались бы адресами. */
const TLDS = [
  "com", "net", "org", "io", "ru", "рф", "su", "dev", "app", "ai", "co", "uk", "de", "fr",
  "es", "it", "nl", "pl", "us", "ca", "info", "biz", "tv", "xyz", "site", "online", "store",
  "shop", "tech", "cloud", "pro", "by", "kz", "ua", "uz", "eu", "cc", "gg", "ly", "fm", "me",
  "page", "link", "space", "website", "live", "world", "moscow", "москва", "бел", "онлайн", "сайт",
  // Внутренние имена сетей — тоже адреса: по ним браузер ушёл бы во внутреннюю сеть.
  "local", "internal", "lan",
]
const DOMAIN = new RegExp(
  `(?<![\\p{L}\\p{N}_.-])(?:[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]*[\\p{L}\\p{N}])?\\.)+(?:${TLDS.join("|")})(?![\\p{L}\\p{N}_-])`,
  "iu",
)
const ADDRESS_PATTERNS: readonly RegExp[] = [
  /https?:\/\//i,
  /(?<![\p{L}\p{N}])www\./iu,
  /(?<![\p{L}\p{N}_.-])localhost:\d+/iu,
  DOMAIN,
  /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/,
  /\[[0-9a-f.]*:[0-9a-f:.]*\]/i,
  /(?<![\w:])[0-9a-f]{0,4}::[0-9a-f]{0,4}(?::[0-9a-f]{1,4})*(?![\w:])/i,
  /(?<![\w:])(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}(?![\w:])/i,
]

const SECRET_PATTERNS: readonly RegExp[] = [
  /(?<![A-Za-z0-9])(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{4,}/,
  /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{16,}/,
  /(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{8,}/,
  /(?<![A-Za-z0-9])github_pat_\w{8,}/,
  /(?<![A-Za-z0-9])xox[abp]-[\w-]{4,}/,
  /(?<![A-Za-z0-9])AKIA[0-9A-Z]{12,}/,
  /(?<![A-Za-z0-9])AIza[\w-]{16,}/,
  /(?<![A-Za-z0-9])eyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]{4,}/,
  /[^\s:/@]+:[^\s:/@]+@/,
]

/**
 * ПАРОЛЬ ИЛИ КЛЮЧ В ТЕКСТЕ ПОСЛЕ СЛОВА-ПРИЗНАКА. Три формы:
 * - «пароль: …», «token=…», «пароль менеджера: …» — значение с цифрой или
 *   знаком всегда секрет; у пароля (не у «ключа»/«токена», где после двоеточия
 *   бывает обычная речь) секрет и значение из одних букв — если это не название
 *   типа или заглушка («поле token: string», «password: required»);
 * - «пароль qwerty123», «password is hunter2», «пароль — Qwerty!23» — без
 *   двоеточия секретом считается значение из букв И цифр не короче 4 знаков:
 *   «пароль не короче 8 символов» и «password field is required» остаются
 *   текстом.
 */
const SECRET_WORD = "(?:парол[ьяе]|password|passwd|pwd|token|токен|ключ|secret|секрет|api[_ -]?key)"
const PASSWORD_WORD = /^(?:парол[ьяе]|password|passwd|pwd)$/iu
const FILLER = "(?:\\s+[\\p{L}\\p{N}_-]+){0,2}?"
const KEYWORD_COLON = new RegExp(
  `(?<![\\p{L}\\p{N}_])(${SECRET_WORD})${FILLER}\\s*[:=]\\s*["'\u0060«]?([^\\s"'\u0060»]+)`,
  "giu",
)
const KEYWORD_SPACED = new RegExp(
  `(?<![\\p{L}\\p{N}_])${SECRET_WORD}${FILLER}\\s+(?:(?:is|это|—|–|-)\\s+)?(?=\\S*\\d)(?=\\S*\\p{L})([^\\s,;]{4,})`,
  "iu",
)
/** Названия типов и заглушки: после «password:» это описание поля, а не пароль. */
const PLACEHOLDERS = new Set([
  "string", "text", "number", "int", "integer", "boolean", "bool", "uuid", "email", "url", "date",
  "datetime", "null", "undefined", "optional", "required", "hidden", "masked", "empty", "none",
  "строка", "текст", "число", "обязательно", "обязательное", "обязательный", "скрыт", "скрыто",
  "пусто", "нет",
])
const hasKeywordValue = (text: string): boolean => {
  if (KEYWORD_SPACED.test(text)) return true
  for (const m of text.matchAll(KEYWORD_COLON)) {
    const word = (m[1] ?? "").trim()
    const value = (m[2] ?? "").replace(/[.,;!?)]+$/u, "")
    if (value === "") continue
    if (/\d/.test(value) || /[^\p{L}]/u.test(value)) return true
    if (PASSWORD_WORD.test(word) && value.length >= 3 && !PLACEHOLDERS.has(value.toLowerCase())) return true
  }
  return false
}

/** Публичные тестовые номера карт (Stripe, ЮKassa, Visa/Mastercard
 * документация): проходят Лун, но секретом не являются. */
const PUBLIC_TEST_CARDS = new Set([
  "4242424242424242", "4000056655665556", "5555555555554444", "2223003122003222",
  "5200828282828210", "5105105105105100", "378282246310005", "371449635398431",
  "6011111111111117", "6011000990139424", "3056930009020004", "36227206271667",
  "3566002020360505", "6200000000000005", "4111111111111111", "4012888888881881",
  "5555555555554477", "4000000000000002", "4000000000009995",
])

const luhn = (digits: string): boolean => {
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = digits.charCodeAt(i) - 48
    if (double) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    double = !double
  }
  return sum % 10 === 0
}

const hasCardNumber = (text: string): boolean => {
  for (const m of text.matchAll(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g)) {
    const digits = m[0].replace(/[ -]/g, "")
    if (digits.length < 13 || digits.length > 19) continue
    if (PUBLIC_TEST_CARDS.has(digits)) continue
    if (luhn(digits)) return true
  }
  return false
}

const hasLongToken = (text: string): boolean => {
  for (const m of text.matchAll(/[A-Za-z0-9_-]{24,}/g)) {
    const t = m[0]
    if (/\d/.test(t) && /[a-z]/.test(t) && /[A-Z]/.test(t)) return true
  }
  return false
}

/** Похоже ли на секрет: номер карты (Лун, кроме публичных тестовых), известные
 * префиксы ключей, `user:pass@`, «пароль: …» со значением, длинный токен. */
export const noteHasSecret = (text: string): boolean =>
  hasCardNumber(text) ||
  SECRET_PATTERNS.some((re) => re.test(text)) ||
  hasKeywordValue(text) ||
  hasLongToken(text)

/**
 * ФИЛЬТР ОСОБОГО УКАЗАНИЯ (§3.11, §11 п. 5). `null` — пункт принимается;
 * иначе — код отказа. Один для A6, черновика роли и чтения снимка. Тексты PR и
 * причина отступления Менеджера фильтруются ТОЛЬКО по секретам
 * ({@link noteHasSecret}): `README.md` в критерии — не адрес.
 *
 * Ловит узнаваемые виды, а не все: необычный секрет фильтр может не узнать —
 * поэтому панель предупреждает «не пишите сюда пароли».
 */
export const checkAcceptanceNote = (text: string): AcceptanceNoteRefusal | null => {
  if (/[\r\n\u2028\u2029]/.test(text)) return "note_has_newline"
  if (noteHasSecret(text)) return "note_has_secret"
  if (ADDRESS_PATTERNS.some((re) => re.test(text))) return "note_has_address"
  return null
}

/** Указание про вход под учёткой («входить под менеджером», «логин …»):
 * роли его получат, но QA войти не сможет — вход тестовой учёткой вынесен в
 * следующий выпуск (§7.2). Экран предупреждает, сохранять не мешает. Разбор
 * слов — не подпись: список живёт здесь, рядом с фильтром. */
const LOGIN_WORDS = /(войти|входи|логин|учётк|учетк|авторизу|\blog ?in\b|\bsign ?in\b)/iu
export const noteMentionsLogin = (text: string): boolean => LOGIN_WORDS.test(text)

/** Причина отступления, скрытая фильтром секретов. */
export const OVERRIDE_REASON_HIDDEN = "причина скрыта — похожа на секрет · reason hidden — looks like a secret"

/**
 * Причина отступления Менеджера от правила проекта — в том виде, в каком она
 * пишется: обрезана до 300 знаков, секрет заменён пометкой. Не строка — `null`.
 */
export const normalizeOverrideReason = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null
  const text = raw.replace(/\s+/g, " ").trim().slice(0, ACCEPTANCE_NOTE_MAX_CHARS)
  if (text === "") return null
  return noteHasSecret(text) ? OVERRIDE_REASON_HIDDEN : text
}

// ---- ручки ---------------------------------------------------------------------

/** Правила и указания в теле запроса — A6 или подтверждение варианта с
 * правилами в том же запросе. Потолки и фильтр проверяет сервер (422). */
export const AcceptanceRulesInput = Schema.Struct({
  rules: AcceptanceRuleMap,
  notes: Schema.Array(Schema.String),
  /** «Подтвердить позже» неподтверждённые указания роли: черновик остаётся.
   * Нет — черновик очищается подтверждением. */
  keepDraft: Schema.optional(Schema.Boolean),
})
export type AcceptanceRulesInput = typeof AcceptanceRulesInput.Type

/** Тело «Подтвердить правила» (A6): правила и указания плюс вариант, выбранный
 * на экране, — сервер проверяет правила против него (как экран); нет —
 * против сохранённого варианта проекта. */
export const AcceptanceRulesRequest = Schema.Struct({
  ...AcceptanceRulesInput.fields,
  variant: Schema.optional(Schema.Literal("ours", "their_pr", "staging", "none", "self_check")),
  /** Писать, только если правила ещё не подтверждены (`.omc/plans/onboarding-min.md`
   * С3, О-5). Так шлёт умолчание минимальной карточки: оно не затирает правила,
   * которые человек тем временем подтвердил на другой вкладке. Правила уже
   * подтверждены — ответ нынешними правилами без записи. Нет — пишет как
   * всегда (явная правка правил). */
  onlyIfUnconfirmed: Schema.optional(Schema.Boolean),
})
export type AcceptanceRulesRequest = typeof AcceptanceRulesRequest.Type

/** Отказ в правилах и указаниях (422). */
export type AcceptanceRulesRefusal =
  | { readonly code: "acceptance_notes_too_many" }
  | { readonly code: "acceptance_note_too_long"; readonly index: number }
  | { readonly code: "acceptance_note_refused"; readonly index: number; readonly reason: AcceptanceNoteRefusal }
  | { readonly code: "acceptance_method_not_allowed"; readonly area: RuleArea; readonly method: AcceptanceMethod }

/** Указания в том виде, в каком они сохраняются: пробелы по краям сняты,
 * пустые пункты выброшены. */
export const cleanNotes = (notes: readonly string[]): string[] =>
  notes.map((n) => n.trim()).filter((n) => n !== "")

/** Проверка правил и указаний перед сохранением — одно правило на сервер и
 * экран. `null` — можно сохранять. */
export const acceptanceRulesRefusal = (
  input: { readonly rules: AcceptanceRuleMap; readonly notes: readonly string[] },
  qaMode: "ours" | "their_pr" | "staging" | "none" | "self_check" | null,
): AcceptanceRulesRefusal | null => {
  const notes = cleanNotes(input.notes)
  if (notes.length > ACCEPTANCE_NOTES_MAX) return { code: "acceptance_notes_too_many" }
  for (const [index, note] of notes.entries()) {
    if ([...note].length > ACCEPTANCE_NOTE_MAX_CHARS) return { code: "acceptance_note_too_long", index }
    const reason = checkAcceptanceNote(note)
    if (reason !== null) return { code: "acceptance_note_refused", index, reason }
  }
  const bad = unsavableRule(qaMode, input.rules)
  return bad === null ? null : { code: "acceptance_method_not_allowed", ...bad }
}

/** Пункт подтверждённых указаний, отброшенный при чтении: он записан в обход
 * фильтра (или фильтр стал строже) и ролям не уходит. */
export const DroppedAcceptanceNote = Schema.Struct({
  /** Номер пункта в снимке, с нуля. */
  index: Schema.Number,
  /** Отказ фильтра, либо потолок: пункт длиннее 300 знаков
   * (`note_too_long`) или сверх восьми (`note_over_limit`). */
  reason: Schema.Literal(...AcceptanceNoteRefusal.literals, "note_too_long", "note_over_limit"),
})
export type DroppedAcceptanceNote = typeof DroppedAcceptanceNote.Type

/** Ответ `GET/POST /api/projects/:id/acceptance/rules` — панель «Приёмка». */
export const AcceptanceRulesView = Schema.Struct({
  /** Подтверждённые правила и указания; `null` — ещё не подтверждали. */
  confirmed: Schema.NullOr(AcceptanceRules),
  /** Пункты снимка, которые больше не принимаются (видны на панели). */
  dropped: Schema.Array(DroppedAcceptanceNote),
  /** Черновик указаний от роли «Онбординг» — не действует, пока его не
   * подтвердят. */
  draft: Schema.Array(Schema.String),
  /** Снимок не прочитался (испорчен) — роли работают без правил. */
  unreadable: Schema.Boolean,
})
export type AcceptanceRulesView = typeof AcceptanceRulesView.Type

/** Черновик указаний, который пишет роль «Онбординг» (фрагмент
 * `acceptance_draft`). Действует только после подтверждения человеком. */
export const AcceptanceDraftPayload = Schema.Struct({
  notes: Schema.Array(Schema.String.pipe(Schema.maxLength(ACCEPTANCE_NOTE_MAX_CHARS))).pipe(
    Schema.minItems(1),
    Schema.maxItems(ACCEPTANCE_NOTES_MAX),
  ),
})
export type AcceptanceDraftPayload = typeof AcceptanceDraftPayload.Type

// ---- размер экрана в ui_check (§3.12) -------------------------------------------

/** Размер экрана, в котором QA/AQA открывает страницу. */
export const UiViewport = Schema.Literal("desktop", "tablet", "mobile")
export type UiViewport = typeof UiViewport.Type
export const UI_VIEWPORTS: readonly UiViewport[] = UiViewport.literals

/** Размеры: компьютер 1280×720 (как было), планшет 768×1024, телефон 375×812
 * с касанием. */
export const UI_VIEWPORT_SIZES: Readonly<
  Record<UiViewport, { readonly width: number; readonly height: number; readonly mobile: boolean }>
> = {
  desktop: { width: 1280, height: 720, mobile: false },
  tablet: { width: 768, height: 1024, mobile: false },
  mobile: { width: 375, height: 812, mobile: true },
}
