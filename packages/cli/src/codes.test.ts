/**
 * Коды отказов и завершения (ревью дизайна 08.12, находки 6 и 7): один стиль
 * (латиница через дефис), одна таблица в `@self/shared`, у каждого кода из
 * программы — строка в таблице, и код завершения в программе тот же, что в таблице.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { CLI_ERROR_CODES, CLI_EXIT, CLI_EXIT_MEANING, cliErrorCodeKnown, cliNormalizeErrorCode, githubFineGrainedPermissionsText } from "@self/shared"
import { fakeIo, IN_MONOREPO, osina, parseJsonLine, tempConfigDir } from "./test-helpers.js"
import { describe, expect, it } from "vitest"
import { refusalFromResponse } from "./contract.js"
import { EXIT } from "./errors.js"
import { LOGIN_EXPIRED } from "./login-code.js"

const dir = new URL(".", import.meta.url)
const sources = readdirSync(dir)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "test-helpers.ts" && f !== "test-network-guard.ts" && f !== "views.ts")
  .map((f) => ({ f, text: readFileSync(new URL(f, dir), "utf8") }))

/** Коды, которые программа выдаёт сама: `code: "…"` и третий аргумент `usageError(…, "…")`. */
const emitted = (): readonly { readonly f: string; readonly code: string; readonly exit: string | null }[] =>
  sources.flatMap(({ f, text }) => [
    ...[...text.matchAll(/code:\s*"([a-z][a-z0-9_-]*)",?\s*(?:\n\s*)?(?:exit:\s*EXIT\.(\w+))?/g)].map((m) => ({ f, code: m[1] ?? "", exit: m[2] ?? null })),
    ...[...text.matchAll(/usageError\(.*,\s*(?:[A-Za-z.]+|"[^"\n]*"|`[^`\n]*`)\s*,\s*"([a-z][a-z0-9_-]*)"\)/g)].map((m) => ({ f, code: m[1] ?? "", exit: "usage" })),
  ])

describe("коды отказов — одна таблица", () => {
  it("каждый код из программы — в таблице CLI_ERROR_CODES, через дефис", () => {
    const found = emitted()
    expect(found.length).toBeGreaterThan(50)
    for (const { f, code } of found) {
      expect(code, `${f}: ${code}`).not.toContain("_")
      expect(cliErrorCodeKnown(code), `${f}: ${code} нет в CLI_ERROR_CODES`).toBe(true)
    }
  })

  it("код завершения у кода в программе — тот же, что в таблице", () => {
    const names = Object.entries(CLI_EXIT) as [string, number][]
    for (const { f, code, exit } of emitted()) {
      if (exit === null) continue
      const info = CLI_ERROR_CODES[code]
      if (info === undefined) continue
      const name = names.find(([, n]) => n === info.exit)?.[0]
      expect(exit, `${f}: ${code}`).toBe(name)
    }
  })

  it("в таблице только один стиль и нет дублей по смыслу с разными именами", () => {
    for (const code of Object.keys(CLI_ERROR_CODES)) expect(code).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/)
    for (const old of ["level_too_low", "level-too-low", "expect_required", "cli_disabled", "cli-disabled", "not_logged_in", "not-logged-in"]) {
      expect(CLI_ERROR_CODES[old], old).toBeUndefined()
    }
  })

  it("код обработчика с подчёркиванием приходит агенту через дефис", () => {
    expect(cliNormalizeErrorCode("triage_stale")).toBe("triage-stale")
    expect(refusalFromResponse(409, { code: "triage_stale" }).code).toBe("triage-stale")
    expect(refusalFromResponse(400, { error: "bad_mode" }).code).toBe("bad-mode")
    expect(refusalFromResponse(418, "teapot").code).toBe("server-refused")
    expect(refusalFromResponse(418, "teapot").details).toMatchObject({ status: 418 })
  })
})

/**
 * Коды, которые отдают ручки сервера: `c.json({ … code | error: "<код>" … }, 4xx | 5xx)`
 * во всех файлах `packages/server/src` (кроме тестов). Ключ зовёт ручки веба по
 * таблице действий, так что любой такой код может прийти программе.
 */
const serverCodes = (): readonly { readonly code: string; readonly file: string }[] => {
  const root = new URL("../../server/src/", import.meta.url).pathname
  const files: string[] = []
  const walk = (d: string): void => {
    for (const f of readdirSync(d)) {
      const path = join(d, f)
      if (statSync(path).isDirectory()) walk(path)
      else if (path.endsWith(".ts") && !path.endsWith(".test.ts") && !f.startsWith("test-")) files.push(path)
    }
  }
  walk(root)
  const out: { code: string; file: string }[] = []
  for (const file of files) {
    const text = readFileSync(file, "utf8")
    for (let i = text.indexOf("c.json("); i >= 0; i = text.indexOf("c.json(", i + 1)) {
      let depth = 0
      let j = i + 6
      for (; j < text.length; j++) {
        if (text[j] === "(") depth++
        else if (text[j] === ")" && --depth === 0) break
      }
      const call = text.slice(i, j + 1)
      if (!/,\s*[45]\d\d\s*,?\s*\)$/.test(call)) continue
      for (const m of call.matchAll(/(?:code|error):\s*"([a-z][a-z0-9_.-]*)"(?!\s+in\b)/g)) out.push({ code: cliNormalizeErrorCode(m[1] ?? ""), file: file.slice(root.length) })
    }
  }
  return out
}

/**
 * Отказы ручек сервера литералом БЕЗ машинного кода: `c.json({ error: "текст" }, 4xx)`
 * (оценка 3, п. 7). Ключ такой отказ всё равно получает с кодом (граница
 * `cliEnglishRefusal` ставит код по статусу, исходный текст — в `detail`), но
 * смысл точнее у своего кода — их число только убывает.
 */
const serverCodelessRefusals = (): readonly string[] => {
  const root = new URL("../../server/src/", import.meta.url).pathname
  const files: string[] = []
  const walk = (d: string): void => {
    for (const f of readdirSync(d)) {
      const path = join(d, f)
      if (statSync(path).isDirectory()) walk(path)
      else if (path.endsWith(".ts") && !path.endsWith(".test.ts") && !f.startsWith("test-")) files.push(path)
    }
  }
  walk(root)
  const out: string[] = []
  for (const file of files) {
    const text = readFileSync(file, "utf8")
    for (let i = text.indexOf("c.json("); i >= 0; i = text.indexOf("c.json(", i + 1)) {
      let depth = 0
      let j = i + 6
      for (; j < text.length; j++) {
        if (text[j] === "(") depth++
        else if (text[j] === ")" && --depth === 0) break
      }
      const call = text.slice(i, j + 1)
      if (!/,\s*4\d\d\s*,?\s*\)$/.test(call) || !/^c\.json\(\s*\{/.test(call)) continue
      if (/\bcode\s*[:,}]/.test(call) || /error:\s*"[a-z][a-z0-9_.-]*"(?!\s+in\b)/.test(call)) continue
      out.push(`${file.slice(root.length)}:${text.slice(0, i).split("\n").length}`)
    }
  }
  return out
}

describe("отказы сервера без кода (оценка 3, п. 7)", () => {
  it.skipIf(!IN_MONOREPO)("паспорт и доступы проекта (onboarding/routes.ts) — все отказы с кодом; всего отказов без кода не больше прежнего", () => {
    const all = serverCodelessRefusals()
    expect(all.filter((x) => x.startsWith("onboarding/routes.ts"))).toEqual([])
    // Храповик: было 344 до правки, осталось 256 (в основном app.ts — ручки, общие с браузером).
    expect(all.length).toBeLessThanOrEqual(256)
  })
})

describe("коды сервера — в той же таблице, у каждого — что делать", () => {
  it.skipIf(!IN_MONOREPO)("у каждого кода, который может вернуть ручка сервера, есть запись", () => {
    const found = serverCodes()
    expect(found.length).toBeGreaterThan(250)
    const missing = [...new Set(found.filter((x) => !cliErrorCodeKnown(x.code)).map((x) => `${x.file}: ${x.code}`))]
    expect(missing).toEqual([])
  })

  it("у каждого кода таблицы — код завершения, смысл и своя подсказка «что делать»", () => {
    for (const [code, info] of Object.entries(CLI_ERROR_CODES)) {
      expect(info.meaning.length, code).toBeGreaterThan(5)
      expect(info.next.length, code).toBeGreaterThan(5)
    }
    for (const code of ["triage-acted", "step-not-retryable", "run-not-running", "alias-body-mismatch", "publish-not-retryable"]) expect(CLI_ERROR_CODES[code], code).toBeDefined()
  })
})

describe("коды завершения — каждому одна реакция", () => {
  it("программа берёт коды из общей таблицы; 4, 11, 12 — разные случаи", () => {
    expect(EXIT).toBe(CLI_EXIT)
    expect(EXIT.auth).toBe(4)
    expect(EXIT.level).toBe(11)
    expect(EXIT.human).toBe(12)
    expect(EXIT.denied).toBe(13)
    expect(EXIT.closed).toBe(14)
    expect(refusalFromResponse(401, { code: "key-revoked" }).exit).toBe(4)
    expect(refusalFromResponse(403, { code: "scope-insufficient", needed: "settings+decisions", have: "work" }).exit).toBe(11)
    expect(refusalFromResponse(403, { code: "gate-pending" }).exit).toBe(11)
    expect(refusalFromResponse(404, { code: "cli-off" }).exit).toBe(13)
    expect(refusalFromResponse(403, { code: "mystery" }).exit).toBe(3)
    expect(refusalFromResponse(403, { code: "web-only" }).exit).toBe(12)
  })

  it("у каждого кода завершения — смысл и реакция агента, без повторов", () => {
    const codes = Object.values(CLI_EXIT)
    for (const c of codes) expect(CLI_EXIT_MEANING[c].agent.length, String(c)).toBeGreaterThan(5)
    const reactions = codes.map((c) => CLI_EXIT_MEANING[c].agent)
    expect(new Set(reactions).size).toBe(reactions.length)
  })

  it("уровень ключа в отказе — keyLevel/requiredLevel (read | work | full), без have/needed", () => {
    const e = refusalFromResponse(403, { code: "scope-insufficient", needed: "settings+decisions", have: "work" })
    expect(e.details).toMatchObject({ requiredLevel: "settings+decisions", keyLevel: "work" })
    expect(e.details).not.toHaveProperty("needed")
    expect(e.details).not.toHaveProperty("have")
  })
})

describe("тексты без доступа к GitHub и входа (живой проход 15.12)", () => {
  it("отказы «нет доступа к GitHub» называют права ключа и как его передать — из одного перечня shared", () => {
    for (const code of ["acceptance-no-github", "tests-pr-no-github", "github-app-unconfigured", "token-rejected", "github-login-unconfigured", "bad-token", "invalid-token-format"]) {
      const next = CLI_ERROR_CODES[code]?.next ?? ""
      expect(next, code).toContain(githubFineGrainedPermissionsText(true))
      expect(next, code).toContain("never paste it into the chat")
    }
    // Отказы проекта — «этот репозиторий» и команда проекта.
    for (const code of ["acceptance-no-github", "tests-pr-no-github", "github-app-unconfigured"]) {
      const next = CLI_ERROR_CODES[code]?.next ?? ""
      expect(next, code).toContain("limited to this repository")
      expect(next, code).toContain("osina project github set --token --from-file <file>")
    }
    // Коды ключа приходят и от личного ключа, и от входа через GitHub: без проекта и «этого репозитория».
    for (const code of ["token-rejected", "github-login-unconfigured", "bad-token", "invalid-token-format"]) {
      const next = CLI_ERROR_CODES[code]?.next ?? ""
      expect(next, code).not.toContain("this repository")
      expect(next, code).not.toContain("osina project")
      expect(next, code).toContain("every repository it should cover")
    }
    expect(githubFineGrainedPermissionsText()).toBe(
      "Contents — Read and write; Pull requests — Read and write; Workflows — Read and write; Actions, Commit statuses, Deployments — Read-only; Metadata — Read-only",
    )
  })

  it("вход без кода (0.14.0): программа без ключа зовёт нажать «Allow», а не переносить код", async () => {
    const r = await osina(["whoami", "--json"], fakeIo({ env: { OSINA_CONFIG_DIR: await tempConfigDir(), OSINA_URL: "http://127.0.0.1:9" } }))
    expect(r.code).toBe(EXIT.auth)
    expect(parseJsonLine(r.out)).toMatchObject({ ok: false, error: { code: "key-required", next: "Sign in: osina login (press “Allow” in the browser), or pass the key in the OSINA_TOKEN variable" } })
  })

  it("вход без кода (0.14.0): key-required и login-expired не говорят о коде", () => {
    expect(LOGIN_EXPIRED().message).toBe("The sign-in expired: “Allow” was not pressed within 10 minutes")
    for (const t of [LOGIN_EXPIRED().message, LOGIN_EXPIRED().next ?? "", CLI_ERROR_CODES["key-required"]?.next ?? "", CLI_ERROR_CODES["login-broken"]?.meaning ?? ""]) expect(t).not.toMatch(/\bcode\b/)
  })
})
