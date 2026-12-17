/**
 * ЛЕНТА ЗАДАЧИ ДЛЯ КЛЮЧА OSINA CLI — ПО-АНГЛИЙСКИ (ALL-73, живой проход 10.12, Д4).
 *
 * Для читателя-аналитика. Решение заказчика: всё, что получает программа
 * `osina`, — английское. Служебные записи ленты («Стадия Developer началась»,
 * «Готовлю рабочее место задачи», «Ревью: одобрено …») сервер хранит готовой
 * русской фразой; большинство — ещё и с именем фразы и подстановками
 * (`payload.noteKey` / `noteParams`), по которым веб собирает строку на языке
 * задачи. Ключу запись отдаётся так:
 *  1. есть имя фразы и английский шаблон (`FEED_NOTES_EN`, общий с вебом) —
 *     английская фраза по шаблону;
 *  2. имени нет, но запись — одна из частых на пути обычной задачи (стадия,
 *     перенос в эталон, вердикт ревью, итог пайплайна, гейт) — английская
 *     фраза по образцу русской (образцы — дословно из кода сервера, история в
 *     базе не переписывается);
 *  3. иначе — сохранённая фраза как есть; если в ней кириллица, сервер
 *     помечает запись `contentLanguage: "server"` (текст на языке сервера).
 *
 * Слова людей и ролей (названия задач, замечания ревьюера) не переводятся: они
 * подставляются как есть.
 */
import { FEED_NOTES_EN } from "./feed-notes-en.js"

/** Запись ленты в том виде, в каком её отдаёт сервер. */
export interface CliFeedMessage {
  readonly role: string
  readonly content: string
  readonly messageKind?: string | null
  readonly payload?: unknown
}

const CYRILLIC = /[А-Яа-яЁё]/

/** Есть ли в тексте кириллица (текст на языке сервера, а не программы). */
export const cliHasCyrillic = (text: string): boolean => CYRILLIC.test(text)

/**
 * Имена фраз, которые веб собирает не одной подстановкой, а со своими словами
 * (коды причин, карточка разбора сбоя, деньги): по голому шаблону вышла бы
 * неверная строка — для ключа остаётся сохранённая фраза.
 */
const COMPOSED_NOTE_KEYS: ReadonlySet<string> = new Set([
  "failureTriage",
  "failureGeneric",
  "externalStop",
  "stagingWaiting",
  "stagingTarget",
  "selfCheckReady",
  "gate4AcceptedUnverified",
  "budgetPaused",
  "budgetStopped",
  "projectKeyRefused",
  "vendorUnavailable",
  "previewProgramFailed",
  "previewLiftFailed",
  "aqaTestCommandStartFailed",
  "manualQaAqaNotStarted",
  "qaSeedsPlan",
])

/** Имена фраз, которые для программы так и остаются сохранённой фразой (см.
 * `COMPOSED_NOTE_KEYS`): страж `cli-feed-english.test.ts` требует английский
 * текст для каждого имени реестра, кроме этих. */
export const CLI_FEED_COMPOSED_NOTE_KEYS: ReadonlySet<string> = COMPOSED_NOTE_KEYS

/**
 * ТОЛЬКО ДЛЯ ПРОГРАММЫ (ALL-73 r21). Записи, которые веб показывает сохранённой
 * фразой целиком (в ней подробности, которых нет в подстановках: список
 * случаев подготовки данных, решения агента), — у ключа английская сводка без
 * подробностей; подробности — в `osina task view` / в браузере. В общий
 * словарь их класть нельзя: веб заменил бы подробную фразу короткой.
 */
const CLI_ONLY_NOTES_EN: Readonly<Record<string, string>> = {
  qaSeedPrep:
    "QA: test data prepared before the check: {cases} case(s), data could not be created for {failed} of them. Records QA created are marked as test data and removed after their case is checked; data QA did not create was not changed.",
  devQuestionsToAgent:
    "Development questions were not put to you: the setting “Advanced: ask development questions” is off. The Developer agent answered them where it could (its decisions are in the dev part of the feature contract, marked as decided by the agent); the rest stay among the open questions of the product part.",
}

/**
 * Слова сервера внутри подстановок, у которых есть английская пара. Запись о
 * вливании (`mergeDone`) несёт способ слияния готовым русским словом
 * («схлопыванием в один коммит», `merge-flow.ts`) — без этой пары английская
 * фраза вышла бы с русской вставкой и пометкой «на языке сервера» (r21).
 */
const PARAM_WORDS_EN: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  method: {
    "схлопыванием в один коммит": "squashed into one commit",
    "обычным коммитом слияния": "with a merge commit",
    "перебазированием": "by rebasing",
  },
}

const englishParams = (params: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    Object.entries(params).map(([name, value]) => [name, typeof value === "string" ? (PARAM_WORDS_EN[name]?.[value] ?? value) : value]),
  )

/** Все английские шаблоны записей ленты для программы: общий словарь с вебом и свои. */
export const CLI_FEED_NOTES_EN: Readonly<Record<string, string>> = { ...FEED_NOTES_EN, ...CLI_ONLY_NOTES_EN }

const NOTES = CLI_FEED_NOTES_EN

const recordOf = (v: unknown): Readonly<Record<string, unknown>> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Readonly<Record<string, unknown>>) : null

/**
 * Подстановка `{имя}`; незаполненная дыра — `null` (шаблон не годится, лучше
 * сохранённая фраза). Дыру считаем по самой подстановке, а не по готовому
 * тексту: параметр вправе подставить буквальный `{files}` (подсказка «впишите
 * {files} в команду тестов», живой проход r12, Д19) — это не дыра.
 */
const fill = (template: string, params: Readonly<Record<string, unknown>>): string | null => {
  let hole = false
  const text = template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name]
    if (typeof value === "string" || typeof value === "number") return String(value)
    hole = true
    return whole
  })
  return hole ? null : text
}

/** Фраза по имени из английского словаря ленты; `null` — имени нет или шаблон не подходит. */
const byNoteKey = (payload: unknown): string | null => {
  const p = recordOf(payload)
  const key = p?.noteKey
  if (typeof key !== "string" || COMPOSED_NOTE_KEYS.has(key)) return null
  const template = NOTES[key]
  if (typeof template !== "string") return null
  const params = englishParams(recordOf(p?.noteParams) ?? {})
  const text = fill(template, params)
  if (text === null) return null
  // Подпись дорожки набора PR (серия М): «shop/api: …», как у веба (`common.laneRepoPrefix`).
  const repo = params.laneRepo
  return typeof repo === "string" && repo !== "" ? `${repo}: ${text}` : text
}

/**
 * Частые записи без имени фразы — по образцу. Образцы повторяют русские фразы
 * сервера дословно (`stage-runner.ts`, `etalon-transfer.ts`, `developer.ts`,
 * `aqa-tail.ts`, `pm.ts`); изменилась фраза в коде — запись просто останется
 * как есть (с пометкой языка), а не исказится.
 */
const PATTERNS: readonly (readonly [RegExp, (m: RegExpExecArray) => string])[] = [
  [/^Стадия (.+) началась$/, (m) => `Stage ${m[1] ?? ""} started`],
  [/^Стадия (.+?) завершена · ([\s\S]*)$/, (m) => `Stage ${m[1] ?? ""} finished · ${m[2] ?? ""}`],
  [
    /^PR не открыт: проект не привязан к GitHub, поэтому Гейт 2 \(ревью PR\) не выставляется\. Привяжите репозиторий в настройках проекта и перезапустите задачу\.$/,
    () => "No PR was opened: the project is not bound to GitHub, so Gate 2 (PR review) is not set. Bind a repository in the project settings and restart the task.",
  ],
  [/^Переношу работу в эталон проекта$/, () => "Moving the work into the project's main copy"],
  [/^Работа перенесена в эталон проекта: ветка (\S+) продвинута на коммит (\S+)\.$/, (m) => `The work is moved into the project's main copy: branch ${m[1] ?? ""} advanced to commit ${m[2] ?? ""}.`],
  [/^Перенос в эталон проекта: без изменений — работа уже в ветке (\S+)\.$/, (m) => `Moving into the project's main copy: no changes; the work is already in branch ${m[1] ?? ""}.`],
  [
    /^Перенос в эталон проекта отклонён: базовая ветка (\S+) ушла вперёд, быстрое продвижение невозможно\. /,
    (m) => `Moving into the project's main copy was refused: the base branch ${m[1] ?? ""} moved ahead, a fast-forward is not possible. The work stayed in the task's workplace and is not lost; a new contract round from the updated base is needed to move it.`,
  ],
  [
    /^Перенос в эталон проекта отклонён: в корне проекта есть изменённый или неотслеживаемый файл на пути слияния\. /,
    () => "Moving into the project's main copy was refused: the project root has a changed or untracked file on the merge path. The work stayed in the task's workplace and is not lost; commit or remove that file and repeat the round.",
  ],
  [/^Ревью: нечитаемый вердикт$/, () => "Review: unreadable verdict"],
  [/^Ревью: одобрено(?: — ([\s\S]*))?$/, (m) => `Review: approved${m[1] === undefined ? "" : ` — ${m[1]}`}`],
  [/^Ревью: замечаний (\d+) — ([\s\S]*)$/, (m) => `Review: ${m[1] ?? ""} issue(s) — ${m[2] ?? ""}`],
  [
    /^Итог пайплайна (\S+): (принято ревьюером|остались замечания), итераций (\d+) из (\d+)\.((?:\n[\s\S]*)?)$/,
    (m) =>
      `Pipeline ${m[1] ?? ""} outcome: ${m[2] === "принято ревьюером" ? "accepted by the reviewer" : "review issues remain"}, iterations ${m[3] ?? ""} of ${m[4] ?? ""}.` +
      (m[5] ?? "").replace(/\nЗамечания: /g, "\nIssues: ").replace(/\nПричина: /g, "\nReason: "),
  ],
  [/^AQA-вердикт: (\d+) passed, (\d+) failed$/, (m) => `AQA verdict: ${m[1] ?? ""} passed, ${m[2] ?? ""} failed`],
  [/^AQA не дала вердикта по критериям — продукт по контракту не сверялся$/, () => "AQA gave no verdict on the criteria: the product was not checked against the contract"],
  [/^AQA: нечитаемый блок вердикта — отчёт не разобран$/, () => "AQA: unreadable verdict block; the report was not parsed"],
  [/^PM: нечитаемый ответ — не разобран как JSON$/, () => "PM: unreadable answer; it was not parsed as JSON"],
  [/^Консенсус: нечитаемый ответ — не разобран как JSON$/, () => "Consensus: unreadable answer; it was not parsed as JSON"],
  [/^Гейт 1: апрув контракта — карточка в ленте$/, () => "Gate 1: contract approval — a card in the feed"],
  [/^Гейт 2: ревью PR кода — карточка в ленте$/, () => "Gate 2: PR code review — a card in the feed"],
  // `app.ts`, ответ «Сошлось» на Гейте 4. Русская запись говорит «задача
  // закрыта», хотя до вливания PR задача на деле открыта; ключу — честно:
  // принята (живой проход r12, Д19). Русскую запись не трогаем — на её текст
  // опираются тесты веба и e2e.
  [/^Гейт 4: сошлось — задача закрыта\.$/, () => "Gate 4: matches — the task is accepted."],
]

/** Карточка гейта без английской фразы — по номеру гейта (подробности карточки — в `osina task attention`). */
const GATE_EN: Readonly<Record<number, string>> = {
  1: "Gate 1: contract approval — a card in the feed",
  2: "Gate 2: PR code review — a card in the feed",
  3: "Gate 3: the QA check result — a card in the feed",
  4: "Gate 4: accepting the task — a card in the feed",
}

/**
 * Английская фраза служебной записи ленты для ключа; `null` — перевести нечем
 * (запись роли или человека, либо служебная запись без имени и без образца).
 */
export const cliFeedEnglish = (m: CliFeedMessage): string | null => {
  if (m.role === "user" || m.role === "agent" || m.role === "assistant") return null
  const keyed = byNoteKey(m.payload)
  if (keyed !== null) return keyed
  if (!CYRILLIC.test(m.content)) return null
  for (const [re, en] of PATTERNS) {
    const hit = re.exec(m.content)
    if (hit !== null) return en(hit)
  }
  const gateNo = recordOf(m.payload)?.gateNo
  if (m.messageKind === "gate-request" && typeof gateNo === "number" && GATE_EN[gateNo] !== undefined) return GATE_EN[gateNo] ?? null
  return null
}
