/** Общее для тестов: поддельный ввод-вывод и поддельный сервер на node:http (без сети). */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { existsSync } from "node:fs"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { listenLoopbackReal, requestReal, type ExecResult, type Io } from "./io.js"
import { run } from "./run.js"

export const TOKEN = "osk_TestTokenAbcdefghijklmnop0123456789"

export interface FakeIoOptions {
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly platform?: NodeJS.Platform
  readonly stdin?: string
  readonly stdinIsTTY?: boolean
  readonly stdoutIsTTY?: boolean
  readonly stderrIsTTY?: boolean
  readonly answers?: readonly string[]
  /** Ответ на внешнюю команду; по умолчанию git «не репозиторий». */
  readonly exec?: (cmd: string, args: readonly string[], input?: string) => ExecResult
  /** Файл программы, установленной одним файлом (`osina update` его заменяет). */
  readonly selfFile?: string | null
  /** Отпечаток сборки программы (`osina update`, `osina version`). */
  readonly selfBuild?: string | null
  /** Вшитый ключ проверки подписи сборки (`osina update`); по умолчанию — нет. */
  readonly releaseKey?: string | null
  readonly selfReleased?: string | null
  /** Адрес по умолчанию, как у выпущенной сборки; по умолчанию — нет (как из исходников). */
  readonly defaultServer?: string | null
}

export interface FakeIo extends Io {
  readonly stdout: () => string
  readonly stderr: () => string
  readonly prompts: string[]
  readonly execCalls: { cmd: string; args: readonly string[]; input: string | undefined }[]
  /** Нажать Ctrl-C: вызывает обработчик программы, возвращает код завершения. */
  readonly interrupt: () => number
}

export const fakeIo = (opts: FakeIoOptions = {}): FakeIo => {
  let out = ""
  let err = ""
  const answers = [...(opts.answers ?? [])]
  const prompts: string[] = []
  const execCalls: { cmd: string; args: readonly string[]; input: string | undefined }[] = []
  let onInterrupt: (() => number) | null = null
  return {
    env: opts.env ?? {},
    platform: opts.platform ?? "linux",
    cwd: "/tmp/repo",
    homeDir: "/nonexistent-home",
    stdinIsTTY: opts.stdinIsTTY ?? false,
    stdoutIsTTY: opts.stdoutIsTTY ?? false,
    stderrIsTTY: opts.stderrIsTTY ?? false,
    readStdin: async () => opts.stdin ?? "",
    prompt: async (q) => {
      prompts.push(q)
      return answers.shift() ?? ""
    },
    writeOut: (c) => {
      out += typeof c === "string" ? c : Buffer.from(c).toString("utf8")
    },
    writeErr: (c) => {
      err += c
    },
    request: requestReal,
    exec: async (cmd, args, input) => {
      execCalls.push({ cmd, args, input })
      return opts.exec?.(cmd, args, input) ?? { code: 128, stdout: "", stderr: "fatal: not a git repository" }
    },
    sleep: async () => {},
    onInterrupt: (h) => {
      onInterrupt = h
    },
    listenLoopback: listenLoopbackReal,
    interrupt: () => {
      if (onInterrupt === null) throw new Error("программа не поставила обработчик Ctrl-C")
      return onInterrupt()
    },
    selfFile: opts.selfFile ?? null,
    selfBuild: opts.selfBuild ?? null,
    releaseKey: opts.releaseKey ?? null,
    selfReleased: opts.selfReleased ?? null,
    defaultServer: opts.defaultServer ?? null,
    stdout: () => out,
    stderr: () => err,
    prompts,
    execCalls,
  }
}

export const tempConfigDir = (): Promise<string> => mkdtemp(join(tmpdir(), "osina-cli-test-"))

export interface Recorded {
  readonly method: string
  readonly url: string
  readonly headers: IncomingMessage["headers"]
  readonly body: string
}

export type Handler = (req: Recorded, res: ServerResponse) => void

export interface FakeServer {
  readonly url: string
  readonly requests: Recorded[]
  /** Заменить обработчик. */
  handle: (h: Handler) => void
  close: () => Promise<void>
}

export const json = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { "content-type": "application/json" })
  res.end(JSON.stringify(body))
}

export const startServer = async (initial: Handler): Promise<FakeServer> => {
  let handler = initial
  const requests: Recorded[] = []
  const server = createServer((req, res) => {
    let body = ""
    req.on("data", (d: Buffer) => (body += d.toString("utf8")))
    req.on("end", () => {
      const rec: Recorded = { method: req.method ?? "", url: req.url ?? "", headers: req.headers, body }
      requests.push(rec)
      handler(rec, res)
    })
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
  const addr = server.address()
  if (addr === null || typeof addr === "string") throw new Error("поддельный сервер без порта")
  const port = addr.port
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    handle: (h) => {
      handler = h
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections()
        server.close(() => r())
      }),
  }
}

/** Запустить программу с поддельным вводом-выводом. */
export const osina = async (argv: readonly string[], io: FakeIo): Promise<{ code: number; out: string; err: string }> => {
  const code = await run(argv, io)
  return { code, out: io.stdout(), err: io.stderr() }
}

/** Разбить строку примера на слова, как оболочка (одинарные и двойные кавычки). */
export const shellSplit = (line: string): string[] => {
  const words: string[] = []
  let cur = ""
  let quote: string | null = null
  let has = false
  for (const ch of line) {
    if (quote !== null) {
      if (ch === quote) quote = null
      else cur += ch
    } else if (ch === "'" || ch === '"') {
      quote = ch
      has = true
    } else if (ch === " ") {
      if (has || cur !== "") words.push(cur)
      cur = ""
      has = false
    } else cur += ch
  }
  if (has || cur !== "") words.push(cur)
  return words
}

export const WHOAMI_BODY = {
  user: { id: "6c1e0000-0000-4000-8000-000000000001", email: "anna@example.com" },
  key: { id: "k_12", name: "ноутбук", level: "work", expiresAt: "2027-03-07T00:00:00Z" },
}

/**
 * Один объект JSON из stdout. Пометка чужого текста `untrusted` у ответов без
 * чужого текста (`[]`) и у незакреплённых (`["*"]`) убирается, чтобы сравнение
 * целиком проверяло данные; саму пометку проверяет `untrusted.test.ts`.
 */
export const parseJsonLine = (out: string): Record<string, unknown> => {
  const lines = out.trim().split("\n")
  if (lines.length !== 1) throw new Error(`ожидалась одна строка JSON, а их ${lines.length}`)
  const o = JSON.parse(lines[0] ?? "") as Record<string, unknown>
  const u = o.untrusted
  if (Array.isArray(u) && (u.length === 0 || (o.unpinned === true && u.length === 1 && u[0] === "*"))) delete o.untrusted
  return o
}

/**
 * Тест идёт внутри монорепо (рядом есть сервер, веб и docs/). Сверки программы с
 * сервером, вебом и проектными документами идут только здесь; в публичном
 * репозитории osina-cli (только программа и общие правила) их не на чем
 * проверять, и они пропускаются явно (`it.skipIf(!IN_MONOREPO)`).
 */
export const IN_MONOREPO = existsSync(new URL("../../server/src/", import.meta.url))
