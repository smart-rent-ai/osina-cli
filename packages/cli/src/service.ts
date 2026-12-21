/**
 * Служебные команды (справочник §14) и горячие команды со строгим видом ответа
 * этого среза: `whoami`, `auth keys`, `logout` (ручки ключей — сервер С1б).
 */
import { CLI_SURFACE, cliCanConfigure, cliCanDecide, cliCompareVersions, cliNamesOf, cliTitleEn, cliReleaseManifestText, type CliKeyRoute, type CliMethod } from "@self/shared"
import { bodyFromFlags } from "./body.js"
import { createHash, createPublicKey, verify as verifySignature } from "node:crypto"
import { constants as fsConstants } from "node:fs"
import { access, chmod, realpath, rename, rm, writeFile } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { DEFAULT_TIMEOUT_MS, flagBool, flagList, flagString, parseDuration, type Command, type Ctx } from "./command.js"
import {
  AUTH_KEYS_ACTION,
  INSTALL_SCRIPT_PATH,
  keyPrefixOf,
  LOGOUT_ACTION,
  LOGOUT_REQUEST,
  parseKeyList,
  parseLogout,
  parseServerVersion,
  parseWhoami,
  PROGRAM_FILE_PATH,
  SERVER_VERSION_PATH,
  stableUrl,
  TOKEN_RE,
  type ServerVersion,
  type Whoami,
} from "./contract.js"
import {
  assertTokenServer,
  fingerprintOf,
  findStoredToken,
  findToken,
  normalizeServer,
  readConfig,
  readPendingLogin,
  removePendingLogin,
  removeStoredToken,
  resolveServerForToken,
  saveToken,
  SOURCE_LABEL,
  tokenFilePath,
  tokenPrefix,
  writeConfig,
  writePendingLogin,
  type Config,
  type TokenStore,
} from "./config.js"
import { CliError, EXIT, usageError } from "./errors.js"
import { GUIDE_TEXT } from "./guide.js"
import { installedTargets, skillInstall, type SkillTarget } from "./skill.js"
import { beginLogin, defaultKeyName, exchangeCode, LOGIN_LEVELS, LOGIN_NOT_PENDING, LOGIN_EXPIRED, LOGIN_TTL_MS, hasDisplay, isFinalLoginError, loginInteractive, newPkce, normalizeAuthCode, shortAuthorizeUrl, RESUME_WAIT_MS, waitForAllow, waitingForPerson, waitingText } from "./login-code.js"
import { FOREIGN_MARK, foreignInline, PROJECT_PREFIX_RE, READ_COMMANDS, resolveProjectRef } from "./read-commands.js"
import { GATE_COMMANDS } from "./gate-commands.js"
import { PROJECT_COMMANDS } from "./project-commands.js"
import { beforeSend } from "./generated.js"
import type { HttpClient } from "./http.js"
import { printUnpinned } from "./respond.js"
import { isDangerous, isSecretWrite, LEVEL_LABEL, levelLabel } from "./rules.js"
import { clientFor, GIT_PROJECT_KEY, gitProject, openSession } from "./session.js"
import { CLI_VERSION } from "./version.js"
import { WRITE_COMMANDS } from "./write-commands.js"
import { DECISION_COMMANDS } from "./decision-commands.js"
// Администрирование — только просмотр (С9).
import { ADMIN_COMMANDS } from "./admin-commands.js"

/** Набор стабильных имён, который знает программа. */
export const SURFACE_VERSION = "cli/v1"

const NO_DETAILS = (): string => ""

const formatDate = (iso: string | null): string | null => {
  if (iso === null) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number): string => String(n).padStart(2, "0")
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`
}

const drift = (what: string): CliError =>
  new CliError({
    code: "cli-contract-drift",
    exit: EXIT.unexpected,
    message: `The server response to “${what}” did not match the pinned shape`,
    next: "Report the error and attach the --json output. Check the versions: osina version",
  })

// ── whoami ──────────────────────────────────────────────────────────────

const fetchWhoami = async (client: HttpClient, token: string): Promise<Whoami> => {
  const res = await client.send({ method: "GET", path: stableUrl("whoami", new Map(), new URLSearchParams()), token })
  const parsed = parseWhoami(res.body)
  if (parsed === null) throw drift("who am I")
  return parsed.key === null ? parsed : { ...parsed, key: { ...parsed.key, prefix: keyPrefixOf(token) } }
}

/**
 * Запомнить сведения о ключе (без самого ключа) — для раннего отказа по
 * уровню. `loginServer` — только при входе: сервер, на котором сохранён ключ
 * (на другие сохранённый ключ не уйдёт).
 */
const rememberKey = async (ctx: Ctx, config: Config, token: string, who: Whoami, loginServer?: string): Promise<void> => {
  const next: Config = {
    ...config,
    ...(loginServer === undefined ? {} : { server: loginServer, stored: { fingerprint: fingerprintOf(token), server: loginServer } }),
    key: {
      fingerprint: fingerprintOf(token),
      level: who.key?.level ?? null,
      name: who.key?.name ?? null,
      prefix: who.key?.prefix ?? null,
      expiresAt: who.key?.expiresAt ?? null,
      email: who.user.email,
    },
  }
  try {
    await writeConfig(ctx.io, next)
  } catch (e) {
    if (loginServer !== undefined) throw e
    ctx.out.warn("could not save the key details in the settings")
  }
}

/**
 * Имя ключа — отдельной строкой, в одну строку. Простое имя своего ключа
 * («agent-vm», «Claude Code on agent-vm») — без метки чужого текста; имя, в
 * котором есть что-то кроме букв, цифр, пробелов и `.-_'()` (двоеточие,
 * знаки команд), — с меткой: так имя-приманка не читается словами программы
 * (оценка 3, п. 2).
 */
const PLAIN_KEY_NAME_RE = /^[\p{L}\p{N} ._'()-]{1,60}$/u
const keyNameLine = (name: string): string => {
  const flat = foreignInline(name)
  return PLAIN_KEY_NAME_RE.test(flat) ? `Key name: ${flat}` : `Key name: ${FOREIGN_MARK}${flat}`
}

const keyLine = (who: Whoami, token: string): string => {
  if (who.key === null) return `Key: ${tokenPrefix(token)}, the server did not report the level`
  const until = formatDate(who.key.expiresAt)
  return [
    `Key: ${who.key.prefix ?? tokenPrefix(token)}, level ${levelLabel(who.key.level)}${until === null ? "" : `, until ${until}`}`,
    ...(who.key.name === null ? [] : [keyNameLine(who.key.name)]),
  ].join("\n")
}

const whoamiText = (who: Whoami, server: string, token: string): string => {
  const lines = [`You: ${who.user.email}`, `Server: ${server}`, keyLine(who, token)]
  if (who.key !== null && who.key.level !== null && !cliCanDecide(who.key.level)) lines.push("Human decisions (gates, approvals) are not available with this key.")
  if (who.key !== null && who.key.level !== null && !cliCanConfigure(who.key.level) && cliCanDecide(who.key.level)) lines.push("Project settings and connections are not available with this key.")
  return lines.join("\n")
}

const whoamiData = (who: Whoami, server: string): Readonly<Record<string, unknown>> => ({ user: who.user, key: who.key, server })

const whoami: Command = {
  words: ["whoami"],
  summary: "Who you are on the Osina server and with which key (asks the server; for diagnosing the key itself: osina auth status)",
  flags: [],
  maxPositionals: 0,
  action: "whoami",
  hot: true,
  details: () =>
    [
      "Key level: read. Human decision: no (view only).",
      "Request: GET /api/cli/v1/whoami. Response pinned: user.id, user.email, key (level, name, prefix, expiry), server.",
      "Call this first: the key level shows whether you may make human decisions yourself.",
    ].join("\n"),
  examples: ["osina whoami", "osina whoami --json"],
  run: async (ctx) => {
    const s = await openSession(ctx)
    const who = await fetchWhoami(s.client, s.found.token)
    await rememberKey(ctx, ctx.config, s.found.token, who)
    if (ctx.out.json) ctx.out.jsonOk(whoamiData(who, s.client.server), false, ["key.name"])
    else ctx.out.data(whoamiText(who, s.client.server, s.found.token))
    return EXIT.ok
  },
}

// ── login / logout ──────────────────────────────────────────────────────

/** Где лежит ключ — одной спокойной строкой после входа. */
const savedLine = (ctx: Ctx, store: TokenStore, where: string): string =>
  store === "file" ? `Key saved to ${tokenFilePath(ctx.io)} (readable only by you).` : `Key saved to ${where}.`

/**
 * ПРЕЖНИЙ КЛЮЧ ПРИ НОВОМ ВХОДЕ (живой прогон 18.12). Новый вход кладёт ключ
 * поверх сохранённого, а прежний оставался действующим на сервере: за один
 * онбординг у агента копилось три «сироты» на полгода, и человек гасил их
 * руками. Теперь прежний ключ этого же места хранения и этого же сервера
 * отзывается — так же, как `osina logout`. Ключ из `OSINA_TOKEN` и ключ
 * другого сервера не трогаются; `--keep-previous` оставляет прежний ключ.
 */
const previousStoredKey = async (ctx: Ctx, server: string, token: string, store: TokenStore): Promise<string | null> => {
  // Только то место хранения, куда ляжет новый ключ: ключ из другого места
  // остался бы там отозванным и заслонял бы новый (ревью 18.12).
  const stored = await findStoredToken(ctx.io, store).catch(() => null)
  if (stored === null || stored.token === token) return null
  // Тот же ключ в OSINA_TOKEN — им продолжат пользоваться: не гасить.
  if (stored.token === ctx.io.env.OSINA_TOKEN?.trim()) return null
  try {
    assertTokenServer(stored, server, ctx.config)
  } catch {
    return null
  }
  ctx.out.addSecret(stored.token)
  return stored.token
}

/** Отозвать прежний ключ на сервере; `false` — не вышло (человеку — отозвать в браузере). */
const revokeKey = async (client: HttpClient, token: string): Promise<boolean> => {
  try {
    const res = await client.raw({ method: LOGOUT_REQUEST.method, path: LOGOUT_REQUEST.path, body: {}, token })
    return res.status >= 200 && res.status < 300 && parseLogout(res.body)?.revoked === true
  } catch {
    return false
  }
}

/** Сохранить принятый ключ и сказать, кто вошёл: общий конец `--with-token` и входа через браузер. */
const finishLogin = async (ctx: Ctx, client: HttpClient, token: string, store: TokenStore, byBrowser: boolean): Promise<void> => {
  const who = await fetchWhoami(client, token)
  // Прежний ключ ищется ДО записи нового: запись его затрёт. Отзывается ПОСЛЕ:
  // сбой посередине не должен оставить человека без ключа.
  // Только вход через браузер: готовый ключ (--with-token) часто ещё живёт в CI
  // или на другой машине, его прежний ключ человек гасит сам.
  const previous = !byBrowser || flagBool(ctx.values, "keep-previous") ? null : await previousStoredKey(ctx, client.server, token, store)
  // Сначала сервер ключа, потом сам ключ: без записи о сервере сохранённый ключ никуда не уйдёт.
  await rememberKey(ctx, ctx.config, token, who, client.server)
  const where = await saveToken(ctx.io, token, store)
  const replaced = previous === null ? null : { keyPrefix: tokenPrefix(previous), revoked: await revokeKey(client, previous) }
  const replacedLine =
    replaced === null
      ? []
      : replaced.revoked
        ? [`Previous key ${replaced.keyPrefix} revoked: a new sign-in replaces it.`]
        : []
  if (replaced !== null && !replaced.revoked) ctx.out.warn(`the previous key ${replaced.keyPrefix} was not revoked on the server: revoke it in the browser, Settings → Access keys`)
  const envToken = ctx.io.env.OSINA_TOKEN
  if (envToken !== undefined && envToken.trim() !== "" && envToken.trim() !== token) {
    ctx.out.warn("the OSINA_TOKEN variable is set and overrides the saved key; remove it so this one is used")
  }
  if (ctx.out.json) {
    ctx.out.jsonOk({ user: who.user, key: who.key, server: client.server, stored: store, ...(byBrowser ? { via: "browser" } : {}), ...(replaced === null ? {} : { previousKey: replaced }) }, false, ["key.name"])
    return
  }
  if (byBrowser) {
    ctx.out.data([`Signed in.`, whoamiText(who, client.server, token), savedLine(ctx, store, where), ...replacedLine].join("\n"))
    return
  }
  const level = who.key === null ? "the server did not report the level" : `level ${levelLabel(who.key.level)}`
  const until = formatDate(who.key?.expiresAt ?? null)
  const name = who.key?.name === null || who.key?.name === undefined ? [] : [keyNameLine(who.key.name)]
  ctx.out.data([`Key accepted: ${who.user.email}, ${level}${until === null ? "" : `, until ${until}`}.`, ...name, savedLine(ctx, store, where), ...replacedLine].join("\n"))
}

const login: Command = {
  words: ["login"],
  summary: "Sign in: one click in the browser (“Allow”), or a key from stdin (--with-token)",
  flags: [
    { name: "level", type: "string", value: "<read|work|settings|decisions|settings+decisions>", help: "Key level to ask for (work by default); the person can change it in the browser" },
    { name: "name", type: "string", value: "<name>", help: "Key name shown to the person (by default the computer name and the agent, e.g. “Claude Code on agent-vm”)" },
    { name: "no-browser", type: "boolean", help: "Do not open the browser: print the link to open on any device; the program receives the key after “Allow” (same as OSINA_NO_BROWSER=1)" },
    { name: "no-wait", type: "boolean", help: "For agents: print the link for the person and exit at once (exit code 12); finish later with --resume" },
    { name: "resume", type: "boolean", help: "Finish a sign-in started with --no-wait: wait until the person presses “Allow”, then save the key" },
    { name: "for", type: "string", value: "<duration>", help: "With --resume: how long to wait for “Allow”: 90s, 5m (default 5m, at most 10m); 0 means check once" },
    { name: "code", type: "string", value: "<code>", help: "With --resume: the code the page showed after “Allow” (like BCDF-GHJK-LMNP); only if the person sent it — not needed otherwise" },
    { name: "wait", type: "string", value: "<duration>", help: "How long to wait for “Allow” in the browser: 90s, 5m (default and maximum 10m)" },
    { name: "with-token", type: "boolean", help: "Read a ready key from stdin" },
    { name: "store", type: "string", value: "<keychain|file>", help: "Where to store the key: the macOS Keychain (default on macOS) or a 0600 file in the config folder (default elsewhere)" },
    { name: "keep-previous", type: "boolean", help: "Do not revoke the key this sign-in replaces (by default a browser sign-in revokes the previous saved key for this server, as osina logout does; --with-token never revokes)" },
  ],
  maxPositionals: 1,
  details: () =>
    [
      "Sign-in in the browser (default, for a person at the terminal):",
      "  osina login",
      "The program opens the browser on the page that asks whether to allow the program on this computer (by its key name) to work on your behalf.",
      "If you are not signed in to Osina in the browser, the page asks you to sign in first and comes back.",
      "Press “Allow” — the browser hands the key to the program on this computer (127.0.0.1 only), and the page says “Done, go back to the terminal”.",
      "No browser here (SSH, a server, --no-browser, no DISPLAY on Linux): the program prints a link; open it on any device and press “Allow” — the program receives the key by itself. Pasting the code the page can show also works.",
      "",
      "If you are an agent (no terminal: stdin is not a TTY, each call is separate):",
      "  1. osina login --no-wait --json      → exit code 12, error.details.url is the link, error.details.expiresAt the deadline",
      "  2. Send the person the link and ask them to press “Allow”. They do not need to send you anything back.",
      "     Do not open the link yourself and do not press “Allow” for the person.",
      "  3. osina login --resume              → waits for “Allow” (up to 5 min), then signed in (exit code 0)",
      "  Still not pressed when the wait ends: exit code 12 again — remind the person and run osina login --resume once more.",
      "  --for 2m waits up to 2 minutes; --for 0 checks once and does not wait.",
      "  If the person sends you the code the page shows (older habit), osina login --resume --code <code> also works.",
      "  After signing in, tell the person which account the key belongs to (data.user.email); if it is not theirs, run osina logout and start again.",
      "  Without a terminal, plain osina login behaves like --no-wait.",
      "  With --json, stdout holds only the JSON object; the instruction for the person is in error.details.instruction.",
      "  The key level is work by default. Ask for --level decisions (or settings, settings+decisions) only when the person explicitly asked: they pick the level on the page and press “Allow”.",
      "  The program registers the start of the sign-in on the server first, so the page shows the person when and from which address it began.",
      "",
      "Levels: read — view only; work — drive tasks; settings — plus project settings and connections, no gate decisions; decisions — plus human decisions at gates, no settings; settings+decisions — both. Ask for the lowest level the job needs.",
      "The link lives 10 minutes; the key is handed over once. No password is asked at any level: the person is already signed in to the app.",
      "Exit codes: 12 login-waiting — the person has not pressed “Allow” yet; 3 login-denied — the person pressed “Decline” (do not repeat); 3 login-code-invalid — the code is mistyped; 3 login-code-other-sign-in — the code is from another sign-in; 4 login-expired — start again; 13 cli-off — terminal sign-in is turned off on the server.",
      "",
      "A key issued in the browser (Settings → Access keys), for CI and servers:",
      "  pbpaste | osina login --with-token            (macOS: the key goes to the Keychain)",
      "  osina login --with-token < key                (Linux and others: the file ~/.config/osina/token with mode 0600)",
      "Where the key is stored: macOS — the Keychain; elsewhere — a 0600 file in the config folder. --store keychain|file chooses explicitly; osina auth status shows where the key is.",
      "The key is read only from stdin, never as an argument: arguments are visible in the process list.",
      "Before saving, the key is checked on the server (like osina whoami).",
      "Instead of signing in you can set the OSINA_TOKEN variable; it overrides the saved key.",
    ].join("\n"),
  examples: [
    "osina login",
    "osina login --level read --name ci-runner --no-browser",
    "osina login --no-wait --json",
    "osina login --resume",
    "osina login --resume --for 0",
    "osina login --resume --code BCDF-GHJK-LMNP",
    "osina login --with-token",
    "osina login --with-token --store file",
    "osina login --with-token --url https://app.osina.ai",
  ],
  run: async (ctx) => {
    if (ctx.positionals.length > 0) {
      throw usageError("The key cannot be passed as an argument: arguments are visible in the process list", "login", "token-as-argument")
    }
    const withToken = flagBool(ctx.values, "with-token")
    const resume = flagBool(ctx.values, "resume")
    const noWait = flagBool(ctx.values, "no-wait")
    const levelFlag = flagString(ctx.values, "level")
    const nameFlag = flagString(ctx.values, "name")
    const codeFlag = flagString(ctx.values, "code")
    const waitFlag = flagString(ctx.values, "wait")
    const forFlag = flagString(ctx.values, "for")
    if (withToken && (levelFlag !== undefined || nameFlag !== undefined || resume || noWait || codeFlag !== undefined)) {
      throw usageError("--level, --name, --no-wait, --resume and --code are only for the sign-in in the browser: a ready key already has a level and a name", "login")
    }
    if (resume && (levelFlag !== undefined || nameFlag !== undefined || noWait)) {
      throw usageError("--resume finishes the started sign-in: its level and name are already chosen", "login")
    }
    if (codeFlag !== undefined && !resume) throw usageError("--code goes with --resume: osina login --resume --code <code>", "login")
    // Ключ сохраняет --resume, поэтому и решение «не гасить прежний» — его (ревью 18.12).
    if (noWait && flagBool(ctx.values, "keep-previous")) throw usageError("--keep-previous goes with the call that saves the key: osina login --resume --keep-previous", "login")
    if (forFlag !== undefined && (!resume || codeFlag !== undefined)) throw usageError("--for goes with --resume (without --code): osina login --resume --for 2m", "login")
    const resumeWaitMs = forFlag === undefined ? RESUME_WAIT_MS : forFlag.trim() === "0" ? 0 : Math.min(parseDuration(forFlag), LOGIN_TTL_MS)
    const level = LOGIN_LEVELS.find((l) => l === (levelFlag ?? "work"))
    if (level === undefined) throw usageError(`--level: read, work, settings, decisions or settings+decisions, not ${levelFlag ?? ""}`, "login")
    const name = (nameFlag ?? defaultKeyName(ctx.io.env)).trim()
    if (name === "" || name.length > 60) throw usageError("--name: from 1 to 60 characters", "login")
    const waitMs = waitFlag === undefined ? LOGIN_TTL_MS : Math.min(parseDuration(waitFlag), LOGIN_TTL_MS)
    const storeFlag = flagString(ctx.values, "store")
    if (storeFlag !== undefined && storeFlag !== "keychain" && storeFlag !== "file") {
      throw usageError(`--store: keychain or file, not ${storeFlag}`, "login")
    }
    // Где хранить — решается ДО входа: подтверждённый ключ, которому некуда лечь, пропал бы.
    // macOS — Связка ключей; иначе — файл 0600 в каталоге настроек (строка об
    // этом печатается после входа). --store — явный выбор.
    const store: TokenStore = storeFlag ?? (ctx.io.platform === "darwin" ? "keychain" : "file")
    const client = clientFor(ctx)
    if (resume) {
      const pending = await readPendingLogin(ctx.io)
      if (pending === null || pending.server !== client.server) {
        const signedIn = ctx.config.stored?.server === client.server
        throw LOGIN_NOT_PENDING(signedIn)
      }
      if (Date.parse(pending.expiresAt) <= Date.now()) {
        await removePendingLogin(ctx.io)
        throw LOGIN_EXPIRED()
      }
      ctx.out.addSecret(pending.verifier)
      if (codeFlag === undefined) {
        // Без кода: ждать «Разрешить», забирая ключ по сохранённому секрету
        // (0.14.0) — человеку переносить ничего не нужно.
        if (resumeWaitMs > 0 && !ctx.out.json) ctx.io.writeErr(`Waiting for the person to press “Allow” (up to ${resumeWaitMs >= 60_000 ? `${Math.round(resumeWaitMs / 60_000)} min` : `${Math.max(1, Math.round(resumeWaitMs / 1000))} s`})…\n`)
        let got: string | null
        try {
          got = await waitForAllow(ctx, client, pending.verifier, resumeWaitMs)
        } catch (e) {
          // Убрать начатый вход только на окончательном итоге (отказ, срок, «уже
          // выдан»): сбой связи или выкатка сервера не должны терять секрет входа.
          if (isFinalLoginError(e)) await removePendingLogin(ctx.io)
          throw e
        }
        if (got === null) {
          // С --json в stdout — только JSON (инструкция — в error.details); текст — без --json.
          if (!ctx.out.json) ctx.io.writeErr(waitingText(pending.url))
          throw waitingForPerson(pending)
        }
        await removePendingLogin(ctx.io)
        await finishLogin(ctx, client, got, store, true)
        return EXIT.ok
      }
      const raw = codeFlag
      const code = normalizeAuthCode(raw)
      if (code === null) {
        throw new CliError({
          code: "login-code-invalid",
          exit: EXIT.refused,
          message: "This is not a sign-in code: 12 letters, like BCDF-GHJK-LMNP",
          next: "Copy the code from the page exactly and repeat: osina login --resume --code <code>",
        })
      }
      let token: string
      try {
        token = await exchangeCode(ctx, client, code, pending.verifier)
      } catch (e) {
        // Неверно набранный код и сбой связи можно повторить; окончательный итог — вход окончен.
        if (isFinalLoginError(e)) await removePendingLogin(ctx.io)
        throw e
      }
      await removePendingLogin(ctx.io)
      await finishLogin(ctx, client, token, store, true)
      return EXIT.ok
    }
    if (!withToken) {
      // Каталог настроек проверяется ДО входа (та же запись, что после): ключ,
      // выданный один раз, не должен пропасть из-за чужого каталога.
      await writeConfig(ctx.io, ctx.config)
      const req = { level, name }
      if (noWait || !ctx.io.stdinIsTTY) {
        // Агент без терминала: сохранить секрет, напечатать ссылку, выйти.
        const p = newPkce()
        ctx.out.addSecret(p.verifier)
        await beginLogin(client, p, req, "paste")
        const url = shortAuthorizeUrl(client.server, p.challenge)
        const pending = { server: client.server, verifier: p.verifier, state: p.state, url, level, name, expiresAt: new Date(Date.now() + LOGIN_TTL_MS).toISOString() }
        await writePendingLogin(ctx.io, pending)
        if (!ctx.out.json) ctx.io.writeErr(waitingText(url))
        throw waitingForPerson(pending)
      }
      const noBrowser = flagBool(ctx.values, "no-browser") || (ctx.io.env.OSINA_NO_BROWSER ?? "") !== ""
      const openBrowser = !noBrowser && ctx.io.stderrIsTTY && hasDisplay(ctx.io)
      const token = await loginInteractive(ctx, client, req, { openBrowser, waitMs })
      await finishLogin(ctx, client, token, store, true)
      return EXIT.ok
    }
    if (ctx.io.stdinIsTTY) {
      throw new CliError({
        code: "token-stdin-required",
        exit: EXIT.usage,
        message: "The key is read from stdin, but stdin is a terminal",
        next: "Pass the key as a stream: pbpaste | osina login --with-token, or osina login --with-token < file; or sign in in the browser: osina login",
      })
    }
    const token = (await ctx.io.readStdin()).trim()
    ctx.out.addSecret(token)
    if (!TOKEN_RE.test(token)) {
      throw new CliError({
        code: "token-malformed",
        exit: EXIT.usage,
        message: "This does not look like an Osina access key (a key starts with osk_)",
        next: "Copy the whole key from Settings → Access keys",
      })
    }
    await finishLogin(ctx, client, token, store, false)
    return EXIT.ok
  },
}

const logout: Command = {
  words: ["logout"],
  summary: "Sign out: revoke the current key on the server and remove it from this computer",
  flags: [],
  maxPositionals: 0,
  action: LOGOUT_ACTION,
  details: () =>
    [
      "Key level: read. Human decision: no (revoking your own key decides nothing for the person).",
      `Request: ${LOGOUT_REQUEST.method} ${LOGOUT_REQUEST.path} → { revoked, keyId }. Not retried.`,
      "Revokes only the current key; other keys are revoked in the browser (Settings → Access keys).",
      "If the key is set in the OSINA_TOKEN variable, the program revokes it and reminds you to remove the variable; the saved key (Keychain, file) is not touched.",
      "If the server did not revoke the key (a refusal or no connection), the key is still removed from the computer, and the program says it must be revoked in the browser.",
    ].join("\n"),
  examples: ["osina logout", "osina logout --json"],
  run: async (ctx) => {
    const found = await findToken(ctx.io)
    if (found === null) {
      throw new CliError({ code: "key-required", exit: EXIT.auth, message: "No access key found; nothing to sign out of", next: "Sign in: osina login" })
    }
    ctx.out.addSecret(found.token)
    const client = clientFor(ctx, resolveServerForToken(ctx.io, flagString(ctx.values, "url"), ctx.config, found))
    let revoked = false
    let reason: string | null = null
    try {
      assertTokenServer(found, client.server, ctx.config)
      const res = await client.raw({ method: LOGOUT_REQUEST.method, path: LOGOUT_REQUEST.path, body: {}, token: found.token })
      const answer = res.status >= 200 && res.status < 300 ? parseLogout(res.body) : null
      revoked = answer?.revoked === true
      if (!revoked) reason = answer === null ? `the server answered ${res.status}` : "the server reported that the key was not revoked"
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e)
    }
    const removedLocally = found.source !== "env"
    if (removedLocally) await removeStoredToken(ctx.io)
    const config = await readConfig(ctx.io)
    const fp = fingerprintOf(found.token)
    const dropKey = config.key?.fingerprint === fp
    const dropStored = removedLocally && config.stored !== undefined
    if (dropKey || dropStored) {
      const { key, stored, ...rest } = config
      await writeConfig(ctx.io, { ...rest, ...(dropKey || key === undefined ? {} : { key }), ...(dropStored || stored === undefined ? {} : { stored }) })
    }
    if (!revoked) ctx.out.warn(`the key was not revoked on the server (${reason ?? "reason unknown"}): revoke it in the browser, Settings → Access keys`)
    if (!removedLocally) ctx.out.warn("the key is set in the OSINA_TOKEN variable: remove it from the environment; the saved key (if any) is not touched")
    if (ctx.out.json) ctx.out.jsonOk({ keyPrefix: tokenPrefix(found.token), revoked, removedLocally }, false)
    else {
      const where = removedLocally ? " and removed from this computer" : ""
      ctx.out.data(revoked ? `Key ${tokenPrefix(found.token)} revoked${where}.` : removedLocally ? `Key ${tokenPrefix(found.token)} removed from this computer.` : `Key ${tokenPrefix(found.token)} neither revoked nor removed.`)
    }
    return EXIT.ok
  },
}

// ── auth status / auth keys ─────────────────────────────────────────────

const authStatus: Command = {
  words: ["auth", "status"],
  summary: "Diagnose the key: where it is stored, whether the Osina server accepts it, its level and expiry (who you are: osina whoami)",
  flags: [],
  maxPositionals: 0,
  details: () =>
    "Unlike whoami, it also shows local details (where the key comes from, its prefix) even if the server did not accept the key.\nExit code: 0, the key is accepted; 4, no key or the server did not accept it; 5, the server is unavailable.",
  examples: ["osina auth status", "osina auth status --json"],
  run: async (ctx) => {
    const found = await findToken(ctx.io)
    const server = resolveServerForToken(ctx.io, flagString(ctx.values, "url"), ctx.config, found)
    if (found === null) {
      throw new CliError({
        code: "key-required",
        exit: EXIT.auth,
        message: `No access key found (server ${server})`,
        next: "Sign in again: osina login (or set the key in OSINA_TOKEN)",
      })
    }
    ctx.out.addSecret(found.token)
    // Где лежит ключ (оценка 3, п. 8): путь файла, Связка ключей или переменная.
    const location = found.source === "file" ? tokenFilePath(ctx.io) : SOURCE_LABEL[found.source]
    const local = { source: found.source, location, prefix: tokenPrefix(found.token), server }
    const client = clientFor(ctx, server)
    let who: Whoami
    try {
      assertTokenServer(found, client.server, ctx.config)
      who = await fetchWhoami(client, found.token)
    } catch (e) {
      if (e instanceof CliError) {
        if (!ctx.out.json) ctx.out.info(`Key: ${SOURCE_LABEL[found.source]}, ${local.prefix}\nServer: ${server}`)
        throw e.with({ message: `The key (${SOURCE_LABEL[found.source]}) did not pass the check: ${e.message}`, details: { ...local, ...(e.details ?? {}) } })
      }
      throw e
    }
    await rememberKey(ctx, ctx.config, found.token, who)
    if (ctx.out.json) ctx.out.jsonOk({ ...local, accepted: true, user: who.user, key: who.key }, false, ["key.name"])
    else ctx.out.data([`Key: ${local.prefix}, stored in ${location}`, `Server: ${server}`, `Accepted: ${who.user.email}`, keyLine(who, found.token)].join("\n"))
    return EXIT.ok
  },
}

const authKeys: Command = {
  words: ["auth", "keys"],
  summary: "My access keys: name, level, expiry, last use",
  flags: [],
  maxPositionals: 0,
  action: AUTH_KEYS_ACTION,
  hot: true,
  details: () =>
    [
      "Key level: read. Human decision: no.",
      "Only the current key can be revoked: osina logout; other keys in the browser (Settings → Access keys).",
      "Request: GET /api/cli/v1/auth.keys. Response pinned: keys (id, name, level, prefix, createdAt, expiresAt, lastUsedAt, revokedAt, current, issuedFrom), maxActive.",
      "A key sees only active keys; revoked and expired ones are in the browser. An unknown level shows as “unknown”.",
    ].join("\n"),
  examples: ["osina auth keys", "osina auth keys --json"],
  run: async (ctx) => {
    const s = await openSession(ctx)
    const res = await s.client.send({ method: "GET", path: stableUrl(AUTH_KEYS_ACTION, new Map(), new URLSearchParams()), token: s.found.token })
    const list = parseKeyList(res.body)
    if (list === null) throw drift("my keys")
    const { keys, maxActive } = list
    if (ctx.out.json) {
      ctx.out.jsonOk({ keys, maxActive }, false, ["keys[].name"])
      return EXIT.ok
    }
    // Имя ключа пишет человек — последней колонкой, с меткой: после него на строке ничего нет.
    const rows = keys.map((k) => [k.current ? "*" : " ", levelLabel(k.level), k.prefix ?? "—", formatDate(k.expiresAt) ?? "—", formatDate(k.lastUsedAt) ?? "—", k.name === null ? "—" : `${FOREIGN_MARK}${foreignInline(k.name)}`])
    const head = [" ", "LEVEL", "PREFIX", "UNTIL", "LAST USED", "NAME"]
    const all = [head, ...rows]
    const widths = head.map((_, i) => Math.max(...all.map((r) => (r[i] ?? "").length)))
    ctx.out.data(all.map((r) => r.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  ").trimEnd()).join("\n"))
    if (maxActive !== null) ctx.out.data(`Active keys: ${keys.length} of ${maxActive}.`)
    ctx.out.data("To revoke another key: Settings → Access keys. To revoke this one: osina logout")
    return EXIT.ok
  },
}

// ── link / unlink ───────────────────────────────────────────────────────

/** Id проекта — UUID: заодно отсекает значение с `-` в начале и перевод строки (их нельзя писать в git config). */
const PROJECT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const requireProjectId = (id: string): void => {
  if (!PROJECT_ID_RE.test(id)) {
    throw usageError(`A project is its id (2b7e40aa-0000-4000-8000-000000000000) or the first 8 characters of it (2b7e40aa), not ${JSON.stringify(id)}`, "link", "invalid-project-id")
  }
}

const requireGitRepo = async (ctx: Ctx): Promise<void> => {
  const r = await ctx.io.exec("git", ["-C", ctx.io.cwd, "rev-parse", "--git-dir"])
  if (r.code !== 0) {
    throw new CliError({ code: "not-a-git-repo", exit: EXIT.usage, message: "The current folder is not a git repository", next: "Use --project or OSINA_PROJECT" })
  }
}

interface ProjectRow {
  readonly id: string
  readonly name: string
}

const listProjects = async (ctx: Ctx): Promise<readonly ProjectRow[]> => {
  const s = await openSession(ctx)
  const res = await s.client.send({ method: "GET", path: stableUrl("project.list", new Map(), new URLSearchParams()), token: s.found.token })
  const body = res.body
  const arr: unknown = Array.isArray(body) ? body : typeof body === "object" && body !== null && "projects" in body ? body.projects : null
  if (!Array.isArray(arr)) return []
  return arr.flatMap((p: unknown) =>
    typeof p === "object" && p !== null && "id" in p && typeof p.id === "string"
      ? [{ id: p.id, name: "name" in p && typeof p.name === "string" ? p.name : p.id }]
      : [],
  )
}

const link: Command = {
  words: ["link"],
  summary: "Link this folder (a git repository) to a project",
  flags: [],
  args: "[<project>]",
  maxPositionals: 1,
  details: () =>
    [
      `Writes the project id to .git/config (${GIT_PROJECT_KEY}); the repository files do not change and the link does not go into a commit.`,
      "The project is its id or the first 8 characters of it (as in osina project list); the full id is written.",
      "The link is shared by all working copies of the repository (git worktree): they have one .git/config.",
      "After this, commands with --project do not need the project.",
      "Without an argument, offers to choose a project from the list (only in a terminal).",
    ].join("\n"),
  examples: ["osina link 2b7e40aa", "osina link 2b7e40aa-0000-4000-8000-000000000000", "osina link"],
  run: async (ctx) => {
    let id = ctx.positionals[0]
    await requireGitRepo(ctx)
    // Начало id (как в project list) или имя — как везде, где принимается проект (оценка 4, п. 5).
    if (id !== undefined && !PROJECT_ID_RE.test(id) && PROJECT_PREFIX_RE.test(id)) id = await resolveProjectRef(ctx, await openSession(ctx), id)
    if (id !== undefined) requireProjectId(id)
    let name: string | null = null
    if (id === undefined) {
      if (!ctx.io.stdinIsTTY) throw usageError("Without a terminal, pass the project as an argument: osina link <id>", "link", "project-required")
      const projects = await listProjects(ctx)
      if (projects.length === 0) throw new CliError({ code: "not-found", exit: EXIT.notFound, message: "No projects", next: "Create a project in the browser" })
      ctx.io.writeErr(projects.map((p, i) => `${i + 1}) ${p.name} (${p.id})`).join("\n") + "\n")
      const answer = Number((await ctx.io.prompt("Project number: ")).trim())
      const chosen = Number.isInteger(answer) ? projects[answer - 1] : undefined
      if (chosen === undefined) throw usageError("No project with this number", "link")
      requireProjectId(chosen.id)
      id = chosen.id
      name = chosen.name
    }
    const r = await ctx.io.exec("git", ["-C", ctx.io.cwd, "config", "--local", GIT_PROJECT_KEY, id])
    if (r.code !== 0) throw new CliError({ code: "git-failed", exit: EXIT.unexpected, message: `git config failed: ${r.stderr.trim()}`, next: "Check the permissions of .git/config" })
    if (ctx.out.json) ctx.out.jsonOk({ project: id }, false)
    else ctx.out.data(`The folder is linked to the project ${name === null ? id : `${name} (${id})`}.`)
    return EXIT.ok
  },
}

const unlink: Command = {
  words: ["unlink"],
  summary: "Remove the folder link to a project",
  flags: [],
  maxPositionals: 0,
  details: () => `Removes ${GIT_PROJECT_KEY} from .git/config of the current repository.`,
  examples: ["osina unlink"],
  run: async (ctx) => {
    await requireGitRepo(ctx)
    const was = await gitProject(ctx.io)
    if (was !== null) {
      const r = await ctx.io.exec("git", ["-C", ctx.io.cwd, "config", "--local", "--unset", GIT_PROJECT_KEY])
      // Код 5 у git config --unset — «такого ключа нет»: убирать нечего.
      if (r.code !== 0 && r.code !== 5) {
        throw new CliError({ code: "git-failed", exit: EXIT.unexpected, message: `The link was not removed: git config failed: ${r.stderr.trim()}`, next: "Check the permissions of .git/config" })
      }
    }
    if (ctx.out.json) ctx.out.jsonOk({ unlinked: was }, false)
    else ctx.out.data(was === null ? "The folder was not linked." : `The link to the project ${was} is removed.`)
    return EXIT.ok
  },
}

// ── guide / version / update ────────────────────────────────────────────

const guide: Command = {
  words: ["guide"],
  summary: "A guide for the calling agent: how to work, key levels, safety rules",
  flags: [],
  maxPositionals: 0,
  details: NO_DETAILS,
  examples: ["osina guide"],
  run: async (ctx) => {
    if (ctx.out.json) ctx.out.jsonOk({ text: GUIDE_TEXT }, false)
    else ctx.out.data(GUIDE_TEXT)
    return EXIT.ok
  },
}

const health: Command = {
  words: ["health"],
  summary: "Is the server alive (no key needed)",
  flags: [],
  maxPositionals: 0,
  action: "health",
  details: () =>
    [
      "Key level: read. Human decision: no (no key needed: the check works without signing in).",
      "Exit code 0: the server answers; exit code 5: it does not. In --json: server, status, service.",
    ].join("\n"),
  examples: ["osina health", "osina health --json"],
  run: async (ctx) => {
    const client = clientFor(ctx)
    const res = await client.raw({ method: "GET", path: "/api/health", token: null })
    const b = res.body !== null && typeof res.body === "object" && !Array.isArray(res.body) ? (res.body as Readonly<Record<string, unknown>>) : {}
    if (res.status !== 200 || b.status !== "ok") {
      throw new CliError({ code: "service-unavailable", exit: EXIT.unavailable, message: `The server ${client.server} answered ${res.status}`, next: "Retry later" })
    }
    const data = { server: client.server, status: "ok", service: typeof b.service === "string" ? b.service : null }
    if (ctx.out.json) ctx.out.jsonOk(data, false)
    else ctx.out.data(`The server ${client.server} answers.`)
    return EXIT.ok
  },
}

/** Сравнить версии `a.b.c`: <0, 0, >0 — та же функция, что у сервера (426 `cli-outdated`). */
export const compareVersions = cliCompareVersions

const fetchServerVersion = async (client: HttpClient): Promise<ServerVersion | null> => {
  try {
    const res = await client.raw({ method: "GET", path: SERVER_VERSION_PATH, token: null })
    return res.status === 200 ? parseServerVersion(res.body) : null
  } catch {
    return null
  }
}

const version: Command = {
  words: ["version"],
  summary: "Program version and compatibility with the server",
  flags: [{ name: "offline", type: "boolean", help: "Do not ask the server" }],
  maxPositionals: 0,
  details: () => `Prints the program version and the stable name set (${SURFACE_VERSION}); if the server answers, also the latest version on the server.`,
  examples: ["osina version", "osina version --json --offline"],
  run: async (ctx) => {
    const offline = flagBool(ctx.values, "offline")
    // Без сети адрес сервера не нужен: `version --offline` работает и у
    // программы из исходников без OSINA_URL (адреса по умолчанию у неё нет).
    const client = offline ? null : clientFor(ctx)
    const sv = client === null ? null : await fetchServerVersion(client)
    const defaultServer = ctx.io.defaultServer ?? null
    const outdated = sv?.minimum !== null && sv?.minimum !== undefined && compareVersions(CLI_VERSION, sv.minimum) < 0
    const newer = sv !== null && compareVersions(sv.latest, CLI_VERSION) > 0
    const mine = ctx.io.selfBuild ?? null
    const sameVersionNewBuild = sv !== null && compareVersions(sv.latest, CLI_VERSION) === 0 && sv.build !== null && mine !== null && sv.build !== mine
    if (ctx.out.json) {
      ctx.out.jsonOk(
        { version: CLI_VERSION, build: ctx.io.selfBuild ?? null, surface: SURFACE_VERSION, node: process.versions.node, defaultServer, server: sv === null || client === null ? null : { url: client.server, latest: sv.latest, latestBuild: sv.build, minimum: sv.minimum, outdated, updateAvailable: newer || sameVersionNewBuild } },
        false,
      )
    } else {
      const lines = [`osina ${CLI_VERSION}${mine === null ? "" : ` build ${mine}`} (${SURFACE_VERSION}, node ${process.versions.node})`]
      lines.push(defaultServer === null ? "Default Osina server: none (development build: set OSINA_URL)" : `Default Osina server: ${defaultServer}`)
      // --offline (client === null): сервер не спрашивали.
      if (client !== null && sv === null) lines.push(`Server ${client.server}: does not report the program version`)
      else if (client !== null && sv !== null) {
        lines.push(`Server ${client.server}: latest version ${sv.latest}`)
        if (outdated) lines.push("The program is outdated for this server: osina update")
        else if (newer) lines.push("A new version is available: osina update")
        else if (sameVersionNewBuild) lines.push("A new build of the same version is available: osina update")
      }
      ctx.out.data(lines.join("\n"))
    }
    return EXIT.ok
  },
}

/** Скачать файл программы и проверить сумму. Байты — как пришли, без разбора текста. */
const downloadProgram = async (ctx: Ctx, server: string, sha256: string): Promise<Uint8Array> => {
  const raw = flagString(ctx.values, "timeout")
  const res = await ctx.io.request({ url: `${server}${PROGRAM_FILE_PATH}`, method: "GET", headers: { "user-agent": `osina/${CLI_VERSION}` }, timeoutMs: raw === undefined ? DEFAULT_TIMEOUT_MS : parseDuration(raw) }).catch((e: unknown) => {
    throw new CliError({ code: "update-download-failed", exit: EXIT.unavailable, message: `The program file did not download: ${e instanceof Error ? e.message : String(e)}`, next: "Retry later: osina update" })
  })
  if (res.status !== 200) {
    throw new CliError({ code: "update-download-failed", exit: EXIT.unavailable, message: `The server did not give the program file (${res.status})`, next: "Retry later: osina update" })
  }
  const got = createHash("sha256").update(res.body).digest("hex")
  if (got !== sha256) {
    throw new CliError({
      code: "update-checksum-mismatch",
      exit: EXIT.unexpected,
      message: "The downloaded file did not match the server checksum; the program was NOT replaced",
      next: "Retry later: osina update. If it repeats, reinstall with the install command",
      details: { expected: sha256, got },
    })
  }
  return res.body
}

/**
 * С КАКОГО СЕРВЕРА ОБНОВЛЯТЬСЯ (оценка дизайна 08.12, находка 4а): только с
 * того, где выполнен вход. Ключ из `OSINA_TOKEN` — с адреса из `OSINA_URL`;
 * сохранённый вход — с его сервера (`OSINA_URL` его не перебивает); без входа
 * — с `OSINA_URL`. Флаг `--url` не принимается: подставленная агенту команда
 * `osina update --url <чужой>` иначе заменила бы программу чужим файлом.
 */
const updateServer = (ctx: Ctx): string => {
  if (flagString(ctx.values, "url") !== undefined) {
    throw new CliError({
      code: "update-url-forbidden",
      exit: EXIT.usage,
      message: "osina update updates only from the server you signed in to: --url is not accepted",
      next: "Update without --url. For another server, reinstall the program with that server's install command",
    })
  }
  const env = ctx.io.env.OSINA_URL
  const fromEnv = env !== undefined && env !== "" ? normalizeServer(env) : null
  const envToken = (ctx.io.env.OSINA_TOKEN ?? "").trim() !== ""
  const stored = ctx.config.stored?.server ?? null
  const server = envToken ? fromEnv : (stored ?? fromEnv)
  if (server !== null) return server
  throw new CliError({
    code: "update-server-unknown",
    exit: EXIT.usage,
    message: envToken
      ? "The key is set in the OSINA_TOKEN variable, but the server URL is not: no server to update from"
      : "Not signed in and OSINA_URL is not set: no server to update from",
    next: envToken ? "Set OSINA_URL=<server URL> next to OSINA_TOKEN" : "Sign in (osina login) or set OSINA_URL=<server URL>",
  })
}

/** Подпись манифеста сборки вшитым ключом (Ed25519). */
const signatureValid = (bytes: Uint8Array, signature: string, releaseKey: string): boolean => {
  try {
    const key = createPublicKey({ key: Buffer.from(releaseKey, "base64"), format: "der", type: "spki" })
    return verifySignature(null, bytes, key, Buffer.from(signature, "base64"))
  } catch {
    return false
  }
}

/**
 * Заменить файл программы атомарно: новый файл рядом (права 755), затем
 * переименование поверх старого — запущенная копия дорабатывает, следующий
 * запуск берёт новую. Отказ системы в записи — `false` (печатаем команду).
 */
const replaceSelf = async (target: string, bytes: Uint8Array): Promise<boolean> => {
  const tmp = join(dirname(target), `.${basename(target)}.update-${process.pid}-${Date.now()}`)
  try {
    await writeFile(tmp, bytes, { mode: 0o755, flag: "wx" })
    await chmod(tmp, 0o755)
    await rename(tmp, target)
  } catch (e) {
    await rm(tmp, { force: true })
    if (errorCodeOf(e) === "EACCES" || errorCodeOf(e) === "EPERM") return false
    throw e
  }
  return true
}

/**
 * Обновить уже стоящие скиллы osina НОВОЙ программой (20.12): текст скилла
 * собирает программа, а запущенная копия — ещё старая. Скиллов нет —
 * ничего не зовём. Сбой — только предупреждение: программа уже обновлена.
 */
const refreshSkills = async (ctx: Ctx, target: string): Promise<{ readonly targets: readonly SkillTarget[]; readonly ok: boolean } | null> => {
  const targets = installedTargets(ctx.io)
  if (targets.length === 0) return null
  const r = await ctx.io.exec(process.execPath, [target, "skill", "install", "--refresh"])
  if (r.code !== 0) {
    const why = r.stderr.trim().split("\n")[0] ?? ""
    ctx.out.warn(`the agent skill was not refreshed${why === "" ? "" : ` (${why})`}; to refresh it: osina skill install`)
  }
  return { targets, ok: r.code === 0 }
}

const errorCodeOf = (e: unknown): string | null => (typeof e === "object" && e !== null && "code" in e && typeof e.code === "string" ? e.code : null)

const update: Command = {
  words: ["update"],
  summary: "Update the program from the sign-in server: download the new version, check the signature and checksum, replace itself",
  flags: [{ name: "allow-unsigned", type: "boolean", help: "Accept an unsigned build, only if no signing key is built into the program (with a warning)" }],
  maxPositionals: 0,
  details: () =>
    [
      `Asks its server (${SERVER_VERSION_PATH}: version, minimum version, file sha256, build fingerprint). The same version and build means “already the latest”, exit code 0; a lower version on the server does not downgrade.`,
      "The same version with a different build (a fix without a number bump) is an update too.",
      `A new one: downloads ${PROGRAM_FILE_PATH}, checks the sha256 and atomically replaces its own file (mode 755).`,
      "The program can replace itself only if it is installed as one file in a writable folder (as install.sh does, ~/.local/bin/osina).",
      `Otherwise (run from source, a folder without write permission) it prints the install command: curl -fsSL <server>${INSTALL_SCRIPT_PATH} | sh, exit code 3.`,
      "The checksum did not match: the file is not replaced, exit code 1. The server does not distribute the program (Osina CLI is off on the server or the server is old): exit code 5.",
      "The server is only the one you signed in to (with a key from OSINA_TOKEN, the URL from OSINA_URL); --url is not accepted, exit code 2.",
      "Signature: the build manifest (version, build fingerprint, file sha256, release time) is signed with a key built into this program. The program trusts the version and checksum only from the signed manifest; a mismatch gives exit code 1, nothing is downloaded or replaced. It does not install a build of the same version released no later than its own (a rollback).",
      "A key is built in, but the server sent no signature: refused with exit code 3 update-signature-missing, no bypass (only a reinstall). --allow-unsigned works only if no key is built into the program (a build without the signing secret): then it installs with a warning.",
      "The honest limit: the signature catches a replaced server for an already installed program; the first install (curl … | sh) trusts the server. Changing the signing key needs a reinstall.",
      "After replacing itself it refreshes the agent skill where one is already installed (Claude Code SKILL.md, the Codex AGENTS.md section), so its text matches the new version; it never adds a new one. A refresh failure is only a warning.",
    ].join("\n"),
  examples: ["osina update", "osina update --json"],
  run: async (ctx) => {
    const client = clientFor(ctx, updateServer(ctx))
    const sv = await fetchServerVersion(client)
    if (sv === null) {
      throw new CliError({
        code: "update-unavailable",
        exit: EXIT.unavailable,
        message: `The server ${client.server} does not distribute the program; it cannot be updated from the terminal`,
        next: "Distribution is turned on together with Osina CLI on the server. From source: git pull && pnpm install && pnpm --filter @self/shared build && pnpm --filter @self/cli build",
      })
    }
    const cmp = compareVersions(sv.latest, CLI_VERSION)
    const install = `curl -fsSL ${client.server}${INSTALL_SCRIPT_PATH} | sh`
    const myBuild = ctx.io.selfBuild ?? null
    const myReleased = ctx.io.selfReleased ?? null
    // Та же версия, другая сборка (исправление без подъёма номера) — тоже
    // обновление, но только выпущенная ПОЗЖЕ своей (иначе это откат на старую
    // сборку той же версии); версия на сервере НИЖЕ — не понижаем (ревью С9, п. 2).
    const later = myReleased === null || (sv.released !== null && sv.released > myReleased)
    const newBuild = cmp === 0 && sv.build !== null && myBuild !== null && sv.build !== myBuild && later
    if (cmp < 0 || (cmp === 0 && !newBuild)) {
      const older = cmp < 0
      if (ctx.out.json) ctx.out.jsonOk({ current: CLI_VERSION, build: myBuild, latest: sv.latest, latestBuild: sv.build, upToDate: true, updated: false, serverOlder: older, install: null }, false)
      else ctx.out.data(older ? `The server has version ${sv.latest}, older than your ${CLI_VERSION}; not downgrading.` : `Already the latest version (${CLI_VERSION}).`)
      return EXIT.ok
    }
    const self = ctx.io.selfFile ?? null
    const target = self === null ? null : await realpath(self).catch(() => null)
    const notReplaceable = (why: string): CliError =>
      new CliError({
        code: "update-not-replaceable",
        exit: EXIT.refused,
        message: `${newBuild ? `A new build of the same version ${sv.latest}` : `Version ${sv.latest}`} is available (you have ${CLI_VERSION}), but the program cannot be replaced in place: ${why}`,
        next: `Install the new version: ${install}`,
        details: { current: CLI_VERSION, latest: sv.latest, install },
      })
    if (target === null) throw notReplaceable("the program is not run as one file (from source)")
    if (sv.sha256 === null) throw notReplaceable("the server did not report the file checksum")
    try {
      await access(target, fsConstants.W_OK)
    } catch {
      throw notReplaceable(`no write permission for ${target}`)
    }
    try {
      await access(dirname(target), fsConstants.W_OK)
    } catch {
      throw notReplaceable(`no write permission for the folder ${dirname(target)}`)
    }
    const releaseKey = ctx.io.releaseKey ?? null
    if (releaseKey !== null) {
      // Ключ вшит — подпись обязательна, обхода нет (ревью безопасности 08.12, п. 2).
      if (sv.signature === null) {
        throw new CliError({
          code: "update-signature-missing",
          exit: EXIT.refused,
          message: `The server ${client.server} distributes an unsigned build, but this program accepts only signed ones; the program was not replaced`,
          next: `If the server changed its signing key or stopped signing, reinstall: ${install}`,
          details: { current: CLI_VERSION, latest: sv.latest },
        })
      }
      // Подписан МАНИФЕСТ: версия, сборка, сумма и время выпуска — до скачивания (п. 1).
      const manifest = cliReleaseManifestText({ version: sv.latest, build: sv.build, sha256: sv.sha256, released: sv.released })
      if (!signatureValid(Buffer.from(manifest, "utf8"), sv.signature, releaseKey)) {
        throw new CliError({
          code: "update-signature-invalid",
          exit: EXIT.unexpected,
          message: "The build signature on the server does not match the key built into the program (the version, checksum or release time are not the signed ones); the program was NOT replaced",
          next: "Do not update from this server; tell the server administrator",
        })
      }
    } else {
      const why = "no signature verification key is built into this program (a build without the signing secret)"
      if (!flagBool(ctx.values, "allow-unsigned")) {
        throw new CliError({
          code: "update-unsigned",
          exit: EXIT.refused,
          message: `The new build's signature cannot be verified: ${why}; the program was not replaced`,
          next: `If you trust the server ${client.server}: osina update --allow-unsigned. Or reinstall: ${install}`,
          details: { current: CLI_VERSION, latest: sv.latest, signed: sv.signature !== null, keyEmbedded: false },
        })
      }
      ctx.out.info(`Warning: an unsigned update (${why}); accepted because of --allow-unsigned.`)
    }
    // Сумма файла сверяется с ПОДПИСАННЫМ манифестом.
    const bytes = await downloadProgram(ctx, client.server, sv.sha256)
    if (!(await replaceSelf(target, bytes))) throw notReplaceable(`no write permission for the folder ${dirname(target)}`)
    const skills = await refreshSkills(ctx, target)
    if (ctx.out.json) ctx.out.jsonOk({ current: sv.latest, previous: CLI_VERSION, latest: sv.latest, build: sv.build, previousBuild: myBuild, newBuild, upToDate: true, updated: true, path: target, install: null, skills }, false)
    else {
      const done = newBuild ? `Updated: ${CLI_VERSION}, new build ${sv.build ?? ""} (was ${myBuild ?? "—"}): ${target}.` : `Updated: ${CLI_VERSION} → ${sv.latest} (${target}).`
      const label = (t: SkillTarget): string => (t === "claude" ? "Claude Code" : "Codex")
      ctx.out.data(skills?.ok === true ? `${done}\nThe agent skill is refreshed for: ${skills.targets.map(label).join(", ")}.` : done)
    }
    return EXIT.ok
  },
}

// ── api ─────────────────────────────────────────────────────────────────

const METHODS: readonly CliMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"]
const asMethod = (m: string): CliMethod | undefined => METHODS.find((x) => x === m)

/**
 * Путь как его увидит сервер: `.` и `..` разобраны, двойные `/` и хвостовой
 * `/` убраны. По нему ищется строка таблицы и он же уходит на сервер —
 * иначе лишний `/` обходил бы проверку «секрет аргументом» и подтверждение.
 */
const normalizeApiPath = (raw: string): string => new URL(raw, "http://osina.invalid").pathname.replace(/\/{2,}/g, "/").replace(/(.)\/+$/, "$1")

const safeDecode = (p: string): string => {
  try {
    return decodeURIComponent(p)
  } catch {
    return p
  }
}

/** Строка таблицы по адресу: чтобы знать, секрет ли это (тело — только файлом). */
const rowForPath = (method: CliMethod, path: string): CliKeyRoute | null => {
  for (const r of CLI_SURFACE) {
    if (r.kind !== "key" || r.method !== method) continue
    const re = new RegExp(`^${r.path.replace(/:[A-Za-z]+/g, "[^/]+")}$`)
    if (re.test(path)) return r
  }
  return null
}

const api: Command = {
  words: ["api"],
  summary: "Any /api/… route within the key level (the paths are not stable)",
  args: "<method> <path>",
  flags: [
    { name: "data", type: "string", value: "<JSON|@file>", help: "Request body: JSON, @file or @- (stdin)" },
    { name: "from-file", type: "string", value: "<file>", help: "Body from a file; - reads stdin" },
    { name: "field", type: "string", multiple: true, value: "<field=value>", help: "A body field (true/false/null/number as is)" },
    { name: "raw-field", type: "string", multiple: true, value: "<field=value>", help: "A body field, always a string" },
    { name: "query", type: "string", multiple: true, value: "<k=v>", help: "A query string parameter" },
    { name: "expect", type: "string", value: "<state-token>", help: "The state token of what you read; required for human decisions (the expect field of osina task attention or osina project view)" },
  ],
  maxPositionals: 2,
  supportsDryRun: true,
  details: () =>
    [
      "Like gh api: calls a web path directly. The server checks the rights by the matched route;",
      "“browser only” and “never with a key” are refused. The response is not checked; --json always has \"unpinned\": true.",
      "If the path is in the action table, the rules are those of that action's command: a dangerous one asks “Are you sure?”",
      "(without a terminal, only with --yes, otherwise exit code 8), a known level shortfall gives exit code 11 before sending, a secret goes only as a file.",
      "A human decision (per the action table) only with the state token of what you read: --expect <state-token> (or expect= in the URL), otherwise exit code 2 expect-required before sending.",
      "--dry-run prints the request (method, path, body and which action it is) and sends nothing.",
      "Web paths may be renamed: for scripts use the commands with stable names (osina <object> <action>).",
      "Reads are retried on server failures, writes are not.",
    ].join("\n"),
  examples: ["osina api GET /api/projects", "osina api POST /api/runs/<run>/cancel --data '{}'"],
  run: async (ctx) => {
    const [rawMethod, rawPath] = ctx.positionals
    if (rawMethod === undefined || rawPath === undefined) throw usageError("A method and a path are required: osina api GET /api/projects", "api")
    const method = asMethod(rawMethod.toUpperCase())
    if (method === undefined) throw usageError(`The method is one of ${METHODS.join(", ")}`, "api")
    const [rawPathOnly, inlineQuery] = rawPath.split("?", 2)
    if (rawPathOnly === undefined || !rawPathOnly.startsWith("/api/")) throw usageError("The path starts with /api/", "api")
    const pathOnly = normalizeApiPath(rawPathOnly)
    if (!pathOnly.startsWith("/api/")) throw usageError("The path starts with /api/", "api")
    const row = rowForPath(method, pathOnly) ?? rowForPath(method, safeDecode(pathOnly))
    const secret = row !== null && isSecretWrite(row)
    let body = method === "GET" ? undefined : await bodyFromFlags(ctx, { allowInline: !secret, command: "api" })
    if (method === "GET" && (flagString(ctx.values, "data") !== undefined || flagString(ctx.values, "from-file") !== undefined || flagList(ctx.values, "field").length > 0)) {
      throw usageError("GET has no body", "api", "body-not-allowed")
    }
    if (body === undefined && (method === "POST" || method === "PUT" || method === "PATCH")) body = {}
    const query = new URLSearchParams(inlineQuery ?? "")
    for (const q of flagList(ctx.values, "query")) {
      const eq = q.indexOf("=")
      if (eq <= 0) throw usageError(`--query is set as k=v: ${q}`, "api")
      query.append(q.slice(0, eq), q.slice(eq + 1))
    }
    const action = row === null ? null : (cliNamesOf(row).find((n) => isDangerous(n, row)) ?? row.name)
    const givenExpect = flagString(ctx.values, "expect")
    if (givenExpect !== undefined && (row === null || action === null)) query.set("expect", givenExpect)
    const pathOf = (): string => {
      const qs = query.toString()
      return `${pathOnly}${qs === "" ? "" : `?${qs}`}`
    }
    if (flagBool(ctx.values, "dry-run")) {
      if (givenExpect !== undefined) query.set("expect", givenExpect)
      const path = pathOf()
      const plan = {
        dryRun: true,
        method,
        path,
        body: body ?? null,
        action,
        level: row?.grant.level ?? null,
        humanDecision: row === null ? null : row.grant.humanDecision === "yes",
        confirm: row !== null && action !== null && isDangerous(action, row),
      }
      if (ctx.out.json) ctx.out.jsonOk(plan, false)
      else {
        ctx.out.data(
          [
            "Dry run: nothing was sent.",
            `Request: ${method} ${path}`,
            ...(body === undefined ? [] : [`Body: ${JSON.stringify(body)}`]),
            row === null || action === null
              ? "The path is not in the action table: the server decides the rights."
              : `Table action: ${cliTitleEn(row)} (${action}); level ${LEVEL_LABEL[row.grant.level]}; human decision: ${row.grant.humanDecision === "yes" ? "yes" : "no"}${plan.confirm ? "; it will ask “Are you sure?”" : ""}`,
          ].join("\n"),
        )
      }
      return EXIT.ok
    }
    const s = await openSession(ctx)
    if (row !== null && action !== null) await beforeSend(ctx, action, row, body, s.cached?.level ?? null, `${cliTitleEn(row)} (${action})`, { query, command: "api" })
    const res = await s.client.send({ method, path: pathOf(), body, token: s.found.token })
    return printUnpinned(ctx, res, true)
  },
}

export const SERVICE_COMMANDS: readonly Command[] = [login, logout, whoami, authStatus, authKeys, link, unlink, guide, skillInstall, health, version, update, api]

/** Действия таблицы, которые делает служебная (ручная) команда, а не сгенерированная. */
export const HANDWRITTEN_ACTIONS: ReadonlySet<string> = new Set(
  [...SERVICE_COMMANDS, ...READ_COMMANDS, ...WRITE_COMMANDS, ...GATE_COMMANDS, ...DECISION_COMMANDS, ...PROJECT_COMMANDS, ...ADMIN_COMMANDS].flatMap((c) => (c.action === undefined ? [] : [c.action])),
)

