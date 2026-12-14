/**
 * ВХОД «ОДНОЙ КНОПКОЙ» — `osina login` без `--with-token` (ALL-73) на
 * поддельном сервере: обратный вызов на 127.0.0.1 (метка, отказ, срок),
 * запасной путь «покажи код» (браузер не открылся, --no-browser, нет
 * DISPLAY), путь агента без терминала (--no-wait → --resume --code), где
 * лежит ключ и что печатается.
 */
import { createHash } from "node:crypto"
import { readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { EXIT } from "./errors.js"
import { browserCommand, defaultKeyName, detectAgent, normalizeAuthCode, trustedPageUrl } from "./login-code.js"
import { fakeIo, json, osina, startServer, tempConfigDir, TOKEN, WHOAMI_BODY, type FakeIoOptions, type FakeServer, type Recorded, parseJsonLine } from "./test-helpers.js"

const CODE = "BCDF-GHJK-LMNP"

let server: FakeServer
let dir: string
let exchangeAnswer: { status: number; body: unknown } = { status: 200, body: { status: "ready", token: TOKEN } }
let beginAnswer: { status: number; body: unknown } = { status: 201, body: { begun: true } }

beforeEach(async () => {
  dir = await tempConfigDir()
  exchangeAnswer = { status: 200, body: { status: "ready", token: TOKEN } }
  beginAnswer = { status: 201, body: { begun: true } }
  server = await startServer((req, res) => {
    if (req.url === "/api/cli-login/begin") return json(res, beginAnswer.status, beginAnswer.body)
    if (req.url === "/api/cli-login/exchange") return json(res, exchangeAnswer.status, exchangeAnswer.body)
    if (req.url.startsWith("/api/cli/v1/whoami")) return json(res, 200, WHOAMI_BODY)
    return json(res, 404, { error: "not found" })
  })
})
afterEach(async () => {
  await server.close()
})

const io = (opts: FakeIoOptions = {}) =>
  fakeIo({ ...opts, env: { OSINA_CONFIG_DIR: dir, OSINA_URL: server.url, OSINA_TOKEN: undefined, ...(opts.env ?? {}) } })

/** Человек у терминала с экраном. */
const TTY = { stdinIsTTY: true, stderrIsTTY: true }
const DISPLAY = { DISPLAY: ":0" }

const exchanges = (): Recorded[] => server.requests.filter((r) => r.url === "/api/cli-login/exchange")
const beginsSent = (): Recorded[] => server.requests.filter((r) => r.url === "/api/cli-login/begin")
const challenge = (verifier: string): string => createHash("sha256").update(verifier).digest("base64url")

/**
 * Браузер, который «открывает» ссылку: идёт на обратный вызов программы, как
 * после «Разрешить». `visit` получает адрес страницы и возвращает, куда идти.
 */
const browser = (visits: ((page: URL) => string | null)[], seen: { page?: URL; replies: { status: number; location: string | null }[] }) =>
  (cmd: string, args: readonly string[]) => {
    if (cmd !== "xdg-open") return { code: 128, stdout: "", stderr: "" }
    const page = new URL(args[0] ?? "")
    seen.page = page
    void (async () => {
      for (const visit of visits) {
        await new Promise((r) => setTimeout(r, 20))
        const target = visit(page)
        if (target === null) continue
        const res = await fetch(target, { redirect: "manual" })
        seen.replies.push({ status: res.status, location: res.headers.get("location") })
      }
    })()
    return { code: 0, stdout: "", stderr: "" }
  }

/** Браузер получает ответ чуть позже, чем программа закончила: подождать его. */
const replied = async (seen: { replies: unknown[] }, n = 1): Promise<void> => {
  for (let i = 0; i < 100 && seen.replies.length < n; i++) await new Promise((r) => setTimeout(r, 10))
}

const callback = (page: URL, params: Record<string, string>): string =>
  `http://127.0.0.1:${page.searchParams.get("port")}/callback?${new URLSearchParams(params).toString()}`

describe("обратный вызов на 127.0.0.1", () => {
  it("браузер приносит код — программа меняет его на ключ своим секретом и уводит браузер на «Готово»", async () => {
    const seen: { page?: URL; replies: { status: number; location: string | null }[] } = { replies: [] }
    const fio = io({ ...TTY, env: DISPLAY, exec: browser([(p) => callback(p, { code: CODE, state: p.searchParams.get("state") ?? "" })], seen) })
    const r = await osina(["login", "--level", "read", "--name", "ноутбук"], fio)
    expect(r.code).toBe(EXIT.ok)
    await replied(seen)
    const page = seen.page!
    expect(page.origin + page.pathname).toBe(`${server.url}/cli/authorize`)
    expect(Number(page.searchParams.get("port"))).toBeGreaterThanOrEqual(1024)
    expect(page.searchParams.get("level")).toBe("read")
    expect(page.searchParams.get("name")).toBe("ноутбук")
    expect(page.searchParams.get("code_challenge_method")).toBe("S256")
    // Обмен: код + секрет, отпечаток которого был в ссылке; секрета в ссылке нет.
    expect(exchanges()).toHaveLength(1)
    const body = JSON.parse(exchanges()[0]?.body ?? "{}") as { code: string; codeVerifier: string }
    expect(body.code).toBe(CODE)
    expect(challenge(body.codeVerifier)).toBe(page.searchParams.get("code_challenge"))
    expect(page.href).not.toContain(body.codeVerifier)
    expect(exchanges()[0]?.headers.authorization).toBeUndefined()
    expect(seen.replies).toEqual([{ status: 302, location: `${server.url}/cli/authorize?result=ok` }])
    // Начало входа зарегистрировано ДО ссылки: тот же отпечаток, имя, уровень; без ключа и секрета.
    expect(beginsSent()).toHaveLength(1)
    expect(JSON.parse(beginsSent()[0]?.body ?? "{}")).toEqual({ codeChallenge: page.searchParams.get("code_challenge"), mode: "loopback", level: "read", name: "ноутбук" })
    expect(server.requests.findIndex((q) => q.url === "/api/cli-login/begin")).toBeLessThan(server.requests.findIndex((q) => q.url === "/api/cli-login/exchange"))
    // Предупреждения о хранении ДО входа нет; после — одна спокойная строка; имя своего ключа без метки.
    expect(r.err).not.toContain("plain text")
    expect(r.out).toContain("Signed in.")
    expect(r.out).toContain(`Key saved to ${join(dir, "token")} (readable only by you).`)
    expect(r.out).toContain(`Key name: ${WHOAMI_BODY.key.name}`)
    expect(r.out).not.toContain("│")
    expect((await stat(join(dir, "token"))).mode & 0o777).toBe(0o600)
    for (const text of [r.out, r.err]) {
      expect(text).not.toContain(TOKEN)
      expect(text).not.toContain(body.codeVerifier)
    }
    expect((await osina(["whoami"], io())).code).toBe(EXIT.ok)
  })

  it("неверная метка — отказ браузеру и ожидание дальше; верная — вход", async () => {
    const seen: { page?: URL; replies: { status: number; location: string | null }[] } = { replies: [] }
    const fio = io({
      ...TTY,
      env: DISPLAY,
      exec: browser(
        [(p) => callback(p, { code: CODE, state: "чужая-метка-0123456789" }), (p) => callback(p, { code: CODE, state: p.searchParams.get("state") ?? "" })],
        seen,
      ),
    })
    const r = await osina(["login", "--store", "file"], fio)
    expect(r.code).toBe(EXIT.ok)
    await replied(seen, 2)
    expect(seen.replies[0]?.status).toBe(400)
    expect(seen.replies[1]?.status).toBe(302)
    expect(exchanges()).toHaveLength(1)
  })

  it("«Отклонить» — код 3 login-denied, браузер — на «Вход отклонён», обмена нет", async () => {
    const seen: { page?: URL; replies: { status: number; location: string | null }[] } = { replies: [] }
    const fio = io({ ...TTY, env: DISPLAY, exec: browser([(p) => callback(p, { error: "access_denied", state: p.searchParams.get("state") ?? "" })], seen) })
    const r = await osina(["login", "--store", "file", "--json"], fio)
    expect(r.code).toBe(EXIT.refused)
    expect(parseJsonLine(r.out)).toMatchObject({ ok: false, error: { code: "login-denied" } })
    await replied(seen)
    expect(seen.replies[0]?.location).toBe(`${server.url}/cli/authorize?result=denied`)
    expect(exchanges()).toHaveLength(0)
  })

  it("код из другого входа (сервер: чужой секрет) — код 3, браузер — на «не завершился»", async () => {
    exchangeAnswer = { status: 403, body: { code: "login-verifier-mismatch" } }
    const seen: { page?: URL; replies: { status: number; location: string | null }[] } = { replies: [] }
    const fio = io({ ...TTY, env: DISPLAY, exec: browser([(p) => callback(p, { code: CODE, state: p.searchParams.get("state") ?? "" })], seen) })
    const r = await osina(["login", "--store", "file", "--json"], fio)
    expect(r.code).toBe(EXIT.refused)
    expect(parseJsonLine(r.out)).toMatchObject({ error: { code: "login-code-other-sign-in" } })
    await replied(seen)
    expect(seen.replies[0]?.location).toBe(`${server.url}/cli/authorize?result=error`)
  })

  it("«Разрешить» не нажали за --wait — код 4 login-expired", async () => {
    const seen: { page?: URL; replies: { status: number; location: string | null }[] } = { replies: [] }
    const fio = io({ ...TTY, env: DISPLAY, exec: browser([], seen) })
    const r = await osina(["login", "--store", "file", "--wait", "300ms", "--json"], fio)
    expect(r.code).toBe(EXIT.auth)
    expect(parseJsonLine(r.out)).toMatchObject({ error: { code: "login-expired" } })
  })
})

describe("запасной путь: страница показывает код, человек вставляет его", () => {
  it("браузер не открылся — ссылка без порта, вопрос «вставьте код», вход", async () => {
    const fio = io({ ...TTY, env: DISPLAY, answers: [CODE.toLowerCase()], exec: (cmd) => ({ code: cmd === "xdg-open" ? 3 : 128, stdout: "", stderr: "" }) })
    const r = await osina(["login", "--store", "file"], fio)
    expect(r.code).toBe(EXIT.ok)
    expect(r.err).toContain("Could not open the browser")
    expect(r.err).toContain(`${server.url}/cli/authorize?`)
    expect(r.err).not.toMatch(/[?&]port=/)
    expect(fio.prompts).toEqual(["Paste the code shown in the browser: "])
    expect(JSON.parse(exchanges()[0]?.body ?? "{}")).toMatchObject({ code: CODE })
  })

  it("--no-browser, OSINA_NO_BROWSER и Linux без DISPLAY — браузер не открывается", async () => {
    for (const opts of [{ argv: ["--no-browser"], env: DISPLAY }, { argv: [], env: { ...DISPLAY, OSINA_NO_BROWSER: "1" } }, { argv: [], env: {} }]) {
      const fio = io({ ...TTY, env: opts.env, answers: [CODE] })
      const r = await osina(["login", "--store", "file", ...opts.argv], fio)
      expect(r.code).toBe(EXIT.ok)
      expect(fio.execCalls.filter((x) => x.cmd !== "git")).toEqual([])
      expect(r.err).toContain("Press “Allow”")
    }
  })

  it("неверный код — ещё попытка; три неверных — код 3 login-code-invalid", async () => {
    const ok = io({ ...TTY, answers: ["1234", CODE] })
    expect((await osina(["login", "--store", "file"], ok)).code).toBe(EXIT.ok)
    exchangeAnswer = { status: 400, body: { code: "login-code-unknown" } }
    const bad = io({ ...TTY, answers: [CODE, CODE, CODE] })
    const r = await osina(["login", "--store", "file", "--json"], bad)
    expect(r.code).toBe(EXIT.refused)
    expect(parseJsonLine(r.out)).toMatchObject({ error: { code: "login-code-invalid" } })
    expect(bad.prompts).toHaveLength(3)
  })
})

describe("агент без терминала: --no-wait → --resume --code", () => {
  const start = async (argv: readonly string[] = ["--no-wait", "--json"], env: Record<string, string> = {}) => {
    const r = await osina(["login", "--store", "file", ...argv], io({ env }))
    expect(r.code).toBe(EXIT.human)
    return r
  }

  it("начало: сразу выходит с кодом 12; ссылка без порта; инструкция «не открывайте сами»; секрет — в файле 0600", async () => {
    const r = await start()
    const out = parseJsonLine(r.out) as { ok: boolean; error: { code: string; details: { url: string; expiresAt: string; mode: string; resume: string; instruction: string } } }
    expect(out.ok).toBe(false)
    expect(out.error.code).toBe("login-waiting")
    const url = new URL(out.error.details.url)
    expect(url.origin + url.pathname).toBe(`${server.url}/cli/authorize`)
    expect(url.searchParams.has("port")).toBe(false)
    expect(out.error.details.mode).toBe("code")
    expect(out.error.details.resume).toBe("osina login --resume --code <code>")
    expect(out.error.details.instruction).toContain("Do not open the link yourself")
    expect(Date.parse(out.error.details.expiresAt) - Date.now()).toBeGreaterThan(9 * 60_000)
    // С --json в stdout — ровно один объект, человеческий текст не печатается.
    expect(r.out.trim().split("\n")).toHaveLength(1)
    expect(r.err).not.toContain("Send the person this link")
    const file = join(dir, "login-pending.json")
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    const pending = JSON.parse(await readFile(file, "utf8")) as { verifier: string }
    expect(r.out).not.toContain(pending.verifier)
    expect(r.err).not.toContain(pending.verifier)
    // На сервер ушла только запись о начале входа — с отпечатком из ссылки.
    expect(server.requests.map((q) => q.url)).toEqual(["/api/cli-login/begin"])
    expect(JSON.parse(beginsSent()[0]?.body ?? "{}")).toMatchObject({ codeChallenge: url.searchParams.get("code_challenge"), mode: "paste" })
  })

  it("без --json инструкция человеку — в stderr: «не открывайте сами»", async () => {
    const r = await start(["--no-wait"])
    expect(r.out).toBe("")
    expect(r.err).toContain("Do not open the link yourself and do not press “Allow” for the person.")
  })

  it("сервер не принял начало входа — ссылки нет, файла нет; рычаг выключен — код 13", async () => {
    beginAnswer = { status: 429, body: { code: "too-many-logins", retryAfter: 60 } }
    const busy = await osina(["login", "--no-wait", "--json"], io())
    expect(busy.code).toBe(EXIT.unavailable)
    await expect(stat(join(dir, "login-pending.json"))).rejects.toThrow()
    beginAnswer = { status: 404, body: { code: "cli-off" } }
    expect((await osina(["login", "--no-wait", "--json"], io())).code).toBe(EXIT.denied)
  })

  it("без терминала обычный osina login ведёт себя как --no-wait", async () => {
    const r = await start([])
    expect(r.err).toContain("Send the person this link")
  })

  it("--resume --code: ключ получен секретом из файла; файл удалён; повторный --resume — «входа не ждёт», вы уже вошли", async () => {
    const r = await start()
    const url = new URL((parseJsonLine(r.out) as { error: { details: { url: string } } }).error.details.url)
    const done = await osina(["login", "--resume", "--code", CODE, "--store", "file"], io())
    expect(done.code).toBe(EXIT.ok)
    const body = JSON.parse(exchanges()[0]?.body ?? "{}") as { codeVerifier: string }
    expect(challenge(body.codeVerifier)).toBe(url.searchParams.get("code_challenge"))
    await expect(stat(join(dir, "login-pending.json"))).rejects.toThrow()
    expect(done.out).toContain("Signed in.")
    const again = await osina(["login", "--resume", "--code", CODE, "--json"], io())
    expect(again.code).toBe(EXIT.refused)
    expect(parseJsonLine(again.out)).toMatchObject({ error: { code: "login-not-pending", next: "You are already signed in: osina whoami" } })
    expect(exchanges()).toHaveLength(1)
  })

  it("--resume без кода — снова код 12 «ждём человека» с той же ссылкой; начатый вход цел", async () => {
    const r = await start()
    const url = (parseJsonLine(r.out) as { error: { details: { url: string } } }).error.details.url
    const wait = await osina(["login", "--resume", "--json"], io())
    expect(wait.code).toBe(EXIT.human)
    expect(wait.err).toBe("")
    expect(parseJsonLine(wait.out)).toMatchObject({ error: { code: "login-waiting", details: { url } } })
    expect((await osina(["login", "--resume", "--code", CODE], io())).code).toBe(EXIT.ok)
  })

  it("неверный код — код 3, можно повторить с верным; не код вовсе — без запроса", async () => {
    await start()
    const notCode = await osina(["login", "--resume", "--code", "12345", "--json"], io())
    expect(notCode.code).toBe(EXIT.refused)
    expect(exchanges()).toHaveLength(0)
    exchangeAnswer = { status: 400, body: { code: "login-code-unknown" } }
    const wrong = await osina(["login", "--resume", "--code", CODE, "--json"], io())
    expect(parseJsonLine(wrong.out)).toMatchObject({ error: { code: "login-code-invalid" } })
    exchangeAnswer = { status: 200, body: { status: "ready", token: TOKEN } }
    expect((await osina(["login", "--resume", "--code", CODE], io())).code).toBe(EXIT.ok)
  })

  it("просрочка: начатый вход старше 10 минут — код 4 login-expired, файл убран", async () => {
    await start()
    const file = join(dir, "login-pending.json")
    const pending = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>
    await writeFile(file, JSON.stringify({ ...pending, expiresAt: new Date(Date.now() - 1000).toISOString() }), { mode: 0o600 })
    const r = await osina(["login", "--resume", "--code", CODE, "--json"], io())
    expect(r.code).toBe(EXIT.auth)
    expect(parseJsonLine(r.out)).toMatchObject({ error: { code: "login-expired" } })
    await expect(stat(file)).rejects.toThrow()
    expect(exchanges()).toHaveLength(0)
  })

  it("сервер: код просрочен — код 4; рычаг выключен — код 13", async () => {
    await start()
    exchangeAnswer = { status: 410, body: { code: "login-expired" } }
    expect((await osina(["login", "--resume", "--code", CODE], io())).code).toBe(EXIT.auth)
    await start()
    exchangeAnswer = { status: 404, body: { code: "cli-off" } }
    expect((await osina(["login", "--resume", "--code", CODE], io())).code).toBe(EXIT.denied)
  })

  it("--resume без начатого входа — код 3 и подсказка начать", async () => {
    const r = await osina(["login", "--resume", "--code", CODE, "--json"], io())
    expect(parseJsonLine(r.out)).toMatchObject({ error: { code: "login-not-pending", next: "Start the sign-in: osina login --no-wait" } })
  })

  it("имя ключа по умолчанию — чем запущено и имя машины", async () => {
    expect(defaultKeyName({ CLAUDECODE: "1" }, "agent-vm")).toBe("Claude Code on agent-vm")
    expect(defaultKeyName({ CODEX_SANDBOX: "seatbelt" }, "mac")).toBe("Codex on mac")
    expect(defaultKeyName({}, "mac")).toBe("mac")
    expect(detectAgent({})).toBeNull()
    const r = await start(["--no-wait", "--json"], { CLAUDECODE: "1" })
    const url = new URL((parseJsonLine(r.out) as { error: { details: { url: string } } }).error.details.url)
    expect(url.searchParams.get("name")).toMatch(/^Claude Code on /)
  })
})

describe("неверный вызов и прочее", () => {
  it("код 2 и ничего не ушло: --code без --resume, --resume с --level, --level с --with-token, чужой уровень и хранилище", async () => {
    for (const argv of [
      ["login", "--code", CODE],
      ["login", "--resume", "--level", "read"],
      ["login", "--with-token", "--level", "read"],
      ["login", "--level", "root"],
      ["login", "--store", "cloud"],
    ]) {
      expect((await osina(argv, io({ stdin: TOKEN }))).code, argv.join(" ")).toBe(EXIT.usage)
    }
    expect(server.requests).toHaveLength(0)
  })

  it("--with-token: строка о хранении — после входа, без метки у имени ключа", async () => {
    const r = await osina(["login", "--with-token", "--store", "file"], io({ stdin: `${TOKEN}\n` }))
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("Key accepted: anna@example.com")
    expect(r.out).toContain("(readable only by you).")
    expect(r.err).toBe("")
  })

  it("код со страницы читается в любом виде; браузер; адрес страницы с другого сайта не доверяется", () => {
    expect(normalizeAuthCode(" bcdf ghjk-lmnp ")).toBe(CODE)
    expect(normalizeAuthCode("BCDF-GHJK-LMN")).toBeNull()
    expect(normalizeAuthCode("BCDF-GHJK-LMNA")).toBeNull()
    expect(browserCommand("darwin", "https://x/cli/authorize")).toEqual({ cmd: "open", args: ["https://x/cli/authorize"] })
    expect(trustedPageUrl("https://app.osina.ai.evil.example/x", "https://app.osina.ai")).toBeNull()
    expect(trustedPageUrl("http://localhost:5174/x", "http://127.0.0.1:8787")).toBe("http://localhost:5174/x")
  })
})
