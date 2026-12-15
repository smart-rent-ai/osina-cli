/**
 * ЯЗЫК ПРОГРАММЫ — ТОЛЬКО АНГЛИЙСКИЙ (ALL-73, решение заказчика 09.12.2026).
 *
 * Страж: в том, что видит человек в терминале или агент, нет кириллицы —
 *  - в строках исходников программы (`src/*.ts` вне тестов; комментарии не в счёт);
 *  - в строках shared, из которых собираются тексты программы и ответы
 *    сервера ключу («что задаче нужно», отказы прослойки прав, проверки вида
 *    ответа, английская пара таблицы действий);
 *  - в собранной справке всех команд (`--help --all`), справке групп, общей
 *    справке, `osina guide`, справочнике `docs/osina-cli-commands.md`;
 *  - в таблицах кодов отказов и кодов завершения.
 *
 * Чужой текст (лента, вопросы Менеджера, названия задач) — данные, а не
 * интерфейс: он приходит от сервера на языке задачи и здесь не проверяется.
 *
 * Исключения — поимённо, с причиной. Новая строка с кириллицей вне списка —
 * страж красный.
 */
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { CLI_ERROR_CODES, CLI_EXIT_MEANING } from "@self/shared"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { GUIDE_TEXT } from "./guide.js"
import { commandHelp, groupHelp, groupsOf, topHelp } from "./help.js"
import { commandsReference, errorCodesTable, exitCodesTable } from "./reference.js"
import { allCommands } from "./run.js"
import { SERVICE_COMMANDS } from "./service.js"

const CYRILLIC = /[А-Яа-яЁё]/
const here = dirname(fileURLToPath(import.meta.url))
const shared = join(here, "../../shared/src")

/**
 * Строки с кириллицей, которые остаются намеренно: это не текст для человека,
 * а логика, которая узнаёт русские слова во входе.
 */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  // Слова конвейера по-русски в тексте задачи поднимают уровень до «полного»
  // (`mentionsPipelineExplicitly`): программа и сервер должны их узнавать.
  "shared/cli-key-rules.ts": ['"автопилот"', '"пайплайн"'],
}

/** Строковые литералы файла с кириллицей (вне комментариев). */
const cyrillicLiterals = (file: string): string[] => {
  const src = readFileSync(file, "utf8")
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (n: ts.Node): void => {
    // Ключ записи (`"русский текст": "English"` в cli-surface-en.ts) — не вывод, а адрес русской пары.
    const isKey = n.parent !== undefined && ts.isPropertyAssignment(n.parent) && n.parent.name === n
    if (!isKey && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n) || n.kind === ts.SyntaxKind.RegularExpressionLiteral)) {
      if (CYRILLIC.test(n.getText())) {
        found.push(n.getText())
        return
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return found
}

const isTestFile = (f: string): boolean => f.endsWith(".test.ts") || f === "test-helpers.ts" || f === "test-network-guard.ts"

const PROGRAM_FILES = readdirSync(here).filter((f) => f.endsWith(".ts") && !isTestFile(f))

/** Файлы shared, из которых собираются тексты программы и ответы сервера ключу. */
const SHARED_FILES = [
  "cli-attention.ts",
  "cli-key-rules.ts",
  "cli-read-checks.ts",
  "cli-gate-checks.ts",
  "cli-write-contract.ts",
  "cli-decision-checks.ts",
  "cli-release.ts",
  "cli-surface-en.ts",
  // Английский словарь служебных записей ленты: его фразы сервер отдаёт ключу (живой проход 10.12, Д4).
  "feed-notes-en.ts",
  // Какой ключ GitHub просить у человека: перечень прав для программы и таблицы кодов (живой проход 15.12).
  "github-token-rights.ts",
]

const offenders = (label: string, file: string): string[] =>
  cyrillicLiterals(file)
    .filter((t) => !(ALLOWED[label] ?? []).includes(t))
    .map((t) => `${label}: ${t.slice(0, 160)}`)

describe("язык программы — только английский", () => {
  it("в строках исходников программы нет кириллицы (комментарии не в счёт)", () => {
    expect(PROGRAM_FILES.length).toBeGreaterThan(20)
    expect(PROGRAM_FILES.flatMap((f) => offenders(f, join(here, f)))).toEqual([])
  })

  it("в строках shared, из которых собираются тексты программы и ответы ключу, нет кириллицы", () => {
    expect(SHARED_FILES.flatMap((f) => offenders(`shared/${f}`, join(shared, f)))).toEqual([])
  })

  it("справка всех команд (--help --all), групп и общая, guide, справочник — без кириллицы", () => {
    const commands = allCommands()
    const serviceWords = new Set(SERVICE_COMMANDS.map((c) => c.words.join(" ")))
    const texts: [string, string][] = [
      ["osina --help --all", topHelp(commands, serviceWords, true)],
      ["osina --help", topHelp(commands, serviceWords, false)],
      ["osina guide", GUIDE_TEXT],
      ["docs/osina-cli-commands.md", commandsReference()],
      ...commands.flatMap((c): [string, string][] => [
        [`osina ${c.words.join(" ")} --help --all`, commandHelp(c, true)],
        [`osina ${c.words.join(" ")} --help`, commandHelp(c, false)],
      ]),
      ...groupsOf(commands).map((g): [string, string] => [`osina ${g} --help`, groupHelp([g], commands)]),
      ["osina x --help", groupHelp(["x"], commands)],
    ]
    const bad = texts.flatMap(([where, text]) => text.split("\n").filter((l) => CYRILLIC.test(l)).map((l) => `${where}: ${l}`))
    expect(bad).toEqual([])
  })

  it("таблицы кодов отказов и кодов завершения — без кириллицы", () => {
    expect(CYRILLIC.test(errorCodesTable())).toBe(false)
    expect(CYRILLIC.test(exitCodesTable())).toBe(false)
    const values = [
      ...Object.values(CLI_ERROR_CODES).flatMap((i) => [i.meaning, i.next]),
      ...Object.values(CLI_EXIT_MEANING).flatMap((m) => [m.title, m.agent]),
    ]
    expect(values.filter((v) => CYRILLIC.test(v))).toEqual([])
  })
})

// ── Собранная программа и скрипт установки (оценка 3, п. 13) ────────────

/** Значения строковых литералов файла с кириллицей (текст без кавычек и экранирования). */
const cyrillicValues = (file: string, src: string): string[] => {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (n: ts.Node): void => {
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && CYRILLIC.test(n.text)) found.push(n.text)
    else if (ts.isTemplateExpression(n)) {
      for (const part of [n.head.text, ...n.templateSpans.map((x) => x.literal.text)]) if (CYRILLIC.test(part)) found.push(part)
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return found
}

describe("собранный файл и install.sh — без кириллицы в тексте для человека", () => {
  it("dist/bundle/osina.mjs: кириллица только из русских данных таблицы shared (заголовки строк, ключи перевода), не в словах программы", () => {
    const bundle = join(here, "../dist/bundle/osina.mjs")
    let src: string
    try {
      src = readFileSync(bundle, "utf8")
    } catch {
      throw new Error(`Программа не собрана: ${bundle}. Соберите: pnpm --filter @self/cli build`)
    }
    // Русские данные таблицы (заголовки действий, условия, ключи перевода) живут в shared — их и разрешаем.
    const sharedFiles = readdirSync(shared).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    const known = new Set(sharedFiles.flatMap((f) => cyrillicValues(f, readFileSync(join(shared, f), "utf8"))))
    const bad = [...new Set(cyrillicValues("osina.mjs", src))].filter((t) => !known.has(t))
    expect(bad).toEqual([])
    // Проверка версии Node в начале файла — по-английски.
    expect(src.slice(0, 2000)).toContain("Node.js 22 or newer is required")
  })
})
