/**
 * «ЧТО СЛУЧИЛОСЬ» У УПАВШЕГО ШАГА (план `.omc/plans/step-failure-triage.md`,
 * срез 0 — карточки без модели).
 *
 * Для читателя-аналитика. Когда шаг Менеджера или Разработчика падает, под
 * строкой сбоя в ленте появляется карточка: что произошло, чья это проблема и
 * что делать — кнопками, а не советом куда-то сходить. В срезе 0 причину
 * называет сама система по ошибке (без модели): ключ Claude не принят, лимит
 * подписки до такого-то времени, стенд перезапускался, модель оборвалась…
 * Сбой без известной причины честно получает «причину определить не удалось».
 *
 * Здесь — общий для сервера и экрана словарь карточки и ЗАКРЫТАЯ таблица
 * кнопок `triageButtons`: кнопки выбирает сервер по вердикту и кладёт в
 * карточку, экран только рисует их (принцип плана «кнопки задаёт сервер»).
 */
import { Schema } from "effect"

/** Чья это проблема. Классы `stand_admin` и `repo_owner` ставит только
 * классификатор сервера — кто платил за вход, знает только он. */
export const TRIAGE_OWNERS = [
  /** «в работе задачи» — код, тесты. */
  "task",
  /** «разовый сбой среды» — обрыв связи, перезапуск стенда, нехватка памяти. */
  "environment",
  /** «ждёт администратора стенда» — общий ключ стенда протух, общая подписка не принята. */
  "stand_admin",
  /** «ошибка самой системы self-dev-ai». */
  "system",
  /** «ваш ключ или ваш сервис» — ключ Claude проекта, личный ключ. */
  "external",
  /** «нужно действие владельца репозитория на GitHub» (срез 4). */
  "repo_owner",
  /** «нужно ваше решение». */
  "human",
  /** «причину определить не удалось». */
  "unknown",
] as const
export type TriageOwner = (typeof TRIAGE_OWNERS)[number]

/** Поможет ли повтор: с подсказкой, как есть, после времени `resetsAt`, нет. */
export const TRIAGE_RETRIES = ["with_hint", "as_is", "after", "no"] as const
export type TriageRetry = (typeof TRIAGE_RETRIES)[number]

/** Куда в приложении идти чинить: ключ Claude проекта или личный ключ; или
 * вернуть задачу Менеджеру (разбор моделью, срез 1: «задача противоречива»);
 * доступ проекта к GitHub (публикация, срез 4). */
export const TRIAGE_ACTIONS = ["none", "project_claude_key", "personal_key", "return_to_pm", "project_github_key"] as const
export type TriageAction = (typeof TRIAGE_ACTIONS)[number]

/** Какие шаги обслуживает карточка: срез 0 — Разработчик (кодер и ревьюер) и
 * Менеджер; срез 3 — проверки: охота QA, автотесты AQA и подъём превью перед
 * ними. У проверок своя карточка с кнопками уже есть — карточка «Что
 * случилось» дописывает в неё только строку «чья проблема». Срез 4 —
 * публикация работы на GitHub: pull request не открылся. */
export const TRIAGE_STEP_KINDS = ["coder", "reviewer", "pm", "qa", "aqa", "preview_lift", "publish", "generic"] as const
export type TriageStepKind = (typeof TRIAGE_STEP_KINDS)[number]

/** Шаг проверки (срез 3): у его сбоя кнопки прежние — «Повторить проверку»,
 * «Запустить QA», «Запустить AQA»; своих кнопок карточка не кладёт, и разбора
 * моделью у проверок нет (проверяющим не подсказывают, что искать). */
export const isCheckTriageStep = (step: TriageStepKind): boolean =>
  step === "qa" || step === "aqa" || step === "preview_lift"

/** Принимает ли повтор шага указание (текст человека или подсказку разбора):
 * шаг Разработчика — с самого начала, Менеджер — со среза 3. */
const takesInstruction = (step: TriageStepKind): boolean =>
  step === "coder" || step === "reviewer" || step === "pm"

/** Кнопки карточки — закрытый перечень, у каждой свой обработчик на экране:
 * - `retry_as_is` — «Повторить как есть» (та же кнопка, что «Повторить» в
 *   шапке: при упавшем Разработчике сервер повторяет только его шаг);
 * - `retry_with_text` — «Повторить с указанием»: чат переходит в режим
 *   «указание к повтору», текст пишет человек;
 * - `retry_with_hint` — «Повторить с подсказкой»: готовая подсказка системы
 *   переносится в поле чата, человек её правит и отправляет — дальше это его
 *   указание (одно нажатие «Починить по подсказке» — срез 1);
 * - `retry_after` — «Повторить после ЧЧ:ММ», неактивна до этого времени;
 * - `open_project_key` / `open_personal_key` — туда, где чинится ключ;
 * - `return_to_pm` — «Вернуть Менеджеру»;
 * - `close_no_accept` — «Закрыть без принятия» (способ «Проверяю сам», Р-10);
 * - `triage_fix` — «Починить по подсказке» (срез 1): одно нажатие, шаг
 *   Разработчика повторяется с подсказкой разбора. Текст подсказки держит
 *   сервер, экран шлёт только номер разбора;
 * - `triage_retry` — «Разобраться ещё раз» (срез 1): разбор моделью упал или
 *   был прерван — один повтор разбора;
 * - `retry_publish` — «Повторить публикацию» (срез 4): ветка задачи
 *   публикуется заново, без хода модели; у «нужно действие владельца
 *   репозитория» та же кнопка зовётся «Проверить снова»;
 * - `open_github_access` — к доступу проекта к GitHub (срез 4);
 * - `developer_investigate` — «Поручить Разработчику разобраться» (общая
 *   карточка, план `failure-card-simple`): шаг Разработчика повторяется с
 *   текстом ошибки и правилом «чини проект, не проси человека чинить сервис»;
 * - `restart_task` — «Начать задачу заново» (общая карточка): упал шаг, который
 *   повторить отдельно нельзя, — честная подпись вместо «Повторить шаг»;
 * - `lift_call_budget` — «Снять лимит на этот прогон» (задача ALL-58): шаг
 *   повторяется в ЭТОМ прогоне без потолка одного вызова модели. Доля задачи и
 *   потолок новых прогонов при этом не меняются, поэтому кнопка доступна
 *   любому человеку, а не только администратору стенда: решение касается только
 *   его собственного прогона. */
export const TRIAGE_BUTTONS = [
  "retry_as_is",
  "retry_with_text",
  "retry_with_hint",
  "retry_after",
  "open_project_key",
  "open_personal_key",
  "return_to_pm",
  "close_no_accept",
  "triage_fix",
  "triage_retry",
  "retry_publish",
  "open_github_access",
  "developer_investigate",
  "restart_task",
  "lift_call_budget",
] as const
export type TriageButton = (typeof TRIAGE_BUTTONS)[number]

/** Откуда вердикт: классификатор по самой ошибке, «без модели» (неизвестный
 * сбой в срезе 0) или модель разбора (срез 1). */
export const TRIAGE_SOURCES = ["classifier", "no_model", "model", "generic"] as const
export type TriageSource = (typeof TRIAGE_SOURCES)[number]

/** Где разбор моделью сейчас (срез 1): идёт («Разбираюсь, что случилось — до
 * двух минут»), закончен вердиктом или упал («Разобраться не получилось»). У
 * карточек без модели — всегда `done`. */
export const TRIAGE_STATUSES = ["running", "done", "failed"] as const
export type TriageStatus = (typeof TRIAGE_STATUSES)[number]

/** Почему разбор обошёлся без модели, хотя мог бы её позвать (срез 1):
 * не хватило доли задачи, месячной квоты или разбор недоступен на этом стенде.
 * Причина — для честной строки «на разбор не хватило доли задачи». */
export const TRIAGE_NO_MODEL_REASONS = ["budget", "quota", "unavailable"] as const
export type TriageNoModelReason = (typeof TRIAGE_NO_MODEL_REASONS)[number]

/** Уверенность модели в своём вердикте. Сервер понижает `high` до `low`, если у
 * разбора не было содержательных улик (§6.6). */
export const TRIAGE_CONFIDENCES = ["high", "low"] as const
export type TriageConfidence = (typeof TRIAGE_CONFIDENCES)[number]

/**
 * Карточка в ленте: `StageNotePayload.triage`. Едет целиком — экран рисует её
 * без второго запроса; та же форма отдаётся в `RunDetailResponse.triage` для
 * панели «Следующий шаг».
 */
export const TriageCardRef = Schema.Struct({
  /** Строка `failure_triages`. */
  triageId: Schema.String,
  /** Имя известной причины (`claudeKeyRejected`, `stopTruncated`,
   * `serverRestarted`…); `null` — причину определить не удалось. */
  code: Schema.NullOr(Schema.String),
  owner: Schema.Literal(...TRIAGE_OWNERS),
  retry: Schema.Literal(...TRIAGE_RETRIES),
  action: Schema.Literal(...TRIAGE_ACTIONS),
  stepKind: Schema.Literal(...TRIAGE_STEP_KINDS),
  source: Schema.Literal(...TRIAGE_SOURCES),
  /** Тот же известный сбой уже был в этом круге — «похоже, это не разовый сбой». */
  repeated: Schema.Boolean,
  /** Когда обновится лимит (ISO), для «Повторить после ЧЧ:ММ». */
  resetsAt: Schema.NullOr(Schema.String),
  buttons: Schema.Array(Schema.Literal(...TRIAGE_BUTTONS)),
  // ── Разбор моделью (срез 1). Поля необязательные: карточки среза 0 уже лежат
  // в лентах и обязаны читаться как раньше. ──
  /** Нет — `done` (карточка без модели). */
  status: Schema.optional(Schema.Literal(...TRIAGE_STATUSES)),
  /** «Что произошло» словами модели — на языке задачи, после чистки секретов. */
  summary: Schema.optional(Schema.NullOr(Schema.String)),
  /** Подсказка к повтору шага. Её же сервер подставит по «Починить по
   * подсказке»; экран показывает её и переносит в поле чата по «Изменить
   * подсказку». */
  hint: Schema.optional(Schema.NullOr(Schema.String)),
  confidence: Schema.optional(Schema.Literal(...TRIAGE_CONFIDENCES)),
  /** Короткие цитаты из улик (до трёх, после чистки секретов) — под
   * «Подробнее» (Р-7). */
  evidence: Schema.optional(Schema.Array(Schema.String)),
  noModelReason: Schema.optional(Schema.Literal(...TRIAGE_NO_MODEL_REASONS)),
  /** Р-4 (срез 2): этот случай виден администратору стенда в его обзоре —
   * карточка вправе сказать «администратор видит этот случай». */
  adminSees: Schema.optional(Schema.Boolean),
  /** Срез 2: в этом круге система уже сама повторила шаг с подсказкой —
   * второй самостоятельной починки не будет (РС2). */
  autofixDone: Schema.optional(Schema.Boolean),
})
export type TriageCardRef = typeof TriageCardRef.Type

export const isTriageCardRef: (value: unknown) => value is TriageCardRef = Schema.is(TriageCardRef)

/**
 * ВИДИТ ЛИ СЛУЧАЙ АДМИНИСТРАТОР (Р-4 «Разбора сбоя» + план `failure-card-simple`).
 * Сбой системы или стенда — да; и всякий раз, когда в проекте явной причины не
 * нашли: причина не определена или модель не уверена. Тогда карточка говорит
 * «сигнал у нас», и это правда: случай лежит в обзоре администратора.
 */
export const triageAdminSees = (input: {
  readonly owner: TriageOwner
  readonly confidence?: TriageConfidence | undefined
}): boolean =>
  input.owner === "system" ||
  input.owner === "stand_admin" ||
  input.owner === "unknown" ||
  input.confidence === "low"

/** Классы, которые может выбрать МОДЕЛЬ разбора. «Ждёт администратора стенда» и
 * «владелец репозитория» модель не выбирает: чей это ключ, она не знает — эти
 * классы ставит только классификатор сервера (§6.6). */
export const MODEL_TRIAGE_OWNERS = ["task", "environment", "system", "external", "human", "unknown"] as const
/** Куда модель советует идти: никуда, к ключу Claude, подождать, вернуть
 * Менеджеру. Чей ключ — решает сервер по тому, чей вход шёл. */
export const MODEL_TRIAGE_ACTIONS = ["none", "claude_key", "wait", "return_to_pm"] as const

/** Пределы длины полей ответа модели (§6.6). Длиннее — обрезается сервером,
 * а не отвергается: смысл ответа важнее его аккуратности. */
export const TRIAGE_SUMMARY_MAX = 400
export const TRIAGE_HINT_MAX = 600
export const TRIAGE_EVIDENCE_MAX = 3
export const TRIAGE_EVIDENCE_ITEM_MAX = 200

/**
 * ОТВЕТ РОЛИ «РАЗБОР СБОЯ» — один JSON-блок `{"triage": {…}}` (план §6.6).
 * Схема строгая к перечням и мягкая к длинам: длину сервер обрезает сам.
 */
export const TriageVerdict = Schema.Struct({
  owner: Schema.Literal(...MODEL_TRIAGE_OWNERS),
  retry: Schema.Literal("with_hint", "as_is", "no"),
  confidence: Schema.Literal(...TRIAGE_CONFIDENCES),
  summary: Schema.String,
  hint: Schema.optional(Schema.NullOr(Schema.String)),
  action: Schema.optional(Schema.Literal(...MODEL_TRIAGE_ACTIONS)),
  evidence: Schema.optional(Schema.Array(Schema.String)),
})
export type TriageVerdict = typeof TriageVerdict.Type

export const TriageVerdictEnvelope = Schema.Struct({ triage: TriageVerdict })
export const decodeTriageVerdictEnvelope = Schema.decodeUnknownOption(TriageVerdictEnvelope)

/**
 * ТАБЛИЦА КНОПОК (план §1 п. 4, §6.6). Закрытая: всё, что не названо, кнопок
 * не получает.
 *
 * Правила, которые она держит:
 * - способ «Проверяю сам» (Р-10): кнопки прежние — «Закрыть без принятия»;
 *   повтора шага в этом способе экран сознательно не даёт;
 * - «Повторить с указанием» и «с подсказкой» — у шага Разработчика (кодер и
 *   ревьюер) и, со среза 3, у Менеджера: его повтор кладёт указание в задание
 *   нового хода;
 * - у шагов проверки (срез 3) кнопок нет: у их карточки свои, прежние;
 * - у ошибки самой системы нет «Закрыть без принятия»: бросить задачу из-за
 *   нашей ошибки система не предлагает;
 * - внешних ссылок нет ни у одной кнопки — только переходы внутри приложения.
 */
/**
 * ОБЩАЯ КАРТОЧКА «ЧТО-ТО ПОШЛО НЕ ТАК» (план `failure-card-simple`, срез 1).
 *
 * Для читателя-аналитика. Сбой, у которого нет своей карточки, получает три
 * кнопки. Какие именно — решает сервер в момент записи, по тому, что упало:
 * - «Повторить шаг» — только если упал Разработчик или Менеджер: только их
 *   шаг система умеет повторить отдельно. Иначе честное «Начать задачу
 *   заново» — новый ход Менеджера;
 * - «Поручить Разработчику разобраться» — только если Разработчику есть с чем
 *   работать: договорённость круга одобрена, код круга не влит, упал шаг до
 *   вливания (см. `GENERIC_DEVELOPER_STAGES`), способ не «Проверяю сам»;
 * - «Вернуть Менеджеру» — всегда, кроме «Проверяю сам», где выход прежний.
 */
export const genericButtons = (input: {
  /** Вид упавшей стадии (`stages.kind`) или `null` — стадии нет. */
  readonly stageKind: string | null
  readonly canDeveloper: boolean
  readonly checkMode: string | null
}): readonly TriageButton[] => {
  if (input.checkMode === "self_check") return ["close_no_accept", "return_to_pm"]
  const stepRetry = input.stageKind === "coder" || input.stageKind === "reviewer" || input.stageKind === "pm"
  return [
    stepRetry ? "retry_as_is" : "restart_task",
    ...(input.canDeveloper ? (["developer_investigate"] as const) : []),
    "return_to_pm",
  ]
}

/** Стадии, после сбоя которых «Поручить Разработчику разобраться» уместно: всё
 * до вливания. Спор и вливание сюда не входят — у них свои карточки, а лишний
 * круг публикации после Гейта 2 не нужен (ревью Архитектора, Б5). */
export const GENERIC_DEVELOPER_STAGES = ["coder", "reviewer", "preview-lift", "qa", "aqa"] as const

/** Имя фразы остановки «не уложился в потолок одного вызова модели»
 * (`stopNoticeFor` в `_orchestrator/stop-notice.ts`). Названо здесь, потому что
 * по нему решают и кнопки карточки, и её подпись «чья проблема» на экране. */
export const CALL_BUDGET_NOTE_KEY = "stopBudget"

export const triageButtons = (input: {
  readonly owner: TriageOwner
  readonly retry: TriageRetry
  readonly action: TriageAction
  readonly stepKind: TriageStepKind
  readonly checkMode: string | null
  readonly repeated: boolean
  /** У разбора есть своя подсказка к повтору (разбор моделью, срез 1): тогда
   * главная кнопка — «Починить по подсказке» одним нажатием. */
  readonly hasHint?: boolean
  /** Имя известной причины — нужно ОДНОЙ причине: «исчерпан лимит одного
   * вызова модели» ({@link CALL_BUDGET_NOTE_KEY}) добавляет свою кнопку.
   * Остальные причины кнопок по имени не получают. */
  readonly code?: string | null
}): readonly TriageButton[] => {
  // «СНЯТЬ ЛИМИТ НА ЭТОТ ПРОГОН» (задача ALL-58) — исключение из правила «у
  // шагов проверки своих кнопок нет», и ровно у них одних. Потолок ОДНОГО
  // вызова модели несут только автотесты (целиком) и охота (половина): они и
  // упираются в него, а своих кнопок у их карточки нет, так что без этого
  // исключения кнопка не доехала бы до того, кому она нужна. У остальных шагов
  // своего потолка одного вызова нет вовсе — их остановку ограничила доля
  // задачи, и снимать тут нечего. Способ «Проверяю сам» — исключение из
  // исключения: там повтор шага не предлагается вовсе (Р-10).
  if (liftsCallBudget(input)) return ["lift_call_budget"]
  if (isCheckTriageStep(input.stepKind)) return []
  if (input.stepKind === "publish") return publishButtons(input.action)
  // Общая карточка кладёт кнопки своей таблицей (`genericButtons`) при записи.
  if (input.stepKind === "generic") return []
  if (input.checkMode === "self_check") return ["close_no_accept"]
  const base = baseButtons(input)
  // «Вернуть Менеджеру» по совету разбора — запасной кнопкой, если её ещё нет.
  return input.action === "return_to_pm" && !base.includes("return_to_pm") ? [...base, "return_to_pm"] : base
}

/** Шаги, у которых есть СВОЙ потолок одного вызова модели: автотесты получают
 * его целиком, охота QA — половину (`subagents/role-registry.ts`). */
export const CALL_BUDGET_STEP_KINDS = ["aqa", "qa"] as const

/** Получает ли карточка кнопку «Снять лимит на этот прогон». */
export const liftsCallBudget = (input: {
  readonly stepKind: TriageStepKind
  readonly checkMode: string | null
  readonly code?: string | null
}): boolean =>
  input.code === CALL_BUDGET_NOTE_KEY &&
  input.checkMode !== "self_check" &&
  (CALL_BUDGET_STEP_KINDS as readonly string[]).includes(input.stepKind)

/**
 * КНОПКИ КАРТОЧКИ, КАКИМИ ИХ ВИДИТ ЧЕЛОВЕК СЕЙЧАС (задача ALL-58).
 *
 * Для читателя-аналитика. Набор кнопок выбирает сервер в тот момент, когда
 * пишет карточку, и кладёт его в саму карточку. Для «Снять лимит на этот
 * прогон» этого мало: остановки, случившиеся ДО появления кнопки, уже лежат в
 * лентах со старым набором, переписать их нечем — и человек, открыв такую
 * карточку, увидел бы правдивую подпись «ограничение системы» и ни одной
 * кнопки, которая это ограничение снимает. Поэтому эту ОДНУ кнопку доставляет
 * чтение: и экран, который рисует карточку, и ручка снятия, которая решает,
 * принимать ли нажатие, спрашивают здесь и получают один ответ. Остальные
 * кнопки — ровно как записаны.
 */
export const triageVisibleButtons = (
  card: {
    readonly buttons: readonly TriageButton[]
    readonly stepKind: TriageStepKind
    readonly code?: string | null
  },
  checkMode: string | null,
): readonly TriageButton[] =>
  liftsCallBudget({ stepKind: card.stepKind, checkMode, code: card.code ?? null }) &&
  !card.buttons.includes("lift_call_budget")
    ? ["lift_call_budget", ...card.buttons]
    : card.buttons

/** Публикация (срез 4): сначала туда, где чинится ключ (если чинит человек),
 * потом «Повторить публикацию». Шаг роли не повторяется — повторяется только
 * отправка ветки и открытие pull request. Внешних ссылок нет: запасная ссылка
 * «открыть PR вручную» (Р-9) живёт в самой заметке, под «Подробнее». */
const publishButtons = (action: TriageAction): readonly TriageButton[] => [
  ...(action === "project_github_key"
    ? (["open_github_access"] as const)
    : action === "personal_key"
      ? (["open_personal_key"] as const)
      : []),
  "retry_publish",
]

const baseButtons = (input: Parameters<typeof triageButtons>[0]): readonly TriageButton[] => {
  const withText = takesInstruction(input.stepKind)
  const retry: readonly TriageButton[] =
    input.retry === "no" ? [] : input.retry === "after" ? ["retry_after"] : ["retry_as_is"]
  const textual: readonly TriageButton[] = withText ? ["retry_with_text"] : []
  const goFix: readonly TriageButton[] =
    input.action === "project_claude_key"
      ? ["open_project_key"]
      : input.action === "personal_key"
        ? ["open_personal_key"]
        : []
  switch (input.owner) {
    case "task":
      if (input.retry === "with_hint" && withText)
        return input.hasHint === true
          ? ["triage_fix", "retry_with_hint", "retry_as_is"]
          : ["retry_with_hint", "retry_as_is"]
      return [...retry, ...textual]
    case "environment":
      return input.repeated ? [...textual, ...retry] : retry
    case "external":
      return [...goFix, ...retry]
    case "stand_admin":
    case "repo_owner":
      return retry
    case "system":
      return [...retry, "return_to_pm"]
    case "human":
      return ["return_to_pm"]
    case "unknown":
      return [...retry, ...textual]
  }
}

/**
 * КНОПКИ «РАЗОБРАТЬСЯ НЕ ПОЛУЧИЛОСЬ» (срез 1, РС9): разбор моделью упал,
 * ответил невнятно или был прерван. Повтор шага — как у неизвестного сбоя;
 * «Разобраться ещё раз» — один раз на сбой.
 */
export const failedTriageButtons = (input: {
  readonly stepKind: TriageStepKind
  readonly checkMode: string | null
  readonly canRetryTriage: boolean
}): readonly TriageButton[] => {
  if (isCheckTriageStep(input.stepKind)) return []
  if (input.stepKind === "publish") return ["retry_publish"]
  if (input.stepKind === "generic") return []
  if (input.checkMode === "self_check") return ["close_no_accept"]
  const withText = takesInstruction(input.stepKind)
  return [
    "retry_as_is",
    ...(withText ? (["retry_with_text"] as const) : []),
    ...(input.canRetryTriage ? (["triage_retry"] as const) : []),
  ]
}
