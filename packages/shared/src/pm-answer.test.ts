/**
 * Близнец сборки ответа на вопросы Менеджера (ALL-73, С5) совпадает с вебом:
 * те же примеры и те же ожидаемые строки, что в тесте веба
 * (`packages/web/src/components/pmQuestionCard.test.ts`), — и тест проверяет,
 * что эти строки в тесте веба по-прежнему стоят (поменяли веб — краснеет
 * здесь), а слова-связки совпадают со словарями веба.
 */
import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { QuestionItem } from "./domain.js"
import { PM_ANSWER_WORDS, pmAnswerComplete, pmBuildAnswerText, pmRecommendedDrafts, type PmAnswerDraft } from "./pm-answer.js"

/**
 * Веб лежит рядом только в монорепо; в публичном репозитории osina-cli (только
 * программа и общие правила) сверки с вебом пропускаются явно.
 */
const IN_MONOREPO = existsSync(new URL("../../web/src/", import.meta.url))
const webFile = (rel: string): string => readFileSync(new URL(`../../web/src/${rel}`, import.meta.url), "utf8")

/** Карточка из макета плана `pm-question-options` §3.1 — та же, что в тесте веба. */
const layoutItems: QuestionItem[] = [
  {
    question: "Где хранить данные проекта?",
    options: [
      { label: "Postgres", hint: "переживает перезапуск, нужен ещё один контейнер", recommended: true },
      { label: "Файлы на диске", hint: "проще и быстрее, данные теряются при пересоздании" },
    ],
  },
  {
    question: "Что закрыть входом по паролю?",
    multi: true,
    options: [
      { label: "Панель администратора", recommended: true },
      { label: "Публичные страницы", hint: "закроет сайт от читателей целиком" },
      { label: "Загрузку файлов" },
    ],
  },
  { question: "Адрес сервера, куда выкатывать?" },
]

/** Пример → ожидаемая реплика; каждая строка ожидания дословно есть в тесте веба. */
const SHARED_EXAMPLES: readonly { name: string; items: QuestionItem[]; drafts: PmAnswerDraft[]; locale: "ru" | "en"; expected: string }[] = [
  {
    name: "карточка из макета §3.1",
    items: layoutItems,
    drafts: [{ chosen: [0], own: "" }, { chosen: [0, 2], own: "" }, { chosen: [], own: "10.0.0.7" }],
    locale: "ru",
    expected:
      "Вопрос: Где хранить данные проекта? — выбрано: Postgres\n" +
      "Вопрос: Что закрыть входом по паролю? — выбрано: Панель администратора; Загрузку файлов\n" +
      "Вопрос: Адрес сервера, куда выкатывать? — свой ответ: 10.0.0.7",
  },
  {
    name: "вариант вместе со своим ответом",
    items: [layoutItems[0]!],
    drafts: [{ chosen: [0], own: "но с ежедневной копией" }],
    locale: "ru",
    expected: "Вопрос: Где хранить данные проекта? — выбрано: Postgres; свой ответ: но с ежедневной копией",
  },
  {
    name: "многострочный свой ответ",
    items: [{ question: "Что делать?" }],
    drafts: [{ chosen: [], own: "сначала одно,\nпотом   другое" }],
    locale: "ru",
    expected: "Вопрос: Что делать? — свой ответ: сначала одно, потом другое",
  },
  {
    name: "многострочный вопрос",
    items: [{ question: "Первая строка\n  вторая строка" }],
    drafts: [{ chosen: [], own: "да" }],
    locale: "ru",
    expected: "Вопрос: Первая строка вторая строка — свой ответ: да",
  },
  {
    name: "английская задача",
    items: [{ question: "Where should the data live?", options: [{ label: "Postgres" }] }],
    drafts: [{ chosen: [0], own: "daily backups" }],
    locale: "en",
    expected: "Question: Where should the data live? — chosen: Postgres; own answer: daily backups",
  },
  {
    name: "вопрос без ответа пропускается",
    items: layoutItems,
    drafts: [{ chosen: [0], own: "" }, { chosen: [], own: "  " }, { chosen: [], own: "" }],
    locale: "ru",
    expected: "Вопрос: Где хранить данные проекта? — выбрано: Postgres",
  },
  {
    name: "два варианта с одинаковой подписью",
    items: [{ question: "Какой?", multi: true, options: [{ label: "Тот же" }, { label: "Тот же" }] }],
    drafts: [{ chosen: [1], own: "" }],
    locale: "ru",
    expected: "Вопрос: Какой? — выбрано: Тот же",
  },
]

describe("ответ на вопросы Менеджера: близнец веба", () => {
  const webTest = IN_MONOREPO ? webFile("components/pmQuestionCard.test.ts") : ""

  it.each(SHARED_EXAMPLES.map((e) => [e.name, e] as const))("%s — та же реплика, что у веба", (_name, e) => {
    expect(pmBuildAnswerText(e.items, e.drafts, e.locale)).toBe(e.expected)
    // Ожидание взято из теста веба: каждая строка там стоит дословно.
    if (IN_MONOREPO) for (const line of e.expected.split("\n")) expect(webTest, line).toContain(line)
  })

  it("«Принять рекомендации» и полнота ответа — как у веба", () => {
    expect(pmRecommendedDrafts(layoutItems)).toEqual([
      { chosen: [0], own: "" },
      { chosen: [0], own: "" },
      { chosen: [], own: "" },
    ])
    const typed: PmAnswerDraft[] = [{ chosen: [1], own: "но с резервной копией" }, { chosen: [], own: "" }, { chosen: [], own: "10.0.0.7" }]
    expect(pmRecommendedDrafts(layoutItems, typed)).toEqual([
      { chosen: [0], own: "но с резервной копией" },
      { chosen: [0], own: "" },
      { chosen: [], own: "10.0.0.7" },
    ])
    expect(pmAnswerComplete(layoutItems, pmRecommendedDrafts(layoutItems))).toBe(false)
    expect(pmAnswerComplete(layoutItems, pmRecommendedDrafts(layoutItems, typed))).toBe(true)
    expect(pmAnswerComplete([], [])).toBe(false)
  })

  it.skipIf(!IN_MONOREPO)("слова-связки совпадают со словарями веба (ru и en)", () => {
    for (const locale of ["ru", "en"] as const) {
      const dict = webFile(`shared/i18n/${locale}.ts`)
      const w = PM_ANSWER_WORDS[locale]
      expect(dict).toContain(`pmAnswerQuestion: '${w.question}'`)
      expect(dict).toContain(`pmAnswerChosen: '${w.chosen}'`)
      expect(dict).toContain(`pmAnswerOwn: '${w.own}'`)
    }
  })

  it.skipIf(!IN_MONOREPO)("функция веба собирает реплику тем же правилом (одна строка на вопрос, связки «—» и «; »)", () => {
    const web = webFile("components/pmQuestionCard.ts")
    expect(web).toContain("lines.push(`${wordQuestion}: ${oneLine(item.question)} — ${parts.join('; ')}`)")
    expect(web).toContain("parts.push(`${wordChosen}: ${labels.join('; ')}`)")
    expect(web).toContain("parts.push(`${wordOwn}: ${own}`)")
  })
})
