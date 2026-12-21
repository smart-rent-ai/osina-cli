/** `osina update` на поддельном сервере: новая версия, та же, неверная сумма, нет права записи (раздача — срез С9). */
import { cliReleaseManifestText } from "@self/shared"
import { createHash, generateKeyPairSync, sign } from "node:crypto"
import { chmod, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { EXIT } from "./errors.js"
import { requestReal } from "./io.js"
import { fakeIo, json, osina, startServer, tempConfigDir, TOKEN, WHOAMI_BODY, type FakeServer } from "./test-helpers.js"
import { CLI_VERSION } from "./version.js"

const NEW_PROGRAM = "#!/usr/bin/env node\n// osina 99.0.0 — новая версия\nconsole.log('новая')\n"
const sha = (s: string): string => createHash("sha256").update(Buffer.from(s, "utf8")).digest("hex")

let server: FakeServer
let dir: string
let binDir: string
let self: string

/** Тестовая пара ключей подписи сборки (оценка 08.12, находка 4в): закрытый — только в этом тесте. */
const pair = generateKeyPairSync("ed25519")
const RELEASE_KEY = pair.publicKey.export({ format: "der", type: "spki" }).toString("base64")
/** Время выпуска сборок сервера в тестах; своя программа — раньше (SELF_RELEASED). */
const RELEASED = "2026-12-08T10:00:00.000Z"
const SELF_RELEASED = "2026-12-01T10:00:00.000Z"
/** Подпись МАНИФЕСТА сборки (ревью безопасности 08.12, п. 1). */
const signed = (version: string, sum: string, build: string | null = "aaaaaaaaaaaaaaaa", released: string | null = RELEASED): string =>
  sign(null, Buffer.from(cliReleaseManifestText({ version, build, sha256: sum, released }), "utf8"), pair.privateKey).toString("base64")

/** Сервер раздачи: версия, сумма, подпись манифеста и файл. `signature: null` — сборка без подписи. */
const distServer = (version: string, sum: string, file = NEW_PROGRAM, build = "aaaaaaaaaaaaaaaa", signature: string | null = signed(version, sum, build), released = RELEASED) => {
  server.handle((req, res) => {
    const path = new URL(req.url, "http://x").pathname
    if (path === "/cli/version.json") return json(res, 200, { version, minVersion: "0.1.0", sha256: sum, build, released, signature })
    if (path === "/cli/osina.mjs") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" })
      return res.end(file)
    }
    return json(res, 404, {})
  })
}

const io = (selfFile: string | null = self, selfBuild: string | null = "aaaaaaaaaaaaaaaa", env: Readonly<Record<string, string | undefined>> = { OSINA_URL: server.url }, releaseKey: string | null = RELEASE_KEY) =>
  fakeIo({ env: { OSINA_CONFIG_DIR: dir, ...env }, selfFile, selfBuild, releaseKey, selfReleased: SELF_RELEASED })

beforeEach(async () => {
  dir = await tempConfigDir()
  binDir = await mkdtemp(join(tmpdir(), "osina-bin-"))
  self = join(binDir, "osina")
  await writeFile(self, "#!/usr/bin/env node\n// старая\n", { mode: 0o755 })
  server = await startServer((_req, res) => json(res, 404, {}))
})

afterEach(async () => {
  await chmod(binDir, 0o755)
  await server.close()
})

describe("osina update", () => {
  it("новая версия: скачивает, сверяет sha256, заменяет свой файл (права 755), временных файлов не остаётся", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM))
    const r = await osina(["update"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain(`Updated: ${CLI_VERSION} → 99.0.0`)
    expect(await readFile(self, "utf8")).toBe(NEW_PROGRAM)
    expect((await stat(self)).mode & 0o777).toBe(0o755)
    expect(await readdir(binDir)).toEqual(["osina"])
    expect(server.requests.map((q) => q.url)).toEqual(["/cli/version.json", "/cli/osina.mjs"])
    expect(server.requests.every((q) => q.headers.authorization === undefined)).toBe(true)
  })

  it("--json при замене — один объект с updated: true", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM))
    const r = await osina(["update", "--json"], io())
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: true, data: { updated: true, previous: CLI_VERSION, current: "99.0.0" } })
  })

  it("после замены обновляет уже стоящий скилл НОВОЙ программой (--refresh); скилла нет — не зовёт; сбой — только предупреждение", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM))
    const home = await mkdtemp(join(tmpdir(), "osina-update-home-"))
    // Скилла нет — новую программу ради него не запускаем.
    const plain = { ...io(), homeDir: home }
    expect((await osina(["update"], plain)).code).toBe(EXIT.ok)
    expect(plain.execCalls).toEqual([])

    await writeFile(self, "#!/usr/bin/env node\n// старая\n", { mode: 0o755 })
    await mkdir(join(home, ".claude", "skills", "osina"), { recursive: true })
    await writeFile(join(home, ".claude", "skills", "osina", "SKILL.md"), "старый скилл\n")
    const ok = { ...fakeIo({ env: { OSINA_CONFIG_DIR: dir, OSINA_URL: server.url }, selfFile: self, selfBuild: "aaaaaaaaaaaaaaaa", releaseKey: RELEASE_KEY, selfReleased: SELF_RELEASED, exec: () => ({ code: 0, stdout: "", stderr: "" }) }), homeDir: home }
    const r = await osina(["update"], ok)
    expect(r.code).toBe(EXIT.ok)
    expect(ok.execCalls).toEqual([{ cmd: process.execPath, args: [self, "skill", "install", "--refresh"], input: undefined }])
    expect(r.out).toContain("The agent skill is refreshed for: Claude Code.")

    await writeFile(self, "#!/usr/bin/env node\n// старая\n", { mode: 0o755 })
    const bad = { ...fakeIo({ env: { OSINA_CONFIG_DIR: dir, OSINA_URL: server.url }, selfFile: self, selfBuild: "aaaaaaaaaaaaaaaa", releaseKey: RELEASE_KEY, selfReleased: SELF_RELEASED, exec: () => ({ code: 2, stdout: "", stderr: "osina: unknown flag --refresh\n" }) }), homeDir: home }
    const f = await osina(["update", "--json"], bad)
    expect(f.code).toBe(EXIT.ok)
    expect(JSON.parse(f.out.trim())).toMatchObject({ ok: true, data: { updated: true, skills: { targets: ["claude"], ok: false } } })
    expect(f.err).toContain("the agent skill was not refreshed (osina: unknown flag --refresh); to refresh it: osina skill install")
    expect(await readFile(self, "utf8")).toBe(NEW_PROGRAM)
  })

  it("та же версия — «уже последняя», файл не скачивается и не трогается", async () => {
    distServer(CLI_VERSION, sha(NEW_PROGRAM))
    const r = await osina(["update"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain(`Already the latest version (${CLI_VERSION})`)
    expect(await readFile(self, "utf8")).toContain("старая")
    expect(server.requests.map((q) => q.url)).toEqual(["/cli/version.json"])
  })

  it("неверная сумма — код 1, файл не заменён", async () => {
    distServer("99.0.0", sha("другое содержимое"))
    const r = await osina(["update", "--json"], io())
    expect(r.code).toBe(EXIT.unexpected)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "update-checksum-mismatch" } })
    expect(await readFile(self, "utf8")).toContain("старая")
    expect(await readdir(binDir)).toEqual(["osina"])
  })

  it("нет права записи в каталог — код 3, команда установки, файл не тронут", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM))
    await chmod(binDir, 0o555)
    const r = await osina(["update"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(r.err).toContain(`curl -fsSL ${server.url}/cli/install.sh | sh`)
    expect(await readFile(self, "utf8")).toContain("старая")
    expect(server.requests.map((q) => q.url)).toEqual(["/cli/version.json"])
  })

  it("нет права записи в сам файл — код 3, файл не скачивается", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM))
    await chmod(self, 0o555)
    const r = await osina(["update"], io())
    expect(r.code).toBe(EXIT.refused)
    expect(r.err).toContain("no write permission")
    expect(server.requests.map((q) => q.url)).toEqual(["/cli/version.json"])
  })

  it("запущена из исходников (не одним файлом) — код 3 и команда установки", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM))
    const r = await osina(["update", "--json"], io(null))
    expect(r.code).toBe(EXIT.refused)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "update-not-replaceable", details: { install: `curl -fsSL ${server.url}/cli/install.sh | sh` } } })
  })

  it("та же версия, другая сборка (исправление без подъёма номера) — обновляет", async () => {
    distServer(CLI_VERSION, sha(NEW_PROGRAM), NEW_PROGRAM, "bbbbbbbbbbbbbbbb")
    const r = await osina(["update", "--json"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: true, data: { updated: true, newBuild: true, build: "bbbbbbbbbbbbbbbb", previousBuild: "aaaaaaaaaaaaaaaa" } })
    expect(await readFile(self, "utf8")).toBe(NEW_PROGRAM)
  })

  it("та же версия и та же сборка — «уже последняя»; из исходников (сборки нет) — тоже не трогает", async () => {
    distServer(CLI_VERSION, sha(NEW_PROGRAM), NEW_PROGRAM, "aaaaaaaaaaaaaaaa")
    expect((await osina(["update"], io())).out).toContain("Already the latest version")
    distServer(CLI_VERSION, sha(NEW_PROGRAM), NEW_PROGRAM, "bbbbbbbbbbbbbbbb")
    expect((await osina(["update"], io(self, null))).out).toContain("Already the latest version")
    expect(await readFile(self, "utf8")).toContain("старая")
  })

  it("версия на сервере НИЖЕ — не понижает, файл не скачивается", async () => {
    distServer("0.0.1", sha(NEW_PROGRAM), NEW_PROGRAM, "bbbbbbbbbbbbbbbb")
    const r = await osina(["update"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("not downgrading")
    expect(await readFile(self, "utf8")).toContain("старая")
    expect(server.requests.map((q) => q.url)).toEqual(["/cli/version.json"])
  })

  it("osina version --json показывает отпечаток сборки и «есть новая сборка»", async () => {
    distServer(CLI_VERSION, sha(NEW_PROGRAM), NEW_PROGRAM, "bbbbbbbbbbbbbbbb")
    const r = await osina(["version", "--json"], io())
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: true, data: { version: CLI_VERSION, build: "aaaaaaaaaaaaaaaa", server: { latestBuild: "bbbbbbbbbbbbbbbb", updateAvailable: true } } })
  })
})

// Оценка дизайна 08.12, находка 4: обновление — только с сервера входа и только подписанной сборкой.
describe("osina update: откуда и чем", () => {
  it("--url для update не принимается — код 2, запросов нет", async () => {
    const evil = await startServer((_req, res) => json(res, 404, {}))
    try {
      distServer("99.0.0", sha(NEW_PROGRAM))
      const r = await osina(["update", "--url", evil.url, "--json"], io())
      expect(r.code).toBe(EXIT.usage)
      expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "update-url-forbidden" } })
      expect(evil.requests).toHaveLength(0)
      expect(server.requests).toHaveLength(0)
      expect(await readFile(self, "utf8")).toContain("старая")
    } finally {
      await evil.close()
    }
  })

  it("без входа и без OSINA_URL — отказ с подсказкой, запросов нет", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM))
    const r = await osina(["update", "--json"], io(self, "aaaaaaaaaaaaaaaa", {}))
    expect(r.code).toBe(EXIT.usage)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "update-server-unknown" } })
    expect(server.requests).toHaveLength(0)
  })

  it("ключ из OSINA_TOKEN без OSINA_URL — отказ, даже если в настройках есть сохранённый сервер", async () => {
    server.handle((req, res) => (req.url.startsWith("/api/cli/v1/whoami") ? json(res, 200, WHOAMI_BODY) : json(res, 404, {})))
    const login = await osina(["login", "--with-token", "--store", "file"], fakeIo({ env: { OSINA_CONFIG_DIR: dir, OSINA_URL: server.url }, stdin: TOKEN }))
    expect(login.code).toBe(EXIT.ok)
    distServer("99.0.0", sha(NEW_PROGRAM))
    const r = await osina(["update", "--json"], io(self, "aaaaaaaaaaaaaaaa", { OSINA_TOKEN: TOKEN }))
    expect(r.code).toBe(EXIT.usage)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "update-server-unknown" } })
  })

  it("после входа обновляется с сервера входа, а не с OSINA_URL", async () => {
    server.handle((req, res) => (req.url.startsWith("/api/cli/v1/whoami") ? json(res, 200, WHOAMI_BODY) : json(res, 404, {})))
    const login = await osina(["login", "--with-token", "--store", "file"], fakeIo({ env: { OSINA_CONFIG_DIR: dir, OSINA_URL: server.url }, stdin: TOKEN }))
    expect(login.code).toBe(EXIT.ok)
    distServer("99.0.0", sha(NEW_PROGRAM))
    const evil = await startServer((_req, res) => json(res, 404, {}))
    try {
      const r = await osina(["update"], io(self, "aaaaaaaaaaaaaaaa", { OSINA_URL: evil.url }))
      expect(r.code).toBe(EXIT.ok)
      expect(evil.requests).toHaveLength(0)
      expect(await readFile(self, "utf8")).toBe(NEW_PROGRAM)
    } finally {
      await evil.close()
    }
  })

  it("подпись не сошлась — код 1, файл не заменён", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM), NEW_PROGRAM, "aaaaaaaaaaaaaaaa", signed("99.0.0", sha("другой файл")))
    const r = await osina(["update", "--json"], io())
    expect(r.code).toBe(EXIT.unexpected)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "update-signature-invalid" } })
    expect(await readFile(self, "utf8")).toContain("старая")
    expect(await readdir(binDir)).toEqual(["osina"])
    expect(server.requests.map((q) => q.url)).toEqual(["/cli/version.json"])
  })

  it("откат: старая подписанная сборка выдана за версию 99 — подпись манифеста не сходится, код 1, ничего не скачано", async () => {
    const OLD = "#!/usr/bin/env node\n// osina 0.5.0 — старая подписанная сборка\n"
    // Сервер отдаёт файл и подпись настоящей старой сборки (0.5.0), но называет её 99.0.0.
    distServer("99.0.0", sha(OLD), OLD, "aaaaaaaaaaaaaaaa", signed("0.5.0", sha(OLD)))
    const r = await osina(["update", "--json"], io())
    expect(r.code).toBe(EXIT.unexpected)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "update-signature-invalid" } })
    expect(await readFile(self, "utf8")).toContain("старая")
    expect(server.requests.map((q) => q.url)).toEqual(["/cli/version.json"])
    // Та же старая сборка честно (0.5.0) — версия ниже, не понижает.
    distServer("0.5.0", sha(OLD), OLD)
    expect((await osina(["update"], io())).out).toContain("not downgrading")
  })

  it("откат на старую сборку ТОЙ ЖЕ версии (выпущена раньше своей) — не обновляет", async () => {
    const early = "2026-11-01T10:00:00.000Z"
    distServer(CLI_VERSION, sha(NEW_PROGRAM), NEW_PROGRAM, "cccccccccccccccc", signed(CLI_VERSION, sha(NEW_PROGRAM), "cccccccccccccccc", early), early)
    const r = await osina(["update"], io())
    expect(r.code).toBe(EXIT.ok)
    expect(r.out).toContain("Already the latest version")
    expect(await readFile(self, "utf8")).toContain("старая")
  })

  it("ключ вшит, сервер не прислал подпись — код 3 update-signature-missing, и с --allow-unsigned тоже", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM), NEW_PROGRAM, "aaaaaaaaaaaaaaaa", null)
    for (const argv of [["update", "--json"], ["update", "--allow-unsigned", "--json"]]) {
      const r = await osina(argv, io())
      expect(r.code, argv.join(" ")).toBe(EXIT.refused)
      expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "update-signature-missing" } })
    }
    expect(server.requests.every((q) => q.url === "/cli/version.json")).toBe(true)
    expect(await readFile(self, "utf8")).toContain("старая")
  })

  it("ключ не вшит (сборка без секрета): без подписи — отказ кодом 3; --allow-unsigned — обновляет с предупреждением", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM), NEW_PROGRAM, "aaaaaaaaaaaaaaaa", null)
    const noKey = () => io(self, "aaaaaaaaaaaaaaaa", { OSINA_URL: server.url }, null)
    const r = await osina(["update", "--json"], noKey())
    expect(r.code).toBe(EXIT.refused)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "update-unsigned" } })
    const ok = await osina(["update", "--allow-unsigned"], noKey())
    expect(ok.code).toBe(EXIT.ok)
    expect(ok.err).toContain("unsigned")
    expect(await readFile(self, "utf8")).toBe(NEW_PROGRAM)
  })

  it("OSINA_SERVER вместо OSINA_URL с ключом из переменной — код 2, ключ никуда не ушёл", async () => {
    const r = await osina(["whoami", "--json"], fakeIo({ env: { OSINA_TOKEN: TOKEN, OSINA_SERVER: server.url, OSINA_CONFIG_DIR: dir } }))
    expect(r.code).toBe(EXIT.usage)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "server-required" } })
    expect(server.requests).toHaveLength(0)
  })

  it("в программу не вшит ключ проверки (сборка без секрета) — подписанное обновление тоже только с --allow-unsigned", async () => {
    distServer("99.0.0", sha(NEW_PROGRAM))
    const r = await osina(["update", "--json"], io(self, "aaaaaaaaaaaaaaaa", { OSINA_URL: server.url }, null))
    expect(r.code).toBe(EXIT.refused)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "update-unsigned" } })
  })
})

describe("страж сети тестов", () => {
  it("запрос не на 127.0.0.1 отказан до соединения: тест не может сходить на app.osina.ai", async () => {
    const r = requestReal({ url: "https://app.osina.ai/cli/version.json", method: "GET", headers: {}, timeoutMs: 1000 })
    await expect(r).rejects.toThrow(/вне 127\.0\.0\.1/)
    // Программа целиком (как выпущенная сборка): ключ из OSINA_TOKEN без OSINA_URL идёт на app.osina.ai — страж отказывает, сети нет.
    const res = await osina(["whoami", "--json"], fakeIo({ env: { OSINA_TOKEN: TOKEN, OSINA_CONFIG_DIR: "/nonexistent-config" }, defaultServer: "https://app.osina.ai" }))
    expect(res.code).not.toBe(EXIT.ok)
    expect(res.out + res.err).toMatch(/вне 127\.0\.0\.1/)
  })
})
