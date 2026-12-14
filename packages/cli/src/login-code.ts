/**
 * ВХОД ЧЕРЕЗ БРАУЗЕР «ОДНОЙ КНОПКОЙ» — `osina login` без `--with-token`
 * (ALL-73; OAuth для программ на компьютере — RFC 8252, PKCE — RFC 7636).
 *
 * Для читателя-аналитика. Программа придумывает секрет входа (`verifier`) и
 * метку (`state`) и открывает в браузере страницу `/cli/authorize` — в ссылке
 * только ОТПЕЧАТОК секрета. Человек (вошедший в Osina) видит «Разрешить
 * программе osina на компьютере «…» работать от вашего имени?» и жмёт
 * «Разрешить». Дальше три пути:
 *
 *  1. Обычный — браузер на этом же компьютере. Программа слушает
 *     `127.0.0.1:<случайный порт>`, браузер приносит туда одноразовый код,
 *     программа сверяет метку, меняет код + секрет на ключ и уводит браузер на
 *     «Готово, вернитесь в терминал».
 *  2. Запасной — браузера нет (SSH, `--no-browser`, нет DISPLAY на Linux).
 *     Программа печатает ссылку без порта; страница ПОКАЗЫВАЕТ код; человек
 *     вставляет его в терминал.
 *  3. Для агента — нет терминала (stdin не TTY) или `--no-wait`. Программа
 *     сохраняет секрет в каталоге настроек (0600), печатает ссылку и
 *     инструкцию и сразу выходит с кодом 12 («нужен человек»). Человек
 *     нажимает «Разрешить» и отдаёт агенту код со страницы; агент вызывает
 *     `osina login --resume --code <код>`.
 *
 * Почему на пути агента нет ни обратного вызова, ни опроса сервера: первый
 * вызов уже вышел — слушать 127.0.0.1 некому; а «опрос после Разрешить»
 * отдал бы ключ держателю секрета, то есть и злоумышленнику, приславшему
 * человеку свою ссылку. Код, показанный человеку, видит только человек.
 */
import { createHash, randomBytes } from "node:crypto"
import { hostname } from "node:os"
import type { Ctx } from "./command.js"
import { isRecord, refusalFromResponse, TOKEN_RE } from "./contract.js"
import { CLI_LEVELS, type CliLevel } from "@self/shared"
import { CliError, EXIT } from "./errors.js"
import type { HttpClient } from "./http.js"
import type { Io, LoopbackReply } from "./io.js"
import { stripControl } from "./output.js"

export const LOGIN_EXCHANGE_PATH = "/api/cli-login/exchange"
export const LOGIN_BEGIN_PATH = "/api/cli-login/begin"
export const AUTHORIZE_PAGE = "/cli/authorize"
/** Сколько ждать «Разрешить» и сколько живёт код: 10 минут (как на сервере). */
export const LOGIN_TTL_MS = 10 * 60_000

/**
 * Уровни входа (решение заказчика 09.12): `read`, `work`, `settings`,
 * `decisions` и `settings+decisions`. Последние три человек подтверждает паролем.
 */
export type LoginLevel = CliLevel
export const LOGIN_LEVELS: readonly LoginLevel[] = CLI_LEVELS

// ── Секрет входа и ссылка ─────────────────────────────────────────────────

export interface Pkce {
  readonly verifier: string
  readonly challenge: string
  readonly state: string
}

export const challengeOf = (verifier: string): string => createHash("sha256").update(verifier).digest("base64url")

export const newPkce = (): Pkce => {
  const verifier = randomBytes(32).toString("base64url")
  return { verifier, challenge: challengeOf(verifier), state: randomBytes(16).toString("base64url") }
}

/** Ссылка на страницу «Разрешить»; `port` — только на пути обратного вызова. */
export const authorizeUrl = (server: string, p: { readonly state: string; readonly challenge: string; readonly port: number | null; readonly name: string; readonly level: string }): string => {
  const url = new URL(AUTHORIZE_PAGE, server.endsWith("/") ? server : `${server}/`)
  url.searchParams.set("state", p.state)
  url.searchParams.set("code_challenge", p.challenge)
  url.searchParams.set("code_challenge_method", "S256")
  if (p.port !== null) url.searchParams.set("port", String(p.port))
  url.searchParams.set("name", p.name)
  url.searchParams.set("level", p.level)
  return url.href
}

/** Итог для человека в браузере после обратного вызова. */
const resultUrl = (server: string, result: "ok" | "denied" | "error"): string => {
  const url = new URL(AUTHORIZE_PAGE, server.endsWith("/") ? server : `${server}/`)
  url.searchParams.set("result", result)
  return url.href
}

/** Код со страницы: 12 согласных, регистр, дефисы и пробелы не важны. `null` — не код. */
const CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ"
export const normalizeAuthCode = (raw: string | null | undefined): string | null => {
  if (typeof raw !== "string") return null
  const code = raw.toUpperCase().replace(/[\s-]/g, "")
  if (code.length !== 12) return null
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return null
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`
}

// ── Браузер и имя ключа ───────────────────────────────────────────────────

const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"])

/**
 * Адрес страницы, которому можно верить: тот же источник, что сервер, по
 * https; на своей машине (localhost) — и http, и другой порт. Иначе `null`.
 */
export const trustedPageUrl = (raw: string, server: string): string | null => {
  let page: URL
  let api: URL
  try {
    page = new URL(raw)
    api = new URL(server)
  } catch {
    return null
  }
  if (page.username !== "" || page.password !== "") return null
  const local = LOCAL_HOSTS.has(page.hostname) && LOCAL_HOSTS.has(api.hostname)
  if (local) return page.protocol === "http:" || page.protocol === "https:" ? page.href : null
  if (page.protocol !== "https:" || page.origin !== api.origin) return null
  return page.href
}

/** Чем открыть страницу в браузере этой машины; `null` — не знаем чем. */
export const browserCommand = (platform: NodeJS.Platform, url: string): { readonly cmd: string; readonly args: readonly string[] } | null => {
  if (platform === "darwin") return { cmd: "open", args: [url] }
  if (platform === "win32") return { cmd: "rundll32", args: ["url.dll,FileProtocolHandler", url] }
  if (platform === "linux" || platform === "freebsd" || platform === "openbsd") return { cmd: "xdg-open", args: [url] }
  return null
}

/** Есть ли на машине экран для браузера: на Linux и BSD без DISPLAY/WAYLAND_DISPLAY — нет (SSH). */
export const hasDisplay = (io: Pick<Io, "platform" | "env">): boolean => {
  if (io.platform === "darwin" || io.platform === "win32") return true
  return (io.env.DISPLAY ?? "") !== "" || (io.env.WAYLAND_DISPLAY ?? "") !== ""
}

/** Чем запущена программа, если это видно по окружению агента. */
export const detectAgent = (env: Readonly<Record<string, string | undefined>>): string | null => {
  const set = (k: string): boolean => (env[k] ?? "") !== ""
  if (set("CLAUDECODE") || set("CLAUDE_CODE_ENTRYPOINT")) return "Claude Code"
  if (set("CODEX_SANDBOX") || set("CODEX_SANDBOX_NETWORK_DISABLED") || set("CODEX_THREAD_ID")) return "Codex"
  if (set("GEMINI_CLI")) return "Gemini CLI"
  if (set("CURSOR_AGENT") || set("CURSOR_TRACE_ID")) return "Cursor"
  return null
}

/**
 * Имя ключа по умолчанию — понятное человеку на странице разрешения: имя
 * компьютера и, если видно, чем запущено: «Claude Code on agent-vm».
 */
export const defaultKeyName = (env: Readonly<Record<string, string | undefined>> = {}, host: string = hostname()): string => {
  const machine = host.trim() === "" ? "osina" : host.trim()
  const agent = detectAgent(env)
  return (agent === null ? machine : `${agent} on ${machine}`).slice(0, 60)
}

// ── Отказы ────────────────────────────────────────────────────────────────

export const LOGIN_DENIED = (): CliError =>
  new CliError({
    code: "login-denied",
    exit: EXIT.refused,
    message: "The sign-in was declined in the browser; no key was issued",
    next: "If you started the sign-in, run osina login again and press “Allow”",
  })

export const LOGIN_EXPIRED = (): CliError =>
  new CliError({
    code: "login-expired",
    exit: EXIT.auth,
    message: "The sign-in expired: “Allow” was not pressed, or the code was not used, within 10 minutes",
    next: "Run osina login again and finish within 10 minutes",
  })

export const LOGIN_NOT_PENDING = (signedIn: boolean): CliError =>
  new CliError({
    code: "login-not-pending",
    exit: EXIT.refused,
    message: "No sign-in is waiting on this computer",
    next: signedIn ? "You are already signed in: osina whoami" : "Start the sign-in: osina login --no-wait",
  })

const drift = (): CliError =>
  new CliError({
    code: "cli-contract-drift",
    exit: EXIT.unexpected,
    message: "The server response to the sign-in did not match the expected shape",
    next: "Check the versions (osina version) or sign in with a key: osina login --with-token",
  })

const cliOff = (server: string): CliError =>
  new CliError({
    code: "cli-off",
    exit: EXIT.denied,
    message: `Sign-in from the terminal is turned off on the server ${server}`,
    next: "Terminal access is not open on this server yet; contact the administrator",
  })

/**
 * Зарегистрировать начало входа на сервере ДО того, как ссылка уйдёт
 * человеку (ревью безопасности 13.12): страница покажет «вход начат N мин
 * назад с адреса …», а путь «покажи код» без такой записи кода не выдаст.
 */
export const beginLogin = async (client: HttpClient, p: Pkce, req: LoginRequest, mode: "loopback" | "paste"): Promise<void> => {
  const res = await client.raw({ method: "POST", path: LOGIN_BEGIN_PATH, body: { codeChallenge: p.challenge, mode, level: req.level, name: req.name }, token: null })
  if (res.status === 404 && isRecord(res.body) && res.body.code === "cli-off") throw cliOff(client.server)
  if (res.status >= 400) throw refusalFromResponse(res.status, res.body, res.retryAfter)
}

/** Код со страницы → ключ. Отказы — с понятными кодами. */
export const exchangeCode = async (ctx: Ctx, client: HttpClient, code: string, verifier: string): Promise<string> => {
  ctx.out.addSecret(verifier)
  const res = await client.raw({ method: "POST", path: LOGIN_EXCHANGE_PATH, body: { code, codeVerifier: verifier }, token: null })
  const reason = isRecord(res.body) && typeof res.body.code === "string" ? res.body.code : ""
  if (res.status === 404 && reason === "cli-off") throw cliOff(client.server)
  if (reason === "login-code-unknown") {
    throw new CliError({
      code: "login-code-invalid",
      exit: EXIT.refused,
      message: "The server does not know this code: it is mistyped or expired",
      next: "Check the code on the page with the person and repeat: osina login --resume --code <code>",
    })
  }
  if (reason === "login-expired") throw LOGIN_EXPIRED()
  if (reason === "login-code-used") {
    throw new CliError({
      code: "login-delivered",
      exit: EXIT.refused,
      message: "The key for this code was already issued; it cannot be received a second time",
      next: "If this was not you, revoke the unknown key in the browser (Settings → Access keys); then run osina login again",
    })
  }
  if (reason === "login-verifier-mismatch") {
    throw new CliError({
      code: "login-code-other-sign-in",
      exit: EXIT.refused,
      message: "This code belongs to another sign-in, not the one started on this computer; the server cancelled it",
      next: "Run osina login again on this computer and use the code from its own link",
    })
  }
  if (res.status >= 400) throw refusalFromResponse(res.status, res.body, res.retryAfter)
  const token = isRecord(res.body) && typeof res.body.token === "string" ? res.body.token : null
  if (token === null) throw drift()
  ctx.out.addSecret(token)
  if (!TOKEN_RE.test(token)) throw drift()
  return token
}

// ── Пути входа ────────────────────────────────────────────────────────────

export interface LoginRequest {
  readonly level: LoginLevel
  readonly name: string
}

const SAFETY_LINE = "Allow only a sign-in you started yourself: the key opens all your projects."

/** Человек в терминале: вставить код со страницы (до трёх попыток). */
const askCode = async (ctx: Ctx, client: HttpClient, verifier: string): Promise<string> => {
  for (let attempt = 1; ; attempt++) {
    const typed = await ctx.io.prompt("Paste the code shown in the browser: ")
    const code = normalizeAuthCode(typed)
    try {
      if (code === null) {
        throw new CliError({ code: "login-code-invalid", exit: EXIT.refused, message: "This is not a sign-in code: 12 letters, like BCDF-GHJK-LMNP", next: "Copy the code from the page" })
      }
      return await exchangeCode(ctx, client, code, verifier)
    } catch (e) {
      if (!(e instanceof CliError) || e.code !== "login-code-invalid" || attempt >= 3) throw e
      ctx.io.writeErr(`${e.message}. Try again.\n`)
    }
  }
}

/**
 * Обратный вызов на 127.0.0.1: ждать браузер не дольше `waitMs`. Неверная
 * метка — не наш вызов: отказ браузеру, ждём дальше.
 */
const waitForCallback = async (ctx: Ctx, client: HttpClient, p: Pkce, req: LoginRequest, waitMs: number, openUrl: (url: string) => Promise<boolean>): Promise<string | "no-browser"> => {
  const settle: { resolve: (token: string) => void; reject: (e: unknown) => void } = { resolve: () => {}, reject: () => {} }
  const done = new Promise<string>((resolve, reject) => {
    settle.resolve = resolve
    settle.reject = reject
  })
  // Отказ, пришедший раньше, чем его ждут, не должен считаться «необработанным».
  done.catch(() => undefined)
  let finished = false
  const finish = (reply: LoopbackReply, outcome: { token: string } | { error: unknown }): LoopbackReply => {
    finished = true
    if ("token" in outcome) settle.resolve(outcome.token)
    else settle.reject(outcome.error)
    return reply
  }
  await beginLogin(client, p, req, "loopback")
  const server = await ctx.io.listenLoopback(async ({ method, url }) => {
    const u = new URL(url, "http://127.0.0.1")
    if (method !== "GET" || u.pathname !== "/callback") return { status: 404, body: "Not found" }
    if (finished) return { status: 410, body: "This sign-in is already finished; go back to the terminal." }
    if (u.searchParams.get("state") !== p.state) return { status: 400, body: "This link is not from this sign-in; go back to the terminal." }
    if (u.searchParams.get("error") === "access_denied") return finish({ status: 302, location: resultUrl(client.server, "denied") }, { error: LOGIN_DENIED() })
    const code = normalizeAuthCode(u.searchParams.get("code"))
    if (code === null) return finish({ status: 302, location: resultUrl(client.server, "error") }, { error: drift() })
    try {
      const token = await exchangeCode(ctx, client, code, p.verifier)
      return finish({ status: 302, location: resultUrl(client.server, "ok") }, { token })
    } catch (e) {
      return finish({ status: 302, location: resultUrl(client.server, "error") }, { error: e })
    }
  })
  try {
    const url = authorizeUrl(client.server, { ...p, port: server.port, name: req.name, level: req.level })
    if (!(await openUrl(url))) return "no-browser"
    ctx.io.writeErr(
      ctx.out.redact(
        [
          "Opened the browser. Press “Allow” there to finish signing in.",
          `If the browser did not open, visit: ${stripControl(url)}`,
          `Waiting for ${Math.round(waitMs / 60_000)} min… (Ctrl-C to cancel)`,
          "",
        ].join("\n"),
      ),
    )
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(LOGIN_EXPIRED()), waitMs)
    })
    try {
      return await Promise.race([done, timeout])
    } finally {
      clearTimeout(timer)
    }
  } finally {
    await server.close()
  }
}

/** Путь «покажи код» для человека в терминале: ссылка без порта, код — в ответ на вопрос. */
const pasteFlow = async (ctx: Ctx, client: HttpClient, p: Pkce, req: LoginRequest): Promise<string> => {
  await beginLogin(client, p, req, "paste")
  const url = authorizeUrl(client.server, { ...p, port: null, name: req.name, level: req.level })
  ctx.io.writeErr(
    ctx.out.redact(
      [
        `1. Open this link in a browser on any device where you are signed in to Osina:\n   ${stripControl(url)}`,
        "2. Press “Allow”. The page will show a code.",
        "3. Paste the code here. The link works for 10 minutes.",
        SAFETY_LINE,
        "",
      ].join("\n"),
    ),
  )
  return askCode(ctx, client, p.verifier)
}

/**
 * Вход человека в терминале: обратный вызов, если можно открыть браузер;
 * иначе (или браузер не открылся) — «покажи код».
 */
export const loginInteractive = async (ctx: Ctx, client: HttpClient, req: LoginRequest, opts: { readonly openBrowser: boolean; readonly waitMs: number }): Promise<string> => {
  const p = newPkce()
  if (opts.openBrowser) {
    const open = async (url: string): Promise<boolean> => {
      const b = browserCommand(ctx.io.platform, url)
      if (b === null) return false
      const r = await ctx.io.exec(b.cmd, b.args).catch(() => ({ code: 127 }))
      return r.code === 0
    }
    const got = await waitForCallback(ctx, client, p, req, opts.waitMs, open)
    if (got !== "no-browser") return got
    ctx.io.writeErr("Could not open the browser; sign in with a code instead.\n")
  }
  return pasteFlow(ctx, client, p, req)
}

/** Ждущий вход агента: что напечатать и что положить в `--json`. */
export const waitingForPerson = (pending: { readonly url: string; readonly expiresAt: string }): CliError =>
  new CliError({
    code: "login-waiting",
    exit: EXIT.human,
    message: "The sign-in waits for the person: they must press “Allow” in their browser",
    next: "Send the person the link (details.url), ask them to press “Allow” and send you the code shown on the page; then run: osina login --resume --code <code>",
    details: {
      url: pending.url,
      expiresAt: pending.expiresAt,
      mode: "code",
      instruction:
        "Send this link to the person and ask them to press “Allow”, then to send you the code the page shows. Do not open the link yourself and do not press “Allow” for the person.",
      resume: "osina login --resume --code <code>",
    },
  })

/** Текст для агента (stderr) — в дополнение к отказу с кодом 12. */
export const waitingText = (url: string): string =>
  [
    "Sign-in needs the person's approval.",
    `1. Send the person this link and ask them to press “Allow”:\n   ${stripControl(url)}`,
    "   Do not open the link yourself and do not press “Allow” for the person.",
    "2. The page will show a code (like BCDF-GHJK-LMNP). Ask the person to send it to you.",
    "3. Run: osina login --resume --code <code>",
    "The link and the code work for 10 minutes.",
    "",
  ].join("\n")

