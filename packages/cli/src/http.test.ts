/** HTTP-клиент и разбор отказов — на поддельном сервере node:http, без сети. */
import { afterEach, describe, expect, it } from "vitest"
import { CLI_ERROR_CODES, CLI_SURFACE, cliDecide, cliLevelCovers } from "@self/shared"
import { refusalFromResponse, VERSION_HEADER } from "./contract.js"
import { CliError, EXIT } from "./errors.js"
import { HttpClient } from "./http.js"
import { fakeIo, json, startServer, TOKEN, type FakeServer } from "./test-helpers.js"
import { checkLevel } from "./rules.js"
import { CLI_VERSION } from "./version.js"

let server: FakeServer | null = null
afterEach(async () => {
  await server?.close()
  server = null
})

const client = (url: string, timeoutMs = 5000): HttpClient => new HttpClient(fakeIo(), { server: url, timeoutMs })

const caught = async (p: Promise<unknown>): Promise<CliError> => {
  try {
    await p
  } catch (e) {
    if (e instanceof CliError) return e
    throw e
  }
  throw new Error("ожидался отказ")
}

describe("HTTP-клиент", () => {
  it("ключ — в Authorization: Bearer, версия — в заголовке, ключ не в адресе", async () => {
    server = await startServer((_req, res) => json(res, 200, { ok: 1 }))
    await client(server.url).send({ method: "GET", path: "/api/cli/v1/project.list", token: TOKEN })
    const r = server.requests[0]
    expect(r?.headers.authorization).toBe(`Bearer ${TOKEN}`)
    expect(r?.headers[VERSION_HEADER]).toBe(CLI_VERSION)
    expect(r?.url).not.toContain(TOKEN)
  })

  it("запись с заголовком X-Osina-Contract-Drift — код 10 без повтора, расхождения в details", async () => {
    server = await startServer((_req, res) => {
      res.writeHead(201, { "content-type": "application/json", "x-osina-contract-drift": encodeURIComponent("message.seq: expected number") })
      res.end(JSON.stringify({ id: "m1" }))
    })
    const e = await caught(client(server.url).send({ method: "POST", path: "/api/cli/v1/task.say", body: {}, token: TOKEN }))
    expect(e.exit).toBe(EXIT.unconfirmed)
    expect(e.code).toBe("write-unconfirmed")
    expect(e.details).toMatchObject({ drift: "message.seq: expected number" })
    expect(server.requests).toHaveLength(1)
  })

  it("чтение: 502 cli-contract-drift не повторяется (повтор вернёт то же) — код 1", async () => {
    server = await startServer((_req, res) =>
      json(res, 502, { error: "cli-contract-drift", code: "cli-contract-drift", action: "task.list", problems: ["x"], message: "м", next: "н" }),
    )
    const e = await caught(client(server.url).send({ method: "GET", path: "/api/cli/v1/task.list", token: TOKEN }))
    expect(server.requests).toHaveLength(1)
    expect(e.exit).toBe(EXIT.unexpected)
    expect(e.details).toMatchObject({ action: "task.list", problems: ["x"] })
  })

  it("409 revert-blocked — спорные файлы и задачи в details, причина сервера в server.detail (живой проход 16.12)", async () => {
    const blockers = [{ taskId: null, title: "B", sha: "abc", files: ["items.js"] }]
    server = await startServer((_req, res) =>
      json(res, 409, { code: "revert_blocked", paths: ["items.js"], blockers, detail: "The revert conflicts in items.js" }),
    )
    const e = await caught(client(server.url).send({ method: "POST", path: "/api/tasks/t1/revert", token: TOKEN, body: {} }))
    expect(e.exit).toBe(EXIT.refused)
    expect(e.next).toContain("--dry-run")
    expect(e.details).toMatchObject({ paths: ["items.js"], blockers })
    expect(JSON.stringify(e.server)).toContain("The revert conflicts in items.js")
  })

  it("426 cli-outdated — код 7 и подсказка osina update", async () => {
    server = await startServer((_req, res) =>
      json(res, 426, { error: "cli-outdated", code: "cli-outdated", message: "устарела", next: "Обновите программу: osina update", minimum: "9.0.0" }),
    )
    const e = await caught(client(server.url).send({ method: "GET", path: "/api/cli/v1/whoami", token: TOKEN }))
    expect(e.exit).toBe(EXIT.outdated)
    expect(e.next).toContain("osina update")
    expect(e.details).toMatchObject({ minimum: "9.0.0" })
  })

  it("429 rate-limited у чтения с коротким сроком — пауза и ОДИН повтор", async () => {
    let n = 0
    server = await startServer((_req, res) =>
      n++ === 0
        ? (res.setHeader("retry-after", "2"), json(res, 429, { error: "rate-limited", code: "rate-limited", message: "м", next: "н", retryAfter: 2 }))
        : json(res, 200, [1]),
    )
    const res = await client(server.url).send({ method: "GET", path: "/api/cli/v1/task.list", token: TOKEN })
    expect(res.body).toEqual([1])
    expect(server.requests).toHaveLength(2)
  })

  it("429 у чтения второй раз подряд — код 5, «повторите через N с», без третьего запроса", async () => {
    server = await startServer((_req, res) => json(res, 429, { error: "rate-limited", code: "rate-limited", message: "м", next: "н", retryAfter: 1 }))
    const e = await caught(client(server.url).send({ method: "GET", path: "/api/cli/v1/task.list", token: TOKEN }))
    expect(server.requests).toHaveLength(2)
    expect(e.exit).toBe(EXIT.unavailable)
    expect(e.code).toBe("rate-limited")
    expect(e.next).toContain("Retry in 1 s")
    expect(e.details).toMatchObject({ retryAfter: 1 })
  })

  it("429 у чтения с долгим сроком — без повтора; срок берётся и из заголовка Retry-After", async () => {
    server = await startServer((_req, res) => {
      res.setHeader("retry-after", "60")
      json(res, 429, { error: "rate-limited", code: "rate-limited", message: "м" })
    })
    const e = await caught(client(server.url).send({ method: "GET", path: "/api/cli/v1/task.list", token: TOKEN }))
    expect(server.requests).toHaveLength(1)
    expect(e.exit).toBe(EXIT.unavailable)
    expect(e.next).toContain("Retry in 60 s")
  })

  it("429 у записи — никогда не повторяется, код 5", async () => {
    server = await startServer((_req, res) => json(res, 429, { error: "rate-limited", code: "rate-limited", message: "м", retryAfter: 1 }))
    const e = await caught(client(server.url).send({ method: "POST", path: "/api/cli/v1/task.say", body: {}, token: TOKEN }))
    expect(server.requests).toHaveLength(1)
    expect(e.exit).toBe(EXIT.unavailable)
    expect(e.next).toContain("Retry in 1 s")
  })

  it("429 too-many-waits (без срока) — не повторяется, код 5", async () => {
    server = await startServer((_req, res) => json(res, 429, { error: "too-many-waits", code: "too-many-waits", message: "м", next: "н", limit: 5 }))
    const e = await caught(client(server.url).send({ method: "GET", path: "/api/cli/v1/task.attention", token: TOKEN }))
    expect(server.requests).toHaveLength(1)
    expect(e.exit).toBe(EXIT.unavailable)
  })

  it("чтение повторяется при 503 до 3 раз и после — код 5", async () => {
    server = await startServer((_req, res) => json(res, 503, { error: "service-unavailable" }))
    const e = await caught(client(server.url).send({ method: "GET", path: "/api/cli/v1/task.list", token: TOKEN }))
    expect(server.requests).toHaveLength(4)
    expect(e.exit).toBe(EXIT.unavailable)
  })

  it("чтение: 503, затем успех — успех", async () => {
    let n = 0
    server = await startServer((_req, res) => (n++ === 0 ? json(res, 503, {}) : json(res, 200, [1])))
    const res = await client(server.url).send({ method: "GET", path: "/x", token: TOKEN })
    expect(res.body).toEqual([1])
    expect(server.requests).toHaveLength(2)
  })

  it("запись при 503 не повторяется", async () => {
    server = await startServer((_req, res) => json(res, 503, {}))
    const e = await caught(client(server.url).send({ method: "POST", path: "/api/cli/v1/task.create", body: {}, token: TOKEN }))
    expect(server.requests).toHaveLength(1)
    expect(e.exit).toBe(EXIT.unavailable)
  })

  it("запись без ответа за срок — код 10 «сделано, но ответ не прочитан»", async () => {
    server = await startServer(() => {})
    const e = await caught(client(server.url, 200).send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
    expect(e.exit).toBe(EXIT.unconfirmed)
    expect(e.code).toBe("write-unconfirmed")
    // Ещё короткий вопрос whoami: понимает ли сервер метки повтора (С5).
    expect(server.requests.filter((r) => r.method === "POST")).toHaveLength(1)
  })

  it("чтение без ответа за срок — код 5 network-timeout (код 6 — только ожидание задачи)", async () => {
    server = await startServer(() => {})
    const e = await caught(client(server.url, 200).send({ method: "GET", path: "/x", token: TOKEN }))
    expect(e.exit).toBe(EXIT.unavailable)
    expect(e.code).toBe("network-timeout")
  })

  it("нет соединения — код 5 и у записи (запрос не ушёл)", async () => {
    server = await startServer(() => {})
    const url = server.url
    await server.close()
    server = null
    const e = await caught(client(url).send({ method: "POST", path: "/x", body: {}, token: TOKEN }))
    expect(e.exit).toBe(EXIT.unavailable)
  })

  it("тело уходит JSON-ом", async () => {
    server = await startServer((_req, res) => json(res, 200, {}))
    await client(server.url).send({ method: "POST", path: "/x", body: { title: "t" }, token: TOKEN })
    expect(server.requests[0]?.headers["content-type"]).toBe("application/json")
    expect(JSON.parse(server.requests[0]?.body ?? "")).toEqual({ title: "t" })
  })
})

/** Текст программы по коду — из общей таблицы (как печатает программа). */
const tableText = (code: string): { message: string; next: string } => {
  const i = CLI_ERROR_CODES[code]
  if (i === undefined) throw new Error(`нет кода ${code}`)
  return { message: i.meaning.charAt(0).toUpperCase() + i.meaning.slice(1), next: i.next }
}

describe("разбор отказа сервера в {code, message, next}", () => {
  it("текст сервера, равный тексту таблицы (сервер взял его из той же таблицы), не дублируется", () => {
    const t = tableText("gate-pending")
    const e = refusalFromResponse(403, { code: "gate-pending", message: t.message, next: t.next })
    expect(e.message).toBe(t.message)
    expect(e.server).toBeUndefined()
    expect(e.untrusted).toEqual([])
  })

  it("вложенный вид { error: { code, message, next, details } }", () => {
    const e = refusalFromResponse(403, {
      error: { code: "scope-insufficient", message: "нужен полный", next: "попросите человека", details: { requiredLevel: "settings+decisions", keyLevel: "work" } },
    })
    expect(e.code).toBe("scope-insufficient")
    expect(e.exit).toBe(EXIT.level)
    // Слова программы — свои, с фактическими уровнями (Д21), а не отсылки
    // «error.details.*» строки таблицы; слова сервера — отдельно (оценка 4, п. 2).
    expect(e.message).toBe("The action needs a settings+decisions key; this key's level is work")
    expect(e.next).toBe("Ask the person to do it in the browser or to issue a settings+decisions key")
    expect(e.server).toEqual({ message: "нужен полный", next: "попросите человека" })
    expect(e.untrusted).toEqual(expect.arrayContaining(["server.message", "server.next"]))
    expect(e.details).toMatchObject({ requiredLevel: "settings+decisions", keyLevel: "work", status: 403 })
  })

  it("отказ двери С1а { error: \"unauthenticated\", code: \"key-revoked\", … } — код из code, а не из error", () => {
    const e = refusalFromResponse(401, {
      error: "unauthenticated",
      reason: "session-required",
      code: "key-revoked",
      message: "Ключ доступа отозван",
      next: "Выпустите новый ключ",
    })
    expect(e.code).toBe("key-revoked")
    expect(e.exit).toBe(EXIT.auth)
    expect(e.message).toBe(tableText("key-revoked").message)
    expect(e.server).toEqual({ message: "Ключ доступа отозван", next: "Выпустите новый ключ" })
    expect(e.details).toMatchObject({ reason: "session-required", status: 401 })
  })

  it("scope-insufficient: have/needed — в details и как current/required (справочник §1.10)", () => {
    const e = refusalFromResponse(403, { error: "scope-insufficient", code: "scope-insufficient", message: "м", next: "н", have: "work", needed: "settings+decisions" })
    expect(e.code).toBe("scope-insufficient")
    expect(e.exit).toBe(EXIT.level)
    expect(e.details).toMatchObject({ keyLevel: "work", requiredLevel: "settings+decisions" })
    expect(e.details).not.toHaveProperty("have")
  })

  it.each([
    ["key-invalid", 401, EXIT.auth],
    ["key-expired", 401, EXIT.auth],
    ["key-not-allowed", 401, EXIT.denied],
    ["user-blocked", 401, EXIT.denied],
    ["user-gone", 401, EXIT.denied],
    ["key-required", 401, EXIT.auth],
    ["key-lookup-unavailable", 503, EXIT.unavailable],
    ["unknown-action", 404, EXIT.refused],
    ["no-route", 404, EXIT.usage],
    ["bad-param", 400, EXIT.usage],
    ["method-mismatch", 403, EXIT.usage],
    ["not-in-table", 403, EXIT.human],
    ["never-via-key", 403, EXIT.human],
    ["web-only", 403, EXIT.human],
    ["gate-pending", 403, EXIT.level],
    ["cli-off", 404, EXIT.denied],
    ["untracked-file", 403, EXIT.refused],
    ["cli-contract-drift", 502, EXIT.unexpected],
    ["cli-outdated", 426, EXIT.outdated],
    ["too-many-waits", 429, EXIT.unavailable],
    ["contract-changed", 409, EXIT.changed],
    ["rate-limited", 429, EXIT.unavailable],
  ] as const)("код сервера %s (%i) → код завершения %i", (code, status, exit) => {
    const e = refusalFromResponse(status, { error: code, code, message: "м", next: "н" })
    expect(e.code).toBe(code)
    expect(e.exit).toBe(exit)
  })

  it("текст вместо кода — код server-refused (статус в details), слова программы по статусу, текст сервера — в server", () => {
    const e = refusalFromResponse(400, { error: "comment is required" })
    expect(e.code).toBe("server-refused")
    expect(e.message).toBe("The server refused (400)")
    expect(e.server).toEqual({ message: "comment is required" })
    expect(e.exit).toBe(EXIT.usage)
  })

  it.each([
    [401, EXIT.auth],
    [403, EXIT.refused],
    [404, EXIT.notFound],
    [409, EXIT.refused],
    [422, EXIT.refused],
    [426, EXIT.outdated],
    [503, EXIT.unavailable],
    [500, EXIT.unexpected],
  ])("статус %i без тела → код завершения %i", (status, exit) => {
    expect(refusalFromResponse(status, undefined).exit).toBe(exit)
  })

  it("secret-in-text (422) → код 3 с подсказкой про --not-a-secret", () => {
    const e = refusalFromResponse(422, { error: "secret-in-text" })
    expect(e.exit).toBe(EXIT.refused)
    expect(e.next).toContain("--not-a-secret")
  })
})

/**
 * ОТКАЗ ПО УРОВНЮ КЛЮЧА — БЕЗ ЗАГЛУШЕК (живой проход r12, Д21: `task delete`
 * ключом «работа» печатал «error.details.missing» и «error.details.requiredLevel»).
 * Каждое действие таблицы выше уровня «работа»: отказ сервера (та же
 * функция, что у прослойки ключа, `cliDecide`, и то же тело ответа) и ранний
 * отказ программы называют действие, нужный уровень и уровень ключа.
 */
describe("ключ «работа» и действия выше: в словах отказа нет error.details", () => {
  const above = CLI_SURFACE.flatMap((r) => (r.kind === "key" && !cliLevelCovers("work", r.grant.level) ? [r] : []))

  it("есть что проверять: действия «настройки», «решения» и оба", () => {
    expect(new Set(above.map((r) => r.grant.level))).toEqual(new Set(["settings", "decisions", "settings+decisions"]))
  })

  it("отказ сервера по стабильному имени — фактические уровни и имя действия", () => {
    const bad: string[] = []
    for (const row of above) {
      const d = cliDecide({ scope: "work", method: row.method, route: { method: row.method, path: row.path }, stableName: row.name, body: { kind: "none" } })
      if (d.kind !== "refuse") {
        bad.push(`${row.name}: сервер пропустил ключ «работа»`)
        continue
      }
      // Тело ответа — как у прослойки ключа (`cli-key.ts`).
      const body = { error: d.code, code: d.code, message: d.message, next: d.next, have: "work", ...(d.needed === undefined ? {} : { needed: d.needed }), ...(d.missing === undefined ? {} : { missing: d.missing }) }
      const e = refusalFromResponse(d.status, body, null, row.name)
      const text = `${e.message}\n${e.next}`
      if (text.includes("error.details")) bad.push(`${row.name}: ${text}`)
      if (!e.message.includes(row.name)) bad.push(`${row.name}: нет имени действия: ${e.message}`)
      if (!e.message.includes(`needs a ${row.grant.level} key`) || !e.message.includes("this key's level is work")) bad.push(`${row.name}: нет уровней: ${e.message}`)
    }
    expect(bad).toEqual([])
  })

  it("ранний отказ программы (уровень ключа известен) — то же без заглушек", () => {
    const bad: string[] = []
    for (const row of above) {
      try {
        checkLevel(row.name, row, {}, "work")
        bad.push(`${row.name}: пропущен`)
      } catch (e) {
        if (!(e instanceof CliError)) throw e
        const text = `${e.message}\n${e.next}`
        if (text.includes("error.details") || !e.message.includes(row.name) || !e.message.includes("this key's level is work")) bad.push(`${row.name}: ${text}`)
      }
    }
    expect(bad).toEqual([])
  })
})
