/**
 * АДРЕС ПО УМОЛЧАНИЮ — ТОЛЬКО У ВЫПУЩЕННОЙ СБОРКИ (оценка 4, п. 0).
 *
 * Трижды за проект проверка из исходников с забытым OSINA_URL уходила на
 * боевой стенд. Теперь адрес `https://app.osina.ai` вшивает только сборщик
 * выпуска (`scripts/bundle.mjs`); программа из `dist/main.js` его не имеет.
 * Оба вида проверяются настоящими файлами сборки, без сети: из исходников
 * отказ наступает до запроса, у выпуска спрашивается `version --offline`.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { TOKEN } from "./test-helpers.js"

const here = dirname(fileURLToPath(import.meta.url))
const DEV = join(here, "../dist/main.js")
const RELEASE = join(here, "../dist/bundle/osina.mjs")

const need = (file: string): string => {
  if (!existsSync(file)) throw new Error(`Программа не собрана: ${file}. Соберите: pnpm --filter @self/cli build`)
  return file
}

/** Окружение без адреса и без чужих настроек: только PATH и свой каталог настроек. */
const bareEnv = (extra: Readonly<Record<string, string>> = {}): Record<string, string> => ({
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  OSINA_CONFIG_DIR: mkdtempSync(join(tmpdir(), "osina-default-server-")),
  ...extra,
})

describe("адрес сервера по умолчанию: сборка из исходников против выпуска", () => {
  it("dist/main.js без OSINA_URL — отказ кодом 2 «no server configured» (health без ключа, whoami с ключом в переменной)", () => {
    for (const [env, cmd] of [[bareEnv(), "health"], [bareEnv({ OSINA_TOKEN: TOKEN }), "whoami"]] as const) {
      const r = spawnSync(process.execPath, [need(DEV), cmd, "--json"], { env, encoding: "utf8", timeout: 20_000 })
      expect(r.status).toBe(2)
      const body = JSON.parse(r.stdout.trim())
      expect(body).toMatchObject({ ok: false, error: { code: "server-required" } })
      expect(body.error.message).toBe("No server configured: set OSINA_URL (development build has no default server)")
    }
    const v = JSON.parse(execFileSync(process.execPath, [DEV, "version", "--offline", "--json"], { env: bareEnv(), encoding: "utf8" }).trim())
    expect(v.data.defaultServer).toBeNull()
  })

  it("dist/bundle/osina.mjs (выпуск) — адрес https://app.osina.ai вшит сборщиком", () => {
    const v = JSON.parse(execFileSync(process.execPath, [need(RELEASE), "version", "--offline", "--json"], { env: bareEnv(), encoding: "utf8" }).trim())
    expect(v.data.defaultServer).toBe("https://app.osina.ai")
    // Справка выпуска называет вшитый адрес этой сборки, а не жёсткий текст (живой проход 10.12, Д6).
    const help = execFileSync(process.execPath, [need(RELEASE), "whoami", "--help"], { env: bareEnv(), encoding: "utf8" })
    expect(help).toContain("this build's default https://app.osina.ai")
    const dev = execFileSync(process.execPath, [DEV, "whoami", "--help"], { env: bareEnv(), encoding: "utf8" })
    expect(dev).toContain("a development build has no default")
  })
})
