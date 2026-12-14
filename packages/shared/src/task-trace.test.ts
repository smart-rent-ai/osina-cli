import { describe, expect, it } from "vitest"
import { githubPrNumberOf, mentionsTaskKey, parseTaskTrace, pickTaskTrace, type TracePrCandidate } from "./task-trace.js"

const pr = (over: Partial<TracePrCandidate>): TracePrCandidate => ({
  number: 1,
  title: "что-то",
  url: "https://github.com/o/r/pull/1",
  state: "merged",
  at: "2026-10-01T10:00:00Z",
  via: "github",
  ...over,
})

describe("mentionsTaskKey — номер задачи в тексте", () => {
  it("находит номер в заголовке, ветке и скобках без учёта регистра", () => {
    expect(mentionsTaskKey("feat: ALL-9 экспорт", "ALL-9")).toBe(true)
    expect(mentionsTaskKey("all-9-export", "ALL-9")).toBe(true)
    expect(mentionsTaskKey("[ALL-9] fix", "ALL-9")).toBe(true)
    expect(mentionsTaskKey("ALL-9", "ALL-9")).toBe(true)
  })
  it("другой номер — не совпадение", () => {
    expect(mentionsTaskKey("ALL-90 другое", "ALL-9")).toBe(false)
    expect(mentionsTaskKey("XALL-9", "ALL-9")).toBe(false)
    expect(mentionsTaskKey("ALL-8", "ALL-9")).toBe(false)
  })
  it("не похожий на номер ключ не ищется", () => {
    expect(mentionsTaskKey("fix", "fix")).toBe(false)
    expect(mentionsTaskKey("anything", "")).toBe(false)
  })
})

describe("pickTaskTrace — самый весомый след", () => {
  it("влитый PR из вложения Linear важнее совпадения имени в GitHub", () => {
    const t = pickTaskTrace(
      "ALL-9",
      [pr({ number: 5, title: "ALL-9 экспорт", via: "github" }), pr({ number: 7, title: "Экспорт отчётов", via: "linear" })],
      [],
    )
    expect(t).toMatchObject({ kind: "pr", state: "merged", number: 7, via: "linear" })
  })
  it("PR из GitHub без номера задачи в заголовке и ветке — не след", () => {
    expect(pickTaskTrace("ALL-9", [pr({ title: "Экспорт", branch: "feature/export" })], [])).toBeNull()
    expect(pickTaskTrace("ALL-9", [pr({ title: "Экспорт", branch: "all-9-export" })], [])).toMatchObject({ number: 1 })
  })
  it("закрытый без вливания PR — не след; коммит основной ветки важнее открытого PR", () => {
    const t = pickTaskTrace(
      "ALL-9",
      [pr({ number: 3, title: "ALL-9", state: "closed" }), pr({ number: 4, title: "ALL-9 wip", state: "open" })],
      [{ sha: "abcdef1234567", message: "ALL-9: экспорт\n\nподробности", url: "https://github.com/o/r/commit/abcdef1", at: null }],
    )
    expect(t).toEqual({
      kind: "commit",
      state: "on_main",
      via: "github",
      sha: "abcdef1",
      title: "ALL-9: экспорт",
      url: "https://github.com/o/r/commit/abcdef1",
      at: null,
    })
  })
  it("остался только открытый PR — он; ничего — null", () => {
    expect(pickTaskTrace("ALL-9", [pr({ title: "ALL-9", state: "open" })], [])).toMatchObject({ state: "open" })
    expect(pickTaskTrace("ALL-9", [], [])).toBeNull()
  })
  it("среди равных — более свежий; адрес не https — пустой", () => {
    const t = pickTaskTrace(
      "ALL-9",
      [
        pr({ number: 1, title: "ALL-9 a", at: "2026-09-01T00:00:00Z" }),
        pr({ number: 2, title: "ALL-9 b", at: "2026-10-01T00:00:00Z", url: "javascript:alert(1)" }),
      ],
      [],
    )
    expect(t).toMatchObject({ number: 2, url: "" })
  })
})

describe("parseTaskTrace и githubPrNumberOf", () => {
  it("разбирает сохранённый след и отбрасывает мусор", () => {
    expect(parseTaskTrace({ kind: "pr", state: "merged", via: "linear", number: 3, title: "x", url: "https://a", at: null })).toEqual({
      kind: "pr", state: "merged", via: "linear", number: 3, title: "x", url: "https://a", at: null,
    })
    expect(parseTaskTrace({ kind: "pr", state: "weird", via: "linear", title: "x", url: "u" })).toBeNull()
    expect(parseTaskTrace(null)).toBeNull()
  })
  it("номер PR из адреса GitHub", () => {
    expect(githubPrNumberOf("https://github.com/o/r/pull/42")).toBe(42)
    expect(githubPrNumberOf("https://github.com/o/r/pull/42/files")).toBe(42)
    expect(githubPrNumberOf("https://gitlab.com/o/r/-/merge_requests/3")).toBeNull()
  })
})
