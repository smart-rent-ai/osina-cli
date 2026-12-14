/**
 * Страж сети тестов программы: запрос куда-либо, кроме своей машины
 * (127.0.0.1, localhost, ::1), падает сразу, до соединения.
 *
 * Зачем: тест «update без входа и без OSINA_URL» однажды сходил на настоящий
 * app.osina.ai — программа по умолчанию ходит туда. Тесты должны ходить только
 * на поддельный сервер на 127.0.0.1; ошибка в тесте или в программе теперь
 * видна как отказ, а не как тихий запрос в боевой стенд.
 *
 * Подключается `vitest.config.ts` (setupFiles) раньше модулей тестов: подмена
 * `http.request` / `https.request` доходит и до именованного импорта
 * (`import { request } from "node:http"`) через `syncBuiltinESMExports`.
 */
import http from "node:http"
import https from "node:https"
import { syncBuiltinESMExports } from "node:module"

const LOOPBACK: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "::1", "[::1]"])

const hostOf = (target: unknown): string | null => {
  if (typeof target === "string") return new URL(target).hostname
  if (target instanceof URL) return target.hostname
  if (typeof target === "object" && target !== null) {
    if ("hostname" in target && typeof target.hostname === "string") return target.hostname
    if ("host" in target && typeof target.host === "string") return target.host.replace(/:\d+$/, "")
  }
  return null
}

const guarded = (mod: typeof http | typeof https, name: "request" | "get"): void => {
  const orig: unknown = mod[name]
  Object.defineProperty(mod, name, {
    configurable: true,
    writable: true,
    value: (...args: unknown[]): unknown => {
      const host = hostOf(args[0]) ?? "localhost"
      if (!LOOPBACK.has(host)) throw new Error(`Тестам программы сеть вне 127.0.0.1 запрещена: запрос на ${host}`)
      if (typeof orig !== "function") throw new Error(`node:http ${name} не функция`)
      return Reflect.apply(orig, mod, args)
    },
  })
}

guarded(http, "request")
guarded(http, "get")
guarded(https, "request")
guarded(https, "get")
syncBuiltinESMExports()
