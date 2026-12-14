import { describe, expect, it } from "vitest"
import {
  TRIAGE_ACTIONS,
  TRIAGE_OWNERS,
  TRIAGE_RETRIES,
  TRIAGE_STEP_KINDS,
  isCheckTriageStep,
  decodeTriageVerdictEnvelope,
  failedTriageButtons,
  genericButtons,
  isTriageCardRef,
  triageAdminSees,
  triageButtons,
  type TriageButton,
} from "./failure-triage.js"

/**
 * ТАБЛИЦА КНОПОК КАРТОЧКИ «ЧТО СЛУЧИЛОСЬ» (план `step-failure-triage`, срез 0).
 *
 * Для читателя-аналитика. Кнопки выбирает сервер по вердикту — эта таблица.
 * Проверяется не каждая клетка, а правила, которые нельзя нарушить: у ошибки
 * самой системы нет «Закрыть без принятия»; Менеджер не получает «Повторить с
 * указанием» до среза 3 (его повтор указания не принимает — текст пропал бы);
 * в способе «Проверяю сам» кнопки прежние.
 */

const all = (fn: (b: readonly TriageButton[], input: Parameters<typeof triageButtons>[0]) => void) => {
  for (const owner of TRIAGE_OWNERS)
    for (const retry of TRIAGE_RETRIES)
      for (const action of TRIAGE_ACTIONS)
        for (const stepKind of TRIAGE_STEP_KINDS)
          for (const checkMode of [null, "ours", "self_check"])
            for (const repeated of [false, true]) {
              const input = { owner, retry, action, stepKind, checkMode, repeated }
              fn(triageButtons(input), input)
            }
}

describe("triageButtons — закрытая таблица кнопок", () => {
  it("у ошибки самой системы нет «Закрыть без принятия» (вне способа «Проверяю сам»)", () => {
    all((buttons, input) => {
      if (input.owner === "system" && input.checkMode !== "self_check") expect(buttons).not.toContain("close_no_accept")
    })
  })

  it("срез 3: шаги проверки не кладут своих кнопок — у их карточки кнопки прежние", () => {
    all((buttons, input) => {
      if (input.stepKind === "qa" || input.stepKind === "aqa" || input.stepKind === "preview_lift") expect(buttons).toEqual([])
    })
    for (const stepKind of ["qa", "aqa", "preview_lift"] as const)
      expect(failedTriageButtons({ stepKind, checkMode: null, canRetryTriage: true })).toEqual([])
  })

  it("срез 3: Менеджер получает «Повторить с указанием» — его повтор кладёт указание в задание", () => {
    const base = { owner: "unknown", retry: "as_is", action: "none", checkMode: null, repeated: false } as const
    expect(triageButtons({ ...base, stepKind: "pm" })).toEqual(["retry_as_is", "retry_with_text"])
  })

  it("способ «Проверяю сам» (Р-10): кнопки прежние — только «Закрыть без принятия»", () => {
    all((buttons, input) => {
      // Публикация (срез 4) — не повтор шага роли: «Повторить публикацию» есть и здесь.
      // Общая карточка кладёт кнопки своей таблицей (`genericButtons`).
      if (input.checkMode === "self_check" && !["qa", "aqa", "preview_lift", "publish", "generic"].includes(input.stepKind))
        expect(buttons).toEqual(["close_no_accept"])
    })
  })

  it("неизвестный сбой Разработчика: «Повторить как есть» и «Повторить с указанием»", () => {
    const base = { owner: "unknown", retry: "as_is", action: "none", checkMode: null, repeated: false } as const
    expect(triageButtons({ ...base, stepKind: "coder" })).toEqual(["retry_as_is", "retry_with_text"])
  })

  it("разовый сбой среды: «как есть»; повторился в круге — главной становится «с указанием»", () => {
    const base = { owner: "environment", retry: "as_is", action: "none", stepKind: "coder", checkMode: null } as const
    expect(triageButtons({ ...base, repeated: false })).toEqual(["retry_as_is"])
    expect(triageButtons({ ...base, repeated: true })).toEqual(["retry_with_text", "retry_as_is"])
  })

  it("ваш ключ: сперва туда, где ключ чинится, потом повтор; лимит — «Повторить после»", () => {
    const base = { owner: "external", stepKind: "coder", checkMode: null, repeated: false } as const
    expect(triageButtons({ ...base, retry: "as_is", action: "project_claude_key" })).toEqual(["open_project_key", "retry_as_is"])
    expect(triageButtons({ ...base, retry: "as_is", action: "personal_key" })).toEqual(["open_personal_key", "retry_as_is"])
    expect(triageButtons({ ...base, retry: "after", action: "none" })).toEqual(["retry_after"])
  })

  it("в работе задачи с готовой подсказкой: «с подсказкой» главная, «как есть» запасная", () => {
    expect(
      triageButtons({ owner: "task", retry: "with_hint", action: "none", stepKind: "reviewer", checkMode: null, repeated: false }),
    ).toEqual(["retry_with_hint", "retry_as_is"])
  })

  it("ждёт администратора стенда — «Повторить» остаётся (строка о сначала-администраторе — на экране)", () => {
    expect(
      triageButtons({ owner: "stand_admin", retry: "as_is", action: "none", stepKind: "coder", checkMode: null, repeated: false }),
    ).toEqual(["retry_as_is"])
  })

  it("у каждой клетки есть хотя бы одна кнопка, кроме «повтор не поможет» и проверок (у них свои)", () => {
    all((buttons, input) => {
      if (input.retry !== "no" && !isCheckTriageStep(input.stepKind) && input.stepKind !== "generic")
        expect(buttons.length).toBeGreaterThan(0)
    })
  })
})

describe("isTriageCardRef", () => {
  it("узнаёт карточку и отвергает чужую форму", () => {
    const card = {
      triageId: "t-1",
      code: null,
      owner: "unknown",
      retry: "as_is",
      action: "none",
      stepKind: "coder",
      source: "no_model",
      repeated: false,
      resetsAt: null,
      buttons: ["retry_as_is"],
    }
    expect(isTriageCardRef(card)).toBe(true)
    expect(isTriageCardRef({ ...card, owner: "someone" })).toBe(false)
    expect(isTriageCardRef({ ...card, buttons: ["open_github"] })).toBe(false)
    expect(isTriageCardRef(null)).toBe(false)
  })
})

describe("разбор моделью (срез 1)", () => {
  const dev = { owner: "task", retry: "with_hint", action: "none", stepKind: "coder", checkMode: null, repeated: false } as const

  it("подсказка разбора есть — главная кнопка «Починить по подсказке», дальше «Изменить подсказку» и «как есть»", () => {
    expect(triageButtons({ ...dev, hasHint: true })).toEqual(["triage_fix", "retry_with_hint", "retry_as_is"])
    expect(triageButtons(dev)).toEqual(["retry_with_hint", "retry_as_is"])
  })

  it("«Починить по подсказке» не достаётся ни проверкам, ни способу «Проверяю сам»", () => {
    all((_buttons, input) => {
      if (["qa", "aqa", "preview_lift"].includes(input.stepKind) || input.checkMode === "self_check")
        expect(triageButtons({ ...input, hasHint: true })).not.toContain("triage_fix")
    })
  })

  it("срез 3: подсказка разбора у Менеджера — «Починить по подсказке», как у Разработчика", () => {
    expect(triageButtons({ ...dev, stepKind: "pm", hasHint: true })).toEqual(["triage_fix", "retry_with_hint", "retry_as_is"])
  })

  it("совет «вернуть Менеджеру» добавляет кнопку, не дублируя её", () => {
    expect(triageButtons({ ...dev, owner: "unknown", retry: "as_is", action: "return_to_pm" })).toEqual([
      "retry_as_is",
      "retry_with_text",
      "return_to_pm",
    ])
    expect(triageButtons({ ...dev, owner: "system", retry: "as_is", action: "return_to_pm" })).toEqual([
      "retry_as_is",
      "return_to_pm",
    ])
  })

  it("«Разобраться не получилось»: «Разобраться ещё раз» — пока не нажимали", () => {
    expect(failedTriageButtons({ stepKind: "coder", checkMode: null, canRetryTriage: true })).toContain("triage_retry")
    expect(failedTriageButtons({ stepKind: "coder", checkMode: null, canRetryTriage: false })).not.toContain("triage_retry")
  })

  it("карточка среза 0 без полей разбора читается как раньше; разбор — со своими полями", () => {
    const old = {
      triageId: "t-1", code: null, owner: "unknown", retry: "as_is", action: "none",
      stepKind: "coder", source: "no_model", repeated: false, resetsAt: null, buttons: ["retry_as_is"],
    }
    expect(isTriageCardRef(old)).toBe(true)
    expect(isTriageCardRef({ ...old, source: "model", status: "running", buttons: [] })).toBe(true)
    expect(isTriageCardRef({ ...old, status: "thinking" })).toBe(false)
  })

  it("ответ модели: перечни строгие, длины — на усмотрение сервера", () => {
    const v = { owner: "task", retry: "as_is", confidence: "low", summary: "x".repeat(2000) }
    expect(decodeTriageVerdictEnvelope({ triage: v })._tag).toBe("Some")
    expect(decodeTriageVerdictEnvelope({ triage: { ...v, owner: "repo_owner" } })._tag).toBe("None")
  })
})

describe("публикация (срез 4)", () => {
  it("«Повторить публикацию» последней; перед ней — переход туда, где чинится ключ", () => {
    const base = { owner: "external", retry: "as_is", stepKind: "publish", checkMode: null, repeated: false } as const
    expect(triageButtons({ ...base, action: "project_github_key" })).toEqual(["open_github_access", "retry_publish"])
    expect(triageButtons({ ...base, action: "personal_key" })).toEqual(["open_personal_key", "retry_publish"])
    expect(triageButtons({ ...base, owner: "repo_owner", action: "none", checkMode: "self_check" })).toEqual(["retry_publish"])
    expect(failedTriageButtons({ stepKind: "publish", checkMode: null, canRetryTriage: true })).toEqual(["retry_publish"])
  })
})

/**
 * ОБЩАЯ КАРТОЧКА «ЧТО-ТО ПОШЛО НЕ ТАК» (план `failure-card-simple`, срез 1).
 * Правила: «Повторить шаг» — только там, где шаг повторяется отдельно
 * (Разработчик, Менеджер), иначе честное «Начать задачу заново»; «Поручить
 * Разработчику» — только если ему есть с чем работать; «Вернуть Менеджеру» —
 * всегда; в «Проверяю сам» повтора нет.
 */
describe("genericButtons — кнопки общей карточки", () => {
  it("упал Разработчик или Менеджер — «Повторить шаг», иначе «Начать задачу заново»", () => {
    for (const kind of ["coder", "reviewer", "pm"])
      expect(genericButtons({ stageKind: kind, canDeveloper: false, checkMode: null })).toEqual(["retry_as_is", "return_to_pm"])
    for (const kind of ["preview-lift", "conflict-resolver", null])
      expect(genericButtons({ stageKind: kind, canDeveloper: false, checkMode: null })).toEqual(["restart_task", "return_to_pm"])
  })

  it("«Поручить Разработчику» — только когда сервер разрешил; «Проверяю сам» — без повтора и без Разработчика", () => {
    expect(genericButtons({ stageKind: "qa", canDeveloper: true, checkMode: "ours" })).toEqual([
      "restart_task",
      "developer_investigate",
      "return_to_pm",
    ])
    expect(genericButtons({ stageKind: "coder", canDeveloper: true, checkMode: "self_check" })).toEqual([
      "close_no_accept",
      "return_to_pm",
    ])
  })

  it("таблица разбора общей карточке кнопок не кладёт — их кладёт её собственная таблица", () => {
    for (const owner of TRIAGE_OWNERS)
      expect(triageButtons({ owner, retry: "as_is", action: "none", stepKind: "generic", checkMode: null, repeated: false })).toEqual([])
  })
})

describe("triageAdminSees — когда «сигнал у нас» правда", () => {
  it("система, стенд, причина не определена или модель не уверена — видит администратор", () => {
    expect(triageAdminSees({ owner: "system" })).toBe(true)
    expect(triageAdminSees({ owner: "stand_admin" })).toBe(true)
    expect(triageAdminSees({ owner: "unknown" })).toBe(true)
    expect(triageAdminSees({ owner: "task", confidence: "low" })).toBe(true)
  })
  it("уверенный вердикт о проекте, ключе человека или его решении — нет", () => {
    for (const owner of ["task", "external", "human", "repo_owner", "environment"] as const) {
      expect(triageAdminSees({ owner })).toBe(false)
      expect(triageAdminSees({ owner, confidence: "high" })).toBe(false)
    }
  })
})
