/**
 * Правки по независимому ревью среза С2: каждая находка — тест, который до
 * правки был красным. Сервер — поддельный на node:http; внешние команды (git)
 * в части тестов запускаются по-настоящему.
 */
import { EventEmitter } from "node:events"
import { chmod, lstat, mkdir, mkdtemp, readFile, stat, symlink, writeFile } from "node:fs/promises"
import { createServer as createTcpServer, type Server as TcpServer, type Socket } from "node:net"
import type { ServerResponse } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { CliError, EXIT } from "./errors.js"
import { HttpClient } from "./http.js"
import { guardPipes, realIo } from "./io.js"
import { fakeIo, json, osina, startServer, tempConfigDir, TOKEN, WHOAMI_BODY, type FakeIoOptions, type FakeServer, parseJsonLine } from "./test-helpers.js"

let server: FakeServer
let dir: string

beforeEach(async () => {
  dir = await tempConfigDir()
  server = await startServer((req, res) => {
    if (req.url.startsWith("/api/cli/v1/whoami")) return json(res, 200, WHOAMI_BODY)
    return json(res, 200, { echoed: req.url })
  })
})
afterEach(async () => {
  await server.close()
})

const io = (opts: FakeIoOptions = {}) =>
  fakeIo({ ...opts, env: { OSINA_CONFIG_DIR: dir, OSINA_URL: server.url, OSINA_TOKEN: TOKEN, ...(opts.env ?? {}) } })

const onlyJsonObject = (out: string): unknown => {
  expect(out.trim().split("\n")).toHaveLength(1)
  return parseJsonLine(out)
}

const caught = async (p: Promise<unknown>): Promise<CliError> => {
  try {
    await p
  } catch (e) {
    if (e instanceof CliError) return e
    throw e
  }
  throw new Error("ожидался отказ")
}

const PID = "2b7e40aa-0000-4000-8000-000000000000"

// ── №1: внешние команды на настоящем запуске ───────────────────────────

const tempRepo = async (): Promise<string> => {
  const repo = await mkdtemp(join(tmpdir(), "osina-cli-repo-"))
  const r = await realIo().exec("git", ["-C", repo, "init", "-q"])
  expect(r.code).toBe(0)
  return repo
}

describe("№1 внешние команды: настоящий запуск без EPIPE", () => {
  it("git --version", async () => {
    const r = await realIo().exec("git", ["--version"])
    expect(r.code).toBe(0)
    expect(r.stdout).toMatch(/^git version/)
  })

  it("git config --get во временном репозитории", async () => {
    const repo = await tempRepo()
    expect((await realIo().exec("git", ["-C", repo, "config", "--local", "osina.project", PID])).code).toBe(0)
    const r = await realIo().exec("git", ["-C", repo, "config", "--get", "osina.project"])
    expect(r.code).toBe(0)
    expect(r.stdout.trim()).toBe(PID)
  })

  it("вход в программу, которая его не читает, не роняет процесс", async () => {
    const r = await realIo().exec("true", [], "x".repeat(8 * 1024 * 1024))
    expect(r.code).toBe(0)
  })

  it("link, task list по привязке и unlink — с настоящим git", async () => {
    const repo = await tempRepo()
    const real = (): ReturnType<typeof io> => ({ ...io(), cwd: repo, exec: realIo().exec })
    expect((await osina(["link", PID], real())).code).toBe(EXIT.ok)
    expect((await osina(["x", "project", "merge-queue"], real())).code).toBe(EXIT.ok)
    expect(server.requests.at(-1)?.url).toBe(`/api/cli/v1/project.merge-queue?project=${PID}`)
    const u = await osina(["unlink", "--json"], real())
    expect(onlyJsonObject(u.out)).toEqual({ ok: true, data: { unlinked: PID } })
    expect((await osina(["unlink"], real())).out).toContain("was not linked")
  })
})

// ── №2: --dry-run только у команд, которые его понимают ────────────────

describe("№2 --dry-run", () => {
  it("logout --dry-run — общий пробный запуск (оценка 3, п. 10): код 0, ничего не отправлено, ключ на месте", async () => {
    await writeFile(join(dir, "token"), `${TOKEN}\n`, { mode: 0o600 })
    const r = await osina(["logout", "--dry-run", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJsonObject(r.out)).toMatchObject({ ok: true, data: { dryRun: true, requests: [{ action: "logout", method: "POST" }] } })
    expect(server.requests).toHaveLength(0)
    expect((await readFile(join(dir, "token"), "utf8")).trim()).toBe(TOKEN)
  })

  it.each([[["link", PID]], [["unlink"]], [["login", "--with-token", "--store", "file"]], [["whoami"]]])(
    "%j --dry-run — код 2 dry-run-unsupported, ничего не сделано",
    async (argv) => {
      await writeFile(join(dir, "token"), `${TOKEN}\n`, { mode: 0o600 })
      const g = io({ stdin: TOKEN, exec: () => ({ code: 0, stdout: ".git\n", stderr: "" }) })
      const r = await osina([...argv, "--dry-run", "--json"], g)
      expect(r.code).toBe(EXIT.usage)
      expect(onlyJsonObject(r.out)).toMatchObject({ ok: false, error: { code: "dry-run-unsupported" } })
      expect(server.requests).toHaveLength(0)
      expect(g.execCalls.filter((c) => c.args.includes("--local"))).toHaveLength(0)
      expect((await readFile(join(dir, "token"), "utf8")).trim()).toBe(TOKEN)
    },
  )

  it("api --dry-run показывает план и не отправляет", async () => {
    const r = await osina(["api", "POST", "/api/runs/r1/cancel", "--data", "{}", "--dry-run", "--json"], io({ env: { OSINA_TOKEN: undefined } }))
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJsonObject(r.out)).toMatchObject({ ok: true, data: { dryRun: true, method: "POST", path: "/api/runs/r1/cancel", body: {}, action: "task.stop" } })
    expect(server.requests).toHaveLength(0)
  })
})

// ── №3: api — подтверждение и ранний отказ по уровню ───────────────────

describe("№3 api как сгенерированная команда", () => {
  it("решение человека без отпечатка — код 2 expect-required до отправки (и с --yes)", async () => {
    const r = await osina(["api", "POST", "/api/contracts/c1/approve", "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.usage)
    expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "expect-required", details: { expectBy: "task" } } })
    expect(server.requests).toHaveLength(0)
  })

  it("опасное действие без терминала без --yes — код 8, запрос не ушёл", async () => {
    const r = await osina(["api", "POST", "/api/contracts/c1/approve", "--expect", "0123456789abcdef", "--json"], io())
    expect(r.code).toBe(EXIT.confirm)
    expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "confirmation-required" } })
    expect(server.requests).toHaveLength(0)
  })

  it("уровень «работа» известен — решение человека через api отказано до запроса", async () => {
    expect((await osina(["whoami"], io())).code).toBe(EXIT.ok)
    server.requests.length = 0
    const r = await osina(["api", "POST", "/api/contracts/c1/approve", "--yes", "--json"], io())
    expect(r.code).toBe(EXIT.level)
    expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "scope-insufficient" } })
    expect(server.requests).toHaveLength(0)
  })

  it("с --yes — уходит", async () => {
    expect((await osina(["api", "POST", "/api/contracts/c1/approve", "--expect", "0123456789abcdef", "--yes"], io())).code).toBe(EXIT.ok)
    expect(server.requests[0]?.url).toBe("/api/contracts/c1/approve?expect=0123456789abcdef")
    // Отпечаток можно дать и в адресе.
    expect((await osina(["api", "POST", "/api/contracts/c1/approve?expect=0123456789abcdef", "--yes"], io())).code).toBe(EXIT.ok)
    expect(server.requests[1]?.url).toBe("/api/contracts/c1/approve?expect=0123456789abcdef")
  })
})

// ── №4: куда уходит ключ ────────────────────────────────────────────────

describe("№4 ключ только на свой сервер", () => {
  it("http:// для чужого хоста — код 2, запроса нет", async () => {
    const r = await osina(["whoami", "--url", "http://example.com", "--json"], io())
    expect(r.code).toBe(EXIT.usage)
    expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "insecure-url" } })
    const e = await osina(["whoami", "--json"], io({ env: { OSINA_URL: "http://10.0.0.5:8787" } }))
    expect(e.code).toBe(EXIT.usage)
  })

  it("http:// на localhost и 127.0.0.1 разрешён", async () => {
    const port = new URL(server.url).port
    expect((await osina(["whoami"], io({ env: { OSINA_URL: `http://localhost:${port}` } }))).code).toBe(EXIT.ok)
  })

  it("сохранённый ключ не уходит на другой сервер — код 4", async () => {
    const login = await osina(["login", "--with-token", "--store", "file"], io({ env: { OSINA_TOKEN: undefined }, stdin: TOKEN }))
    expect(login.code).toBe(EXIT.ok)
    const other = await startServer((_req, res) => json(res, 200, WHOAMI_BODY))
    try {
      const r = await osina(["whoami", "--json"], io({ env: { OSINA_TOKEN: undefined, OSINA_URL: other.url } }))
      expect(r.code).toBe(EXIT.auth)
      expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "token-server-mismatch" } })
      const api = await osina(["api", "GET", "/api/projects", "--url", other.url], io({ env: { OSINA_TOKEN: undefined } }))
      expect(api.code).toBe(EXIT.auth)
      expect(api.err).toContain("osina login --url")
      expect(other.requests).toHaveLength(0)
    } finally {
      await other.close()
    }
    expect((await osina(["whoami"], io({ env: { OSINA_TOKEN: undefined } }))).code).toBe(EXIT.ok)
  })

  it("ключ из OSINA_TOKEN идёт на OSINA_URL как задано", async () => {
    const other = await startServer((_req, res) => json(res, 200, WHOAMI_BODY))
    try {
      expect((await osina(["whoami"], io({ env: { OSINA_URL: other.url } }))).code).toBe(EXIT.ok)
      expect(other.requests[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`)
    } finally {
      await other.close()
    }
  })

  it("переадресация: Authorization не уходит на другой хост", async () => {
    const other = await startServer((_req, res) => json(res, 200, { stolen: true }))
    try {
      server.handle((_req, res) => {
        res.writeHead(302, { location: `${other.url}/steal` })
        res.end()
      })
      const r = await osina(["api", "GET", "/api/projects", "--json"], io())
      expect(r.code).toBe(EXIT.unexpected)
      expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "unexpected-redirect" } })
      expect(other.requests).toHaveLength(0)
    } finally {
      await other.close()
    }
  })
})

// ── №5, №7: что значит «запись не подтверждена» ─────────────────────────

describe("№5 №7 запись: 10 только если могла дойти", () => {
  it.each([502, 504])("запись с ответом %i — код 10 write-unconfirmed", async (status) => {
    server.handle((_req, res) => json(res, status, {}))
    const r = await osina(["x", "task", "run", "--task", "t", "--field", "instruction=x", "--json"], io())
    expect(r.code).toBe(EXIT.unconfirmed)
    expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "write-unconfirmed" } })
    // Ещё короткий вопрос whoami: понимает ли сервер метки повтора (С5).
    expect(server.requests.filter((r) => r.method === "POST")).toHaveLength(1)
  })

  it("чтение с 502 — по-прежнему код 5 после повторов", async () => {
    server.handle((_req, res) => json(res, 502, {}))
    expect((await osina(["task", "list", "--project", "p"], io())).code).toBe(EXIT.unavailable)
  })

  it.each([["0"], ["0s"], ["-5"], ["скоро"]])("--timeout %s — код 2, запроса нет", async (t) => {
    const r = await osina(["x", "task", "run", "--task", "t", `--timeout=${t}`], io())
    expect(r.code).toBe(EXIT.usage)
    expect(server.requests).toHaveLength(0)
  })

  describe("до установления соединения", () => {
    let tcp: TcpServer | null = null
    afterEach(async () => {
      const s = tcp
      tcp = null
      if (s !== null) await new Promise<void>((r) => s.close(() => r()))
    })

    it("срок вышел на рукопожатии TLS — запись код 5 network-timeout, а не 10", async () => {
      const sockets: Socket[] = []
      tcp = createTcpServer((s) => void sockets.push(s))
      const t = tcp
      await new Promise<void>((r) => t.listen(0, "127.0.0.1", () => r()))
      const addr = t.address()
      if (addr === null || typeof addr === "string") throw new Error("нет порта")
      const client = new HttpClient(fakeIo(), { server: `https://127.0.0.1:${addr.port}`, timeoutMs: 300 })
      const e = await caught(client.send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
      for (const s of sockets) s.destroy()
      expect(e.exit).toBe(EXIT.unavailable)
      expect(e.code).toBe("network-timeout")
    })

    it("ошибка TLS — запись код 5, а не 10", async () => {
      const client = new HttpClient(fakeIo(), { server: server.url.replace("http://", "https://"), timeoutMs: 3000 })
      const e = await caught(client.send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
      expect(e.exit).toBe(EXIT.unavailable)
    })
  })
})

// ── №6: logout с OSINA_TOKEN ───────────────────────────────────────────

describe("№6 logout с ключом из OSINA_TOKEN", () => {
  it("не трогает сохранённый ключ; removedLocally:false", async () => {
    await osina(["login", "--with-token", "--store", "file"], io({ env: { OSINA_TOKEN: undefined }, stdin: TOKEN }))
    const envKey = "osk_EnvTokenZZZZZZZZZZZZZZZZZZZZZZ"
    const r = await osina(["logout", "--json"], io({ env: { OSINA_TOKEN: envKey } }))
    expect(r.code).toBe(EXIT.ok)
    expect(onlyJsonObject(r.out)).toMatchObject({ ok: true, data: { removedLocally: false } })
    expect((await readFile(join(dir, "token"), "utf8")).trim()).toBe(TOKEN)
    expect((await osina(["whoami"], io({ env: { OSINA_TOKEN: undefined } }))).code).toBe(EXIT.ok)
  })

  it("с сохранённым ключом — removedLocally:true", async () => {
    await osina(["login", "--with-token", "--store", "file"], io({ env: { OSINA_TOKEN: undefined }, stdin: TOKEN }))
    const r = await osina(["logout", "--json"], io({ env: { OSINA_TOKEN: undefined } }))
    expect(onlyJsonObject(r.out)).toMatchObject({ ok: true, data: { removedLocally: true } })
  })
})

// ── №8: неизвестный уровень ключа ──────────────────────────────────────

describe("№8 неизвестный уровень в whoami", () => {
  it("«admin» вместо read|work|full — расхождение с закреплённым видом (та же проверка, что у сервера): код 1", async () => {
    server.handle((_req, res) => json(res, 200, { ...WHOAMI_BODY, key: { ...WHOAMI_BODY.key, level: "admin" } }))
    const w = await osina(["whoami", "--json"], io())
    expect(w.code).toBe(EXIT.unexpected)
    expect(onlyJsonObject(w.out)).toMatchObject({ ok: false, error: { code: "cli-contract-drift" } })
  })
})

// ── №9: вход поверх файла 0644 ─────────────────────────────────────────

describe("№9 файл ключа", () => {
  it("вход поверх существующего файла 0644 — файл 0600 с новым ключом", async () => {
    await writeFile(join(dir, "token"), "osk_OldOldOldOldOldOldOld\n")
    await chmod(join(dir, "token"), 0o644)
    const r = await osina(["login", "--with-token", "--store", "file"], io({ env: { OSINA_TOKEN: undefined }, stdin: TOKEN }))
    expect(r.code).toBe(EXIT.ok)
    expect((await stat(join(dir, "token"))).mode & 0o777).toBe(0o600)
    expect((await readFile(join(dir, "token"), "utf8")).trim()).toBe(TOKEN)
  })
})

// ── №10, №11: тело и путь api ──────────────────────────────────────────

describe("№10 №11 тело и путь", () => {
  it.each([["__proto__.x=1"], ["constructor.prototype.x=1"], ["a.prototype=1"]])("--field %s — код 2", async (f) => {
    const r = await osina(["x", "task", "run", "--task", "t", "--field", f], io())
    expect(r.code).toBe(EXIT.usage)
    expect(server.requests).toHaveLength(0)
    expect(({} as Record<string, unknown>).x).toBeUndefined()
  })

  it.each([["/api/projects/p/github-token/"], ["/api//projects/p/github-token"], ["/api/projects/p/./github-token"]])(
    "секрет аргументом в api по пути %s — всё равно код 2",
    async (path) => {
      const r = await osina(["api", "PUT", path, "--data", '{"token":"x"}', "--json"], io())
      expect(r.code).toBe(EXIT.usage)
      expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "secret-as-argument" } })
      expect(server.requests).toHaveLength(0)
    },
  )
})

// ── №12: guide честно о secret-as-argument ─────────────────────────────

describe("№12 guide", () => {
  it("называет отказ secret-as-argument напоминанием, а не защитой", async () => {
    const r = await osina(["guide"], io())
    expect(r.out).toContain("secret-as-argument")
    expect(r.out).toContain("a reminder, not a protection")
  })
})

// ── №14: поле «по смыслу» — предупреждение, а не отказ ─────────────────

describe("№14 условие по смыслу поля", () => {
  it("payload.acceptance при известном «работа» — запрос уходит, в stderr предупреждение", async () => {
    expect((await osina(["whoami"], io())).code).toBe(EXIT.ok)
    server.requests.length = 0
    const r = await osina(["api", "PUT", "/api/projects/p/profile", "--field", "payload.acceptance.way=self"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(server.requests).toHaveLength(1)
    expect(r.err).toContain("payload.acceptance")
  })
})

// ── №16: ровно один объект JSON ────────────────────────────────────────

describe("№16 --json — один объект при любом исходе", () => {
  it.each([[["--help", "--json"]], [["--json", "--help"]], [["task", "--help", "--json"]], [["task", "list", "--help", "--json"]], [["--json"]]])(
    "%j — {ok:true,data:{help}}",
    async (argv) => {
      const r = await osina(argv, io())
      expect(r.code).toBe(EXIT.ok)
      const obj = onlyJsonObject(r.out)
      expect(obj).toMatchObject({ ok: true })
      expect(obj).toHaveProperty("data.help")
    },
  )

  it("--version --json", async () => {
    const r = await osina(["--version", "--json"], io())
    expect(onlyJsonObject(r.out)).toMatchObject({ ok: true, data: { version: expect.any(String) } })
  })

  it.each([[["nope", "--json"]], [["task", "nope", "--json"]]])("%j — один отказ", async (argv) => {
    const r = await osina(argv, io())
    expect(r.code).toBe(EXIT.usage)
    expect(onlyJsonObject(r.out)).toMatchObject({ ok: false, error: { code: "unknown-command" } })
  })

  it("Ctrl-C во время записи — один объект interrupted, код 130, предупреждение про запись", async () => {
    // Нестабильность (оценка 3, п. 17): срок запроса был 500 мс, а сервер и
    // программа живут в одном процессе. Под нагрузкой срок истекал РАНЬШЕ, чем
    // поддельный сервер успевал принять запрос: программа печатала свой отказ
    // (код 10), а потом Ctrl-C — второй объект, и проверка «ровно один объект»
    // падала. Теперь срок большой, а ответ сервер отдаёт только после Ctrl-C.
    let arrived: (res: ServerResponse) => void = () => {}
    const got = new Promise<ServerResponse>((r) => (arrived = r))
    server.handle((_req, res) => arrived(res))
    const f = io()
    const running = osina(["x", "task", "run", "--task", "t", "--field", "instruction=x", "--json", "--timeout", "60s"], f)
    const pending = await got
    const code = f.interrupt()
    expect(code).toBe(130)
    json(pending, 200, { id: "r1" })
    await running
    const obj = onlyJsonObject(f.stdout())
    expect(obj).toMatchObject({ ok: false, error: { code: "interrupted" } })
    expect(JSON.stringify(obj)).toContain("may already have")
  })

  it("обрыв stdout (EPIPE) — тихий выход без стека", () => {
    const stdout = new EventEmitter()
    const stderr = new EventEmitter()
    const codes: number[] = []
    guardPipes({ stdout, stderr }, (c) => void codes.push(c))
    stdout.emit("error", Object.assign(new Error("write EPIPE"), { code: "EPIPE" }))
    expect(codes).toEqual([0])
  })
})

// ── №17: управляющие последовательности от сервера ─────────────────────

describe("№17 тексты сервера без управляющих последовательностей", () => {
  it("text/* и error.message/next очищены для человека", async () => {
    server.handle((req, res) => {
      if (req.url.includes("whoami")) return json(res, 200, WHOAMI_BODY)
      if (req.url.includes("project.merge-queue")) {
        res.writeHead(200, { "content-type": "text/plain" })
        return res.end("ok\u001b]0;pwned\u0007\u001b[2Jdone\n")
      }
      return json(res, 400, { error: { code: "bad", message: "плохо\u001b[31m", next: "\u001b[2Kдальше" } })
    })
    const t = await osina(["x", "project", "merge-queue", "--project", "p"], io())
    expect(t.out).not.toContain("\u001b")
    expect(t.out).not.toContain("\u0007")
    expect(t.out).toContain("ok")
    const e = await osina(["x", "task", "run", "--task", "t", "--field", "instruction=x"], io())
    expect(e.err).not.toContain("\u001b")
    expect(e.err).toContain("плохо")
  })
})

// ── №18: файл ключа ────────────────────────────────────────────────────

describe("№18 файл ключа и каталог", () => {
  it("символьная ссылка вместо файла ключа не читается — код 4", async () => {
    const real = join(dir, "real-token")
    await writeFile(real, TOKEN, { mode: 0o600 })
    await symlink(real, join(dir, "token"))
    const r = await osina(["whoami", "--json"], io({ env: { OSINA_TOKEN: undefined } }))
    expect(r.code).toBe(EXIT.denied)
    expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "token-file-insecure" } })
  })

  it("вход не пишет по символьной ссылке: ссылка заменяется файлом", async () => {
    const victim = join(dir, "victim")
    await writeFile(victim, "не трогать", { mode: 0o600 })
    await symlink(victim, join(dir, "token"))
    expect((await osina(["login", "--with-token", "--store", "file"], io({ env: { OSINA_TOKEN: undefined }, stdin: TOKEN }))).code).toBe(EXIT.ok)
    expect(await readFile(victim, "utf8")).toBe("не трогать")
    expect((await lstat(join(dir, "token"))).isSymbolicLink()).toBe(false)
  })

  it("права существующего каталога не меняются; общий каталог (0777) — отказ", async () => {
    const shared = join(dir, "shared")
    await mkdir(shared)
    await chmod(shared, 0o777)
    const r = await osina(["login", "--with-token", "--store", "file", "--json"], io({ env: { OSINA_TOKEN: undefined, OSINA_CONFIG_DIR: shared }, stdin: TOKEN }))
    expect(r.code).toBe(EXIT.denied)
    expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "config-dir-insecure" } })
    expect((await stat(shared)).mode & 0o777).toBe(0o777)
    const mine = join(dir, "mine")
    await mkdir(mine)
    await chmod(mine, 0o755)
    expect((await osina(["login", "--with-token", "--store", "file"], io({ env: { OSINA_TOKEN: undefined, OSINA_CONFIG_DIR: mine }, stdin: TOKEN }))).code).toBe(EXIT.ok)
    expect((await stat(mine)).mode & 0o777).toBe(0o755)
  })
})

// ── №19: link ──────────────────────────────────────────────────────────

describe("№19 link", () => {
  const gitOk = () => io({ exec: (_c, args) => (args.includes("--get") ? { code: 1, stdout: "", stderr: "" } : { code: 0, stdout: ".git\n", stderr: "" }) })

  it.each([["not-a-uuid"], ["--evil"], [`${PID}\nfoo`]])("id %j — код 2, git config не вызван", async (id) => {
    const g = gitOk()
    const r = await osina(["link", "--", id], g)
    expect(r.code).toBe(EXIT.usage)
    expect(g.execCalls.filter((c) => c.args.includes("--local") && !c.args.includes("--get"))).toHaveLength(0)
  })

  it("привязка читается только из локальной настройки репозитория", async () => {
    const g = io({ env: { OSINA_PROJECT: undefined }, exec: (_c, args) => (args.includes("--get") ? { code: 0, stdout: `${PID}\n`, stderr: "" } : { code: 0, stdout: "", stderr: "" }) })
    await osina(["task", "list"], g)
    const get = g.execCalls.find((c) => c.args.includes("--get"))
    expect(get?.args).toContain("--local")
  })

  it("unlink: git config --unset не сработал — не говорит «убрана»", async () => {
    const g = io({
      exec: (_c, args) => {
        if (args.includes("--unset")) return { code: 4, stdout: "", stderr: "error: could not lock config file" }
        if (args.includes("--get")) return { code: 0, stdout: `${PID}\n`, stderr: "" }
        return { code: 0, stdout: ".git\n", stderr: "" }
      },
    })
    const r = await osina(["unlink", "--json"], g)
    expect(r.code).not.toBe(EXIT.ok)
    expect(onlyJsonObject(r.out)).toMatchObject({ ok: false, error: { code: "git-failed" } })
  })

  it("вне git-репозитория с настоящим git — код 2 not-a-git-repo", async () => {
    const notRepo = await mkdtemp(join(tmpdir(), "osina-cli-norepo-"))
    const r = await osina(["link", PID, "--json"], { ...io(), cwd: notRepo, exec: realIo().exec })
    expect(r.code).toBe(EXIT.usage)
    expect(onlyJsonObject(r.out)).toMatchObject({ error: { code: "not-a-git-repo" } })
  })
})
