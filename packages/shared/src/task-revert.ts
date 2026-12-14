/**
 * ОТКАТ ЗАДАЧИ — общий словарь сервера и веба (план `.omc/plans/task-revert.md`,
 * срез 1: предпросмотр; срез 2: создание, отмена, карточки в ленте).
 *
 * Для читателя-аналитика. Перед откатом влитой задачи человек видит окно:
 * какие файлы откат уберёт и из какой ветки, какие более поздние задачи
 * вливались в те же файлы, пройдёт ли откат чисто или упрётся в чужую
 * правку, и меняла ли задача схему базы. Здесь — форма этого ответа и имена
 * отказов «откатить нельзя», одни на сервер и веб.
 */

/**
 * Почему откатить задачу сейчас нельзя — по одному коду на причину:
 * - `revert_no_github` — у проекта нет репозитория на GitHub (или он
 *   локальный): открыть PR отката некуда;
 * - `revert_run_active` — над задачей прямо сейчас работает роль или её ход
 *   стоит в очереди (кроме ожидания свободного места);
 * - `revert_awaiting_decision` — задача ждёт решения на карточке гейта:
 *   сначала решите карточку;
 * - `revert_open_pr` — у задачи открыт невлитый PR кода: сначала решите его;
 * - `revert_exists` — откат этой задачи уже заведён;
 * - `revert_nothing_merged` — у задачи нет влитых PR, откатывать нечего;
 * - `revert_merge_unknown` — PR влит, но система не знает, каким коммитом
 *   (старый PR) или как он влит; такой откат делают на GitHub;
 * - `revert_not_in_base` — коммита вливания нет в ветке вливания (ветку
 *   переписали или сменили);
 * - `revert_method_unsupported` — задачу влили перебазированием (Р-8): в v1
 *   такие откаты делают на GitHub.
 */
export const TASK_REVERT_REFUSALS = [
  "revert_no_github",
  "revert_run_active",
  "revert_awaiting_decision",
  "revert_open_pr",
  "revert_exists",
  "revert_nothing_merged",
  "revert_merge_unknown",
  "revert_not_in_base",
  "revert_method_unsupported",
] as const
export type TaskRevertRefusal = (typeof TASK_REVERT_REFUSALS)[number]

/** Более поздняя правка в той же ветке, задевшая те же файлы. `taskId` —
 * задача системы, чьим вливанием была правка; `null` — правка сделана мимо
 * системы (тогда `title` — первая строка сообщения коммита). */
export interface TaskRevertNeighbour {
  readonly taskId: string | null
  readonly title: string
  readonly sha: string
  /** Общие с откатом файлы. */
  readonly files: readonly string[]
}

/** Одно вливание задачи, которое уберёт откат. */
export interface TaskRevertMerge {
  readonly prNumber: number | null
  readonly sha: string
  readonly title: string | null
  /** Как влито: схлопыванием (`squash`) или коммитом слияния (`merge`). Нужно
   * карточке «откатить автоматически нельзя»: готовая команда ручного отката
   * для коммита слияния — `git revert -m 1`. */
  readonly method: "squash" | "merge"
}

/** Прогноз: пройдёт ли откат чисто поверх нынешней ветки вливания. */
export type TaskRevertForecast =
  | { readonly kind: "clean" }
  | {
      readonly kind: "conflict"
      /** Файлы, о которых откат спорит. */
      readonly paths: readonly string[]
      /** Поздние задачи (или правки), которые мешают. */
      readonly blockers: readonly TaskRevertNeighbour[]
    }

/** Ответ `GET /api/tasks/:id/revert/preview`. */
export interface TaskRevertPreview {
  /** Ветка вливания: откуда откат уберёт код. */
  readonly baseBranch: string
  /** Основная ветка репозитория. Отличается от `baseBranch`, когда проект
   * вливает в ветку интеграции, — тогда окно говорит, что из основной ветки
   * код откат не уберёт. */
  readonly defaultBranch: string
  readonly isIntegration: boolean
  /** Вливания задачи, от нового к старому. */
  readonly merges: readonly TaskRevertMerge[]
  /** Файлы, которые меняет откат. */
  readonly files: readonly string[]
  /** Из них — похожие на миграции и схему базы: окно требует отметку
   * «понимаю, что схема базы не откатится». */
  readonly schemaFiles: readonly string[]
  readonly neighbours: readonly TaskRevertNeighbour[]
  readonly forecast: TaskRevertForecast
  /**
   * Откат задачи, влитой в несколько репозиториев (серия М, срез М6): по
   * строке на репозиторий — где откат уберёт код и пройдёт ли чисто. Тогда
   * `files`, `schemaFiles` и пути спора выше — всех репозиториев с префиксом
   * «owner/name: », а `forecast` — спор, если спорит хоть один: откат
   * заводится целиком. Нет поля — один репозиторий, ответ прежний.
   */
  readonly lanes?: readonly TaskRevertLanePreview[]
}

/** Откат одного репозитория в окне «Откатить задачу» у набора (срез М6). */
export interface TaskRevertLanePreview {
  /** `owner/name`. */
  readonly repo: string
  readonly baseBranch: string
  /** Сколько файлов откат уберёт в этом репозитории. */
  readonly files: number
  readonly forecast: "clean" | "conflict"
}

/**
 * КАРТОЧКИ ОТКАТА В ЛЕНТЕ ЗАДАЧИ (срез 2). Карточка — обычная служебная
 * строка ленты (`StageNotePayload`) с этой пометкой; по пометке экран рисует
 * кнопки. Виды:
 * - `request` — PR отката открыт: ссылка на него и «Отменить откат»;
 * - `blocked` — откатить автоматически нельзя: откат спорит с более поздними
 *   задачами. На карточке — мешающие задачи, их файлы и готовые команды для
 *   ручного отката. `prId` пуст, когда спор найден до открытия PR (тогда
 *   откат не заведён вовсе); задан — спор появился у уже открытого PR отката,
 *   и на карточке «Отменить откат»;
 * - `publish-failed` — GitHub не принял публикацию отката: причина уже
 *   сказана строкой выше, на карточке «Повторить» и «Отменить откат». Сама
 *   система публикацию отката не повторяет;
 * - `cancelled` — откат отменён человеком; после неё кнопки прежних карточек
 *   этого отката не показываются;
 * - `ci-failed` (срез 3) — проверки PR отката упали: откат не вливаем,
 *   Разработчика не зовём (Р-4). Кнопка «Влить откат» у карточки `request`
 *   пропадает, остаются ссылка на GitHub и «Отменить откат»;
 * - `merged` (срез 3) — откат влит, задача «откачена». Кнопки прежних
 *   карточек этого отката гаснут; дальше — «Вернуть Менеджеру» или
 *   «Закрыть» в панели «Следующий шаг»;
 * - `partial` (серия М, срез М6) — откат задачи из нескольких репозиториев
 *   идёт по частям: «Откат идёт: влито 1 из 2», «Откат не начался» или «Откат
 *   встал частично» (держит PR отката `prId`). На карточке «Довести откат»
 *   (вливает оставшиеся по порядку) и «Отменить откат».
 */
export const TASK_REVERT_CARDS = ["request", "blocked", "publish-failed", "cancelled", "ci-failed", "merged", "partial"] as const
export type TaskRevertCardKind = (typeof TASK_REVERT_CARDS)[number]

/** Псевдоним типа, а не интерфейс: строка ленты пишется `sql.json`, а тот
 * принимает только формы с неявной индексной подписью. */
export type TaskRevertCardRef = {
  readonly card: TaskRevertCardKind
  /** Строка PR отката; `null` — отката не заводили (спор найден заранее). */
  readonly prId: string | null
  /** Адрес PR отката на GitHub — у карточек `request` и `ci-failed`. */
  readonly url?: string
  /** Проект вливает вручную (`merge_at = manual`): у карточки `request` нет
   * кнопки «Влить откат», только ссылка на GitHub. */
  readonly manual?: boolean
  /** Набор отката (срез М6): у карточек `cancelled` и `merged` — все строки
   * отката, которые карточка отменила или пометила влитыми (их кнопки гаснут). */
  readonly prIds?: readonly string[]
  /** У карточки `partial`: строки отката, которые уже влиты. */
  readonly merged?: readonly string[]
}

export const isTaskRevertCardRef = (value: unknown): value is TaskRevertCardRef => {
  if (typeof value !== "object" || value === null) return false
  const card = (value as { card?: unknown }).card
  const prId = (value as { prId?: unknown }).prId
  return (
    typeof card === "string" &&
    (TASK_REVERT_CARDS as readonly string[]).includes(card) &&
    (prId === null || typeof prId === "string")
  )
}

/**
 * Ответы ручек создания и отмены отката, кроме отказов допуска
 * (`TASK_REVERT_REFUSALS`):
 * - `revert_blocked` — откат спорит с поздними задачами (карточка в ленте);
 * - `revert_publish_failed` — PR отката не открылся (карточка с «Повторить»);
 * - `revert_absent` — живого отката нет: отменять или повторять нечего;
 * - `revert_busy` — по этому откату уже идёт публикация;
 * - `revert_cancel_unreachable` — GitHub не закрыл PR отката, попробуйте позже;
 * - `revert_base_unreachable` — GitHub или серверный репозиторий не ответили;
 * - `task_reverted` (срез 3) — задача откачена: принять её нельзя, пока не
 *   начат новый круг («Вернуть Менеджеру»);
 * - `revert_not_pending` (срез 3) — «Закрыть» у задачи, которая не ждёт
 *   решения после отката;
 * - `revert_not_partial` (серия М, срез М6) — «Откатить влитое» у задачи,
 *   которая не «влита частично»: откатывать по частям нечего.
 */
export const TASK_REVERT_ACTION_CODES = [
  "revert_blocked",
  "revert_publish_failed",
  "revert_absent",
  "revert_busy",
  "revert_cancel_unreachable",
  "revert_base_unreachable",
  "task_reverted",
  "revert_not_pending",
  "revert_not_partial",
] as const
export type TaskRevertActionCode = (typeof TASK_REVERT_ACTION_CODES)[number]

/** Тело `POST /api/tasks/:id/revert`. `retryPrId` — «Повторить» на карточке
 * `publish-failed`: публикация той же строки отката, без новой сборки. */
export interface TaskRevertCreateInput {
  readonly retryPrId?: string
}

/** Ответ `POST /api/tasks/:id/revert` при открытом PR отката (201). */
export interface TaskRevertCreated {
  readonly prId: string
  readonly number: number
  readonly url: string
  /** Откат нескольких репозиториев (срез М6): все открытые PR отката; поля
   * выше — первый из них. */
  readonly prs?: readonly { readonly prId: string; readonly number: number; readonly url: string; readonly repo: string | null }[]
}

/**
 * Ответ `POST /api/tasks/:id/revert/merged` — «Откатить влитое» (серия М, срез
 * М6, §3.10). Состояние хода:
 * - `waiting` — ждём: идёт вливание PR (дождёмся его исхода), GitHub ещё не
 *   ответил или монитор ещё не отметил влитый PR. Система доведёт сама —
 *   проходом раз в минуту;
 * - `created` — невлитые PR закрыты, откат влитых заведён (PR отката открыты
 *   или карточка с «Повторить»);
 * - `stopped` — откат завести нельзя (спор, отказ допуска): причина —
 *   карточкой в ленте.
 */
export interface TaskRevertMergedResponse {
  readonly state: "waiting" | "created" | "stopped"
  readonly code?: string
}
