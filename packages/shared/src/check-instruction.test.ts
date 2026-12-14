import { describe, expect, it } from "vitest"
import {
  currentInstructionFields,
  fieldsForKind,
  missingInstructionSections,
  sectionsOfKind,
  type InstructionProgram,
  parseDatabaseChoice,
  parseProgramInstructionFields,
} from "./check-instruction.js"

const PROGRAMS = [
  { id: "api", name: "api", kind: "backend" as const },
  { id: "web", name: "web", kind: "web" as const },
  { id: "and", name: "mobile", kind: "android" as const },
  { id: "bot", name: "bot", kind: "other" as const },
]

describe("missingInstructionSections — что ещё не заполнено", () => {
  it("пустая инструкция: все разделы всех программ, кроме мобильных", () => {
    expect(missingInstructionSections([], PROGRAMS)).toEqual([
      { programId: "api", name: "api", kind: "backend", missing: ["run", "database"] },
      { programId: "web", name: "web", kind: "web", missing: ["run", "loginPath"] },
      { programId: "bot", name: "bot", kind: "other", missing: ["run"] },
    ])
  })

  it("заполненное в черновике (или в подтверждённом без черновика) — не спрашивается", () => {
    const missing = missingInstructionSections(
      [
        { programId: "api", confirmed: { run: "old" }, draft: { run: "docker compose up api", database: { kind: "launch" } } },
        { programId: "web", confirmed: null, draft: { loginPath: "/admin" } },
        { programId: "bot", confirmed: { run: "node bot.js" }, draft: null },
      ],
      PROGRAMS,
    )
    expect(missing).toEqual([{ programId: "web", name: "web", kind: "web", missing: ["run"] }])
  })
})

describe("выбор базы — только имя доступа или «при запуске»", () => {
  it("принимает имя и launch", () => {
    expect(parseDatabaseChoice("DATABASE_URL")).toEqual({ kind: "credential", name: "DATABASE_URL" })
    expect(parseDatabaseChoice("launch")).toEqual({ kind: "launch" })
    expect(parseDatabaseChoice({ kind: "credential", name: "PG_URL" })).toEqual({ kind: "credential", name: "PG_URL" })
  })

  it("значение вместо имени — не выбор", () => {
    expect(parseDatabaseChoice("postgres://user:pw@db.example.com:5432/shop")).toBeNull()
    expect(parseDatabaseChoice({ kind: "credential", name: "postgres://u:p@h/db" })).toBeNull()
    expect(parseDatabaseChoice("database_url")).toBeNull()
    expect(parseDatabaseChoice(42)).toBeNull()
  })
})

describe("чтение и тип программы", () => {
  it("мусор в теле — пусто; лишний раздел для типа отбрасывается", () => {
    expect(parseProgramInstructionFields("x")).toEqual({})
    const fields = parseProgramInstructionFields({ run: "  a   b ", database: "postgres://u:p@h/x", loginPath: "/in" })
    expect(fields).toEqual({ run: "a b", loginPath: "/in" })
    expect(fieldsForKind(fields, "backend")).toEqual({ run: "a b" })
    expect(currentInstructionFields({ programId: "x", confirmed: { run: "old", loginPath: "/a" }, draft: { run: "new" } })).toEqual({ run: "new" })
    expect(currentInstructionFields({ programId: "x", confirmed: { run: "old" }, draft: null })).toEqual({ run: "old" })
  })
})

describe("программа «Автотесты» (ALL-66) — разделов нет, чтение не падает", () => {
  // Строка из базы: тип 'tests' приходит текстом, как у читателя таблицы.
  const fromDb: InstructionProgram[] = JSON.parse(
    '[{"id":"t","name":"Автотесты","kind":"tests"},{"id":"api","name":"api","kind":"backend"}]',
  )

  it("у неизвестного типа разделов нет", () => {
    expect(sectionsOfKind("tests")).toEqual([])
    expect(sectionsOfKind("toString")).toEqual([])
    expect(sectionsOfKind("web")).toEqual(["run", "loginPath"])
  })

  it("missingInstructionSections не падает и не спрашивает об автотестах", () => {
    expect(missingInstructionSections([], fromDb)).toEqual([
      { programId: "api", name: "api", kind: "backend", missing: ["run", "database"] },
    ])
  })

  it("fieldsForKind для автотестов — пусто", () => {
    expect(fieldsForKind({ run: "npm test" }, fromDb[0]!.kind)).toEqual({})
  })
})
