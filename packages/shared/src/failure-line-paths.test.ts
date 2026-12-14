import { describe, expect, it } from "vitest"
import { FAILURE_LINE_PATHS, INFO_NOTE_KEYS, failureLinePathOf } from "./failure-line-paths.js"

/**
 * ПУТЬ У СТРОКИ СБОЯ (план `failure-card-simple`, срез 1). Имя фразы не может
 * быть одновременно «о ходе работы» и «сбоем»; строка без имени и с незнакомым
 * именем не остаётся тупиком.
 */
describe("failureLinePathOf", () => {
  it("ни одно имя не числится и в сбоях, и в ходе работы", () => {
    for (const key of Object.keys(FAILURE_LINE_PATHS)) expect(INFO_NOTE_KEYS.has(key)).toBe(false)
  })
  it("без имени: ошибка — общая карточка, предупреждение — пояснение", () => {
    expect(failureLinePathOf(null, "error")).toBe("generic")
    expect(failureLinePathOf(null, "warn")).toBe("advisory")
  })
  it("незнакомое имя — общая карточка; известное — своё", () => {
    expect(failureLinePathOf("somethingNew", "error")).toBe("generic")
    expect(failureLinePathOf("budgetPaused", "warn")).toBe("own_card")
    expect(failureLinePathOf("previewStaleRestart", "warn")).toBe("advisory")
    expect(failureLinePathOf("publishFailedStageTokenRejected", "error")).toBe("triage")
    expect(failureLinePathOf("stageStarted", "warn")).toBe("advisory")
  })
})
