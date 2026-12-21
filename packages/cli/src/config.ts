/**
 * Настройки программы и хранение ключа.
 *
 * Где лежит: `$OSINA_CONFIG_DIR`, иначе `$XDG_CONFIG_HOME/osina`, иначе
 * `~/.config/osina` (и на macOS — как у `gh`). Каталог программа создаёт с
 * правами 0700; права уже существующего каталога не меняет, но в чужой или
 * общий (доступный на запись другим) каталог ничего не пишет.
 *  - `config.json` (0600) — адрес сервера, сервер, на котором прошёл вход с
 *    сохранённым ключом, и сведения о ключе без самого ключа (отпечаток,
 *    уровень, имя, начало, срок) — чтобы заранее предупредить о нехватке уровня;
 *  - `token` (0600) — сам ключ, только если человек явно выбрал файл
 *    (`osina login --with-token --store file`).
 * Файлы пишутся во временный файл рядом и переименовываются: запись не идёт
 * по символьной ссылке и не оставляет полузаписанный файл.
 *
 * Порядок поиска ключа: `OSINA_TOKEN` → Связка ключей macOS → файл `token`.
 * Сохранённый ключ (Связка, файл) уходит только на сервер, где прошёл вход;
 * ключ из `OSINA_TOKEN` — только на адрес из `OSINA_URL` (без неё — на адрес
 * по умолчанию выпущенной сборки); флаг `--url` с ним — отказ (оценка 08.12, находка 4).
 * Адрес по умолчанию (`https://app.osina.ai`) есть ТОЛЬКО у выпущенной сборки
 * (`io.defaultServer`, вшивает `scripts/bundle.mjs`); из исходников его нет —
 * отказ кодом 2 (оценка 4, п. 0).
 * `http://` — только для своей машины (localhost, 127.0.0.1, ::1).
 */
import { createHash, randomBytes } from "node:crypto"
import { chmod, lstat, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cliLevelFromStored, type CliLevel } from "@self/shared"
import { isRecord } from "./contract.js"
import { CliError, EXIT } from "./errors.js"
import type { Io } from "./io.js"

/**
 * Адрес по умолчанию: у выпущенной сборки — вшитый; из исходников — отказ
 * кодом 2 (оценка 4, п. 0): проверяющий с забытым `OSINA_URL` не уходит на
 * боевой стенд.
 */
const defaultServerOf = (io: Io): string => {
  const d = io.defaultServer ?? null
  if (d !== null && d !== "") return d
  throw new CliError({
    code: "server-required",
    exit: EXIT.usage,
    message: "No server configured: set OSINA_URL (development build has no default server)",
    next: "Set OSINA_URL=<Osina server URL> or pass --url <url>",
  })
}

/** Имя службы в Связке ключей macOS. */
export const KEYCHAIN_SERVICE = "osina"
const KEYCHAIN_ACCOUNT = "default"

export const configDir = (io: Io): string => {
  const own = io.env.OSINA_CONFIG_DIR
  if (own !== undefined && own !== "") return own
  const xdg = io.env.XDG_CONFIG_HOME
  return join(xdg !== undefined && xdg !== "" ? xdg : join(io.homeDir, ".config"), "osina")
}

export const tokenFilePath = (io: Io): string => join(configDir(io), "token")
const configFilePath = (io: Io): string => join(configDir(io), "config.json")

/** Сведения о ключе без самого ключа. */
export interface CachedKey {
  /** Отпечаток ключа (sha256, начало) — чтобы не применить сведения к другому ключу. */
  readonly fingerprint: string
  readonly level: CliLevel | null
  readonly name: string | null
  readonly prefix: string | null
  readonly expiresAt: string | null
  readonly email: string | null
}

/** Сервер, на котором прошёл вход с сохранённым ключом (`osina login`). */
export interface StoredKeyServer {
  readonly fingerprint: string
  readonly server: string
}

export interface Config {
  readonly server?: string
  readonly key?: CachedKey
  readonly stored?: StoredKeyServer
}

export const fingerprintOf = (token: string): string => createHash("sha256").update(token).digest("hex").slice(0, 16)

/** Начало ключа для показа человеку: `osk_ab…`. */
export const tokenPrefix = (token: string): string => `${token.slice(0, 6)}…`

const myUid = (): number | null => (typeof process.getuid === "function" ? process.getuid() : null)

/**
 * Каталог настроек: созданный программой — 0700; существующий — права не
 * трогаем, но если он чужой или открыт на запись другим (как /tmp), секреты
 * туда не пишем: другой пользователь мог бы подменить файл.
 */
const ensureDir = async (io: Io): Promise<void> => {
  const dir = configDir(io)
  const created = await mkdir(dir, { recursive: true, mode: 0o700 })
  if (created !== undefined) {
    await chmod(dir, 0o700)
    return
  }
  const st = await stat(dir)
  const uid = myUid()
  if ((uid !== null && st.uid !== uid) || (st.mode & 0o022) !== 0) {
    throw new CliError({
      code: "config-dir-insecure",
      exit: EXIT.denied,
      message: `The config folder ${dir} belongs to someone else or is writable by others; the key and settings were not written there`,
      next: "Set your own folder: OSINA_CONFIG_DIR=<folder> (the program creates it with mode 0700)",
    })
  }
}

/**
 * Записать файл с правами 0600: во временный файл рядом (`wx` — только новый,
 * сразу 0600), затем переименовать поверх. Символьная ссылка на месте файла
 * заменяется, а не проходится; старые права старого файла не наследуются.
 */
const writePrivate = async (path: string, content: string): Promise<void> => {
  const tmp = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`
  try {
    await writeFile(tmp, content, { mode: 0o600, flag: "wx" })
    await rename(tmp, path)
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
}

/** Уровень из файла: прежний «full» читается как оба права (`settings+decisions`). */
const levelOf = (v: unknown): CliLevel | null => cliLevelFromStored(v)
const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null)

export const readConfig = async (io: Io): Promise<Config> => {
  let text: string
  try {
    text = await readFile(configFilePath(io), "utf8")
  } catch {
    return {}
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return {}
  }
  if (!isRecord(parsed)) return {}
  const server = typeof parsed.server === "string" ? parsed.server : undefined
  const k = parsed.key
  const key: CachedKey | undefined =
    isRecord(k) && typeof k.fingerprint === "string"
      ? {
          fingerprint: k.fingerprint,
          level: levelOf(k.level),
          name: strOrNull(k.name),
          prefix: strOrNull(k.prefix),
          expiresAt: strOrNull(k.expiresAt),
          email: strOrNull(k.email),
        }
      : undefined
  const st = parsed.stored
  const stored: StoredKeyServer | undefined =
    isRecord(st) && typeof st.fingerprint === "string" && typeof st.server === "string" ? { fingerprint: st.fingerprint, server: st.server } : undefined
  return { ...(server === undefined ? {} : { server }), ...(key === undefined ? {} : { key }), ...(stored === undefined ? {} : { stored }) }
}

export const writeConfig = async (io: Io, config: Config): Promise<void> => {
  await ensureDir(io)
  await writePrivate(configFilePath(io), `${JSON.stringify(config, null, 2)}\n`)
}

/** Свои машины: только на них ключ можно отправлять по `http://`. */
const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"])

/** Нормализовать адрес сервера: https (http — только на свою машину), без хвостового `/`. */
export const normalizeServer = (raw: string): string => {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new CliError({ code: "invalid-url", exit: EXIT.usage, message: `Invalid server URL: ${raw}`, next: "Example: --url https://app.osina.ai" })
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new CliError({ code: "invalid-url", exit: EXIT.usage, message: `The server URL must start with https://: ${raw}`, next: "Example: --url https://app.osina.ai" })
  }
  if (url.protocol === "http:" && !LOCAL_HOSTS.has(url.hostname)) {
    throw new CliError({
      code: "insecure-url",
      exit: EXIT.usage,
      message: `An unencrypted URL (http://) is allowed only for your own machine, not for ${url.hostname}: the key would travel in plain text`,
      next: `Use https://${url.host}`,
    })
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`
}

/** `OSINA_SERVER` без `OSINA_URL` — отказ кодом 2, а не тихий уход на app.osina.ai. */
const refuseOldServerVar = (io: Io): void => {
  if ((io.env.OSINA_SERVER ?? "") === "" || (io.env.OSINA_URL ?? "") !== "") return
  throw new CliError({
    code: "server-required",
    exit: EXIT.usage,
    message: "The OSINA_SERVER variable is not supported: the server URL is set only with OSINA_URL",
    next: "Set OSINA_URL=<server URL> (next to OSINA_TOKEN if the key is in a variable)",
  })
}

/**
 * Адрес сервера: флаг `--url` → `OSINA_URL` → сохранённый при входе →
 * адрес по умолчанию выпущенной сборки (из исходников — отказ кодом 2). Синонима `OSINA_SERVER` нет (ревью безопасности
 * 08.12, п. 7): ключ из `OSINA_TOKEN` смотрит только на `OSINA_URL`, и второе
 * имя адреса увело бы ключ своего стенда на app.osina.ai.
 */
export const resolveServer = (io: Io, flag: string | undefined, config: Config): string => {
  refuseOldServerVar(io)
  const fromEnv = io.env.OSINA_URL
  const raw = flag ?? (fromEnv !== undefined && fromEnv !== "" ? fromEnv : undefined) ?? config.server ?? defaultServerOf(io)
  return normalizeServer(raw)
}

/**
 * Адрес сервера для запроса С КЛЮЧОМ (оценка дизайна 08.12, находка 4).
 * Ключ из `OSINA_TOKEN` уходит только на адрес из переменной `OSINA_URL`
 * (её задаёт тот же, кто задал ключ), без неё — на `https://app.osina.ai`.
 * Флаг `--url` с таким ключом — отказ кодом 2: подставленная агенту команда
 * `osina … --url <чужой>` иначе увела бы ключ. Сохранённый ключ — как раньше
 * (`resolveServer`), его держит `assertTokenServer`.
 */
export const resolveServerForToken = (io: Io, flag: string | undefined, config: Config, found: FoundToken | null): string => {
  refuseOldServerVar(io)
  if (found?.source !== "env") return resolveServer(io, flag, config)
  if (flag !== undefined) {
    normalizeServer(flag)
    throw new CliError({
      code: "url-with-env-token",
      exit: EXIT.usage,
      message: "A key from the OSINA_TOKEN variable goes only to the URL from the OSINA_URL variable; --url is not accepted with it",
      next: "Set the URL next to the key: OSINA_URL=<server URL> (without --url)",
    })
  }
  const env = io.env.OSINA_URL
  return normalizeServer(env !== undefined && env !== "" ? env : defaultServerOf(io))
}

// ── Ключ ─────────────────────────────────────────────────────────────────

export type TokenSource = "env" | "keychain" | "file"

export interface FoundToken {
  readonly token: string
  readonly source: TokenSource
}

export const SOURCE_LABEL: Readonly<Record<TokenSource, string>> = {
  env: "the OSINA_TOKEN variable",
  keychain: "the macOS Keychain",
  file: "a file",
}

const keychainRead = async (io: Io): Promise<string | null> => {
  if (io.platform !== "darwin") return null
  const r = await io.exec("security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w"])
  const token = r.stdout.trim()
  return r.code === 0 && token !== "" ? token : null
}

/**
 * Записать ключ в Связку ключей. Ключ НЕ передаётся аргументом `security`
 * (аргументы видны в списке процессов): команда уходит в stdin интерактивного
 * режима `security -i`. Ключ заранее проверен на алфавит `[A-Za-z0-9_-]` —
 * кавычки не нужны.
 */
const keychainWrite = async (io: Io, token: string): Promise<boolean> => {
  const r = await io.exec("security", ["-i"], `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -w ${token}\n`)
  return r.code === 0 && !/error|fail/i.test(r.stderr)
}

const keychainDelete = async (io: Io): Promise<void> => {
  if (io.platform !== "darwin") return
  await io.exec("security", ["delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT])
}

/** Файл ключа читается, только если это обычный файл (не ссылка), свой и закрыт от других. */
const fileRead = async (io: Io): Promise<string | null> => {
  const path = tokenFilePath(io)
  let st: Awaited<ReturnType<typeof lstat>>
  try {
    st = await lstat(path)
  } catch {
    return null
  }
  const insecure = (why: string, next: string): CliError =>
    new CliError({ code: "token-file-insecure", exit: EXIT.denied, message: `The key file ${path} ${why}; the key was not read`, next })
  if (!st.isFile()) throw insecure("is not a regular file (a symbolic link?)", `Delete it and sign in again: rm ${path} && osina login --with-token --store file`)
  const uid = myUid()
  if (uid !== null && st.uid !== uid) throw insecure("belongs to another user", `Delete it and sign in again: osina login --with-token --store file`)
  if ((st.mode & 0o077) !== 0) throw insecure("is accessible to other users", `Run: chmod 600 ${path}`)
  const token = (await readFile(path, "utf8")).trim()
  return token === "" ? null : token
}

/** Найти ключ: `OSINA_TOKEN` → Связка ключей → файл. */
export const findToken = async (io: Io): Promise<FoundToken | null> => {
  const env = io.env.OSINA_TOKEN?.trim()
  if (env !== undefined && env !== "") return { token: env, source: "env" }
  const kc = await keychainRead(io)
  if (kc !== null) return { token: kc, source: "keychain" }
  const file = await fileRead(io)
  if (file !== null) return { token: file, source: "file" }
  return null
}

/** Сохранённый ключ в данном месте хранения, без `OSINA_TOKEN`: его заменяет новый вход. */
export const findStoredToken = async (io: Io, store: TokenStore): Promise<FoundToken | null> => {
  if (store === "keychain") {
    const kc = await keychainRead(io)
    return kc === null ? null : { token: kc, source: "keychain" }
  }
  const file = await fileRead(io)
  return file === null ? null : { token: file, source: "file" }
}

export const requireToken = async (io: Io): Promise<FoundToken> => {
  const found = await findToken(io)
  if (found !== null) return found
  throw new CliError({
    code: "key-required",
    exit: EXIT.auth,
    message: "No access key found",
    next: "Sign in: osina login (press “Allow” in the browser), or pass the key in the OSINA_TOKEN variable",
  })
}

export type TokenStore = "keychain" | "file"

/** Сохранить ключ. Возвращает, куда сохранён (для текста человеку). */
export const saveToken = async (io: Io, token: string, store: TokenStore): Promise<string> => {
  if (store === "keychain") {
    if (io.platform !== "darwin") {
      throw new CliError({ code: "keychain-unavailable", exit: EXIT.usage, message: "The Keychain exists only on macOS", next: "Repeat with --store file or set OSINA_TOKEN" })
    }
    if (!(await keychainWrite(io, token))) {
      throw new CliError({ code: "keychain-failed", exit: EXIT.unexpected, message: "Could not write the key to the Keychain", next: "Repeat with --store file or set OSINA_TOKEN" })
    }
    return SOURCE_LABEL.keychain
  }
  await ensureDir(io)
  const path = tokenFilePath(io)
  await writePrivate(path, `${token}\n`)
  return `the file ${path} (mode 0600)`
}

/**
 * НАЧАТЫЙ ВХОД, ЖДУЩИЙ ЧЕЛОВЕКА (`osina login --no-wait` → `--resume`).
 *
 * Агент без терминала начинает вход одним вызовом и заканчивает другим.
 * Между ними программа хранит свой секрет входа (`verifier`) и метку
 * (`state`) — в файле 0600 каталога настроек, рядом с ключом. Сам по себе
 * секрет ничего не открывает: нужен ещё код, который покажет страница
 * человеку после «Разрешить».
 */
export interface PendingLogin {
  readonly server: string
  readonly verifier: string
  readonly state: string
  readonly url: string
  readonly level: string
  readonly name: string
  readonly expiresAt: string
}

export const pendingLoginPath = (io: Io): string => join(configDir(io), "login-pending.json")

export const writePendingLogin = async (io: Io, pending: PendingLogin): Promise<void> => {
  await ensureDir(io)
  await writePrivate(pendingLoginPath(io), `${JSON.stringify(pending)}\n`)
}

export const readPendingLogin = async (io: Io): Promise<PendingLogin | null> => {
  let raw: string
  try {
    raw = await readFile(pendingLoginPath(io), "utf8")
  } catch {
    return null
  }
  try {
    const o: unknown = JSON.parse(raw)
    if (!isRecord(o)) return null
    const get = (k: string): string | null => {
      const v = o[k]
      return typeof v === "string" ? v : null
    }
    const server = get("server"), verifier = get("verifier"), state = get("state"), url = get("url"), level = get("level"), name = get("name"), expiresAt = get("expiresAt")
    if (server === null || verifier === null || state === null || url === null || level === null || name === null || expiresAt === null) return null
    return { server, verifier, state, url, level, name, expiresAt }
  } catch {
    return null
  }
}

export const removePendingLogin = async (io: Io): Promise<void> => {
  await rm(pendingLoginPath(io), { force: true })
}

/** Убрать сохранённый ключ отовсюду, где программа его хранит. */
export const removeStoredToken = async (io: Io): Promise<void> => {
  await keychainDelete(io)
  await rm(tokenFilePath(io), { force: true })
}

/**
 * Можно ли отправить ключ на `server`. Ключ из `OSINA_TOKEN` — да: адрес для
 * него выбирает только `resolveServerForToken` (`OSINA_URL` или умолчание,
 * https или своя машина проверены при разборе адреса). Сохранённый — только на сервер, где прошёл вход: иначе
 * `--url`/`OSINA_URL` чужого сервера увели бы ключ.
 */
export const assertTokenServer = (found: FoundToken, server: string, config: Config): void => {
  if (found.source === "env") return
  const bound = config.stored !== undefined && config.stored.fingerprint === fingerprintOf(found.token) ? config.stored.server : null
  if (bound === server) return
  throw new CliError({
    code: "token-server-mismatch",
    exit: EXIT.auth,
    message:
      bound === null
        ? `It is unknown which server the saved key (${SOURCE_LABEL[found.source]}) was issued for; it was not sent to ${server}`
        : `The saved key was issued for ${bound}, but the request goes to ${server}; the key was not sent`,
    next: `Sign in on this server: osina login --url ${server}, or pass its key in the OSINA_TOKEN variable`,
    details: { server, ...(bound === null ? {} : { keyServer: bound }) },
  })
}

/** Сведения о текущем ключе из кэша — только если отпечаток совпал. */
export const cachedKeyFor = (config: Config, token: string): CachedKey | null =>
  config.key !== undefined && config.key.fingerprint === fingerprintOf(token) ? config.key : null
