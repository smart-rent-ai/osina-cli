/**
 * Команды, сгенерированные из таблицы действий (`packages/shared/src/cli-surface.ts`).
 *
 * Правило имени (справочник §13.1): имя действия, точка → пробел
 * (`task.create` → `osina task create`); второе имя строки даёт свою команду.
 * Параметры пути → флаги по слову адреса перед ними (`--project`, `--task`, …);
 * проект берётся и из `OSINA_PROJECT` или привязки папки. Тело — `--data`,
 * `--from-file`, `--field`. Запрос — по стабильному имени `/api/cli/v1/<имя>`
 * тем же методом, что в таблице. Ответ — как есть, с `"unpinned": true`, пока
 * вид ответа не закреплён (`pinned`).
 */
import { CLI_HOT_ACTIONS, CLI_SURFACE, cliCommandOf, cliKeyObligationEn, cliNoEn, cliTitleEn, cliWhenEn, cliWhyEn, cliExampleOf, cliExpectByOf, cliExpectSourceOf, cliNamesOf, cliParamsOf, cliLevelCovers, type CliKeyRoute, type CliLevel } from "@self/shared"
import { bodyFromFlags } from "./body.js"
import { flagBool, flagList, flagString, type Command, type Ctx, type FlagSpec } from "./command.js"
import { stableUrl } from "./contract.js"
import { CliError, EXIT, usageError } from "./errors.js"
import { confirm, printUnpinned } from "./respond.js"
import { bodyFieldsMaybeRaising, checkLevel, hasSecretConfirm, isDangerous, isSecretWrite, LEVEL_LABEL } from "./rules.js"
import { PROJECT_PREFIX_RE, resolveProjectRef, resolveRepoRef } from "./read-commands.js"
import { openSession, resolveProject } from "./session.js"
import { GENERATED_VIEWS, pinnedJson } from "./views.js"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface KeyAction {
  readonly name: string
  readonly title: string
  readonly row: CliKeyRoute
}

/** Все действия, доступные ключу хоть каким-то уровнем: основные и вторые имена. */
export const keyActions = (): readonly KeyAction[] =>
  CLI_SURFACE.flatMap((row) =>
    row.kind !== "key"
      ? []
      : cliNamesOf(row).map((name) => ({ name, title: cliTitleEn(row, name), row })),
  )

const HOT: ReadonlySet<string> = new Set(CLI_HOT_ACTIONS)

/** Параметры пути строки: имя флага (из словаря таблицы; запасное — `param<N>`). */
export const paramsOf = (row: CliKeyRoute): readonly string[] => cliParamsOf(row.path).map((p, i) => p ?? `param${i + 1}`)

const hasBody = (row: CliKeyRoute): boolean => row.method !== "GET"

const bodyFlags = (row: CliKeyRoute): readonly FlagSpec[] => {
  if (!hasBody(row)) return []
  const secret = isSecretWrite(row)
  const flags: FlagSpec[] = [
    {
      name: "data",
      type: "string",
      value: "<JSON|@file>",
      help: secret ? "Body: only @file or @- (stdin); this is a secret" : "Request body: JSON, @file or @- (stdin)",
    },
    { name: "from-file", type: "string", value: "<file>", help: "Body from a file; - reads stdin" },
  ]
  if (!secret) {
    flags.push(
      { name: "field", type: "string", multiple: true, value: "<field=value>", help: "A body field (true/false/null/number as is, otherwise a string)" },
      { name: "raw-field", type: "string", multiple: true, value: "<field=value>", help: "A body field, always a string" },
    )
  }
  if (hasSecretConfirm(row)) {
    flags.push({ name: "not-a-secret", type: "boolean", help: "“This is not a password” (secretConfirmed): a human decision, needs a decisions key" })
  }
  return flags
}

const humanDecisionText = (row: CliKeyRoute): string =>
  row.grant.humanDecision === "yes" ? "yes, this is a human decision" : `no (${cliNoEn(row.grant.humanDecision)})`

const details = (a: KeyAction): string => {
  const { row, name } = a
  const lines: string[] = [
    `Key level: ${LEVEL_LABEL[row.grant.level]}`,
    `Human decision: ${humanDecisionText(row)}`,
  ]
  if (row.grant.changesWhoDecides) lines.push("Changes who decides: yes")
  if (row.bodyRaises.length > 0) {
    lines.push("These body fields raise the level:")
    for (const c of row.bodyRaises) lines.push(`  ${c.field} (${cliWhenEn(c)}) → ${c.to}: ${cliWhyEn(c)}`)
  }
  if (isSecretWrite(row)) lines.push("This writes a secret: the body goes only as a file or via stdin, never as an argument.")
  if (isDangerous(name, row)) {
    lines.push("Asks for confirmation (without a terminal, only with --yes). --dry-run shows the request without detailed consequences.")
  }
  lines.push(`Request: ${row.method} /api/cli/v1/${name}  (browser path: ${row.method} ${row.path})`)
  lines.push(
    row.pinned
      ? "Response: the shape is pinned."
      : 'Response: as the server sent it, the shape is not pinned; --json carries "unpinned": true.',
  )
  if (cliKeyObligationEn(row) !== undefined) lines.push(`For a key the server behaves differently: ${cliKeyObligationEn(row) ?? ""}`)
  return lines.join("\n")
}

/**
 * Перед отправкой действия таблицы (сгенерированная команда и `osina api`):
 * ранний отказ по известному уровню, отпечаток у решений человека
 * (`requireExpect`, дописывает `expect` в `query`), предупреждение о полях,
 * которые решает сервер, и «Точно?» у опасных.
 */
export const beforeSend = async (
  ctx: Ctx,
  name: string,
  row: CliKeyRoute,
  body: unknown,
  current: CliLevel | null,
  what: string,
  expect: { readonly query: URLSearchParams; readonly command: string },
): Promise<void> => {
  checkLevel(name, row, body, current)
  requireExpect(ctx, name, expect.query, expect.command)
  const maybe = row.bodyRaises.filter((c) => bodyFieldsMaybeRaising(row, body).includes(c.field) && (current === null || !cliLevelCovers(current, c.to)))
  if (maybe.length > 0) {
    ctx.out.warn(`with the fields ${maybe.map((c) => c.field).join(", ")} the server may need the ${[...new Set(maybe.map((c) => c.to))].join(" and ")} right (${maybe.map((c) => cliWhenEn(c)).join("; ")}); the server decides`)
  }
  if (isDangerous(name, row)) await confirm(ctx, what)
}

/**
 * Решение человека — только по виденному (оценка дизайна 08.12, находка 3):
 * у сгенерированной команды (`osina x …`) и `osina api` отпечаток `expect`
 * обязателен — флагом `--expect` или параметром адреса `expect`. Чем
 * сверяется и откуда его взять — поле `expectBy` строки таблицы. Без него —
 * код 2 `expect-required` до отправки (сервер всё равно откажет 400).
 */
export const requireExpect = (ctx: Ctx, name: string, query: URLSearchParams, command: string): void => {
  const flag = flagString(ctx.values, "expect")
  const inQuery = query.get("expect")
  if (flag !== undefined && inQuery !== null && flag !== inQuery) throw usageError("The state token is given twice and differently: --expect and expect= in the URL", command)
  if (flag !== undefined) query.set("expect", flag)
  const by = cliExpectByOf(name)
  if (by === null || (query.get("expect") ?? "") !== "") return
  throw new CliError({
    code: "expect-required",
    exit: EXIT.usage,
    message: "A decision is made only on what you have read: --expect <state-token> is required",
    next: `Read: ${cliExpectSourceOf(by)}; the state token is in the expect field; then repeat with --expect <state-token>`,
    details: { expectBy: by, action: name },
  })
}

/** Флаг `--expect` у решений человека, которые сверяются отпечатком. */
export const expectFlagOf = (name: string): readonly FlagSpec[] => {
  const by = cliExpectByOf(name)
  if (by === null) return []
  return [{ name: "expect", type: "string", value: "<state-token>", help: `State token of what you read; required (the expect field of ${cliExpectSourceOf(by)})` }]
}

export const generatedCommand = (a: KeyAction): Command => {
  const { row, name } = a
  const params = paramsOf(row)
  const words = cliCommandOf(name).split(" ")
  const commandName = words.join(" ")
  const paramFlags: FlagSpec[] = params.map((p) => ({
    name: p,
    type: "string",
    value: `<${p}>`,
    help: p === "project" ? "Project (otherwise OSINA_PROJECT or the folder link: osina link)" : `Id: ${p}`,
  }))
  return {
    words,
    summary: a.title,
    flags: [
      ...paramFlags,
      ...bodyFlags(row),
      { name: "query", type: "string", multiple: true, value: "<k=v>", help: "A query string parameter (for example hours=48)" },
      ...expectFlagOf(name),
    ],
    args: [...params.map((p) => (p === "project" ? `[--project <project>]` : `--${p} <${p}>`)), ...(hasBody(row) ? ["[--data <JSON>|--from-file <file>]"] : [])].join(" ") || undefined,
    maxPositionals: 0,
    action: name,
    supportsDryRun: true,
    hot: HOT.has(name),
    details: () => details(a),
    examples: [cliExampleOf(name, row)],
    run: async (ctx: Ctx) => {
      const values = new Map<string, string>()
      for (const p of params) {
        const v = flagString(ctx.values, p)
        if (p === "project") values.set(p, await resolveProject(ctx.io, v))
        else if (v === undefined || v === "") throw usageError(`--${p} is missing`, commandName, "missing-param")
        else values.set(p, v)
      }
      const query = new URLSearchParams()
      for (const q of flagList(ctx.values, "query")) {
        const eq = q.indexOf("=")
        if (eq <= 0) throw usageError(`--query is set as k=v: ${q}`, commandName)
        const k = q.slice(0, eq)
        if (values.has(k)) throw usageError(`--query ${k} matches a command parameter: use --${k}`, commandName)
        query.append(k, q.slice(eq + 1))
      }
      const by = cliExpectByOf(name)
      const givenExpect = flagString(ctx.values, "expect")
      if (givenExpect !== undefined && flagBool(ctx.values, "dry-run")) query.set("expect", givenExpect)
      let body = hasBody(row) ? await bodyFromFlags(ctx, { allowInline: !isSecretWrite(row), command: commandName }) : undefined
      if (body === undefined && (row.method === "POST" || row.method === "PUT" || row.method === "PATCH")) body = {}
      const dangerous = isDangerous(name, row)

      if (flagBool(ctx.values, "dry-run")) {
        if (!dangerous) {
          throw usageError(`${name} (${a.title}) has no dry run: the action is not a dangerous one`, commandName, "dry-run-unsupported")
        }
        const path = stableUrl(name, values, query)
        const plan = { dryRun: true, action: name, method: row.method, path, body: body ?? null, level: row.grant.level, humanDecision: row.grant.humanDecision === "yes", expectBy: by, expect: query.get("expect") }
        if (ctx.out.json) ctx.out.jsonOk(plan, false)
        else {
          ctx.out.data(
            [
              "Dry run: nothing was changed.",
              `Action: ${a.title} (${name})`,
              `Request: ${row.method} ${path}`,
              ...(body === undefined ? [] : [`Body: ${JSON.stringify(body)}`]),
              `Level: ${LEVEL_LABEL[row.grant.level]}; human decision: ${row.grant.humanDecision === "yes" ? "yes" : "no"}`,
              ...(by === null ? [] : [`State token: ${query.get("expect") ?? `not set; without a dry run --expect is required (the expect field of ${cliExpectSourceOf(by)})`}`]),
            ].join("\n"),
          )
        }
        return EXIT.ok
      }

      const session = await openSession(ctx)
      // Проект — начало id или имя, как у ручных команд (оценка 4, п. 5).
      const projectRaw = values.get("project")
      if (projectRaw !== undefined && !UUID_RE.test(projectRaw) && PROJECT_PREFIX_RE.test(projectRaw)) values.set("project", await resolveProjectRef(ctx, session, projectRaw))
      // Репозиторий — начало id (как в `project repo list`) или owner/name, как у ручных команд (Д14).
      const repoRaw = values.get("repo")
      const repoProject = values.get("project")
      if (repoRaw !== undefined && repoProject !== undefined && !UUID_RE.test(repoRaw)) values.set("repo", String((await resolveRepoRef(session, repoProject, repoRaw)).id))
      await beforeSend(ctx, name, row, body, session.cached?.level ?? null, `${a.title} (${name})`, { query, command: commandName })
      const res = await session.client.send({ method: row.method, path: stableUrl(name, values, query), body, token: session.found.token })
      // Закреплённый ответ с описанием — только поля описания; без описания — помечен целиком.
      const view = GENERATED_VIEWS[name]
      if (ctx.out.json && view !== undefined && !(res.body instanceof Uint8Array)) {
        pinnedJson(ctx, view, res.body)
        return EXIT.ok
      }
      return printUnpinned(ctx, res, view === undefined)
    },
  }
}
