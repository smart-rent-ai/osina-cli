import { describe, expect, it } from "vitest"
import { EXTERNAL_SIDE_CODES, OUR_SIDE_STOP_CODES } from "./acceptance-preview.js"
import {
  CLI_ATTENTION_KINDS,
  cliAttentionFingerprint,
  cliDecisionExpect,
  cliAttentionOf,
  cliCardClass,
  cliChatTailOf,
  cliRevertOpenOf,
  cliShortReason,
  cliTriageButtonAction,
  type CliAttentionCard,
  type CliAttentionFacts,
  type CliChatEntry,
  type CliChatTail,
  type CliChatTailInput,
  type CliMessageKind,
} from "./cli-attention.js"
import { cliRowByName } from "./cli-key-rules.js"
import { RunStatus } from "./domain.js"
import { TRIAGE_BUTTONS, TRIAGE_STEP_KINDS, type TriageCardRef } from "./failure-triage.js"

/**
 * «Что задаче нужно от человека» (ALL-73, С3): каждый исход и исчерпывающий
 * разбор состояний. Ожидаемые значения записаны руками по справочнику §6, а не
 * выведены из самой функции.
 */

/** Подсказки решения без отпечатка (`--expect …`): его значение проверяет отдельный тест. */
const cmds = (a: { nextDecide: readonly { readonly command: string }[] }): string[] => a.nextDecide.map((n) => n.command)
const bare = (a: { nextDecide: readonly { readonly command: string }[] }): string[] => cmds(a).map((n) => n.replace(/ --expect \S+/, ""))

const TASK = "3f9a1c07-0000-4000-8000-000000000001"
const PROJECT = "2b7e40aa-0000-4000-8000-000000000002"
const RUN = "e41d0000-0000-4000-8000-000000000003"
const WEB = "https://app.osina.ai"

const facts = (over: Partial<CliAttentionFacts> = {}): CliAttentionFacts => ({
  taskId: TASK,
  projectId: PROJECT,
  mode: "session",
  closedAs: null,
  revertPending: false,
  stopCode: null,
  humanReview: false,
  run: { id: RUN, status: "running", createdAt: "2026-12-07T10:00:00Z", parked: null, waitsStaging: false, awaitsAcceptance: false, awaitsSetup: false, liveStage: "coder" },
  openCards: [],
  triage: { card: null, startable: false },
  gate2Open: null,
  manualMergePr: null,
  acceptedTail: null,
  gate3PerCriterion: false,
  coverageHold: null,
  ...over,
})

const idleRun = (over: Partial<NonNullable<CliAttentionFacts["run"]>> = {}): NonNullable<CliAttentionFacts["run"]> => ({
  id: RUN,
  status: "awaiting_approval",
  createdAt: "2026-12-07T10:00:00Z",
  parked: null,
  waitsStaging: false,
  awaitsAcceptance: false,
  awaitsSetup: false,
  liveStage: null,
  ...over,
})

const card = (messageKind: CliMessageKind, seq: number, payload: unknown = {}, refId: string | null = null): CliAttentionCard => ({
  seq,
  createdAt: `2026-12-07T10:${String(seq).padStart(2, "0")}:00Z`,
  runId: RUN,
  messageKind,
  payload,
  refId,
})

const triage = (over: Partial<TriageCardRef> = {}): TriageCardRef => ({
  triageId: "t9",
  code: "model_disconnect",
  owner: "environment",
  retry: "as_is",
  action: "none",
  stepKind: "coder",
  source: "classifier",
  repeated: false,
  resetsAt: null,
  buttons: ["retry_as_is", "return_to_pm"],
  status: "done",
  summary: "обрыв связи с моделью",
  ...over,
})

describe("исходы", () => {
  it("идёт работа: kind working, кто работает, ответить нечего", () => {
    const a = cliAttentionOf(facts(), "work", WEB)
    expect(a).toMatchObject({ kind: "working", workingStage: "coder", requiredLevel: null, who: null, runId: RUN })
    expect(a.webUrl).toBe(`${WEB}/tasks/${TASK}`)
  })

  it("вопрос Менеджера: варианты, уровень «работа» из таблицы (task.say), ключ «работа» может ответить", () => {
    const payload = {
      questions: ["Нужна ли проверка возраста?"],
      items: [{ question: "Нужна ли проверка возраста?", options: [{ label: "да", recommended: true }, { label: "нет", hint: "проще" }] }],
    }
    const a = cliAttentionOf(facts({ run: idleRun(), openCards: [card("question", 42, payload)] }), "work", WEB)
    expect(a).toMatchObject({ kind: "question", messageSeq: 42, requiredLevel: "work", keyLevel: "work", who: "agent" })
    expect(a.questions).toEqual([
      { index: 1, question: "Нужна ли проверка возраста?", multi: false, options: [{ label: "да", hint: null, recommended: true }, { label: "нет", hint: "проще", recommended: false }] },
    ])
    // С5: горячая команда ответа; все вопросы с рекомендацией — «принять рекомендации».
    expect(cmds(a)[0]).toBe(`osina task answer ${TASK} --recommended`)
    expect(a.who).toBe("agent")
    expect(a.nextDecide[0]).toMatchObject({ who: "agent", level: "work" })
    expect(a.runId).toBe(RUN)
  })

  it("вопрос без вариантов — ответ своими словами; с вариантами без рекомендации — выбор варианта и свой ответ", () => {
    const a = cliAttentionOf(facts({ run: idleRun(), openCards: [card("question", 7, { questions: ["Куда слать?"] })] }), "work", WEB)
    expect(cmds(a)[0]).toBe(`osina task answer ${TASK} "<answer in your own words>"`)
    const b = cliAttentionOf(facts({ run: idleRun(), openCards: [card("question", 7, { items: [{ question: "Куда?", options: [{ label: "почта" }] }, { question: "Когда?" }] })] }), "work", WEB)
    expect(cmds(b)[0]).toBe(`osina task answer ${TASK} --pick <question>=<option> --own <other question>="<your answer>"`)
  })

  it("рекомендации у одних вопросов и вопросы без вариантов — первой «--recommended» вместе с --own на вопросы без вариантов (оценка 4, п. 10)", () => {
    const items = [
      { question: "Куда?", options: [{ label: "почта", recommended: true }, { label: "смс" }] },
      { question: "Какой адрес?" },
      { question: "Как часто?", options: [{ label: "раз в день", recommended: true }] },
    ]
    const a = cliAttentionOf(facts({ run: idleRun(), openCards: [card("question", 7, { items })] }), "work", WEB)
    expect(cmds(a)[0]).toBe(`osina task answer ${TASK} --recommended --own 2="<your answer>"`)
  })

  it("старая карточка вопросов без items — вопросы из questions", () => {
    const a = cliAttentionOf(facts({ run: idleRun(), openCards: [card("question", 5, { questions: ["Куда слать?"] })] }), "read", WEB)
    expect(a.questions).toEqual([{ index: 1, question: "Куда слать?", options: [], multi: false }])
    expect(a.who).toBe("key-too-low")
  })

  it.each([
    [1, "contract.approve", { contractId: "c7" }, { contractId: "c7" }],
    [2, "pr.approve", { prId: "p57" }, { prId: "p57" }],
    [3, "check.approve", { contractId: "c7" }, { contractId: "c7" }],
    [4, "task.approve", {}, {}],
  ] as const)("Гейт %i: решение человека — уровень «решения»; ключ «работа» не может, «решения» может", (gateNo, action, payload, refs) => {
    expect(cliRowByName(action)?.grant.level).toBe("decisions")
    const f = facts({ run: idleRun({ status: "done" }), openCards: [card("gate-request", 43, { gateNo, ...payload })] })
    const work = cliAttentionOf(f, "work", WEB)
    expect(work).toMatchObject({ kind: "gate", gateNo, requiredLevel: "decisions", keyLevel: "work", who: "key-too-low", messageSeq: 43 })
    expect(work.refs).toMatchObject(refs)
    expect(cliAttentionOf(f, "decisions", WEB).who).toBe("human-decision")
  })

  it("вопросы о проверке — check-questions, уровень «решения»", () => {
    const a = cliAttentionOf(
      facts({ run: idleRun({ status: "done" }), openCards: [card("check-questions", 50, { contractId: "c7", version: 2, items: [{ question: "Есть тестовый аккаунт?" }] })] }),
      "decisions",
      WEB,
    )
    expect(a).toMatchObject({ kind: "check-questions", requiredLevel: "decisions", who: "human-decision", refs: { contractId: "c7" } })
    expect(a.questions?.[0]?.question).toBe("Есть тестовый аккаунт?")
  })

  it("команда на сервере ждёт решения даже при идущей стадии Менеджера (роль стоит в ожидании)", () => {
    const a = cliAttentionOf(
      facts({ run: idleRun({ status: "running", liveStage: "pm" }), openCards: [card("ssh-command-request", 7, { requestId: "r1", serverLabel: "prod" }, "r1")] }),
      "work",
      WEB,
    )
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions", who: "key-too-low", refs: { requestId: "r1" } })
  })

  it("спор веток в режиме «спрашивать» — decision task.conflict.approve", () => {
    const a = cliAttentionOf(facts({ run: idleRun(), openCards: [card("conflict-request", 9, { resolutionId: "cr1" })] }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions", who: "human-decision", refs: { resolutionId: "cr1" } })
  })

  it("спор первой публикации без карточки (живой проход 16.12) — decision task.conflict.to-developer, а не «неизвестное ожидание»", () => {
    const pc = { resolutionId: "cr9", files: "aqa-title.test.js" }
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "done" }), publishConflict: pc }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions", who: "human-decision", refs: { resolutionId: "cr9" } })
    expect(a.summary).toContain("aqa-title.test.js")
    expect(bare(a)).toEqual([`osina task conflict to-developer ${TASK} "<instruction>"`])
    // Идёт стадия — сначала дождаться её.
    const live = cliAttentionOf(facts({ mode: "task", publishConflict: pc }), "decisions", WEB)
    expect(live.kind).toBe("working")
  })

  it("гейт при идущей работе (стадия жива) — working, карточка в alsoWaiting", () => {
    const a = cliAttentionOf(facts({ openCards: [card("gate-request", 43, { gateNo: 2, prId: "p" })] }), "decisions", WEB)
    expect(a.kind).toBe("working")
    expect(a.alsoWaiting).toEqual([{ kind: "gate", gateNo: 2, messageSeq: 43, runId: RUN }])
  })

  it("ждут несколько — главное самое раннее по ленте, остальные в alsoWaiting; aside не перебивает", () => {
    const a = cliAttentionOf(
      facts({
        run: idleRun({ status: "done" }),
        openCards: [card("program-drift", 3, {}), card("ssh-command-request", 20, {}, "r2"), card("gate-request", 11, { gateNo: 2, prId: "p" })],
      }),
      "decisions",
      WEB,
    )
    expect(a).toMatchObject({ kind: "gate", gateNo: 2, messageSeq: 11 })
    expect(a.alsoWaiting).toEqual([
      { kind: "decision", gateNo: null, messageSeq: 3, runId: RUN },
      { kind: "decision", gateNo: null, messageSeq: 20, runId: RUN },
    ])
  })

  it("сбой с карточкой: уровень — по главной кнопке (повтор — «работа»), triageId в refs", () => {
    const a = cliAttentionOf(facts({ run: idleRun({ status: "failed" }), triage: { card: triage(), startable: false } }), "work", WEB)
    expect(a).toMatchObject({ kind: "failure", requiredLevel: "work", who: "agent", refs: { triageId: "t9" } })
    expect(a.nextRead[0]).toBe(`osina failure view ${TASK}`)
    expect(cmds(a)[0]).toBe(`osina failure retry ${TASK}`)
  })

  it("сбой с несколькими кнопками: «кто решает» — у каждой команды (повтор — агент, снять потолок вызовов — решение человека)", () => {
    const f = facts({ run: idleRun({ status: "failed" }), triage: { card: triage({ buttons: ["retry_as_is", "lift_call_budget"] }), startable: false } })
    const full = cliAttentionOf(f, "decisions", WEB)
    expect(full.who).toBe("agent")
    expect(full.nextDecide.map((d) => [bare({ nextDecide: [d] })[0], d.who, d.level])).toEqual([
      [`osina failure retry ${TASK}`, "agent", "work"],
      [`osina failure lift-call-budget ${TASK}`, "human-decision", "decisions"],
    ])
    // Ключу «работа» команда, на которую не хватает уровня, не отдаётся вовсе — только причина (оценка 4, п. 1).
    const work = cliAttentionOf(f, "work", WEB)
    expect(work.nextDecide.map((d) => d.who)).toEqual(["agent"])
    expect(work.nextDecideWithheld).toEqual({ reason: "key-too-low", requiredLevel: "decisions", humanDecision: true })
    // Ключ «настройки» решений не видит и не предлагает: уровни не вложены (решение заказчика 09.12).
    const settings = cliAttentionOf(f, "settings", WEB)
    expect(settings.nextDecide.map((d) => d.who)).toEqual(["agent"])
    expect(settings.nextDecideWithheld).toEqual({ reason: "key-too-low", requiredLevel: "decisions", humanDecision: true })
    // Оба права — как «решения».
    expect(cliAttentionOf(f, "settings+decisions", WEB).nextDecide.map((d) => d.who)).toEqual(["agent", "human-decision"])
  })

  it("гейт: ключ «настройки» — key-too-low, нужный уровень — «решения»", () => {
    const f = facts({ run: idleRun({ status: "done" }), openCards: [card("gate-request", 43, { gateNo: 1, contractId: "c1" })] })
    const a = cliAttentionOf(f, "settings", WEB)
    expect(a).toMatchObject({ kind: "gate", requiredLevel: "decisions", keyLevel: "settings", who: "key-too-low" })
    expect(a.nextDecide).toEqual([])
  })

  it("сбой, у которого только «открыть ключ» — failure: записать ключ файлом («настройки»), ключу «решения» — не хватает права", () => {
    const f = facts({ run: idleRun({ status: "failed" }), triage: { card: triage({ buttons: ["open_project_key", "open_personal_key"] }), startable: false } })
    const a = cliAttentionOf(f, "settings", WEB)
    expect(a).toMatchObject({ kind: "failure", requiredLevel: "settings", who: "agent" })
    expect(cmds(a)).toEqual([`osina project claude key-set --project ${PROJECT} --from-file <file>`, "osina me claude-token-set --from-file <file>"])
    expect(cliAttentionOf(f, "decisions", WEB)).toMatchObject({ kind: "failure", requiredLevel: "settings", who: "key-too-low", nextDecide: [] })
  })

  it("проект на OpenAI: «открыть ключ» проекта или личный — вход ChatGPT или ключ OpenAI, обычной команды нет — needs-browser и честный итог", () => {
    const a = cliAttentionOf(facts({ aiVendor: "openai", run: idleRun({ status: "failed" }), triage: { card: triage({ buttons: ["open_personal_key", "retry_as_is"] }), startable: false } }), "settings", WEB)
    expect(a).toMatchObject({ kind: "needs-browser", who: "browser-only" })
    expect(a.summary).toContain("ChatGPT sign-in")
    expect(cliTriageButtonAction("open_project_key", "coder", "openai")).toBeNull()
    // У публикации личный ключ — GitHub, поставщик ИИ ни при чём.
    expect(cliTriageButtonAction("open_personal_key", "publish", "openai")).toBe("me.github-token-set")
  })

  it("кнопки ключей карточки сбоя: личный ключ у публикации — GitHub, у других шагов — подписка Claude; доступ проекта к GitHub — ключ проекта или личный", () => {
    const at = (buttons: TriageCardRef["buttons"], stepKind: TriageCardRef["stepKind"]) =>
      cmds(cliAttentionOf(facts({ run: idleRun({ status: "failed" }), triage: { card: triage({ buttons, stepKind }), startable: false } }), "settings", WEB))
    expect(at(["open_personal_key"], "publish")).toEqual(["osina me github-token-set --from-file <file>"])
    expect(at(["open_personal_key"], "coder")).toEqual(["osina me claude-token-set --from-file <file>"])
    expect(at(["open_github_access"], "publish")).toEqual([`osina project github set --token --project ${PROJECT} --from-file <file>`, "osina me github-token-set --from-file <file>"])
    expect(cliTriageButtonAction("open_github_access", "publish")).toBe("project.github.token-set")
  })

  it("сбой без карточки, можно «Разобраться» — failure.triage («работа»)", () => {
    const a = cliAttentionOf(facts({ run: idleRun({ status: "failed" }), triage: { card: null, startable: true } }), "work", WEB)
    expect(a).toMatchObject({ kind: "failure", requiredLevel: "work" })
    expect(cmds(a)[0]).toBe(`osina failure triage ${TASK}`)
  })

  it("разбор сбоя ещё идёт — working", () => {
    const a = cliAttentionOf(facts({ run: idleRun({ status: "failed" }), triage: { card: triage({ status: "running" }), startable: false } }), "work", WEB)
    expect(a).toMatchObject({ kind: "working", workingStage: "triage" })
  })

  it("прогон «упал» ожиданием выкладки — не сбой, working", () => {
    expect(cliAttentionOf(facts({ run: idleRun({ status: "failed", waitsStaging: true }) }), "work", WEB).kind).toBe("working")
  })

  it("пауза по потолку — budget, продлить — решение человека («решения»)", () => {
    const a = cliAttentionOf(facts({ run: idleRun({ status: "queued", parked: "budget" }) }), "work", WEB)
    expect(a).toMatchObject({ kind: "budget", requiredLevel: "decisions", who: "key-too-low" })
    // Ключу «работа»: продление (решение человека) не отдаётся — только причина; остановить — может сам. Без --yes.
    expect(a.nextDecide.map((d) => [bare({ nextDecide: [d] })[0], d.who])).toEqual([[`osina task stop ${TASK}`, "agent"]])
    expect(a.nextDecideWithheld).toMatchObject({ reason: "key-too-low", requiredLevel: "decisions", humanDecision: true })
    const full = cliAttentionOf(facts({ run: idleRun({ status: "queued", parked: "budget" }) }), "decisions", WEB)
    // Продление — решение человека: сразу с отпечатком задачи (expectBy: task).
    expect(cmds(full)[0]).toBe(`osina task budget-extend ${TASK} --expect ${cliDecisionExpect(full)}`)
    expect(full.who).toBe("human-decision")
  })

  it("пауза «ждёт места» — working, продолжится сама", () => {
    expect(cliAttentionOf(facts({ run: idleRun({ status: "queued", parked: "slot" }) }), "work", WEB).kind).toBe("working")
  })

  it("разговор онбординга ждёт «Запуск» — decision project.launch.confirm («решения»)", () => {
    const a = cliAttentionOf(facts({ mode: "onboarding", run: idleRun({ status: "done", awaitsAcceptance: true }) }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions", who: "human-decision" })
    // Отпечатка проекта сервер не дал — подсказка без --expect (агент прочитает project view).
    expect(cmds(a)[0]).toBe(`osina project launch confirm --project ${PROJECT}`)
    // Дал — решение по проекту сразу с отпечатком проекта, а не задачи.
    const withExpect = cliAttentionOf(facts({ mode: "onboarding", run: idleRun({ status: "done", awaitsAcceptance: true }), projectExpect: "0123456789abcdef" }), "decisions", WEB)
    expect(cmds(withExpect)[0]).toBe(`osina project launch confirm --project ${PROJECT} --expect 0123456789abcdef`)
    // Вторая кнопка шага — «Продолжить без запуска»: тоже решение по проекту.
    expect(withExpect.nextDecide[1]).toEqual({ command: `osina project launch decline --project ${PROJECT} --expect 0123456789abcdef`, who: "human-decision", level: "decisions" })
  })

  it("справочная запись ленты, оказавшаяся в разборе карточки, — не «откройте браузер», а чтение ленты", () => {
    for (const k of ["tool-trace", "stage-note", "verdict", "artifact", "role-report", "onboarding-card"] as const) {
      const a = cliAttentionOf(facts({ run: idleRun(), openCards: [card(k, 9)] }), "read", WEB)
      expect(a.kind, k).not.toBe("needs-browser")
      expect(a.kind, k).not.toBe("needs-human-unknown")
    }
  })

  it("карточка гейта без номера — человек решает в браузере, но прочитать её можно командой", () => {
    const a = cliAttentionOf(facts({ run: idleRun(), openCards: [card("gate-request", 9, {})] }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "needs-human-unknown", who: "browser-only" })
    expect(a.nextRead.slice(0, 2)).toEqual([`osina task log ${TASK} --after 8`, `osina task view ${TASK}`])
  })

  it("«Настройте, где проверять» — decision: сохранить стенд («настройки») или «не проверяем» (решение человека, с отпечатком проекта)", () => {
    const a = cliAttentionOf(facts({ run: idleRun({ status: "done", awaitsSetup: true }), projectExpect: "0123456789abcdef" }), "settings+decisions", WEB)
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "settings", who: "agent" })
    expect(a.nextRead.slice(0, 2)).toEqual([`osina project check-setup view --project ${PROJECT}`, `osina project launch view --project ${PROJECT}`])
    expect(a.nextDecide).toEqual([
      { command: `osina project check-setup stand --project ${PROJECT}`, who: "agent", level: "settings" },
      { command: `osina project check-setup refuse --project ${PROJECT} --expect 0123456789abcdef`, who: "human-decision", level: "decisions" },
    ])
    // Та же отметка на задаче без признака прогона — тот же исход.
    expect(cliAttentionOf(facts({ stopCode: "setup_required", run: idleRun({ status: "done" }) }), "settings", WEB)).toMatchObject({ kind: "decision", requiredLevel: "settings" })
  })

  it("превью готово (старый статус) — needs-browser", () => {
    expect(cliAttentionOf(facts({ run: idleRun({ status: "preview_ready" }) }), "decisions", WEB).kind).toBe("needs-browser")
  })

  it("разговорная задача, роль ответила — reply («работа»)", () => {
    const a = cliAttentionOf(facts({ run: idleRun({ status: "awaiting_approval" }) }), "work", WEB)
    expect(a).toMatchObject({ kind: "reply", requiredLevel: "work", who: "agent" })
    expect(cmds(a)[0]).toBe(`osina task say ${TASK} "<message>"`)
  })

  it("разовая задача закончила круг, а шаг не распознан — needs-human-unknown со ссылкой в веб", () => {
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "done" }) }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "needs-human-unknown", requiredLevel: null, who: "browser-only", webUrl: `${WEB}/tasks/${TASK}` })
  })

  it("«Нужна ваша проверка» — decision task.review.approve", () => {
    const a = cliAttentionOf(facts({ mode: "task", humanReview: true, run: idleRun({ status: "done" }) }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions" })
  })

  it("откат влит и ждёт — decision task.revert-close", () => {
    const a = cliAttentionOf(facts({ revertPending: true, run: idleRun({ status: "done" }) }), "work", WEB)
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions", who: "key-too-low" })
  })

  it.each([
    ["accepted", "accepted"],
    ["closed", "closed without acceptance"],
    ["reverted", "reverted"],
  ] as const)("закрыта (%s) — closed, closedAs", (closedAs, word) => {
    const a = cliAttentionOf(facts({ closedAs, run: idleRun({ status: "done" }) }), "read", WEB)
    expect(a).toMatchObject({ kind: "closed", closedAs })
    expect(a.summary).toContain(word)
  })

  it("закрыта, но идёт новый круг (замечание после закрытия) — working, а не closed", () => {
    expect(cliAttentionOf(facts({ closedAs: "accepted" }), "read", WEB).kind).toBe("working")
  })

  it("нет прогонов: «Запустить» — только задаче, которую сервер отметит к запуску (из трекера, не закрыта, запуск не отмечен)", () => {
    const a = cliAttentionOf(facts({ run: null, importSource: "linear", importClosed: false, startPending: false }), "work", WEB)
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "work", who: "agent" })
    expect(cmds(a)).toEqual([`osina task start ${TASK}`])
    expect(cliAttentionOf(facts({ run: null, importSource: "linear", importClosed: false, startPending: true }), "work", WEB)).toMatchObject({ kind: "working", nextDecide: [] })
    expect(cliAttentionOf(facts({ run: null, importSource: "jira", importClosed: true, startPending: false }), "work", WEB)).toMatchObject({ kind: "closed", nextDecide: [] })
    expect(cliAttentionOf(facts({ run: null, importSource: null }), "work", WEB)).toMatchObject({ kind: "needs-human-unknown", nextDecide: [] })
  })

  it("остановка проверки: ожидание — working; дело на стороне человека — decision с командами; наша остановка — decision; незнакомая — unknown", () => {
    const at = (stopCode: string) => cliAttentionOf(facts({ stopCode, run: idleRun({ status: "done" }) }), "decisions", WEB).kind
    expect(at("staging_waiting")).toBe("working")
    expect(at("deployment_failed")).toBe("decision")
    expect(at("setup_required")).toBe("decision")
    expect(at("self_check_ready")).toBe("decision")
    expect(at("cancelled")).toBe("decision")
    expect(at("совсем_новая_отметка")).toBe("needs-human-unknown")
  })

  it("«Проверяю сам»: остановка нашей стороны (GitHub не ответил, план не прочитан) — тоже «проверить снова» и «Не ждать», как в вебе", () => {
    for (const stopCode of ["github_unreadable", "plan_unreadable"]) {
      const a = cliAttentionOf(facts({ stopCode, selfCheck: true, run: idleRun({ status: "done" }) }), "decisions", WEB)
      expect(bare(a), stopCode).toEqual([`osina task aqa ${TASK} --external`, `osina task external-wait-cancel ${TASK}`])
    }
    // Без способа «Проверяю сам» — прежнее решение человека без команд.
    expect(bare(cliAttentionOf(facts({ stopCode: "github_unreadable", run: idleRun({ status: "done" }) }), "decisions", WEB))).toEqual([])
  })

  it("«Настройте, где проверять»: прошедшей проверки нет — главное «не проверяем», «сохранить стенд» не предлагается; блокировка выключена — повторить проверку", () => {
    const none = cliAttentionOf(facts({ stopCode: "setup_required", standCheckOk: false, checkSetupBlock: true, run: idleRun({ status: "done" }) }), "settings+decisions", WEB)
    expect(none).toMatchObject({ kind: "decision", requiredLevel: "decisions" })
    expect(bare(none)).toEqual([`osina project check-setup refuse --project ${PROJECT}`])
    const off = cliAttentionOf(facts({ stopCode: "setup_required", checkSetupBlock: false, stopCheck: "aqa", run: idleRun({ status: "done" }) }), "work", WEB)
    expect(off).toMatchObject({ kind: "decision", requiredLevel: "work", who: "agent" })
    expect(bare(off)).toEqual([`osina task aqa ${TASK} --external`])
  })

  it("остановка на стороне владельца: повторить ту же проверку с --external; «принять без проверки» — только у своих отметок", () => {
    const a = cliAttentionOf(facts({ stopCode: "deployment_failed", stopCheck: "aqa", run: idleRun({ status: "done" }) }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "work" })
    expect(bare(a)).toEqual([`osina task aqa ${TASK} --external`, `osina task approve ${TASK} --unverified`])
    // Без отметки проверки — QA; отметка без «принять без проверки».
    expect(bare(cliAttentionOf(facts({ stopCode: "unreachable", run: idleRun({ status: "done" }) }), "decisions", WEB))).toEqual([`osina task qa ${TASK} --external`])
    // «Выкладка не пришла» — ещё и дольше ждать выкладку (настройка проекта).
    expect(bare(cliAttentionOf(facts({ stopCode: "staging_not_updated", run: idleRun({ status: "done" }) }), "settings+decisions", WEB))).toEqual([
      `osina task qa ${TASK} --external`,
      `osina task approve ${TASK} --unverified`,
      `osina project acceptance staging-wait --project ${PROJECT} --minutes <minutes>`,
    ])
  })

  it("«Проверяю сам»: остановка ожидания — «проверить выкладку снова» (AQA --external) и «Не ждать»; версия готова — отметить критерий «Сошлось»", () => {
    const stop = cliAttentionOf(facts({ stopCode: "token_scope", selfCheck: true, run: idleRun({ status: "done" }) }), "decisions", WEB)
    expect(bare(stop)).toEqual([`osina task aqa ${TASK} --external`, `osina task external-wait-cancel ${TASK}`])
    const ready = cliAttentionOf(facts({ stopCode: "self_check_ready", selfCheck: true, run: idleRun({ status: "done" }) }), "decisions", WEB)
    expect(ready).toMatchObject({ kind: "decision", requiredLevel: "decisions", who: "human-decision" })
    expect(ready.nextRead[0]).toBe(`osina contract view ${TASK} --json`)
    expect(cmds(ready)).toEqual([`osina task criterion human-check ${TASK} --criterion <id> --expect ${cliDecisionExpect(ready)}`])
  })

  it("неизвестный уровень ключа — key-too-low (не гадаем)", () => {
    const a = cliAttentionOf(facts({ run: idleRun(), openCards: [card("question", 1, { questions: ["?"] })] }), null, WEB)
    expect(a).toMatchObject({ requiredLevel: "work", keyLevel: null, who: "key-too-low" })
  })

  it("отпечаток меняется при смене исхода и не меняется от текста", () => {
    const a = cliAttentionOf(facts(), "work", WEB)
    const b = cliAttentionOf(facts({ run: idleRun(), openCards: [card("question", 1, { questions: ["?"] })] }), "work", WEB)
    expect(cliAttentionFingerprint(a)).not.toBe(cliAttentionFingerprint(b))
    expect(cliAttentionFingerprint(a)).toBe(cliAttentionFingerprint(cliAttentionOf(facts(), "decisions", "https://other")))
  })

  it("смена только работающей роли (Менеджер → Разработчик) отпечаток не меняет: task wait --since не просыпается (живой проход r15, п. 5)", () => {
    const pm = cliAttentionOf(facts({ run: idleRun({ status: "running", liveStage: "pm" }) }), "work", WEB)
    const coder = cliAttentionOf(facts({ run: idleRun({ status: "running", liveStage: "coder" }) }), "work", WEB)
    expect([pm.kind, coder.kind, pm.workingStage, coder.workingStage]).toEqual(["working", "working", "pm", "coder"])
    expect(cliAttentionFingerprint(pm)).toBe(cliAttentionFingerprint(coder))
    expect(cliDecisionExpect(pm)).toBe(cliDecisionExpect(coder))
    // Работа кончилась и пришёл вопрос — проснуться нужно: отпечаток другой.
    const question = cliAttentionOf(facts({ run: idleRun(), openCards: [card("question", 1, { questions: ["?"] })] }), "work", WEB)
    expect(cliDecisionExpect(question)).not.toBe(cliDecisionExpect(coder))
  })
})

describe("исчерпывающий разбор состояний", () => {
  /** Все виды записей ленты. Новый вид в domain.ts без строки здесь не соберётся (проверка типов ниже). */
  const ALL_MESSAGE_KINDS = [
    "tool-trace",
    "stage-note",
    "question",
    "gate-request",
    "verdict",
    "artifact",
    "role-report",
    "onboarding-card",
    "conflict-request",
    "ssh-command-request",
    "check-questions",
    "program-drift",
    "repo-unpublished",
    "qa-seeds",
    "pr-set-close-failed",
  ] as const satisfies readonly CliMessageKind[]
  type Missing = Exclude<CliMessageKind, (typeof ALL_MESSAGE_KINDS)[number]>
  const exhaustive: [Missing] extends [never] ? true : false = true

  it("каждый вид записи ленты разобран: blocking / aside / info", () => {
    expect(exhaustive).toBe(true)
    for (const k of ALL_MESSAGE_KINDS) expect(["blocking", "aside", "info"]).toContain(cliCardClass(k))
  })

  it("каждый статус прогона даёт исход из закрытого списка", () => {
    for (const status of RunStatus.literals) {
      for (const liveStage of [null, "coder"]) {
        const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status, liveStage }) }), "decisions", WEB)
        expect(CLI_ATTENTION_KINDS).toContain(a.kind)
      }
    }
  })

  it("каждая открытая карточка (блокирующая, при остановленной работе) даёт исход, кроме «working»", () => {
    for (const k of ALL_MESSAGE_KINDS) {
      if (cliCardClass(k) !== "blocking") continue
      const a = cliAttentionOf(facts({ run: idleRun(), openCards: [card(k, 1, { gateNo: 1, contractId: "c" })] }), "decisions", WEB)
      expect(a.kind).not.toBe("working")
    }
  })

  it("каждая кнопка карточки сбоя × вид шага — действие таблицы или «только браузер»", () => {
    for (const b of TRIAGE_BUTTONS) {
      for (const step of TRIAGE_STEP_KINDS) {
        const action = cliTriageButtonAction(b, step)
        if (action !== null) expect(cliRowByName(action), `${b}/${step} → ${action}`).toBeDefined()
      }
    }
  })

  it("каждая отметка остановки проверки разобрана (не «незнакомая»)", () => {
    for (const code of [...EXTERNAL_SIDE_CODES, ...OUR_SIDE_STOP_CODES]) {
      const a = cliAttentionOf(facts({ stopCode: code, run: idleRun({ status: "done" }) }), "decisions", WEB)
      expect(a.kind, code).not.toBe("needs-human-unknown")
    }
  })

  it("каждое действие, на которое ссылаются исходы, есть в таблице", () => {
    for (const name of ["task.say", "contract.approve", "pr.approve", "check.approve", "task.approve", "contract.answer", "task.ssh-request.approve", "task.conflict.approve", "task.qa-seeds.confirm", "task.program-drift.add", "task.repo-unpublished.keep", "task.close-prs", "task.budget-extend", "project.launch.confirm", "task.review.approve", "task.revert-close", "task.run", "failure.triage", "pr.merge", "pr.return", "task.coverage.done", "task.tests-pr.merge", "task.tests-pr.rerun", "task.tests-pr.close", "task.tests-pr.retry-transfer", "task.tests-pr.confirm-test-data", "task.coverage.decide", "task.criterion.human-check", "task.external-wait-cancel", "task.revert-merged", "task.start", "project.check-setup.stand", "project.check-setup.refuse", "project.launch.decline", "project.acceptance.staging-wait", "project.claude.key-set", "me.claude-token-set", "me.github-token-set", "project.github.token-set"]) {
      expect(cliRowByName(name), name).toBeDefined()
    }
  })
})

describe("ревью С3: хвост принятой задачи (HIGH-1)", () => {
  const accepted = (tail: CliAttentionFacts["acceptedTail"]) =>
    cliAttentionOf(facts({ mode: "task", closedAs: "accepted", run: idleRun({ status: "done" }), acceptedTail: tail }), "decisions", WEB)

  it("принята без хвоста — closed", () => {
    expect(accepted(null)).toMatchObject({ kind: "closed", closedAs: "accepted" })
  })

  it("PR не влит — decision pr.merge, уровень «решения», команда «влить»", () => {
    const a = accepted({ kind: "unmerged", prId: "pr1", ciRed: false, conflict: false })
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions", refs: { prId: "pr1" } })
    expect(bare(a)).toContain(`osina pr merge ${TASK} --pr pr1`)
  })

  it("PR спорит с основной веткой — тоже «Влить» (сервер поручит разобрать спор)", () => {
    const a = accepted({ kind: "unmerged", prId: "pr1", ciRed: true, conflict: true })
    expect(bare(a)).toContain(`osina pr merge ${TASK} --pr pr1`)
    expect(a.summary).toContain("conflicts with the main branch")
  })

  it("проверки PR красные — pr.return с closedTaskFix (как «Починить» в вебе)", () => {
    const a = accepted({ kind: "unmerged", prId: "pr1", ciRed: true, conflict: false })
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions" })
    expect(bare(a)[0]).toBe(`osina pr return ${TASK} --pr pr1 --fix-checks --closed-task-fix`)
  })

  it("PR тестов ждёт вливания — task.tests-pr.merge («решения»), рядом «закрыть»", () => {
    const a = accepted({ kind: "tests", state: "open", actions: ["task.tests-pr.merge", "task.tests-pr.close"] })
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions" })
    // Решение человека: вторая подсказка — ждать перемены после ссылки человеку (оценка 3, п. 1).
    expect(a.nextRead).toEqual([`osina task view ${TASK}`, `osina task wait ${TASK} --since ${a.expect ?? ""}`])
    expect(cmds(a)).toEqual([`osina task tests-pr merge ${TASK} --expect ${cliDecisionExpect(a)}`, `osina task tests-pr close ${TASK} --expect ${cliDecisionExpect(a)}`])
  })

  it("автотесты не запускались — task.tests-pr.rerun («работа»)", () => {
    const a = cliAttentionOf(
      facts({ mode: "task", closedAs: "accepted", run: idleRun({ status: "done" }), acceptedTail: { kind: "tests", state: "no_launch", actions: ["task.tests-pr.rerun"] } }),
      "work",
      WEB,
    )
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "work", who: "agent" })
    expect(cmds(a)).toContain(`osina task tests-pr rerun ${TASK}`)
  })

  it("PR тестов без доступных действий (и в вебе кнопок нет) — closed accepted с чтением, а не «откройте браузер»", () => {
    const a = accepted({ kind: "tests", state: "transfer_conflict", actions: [] })
    expect(a).toMatchObject({ kind: "closed", closedAs: "accepted", who: null, nextDecide: [] })
    expect(a.nextRead).toEqual([`osina task view ${TASK}`, `osina task log ${TASK}`])
  })

  it("откат набора остановился: три ветки веба — невозможен/выключен — только «закрыть без принятия»; отменён частично — только «открыть откат»", () => {
    for (const tail of [{ kind: "revert_stopped" as const, revertCode: "merge_method", revertOff: false }, { kind: "revert_stopped" as const, revertCode: null, revertOff: true }]) {
      const a = accepted(tail)
      expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions", who: "human-decision" })
      expect(bare(a)).toEqual([`osina task review close ${TASK}`])
    }
    const partial = accepted({ kind: "revert_stopped", revertCode: null, revertOff: false, partial: true })
    expect(partial).toMatchObject({ kind: "decision", requiredLevel: "work", who: "agent" })
    expect(bare(partial)).toEqual([`osina task revert ${TASK}`])
  })

  it("откат набора остановился — decision: откатить влитое (решение человека) или открыть откат заново («работа»)", () => {
    const a = accepted({ kind: "revert_stopped" })
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions", who: "human-decision" })
    expect(bare(a)).toEqual([`osina task revert-merged ${TASK}`, `osina task revert ${TASK}`])
    expect(cmds(a)[0]).toBe(`osina task revert-merged ${TASK} --expect ${cliDecisionExpect(a)}`)
  })
})

describe("ревью С3: отметки ожидания не перекрывают сбой, паузу и Гейт 2 (HIGH-2)", () => {
  it("staging_waiting + упавший прогон с карточкой сбоя — failure, не working", () => {
    const a = cliAttentionOf(facts({ mode: "task", stopCode: "staging_waiting", run: idleRun({ status: "failed" }), triage: { card: triage(), startable: false } }), "work", WEB)
    expect(a.kind).toBe("failure")
  })

  it("self_check_waiting + пауза по потолку — budget", () => {
    const a = cliAttentionOf(facts({ mode: "task", stopCode: "self_check_waiting", run: idleRun({ status: "queued", parked: "budget" }) }), "work", WEB)
    expect(a.kind).toBe("budget")
  })

  it("gate2_pending + открытый PR без решения — Гейт 2 (без карточки)", () => {
    const a = cliAttentionOf(facts({ mode: "task", stopCode: "gate2_pending", run: idleRun({ status: "done" }), gate2Open: { prId: "pr7" } }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "gate", gateNo: 2, requiredLevel: "decisions", refs: { prId: "pr7" } })
    // PR определяет сама задача (refs.prId) — подсказка без лишнего --pr (оценка 4, п. 10).
    expect(bare(a)).toContain(`osina pr approve ${TASK}`)
  })

  it("staging_waiting «ждём вливания», а система не вливает — вливать человеку", () => {
    const a = cliAttentionOf(facts({ mode: "task", stopCode: "staging_waiting", run: idleRun({ status: "done" }), manualMergePr: "pr7" }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions", refs: { prId: "pr7" } })
    expect(bare(a)).toContain(`osina pr merge ${TASK}`)
  })

  it("staging_waiting без других признаков — по-прежнему working", () => {
    expect(cliAttentionOf(facts({ mode: "task", stopCode: "staging_waiting", run: idleRun({ status: "done" }) }), "decisions", WEB).kind).toBe("working")
  })

  it("Гейт 2 без карточки и без отметки — gate 2, а не needs-human-unknown", () => {
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "awaiting_approval" }), gate2Open: { prId: "pr7" } }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "gate", gateNo: 2 })
  })
})

describe("ревью С3: Гейт 3 по критериям, покрытие на Гейте 4, главная кнопка сбоя", () => {
  it("рычаг решения по критериям: без «Замечаний» (сервер их отвергает), «Принять итог» остаётся", () => {
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun(), gate3PerCriterion: true, openCards: [card("gate-request", 4, { gateNo: 3, contractId: "c" })] }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "gate", gateNo: 3 })
    expect(cmds(a).some((n) => n.includes("check return"))).toBe(false)
    expect(bare(a)).toContain(`osina check approve ${TASK}`)
  })

  it("Гейт 4, «Я сделаю…» без «Сделал» — decision task.coverage.done, а не «принять» (сервер откажет)", () => {
    const a = cliAttentionOf(
      facts({ mode: "task", run: idleRun(), coverageHold: "coverage_action_pending", openCards: [card("gate-request", 4, { gateNo: 4, contractId: "c" })] }),
      "decisions",
      WEB,
    )
    expect(a).toMatchObject({ kind: "decision", requiredLevel: "decisions" })
    expect(cmds(a).some((n) => n.includes("task approve"))).toBe(false)
  })

  it("Гейт 4, идёт перезаход AQA по «Сделал» — working", () => {
    const a = cliAttentionOf(
      facts({ mode: "task", run: idleRun(), coverageHold: "coverage_rerun_running", openCards: [card("gate-request", 4, { gateNo: 4, contractId: "c" })] }),
      "decisions",
      WEB,
    )
    expect(a.kind).toBe("working")
  })

  it("главная кнопка сбоя — «открыть ключ»: failure уровня записи ключа, ниже — «повторить»", () => {
    const a = cliAttentionOf(
      facts({ run: idleRun({ status: "failed" }), triage: { card: triage({ buttons: ["open_project_key", "retry_as_is"] }), startable: false } }),
      "settings",
      WEB,
    )
    expect(a).toMatchObject({ kind: "failure", requiredLevel: "settings" })
    expect(cmds(a)).toEqual([`osina project claude key-set --project ${PROJECT} --from-file <file>`, `osina failure retry ${TASK}`])
  })

  it("главная кнопка «вернуть Менеджеру» — уровень этого действия, а не самый низкий", () => {
    const a = cliAttentionOf(facts({ run: idleRun({ status: "failed" }), triage: { card: triage({ buttons: ["return_to_pm", "retry_as_is"] }), startable: false } }), "decisions", WEB)
    expect(a.requiredLevel).toBe(cliRowByName("failure.to-manager")?.grant.level)
  })
})

describe("ревью безопасности С6: отпечаток решения в next", () => {
  it("команды решений несут --expect с отпечатком; новая карточка (другая версия) — другой отпечаток", () => {
    const card = (seq: number, contractId: string) =>
      cliAttentionOf(
        facts({
          mode: "task",
          run: idleRun({ status: "awaiting_approval" }),
          openCards: [{ seq, createdAt: "2026-12-07T10:09:00Z", runId: RUN, messageKind: "gate-request", payload: { gateNo: 1, contractId } }],
        }),
        "decisions",
        "https://app.osina.test",
      )
    const a = card(43, "c2")
    const token = cliDecisionExpect(a)
    expect(token).toMatch(/^[0-9a-f]{16}$/)
    expect(cmds(a)).toContain(`osina contract approve ${TASK} --expect ${token}`)
    expect(a.nextRead[0]).toBe(`osina contract view ${TASK}`)
    // Ни одна подсказка решения не несёт --yes (ревью дизайна 08.12, находка 3).
    expect(cmds(a).some((n) => n.includes("--yes"))).toBe(false)
    // Ключу «работа» команды решения показываются с пометкой «нужен ключ выше».
    const work = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "awaiting_approval" }), openCards: [{ seq: 43, createdAt: "2026-12-07T10:09:00Z", runId: RUN, messageKind: "gate-request", payload: { gateNo: 1, contractId: "c2" } }] }), "work", "https://app.osina.test")
    expect(work.who).toBe("key-too-low")
    expect(work.nextDecide.every((d) => d.who === "key-too-low" && d.level === "decisions")).toBe(true)
    const b = card(47, "c3")
    expect(cliDecisionExpect(b)).not.toBe(token)
    expect(cliDecisionExpect(card(43, "c2"))).toBe(token)
  })
})

describe("подсказки решений человека — всегда с отпечатком (оценка дизайна 08.12, находка 3)", () => {
  it("каждая подсказка решения человека по задаче несёт --expect отпечатка задачи; не решения — без него", () => {
    const outcomes: CliAttentionFacts[] = [
      facts({ run: idleRun({ status: "queued", parked: "budget" }) }),
      facts({ run: idleRun(), openCards: [card("gate-request", 4, { gateNo: 1, contractId: "c1" })] }),
      facts({ run: idleRun(), openCards: [card("gate-request", 4, { gateNo: 2, prId: "p1" })] }),
      facts({ run: idleRun(), openCards: [card("gate-request", 4, { gateNo: 3, contractId: "c1" })] }),
      facts({ run: idleRun(), openCards: [card("gate-request", 4, { gateNo: 4 })] }),
      facts({ closedAs: "accepted", run: idleRun({ status: "done" }), acceptedTail: { kind: "tests", state: "ready", actions: ["task.tests-pr.merge", "task.tests-pr.close"] } }),
    ]
    let human = 0
    for (const f of outcomes) {
      const a = cliAttentionOf(f, "decisions", WEB)
      const e = cliDecisionExpect(a)
      for (const cmd of cmds(a)) {
        const isHuman = !cmd.startsWith("osina task stop") && !cmd.startsWith("osina task say")
        if (isHuman) {
          human++
          expect(cmd, cmd).toContain(`--expect ${e}`)
        } else expect(cmd, cmd).not.toContain("--expect")
      }
    }
    expect(human).toBeGreaterThanOrEqual(5)
  })
})

/**
 * Живой проход r9 (ключ «работа», задача из `osina task create --brief`):
 * фаза разговора с Ассистентом и конец работы без PR. До правки все четыре
 * случая отвечали `needs-human-unknown` с кодом 12 («The run is idle» /
 * «did not recognise the next step»).
 */
describe("разговор с ролью чата и работа без GitHub (r9)", () => {
  const USER_AT = "2026-12-07T10:00:00.000Z"
  const at = (s: number): string => new Date(Date.parse(USER_AT) + s * 1000).toISOString()
  const entry = (seq: number, s: number, over: Partial<CliChatEntry> = {}): CliChatEntry => ({
    seq,
    createdAt: at(s),
    role: "agent",
    stageKind: "assistant",
    messageKind: null,
    payload: null,
    content: "Начинаем? Если да — передам задачу продакт-менеджеру.",
    ...over,
  })
  const HANDOFF = ["Да, начинаем — передайте задачу продакт-менеджеру.", "Yes, let's start — hand the task over to the product manager."]
  const handoffCard = (seq: number, s: number, message: string = HANDOFF[0] ?? ""): CliChatEntry =>
    entry(seq, s, { role: "system", messageKind: "onboarding-card", payload: { card: "quick-actions", actions: [{ kind: "reply", label: "Передать ПМ", message }] }, content: "You can continue with one press" })
  const tail = (over: Partial<CliChatTailInput> = {}) =>
    cliChatTailOf({ lastUser: { seq: 1, createdAt: USER_AT }, after: [], chatStage: { kind: "assistant", status: "done", createdAt: at(1) }, handoffReplies: HANDOFF, now: Date.parse(at(30)), ...over })
  const chatRun = (chat: CliChatTail | null, over: Partial<NonNullable<CliAttentionFacts["run"]>> = {}) => facts({ mode: "task", run: idleRun({ status: "idle", chat, ...over }) })

  // ── Д7: предложение «Начинаем?» ─────────────────────────────────────────
  it("Д7: карточка «Передать ПМ» после ответа Ассистента — handoff-offer", () => {
    expect(tail({ after: [entry(2, 5), handoffCard(3, 6)] })).toEqual({ kind: "handoff-offer", seq: 3, createdAt: at(6) })
    // Порядок «карточка, потом текст» — то же самое.
    expect(tail({ after: [handoffCard(2, 5), entry(3, 6)] })).toEqual({ kind: "handoff-offer", seq: 3, createdAt: at(6) })
  })

  it("Д7: «Начинаем?» — reply, агент отвечает «yes» сам (ключ «работа», код 0)", () => {
    const a = cliAttentionOf(chatRun({ kind: "handoff-offer", seq: 3, createdAt: at(6) }), "work", WEB)
    expect(a).toMatchObject({
      kind: "reply",
      who: "agent",
      requiredLevel: "work",
      messageSeq: 3,
      summary: "The Assistant offers to hand the task to the Manager and waits for a reply (you may answer it); “yes” hands it over (the contract still goes through Gate 1)",
      nextRead: [`osina task log ${TASK} --after 2`],
      nextDecideWithheld: null,
    })
    expect(a.nextDecide).toEqual([
      { command: `osina task say ${TASK} "yes"`, who: "agent", level: "work" },
      { command: `osina task say ${TASK} "<message>"`, who: "agent", level: "work" },
    ])
  })

  it("Д7: обычный ответ Ассистента без карточки — reply", () => {
    expect(tail({ after: [entry(2, 5)] })).toEqual({ kind: "reply", seq: 2, createdAt: at(5), stageKind: "assistant" })
    const a = cliAttentionOf(chatRun({ kind: "reply", seq: 2, createdAt: at(5), stageKind: "assistant" }), "work", WEB)
    expect(a).toMatchObject({ kind: "reply", who: "agent", summary: "The Assistant answered and waits for a reply (you may answer it)" })
    expect(cmds(a)).toEqual([`osina task say ${TASK} "<message>"`])
  })

  it("Д7: кнопка с ответом, который написала роль (не текст сервера) — не «передать», а просто готовые ответы", () => {
    expect(tail({ after: [entry(2, 5), handoffCard(3, 6, "Да, запускай автопилот")] })).toEqual({ kind: "actions", seq: 3, createdAt: at(6), actions: ["reply"] })
    const a = cliAttentionOf(chatRun({ kind: "actions", seq: 3, createdAt: at(6), actions: ["reply"] }), "work", WEB)
    expect(a).toMatchObject({ kind: "reply", who: "agent" })
    expect(cmds(a)).toEqual([`osina task say ${TASK} "<message>"`])
  })

  it("Д7: кнопки роли — команды той же ручки, что у кнопки веба; «Всё верно» — решение человека; «Паспорт» — чтение", () => {
    const run = (k: "launch_check" | "confirm_passport" | "create_task" | "open_passport" | "refresh_workspace") =>
      cliAttentionOf({ ...chatRun({ kind: "actions", seq: 3, createdAt: at(6), actions: ["reply", k] }), projectExpect: "0123456789abcdef" }, "settings+decisions", WEB)
    const say = { command: `osina task say ${TASK} "<message>"`, who: "agent", level: "work" }
    expect(run("launch_check").nextDecide).toEqual([say, { command: `osina project launch check --project ${PROJECT}`, who: "agent", level: "work" }])
    expect(run("create_task").nextDecide).toEqual([say, { command: `osina task create --project ${PROJECT} --title "<title from the card>" --brief "<text from the card>"`, who: "agent", level: "work" }])
    // Прогон разговора — как у кнопки веба (`runId` → отметка «паспорт подтверждён» в его ленте).
    expect(run("confirm_passport").nextDecide).toEqual([say, { command: `osina project passport confirm --project ${PROJECT} --run ${RUN} --expect 0123456789abcdef`, who: "human-decision", level: "decisions" }])
    expect(run("refresh_workspace").nextDecide).toEqual([say, { command: `osina project refresh ${PROJECT} --run ${RUN}`, who: "agent", level: "work" }])
    // Веб прячет «Проверить запуск», когда проект проверяется не в нашем превью — подсказка тоже.
    const hidden = cliAttentionOf({ ...chatRun({ kind: "actions", seq: 3, createdAt: at(6), actions: ["reply", "launch_check"] }), launchCheckAllowed: false }, "settings+decisions", WEB)
    expect(hidden.nextDecide).toEqual([say])
    const passport = run("open_passport")
    expect(passport.nextDecide).toEqual([say])
    expect(passport.nextRead).toContain(`osina project passport view --project ${PROJECT}`)
    expect(passport).toMatchObject({ kind: "reply", who: "agent" })
  })

  it("Д7: последняя значимая запись — работа стадии конвейера, а не роли чата — хвоста нет", () => {
    expect(tail({ after: [entry(2, 5), entry(3, 9, { stageKind: "coder" })] })).toBeNull()
  })

  // ── Д9: ассистент ещё работает ──────────────────────────────────────────
  it("Д9: прогон «простаивает», а ход Ассистента идёт — working, ожидание продолжается", () => {
    const a = cliAttentionOf(chatRun(null, { liveStage: "assistant" }), "work", WEB)
    expect(a).toMatchObject({ kind: "working", who: null, workingStage: "assistant", summary: "Working: Assistant" })
    expect(a.nextRead).toEqual([`osina task wait ${TASK}`])
  })

  it("Д9: человек только что написал, ход ещё не записан — working (окно старта)", () => {
    expect(tail({ chatStage: null, now: Date.parse(at(2)) })).toEqual({ kind: "starting", seq: 1, createdAt: USER_AT })
    // Прошлый ход роли был раньше этой реплики — тоже «вот-вот начнётся».
    expect(tail({ chatStage: { kind: "assistant", status: "done", createdAt: at(-30) }, now: Date.parse(at(2)) })?.kind).toBe("starting")
    const a = cliAttentionOf(chatRun({ kind: "starting", seq: 1, createdAt: USER_AT }), "work", WEB)
    expect(a).toMatchObject({ kind: "working", who: null, workingStage: "assistant" })
  })

  it("Д9: окно старта в разговоре онбординга — без имени Ассистента", () => {
    const a = cliAttentionOf(facts({ mode: "onboarding", run: idleRun({ status: "idle", chat: { kind: "starting", seq: 1, createdAt: USER_AT } }) }), "work", WEB)
    expect(a).toMatchObject({ kind: "working", who: null, workingStage: null, summary: "The role is about to answer the latest message" })
  })

  it("Д9: окно старта кончилось, а хода так и нет — не «идёт работа» (needs-human-unknown)", () => {
    expect(tail({ chatStage: null, now: Date.parse(at(61)) })).toBeNull()
    expect(cliAttentionOf(chatRun(null), "work", WEB).kind).toBe("needs-human-unknown")
  })

  // ── Д1: сбой роли ───────────────────────────────────────────────────────
  const failNote = (seq: number, s: number, content: string): CliChatEntry =>
    entry(seq, s, { role: "system", stageKind: null, messageKind: "stage-note", payload: { level: "error" }, content })

  it("Д1: ход Ассистента упал — failed с короткой причиной без стека", () => {
    const content =
      "Assistant failed: ClaudeCodeRunError: claude exited: auth-rejected — Failed to authenticate: OAuth session expired\n    at runClaude (/app/x.js:1:2)\n    at next (/app/y.js:3:4)"
    expect(tail({ after: [failNote(2, 8, content)], chatStage: { kind: "assistant", status: "failed", createdAt: at(1) } })).toEqual({
      kind: "failed",
      seq: 2,
      createdAt: at(8),
      stageKind: "assistant",
      reason: "ClaudeCodeRunError: claude exited: auth-rejected — Failed to authenticate: OAuth session expired",
    })
  })

  it("Д1: сбой — kind failure, причина в detail (чужой текст), повтор — реплика в ленту ключом «работа»", () => {
    const a = cliAttentionOf(chatRun({ kind: "failed", seq: 2, createdAt: at(8), stageKind: "assistant", reason: "OAuth session expired" }), "work", WEB)
    expect(a).toMatchObject({
      kind: "failure",
      who: "agent",
      requiredLevel: "work",
      summary: "The Assistant failed while answering; to retry, write the last message again",
      detail: "OAuth session expired",
      nextRead: [`osina task log ${TASK} --after 1`],
    })
    expect(cmds(a)).toEqual([`osina task say ${TASK} "<your last message again>"`])
  })

  it("Д1: упал прошлый ход, а человек уже написал снова — это не сбой", () => {
    expect(tail({ chatStage: { kind: "assistant", status: "failed", createdAt: at(-30) }, now: Date.parse(at(2)) })?.kind).toBe("starting")
  })

  it("Д1: сбой стадии конвейера по-прежнему читается карточкой «Что случилось»", () => {
    const a = cliAttentionOf(facts({ run: idleRun({ status: "failed", chat: { kind: "reply", seq: 2, createdAt: at(5), stageKind: "assistant" } }), triage: { card: triage(), startable: false } }), "work", WEB)
    expect(a).toMatchObject({ kind: "failure", refs: { triageId: "t9" } })
    expect(cmds(a)[0]).toBe(`osina failure retry ${TASK}`)
  })

  it("причина сбоя: приставка «X failed:» снимается, длина — не больше 240 знаков", () => {
    expect(cliShortReason("\n  Assistant failed: boom  \n stack")).toBe("boom")
    expect(cliShortReason("")).toBeNull()
    expect(cliShortReason(`Assistant failed: ${"x".repeat(500)}`)?.length).toBe(240)
  })

  // ── Д8: работа без PR ──────────────────────────────────────────────────
  it("Д8: круг закончен, PR нет, проект без GitHub — reply со ссылками на код и ленту (код 0)", () => {
    const a = cliAttentionOf(facts({ mode: "task", doneWithoutGithub: true, run: idleRun({ status: "done" }) }), "work", WEB)
    expect(a).toMatchObject({ kind: "reply", who: "agent", requiredLevel: "work", nextRead: [`osina project code ls --project ${PROJECT}`, `osina task log ${TASK}`] })
    expect(a.summary).toContain("no PR: the project has no GitHub repository")
    expect(cmds(a)).toEqual([`osina task say ${TASK} "<message>"`])
  })

  it("Д8: тот же отпечаток при повторном чтении — ожидание с --since не возвращается сразу", () => {
    const f = facts({ mode: "task", doneWithoutGithub: true, run: idleRun({ status: "done" }) })
    expect(cliAttentionOf(f, "work", WEB).expect).toBe(cliAttentionOf(f, "work", WEB).expect)
  })

  it("Д8: без признака — прежний needs-human-unknown", () => {
    expect(cliAttentionOf(facts({ mode: "task", doneWithoutGithub: false, run: idleRun({ status: "done" }) }), "work", WEB).kind).toBe("needs-human-unknown")
  })

  it("Д8 + разговор: после конца работы человек написал, Ассистент ответил — reply Ассистента", () => {
    const a = cliAttentionOf(facts({ mode: "task", doneWithoutGithub: true, run: idleRun({ status: "done", chat: { kind: "reply", seq: 9, createdAt: at(5), stageKind: "assistant" } }) }), "work", WEB)
    expect(a).toMatchObject({ kind: "reply", messageSeq: 9, summary: "The Assistant answered and waits for a reply (you may answer it)" })
  })

  // ── Живой проход r11 ───────────────────────────────────────────────────
  it("Д17: Гейт 1 нового круга, PR прошлого круга открыт — merge/close-round-prs, contract approve не предлагается", () => {
    const PR = "a5700000-0000-4000-8000-000000000057"
    const f = facts({ mode: "task", run: idleRun(), openCards: [card("gate-request", 43, { gateNo: 1, contractId: "k2" })], prevRoundOpenPrs: [{ prId: PR, number: 57, gate2Approved: true }] })
    const a = cliAttentionOf(f, "decisions", WEB)
    expect(a).toMatchObject({ kind: "gate", gateNo: 1, who: "human-decision", requiredLevel: "decisions", refs: { contractId: "k2", prId: PR } })
    expect(a.summary).toBe("Gate 1: the new contract waits, but the previous round PR #57 is still open: merge it or close it first")
    expect(bare(a)).toEqual([`osina pr merge ${TASK} --pr ${PR}`, `osina task close-round-prs ${TASK}`])
    expect(a.nextRead.slice(0, 2)).toEqual([`osina pr view ${TASK}`, `osina contract view ${TASK}`])
    // Ключ «работа»: команды скрыты, нужен уровень решений.
    expect(cliAttentionOf(f, "work", WEB)).toMatchObject({ who: "key-too-low", nextDecide: [], nextDecideWithheld: { requiredLevel: "decisions", humanDecision: true } })
    // Без PR прошлого круга — обычный Гейт 1.
    expect(bare(cliAttentionOf({ ...f, prevRoundOpenPrs: [] }, "decisions", WEB))).toEqual([`osina contract return ${TASK} "<comments>"`, `osina contract approve ${TASK}`])
  })

  it("Д17: два PR прошлого круга, последний без Гейта 2 — вливание по последнему с --before-gate2", () => {
    const f = facts({ mode: "task", run: idleRun(), openCards: [card("gate-request", 43, { gateNo: 1, contractId: "k3" })], prevRoundOpenPrs: [{ prId: "p1", number: 12, gate2Approved: true }, { prId: "p2", number: null, gate2Approved: false }] })
    const a = cliAttentionOf(f, "decisions", WEB)
    expect(a.summary).toBe("Gate 1: the new contract waits, but the previous round PRs #12, p2 are still open: merge them or close them first")
    expect(bare(a)[0]).toBe(`osina pr merge ${TASK} --pr p2 --before-gate2`)
  })

  it("Д14: AQA ждёт команду тестов — решение ключом «настройки», а не браузер", () => {
    const RID = "9e000000-0000-4000-8000-0000000000a1"
    const f = facts({ mode: "task", run: idleRun({ status: "done" }), stopCode: "aqa_no_test_command", aqaTestRepository: { id: RID, fullName: "acme/cats-tests" } })
    const s = cliAttentionOf(f, "settings", WEB)
    expect(s).toMatchObject({ kind: "decision", who: "agent", requiredLevel: "settings", detail: "acme/cats-tests" })
    expect(cmds(s)).toEqual([`osina project repo test-command ${RID} --project ${PROJECT} --command "<test command>"`])
    expect(cliAttentionOf(f, "work", WEB)).toMatchObject({ kind: "decision", who: "key-too-low", requiredLevel: "settings", nextDecide: [], nextDecideWithheld: { requiredLevel: "settings", humanDecision: false } })
    // Репозиторий не прочитан — основной проекта, без заглушки репозитория.
    expect(cmds(cliAttentionOf({ ...f, aqaTestRepository: null }, "settings", WEB))).toEqual([`osina project repo test-command --project ${PROJECT} --command "<test command>"`])
  })

  it("Д12: Гейт 2 — среди «что прочитать» есть osina pr diff", () => {
    const withCard = cliAttentionOf(facts({ mode: "task", run: idleRun(), openCards: [card("gate-request", 44, { gateNo: 2, prId: "p1" })] }), "decisions", WEB)
    expect(withCard.nextRead).toContain(`osina pr diff ${TASK}`)
    const noCard = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "done" }), gate2Open: { prId: "p1" } }), "decisions", WEB)
    expect(noCard.nextRead).toContain(`osina pr diff ${TASK}`)
  })
})

// ── Живой проход r12: откат (Д22, Д23) и остановка человеком (Д20) ─────────

describe("открытый откат (Д22): у отката нет гейтов — проверки PR и решение человека", () => {
  const RV = "a1000000-0000-4000-8000-0000000000aa"
  const row = (over: Partial<Parameters<typeof cliRevertOpenOf>[0][number]> = {}) => ({ prId: RV, number: 3, reviewStatus: "open", ciStatus: "pending", busy: false, ...over })
  const accepted = (revertOpen: ReturnType<typeof cliRevertOpenOf>, level: "work" | "decisions" = "decisions") =>
    cliAttentionOf(facts({ mode: "task", closedAs: "accepted", run: idleRun({ status: "done" }), revertOpen }), level, WEB)

  it("состояние по строкам: публикуется / не открылся / занят / проверки идут / упали / готов", () => {
    expect(cliRevertOpenOf([], null, false)).toBeNull()
    expect(cliRevertOpenOf([row({ reviewStatus: "pending_publish", number: null, busy: true })], null, false)?.state).toBe("publishing")
    expect(cliRevertOpenOf([row({ reviewStatus: "pending_publish", number: null })], null, false)?.state).toBe("publish-failed")
    expect(cliRevertOpenOf([row({ busy: true })], null, false)?.state).toBe("busy")
    expect(cliRevertOpenOf([row()], null, false)?.state).toBe("checks-running")
    expect(cliRevertOpenOf([row({ ciStatus: "failed" })], null, false)?.state).toBe("checks-failed")
    expect(cliRevertOpenOf([row({ ciStatus: "passed" })], null, true)).toEqual({ prId: RV, number: 3, state: "ready", manual: true })
    expect(cliRevertOpenOf([row({ ciStatus: "none" })], null, false)?.state).toBe("ready")
    // Набор: кнопки — у PR последней карточки отката; упавшая дорожка — главнее.
    const other = row({ prId: "b2", number: 4, ciStatus: "passed" })
    expect(cliRevertOpenOf([row({ ciStatus: "passed" }), other], "b2", false)?.prId).toBe("b2")
    expect(cliRevertOpenOf([row({ ciStatus: "failed" }), other], "b2", false)?.prId).toBe(RV)
  })

  it("принятая задача с открытым откатом — не «закрыта» (код 14), а ожидание проверок отката", () => {
    const a = accepted(cliRevertOpenOf([row()], null, false))
    expect(a).toMatchObject({ kind: "working", closedAs: null, who: null, refs: { prId: RV } })
    expect(a.summary).toContain("revert PR #3")
    expect(a.nextRead).toEqual([`osina task wait ${TASK}`])
  })

  it("проверки прошли — решение человека: влить откат или отменить", () => {
    const a = accepted(cliRevertOpenOf([row({ ciStatus: "passed" })], null, false))
    expect(a).toMatchObject({ kind: "decision", who: "human-decision", requiredLevel: "decisions", refs: { prId: RV } })
    expect(bare(a)).toEqual([`osina pr merge ${TASK} --pr ${RV}`, `osina task revert-cancel ${TASK}`])
    expect(a.nextDecide.map((x) => x.who)).toEqual(["human-decision", "agent"])
    expect(a.summary).not.toMatch(/gate/i)
  })

  it("ключ «работа»: вливание скрыто (нужен ключ решений), отмена — команда агента", () => {
    const a = accepted(cliRevertOpenOf([row({ ciStatus: "passed" })], null, false), "work")
    expect(a.who).toBe("key-too-low")
    expect(bare(a)).toEqual([`osina task revert-cancel ${TASK}`])
    expect(a.nextDecideWithheld).toEqual({ reason: "key-too-low", requiredLevel: "decisions", humanDecision: true })
  })

  it("проект вливает вручную — влить на GitHub (браузер), отмена программой", () => {
    const a = accepted(cliRevertOpenOf([row({ ciStatus: "passed" })], null, true))
    expect(a).toMatchObject({ kind: "decision", who: "browser-only" })
    expect(bare(a)).toEqual([`osina task revert-cancel ${TASK}`])
  })

  it("проверки упали — как карточка веба «проверки PR отката упали»: на GitHub или отменить", () => {
    const a = accepted(cliRevertOpenOf([row({ ciStatus: "failed" })], null, false))
    expect(a).toMatchObject({ kind: "decision", who: "browser-only" })
    expect(a.summary).toContain("checks of the revert PR #3 failed")
    expect(bare(a)).toEqual([`osina task revert-cancel ${TASK}`])
  })

  it("PR отката не открылся — повторить или отменить (агент может сам)", () => {
    const a = accepted(cliRevertOpenOf([row({ reviewStatus: "pending_publish", number: null })], null, false), "work")
    expect(a).toMatchObject({ kind: "failure", who: "agent", requiredLevel: "work" })
    expect(bare(a)).toEqual([`osina task revert ${TASK} --retry`, `osina task revert-cancel ${TASK}`])
  })

  it("новый ход ПОКА идёт — работа, откат подождёт", () => {
    const a = cliAttentionOf(facts({ revertOpen: cliRevertOpenOf([row({ ciStatus: "passed" })], null, false) }), "decisions", WEB)
    expect(a.kind).toBe("working")
  })

  it("состояние отката меняет отпечаток: «проверки идут» и «готов» — разные решения", () => {
    const one = accepted(cliRevertOpenOf([row()], null, false))
    const two = accepted(cliRevertOpenOf([row({ ciStatus: "passed" })], null, false))
    expect(one.expect).not.toBe(two.expect)
  })
})

describe("откат влит (Д23): «Вернуть Менеджеру» рядом с «Закрыть»", () => {
  it("decide — task return с текстом про откат и task revert-close", () => {
    const a = cliAttentionOf(facts({ revertPending: true, run: idleRun({ status: "done" }) }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "decision", who: "human-decision" })
    expect(bare(a)).toEqual([
      `osina task return ${TASK} "This task's merge was reverted: the task's code is no longer in the merge branch. A new round from the merge branch is needed."`,
      `osina task revert-close ${TASK}`,
    ])
    expect(a.nextDecide.every((x) => x.who === "human-decision" && x.level === "decisions")).toBe(true)
  })
})

describe("остановка человеком (Д20) — не сбой", () => {
  it("ход Ассистента остановлен — reply, агент, продолжить репликой; причины сбоя нет", () => {
    const chat = { kind: "failed", seq: 6, createdAt: "2026-12-07T10:06:00Z", stageKind: "assistant", reason: "ClaudeCodeRunError: claude-code run stopped by user" } as const
    const a = cliAttentionOf(facts({ run: idleRun({ status: "idle", chat, stoppedByHuman: true }) }), "work", WEB)
    expect(a).toMatchObject({ kind: "reply", who: "agent", detail: null })
    expect(a.summary).toContain("stopped by a person")
    expect(a.summary).not.toMatch(/fail/i)
    expect(bare(a)).toEqual([`osina task say ${TASK} "<what to do next>"`])
    // Без отметки остановки тот же хвост — сбой, как раньше.
    expect(cliAttentionOf(facts({ run: idleRun({ status: "idle", chat }) }), "work", WEB).kind).toBe("failure")
  })

  it("стадия конвейера остановлена (Разработчик) — reply: написать или повторить шаг, а не карточка сбоя", () => {
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "failed", stoppedByHuman: true }), triage: { card: null, startable: true } }), "work", WEB)
    expect(a).toMatchObject({ kind: "reply", who: "agent" })
    expect(bare(a)).toEqual([`osina task say ${TASK} "<what to do next>"`, `osina failure retry ${TASK}`])
    expect(cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "failed" }), triage: { card: null, startable: true } }), "work", WEB).kind).toBe("failure")
  })

  it("остановленный прогон без хвоста разговора (простаивает) — тоже «остановлено», не «неизвестно»", () => {
    const a = cliAttentionOf(facts({ run: idleRun({ status: "idle", stoppedByHuman: true }) }), "work", WEB)
    expect(a.kind).toBe("reply")
  })
})

describe("живой проход r14: повтор упавшего шага, честный текст сбоя, зависший ход, решение человека", () => {
  // Карточка упавшей проверки — как её пишет сервер (срез 3): «чья проблема» без кнопок и без модели.
  const checkCard = (stepKind: TriageCardRef["stepKind"], over: Partial<TriageCardRef> = {}): TriageCardRef =>
    triage({ stepKind, owner: "unknown", retry: "as_is", action: "none", source: "no_model", code: null, buttons: [], summary: null, ...over })

  it("Д25/Д26: упали AQA — сбой, повтор той же проверки (task.aqa, ключ «работа»), честный текст без «ключей и браузера»", () => {
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "failed" }), triage: { card: checkCard("aqa"), startable: false }, failedCheck: "aqa" }), "work", WEB)
    expect(a).toMatchObject({ kind: "failure", who: "agent", requiredLevel: "work", retryVia: "task.aqa", refs: { triageId: "t9" } })
    expect(a.summary).toBe("Failure at the “AQA autotests” step: the step failed, the cause is not determined (the signal is on Osina's side); retry the step")
    expect(a.summary).not.toMatch(/browser|key or access/)
    expect(bare(a)).toEqual([`osina failure retry ${TASK}`])
    expect(a.nextDecide[0]).toMatchObject({ who: "agent", level: "work" })
  })

  it.each([
    ["qa", null, "task.qa"],
    ["aqa", null, "task.aqa"],
    ["preview_lift", "aqa", "task.aqa"],
    ["preview_lift", "qa", "task.qa"],
    ["preview_lift", null, "task.qa"],
    ["generic", null, "failure.retry"],
    ["coder", null, "task.run"],
    ["pm", null, "task.run"],
  ] as const)("Д25: шаг %s (проверка прогона %s) повторяется ручкой %s — как кнопка веба", (stepKind, check, via) => {
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "failed" }), triage: { card: checkCard(stepKind), startable: false }, failedCheck: check }), "work", WEB)
    expect(a.retryVia).toBe(via)
  })

  it("Д25: разбор выключен или карточки нет — проверка прогона всё равно повторяется своей ручкой", () => {
    const off = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "failed" }), triage: null, failedCheck: "aqa" }), "work", WEB)
    expect(off).toMatchObject({ kind: "failure", retryVia: "task.aqa", who: "agent" })
    expect(off.summary).toContain("“AQA autotests”")
    const none = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "failed" }), triage: { card: null, startable: false }, failedCheck: "qa" }), "work", WEB)
    expect(none.retryVia).toBe("task.qa")
    // Не проверка — прежний «Повторить».
    expect(cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "failed" }), triage: null }), "work", WEB).retryVia).toBe("task.run")
  })

  it("Д25: остановленная проверка повторяется запуском той же проверки", () => {
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "failed", stoppedByHuman: true }), failedCheck: "aqa" }), "work", WEB)
    expect(a).toMatchObject({ kind: "reply", retryVia: "task.aqa" })
  })

  it("Д25 (r9): упал ход Ассистента — повтор только репликой (retryVia task.say)", () => {
    const chat = { kind: "failed", seq: 6, createdAt: "2026-12-07T10:06:00Z", stageKind: "assistant", reason: null } as const
    expect(cliAttentionOf(facts({ run: idleRun({ status: "idle", chat }) }), "work", WEB).retryVia).toBe("task.say")
  })

  it("Д26: «повтор не поможет» без кнопок — нужен человек в браузере, но причина названа своими словами", () => {
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "failed" }), triage: { card: checkCard("qa", { owner: "stand_admin", retry: "no" }), startable: false } }), "work", WEB)
    expect(a).toMatchObject({ kind: "needs-browser", who: "browser-only", retryVia: null })
    expect(a.summary).toBe("Failure at the “QA check” step: it waits for the Osina server administrator, not for the task; a retry would most likely fail the same way, so a person decides in the browser")
  })

  it("Д26: «повторить после» без кнопок — время повтора в итоге", () => {
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "failed" }), triage: { card: checkCard("aqa", { owner: "external", retry: "after", resetsAt: "2026-12-10T15:00:00Z" }), startable: false } }), "work", WEB)
    expect(a.summary).toBe("Failure at the “AQA autotests” step: the project owner's key or service; retry the step after 2026-12-10T15:00:00Z")
  })

  it("Д26: главная кнопка — «открыть ключ»: итог говорит, что нужен рабочий ключ файлом, а потом повтор", () => {
    const a = cliAttentionOf(facts({ run: idleRun({ status: "failed" }), triage: { card: triage({ buttons: ["open_project_key"] }), startable: false } }), "work", WEB)
    expect(a.summary).toBe("Failure at the “Developer work” step: a key needs fixing; the person gives a working key as a file, then retry the step")
  })

  it("Д27: ход Ассистента «идёт» дольше срока хода — сбой «вероятно, завис»: остановить и написать снова (ключ «работа»)", () => {
    const run = idleRun({ status: "idle", liveStage: "assistant", liveStageOverdue: true })
    const a = cliAttentionOf(facts({ run }), "work", WEB)
    expect(a).toMatchObject({ kind: "failure", who: "agent", requiredLevel: "work" })
    expect(a.summary).toBe("The Assistant's turn has been running longer than the turn limit (30 min); it is probably stuck. Stop it, then write the last message again")
    expect(bare(a)).toEqual([`osina task stop ${TASK}`, `osina task say ${TASK} "<your last message again>"`])
    // В пределах срока — «идёт работа», как раньше.
    expect(cliAttentionOf(facts({ run: idleRun({ status: "idle", liveStage: "assistant" }) }), "work", WEB).kind).toBe("working")
  })

  it("Д28а: решение человека ключу «работа» — команды отдельно, текстом для человека; в nextDecide их нет", () => {
    const f = facts({ run: idleRun({ status: "done" }), openCards: [card("gate-request", 43, { gateNo: 1, contractId: "c1" })] })
    const work = cliAttentionOf(f, "work", WEB)
    expect(work.nextDecide).toEqual([])
    expect(work.nextDecideWithheld).toEqual({ reason: "key-too-low", requiredLevel: "decisions", humanDecision: true })
    expect((work.nextDecideForPerson ?? []).map((x) => [x.command.replace(/ --expect \S+/, ""), x.who, x.level])).toEqual([
      [`osina contract return ${TASK} "<comments>"`, "key-too-low", "decisions"],
      [`osina contract approve ${TASK}`, "key-too-low", "decisions"],
    ])
    // Команда для человека — с отпечатком, как у ключа «решения».
    expect(work.nextDecideForPerson?.[0]?.command).toContain(`--expect ${work.expect}`)
    expect(cliAttentionOf(f, "decisions", WEB).nextDecideForPerson).toEqual([])
  })
})

describe("живой проход r20: Гейт 4, покрытие и PR тестов", () => {
  const gate4 = (over: Partial<CliAttentionFacts> = {}, payload: Record<string, unknown> = {}) =>
    cliAttentionOf(facts({ mode: "task", run: idleRun(), openCards: [card("gate-request", 43, { gateNo: 4, contractId: "c1", ...payload })], ...over }), "decisions", WEB)

  it("E2: покрытие ниже полного — строка «autotest coverage: N of M», чтение покрытия; решения по критериям — task coverage decide", () => {
    const a = gate4({ gate4Coverage: { covered: 0, total: 4, undecided: 4 } })
    expect(a).toMatchObject({ kind: "gate", gateNo: 4 })
    expect(a.summary).toBe(
      "Gate 4: compare the result with the contract and accept the task; autotest coverage: 0 of 4 criteria; uncovered criteria can be left as is or promised “I will do…”: osina task coverage decide",
    )
    expect(a.nextRead).toContain(`osina task coverage view ${TASK}`)
    expect(bare(a)).toEqual([
      `osina task coverage decide ${TASK} --criterion <id> --leave`,
      `osina task coverage decide ${TASK} --criterion <id> --will-do "<what you will do>"`,
      `osina task return ${TASK} "<what did not match>"`,
      `osina task approve ${TASK}`,
    ])
    // Решения приняты — команд покрытия нет.
    expect(bare(gate4({ gate4Coverage: { covered: 1, total: 3, undecided: 0 } }))).toEqual([`osina task return ${TASK} "<what did not match>"`, `osina task approve ${TASK}`])
  })

  it("E2: всё покрыто или решения уже приняты — без лишних строк", () => {
    expect(gate4({ gate4Coverage: { covered: 4, total: 4, undecided: 0 } }).summary).toBe("Gate 4: compare the result with the contract and accept the task")
    const decided = gate4({ gate4Coverage: { covered: 1, total: 3, undecided: 0 } })
    expect(decided.summary).toBe("Gate 4: compare the result with the contract and accept the task; autotest coverage: 1 of 3 criteria")
  })

  it("живой прогон 15.12: непокрытое в основном «не распознано» — строка говорит, что тесты прошли, а вывод не поимённый", () => {
    const a = gate4({ gate4Coverage: { covered: 0, total: 7, undecided: 7, unrecognized: 7 } })
    expect(a.summary).toBe(
      "Gate 4: compare the result with the contract and accept the task; autotest coverage not confirmed (0 of 7 criteria): the tests ran green, but the project's test command does not show which tests passed, so no tests PR is opened — check the criteria yourself; uncovered criteria can be left as is or promised “I will do…”: osina task coverage decide",
    )
    // Меньшинство «не распознано» — прежняя строка «N of M».
    expect(gate4({ gate4Coverage: { covered: 1, total: 5, undecided: 0, unrecognized: 2 } }).summary).toBe(
      "Gate 4: compare the result with the contract and accept the task; autotest coverage: 1 of 5 criteria",
    )
    // Всё покрыто — строки нет, сколько бы ни пришло в поле.
    expect(gate4({ gate4Coverage: { covered: 3, total: 3, undecided: 0, unrecognized: 0 } }).summary).toBe(
      "Gate 4: compare the result with the contract and accept the task",
    )
  })

  it("E2: AQA не дала вердикта — как «Запустить AQA заново» веба: task aqa первой командой («работа»)", () => {
    const a = gate4({}, { noVerdict: true })
    expect(a.summary).toContain("AQA gave no verdict on the criteria")
    expect(bare(a)[0]).toBe(`osina task aqa ${TASK}`)
    expect(a.requiredLevel).toBe("work")
  })

  it("E1: красные проверки PR тестов до вливания кода — ожидаемо, говорится на Гейте 4", () => {
    const a = gate4({ testsPrRedBeforeCode: true })
    expect(a.summary).toContain("the tests PR checks are red because the task's code is not merged yet — expected")
    expect(bare(a)).toEqual([`osina task return ${TASK} "<what did not match>"`, `osina task approve ${TASK}`])
  })

  it("E1: код влит, проверки PR тестов посчитаны по прежней основной ветке — система подтягивает ветку тестов, ждать", () => {
    const a = cliAttentionOf(
      facts({ mode: "task", closedAs: "accepted", run: idleRun({ status: "done" }), acceptedTail: { kind: "tests", state: "ci_refreshing", actions: [] } }),
      "decisions",
      WEB,
    )
    expect(a).toMatchObject({ kind: "working", who: null })
    expect(a.nextRead).toEqual([`osina task wait ${TASK}`])
    expect(a.summary).toContain("refreshes the tests PR from the new main")
  })

  it("E1: проверки PR тестов красные, а кода ещё нет — честно «ожидаемо», рядом только «закрыть»", () => {
    const a = cliAttentionOf(
      facts({ mode: "task", closedAs: "accepted", run: idleRun({ status: "done" }), acceptedTail: { kind: "tests", state: "ci_before_code", actions: ["task.tests-pr.close"] } }),
      "decisions",
      WEB,
    )
    expect(a.summary).toContain("that is expected")
    expect(bare(a)).toEqual([`osina task tests-pr close ${TASK}`])
  })

  it("E1: система уже влила PR кода, монитор ещё не увидел — ждать, «Влить» не предлагается", () => {
    const a = cliAttentionOf(
      facts({ mode: "task", closedAs: "accepted", run: idleRun({ status: "done" }), acceptedTail: { kind: "unmerged", prId: "pr1", ciRed: false, conflict: false, mergedBySystem: true } }),
      "decisions",
      WEB,
    )
    expect(a).toMatchObject({ kind: "working", refs: { prId: "pr1" } })
    expect(a.nextDecide).toEqual([])
  })

  it("E3: между двумя заходами AQA (прогон идёт, стадии нет) открытая карточка Гейта 4 не будит человека", () => {
    const between = gate4({ run: idleRun({ status: "running", liveStage: null }) })
    expect(between.kind).toBe("working")
    expect(between.alsoWaiting).toEqual([{ kind: "gate", gateNo: 4, messageSeq: 43, runId: RUN }])
    expect(gate4({ run: idleRun({ status: "queued", liveStage: null }) }).kind).toBe("working")
    // Прогон остановился — Гейт 4 снова ждёт человека.
    expect(gate4({ run: idleRun({ status: "done" }) })).toMatchObject({ kind: "gate", gateNo: 4 })
  })

  it("E3: другие гейты по-прежнему ждут человека и при прогоне без стадии (правило только для Гейта 4)", () => {
    const a = cliAttentionOf(facts({ mode: "task", run: idleRun({ status: "running", liveStage: null }), openCards: [card("gate-request", 43, { gateNo: 1, contractId: "c1" })] }), "decisions", WEB)
    expect(a).toMatchObject({ kind: "gate", gateNo: 1 })
  })
})
