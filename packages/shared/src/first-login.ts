import { Schema } from "effect"
import { AcceptanceQa } from "./onboarding.js"

/**
 * МЕРКА ВХОДА: что форма первого входа сообщает о себе при «Готово» (план
 * `.omc/plans/onboarding-min.md`, С6, ТР-18).
 *
 * Для читателя-аналитика. Через неделю после выкатки по этим строкам видно,
 * сколько решений человек принял в форме и сколько времени прошло до первой
 * задачи. Число решений считает экран по правилу §1 плана: решение — любое
 * место, где человек выбирает или вписывает значение, плюс нажатия
 * «Проверить», «Подтвердить», «Проект работает», «Понимаю»; «Дальше» и
 * «Готово» не считаются. Нажатия в разговоре после формы сюда не входят —
 * форма их не видит.
 *
 * - `way` — способ проверки, выбранный на шаге 2, или `deferred` — отложен;
 * - `decisionsStep1` / `decisionsCard` — решения на шаге «Проект» и на карточке
 *   «Приёмка» шага 2, отдельно;
 * - `assistant` — открывался ли помощник шага 2.
 * Время от создания проекта считает сервер сам (по `projects.created_at`).
 */
const DecisionCount = Schema.Int.pipe(Schema.between(0, 1000))

export const FormStats = Schema.Struct({
  way: Schema.Union(AcceptanceQa, Schema.Literal("deferred")),
  decisionsStep1: DecisionCount,
  decisionsCard: DecisionCount,
  assistant: Schema.Boolean,
})
export type FormStats = typeof FormStats.Type

/**
 * Тело `PUT /api/first-login` (план `.omc/plans/first-login.md` §3.2).
 *
 * - `{ projectId }` — проект, заведённый формой;
 * - `{ done: true, stats? }` — форма пройдена. `stats` необязателен: экран,
 *   открытый до выкатки, шлёт `{ done: true }` и работает как раньше;
 * - `{ done: true, stats?, newProjectId }` — конец формы «Новый проект»
 *   (кнопка на главной у прошедшего форму). Отметку «форма пройдена» он не
 *   ставит: человек её уже прошёл. Сервер только запоминает, что проект
 *   заведён формой, — по этой строке страница проекта показывает полосу
 *   «Можно добавить» (Р-6).
 *
 * Вариант с `done` стоит первым: тело с `done` и номером проекта не должно
 * разобраться как запись проекта формы.
 */
export const FirstLoginRequest = Schema.Union(
  Schema.Struct({
    done: Schema.Literal(true),
    stats: Schema.optional(FormStats),
    newProjectId: Schema.optional(Schema.UUID),
  }),
  Schema.Struct({ projectId: Schema.UUID }),
)
export type FirstLoginRequest = typeof FirstLoginRequest.Type

/**
 * Проекты человека, заведённые формой (`GET /api/me/form-projects`): по ним
 * страница проекта и рабочий чат решают, показывать ли полосу «Можно
 * добавить», а старая ссылка возврата из Linear — куда вести человека.
 * `mode` — обязательная форма первого входа (`form`) или «Новый проект»
 * (`new-project`).
 */
export const FormProjectRef = Schema.Struct({
  projectId: Schema.String,
  mode: Schema.Literal("form", "new-project"),
})
export type FormProjectRef = typeof FormProjectRef.Type

export const FormProjectsResponse = Schema.Struct({
  projects: Schema.Array(FormProjectRef),
})
export type FormProjectsResponse = typeof FormProjectsResponse.Type
