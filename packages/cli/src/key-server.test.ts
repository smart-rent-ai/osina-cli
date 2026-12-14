/**
 * КУДА УХОДИТ КЛЮЧ И ОТКУДА ОБНОВЛЯЕТСЯ ПРОГРАММА (оценка дизайна 08.12,
 * находка 4): чужой текст (подставленная агенту команда) не должен уводить
 * ключ из `OSINA_TOKEN` на свой сервер и подменять программу файлом с него.
 * Без сети: поддельные серверы на 127.0.0.1, запрос на умолчание
 * перехватывается до сети.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { TransportRequest } from "./io.js"
import { EXIT } from "./errors.js"
import { fakeIo, json, osina, startServer, tempConfigDir, TOKEN, WHOAMI_BODY, type FakeIoOptions, type FakeServer } from "./test-helpers.js"

let dir: string
let home: FakeServer
let evil: FakeServer

beforeEach(async () => {
  dir = await tempConfigDir()
  home = await startServer((req, res) => (req.url.startsWith("/api/cli/v1/whoami") ? json(res, 200, WHOAMI_BODY) : json(res, 404, {})))
  evil = await startServer((_req, res) => json(res, 200, WHOAMI_BODY))
})
afterEach(async () => {
  await home.close()
  await evil.close()
})

const io = (opts: FakeIoOptions = {}) => fakeIo({ ...opts, env: { OSINA_CONFIG_DIR: dir, ...(opts.env ?? {}) } })

describe("ключ из OSINA_TOKEN — только на адрес из OSINA_URL", () => {
  it("флаг --url вместе с ключом из переменной — отказ кодом 2, на чужой адрес ничего не ушло", async () => {
    const r = await osina(["whoami", "--url", evil.url, "--json"], io({ env: { OSINA_TOKEN: TOKEN, OSINA_URL: home.url } }))
    expect(r.code).toBe(EXIT.usage)
    expect(JSON.parse(r.out.trim())).toMatchObject({ ok: false, error: { code: "url-with-env-token" } })
    expect(evil.requests).toHaveLength(0)
    expect(home.requests).toHaveLength(0)
  })

  it("--url и для auth status, и для api — тот же отказ", async () => {
    for (const argv of [
      ["auth", "status", "--url", evil.url],
      ["api", "GET", "/api/projects", "--url", evil.url],
    ]) {
      const r = await osina(argv, io({ env: { OSINA_TOKEN: TOKEN, OSINA_URL: home.url } }))
      expect(r.code, argv.join(" ")).toBe(EXIT.usage)
    }
    expect(evil.requests).toHaveLength(0)
  })

  it("с OSINA_URL — туда; без него у выпущенной сборки — на её адрес по умолчанию, а не на сохранённый в настройках адрес", async () => {
    expect((await osina(["whoami"], io({ env: { OSINA_TOKEN: TOKEN, OSINA_URL: home.url } }))).code).toBe(EXIT.ok)
    expect(home.requests.map((q) => q.headers.authorization)).toEqual([`Bearer ${TOKEN}`])
    // Сохранённый адрес входа (вход файлом на «злом» сервере) ключ из переменной не уводит.
    const login = await osina(["login", "--with-token", "--store", "file"], io({ env: { OSINA_URL: evil.url }, stdin: "osk_OtherTokenAbcdefghijklmnop0123456789" }))
    expect(login.code).toBe(EXIT.ok)
    const before = evil.requests.length
    const seen: string[] = []
    const offline = io({ env: { OSINA_TOKEN: TOKEN }, defaultServer: "https://app.osina.ai" })
    const r = await osina(["whoami"], {
      ...offline,
      request: async (req: TransportRequest) => {
        seen.push(req.url)
        throw new Error("сеть в тесте закрыта")
      },
    })
    expect(r.code).not.toBe(EXIT.ok)
    expect(seen.every((u) => u.startsWith("https://app.osina.ai/"))).toBe(true)
    expect(seen.length).toBeGreaterThan(0)
    expect(evil.requests.length).toBe(before)
  })

  it("сохранённый ключ (без переменной) по-прежнему принимает --url своего сервера", async () => {
    const login = await osina(["login", "--with-token", "--store", "file"], io({ env: { OSINA_URL: home.url }, stdin: TOKEN }))
    expect(login.code).toBe(EXIT.ok)
    expect((await osina(["whoami", "--url", home.url], io())).code).toBe(EXIT.ok)
  })
})

describe("адрес по умолчанию — только у выпущенной сборки (оценка 4, п. 0)", () => {
  const trap = (seen: string[]) => async (req: TransportRequest) => {
    seen.push(req.url)
    throw new Error("сеть в тесте закрыта")
  }

  it("из исходников: без --url, OSINA_URL и входа — отказ кодом 2, ни одного запроса", async () => {
    // Без ключа команды с ключом раньше скажут «нет входа» (код 4); без ключа — `health`.
    for (const [env, cmds] of [
      [{ OSINA_TOKEN: TOKEN }, [["whoami", "--json"], ["health", "--json"], ["task", "list", "--json"]]],
      [{}, [["health", "--json"]]],
    ] as const) {
      for (const argv of cmds) {
        const seen: string[] = []
        const r = await osina([...argv], { ...io({ env }), request: trap(seen) })
        expect(r.code, argv.join(" ")).toBe(EXIT.usage)
        const body = JSON.parse(r.out.trim())
        expect(body).toMatchObject({ ok: false, error: { code: "server-required" } })
        expect(body.error.message.toLowerCase()).toContain("no server configured: set osina_url")
        expect(body.error.message).toContain("development build has no default server")
        expect(seen).toEqual([])
      }
    }
  })

  it("выпущенная сборка: без OSINA_URL — на вшитый адрес", async () => {
    const seen: string[] = []
    const r = await osina(["health"], { ...io({ defaultServer: "https://app.osina.ai" }), request: trap(seen) })
    expect(r.code).not.toBe(EXIT.usage)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((u) => u.startsWith("https://app.osina.ai/"))).toBe(true)
  })

  it("version --offline работает без адреса и называет умолчание: из исходников — нет", async () => {
    const dev = await osina(["version", "--offline", "--json"], io())
    expect(dev.code).toBe(EXIT.ok)
    expect(JSON.parse(dev.out.trim()).data.defaultServer).toBeNull()
    const rel = await osina(["version", "--offline", "--json"], io({ defaultServer: "https://app.osina.ai" }))
    expect(JSON.parse(rel.out.trim()).data.defaultServer).toBe("https://app.osina.ai")
  })
})
