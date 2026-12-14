/**
 * ОТВЕТ НА ВОПРОСЫ МЕНЕДЖЕРА ОДНОЙ РЕПЛИКОЙ — БЛИЗНЕЦ ВЕБА (ALL-73, срез С5).
 *
 * Для читателя-аналитика. Менеджер задаёт уточняющие вопросы, к большинству —
 * готовые варианты. В браузере человек отмечает варианты, дописывает своё, и
 * интерфейс складывает всё в одну реплику: «Вопрос: … — выбрано: …; свой
 * ответ: …», по строке на вопрос. Программа `osina task answer` обязана
 * собрать ТОТ ЖЕ текст: Менеджер читает реплику одинаково, откуда бы она ни
 * пришла.
 *
 * Сегодня этот текст в вебе собирает `buildAnswerText`
 * (`packages/web/src/components/pmQuestionCard.ts`), а слова-связки лежат в
 * словарях веба. Здесь — копия-близнец той функции и тех слов: веб в срезе С5
 * не менялся. Тест `pm-answer.test.ts` держит близнеца на тех же примерах, что
 * тест веба, и сверяет слова-связки со словарями веба. ДОЛГ: веб должен
 * перейти на эту функцию (`docs/osina-cli.md`, «Что осталось после С5»), и
 * тогда копия в вебе удаляется.
 */
import type { QuestionItem } from "./domain.js"

/** Язык реплики — язык задачи (ru/en), как у веба (`roleMessageLocale`). */
export type PmAnswerLocale = "ru" | "en"

/** Что отмечено в одном вопросе: номера вариантов (с нуля) и свой ответ. */
export type PmAnswerDraft = { readonly chosen: readonly number[]; readonly own: string }

/** Слова-связки — те же, что `roleMessages.pmAnswer*` в словарях веба. */
export const PM_ANSWER_WORDS: Readonly<Record<PmAnswerLocale, { readonly question: string; readonly chosen: string; readonly own: string }>> = {
  ru: { question: "Вопрос", chosen: "выбрано", own: "свой ответ" },
  en: { question: "Question", chosen: "chosen", own: "own answer" },
}

/** Многострочный текст — в одну строку: «одна строка на вопрос». */
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim()

/** «Принять рекомендации»: рекомендованный вариант везде, где он есть; свой ответ не стирается. */
export const pmRecommendedDrafts = (items: readonly QuestionItem[], current?: readonly PmAnswerDraft[]): PmAnswerDraft[] =>
  items.map((item, qi) => {
    const draft = current?.[qi]
    const index = (item.options ?? []).findIndex((o) => o.recommended === true)
    return { chosen: index >= 0 ? [index] : (draft?.chosen ?? []), own: draft?.own ?? "" }
  })

/** У каждого вопроса есть отмеченный вариант или непустой свой ответ. */
export const pmAnswerComplete = (items: readonly QuestionItem[], drafts: readonly PmAnswerDraft[]): boolean =>
  items.length > 0 && items.every((_, i) => {
    const d = drafts[i]
    return d !== undefined && (d.chosen.length > 0 || d.own.trim() !== "")
  })

/**
 * Собранная реплика: одна строка на вопрос, в порядке карточки; вопрос без
 * ответа пропускается. Тексты вопросов и вариантов — дословно, как у роли.
 */
export const pmBuildAnswerText = (items: readonly QuestionItem[], drafts: readonly PmAnswerDraft[], locale: PmAnswerLocale): string => {
  const w = PM_ANSWER_WORDS[locale]
  const lines: string[] = []
  items.forEach((item, i) => {
    const draft = drafts[i]
    if (!draft) return
    const labels = draft.chosen
      .map((index) => item.options?.[index]?.label)
      .filter((label): label is string => typeof label === "string")
      .map(oneLine)
    const own = oneLine(draft.own)
    if (labels.length === 0 && own === "") return
    const parts: string[] = []
    if (labels.length > 0) parts.push(`${w.chosen}: ${labels.join("; ")}`)
    if (own !== "") parts.push(`${w.own}: ${own}`)
    lines.push(`${w.question}: ${oneLine(item.question)} — ${parts.join("; ")}`)
  })
  return lines.join("\n")
}
