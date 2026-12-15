/**
 * Всё, чем программа касается внешнего мира: переменные, терминал, файлы
 * конфигурации, сеть, внешние команды (git, security). Тесты подставляют
 * свою реализацию — так проверяются поведение без терминала, права файла
 * ключа и HTTP без сети.
 */
import { spawn } from "node:child_process"
import { createServer, request as httpRequest } from "node:http"
import { request as httpsRequest } from "node:https"
import { homedir } from "node:os"
import { createInterface } from "node:readline"
import { CLI_BUILD, CLI_BUNDLED, CLI_DEFAULT_SERVER, CLI_RELEASE_KEY, CLI_RELEASED } from "./version.js"

export interface ExecResult {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

/** Запрос HTTP без разбора: адрес целиком, заголовки, тело-строка, срок. */
export interface TransportRequest {
  readonly url: string
  readonly method: string
  readonly headers: Readonly<Record<string, string>>
  /** Тело: строка (JSON) или байты файла (загрузка вложения). */
  readonly body?: string | Uint8Array
  readonly timeoutMs: number
}

export interface TransportResponse {
  readonly status: number
  readonly contentType: string
  readonly body: Uint8Array
  /** Заголовки ответа, имена в нижнем регистре (нужен `x-osina-contract-drift`). */
  readonly headers?: Readonly<Record<string, string>>
}

/**
 * Сбой запроса. `connected` — соединение (для https — вместе с рукопожатием
 * TLS) было установлено, то есть запрос мог дойти до сервера. Пока соединения
 * нет, ни один байт запроса не отправлен — запись точно не выполнена.
 */
export class TransportError extends Error {
  constructor(
    readonly kind: "timeout" | "network",
    readonly connected: boolean,
    readonly errCode: string | null,
    message: string,
  ) {
    super(message)
  }
}

/** Запрос к обратному вызову на 127.0.0.1: метод и путь со строкой запроса. */
export interface LoopbackRequest {
  readonly method: string
  readonly url: string
}

export interface LoopbackReply {
  readonly status: number
  /** Куда увести браузер (302); иначе — текст `body`. */
  readonly location?: string
  readonly body?: string
}

export type LoopbackHandler = (req: LoopbackRequest) => Promise<LoopbackReply>

export interface LoopbackServer {
  readonly port: number
  readonly close: () => Promise<void>
}

/** Настоящий сервер обратного вызова (см. `Io.listenLoopback`). */
export const listenLoopbackReal = (handler: LoopbackHandler): Promise<LoopbackServer> =>
  new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      handler({ method: req.method ?? "GET", url: req.url ?? "/" })
        .catch((): LoopbackReply => ({ status: 500, body: "Sign-in failed; go back to the terminal." }))
        .then((reply) => {
          const headers: Record<string, string> = { connection: "close", "cache-control": "no-store", "referrer-policy": "no-referrer" }
          if (reply.location !== undefined) headers.location = reply.location
          else headers["content-type"] = "text/plain; charset=utf-8"
          res.writeHead(reply.status, headers)
          res.end(reply.body ?? "")
        })
    })
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address()
      if (addr === null || typeof addr === "string") {
        server.close()
        reject(new Error("the loopback server has no port"))
        return
      }
      resolve({
        port: addr.port,
        close: () =>
          new Promise<void>((done) => {
            server.closeIdleConnections()
            server.close(() => done())
            // Браузер может держать соединение: не ждём его дольше секунды.
            setTimeout(() => {
              server.closeAllConnections()
            }, 1000).unref()
          }),
      })
    })
  })

export interface Io {
  readonly env: Readonly<Record<string, string | undefined>>
  readonly platform: NodeJS.Platform
  readonly cwd: string
  readonly homeDir: string
  readonly stdinIsTTY: boolean
  readonly stdoutIsTTY: boolean
  readonly stderrIsTTY: boolean
  /** Весь stdin до конца. */
  readonly readStdin: () => Promise<string>
  /**
   * Задать вопрос в терминале (вопрос — в stderr) и прочитать строку ответа.
   * `signal` снимает вопрос (ответ — пустая строка): так вход без браузера
   * перестаёт ждать код, когда ключ уже пришёл после «Разрешить».
   */
  readonly prompt: (question: string, signal?: AbortSignal) => Promise<string>
  readonly writeOut: (chunk: string | Uint8Array) => void
  readonly writeErr: (chunk: string) => void
  /** HTTP-запрос. Переадресации не выполняются: ключ не уходит на другой адрес. */
  readonly request: (req: TransportRequest) => Promise<TransportResponse>
  /** Запуск внешней программы без оболочки; `input` уходит в её stdin (так секрет не попадает в аргументы). */
  readonly exec: (cmd: string, args: readonly string[], input?: string) => Promise<ExecResult>
  readonly sleep: (ms: number) => Promise<void>
  /** Ctrl-C: обработчик печатает итог и возвращает код завершения. */
  readonly onInterrupt: (handler: () => number) => void
  /**
   * Одноразовый HTTP-сервер на 127.0.0.1 со случайным портом — для обратного
   * вызова входа «одной кнопкой» (`osina login`). Только эта машина: адрес
   * 127.0.0.1, не 0.0.0.0.
   */
  readonly listenLoopback: (handler: LoopbackHandler) => Promise<LoopbackServer>
  /**
   * Файл самой программы, если она установлена ОДНИМ файлом (сборка `bundle`,
   * `install.sh`) — его заменяет `osina update`. Из исходников (`dist/`) —
   * `null`: заменять нечего, `update` печатает команду установки.
   */
  readonly selfFile?: string | null
  /** Отпечаток сборки этой программы (`CLI_BUILD`); из исходников — `null`. */
  readonly selfBuild?: string | null
  /** Вшитый открытый ключ подписи сборки (`CLI_RELEASE_KEY`); нет — `null`. */
  /** Время выпуска своей сборки (`CLI_RELEASED`); из исходников — `null`. */
  readonly selfReleased?: string | null
  readonly releaseKey?: string | null
  /**
   * Адрес сервера по умолчанию (`CLI_DEFAULT_SERVER`): есть только у
   * выпущенной сборки; из исходников и в тестах — `null` (нет умолчания).
   */
  readonly defaultServer?: string | null
}

const readAll = async (stream: NodeJS.ReadableStream): Promise<string> => {
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk))
  return Buffer.concat(chunks).toString("utf8")
}

/**
 * Без входа stdin внешней команды закрыт (`ignore`): писать некуда — нечему
 * упасть с EPIPE. Со входом команда может выйти, не дочитав (например, git с
 * ошибкой), — обрыв записи не роняет программу, итог решает код возврата.
 */
export const execReal = (cmd: string, args: readonly string[], input?: string): Promise<ExecResult> =>
  new Promise((resolve) => {
    const child = spawn(cmd, [...args], { stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    child.stdout?.on("data", (d: Buffer) => (stdout += d.toString("utf8")))
    child.stderr?.on("data", (d: Buffer) => (stderr += d.toString("utf8")))
    child.on("error", (e) => resolve({ code: 127, stdout, stderr: stderr + e.message }))
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }))
    if (child.stdin !== null) {
      child.stdin.on("error", () => {})
      child.stdin.end(input)
    }
  })

const errCodeOf = (e: unknown): string | null =>
  typeof e === "object" && e !== null && "code" in e && typeof e.code === "string" ? e.code : null

/**
 * HTTP на node:http/https, а не fetch: fetch не говорит, успело ли
 * установиться соединение, а от этого зависит, могла ли запись дойти
 * (код 10) или точно не ушла (код 5/6). Каждый запрос — своё соединение
 * (`agent: false`): программа делает их единицы, а открытые соединения
 * держали бы процесс.
 */
export const requestReal = (r: TransportRequest): Promise<TransportResponse> =>
  new Promise((resolve, reject) => {
    const url = new URL(r.url)
    const secure = url.protocol === "https:"
    let connected = false
    let settled = false
    const headers: Record<string, string> = { ...r.headers }
    if (r.body !== undefined) headers["content-length"] = String(Buffer.byteLength(r.body))
    const req = (secure ? httpsRequest : httpRequest)(url, { method: r.method, headers, agent: false })
    const fail = (kind: "timeout" | "network", e?: unknown): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      req.destroy()
      const message = kind === "timeout" ? "timed out" : e instanceof Error ? e.message : String(e)
      reject(new TransportError(kind, connected, errCodeOf(e), message))
    }
    const timer = setTimeout(() => fail("timeout"), r.timeoutMs)
    req.on("socket", (s) => {
      s.once(secure ? "secureConnect" : "connect", () => (connected = true))
    })
    req.on("error", (e) => fail("network", e))
    req.on("response", (res) => {
      const chunks: Buffer[] = []
      res.on("data", (c: Buffer) => chunks.push(c))
      res.on("error", (e) => fail("network", e))
      res.on("aborted", () => fail("network", new Error("the response was cut off")))
      res.on("end", () => {
        if (settled) return
        if (!res.complete) return fail("network", new Error("the response was cut off"))
        settled = true
        clearTimeout(timer)
        const ct = res.headers["content-type"]
        const headers: Record<string, string> = {}
        for (const [k, v] of Object.entries(res.headers)) if (typeof v === "string") headers[k.toLowerCase()] = v
        resolve({ status: res.statusCode ?? 0, contentType: typeof ct === "string" ? ct : "", body: new Uint8Array(Buffer.concat(chunks)), headers })
      })
    })
    req.end(r.body)
  })

interface PipeLike {
  on(event: "error", listener: (e: unknown) => void): unknown
}

/**
 * Обрыв stdout/stderr (`osina … | head`): читатель ушёл — выйти тихо, без
 * стека. Код — уже назначенный или 0: читатель сам решил, что ему хватит.
 */
export const guardPipes = (streams: { readonly stdout: PipeLike; readonly stderr: PipeLike }, exit: (code: number) => void): void => {
  const onError = (e: unknown): void => {
    if (errCodeOf(e) === "EPIPE") exit(typeof process.exitCode === "number" ? process.exitCode : 0)
    else throw e
  }
  streams.stdout.on("error", onError)
  streams.stderr.on("error", onError)
}

export const realIo = (): Io => ({
  env: process.env,
  platform: process.platform,
  cwd: process.cwd(),
  homeDir: homedir(),
  stdinIsTTY: process.stdin.isTTY === true,
  stdoutIsTTY: process.stdout.isTTY === true,
  stderrIsTTY: process.stderr.isTTY === true,
  readStdin: () => readAll(process.stdin),
  prompt: (question, signal) =>
    new Promise((resolve) => {
      const rl = createInterface({ input: process.stdin, output: process.stderr })
      if (signal?.aborted === true) {
        rl.close()
        resolve("")
        return
      }
      const onAbort = (): void => {
        process.stderr.write("\n")
        rl.close()
        resolve("")
      }
      signal?.addEventListener("abort", onAbort, { once: true })
      rl.question(question, (answer) => {
        signal?.removeEventListener("abort", onAbort)
        rl.close()
        resolve(answer)
      })
    }),
  writeOut: (chunk) => void process.stdout.write(chunk),
  writeErr: (chunk) => void process.stderr.write(chunk),
  request: requestReal,
  exec: execReal,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  onInterrupt: (handler) => {
    process.once("SIGINT", () => process.exit(handler()))
  },
  listenLoopback: listenLoopbackReal,
  selfFile: CLI_BUNDLED ? (process.argv[1] ?? null) : null,
  selfBuild: CLI_BUILD,
  releaseKey: CLI_RELEASE_KEY,
  selfReleased: CLI_RELEASED,
  defaultServer: CLI_DEFAULT_SERVER,
})
