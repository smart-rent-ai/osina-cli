/**
 * Правила, которые программа выводит из строки таблицы действий: опасность
 * (подтверждение и `--dry-run`), секретность тела, поля, поднимающие уровень,
 * заранее известная нехватка уровня. Права всё равно решает сервер — здесь
 * только удобство и ранний понятный отказ.
 */
import {
  CLI_IRREVERSIBLE_ACTIONS,
  CLI_LEVEL_WORD,
  cliIsSecretWrite,
  cliLevelCovers,
  cliLevelJoin,
  cliMissingRights,
  cliNextForMissing,
  cliTitleEn,
  cliWhenCheckableOnBody,
  type CliKeyRoute,
  type CliLevel,
} from "@self/shared"
import { isRecord } from "./contract.js"
import { CliError, EXIT } from "./errors.js"

/** Уровни словами — те же, что `--level` и поля `--json` (`read`, `work`, `settings`, `decisions`, `settings+decisions`). */
export const LEVEL_LABEL: Readonly<Record<CliLevel, string>> = CLI_LEVEL_WORD

/** Уровень для человека; `null` — сервер не сообщил или назвал незнакомый. */
export const levelLabel = (level: CliLevel | null): string => (level === null ? "unknown" : LEVEL_LABEL[level])

/**
 * Действия, которые спрашивают «Точно?» и понимают `--dry-run` (план §4.3,
 * справочник §1.9): все решения человека и всё, что меняет, кто решает, —
 * по отметкам таблицы; все необратимые удаления (`CLI_IRREVERSIBLE_ACTIONS`,
 * «настройки» или «решения» — оценка дизайна 08.12, находка 5); плюс поимённо —
 * остановка и откат.
 */
const EXTRA_DANGEROUS: ReadonlySet<string> = new Set(["task.stop", "task.revert"])

export const isDangerous = (name: string, row: CliKeyRoute): boolean =>
  row.grant.humanDecision === "yes" || row.grant.changesWhoDecides || CLI_IRREVERSIBLE_ACTIONS[name] !== undefined || EXTRA_DANGEROUS.has(name)

/** Запись подключения или секрета: тело — только файлом или через stdin. */
export const isSecretWrite = (row: CliKeyRoute): boolean => cliIsSecretWrite(row)

/** Есть ли у строки условие «это не пароль» (`secretConfirmed`). */
export const hasSecretConfirm = (row: CliKeyRoute): boolean => row.bodyRaises.some((c) => c.field === "secretConfirmed")

const valueAt = (body: unknown, path: string): unknown => {
  let cur: unknown = body
  for (const part of path.split(".")) {
    if (!isRecord(cur)) return undefined
    cur = cur[part]
  }
  return cur
}

/**
 * Условие проверяется по одному телу: `= <значение>` (сравнение), «задано»,
 * «есть в теле» (наличие поля). Остальные условия — по смыслу («раздел
 * меняется» — сравнить можно только с тем, что уже на сервере; слова в
 * тексте — `startsPipelineExplicitly`, проверяет `checkSayText`): их решает сервер.
 */
const isCheckableHere = (when: string): boolean => cliWhenCheckableOnBody(when)

const conditionHolds = (when: string, v: unknown): boolean => {
  if (when.startsWith("= ")) return JSON.stringify(v) === (when.slice(2).split(" ")[0] ?? "")
  return true
}

/**
 * Условия тела, которые точно поднимают уровень (условие проверяется по
 * телу) — по ним ранний отказ.
 */
const raisingConditions = (row: CliKeyRoute, body: unknown) =>
  row.bodyRaises.filter((c) => isCheckableHere(c.when) && valueAt(body, c.field) !== undefined && conditionHolds(c.when, valueAt(body, c.field)))

/** Поля тела, которые точно поднимают уровень до «настроек» или «решений». */
export const bodyFieldsRaising = (row: CliKeyRoute, body: unknown): readonly string[] => raisingConditions(row, body).map((c) => c.field)

/**
 * Поля, которые есть в теле, но поднимают ли они уровень — решает сервер
 * (условие по смыслу). Программа не отказывает заранее, а предупреждает.
 * Условие по словам в тексте сообщения не предупреждает: оно у каждого
 * сообщения, предупреждение было бы шумом.
 */
export const bodyFieldsMaybeRaising = (row: CliKeyRoute, body: unknown): readonly string[] =>
  row.bodyRaises
    .filter((c) => !isCheckableHere(c.when) && !c.when.includes("startsPipelineExplicitly") && valueAt(body, c.field) !== undefined)
    .map((c) => c.field)

/** Нужный уровень с учётом тела: уровень строки вместе с правами полей, которые его поднимают. */
export const requiredLevel = (row: CliKeyRoute, body: unknown): CliLevel =>
  raisingConditions(row, body).reduce<CliLevel>((m, c) => cliLevelJoin(m, c.to), row.grant.level)

/**
 * Ранний отказ, если уровень сохранённого ключа известен и ему не хватает
 * права (уровни не вложены: ключу «settings» не хватает «decisions» и
 * наоборот). Неизвестный уровень — запрос уходит, решает сервер.
 */
export const checkLevel = (action: string, row: CliKeyRoute, body: unknown, current: CliLevel | null): void => {
  if (current === null) return
  const required = requiredLevel(row, body)
  if (cliLevelCovers(current, required)) return
  const missing = cliMissingRights(current, required)
  const fields = bodyFieldsRaising(row, body)
  const why =
    row.grant.humanDecision === "yes"
      ? "this is a human decision"
      : row.grant.changesWhoDecides
        ? "this changes who decides"
        : fields.length > 0
          ? `the fields ${fields.join(", ")} need the ${missing.join(" and ")} right`
          : "the action is marked so"
  throw new CliError({
    code: "scope-insufficient",
    exit: EXIT.level,
    message: `${action} (${cliTitleEn(row)}): ${why}; it needs a ${LEVEL_LABEL[required]} key, this key's level is ${LEVEL_LABEL[current]}`,
    next: `${cliNextForMissing(missing)} (Settings → Access keys)`,
    details: { requiredLevel: required, keyLevel: current, missing, action },
  })
}
