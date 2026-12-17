/**
 * «ЧТО ЗАДАЧЕ НУЖНО ОТ ЧЕЛОВЕКА» — один ответ для программы `osina`
 * (ALL-73, срез С3; справочник `docs/osina-cli-commands.md` §6).
 *
 * Для читателя-аналитика. Агент человека после каждого шага спрашивает: «задача
 * работает сама или ей что-то нужно?». Ответ — одна запись: вопрос Менеджера,
 * гейт 1–4, вопросы о проверке, сбой, пауза по потолку расходов, другое
 * решение человека (команда на сервере, спор веток, «Проект работает»…),
 * ответ роли ждёт вашей реплики, нужен браузер, задача закрыта — или «идёт
 * работа». К ответу приложено, какой уровень ключа нужен, чтобы ответить
 * (из таблицы действий), какой уровень у текущего ключа, может ли агент
 * ответить сам, и готовая команда «что дальше».
 *
 * Если система ждёт человека, а эта версия не распознала чего именно, ответ —
 * `needs-human-unknown` со ссылкой в веб: агент зовёт человека, а не гадает.
 *
 * Для инженера. Чистая функция над фактами, которые собирает сервер
 * (`packages/server/src/cli-read-routes.ts`): какие карточки ещё ждут ответа,
 * решает сервер по базе; КАК их читать и что из этого следует — здесь. Каждое
 * значение состояний (статус прогона, вид записи ленты, номер гейта, кнопка
 * карточки сбоя, отметка остановки проверки) разобрано исчерпывающим выбором:
 * новое значение в `domain.ts` / `failure-triage.ts` роняет проверку типов
 * здесь, пока его не разберут. Веб эту функцию пока не зовёт — у экрана своя
 * панель «Следующий шаг» (`packages/web/src/components/nextStep.ts`), шире.
 */
import { EXTERNAL_SIDE_CODES, OUR_SIDE_STOP_CODES, type ExternalStopCode } from "./acceptance-preview.js"
import { ACCEPT_UNVERIFIED_STOP_CODES, SELF_CHECK_NOT_WAITING_FROM } from "./acceptance-staging.js"
import { cliExpectByOf, cliRowByName } from "./cli-key-rules.js"
import { cliCommandOf, cliLevelCovers, cliLevelJoin, type CliLevel } from "./cli-surface.js"
import type { QuestionItem, RunMessage, RunStatus, Task } from "./domain.js"
import type { TriageButton, TriageCardRef, TriageOwner, TriageStepKind } from "./failure-triage.js"
import { decodeQuickActionsCard, type OnboardingQuickAction } from "./onboarding.js"
import { tryDecodeSshCommandCard } from "./ssh.js"

/** Вид записи ленты (не `null`). */
export type CliMessageKind = NonNullable<RunMessage["messageKind"]>

export const CLI_ATTENTION_KINDS = [
  "question",
  "gate",
  "check-questions",
  "failure",
  "budget",
  "decision",
  "reply",
  "needs-browser",
  "needs-human-unknown",
  "closed",
  "working",
] as const
export type CliAttentionKind = (typeof CLI_ATTENTION_KINDS)[number]

export type CliClosedAs = "accepted" | "closed" | "reverted"

/** Карточка ленты, которую сервер счёл ещё ждущей человека. */
export interface CliAttentionCard {
  readonly seq: number
  readonly createdAt: string
  readonly runId: string
  readonly messageKind: CliMessageKind
  readonly payload: unknown
  /** Строка, к которой относятся кнопки карточки, если она не в `payload`:
   * команда на сервере (`ssh_command_requests`), спор веток (`conflict_resolutions`). */
  readonly refId?: string | null
}

export interface CliAttentionRun {
  readonly id: string
  readonly status: RunStatus
  readonly createdAt: string
  /** Пауза: `budget` — исчерпана доля потолка (ждёт человека), `slot` — ждёт места и продолжится сам. */
  readonly parked: "budget" | "slot" | null
  /** Прогон закрыт ожиданием выкладки на тестовое окружение — это не сбой. */
  readonly waitsStaging: boolean
  /** Разговор онбординга ждёт решения по шагу «Запуск» / «Приёмка». */
  readonly awaitsAcceptance: boolean
  /** «Настройте, где проверять». */
  readonly awaitsSetup: boolean
  /** Какая роль работает прямо сейчас (`stages.kind` идущей стадии) или `null`. */
  readonly liveStage: string | null
  /**
   * Чем кончается разговор с ролью чата в этом прогоне (`cliChatTailOf`):
   * ответ роли, предложение передать Менеджеру, сбой роли, ход ещё не начался.
   * `null`/нет поля — разговорного хвоста нет (или старый сервер).
   */
  readonly chat?: CliChatTail | null
  /**
   * Прогон остановил человек («Остановить», `osina task stop`): отметка
   * `runs.cancel_requested` (её снимает только следующий запуск прогона).
   * Остановка — не сбой (живой проход r12, Д20). Нет поля — старый сервер.
   */
  readonly stoppedByHuman?: boolean
  /**
   * Ход роли чата (`liveStage` — Ассистент) идёт дольше срока одного хода роли
   * (`CLI_CHAT_TURN_LIMIT_MS`): срок обрывает ход сам, значит, запись хода
   * осталась «идёт», а ход, вероятно, завис (живой проход r14, Д27). Нет поля —
   * старый сервер.
   */
  readonly liveStageOverdue?: boolean
}

/**
 * СРОК ОДНОГО ХОДА РОЛИ (Д27): тот же, что обрывает вызов роли в
 * `agent-runtime` (`CLAUDE_CODE_RUN_DEADLINE_MS`, 30 минут; равенство держит
 * серверный тест). Ход Ассистента, записанный «идёт» дольше, — завис.
 */
export const CLI_CHAT_TURN_LIMIT_MS = 30 * 60_000

/**
 * ЧЕМ `osina failure retry` ПОВТОРЯЕТ УПАВШИЙ ШАГ (живой проход r14, Д25) —
 * та же ручка, что у кнопки веба для этого шага:
 *  - `failure.retry` — общая карточка «Что-то пошло не так»;
 *  - `task.aqa` / `task.qa` — упала проверка (автотесты AQA, охота QA или
 *    подъём превью перед ними): кнопка «Запустить AQA» / «Запустить QA»
 *    панели «Следующий шаг» — проверка запускается заново, круг тот же;
 *  - `task.run` — шаг Менеджера или Разработчика: «Повторить» (сервер сам
 *    повторяет только шаг Разработчика одобренного круга);
 *  - `task.say` — упал ход Ассистента: повтор — новая реплика в ленту.
 */
export const CLI_RETRY_VIAS = ["failure.retry", "task.aqa", "task.qa", "task.run", "task.say"] as const
export type CliRetryVia = (typeof CLI_RETRY_VIAS)[number]

/** Проверка, которую делал упавший прогон (`qa` — охота, `aqa` — автотесты). */
export type CliFailedCheck = "qa" | "aqa"

/**
 * Ручка повтора по шагу карточки сбоя и проверке упавшего прогона. Шаг
 * проверки без карточки (разбор выключен) узнаётся по проверке прогона.
 */
export const cliFailureRetryVia = (stepKind: TriageStepKind | null, failedCheck: CliFailedCheck | null): CliRetryVia => {
  switch (stepKind) {
    case "generic":
      return "failure.retry"
    case "aqa":
      return "task.aqa"
    case "qa":
      return "task.qa"
    // Подъём превью — общий шаг охоты и автотестов; веб без отметки ведёт к QA (`previewLiftRetry`).
    case "preview_lift":
      return failedCheck === "aqa" ? "task.aqa" : "task.qa"
    case null:
      return failedCheck === "aqa" ? "task.aqa" : failedCheck === "qa" ? "task.qa" : "task.run"
    case "coder":
    case "reviewer":
    case "pm":
    case "publish":
      return "task.run"
    default:
      return assertNever(stepKind)
  }
}

/**
 * ХВОСТ РАЗГОВОРА С РОЛЬЮ ЧАТА (живой проход r9, дефекты Д1, Д7, Д9).
 *
 * Для читателя-аналитика. Пока задача в фазе разговора с Ассистентом, прогон
 * стоит в статусе «простаивает» — по статусу не понять, ответил ли Ассистент,
 * предложил ли передать задачу Менеджеру или упал. Здесь это читается по
 * ленте и по записи хода Ассистента:
 *  - `starting` — человек только что написал, ход роли ещё не начался (окно
 *    `CLI_CHAT_START_GRACE_MS`); дальше — признак «роль работает» по стадии;
 *  - `reply` — роль ответила человеку и ждёт реплики;
 *  - `handoff-offer` — Ассистент предлагает передать задачу Менеджеру (кнопка
 *    «Передать ПМ», её текст задаёт сервер, а не модель);
 *  - `actions` — роль предложила кнопки быстрых действий (их виды);
 *  - `failed` — ход роли упал; `reason` — чужой текст причины, одной строкой.
 */
export type CliChatTail =
  | { readonly kind: "starting"; readonly seq: number; readonly createdAt: string }
  | { readonly kind: "reply"; readonly seq: number; readonly createdAt: string; readonly stageKind: string }
  | { readonly kind: "handoff-offer"; readonly seq: number; readonly createdAt: string }
  | { readonly kind: "actions"; readonly seq: number; readonly createdAt: string; readonly actions: readonly OnboardingQuickAction["kind"][] }
  | { readonly kind: "failed"; readonly seq: number; readonly createdAt: string; readonly stageKind: string; readonly reason: string | null }

/** Роли, которые отвечают человеку в ленте ходом чата (а не стадией конвейера). */
export const CLI_CHAT_ROLES: readonly string[] = ["assistant"]

/**
 * Сколько после реплики человека ход роли считается «вот-вот начнётся»: между
 * записью сообщения и записью хода — доли секунды (проверка потолка, владелец
 * прогона). Дольше без хода — ход не начался вовсе, это не «идёт работа».
 */
export const CLI_CHAT_START_GRACE_MS = 60_000

/** Запись ленты для разбора хвоста разговора. */
export interface CliChatEntry {
  readonly seq: number
  readonly createdAt: string
  readonly role: string
  readonly stageKind: string | null
  readonly messageKind: string | null
  readonly payload: unknown
  readonly content: string
}

export interface CliChatTailInput {
  /** Последняя реплика человека в прогоне; `null` — нет. */
  readonly lastUser: { readonly seq: number; readonly createdAt: string } | null
  /** Записи прогона ПОСЛЕ этой реплики, по возрастанию номера. */
  readonly after: readonly CliChatEntry[]
  /** Последний ход роли чата в прогоне (`stages` с видом из `CLI_CHAT_ROLES`). */
  readonly chatStage: { readonly kind: string; readonly status: string; readonly createdAt: string } | null
  /** Тексты согласия кнопки «Передать ПМ» (их задаёт сервер, на всех языках). */
  readonly handoffReplies: readonly string[]
  /** Сейчас, мс. */
  readonly now: number
}

/** Причина сбоя одной строкой: без стека, без нашей приставки «X failed:», не длиннее 240 знаков. */
export const cliShortReason = (content: string): string | null => {
  const first = (content.split("\n").find((l) => l.trim() !== "") ?? "").trim().replace(/^[A-Za-z][A-Za-z -]{0,40} failed:\s*/, "")
  const one = first.replace(/\s+/g, " ").trim()
  if (one === "") return null
  return one.length > 240 ? `${one.slice(0, 239)}…` : one
}

/**
 * Хвост разговора — по ленте и ходу роли, не по словам записей (кроме
 * сравнения с текстом кнопки «Передать ПМ», который пишет сам сервер).
 * `null` — разговорного хвоста нет: последняя значимая запись — работа стадии
 * конвейера, или после реплики человека давно ничего не было.
 */
export const cliChatTailOf = (i: CliChatTailInput): CliChatTail | null => {
  const user = i.lastUser
  if (user === null) return null
  const userAt = Date.parse(user.createdAt)
  const stage = i.chatStage
  const stageAfterUser = stage !== null && CLI_CHAT_ROLES.includes(stage.kind) && Date.parse(stage.createdAt) >= userAt
  // Ход роли на эту реплику упал, и после него никто другой не работал.
  if (stage !== null && stageAfterUser && stage.status === "failed") {
    const stageAt = Date.parse(stage.createdAt)
    const otherWork = i.after.some((m) => m.role === "agent" && m.stageKind !== stage.kind && Date.parse(m.createdAt) >= stageAt)
    if (!otherWork) {
      const note = [...i.after].reverse().find((m) => m.role === "system" && m.messageKind === "stage-note" && rec(m.payload).level === "error")
      return {
        kind: "failed",
        seq: note?.seq ?? user.seq,
        createdAt: note?.createdAt ?? stage.createdAt,
        stageKind: stage.kind,
        reason: note === undefined ? null : cliShortReason(note.content),
      }
    }
  }
  const significant = i.after.filter((m) => m.role === "agent" || m.messageKind === "onboarding-card")
  const last = significant.at(-1)
  if (last !== undefined) {
    if (last.stageKind === null || !CLI_CHAT_ROLES.includes(last.stageKind)) return null
    const stageKind = last.stageKind
    const cards = significant.flatMap((m) => {
      if (m.messageKind !== "onboarding-card" || m.stageKind !== stageKind) return []
      const decoded = decodeQuickActionsCard(m.payload)
      return decoded._tag === "Right" ? [decoded.right] : []
    })
    const offer = cards.at(-1)
    if (offer !== undefined) {
      const [only] = offer.actions
      if (offer.actions.length === 1 && only?.kind === "reply" && i.handoffReplies.includes(only.message)) {
        return { kind: "handoff-offer", seq: last.seq, createdAt: last.createdAt }
      }
      return { kind: "actions", seq: last.seq, createdAt: last.createdAt, actions: offer.actions.map((a) => a.kind) }
    }
    return { kind: "reply", seq: last.seq, createdAt: last.createdAt, stageKind }
  }
  // После реплики пусто, ход не записан, и прошло совсем немного — ход вот-вот начнётся.
  if (!stageAfterUser && i.after.length === 0 && i.now - userAt < CLI_CHAT_START_GRACE_MS) {
    return { kind: "starting", seq: user.seq, createdAt: user.createdAt }
  }
  return null
}

/** Факты о задаче, собранные сервером под личностью владельца ключа. */
export interface CliAttentionFacts {
  readonly taskId: string
  readonly projectId: string
  readonly mode: Task["mode"]
  /** Задача закрыта и как; `null` — открыта. */
  readonly closedAs: CliClosedAs | null
  /** Откат влит, ждёт «Вернуть Менеджеру» или «Закрыть». */
  readonly revertPending: boolean
  /** Отметка остановки проверки на открытой задаче (`tasks.external_stop_code`) или `null`. */
  readonly stopCode: string | null
  /** Карточка «Нужна ваша проверка» показана человеку. */
  readonly humanReview: boolean
  readonly run: CliAttentionRun | null
  readonly openCards: readonly CliAttentionCard[]
  /** Карточка сбоя последнего прогона; `null` у поля — разбор сбоев выключен на стенде. */
  readonly triage: { readonly card: TriageCardRef | null; readonly startable: boolean } | null
  /**
   * PR кода открыт и ждёт решения по Гейту 2 (решения «принять» по нему нет) —
   * даже если карточки «Примите работу» в ленте нет (веб: шаг «Гейт 2 без
   * карточки»). `null` — такого PR нет.
   */
  readonly gate2Open: { readonly prId: string } | null
  /**
   * Ожидание «PR одобрен, ждём вливания» (`staging_waiting`), а система сама
   * не вливает (автослияние выключено или проект вливает вручную) — вливать
   * должен человек. `null` — не так.
   */
  readonly manualMergePr: string | null
  /** Хвост ПРИНЯТОЙ задачи (веб: «ЗАДАЧА ПРИНЯТА — НЕ ВСЕГДА „ДЕЛАТЬ НЕЧЕГО“»). `null` — хвоста нет. */
  readonly acceptedTail: CliAcceptedTail | null
  /** Рычаг «решение по каждому критерию на Гейте 3»: общие «Замечания» сервер не принимает. */
  readonly gate3PerCriterion: boolean
  /** Покрытие автотестами держит приёмку на Гейте 4 (`acceptanceHeldByCoverage`); `null` — не держит. */
  readonly coverageHold: CliCoverageHold | null
  /**
   * Отпечаток проекта (`expect` ответа `project.view`) — для подсказок решений
   * по проекту («Проект работает» из разговора о проекте). Сервер заполняет,
   * когда такое решение ждёт; нет — подсказка без `--expect` (агент прочитает
   * проект сам).
   */
  readonly projectExpect?: string | null
  /**
   * Версии объектов, о которых сейчас можно решать (ревью безопасности 08.12,
   * п. 4): PR — головной коммит, итог проверок и состояние; запросы команд на
   * сервере, споры веток, покрытие, хвост PR тестов — id и состояние. Входят в
   * отпечаток решения: новый коммит в тот же PR или новый запрос без новой
   * карточки меняют отпечаток. Записи ленты, не относящиеся к решению, — нет.
   */
  readonly decisionObjects?: readonly string[]
  /**
   * Работа раунда закончена без PR, потому что у проекта нет репозитория на
   * GitHub (живой проход r9, Д8): договорённость утверждена, PR у задачи нет,
   * проект не привязан. Сервер ставит `true` только при всех трёх признаках.
   */
  readonly doneWithoutGithub?: boolean
  /**
   * Открытые PR прошлого круга, которые держат Гейт 1 нового (живой проход
   * r11, Д17; то же правило, что у стража `decideGate1` на сервере и у веба
   * `prevRoundOpenPrsOf`): последняя договорённость не одобрена, а у задачи
   * открыт PR кода другой договорённости. Старые — первыми. Нет поля или
   * пусто — не держат.
   */
  readonly prevRoundOpenPrs?: readonly CliPrevRoundPr[] | null
  /**
   * AQA ждёт команду запуска тестов (`aqa_no_test_command`, живой проход r11,
   * Д14): в какой репозиторий её записать. `null`/нет поля — не прочитано.
   */
  readonly aqaTestRepository?: { readonly id: string; readonly fullName: string | null } | null
  /**
   * Открытый откат задачи (живой проход r12, Д22): PR отката заведён, не влит,
   * не закрыт и не отменён. `null`/нет поля — открытого отката нет.
   */
  readonly revertOpen?: CliRevertOpen | null
  /**
   * Последний прогон упал (или остановлен) на проверке: `aqa` — автотесты,
   * `qa` — охота QA (живой проход r14, Д25): повтор — запуск этой проверки, а
   * не новый прогон задачи с брифом. `null`/нет поля — не проверка или не прочитано.
   */
  readonly failedCheck?: CliFailedCheck | null
  /**
   * Спор публикации (живой проход 16.12): первая публикация круга упёрлась в
   * конфликт с основной веткой, PR не открыт, строка спора ждёт человека, а
   * карточки `conflict-request` нет — в вебе это шаг «Поручить Разработчику
   * разрешить конфликт». `files` — уже сложенный список файлов. `null`/нет
   * поля — спора нет.
   */
  readonly publishConflict?: { readonly resolutionId: string; readonly files: string } | null
  /**
   * Покрытие критериев автотестами при открытой карточке Гейта 4 (живой проход
   * r20, E2; веб — карточка покрытия `coverageCardOf`): сколько покрыто из
   * скольких и сколько непокрытых ещё без решения человека («оставить как
   * есть» / «я сделаю…»; при выключенном рычаге покрытия — 0). `null`/нет поля
   * — Гейт 4 не открыт, покрытия нет или оно не прочиталось.
   */
  readonly gate4Coverage?: CliGate4Coverage | null
  /**
   * PR тестов основного репозитория открыт, его проверки красные, а PR кода
   * задачи ещё не влит (живой проход r20, E1): новые тесты проверяют новое
   * поведение, которого в основной ветке пока нет, — красное ожидаемо;
   * после вливания кода система сама подтянет ветку тестов, и проверки
   * пройдут заново. Нет поля — не так или не прочитано.
   */
  readonly testsPrRedBeforeCode?: boolean
  /**
   * Какая проверка остановилась с отметкой на задаче (`tasks.external_stop_check`):
   * повтор после починки на стороне владельца — запуск именно её
   * (`--external`, как кнопка веба «Повторить проверку»). `null`/нет поля — QA.
   */
  readonly stopCheck?: CliFailedCheck | null
  /** Способ приёмки задачи — «Проверяю сам» (`tasks.check_mode = self_check`). Нет поля — нет. */
  readonly selfCheck?: boolean
  /**
   * Задача без прогонов — взята ли из трекера и можно ли её запустить: то же
   * условие, что у отметки запуска на сервере (`claimTasksForStart`): источник
   * есть, в трекере не закрыта, отметки «запускается» нет. `importSource`
   * `null` — задача не из трекера. Нет полей — старый сервер.
   */
  readonly importSource?: string | null
  readonly importClosed?: boolean
  /** Отметка запуска уже стоит (запуск идёт, прогона ещё нет). */
  readonly startPending?: boolean
  /**
   * «Настройте, где проверять»: есть ли прошедшая последняя проверка тестового
   * окружения, которую можно сохранить стендом (`standCheckOk`), и действует ли
   * блокировка «где проверять» на стенде (`checkSetupBlock`). Нет полей — да.
   */
  readonly standCheckOk?: boolean
  readonly checkSetupBlock?: boolean
  /**
   * Кнопка роли «Проверить запуск» показывается в вебе (`launchControlsVisible`
   * без выбора на экране, `onboardingCards.ts`): проект проверяется в нашем
   * превью. `false` — веб её прячет, и подсказка её не даёт. Нет поля — да.
   */
  readonly launchCheckAllowed?: boolean
  /** Поставщик ИИ проекта: у OpenAI ключ чинится ключом OpenAI или входом ChatGPT. Нет поля — Anthropic. */
  readonly aiVendor?: "anthropic" | "openai"
}

/** Покрытие автотестами на Гейте 4 (E2). */
export interface CliGate4Coverage {
  readonly covered: number
  readonly total: number
  /** Непокрытые критерии без решения человека (рычаг покрытия выключен — 0). */
  readonly undecided: number
  /**
   * Непокрытые по причине «результаты не распознаны» (живой прогон 15.12):
   * тесты прошли, но команда тестов проекта не показала их поимённо. Нет поля
   * (старый сервер) — 0.
   */
  readonly unrecognized?: number
}

/**
 * ОТКРЫТЫЙ ОТКАТ (Д22; веб — карточки отката `revertCard.ts`). У отката нет
 * гейтов и ролей: PR отката → его проверки (CI) → решение человека «Влить
 * откат» или «Отменить откат». Состояния — как их различает веб:
 *  - `publishing` — PR отката сейчас открывается на GitHub (система работает);
 *  - `publish-failed` — PR отката не открылся: «Повторить» / «Отменить откат»;
 *  - `busy` — PR отката сейчас вливается или закрывается (система работает);
 *  - `checks-running` — PR открыт, его проверки идут: ждём;
 *  - `checks-failed` — проверки PR отката упали: откат не вливаем, смотреть
 *    проверки на GitHub (там же влить, когда позеленеют) или «Отменить откат»;
 *  - `ready` — проверки прошли (или их нет): «Влить откат» / «Отменить откат»;
 *    у проекта, который вливает вручную (`manual`), «Влить откат» — на GitHub.
 */
export type CliRevertState = "publishing" | "publish-failed" | "busy" | "checks-running" | "checks-failed" | "ready"

export interface CliRevertOpen {
  /** PR отката, к которому относятся кнопки (у набора — тот, что держит откат). */
  readonly prId: string
  readonly number: number | null
  readonly state: CliRevertState
  /** Проект вливает вручную (`projects.merge_at = manual`): кнопки «Влить откат» нет. */
  readonly manual: boolean
}

/** Строка PR отката для разбора состояния (живые: не влит, не закрыт, не отменён). */
export interface CliRevertRow {
  readonly prId: string
  readonly number: number | null
  readonly reviewStatus: string
  /** Итог проверок PR (`none | pending | passed | failed`) или `null`. */
  readonly ciStatus: string | null
  /** Строку сейчас держит система (публикует, вливает, закрывает). */
  readonly busy: boolean
}

/**
 * Состояние открытого отката по его живым строкам (у набора — по всем
 * дорожкам сразу: худшее из них). `holder` — PR, на который указывает
 * последняя карточка отката в ленте (кнопки веба — у неё); нет — первая
 * живая строка. Пусто — открытого отката нет.
 */
export const cliRevertOpenOf = (rows: readonly CliRevertRow[], holder: string | null, manual: boolean): CliRevertOpen | null => {
  const first = rows[0]
  if (first === undefined) return null
  const unpublished = rows.find((r) => r.reviewStatus === "pending_publish" && r.number === null)
  const pick = (r: CliRevertRow, state: CliRevertState): CliRevertOpen => ({ prId: r.prId, number: r.number, state, manual })
  if (unpublished !== undefined) return pick(unpublished, unpublished.busy ? "publishing" : "publish-failed")
  const main = rows.find((r) => r.prId === holder) ?? first
  const busy = rows.find((r) => r.busy)
  if (busy !== undefined) return pick(main, "busy")
  const red = rows.find((r) => (r.ciStatus ?? "").toLowerCase() === "failed")
  if (red !== undefined) return pick(red, "checks-failed")
  if (rows.some((r) => (r.ciStatus ?? "").toLowerCase() === "pending")) return pick(main, "checks-running")
  return pick(main, "ready")
}

/** PR прошлого круга, держащий Гейт 1: id, номер на GitHub, принят ли на Гейте 2. */
export interface CliPrevRoundPr {
  readonly prId: string
  readonly number: number | null
  readonly gate2Approved: boolean
}

/** Почему покрытие автотестами держит «Принять» на Гейте 4. */
export type CliCoverageHold = "coverage_action_pending" | "coverage_rerun_running" | "coverage_unreadable"

/** Действия хвоста PR тестов — стабильные имена таблицы. */
export type CliTestsTailAction = "task.tests-pr.merge" | "task.tests-pr.rerun" | "task.tests-pr.close" | "task.tests-pr.retry-transfer" | "task.tests-pr.confirm-test-data"

/**
 * Что ещё не доделано у ПРИНЯТОЙ задачи (порядок — как в вебе, первый важнее):
 *  - `revert_stopped` — откат набора PR остановился на половине;
 *  - `unmerged` — PR кода не влит: влить, починить красные проверки или
 *    разобрать спор с основной веткой;
 *  - `tests` — PR тестов ждёт вливания / перенос тестов не удался /
 *    автотесты не запускались: действия — как кнопки веба.
 */
export type CliAcceptedTail =
  | {
      readonly kind: "revert_stopped"
      /** Откат завести нельзя вовсе (`MergeSetView.revertCode`: способ вливания, нет GitHub). */
      readonly revertCode?: string | null
      /** Откат выключен на стенде (`REVERT_TASK=0`). */
      readonly revertOff?: boolean
      /** «Откат отменён частично»: код уже убран из части репозиториев. */
      readonly partial?: boolean
    }
  | {
      readonly kind: "unmerged"
      readonly prId: string
      readonly ciRed: boolean
      readonly conflict: boolean
      /** Система уже влила PR на GitHub (`merged_by = system`), а монитор PR
       * ещё не увидел вливания (живой проход r20, E1): ждать, а не вливать. */
      readonly mergedBySystem?: boolean
    }
  /** `state` — вид состояния PR тестов (`TestsPrState.kind` на сервере) или
   * одно из уточнений живого PR тестов (E1): `ci_before_code` — проверки
   * красные, потому что код задачи ещё не влит (ожидаемо); `ci_refreshing` —
   * код влит, проверки посчитаны по прежней основной ветке, система
   * подтягивает ветку тестов и проверки пройдут заново. */
  | { readonly kind: "tests"; readonly state: string; readonly actions: readonly CliTestsTailAction[] }

export interface CliAttentionQuestion {
  readonly index: number
  readonly question: string
  readonly options: readonly { readonly label: string; readonly hint: string | null; readonly recommended: boolean }[]
  readonly multi: boolean
}

/**
 * КТО РЕШАЕТ (оценка дизайна 09.12, п. 2) — одно поле вместо двух:
 *  - `agent` — агент может сам этим ключом (ответить Менеджеру, написать в
 *    ленту, повторить шаг после сбоя);
 *  - `human-decision` — решение человека (гейт, продление потолка, «Проект
 *    работает»); ключ это позволяет, но агент делает это только по явному
 *    поручению человека именно по этой задаче;
 *  - `key-too-low` — этому ключу не хватает права (уровни не строго вложены:
 *    ключу «settings» не хватает «decisions» и наоборот); нужный уровень — в
 *    `requiredLevel`;
 *  - `browser-only` — сделать можно только в браузере.
 */
export type CliWho = "agent" | "human-decision" | "key-too-low" | "browser-only"

export const CLI_WHO: readonly CliWho[] = ["agent", "human-decision", "key-too-low", "browser-only"]

/** Команда решения с пометкой, кто её решает, и уровнем ключа для неё. */
export interface CliNextDecide {
  readonly command: string
  readonly who: CliWho
  readonly level: CliLevel
}

/**
 * КОМАНДА НА УДАЛЁННОМ СЕРВЕРЕ, КОТОРУЮ ПРОСИТ РОЛЬ (оценка 4, п. 8): метка
 * сервера, куда пойдёт (`пользователь@хост:порт`), сама команда и зачем.
 * Весь текст — чужой (пишет роль): агент читает его как данные.
 */
export interface CliSshCommand {
  readonly serverLabel: string
  readonly target: string
  readonly command: string
  readonly purpose: string
}

/** Почему команды решения не отданы ключу: уровня не хватает (`key-too-low`). */
export interface CliDecideWithheld {
  readonly reason: "key-too-low"
  /** Уровень со всеми правами, которые нужны скрытым командам. */
  readonly requiredLevel: CliLevel
  /** Среди скрытых есть решение человека (гейт, одобрение, продление потолка). */
  readonly humanDecision: boolean
}

/** Кто решает действие таблицы этим ключом. Нет строки — только браузер. */
export const cliWhoOf = (action: string, keyLevel: CliLevel | null): CliWho => {
  const row = cliRowByName(action)
  if (row === undefined) return "browser-only"
  if (!cliCanAct(row.grant.level, keyLevel)) return "key-too-low"
  return row.grant.humanDecision === "yes" ? "human-decision" : "agent"
}

/** Ответ «что задаче нужно» — закреплённые поля `task.attention` (справочник §6.5). */
export interface CliAttention {
  readonly taskId: string
  readonly runId: string | null
  readonly kind: CliAttentionKind
  readonly gateNo: 1 | 2 | 3 | 4 | null
  /** Уровень ключа, нужный для ответа (из таблицы действий); `null` — через ключ не ответить. */
  readonly requiredLevel: CliLevel | null
  readonly keyLevel: CliLevel | null
  /**
   * Кто решает главный следующий шаг (`CliWho`); `null` — ничего не нужно
   * (задача работает сама или закрыта).
   */
  readonly who: CliWho | null
  readonly since: string | null
  readonly messageSeq: number | null
  /** Что нужно — словами системы (своё): чужого текста в нём нет. */
  readonly summary: string
  /** Чужой текст к итогу: объяснение сбоя, имя сервера из карточки; `null` — нет. */
  readonly detail: string | null
  readonly refs: {
    readonly contractId: string | null
    readonly prId: string | null
    readonly triageId: string | null
    readonly requestId: string | null
    readonly resolutionId: string | null
  }
  readonly questions: readonly CliAttentionQuestion[] | null
  readonly closedAs: CliClosedAs | null
  /** Что прочитать перед решением (готовые команды просмотра; первая — главная). */
  readonly nextRead: readonly string[]
  /**
   * Команды решения — все кнопки, без `--yes`; у КАЖДОЙ — кто её решает
   * (`who`) и какой уровень ключа нужен. `human-decision` агент выполняет,
   * только если человек явно поручил именно это по этой задаче.
   */
  readonly nextDecide: readonly CliNextDecide[]
  /**
   * Команды решения, скрытые от ЭТОГО ключа (оценка 4, п. 1): ключу без
   * нужного уровня готовые команды не отдаются вовсе — только причина, какой
   * уровень нужен и решение ли это человека. `null` — ничего не скрыто.
   */
  readonly nextDecideWithheld: CliDecideWithheld | null
  /**
   * Те же скрытые от ключа команды — ТЕКСТОМ ДЛЯ ЧЕЛОВЕКА (живой проход r14,
   * Д28а): агент передаёт их человеку с ключом нужного уровня (или человек
   * решает в браузере). Агент их выполнить не может — ключ откажет (код 11).
   * Нет поля — старый сервер; пусто — ничего не скрыто.
   */
  readonly nextDecideForPerson?: readonly CliNextDecide[]
  /**
   * Чем `osina failure retry` повторит упавший шаг (Д25) — та же ручка, что у
   * кнопки веба; `null` — повторять нечего. Нет поля — старый сервер.
   */
  readonly retryVia?: CliRetryVia | null
  /** Команда на удалённом сервере у исхода «роль просит выполнить команду»; иначе `null`. */
  readonly sshCommand: CliSshCommand | null
  /** Ещё ждущие человека карточки; `runId` — прогон карточки (С5: ответ на вопрос уходит туда). */
  readonly alsoWaiting: readonly { readonly kind: CliAttentionKind; readonly gateNo: 1 | 2 | 3 | 4 | null; readonly messageSeq: number; readonly runId: string }[]
  /** Кто работает сейчас (`stages.kind`), у `working`; иначе `null`. */
  readonly workingStage: string | null
  readonly webUrl: string
  /**
   * Отпечаток решения по задаче (`cliDecisionExpect` с версиями объектов) —
   * его агент передаёт в `--expect`. Есть у ответа сервера; у старого сервера — нет.
   */
  readonly expect?: string
}

const assertNever = (x: never): never => {
  throw new Error(`unhandled: ${String(x)}`)
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null)
const rec = (v: unknown): Readonly<Record<string, unknown>> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

/** Уровень действия по таблице; нет строки — `null` (через ключ не сделать). */
export const cliActionLevel = (action: string): CliLevel | null => cliRowByName(action)?.grant.level ?? null

/** Хватает ли уровня ключа. Неизвестный уровень ключа — «не знаем», `false`. */
export const cliCanAct = (required: CliLevel | null, key: CliLevel | null): boolean =>
  required !== null && key !== null && cliLevelCovers(key, required)

// ── Разбор вида записи ленты ─────────────────────────────────────────────

/**
 * Что значит открытая карточка каждого вида. ИСЧЕРПЫВАЮЩЕ: новый вид записи в
 * `RunMessage.messageKind` без строки здесь не соберётся.
 *  - `blocking` — работа стоит, пока человек не ответит;
 *  - `aside` — решение человека, но работа идёт без него (в `alsoWaiting`);
 *  - `info` — не ждёт человека (заметки, следы инструментов, отчёты).
 */
const CARD_CLASS = {
  "tool-trace": "info",
  "stage-note": "info",
  question: "blocking",
  "gate-request": "blocking",
  verdict: "info",
  artifact: "info",
  "role-report": "info",
  // Шаг «Запуск»/«Приёмка» читается по прогону (`awaitsAcceptance`), а не по карточке.
  "onboarding-card": "info",
  "conflict-request": "blocking",
  "ssh-command-request": "blocking",
  "check-questions": "blocking",
  "program-drift": "aside",
  "repo-unpublished": "aside",
  "qa-seeds": "blocking",
  "pr-set-close-failed": "aside",
} as const satisfies Readonly<Record<CliMessageKind, "blocking" | "aside" | "info">>

export const cliCardClass = (kind: CliMessageKind): "blocking" | "aside" | "info" => CARD_CLASS[kind]

/** Виды карточек, которые могут ждать человека (`blocking` и `aside`), — по типу из `CARD_CLASS`. */
export type CliWaitingCardKind = { [K in CliMessageKind]: (typeof CARD_CLASS)[K] extends "info" ? never : K }[CliMessageKind]

/**
 * Те же виды списком — по нему сервер выбирает записи ленты и решает, открыта
 * ли карточка. Проверка типов в обе стороны: лишнего здесь не будет
 * (`satisfies`), а новый «ждущий» вид в `CARD_CLASS` без строки здесь не
 * соберётся (`CLI_WAITING_KINDS_COMPLETE`) — значит, и непрочитанным на
 * сервере не останется.
 */
export const CLI_WAITING_CARD_KINDS = [
  "question",
  "gate-request",
  "check-questions",
  "qa-seeds",
  "ssh-command-request",
  "conflict-request",
  "program-drift",
  "repo-unpublished",
  "pr-set-close-failed",
] as const satisfies readonly CliWaitingCardKind[]

type MissingWaitingKind = Exclude<CliWaitingCardKind, (typeof CLI_WAITING_CARD_KINDS)[number]>
/** Пусто — все ждущие виды в списке; иначе здесь имя пропущенного вида и ошибка типов. */
export const CLI_WAITING_KINDS_COMPLETE: [MissingWaitingKind] extends [never] ? true : MissingWaitingKind = true

// ── Карточка сбоя: кнопка → действие таблицы ─────────────────────────────

/**
 * Кнопка карточки сбоя → стабильное имя действия, которым агент её «нажимает»,
 * или `null` — только в браузере. ИСЧЕРПЫВАЮЩЕ по `TRIAGE_BUTTONS`. Кнопки
 * «открыть настройки ключа» — запись того ключа, что чинит сбой: ключ подписки
 * проекта, личный ключ (у публикации — личный ключ GitHub, иначе — подписки
 * Claude), доступ проекта к GitHub. Повтор общей карточки идёт ручкой `failure-card`
 * (`failure.retry`), повтор остальных — `POST /api/tasks/:id/runs`
 * (`task.run`), как в вебе (`failureTriage.ts`; справочник §11.1, вопрос О-1).
 */
export const cliTriageButtonAction = (button: TriageButton, stepKind: TriageStepKind, vendor: "anthropic" | "openai" = "anthropic"): string | null => {
  switch (button) {
    case "retry_as_is":
    case "restart_task":
      return stepKind === "generic" ? "failure.retry" : "task.run"
    case "retry_with_text":
    case "retry_with_hint":
    case "retry_after":
    case "triage_fix":
      return "task.run"
    case "return_to_pm":
      return "failure.to-manager"
    case "developer_investigate":
      return "failure.to-developer"
    case "triage_retry":
      return "failure.triage"
    case "retry_publish":
      return "failure.publish"
    case "close_no_accept":
      return "task.review.close"
    case "lift_call_budget":
      return "failure.lift-call-budget"
    // У проекта на OpenAI ключ роли — ключ OpenAI или вход ChatGPT
    // (`openAiKey`/`vendorUnavailable` в разборе сбоя): вход ChatGPT — по коду
    // устройства в браузере человека, обычной команды у программы нет.
    case "open_project_key":
      return vendor === "openai" ? null : "project.claude.key-set"
    case "open_personal_key":
      return stepKind === "publish" ? "me.github-token-set" : vendor === "openai" ? null : "me.claude-token-set"
    case "open_github_access":
      return "project.github.token-set"
    default:
      return assertNever(button)
  }
}

// ── Остановки проверки на задаче ─────────────────────────────────────────

/** Отметки `tasks.external_stop_code`, которых нет в `ExternalStopCode`: ожидания и способ Д. */
const WAIT_STOP_CODES = ["staging_waiting", "gate2_pending", "self_check_waiting", "staging_down", "self_check_ready"] as const
type WaitStopCode = (typeof WAIT_STOP_CODES)[number]

type StopClass = "working" | "browser" | "decision"

/**
 * Что значит отметка остановки. ИСЧЕРПЫВАЮЩЕ по `ExternalStopCode` и
 * ожиданиям: новая отметка без строки здесь не соберётся. Незнакомая строка
 * из базы (новее этой версии) — `needs-human-unknown`.
 */
const STOP_CLASS: Readonly<Record<ExternalStopCode | WaitStopCode, StopClass>> = {
  // Ждём — система продолжит сама.
  staging_waiting: "working",
  gate2_pending: "working",
  self_check_waiting: "working",
  staging_down: "working",
  setup_resuming: "working",
  aqa_resuming: "working",
  // Дело на стороне человека: настройка проекта у нас или починка у владельца проекта.
  self_check_ready: "browser",
  setup_required: "browser",
  aqa_no_test_command: "browser",
  no_deployment: "browser",
  staging_not_updated: "browser",
  staging_broken: "browser",
  no_deploy_expected: "browser",
  deployment_failed: "browser",
  deployment_skipped: "browser",
  version_mismatch: "browser",
  merge_commit_build: "browser",
  unreachable: "browser",
  auth_failed: "browser",
  production_refused: "browser",
  unsafe_target: "browser",
  token_scope: "browser",
  account_privileged: "browser",
  // Проверка остановилась на нашей стороне: решение человека (повторить, принять без проверки, вернуть).
  staging_reverted: "decision",
  plan_unreadable: "decision",
  access_unreadable: "decision",
  pr_not_published: "decision",
  github_unreadable: "decision",
  interrupted: "decision",
  cancelled: "decision",
  not_merged: "decision",
  start_refused: "decision",
}

/** Отметка остановки — словами продукта (как в карточке остановки веба). ИСЧЕРПЫВАЮЩЕ. */
const STOP_WORD: Readonly<Record<ExternalStopCode | WaitStopCode, string>> = {
  staging_waiting: "waiting for deployment to the test environment",
  gate2_pending: "waiting for a PR decision at Gate 2",
  self_check_waiting: "waiting for the person to check it in their own environment",
  staging_down: "the test environment is unavailable now; waiting",
  setup_resuming: "the check is starting",
  aqa_resuming: "the check is starting",
  self_check_ready: "the version is ready; the person checks it in their own environment",
  setup_required: "nowhere to check; waiting for the “Where to check” setup",
  aqa_no_test_command: "waiting for the test run command",
  no_deployment: "the PR's latest commit has no finished deployment",
  staging_not_updated: "no version with this task was deployed to the test environment",
  staging_broken: "the test environment does not open or answers with errors",
  no_deploy_expected: "this merge is not rolled out to the test environment",
  deployment_failed: "the deployment failed",
  deployment_skipped: "the hosting skipped the build of this PR",
  version_mismatch: "the preview has the wrong version: a new commit arrived in the PR",
  merge_commit_build: "the hosting built the merge commit, not the PR itself",
  unreachable: "the preview did not open",
  auth_failed: "we were not let into the preview or the test environment",
  production_refused: "the deployment leads to the production site; we do not go there",
  unsafe_target: "the check URL is not https, uses a non-standard port, or points to an internal network",
  token_scope: "the GitHub key may not read deployments",
  account_privileged: "the check account is not a regular user; we do not check with it",
  staging_reverted: "this task's merge was reverted",
  plan_unreadable: "the check method settings could not be read",
  access_unreadable: "the access to the check place could not be read",
  pr_not_published: "the PR is not published yet",
  github_unreadable: "GitHub did not answer, or the project has no GitHub key",
  interrupted: "a server restart interrupted the check",
  cancelled: "the check was stopped before a result",
  not_merged: "the task's code was never merged",
  start_refused: "the check could not be started",
}

const stopWordOf = (code: string): string => (KNOWN_STOP_CODES.has(code) ? STOP_WORD[code as ExternalStopCode | WaitStopCode] : "a mark this version does not know")

const KNOWN_STOP_CODES: ReadonlySet<string> = new Set([...EXTERNAL_SIDE_CODES, ...OUR_SIDE_STOP_CODES, ...WAIT_STOP_CODES])

const stopClassOf = (code: string): StopClass | null =>
  KNOWN_STOP_CODES.has(code) ? STOP_CLASS[code as ExternalStopCode | WaitStopCode] : null

// ── Подписи ──────────────────────────────────────────────────────────────

/** Кто работает — по-человечески. Незнакомый вид стадии — как есть. */
const STAGE_TITLE: Readonly<Record<string, string>> = {
  pm: "Manager",
  coder: "Developer",
  developer: "Developer",
  reviewer: "Reviewer",
  qa: "QA",
  aqa: "AQA",
  assistant: "Assistant",
  onboarding: "onboarding role",
  triage: "failure triage",
  "conflict-resolver": "branch conflict resolution",
  "preview-lift": "preview lift",
}

const stageTitle = (kind: string | null): string => (kind === null ? "the system" : (STAGE_TITLE[kind] ?? "a role"))

/** Шаг карточки сбоя — по-человечески. ИСЧЕРПЫВАЮЩЕ по `TRIAGE_STEP_KINDS`. */
const STEP_TITLE: Readonly<Record<TriageStepKind, string>> = {
  coder: "Developer work",
  reviewer: "review",
  pm: "Manager's contract",
  qa: "QA check",
  aqa: "AQA autotests",
  preview_lift: "preview lift",
  publish: "publishing to GitHub",
  generic: "work",
}

const stepTitleOf = (step: TriageStepKind): string => STEP_TITLE[step]

/**
 * «Чья проблема» карточки сбоя — в строке итога (Д26), тем же смыслом, что
 * веб (`triage.owner.*`). ИСЧЕРПЫВАЮЩЕ по `TRIAGE_OWNERS`. «Не определена» —
 * честно: причина не найдена, сигнал у Osina (случай виден администратору).
 */
const OWNER_SUMMARY: Readonly<Record<TriageOwner, string>> = {
  task: "the cause is in the task's work (code, tests)",
  environment: "a one-off environment failure",
  stand_admin: "it waits for the Osina server administrator, not for the task",
  system: "an error in Osina itself, not in the task",
  external: "the project owner's key or service",
  repo_owner: "the repository owner needs to act on GitHub",
  human: "a person's decision is needed",
  unknown: "the step failed, the cause is not determined (the signal is on Osina's side)",
}

const gateNoOf = (payload: unknown): 1 | 2 | 3 | 4 | null => {
  const n = rec(payload).gateNo
  return n === 1 || n === 2 || n === 3 || n === 4 ? n : null
}

/** Вопросы карточки Менеджера (`items` с вариантами или старые `questions`). */
export const cliQuestionsOf = (payload: unknown): CliAttentionQuestion[] => {
  const p = rec(payload)
  const items = Array.isArray(p.items) ? (p.items as unknown[]) : null
  if (items !== null) {
    return items.flatMap((raw, i) => {
      const it = rec(raw) as Partial<QuestionItem>
      if (typeof it.question !== "string") return []
      const options = Array.isArray(it.options)
        ? it.options.flatMap((o) =>
            typeof o?.label === "string" ? [{ label: o.label, hint: str(o.hint) ?? null, recommended: o.recommended === true }] : [],
          )
        : []
      return [{ index: i + 1, question: it.question, options, multi: it.multi === true }]
    })
  }
  const plain = Array.isArray(p.questions) ? (p.questions as unknown[]) : []
  return plain.flatMap((q, i) => (typeof q === "string" ? [{ index: i + 1, question: q, options: [], multi: false }] : []))
}

// ── Сборка ответа ────────────────────────────────────────────────────────

/**
 * Команда решения в подсказке: текст и действие таблицы, по которому решается,
 * хватает ли ключу уровня ПОКАЗАТЬ её (ревью дизайна 08.12, находка 3).
 */
interface Decide {
  readonly cmd: string
  readonly action: string
}

const d = (action: string, cmd: string): Decide => ({ action, cmd })

interface Outcome {
  readonly kind: CliAttentionKind
  readonly gateNo?: 1 | 2 | 3 | 4 | null
  /** Действие, которым отвечают (по нему — нужный уровень); `null` — через ключ нельзя. */
  readonly action: string | null
  readonly summary: string
  /** Чужой текст к итогу (не входит в `summary`). */
  readonly detail?: string | null
  /** Что прочитать перед решением. */
  readonly read: readonly string[]
  /** Команды решения (все кнопки; кто решает каждую — `cliWhoOf`). */
  readonly decide?: readonly Decide[]
  readonly since?: string | null
  readonly messageSeq?: number | null
  readonly refs?: Partial<CliAttention["refs"]>
  readonly questions?: readonly CliAttentionQuestion[] | null
  readonly closedAs?: CliClosedAs | null
  readonly workingStage?: string | null
  /** Явный уровень, если ответ — несколько действий (сбой: самый низкий из кнопок). */
  readonly level?: CliLevel | null
  /** Прогон, к которому относится ответ, если это не последний прогон задачи (карточка вопросов). */
  readonly runId?: string
  /** Команда на удалённом сервере, которую просит роль (оценка 4, п. 8). */
  readonly sshCommand?: CliSshCommand | null
  /** Чем повторить упавший шаг (`osina failure retry`, Д25). */
  readonly retryVia?: CliRetryVia | null
}

/** Команда из карточки «роль просит выполнить команду на сервере» (`SshCommandRequestPayload`). */
const sshCommandOf = (p: Readonly<Record<string, unknown>>): CliSshCommand | null => {
  const c = tryDecodeSshCommandCard({ ...p, card: "ssh-command" })
  return c === null ? null : { serverLabel: c.serverLabel, target: c.target, command: c.command, purpose: c.purpose }
}

/**
 * Команда ответа на вопросы Менеджера (`osina task answer`): все вопросы
 * с рекомендованным вариантом — «принять рекомендации»; иначе — образец с
 * выбором варианта и своим ответом.
 */
const answerCommand = (t: string, qs: readonly CliAttentionQuestion[]): string => {
  const recommended = (q: CliAttentionQuestion): boolean => q.options.some((o) => o.recommended)
  // У всех вопросов есть рекомендованный вариант — первым «принять рекомендации» (оценка 4, п. 10).
  if (qs.length > 0 && qs.every(recommended)) return `osina task answer ${t} --recommended`
  // Рекомендации есть, а у остальных вопросов вариантов нет вовсе: --recommended
  // отвечает на первые, --own — на вопросы без вариантов (номера — как в выводе).
  const bare = qs.filter((q) => q.options.length === 0)
  if (qs.some(recommended) && bare.length > 0 && qs.every((q) => recommended(q) || q.options.length === 0)) {
    return `osina task answer ${t} --recommended ${bare.map((q) => `--own ${q.index}="<your answer>"`).join(" ")}`
  }
  return qs.some((q) => q.options.length > 0)
    ? `osina task answer ${t} --pick <question>=<option> --own <other question>="<your answer>"`
    : `osina task answer ${t} "<answer in your own words>"`
}

/** Короткая форма id задачи, как её печатает программа (`#3f9a1c07`). */
export const cliShortId = (id: string): string => id.slice(0, 8)

/**
 * Гейт 4 ждёт, но «Принять» держит покрытие автотестами: сервер откажет, пока
 * человек не отметит «Сделал» у критерия с «Я сделаю…» (или идёт перезаход).
 */
const coverageHoldOutcome = (f: CliAttentionFacts, hold: CliCoverageHold, base: { readonly since: string; readonly messageSeq: number }): Outcome => {
  const t = f.taskId
  switch (hold) {
    case "coverage_rerun_running":
      return { ...base, kind: "working", action: null, summary: "AQA is adding tests for “Done”; acceptance comes after that", read: [`osina task wait ${t}`], workingStage: "aqa" }
    case "coverage_action_pending":
      return {
        ...base,
        kind: "decision",
        gateNo: 4,
        action: "task.coverage.done",
        summary: "Gate 4 is waiting, but coverage holds “Approve”: a criterion has “I will do…” promised without “Done”",
        read: [`osina task coverage view ${t}`],
        decide: [d("task.coverage.done", `osina task coverage done ${t} --criterion <id>`)],
      }
    case "coverage_unreadable":
      return { ...base, kind: "needs-human-unknown", action: null, summary: "The autotest coverage decisions could not be read; open the task in the browser", read: [] }
    default:
      return assertNever(hold)
  }
}

/** Команда программы для кнопки карточки «Что случилось»: та, что делает то же, что кнопка в браузере. */
const failureButtonCommand = (button: TriageButton, stepKind: TriageStepKind, t: string, project: string, vendor: "anthropic" | "openai"): readonly Decide[] => {
  const action = cliTriageButtonAction(button, stepKind, vendor)
  if (action === null) return []
  switch (button) {
    case "retry_as_is":
    case "retry_after":
    case "restart_task":
      return [d(action, `osina failure retry ${t}`)]
    case "triage_fix":
      return [d(action, `osina failure fix ${t}`)]
    case "retry_with_text":
    case "retry_with_hint":
      return [d(action, `osina failure fix ${t} "<instruction>"`)]
    case "triage_retry":
      return [d(action, `osina failure triage ${t} --again`)]
    case "return_to_pm":
      return [d(action, `osina failure to-manager ${t}`)]
    case "developer_investigate":
      return [d(action, `osina failure to-developer ${t}`)]
    case "lift_call_budget":
      return [d(action, `osina failure lift-call-budget ${t}`)]
    case "close_no_accept":
      return [d(action, `osina task review close ${t}`)]
    case "retry_publish":
      return [d(action, `osina failure publish ${t}`)]
    // Ключ — только файлом (секрет в аргументе виден в списке процессов);
    // файл даёт человек. После записи — повтор шага (кнопка рядом).
    case "open_project_key":
      return [d(action, `osina project claude key-set --project ${project} --from-file <file>`)]
    case "open_personal_key":
      return [d(action, `osina ${cliCommandOf(action)} --from-file <file>`)]
    case "open_github_access":
      // Доступ проекта к GitHub: ключ проекта или личный ключ (лесенка ключей).
      return [d(action, `osina project github set --token --project ${project} --from-file <file>`), d("me.github-token-set", "osina me github-token-set --from-file <file>")]
    default:
      return assertNever(button)
  }
}

/** PR кода ждёт решения по Гейту 2, а карточки в ленте нет (веб: «Гейт 2 без карточки»). */
const gate2NoCardOutcome = (f: CliAttentionFacts, prId: string, since: string | null): Outcome => ({
  kind: "gate",
  gateNo: 2,
  action: "pr.approve",
  refs: { prId },
  since,
  summary: "Gate 2: the PR is waiting for a human decision (no card in the feed)",
  read: [`osina pr view ${f.taskId}`, `osina pr diff ${f.taskId}`],
  decide: [d("pr.return", `osina pr return ${f.taskId} "<comments>"`), d("pr.approve", `osina pr approve ${f.taskId}`)],
})

/** Хвост принятой задачи — что ещё нужно сделать. */
const acceptedTailOutcome = (f: CliAttentionFacts, tail: CliAcceptedTail): Outcome => {
  const t = f.taskId
  switch (tail.kind) {
    // Веб — три ветки `mergeSetStep` (nextStep.ts): откат невозможен или
    // выключен — только «Закрыть без принятия»; откат отменён частично —
    // «Открыть откат»; иначе «Повторить» (откатить влитое) и «Открыть откат».
    case "revert_stopped": {
      const read = [`osina task view ${t}`, `osina pr view ${t}`]
      if (tail.revertOff === true || (tail.revertCode ?? null) !== null) {
        return {
          kind: "decision",
          action: "task.review.close",
          summary: `The task is accepted, but the PR set revert stopped halfway, and a revert ${tail.revertOff === true ? "is turned off on this server" : `cannot be made here (${tail.revertCode ?? ""})`}: what remains is closing the task without acceptance`,
          read,
          decide: [d("task.review.close", `osina task review close ${t}`)],
        }
      }
      if (tail.partial === true) {
        return {
          kind: "decision",
          action: "task.revert",
          summary: "The task is accepted, but its revert was cancelled partly: the task's code is already removed from part of the repositories; open the revert again",
          read,
          decide: [d("task.revert", `osina task revert ${t}`)],
        }
      }
      return {
        kind: "decision",
        action: "task.revert-merged",
        summary: "The task is accepted, but the PR set revert stopped halfway: the task's code is removed only from part of the repositories; retry reverting what is merged, or open a new revert",
        read,
        decide: [d("task.revert-merged", `osina task revert-merged ${t}`), d("task.revert", `osina task revert ${t}`)],
      }
    }
    case "unmerged":
      // Система уже влила PR, монитор ещё не увидел (E1): «Влить» здесь лишнее.
      if (tail.mergedBySystem === true) {
        return {
          kind: "working",
          action: null,
          refs: { prId: tail.prId },
          summary: "The task is accepted and its PR is merged on GitHub; the system is catching up (the tests PR, if any, is refreshed next)",
          read: [`osina task wait ${t}`],
          workingStage: null,
        }
      }
      if (tail.ciRed && !tail.conflict) {
        return {
          kind: "decision",
          action: "pr.return",
          refs: { prId: tail.prId },
          summary: "The task is accepted, but the PR is not merged: the PR checks are red; ask the Developer to fix them",
          read: [`osina pr view ${t}`],
          decide: [d("pr.return", `osina pr return ${t} --pr ${tail.prId} --fix-checks --closed-task-fix`)],
        }
      }
      return {
        kind: "decision",
        action: "pr.merge",
        refs: { prId: tail.prId },
        summary: tail.conflict
          ? "The task is accepted, but the PR conflicts with the main branch; “Merge” will ask to resolve the conflict"
          : "The task is accepted, but the PR is not merged into the main branch yet",
        read: [`osina pr view ${t}`],
        decide: [d("pr.merge", `osina pr merge ${t} --pr ${tail.prId}`)],
      }
    case "tests": {
      // Проверки PR тестов посчитаны без кода задачи (E1): после вливания кода
      // система сама подтягивает ветку тестов от свежей основной — ждать.
      if (tail.state === "ci_refreshing") {
        return {
          kind: "working",
          action: null,
          summary:
            "The task is accepted and its code is merged; the tests PR checks were red against the old main branch, so the system refreshes the tests PR from the new main and its checks run again on their own",
          read: [`osina task wait ${t}`],
          workingStage: null,
        }
      }
      const [main] = tail.actions
      // Действий нет и в вебе (рычаг автотестов выключен): делать нечего, только знать.
      if (main === undefined) {
        return {
          kind: "closed",
          action: null,
          closedAs: "accepted",
          summary: "The task is accepted; its autotests did not reach a PR, and this server has no action for that (autotests are turned off for re-runs)",
          read: [`osina task view ${t}`, `osina task log ${t}`],
        }
      }
      return {
        kind: "decision",
        action: main,
        summary:
          tail.state === "no_launch"
            ? "The task is accepted, but the autotests did not run (the project launch was not set up); run them again"
            : tail.state === "ci_before_code"
              ? "The task is accepted; the tests PR checks are red because the task's code is not merged yet — that is expected: once the code is merged, the system refreshes the tests PR and its checks run again on their own"
              : "The task is accepted, but the tests PR is not finished",
        read: [`osina task view ${t}`],
        decide: tail.actions.map((a) => d(a, `osina ${cliCommandOf(a)} ${t}`)),
      }
    }
    default:
      return assertNever(tail)
  }
}

/**
 * Гейт 1 нового круга держит открытый PR прошлого круга (Д17; веб — шаг
 * `gate1PrevRound` с кнопками «Влить» и «Закрыть без вливания»). Одобрить
 * договорённость сейчас нельзя — сервер откажет `previous-round-pr-open`,
 * поэтому `contract approve` не предлагается: сначала влить PR (самый поздний
 * — «Влить» по нему вливает набор по порядку) или закрыть PR прошлого круга.
 */
const prevRoundOutcome = (
  f: CliAttentionFacts,
  held: readonly CliPrevRoundPr[],
  last: CliPrevRoundPr,
  contractId: string | null,
  base: { readonly since: string; readonly messageSeq: number },
): Outcome => {
  const t = f.taskId
  const names = held.map((p) => (p.number === null ? cliShortId(p.prId) : `#${p.number}`)).join(", ")
  const one = held.length === 1
  return {
    ...base,
    kind: "gate",
    gateNo: 1,
    action: "pr.merge",
    refs: { contractId, prId: last.prId },
    summary: `Gate 1: the new contract waits, but the previous round ${one ? "PR" : "PRs"} ${names} ${one ? "is" : "are"} still open: merge ${one ? "it" : "them"} or close ${one ? "it" : "them"} first`,
    read: [`osina pr view ${t}`, `osina contract view ${t}`],
    decide: [
      // Не принятый на Гейте 2 PR вливается только с явным согласием (`--before-gate2`).
      d("pr.merge", `osina pr merge ${t} --pr ${last.prId}${last.gate2Approved ? "" : " --before-gate2"}`),
      d("task.close-round-prs", `osina task close-round-prs ${t}`),
    ],
  }
}

/** PR отката словами: «PR отката #12». */
const revertPrName = (r: CliRevertOpen): string => `the revert PR${r.number === null ? "" : ` #${r.number}`}`

/**
 * Открытый откат (Д22): у отката нет гейтов и ролей — только проверки PR
 * отката и решение человека «Влить откат» / «Отменить откат» (веб:
 * `revertCardActions`). Влить — тем же `pr merge`, что и в вебе (ручка
 * вливания PR), отменить — `task revert-cancel`, повторить открытие PR —
 * `task revert --retry`.
 */
const revertOpenOutcome = (f: CliAttentionFacts, r: CliRevertOpen, since: string | null): Outcome => {
  const t = f.taskId
  const pr = revertPrName(r)
  const refs = { prId: r.prId }
  const cancel = d("task.revert-cancel", `osina task revert-cancel ${t}`)
  const merge = d("pr.merge", `osina pr merge ${t} --pr ${r.prId}`)
  switch (r.state) {
    case "publishing":
      return { kind: "working", action: null, refs, since, summary: "The revert PR is being opened on GitHub; then its checks run, then a person decides: merge the revert or cancel it", read: [`osina task wait ${t}`], workingStage: null }
    case "busy":
      return { kind: "working", action: null, refs, since, summary: `The system is working on ${pr} (merging or closing it)`, read: [`osina task wait ${t}`], workingStage: null }
    case "checks-running":
      return { kind: "working", action: null, refs, since, summary: `${cap(pr)} is open and its checks are running; then a person decides: merge the revert or cancel it`, read: [`osina task wait ${t}`], workingStage: null }
    case "publish-failed":
      return {
        kind: "failure",
        action: "task.revert",
        refs,
        since,
        summary: "The revert PR did not open on GitHub: retry opening it or cancel the revert",
        read: [`osina task view ${t}`],
        decide: [d("task.revert", `osina task revert ${t} --retry`), cancel],
      }
    case "checks-failed":
      return {
        kind: "decision",
        action: null,
        refs,
        since,
        summary: `The checks of ${pr} failed: the revert is not merged. A person looks at the checks on GitHub (the revert can be merged there once they pass) or cancels the revert`,
        read: [`osina pr view ${t}`],
        decide: [cancel],
      }
    case "ready":
      if (r.manual) {
        return {
          kind: "decision",
          action: null,
          refs,
          since,
          summary: `${cap(pr)} is open; the project merges by hand: a person merges it on GitHub or cancels the revert`,
          read: [`osina pr view ${t}`],
          decide: [cancel],
        }
      }
      return {
        kind: "decision",
        action: "pr.merge",
        refs,
        since,
        summary: `${cap(pr)} is ready: a person decides whether to merge the revert (it removes the task's changes from the main branch) or to cancel it`,
        read: [`osina pr view ${t}`],
        decide: [merge, cancel],
      }
    default:
      return assertNever(r.state)
  }
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** Что ответить на открытую блокирующую карточку. */
const cardOutcome =(card: CliAttentionCard, f: CliAttentionFacts): Outcome => {
  const t = f.taskId
  const p = rec(card.payload)
  const base = { since: card.createdAt, messageSeq: card.seq }
  const logFrom = `osina task log ${t} --after ${card.seq - 1}`
  switch (card.messageKind) {
    case "question": {
      const qs = cliQuestionsOf(card.payload)
      return {
        ...base,
        kind: "question",
        action: "task.say",
        summary: `The Manager asked ${qs.length === 1 ? "a question" : `${qs.length} questions`} (entry ${card.seq})`,
        questions: qs,
        // Ответ уходит в прогон КАРТОЧКИ (как у веба, `replyTargetRun`).
        runId: card.runId,
        read: [logFrom],
        decide: [d("task.answer", answerCommand(t, qs))],
      }
    }
    case "gate-request": {
      const gateNo = gateNoOf(card.payload)
      const contractId = str(p.contractId)
      const prId = str(p.prId)
      switch (gateNo) {
        case 1: {
          // PR прошлого круга открыт — сервер откажет в одобрении
          // (`previous-round-pr-open`): сначала влить или закрыть его (Д17).
          const held = f.prevRoundOpenPrs ?? []
          const last = held.at(-1)
          if (last !== undefined) return prevRoundOutcome(f, held, last, contractId, base)
          // Договорённость и PR определяет сама задача (программа берёт их из
          // refs «что нужно», а --expect их закрепляет) — лишних флагов в
          // подсказке нет (оценка 4, п. 10).
          return {
            ...base,
            kind: "gate",
            gateNo,
            action: "contract.approve",
            refs: { contractId },
            summary: "Gate 1: the contract is waiting for a human decision",
            read: [`osina contract view ${t}`],
            decide: [d("contract.return", `osina contract return ${t} "<comments>"`), d("contract.approve", `osina contract approve ${t}`)],
          }
        }
        case 2: {
          return {
            ...base,
            kind: "gate",
            gateNo,
            action: "pr.approve",
            refs: { prId },
            summary: "Gate 2: the PR is waiting for a human decision",
            read: [`osina pr view ${t}`, `osina pr diff ${t}`],
            decide: [d("pr.return", `osina pr return ${t} "<comments>"`), d("pr.approve", `osina pr approve ${t}`)],
          }
        }
        case 3:
          // Решение по каждому критерию включено: общие «Замечания» сервер
          // отвергает, решения по критериям — в браузере или --decide.
          return {
            ...base,
            kind: "gate",
            gateNo,
            action: "check.approve",
            refs: { contractId },
            summary: f.gate3PerCriterion
              ? "Gate 3: the QA check result is waiting for a human decision (per criterion: check decide)"
              : "Gate 3: the QA check result is waiting for a human decision",
            read: [`osina check view ${t}`],
            decide: f.gate3PerCriterion
              ? [d("check.decide", `osina check decide ${t} "<what to fix>" --decide <criterion>=fix`), d("check.approve", `osina check approve ${t}`)]
              : [d("check.return", `osina check return ${t} "<comments>"`), d("check.approve", `osina check approve ${t}`)],
          }
        case 4: {
          if (f.coverageHold !== null) return coverageHoldOutcome(f, f.coverageHold, base)
          // Что веб показывает на Гейте 4 рядом с «Сошлось» (живой проход r20,
          // E1/E2): AQA не дала вердикта — «Запустить AQA заново»
          // (`nextStep.gate4NoVerdict`); покрытие ниже полного — карточка
          // покрытия (решения по критериям — только в браузере); красные
          // проверки PR тестов до вливания кода — ожидаемы.
          const noVerdict = p.noVerdict === true
          const cov = f.gate4Coverage ?? null
          const partial = cov !== null && cov.total > 0 && cov.covered < cov.total
          // Большая часть непокрытого — «не распознано»: тесты прошли, но вывод
          // команды тестов не поимённый — голое «0 of 7» читалось бы как «тестов нет».
          const unrecognized = partial && (cov.unrecognized ?? 0) * 2 > cov.total - cov.covered
          const notes = [
            ...(noVerdict ? ["AQA gave no verdict on the criteria, so there is nothing to accept yet: run AQA again"] : []),
            ...(partial && !unrecognized ? [`autotest coverage: ${cov.covered} of ${cov.total} criteria`] : []),
            ...(unrecognized
              ? [
                  `autotest coverage not confirmed (${cov.covered} of ${cov.total} criteria): the tests ran green, but the project's test command does not show which tests passed, so no tests PR is opened — check the criteria yourself`,
                ]
              : []),
            ...(partial && cov.undecided > 0 ? ["uncovered criteria can be left as is or promised “I will do…”: osina task coverage decide"] : []),
            ...(f.testsPrRedBeforeCode === true
              ? ["the tests PR checks are red because the task's code is not merged yet — expected: after acceptance merges the code, they run again on their own"]
              : []),
          ]
          return {
            ...base,
            kind: "gate",
            gateNo,
            action: noVerdict ? "task.aqa" : "task.approve",
            refs: { contractId },
            summary: ["Gate 4: compare the result with the contract and accept the task", ...notes].join("; "),
            read: [`osina task view ${t}`, `osina contract view ${t}`, ...(partial ? [`osina task coverage view ${t}`] : [])],
            decide: [
              ...(noVerdict ? [d("task.aqa", `osina task aqa ${t}`)] : []),
              ...(partial && (cov?.undecided ?? 0) > 0
                ? [
                    d("task.coverage.decide", `osina task coverage decide ${t} --criterion <id> --leave`),
                    d("task.coverage.decide", `osina task coverage decide ${t} --criterion <id> --will-do "<what you will do>"`),
                  ]
                : []),
              d("task.return", `osina task return ${t} "<what did not match>"`),
              d("task.approve", `osina task approve ${t}`),
            ],
          }
        }
        // Номера гейта нет — какой гейт, не знает и программа: решить по
        // карточке может только человек, увидев её (прочитать её можно здесь).
        case null:
          return { ...base, kind: "needs-human-unknown", action: null, summary: "A gate card without a gate number: this version cannot tell which gate it is; read the card, a person decides in the browser", read: [logFrom, `osina task view ${t}`] }
        default:
          return assertNever(gateNo)
      }
    }
    case "check-questions":
      return {
        ...base,
        kind: "check-questions",
        action: "contract.answer",
        refs: { contractId: str(p.contractId) },
        questions: cliQuestionsOf(card.payload),
        summary: "The Manager asks about the data and environment for the check; the Developer is waiting for the answer",
        read: [`osina contract view ${t}`],
        decide: [d("contract.answer", `osina contract answer ${t} --answer 1="<answer>"`), d("contract.answer", `osina contract answer ${t} --skip`)],
      }
    case "ssh-command-request":
      return {
        ...base,
        kind: "decision",
        action: "task.ssh-request.approve",
        refs: { requestId: card.refId ?? str(p.requestId) },
        summary: "A role asks to run a command on a remote host (SSH)",
        detail: str(p.serverLabel),
        sshCommand: sshCommandOf(p),
        read: [logFrom],
        decide: [d("task.ssh-request.deny", `osina task ssh-request deny ${t} "<why>"`), d("task.ssh-request.approve", `osina task ssh-request approve ${t}`)],
      }
    case "conflict-request":
      return {
        ...base,
        kind: "decision",
        action: "task.conflict.approve",
        refs: { resolutionId: card.refId ?? str(p.resolutionId) },
        summary: "Branches diverged: the role's decision on the conflicting files is waiting for approval",
        read: [logFrom],
        // Все три кнопки карточки (оценка 4, п. 1): вернуть роли, отдать
        // Разработчику, согласиться — «отправить назад» первыми.
        decide: [
          d("task.conflict.return", `osina task conflict return ${t} "<comments>"`),
          d("task.conflict.to-developer", `osina task conflict to-developer ${t} "<instruction>"`),
          d("task.conflict.approve", `osina task conflict approve ${t}`),
        ],
      }
    case "qa-seeds":
      return {
        ...base,
        kind: "decision",
        action: "task.qa-seeds.confirm",
        refs: { contractId: str(p.contractId) },
        summary: "QA is waiting for confirmation that the check data exists on the test server",
        read: [logFrom],
        decide: [
          d("task.qa-seeds.confirm", `osina task qa-seeds confirm ${t}`),
          d("task.qa-seeds.skip", `osina task qa-seeds skip ${t}`),
          d("task.qa-seeds.report-missing", `osina task qa-seeds report-missing ${t} --seed "<what is missing>"`),
        ],
      }
    case "program-drift": {
      const program = str(p.programId) ?? "<program>"
      return {
        ...base,
        kind: "decision",
        action: "task.program-drift.add",
        summary: "The Developer changed a program outside the contract",
        read: [logFrom],
        decide: [d("task.program-drift.add", `osina task program-drift add ${t} --program ${program}`), d("task.program-drift.keep", `osina task program-drift keep ${t} --program ${program}`)],
      }
    }
    case "repo-unpublished": {
      const repo = str(p.repositoryId) ?? "<repository>"
      return {
        ...base,
        kind: "decision",
        action: "task.repo-unpublished.keep",
        summary: "Changes in an additional repository will not be published",
        read: [logFrom],
        decide: [d("task.repo-unpublished.keep", `osina task repo-unpublished keep ${t} --repo ${repo}`), d("task.repo-unpublished.discard", `osina task repo-unpublished discard ${t} --repo ${repo}`)],
      }
    }
    case "pr-set-close-failed":
      return { ...base, kind: "decision", action: "task.close-prs", summary: "GitHub did not close some PRs of the closed task", read: [`osina pr view ${t}`], decide: [d("task.close-prs", `osina task close-prs ${t}`)] }
    // Справочные записи ответа не ждут (`CARD_CLASS` — info): прочитать, и всё.
    case "tool-trace":
    case "stage-note":
    case "verdict":
    case "artifact":
    case "role-report":
    case "onboarding-card":
      return { ...base, kind: "working", action: null, summary: "A feed entry for reading; it needs no answer", read: [logFrom, `osina task wait ${t}`], workingStage: null }
    default:
      return assertNever(card.messageKind)
  }
}

/** Сбой последнего прогона: по карточке «Что случилось». */
const failureOutcome = (f: CliAttentionFacts, run: CliAttentionRun): Outcome => {
  const t = f.taskId
  const view = `osina failure view ${t}`
  const check = f.failedCheck ?? null
  // Упала проверка без карточки — повтор запускает ту же проверку (Д25).
  const bareVia = cliFailureRetryVia(null, check)
  const bareStep = check === null ? "A step failed" : `The “${stepTitleOf(check)}” step failed`
  if (f.triage === null) {
    return { kind: "failure", action: bareVia, retryVia: bareVia, summary: `${bareStep} (failure triage is turned off on the server); retry the step`, read: [], decide: [d(bareVia, `osina failure retry ${t}`)], since: run.createdAt }
  }
  const card = f.triage.card
  if (card === null) {
    return f.triage.startable
      ? { kind: "failure", action: "failure.triage", retryVia: bareVia, summary: "A step failed; there is no “What happened” card yet; you can investigate", read: [view], decide: [d("failure.triage", `osina failure triage ${t}`)], since: run.createdAt }
      : { kind: "failure", action: bareVia, retryVia: bareVia, summary: `${bareStep}; retry the step`, read: [view], decide: [d(bareVia, `osina failure retry ${t}`)], since: run.createdAt }
  }
  const status = card.status ?? "done"
  switch (status) {
    case "running":
      return { kind: "working", action: null, summary: "A step failed; the system is working out what happened (up to two minutes)", read: [`osina task wait ${t}`], workingStage: "triage" }
    case "done":
    case "failed":
      break
    default:
      return assertNever(status)
  }
  // Уровень и исход — по ГЛАВНОЙ кнопке карточки (первой, как
  // `triageNextStepButton` в вебе): главная браузерная — исход «нужен браузер».
  const main = card.buttons[0]
  const refs = { triageId: card.triageId }
  const step = stepTitleOf(card.stepKind)
  // КАРТОЧКА БЕЗ СВОИХ КНОПОК (Д26): у проверок (QA, AQA, подъём превью) свои
  // кнопки живут не в карточке, а в панели «Следующий шаг» («Запустить AQA»,
  // «Запустить QA»); у остальных шагов — «Повторить» в шапке. Чинить ключ в
  // браузере тут нечего — честно: «чья проблема» и повтор шага.
  if (main === undefined) {
    const via = cliFailureRetryVia(card.stepKind, check)
    if (card.retry === "no") {
      return { kind: "needs-browser", action: null, level: null, refs, summary: `Failure at the “${step}” step: ${OWNER_SUMMARY[card.owner]}; a retry would most likely fail the same way, so a person decides in the browser`, detail: card.summary ?? null, read: [view], since: run.createdAt }
    }
    const later = card.retry === "after" && card.resetsAt !== null
    return {
      kind: "failure",
      action: via,
      retryVia: via,
      refs,
      summary: `Failure at the “${step}” step: ${OWNER_SUMMARY[card.owner]}; ${later ? `retry the step after ${card.resetsAt}` : "retry the step"}`,
      detail: card.summary ?? null,
      read: [view],
      decide: [d(via, `osina failure retry ${t}`)],
      since: run.createdAt,
    }
  }
  const vendor = f.aiVendor ?? "anthropic"
  const mainAction = cliTriageButtonAction(main, card.stepKind, vendor)
  const level = mainAction === null ? null : cliActionLevel(mainAction)
  const keyFix = main === "open_project_key" || main === "open_personal_key" || main === "open_github_access"
  if (level === null) {
    return {
      kind: "needs-browser",
      action: null,
      level: null,
      refs,
      summary: keyFix
        ? `Failure at the “${stepTitleOf(card.stepKind)}” step: the OpenAI key or the ChatGPT sign-in needs fixing; the person does it in the browser (Settings, or the project settings), then retries the step`
        : `Failure at the “${stepTitleOf(card.stepKind)}” step: its main button has no command in this version (browser)`,
      detail: card.summary,
      read: [view],
      since: run.createdAt,
    }
  }
  const retries = card.buttons.some((b) => b === "retry_as_is" || b === "retry_after" || b === "restart_task")
  return {
    kind: "failure",
    action: mainAction,
    level,
    refs,
    ...(retries ? { retryVia: cliFailureRetryVia(card.stepKind, check) } : {}),
    summary: keyFix
      ? `Failure at the “${stepTitleOf(card.stepKind)}” step: a key needs fixing; the person gives a working key as a file, then retry the step`
      : `Failure at the “${stepTitleOf(card.stepKind)}” step`,
    detail: card.summary,
    read: [view],
    decide: card.buttons.flatMap((b) => failureButtonCommand(b, card.stepKind, t, f.projectId, vendor)),
    since: run.createdAt,
  }
}

/**
 * Прогон остановил человек (Д20): это не сбой — карточки сбоя нет, повторять
 * нечего. Продолжить — написать в ленту, что делать дальше; у стадии
 * конвейера — ещё и повтор остановленного шага (как «Повторить» в вебе).
 */
const stoppedOutcome = (f: CliAttentionFacts, base: { readonly since: string | null; readonly messageSeq?: number | null }, pipeline = false): Outcome => {
  const t = f.taskId
  // Остановленная проверка повторяется запуском той же проверки (Д25).
  const via = cliFailureRetryVia(null, f.failedCheck ?? null)
  return {
    ...base,
    kind: "reply",
    action: "task.say",
    summary: pipeline ? "The task is stopped by a person; to continue, write what to do next or repeat the stopped step" : "The task is stopped by a person; to continue, write what to do next",
    read: [`osina task log ${t}`],
    ...(pipeline ? { retryVia: via } : {}),
    decide: [d("task.say", `osina task say ${t} "<what to do next>"`), ...(pipeline ? [d(via, `osina failure retry ${t}`)] : [])],
  }
}

/** Команда кнопки быстрого действия роли — та же ручка, что у кнопки веба. ИСЧЕРПЫВАЮЩЕ. */
const quickActionCommand = (kind: OnboardingQuickAction["kind"], f: CliAttentionFacts): readonly Decide[] => {
  const p = f.projectId
  const run = f.run === null ? "" : ` --run ${f.run.id}`
  switch (kind) {
    // Готовый ответ — реплика (`task.say` уже в списке); «Паспорт» — чтение.
    case "reply":
    case "open_passport":
      return []
    // Веб прячет «Проверить запуск», если проект проверяется не в нашем превью (`quickActionsFor`).
    case "launch_check":
      return f.launchCheckAllowed === false ? [] : [d("project.launch.check", `osina project launch check --project ${p}`)]
    case "create_task":
      return [d("task.create", `osina task create --project ${p} --title "<title from the card>" --brief "<text from the card>"`)]
    // Прогон разговора — как у кнопки веба: «Паспорт подтверждён» ляжет в его ленту.
    case "confirm_passport":
      return [d("project.passport.confirm", `osina project passport confirm --project ${p}${run}`)]
    case "refresh_workspace":
      return [d("project.refresh", `osina project refresh ${p}${run}`)]
    default:
      return assertNever(kind)
  }
}

/**
 * Разговор с ролью чата (Д1, Д7, Д9). Ответ роли, предложение передать
 * Менеджеру и повтор после сбоя — реплика в ленту (`task.say`, уровень
 * «работа»): это не решение человека, договорённость всё равно идёт через
 * Гейт 1. Кнопки быстрых действий — та же ручка, что у кнопки веба: проверка
 * запуска, новая задача (заголовок и текст — из карточки в ленте), «Всё
 * верно» (решение человека: `who` — `human-decision`), обновление копии;
 * «Паспорт» — чтение. Нажатие остаётся выбором человека: команды — варианты,
 * а не поручение агенту.
 */
const chatOutcome = (f: CliAttentionFacts, tail: CliChatTail): Outcome => {
  const t = f.taskId
  const base = { since: tail.createdAt, messageSeq: tail.seq }
  const logFrom = `osina task log ${t} --after ${Math.max(0, tail.seq - 1)}`
  switch (tail.kind) {
    case "starting":
      // Разговор онбординга ведёт своя роль, а не Ассистент.
      return f.mode === "onboarding"
        ? { kind: "working", action: null, summary: "The role is about to answer the latest message", read: [`osina task wait ${t}`], workingStage: null }
        : { kind: "working", action: null, summary: "The Assistant is about to answer the latest message", read: [`osina task wait ${t}`], workingStage: "assistant" }
    case "reply":
      return {
        ...base,
        kind: "reply",
        action: "task.say",
        summary: `The ${stageTitle(tail.stageKind)} answered and waits for a reply (you may answer it)`,
        read: [logFrom],
        decide: [d("task.say", `osina task say ${t} "<message>"`)],
      }
    case "handoff-offer":
      return {
        ...base,
        kind: "reply",
        action: "task.say",
        summary: "The Assistant offers to hand the task to the Manager and waits for a reply (you may answer it); “yes” hands it over (the contract still goes through Gate 1)",
        read: [logFrom],
        decide: [d("task.say", `osina task say ${t} "yes"`), d("task.say", `osina task say ${t} "<message>"`)],
      }
    case "actions":
      if (tail.actions.every((k) => k === "reply")) {
        return {
          ...base,
          kind: "reply",
          action: "task.say",
          summary: "The Assistant offers ready answers (buttons) and waits for a reply (you may answer it with one of them or your own words)",
          read: [logFrom],
          decide: [d("task.say", `osina task say ${t} "<message>"`)],
        }
      }
      return {
        ...base,
        kind: "reply",
        action: "task.say",
        summary: `The ${f.mode === "onboarding" ? "role" : "Assistant"} offers buttons (${[...new Set(tail.actions)].join(", ")}) and waits; each button has a command below (its text is in the card in the feed); pressing one is the person's choice`,
        read: [logFrom, ...(tail.actions.includes("open_passport") ? [`osina project passport view --project ${f.projectId}`] : [])],
        decide: [d("task.say", `osina task say ${t} "<message>"`), ...[...new Set(tail.actions)].flatMap((k) => quickActionCommand(k, f))],
      }
    case "failed":
      if (f.run?.stoppedByHuman === true) return stoppedOutcome(f, base)
      return {
        ...base,
        kind: "failure",
        action: "task.say",
        retryVia: "task.say",
        summary: `The ${stageTitle(tail.stageKind)} failed while answering; to retry, write the last message again`,
        detail: tail.reason,
        read: [logFrom],
        decide: [d("task.say", `osina task say ${t} "<your last message again>"`)],
      }
    default:
      return assertNever(tail)
  }
}

/**
 * ХОД РОЛИ ЧАТА ЗАВИС (живой проход r14, Д27): запись хода «идёт» дольше срока
 * одного хода — срок обрывает ход сам, значит, ход не идёт. «Идёт работа»
 * здесь была бы вечной: агенту — остановить ход и написать снова.
 */
const stuckTurnOutcome = (f: CliAttentionFacts, run: CliAttentionRun): Outcome => {
  const t = f.taskId
  return {
    kind: "failure",
    action: "task.stop",
    summary: `The ${stageTitle(run.liveStage)}'s turn has been running longer than the turn limit (${Math.round(CLI_CHAT_TURN_LIMIT_MS / 60_000)} min); it is probably stuck. Stop it, then write the last message again`,
    read: [`osina task log ${t}`],
    decide: [d("task.stop", `osina task stop ${t}`), d("task.say", `osina task say ${t} "<your last message again>"`)],
    since: run.createdAt,
  }
}

/** Ответ по статусу прогона, когда открытых карточек нет. ИСЧЕРПЫВАЮЩЕ по `RunStatus`. */
const runOutcome = (f: CliAttentionFacts, run: CliAttentionRun): Outcome => {
  const t = f.taskId
  const working = (why: string): Outcome => ({
    kind: "working",
    action: null,
    summary: why,
    read: [`osina task wait ${t}`],
    workingStage: run.liveStage,
  })
  switch (run.status) {
    case "queued":
      if (run.parked === "budget") {
        return {
          kind: "budget",
          action: "task.budget-extend",
          summary: "Paused: the task has spent its share of the spend cap",
          read: [`osina task view ${t}`],
          decide: [d("task.budget-extend", `osina task budget-extend ${t}`), d("task.stop", `osina task stop ${t}`)],
          since: run.createdAt,
        }
      }
      return working(run.parked === "slot" ? "Waiting for a free slot; it will continue on its own" : "Queued")
    case "running":
      return working(`Working: ${stageTitle(run.liveStage)}`)
    case "failed":
      if (run.waitsStaging) return working("Waiting for deployment to the test environment")
      return run.stoppedByHuman === true ? stoppedOutcome(f, { since: run.createdAt }, true) : failureOutcome(f, run)
    case "preview_ready":
      return { kind: "needs-browser", action: null, summary: "The preview is ready; look at it yourself", read: [], since: run.createdAt }
    case "awaiting_approval":
    case "done":
      if (run.awaitsAcceptance) {
        return {
          kind: "decision",
          action: "project.launch.confirm",
          summary: "The project conversation is waiting for a decision on the “Launch” / “Acceptance” step",
          read: [`osina ${cliCommandOf("project.launch.view")} --project ${f.projectId}`],
          decide: [
            d("project.launch.confirm", `osina ${cliCommandOf("project.launch.confirm")} --project ${f.projectId}`),
            d("project.launch.decline", `osina ${cliCommandOf("project.launch.decline")} --project ${f.projectId}`),
          ],
          since: run.createdAt,
        }
      }
      if (run.awaitsSetup) return setupOutcome(f, run.createdAt)
      if (run.liveStage !== null) return run.liveStageOverdue === true ? stuckTurnOutcome(f, run) : working(`Working: ${stageTitle(run.liveStage)}`)
      if (f.gate2Open !== null) return gate2NoCardOutcome(f, f.gate2Open.prId, run.createdAt)
      // Человек написал после круга, и роль чата ответила, упала или вот-вот начнёт.
      if (run.chat !== undefined && run.chat !== null) return chatOutcome(f, run.chat)
      // Разговорные задачи: роль ответила и ждёт реплики человека.
      if (f.mode === "session" || f.mode === "onboarding") {
        return {
          kind: "reply",
          action: "task.say",
          summary: "The role answered and waits for a reply (you may answer it)",
          read: [`osina task log ${t}`],
          decide: [d("task.say", `osina task say ${t} "<message>"`)],
          since: run.createdAt,
        }
      }
      // Работа сделана без PR: у проекта нет репозитория на GitHub (Д8).
      if (f.doneWithoutGithub === true && run.status === "done") {
        return {
          kind: "reply",
          action: "task.say",
          summary:
            "The work is done and moved to the project's main copy; no PR: the project has no GitHub repository, so the PR gates do not apply. " +
            "You may write to the task feed; to get PRs, a person binds a repository (osina project set --repo, a settings key)",
          read: [`osina project code ls --project ${f.projectId}`, `osina task log ${t}`],
          decide: [d("task.say", `osina task say ${t} "<message>"`)],
          since: run.createdAt,
        }
      }
      return { kind: "needs-human-unknown", action: null, summary: "The round's work ended, and this version did not recognise the next step", read: [], since: run.createdAt }
    case "idle":
      // Фаза разговора: статус прогона не меняется, пока роль чата отвечает (Д9).
      if (run.liveStage !== null) return run.liveStageOverdue === true ? stuckTurnOutcome(f, run) : working(`Working: ${stageTitle(run.liveStage)}`)
      if (run.stoppedByHuman === true) return stoppedOutcome(f, { since: run.createdAt })
      if (run.chat !== undefined && run.chat !== null) return chatOutcome(f, run.chat)
      return { kind: "needs-human-unknown", action: null, summary: "The run is idle", read: [], since: run.createdAt }
    default:
      return assertNever(run.status)
  }
}

/**
 * «Настройте, где проверять» (`setup_required`): сохранить последнюю прошедшую
 * проверку тестового окружения стендом (ключ «настройки») или сказать «этот
 * проект не проверяем» (решение человека). После любого из двух ждавшие задачи
 * продолжаются сами. Сам запуск у нас — шаг «Запуск» (`project launch view`).
 */
const setupOutcome = (f: CliAttentionFacts, since: string | null): Outcome => {
  const p = f.projectId
  const read = [`osina project check-setup view --project ${p}`, `osina project launch view --project ${p}`]
  // Блокировку «где проверять» на стенде выключили: держать задачу нечему — повторить проверку.
  if (f.checkSetupBlock === false) {
    return {
      kind: "decision",
      action: f.stopCheck === "aqa" ? "task.aqa" : "task.qa",
      summary: "The check waited for “Where to check”, but that hold is turned off on this server now: retry the check",
      read: [`osina task view ${f.taskId}`],
      decide: [f.stopCheck === "aqa" ? d("task.aqa", `osina task aqa ${f.taskId} --external`) : d("task.qa", `osina task qa ${f.taskId} --external`)],
      since,
    }
  }
  const refuse = d("project.check-setup.refuse", `osina project check-setup refuse --project ${p}`)
  if (f.standCheckOk === false) {
    return {
      kind: "decision",
      action: "project.check-setup.refuse",
      summary:
        "Nowhere to check this task: there is no passed test-environment check to save as the stand. Set up the launch here (project launch view), or check the test environment in the browser (Passport → “Where to check”), or mark the project as not checked by a person",
      read,
      decide: [refuse],
      since,
    }
  }
  return {
    kind: "decision",
    action: "project.check-setup.stand",
    summary:
      "Nowhere to check this task: set up “Where to check” — save the latest passed test-environment check as the stand, or mark the project as not checked by a person; then the waiting tasks continue on their own",
    read,
    decide: [d("project.check-setup.stand", `osina project check-setup stand --project ${p}`), refuse],
    since,
  }
}

/**
 * Способ «Проверяю сам»: версия на стенде человека (`self_check_ready`), а
 * карточки «Проверьте на своём стенде» сейчас нет — человек проверяет у себя
 * и отмечает критерии «Сошлось» (id критериев — в `contract view --json`).
 */
const selfCheckReadyOutcome = (f: CliAttentionFacts, since: string | null): Outcome => ({
  kind: "decision",
  action: "task.criterion.human-check",
  summary: "The version is on the person's own environment: the person checks each criterion there and marks the matching ones “Matches”",
  read: [`osina contract view ${f.taskId} --json`, `osina task view ${f.taskId}`],
  decide: [d("task.criterion.human-check", `osina task criterion human-check ${f.taskId} --criterion <id>`)],
  since,
})

/**
 * Проверка остановилась на стороне владельца проекта (выкладка, превью, доступ,
 * ключ GitHub): починить это можно только там, у владельца; потом — «Повторить
 * проверку» (`--external`, как кнопка веба), при части отметок — «Принять без
 * проверки», у способа «Проверяю сам» — «Не ждать, проверю сам», у «выкладка
 * не пришла» — дольше ждать выкладку (настройка проекта).
 */
const ownerSideOutcome = (f: CliAttentionFacts, code: string, since: string | null, lead = `The check is waiting for a fix on the project owner's side: ${stopWordOf(code)}. Fix it there, then retry the check`): Outcome => {
  const t = f.taskId
  const self = f.selfCheck === true
  // «Проверить выкладку снова» способа «Проверяю сам» — те же автотесты с `--external`.
  const check: CliFailedCheck = self ? "aqa" : (f.stopCheck ?? "qa")
  const retry = d(check === "aqa" ? "task.aqa" : "task.qa", `osina task ${check} ${t} --external`)
  const notWait = self && (SELF_CHECK_NOT_WAITING_FROM as readonly string[]).includes(code)
  const unverified = (ACCEPT_UNVERIFIED_STOP_CODES as readonly string[]).includes(code)
  return {
    kind: "decision",
    action: retry.action,
    summary: `${lead}${unverified ? ", or accept without the check" : ""}${notWait ? ", or stop waiting and check it yourself" : ""}`,
    read: [`osina task view ${t}`],
    decide: [
      retry,
      ...(notWait ? [d("task.external-wait-cancel", `osina task external-wait-cancel ${t}`)] : []),
      ...(unverified ? [d("task.approve", `osina task approve ${t} --unverified`)] : []),
      ...(code === "staging_not_updated" ? [d("project.acceptance.staging-wait", `osina project acceptance staging-wait --project ${f.projectId} --minutes <minutes>`)] : []),
    ],
    since,
  }
}

const stopOutcome = (f: CliAttentionFacts, code: string, run: CliAttentionRun | null): Outcome | null => {
  const cls = stopClassOf(code)
  const since = run?.createdAt ?? null
  if (cls === null) return { kind: "needs-human-unknown", action: null, summary: "The task check stopped with a mark this version does not know; open the task in the browser", read: [], since }
  switch (cls) {
    case "working":
      return null
    case "browser":
      // Команда запуска тестов задаётся ключом «настройки» (Д14), не браузером:
      // сохранили — AQA, ждавшая её, продолжит сама.
      if (code === "aqa_no_test_command") {
        const repo = f.aqaTestRepository ?? null
        return {
          kind: "decision",
          action: "project.repo.test-command",
          summary: `AQA is waiting for the test run command of the ${repo === null ? "project's main repository" : (repo.fullName ?? null) === null ? "repository in the command" : "repository named in detail"}; once it is set, AQA continues on its own (a settings key: it changes who checks)`,
          detail: repo?.fullName ?? null,
          read: [`osina project repo list --project ${f.projectId}`],
          decide: [d("project.repo.test-command", `osina project repo test-command${repo === null ? "" : ` ${repo.id}`} --project ${f.projectId} --command "<test command>"`)],
          since,
        }
      }
      if (code === "setup_required") return setupOutcome(f, since)
      if (code === "self_check_ready") return selfCheckReadyOutcome(f, since)
      return ownerSideOutcome(f, code, since)
    case "decision": {
      // «Проверяю сам»: у остановки ожидания веб даёт «Проверить выкладку снова»
      // и «Не ждать» (`SELF_CHECK_RETRY_FROM` / `SELF_CHECK_NOT_WAITING_FROM`).
      if (f.selfCheck === true && (SELF_CHECK_NOT_WAITING_FROM as readonly string[]).includes(code)) {
        return ownerSideOutcome(f, code, since, `The check stopped: ${stopWordOf(code)}. Retry the check`)
      }
      const unverified = (ACCEPT_UNVERIFIED_STOP_CODES as readonly string[]).includes(code)
      return {
        kind: "decision",
        action: unverified ? "task.approve" : null,
        summary: `The check stopped: ${stopWordOf(code)}. A human decision is needed: retry, return, or accept without a check`,
        read: [`osina task view ${f.taskId}`],
        decide: unverified ? [d("task.approve", `osina task approve ${f.taskId} --unverified`)] : [],
        since,
      }
    }
    default:
      return assertNever(cls)
  }
}

/**
 * Текст «Вернуть Менеджеру» после влитого отката — тот же смысл, что у веба
 * (`nextStep.revertedComment`): код задачи убран из ветки, нужен новый круг.
 */
export const CLI_REVERTED_RETURN_TEXT =
  "This task's merge was reverted: the task's code is no longer in the merge branch. A new round from the merge branch is needed."

/**
 * Задача без прогонов. «Запустить» (▶ в вебе) — только у той, что сервер
 * отметит к запуску (`claimTasksForStart`): взята из трекера, там не закрыта,
 * запуск ещё не отмечен. Отмечен — запуск идёт; закрыта в трекере — запускать
 * нечего.
 */
const runlessOutcome = (f: CliAttentionFacts): Outcome => {
  const t = f.taskId
  const source = f.importSource ?? null
  if (source === null) return { kind: "needs-human-unknown", action: null, summary: "The task has no runs yet and was not taken from a tracker", read: [`osina task view ${t}`] }
  if (f.importClosed === true) return { kind: "closed", action: null, summary: `The task was taken from ${source}, and the issue is closed there: there is nothing to start`, read: [`osina task view ${t}`] }
  if (f.startPending === true) return { kind: "working", action: null, summary: "The task is starting: the Manager takes it", read: [`osina task wait ${t}`], workingStage: null }
  return {
    kind: "decision",
    action: "task.start",
    summary: `The task was taken from ${source} and has not started yet: start it, and the Manager takes it`,
    read: [`osina task view ${t}`],
    decide: [d("task.start", `osina task start ${t}`)],
  }
}

/** Главный разбор: что задаче нужно сейчас. */
const outcomeOf = (f: CliAttentionFacts, blocking: readonly CliAttentionCard[]): Outcome => {
  const t = f.taskId
  const run = f.run
  const live = run !== null && (run.status === "running" || run.status === "queued")
  // Открытый откат ждёт своего — даже у принятой (закрытой) задачи (Д22).
  const revert = f.revertOpen ?? null
  if (revert !== null && !live) return revertOpenOutcome(f, revert, run?.createdAt ?? null)
  if (f.closedAs !== null && !live) {
    if (f.closedAs === "accepted" && f.acceptedTail !== null) return acceptedTailOutcome(f, f.acceptedTail)
    const how = f.closedAs === "accepted" ? "accepted" : f.closedAs === "reverted" ? "reverted" : "closed without acceptance"
    return { kind: "closed", action: null, closedAs: f.closedAs, summary: `The task is ${how}`, read: [`osina task view ${t}`] }
  }
  if (run === null) return runlessOutcome(f)
  if (f.revertPending) {
    return {
      kind: "decision",
      action: "task.revert-close",
      summary: "The revert is merged: return the task to the Manager (new round) or close it",
      read: [`osina task view ${t}`],
      // «Вернуть Менеджеру» веба — Гейт 4 «не сошлось» с готовым текстом (Д23).
      decide: [d("task.return", `osina task return ${t} "${CLI_REVERTED_RETURN_TEXT}"`), d("task.revert-close", `osina task revert-close ${t}`)],
      since: run.createdAt,
    }
  }
  // Команда на сервере и спор веток ждут человека даже при идущей стадии
  // (роль стоит в ожидании ответа); остальные карточки — когда никто не работает.
  const holdsStage = (c: CliAttentionCard): boolean => c.messageKind === "ssh-command-request" || c.messageKind === "conflict-request"
  // Карточка Гейта 4 не ждёт человека, пока у задачи идёт или стоит в очереди
  // прогон (живой проход r20, E3): между двумя заходами AQA стадии нет ни
  // одной, но система уже начинает следующий заход, и «Сошлось» веб в это
  // время прячет (разбор 15.10, О-5). Иначе `task wait` будил человека на
  // гейт, по которому решать ещё рано.
  const gate4WhileLive = (c: CliAttentionCard): boolean => live && c.messageKind === "gate-request" && gateNoOf(c.payload) === 4
  const first = blocking.find((c) => (run.liveStage === null && !gate4WhileLive(c)) || holdsStage(c))
  if (first !== undefined) return cardOutcome(first, f)
  // Спор публикации без карточки: PR не открыт, монитор публикацию не
  // повторяет, пока человек не решит (живой проход 16.12) — ждать нечего.
  const pubConflict = f.publishConflict ?? null
  if (pubConflict !== null && run.liveStage === null && !live) {
    return {
      kind: "decision",
      action: "task.conflict.to-developer",
      refs: { resolutionId: pubConflict.resolutionId },
      summary: `The PR is not published: files conflict with the main branch (${pubConflict.files}); hand the conflict to the Developer — they merge the fresh main branch and the PR opens on its own`,
      read: [`osina task log ${t}`],
      decide: [d("task.conflict.to-developer", `osina task conflict to-developer ${t} "<instruction>"`)],
      since: run.createdAt,
    }
  }
  if (f.humanReview && run.liveStage === null) {
    return {
      kind: "decision",
      action: "task.review.approve",
      summary: "The person's check is needed: the system stopped and asks for a decision",
      read: [`osina task review view ${t}`],
      decide: [
        d("task.review.approve", `osina task review approve ${t}`),
        d("task.review.return", `osina task review return ${t} "<what to fix>"`),
        d("task.review.close", `osina task review close ${t}`),
      ],
      since: run.createdAt,
    }
  }
  if (f.stopCode !== null) {
    const stop = stopOutcome(f, f.stopCode, run)
    if (stop !== null) return stop
    // Отметка «ждём» — только пока прогон в рабочем состоянии: сбой, пауза по
    // потолку и Гейт 2 без карточки она не перекрывает.
    if (run.liveStage === null) {
      // `gate2_pending` — «ждёт, пока человек примет PR на Гейте 2».
      if (f.stopCode === "gate2_pending" && f.gate2Open !== null) return gate2NoCardOutcome(f, f.gate2Open.prId, run.createdAt)
      // «Ждём вливания», а система сама не вливает — вливать человеку.
      if (f.stopCode === "staging_waiting" && f.manualMergePr !== null) {
        return {
          kind: "decision",
          action: "pr.merge",
          refs: { prId: f.manualMergePr },
          summary: "The PR is approved and waiting to be merged, but the system does not merge on its own; merge it",
          read: [`osina pr view ${t}`],
          decide: [d("pr.merge", `osina pr merge ${t}`)],
          since: run.createdAt,
        }
      }
    }
    const broken = (run.status === "failed" && !run.waitsStaging) || (run.status === "queued" && run.parked === "budget")
    if (!broken) {
      return { kind: "working", action: null, summary: `Waiting (${stopWordOf(f.stopCode)}); it will continue on its own`, read: [`osina task wait ${t}`], workingStage: run.liveStage }
    }
  }
  return runOutcome(f, run)
}


/**
 * Что задаче нужно от человека. `keyLevel` — уровень ключа, которым спрашивают
 * (`null` — не ключ или неизвестен); `webBase` — адрес веба (`https://app.osina.ai`).
 */
export const cliAttentionOf = (f: CliAttentionFacts, keyLevel: CliLevel | null, webBase: string): CliAttention => {
  const sorted = [...f.openCards].sort((a, b) => a.seq - b.seq)
  const blocking = sorted.filter((c) => cliCardClass(c.messageKind) === "blocking")
  const o = outcomeOf(f, blocking)
  const requiredLevel = o.level !== undefined ? o.level : o.action === null ? null : cliActionLevel(o.action)
  const primarySeq = o.messageSeq ?? null
  const alsoWaiting = sorted
    .filter((c) => cliCardClass(c.messageKind) !== "info" && c.seq !== primarySeq)
    .map((c) => {
      const kind: CliAttentionKind =
        c.messageKind === "question" ? "question" : c.messageKind === "gate-request" ? "gate" : c.messageKind === "check-questions" ? "check-questions" : "decision"
      return { kind, gateNo: c.messageKind === "gate-request" ? gateNoOf(c.payload) : null, messageSeq: c.seq, runId: c.runId }
    })
  const idle = o.kind === "working" || o.kind === "closed"
  const att: CliAttention = {
    taskId: f.taskId,
    runId: o.runId ?? f.run?.id ?? null,
    kind: o.kind,
    gateNo: o.gateNo ?? null,
    requiredLevel,
    keyLevel,
    who: idle ? null : o.action === null ? "browser-only" : cliWhoOf(o.action, keyLevel),
    since: o.since ?? null,
    messageSeq: primarySeq,
    summary: o.summary,
    detail: o.detail ?? null,
    refs: {
      contractId: o.refs?.contractId ?? null,
      prId: o.refs?.prId ?? null,
      triageId: o.refs?.triageId ?? null,
      requestId: o.refs?.requestId ?? null,
      resolutionId: o.refs?.resolutionId ?? null,
    },
    questions: o.questions ?? null,
    closedAs: o.closedAs ?? null,
    nextRead: o.read,
    nextDecide: [],
    nextDecideWithheld: null,
    retryVia: idle ? null : (o.retryVia ?? null),
    sshCommand: o.sshCommand ?? null,
    alsoWaiting,
    workingStage: o.kind === "working" ? (o.workingStage ?? null) : null,
    webUrl: `${webBase.replace(/\/+$/, "")}/tasks/${f.taskId}`,
  }
  // Команды решения — все кнопки, без `--yes`, у каждой — кто решает и
  // нужный уровень; КАЖДОЕ решение человека — сразу с `--expect` того, что
  // агент сейчас видит (чем сверяется — поле `expectBy` таблицы: отпечаток
  // задачи или проекта): решение примется, только если это не изменилось.
  const taskExpect = cliDecisionExpect(att, f.decisionObjects ?? [])
  const expectOf = (action: string): string | null => {
    const by = cliExpectByOf(action)
    return by === "task" ? taskExpect : by === "project" ? (f.projectExpect ?? null) : null
  }
  // Ждёт человека (решение, ключ выше, только браузер): после ссылки человеку агент
  // ждёт ИЗМЕНЕНИЯ увиденного — `--since` с этим же отпечатком (оценка 3, п. 1),
  // иначе ожидание вернулось бы сразу тем же ответом и агент крутился бы в цикле.
  const waitsForPerson = att.who === "human-decision" || att.who === "browser-only" || att.who === "key-too-low"
  const all = (o.decide ?? []).map((x) => {
    const e = expectOf(x.action)
    return { command: e === null ? x.cmd : `${x.cmd} --expect ${e}`, who: cliWhoOf(x.action, keyLevel), level: cliActionLevel(x.action) ?? "settings+decisions", action: x.action }
  })
  // Ключу без нужного уровня готовые команды не отдаются КАК ЕГО ДЕЙСТВИЯ
  // (оценка 4, п. 1): в `nextDecide` — только то, что ключ может; скрытые —
  // причиной и уровнем, а сами команды — отдельно, текстом для человека
  // (`nextDecideForPerson`, живой проход r14, Д28а: агент собирал их из guide).
  const withheld = all.filter((x) => x.who === "key-too-low")
  return {
    ...att,
    expect: taskExpect,
    nextRead: waitsForPerson ? [...att.nextRead, `osina task wait ${f.taskId} --since ${taskExpect}`] : att.nextRead,
    nextDecide: all.filter((x) => x.who !== "key-too-low").map(({ command, who, level }) => ({ command, who, level })),
    // Скрытые команды — текстом для человека (Д28а): выполнить их ключ не даст.
    nextDecideForPerson: withheld.map(({ command, who, level }) => ({ command, who, level })),
    nextDecideWithheld:
      withheld.length === 0
        ? null
        : {
            reason: "key-too-low",
            requiredLevel: withheld.reduce<CliLevel>((m, x) => cliLevelJoin(m, x.level), "read"),
            humanDecision: withheld.some((x) => cliRowByName(x.action)?.grant.humanDecision === "yes"),
          },
  }
}

/**
 * Отпечаток ответа для длинного опроса: изменился — сервер отвечает сразу.
 * Без времени и текста: только то, что меняет решение агента.
 *
 * Имя работающей роли (`workingStage`) в отпечаток НЕ входит (живой проход
 * r15, п. 5): смена «работает Менеджер» → «работает Разработчик» агенту
 * ничего не меняет — ему по-прежнему нечего делать. Иначе `task wait --since`
 * будил агента на каждой смене стадии, и он ждал заново. Всё, где агенту
 * нужно проснуться (работа кончилась, пришёл вопрос, гейт, сбой, задача
 * закрылась, новый прогон), меняет `kind`, `runId` или номер записи — это в
 * отпечатке осталось.
 */
export const cliAttentionFingerprint = (a: CliAttention): string =>
  JSON.stringify([a.runId, a.kind, a.gateNo, a.messageSeq, a.closedAs, a.alsoWaiting.map((w) => w.messageSeq)])

/**
 * ОТПЕЧАТОК РЕШЕНИЯ (ревью безопасности С6). Агент принимает решение на гейте
 * только по тому, что видел: программа шлёт `expect` — этот отпечаток, снятый
 * с «что задаче нужно» при чтении, — а сервер пересчитывает его тем же
 * способом перед ручкой. Человек вернул договорённость и Менеджер выложил
 * новую версию, пришёл новый круг PR, сменилась карточка — отпечаток другой,
 * решение не принимается (409 `…-changed`). 16 знаков (FNV-1a, два прохода):
 * не секрет и не подпись, а метка версии, которую удобно передать флагом.
 */
export const cliDecisionExpect = (a: CliAttention, objects: readonly string[] = []): string => {
  const text = JSON.stringify([cliAttentionFingerprint(a), a.refs.contractId, a.refs.prId, ...(objects.length === 0 ? [] : [[...objects].sort()])])
  const fnv = (seed: number): string => {
    let h = seed >>> 0
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i)
      h = Math.imul(h, 0x01000193) >>> 0
    }
    return h.toString(16).padStart(8, "0")
  }
  return `${fnv(0x811c9dc5)}${fnv(0x01234567)}`
}
