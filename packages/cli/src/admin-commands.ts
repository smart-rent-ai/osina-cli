/**
 * Администрирование — только просмотр (ALL-73, срез С9; вопрос В-4).
 *
 * Для читателя-аналитика. Администратор стенда видит из терминала то же, что
 * на страницах «Пользователи» и «Состояние стенда», и журнал действий ключей
 * всех людей: `osina admin user list`, `osina admin overview`, `osina admin
 * audit`. Остальные обзоры (`x admin task-budget`, `x admin call-budget`) —
 * сгенерированные команды. Ключ подписки чужого проекта и чей он (`admin
 * claude-key`, `admin claude-key-account`) ключу закрыты: веб их не зовёт
 * (оценка дизайна 08.12, находка 9).
 *
 * Права решает сервер:
 *  - обзоры показывают весь стенд, поэтому нужен ключ «полный» (вопрос А-3,
 *    осторожный вариант Б): CI-ключ администратора «чтение» или «работа» видит
 *    только своё — программа откажет заранее кодом 11, если уровень ключа уже
 *    известен;
 *  - обычному человеку сервер отвечает «не найдено» (код 9), как его браузеру;
 *  - ЛЮБАЯ запись в администрировании (пригласить, сменить роль, закрыть
 *    вход, лимиты, ссылка на пароль, «войти как») ключом невозможна —
 *    403 `never-via-key` (код 12): только в браузере.
 *
 * Ответы этих ручек не закреплены строгим описанием: в `--json` стоит
 * `"unpinned": true`, данные — как отдал сервер.
 */
import { CLI_SURFACE, type CliKeyRoute } from "@self/shared"
import { flagString, type Command, type Ctx } from "./command.js"
import { isRecord, stableUrl } from "./contract.js"
import { CliError, EXIT, usageError } from "./errors.js"
import { checkLevel, LEVEL_LABEL } from "./rules.js"
import { openSession, type Session } from "./session.js"

export const ADMIN_USERS_ACTION = "admin.user.list"
export const ADMIN_OVERVIEW_ACTION = "admin.overview"
export const ADMIN_AUDIT_ACTION = "admin.audit"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const rowOf = (name: string): CliKeyRoute => {
  const row = CLI_SURFACE.find((r): r is CliKeyRoute => r.kind === "key" && r.name === name)
  if (row === undefined) throw new Error(`no table row for ${name}`)
  return row
}

const arr = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : [])
const obj = (v: unknown): Readonly<Record<string, unknown>> => (isRecord(v) ? v : {})
const str = (v: unknown, dflt = "—"): string => (typeof v === "string" && v !== "" ? v : typeof v === "number" ? String(v) : dflt)
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)
const yes = (v: unknown): string => (v === true ? "yes" : v === false ? "no" : "—")

const formatDate = (iso: unknown): string => {
  if (typeof iso !== "string") return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number): string => String(n).padStart(2, "0")
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
}

/** Число токенов человеку: 1234567 → «1.2 млн». */
const tokens = (v: unknown): string => {
  const n = num(v)
  if (n === null) return "—"
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

const table = (head: readonly string[], rows: readonly (readonly string[])[]): string => {
  const all = [head, ...rows]
  const widths = head.map((_, i) => Math.max(...all.map((r) => (r[i] ?? "").length)))
  return all.map((r) => r.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  ").trimEnd()).join("\n")
}

const detailsOf = (row: CliKeyRoute, extra: readonly string[]): (() => string) => () =>
  [
    `Key level: ${LEVEL_LABEL[row.grant.level]}; an overview of the whole server. Human decision: no (view only).`,
    "For the server administrator only: to a regular person the server answers “not found” (exit code 9), as it does to their browser.",
    "Administration writes are impossible with a key (never with a key): inviting, changing a role, closing sign-in and limits are browser only.",
    ...extra,
    `Request: GET /api/cli/v1/${row.name}  (browser path: ${row.method} ${row.path}). The response is not pinned; --json has "unpinned": true.`,
  ].join("\n")

/** Прочитать обзор: ранний отказ по известному уровню ключа, затем запрос по стабильному имени. */
const readAdmin = async (ctx: Ctx, name: string, query = new URLSearchParams()): Promise<{ readonly s: Session; readonly body: unknown }> => {
  const s = await openSession(ctx)
  checkLevel(name, rowOf(name), undefined, s.cached?.level ?? null)
  const res = await s.client.send({ method: "GET", path: stableUrl(name, new Map(), query), token: s.found.token })
  return { s, body: res.body }
}

// ── admin user list ─────────────────────────────────────────────────────

const ROLE_LABEL: Readonly<Record<string, string>> = { admin: "administrator", user: "regular" }

const usersOf = (body: unknown): readonly Readonly<Record<string, unknown>>[] => arr(obj(body).users).map(obj)

const userList: Command = {
  words: ["admin", "user", "list"],
  summary: "Users: role, sign-in, projects, spend this month, limit (administrator only)",
  flags: [],
  maxPositionals: 0,
  action: ADMIN_USERS_ACTION,
  details: detailsOf(rowOf(ADMIN_USERS_ACTION), [
    "Spend is tokens since the start of the month: own (personal subscription key), shared server and project. The limit is the person's monthly cap (“—” means no cap).",
  ]),
  examples: ["osina admin user list", "osina admin user list --json"],
  run: async (ctx) => {
    const { body } = await readAdmin(ctx, ADMIN_USERS_ACTION)
    if (ctx.out.json) {
      ctx.out.jsonOk(body ?? null, true)
      return EXIT.ok
    }
    const users = usersOf(body)
    if (users.length === 0) {
      ctx.out.data("No users on the server.")
      return EXIT.ok
    }
    const rows = users.map((u) => [
      str(u.email),
      `${ROLE_LABEL[str(u.role, "")] ?? str(u.role)}${u.isOwner === true ? " (owner)" : ""}`,
      u.blocked === true ? "closed" : u.hasPassword === false ? "never signed in" : "open",
      str(u.projectCount),
      `${tokens(u.spentOwn)} / ${tokens(u.spentShared)} / ${tokens(u.spentProject)}`,
      u.monthlyTokenLimit === null || u.monthlyTokenLimit === undefined ? "—" : tokens(u.monthlyTokenLimit),
    ])
    ctx.out.data(table(["EMAIL", "ROLE", "SIGN-IN", "PROJECTS", "SPEND: OWN / STAND / PROJECT", "LIMIT"], rows))
    ctx.out.data(`People: ${users.length}. Inviting, changing a role, closing sign-in and limits are browser only (Administration → “Users”).`)
    return EXIT.ok
  },
}

// ── admin overview ──────────────────────────────────────────────────────

/** Блок обзора: `{kind:"ok", value}` или `{kind:"unreadable", reason}`. */
const blockOf = (v: unknown): { readonly ok: Readonly<Record<string, unknown>> } | { readonly reason: string } | null => {
  const b = obj(v)
  if (b.kind === "ok") return { ok: obj(b.value) }
  if (b.kind === "unreadable") return { reason: str(b.reason, "no reason given") }
  return null
}

const overviewText = (body: unknown): string => {
  const o = obj(body)
  const lines: string[] = []
  const section = (title: string, v: unknown, render: (b: Readonly<Record<string, unknown>>) => readonly string[]): void => {
    const b = blockOf(v)
    if (b === null) return
    lines.push(title)
    if ("reason" in b) lines.push(`  could not read: ${b.reason}`)
    else for (const l of render(b.ok)) lines.push(`  ${l}`)
  }
  section("Spend this month (tokens)", o.spend, (b) => [
    `people's own keys: ${tokens(b.own)}, shared server subscription: ${tokens(b.shared)}${b.project === undefined ? "" : `, project keys: ${tokens(b.project)}`}`,
    `paid: ${str(b.payers)} people`,
  ])
  section("Work", o.work, (b) => [`running now: ${str(b.running)}; last 24 hours: ${str(b.lastDay)}, of them failed: ${str(b.lastDayFailed)}`])
  section("Health", o.health, (b) => [
    `row access rules: ${yes(b.rulesEnabled)} (tables with rules: ${str(b.tablesWithPolicy)}, enforced: ${str(b.tablesWithRulesEnforced)})`,
    `sign-in service: set up: ${yes(b.authServiceConfigured)}, reachable: ${yes(b.authServiceReachable)}`,
  ])
  section("Failure triage this week", o.triage, (b) => [`triages: ${str(b.week)}; waiting for the server: ${arr(b.items).length}`])
  section("Deploy", o.deploy, (b) => [`mode: ${str(b.mode)}; version: ${str(b.current)}; since ${formatDate(b.at)}`])
  section("Switches", o.levers, (b) => [
    `personal accounts: ${yes(b.multiUser)}; task workspaces: ${yes(b.taskWorktrees)}; onboarding: ${yes(b.onboardingEnabled)}`,
    `cap share per task: $${str(b.taskBudgetUsd)}; run cap: $${str(b.runBudgetUsd)}`,
  ])
  return lines.length === 0 ? "The server sent no overview." : lines.join("\n")
}

const overview: Command = {
  words: ["admin", "overview"],
  summary: "Server state: spend, work, health, triage, deploy, enabled features (administrator only)",
  flags: [],
  maxPositionals: 0,
  action: ADMIN_OVERVIEW_ACTION,
  details: detailsOf(rowOf(ADMIN_OVERVIEW_ACTION), ["The same as the Administration → “Server state” page. A block the server could not read is marked so."]),
  examples: ["osina admin overview", "osina admin overview --json"],
  run: async (ctx) => {
    const { body } = await readAdmin(ctx, ADMIN_OVERVIEW_ACTION)
    if (ctx.out.json) ctx.out.jsonOk(body ?? null, true)
    else ctx.out.data(overviewText(body))
    return EXIT.ok
  },
}

// ── admin audit ─────────────────────────────────────────────────────────

/** Человек по флагу `--user`: id как есть, почта — по списку людей стенда. */
const userIdOf = async (s: Session, raw: string): Promise<string> => {
  if (UUID_RE.test(raw)) return raw
  if (!raw.includes("@")) throw usageError("--user: a person's id (UUID) or email", "admin audit")
  const res = await s.client.send({ method: "GET", path: stableUrl(ADMIN_USERS_ACTION, new Map(), new URLSearchParams()), token: s.found.token })
  const hit = usersOf(res.body).find((u) => typeof u.email === "string" && u.email.toLowerCase() === raw.toLowerCase())
  if (hit === undefined || typeof hit.id !== "string") {
    throw new CliError({ code: "not-found", exit: EXIT.notFound, message: `No person with the email ${raw} on the server`, next: "List of people: osina admin user list" })
  }
  return hit.id
}

const audit: Command = {
  words: ["admin", "audit"],
  summary: "Key action log of all users, newest first (administrator only)",
  flags: [
    { name: "user", type: "string", value: "<id|email>", help: "Only one person's lines" },
    { name: "limit", type: "string", value: "<N>", help: "How many lines (50 by default, at most 200)" },
    { name: "before", type: "string", value: "<number>", help: "Continue the list: the number from the previous page's hint" },
  ],
  maxPositionals: 0,
  action: ADMIN_AUDIT_ACTION,
  details: detailsOf(rowOf(ADMIN_AUDIT_ACTION), [
    "Each line is one key action (or a key issue or revoke in the browser): when, whose key, which action, the server response.",
    "Your own log without administrator rights: osina x auth audit.",
  ]),
  examples: ["osina admin audit", "osina admin audit --user anna@example.com --limit 20", "osina admin audit --json --before 1200"],
  run: async (ctx) => {
    const query = new URLSearchParams()
    const limit = flagString(ctx.values, "limit")
    if (limit !== undefined) {
      if (!/^[1-9][0-9]{0,2}$/.test(limit)) throw usageError("--limit: a number from 1 to 200", "admin audit")
      query.set("limit", limit)
    }
    const before = flagString(ctx.values, "before")
    if (before !== undefined) {
      if (!/^[0-9]{1,18}$/.test(before)) throw usageError("--before: a line number from the previous page's hint", "admin audit")
      query.set("before", before)
    }
    const s = await openSession(ctx)
    checkLevel(ADMIN_AUDIT_ACTION, rowOf(ADMIN_AUDIT_ACTION), undefined, s.cached?.level ?? null)
    const user = flagString(ctx.values, "user")
    if (user !== undefined) query.set("user", await userIdOf(s, user.trim()))
    const res = await s.client.send({ method: "GET", path: stableUrl(ADMIN_AUDIT_ACTION, new Map(), query), token: s.found.token })
    if (ctx.out.json) {
      ctx.out.jsonOk(res.body ?? null, true)
      return EXIT.ok
    }
    const page = obj(res.body)
    const entries = arr(page.entries).map(obj)
    if (entries.length === 0) {
      ctx.out.data("The log is empty.")
      return EXIT.ok
    }
    const rows = entries.map((e) => [
      formatDate(e.at),
      str(e.email, str(e.userId)),
      e.keyName === null || e.keyName === undefined ? (str(e.action, "").startsWith("web:") ? "browser" : "—") : `“${str(e.keyName)}” ${str(e.keyPrefix, "")}`.trim(),
      str(e.action),
      `${str(e.status)}${typeof e.code === "string" && e.code !== "" ? ` ${e.code}` : ""}`,
    ])
    ctx.out.data(table(["WHEN (UTC)", "PERSON", "KEY", "ACTION", "RESPONSE"], rows))
    if (typeof page.next === "string") ctx.out.data(`Next: osina admin audit --before ${page.next}${user === undefined ? "" : ` --user ${user}`}`)
    return EXIT.ok
  },
}

export const ADMIN_COMMANDS: readonly Command[] = [userList, overview, audit]
