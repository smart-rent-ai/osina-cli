/**
 * ПУТЬ У КАЖДОЙ СТРОКИ СБОЯ В ЛЕНТЕ (план `.omc/plans/failure-card-simple.md`,
 * срез 1).
 *
 * Для читателя-аналитика. У каждой строки ленты, которая сообщает о сбое или
 * предупреждает, решено, что человек может сделать дальше:
 * - `triage` — к ней кладётся карточка «Что случилось» с кнопками (разбор сбоя);
 * - `own_card` — у неё своя карточка или кнопка на экране (спор, вливание,
 *   откат, пауза по доле, проверка среды…);
 * - `advisory` — это пояснение, а не остановка: работа идёт дальше, система
 *   чинит сама или рядом уже стоит строка сбоя со своей карточкой;
 * - `generic` — своей кнопки нет: если работа на ней остановилась, появляется
 *   общая карточка «Что-то пошло не так» с тремя кнопками.
 * Строки-сообщения о ходе работы («стадия началась», «PR открыт») — в
 * `INFO_NOTE_KEYS`.
 *
 * Страж (`failure-line-paths.test.ts` в веб-пакете и на сервере): имя фразы,
 * которого нет ни здесь, ни в `INFO_NOTE_KEYS`, роняет проверку при сборке —
 * новый вид строки без решённого пути не выпускается. Строка с незнакомым
 * именем (старая лента, откат версии) читается как `generic`.
 */
export const FAILURE_LINE_PATH_KINDS = ["triage", "own_card", "advisory", "generic"] as const
export type FailureLinePathKind = (typeof FAILURE_LINE_PATH_KINDS)[number]

export const FAILURE_LINE_PATHS: Readonly<Record<string, FailureLinePathKind>> = {
  claudeKeyCredit: "triage",
  claudeKeyLimit: "triage",
  claudeKeyModelLimit: "triage",
  claudeKeyRejected: "triage",
  claudeOtherCredit: "triage",
  claudeOtherLimit: "triage",
  claudeOtherRejected: "triage",
  claudeStopUnverified: "triage",
  openaiChatgptLimit: "triage",
  openaiChatgptRejected: "triage",
  openaiKeyLimit: "triage",
  openaiKeyRejected: "triage",
  openaiKeyCredit: "triage",
  openaiStopUnverified: "triage",
  // Роли не на чем запуститься у поставщика ИИ (ревью 15.12, п. 2.2).
  vendorUnavailable: "triage",
  failureGeneric: "triage",
  publishGaveUpMergePrev: "triage",
  publishGaveUpMergeMain: "triage",
  publishGaveUpFetch: "triage",
  publishGaveUpBranchTip: "triage",
  failureTriage: "triage",
  // Решение по карточке Гейта 3 не исполнено и снято (план
  // `gate3-criterion-decisions`): своя кнопка — сама карточка, она снова ждёт.
  gate3DecisionUndone: "own_card",
  // Продолжить круг у старой карточки Гейта 1 после перезапуска не удалось
  // (ALL-61, срез 1.2б): своей кнопки нет — общая карточка с «Повторить».
  staleGate1RoundNotResumed: "generic",
  // Одобрение Гейта 1, отложенное до конца круга, не применено (ALL-61, срез
  // 1.2п): договорённость осталась неодобренной, своя кнопка — карточка Гейта 1.
  deferredGate1Conflict: "own_card",
  deferredGate1NotFound: "own_card",
  deferredGate1TaskClosed: "own_card",
  deferredGate1VerifyOff: "own_card",
  deferredGate1VerifyWay: "own_card",
  gate2UnreachableAccessNone: "triage",
  gate2UnreachableAccessOwner: "triage",
  gate2UnreachableAccessProject: "triage",
  gate2UnreachableAccessStage: "triage",
  gate2UnreachableAppShadowedByKey: "triage",
  gate2UnreachableAppSuspended: "triage",
  gate2UnreachableAppTokenRejected: "triage",
  gate2UnreachableAppTokenUnavailable: "triage",
  gate2UnreachableAppWorkflowsMissing: "triage",
  gate2UnreachableHostKey: "triage",
  gate2UnreachableKeyUnreadable: "triage",
  gate2UnreachableLoginRevoked: "triage",
  gate2UnreachableNetwork: "triage",
  gate2UnreachableOther: "triage",
  gate2UnreachablePrNeedsToken: "triage",
  gate2UnreachableStageTokenRejected: "triage",
  keyLeakUnrepaired: "triage",
  ownTokenRequired: "triage",
  previewLiftFailed: "triage",
  projectKeyRefused: "triage",
  publishFailedAppShadowedByKey: "triage",
  publishFailedAppSuspended: "triage",
  publishFailedAppTokenRejected: "triage",
  publishFailedAppTokenUnavailable: "triage",
  publishFailedAppWorkflowsMissing: "triage",
  publishFailedAuth: "triage",
  publishFailedBranchProtected: "triage",
  publishFailedHostKey: "triage",
  publishFailedKeyUnreadable: "triage",
  publishFailedLoginRevoked: "triage",
  publishFailedNetwork: "triage",
  publishFailedPermission: "triage",
  publishFailedPrNeedsToken: "triage",
  publishFailedPrPermission: "triage",
  publishFailedRepoNotFound: "triage",
  publishFailedStageTokenRejected: "triage",
  publishFailedUnknown: "triage",
  qaStageFailed: "triage",
  // Передача смешанной задачи на стенд застряла (Н-B19): своей кнопки нет —
  // работа стоит, общая карточка даёт «Начать заново» / «Вернуть Менеджеру».
  checkPlaceStagingPassStuck: "generic",
  qaStageUnparsed: "triage",
  qaToolFailed: "triage",
  quotaExhausted: "triage",
  quotaExhaustedShared: "triage",
  stopBudget: "triage",
  stopTruncated: "triage",
  stopTruncatedDetail: "triage",
  budgetPaused: "own_card",
  budgetStopped: "own_card",
  checksEnvKilled: "own_card",
  conflictGaveUp: "own_card",
  developerNoChanges: "own_card",
  externalStop: "own_card",
  externalStopNeutral: "own_card",
  // Автотесты ждут команду запуска тестов (план «Manual QA и AQA как два
  // агента», срез 2а): своя кнопка — переход к блоку «Репозитории»; сохранение
  // команды стартует AQA само.
  aqaNoTestCommand: "own_card",
  aqaNoTestCommandNoRepo: "own_card",
  aqaNoTestCommandTestsRepo: "own_card",
  aqaTestCommandStartFailed: "own_card",
  // Репозиторий автотестов не прошёл проверку доступа — AQA пишет в основной;
  // кнопка «Открыть „Репозитории“» под строкой (ALL-66, п. 3).
  aqaTestsRepoUnreachable: "own_card",
  // Дорожку тестов держит репозиторий автотестов, а работать в нём нельзя:
  // AQA не пишет в основной, тесты не публикуются туда — кнопка «Открыть
  // „Репозитории“» под строкой (ALL-66, п. 3).
  aqaTestsLaneHeld: "own_card",
  aqaTestsLaneHeldPublish: "own_card",
  // Уборка правок AQA в коде продукта оборвалась на середине: что осталось —
  // убрать до хода Разработчика (ссылка на снимок — в строке).
  aqaProductEditsPartial: "advisory",
  // PR тестов (срез 2в): кнопка «Запустить автотесты заново» под строкой.
  aqaTestsCiFailed: "own_card",
  aqaTestsTransferFailed: "own_card",
  aqaTestsConflict: "own_card",
  // Код влит, а PR тестов не обновился (ALL-73 r21): кнопки «Запустить
  // автотесты заново» / «Закрыть PR тестов» — на строке PR тестов, сразу.
  aqaTestsRefreshFailed: "own_card",
  aqaTestsPrConflict: "own_card",
  mergeAttemptsExhausted: "own_card",
  mergeConflict: "own_card",
  mergeFailedAuthRejected: "own_card",
  mergeFailedBranchMismatch: "own_card",
  mergeFailedBranchProtected: "own_card",
  mergeFailedCiRed: "own_card",
  mergeFailedKeyUnreadable: "own_card",
  mergeFailedMethodNotAllowed: "own_card",
  mergeFailedNetwork: "own_card",
  mergeFailedNoAuth: "own_card",
  mergeFailedNotPermitted: "own_card",
  mergeFailedReviewRequired: "own_card",
  mergeFailedStageAuth: "own_card",
  mergeFailedUnknown: "own_card",
  mergeManual: "own_card",
  previewLiftAutoRetryStopped: "own_card",
  publishAttemptsExhausted: "own_card",
  publishConflict: "own_card",
  publishNotDone: "own_card",
  queueConflict: "own_card",
  queueConflictNoTask: "own_card",
  revertBlocked: "own_card",
  revertBlockedOpen: "own_card",
  revertCiFailed: "own_card",
  revertPublishFailed: "own_card",
  selfCheckForeignFail: "own_card",
  selfCheckStopDeployFailed: "own_card",
  selfCheckStopNoKey: "own_card",
  selfCheckStopPlan: "own_card",
  selfCheckStopReverted: "own_card",
  selfCheckStopTokenScope: "own_card",
  selfHealBlockedByTask: "own_card",
  selfHealBlockedByWork: "own_card",
  selfHealBlockedTaskUnreadable: "own_card",
  selfHealBlockedUnreadable: "own_card",
  selfHealOfferButton: "own_card",
  stagingTargetUnavailable: "own_card",
  taskBudgetExhausted: "own_card",
  acceptanceRulesUnreadable: "advisory",
  // Прогон тестов AQA системой и PR тестов (план «Manual QA и AQA как два
  // агента», срез 2б): работа идёт дальше (повтор хода, Гейт 4), PR тестов —
  // хвост задачи; своих кнопок у строк пока нет (их даёт срез 2в).
  aqaSystemRunRed: "advisory",
  aqaSystemRunNoHandles: "advisory",
  aqaNotGreen: "advisory",
  // Ревьюер дважды ответил без блока вердикта — круг не одобрен, цикл идёт дальше (ALL-73 r16, П3).
  reviewVerdictUnreadableRejected: "advisory",
  // Результаты прогона не распознаны (2в): путь — «Открыть „Репозитории“»
  // (команда тестов) и «Повторить автотесты» под строкой.
  aqaRunUnrecognized: "advisory",
  aqaRunUnrecognizedUnknown: "advisory",
  aqaRunPrepFailedCommand: "advisory",
  aqaRunPrepFailedInstall: "advisory",
  aqaRunPrepFailedBrowser: "advisory",
  // Браузер не встал, тесты запущены без него (ALL-73 r19) — подсказка к итогу прогона.
  aqaRunBrowserSkipped: "advisory",
  aqaRunPrepFailedOutput: "advisory",
  aqaRunPrepFailedBudget: "advisory",
  aqaRunBudgetExhausted: "advisory",
  aqaSystemRunForeignRed: "advisory",
  aqaNoSystemRun: "advisory",
  aqaTestsProductFilesDropped: "advisory",
  aqaTestsTransferAbandoned: "advisory",
  // Код влит, а тесты не ложатся (ревью 2в, В-2): путь — «Запустить
  // автотесты заново» на карточке PR тестов и в «Следующем шаге».
  aqaTestsTransferConflict: "advisory",
  // В тестах похоже на пароль или ключ (Н-8): путь — «Запустить автотесты заново».
  aqaTestsSecretFound: "advisory",
  aqaTestsRevertWarning: "advisory",
  checksFailed: "advisory",
  closedTaskLeftover: "advisory",
  conflictObsolete: "advisory",
  conflictTipMoved: "advisory",
  devAutoContinueExhausted: "advisory",
  fixPrClosedOutside: "advisory",
  mergeDeferredByDeploy: "advisory",
  overlapWarning: "advisory",
  parkedInterrupted: "advisory",
  pipelineBudgetExceeded: "advisory",
  pipelineCiStillRed: "advisory",
  pipelineNoProgress: "advisory",
  pipelineUnapproved: "advisory",
  pipelineUnapprovedNoPr: "advisory",
  pipelineUnresolved: "advisory",
  placeSyncDeferred: "advisory",
  previewFailed: "advisory",
  previewNothingToServe: "advisory",
  previewPageWarning: "advisory",
  previewSitesCheck: "advisory",
  // Программа превью (сайт или сервер, срез М7) не поднялась — своя карточка
  // в ленте с названием программы, репозиторием и «Починить запуск».
  previewProgramFailed: "own_card",
  previewRecreateWaitsForStage: "advisory",
  previewRecreateWaitsUnknown: "advisory",
  previewStaleRestart: "advisory",
  publishDeferredBranchTip: "advisory",
  publishDeferredFetch: "advisory",
  publishDeferredMergeMain: "advisory",
  publishDeferredMergePrev: "advisory",
  qaHuntRestarted: "advisory",
  // Копии дополнительных репозиториев у места задачи (план
  // qa-programs-instructions, срез М2): копия не подготовилась или основная
  // ветка не обновилась, провайдер видит только основной — роль работает
  // дальше без копии (или со вчерашней), пояснение, а не остановка.
  repoCopiesPrimaryOnly: "advisory",
  repoCopyFailed: "advisory",
  // Набор PR задачи ждёт следующего обновления (серия М, срез М3, страж
  // окна): карточка сама объясняет, почему Гейт 2, «Принять» и вливание пока
  // недоступны (закрыть без принятия можно с М4а), задача ждёт — это не сбой
  // без хозяина.
  prSetPending: "own_card",
  // Вливание набора PR (серия М, срез М5, §3.10): «Вливание не началось» и
  // «влито частично» — состояния с кнопкой («Следующий шаг»: «Довести»,
  // «Разрешить спор и влить», при сбое сервиса — «Повторить»), а не сбой без
  // хозяина. Разбор сбоя и общая карточка их не подхватывают.
  mergeSetNotStartedConflict: "own_card",
  mergeSetNotStartedCiRed: "own_card",
  mergeSetNotStartedWaiting: "own_card",
  mergeSetNotStartedNotApproved: "own_card",
  mergeSetNotStartedPublish: "own_card",
  mergeSetNotStartedService: "own_card",
  mergeSetNotStartedBlocked: "own_card",
  mergeSetNotStartedAccess: "own_card",
  mergeSetPartialAccess: "own_card",
  mergeSetPartialConflict: "own_card",
  mergeSetPartialCiRed: "own_card",
  mergeSetPartialWaiting: "own_card",
  mergeSetPartialService: "own_card",
  mergeSetPartialBlocked: "own_card",
  mergeSetPartialExhausted: "own_card",
  mergeSetPartialReminder: "own_card",
  // Откат задачи из нескольких репозиториев (серия М, срез М6): карточка
  // «Откат не начался / встал частично / идёт» с «Довести откат» и «Отменить
  // откат».
  revertSetNotStartedConflict: "own_card",
  revertSetNotStartedCiRed: "own_card",
  revertSetNotStartedWaiting: "own_card",
  revertSetNotStartedService: "own_card",
  revertSetNotStartedBlocked: "own_card",
  revertSetNotStartedPublish: "own_card",
  revertSetPartialConflict: "own_card",
  revertSetPartialCiRed: "own_card",
  revertSetPartialWaiting: "own_card",
  revertSetPartialService: "own_card",
  revertSetPartialBlocked: "own_card",
  revertSetPartialPublish: "own_card",
  revertSetProgress: "own_card",
  // «Откатить влитое» (М6): ждём исхода идущего вливания / GitHub — система
  // доводит сама проходом монитора.
  revertMergedWaitMerge: "advisory",
  revertMergedWaitGithub: "advisory",
  // Откат влитого автоматически не завести: шаг «Откат влитого не заведён»
  // («Повторить», «Откатить задачу» или, если откат невозможен, «Закрыть задачу»).
  revertMergedRefused: "own_card",
  // Срок «Откатить влитое» вышел: кнопка «Повторить» — шаг «Следующего шага».
  revertMergedTimedOut: "own_card",
  repoCopyStale: "advisory",
  qaHuntResumed: "advisory",
  selfCheckLongWait: "advisory",
  selfCheckSilent: "advisory",
  stagingFixNotPublished: "advisory",
  stagingRestarted: "advisory",
  stagingVerdictAhead: "advisory",
  stagingVerdictNotContained: "advisory",
  stagingVerdictReverted: "advisory",
  stagingVerdictUnreadable: "advisory",
  stopAborted: "advisory",
  verifyOnlyBaseStale: "advisory",
  verifyOnlyQaUnchecked: "advisory",
  // Manual QA (срез 4 плана «Manual QA и AQA как два агента»): случаи нельзя
  // проверить по договорённости — работа не стоит, её взял Менеджер.
  manualQaContractGap: "advisory",
  // То же, когда случаи нельзя проверить на выбранном месте (Н-41).
  manualQaCannotCheck: "advisory",
  // Разработчик не запускается: в контракте фичи нет части dev — пояснение,
  // путь — разговор с Менеджером, который дописывает часть dev; работа не упала.
  devPartMissing: "advisory",
  // «Настройте, где проверять» (срез 6): своя кнопка — к блоку «Где
  // проверять» во вкладке «Паспорт»; сохранение настроек продолжает задачу.
  checkSetupRequiredLaunch: "own_card",
  checkSetupRequiredStand: "own_card",
  checkSetupRequiredBoth: "own_card",
  checkSetupRequiredAny: "own_card",
  checkSetupResumeFailed: "own_card",
  // Строка после вливания: рядом уже стоит карточка «Настройте, где проверять».
  prMergedQaSkippedSetupRequired: "advisory",
  aqaResumeFailed: "generic",
  workspacePortTaken: "generic",
  docPlaceFailed: "generic",
  interruptedIntentUnreadable: "generic",
  interruptedNotResumed: "generic",
  parkMarkerUnreadable: "generic",
  publishCommitTransferFailed: "generic",
  publishContractUnreadable: "generic",
  publishTaskUnreadable: "generic",
  qaResumeFailed: "generic",
  verifyOnlyNotStarted: "generic",
  // Автотесты после чистой проверки Manual QA не стартовали (срез 4).
  manualQaAqaNotStarted: "generic",
  workPlaceBeforePreviewFailed: "generic",
}

/** Строки о ходе работы: сбоем не бывают, пути не требуют. */
export const INFO_NOTE_KEYS: ReadonlySet<string> = new Set([
  "acceptanceDraftRecorded",
  "acceptanceLoopStopped",
  "acceptanceNotesApplied",
  "acceptanceRepairTaskOptional",
  "aqaNotStartedScreenless",
  "aqaResumed",
  "aqaRunStarted",
  "aqaSkippedAcceptanceOff",
  "aqaSkippedLaunchBroken",
  "aqaSkippedLaunchDeclined",
  "aqaSkippedLaunchPending",
  "aqaSkippedDisabled",
  "aqaSkippedDisabledStand",
  "aqaTestsRepoFallback",
  // AQA в репозитории автотестов (ALL-66, п. 3): почему в этом прогоне пишет в
  // основной, убранные правки кода продукта, «нет локального запуска» — ход работы.
  "aqaTestsRepoPlacesOff",
  "aqaTestsRepoCopyFailed",
  "aqaProductEditsDiscarded",
  "aqaProductEditsKept",
  "aqaProductEditsHeadMoved",
  "aqaProductEditsBusy",
  "aqaTestsLaneLeft",
  "aqaTestsLaneLeftPublish",
  "aqaLaneUnfinishedRestored",
  "aqaLaneUnfinishedParked",
  "aqaSkippedNoLaunchTestsRepo",
  "aqaCoverageSummary",
  "aqaSystemRunGreen",
  // Система добавила подробный вывод к команде тестов — ход работы (2в).
  "aqaRunVerboseAdded",
  // Чем ограничен прогон: только тесты задачи или весь набор — ход работы (ALL-66).
  "aqaRunTaskTestsOnly",
  "aqaRunWholeSuite",
  // Ревьюер ответил без блока вердикта — система переспросила (ALL-73 r16, П3).
  "reviewVerdictAskedAgain",
  // Перезаход AQA для PR тестов закончен — ход работы (ревью 2в, О-1).
  "aqaTestsRerunDone",
  // Человек подтвердил «в тестах тестовые данные» — ход работы (Р-2).
  "aqaTestsSecretConfirmed",
  // Решения человека по покрытию автотестами — ход работы (срез 3).
  "aqaCoverageDecisionLeave",
  "aqaCoverageDecisionWillDo",
  "aqaCoverageDecisionDone",
  "aqaTestsPrAfterCode",
  "aqaTestsLocalOnly",
  "aqaTestsPrMerged",
  "aqaTestsBasePulled",
  "aqaTestsRechecked",
  "aqaSkippedNoCriteria",
  "aqaSkippedStagingOff",
  "aqaSkippedStagingPending",
  "baseUpdated",
  "budgetResumed",
  "checksPassed",
  "checksSkipped",
  "conflictResolved",
  "conflictResolvedFile",
  "conflictRetry",
  "conflictTaking",
  "deployResumed",
  "devAutoContinue",
  "externalTarget",
  "externalWaiting",
  "fixAbandoned",
  "gate1Approved",
  // Вопросы Менеджера о проверке (план qa-programs-instructions, срез С1): ответ
  // записан или пропущен — ход работы, не сбой.
  "checkQuestionsAnswered",
  "checkQuestionsSkipped",
  // Сверка программ задачи перед проверкой (план qa-programs-instructions,
  // срез С4): «не выполнена — нет списка файлов» — пояснение, ход проверки
  // идёт дальше; «добавлена к проверке» / «оставлена как есть» — решение
  // человека по карточке сверки.
  "programDriftUnknown",
  "programDriftAdded",
  "programDriftKept",
  // Решение человека по карточке «изменения в X не будут опубликованы»
  // (срез М2): отменены / оставлены.
  "repoChangesDiscarded",
  "repoChangesKept",
  "repoChangesRemovedWithPlace",
  "gate2Approved",
  "gate2LaneApproved",
  "gate3DecisionsApproved",
  "gate3DecisionsFix",
  "gate3DecisionsRecheck",
  "gate3Superseded",
  "gate4AcceptedNoCheck",
  "gate4AcceptedUnverified",
  "humanReviewClosed",
  "humanReviewAccepted",
  "installDeps",
  "integrationBranchCreated",
  "interruptedResumed",
  "keyLeakRepair",
  "launchRepairTaskCreated",
  "launchRepairTaskCreatedNoLink",
  "mergeDone",
  "mergeDoneBranchKept",
  "mergeSetDone",
  "mergeManualOpen",
  "mergeWaiting",
  "openPrPrefilled",
  "parkedByChatgptBusy",
  "parkedByDeploy",
  "parkedByPreviewBusy",
  "parkedByPreviewBusyOther",
  "parkedByPreviewBusySameTask",
  "parkedByProjectCeiling",
  "parkedByStandCeiling",
  "parkedByStandChecks",
  "parkedByStandDevSlots",
  "parkedByStandLocalCopies",
  "parkedBySubscriptionOwn",
  "parkedBySubscriptionProject",
  "parkedByUserDevSlots",
  "parkedByUserDevSlotsKept",
  "parkedByUserDevSlotsCopies",
  "parkedByUserDevSlotsKeptCopies",
  "parkedByUserLocalCopies",
  "parkedByUserStandChecks",
  "parkedByWorktreeQuota",
  "parkedResumed",
  "passportDraftAgain",
  "pipelineCancelled",
  "pipelineResumed",
  "pipelineRetry",
  "pipelineStarted",
  "placeSynced",
  "prAdoptedManual",
  "prBranchUpdated",
  "prMergedAqaNotStartedScreenless",
  "prMergedAqaStartedScreenless",
  "prMergedQaNotStarted",
  "prMergedQaQueued",
  "prMergedQaSkippedAcceptanceOff",
  "prMergedQaSkippedLaunchBroken",
  "prMergedQaSkippedLaunchDeclined",
  "prMergedQaSkippedLaunchPending",
  "prMergedQaStarted",
  "prOpened",
  "previewAlreadyRunning",
  "previewRunning",
  "publishRetryQueued",
  "qaResumed",
  "qaRunStarted",
  // Место ручной проверки у критерия (ALL-31, часть 3): по какому адресу охота
  // смотрит эту партию критериев и почему критерии «на стенде» ждут слияния и
  // выкладки — ход работы, не сбой.
  "qaCheckPlaceLocal",
  "qaCheckPlaceStaging",
  "checkPlaceStagingPass",
  // Проверка ждёт данных для выбранных кейсов (ALL-23, часть 3): рядом в ленте
  // стоит карточка «QA: данные для проверки» со своими кнопками — строка лишь
  // объясняет, почему охота встала, и сбоем не является.
  "qaSeedsWaiting",
  // Случаи тест-плана, выбранные для задачи, и «у задачи своих случаев нет —
  // проверка по критериям приёмки» (Н-43): ход работы, не сбой.
  "qaSeedsPlan",
  "qaNoTaskCases",
  // Итог подготовки данных по случаям (ALL-60): что создано и что не вышло —
  // ход работы; если данных не хватило, рядом своя карточка «QA: данные для
  // проверки» или исход «проверить нельзя».
  "qaSeedPrep",
  // У фичи нет тест-плана: QA вернул задачу Менеджеру — ход работы, вопрос
  // уже у Менеджера.
  "qaNoTestPlan",
  // Вопросы по разработке ответил агент Разработчик (настройка выключена) —
  // сообщение о ходе работы.
  "devQuestionsToAgent",
  "qaSkippedAcceptanceOff",
  "qaSkippedLaunchBroken",
  "qaSkippedLaunchDeclined",
  "qaSkippedLaunchPending",
  "qaSkippedNoScreenCriteria",
  "qaSkippedScreenless",
  "qaSkippedStagingOff",
  "qaSkippedStagingPending",
  "queueBasePulled",
  "queueBasePulledNoTask",
  "revertCancelled",
  "revertMerged",
  "revertReleased",
  "revertRequest",
  "revertSetCancelled",
  "revertSetCancelledPartly",
  "revertSetMerged",
  "revertMergedStarted",
  "revertMergedLaneClosed",
  "roundClosed",
  "selfCheckAccepted",
  "selfCheckGithubBack",
  "selfCheckNotWaiting",
  "selfCheckReady",
  "selfCheckReadyNoDeploy",
  "selfCheckReadyUnconfirmed",
  "selfCheckRetryWait",
  "selfCheckWaiting",
  "selfHealDone",
  "stageDeliverables",
  "stageDeliverablesSkipped",
  "stageFinished",
  "stageFinishedNoChanges",
  "stageObserverPlace",
  "stagePlace",
  "stageRetry",
  "stageStarted",
  "stagingAutoRetry",
  "stagingFixPublished",
  "stagingGate3Decided",
  "stagingNoDeploy",
  "stagingTarget",
  "stagingWaiting",
  // Стенд перезапускался, а круг у старой карточки Гейта 1 продолжается
  // (ALL-61, срез 1.2б) — строка о ходе работы.
  "staleGate1RoundResumes",
  "staleRunChat",
  "taskClosedChat",
  "triageHint",
  "verifyClosedAll",
  "verifyClosedAsIs",
  "verifyClosedHistory",
  "verifyOnlyBase",
  "verifyOnlyQaClean",
  "verifyOnlyQaDone",
  "verifyOnlyStarted",
  // Manual QA проверил и передал AQA (срез 4 плана «Manual QA и AQA как два агента»).
  "manualQaPassed",
  "manualQaPassedOutside",
  "manualQaAqaResumed",
  // Проект отказался от ручной проверки — после Гейта 2 только автотесты (срез 6).
  "qaSkippedCheckRefused",
  // Одобренный код ждёт вместе с задачей «Настройте, где проверять» (срез 6).
  "checkSetupMergeHeld",
  "repoCopyRestored",
  "workPlaceKeptCopies",
  "workPlaceKeptCopyWork",
  "workPlaceKeptCopyWorkRead",
  "workPlaceKeptIgnored",
  "workPlaceKeptIgnoredRead",
  "workPlaceKeptUnpublished",
  "workPlaceKeptUnpublishedRead",
  "workPlacePreparing",
  "workPlaceRecreated",
  "workPlaceRemnantsCleared",
  "workPlaceRestored",
  "workshopRecreateWaits",
  "workshopRecreated",
  "previewSitesPending",
  // Решение человека принято ключом Osina CLI (ALL-73, С6): след в ленте.
  "cliDecision",
  "cliClaimedCheck",
  "cliGateRemarks",
])

/** Путь строки по имени фразы. Без имени: ошибка — общая карточка, предупреждение
 * — пояснение (как `classifyStepFailure`: строка `warn` без имени объяснена).
 * Незнакомое имя — общая карточка: лучше лишняя кнопка, чем тупик. */
export const failureLinePathOf = (noteKey: string | null, level: "warn" | "error"): FailureLinePathKind => {
  if (noteKey === null) return level === "error" ? "generic" : "advisory"
  const known = Object.prototype.hasOwnProperty.call(FAILURE_LINE_PATHS, noteKey) ? FAILURE_LINE_PATHS[noteKey] : undefined
  if (known !== undefined) return known
  return INFO_NOTE_KEYS.has(noteKey) ? "advisory" : "generic"
}
