import { Schema } from "effect"
import { AcceptanceTarget } from "./acceptance-preview.js"
import { noOurBrowser, SelfCheckTaskState, StagingTaskState } from "./acceptance-staging.js"
import { CheckPlaceOption, CriterionCheckPlace } from "./check-place.js"
import { AttachmentView } from "./attachments.js"
import { TriageCardRef } from "./failure-triage.js"
import type { TaskRevertCardRef } from "./task-revert.js"

/**
 * M0 PoC domain contract — the wire types shared between the control-plane
 * frontend (@self/web) and the orchestrator API (@self/server). Single source
 * of truth: effect Schema. Derived TS types are exported alongside.
 *
 * PoC-simplified: timestamps are ISO strings (avoids Date JSON-encoding
 * ceremony); the full entity set from the architecture map is trimmed to what
 * M0 actually persists.
 */

// ---- enums ----------------------------------------------------------------

export const RunStatus = Schema.Literal(
  "idle",
  "queued",
  "running",
  "awaiting_approval",
  "preview_ready",
  "failed",
  "done",
)
export type RunStatus = typeof RunStatus.Type

/**
 * Шаги конвейера «бриф → превью», как они записаны в `stages.kind`.
 *
 * ПЕРЕЧЕНЬ ДЕРЖИТ И ШАГИ БЕЗ РОЛИ. Большинство литералов здесь — роли-агенты, у
 * каждой свой промпт и своя модель. Но запись стадии заводит и работа, которая
 * к модели не обращается вовсе: `preview-lift` — подъём копии продукта перед
 * проверкой. Такому шагу нужен собственный исход в «Пути задачи» («превью не
 * поднялось» и «проверка не справилась» — разные новости для человека), но не
 * нужна запись в реестре агентов: `AgentKind = StageKind` объявлен там
 * `Partial`, и лишнего литерала перечень не боится. Легаси-литералы
 * (`analyst`, `architect`, `scaffolder`, `verifier`, `deployer`) живут здесь по
 * той же причине — их строки в базе обязаны читаться.
 */
export const StageKind = Schema.Literal(
  "analyst",
  "planner",
  "architect",
  "scaffolder",
  "coder",
  "reviewer",
  "verifier",
  "deployer",
  "custom",
  "assistant",
  "pm",
  "aqa",
  "qa",
  /** Разговор-онбординг: роль записывает то, что человек рассказывает о проекте.
   * Стоит вне конвейера «PM → гейты → …» — у неё свой режим задачи (Task.mode). */
  "onboarding",
  /** Разрешение спора о слиянии: роль читает спорные куски и говорит, что
   * оставить. Стоит вне конвейера «PM → гейты → …» — её поднимает очередь
   * слияния, когда ветки разошлись (срез 4 плана `.omc/plans/auto-merge.md`). */
  "conflict-resolver",
  /** Разбор сбоя шага: роль читает то, что сервер собрал об упавшем шаге, и
   * пишет человеку, что случилось, чья это проблема и что делать. Ничего не
   * меняет ни в коде, ни в задаче. Стоит вне конвейера — её поднимает сбой шага
   * Разработчика (срез 1 плана `.omc/plans/step-failure-triage.md`). */
  "triage",
  /** Подъём превью перед проверкой: шаг конвейера БЕЗ роли и без модели.
   * Отвечает на единственный вопрос — есть ли у проверки работающий продукт, —
   * и своим исходом отделяет «копия не поднялась» от «продукт сломан» (срез 1
   * плана `.omc/plans/qa-stand.md`). */
  "preview-lift",
)
export type StageKind = typeof StageKind.Type

export const StageStatus = Schema.Literal(
  "queued",
  "running",
  "done",
  "failed",
)
export type StageStatus = typeof StageStatus.Type

/** Sandbox execution phase: `install` has network (dependency install), `exec`
 * (build/test/agent command) runs with `--network none`. See M1b-lite plan. */
export const SandboxPhase = Schema.Literal("install", "exec")
export type SandboxPhase = typeof SandboxPhase.Type

/** Result of a single sandboxed command. `stdout`/`stderr` are truncated to a
 * limit (64k); full output goes to logs. `timedOut` marks a killed-by-timeout run. */
export const ExecResult = Schema.Struct({
  exitCode: Schema.Number,
  stdout: Schema.String,
  stderr: Schema.String,
  durationMs: Schema.Number,
  timedOut: Schema.Boolean,
})
export type ExecResult = typeof ExecResult.Type

// ---- entities -------------------------------------------------------------

export const User = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
})
export type User = typeof User.Type

/**
 * Роль человека в системе: обычный пользователь или суперпользователь.
 *
 * Объявлена здесь, а не в сервере, ровно по той же причине, по которой здесь
 * лежит `User`: роль читает и сервер (кому открыть управление людьми), и веб
 * (показывать ли пункт меню). Заведи каждая сторона свой набор значений — они
 * разъедутся молча, и разъезд обнаружится на экране, а не на сборке.
 *
 * Всё, что не 'admin', читается как 'user': испорченная строка в базе не должна
 * ни запирать систему, ни выдавать полномочия.
 */
export const UserRole = Schema.Literal("user", "admin")
export type UserRole = typeof UserRole.Type

export const Project = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  name: Schema.String,
  description: Schema.String,
  /** Default agent for new tasks: builtin kind or custom-agent UUID. */
  defaultAgentId: Schema.optional(Schema.NullOr(Schema.String)),
  /** Bound GitHub repo as "owner/name", null when unbound (Plan 4). */
  githubRepo: Schema.optional(Schema.NullOr(Schema.String)),
  createdAt: Schema.String,
})
export type Project = typeof Project.Type

export const Task = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  title: Schema.String,
  brief: Schema.String,
  agentId: Schema.String,
  createdAt: Schema.String,
  /** How the task is driven. "task" is a one-shot brief; "session" keeps the run
   * pausable (awaiting_approval) for interactive back-and-forth; "onboarding" is
   * the intake conversation — its messages go to the onboarding role instead of
   * the assistant, and it never starts the pipeline. DB-defaulted to "task" so
   * legacy rows decode unchanged. */
  mode: Schema.Literal("task", "session", "onboarding"),
  /** Status of the newest run, null when the task has no runs. */
  latestRunStatus: Schema.optional(Schema.NullOr(Schema.String)),
  /** Последний прогон закрыт ожиданием выкладки (см. `Run.waitsStaging`). */
  latestRunWaitsStaging: Schema.optional(Schema.Boolean),
  /** Последний прогон стоит в ожидании (см. `Run.parked`). */
  latestRunParked: Schema.optional(Schema.Literal("budget", "slot")),
  /** Последний прогон — разговор онбординга, который ждёт «Приёмку» (см.
   * `Run.awaitsAcceptance`). */
  latestRunAwaitsAcceptance: Schema.optional(Schema.Boolean),
  /** Задача стоит на «Настройте, где проверять» (см. `Run.awaitsSetup`). */
  latestRunAwaitsSetup: Schema.optional(Schema.Boolean),
  /** Последний прогон идёт на поставщике OpenAI (см. `Run.aiVendor`). */
  latestRunAiVendor: Schema.optional(Schema.Literal("openai")),
  /** Id of the newest run, null when the task has no runs. */
  latestRunId: Schema.optional(Schema.NullOr(Schema.String)),
  /** SUM(stages.cost_usd) of the newest run as a numeric string, null when unknown. */
  latestRunCostUsd: Schema.optional(Schema.NullOr(Schema.String)),
  /** SUM(stages.cost_usd) across ALL runs of the task, null when no spend. */
  totalCostUsd: Schema.optional(Schema.NullOr(Schema.String)),
  /** Язык, на котором ведётся эта задача (план `llm-i18n`, срез 1). `null` —
   * распознаваемого текста человека ещё не было; тогда веб и роли отступают на
   * предпочтение человека, а затем на русский. Определяется один раз по первому
   * такому тексту и меняется только руками — переключателем на карточке. */
  language: Schema.optional(Schema.NullOr(Schema.Literal("ru", "en"))),
  /**
   * НА КАКОМ ЯЗЫКЕ ЭТА ЗАДАЧА ГОВОРИТ НА САМОМ ДЕЛЕ — уже с отступлениями:
   * язык задачи → предпочтение владельца проекта → русский. В отличие от
   * `language` пустым не бывает.
   *
   * Зачем оба поля. `language` — это ЗАПИСЬ («выбрали или ещё нет»), и её
   * читает переключатель на карточке задачи: подставив туда «ru» вместо
   * пустоты, он соврал бы, что человек уже выбрал. `speechLanguage` — это
   * ОТВЕТ («на чём говорим»), и его читает лента: у задачи без записанного
   * языка заметки иначе показывались бы как записаны, то есть по-русски,
   * человеку с английским интерфейсом.
   *
   * Считает его тот же модуль, что отвечает на этот вопрос ролям
   * (`server/src/language.ts`), — второго ответа быть не должно.
   */
  speechLanguage: Schema.optional(Schema.Literal("ru", "en")),
  /** ОТКАТ ЗАДАЧИ (план `task-revert.md`, срез 3): задача «откачена» — PR
   * отката влит, и с тех пор её код заново не вливался. Пометка в списке задач
   * и в шапке. Нет поля — старый сервер, пометки нет. */
  reverted: Schema.optional(Schema.Boolean),
  /** Откачена и ждёт решения человека: «Вернуть Менеджеру» (новый круг) или
   * «Закрыть». Принять задачу в это время сервер не даёт (`task_reverted`). */
  revertPending: Schema.optional(Schema.Boolean),
  /** Принята, ждёт вливания PR тестов (план «Manual QA и AQA как два агента»,
   * срез 2в): хвост закрытой задачи; снимается вливанием или закрытием PR. */
  testsPending: Schema.optional(Schema.Boolean),
  /** AQA ждёт команду запуска тестов (`no_test_command`) или стартует после
   * её сохранения (`resuming`). Только у открытой задачи. */
  aqaStop: Schema.optional(Schema.Literal("no_test_command", "resuming")),
})
export type Task = typeof Task.Type

/** Multi-stage pipeline mode a run executes under (Plan B). `single` is the
 * default one-shot stage; `autopilot`/`loop` drive a producer↔reviewer loop. */
export const PipelineKind = Schema.Literal("single", "autopilot", "loop")
export type PipelineKind = typeof PipelineKind.Type

/** Pipeline execution state persisted on `runs.pipeline` (jsonb). `currentStep`
 * is a display-only label (e.g. "reviewer 2/3") for the UI's step indicator. */
export const RunPipeline = Schema.Struct({
  kind: PipelineKind,
  maxIterations: Schema.Number,
  currentStep: Schema.optional(Schema.String),
})
export type RunPipeline = typeof RunPipeline.Type

/** Structured verdict a reviewer stage must emit (see Plan B parseReviewVerdict). */
export const ReviewVerdict = Schema.Struct({
  approved: Schema.Boolean,
  issues: Schema.Array(Schema.String),
  summary: Schema.String,
})
export type ReviewVerdict = typeof ReviewVerdict.Type

export const Run = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  taskId: Schema.String,
  status: RunStatus,
  createdAt: Schema.String,
  /** Pipeline mode/progress; null/absent for plain single-stage runs. */
  pipeline: Schema.optional(Schema.NullOr(RunPipeline)),
  /** Прогон кончился тем, что задача ушла ждать выкладку на тестовое окружение
   * (`STAGING_WAIT_RUN_ERROR`): статус в базе `failed`, пока ждёт, и `done`,
   * когда ожидание передало работу дальше; сбоем не бывает ни то, ни другое.
   * Есть только со значением `true`. */
  waitsStaging: Schema.optional(Schema.Boolean),
  /** Прогон стоит в ожидании (метка `parked` на заметке ленты, статус
   * `queued`): `budget` — пауза по доле задачи, ждёт решения человека
   * («Продолжить» / «Остановить»); `slot` — ждёт места параллели или конца
   * обновления стенда и продолжится сам. Нет поля — не ждёт. Никто из ролей в
   * это время не работает. */
  parked: Schema.optional(Schema.Literal("budget", "slot")),
  /** Разговор онбординга ответил (в базе `done`), но шаг «Запуск»/«Приёмка»
   * его проекта не пройден — задачи заперты, пока человек не решит на
   * карточке. Экран показывает «ждёт вашего решения», а не зелёное «готово».
   * Считается при чтении (`conversationAwaitsLaunchStep`); есть только со
   * значением `true`. */
  awaitsAcceptance: Schema.optional(Schema.Boolean),
  /** Задача стоит на «Настройте, где проверять» (план «Manual QA и AQA как два
   * агента», срез 6): прогон `done`, а дело за человеком — показ «ждёт вашего
   * решения», а не «готово». Только в ответе прогона; нет поля — не стоит. */
  awaitsSetup: Schema.optional(Schema.Boolean),
  /** Прогон идёт на поставщике OpenAI (снимок `runs.ai_vendor`, план
   * `chatgpt-subscription`, срез 7): экран ставит метку «OpenAI». У прогонов
   * Anthropic поля нет — экран как раньше. */
  aiVendor: Schema.optional(Schema.Literal("openai")),
})
export type Run = typeof Run.Type

export const Stage = Schema.Struct({
  id: Schema.String,
  runId: Schema.String,
  kind: StageKind,
  status: StageStatus,
  iteration: Schema.Number,
  createdAt: Schema.String,
  /** Custom-agent UUID that produced this stage; null for built-in kinds. */
  agentId: Schema.optional(Schema.NullOr(Schema.String)),
  /** Model gateway usage (planner stage), persisted for cost visibility. Null on older runs. */
  model: Schema.optional(Schema.NullOr(Schema.String)),
  inputTokens: Schema.optional(Schema.NullOr(Schema.Number)),
  outputTokens: Schema.optional(Schema.NullOr(Schema.Number)),
  totalTokens: Schema.optional(Schema.NullOr(Schema.Number)),
  costUsd: Schema.optional(Schema.NullOr(Schema.Number)),
  /** Чем закончилась стадия, если не обычным концом (ALL-61, срез 1.2п).
   * `handoff` — ход передан другой копии сервера при выкатке: статус `failed`,
   * но это не сбой. Строка, а не перечень: незнакомое значение будущей версии
   * разбирается, а не роняет ответ. Нет поля — обычная стадия. */
  endedBy: Schema.optional(Schema.NullOr(Schema.String)),
})
export type Stage = typeof Stage.Type

export const Artifact = Schema.Struct({
  id: Schema.String,
  runId: Schema.String,
  kind: Schema.String,
  /** git ref or storage path (repo/VCS module owns the working tree). */
  ref: Schema.String,
  /** Inline artifact body (e.g. roadmap markdown); committed file stays canonical. */
  content: Schema.optional(Schema.NullOr(Schema.String)),
  /** Denormalized project scope (backfilled from runs); null on legacy rows. */
  projectId: Schema.optional(Schema.NullOr(Schema.String)),
  /** Display-only document title from the producing agent def; null on legacy rows. */
  title: Schema.optional(Schema.NullOr(Schema.String)),
  /** Producing custom-agent UUID; null for built-ins (fall back to title). */
  agentId: Schema.optional(Schema.NullOr(Schema.String)),
  createdAt: Schema.String,
})
export type Artifact = typeof Artifact.Type

/** One changed file in a commit diff (from `git show --stat`). */
export const DiffFile = Schema.Struct({
  path: Schema.String,
  additions: Schema.Number,
  deletions: Schema.Number,
})
export type DiffFile = typeof DiffFile.Type

/** Response of GET /api/projects/:projectId/commits/:sha/diff — the workspace
 * commit's file list + unified diff text (root-commit safe: `git show <sha>`). */
export const DiffResponse = Schema.Struct({
  sha: Schema.String,
  files: Schema.Array(DiffFile),
  diff: Schema.String,
})
export type DiffResponse = typeof DiffResponse.Type

/** One commit in a project workspace's history (`git log`), newest first. */
export const WorkspaceCommit = Schema.Struct({
  sha: Schema.String,
  subject: Schema.String,
  createdAt: Schema.String,
})
export type WorkspaceCommit = typeof WorkspaceCommit.Type

/** Response of GET /api/projects/:projectId/commits — recent commits in the
 * project's workspace volume (repo-of-record), newest first. */
export const CommitsResponse = Schema.Struct({
  commits: Schema.Array(WorkspaceCommit),
})
export type CommitsResponse = typeof CommitsResponse.Type

/** One entry in a project workspace's file tree (flat list; client builds the
 * tree). Response of GET /api/projects/:projectId/files. */
export const WorkspaceFile = Schema.Struct({
  path: Schema.String,
})
export type WorkspaceFile = typeof WorkspaceFile.Type

/**
 * КАКОЕ ДЕРЕВО ПОКАЗАНО НА ВКЛАДКЕ «КОД».
 *
 * Для читателя-аналитика. Один и тот же проект живёт на сервере в нескольких
 * копиях, и вкладка «Код» показывает одну из них. Не сказать, какую именно, —
 * значит оставить человека гадать, почему он не видит правку, о которой роль
 * только что отчиталась.
 *
 *  • `place` — рабочее место задачи: копия проекта, заведённая под эту задачу.
 *    Там лежит работа текущего круга, ещё не уехавшая в проект.
 *  • `etalon` — копия репозитория проекта на сервере, обновлённая с GitHub.
 *  • `root` — корень тома проекта (у проекта без GitHub он и есть репозиторий).
 *
 * `stale` заполняется, только когда дерево может отставать: обновление с
 * GitHub не прошло, названной ветки не видно, коммитов нет вовсе. Человеку
 * показан снимок, и он обязан об этом прочитать. Причин бывает две сразу,
 * поэтому это список.
 *
 * Причина едет МАШИННЫМ КОДОМ (`network`, `branch-missing`), а фразу подбирает
 * экран на языке, который человек видит прямо сейчас: готовый русский текст с
 * сервера торчал бы посреди английской страницы. `text` — та же причина
 * словами, для экрана, который этого кода ещё не знает (сервер выкатили раньше
 * веба). Тот же приём, что у отказов сервера по кодам.
 *
 * Поле необязательное намеренно: старая версия экрана обязана декодировать
 * ответ нового сервера — иначе выкатка сервера на минуту ломала бы вкладку у
 * всех, кто не перезагрузил страницу.
 */
export const CodeViewStale = Schema.Struct({
  code: Schema.String,
  text: Schema.String,
  branch: Schema.optional(Schema.String),
})
export type CodeViewStale = typeof CodeViewStale.Type

export const CodeViewSource = Schema.Struct({
  kind: Schema.Literal("place", "etalon", "root"),
  branch: Schema.NullOr(Schema.String),
  commit: Schema.NullOr(Schema.String),
  stale: Schema.optional(Schema.Array(CodeViewStale)),
})
export type CodeViewSource = typeof CodeViewSource.Type

export const FilesResponse = Schema.Struct({
  files: Schema.Array(WorkspaceFile),
  source: Schema.optional(CodeViewSource),
})
export type FilesResponse = typeof FilesResponse.Type

/** Response of GET /api/projects/:projectId/files/content. `truncated` is set
 * when the file exceeded the size cap (content holds the head only);
 * `binary` is set when a NUL byte was found and `content` is empty. */
export const FileContentResponse = Schema.Struct({
  path: Schema.String,
  content: Schema.String,
  truncated: Schema.optional(Schema.Boolean),
  binary: Schema.optional(Schema.Boolean),
  source: Schema.optional(CodeViewSource),
})
export type FileContentResponse = typeof FileContentResponse.Type

/** Preview status (Phase 4): whether a dev server is currently running for the
 * project's workspace container, and the URL to reach it if so. */
export const PreviewStatus = Schema.Literal("running", "stopped")
export type PreviewStatus = typeof PreviewStatus.Type

/**
 * Состояние раздела «Запуск» паспорта глазами превью — то, из чего вкладка
 * строит две свои строки, и ничего сверх того.
 *
 * `portPending` — «человек назвал порт, а наружу пока опубликован другой».
 * Отвечает на вопрос «почему я поменял порт, а ничего не изменилось»: порт
 * применяется при следующем подъёме превью (обработчик паспорта контейнера не
 * трогает — взять замок проекта в обработчике запроса нельзя), и до тех пор
 * рядом с полем стоит строка «новый порт применится при следующем запуске
 * превью». После подъёма поле гаснет само.
 *
 * `stale` — «паспорт разошёлся с кодом»: команда запуска ссылается на скрипт,
 * которого в коде проекта больше нет. Превью всё равно поднимается
 * ПОДТВЕРЖДЁННОЙ командой (решение человека сильнее нашей догадки), но молчать
 * об этом нельзя: иначе человек видел бы только «превью не поднялось».
 *
 * `null` — раздел «Запуск» не действует (рубильник выключен, паспорт черновик,
 * блока нет): вкладке нечего показывать.
 */
export const PreviewLaunchState = Schema.Struct({
  portPending: Schema.Boolean,
  stale: Schema.Boolean,
  staleReason: Schema.optional(Schema.String),
})
export type PreviewLaunchState = typeof PreviewLaunchState.Type

/** Response of POST/GET /api/projects/:id/preview. `url` is null when the
 * preview is not running.
 *
 * `launch` — необязательное поле: сервер без раздела «Запуск» (или с
 * выключенным рубильником `LAUNCH_FROM_PASSPORT`) его не присылает вовсе, и
 * старый веб продолжает читать ответ как раньше. */
/**
 * ОДИН САЙТ ПРЕВЬЮ на карточке превью (срез С6 плана `qa-programs-instructions`,
 * рычаг `PREVIEW_SITES`). Превью по-прежнему одно на проект, но адресов в нём
 * несколько — по одному на сайт, каждый за тем же замком.
 *
 * `state`: `running` — сайт отвечает по своему адресу; `failed` — не поднялся
 * (причина в `reason`); `pending` — у контейнера превью ещё нет места для этого
 * сайта: «второй адрес появится при следующем подъёме превью».
 */
export const PreviewSiteView = Schema.Struct({
  name: Schema.String,
  url: Schema.NullOr(Schema.String),
  state: Schema.Literal("running", "failed", "pending"),
  reason: Schema.optional(Schema.String),
  /** Репозиторий сайта (срез М7, рычаг `MULTI_REPO_PREVIEW`) — только у
   * проекта с несколькими репозиториями; у одного репозитория поля нет. */
  repository: Schema.optional(Schema.String),
  /** Откуда код: `task` — копия задачи на её ветке; `main` — основная ветка
   * (задача этот репозиторий не трогает или превью без задачи). */
  source: Schema.optional(Schema.Literal("task", "main")),
})
export type PreviewSiteView = typeof PreviewSiteView.Type

/**
 * ОДИН СЕРВЕР ПРЕВЬЮ на карточке (срез М7, рычаг `MULTI_REPO_PREVIEW`):
 * программа «сервер» из раздела «Запуск», которую превью подняло рядом с
 * сайтами. Своего адреса нет. `state`: `running` — слушает свой порт;
 * `failed` — не поднялся (причина в `reason`, на карточке — «Починить
 * запуск»); `unknown` — превью с тех пор не поднимали (после перезапуска
 * сервера состояние не помнится).
 */
export const PreviewServerView = Schema.Struct({
  name: Schema.String,
  repository: Schema.optional(Schema.String),
  source: Schema.optional(Schema.Literal("task", "main")),
  state: Schema.Literal("running", "failed", "unknown"),
  reason: Schema.optional(Schema.String),
})
export type PreviewServerView = typeof PreviewServerView.Type

export const PreviewResponse = Schema.Struct({
  status: PreviewStatus,
  url: Schema.NullOr(Schema.String),
  launch: Schema.optional(Schema.NullOr(PreviewLaunchState)),
  /** Сайты превью (срез С6). Поля нет — превью одного сайта, как сегодня;
   * первый элемент — сайт основного адреса `url`. */
  sites: Schema.optional(Schema.Array(PreviewSiteView)),
  /** Программы-серверы проекта: «поднят для сайтов, отдельной страницы нет».
   * Присылается только вместе с `sites`. */
  servers: Schema.optional(Schema.Array(Schema.String)),
  /** Серверы превью из раздела «Запуск» с их состоянием (срез М7). Поля нет —
   * серверов в разделе нет или рычаг выключен: карточка как после С6. */
  serverStates: Schema.optional(Schema.Array(PreviewServerView)),
})
export type PreviewResponse = typeof PreviewResponse.Type

/** Рабочее место задачи — своя рабочая копия проекта, в которой работает
 * задача (план `task-worktrees`). Показывается в карточке проекта: что занято,
 * чем и почему не убралось. */
export const ProjectWorktree = Schema.Struct({
  taskId: Schema.String,
  /** Название задачи; пустая строка — задачу не назвали. */
  title: Schema.String,
  branch: Schema.String,
  /** `active` — живо; `stale` — давно не трогали, помечено к уборке. */
  status: Schema.String,
  /** Когда местом пользовались в последний раз, ISO. */
  lastUsedAt: Schema.String,
  /** Почему место не убрано. `null` — страж до него не доходил. */
  blockReason: Schema.NullOr(Schema.String),
  /** Занимает ли место слот разработки человека: только такие входят в счёт «3 из 5». */
  holdsSlot: Schema.Boolean,
  /** Имя проекта, если место — из другого проекта того же владельца (квота одна на
   * все его проекты); в своём проекте — `null`. */
  otherProject: Schema.NullOr(Schema.String),
})
export type ProjectWorktree = typeof ProjectWorktree.Type

/** Ответ `GET /api/projects/:id/worktrees`: чем заняты рабочие места проекта и
 * сколько их можно держать одновременно («3 из 5»). */
export const ProjectWorktreesResponse = Schema.Struct({
  worktrees: Schema.Array(ProjectWorktree),
  /** Сколько слотов разработки занято у владельца проекта во ВСЕХ его
   * проектах (срез С3 `all32-slots`: квота считается по человеку). */
  activeCount: Schema.Number,
  /** Квота человека (`DEV_SLOTS_PER_USER`). */
  limit: Schema.Number,
  /** Включены ли рабочие места вообще (`TASK_WORKTREES`). При выключенном
   * флаге список всегда пуст, и интерфейсу не за что цепляться. */
  enabled: Schema.Boolean,
  /** Журнал не прочитался. Отдельный признак, а не пустой список: «0 из 5» на
   * проекте, где мест на самом деле пять, — это уверенная неправда, из-за
   * которой человек полезет заводить шестое. */
  unreadable: Schema.Boolean,
})
export type ProjectWorktreesResponse = typeof ProjectWorktreesResponse.Type

/** Строка панели очереди слияния — один открытый pull request проекта
 * (срез 5 плана `auto-merge`). Панель отвечает на вопрос «почему моя задача
 * стоит», поэтому в строке ровно то, что для этого нужно: чья задача, куда
 * смотреть и что мешает. */
export const MergeQueueEntry = Schema.Struct({
  taskId: Schema.String,
  /** Название задачи; пустая строка — задачу не назвали. */
  title: Schema.String,
  /** Номер pull request'а на GitHub. `null` — номера ещё нет. */
  number: Schema.NullOr(Schema.Number),
  url: Schema.NullOr(Schema.String),
  branch: Schema.NullOr(Schema.String),
  /** Состояние строки: `clean` | `awaiting-resolution` | `pulling-base` |
   * `checks-running` | `awaiting-merge` | `merged` | `blocked`. Слово подбирает
   * экран, чтобы чужой текст в интерфейс не попадал. */
  state: Schema.String,
  /** Почему влить нельзя — значение из перечня `MergeFailureReason`. `null` у
   * всех состояний, кроме `blocked`. */
  reason: Schema.NullOr(Schema.String),
  /** Сколько раз слияние уже пробовали (потолок — три). */
  attempts: Schema.Number,
  /** Кто влил: `system` (мы) или `human` (человек). `null` — ещё не влито. */
  mergedBy: Schema.NullOr(Schema.String),
  /** Рабочее место задачи отстало от своей ветки и синхронизируется при
   * следующем входе. Признак, а не состояние: строка при этом может быть в
   * любом из семи. */
  placeStale: Schema.Boolean,
})
export type MergeQueueEntry = typeof MergeQueueEntry.Type

/** Ответ `GET /api/projects/:id/merge-queue`: очередь открытых pull request'ов
 * проекта. Отложенная публикация (`pending_publish`) в очередь НЕ попадает —
 * это ещё не pull request. */
export const MergeQueueResponse = Schema.Struct({
  entries: Schema.Array(MergeQueueEntry),
  /** Журнал не прочитался: пустой список не означает «очередь пуста». */
  unreadable: Schema.Boolean,
})
export type MergeQueueResponse = typeof MergeQueueResponse.Type

// ---- API request/response contracts --------------------------------------

/**
 * Должен ли человек пройти форму первого входа (план `.omc/plans/first-login.md`).
 *
 * Отвечает ОДИН читатель на сервере (`first-login.ts`, `readFirstLogin`); экран
 * по этому ответу решает, открыть ли форму вместо главного экрана.
 * `resume: 'settings'` — проекта формы ещё нет, форма начинается с шага 1;
 * `resume: 'project'` — проект формы уже создан, форма продолжается с шага 2
 * этого проекта (второй проект не заводится).
 */
export const FirstLoginView = Schema.Union(
  Schema.Struct({ required: Schema.Literal(false) }),
  Schema.Struct({ required: Schema.Literal(true), resume: Schema.Literal("settings") }),
  Schema.Struct({
    required: Schema.Literal(true),
    resume: Schema.Literal("project"),
    projectId: Schema.String,
    /**
     * Разговор помощника шага «Как проверять работу» (`.omc/plans/chat-acceptance.md`
     * срез 3, Р2-2): последний ран разговора онбординга ЭТОГО проекта формы, если
     * он заведён. Рамка первого входа пропускает страницу `/runs/<id>` только
     * для этого id — права даёт сервер, а не метка `?from=form` в адресе. Нет
     * поля — разговора нет, любой `/runs/…` ведёт в форму.
     */
    assistantRunId: Schema.optional(Schema.String),
  }),
)
export type FirstLoginView = typeof FirstLoginView.Type

/** Session as returned by GET /api/session (null user = logged out). */
export const SessionResponse = Schema.Struct({
  user: Schema.NullOr(User),
  /**
   * Роль вошедшего — ЕДИНСТВЕННЫЙ способ, которым экран узнаёт про полномочия
   * (план `.omc/plans/user-roles.md`, срез 4). Из неё берётся ответ на вопрос
   * «показывать ли пункт меню „Пользователи“».
   *
   * ПОЛЕ НЕОБЯЗАТЕЛЬНОЕ, и это не небрежность. Ролей не существует, пока
   * выключен режим личных аккаунтов: там все равны, спрашивать некого и отвечать
   * нечего. Значение `'user'` в этом состоянии было бы утверждением «мы
   * посмотрели и полномочий нет» — неправдой, из-за которой экран однажды начал
   * бы принимать выключенный режим за понижение в правах. Отсутствие поля
   * означает ровно «вопрос не задавался»: не вошёл, режим выключен или доступ
   * прочитать не удалось.
   *
   * ГРАНИЦА ЗДЕСЬ — НЕ ЭКРАН, А СЕРВЕР. Спрятанный пункт меню — удобство;
   * административные ручки не пустят обычного человека независимо от того, что
   * приехало в этом поле.
   */
  role: Schema.optional(UserRole),
  /**
   * Месячный потолок расхода и то, сколько из него израсходовано (план
   * `.omc/plans/user-claude-creds.md`, срез 3).
   *
   * ПОЛЕ НЕОБЯЗАТЕЛЬНОЕ по той же причине, что и роль: пока режим личных
   * аккаунтов выключен или расход прочитать не удалось, вопрос не задавался, и
   * нули означали бы «спросили, и человек ничего не тратил».
   *
   * `limit: null` — потолка нет; НОЛЬ — законное «нельзя ничего». Расход
   * разделён на два числа: оплаченное своим ключом и оплаченное общей
   * подпиской стенда — какое из них сравнивается с потолком, решает рычаг
   * стенда, и экран об этом не знает.
   *
   * ЭТО ПОКАЗ, А НЕ РЕШЕНИЕ: число обновляется раз в несколько секунд, и
   * отказать или пропустить по нему нельзя — этим занимается сервер в момент
   * обращения к модели.
   */
  /**
   * Форма первого входа (план `.omc/plans/first-login.md`). Сервер присылает
   * поле, только когда форма обязательна; НЕТ поля — форма не нужна (рычаг
   * `FIRST_LOGIN_FORM` выключен, у человека есть проекты, суперпользователь,
   * база не ответила или сервер старый).
   */
  firstLogin: Schema.optional(FirstLoginView),
  quota: Schema.optional(
    Schema.Struct({
      limit: Schema.NullOr(Schema.Number),
      spentOwn: Schema.Number,
      spentShared: Schema.Number,
      /** Расход ключами проектов человека (план `project-subscriptions`). */
      spentProject: Schema.optional(Schema.Number),
    }),
  ),
  /**
   * ВХОД «КАК ПОЛЬЗОВАТЕЛЬ» (задача ALL-26): идёт ли сейчас работа от чужого
   * имени, под кем и кто за этим стоит.
   *
   * Для читателя-аналитика. Администратор может одним нажатием начать работать
   * в системе от имени выбранного человека — чтобы своими глазами увидеть то,
   * что видит он. Пока это идёт, на экране обязана постоянно висеть надпись
   * «вы работаете как …» и кнопка возврата; оба берутся отсюда.
   *
   * ПОЛЯ НЕТ в обычном состоянии — когда человек работает в своём аккаунте.
   * Пустой объект здесь означал бы «вход „как“ идёт, но под кем, мы не знаем»,
   * и экран показал бы надпись без имени.
   *
   * `target` — тот, от чьего имени идёт работа; он же приезжает полем `user`
   * выше, потому что подмена личности на сервере стоит ДО всех проверок
   * владения: сессия отвечает тем же человеком, которого видят остальные
   * маршруты. `admin` — настоящая личность того, кто за экраном; она нужна,
   * чтобы кнопка возврата могла назвать, куда возвращает.
   */
  loginAs: Schema.optional(
    Schema.Struct({
      admin: User,
      target: User,
    }),
  ),
})
export type SessionResponse = typeof SessionResponse.Type

/**
 * Строка списка людей — то, что видит администратор на странице «Пользователи»
 * (GET /api/admin/users; план `.omc/plans/user-roles.md`, срезы 3 и 5).
 *
 * Полей ровно семь, и ни одного лишнего: рядом в службе аутентификации лежат
 * хеш пароля, служебные токены и произвольные метаданные, которым наружу дороги
 * нет.
 *
 * Объявлено здесь, а не на сервере, по той же причине, что и `UserRole`: состав
 * строки читают обе стороны — сервер её сочиняет, экран по ней решает, какие
 * кнопки у человека доступны. Заведи каждая сторона свой набор полей, они
 * разъедутся молча.
 */
export const AdminUserView = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  role: UserRole,
  blocked: Schema.Boolean,
  createdAt: Schema.String,
  /** Сколько проектов числится за человеком. Это же число решает, можно ли его
   * удалить, — и потому считается под административным подключением. */
  projectCount: Schema.Number,
  /**
   * Владелец стенда — тот, чьи полномочия заданы настройками стенда
   * (`LEGACY_OWNER_USER_ID`), а не строкой в таблице.
   *
   * Признак едет на экран отдельным полем, потому что иначе экран не смог бы
   * ответить на вопрос «почему эта кнопка не работает»: правила отказа
   * (нельзя понизить, заблокировать, удалить владельца) живут на сервере и
   * узнают владельца по настройке, которой у экрана нет и быть не должно.
   * Без поля страница показывала бы владельцу живые кнопки, а сервер отвечал
   * бы на них отказом — то есть обещала бы действие, которого не будет.
   */
  isOwner: Schema.Boolean,
  /**
   * Месячный потолок расхода. `null` — потолка нет; НОЛЬ — «нельзя ничего», и
   * экран обязан показывать их по-разному, иначе полный запрет выглядел бы как
   * полная свобода.
   */
  monthlyTokenLimit: Schema.NullOr(Schema.Number),
  /**
   * Израсходовано за текущий месяц — двумя числами: своей подпиской человека и
   * общей подпиской стенда.
   *
   * `null` означает «прочитать не удалось», а не ноль. Разница здесь не
   * педантичность: ноль на экране читается как «человек ничего не тратил», и
   * администратор снял бы с него потолок, глядя на сбой чтения.
   */
  spentOwn: Schema.NullOr(Schema.Number),
  spentShared: Schema.NullOr(Schema.Number),
  /** Третья сумма — ключами проектов (план `project-subscriptions`, Р-11).
   * Необязательная: ответы до этой работы её не несут. */
  spentProject: Schema.optional(Schema.NullOr(Schema.Number)),
  /**
   * Задан ли у человека пароль.
   *
   * `false` означает ровно одно: приглашение выпущено, а ссылку человек ещё не
   * открывал — войти этой учётной записью пока нельзя никак. Признак нужен
   * экрану, чтобы отличить «пригласили и забыли» от «человек работает»: без
   * него обе строки выглядят одинаково живыми.
   *
   * Сам хеш пароля наружу не едет и не может: сервер отдаёт уже посчитанный
   * ответ «да/нет».
   */
  hasPassword: Schema.Boolean,
})
export type AdminUserView = typeof AdminUserView.Type

/**
 * ОДНОРАЗОВАЯ ССЫЛКА, выданная администратору: и на приглашение нового
 * человека, и на новый пароль тому, кто пароль забыл (план
 * `.omc/plans/password-recovery.md`, срез 1).
 *
 * Ответ один на оба случая, потому что действие одно: система выпустила
 * ссылку, администратор передаёт её человеку. Пароля в этом ответе нет и быть
 * не может — его придумает сам человек, открыв ссылку.
 */
export const UserLinkView = Schema.Struct({
  /** Кому выпущена. Идентификатор, а не почта: на нём держится владение
   * проектами, и он же отличает заново заведённого человека от прежнего. */
  userId: Schema.String,
  email: Schema.String,
  /** Полный адрес нашей страницы «Придумайте пароль». Секрет лежит во
   * ФРАГМЕНТЕ адреса (после `#`) — та часть не уходит на сервер и не оседает в
   * журналах промежуточных узлов. */
  link: Schema.String,
  /** Сколько секунд ссылка будет годна. Нужно ровно для надписи рядом с ней. */
  expiresInSeconds: Schema.Number,
  /**
   * Человек с такой почтой уже был заведён, и приглашение ничего не создало —
   * только выпустило новую ссылку. Экран обязан сказать это вслух: иначе
   * администратор решил бы, что завёл второго человека, и стал бы искать его в
   * списке.
   */
  existed: Schema.Boolean,
})
export type UserLinkView = typeof UserLinkView.Type

/** Body for POST /api/projects — create a project. */
export const CreateProjectRequest = Schema.Struct({
  name: Schema.String,
  /** Поставщик ИИ проекта: "anthropic" | "openai" (план `chatgpt-subscription`,
   * срез 4). Нет — Anthropic. Проверяет сервер: OpenAI — только при рычаге. */
  aiVendor: Schema.optional(Schema.String),
})
export type CreateProjectRequest = typeof CreateProjectRequest.Type

/** Body for PATCH /api/projects/:id — update name and/or description. */
export const UpdateProjectRequest = Schema.Struct({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  defaultAgentId: Schema.optional(Schema.String),
  /** "owner/name" to bind a GitHub repo; empty string clears the binding (Plan 4). */
  githubRepo: Schema.optional(Schema.String),
})
export type UpdateProjectRequest = typeof UpdateProjectRequest.Type

/** A pull request opened from the host repo for a task's working branch (Plan 4). */
export const PullRequest = Schema.Struct({
  id: Schema.String,
  taskId: Schema.String,
  runId: Schema.NullOr(Schema.String),
  createdBy: Schema.String,
  kind: Schema.String,
  ciStatus: Schema.String,
  reviewStatus: Schema.String,
  number: Schema.NullOr(Schema.Number),
  branch: Schema.NullOr(Schema.String),
  url: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  /** True when gate 2 (code-PR review) was approved in `gate_approvals` for
   * this PR, independent of GitHub's own `reviewStatus` (backlog: the two can
   * diverge — the human approves in-app while the PR itself stays 'open'). */
  gate2Approved: Schema.Boolean,
  /** The improvement round this PR implements: id of the contract whose
   * approval kicked the Developer. Null on rows written before rounds. */
  contractId: Schema.NullOr(Schema.String),
  /** Every GitHub check of the PR's head commit, one row per job: which
   * pipeline it belongs to, its verdict and a link to the logs. `ciStatus`
   * is the fold of this list; a repo running unit/e2e/lint separately needs
   * the list to say WHICH one is red. Empty when the repo has no checks. */
  checks: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      workflow: Schema.String,
      state: Schema.Literal("passed", "failed", "pending"),
      url: Schema.NullOr(Schema.String),
    }),
  ),
  /** Review threads opened on GitHub and not marked resolved — «незакрытые
   * замечания». Empty means every remark on the PR is closed. */
  unresolvedThreads: Schema.Array(
    Schema.Struct({
      author: Schema.String,
      excerpt: Schema.String,
      url: Schema.NullOr(Schema.String),
      outdated: Schema.Boolean,
    }),
  ),
  /** Сливаемость PR с основной веткой глазами GitHub (feat/pr-conflicts,
   * срез 1): 'mergeable' | 'conflict' | 'unknown' (GitHub ещё считает).
   * Null — ещё не смотрели или GitHub поля не отдаёт (репозиторий без права
   * записи). Строка, а не литерал: старые сборки веба не должны падать на
   * новом значении. */
  mergeState: Schema.optional(Schema.NullOr(Schema.String)),
  /** Проверки проекта, которые у нас не выполнились из-за среды (память,
   * время, нет программы) в запуске этого PR (20.10). Карточка Гейта 2
   * говорит о каждой: «её выполнит CI на GitHub», если у PR есть проверки
   * GitHub, иначе — «не выполнялась нигде». Пусто или нет поля — нечего
   * сказать. */
  envSkippedChecks: Schema.optional(Schema.Array(Schema.String)),
  /** Дорожка набора PR (серия М, срез М4а): id репозитория проекта, если PR
   * открыт в ДОПОЛНИТЕЛЬНЫЙ репозиторий. Нет поля — основной репозиторий
   * (у задачи одного репозитория поле не появляется никогда). */
  projectRepositoryId: Schema.optional(Schema.NullOr(Schema.String)),
  /** Попытки публикации строки — только у дорожки дополнительного (срез
   * М4а): экран судит «застряла ли дорожка без PR» тем же правилом, что
   * сервер (`settledRow` в `repositories/pr-set.ts`). */
  publishAttempts: Schema.optional(Schema.Number),
  /** Репозиторий PR (`owner/name`) — только у задачи с PR не только в основной
   * репозиторий (серия М, срез М4б): карточка Гейта 2 и «Путь задачи»
   * называют каждый PR набора. У задачи одного репозитория поля нет. */
  repoFullName: Schema.optional(Schema.String),
  /** Гейт 2 набора PR (срез М4б): этот PR одобрен человеком, но одобрены ещё
   * не все PR набора — Гейт 2 не пройден (`gate2Approved` пока ложь). Поле
   * только `true` и только у PR набора. */
  gate2LaneApproved: Schema.optional(Schema.Literal(true)),
})
export type PullRequest = typeof PullRequest.Type

/** Один PR набора для показа (серия М, срез М4б, §3.9 п. 34): в каком
 * репозитории и какой. `primary` — основной репозиторий проекта. Старые
 * одиночные поля (`prNumber` / `prUrl`) остаются и называют PR основного. */
export interface PrLaneRef {
  readonly repo: string | null
  readonly number: number | null
  readonly url: string | null
  readonly primary: boolean
}

/**
 * ВЛИВАНИЕ НАБОРА PR НЕ ДОВЕДЕНО (серия М, срез М5, план §3.10).
 *
 * Для читателя-аналитика. У задачи с PR в нескольких репозиториях вливание
 * идёт по одному PR в порядке списка репозиториев. `not_started` — проверка
 * готовности набора нашла PR, который держит, и не влит ни один;
 * `partial` — часть PR влита, а `holder` нет («влито частично»). `reason` —
 * почему держит: спор с основной веткой, красные проверки, GitHub ещё
 * считает, PR не одобрен или не открыт, сбой сервиса (ключ системы отклонён,
 * GitHub не ответил — тогда только «Повторить»), настройки репозитория.
 * `exhausted` — автоповтора больше нет, задача ждёт человека (ничего не
 * откатывается). `since` — когда влит первый PR (начало окна «влито
 * частично»). Выводится сервером из строк PR, отдельного поля нет. У задачи
 * одного репозитория не бывает никогда.
 */
export const MergeSetView = Schema.Struct({
  /** `merged` — набор влит целиком, а решения по Гейту 4 ещё нет: карточка
   * «Все PR влиты — примите задачу» с кнопкой «Принять». `reverting` — человек
   * нажал «Откатить влитое» (срез М6): невлитые PR замораживаются и
   * закрываются, влитые откатываются; система доводит сама.
   * `revert_stopped` — «Откатить влитое» закрыло невлитые PR, но откат влитых
   * завести не удалось (спор, отказ допуска) или его отменили: кнопка
   * «Откатить задачу» покажет, что мешает. */
  state: Schema.Literal("not_started", "partial", "merged", "reverting", "revert_stopped"),
  merged: Schema.Number,
  total: Schema.Number,
  holder: Schema.Struct({
    prId: Schema.String,
    repo: Schema.NullOr(Schema.String),
    number: Schema.NullOr(Schema.Number),
    url: Schema.NullOr(Schema.String),
  }),
  /** `access` — ключ проекта или личный не пускает вливать (кнопка
   * «Доступы»); `accept` — у состояния `merged`: осталось принять. */
  reason: Schema.Literal("conflict", "ci_failed", "waiting", "not_approved", "publish_pending", "service", "access", "blocked", "accept"),
  exhausted: Schema.Boolean,
  since: Schema.NullOr(Schema.String),
  /** У `revert_stopped` (срез М6): откат автоматически невозможен вовсе — код
   * отказа (`revert_merge_unknown`, `revert_method_unsupported`,
   * `revert_no_github`, …); тогда кнопка «Закрыть задачу», а не «Откатить». */
  revertCode: Schema.optional(Schema.String),
  /** У `revert_stopped`: откат отменили, когда часть уже влилась, — код задачи
   * убран из этих репозиториев («откат отменён частично»). */
  revertedRepos: Schema.optional(Schema.Array(Schema.String)),
})
export type MergeSetView = typeof MergeSetView.Type

export const PullRequestsResponse = Schema.Struct({
  pullRequests: Schema.Array(PullRequest),
  /** Вливание набора PR не доведено (срез М5) — см. {@link MergeSetView}. Нет
   * поля — доводить нечего (в том числе у задачи одного репозитория). */
  mergeSet: Schema.optional(MergeSetView),
  /**
   * «До Гейта 2 задача не дошла» — ВЫВОДИТСЯ, а не хранится (срез 1 плана
   * `project-github-token.md`).
   *
   * Для читателя-аналитика. След намерения опубликовать заводится ДО первой
   * попытки, и если публикация не удалась, он так и остаётся строкой без
   * номера PR. Признак «работа сделана, а pull request не появился» — это она
   * и есть; отдельного поля «итог задачи» в системе нет, и заводить его не
   * потребовалось.
   *
   * ВАЖНО: пометка ставится, только когда прогон УЖЕ НЕ РАБОТАЕТ. Тот же след
   * живёт всё время, пока публикация идёт, — без этого условия карточка
   * сообщала бы «до Гейта 2 не дошли» в разгар нормальной успешной публикации.
   */
  gate2Unreached: Schema.optional(Schema.Boolean),
})
export type PullRequestsResponse = typeof PullRequestsResponse.Type

/** Body for POST /api/projects/:id/tasks — create a task (brief) under a project. */
export const CreateTaskRequest = Schema.Struct({
  brief: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  /** Agent to run: a built-in kind (e.g. "planner") or a custom-agent UUID. Defaults to "planner". */
  agentId: Schema.optional(Schema.String),
  /**
   * Каким разговором задача живёт. По умолчанию `session` — сегодняшнее
   * поведение всех существующих вызовов, поэтому поле необязательное.
   *
   * `onboarding` заводит РАЗГОВОР О ПРОЕКТЕ: его сообщения ведёт роль
   * «Онбординг», а не ассистент, и конвейер он не запускает. Режима `task`
   * здесь нет намеренно: одноразовый бриф выбирается не полем, а тем, что у
   * задачи сразу есть текст и исполнитель, — добавь его сюда, и у одного
   * решения появилось бы два владельца.
   *
   * Сервер принимает `onboarding` только при включённом `ONBOARDING_ENABLED`:
   * форма запроса и разрешение — разные вопросы, и второй решает сервер.
   */
  mode: Schema.optional(Schema.Literal("session", "onboarding")),
  /**
   * ЗАЧЕМ заводится задача — сегодня значение одно: `launch-fix`, задача,
   * которую роль «Онбординг» ставит кнопкой `create_task` из разговора, чтобы
   * проект запустился (замокать сервис, починить сборку). Кнопка «Поставить
   * задачу на починку» у красных проверок задачи его НЕ шлёт: это сборка
   * задачи, а не запуск проекта.
   *
   * Нужно шагу «Запуск» (`.omc/plans/launch-step-required.md`): пока проект
   * не прошёл шаг, обычную задачу не завести, а задачу, которая этот шаг и
   * чинит, — можно. Это подсказка маршруту, а не граница безопасности: задача
   * на починку идёт тем же конвейером, что и любая другая.
   */
  purpose: Schema.optional(Schema.Literal("launch-fix")),
  /**
   * ОТКУДА ОТКРЫТ РАЗГОВОР ОНБОРДИНГА (`.omc/plans/chat-acceptance.md` срез 3,
   * замер Р-8). Значение одно: `form_assistant` — кнопка «Заполнить с
   * помощником» на шаге «Как проверять работу» формы первого входа. Сервер
   * принимает его только у `mode: "onboarding"` и только при включённом
   * рычаге `FORM_ASSISTANT`; тогда разговор получает отметку происхождения, а
   * ответ — решение «будить ли роль» (`assistantWake`). Прочие вызовы поля не
   * шлют и ведут себя как раньше.
   *
   * Почему строка, а не закрытый перечень. То же поле — пометка источника
   * текста для стража паролей (`human-text-guard.ts`, план `test-creds`):
   * кнопка роли «Поставить задачу» шлёт `role_action`, и страж сам решает,
   * верить ли пометке; незнакомую он читает как «человек» и переспрашивает
   * (422). Закрытый перечень отвергал бы такие запросы целиком ответом 400
   * «invalid body» — так с PR #395 и было: кнопка роли онбординга перестала
   * ставить задачи. Значение `form_assistant` по-прежнему узнаётся точным
   * сравнением в ручке.
   *
   * Второе значение — `form_landing` (план `all8-finish`, срез 3): рабочий
   * чат, который заводит финал формы первого входа. Только у рабочего чата и
   * одна на проект; в такой чат сервер кладёт карточку «Нашли программы».
   */
  origin: Schema.optional(Schema.String),
})
export type CreateTaskRequest = typeof CreateTaskRequest.Type

/** Body for POST /api/tasks/:id/runs — start a new run for a task. */
export const CreateRunRequest = Schema.Struct({
  /** Agent to run: a built-in kind (e.g. "planner") or a custom-agent UUID. Defaults to "planner". */
  agentId: Schema.optional(Schema.String),
  /** Указание человека к повтору упавшего шага Разработчика: ложится в ленту
   * его репликой и в хвост брифа. Учитывается только при повторе шага. */
  instruction: Schema.optional(Schema.String),
  /** Повторить ТОЛЬКО упавший шаг: если повторять нечего, отказ
   * `step_not_retryable`, а не новый ход ПМ (кнопка «Перезапустить шаг»). */
  stepOnly: Schema.optional(Schema.Boolean),
  /** «Починить по подсказке» (план `step-failure-triage`, срез 1): повторить
   * упавший шаг Разработчика с подсказкой ЭТОГО разбора. Текста подсказки в
   * запросе нет — сервер берёт его из своей строки разбора и проверяет, что
   * разбор относится к самому новому сбою задачи. Без `stepOnly` не читается. */
  triageId: Schema.optional(Schema.String),
})
export type CreateRunRequest = typeof CreateRunRequest.Type

/** One version entry of a project document — a content-bearing artifact row.
 * `version` is the `created_at` ordinal within the document group (1..N, newest
 * highest); `artifactId` addresses GET /api/projects/:id/documents/:artifactId. */
export const ProjectDocumentVersion = Schema.Struct({
  artifactId: Schema.String,
  runId: Schema.String,
  version: Schema.Number,
  createdAt: Schema.String,
  /** Set only for `section: "contracts"` groups: `"approved"` for the newest
   * version, `"superseded"` for earlier ones. Omitted for pipeline/product. */
  status: Schema.optional(Schema.Literal("approved", "superseded")),
  /** The artifact row's `ref` column, when set (e.g. a git path like
   * `docs/foo.md` for committed product documents). Omitted when null. */
  ref: Schema.optional(Schema.String),
})
export type ProjectDocumentVersion = typeof ProjectDocumentVersion.Type

/** Documents-tab section a document group belongs to — see `docSection` in
 * `@self/server`'s app.ts for the `kind` -> section mapping. */
export const ProjectDocumentSection = Schema.Literal("contracts", "pipeline", "product")
export type ProjectDocumentSection = typeof ProjectDocumentSection.Type

/** A logical project document: content-bearing artifact rows grouped by
 * `(project_id, kind, coalesce(agent_id::text, title))`. `versions` is
 * newest-first; `latestContent`/`latestCreatedAt` mirror `versions[0]`. */
export const ProjectDocument = Schema.Struct({
  kind: Schema.String,
  /** Display-only document title from the producing agent def; null on legacy rows. */
  title: Schema.NullOr(Schema.String),
  /** Producing custom-agent UUID; null for built-ins (grouped by title). */
  agentId: Schema.NullOr(Schema.String),
  latestContent: Schema.NullOr(Schema.String),
  versionCount: Schema.Number,
  latestCreatedAt: Schema.String,
  /** Documents-tab section this group renders under. Optional for backward
   * compatibility with older server responses. */
  section: Schema.optional(ProjectDocumentSection),
  versions: Schema.Array(ProjectDocumentVersion),
})
export type ProjectDocument = typeof ProjectDocument.Type

/** Response of GET /api/projects/:id/documents — one entry per document group,
 * newest document group first (by latestCreatedAt). */
export const ProjectDocumentsResponse = Schema.Struct({
  documents: Schema.Array(ProjectDocument),
})
export type ProjectDocumentsResponse = typeof ProjectDocumentsResponse.Type

/** Response of GET /api/projects/:id/documents/:artifactId — one version's content. */
export const ProjectDocumentVersionResponse = Schema.Struct({
  artifactId: Schema.String,
  content: Schema.NullOr(Schema.String),
})
export type ProjectDocumentVersionResponse = typeof ProjectDocumentVersionResponse.Type

/** Response of POST /api/projects/:id/documents/save — the newly inserted
 * artifact version's id and creation timestamp (201). */
export const SaveDocumentResponse = Schema.Struct({
  artifactId: Schema.String,
  createdAt: Schema.String,
})
export type SaveDocumentResponse = typeof SaveDocumentResponse.Type

/** Response of GET /api/runs/:id — run detail with stages + roadmap. */
export const RunDetailResponse = Schema.Struct({
  run: Run,
  stages: Schema.Array(Stage),
  roadmap: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
  /** Where the NEXT user message on this run will be routed. Optional for
   * backward compat with older clients/responses. */
  messageRoute: Schema.optional(Schema.Literal("pm", "assistant")),
  /** Прогон устарел: у задачи есть более новый, и работа идёт там — его id.
   * Сообщение с такой страницы роль не запускает (сервер отвечает 409
   * `stale_run`), композер ведёт к актуальной. `null` / нет — прогон
   * актуален или без задачи. */
  currentRunId: Schema.optional(Schema.NullOr(Schema.String)),
  /** Способ проверки задачи (шаг «Приёмка», `.omc/plans/acceptance-mode.md`
   * §3.5): записанный на круг проверок, а до старта круга — способ проекта.
   * `none` — «смотреть нечего»: после Гейта 2 только AQA, без превью, QA и
   * Гейта 3. Нет / `null` — как раньше (наше превью). */
  checkMode: Schema.optional(Schema.NullOr(Schema.Literal("ours", "their_pr", "staging", "none", "self_check"))),
  /** Способ проверки ПРОЕКТА (настройка «Приёмка»), а не задачи: по нему экран
   * отличает «смотреть нечего у проекта» от «смотреть нечего у этой задачи по
   * контракту» (план `multi-ways.md`). `null` — «Приёмка» к проекту не
   * применяется или выключена; нет поля — старый сервер. */
  projectCheckMode: Schema.optional(Schema.NullOr(Schema.Literal("ours", "their_pr", "staging", "none", "self_check"))),
  /** Вариант Б: где шла последняя проверка задачи — превью PR заказчика и его
   * версия (Гейт 4 показывает ссылку на превью этой версии). Нет / `null` —
   * проверки на превью заказчика не было. */
  acceptanceTarget: Schema.optional(Schema.NullOr(AcceptanceTarget)),
  /** Вариант В: ожидание/остановка проверки на задаче, «Влита · не принята»,
   * можно ли Гейт 4 «сошлось» и принять без проверки. Нет / `null` — задача
   * не на тестовом окружении заказчика. */
  staging: Schema.optional(Schema.NullOr(StagingTaskState)),
  /** Способ Д «проверяю сам на своём стенде»: где задача — вливание, ожидание
   * выкладки, остановка, готова к проверке (`.omc/plans/self-check-way.md`
   * §6.6). Нет / `null` — задача не способа Д, закрыта или ещё не дошла до
   * вливания. */
  selfCheck: Schema.optional(Schema.NullOr(SelfCheckTaskState)),
  /** «Настройте, где проверять» (срез 6): задача стоит (`setup_required`) или
   * проверка запускается после настроек (`setup_resuming`); `mergeHeld` —
   * одобренный код ждёт вместе с задачей. `null` — не стоит; нет поля — старый
   * сервер. */
  checkSetup: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        stop: Schema.Literal("setup_required", "setup_resuming"),
        mergeHeld: Schema.Boolean,
      }),
    ),
  ),
  /** Карточка «Что случилось» последнего сбоя этого прогона (план
   * `step-failure-triage`, срез 0): панель «Следующий шаг» повторяет её
   * главную кнопку. `null` — прогон не упал, карточки нет или рычаг
   * `FAILURE_TRIAGE` выключен; нет поля — старый сервер. */
  triage: Schema.optional(Schema.NullOr(TriageCardRef)),
  /** Сбой есть, карточки нет (случился до включения рычага): панель
   * предлагает «Разобраться» — `POST /api/tasks/:id/triage`. */
  triageStartable: Schema.optional(Schema.Boolean),
  /** PR не открылся: работа задачи спорит с основной веткой (спор при первой
   * публикации). Панель «Следующий шаг» и строка ленты показывают «Поручить
   * Разработчику разрешить конфликт» — `POST /api/conflicts/:id/to-developer`.
   * `null` — открытого спора публикации нет; нет поля — старый сервер. */
  publishConflict: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        resolutionId: Schema.String,
        files: Schema.Array(Schema.String),
        base: Schema.String,
      }),
    ),
  ),
})
export type RunDetailResponse = typeof RunDetailResponse.Type

/** Item of GET /api/runs — run plus enough project/brief context for a list view. */
export const RunListItem = Schema.Struct({
  ...Run.fields,
  projectName: Schema.String,
  brief: Schema.String,
})
export type RunListItem = typeof RunListItem.Type

export const RunList = Schema.Array(RunListItem)
export type RunList = typeof RunList.Type

/** Author of a run-chat message: a user turn, agent output, or a system event. */
export const MessageRole = Schema.Literal("user", "agent", "system")
export type MessageRole = typeof MessageRole.Type

/** A single row of a run's unified chat timeline (`run_messages`). `seq` is a
 * bigserial cast to int server-side (SELECT seq::int), so it decodes as a plain
 * number here. `stageKind`/`stageId` are set on agent/system stage events. */
export const RunMessage = Schema.Struct({
  id: Schema.String,
  runId: Schema.String,
  /** Producing stage; null for user messages and non-stage system events. */
  stageId: Schema.optional(Schema.NullOr(Schema.String)),
  role: MessageRole,
  /** Stage kind descriptor; null when not tied to a stage. */
  stageKind: Schema.optional(Schema.NullOr(Schema.String)),
  /** Message subtype descriptor; null when not further classified. */
  messageKind: Schema.optional(
    Schema.NullOr(
      Schema.Literal(
        "tool-trace",
        "stage-note",
        "question",
        "gate-request",
        "verdict",
        "artifact",
        "role-report",
        /** Карточка онбординга. Вид ОДИН на весь онбординг: что именно за
         * карточка — дискриминатор `card` внутри payload (OnboardingCard в
         * onboarding.ts, там же — почему так и почему разбор обязан быть
         * исчерпывающим). */
        "onboarding-card",
        /** Карточка разрешения спора о слиянии: «вот что я решил по каждому
         * спорному файлу» и две кнопки. Показывается ТОЛЬКО в режиме
         * `conflict_approval='ask'`; в режиме по умолчанию система применяет
         * решение сама и пишет заметку. Не `gate-request` намеренно: предикаты
         * неотвеченного гейта считают именно его, и карточка стала бы пятым
         * гейтом (§4.3 плана `pr-conflicts.md`). */
        "conflict-request",
        /** Карточка «выполнить команду на сервере, доступном через SSH?».
         * Появляется, когда роль «Менеджер» просит добыть деталь для
         * договорённости с чужого сервера. Пока человек не ответил, на сервере
         * не происходит ничего, а ход роли ждёт. Не `gate-request` намеренно —
         * по той же причине, что и карточка спора о слиянии: предикаты
         * неотвеченного гейта считают ровно четыре гейта. Форма содержимого —
         * `SshCommandRequestPayload` в `ssh.ts`. */
        "ssh-command-request",
        /** Карточка «Менеджер: что нужно для проверки» (план
         * `qa-programs-instructions`, срез С1): вопросы о данных и окружении
         * после «Одобрить» на Гейте 1. Пока человек не ответил или не нажал
         * «Пропустить», Разработчик не стартует. Не `gate-request` по той же
         * причине, что у карточки спора: предикаты неотвеченного гейта
         * считают ровно четыре гейта. Форма — `CheckQuestionsPayload`. */
        "check-questions",
        /** Карточка «Разработчик изменил программу, которой нет в
         * договорённости» (план `qa-programs-instructions`, срез С4): сверка
         * изменённых файлов перед проверкой. Ход задачи не останавливает;
         * кнопки «Добавить к проверке» / «Оставить как есть». Форма —
         * `ProgramDriftPayload`. */
        "program-drift",
        /** Карточка «Изменения в X не будут опубликованы» (план
         * `qa-programs-instructions`, срез М2): роль изменила копию
         * дополнительного репозитория, в который задаче писать пока нельзя.
         * Изменения остаются в рабочем месте; кнопки «Отменить изменения» /
         * «Оставить как есть». Ход задачи не останавливает. Форма —
         * `RepoUnpublishedPayload`. */
        "repo-unpublished",
        /** Карточка «QA: данные для проверки» (задача ALL-23, пункт 11):
         * выбранные из тест-плана фичи (часть qa контракта фичи)
         * случаи этой задачи и данные, которые им нужны на тестовом сервере.
         * Пока человек не подтвердил наличие данных, проверка не начинается.
         * Не `gate-request` по той же причине, что у карточки спора:
         * предикаты неотвеченного гейта считают ровно четыре гейта. Форма —
         * `QaSeedsPayload`. */
        "qa-seeds",
        /** Карточка «GitHub не закрыл PR» (план `qa-programs-instructions`,
         * срез М4а): задачу с набором PR закрыли без принятия, а часть PR на
         * GitHub осталась открытой. Кнопка «Закрыть оставшиеся PR» повторяет
         * закрытие. Форма — `PrSetCloseFailedPayload`. */
        "pr-set-close-failed",
      ),
    ),
  ),
  /** Structured event data keyed by {@link RunMessage.messageKind}; null for
   * legacy/plain messages. Persisted as jsonb. Narrow via the per-kind payload
   * helper types below (QuestionPayload, GateRequestPayload, …) at read sites. */
  payload: Schema.optional(Schema.NullOr(Schema.Unknown)),
  /** Вложения сообщения человека (план `file-attachments`): в базе у
   * сообщения лежат только их id, выдача ленты дописывает остальное из
   * таблицы вложений. Нет поля — вложений нет. */
  attachments: Schema.optional(Schema.Array(AttachmentView)),
  content: Schema.String,
  /** Set on terminal agent messages (planner cost). Null otherwise. */
  costUsd: Schema.optional(Schema.NullOr(Schema.Number)),
  /** Builtin kind or custom-agent UUID that produced this message; null for user/system. */
  agentId: Schema.optional(Schema.NullOr(Schema.String)),
  /** Denormalized agent title for UI display; null for user/system. */
  agentTitle: Schema.optional(Schema.NullOr(Schema.String)),
  consumed: Schema.Boolean,
  seq: Schema.Number,
  createdAt: Schema.String,
})
export type RunMessage = typeof RunMessage.Type

/** Narrow TS shapes for {@link RunMessage.payload} keyed by `messageKind`. These
 * are lightweight read-site helpers (PoC): the Schema keeps `payload` as an
 * opaque jsonb bag; callers cast the decoded `unknown` to the matching type. */
/** `messageKind: "question"` — clarifying questions posted by the PM.
 *
 * Один вариант ответа, который роль предлагает к вопросу. `recommended` —
 * тот, что роль вписала бы в контракт, промолчи человек; после
 * нормализации на сервере он всегда стоит первым и он один. */
export type QuestionOption = { label: string; hint?: string; recommended?: boolean }
/** Один вопрос роли. `options` отсутствует у вопроса со свободным ответом
 * (адрес, срок — то, что роль угадать не может); `multi` — допускается
 * несколько ответов сразу.
 *
 * `topic` — о чём вопрос (задача ALL-23, часть 1): `product` — о продукте,
 * `dev` — об устройстве разработки. Продуктовые вопросы человек получает
 * всегда и всегда первыми; вопросы по разработке — только если у него включена
 * личная настройка «Advanced: ask development questions», иначе на них
 * отвечает агент Разработчик. Поле необязательное: вопрос без пометки
 * считается продуктовым (так выглядят все карточки, записанные до этой
 * задачи). */
export type QuestionItem = {
  question: string
  options?: QuestionOption[]
  multi?: boolean
  topic?: "product" | "dev"
}
/** `questions` — тексты вопросов, как было всегда (их читает старый экран и
 * любой прежний потребитель). `items` — те же вопросы с вариантами (читает
 * новый экран). Оба поля пишет один нормализатор, поэтому разойтись они не
 * могут. `omitted` — сколько вопросов роль задала сверх лимита за ход и
 * задаст следующим ходом. Старые карточки в базе несут только `questions`. */
export type QuestionPayload = { questions: string[]; items?: QuestionItem[]; omitted?: number }
/** `messageKind: "check-questions"` — вопросы Менеджера о данных и окружении
 * для проверки, заданные к версии договорённости `contractId`. Состояние
 * карточки (ждёт / отвечено / пропущено / устарела) живёт в договорённости
 * (`Contract.checkQuestions`), а не здесь: карточка в ленте неизменна. */
export type CheckQuestionsPayload = { contractId: string; version: number; items: QuestionItem[] }
/** `messageKind: "program-drift"` — сверка файлов нашла программу вне
 * договорённости (срез С4). `files` — до пяти изменённых файлов, `more` —
 * сколько ещё. `decision` дописывается, когда человек нажал кнопку. */
export type ProgramDriftPayload = {
  taskId: string
  programId: string
  name: string
  kind: ProgramKind
  files: string[]
  more: number
  decision?: "added" | "kept"
}
/** `messageKind: "repo-unpublished"` — роль изменила копию дополнительного
 * репозитория «только для чтения» (срез М2). `files` — до пяти изменённых
 * файлов, `more` — сколько ещё. `decision` дописывается, когда человек нажал
 * кнопку: `discarded` — изменения в копии отменены, `kept` — оставлены. */
export type RepoUnpublishedPayload = {
  taskId: string
  repositoryId: string
  fullName: string
  files: string[]
  more: number
  decision?: "discarded" | "kept"
  /** Почему карточка: нет поля — роль изменила копию «только для чтения»;
   * `key` — в изменениях найден ключ Anthropic, они не зафиксированы. */
  reason?: "key"
}
/** `messageKind: "pr-set-close-failed"` — PR набора, которые GitHub не закрыл
 * при закрытии задачи (срез М4а). `prs` — «shop/api #12, …»; `resolved`
 * дописывается, когда повтор закрыл все оставшиеся. */
export type PrSetCloseFailedPayload = {
  taskId: string
  prs: string
  resolved?: boolean
}
/** Один случай тест-плана фичи на карточке «QA: данные для проверки»: что
 * проверяем и какие данные для этого нужны на тестовом сервере. */
export type QaSeedsCase = { title: string; seeds: string[] }
/** `messageKind: "qa-seeds"` — выбранные случаи тест-плана и нужные им данные
 * (ALL-23, часть 3). `cases` — ровно те случаи, что относятся к этой задаче;
 * `all` — отбор не нашёл похожих и показывает весь тест-план; `seeds` — те же
 * данные одним списком (их человек отмечает как отсутствующие); `missing` и
 * `decision` дописываются, когда человек нажал кнопку: `ready` — данные есть,
 * проверка пошла, `missing` — данных не хватает, проверка ждёт. Состояние
 * ожидания живёт в договорённости (`contracts.qa_seeds_state`), а не здесь:
 * карточка в ленте неизменна, кроме этой отметки. */
export type QaSeedsPayload = {
  contractId: string
  taskId: string
  cases: QaSeedsCase[]
  seeds: string[]
  all?: boolean
  missing?: string[]
  decision?: "ready" | "missing"
}
/** `messageKind: "gate-request"` — a human gate surfaced in the decision feed. */
export type GateRequestPayload = {
  gateNo: 1 | 2 | 3 | 4
  contractId?: string
  prId?: string
  /**
   * Только у Гейта 4: AQA закончила ход, не сказав по критериям приёмки
   * ничего — ни с первой попытки, ни с переспроса. Принимать нечего, поэтому
   * карточка показывает предупреждение и НЕ показывает кнопку «Сошлось»:
   * единственный осмысленный ход — запустить AQA заново.
   *
   * Признак, а не текст: карточку интерфейс рисует из словаря (RU/EN), поле
   * `content` он не показывает вовсе — честный текст на сервере человек без
   * этого признака просто не увидел бы.
   */
  noVerdict?: true
  /**
   * Только у Гейта 2: карточку выложил не цикл «Developer → Reviewer», а
   * подхват PR, открытого человеком вручную (`pr-monitor.ts`). Внутренний
   * ревьюер этот код мог не смотреть — карточка это называет, решает человек.
   */
  origin?: "adopted"
  /**
   * Только у Гейта 3 при варианте Б (превью PR заказчика): версия PR, на
   * которой шла охота, и — если к Гейту 3 вершина PR уже другая — нынешняя
   * вершина (`unknown` — прочитать не удалось). Карточка называет версию и
   * предупреждает «проверка шла по прошлой версии PR».
   */
  checkedSha?: string
  headNow?: string
  /**
   * Вариант В (тестовое окружение после вливания): карточка Гейта 3/4 про
   * staging. `checkedSha` — версия staging, на которой шла проверка;
   * `headNow` — версия staging сейчас, если она другая (`unknown` — не
   * прочиталась).
   */
  variant?: "staging"
  /** Вариант В: версия staging к моменту карточки больше не содержит вливания
   * задачи (`not_contained`) или его откатили (`reverted`). */
  versionProblem?: "not_contained" | "reverted"
  /** Вариант В: соседи на staging — названия влитых после задачи задач проекта
   * (готовым списком «А», «Б») и сколько изменений не из задач системы. */
  neighbourTasks?: string
  neighbourOthers?: number
  /** Вариант В: дифф задачи затрагивает код самой проверки — «посмотрите
   * сами» (`CHECKER_PATHS`). */
  checkerTouched?: true
  /** Вариант В: версия нашей системы, которая проверяла. */
  checkerVersion?: string
  /** Только у Гейта 3: охота действительно смотрела продукт («чисто», «вне
   * контракта», «остановлена», «прервана»). Нет — «не смогла наблюдать»,
   * «неразборный ответ» или «проверка не подтверждена»: приёмка В такую проверку не
   * засчитывает. */
  observed?: true
  /** Только у Гейта 3: нет записанного наблюдения ни по одному критерию,
   * «проверка не подтверждена» (ALL-36). Признак, а не текст: карточку рисует словарь. */
  checkNotConfirmed?: true
  /** Только у Гейта 4: есть ли записанное наблюдение экрана на текущей версии кода
   * и какие критерии с проверкой на экране подтверждения не имеют (`AC-n`). Нет поля — карточка старше этого правила
   * или факты не прочитались: про экран карточка молчит. */
  screenSeen?: boolean
  unseenScreen?: readonly string[]
  /** Только у Гейта 4 при варианте В: версия staging на вердикте AQA
   * (засчитана — `ok`) и сколько критериев решено наблюдением. */
  stagingVerdict?: "ok" | "not_contained" | "reverted" | "unreadable"
  observedCriteria?: number
  /** Только у Гейта 4: это ИТОГ ПРОВЕРКИ БЕЗ РАЗРАБОТКИ (план
   * `already-implemented-check`, срез 2б) — кнопки «Закрыть задачу» и
   * «Доделать». `verifyBase` — версия основной ветки (7 знаков), на которой шла
   * проверка; `verifyMoved` — между охотой и автотестами ветка ушла вперёд,
   * проверку стоит повторить (И-6). */
  verifyOnly?: true
  verifyBase?: string
  verifyMoved?: true
  /** Только у Гейта 4: автотесты AQA выключены (настройка проекта
   * «Автотесты (AQA)» или рычаг стенда `AQA_ROLE`) — роль не звалась. Список —
   * критерии «автотестом» (`AC-n`): у них на карточке строка «автотесты
   * выключены в проекте», а не «ждут проверки». Пустой список — таких
   * критериев нет, но строка о выключенных автотестах всё равно видна. */
  aqaDisabled?: readonly string[]
  /** Кто выключил автотесты: `stand` — рычаг стенда `AQA_ROLE` (строка
   * «выключены на стенде»); нет поля — настройка проекта. */
  aqaDisabledBy?: "stand"
  /** Только у Гейта 4: Manual QA этого круга нашёл проблемы только ВНЕ
   * договорённости, и Гейт 3 одобрила система (план «Manual QA и AQA как два
   * агента», срез 4, В-3). Названия находок — карточка перечисляет их строкой
   * «вне договорённости»; починка по ним не запускалась. Нет поля — не было. */
  qaOutsideFindings?: readonly string[]
  /** Только у Гейта 4: круг по правилу мест, кейсов «на экране» нет, автотесты
   * выключены — после одобрения кода платформа ничего не проверяла (таблица
   * путей §2, строка 11; план «Manual QA и AQA как два агента», срез 6б). */
  nothingCheckedAfterCode?: true
  /** Прогон тестов системой: тесты AQA прошли, а упали тесты проекта, которых
   * AQA не писала (план «Manual QA и AQA как два агента», ревью 2в, О-4а) —
   * строки упавших. На карточке — «возможно, их сломала задача — проверьте» и
   * «Вернуть Разработчику с этим списком». */
  foreignFailedTests?: readonly string[]
}
/**
 * `messageKind: "conflict-request"` — карточка «ветки разошлись, вот что я
 * предлагаю оставить» с кнопками «Согласен» / «Замечания».
 *
 * Рисуется только в режиме `conflict_approval='ask'`. `resolutionId` — строка
 * `conflict_resolutions`, к которой относятся обе кнопки; `files` — решение по
 * каждому спорному файлу словами роли; `raw` держит ответ роли как есть, когда
 * он не разобрался в структуру: карточка тогда показывает текст, а кнопки всё
 * равно работают (деградация, не отказ — §4.7 плана `pr-conflicts.md`).
 */
export type ConflictRequestPayload = {
  resolutionId: string
  prNumber?: number | null
  branch?: string | null
  files: { path: string; explanation: string }[]
  raw?: string | null
  /** Спор в PR дополнительного репозитория (серия М, срез М4б): его
   * `owner/name`. Нет поля — основной репозиторий. */
  repo?: string
}
/** `messageKind: "onboarding-card"` — карточка онбординга. Форма содержимого
 * объявлена схемой `OnboardingCard` в `onboarding.ts` (там же живут все прочие
 * схемы онбординга: род доступа, вид ссылки, категория инфраструктуры). Здесь —
 * только литерал вида сообщения; разбирать содержимое следует
 * `tryDecodeOnboardingCard`, чтобы незнакомая ветвь стала явной фразой на
 * экране, а не пустотой. */
/** `messageKind: "verdict"` — a reviewer's human-readable verdict summary.
 *
 * A Schema rather than a bare `type` because of `raw`: the reviewer already
 * stored the unparsable reply under this key, but the field existed in no type
 * at all, so nothing validated it and nothing could safely read it. It is the
 * only surviving evidence when a verdict does not parse (finding #15's
 * observability half) — legalising it here is what lets AQA and the PM store
 * theirs the same way. */
export const VerdictPayload = Schema.Struct({
  approved: Schema.Boolean,
  issuesCount: Schema.Number,
  summary: Schema.optional(Schema.String),
  /** The raw model reply (truncated), present ONLY when parsing failed. */
  raw: Schema.optional(Schema.String),
})
export type VerdictPayload = typeof VerdictPayload.Type
/** `messageKind: "artifact"` — a produced commit (full sha). */
export type ArtifactPayload = { commit: string }
/** Substitutions for a structured feed note. Only flat scalars: the values are
 * inserted verbatim into the phrase the web assembles, and anything richer
 * would need a renderer of its own. */
export type StageNoteParams = Readonly<Record<string, string | number>>

/** `messageKind: "stage-note"` — optional tone for a failure/warning note; absent
 * on routine notes (start/finish), which stay visually quiet regardless.
 *
 * ЗАМЕТКА КАК ПАРА «КЛЮЧ + ПАРАМЕТРЫ» (срез 5 плана `llm-i18n.md`).
 *
 * Для читателя-аналитика. Служебная строка в ленте («модель оборвалась», «PR не
 * опубликован») раньше сохранялась готовой русской фразой, и человек с
 * английским интерфейсом читал её по-русски. Теперь новая заметка кладёт рядом
 * `noteKey` — имя фразы — и `noteParams` — то, что в неё подставляется; фразу
 * собирает экран на языке ЗАДАЧИ (лента одна на всех, у неё один язык).
 *
 * Готовый текст при этом ОСТАЁТСЯ в `content` как запасной: старая история
 * ключа не имеет, часть мест его ещё не проставляет, и обе эти заметки обязаны
 * показываться как есть, без единой ветки в коде экрана. Миграции истории нет. */
export type StageNotePayload = {
  level: "info" | "warn" | "error"
  /** Имя фразы в словарях веба, раздел `feedNotes` (например `stopTruncated`).
   * Ключ, которого словарь не знает, равносилен его отсутствию. */
  noteKey?: string
  /** Подстановки фразы: `{files}` в шаблоне берёт `noteParams.files`. */
  noteParams?: StageNoteParams
  /** Файлы, сданные ролью через `.sdai/deliverables/`: экран показывает их
   * прямо в заметке — картинку картинкой, прочее ссылкой на скачивание.
   * Идентификаторы едут ЗДЕСЬ, а не добываются отдельным запросом: заметка уже
   * знает всё, что нужно, и второй поход в сеть ради имени файла — лишний
   * способ показать пустоту, когда он не удался. */
  attachments?: readonly StageNoteAttachment[]
  /** Карточка отката задачи (план `task-revert.md`, срез 2): по ней экран
   * рисует кнопки «Отменить откат» / «Повторить» и ссылку на PR отката. */
  revert?: TaskRevertCardRef
  /** Карточка «Что случилось» у упавшего шага (план `step-failure-triage`,
   * срез 0): чья это проблема и кнопки, выбранные сервером. Стоит либо на
   * своей строке под строкой сбоя, либо дописана в уже существующую карточку
   * сбоя (остановка по ключу Claude) — вторая карточка не появляется. */
  triage?: TriageCardRef
  /** Строка «Проверено, передано AQA» (план «Manual QA и AQA как два агента»,
   * срез 4): названия находок вне договорённости. Их же показывает Гейт 4. */
  outsideFindings?: readonly string[]
}

/** Один сданный файл: строка `artifacts` вида `kind='file'`. Байты лежат за
 * `/api/artifacts/{id}/content` — тем же адресом, что и кадры проверок. */
export type StageNoteAttachment = {
  id: string
  name: string
  mime: string
}
export function isStageNotePayload(p: unknown): p is StageNotePayload {
  if (typeof p !== "object" || p === null) return false
  const level = (p as { level?: unknown }).level
  return typeof level === "string" && ["info", "warn", "error"].includes(level)
}

/** Response of GET /api/runs/:id/messages — the run's chat timeline, seq ASC. */
export const RunMessagesResponse = Schema.Struct({
  messages: Schema.Array(RunMessage),
})
export type RunMessagesResponse = typeof RunMessagesResponse.Type

/** Body for POST /api/runs/:id/messages — a user turn in the run chat (M4). */
export const CreateRunMessageInput = Schema.Struct({
  content: Schema.String,
})
export type CreateRunMessageInput = typeof CreateRunMessageInput.Type

/** Response of POST /api/runs/:id/revise — the run re-entered `running` (M4). */
export const ReviseRunResponse = Schema.Struct({
  run: Run,
})
export type ReviseRunResponse = typeof ReviseRunResponse.Type

/** Verification lifecycle of one acceptance criterion (Milestones panel).
 *  pending       — no AQA coverage yet
 *  tests_written — AQA authored a test for this criterion (what stage success proves)
 *  failed        — a test for this criterion was run and failed
 *  sealed        — gate 4 closed as `matched`; the criterion is final
 * `passed` is deliberately absent until Phase 3: no Phase-1 writer can
 * distinguish "test authored" from "test observed green" (Principle 3). */
export const CriterionStatus = Schema.Literal("pending", "tests_written", "failed", "sealed", "passed")
export type CriterionStatus = typeof CriterionStatus.Type

/** The subset of `CriterionStatus` an AQA run may assert per criterion (Phase 3).
 * `pending`/`sealed` are not AQA-assertable: `pending` is the pre-AQA default and
 * `sealed` is gate 4's terminal human decision (Principle 3). */
export const AqaCriterionStatus = Schema.Literal("tests_written", "failed", "passed")
export type AqaCriterionStatus = typeof AqaCriterionStatus.Type

/** One entry of the AQA structured verdict block. `ref` is the `[AC-n]` handle
 * `renderContractForAqa` renders; the caller maps it back to a criterion id. */
export const AqaCriterionVerdict = Schema.Struct({
  ref: Schema.String,
  status: AqaCriterionStatus,
  note: Schema.optional(Schema.String),
  /** Declarative UI scenario for this criterion (closed verb set; validated
   * server-side by `parseUiScenario` — kept opaque here so the schema does not
   * duplicate the verb grammar). Exactly one of `uiScenario`/`notUi` must be
   * present per the AQA output contract; the enforcement lives in the verdict
   * rule, which maps "neither" to `tests_written`, not here — a single odd
   * entry must not void the whole report (tolerant-parse stance). */
  uiScenario: Schema.optional(Schema.Unknown),
  /** Explicit refusal to observe through the UI, with the reason. */
  notUi: Schema.optional(Schema.Struct({ why: Schema.String })),
  /** The skeptic's one-line verdict for this criterion (mutation cycle
   * outcome). Absent = the skeptic never spoke — visible in data, not only in
   * the trace. */
  skeptic: Schema.optional(Schema.String),
})
export type AqaCriterionVerdict = typeof AqaCriterionVerdict.Type

/** Structured per-criterion verdict block an AQA run appends as a fenced ```json
 * block (Phase 3, §6.2). Parsed tolerantly by `parseAqaCriteriaReport`; a missing
 * or malformed block degrades to the Phase-1 coarse `tests_written` write. */
export const AqaCriteriaReport = Schema.Struct({
  criteria: Schema.Array(AqaCriterionVerdict),
})
export type AqaCriteriaReport = typeof AqaCriteriaReport.Type

/** A pointer to an artifact a QA detector produced for a bug (video recording,
 * trace, screenshot, log). Free-form on purpose: every vendor names these
 * differently and the orchestrator only ever stores/links them. */
export const BugArtifactRef = Schema.Struct({
  kind: Schema.String,
  url: Schema.String,
})
export type BugArtifactRef = typeof BugArtifactRef.Type

/**
 * One bug found by a QA detector — in its PRE-MAPPING form.
 *
 * Deliberately everything a real vendor can actually emit and nothing more. A
 * vendor never saw our acceptance contract: it observes the running product and
 * reports a video/trace/step list plus a human-written repro. It therefore
 * CANNOT name an acceptance criterion — resolving a bug onto one is a separate,
 * contract-side concern owned by `_orchestrator/bug-mapping.ts`.
 *
 * A Schema (not a bare interface) because the QA stage's own findings are
 * LLM-authored and used to be validated by hand-written `typeof` chains, the
 * one verdict parser that did not share the project's validation technology.
 */
export const BugReport = Schema.Struct({
  /** Detector-assigned identifier for the finding, stable within a run. */
  id: Schema.String,
  title: Schema.String,
  /** The detector's natural-language repro / narrative. */
  freeText: Schema.String,
  /** Reproduction steps as the detector recorded them, if it records any. */
  steps: Schema.optional(Schema.Array(Schema.String)),
  /** What the detector actually observed happening (the failure). */
  observedOutcome: Schema.String,
  artifactRefs: Schema.optional(Schema.Array(BugArtifactRef)),
  /** Находка НЕ подтверждена (О3 разбора 14.10): сама роль назвала её
   * «вероятной», не воспроизвела или проверяла вслепую, без скриншота. Такая
   * находка показывается человеку как «не проверено» и сама починку не
   * запускает. Нет поля — находка подтверждена (так было до этого признака). */
  unconfirmed: Schema.optional(Schema.Boolean),
})
export type BugReport = typeof BugReport.Type

/**
 * ЧЕМ ПРОВЕРЯЕТСЯ КРИТЕРИЙ — пометка, которую Менеджер ставит на Гейте 1
 * (план `qa-stand.md`, срез 2, решения Р-14…Р-16).
 *
 * `screen` — РУЧНАЯ ПРОВЕРКА QA: критерий достаётся охоте качества. На
 *            площадке «веб» это взгляд на экран в браузере, на площадке
 *            «сервер» — одноразовый скрипт запросов QA по HTTP/WebSocket со
 *            сверкой ответов с ожидаемыми (задача ALL-31, часть 2);
 * `test`   — закрывается автотестом: критерий достаётся AQA;
 * `human`  — смотрит человек на ревью PR: ни QA, ни тестом не берётся.
 *
 * Имена значений совпадают со смыслом намеренно (§2.9): значение колонки живёт
 * в базе дольше, чем подпись на экране, и `code`/`docs` разошлись бы со своим
 * смыслом на первой же правке подписи.
 */
export const CriterionVerification = Schema.Literal("screen", "test", "human")
export type CriterionVerification = typeof CriterionVerification.Type

/**
 * КАК ЧИТАТЬ ПОМЕТКУ КРИТЕРИЯ ПРИ ВЫБРАННОМ СПОСОБЕ ПРИЁМКИ (слой 1 плана
 * `.omc/plans/acceptance-mode.md`, §3.10).
 *
 * Для читателя-аналитика. Если у проекта «смотреть нечего» (вариант Г, `none`),
 * показать критерий на экране негде — и «проверит QA на экране» честно
 * читается как «проверите вы». То же при способе Д «проверяю сам на своём
 * стенде» (`self_check`): наш QA там не участвует, на стенд смотрит человек
 * (`.omc/plans/self-check-way.md` Р-5). Пометка в базе при этом не переписывается:
 * вернись проект на «Запустить у нас», она снова значит «на экране».
 *
 * Пустая пометка — старый контракт — значит `screen` (Р-14). `qaMode`
 * `null` — способ не записан (старый проект или задача до старта круга
 * проверок): пометка читается как есть.
 */
export const verificationFor = (
  mark: CriterionVerification | null | undefined,
  qaMode: "ours" | "their_pr" | "staging" | "none" | "self_check" | null,
): CriterionVerification => {
  const raw = mark ?? "screen"
  return noOurBrowser(qaMode) && raw === "screen" ? "human" : raw
}

/**
 * ОБРАТНЫЙ ВОПРОС для запросов к базе: какие СЫРЫЕ пометки означают `target`
 * при этом способе. `null` в ответе — пустая пометка. Одна функция с
 * {@link verificationFor}, чтобы запрос и экран не разошлись в толковании.
 */
export const rawMarksMeaning = (
  target: CriterionVerification,
  qaMode: "ours" | "their_pr" | "staging" | "none" | "self_check" | null,
): readonly (CriterionVerification | null)[] =>
  ([null, "screen", "test", "human"] as const).filter(
    (mark) => verificationFor(mark, qaMode) === target,
  )

/**
 * ВИД ТРЕБОВАНИЯ — к чему относится критерий (слой 2 шага «Приёмка»,
 * `.omc/plans/acceptance-mode.md` §1.2, §3.10). Закрытый список, чтобы правило
 * проекта «как проверять такой вид» можно было применить без догадок:
 * интерфейс, расчёты и правила, API и данные для других программ, внешние
 * сервисы (оплата, письма), тексты и документы; `other` — ни один из пяти.
 * Вид ставит Менеджер; это подсказка правилу, а не решение само по себе.
 */
export const CriterionArea = Schema.Literal("interface", "logic", "api", "external", "content", "other")
export type CriterionArea = typeof CriterionArea.Type

/**
 * ПЛОЩАДКА КРИТЕРИЯ — где живёт проверяемое поведение (план `multi-ways.md`
 * §3.1–3.2, рычаг `ACCEPTANCE_SURFACES`): `server` — сервер (ручную проверку
 * делает QA скриптом запросов по HTTP/WebSocket, задача ALL-31 часть 2), `web`
 * — веб-интерфейс (как сегодня, по правилам проекта), `mobile` — мобильное
 * приложение (проверяет человек на Гейте 4, Менеджер это не отменит), `other`
 * — программа, которая не сайт, не сервер и не мобильное приложение (ручную
 * проверку делает только человек, ALL-31 часть 1). Пусто — площадка не
 * указана, критерий идёт как веб. Выводится из типа программы критерия, иначе
 * её ставит Менеджер на Гейте 1.
 */
export const CriterionSurface = Schema.Literal("server", "web", "mobile", "other")
export type CriterionSurface = typeof CriterionSurface.Type

/**
 * ОТКУДА ВЗЯЛАСЬ ПОМЕТКА «КАК ПРОВЕРЯТЬ» (бейдж на Гейте 1):
 * - `rule` — по правилу проекта (правило «проверяете вы» система держит сама,
 *   или пометка Менеджера совпала с правилом);
 * - `pm` — правила для этого вида нет, решил Менеджер;
 * - `pm_override` — Менеджер отступил от правила проекта «браузер/автотест»
 *   и назвал причину. Видно человеку до утверждения контракта;
 * - `human` — выбрал человек кнопкой у критерия на Гейте 1 (план
 *   `criterion-checker-choice.md`, рычаг `CRITERION_CHECKER_CHOICE`). Выбор
 *   у критерия главнее правила вида (Р-2); жёсткие ограничения площадки и
 *   способа приёмки он не снимает.
 *
 * Значения только ДОБАВЛЯЮТСЯ (по образцу И-7): они лежат в базе.
 */
export const VerificationSource = Schema.Literal("rule", "pm", "pm_override", "human")
export type VerificationSource = typeof VerificationSource.Type

/**
 * КТО ДЕЛАЕТ РУЧНУЮ ПРОВЕРКУ КРИТЕРИЯ — выбор человека на Гейте 1 (план
 * `criterion-checker-choice.md`, С1; ALL-31 части 1 и 2). Автотесты AQA к
 * этому выбору отношения не имеют: их пишут по ВСЕМ критериям всегда. Две
 * кнопки:
 * - `qa` — «по типу программы»: ручную проверку делает тот, кого определяет
 *   тип программы критерия (сайт — QA в браузере, сервер — QA одноразовым
 *   скриптом запросов по HTTP/WebSocket, мобильное и «другое» — человек);
 * - `human` — «Я сам»: ручную проверку человек забирает себе.
 * Значения `aqa` («только автотесты») и `both` («QA и я вместе») больше НЕ
 * предлагаются: автотесты пишутся всегда, а выбирать между QA и AQA не из
 * чего. Из перечня они не удалены — они лежат в уже записанных строках
 * (`acceptance_criteria.human_choice`); такой выбор читается как снятый
 * ({@link CheckerBlockReason} `retired`), и человек выбирает заново.
 * В базе лежит ровно это значение; пометка `verification` пишется из него тем
 * же нажатием.
 */
export const CriterionChecker = Schema.Literal("qa", "aqa", "human", "both")
export type CriterionChecker = typeof CriterionChecker.Type

/**
 * Почему вариант «кто проверяет» здесь невозможен (серая кнопка с причиной):
 * - `mobile` — мобильное приложение браузер и автотест не проверят;
 * - `other` — программу типа «другое» вручную проверяет только человек
 *   (ALL-31 часть 1);
 * - `server` — БОЛЬШЕ НЕ ВЫДАЁТСЯ (задача ALL-31, часть 2): ручная проверка
 *   бэкенда есть — QA проверяет его скриптом запросов, кнопка «по типу
 *   программы» у сервера больше не серая. Литерал остался, чтобы уже
 *   сохранённые ответы сервера декодировались;
 * - `no_screen` — способ «смотреть нечего»: браузер не открывается;
 * - `self_check` — способ «проверяю сам на своём стенде»: наш QA туда не ходит;
 * - `retired` — такого варианта больше нет (`aqa`, `both`): автотесты пишутся
 *   по всем критериям всегда, выбирать их отдельно не нужно.
 */
export const CheckerBlockReason = Schema.Literal("mobile", "other", "server", "no_screen", "self_check", "retired")
export type CheckerBlockReason = typeof CheckerBlockReason.Type

/** Вариант выбора у критерия: доступен (`blocked: null`) или серый с причиной. */
export const CheckerOption = Schema.Struct({
  checker: CriterionChecker,
  blocked: Schema.NullOr(CheckerBlockReason),
})
export type CheckerOption = typeof CheckerOption.Type

/**
 * ОТМЕТКА ЧЕЛОВЕКА У КРИТЕРИЯ «Я САМ» ИЛИ «ВМЕСТЕ» (план
 * `criterion-checker-choice.md`, С3). Не вердикт роли: колонку `status`
 * критерия она не меняет (И-6).
 * - `verdict` — `ok` «Сошлось» / `not_ok` «Не сошлось» (с комментарием);
 * - `stale` — после отметки Разработчик менял код (круг починки): «Сошлось»
 *   показывается «на прежней версии», «Не сошлось» считается снятым (Р-4);
 * - `implicit` — отмечено кнопкой «Отметить оставшиеся N и принять» (Р-3).
 */
export const HumanCriterionCheck = Schema.Struct({
  verdict: Schema.Literal("ok", "not_ok"),
  note: Schema.NullOr(Schema.String),
  at: Schema.String,
  stale: Schema.Boolean,
  implicit: Schema.Boolean,
})
export type HumanCriterionCheck = typeof HumanCriterionCheck.Type

/** One observable acceptance check attached to a task contract (US-C1). AQA
 * later writes a test per criterion; `observableCheck` is how to verify it. */
export const AcceptanceCriterion = Schema.Struct({
  id: Schema.String,
  contractId: Schema.String,
  statement: Schema.String,
  observableCheck: Schema.String,
  createdAt: Schema.String,
  /** Verification status (Phase 1). Optional + nullable because the Vue client
   * decodes JSON from possibly-older server builds; the DB never emits NULL
   * (NOT NULL DEFAULT 'pending'). The web mapper treats null/undefined as pending. */
  status: Schema.optional(Schema.NullOr(CriterionStatus)),
  /** ISO timestamp of the last status transition; null = never transitioned. */
  statusUpdatedAt: Schema.optional(Schema.NullOr(Schema.String)),
  /** «Зелёное наблюдение по этому критерию относится к дереву, которого больше
   * нет»: после разрешения спора код в затронутых файлах изменился, и старое
   * доказательство предъявлять молча нельзя (И-6). Ставится разрешением спора,
   * снимается новым наблюдением. Необязательное и допускающее null — клиент
   * читает ответы и от сборок сервера постарше. */
  needsReobservation: Schema.optional(Schema.NullOr(Schema.Boolean)),
  /** Файлы, из-за которых понадобилось пере-наблюдение, — ровно те, о которых
   * спорили. Пусто, пока пере-наблюдение не требуется. */
  reobservationPaths: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
  /** Чем этот критерий проверяется (срез 2 плана `qa-stand.md`). Необязательное
   * и допускающее null по той же причине, что и соседний `status`: клиент
   * читает ответы и от сборок сервера постарше, где колонки ещё не было. Пусто
   * читается как `screen` — это и есть сегодняшнее поведение (Р-14). */
  verification: Schema.optional(Schema.NullOr(CriterionVerification)),
  /** Откуда пометка (шаг «Приёмка», слой 2). Есть только у проекта с шагом
   * «Приёмка» и только у критериев, записанных после появления правил; нет —
   * бейдж не показывается. `null` — «решил Менеджер» у старых строк. */
  verificationSource: Schema.optional(Schema.NullOr(VerificationSource)),
  /** Пометка, которую записал Менеджер, — до чтения способом приёмки. При
   * «смотреть нечего» `verification` уже «человеком», а здесь видно, что
   * Менеджер ставил «на экране». */
  markedVerification: Schema.optional(Schema.NullOr(CriterionVerification)),
  /** Способ по правилу проекта в момент записи контракта — для бейджа
   * «Менеджер отступил от правила (по правилу: …)». */
  ruleVerification: Schema.optional(Schema.NullOr(CriterionVerification)),
  /** Причина отступления от правила проекта — только у `pm_override`. */
  overrideReason: Schema.optional(Schema.NullOr(Schema.String)),
  /** Вид требования, как его отнёс Менеджер. */
  area: Schema.optional(Schema.NullOr(CriterionArea)),
  /** Площадка критерия (план `multi-ways.md`). Есть только при рычаге
   * `ACCEPTANCE_SURFACES` и «Приёмке»; пусто — площадка не указана. */
  surface: Schema.optional(Schema.NullOr(CriterionSurface)),
  /** Выбор человека «кто проверяет» (план `criterion-checker-choice.md`).
   * Поля есть только при рычаге `CRITERION_CHECKER_CHOICE`; `null` — человек
   * не выбирал, действует пометка Менеджера. */
  humanChoice: Schema.optional(Schema.NullOr(CriterionChecker)),
  /** «QA и я вместе» — выбор снят с формы (ALL-31 часть 1); поле осталось у
   * уже записанных критериев: QA проверяет, а человек отмечает на приёмке. */
  humanConfirm: Schema.optional(Schema.NullOr(Schema.Boolean)),
  /** Варианты выбора и причины серых — считает сервер по способу
   * проверки и площадке (`allowedCheckers`). */
  checkerOptions: Schema.optional(Schema.NullOr(Schema.Array(CheckerOption))),
  /** Последняя отметка человека «Сошлось / Не сошлось» (план
   * `criterion-checker-choice.md`, С3). Поле есть только при рычаге
   * `HUMAN_CRITERION_TICKS`; `null` — человек ещё не отмечал. */
  humanCheck: Schema.optional(Schema.NullOr(HumanCriterionCheck)),
  /** Программа проекта, к которой относится критерий (план
   * `qa-programs-instructions`, срез С4). Поле есть только при рычаге
   * `PROGRAMS_IN_TASKS`; `null` — критерий ни к какой программе не привязан. */
  programId: Schema.optional(Schema.NullOr(Schema.String)),
  /** Место ручной проверки ЭТОГО критерия — «на стенде» или «локально»
   * (ALL-31, часть 3). Поля есть только при рычаге `CRITERION_CHECK_PLACE`;
   * значение уже прочитано способом приёмки проекта (`criterionCheckPlaceOf`),
   * то есть у проекта без тестового окружения это всегда «локально». */
  checkPlace: Schema.optional(Schema.NullOr(CriterionCheckPlace)),
  /** Два варианта места и причины серых — считает сервер по способу приёмки
   * проекта (`allowedCheckPlaces`). */
  checkPlaceOptions: Schema.optional(Schema.NullOr(Schema.Array(CheckPlaceOption))),
})
export type AcceptanceCriterion = typeof AcceptanceCriterion.Type

/** Тип программы проекта (срез С2): сервер, сайт, Android, iOS, другое. */
export const ProgramKind = Schema.Literal("backend", "web", "android", "ios", "other")
export type ProgramKind = typeof ProgramKind.Type

/** Программа, затронутая задачей (срез С4): чип «Затронутые программы» на
 * Гейте 1. `source` — кто её добавил: Менеджер, человек на Гейте 1 или
 * «Добавить к проверке» после сверки файлов. */
export const TaskProgram = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  kind: ProgramKind,
  rootPath: Schema.String,
  source: Schema.Literal("pm", "human", "drift"),
  /** Сайт, который запуск проекта не поднимает: превью показывает другой
   * сайт проекта (срез С5). Критерии такого сайта проверяют AQA и человек. */
  notLaunched: Schema.optional(Schema.Boolean),
})
export type TaskProgram = typeof TaskProgram.Type

/** One capture of a criterion's UI. `before` is taken when gate 1 is approved,
 * while the tree is still at base; `after` in the AQA run. The two therefore
 * come from DIFFERENT runs and are only ever paired by criterion.
 *
 * `outcome` is three-valued on purpose: `unavailable` ("the preview would not
 * come up — there was nothing built to serve") is evidence that the feature was
 * absent, not a failure, and only `error` means the data is genuinely missing.
 *
 * The server's filesystem path is deliberately NOT exposed; `url` is the only
 * way a client reaches the bytes. */
export const CriterionRecording = Schema.Struct({
  id: Schema.String,
  criterionId: Schema.String,
  runId: Schema.NullOr(Schema.String),
  phase: Schema.Literal("before", "after", "demo"),
  kind: Schema.Literal("screenshot", "video", "trace"),
  mime: Schema.String,
  bytes: Schema.Number,
  outcome: Schema.Literal("captured", "unavailable", "error"),
  note: Schema.NullOr(Schema.String),
  scenario: Schema.NullOr(Schema.String),
  /** Which tree the frame witnessed; null when it could not be identified. */
  headSha: Schema.NullOr(Schema.String),
  branch: Schema.NullOr(Schema.String),
  /** Whether that tree had uncommitted changes. `null` = could not tell. A
   * `before` frame taken over a dirty tree is not a baseline — the Developer had
   * already started, and uncommitted edits leave `headSha` unchanged, so this is
   * the only field that can show it. */
  treeDirty: Schema.NullOr(Schema.Boolean),
  /** В каком размере экрана шла проверка (`desktop`/`tablet`/`mobile`) —
   * свидетельство для указаний вроде «проверять на телефоне». Необязательное:
   * записи до размера экрана и ответы старых сборок его не несут (читается
   * как `desktop`, 1280×720). */
  viewport: Schema.optional(Schema.NullOr(Schema.Literal("desktop", "tablet", "mobile"))),
  createdAt: Schema.String,
  /** Where the bytes are, or null when nothing was captured. */
  url: Schema.NullOr(Schema.String),
})
export type CriterionRecording = typeof CriterionRecording.Type

/** Response of GET /api/criteria/:id/recordings. `before`/`after` are the
 * LATEST capture of each phase — a re-run's newest witness is the one that
 * matches the code as it stands — while `all` keeps the full history. `demo`
 * is the newest surviving green demo video: the QA hunt records it as a
 * by-product of `ui_check` and revokes it when the criterion gains an open
 * finding, so its presence — not just its content — is the signal. */
/**
 * ПОДТВЕРЖДЕНИЕ КРИТЕРИЯ ПО КОДУ — третий вид доказательства.
 *
 * Для читателя-аналитика. Часть критериев на экране показать нельзя:
 * «маршрут зарегистрирован», «подвал не тронут», «новых эндпоинтов не
 * добавлено», «заглушка помечена как заглушка». Видео по ним снять не из
 * чего, и раньше такой критерий приходил на приёмку с пометкой «не
 * проверено» — то есть человеку предлагали принять работу вслепую.
 *
 * Здесь QA записывает, ЧТО именно она прочла: путь к файлу и короткую
 * выдержку (или команду и её вывод). Это доказательство «по коду», а не
 * наблюдение продукта, и в вердиктах AQA оно наблюдением не считается
 * (инвариант И-6): подтверждение по коду никогда не поднимает критерий до
 * `passed` наблюдения.
 */
export const CriterionInspection = Schema.Struct({
  id: Schema.String,
  criterionId: Schema.String,
  runId: Schema.NullOr(Schema.String),
  /** Путь к файлу (или команда), по которому смотрели. */
  source: Schema.String,
  /** Выдержка/вывод — то, что человек может перечитать сам. */
  evidence: Schema.String,
  /** Пояснение роли своими словами: почему эта выдержка закрывает критерий.
   * ОТДЕЛЬНО от выдержки намеренно — как только пояснение приписывают к
   * выдержке, она перестаёт быть дословной и сервер не может найти её в
   * файле (стенд 10.09: отклонены все подтверждения). */
  note: Schema.optional(Schema.NullOr(Schema.String)),
  createdAt: Schema.String,
})
export type CriterionInspection = typeof CriterionInspection.Type

export const CriterionRecordingsResponse = Schema.Struct({
  criterionId: Schema.String,
  before: Schema.NullOr(CriterionRecording),
  after: Schema.NullOr(CriterionRecording),
  demo: Schema.NullOr(CriterionRecording),
  all: Schema.Array(CriterionRecording),
  /** Свежайшее подтверждение по коду, если оно есть. Едет здесь, а не своей
   * ручкой: страница и так тянет доказательства по критерию — вторая
   * дорога значила бы второй список правил «что считать подтверждением». */
  inspection: Schema.optional(Schema.NullOr(CriterionInspection)),
  /** Действующее «не проверено» охоты QA: почему и что нужно для проверки.
   * Что действует, решает сервер: пометка новее последнего видео охоты по
   * критерию. Есть — видео по критерию не подтверждение, а «видео шагов».
   * Необязательное: старый сервер поля не шлёт. */
  notChecked: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        reason: Schema.String,
        needed: Schema.NullOr(Schema.String),
        runId: Schema.NullOr(Schema.String),
        createdAt: Schema.String,
      }),
    ),
  ),
})
export type CriterionRecordingsResponse = typeof CriterionRecordingsResponse.Type

/**
 * ОЦЕНКА ГОТОВНОСТИ ЗАДАЧИ МЕНЕДЖЕРОМ (план `already-implemented-check`, срез 1,
 * рычаг `READINESS_CHECK`). Менеджер, составляя договорённость, читает код и
 * говорит: «похоже, уже сделано» / «сделано частично» / «не сделано», и по
 * каждому критерию — одна строка доказательства простыми словами. Это
 * подсказка человеку на Гейте 1, а не вердикт: критерии пишутся по тексту
 * задачи и от оценки не зависят, решает человек, проверяет QA/AQA.
 */
/**
 * ПРЕДЛОЖЕНИЕ РАЗБИТЬ БОЛЬШУЮ ЗАДАЧУ (рычаг `PM_TASK_SPLIT`). Менеджер,
 * составляя договорённость, оценивает размер: если задача не уложится в один
 * проход Разработчика (несколько независимых частей, много критериев), он
 * предлагает 2–3 части — у каждой название и номера критериев `[AC-n]`. На
 * Гейте 1 человек выбирает «Разбить» (части становятся отдельными задачами)
 * или «Оставить одной задачей». Каждый критерий — ровно в одной части.
 */
export const TaskSplitPart = Schema.Struct({
  title: Schema.String,
  /** Номера критериев, 1-based, как `[AC-n]`. */
  criteria: Schema.Array(Schema.Number),
})
export type TaskSplitPart = typeof TaskSplitPart.Type

export const TaskSplitSuggestion = Schema.Struct({
  parts: Schema.Array(TaskSplitPart),
})
export type TaskSplitSuggestion = typeof TaskSplitSuggestion.Type

export const ReadinessStatus = Schema.Literal("done", "partial", "not_done")
export type ReadinessStatus = typeof ReadinessStatus.Type

export const CriterionReadiness = Schema.Struct({
  /** Номер критерия, 1-based, как `[AC-n]`. */
  ac: Schema.Number,
  status: ReadinessStatus,
  /** Одна строка доказательства для человека. */
  evidence: Schema.String,
  /** Файлы и места кода — «для инженера». */
  refs: Schema.Array(Schema.String),
})
export type CriterionReadiness = typeof CriterionReadiness.Type

export const ContractReadiness = Schema.Struct({
  overall: ReadinessStatus,
  perCriterion: Schema.Array(CriterionReadiness),
})
export type ContractReadiness = typeof ContractReadiness.Type

/** A task contract produced by the PM agent from a raw brief (US-C1, PoC spec
 * §2). Immutable after approval; a re-run inserts a new `version`. */
export const Contract = Schema.Struct({
  id: Schema.String,
  taskId: Schema.String,
  version: Schema.Number,
  goal: Schema.String,
  boundaries: Schema.Array(Schema.String),
  constraints: Schema.Array(Schema.String),
  affectedAreas: Schema.Array(Schema.String),
  approved: Schema.Boolean,
  approvedAt: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  criteria: Schema.Array(AcceptanceCriterion),
  /** Особые указания проекта, которые Менеджер в этой задаче выполнить не
   * смог, — своими словами (шаг «Приёмка», слой 3). Необязательное: старые
   * контракты и сборки сервера его не несут. Не уходит в PR. */
  unfollowedInstructions: Schema.optional(Schema.Array(Schema.String)),
  /** Отметка Менеджера «для проверки нужен вход под ролью X» (ALL-11): на
   * Гейте 1 по ней показывается блок выбора тестовой учётки. Нет поля — вход
   * не нужен, карточка как раньше. */
  loginRole: Schema.optional(Schema.String),
  /** Оценка готовности Менеджером (срез 1 плана `already-implemented-check`):
   * блок «Похоже, уже сделано» на Гейте 1. Нет поля — рычаг выключен или
   * Менеджер не оценил: карточка как раньше. */
  readiness: Schema.optional(ContractReadiness),
  /** Предложение Менеджера разбить задачу на части (рычаг `PM_TASK_SPLIT`):
   * блок «Задача большая — предлагаю разбить» на Гейте 1. Нет поля — рычаг
   * выключен, задача и так часть разбитой или Менеджер не предложил. */
  splitSuggestion: Schema.optional(TaskSplitSuggestion),
  /** Как одобрена договорённость (срез 2а плана `already-implemented-check`):
   * `verify` — «Проверить, что сделано» (QA и AQA по основной ветке без
   * Разработчика). Нет поля — обычное одобрение или договорённость не одобрена. */
  approvedAs: Schema.optional(Schema.Literal("verify")),
  /** Вопросы Менеджера о данных и окружении для проверки этой версии (план
   * `qa-programs-instructions`, срез С1) и где они сейчас: `pending` — после
   * «Одобрить» ждём ответа, Разработчик не стартует; `answered` / `skipped` —
   * человек ответил или пропустил; `stale` — появилась новая версия, а
   * ответа так и не было. Нет поля — вопросов нет или ещё не одобрено.
   * Сами ответы (инструкция задачи) сюда не попадают. */
  checkQuestions: Schema.optional(
    Schema.Struct({
      state: Schema.Literal("pending", "answered", "skipped", "stale"),
      items: Schema.Array(
        Schema.Struct({
          question: Schema.String,
          options: Schema.optional(
            Schema.Array(
              Schema.Struct({
                label: Schema.String,
                hint: Schema.optional(Schema.String),
                recommended: Schema.optional(Schema.Boolean),
              }),
            ),
          ),
          multi: Schema.optional(Schema.Boolean),
        }),
      ),
    }),
  ),
  /** Затронутые программы этой версии (план `qa-programs-instructions`,
   * срез С4) в порядке показа. Поле есть только при рычаге
   * `PROGRAMS_IN_TASKS`; нет поля — карточка Гейта 1 как сегодня. */
  programs: Schema.optional(Schema.Array(TaskProgram)),
  /** Список программ можно править на Гейте 1: версия последняя, ещё не
   * одобрена, задача не закрыта. */
  programsEditable: Schema.optional(Schema.Boolean),
  /** СПОСОБ ЗАДАЧИ этой версии контракта (план `multi-ways.md` §3.3):
   * `none` — «смотреть нечего» (превью и охоты QA нет, одна AQA), `project` —
   * способ проекта. Пусто — рычаг `ACCEPTANCE_SURFACES` выключен или контракт
   * старый: как сегодня. */
  checkWay: Schema.optional(Schema.NullOr(Schema.Literal("none", "project"))),
  /** Контракт «только автотесты»: Разработчик пишет тесты, код продукта не
   * меняется, AQA прогоняет их как есть. */
  testsOnly: Schema.optional(Schema.Boolean),
  /** КОД ВОЛЬЁТСЯ РАНЬШЕ ПРИЁМКИ (план «Manual QA и AQA как два агента», срез
   * 5в): у задачи есть кейсы «на стенде», а проект вливает код на приёмке, —
   * система вольёт код сразу после одобрения кода (Гейт 2). Только у последней
   * версии договорённости и только `true`; нет поля — вливание как обычно. По
   * нему строка на карточке договорённости и на карточке Гейта 2. */
  earlyMerge: Schema.optional(Schema.Literal(true)),
  /** Сколько критериев без площадки — для строки «площадка не указана, задача
   * пойдёт как веб». Есть только вместе с `checkWay`. */
  criteriaWithoutSurface: Schema.optional(Schema.Number),
  /** Доказательство на Гейте 4 у контракта «только автотесты» (решение В-1):
   * проверки CI pull request'а этой версии. `none` — проверок нет (или PR ещё
   * нет): «тесты написаны, CI проекта их не прогоняет». У прочих контрактов
   * поля нет. */
  ciEvidence: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        state: Schema.Literal("passed", "failed", "pending", "none"),
        checks: Schema.Array(
          Schema.Struct({
            name: Schema.String,
            workflow: Schema.String,
            state: Schema.Literal("passed", "failed", "pending"),
            url: Schema.NullOr(Schema.String),
          }),
        ),
      }),
    ),
  ),
  /**
   * КЕЙСЫ ТЕСТ-ПЛАНА ФИЧИ, ОТОБРАННЫЕ ДЛЯ ЭТОЙ ЗАДАЧИ, И ДАННЫЕ КАЖДОГО
   * (ALL-60, пункт 1). Ровно тот же список, который уйдёт в задание QA:
   * отвечает один читатель (`ownQaCasesOfContract`), поэтому человек на
   * Гейте 1 и QA в проверке видят одно и то же.
   *
   * `seeds` пустой — у кейса не описаны данные: это баг контракта, и карточка
   * говорит это прямо (подтвердить Гейт 1 с таким кейсом нельзя). Нет поля —
   * у задачи нет случаев в тест-плане (или контракт не читался): QA
   * проверяет по критериям приёмки, чужие случаи не берутся (Н-43).
   */
  qaTestPlan: Schema.optional(
    Schema.Struct({
      cases: Schema.Array(
        Schema.Struct({ title: Schema.String, seeds: Schema.Array(Schema.String) }),
      ),
      /** Прежний признак «показан весь тест-план» (до Н-43). Больше не
       * пишется и не читается; оставлен в схеме на одну выкатку, чтобы
       * предыдущая версия, работающая рядом, не видела удалённого поля
       * (docs/adr/0001-set-of-versions.md, правила 3–4). Удалить следующей
       * выкаткой. */
      all: Schema.optional(Schema.Boolean),
    }),
  ),
  /** Можно ли сейчас менять «кто проверяет» у критериев этой версии (план
   * `criterion-checker-choice.md`, Р-1): версия последняя, задача не закрыта
   * и проверки её круга (QA/AQA) ещё не начались. Поле есть только при рычаге
   * `CRITERION_CHECKER_CHOICE`. */
  checkerChoiceOpen: Schema.optional(Schema.NullOr(Schema.Boolean)),
  /** Выборы человека прежней версии, которые НЕ перенесены в эту (план
   * `criterion-checker-choice.md`, С2): критерий переписан (`changed`) или
   * вариант стал невозможен (`blocked`). Карточка показывает строку «ваш
   * выбор снят — выберите снова». Поле есть только при рычаге. */
  checkerChoicesDropped: Schema.optional(
    Schema.NullOr(
      Schema.Array(
        Schema.Struct({
          statement: Schema.String,
          checker: CriterionChecker,
          reason: Schema.Literal("changed", "blocked"),
        }),
      ),
    ),
  ),
})
export type Contract = typeof Contract.Type

/**
 * The task's implementation plan: ordered steps, each referencing the criteria
 * it advances as `[AC-n]`.
 *
 * A SEPARATE schema, deliberately not a field on {@link Contract}. A contract
 * version is frozen once approved and is what AQA verifies against; a plan is
 * rewritten freely (a consensus pass may replace it) and nothing is checked
 * against it. Folding it in would invite the next reader to assume it is frozen
 * too — and would force a contract version bump, plus re-inserting the
 * acceptance criteria whose `[AC-n]` ordinals AQA cites, on every plan edit.
 */
export const TaskPlan = Schema.Struct({
  version: Schema.Number,
  /** `compact` — written by the PM in its own turn; `consensus` — produced by
   * the review pass a human paid for. */
  source: Schema.Literal("compact", "consensus"),
  steps: Schema.Array(Schema.String),
  /** Findings the consensus pass raised against the CONTRACT. Advisory: the
   * pass never edits the contract, the human decides what to do with them. */
  notes: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
  /** Criteria positions no step mentions. Empty when the plan covers them all;
   * this is the observable signal a consensus pass is worth paying for. */
  uncoveredCriteria: Schema.Array(Schema.Number),
  /** True when the plan was written against a contract version that is no
   * longer the current approved one. */
  staleContract: Schema.Boolean,
})
export type TaskPlan = typeof TaskPlan.Type

/** Response of GET /api/tasks/:taskId/plan. `plan` is null when the PM produced
 * none — a normal outcome the gate card states outright rather than hiding. */
export const TaskPlanResponse = Schema.Struct({
  plan: Schema.NullOr(TaskPlan),
  /** Whether the gate-1 card should suggest paying for a consensus pass. */
  consensusRecommended: Schema.Boolean,
})
export type TaskPlanResponse = typeof TaskPlanResponse.Type

/** Response of GET /api/tasks/:id/contracts — the task's contracts, newest
 * version first, each with its acceptance criteria. */
export const ContractsResponse = Schema.Struct({
  contracts: Schema.Array(Contract),
  /** Особые указания проекта (шаг «Приёмка», слой 3) — ТЕКУЩИЕ, какими их
   * получит следующий прогон, а не снимок на момент контракта. Есть только у
   * проекта с «Приёмкой» и непустыми указаниями. */
  projectCheckNotes: Schema.optional(Schema.Array(Schema.String)),
  /** «Закрыть: влито раньше» (план `already-implemented-check`, срез 3, Р-2 в):
   * у задачи найден след — PR влит (`number`) или коммит уже в основной ветке
   * (`sha`). Есть только при рычаге `VERIFY_ONLY` у незакрытой задачи. */
  historyClose: Schema.optional(
    Schema.Struct({
      kind: Schema.Literal("pr", "commit"),
      number: Schema.optional(Schema.Number),
      sha: Schema.optional(Schema.String),
      url: Schema.String,
    }),
  ),
  /** Задача разбита на части (рычаг `PM_TASK_SPLIT`): части — новые задачи
   * того же проекта, исходная закрыта как «разбита на части». */
  splitInto: Schema.optional(
    Schema.Array(Schema.Struct({ taskId: Schema.String, title: Schema.String })),
  ),
  /** Эта задача — часть разбитой: «часть `part` из `total` задачи «title»». */
  splitOf: Schema.optional(
    Schema.Struct({ taskId: Schema.String, title: Schema.String, part: Schema.Number, total: Schema.Number }),
  ),
  /** Карточка Гейта 1 последней версии ждёт конца текущего круга (ALL-61, срез
   * 1.2б, решение Р-6): по прежней версии ещё идёт работа, или «Одобрить» уже
   * нажато и применится в конце круга (`approvedAfterRound`). Нет поля —
   * карточка как раньше. */
  gate1RoundWait: Schema.optional(
    Schema.Struct({ contractId: Schema.String, approvedAfterRound: Schema.Boolean }),
  ),
})
export type ContractsResponse = typeof ContractsResponse.Type

export const HealthResponse = Schema.Struct({
  status: Schema.Literal("ok"),
  service: Schema.String,
})
export type HealthResponse = typeof HealthResponse.Type

/** Item of GET /api/agents — one entry per registered agent kind (M-agents). */
export const AgentSummary = Schema.Struct({
  kind: StageKind,
  title: Schema.String,
  defaultModel: Schema.String,
  runnable: Schema.Boolean,
})
export type AgentSummary = typeof AgentSummary.Type

/** A doc role backed by a `subagents` row (Model-per-role panel, §6.3). */
export const SubagentRole = Schema.Literal(
  "PM",
  "Developer",
  "QA",
  "AQA",
  "Assistant",
  "Onboarding",
  "ConflictResolver",
  "Triage",
)
export type SubagentRole = typeof SubagentRole.Type

/** One row of GET /api/subagents: the role's currently-selected model (`model`,
 * null = fall back to the registry default) alongside that registry default so
 * the panel can label an unset role. */
/** Уровень усилия роли (effort). `null` в ответах и запросах — «по умолчанию»:
 * уровень не задан, роль запускается как раньше. */
export const SubagentEffort = Schema.Literal("low", "medium", "high")
export type SubagentEffort = typeof SubagentEffort.Type
export const SUBAGENT_EFFORTS: readonly SubagentEffort[] = ["low", "medium", "high"]

export const SubagentSummary = Schema.Struct({
  role: SubagentRole,
  title: Schema.String,
  model: Schema.NullOr(Schema.String),
  defaultModel: Schema.String,
  /** Уровень усилия, заданный этим человеком; `null` — не задан. */
  effort: Schema.NullOr(SubagentEffort),
  /** Модель OpenAI, закреплённая за ролью для задач на OpenAI; `null` — «того
   * же уровня, что выбор Claude». Необязательное: старый сервер не отдаёт. */
  openaiModel: Schema.optional(Schema.NullOr(Schema.String)),
  /** Во что роль OpenAI-задачи переводится по уровню сейчас (с учётом замен
   * стенда) — подпись пункта «того же уровня». Необязательное: старый сервер. */
  openaiDefaultModel: Schema.optional(Schema.String),
})
export type SubagentSummary = typeof SubagentSummary.Type

/** Назначение модели — ключ подсказки на экране (слова в словарях интерфейса). */
export const ModelPurpose = Schema.Literal("frontier", "agentic", "balanced", "fast")
export type ModelPurpose = typeof ModelPurpose.Type

/** Строка справочника моделей: название для человека, цена за 1M токенов по
 * тарифам Claude API и назначение. `legacy` — прежнее поколение с преемником. */
export const ModelCatalogEntry = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  purpose: ModelPurpose,
  inputPerMTok: Schema.Number,
  outputPerMTok: Schema.Number,
  legacy: Schema.Boolean,
})
export type ModelCatalogEntry = typeof ModelCatalogEntry.Type

/** Уровень модели: сильная, обычная, быстрая. */
export const ModelTier = Schema.Literal("strong", "normal", "fast")
export type ModelTier = typeof ModelTier.Type

/** Модель OpenAI, которую можно закрепить за ролью, с уровнем. */
export const OpenaiModelEntry = Schema.Struct({
  id: Schema.String,
  tier: ModelTier,
})
export type OpenaiModelEntry = typeof OpenaiModelEntry.Type

/** Response of GET /api/subagents. `models` is the server's canonical list of
 * selectable model ids (what PATCH validates against), so the panel's dropdown
 * stays in sync with the backend instead of deriving options client-side. */
export const SubagentsResponse = Schema.Struct({
  subagents: Schema.Array(SubagentSummary),
  models: Schema.Array(Schema.String),
  /** Справочник в порядке показа (от сильной к быстрой, прежнее поколение в
   * конце). Модели вне справочника есть только в `models`. */
  catalog: Schema.Array(ModelCatalogEntry),
  /** Модели OpenAI для выбора у роли (справочник и замены стенда), от сильной
   * к быстрой. Необязательное: старый сервер его не отдаёт. */
  openaiCatalog: Schema.optional(Schema.Array(OpenaiModelEntry)),
})
export type SubagentsResponse = typeof SubagentsResponse.Type

/** Body for PATCH /api/subagents/:role — the model to pin for that role, or
 * `null` to drop the pin and fall back to the stand default; and/or the effort
 * level (`null` — back to «по умолчанию»). A key absent from the body is left
 * unchanged; at least one of the two must be present. */
export const UpdateSubagentInput = Schema.Struct({
  model: Schema.optional(Schema.NullOr(Schema.String)),
  effort: Schema.optional(Schema.NullOr(SubagentEffort)),
  /** Модель OpenAI для задач на OpenAI; `null` — снова «того же уровня». */
  openaiModel: Schema.optional(Schema.NullOr(Schema.String)),
})
export type UpdateSubagentInput = typeof UpdateSubagentInput.Type

/** Transport of an attached MCP server. Mirrors the pi-mcp-adapter entry shape. */
export const McpTransport = Schema.Literal("http", "sse", "stdio")
export type McpTransport = typeof McpTransport.Type

/** Authorization mode for an http/sse MCP server (US-602). */
export const McpAuthType = Schema.Literal("none", "bearer", "oauth")
export type McpAuthType = typeof McpAuthType.Type

/** Computed OAuth connection status for an MCP server (US-602). */
export const McpOAuthStatus = Schema.Literal("connected", "pending", "none")
export type McpOAuthStatus = typeof McpOAuthStatus.Type

/** An MCP server attached to a custom agent (columns mirror mcp.json entries). */
export const McpServer = Schema.Struct({
  id: Schema.String,
  agentId: Schema.String,
  label: Schema.String,
  transport: McpTransport,
  /** For http/sse transports. */
  url: Schema.NullOr(Schema.String),
  /** For stdio transport. */
  command: Schema.NullOr(Schema.String),
  /** For stdio transport; nullable. */
  args: Schema.NullOr(Schema.Array(Schema.String)),
  /** Authorization mode (US-602). */
  authType: McpAuthType,
  /** Computed OAuth status from mcp_oauth_sessions (US-602); optional. */
  oauthStatus: Schema.optional(McpOAuthStatus),
  createdAt: Schema.String,
})
export type McpServer = typeof McpServer.Type

/** Body for POST /api/agents/:id/mcp-servers. */
export const CreateMcpServerInput = Schema.Struct({
  label: Schema.String,
  transport: McpTransport,
  url: Schema.optional(Schema.String),
  command: Schema.optional(Schema.String),
  args: Schema.optional(Schema.Array(Schema.String)),
  headers: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.String })),
  /** Defaults to "none" server-side. */
  authType: Schema.optional(McpAuthType),
})
export type CreateMcpServerInput = typeof CreateMcpServerInput.Type

/** An MCP server attached to a project (columns mirror agent_mcp_servers /
 * mcp.json entries). Parallel to `McpServer` (agentId) — do not widen that
 * contract; this one carries `projectId` instead. */
export const ProjectMcpServer = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  label: Schema.String,
  transport: McpTransport,
  /** For http/sse transports. */
  url: Schema.NullOr(Schema.String),
  /** For stdio transport. */
  command: Schema.NullOr(Schema.String),
  /** For stdio transport; nullable. */
  args: Schema.NullOr(Schema.Array(Schema.String)),
  /** Authorization mode (US-602). */
  authType: McpAuthType,
  /** Computed OAuth status from mcp_oauth_sessions (US-602); optional. */
  oauthStatus: Schema.optional(McpOAuthStatus),
  createdAt: Schema.String,
})
export type ProjectMcpServer = typeof ProjectMcpServer.Type

/** Body for POST /api/projects/:id/mcp-servers. */
export const CreateProjectMcpServerInput = Schema.Struct({
  label: Schema.String,
  transport: McpTransport,
  url: Schema.optional(Schema.String),
  command: Schema.optional(Schema.String),
  args: Schema.optional(Schema.Array(Schema.String)),
  headers: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.String })),
  /** Defaults to "none" server-side. */
  authType: Schema.optional(McpAuthType),
})
export type CreateProjectMcpServerInput = typeof CreateProjectMcpServerInput.Type

/** A preconfigured public MCP server for quick add (PoC catalog, no server table). */
export interface McpPreset {
  name: string
  label: string
  url: string
  transport: "http"
  recommendedAuth: McpAuthType
}

/** Minimal catalog of known http MCP servers. */
export const MCP_PRESETS: McpPreset[] = [
  { name: "GitHub", label: "github", url: "https://api.githubcopilot.com/mcp/", transport: "http", recommendedAuth: "oauth" },
  { name: "Figma", label: "figma", url: "https://mcp.figma.com/mcp", transport: "http", recommendedAuth: "oauth" },
  { name: "Sentry", label: "sentry", url: "https://mcp.sentry.dev/mcp", transport: "http", recommendedAuth: "oauth" },
  { name: "Linear", label: "linear", url: "https://mcp.linear.app/mcp", transport: "http", recommendedAuth: "oauth" },
  { name: "Notion", label: "notion", url: "https://mcp.notion.com/mcp", transport: "http", recommendedAuth: "oauth" }
]

/** Total-length cap (chars) on concatenated skill `body_md` per agent. Guards
 * unbounded system-prompt growth from injected skills. */
export const MAX_SKILL_CHARS = 24000

/** A markdown skill attached to a custom agent; `bodyMd` is injected into the
 * effective system prompt at resolve time. */
export const AgentSkill = Schema.Struct({
  id: Schema.String,
  agentId: Schema.String,
  name: Schema.String,
  bodyMd: Schema.String,
  createdAt: Schema.String,
})
export type AgentSkill = typeof AgentSkill.Type

/** Body for POST /api/agents/:id/skills. */
export const CreateAgentSkillInput = Schema.Struct({
  name: Schema.String,
  bodyMd: Schema.String,
})
export type CreateAgentSkillInput = typeof CreateAgentSkillInput.Type

/** A user-created custom agent (single-user PoC; scoped to LOCAL_USER_ID server-side). */
export const CustomAgent = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  name: Schema.String,
  systemPrompt: Schema.String,
  promptTemplate: Schema.String,
  model: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  /** MCP servers attached to this agent. */
  mcpServers: Schema.optional(Schema.Array(McpServer)),
  /** Skills (prompt-injected markdown) attached to this agent. */
  skills: Schema.optional(Schema.Array(AgentSkill)),
})
export type CustomAgent = typeof CustomAgent.Type

/** Body for POST /api/agents. `promptTemplate` is server-default-only in PoC. */
export const CreateCustomAgentInput = Schema.Struct({
  name: Schema.String,
  systemPrompt: Schema.String,
  model: Schema.optional(Schema.String),
})
export type CreateCustomAgentInput = typeof CreateCustomAgentInput.Type

/** Body for PATCH /api/agents/:id — partial update of name/systemPrompt/model. */
export const UpdateCustomAgentInput = Schema.Struct({
  name: Schema.optional(Schema.String),
  systemPrompt: Schema.optional(Schema.String),
  model: Schema.optional(Schema.String),
})
export type UpdateCustomAgentInput = typeof UpdateCustomAgentInput.Type

/** Response of GET /api/agents — built-in summaries + the user's custom agents. */
export const AgentsResponse = Schema.Struct({
  builtins: Schema.Array(AgentSummary),
  custom: Schema.Array(CustomAgent),
})
export type AgentsResponse = typeof AgentsResponse.Type

/**
 * СЛУЖЕБНАЯ ПАНЕЛЬ «СОСТОЯНИЕ СТЕНДА» — ответ `GET /api/admin/overview`
 * (план `.omc/plans/user-claude-creds.md`, срез 6).
 *
 * Для читателя-аналитика. Панель отвечает на четыре вопроса, которые сегодня
 * выясняют неудобным способом: кто сколько израсходовал, какие переключатели
 * стенда на самом деле включены, идёт ли сейчас работа и много ли за сутки
 * упало, действуют ли правила доступа и жива ли служба входа.
 *
 * ЧЕТЫРЕ БЛОКА НЕЗАВИСИМЫ, и у каждого свой признак исправности. Это не
 * оформление, а условие: собери мы их в один ответ «всё или ничего», отказ
 * одной диагностики обнулил бы и расход, и переключатели, а человек увидел бы
 * пустой экран и решил, что стенд мёртв. Нечитаемый блок обязан выглядеть
 * нечитаемым, а не нулевым.
 *
 * ОПИСАНО ОБЫЧНЫМИ ТИПАМИ, а не `Schema`, в отличие от соседей по файлу. У
 * `Schema` здесь не было бы работы: этот ответ нигде не разбирается и не
 * проверяется на входе — он только показывается. Состав же читают обе стороны,
 * и потому живёт он здесь, а не на сервере.
 */

/** Блок панели: либо прочитан, либо честно назван нечитаемым.
 *
 * `reason` — короткая готовая фраза, а не текст исключения базы: подробности
 * уходят в журнал сервера, потому что сообщение об ошибке — последнее место,
 * куда стоит пускать значения настроек стенда. */
export type OverviewBlock<A> =
  | { readonly kind: "ok"; readonly value: A }
  | { readonly kind: "unreadable"; readonly reason: string }

/** Одна строка пятёрки самых расходующих. Человек назван идентификатором, а не
 * почтой, намеренно: почта живёт в службе аутентификации, и её добавление
 * стоило бы второго похода в базу на каждое открытие экрана. */
export interface StandSpendRow {
  readonly userId: string
  readonly own: number
  readonly shared: number
  /** Ключами проектов (план `project-subscriptions`, Р-11). */
  readonly project?: number
}

/** Расход по стенду за текущий календарный месяц. */
export interface StandSpend {
  /** Оплачено личными ключами людей. */
  readonly own: number
  /** Оплачено общей подпиской стенда. */
  readonly shared: number
  /** Оплачено ключами проектов (подписка или ключ API в настройках проекта). */
  readonly project?: number
  /** Сколько людей вообще что-то израсходовало в этом месяце. */
  readonly payers: number
  /** Пятёрка самых расходующих, по сумме обеих величин. */
  readonly top: readonly StandSpendRow[]
}

/** Переключатели стенда — «включён / выключен» и числа. Значений секретов
 * здесь нет и быть не может: панель отвечает на вопрос «работает ли рычаг», а
 * не «что записано в переменной». */
export interface StandLevers {
  readonly multiUser: boolean
  readonly requireUserClaudeToken: boolean
  readonly quotaCountsSharedOnly: boolean
  readonly taskWorktrees: boolean
  readonly worktreeAutoremove: boolean
  readonly onboardingEnabled: boolean
  readonly launchFromPassport: boolean
  readonly workspaceSelfHeal: boolean
  readonly workspaceSeedStrict: boolean
  readonly llmLanguageDirective: boolean
  /** Чем оплачивается чат-путь: `subscription` — подпиской, `api` — деньгами. */
  readonly chatAgentAuth: string
  readonly chatAgentProvider: string
  readonly agentProvider: string
  /** Потолок одного прогона в долларах. Ноль означает «ограничения нет». */
  readonly runBudgetUsd: number
  /** Доля задачи в условных долларах (план `run-budget`): сколько работа над
   * задачей тратит без вопроса человеку. Ноль — доли нет. */
  readonly taskBudgetUsd: number
  /** Слоты разработки (срез С3 `all32-slots`): сколько мест кодовых стадий
   * держит один человек во всех своих проектах и весь стенд. */
  readonly devSlotsPerUser: number
  readonly devSlotsTotal: number
  /** Сколько ходов задач идут одновременно на всём стенде (защита машины). */
  readonly parallelTasksMaxTotal: number
}

/** Что происходит на стенде прямо сейчас и что происходило за сутки. */
export interface StandWork {
  readonly running: number
  readonly lastDay: number
  readonly lastDayFailed: number
}

/** Здоровье стенда: правила доступа в базе и служба входа. */
export interface StandHealth {
  readonly rulesEnabled: boolean
  readonly tablesWithPolicy: number
  readonly tablesWithRulesEnforced: number
  /** Доехала ли личность спрашивающего до базы. */
  readonly identityDeclared: boolean
  /** Задан ли адрес службы входа. Не задан — стенд работает без неё. */
  readonly authServiceConfigured: boolean
  readonly authServiceReachable: boolean
  readonly authServiceDetail: string
}

/** Один сбой системы или стенда за неделю (план `step-failure-triage`, Р-4):
 * карточка «Что случилось» назвала его «ошибкой самой системы» или «ждёт
 * администратора стенда». */
export interface StandTriageItem {
  readonly runId: string
  readonly taskId: string | null
  readonly taskTitle: string | null
  /** `unknown` — явной причины в проекте не нашли (план `failure-card-simple`):
   * карточка сказала человеку «похоже, это на нашей стороне — сигнал у нас». */
  readonly owner: "system" | "stand_admin" | "unknown"
  /** Имя известной причины, `null` — вердикт модели разбора. */
  readonly code: string | null
  readonly at: string
}

/** Сбои системы и стенда за последние семь дней — число и до 20 последних. */
export interface StandTriage {
  readonly week: number
  readonly items: readonly StandTriageItem[]
}

/**
 * Способ выкатки стенда (ALL-61, срез 5.5, решение Р-8): как прошла последняя
 * выкатка и почему прежним способом, если новая выкатка включена. Пишет скрипт
 * выкатки (`infra/stage/copies-lib.sh`) в строку `stage_deploy_pause`.
 */
export interface StandDeploy {
  /** `copies` — две копии и переключение входа; `single` — прежний способ
   * (пауза приёма и перезапуск) при включённой новой выкатке; `switch-back` —
   * человек вернул вход на прежнюю копию; `null` — записи нет (новая выкатка
   * не включена, все выкатки идут прежним способом). */
  readonly mode: "copies" | "single" | "switch-back" | null
  /** Почему прежний способ при включённой новой выкатке; `null` — не было отступления. */
  readonly reason: string | null
  /** Когда записан способ (ISO). */
  readonly at: string | null
  /** С какого момента включена цепочка «новая выкатка» (ISO); `null` — выключена. */
  readonly chainSince: string | null
  /** Назначенная текущая копия («служба@сборка»); `null` — не назначена. */
  readonly current: string | null
  /** Выкатка ждёт окна (решение Р-14, срез 5.5б): в `main` правка с пометкой
   * `compat-break`, выкатит ручной запуск; текст причины пишет скрипт выкатки
   * («#123 — ждёт ручного запуска …»).
   * `null` — не ждёт. Нет у старого сервера. */
  readonly waitingWindow?: string | null
  /** Очередь выкаток на стенде (ALL-61, срез 8, `infra/stage/deploy-queue.sh`):
   * сколько выкаток ждёт или идёт. `null` — очередь ещё не писала. Нет у
   * старого сервера. */
  readonly queueLength?: number | null
  /** Что сейчас с очередью одной строкой: идущая выкатка и её шаг («жду
   * прежнюю копию …»), почему стоит первая или «очередь остановлена: …».
   * `null` — нечего сказать. Нет у старого сервера. */
  readonly queueHead?: string | null
}

export interface AdminOverview {
  readonly spend: OverviewBlock<StandSpend>
  readonly levers: OverviewBlock<StandLevers>
  readonly work: OverviewBlock<StandWork>
  readonly health: OverviewBlock<StandHealth>
  /** Р-4 (срез 2 плана `step-failure-triage`). Нет у старого сервера. */
  readonly triage?: OverviewBlock<StandTriage>
  /** Способ выкатки (ALL-61, срез 5.5). Нет у старого сервера. */
  readonly deploy?: OverviewBlock<StandDeploy>
}
