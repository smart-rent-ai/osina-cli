/**
 * ОБЩИЙ ПРОБНЫЙ ЗАПУСК (оценка 3, п. 10). У каждой изменяющей ручной команды
 * `--dry-run` работает одинаково: ничего не отправляется, программа говорит,
 * что ушло бы (метод и адрес действия, флаги вызова без значений), какой
 * нужен уровень ключа, можно ли это отменить и какие флаги потребует
 * настоящий запуск. Команды со своим, более подробным пробным запуском
 * (решения на гейтах, удаления) печатают свой. Команда только для чтения —
 * понятный отказ: менять ей нечего.
 */
import { CLI_IRREVERSIBLE_ACTIONS, CLI_STABLE_PREFIX, cliLevelCovers, cliLevelJoin, cliMissingRights, cliNextForMissing, cliRowByName, type CliLevel } from "@self/shared"
import type { Command, FlagValues } from "./command.js"
import { isDangerous, isSecretWrite, requiredLevel } from "./rules.js"

export interface DryRunPlan {
  readonly dryRun: true
  readonly command: string
  readonly requests: readonly { readonly action: string; readonly method: string; readonly path: string }[]
  /** `true` — уйдут все запросы по порядку; `false` — один из них (по флагам). */
  readonly sequence: boolean
  readonly flags: readonly string[]
  /** Уровень, который нужен настоящему запуску с этими флагами (поля тела учтены). */
  readonly level: string
  /** Уровень сохранённого ключа на момент последнего входа или `whoami` (без сети; мог устареть); `null` — неизвестен. */
  readonly keyLevel: CliLevel | null
  /** Хватит ли ключа настоящему запуску — по `keyLevel` того же момента; `null` — уровень неизвестен (решит сервер). */
  readonly keyEnough: boolean | null
  readonly humanDecision: boolean
  readonly reversible: string
  readonly needs: readonly string[]
}

const actionsOf = (c: Command): readonly string[] => [c.action, ...(c.actions ?? [])].filter((n): n is string => n !== undefined)

/** Команда ничего не меняет: все её действия — чтение (или действий таблицы нет). */
export const writesNothing = (c: Command): boolean => actionsOf(c).every((n) => cliRowByName(n)?.method === "GET")

/**
 * `keyLevel` — уровень сохранённого ключа, если известен: пробный запуск
 * говорит, откажет ли настоящий кодом 11 (живой проход 15.12: `project create
 * --repo` пробой «хватало», а настоящий запуск отказал).
 */
export const genericDryRun = (c: Command, values: FlagValues, keyLevel: CliLevel | null = null): DryRunPlan | null => {
  const planned = c.dryRunRequests?.(values) ?? actionsOf(c).map((action) => ({ action, body: {} }))
  const rows = planned.flatMap(({ action, body }) => {
    const r = cliRowByName(action)
    return r === undefined || r.method === "GET" ? [] : [{ name: action, row: r, body }]
  })
  if (rows.length === 0) return null
  // Уровни не вложены: нужен уровень со всеми правами действий команды
  // (и полей тела, которые его поднимают).
  const level = rows.map((x) => requiredLevel(x.row, x.body)).reduce<CliLevel>((a, b) => cliLevelJoin(a, b), "read")
  const keyEnough = keyLevel === null ? null : cliLevelCovers(keyLevel, level)
  const human = rows.some((x) => x.row.grant.humanDecision === "yes")
  const irreversible = rows.filter((x) => CLI_IRREVERSIBLE_ACTIONS[x.name] !== undefined)
  const needs = [
    ...(human ? ["--expect <state-token> of what you read (a human decision; only on the person's instruction)"] : []),
    ...(rows.some((x) => isDangerous(x.name, x.row)) ? ["--yes without a terminal (a terminal asks “Are you sure?”)"] : []),
    ...(rows.some((x) => isSecretWrite(x.row)) ? ["the secret only as a file: --from-file <file> or --from-file - (stdin)"] : []),
    ...(level !== "read" ? [`a ${level} key`] : []),
    ...(keyLevel !== null && keyEnough === false
      ? [`this key's level is ${keyLevel} (as of the last sign-in or whoami): the real run refuses with exit code 11 scope-insufficient. ${cliNextForMissing(cliMissingRights(keyLevel, level), keyLevel)}`]
      : []),
  ]
  return {
    dryRun: true,
    command: ["osina", ...c.words].join(" "),
    requests: rows.map((x) => ({ action: x.name, method: x.row.method, path: `${CLI_STABLE_PREFIX}${x.name}` })),
    sequence: c.dryRunRequests !== undefined,
    flags: Object.keys(values).filter((k) => k !== "dry-run" && k !== "json" && values[k] !== undefined && values[k] !== false).map((k) => `--${k}`),
    level,
    keyLevel,
    keyEnough,
    humanDecision: human,
    reversible:
      irreversible.length > 0
        ? "no: it cannot be undone"
        : human
          ? "the decision itself is not withdrawn; its result can be changed only by a later decision"
          : "yes: it changes data that can be changed back the same way",
    needs,
  }
}

export const dryRunText = (p: DryRunPlan): string =>
  [
    "Dry run: nothing was sent, nothing was changed.",
    `${p.sequence && p.requests.length > 1 ? "The requests would be" : "The request would be"}: ${p.requests.map((r) => `${r.method} ${r.path}`).join(p.sequence ? ", then " : " or ")}${p.flags.length === 0 ? "" : ` (flags: ${p.flags.join(" ")})`}`,
    `Key level: ${p.level} (this key: ${p.keyLevel === null ? "level unknown" : `${p.keyLevel} as of the last sign-in or whoami, ${p.keyEnough === true ? "enough" : "NOT enough"}`}). Human decision: ${p.humanDecision ? "yes" : "no"}. Reversible: ${p.reversible}.`,
    ...(p.needs.length === 0 ? [] : ["The real run needs:", ...p.needs.map((n) => `  ${n}`)]),
  ].join("\n")
