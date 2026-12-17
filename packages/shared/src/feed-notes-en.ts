/**
 * АНГЛИЙСКИЕ ФРАЗЫ СЛУЖЕБНЫХ ЗАПИСЕЙ ЛЕНТЫ ЗАДАЧИ (`run_messages.payload.noteKey`).
 *
 * Для читателя-аналитика. Служебную строку ленты («Стадия началась», «Готовлю
 * рабочее место задачи» …) сервер сохраняет готовой русской фразой И парой
 * «имя фразы + подстановки». Экран собирает фразу по имени на языке задачи —
 * раньше английский словарь для этого жил только в вебе (`en.ts`, раздел
 * `feedNotes`). Теперь он здесь, ОДИН на двоих: веб берёт его в свой словарь как
 * есть, а сервер — чтобы отдать ключу Osina CLI ленту по-английски
 * (ALL-73, живой проход 10.12, Д4: всё, что получает программа, — английское).
 * Русская пара — по-прежнему в `packages/web/src/shared/i18n/ru.ts`; состав
 * обоих сторожит `parity.test.ts` веба.
 */
export const FEED_NOTES_EN = {
  /** The "What happened" card under a failed step (plan `step-failure-triage`, slice 0). */
  failureTriage: 'What happened: {summary}',
  failureGeneric: 'Something went wrong: {summary}',
  /** A step retry with the triage hint (slice 1): a system line, not the human's words. */
  triageHint: 'Retrying the step with the triage hint: {hint}',
  /** Designed stops now carry a reason name (slice 0 of the same plan). */
  quotaExhausted: 'The monthly spend cap is reached: {counted} of {limit} used (all spend counts). New model calls do not start; ask the administrator to raise the cap.',
  quotaExhaustedShared: 'The monthly spend cap is reached: {counted} of {limit} used (shared stand subscription spend counts). New model calls do not start; ask the administrator to raise the cap or add your own key.',
  ownTokenRequired: 'To run work you need your own Claude subscription key: right now the run would use the shared stand subscription. Open Settings → Claude subscription and add your key.',
  taskBudgetExhausted: 'The task share is used up: ${spent} of ${allowance} spent (Claude Code estimate; on a subscription this is limit usage, not money). New model calls for this task do not start.',
  projectKeyRefused: '{reason}',
  workspacePortTaken: 'The project workspace did not start: while it was stopped its port was taken, and creating it again on a free port failed. Press “Start the task over”. Reason: {error}',
  keyLeakUnrepaired: "An Anthropic key (sk-ant-…) is still in the role's changes after the repair turn — no commit was made so the key does not reach the PR. Files: {files}.",
  selfCheckAccepted: 'You accepted the task on your stand — the task is closed.',
  /** Where a criterion is checked by hand (ALL-31, part 3): the address of this pass, in the feed. */
  qaCheckPlaceLocal: 'Checking the criteria marked “locally” at the address of the copy we brought up: {url} ({criteria} criteria).',
  qaCheckPlaceStaging: 'Checking the criteria marked “on the stand” at the test-environment address: {url} ({criteria} criteria).',
  checkPlaceStagingPass: 'The criteria you asked to check locally are checked before the merge. The criteria you asked to check on the test environment are still open ({criteria}): their check starts by itself once this task is merged and deployed to the stand (we wait up to {minutes} minutes).',
  checkPlaceStagingPassStuck: 'The check of the “on the stand” criteria cannot start yet: the system could not switch the task to waiting for the deploy to the test environment. It keeps retrying every half a minute. If the task does not move, use the buttons of the “Something went wrong” card below.',
  selfCheckRetryWait: 'Checking the deployment to your stand again: as soon as the task’s code is there, we’ll call you to check it.',
  /** Правка паспорта ролью сняла подтверждение (Д-16, ревью L-1). */
  passportDraftAgain: 'The passport is a draft again — please confirm it.',
  /** The person pressed "Stop". */
  stopAborted: 'Stopped by the user — the stage was interrupted',
  /** The model went silent mid-sentence: there is text, but no answer. */
  stopTruncated:
    'The model was cut off (budget or a dropped connection) — the stage did not run; ' +
    'the text received is not an answer',
  /** Same, but the process left a reason: exit code and a stderr line. */
  stopTruncatedDetail:
    'The model was cut off (budget or a dropped connection) — the stage did not run; ' +
    'the text received is not an answer. Reason: exit code {code}{stderr}',
  /** The per-call budget ran out before the role finished speaking. */
  stopBudget: 'The call budget is exhausted — the stage did not run; it needs a new attempt',
  claudeKeyLimit: 'The project’s subscription is used up; the limit resets at {resetsAt} (UTC). Press “Retry” once it resets.',
  claudeKeyRejected: 'Anthropic did not accept the project’s key — replace it in the project settings (“Claude subscription”) and press “Retry”.',
  claudeKeyCredit: 'The project’s key ran out of credit or hit the organisation’s spend limit. Top up the balance and press “Retry”.',
  claudeOtherLimit: 'The Claude subscription this run used (personal or the stand’s shared one) is used up. Retry once the limit resets.',
  claudeOtherRejected: 'Anthropic did not accept the Claude key this run used (personal or the stand’s shared login). If the key is your personal one — update it in Settings; if the run used the stand’s shared login — this is on our side, not your fault.',
  claudeOtherCredit: 'The key this run used ran out of credit or hit its spend limit. Top up the balance and press “Retry”.',
  claudeKeyModelLimit: 'The project subscription’s {model} limit is used up until {resetsAt} (UTC). Other models still work — press “Retry” later or switch the role’s model.',
  claudeStopUnverified: 'The run stopped with a message that looks like a Claude subscription or key problem, but there is no service data to confirm it — the key state is unchanged. Press “Retry”; if it repeats, check the key in the project settings.',
  openaiChatgptLimit: 'The limit of the ChatGPT subscription this run used is used up. Press “Retry” once the limit resets.',
  openaiChatgptRejected: 'Your ChatGPT sign-in has expired — connect again in Settings (the “ChatGPT subscription” card) and press “Retry”.',
  openaiKeyLimit: 'The OpenAI key this run used hit its rate limit. Press “Retry” later.',
  openaiKeyRejected: 'OpenAI did not accept the OpenAI key this run used. Check the OpenAI key in the settings (yours or the project’s) and press “Retry”.',
  openaiKeyCredit: 'The OpenAI key this run used ran out of credit or hit its spend limit. Top up the OpenAI balance or check the OpenAI key and press “Retry”.',
  openaiStopUnverified: 'The run stopped with a message that looks like a ChatGPT subscription or OpenAI key problem, but there is no service data to confirm it. Press “Retry”; if it repeats, check the ChatGPT connection or the OpenAI key in the settings.',
  /** The role has nothing to run on with the AI vendor: the reason by code (`vendorRefusals`). */
  vendorUnavailable: '{reason}',
  /** No publication: the same files were edited in the task and on the main branch. */
  publishConflict:
    'The PR was not published: these files conflict with the main branch — {files}. ' +
    'While the task was running they changed both there and here. Press “Ask the ' +
    'Developer to resolve the conflict”: they will merge the fresh main branch into the ' +
    'task branch and combine both versions, then the PR opens by itself.',
  /** The working copy is behind, but refreshing it would kill a live preview. */
  selfHealOfferButton:
    'The project copy has fallen behind GitHub, but the preview is running right now, ' +
    'and the project has no confirmed "Launch" section — after a refresh there would be ' +
    'nothing to bring the preview back up with. The copy is untouched: the role may be ' +
    'seeing stale code. You can refresh it with the "Refresh the copy" button — the ' +
    'preview will stop when you do.',
  /** The copy has been rebuilt: the role sees the same code that is on GitHub. */
  selfHealDone: 'The project copy has been updated from GitHub — the role sees the current code.',
  /** The refresh is off: a task's workplace holds work that exists nowhere
   * else. The task is named so the person can decide its fate. */
  selfHealBlockedByTask:
    'The project copy has fallen behind GitHub, but task "{task}" holds unsaved work that ' +
    'refreshing the copy would destroy. The refresh has been cancelled. Take the task to a ' +
    'pull request first, or remove its workplace by force.',
  /** The guard's third outcome: the task's workplace could not be read. That
   * is a refusal, not a permission — unsaved work may be sitting in it. */
  selfHealBlockedTaskUnreadable:
    'The project copy has fallen behind GitHub, but task "{task}" workplace could not be ' +
    'read ({detail}) — the refresh has been cancelled out of caution: unsaved work may be ' +
    'sitting in it.',
  /**
   * REFRESHING THE COPY REFRESHES THE TASKS' WORKPLACES TOO.
   *
   * Rebuilding the copy wipes the whole volume, and the tasks' workplaces
   * with it. The journal rows now follow the directories: the workplace is
   * created again from the fresh copy, and the role stops describing the
   * project stub while the real code is already there. A workplace holding
   * work never gets here — it stops the rebuild outright
   * (`selfHealBlockedByTask`).
   */
  workPlaceRecreated:
    'The workplace of task "{task}" has been recreated from the fresh project copy ' +
    '(was {from} → now {to}) — the role\'s next turn starts from the fresh code.',
  /**
   * WAITING FOR A PARALLEL SLOT (slice 5 of `parallel-tasks`).
   *
   * Separate phrases rather than one with a reason substituted: the stand
   * ceiling and the development-slot quota have different exits. The first
   * clears on its own within minutes, the second when one of the tasks goes
   * to review or to the person for a decision. The project-ceiling phrase is
   * no longer written (slice С3 of `all32-slots`), but such notes remain.
   */
  parkedByProjectCeiling:
    'The task is waiting for a slot: tasks {tasks} are running. The project is running ' +
    '{busy} of {limit} allowed. This task will start once a slot frees up — or stop one of ' +
    'the listed tasks.',
  /** One task at a time on one ChatGPT sign-in while `OPENAI_PARALLEL_RUNS` is off. */
  parkedByChatgptBusy:
    'The task is waiting: a task is already running on your ChatGPT subscription. One task runs on one ' +
    'subscription at a time — this one will start on its own when that one finishes its turn.',
  parkedByStandCeiling:
    'The task is waiting for a slot: the stand is running {busy} of {limit} allowed tasks, ' +
    'including other projects. This task will start once a slot frees up.',
  /** The per-subscription ceiling (`CLAUDE_SUBSCRIPTION_PARALLEL_MAX`). */
  parkedBySubscriptionOwn:
    'The task is waiting: {busy} of {limit} allowed tasks are already running on your Claude subscription at once. ' +
    'This task will start on its own when one of them finishes its turn.',
  parkedBySubscriptionProject:
    'The task is waiting: {busy} of {limit} allowed tasks are already running on this project’s Claude subscription at once. ' +
    'This task will start on its own when one of them finishes its turn.',
  /** The former workplace wait (before slice С3 of `all32-slots`): the
   * server no longer writes it, but such notes remain in feeds. */
  parkedByWorktreeQuota:
    'The task is waiting for a development slot: {busy} of {limit} are taken. It will continue on its own.',
  /** Development slots (slice С3 of `all32-slots`): the personal quota names
   * the person's own tasks, the stand quota only numbers. */
  parkedByUserDevSlots:
    'The task is waiting for a development slot: you have {busy} of {limit} taken — {tasks}. A slot ' +
    'frees up when one of them goes to review or comes to you for a decision. The task will continue on its own.',
  /** Same, when some slots are held by unpublished edits: such a slot will
   * not free up by itself, so the way out is named. */
  parkedByUserDevSlotsKept:
    'The task is waiting for a development slot: you have {busy} of {limit} taken — {tasks}. A slot ' +
    'frees up when one of them goes to review or comes to you for a decision. The slots of {kept} ' +
    'are held by unpublished edits. Continue one of those tasks or delete its workplace in the ' +
    'project card (the unpublished edits will be lost). The task will continue on its own.',
  /** Some slots are held by copies of other repositories: those tasks already
   * wait for a decision, and their slots free up only after the merge. */
  parkedByUserDevSlotsCopies:
    'The task is waiting for a development slot: you have {busy} of {limit} taken — {tasks}. The slots of ' +
    '{copies} hold copies of other repositories that could not be checked: see and free them on the project page, section “Task workplaces”. The ' +
    'other slots free up when a task goes to review or comes to you for a decision. The task will continue on its own.',
  /** Same, and some slots are held by unpublished edits. */
  parkedByUserDevSlotsKeptCopies:
    'The task is waiting for a development slot: you have {busy} of {limit} taken — {tasks}. The slots of ' +
    '{copies} hold copies of other repositories that could not be checked: see and free them on the project page, section “Task workplaces”. The ' +
    'other slots free up when a task goes to review or comes to you for a decision. The slots of {kept} ' +
    'are held by unpublished edits. Continue one of those tasks or delete its workplace in the ' +
    'project card (the unpublished edits will be lost). The task will continue on its own.',
  parkedByStandDevSlots:
    'The task is waiting for a development slot: {busy} of {limit} are taken on the stand. ' +
    'The task will continue on its own.',
  /** Manual check queues (slice C4 of `all32-slots`): only numbers; a busy
   * project preview names the task of the same project. */
  parkedByUserStandChecks:
    'The check is waiting in the queue: you have {busy} of {limit} checks running on the client’s stand. It will continue on its own.',
  parkedByStandChecks:
    'The check is waiting in the queue: {busy} of {limit} checks on clients’ stands are running in total. It will continue on its own.',
  parkedByUserLocalCopies: 'The check here is waiting in the queue: you have {busy} of {limit}. It will continue on its own.',
  parkedByStandLocalCopies:
    'The check here is waiting in the queue: {busy} of {limit} on the stand. It will continue on its own.',
  parkedByPreviewBusy:
    'The project preview is busy with the check of the task “{title}” — this check starts when that one ends.',
  parkedByPreviewBusyOther:
    'The project preview is busy with other preview work — the check starts when it frees up.',
  parkedByPreviewBusySameTask: 'The preview is busy with another check of this same task — I will continue when it ends.',
  /** The wait is over — the task continues on its own. */
  parkedResumed: 'A slot freed up, continuing.',
  parkedInterrupted: 'The stand was updated mid-work — the task will continue from the same step as soon as a slot frees up.',
  interruptedResumed: 'The stand was updated — work resumed from the same step.',
  /** A Gate 1 approval deferred to the end of the round was not applied (ALL-61, slice 1.2p). */
  deferredGate1TaskClosed: 'Approval of version v{version} was not applied: the task is already closed. Press “Approve” again.',
  deferredGate1VerifyOff: 'Approval of version v{version} was not applied: checking without development is turned off. Press “Approve” again.',
  deferredGate1VerifyWay:
    'Approval of version v{version} was not applied: this task’s check method does not allow checking without development. Press “Approve” again.',
  deferredGate1Conflict: 'Approval of version v{version} was not applied: a decision on this agreement version was already made. Press “Approve” again.',
  deferredGate1NotFound: 'Approval of version v{version} was not applied: the agreement was not found. Press “Approve” again.',
  budgetPaused: 'The task is paused: its {share} share is used up. Spent {spent} of {allowance} (Claude Code’s estimate; on a subscription this is usage of the limit, not money). Stopped at the “{stage}” step. Changes in the task workspace are kept. After “Continue” the work starts again from the beginning of this step.',
  budgetStopped: 'The task is stopped: its {share} share is used up. Spent {spent} of {allowance} (Claude Code’s estimate; on a subscription this is usage of the limit, not money). {where}{next}',
  budgetResumed: 'The task got another share — work continues from the beginning of the step.',
  interruptedNotResumed: 'Work was interrupted by a stand update again. It has already resumed on its own three times in a row — it will not resume on its own again. Press “Retry”.',
  interruptedIntentUnreadable:
    'Work was interrupted by a stand update and will not resume on its own: this version of the stand could not tell which step to resume from. Press “Retry”.',
  /** Intake pause while the stand is being updated (plan `user-path`, С6). */
  parkedByDeploy: 'The task is waiting for the stand update to finish — it will start on its own once the update is done.',
  deployResumed: 'The stand has been updated, continuing.',
  parkMarkerUnreadable:
    'The task was not continued: this version of the stand cannot read its waiting marker — press “Retry”.',
  closedTaskLeftover: 'The task is closed — no decision is needed here.',
  /**
   * A REFUSED PUBLICATION NAMES ITS REASON (slice 1 of `project-github-token`).
   *
   * The reason is recognised on the server and arrives as a name from a
   * closed list; `{repo}` is the repository address from our own data, never
   * from git's output. No phrase here carries git's text, and that is not a
   * matter of style: git's messages about access rights can contain the
   * access key itself.
   */
  publishFailedPermission:
    'The work could not be published: this stand has no write access to repository {repo}.',
  publishFailedAuth:
    'The work could not be published to {repo}: GitHub rejected the access key.',
  publishFailedRepoNotFound:
    'The work could not be published: repository {repo} is not visible — it does not exist, ' +
    'or the access key cannot reach it.',
  publishFailedBranchProtected:
    'The work could not be published to {repo}: the branch is protected by repository rules.',
  publishFailedPrPermission:
    'The branch was published, but opening a pull request in {repo} failed: the access key ' +
    'does not grant that right.',
  /**
   * THE BRANCH WENT OUT OVER AN SSH KEY AND THERE IS NOTHING TO OPEN A PR
   * WITH. A phrase of its own rather than "no right": rights are not the
   * issue — an SSH key can only push code, it cannot open a pull request at
   * all. So the advice differs too: open the PR by hand from the link, or
   * add a GitHub token. `{url}` is the PR-creation page, `{repo}` the repository.
   */
  publishFailedPrNeedsToken: 'The branch was published to {repo} with an SSH key, but there is nothing to open a pull request with: SSH can only push code. Add a project GitHub key allowed to create pull requests in «Access» — the system will open the PR itself. Fallback: the create-PR form with the description filled in, one button below.',
  /** The stand's shared key exists but GitHub rejected it (expired/revoked). */
  publishFailedStageTokenRejected: 'The branch was published to {repo} with an SSH key, but the pull request could not be opened: GitHub did not accept the stand\'s shared key. This is on our side — we have the signal; you have nothing to fix. Once the stand key is renewed, publishing retries by itself; to not wait — «Retry publishing» or a project GitHub key in «Access».',
  /** We went with the GitHub App key and GitHub refused it: the installation
   * was removed/suspended, the repository dropped, or permissions are short. */
  publishFailedAppTokenRejected:
    'The work could not be published to {repo}: GitHub refused the stand\'s app — its ' +
    'installation was removed or suspended, this repository was taken out of it, or the app ' +
    'lacks permissions. Reinstall the GitHub app on this repository (the repository owner or an ' +
    'organization administrator can do it); fallback — open the PR with the create-PR form, it is ' +
    'filled in, one button below.',
  /** The work touches .github/workflows, and the app has no Workflows permission. */
  publishFailedAppWorkflowsMissing:
    'The work could not be published to {repo}: it touches files in .github/workflows, and the ' +
    'stand\'s app has no Workflows permission. Give the app Workflows: read & write on GitHub ' +
    '(app settings, done by the organisation owner) and retry.',
  /** Your own key took precedence over the app and was rejected. */
  publishFailedAppShadowedByKey:
    'The work could not be published to {repo}: GitHub rejected your key, and it takes ' +
    'precedence over the app. The repository is already covered by the GitHub app — remove the ' +
    'project key, and the stand will work through the app.',
  publishFailedLoginRevoked:
    'The work could not be published to {repo}: your GitHub sign-in was revoked or has expired — ' +
    'sign in again on the settings page.',
  /** The project is linked to the GitHub app, but the installation is suspended. */
  publishFailedAppSuspended:
    'The work could not be published to {repo}: the GitHub app installation for this ' +
    'repository is suspended. The repository owner or an organization administrator can ' +
    'unsuspend it in the GitHub settings; fallback — open the PR with the create-PR form, which ' +
    'is filled in, one button below.',
  /** The project is linked to the GitHub app, but GitHub did not issue a key. */
  publishFailedAppTokenUnavailable:
    'The work could not be published to {repo}: GitHub did not issue the stand an app key. ' +
    'This is usually a passing failure — publishing will retry by itself.',
  publishFailedNetwork: 'The work could not be published to {repo}: GitHub did not answer.',
  publishFailedHostKey: 'The work could not be published to {repo} over SSH: the stand could not confirm that GitHub is on the other end (the host key did not match). This is on our side — we have the signal; your key is not at fault. «Retry publishing» tries again.',
  /**
   * The key exists, but the stand cannot read it: the stored value is
   * encrypted and the stand's encryption key changed or went missing. A
   * phrase of its own rather than "other", because this refusal arrives in
   * every project at once and would otherwise read as "GitHub is down".
   */
  publishFailedKeyUnreadable: 'The work could not be published to {repo}: the stand could not read the stored GitHub access key. This is on our side — we have the signal; your key is not at fault. «Retry publishing» tries again.',
  /**
   * THE SYSTEM MERGES BY ITSELF (slice 2 of `auto-merge.md`). Same rules as
   * publishing: the reason arrives as a NAME from a closed list, `{base}` is
   * the branch the work is merged into and `{repo}` the repository — both
   * from our own data. No GitHub output appears in any of these phrases.
   */
  /** Gate 4 "matches": the round and the task are closed (B-1). */
  roundClosed: 'Round {version} is complete — contract v{version} is accepted and the task is closed. Start the next improvement as a new task in the project task list.',
  /** A chat message in a closed task (B-1): no role receives it. */
  /** Отложенное сообщение устаревшей страницы задачи: роли не передано. */
  staleRunChat: "This page is out of date — the task's work continues on another page, and the message was not passed to anyone. Open the task's current page and write there.",
  taskClosedChat: 'The task is closed — there will be no new steps in it, and the message was not passed to anyone. Start new work as a separate task in the project task list.',
  /** Merge on a decision is deferred until the stand update ends (S6). */
  mergeDeferredByDeploy: 'The stand is updating — the work will be merged on its own as soon as the update finishes.',
  /** Task accepted; auto-merge is off or the project mode is manual. */
  mergeManual: 'The task is accepted. The project is set to «When to merge — you, on GitHub», so the system does not merge pull request #{number}. {url}',
  /** Button on a merge refusal: link to the pull request to merge it yourself. */
  mergeManualOpen: 'Merge the pull request on GitHub',
  mergeDone: 'The work was merged into {base} ({method}); the task branch was deleted: {url}',
  mergeDoneBranchKept:
    'The work was merged into {base} ({method}): {url}. The task branch could not be ' +
    'deleted — not enough rights; delete it yourself if you need to.',
  mergeWaiting:
    'The work is accepted. It will be merged into {base} as soon as GitHub finishes its checks.',
  mergeConflict:
    'The work cannot be merged into {base} yet: the task branch has diverged from the shared ' +
    'branch. Sorting the divergence out.',
  mergeAttemptsExhausted:
    'The work could not be merged into {base} three times in a row — no more retries. ' +
    'Press "Merge now" once the cause is fixed.',
  mergeFailedCiRed:
    'The work cannot be merged into {base}: checks on GitHub are red. Fixing them and ' +
    'returning to the merge.',
  mergeFailedBranchProtected: 'The work could not be merged into {base}: the branch is protected by the repository settings. Only someone with rights to that branch on GitHub (the repository owner) can merge it.',
  mergeFailedReviewRequired: 'The work could not be merged into {base}: the repository requires an approved review. Only someone with that right on GitHub (the repository owner) can approve and merge it.',
  mergeFailedNotPermitted:
    'The work could not be merged into {base}: the access key for {repo} has no right to ' +
    'merge pull requests.',
  mergeFailedMethodNotAllowed:
    'The work could not be merged into {base}: the merge method chosen in the passport is ' +
    'forbidden in this repository. Pick an allowed one.',
  mergeFailedStageAuth:
    'The work cannot be merged into {repo} with the stand\'s shared key — by design: merging ' +
    'happens on behalf of the project owner, not the stand. Add a project or personal access key ' +
    'and it will merge by itself.',
  mergeFailedNoAuth:
    'The work cannot be merged into {repo}: neither the project nor its owner has a GitHub ' +
    'access key. Add one and it will merge by itself.',
  mergeFailedAuthRejected: 'The work could not be merged into {repo}: GitHub rejected the access key the system uses (expired or revoked). This is a service failure, not your code — we have the signal. «Retry» tries again.',
  mergeFailedKeyUnreadable: 'The work cannot be merged into {repo} yet: the stand could not read the stored access key. This is on our side — we have the signal; your key is not at fault. «Merge now» tries again; you can also add a project GitHub key in «Access».',
  mergeFailedBranchMismatch: 'The work was not merged into {base}: on GitHub the pull request tracks a different branch than our record. This is on our side — we have the signal; merging blind is not an option. «Merge now» re-checks the branch.',
  mergeFailedNetwork:
    'The work could not be merged into {base} yet: GitHub did not answer. Retrying by itself.',
  mergeFailedUnknown: 'The work could not be merged into {base}; the cause is not determined — we have the signal. Retrying by itself; to not wait — «Merge now».',
  /** Merge queue (slice 3 of `auto-merge.md`): once one task is merged, the
   * others pull a fresh base — one line about the branch, one about the
   * task's work place. */
  queueBasePulled: 'The branch base was pulled after task {task} was merged — no conflicts.',
  queueBasePulledNoTask: 'The branch base was pulled from the fresh main branch — no conflicts.',
  queueConflict: 'After task {task} was merged the branches diverged in {files}; automatic resolution is switched off on this stand. This is on our side — we have the signal. You can ask the Developer to reconcile the branches with a «does not match» remark at Gate 4.',
  queueConflictNoTask: 'The PR branch diverged from the main branch in {files}; automatic resolution is switched off on this stand. This is on our side — we have the signal. You can ask the Developer to reconcile the branches with a «does not match» remark at Gate 4.',
  conflictTaking:
    'The task branch diverged from the shared branch in {files} — sorting it out.',
  conflictResolvedFile: 'Divergence in {path}: {explanation}',
  conflictResolved:
    'Divergence sorted out in {files}. The result is written into the task branch; it ' +
    'reaches the shared branch only with your yes at acceptance.',
  conflictTipMoved:
    'The task branch changed while I was sorting the divergence out, so I applied ' +
    'nothing. I will look again on the next pass.',
  conflictRetry: 'Noted — I will sort the divergence out again on the next pass.',
  conflictGaveUp:
    'I could not sort out the divergence with {base}. Disputed files: {files}. Task branch: {branch}. ' +
    'Ask the Developer to resolve the conflict — the button below.',
  publishNotDone:
    "This round's work was never published: the pull request is not open, so there is no Gate 2. " +
    'Press «Retry publishing» in the «Next step» panel — the current work of the task branch will be published.',
  publishRetryQueued: 'I will retry publishing within a minute — the Gate 2 card will appear once the pull request opens.',
  placeSyncDeferred:
    'The work place has uncommitted changes — I will pull the base after the current step.',
  placeSynced:
    "The work place was updated to the fresh base — changes from neighbouring tasks: {files}.",
  publishFailedUnknown:
    'The work could not be published to {repo}. The reason is in the stand log.',
  /** Four reasons to defer: "could not ask" is not "refused". */
  publishDeferredFetch:
    'Could not refresh the repository state from GitHub — publication deferred, I will retry in a minute or two.',
  publishDeferredBranchTip:
    'Could not read the branch state on GitHub — publication deferred, I will retry in a minute or two.',
  publishDeferredMergePrev:
    'Could not merge the changes with the previously published branch — publication deferred, I will retry in a minute or two.',
  publishDeferredMergeMain:
    'Could not merge the changes with the main branch — publication deferred, I will retry in a minute or two.',
  /** The same four, once the attempt limit is spent. */
  publishGaveUpFetch: 'Publication is not working out: could not refresh the repository state from GitHub. The cause is not determined — we have the signal. «Retry publishing» tries again.',
  publishGaveUpBranchTip: 'Publication is not working out: could not read the branch state on GitHub. The cause is not determined — we have the signal. «Retry publishing» tries again.',
  publishGaveUpMergePrev: 'Publication is not working out: could not combine the changes with the previously published branch. The cause is not determined — we have the signal. «Retry publishing» tries again.',
  publishGaveUpMergeMain: 'Publication is not working out: could not combine the changes with the main branch. The cause is not determined — we have the signal. «Retry publishing» tries again.',
  /** The limit is spent on the REFUSAL road: the reason is on the line above. */
  publishAttemptsExhausted: 'I will not retry the publication by myself any more: the attempts are spent. «Retry publishing» in the card above tries again.',
  /** The publication step never started — GitHub was never reached. */
  publishTaskUnreadable: 'No PR was created: the task could not be read.',
  publishContractUnreadable: 'No PR was created: the task agreement could not be read.',
  publishCommitTransferFailed:
    'No PR was created: the role\'s work did not reach the stand repository. The reason is in the stand log.',
  /**
   * The hint standing where the gate-2 card would be.
   *
   * An access refusal has four hints, told apart not by GitHub's answer but
   * by WHICH KEY we went with (`{keyKind}`): "add a key" is right only for
   * the shared stand key, and is harmful advice for someone whose personal
   * key is already added and did not fit — there the right action is the
   * opposite one.
   */
  gate2UnreachableAccessStage:
    'Gate 2 is out of reach: no pull request was opened. The attempt went with the shared ' +
    'stand key, which has no write access to {repo} — add an access key for the repository ' +
    'in the project settings.',
  gate2UnreachableAccessOwner:
    'Gate 2 is out of reach: no pull request was opened. The attempt went with your personal ' +
    'GitHub key, and it has no write access to {repo}. Either grant that key access to this ' +
    'repository, or add a separate access key for this project.',
  gate2UnreachableAccessProject:
    'Gate 2 is out of reach: no pull request was opened. The attempt went with this project\'s ' +
    'own access key, and it has no write access to {repo} — the key may have expired, lost its ' +
    'rights, or been issued for a different repository. Replace the project key in the settings.',
  gate2UnreachableAccessNone:
    'Gate 2 is out of reach: no pull request was opened. There is no GitHub access key at all — ' +
    'neither the project\'s, nor yours, nor the stand\'s — so we went to {repo} with no key. ' +
    'Add an access key in the project settings.',
  /** Nothing to read the key with — the stand administrator fixes this, not the person. */
  gate2UnreachableKeyUnreadable: 'Gate 2 is out of reach: no pull request was opened. The stand could not read the stored access key for {repo}. This is on our side — we have the signal; your key is not at fault. «Retry publishing» tries again.',
  /** The key exists and works, but it is an SSH key: it can push code, not open a PR. */
  gate2UnreachableHostKey: 'Gate 2 is out of reach: no pull request was opened. Over SSH the stand could not confirm that GitHub is on the other end (the host key did not match the pinned one). This is on our side — we have the signal; your key is not at fault. «Retry publishing» tries again.',
  gate2UnreachablePrNeedsToken: 'Gate 2 is out of reach: the branch was published to {repo} with an SSH key, but there is nothing to open a pull request with — SSH can only push code. Add a project GitHub key allowed to create pull requests in «Access»: the system will open the PR itself and watch the checks.',
  gate2UnreachableAppWorkflowsMissing:
    'Gate 2 is out of reach: the pull request was not opened. The work touches files in ' +
    '.github/workflows, and the stand\'s app has no Workflows permission. Give the app ' +
    'Workflows: read & write on GitHub and retry.',
  gate2UnreachableAppShadowedByKey:
    'Gate 2 is out of reach: the pull request was not opened. GitHub rejected your key, and it ' +
    'takes precedence over the app: the repository {repo} is already covered by the GitHub app. ' +
    'Remove the project key in the settings, and the stand will work through the app.',
  gate2UnreachableLoginRevoked:
    'Gate 2 is out of reach: the pull request was not opened. The attempt used the key from your ' +
    'GitHub sign-in, and GitHub no longer accepts it — the sign-in was revoked or has expired. ' +
    'Sign in with GitHub again on the settings page: publishing will retry by itself.',
  gate2UnreachableAppSuspended: 'Gate 2 is out of reach: the pull request was not opened. The GitHub app installation for {repo} is suspended — the repository owner or an organization administrator can unsuspend it in the GitHub settings, then «Check again». Fallback: open the PR from the link above.',
  gate2UnreachableAppTokenUnavailable:
    'Gate 2 is out of reach: the pull request was not opened — GitHub did not issue the stand ' +
    'an app key for {repo}. This is usually a passing failure: restart the task in a minute or two.',
  gate2UnreachableAppTokenRejected:
    'Gate 2 is out of reach: the pull request was not opened. The attempt went through the ' +
    'GitHub app, and GitHub did not let it into {repo} — the installation was removed or ' +
    'suspended, the repository was taken out of it, or the app lacks permissions. Reinstall ' +
    'the GitHub app on this repository (the repository owner or an organization administrator ' +
    'can do it), or add a project access key in the settings.',
  gate2UnreachableStageTokenRejected: 'Gate 2 is out of reach: the branch was published to {repo} with an SSH key, but the pull request could not be opened — GitHub did not accept the stand\'s shared key. This is on our side — we have the signal; you have nothing to fix. Once the key is renewed, publishing retries by itself; to not wait — «Retry publishing» or a project GitHub key in «Access».',
  /** The monitor found a PR a person opened by hand for the task branch. */
  /** Button on a publish refusal: GitHub link with the PR form filled in. */
  openPrPrefilled: 'Open the PR with the description filled in',
  prAdoptedManual:
    'Pull request #{number}, opened by hand, is now attached to the task: watching its checks. ' +
    'The Gate 2 decision is on the card below. {url}',
  gate2UnreachableNetwork:
    'Gate 2 is out of reach: no pull request was opened — GitHub did not answer. Start the task again.',
  gate2UnreachableOther:
    'Gate 2 is out of reach: no pull request was opened. The reason is named on the line above.',
  stageStarted: 'Stage {stage} started',
  stageFinished: 'Stage {stage} finished · {cost}',
  stageFinishedNoChanges: 'Stage {stage} finished · {cost} · no changes',
  /** Notes below were given names on 2026-09-07 so an English task no longer
   * shows Russian service lines (and vice versa). Param names mirror the
   * server: `stage-runner.ts`, `publish-flow.ts`, `developer.ts`, `app.ts`,
   * `core.ts`. */
  workPlacePreparing: "Preparing the task's workplace — a separate working copy of the project",
  /** The task's workplace was created anew and its round branch was put on the
   * task's published work (`task-workplace.ts`, plan `all32-slots`, slice С1). */
  workPlaceRestored: "The workplace was created anew — the task's work was restored from the published version {sha}",
  /** The task went into waiting, but its workplace was kept: it holds
   * unpublished changes (`release-on-wait.ts`, plan `all32-slots`, slice С2). */
  workPlaceKeptUnpublished: 'The task\'s workplace was kept while the task waits: it holds unpublished changes. It keeps occupying a slot until the work is published',
  /** Same for a read-only workplace (kept for the preview or opened by a reading
   * role): it does not count as a slot. */
  workPlaceKeptUnpublishedRead: 'The task\'s workplace was kept while the task waits: it holds unpublished changes. It does not occupy a development slot; the copy is stored until the work is published',
  /** Old feed rows: before ALL-44 copies were not checked (`release-on-wait.ts`). */
  workPlaceKeptCopies: 'The task\'s workplace was kept while the task waits: the task has copies of other repositories, and changes in them cannot be checked automatically. It keeps occupying a slot until the work is merged',
  /** The workplace stayed because of copies of other repositories (ALL-44). */
  workPlaceKeptCopyWork: 'The task\'s workplace was kept while the task waits: copies of other repositories hold unpublished changes, files outside git or could not be checked ({names}). It keeps occupying a slot until the work is published',
  workPlaceKeptCopyWorkRead: 'The task\'s workplace was kept while the task waits: copies of other repositories hold unpublished changes, files outside git or could not be checked ({names}). It does not take a development slot; the copies are kept until the work is published',
  /** The workplace stayed because of files outside git that a restore will not return. */
  workPlaceKeptIgnored: 'The task\'s workplace was kept while the task waits: it holds files outside git that will not come back with a restore ({names}). It takes a slot; if the files are not needed, delete it by force on the project page',
  workPlaceKeptIgnoredRead: 'The task\'s workplace was kept while the task waits: it holds files outside git that will not come back with a restore ({names}). It does not take a development slot',
  repoCopyRestored: 'The copy of {repo} was created anew — the task\'s work was restored from the published version {sha}',
  workshopRecreated: 'Refreshing the project workshop — preparation starts over',
  previewSitesPending: 'The preview comes up with one address: the second address appears the next time the preview is brought up — the workshop is busy right now, the turn is not interrupted',
  workshopRecreateWaits: 'The project workshop needs a refresh, but another role is working in it — waiting for it to finish',
  keyLeakRepair: 'The changes contain a string that looks like an Anthropic key (files: {files}). Asking the {role} role to build the test sample from parts or remove the key — nothing is committed yet.',
  installDeps: 'Installing the workplace dependencies ({pm}) — the first time takes longer than usual',
  checksSkipped: 'Checks skipped (no known scripts in package.json)',
  checksPassed: 'Checks passed: {scripts}',
  checksFailed: 'Checks failed: {scripts}\n\n{details}',
  checksEnvKilled:
    'Check not completed because of the environment: {scripts} — stopped by a time or memory limit, or a program it needs is missing in the workspace. Not a code error; the reviewer verdict stands.',
  baseUpdated: "Base updated: the task's work has been reconciled with the current main branch.",
  prOpened: 'Pull request #{number} opened → {url}',
  prBranchUpdated: 'Branch updated — the change went into the already open pull request #{number} → {url}',
  pipelineUnapproved:
    'The reviewer accepted the work on none of the {attempts} attempts. The code is published on the branch (pull request #{number} → {url}), but I am not putting it up for your approval.',
  pipelineUnapprovedNoPr:
    'The reviewer accepted the work on none of the {attempts} attempts — I am not putting it up for your approval.',
  verifyClosedAll: 'Task closed after the check: all criteria are met. In Linear — «Done» and a report.',
  verifyClosedAsIs: 'Task closed as is by your decision: not everything is done. In Linear — «Done» and a report with the criteria not met.',
  verifyClosedHistory: 'Task closed by the merge history: the work is already in the main branch, there was no on-screen check. In Linear — «Done» and a report.',
  verifyOnlyStarted:
    'The contract is approved for a check: the Developer does not start. QA and AQA check what is already in the main branch; nothing missing is fixed — you decide on the final card.',
  verifyOnlyNotStarted:
    'The check without development did not start ({reason}). Once the cause is fixed, start the check with the button on the «Next step» panel.',
  verifyOnlyQaDone:
    'QA has checked the main branch, criteria not met: {failed}. There will be no fix (this is a check without development); next come the AQA autotests and the summary where you decide what to do.',
  manualQaPassed:
    'Manual QA checked the work: no problems against the agreement. Gate 3 was approved automatically; next come the AQA automated tests and the final check at Gate 4.',
  manualQaPassedOutside:
    'Manual QA checked the work: no problems against the agreement. Gate 3 was approved automatically; next come the AQA automated tests. Noted outside the agreement ({outside}): {list} — no fix was started for them, and Gate 4 lists them too.',
  manualQaCannotCheck:
    'Manual QA cannot check some test-plan cases ({cases}) where they are set to be checked: {list}. Adding data will not fix this. The question went to the Manager: they will agree with you where and by whom to check these cases (another check place, «I will check myself» or another agreement) and bring a new version to Gate 1.',
  manualQaContractGap:
    'Manual QA cannot check some test-plan cases ({cases}): the agreement does not say what data they need — {list}. The question went to the Manager: they will clarify the agreement and bring a new version to Gate 1.',
  manualQaAqaResumed:
    'The Manual QA check passed and Gate 3 was approved automatically, but the AQA automated tests never started (most likely the server restarted). Starting them again.',
  manualQaAqaNotStarted:
    'The AQA automated tests did not start after the Manual QA check ({reason}). Once the cause is fixed, start them with “Run AQA” on the “Next step” panel.',
  verifyOnlyQaClean:
    'QA has checked the main branch: no problems found in the on-screen criteria. Next come the AQA autotests and the summary.',
  verifyOnlyQaUnchecked:
    'QA could not check the product on screen — the on-screen criteria remain unchecked. Next come the AQA autotests and the summary: it shows what was checked and what was not.',
  verifyOnlyBase: 'Checking the current code of the main branch — version {sha}.',
  verifyOnlyBaseStale: 'Could not take the freshest version of the main branch ({reason}) — checking the version from the start of the task.',
  developerNoChanges:
    'The Developer found nothing to change: not a single code change, no pull request appeared. Assign it again with instructions on what exactly to do.',
  pipelineCiStillRed:
    'The round ended without new changes, and the GitHub checks on pull request #{number} are still red — the system will not come back to them on its own, your review is needed.',
  devAutoContinue: 'The task is big — continuing the work ({attempt} of {total})',
  devAutoContinueExhausted:
    'The task did not fit into {total} Developer runs of 30 minutes each. The work done is kept in the task work place — «Retry» continues from the same point.',
  pipelineStarted: 'Pipeline {kind} started (max {max} iterations)',
  pipelineResumed: 'Pipeline {kind} resumed after the pause: {done} of {max} rounds already done',
  pipelineCancelled: 'Pipeline cancelled by the user',
  pipelineBudgetExceeded: 'Run budget ${budget} exceeded (spent ${spent}) — stopping the loop',
  pipelineNoProgress:
    'No progress: the coder produced no change and the review issues are unchanged for 2 iterations — stopping the loop',
  pipelineRetry: 'Review: {issues} issue(s), retry {attempt}/{max}',
  pipelineUnresolved: 'Pipeline completed with unresolved review issues',
  gate1Approved: 'Gate 1 approved — the Developer continues in this run.',
  cliDecision: 'This human decision was made through Osina CLI, not in the browser: command “osina {command}”, key “{keyName}”.',
  cliClaimedCheck: 'Claimed by an agent through Osina CLI (command “osina {command}”, key “{keyName}”): a person did not confirm this check in the browser.',
  cliGateRemarks: 'Gate remarks were sent through Osina CLI (a key with the “decisions” right), not in the browser: this is a human decision to send the work back with remarks.',
  checkQuestionsAnswered: 'The answers to the checking questions are saved in the task\'s checking instruction.',
  checkQuestionsSkipped: 'Checking questions skipped — checking as is.',
  programDriftUnknown: 'The program check was not done: no list of changed files. Testing goes on as usual.',
  programDriftAdded: 'Program “{name}” added to the check: QA and AQA will make sure nothing is broken there. The contract did not change.',
  programDriftKept: 'Program “{name}” left as is: its check is not planned.',
  repoCopyFailed: 'The copy of {repo} for this task was not prepared ({reason}) — the roles work without it.',
  prSetPending:
    'The task has PRs in several repositories: {prs}. Gate 2 is one card with all the PRs: it passes once each of them is approved. Merging goes one PR at a time in the order of the project’s repository list; if any PR is not ready, none is merged. The task is accepted once all its PRs are merged. Closing the task without accepting always works — all its PRs are closed then.',
  /** PR SET MERGE (series M, slice M5, §3.10). */
  mergeSetNotStartedConflict: 'The PR set merge did not start: {pr} conflicts with the main branch. No PR is merged.',
  mergeSetNotStartedCiRed: 'The PR set merge did not start: the checks of {pr} are red on GitHub. No PR is merged.',
  mergeSetNotStartedWaiting: 'The PR set merge is waiting: GitHub is still computing the checks of {pr}. I will merge the whole set once it is done.',
  mergeSetNotStartedNotApproved: 'The PR set merge did not start: {pr} is not approved at Gate 2. No PR is merged.',
  mergeSetNotStartedPublish: 'The PR set merge did not start: {pr} is not opened yet. No PR is merged.',
  mergeSetNotStartedService: 'The PR set merge did not start: a service failure at {pr} (GitHub did not answer or rejected the system key). No PR is merged. This is on our side — «Retry» tries again.',
  mergeSetNotStartedAccess: 'The PR set merge did not start: the project access key does not allow merging {pr} — a key with write access is needed («Access»). No PR is merged.',
  mergeSetPartialAccess: 'Partially merged ({merged} of {total}): the project access key does not allow merging {pr} — a key with write access is needed («Access»), then «Finish».',
  mergeSetNotStartedBlocked: 'The PR set merge did not start: the repository settings do not let {pr} be merged. No PR is merged.',
  mergeSetPartialConflict: 'Partially merged ({merged} of {total}): {pr} conflicts with the main branch. «Resolve the conflict and merge» finishes the merge.',
  mergeSetPartialCiRed: 'Partially merged ({merged} of {total}): the checks of {pr} are red on GitHub. Retrying by itself; to not wait — «Finish».',
  mergeSetPartialWaiting: 'Partially merged ({merged} of {total}): GitHub is still computing {pr}. I will merge it myself; to not wait — «Finish».',
  mergeSetPartialService: 'Partially merged ({merged} of {total}): a service failure at {pr} (GitHub did not answer or rejected the system key). This is on our side — «Retry» tries again.',
  mergeSetPartialBlocked: 'Partially merged ({merged} of {total}): the repository settings do not let {pr} be merged. «Finish» tries again.',
  mergeSetPartialExhausted: 'Partially merged ({merged} of {total}): {pr} still is not merged after the retries — the task waits for you. Nothing is reverted; «Finish» tries again.',
  mergeSetPartialReminder: 'Reminder: the task has been partially merged ({merged} of {total}) for over a day — {pr} waits for you («Finish»).',
  mergeSetDone: 'All PRs of the task are merged: {prs}.',
  repoCopyStale: 'The main branch of {repo} was not updated ({reason}) — the copy starts from what is already on the server.',
  repoCopiesPrimaryOnly:
    'The role runs on the fallback provider and sees the primary repository only: {repos} are not available in this turn, no changes are made there.',
  repoChangesDiscarded: 'Changes in {repo} discarded: the repository copy in the task work place is back on the main branch. The primary repository is not affected.',
  repoChangesKept: 'Changes in {repo} kept in the task work place; they will not be published.',
  repoChangesRemovedWithPlace: 'The task work place was removed together with the copy of {repo}: the changes kept there are gone. The primary repository and the task PR are not affected.',
  staleGate1RoundNotResumed:
    'The stand restarted. The work could not be continued — decide on the card for the new agreement version.',
  staleGate1RoundResumes:
    'The stand restarted. The card for the new agreement version waits for the current round to end; the Developer’s current work continues.',
  stageRetry: 'Retrying the Developer step — work continues in this run on the approved contract.',
  gate2LaneApproved: 'Gate 2: PR {pr} approved. Gate 2 passes once all the task PRs are approved; still waiting: {waiting}.',
  gate2Approved: 'Gate 2: the code PR is approved.',
  gate3DecisionsApproved: 'Gate 3: all criteria accepted — AQA is starting. By QA video: {video}. Without a QA check: {unchecked}. Despite a QA finding: {overFinding}.',
  gate3DecisionsRecheck: 'Gate 3: decision per criterion. Accepted: {accepted}. Recheck: {recheck} — QA will check only these again.',
  gate3DecisionsFix: 'Gate 3: decision per criterion. Accepted: {accepted}. Rework: {fix}. Recheck: {recheck}. The Developer will fix it in one task, then QA will check the returned and marked criteria.',
  gate3DecisionUndone: 'The Gate 3 card decision was not carried out ({why}) — it was withdrawn, the card is waiting for your decision again.',
  gate3Superseded: 'The QA check was started again — this card no longer needs a decision: Gate 3 will ask again based on the new check.',
  qaRunStarted: 'QA run started → {url}',
  aqaRunStarted: 'AQA run started → {url}',
  prMergedQaStarted: 'The PR was merged on GitHub — Gate 2 approval is counted automatically, the QA check has started.',
  prMergedQaQueued:
    'The PR was merged on GitHub — Gate 2 approval is counted automatically. The QA check starts when the current run of the task finishes.',
  prMergedQaNotStarted:
    'The PR was merged on GitHub — Gate 2 approval is counted automatically, but the QA check did not start ({reason}) — it can be started by hand.',
  qaSkippedLaunchDeclined:
    'The QA hunt does not start: you declined to launch the project here, so there is no live ' +
    'product to check. Review the work in the PR yourself. If the project merges on acceptance, ' +
    'merge it with “Merge now” or on GitHub.',
  qaSkippedLaunchPending:
    'The QA hunt does not start: onboarding is not finished — the project is not running here. ' +
    'Launch it and confirm “The project works” (the “Passport” tab) or decline the launch — ' +
    'after the confirmation the hunt starts by itself.',
  aqaSkippedLaunchDeclined:
    'AQA autotests do not start: you declined to launch the project here. If the project ' +
    'merges on acceptance, merge it with “Merge now” or on GitHub.',
  aqaSkippedLaunchPending:
    'AQA autotests do not start: onboarding is not finished — the project is not running here. ' +
    'Launch it and confirm “The project works” (the “Passport” tab) or decline the launch.',
  prMergedQaSkippedLaunchDeclined:
    'The PR was merged on GitHub — Gate 2 approval is counted automatically. There will be no ' +
    'QA check: you declined to launch the project here.',
  prMergedQaSkippedLaunchPending:
    'The PR was merged on GitHub — Gate 2 approval is counted automatically. The QA check starts ' +
    'once you confirm the project works here (the “Launch” step on the “Passport” tab).',
  qaSkippedLaunchBroken:
    'The QA hunt does not start: the project launch is broken — task previews do not come up, ' +
    'so there is no live product to check. Repair the launch on the “Passport” tab and confirm ' +
    '“The project works again” — after that the hunt starts by itself.',
  aqaSkippedLaunchBroken:
    'AQA autotests do not start: the project launch is broken — task previews do not come up. ' +
    'Repair the launch on the “Passport” tab and confirm “The project works again” — after ' +
    'that the autotests start by themselves.',
  prMergedQaSkippedLaunchBroken:
    'The PR was merged on GitHub — Gate 2 approval is counted automatically. The QA check ' +
    'starts by itself once the project launch is repaired and you confirm “The project works ' +
    'again” (the “Passport” tab).',
  qaSkippedAcceptanceOff:
    'The QA hunt does not start: the project’s acceptance method is temporarily turned off on the ' +
    'stand. Check the work in the PR yourself; once the setting is back on, start the check manually — it will not start by itself.',
  aqaSkippedAcceptanceOff:
    'AQA autotests do not start: the project’s acceptance method is temporarily turned off on the ' +
    'stand. Check the work in the PR yourself; once the setting is back on, start the check manually — it will not start by itself.',
  qaSkippedStagingOff:
    'The QA hunt does not start: the project’s acceptance method is temporarily turned off on the stand. ' +
    'Check the work on your staging environment yourself; once the setting is back on, start the check manually — it will not start by itself.',
  aqaSkippedStagingOff:
    'AQA autotests do not start: the project’s acceptance method is temporarily turned off on the stand. ' +
    'Check the work on your staging environment yourself; once the setting is back on, start the check manually — it will not start by itself.',
  qaSkippedStagingPending:
    'The QA hunt does not start: checking on your staging environment arrives with the next system ' +
    'update. Check the work on your staging environment yourself; after the update start the check manually — it will not start by itself.',
  aqaSkippedStagingPending:
    'AQA autotests do not start: checking on your staging environment arrives with the next system ' +
    'update. Check the work on your staging environment yourself; after the update start the check manually — it will not start by itself.',
  prMergedQaSkippedAcceptanceOff:
    'The PR was merged on GitHub — Gate 2 approval is counted automatically. There will be no QA ' +
    'check: the project’s acceptance method is temporarily turned off on the stand.',
  qaSkippedNoScreenCriteria:
    'There will be no QA hunt: the agreement has no “on screen” criteria — the work is checked by AQA ' +
    'autotests (if there are such criteria) and by you at Gate 4.',
  aqaSkippedNoCriteria:
    'The AQA autotests were not run: the agreement has no “autotest” criteria — check the result yourself.',
  aqaSkippedDisabled:
    'The AQA autotests were not run: autotests are turned off in the project — check the result yourself.',
  aqaSkippedDisabledStand:
    'The AQA autotests were not run: autotests are turned off on this server — check the result yourself.',
  aqaSystemRunRed:
    'The platform ran the tests: red. AQA is reworking the tests (attempt {attempt} of {max}).',
  aqaSystemRunNoHandles:
    'The platform ran the tests: no test is labelled with a criterion [AC-n], so the run does not count. AQA is reworking the tests (attempt {attempt} of {max}).',
  aqaRunVerboseAdded: 'The platform added “{flag}” to the test command so the output shows which tests passed.',
  aqaRunTaskTestsOnly: 'The platform ran only this task’s tests ({count} file(s)), not the whole test suite of the project: {files}.',
  aqaRunWholeSuite:
    'The platform ran the project’s whole test suite, not only this task’s tests: that is how the project’s test command is set up. To run only the task’s tests, a project admin can put the placeholder “{files}” into the test command in Settings → Repositories, for example “pnpm test -- {files}”: the platform replaces it with the task’s test files.',
  aqaRunUnrecognized: 'The tests passed, but the project’s test command does not show which tests passed, so autotest coverage of the criteria is not confirmed and AQA’s tests do not go into the repository (no tests PR is opened). Check the criteria yourself. A project admin can change the test command in Settings → Repositories (add “{flag}” to it).',
  aqaRunUnrecognizedUnknown: 'The tests passed, but the project’s test command does not show which tests passed, so autotest coverage of the criteria is not confirmed and AQA’s tests do not go into the repository (no tests PR is opened). Check the criteria yourself. A project admin can change the test command in Settings → Repositories.',
  aqaSystemRunGreen: 'The platform ran the tests: green.',
  reviewVerdictAskedAgain: 'The Reviewer’s answer had no verdict block; the platform asked the Reviewer again.',
  reviewVerdictUnreadableRejected: 'The Reviewer answered again without a verdict block, so this review round counts as not approved.',
  aqaNotGreen: 'AQA did not get the tests green: the platform run is red after all attempts, so AQA’s tests do not go into the repository (no tests PR).',
  aqaRunPrepFailedCommand: 'The platform did not run the tests: the command that runs the tests is not set. No tests PR is opened.',
  aqaRunPrepFailedInstall: 'The platform did not run the tests: the dependencies did not install. No tests PR is opened.',
  aqaRunPrepFailedBrowser: 'The platform did not run the tests: the browser for the tests did not install. No tests PR is opened.',
  aqaRunBrowserSkipped:
    'The browser for the tests did not install, but the platform ran the tests anyway: the project’s test command does not show that they need a browser. If a test fails because of the browser, that is the cause, not the code.',
  aqaTestsPrAfterCode:
    'The tests PR will open after the code is merged: the tests rely on the task’s code, which the main branch does not have yet.',
  aqaTestsTransferFailed: 'The tests ran green, but moving them into the tests PR failed — the signal is on our side. Press “Retry the transfer”.',
  aqaTestsProductFilesDropped: 'AQA changed more than tests — these files will not go into the tests PR: {files}.',
  aqaTestsTransferAbandoned: 'The code PR was closed without merging — no tests PR will open for these tests.',
  aqaTestsLocalOnly: 'The tests ran green; the project has no GitHub repository, so no tests PR is opened.',
  aqaTestsPrMerged: 'Tests PR #{number} merged.',
  aqaTestsCiFailed:
    'The checks of tests PR #{number} failed after the code was merged. The Developer is not started: press “Run the autotests again” — AQA will fix the tests on the fresh main branch.',
  aqaTestsConflict:
    'The tests PR branch diverged from the main branch in {files} — it cannot be reconciled automatically. Press “Run the autotests again” — the old tests PR closes and the tests go in a new PR from the fresh main branch.',
  aqaTestsPrConflict:
    'Tests PR #{number} no longer merges with the main branch — it cannot be reconciled automatically. Press “Run the autotests again” — the old tests PR closes and the tests go in a new PR from the fresh main branch.',
  aqaTestsBasePulled: 'The tests PR base was refreshed from the main branch — its checks will rerun with the task’s code.',
  /** ALL-73 r21: the tests PR in a separate autotests repository — checks rerun with an empty commit. */
  aqaTestsRechecked: 'The task’s code is merged — the tests PR checks were started again, now with the task’s code.',
  aqaTestsRefreshFailed:
    'The task’s code is merged, but the tests PR could not be refreshed — its checks stayed as they were. Press “Run the autotests again” or close the tests PR.',
  /** Closing after a manual check (human review card). */
  humanReviewAccepted: 'The task was accepted by a person after a manual check — the task is closed.',
  humanReviewClosed: 'The task was closed without being accepted.',
  qaNoTestPlan:
    'QA rejects the task and returns it to the Manager: there is no test plan — the feature contract has no qa part. QA does not invent the check: it needs the feature test plan with cases and seeds for each case.',
  conflictObsolete: 'The PR is already merged, the resolution is no longer needed — the conflict analysis stopped.',
  integrationBranchCreated: 'Created branch {branch} from {from} — the work will be merged into it.',
  devPartMissing:
    'The Developer does not start: the feature contract has no dev part (development decisions). No code is written for the task until the dev part appears — the Manager writes it together with you.',
  aqaTestsRevertWarning:
    'The revert removes only the task’s code. The task’s autotests stay: they check the reverted code and may not pass after the revert — close the tests PR or run the autotests again after a new round.',
  aqaRunPrepFailedOutput: 'The platform did not run the tests: the test output was too large, so the run was cut off through no fault of the tests. No tests PR is opened.',
  aqaRunPrepFailedBudget: 'The platform did not run the tests: the time for autotests ran out. No tests PR is opened.',
  aqaRunBudgetExhausted: 'The time for autotests ran out ({minutes} min) — AQA will not take another turn.',
  aqaSystemRunForeignRed: 'AQA’s tests passed, but tests AQA did not write failed in the project — the task may have broken them. Check before merging the code; the list is on the Gate 4 card. The tests PR is opened.',
  aqaNoSystemRun: 'The platform did not run the tests: on this server the role worked without a workplace — no tests PR is opened.',
  aqaTestsRerunDone: 'The autotests rerun for the tests PR finished — the task’s acceptance did not change.',
  aqaTestsTransferConflict: 'The tests do not apply to the main branch even after the code was merged — press “Run the autotests again”: AQA will fix them on the fresh main branch.',
  aqaTestsSecretFound: 'Something like a real key or token was found in AQA’s tests ({files}) — they will not go to the tests PR. Press “Run the autotests again”: AQA will rewrite the tests to read secrets from the environment. If it is test data — “This is test data — transfer”.',
  aqaCoverageDecisionLeave: 'Coverage {ref}: left as is.',
  aqaCoverageDecisionWillDo: 'Coverage {ref}: I will do — {note}',
  aqaCoverageDecisionDone: 'Coverage {ref}: done.',
  aqaCoverageSummary: 'Autotest coverage: {covered} of {total} criteria.',
  aqaTestsSecretConfirmed: 'Confirmed by a person: the tests hold test data, not real secrets — the tests are transferred to the tests PR.',
  aqaNoTestCommand:
    'AQA does not know how to run the tests: the repository {repo} has no command that runs the tests. ' +
    'Enter it in the “Repositories” block on the “Settings” tab — once it is saved, the autotests start by themselves.',
  aqaNoTestCommandNoRepo:
    'AQA does not know where to write and how to run the tests: the project has no main repository. Bind a ' +
    'repository and set the command that runs the tests in the “Repositories” block — once it is saved, the autotests start by themselves.',
  aqaNoTestCommandTestsRepo:
    'AQA does not know how to run the tests: the autotests repository {testsRepo} is not used in this run (the line ' +
    'above says why), and AQA writes the tests to the main repository {repo}. Enter the command that runs the tests at ' +
    'the main repository in the “Repositories” block — once it is saved, the autotests start by themselves.',
  aqaTestCommandStartFailed:
    'AQA did not start after the test command was saved (reason: {reason}). The task is waiting for the command again: ' +
    'save it once more or start the autotests with the button.',
  // Earlier lines (before ALL-66 item 3) — without a reason.
  aqaTestsRepoFallback:
    'The autotests repository {repo} was not used in this run — the autotests were written to the main ' +
    'repository and run with its commands.',
  aqaTestsRepoPlacesOff:
    'The autotests repository {repo} is not used in this run: tasks on this stand have no copies of additional ' +
    'repositories — the autotests are written to the main repository and run with its commands.',
  aqaTestsRepoUnreachable:
    'The autotests repository {repo} is not used in this run: the last access check for it failed (the ' +
    '“Repositories” block, “Check access”) — the autotests are written to the main repository and run with its commands.',
  aqaTestsRepoCopyFailed:
    'The copy of the autotests repository {repo} could not be prepared for the task ({reason}) — in this turn AQA ' +
    'writes the tests to the main repository and the platform runs them with its commands.',
  aqaProductEditsDiscarded:
    'AQA changed product code ({files}) — these edits are not published and were removed from the task’s working ' +
    'place: AQA only writes tests in the autotests repository. What was removed is kept in the place as {ref}.',
  aqaTestsLaneLeft:
    'The autotests repository {repo} was changed or removed — its unpublished tests will not go anywhere; tests are now written {where}.',
  aqaTestsLaneLeftPublish:
    'This task’s autotests repository was changed or removed — this turn’s tests are not published to it; the next ' +
    'AQA turn writes tests where they now live.',
  aqaLaneUnfinishedParked:
    'The AQA turn was interrupted — unfinished tests are kept in the autotests repository copy as {ref}. A retry of ' +
    'this same run brings them back; a new run starts without them (the ref stays as an archive).',
  aqaProductEditsPartial:
    'AQA’s product code edits were only partly removed: {files} remain — remove them before the Developer’s next ' +
    'turn. Everything AQA changed is kept in the working place as {ref}.',
  aqaLaneUnfinishedRestored:
    'Unfinished tests of the previous (interrupted) AQA turn were returned to the {repo} copy — this turn continues them.',
  aqaProductEditsKept:
    'AQA may have changed product code ({files}), but these files had already been changed before its turn — ' +
    'nothing was removed; check the place before the Developer’s next turn.',
  aqaProductEditsHeadMoved:
    'A new commit appeared in the task’s working place during the AQA turn ({files}) — product code edits are left ' +
    'alone; check the place before the Developer’s next turn.',
  aqaProductEditsBusy:
    'Another turn of this task was working next to the AQA turn — product code edits are left alone; check the ' +
    'place before the Developer’s next turn.',
  aqaTestsLaneHeld:
    'AQA does not write tests: this task’s tests PR lives in the autotests repository {repo}, and it cannot be ' +
    'worked in right now ({reason}). Tests in the main repository cannot be published next to it. Fix the cause ' +
    '(“Check access” in the “Repositories” block, or task copies on the stand) and run the autotests again — or ' +
    'remove the “Autotests” program, then the tests go to the main repository.',
  aqaTestsLaneHeldPublish:
    'The tests were run and are green, but this task’s tests PR lives in the autotests repository — they are not ' +
    'published to the main repository. Restore work in the autotests repository (task copies on the stand, “Check ' +
    'access” in the “Repositories” block) and run the autotests again.',
  aqaSkippedNoLaunchTestsRepo:
    'AQA autotests did not run: tests in the autotests repository check the product only at the address of its ' +
    'local build, and the project launch is not set up (the “Launch” section on the “Passport” tab). Every ' +
    'criterion is “not covered: no local launch”, no tests PR is opened. Check the result yourself, or set up the ' +
    'launch and run the autotests again.',
  qaSeedsPlan:
    'QA: before checking. These cases of the feature test plan were selected for this task — only they will be checked:\n' +
    '{list}\n\n' +
    'QA will now see whether each case has enough data and create what is missing — ' +
    'through the product screens or a one-off request script. The outcome will be shown for each case. ' +
    'You will be asked only about the cases whose data could not be created.',
  qaNoTaskCases:
    'QA: the feature test plan has no cases of this task. Cases of other tasks of the feature are not taken — ' +
    'QA checks the task against its acceptance criteria.',
  qaSeedsWaiting:
    'Checking is waiting for data: the «QA: data for checking» card is in the task feed — ' +
    'confirm the data is there or tick what is missing.',
  qaSkippedScreenless:
    'There will be no QA hunt: the project’s acceptance method is “Nothing to look at” — the work ' +
    'is checked by AQA autotests, CI and you at Gate 4.',
  // “Set up where to check” (plan “Manual QA and AQA as two agents”, slice 6).
  qaSkippedCheckRefused:
    'There will be no manual check: checking is turned off in the project — the work is checked by AQA ' +
    'autotests (if they are on) and you at Gate 4.',
  checkSetupRequiredLaunch:
    'Set up where to check: “locally” cases are checked on a copy of the project here, but running the ' +
    'project is not set up. Checks will not start until you set up the launch or turn checking off in the ' +
    'project — then the task continues by itself.',
  checkSetupRequiredStand:
    'Set up where to check: “on the stand” cases are checked on your test environment, but the project has ' +
    'none. Checks will not start until you add the stand or turn checking off in the project — then the ' +
    'task continues by itself.',
  checkSetupRequiredBoth:
    'Set up where to check: “locally” cases need the project to run here and “on the stand” cases need your ' +
    'test environment; the project has neither. Checks will not start until you set them up or turn ' +
    'checking off in the project — then the task continues by itself.',
  checkSetupRequiredAny:
    'Set up where to check: there is nowhere for you to look at the “I check myself” cases — the project ' +
    'neither runs here nor has a test environment. Checks will not start until you set up one of them or ' +
    'turn checking off in the project — then the task continues by itself.',
  checkSetupResumeFailed:
    'The check did not start after the “Where to check” settings were saved: {reason}. The task is waiting ' +
    'again — save the settings once more or start the check by hand once the cause is fixed.',
  checkSetupMergeHeld: 'The code is approved but not merged: it will be merged once you set up where to check.',
  prMergedQaSkippedSetupRequired:
    'The PR was merged on GitHub — Gate 2 approval is counted automatically. The checks are waiting for the ' +
    '“Where to check” settings — see the card above.',
  aqaNotStartedScreenless:
    'There will be no QA hunt (nothing to look at), and the AQA autotests did not start ({reason}) — ' +
    'run them with “Run AQA”.',
  prMergedAqaStartedScreenless:
    'The PR was merged on GitHub — Gate 2 approval is counted automatically. There will be no QA ' +
    'hunt (nothing to look at) — the AQA autotests have started.',
  prMergedAqaNotStartedScreenless:
    'The PR was merged on GitHub — Gate 2 approval is counted automatically. There will be no QA ' +
    'hunt (nothing to look at), and the AQA autotests did not start — run them with “Run AQA”.',
  acceptanceLoopStopped:
    'The automatic launch check has stopped: the acceptance method changed — the launch here no longer needs checking.',
  acceptanceRepairTaskOptional:
    'The “Repair the launch” task is no longer required: the acceptance method changed. You can ' +
    'finish it or cancel it.',
  acceptanceNotesApplied: 'The check takes the project’s special instructions into account ({n}).',
  // Сервер эту заметку больше не пишет (теперь это карточка «Приёмка» в
  // ленте), но в разговорах, начатых раньше, она уже лежит и читается по ключу.
  acceptanceDraftRecorded:
    'Recorded as a draft of special instructions — they are not in effect until you confirm the ' +
    'rules on the Acceptance panel.',
  acceptanceRulesUnreadable:
    'The project check rules could not be read — the Manager chose how each criterion is checked.',
  launchRepairTaskCreated:
    'Filed the task “{title}” for the Developer — the project launch is being fixed in code → {url}',
  launchRepairTaskCreatedNoLink:
    'Filed the task “{title}” for the Developer — the project launch is being fixed in code.',
  aqaResumed:
    'The project launch works again — starting the AQA autotests skipped while it was broken. ' +
    'If they do not start, press “Run AQA”.',
  aqaResumeFailed:
    'The AQA autotests did not start after the launch repair ({reason}) — start them with ' +
    '“Run AQA”.',
  qaResumed: 'The project launch works again — starting the QA check skipped while it was broken.',
  qaResumeFailed:
    'The QA check did not start after the launch repair ({reason}) — start it with ' +
    '“Run the QA check”.',
  qaHuntResumed:
    'The QA hunt was interrupted by a server restart — finishing it from the saved ' +
    'findings ({count}); the product is not re-observed',
  qaHuntRestarted:
    'The QA hunt was interrupted by a server restart and its reply could not be read — ' +
    'running the check again from the start',
  qaStageFailed: 'The QA stage failed — the round is counted with no findings',
  qaStageUnparsed: 'The QA stage produced no parseable findings block — the round is counted with no findings',
  previewRunning: 'Preview for the check: {mode}, port {port}',
  previewAlreadyRunning: 'Preview for the check: already running, port {port}',
  previewStaleRestart: 'Preview for the check was not answering — starting it again',
  /** Container recreation is postponed: another task is working inside it. */
  previewRecreateWaitsForStage:
    'The preview has to be recreated, but a stage of the task "{task}" is running in the project container — waiting for it to finish',
  /** Same, but who occupies the container could not be read. A phrase of its
   * own: "unknown" is not a task name. */
  previewRecreateWaitsUnknown:
    'The preview has to be recreated, but who occupies the project container could not be read ({reason}) — waiting',
  previewNothingToServe: 'Preview for the check: nothing to serve (no dev script and no index.html)',
  previewFailed: 'Preview for the check did not come up: {reason}',
  externalStop: 'The issue is on {side}: {who} — {reason}.\n{next}',
  externalStopNeutral:
    'The staging check did not start: {reason}{seen}. This does not mean the deployment is broken — it may simply be late.\nThe task is not sent to the Developer. Once the version is on staging, press “Retry the check”, or “Accept without checking on staging”.',
  stagingWaiting: '{wait}',
  stagingTarget: 'Checking on staging {url}, version {sha}.{also}',
  stagingRestarted: 'The check was interrupted by a stand restart — starting it again (once per task round).',
  stagingGate3Decided: 'The QA check is no longer needed: Gate 3 for this agreement version is already accepted.',
  /** Task revert (plan `task-revert.md`, slice 2): feed cards. */
  revertRequest: 'Revert PR #{number} is open: it removes the task’s changes from {base}. Merging the revert happens after the checks and only by your decision.',
  revertBlocked: 'Cannot revert automatically: the revert conflicts with later changes in {files}. In the way: {blockers}. The task is untouched — no revert PR was opened. Your decision is needed: leave it as is, or create a task «remove this task\'s changes» — the Developer will do it taking the later changes into account.',
  revertBlockedOpen: 'Revert PR{number} no longer merges cleanly: meanwhile the branch got changes in the same files{files}. It cannot be reverted automatically — cancel the revert and revert the task again.',
  revertPublishFailed:
    'The revert PR did not open — the reason is in the line above. The system does not retry a revert publish by itself: press “Retry” or “Cancel revert”.',
  revertCancelled: 'Revert cancelled: the revert PR is closed, the task’s code stays in {base}. The task can be reverted again.',
  revertReleased: 'Waiting lifted: the task is being reverted.',
  revertMerged:
    'Revert{number} is merged: the task’s code is removed from {base}, the task is now “reverted”. It cannot be accepted until a new round starts. Next: “Return to the PM” — a new round from the branch that no longer has the task’s code, or “Close” — the task closes as not accepted.',
  /** Revert of a task merged into several repositories (series M, slice M6). */
  revertSetProgress: 'Revert in progress: {merged} of {total} merged. {pr} is left — the task is not “reverted” yet. “Finish the revert” merges the rest; “Cancel revert” closes the unmerged ones.',
  revertSetMerged: 'All revert PRs are merged ({total} of {total}): the task’s code is removed from every repository, the task is now “reverted”. It cannot be accepted until a new round starts. Next: “Return to the PM” or “Close”.',
  revertSetCancelled: 'Revert cancelled: the revert PRs are closed ({prs}). The task’s code that is not reverted yet stays in place. The task can be reverted again.',
  revertSetCancelledPartly: 'Revert partly cancelled: the task’s code is removed from {repos}, the unmerged revert PRs are closed ({prs}). The task is not “reverted”; «Revert task» reverts the rest.',
  revertSetNotStartedConflict: 'The revert did not start: {pr} conflicts with later changes — “Cancel revert” and revert again. No revert PR is merged.',
  revertSetNotStartedCiRed: 'The revert did not start: the checks of {pr} failed — look at them on GitHub or cancel the revert. No revert PR is merged.',
  revertSetNotStartedWaiting: 'The revert did not start: GitHub is still computing the checks of {pr}. No revert PR is merged.',
  revertSetNotStartedService: 'The revert did not start: service failure at {pr} (GitHub or the system’s access key). No revert PR is merged.',
  revertSetNotStartedBlocked: 'The revert did not start: the repository settings or the access key do not allow merging {pr}. No revert PR is merged.',
  revertSetNotStartedPublish: 'The revert did not start: {pr} is not opened yet — “Retry” on its card. No revert PR is merged.',
  revertSetPartialConflict: 'The revert stopped half-way ({merged} of {total} merged): {pr} conflicts with later changes — “Cancel revert” and revert again. The task is not “reverted” yet; “Finish the revert” merges the rest.',
  revertSetPartialCiRed: 'The revert stopped half-way ({merged} of {total} merged): the checks of {pr} failed — look at them on GitHub or cancel the revert. The task is not “reverted” yet; “Finish the revert” merges the rest.',
  revertSetPartialWaiting: 'The revert stopped half-way ({merged} of {total} merged): GitHub is still computing the checks of {pr}. The task is not “reverted” yet; “Finish the revert” merges the rest.',
  revertSetPartialService: 'The revert stopped half-way ({merged} of {total} merged): service failure at {pr} (GitHub or the system’s access key). The task is not “reverted” yet; this is a service failure — “Finish the revert” tries again.',
  revertSetPartialBlocked: 'The revert stopped half-way ({merged} of {total} merged): the repository settings or the access key do not allow merging {pr}. The task is not “reverted” yet; “Finish the revert” merges the rest.',
  revertSetPartialPublish: 'The revert stopped half-way ({merged} of {total} merged): {pr} is not opened yet — “Retry” on its card. The task is not “reverted” yet; “Finish the revert” merges the rest.',
  /** “Revert what is merged” (slice M6, §3.10). */
  revertMergedStarted: 'Reverting what is merged: the task’s unmerged PRs are no longer merged and will be closed without merging; a revert is opened for the merged ones. The system finishes this by itself.',
  revertMergedWaitMerge: 'Revert what is merged: {pr} is being merged or busy with other system work — I will wait for the outcome and continue by myself.',
  revertMergedWaitGithub: 'Revert what is merged: GitHub did not answer — I will retry by myself in a minute.',
  revertMergedLaneClosed: 'PR {pr} is closed: the merge is cancelled.',
  revertMergedTimedOut: 'Revert what is merged did not finish within an hour ({why}). The system no longer waits by itself — “Retry” in “Next step” tries again.',
  revertMergedRefused: 'Revert what is merged: the unmerged PRs are closed, but the revert of the merged part cannot be opened automatically ({code}). The task keeps its merged part; the merged PR can be reverted on GitHub with the Revert button.',
  revertCiFailed:
    'The checks of revert PR{number} failed: the revert is not merged and the Developer is not called. Look at the checks on GitHub: the revert can be merged there once they are green — or cancel the revert.',
  stagingTargetUnavailable:
    'Staging stopped answering in the middle of the check ({detail}) — most likely a new deployment is rolling out. This is not a defect of the task.',
  stagingAutoRetry: 'Staging has a new version — retrying the check by myself ({n} of {max}).',
  stagingNoDeploy: 'The changes do not affect the staging deploy — checking the current version.',
  stagingFixPublished: 'The fix is published as PR #{pr} — the staging check starts after Gate 2, the merge and the deploy.',
  stagingFixNotPublished: 'The fix was not published as a new PR — the staging check starts once the fix is approved on Gate 2, merged and deployed.',
  stagingVerdictAhead: 'Staging moved on after the observations (seen {observed}, now {now}); the task’s merge is in it — the observations are counted. Checked by system version {checker}.',
  stagingVerdictNotContained: 'Staging now runs a version without the task’s merge — the observations are not counted. Checked by system version {checker}.',
  stagingVerdictReverted: 'The task’s merge was reverted on staging — the observations are not counted. Checked by system version {checker}.',
  stagingVerdictUnreadable: 'Could not read the staging version from GitHub — the observations are not counted. Checked by system version {checker}.',
  gate4AcceptedUnverified: 'Gate 4: the task is accepted without checking on staging (stop: {code}) — the task is closed.',
  gate4AcceptedNoCheck: 'Gate 4: the task is accepted without checking on staging — the latest merged version was never checked. The task is closed.',
  fixAbandoned: 'The fix is given up: PR #{pr} is closed without merging. The task is back at its latest merged version.',
  fixPrClosedOutside: 'PR #{pr} was closed on GitHub without merging — the fix is given up, the task is back at its latest merged version.',
  /** Way E «I check it myself on my own site» (`.omc/plans/self-check-way.md` §6.4). */
  selfCheckWaiting:
    'Waiting for the task code to reach your site: your CI deploys it by itself. As soon as the deployment arrives, we will ask you to check. You can stop waiting at any time.',
  selfCheckReady: 'The task code is on your site {url}: version {sha}. Please check it yourself.{also}',
  selfCheckReadyUnconfirmed:
    'The task code is merged. We cannot see when your site {url} updates — make sure it runs version {merge} or newer, and check it yourself.',
  selfCheckReadyNoDeploy:
    'The task change is not deployed to your site {url} (files outside the deploy paths). Please check yourself that the task is done.',
  selfCheckNotWaiting:
    'Not waiting for the deployment — as you asked. We have not confirmed the version on the site {url}: make sure it runs version {merge} or newer.',
  selfCheckLongWait:
    'We have not seen your site deploy for a long time (already {days} d). The task code is merged; if the site is already updated, check it yourself without waiting, or close the task without accepting.',
  selfCheckSilent:
    'Cannot find out from GitHub whether it is deployed: GitHub has not answered for over 30 minutes. Check the GitHub key in “Access”. Still waiting; you can stop waiting at any time.',
  selfCheckGithubBack: 'GitHub answers again — still waiting for the deployment to your site.',
  selfCheckForeignFail: 'A deployment {sha} failed on your site — it does not contain this task’s change. Waiting for the next deployment.',
  selfCheckStopTokenScope:
    'Waiting will not help: the GitHub key may not read deployments. Grant the key the Deployments permission in “Access” and check the deployment again — or check the site yourself without waiting.',
  selfCheckStopNoKey:
    'Waiting will not help: the project has no GitHub key. Add a key in “Access” and check the deployment again — or check the site yourself without waiting.',
  selfCheckStopPlan:
    'Waiting will not help: the check settings for your site cannot be read. Run the check on the “Acceptance” step again — or check the site yourself without waiting.',
  selfCheckStopDeployFailed:
    'The deployment of this task’s change to your site failed (version {sha}). You can check the deployment again, send remarks to the Developer, check the site yourself, or close the task without accepting.',
  selfCheckStopReverted:
    'This task’s merge was reverted in the main branch. Next: send remarks to the Developer, return the task to the Manager, or close it without accepting.',
  externalTarget: 'Checking on your preview {url}, version {sha}.',
  externalWaiting:
    'Waiting for your deployment: the hosting has not deployed PR #{pr} yet (version {sha}). We wait up to 15 minutes; other tasks keep working meanwhile.',
  /** Frequent preview-lift auto-retry exhausted (review 15.10, A-1). */
  previewLiftAutoRetryStopped:
    'Automatic preview-lift retries stopped after {attempts} attempts — press "Retry". From now on the system tries by itself only once an hour.',
  qaToolFailed:
    'The check did not take place: the QA tool could not check the product.\nReason: {reason}.\nThis is not a finding and not a defect of the task — nothing was handed to the Developer. Once the cause is fixed, the check can be re-run; if it cannot be fixed, decide on the Gate 3 card when there is one.',
  previewLiftFailed:
    'The preview did not come up — the check never started.\nReason: {reason}.\nThere was nothing to check, so QA and AQA did not run. This says nothing about defects in the product.',
  previewPageWarning: 'The preview is up, but some requests to the project server got no answer: {failed}. The check goes on.',
  previewSitesCheck: 'Startup check of the sites: {summary}. The criteria of a site that did not come up go to the autotests and to you at Gate 4.',
  previewProgramFailed:
    '“{program}”{where} did not come up in the preview: {reason}. The command and directory of the program are edited in the Launch section of the passport — “Fix the launch”.',
  workPlaceBeforePreviewFailed:
    "The task's workplace could not be prepared before the preview ({reason}) — the preview is lifted as is",
  docPlaceFailed:
    "The task's workplace for the role could not be prepared ({reason}) — the role works from a fresh copy of the project's main branch (version {mainCopy})",
  /** Остатки отпущенного места убраны, место заводится заново (ALL-57). */
  workPlaceRemnantsCleared:
    "The previous workplace directory held only service files created after the system released the place while the task was waiting — clearing them and setting the workplace up again",
  /** One line per stage: where the role stands. `dir` is the container path, `head` a short sha. */
  stagePlace: 'Working directory of the role: {dir} · branch {branch} · commit {head} · files under git: {files}',
  /** The same for an observer role: it stands in an empty directory outside the
   * working copy, while the branch, commit and file count belong to the task
   * tree it observes. */
  stageObserverPlace:
    'Working directory of the role: {dir} (empty, outside the working copy) · observing the task tree: {tree} · branch {branch} · commit {head} · files under git: {files}',
  /** Files the role handed over via `.sdai/deliverables/`: listed in the feed. */
  stageDeliverables: 'The {role} role attached files: {files}',
  /** Some files did not make it: the task's attachment budget is used up. */
  stageDeliverablesSkipped: 'Files were not attached — the task attachment budget is used up: {files}',
  /** The refresh is off: the root copy holds commits that are nowhere on GitHub. */
  selfHealBlockedByWork:
    'The project copy has fallen behind GitHub, but it holds unsaved work ({detail}) — the refresh was skipped. ' +
    'You can refresh it by re-binding the repository in the project settings.',
  selfHealBlockedUnreadable:
    'The project copy has fallen behind GitHub, but it could not be checked for unsaved work ({detail}) — ' +
    'the refresh was skipped out of caution.',
  /** Gate 1 warning: an open PR of a sibling task touches the same files. */
  overlapWarning:
    'Overlap with task "{task}": it has an open PR that changes the same files — {files}. ' +
    'If both tasks run in parallel, publishing this one may conflict over these files; ' +
    'you can wait for the sibling to merge.'
}
