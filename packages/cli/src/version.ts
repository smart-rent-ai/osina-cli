/** Версия программы. Держится равной `version` в `packages/cli/package.json` (проверяет тест). */
export const CLI_VERSION = "0.14.11"

/**
 * Признак сборки одним файлом (`pnpm --filter @self/cli bundle`): сборщик
 * подставляет `OSINA_BUNDLED` = `true`. В сборке `tsc` (dist/, из исходников)
 * имени нет — `typeof` даёт `"undefined"` без ошибки. Нужен `osina update`:
 * заменить себя можно, только если программа — один файл.
 */
declare const OSINA_BUNDLED: boolean | undefined
export const CLI_BUNDLED: boolean = typeof OSINA_BUNDLED !== "undefined" && OSINA_BUNDLED === true

/**
 * Отпечаток сборки одним файлом (`scripts/bundle.mjs`): та же версия, но
 * другая сборка (исправление без подъёма номера) — `osina update` предлагает
 * обновиться. Из исходников — `null`.
 */
declare const OSINA_BUILD: string | undefined
export const CLI_BUILD: string | null = typeof OSINA_BUILD === "string" && OSINA_BUILD !== "" ? OSINA_BUILD : null

/**
 * ОТКРЫТЫЙ КЛЮЧ ПОДПИСИ СБОРКИ (оценка дизайна 08.12, находка 4в): base64
 * SPKI Ed25519. Его вшивает сборщик (`scripts/bundle.mjs`) из закрытого
 * ключа — секрета сборки образа; `osina update` принимает только файл с
 * подписью этого ключа (иначе — явный `--allow-unsigned`). Сборка без
 * секрета и запуск из исходников — `null`: проверять нечем.
 */
declare const OSINA_RELEASE_KEY: string | undefined
export const CLI_RELEASE_KEY: string | null = typeof OSINA_RELEASE_KEY === "string" && OSINA_RELEASE_KEY !== "" ? OSINA_RELEASE_KEY : null

/**
 * Время выпуска этой сборки (ISO 8601) — то же, что в подписанном манифесте
 * (`scripts/bundle.mjs`). `osina update` не принимает сборку той же версии со
 * временем выпуска не позже своего (откат на старую сборку). Из исходников —
 * `null`.
 */
declare const OSINA_RELEASED: string | undefined
export const CLI_RELEASED: string | null = typeof OSINA_RELEASED === "string" && OSINA_RELEASED !== "" ? OSINA_RELEASED : null

/**
 * АДРЕС СЕРВЕРА ПО УМОЛЧАНИЮ — только у выпущенной сборки (оценка 4, п. 0).
 * Его вшивает сборщик выпуска (`scripts/bundle.mjs`, константа сборки
 * `OSINA_DEFAULT_URL`). Программа из исходников (`dist/main.js`, тесты)
 * адреса по умолчанию не имеет: без `--url`/`OSINA_URL`/сохранённого входа —
 * отказ кодом 2. Так проверка из исходников с забытым `OSINA_URL` не уходит
 * на боевой стенд.
 */
declare const OSINA_DEFAULT_URL: string | undefined
export const CLI_DEFAULT_SERVER: string | null = typeof OSINA_DEFAULT_URL === "string" && OSINA_DEFAULT_URL !== "" ? OSINA_DEFAULT_URL : null
