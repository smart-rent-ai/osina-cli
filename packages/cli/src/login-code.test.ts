/**
 * ВХОД «ОДНОЙ КНОПКОЙ» — `osina login` без `--with-token` (ALL-73) на
 * поддельном сервере: обратный вызов на 127.0.0.1 (метка, отказ, срок),
 * путь без браузера (браузер не открылся, --no-browser, нет DISPLAY):
 * программа сама ждёт «Разрешить», код со страницы — запасной; путь агента без
 * терминала (--no-wait → «Разрешить» → --resume, ожидание по секрету;
 * --resume --code для старой привычки), где лежит ключ и что печатается.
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
const PENDING = { status: 202, body: { status: "pending", code: "login-waiting", interval: 5 } }
/** Ответы на ожидание «Разрешить» по секрету (обмен без кода) — по очереди; кончились — «ещё ждём». */
let waitAnswers: { status: number; body: unknown }[] = []
/** Задержка ответов: обмена кода и ожидания по секрету (гонка двух путей). */
let codeDelayMs = 0
let waitDelayMs = 0
/** Ответ на отзыв ключа (`osina logout` и замена прежнего ключа при входе). */
let logoutStatus = 200
/** Ответ «оборвать соединение» в очереди ожидания. */
const DROP = { status: 0, body: null }

beforeEach(async () => {
  dir = await tempConfigDir()
  exchangeAnswer = { status: 200, body: { status: "ready", token: TOKEN } }
  beginAnswer = { status: 201, body: { begun: true } }
  waitAnswers = []
  codeDelayMs = 0
  waitDelayMs = 0
  logoutStatus = 200
  server = await startServer((req, res) => {
    if (req.url === "/api/cli-login/begin") return json(res, beginAnswer.status, beginAnswer.body)
    if (req.url === "/api/cli-login/exchange" && !isCodeExchange(req)) {
      const next = waitAnswers.shift() ?? PENDING
      if (next.status === 0) return void res.socket?.destroy()
      return void setTimeout(() => json(res, next.status, next.body), waitDelayMs)
    }
    if (req.url === "/api/cli-login/exchange") {
      const answer = exchangeAnswer
      return void setTimeout(() => json(res, answer.status, answer.body), codeDelayMs)
    }
    if (req.url.startsWith("/api/cli/v1/whoami")) return json(res, 200, WHOAMI_BODY)
    if (req.url.startsWith("/api/cli/v1/logout")) return json(res, logoutStatus, logoutStatus === 200 ? { revoked: true, keyId: "k_1" } : { error: "boom" })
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

const isCodeExchange = (r: Recorded): boolean => "code" in (JSON.parse(r.body === "" ? "{}" : r.body) as Record<string, unknown>)
/** Обмены кода (`code` + секрет). */
const exchanges = (): Recorded[] => server.requests.filter((r) => r.url === "/api/cli-login/exchange" && isCodeExchange(r))
/** Ожидание «Разрешить» по одному секрету (без кода). */
const waits = (): Recorded[] => server.requests.filter((r) => r.url === "/api/cli-login/exchange" && !isCodeExchange(r))
const beginsSent = (): Recorded[] => server.requests.filter((r) => r.url === "/api/cli-login/begin")
const challenge = (verifier: string): string => createHash("sha256").update(verifier).digest("base64url")
/** Отпечаток из короткой ссылки `/cli/authorize/<отпечаток>`. */
const linkChallenge = (url: URL): string => decodeURIComponent(url.pathname.split("/").at(-1) ?? "")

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

describe("без браузера: программа ждёт «Разрешить» сама, код со страницы — запасной", () => {
  it("браузер не открылся — ссылка без порта; человек нажал «Разрешить» — ключ пришёл сам, код не нужен", async () => {
    waitAnswers = [PENDING, PENDING, { status: 200, body: { status: "ready", token: TOKEN } }]
    const fio = io({ ...TTY, env: DISPLAY, exec: (cmd) => ({ code: cmd === "xdg-open" ? 3 : 128, stdout: "", stderr: "" }) })
    const r = await osina(["login", "--store", "file"], fio)
    expect(r.code).toBe(EXIT.ok)
    expect(r.err).toContain("Could not open the browser")
    expect(r.err).toContain("The program receives the key by itself")
    expect(r.err).not.toMatch(/[?&]port=/)
    expect(exchanges()).toHaveLength(0)
    expect(waits()).toHaveLength(3)
    const page = new URL(/(http:\/\/\S+\/cli\/authorize\/\S+)/.exec(r.err)?.[1] ?? "")
    const body = JSON.parse(waits()[0]?.body ?? "{}") as { codeVerifier: string }
    expect(challenge(body.codeVerifier)).toBe(linkChallenge(page))
    expect(r.out).toContain("Signed in.")
    for (const text of [r.out, r.err]) expect(text).not.toContain(body.codeVerifier)
  })

  it("«Отклонить» на странице — ожидание кончается кодом 3 login-denied", async () => {
    waitAnswers = [PENDING, { status: 403, body: { code: "login-denied" } }]
    const r = await osina(["login", "--store", "file", "--no-browser", "--json"], io({ ...TTY, env: DISPLAY }))
    expect(r.code).toBe(EXIT.refused)
    expect(parseJsonLine(r.out)).toMatchObject({ error: { code: "login-denied" } })
  })

  it("гонка: человек вставил код, сервер выдал ключ обмену кода, а ожидание успело получить «уже выдан» — ключ сохранён, ложного отказа нет", async () => {
    // Ответ ожидания приходит сразу, ответ обмена кода — позже: раньше это давало «already issued».
    waitAnswers = [{ status: 409, body: { code: "login-code-used" } }, { status: 409, body: { code: "login-code-used" } }]
    codeDelayMs = 150
    const fio = io({ ...TTY, env: DISPLAY, answers: [CODE] })
    const r = await osina(["login", "--store", "file", "--no-browser", "--json"], fio)
    expect(r.code, r.out).toBe(EXIT.ok)
    expect(parseJsonLine(r.out)).toMatchObject({ ok: true, data: { user: { email: WHOAMI_BODY.user.email } } })
    expect(exchanges()).toHaveLength(1)
    expect((await stat(join(dir, "token"))).mode & 0o777).toBe(0o600)
  })

  it("гонка наоборот: ключ забрал запрос ожидания, ушедший до кода; обмен кода — «уже выдан» — программа берёт ключ ожидания", async () => {
    waitAnswers = [{ status: 200, body: { status: "ready", token: TOKEN } }]
    waitDelayMs = 100
    exchangeAnswer = { status: 409, body: { code: "login-code-used" } }
    const fio = io({ ...TTY, env: DISPLAY, answers: [CODE] })
    const r = await osina(["login", "--store", "file", "--no-browser", "--json"], fio)
    expect(r.code, r.out).toBe(EXIT.ok)
    expect(waits()).toHaveLength(1)
    expect(exchanges()).toHaveLength(1)
  })

  it("браузер не открылся — человек вставил код со страницы: тоже вход (что раньше)", async () => {
    const fio = io({ ...TTY, env: DISPLAY, answers: [CODE.toLowerCase()], exec: (cmd) => ({ code: cmd === "xdg-open" ? 3 : 128, stdout: "", stderr: "" }) })
    const r = await osina(["login", "--store", "file"], fio)
    expect(r.code).toBe(EXIT.ok)
    expect(r.err).toContain("Could not open the browser")
    expect(r.err).toContain(`${server.url}/cli/authorize/`)
    expect(r.err).not.toMatch(/[?&]port=/)
    expect(fio.prompts).toEqual(["Waiting for “Allow”… (or paste the code the page shows and press Enter): "])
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

describe("агент без терминала: --no-wait → «Разрешить» → --resume", () => {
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
    // Короткая ссылка: один отпечаток в пути, без метки, порта, имени и уровня —
    // помещается в строку терминала (живой прогон 18.12: длинная рвалась при копировании).
    expect(url.origin + url.pathname).toBe(`${server.url}/cli/authorize/${linkChallenge(url)}`)
    expect(linkChallenge(url)).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(url.search).toBe("")
    expect(out.error.details.url.length - server.url.length).toBeLessThanOrEqual(60)
    expect(out.error.details.mode).toBe("allow")
    expect(out.error.details.resume).toBe("osina login --resume")
    expect(out.error.details.instruction).toContain("Do not open the link yourself")
    expect(out.error.details.instruction).toContain("They do not need to send you anything back")
    expect(out.error.details.instruction).not.toContain("code")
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
    expect(JSON.parse(beginsSent()[0]?.body ?? "{}")).toMatchObject({ codeChallenge: linkChallenge(url), mode: "paste" })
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
    expect(challenge(body.codeVerifier)).toBe(linkChallenge(url))
    await expect(stat(join(dir, "login-pending.json"))).rejects.toThrow()
    expect(done.out).toContain("Signed in.")
    const again = await osina(["login", "--resume", "--code", CODE, "--json"], io())
    expect(again.code).toBe(EXIT.refused)
    expect(parseJsonLine(again.out)).toMatchObject({ error: { code: "login-not-pending", next: "You are already signed in: osina whoami" } })
    expect(exchanges()).toHaveLength(1)
  })

  describe("новый вход заменяет прежний ключ (живой прогон 18.12: за онбординг копилось три «сироты»)", () => {
    const NEXT = "osk_NextTokenYYYYYYYYYYYYYYYYYYYYYY"
    const logouts = () => server.requests.filter((q) => q.url === "/api/cli/v1/logout")
    const signIn = async (token: string, resumeArgs: readonly string[] = []) => {
      await start()
      waitAnswers = [{ status: 200, body: { status: "ready", token } }]
      return osina(["login", "--resume", "--store", "file", ...resumeArgs], io())
    }

    it("прежний ключ этого сервера отзывается — как logout; новый лежит в файле; сам ключ не печатается", async () => {
      expect((await signIn(TOKEN)).code).toBe(EXIT.ok)
      expect(logouts()).toHaveLength(0)
      const r = await signIn(NEXT)
      expect(r.code).toBe(EXIT.ok)
      expect(logouts().map((q) => q.headers.authorization)).toEqual([`Bearer ${TOKEN}`])
      expect(r.out).toContain(`Previous key ${TOKEN.slice(0, 6)}… revoked: a new sign-in replaces it.`)
      expect((await readFile(join(dir, "token"), "utf8")).trim()).toBe(NEXT)
      for (const text of [r.out, r.err]) expect(text).not.toContain(TOKEN)
    })

    it("--keep-previous — у --resume; с --no-wait — код 2 с подсказкой", async () => {
      await signIn(TOKEN)
      const bad = await osina(["login", "--store", "file", "--no-wait", "--keep-previous"], io())
      expect(bad.code).toBe(EXIT.usage)
      expect(bad.err).toContain("osina login --resume --keep-previous")
      expect((await signIn(NEXT, ["--keep-previous"])).code).toBe(EXIT.ok)
      expect(logouts()).toHaveLength(0)
    })

    it("тот же ключ в OSINA_TOKEN не отзывается; сервер не отозвал — предупреждение, вход состоялся", async () => {
      await signIn(TOKEN)
      await start()
      waitAnswers = [{ status: 200, body: { status: "ready", token: NEXT } }]
      expect((await osina(["login", "--resume", "--store", "file"], io({ env: { OSINA_TOKEN: TOKEN } }))).code).toBe(EXIT.ok)
      expect(logouts()).toHaveLength(0)
      logoutStatus = 500
      const r = await signIn(TOKEN)
      expect(r.code).toBe(EXIT.ok)
      expect(r.err).toContain(`the previous key ${NEXT.slice(0, 6)}… was not revoked on the server`)
    })
  })

  it("--resume без кода ждёт «Разрешить» по секрету из файла: ключ сохранён, файл удалён, кода не было", async () => {
    const r = await start()
    const url = new URL((parseJsonLine(r.out) as { error: { details: { url: string } } }).error.details.url)
    waitAnswers = [PENDING, PENDING, PENDING, { status: 200, body: { status: "ready", token: TOKEN } }]
    const done = await osina(["login", "--resume", "--store", "file"], io())
    expect(done.code).toBe(EXIT.ok)
    expect(done.err).toContain("Waiting for the person to press “Allow” (up to 5 min)")
    expect(done.out).toContain("Signed in.")
    // Чья учётная запись и какой уровень — названо сразу (ссылка могла утечь).
    expect(done.out).toContain(`You: ${WHOAMI_BODY.user.email}`)
    expect(done.out).toMatch(/Key: .*, level /)
    expect(waits()).toHaveLength(4)
    expect(exchanges()).toHaveLength(0)
    for (const w of waits()) {
      const body = JSON.parse(w.body) as Record<string, unknown>
      expect(Object.keys(body)).toEqual(["codeVerifier"])
      expect(challenge(String(body.codeVerifier))).toBe(linkChallenge(url))
      expect(w.headers.authorization).toBeUndefined()
    }
    await expect(stat(join(dir, "login-pending.json"))).rejects.toThrow()
    expect((await stat(join(dir, "token"))).mode & 0o777).toBe(0o600)
  })

  it("--resume --for 0: спросить один раз; не нажато — код 12 с той же ссылкой, начатый вход цел, потом --resume входит", async () => {
    const r = await start()
    const url = (parseJsonLine(r.out) as { error: { details: { url: string } } }).error.details.url
    const wait = await osina(["login", "--resume", "--for", "0", "--json"], io())
    expect(wait.code).toBe(EXIT.human)
    expect(wait.err).toBe("")
    expect(parseJsonLine(wait.out)).toMatchObject({ error: { code: "login-waiting", details: { url, resume: "osina login --resume" } } })
    expect(waits()).toHaveLength(1)
    const text = await osina(["login", "--resume", "--for", "0"], io())
    expect(text.code).toBe(EXIT.human)
    expect(text.err).toContain("Run: osina login --resume")
    expect(text.err).not.toContain("Waiting for the person")
    waitAnswers = [{ status: 200, body: { status: "ready", token: TOKEN } }]
    expect((await osina(["login", "--resume", "--store", "file"], io())).code).toBe(EXIT.ok)
  })

  it("--resume ждёт не дольше --for: 15 с при шаге 5 с — четыре вопроса, потом код 12", async () => {
    await start()
    const r = await osina(["login", "--resume", "--for", "15s", "--json"], io())
    expect(r.code).toBe(EXIT.human)
    expect(waits()).toHaveLength(4)
    expect(await stat(join(dir, "login-pending.json"))).toBeTruthy()
  })

  it("--resume: «Отклонить» — код 3, просрочка — код 4, уже выдан — код 3; начатый вход убран", async () => {
    for (const [answer, exit, code] of [
      [{ status: 403, body: { code: "login-denied" } }, EXIT.refused, "login-denied"],
      [{ status: 410, body: { code: "login-expired" } }, EXIT.auth, "login-expired"],
      [{ status: 404, body: { code: "login-not-found" } }, EXIT.auth, "login-expired"],
      [{ status: 409, body: { code: "login-code-used" } }, EXIT.refused, "login-delivered"],
    ] as const) {
      await start()
      waitAnswers = [PENDING, answer]
      const r = await osina(["login", "--resume", "--json"], io())
      expect(r.code, code).toBe(exit)
      expect(parseJsonLine(r.out)).toMatchObject({ error: { code } })
      await expect(stat(join(dir, "login-pending.json"))).rejects.toThrow()
    }
  })

  it("--resume: сервер старше программы (ключ без кода не отдаёт) — код 12 с советом взять код; начатый вход цел, --code входит", async () => {
    await start()
    waitAnswers = [{ status: 400, body: { code: "login-code-unknown" } }]
    const r = await osina(["login", "--resume", "--json"], io())
    expect(r.code).toBe(EXIT.human)
    expect(parseJsonLine(r.out)).toMatchObject({ error: { code: "login-waiting", next: "Ask the person for the code on the page, then run: osina login --resume --code <code>" } })
    expect((await osina(["login", "--resume", "--code", CODE, "--store", "file"], io())).code).toBe(EXIT.ok)
  })

  it("--resume: сбой сервера на время (503, обрыв соединения, выкатка) — ждём дальше, ключ получен; начатый вход не теряется", async () => {
    await start()
    waitAnswers = [{ status: 503, body: { code: "server-draining", retryAfter: 3 } }, DROP, { status: 502, body: { error: "bad gateway" } }, { status: 200, body: { status: "ready", token: TOKEN } }]
    const ok = await osina(["login", "--resume", "--store", "file"], io())
    expect(ok.code, ok.err).toBe(EXIT.ok)
    expect(waits()).toHaveLength(4)
  })

  it("--resume: сервер недоступен до конца ожидания — код 12, файл с секретом на месте, следующий --resume входит", async () => {
    await start()
    waitAnswers = Array.from({ length: 4 }, () => ({ status: 503, body: { code: "server-draining" } }))
    const r = await osina(["login", "--resume", "--for", "15s", "--json"], io())
    expect(r.code).toBe(EXIT.human)
    expect(parseJsonLine(r.out)).toMatchObject({ error: { code: "login-waiting" } })
    expect(await stat(join(dir, "login-pending.json"))).toBeTruthy()
    // Обрыв соединения на единственном вопросе (--for 0) — тоже не окончательный итог.
    waitAnswers = [DROP]
    const dropped = await osina(["login", "--resume", "--for", "0", "--json"], io())
    expect(dropped.code).toBe(EXIT.human)
    expect(await stat(join(dir, "login-pending.json"))).toBeTruthy()
    waitAnswers = [{ status: 200, body: { status: "ready", token: TOKEN } }]
    expect((await osina(["login", "--resume", "--store", "file"], io())).code).toBe(EXIT.ok)
  })

  it("--resume --code: сервер недоступен — начатый вход цел, повтор с тем же кодом входит", async () => {
    await start()
    exchangeAnswer = { status: 503, body: { code: "server-draining" } }
    const r = await osina(["login", "--resume", "--code", CODE, "--json"], io())
    expect(r.code).toBe(EXIT.unavailable)
    expect(await stat(join(dir, "login-pending.json"))).toBeTruthy()
    exchangeAnswer = { status: 200, body: { status: "ready", token: TOKEN } }
    expect((await osina(["login", "--resume", "--code", CODE, "--store", "file"], io())).code).toBe(EXIT.ok)
  })

  it("--resume: частый опрос (429) — подождать и спросить снова", async () => {
    await start()
    waitAnswers = [{ status: 429, body: { code: "rate-limited", retryAfter: 7 } }, { status: 200, body: { status: "ready", token: TOKEN } }]
    expect((await osina(["login", "--resume", "--store", "file"], io())).code).toBe(EXIT.ok)
    expect(waits()).toHaveLength(2)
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
    await start(["--no-wait", "--json"], { CLAUDECODE: "1" })
    // Имя уходит в запись о начале входа; страница короткой ссылки берёт его оттуда.
    expect(JSON.parse(beginsSent().at(-1)?.body ?? "{}")).toMatchObject({ name: expect.stringMatching(/^Claude Code on /) })
  })
})

describe("неверный вызов и прочее", () => {
  it("код 2 и ничего не ушло: --code без --resume, --resume с --level, --level с --with-token, чужой уровень и хранилище", async () => {
    for (const argv of [
      ["login", "--code", CODE],
      ["login", "--resume", "--level", "read"],
      ["login", "--for", "1m"],
      ["login", "--resume", "--code", CODE, "--for", "1m"],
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
