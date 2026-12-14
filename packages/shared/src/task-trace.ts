/**
 * «СЛЕДЫ ЗАДАЧИ» (план `already-implemented-check`, срез С0, рычаг `TASK_TRACES`).
 *
 * Для читателя-аналитика. Задачу из Linear или Jira часто уже сделали раньше,
 * другим инструментом. Прежде чем отдать её Менеджеру, система без модели ищет
 * следы этой работы:
 * 1. вложения задачи в Linear — pull request'ы, которые прицепила интеграция
 *    Linear ↔ GitHub (влит / открыт);
 * 2. номер задачи («ALL-9», ключ Jira) в названиях веток и заголовках PR
 *    репозитория проекта и в сообщениях коммитов основной ветки.
 * Находка — подсказка, а не доказательство: в списке задач стоит пометка
 * «похоже, уже влито: PR #N от дата», а Менеджер получает её в бриф.
 *
 * Здесь — чистые функции: распознать номер задачи в тексте и выбрать из
 * кандидатов самый весомый след. Сеть и база живут на сервере.
 */

/** Откуда след. */
export type TaskTraceVia = "linear" | "github"

/** Один след работы по задаче. Псевдоним типа, а не интерфейс: так он
 * подходит под JSON записи `sql.json` без приведения. */
export type TaskTrace = {
  /** PR (влит или открыт) или коммит основной ветки. */
  readonly kind: "pr" | "commit"
  /** Состояние: PR влит, PR открыт, коммит уже в основной ветке. */
  readonly state: "merged" | "open" | "on_main"
  readonly via: TaskTraceVia
  /** Номер PR; у коммита — нет. */
  readonly number?: number
  /** Короткий хеш коммита; у PR — нет. */
  readonly sha?: string
  readonly title: string
  /** Только `https:` — адрес приходит из чужой системы. */
  readonly url: string
  /** Когда влит / создан / закоммичен (ISO); `null` — неизвестно. */
  readonly at: string | null
}

/** Кандидат-PR из любого источника. */
export interface TracePrCandidate {
  readonly number: number
  readonly title: string
  /** Имя ветки PR; у вложения Linear может отсутствовать. */
  readonly branch?: string
  readonly url: string
  readonly state: "merged" | "open" | "closed"
  readonly at: string | null
  readonly via: TaskTraceVia
}

/** Кандидат-коммит основной ветки. */
export interface TraceCommitCandidate {
  readonly sha: string
  readonly message: string
  readonly url: string
  readonly at: string | null
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * Упоминается ли номер задачи в тексте: «ALL-9» в «feat: ALL-9 экспорт»,
 * «all-9-export» (ветка), «[ALL-9]». Регистр не важен; «ALL-90» и «XALL-9» —
 * другие номера. Номер без дефиса и цифр на конце (не похож на номер задачи) —
 * не ищется вовсе: иначе короткое слово совпало бы с чем угодно.
 */
export const mentionsTaskKey = (text: string, key: string): boolean => {
  const k = key.trim()
  if (!/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(k)) return false
  return new RegExp(`(^|[^A-Za-z0-9])${escapeRe(k)}(?![0-9])`, "i").test(text)
}

const httpsOnly = (url: string): string => (/^https:\/\//i.test(url) ? url : "")

/**
 * Самый весомый след по задаче: влитый PR (вложение Linear важнее совпадения
 * имени — его прицепила интеграция по самой задаче) → коммит в основной ветке
 * → открытый PR. Закрытые без вливания PR следом не считаются. PR из GitHub
 * засчитывается, только если номер задачи стоит в заголовке или имени ветки;
 * вложение Linear — всегда (оно уже привязано к задаче). Среди равных — более
 * свежий. Ничего — `null`.
 */
export const pickTaskTrace = (
  key: string,
  prs: readonly TracePrCandidate[],
  commits: readonly TraceCommitCandidate[],
): TaskTrace | null => {
  const relevant = prs.filter(
    (p) =>
      p.state !== "closed" &&
      (p.via === "linear" || mentionsTaskKey(p.title, key) || mentionsTaskKey(p.branch ?? "", key)),
  )
  const newest = <T extends { readonly at: string | null }>(xs: readonly T[]): T | undefined =>
    [...xs].sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? "") || 0)[0]
  const rank = (p: TracePrCandidate): number => (p.via === "linear" ? 0 : 1)
  const merged = relevant.filter((p) => p.state === "merged")
  const bestMerged =
    newest(merged.filter((p) => rank(p) === 0)) ?? newest(merged.filter((p) => rank(p) === 1))
  if (bestMerged) return prTrace(bestMerged)
  const commit = newest(commits.filter((c) => mentionsTaskKey(c.message, key)))
  if (commit) {
    return {
      kind: "commit",
      state: "on_main",
      via: "github",
      sha: commit.sha.slice(0, 7),
      title: (commit.message.split("\n")[0] ?? "").slice(0, 200),
      url: httpsOnly(commit.url),
      at: commit.at,
    }
  }
  const open = relevant.filter((p) => p.state === "open")
  const bestOpen = newest(open.filter((p) => rank(p) === 0)) ?? newest(open.filter((p) => rank(p) === 1))
  return bestOpen ? prTrace(bestOpen) : null
}

const prTrace = (p: TracePrCandidate): TaskTrace => ({
  kind: "pr",
  state: p.state === "merged" ? "merged" : "open",
  via: p.via,
  number: p.number,
  title: p.title.slice(0, 200),
  url: httpsOnly(p.url),
  at: p.at,
})

/** Разобрать сохранённый след (колонка `tasks.import_trace`); мусор — `null`. */
export const parseTaskTrace = (raw: unknown): TaskTrace | null => {
  if (typeof raw !== "object" || raw === null) return null
  const r = raw as Record<string, unknown>
  const kind = r.kind === "pr" || r.kind === "commit" ? r.kind : null
  const state = r.state === "merged" || r.state === "open" || r.state === "on_main" ? r.state : null
  const via = r.via === "linear" || r.via === "github" ? r.via : null
  if (kind === null || state === null || via === null) return null
  if (typeof r.title !== "string" || typeof r.url !== "string") return null
  return {
    kind,
    state,
    via,
    ...(typeof r.number === "number" ? { number: r.number } : {}),
    ...(typeof r.sha === "string" ? { sha: r.sha } : {}),
    title: r.title,
    url: httpsOnly(r.url),
    at: typeof r.at === "string" ? r.at : null,
  }
}

/** Номер PR из адреса GitHub («…/pull/42») — у вложений Linear. */
export const githubPrNumberOf = (url: string): number | null => {
  const m = /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/(\d+)/i.exec(url)
  return m ? Number(m[1]) : null
}
