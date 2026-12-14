/**
 * Сборка программы `osina` в ОДИН файл для раздачи со стенда (ALL-73, раздача
 * `/cli/*`): `dist/bundle/osina.mjs` и `dist/bundle/meta.json` (`{ version }`).
 *
 * Для читателя-аналитика. Человек ставит программу одной командой с сервера
 * (`curl -fsSL https://app.osina.ai/cli/install.sh | sh`); скрипт скачивает
 * этот файл, сверяет контрольную сумму и кладёт в `~/.local/bin/osina`. Файл
 * один и без зависимостей — кроме Node 22: внутри уже всё, включая общие
 * правила из `@self/shared`. Версия вшита (та же, что `osina --version`).
 *
 * Для инженера: esbuild, ESM, платформа node. `OSINA_BUILD` — отпечаток
 * сборки (ниже). ПРИ ИЗМЕНЕНИИ ПРОГРАММЫ ПОДНИМАЙТЕ ВЕРСИЮ (`package.json` и
 * `src/version.ts`): отпечаток лишь страховка от забытого подъёма.
 * `OSINA_BUNDLED` = true —
 * признак «установлена одним файлом» (`osina update` заменяет только такой).
 * Первые строки файла проверяют версию Node и выходят с понятным текстом
 * (код 1), если она ниже 22. Встроенные модули Node связываются раньше любого
 * кода, поэтому на совсем старом Node (ниже 18.3, где нет `parseArgs`)
 * сообщение будет от самого Node — install.sh такой Node не пропускает.
 * Перед сборкой нужен собранный `@self/shared` (`pnpm --filter @self/shared build`).
 */
import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto"
import { build } from "esbuild"
import { CLI_RELEASED_RE, cliReleaseManifestText } from "@self/shared"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
// Каталог сборки; OSINA_CLI_BUNDLE_OUT — другой (сквозной тест подписи собирает в свой временный).
const out = (process.env.OSINA_CLI_BUNDLE_OUT ?? "") === "" ? join(root, "dist", "bundle") : process.env.OSINA_CLI_BUNDLE_OUT
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"))
const versionSrc = await readFile(join(root, "src", "version.ts"), "utf8")
const m = /CLI_VERSION = "([^"]+)"/.exec(versionSrc)
if (m === null || m[1] !== pkg.version) {
  throw new Error(`версия в src/version.ts (${m?.[1] ?? "нет"}) не равна package.json (${pkg.version})`)
}

// Адрес сервера по умолчанию — ТОЛЬКО у выпущенной сборки (оценка 4, п. 0):
// программа из исходников его не имеет и без OSINA_URL отказывает кодом 2.
const RELEASE_DEFAULT_URL = "https://app.osina.ai"

const NODE_CHECK = [
  "const __osinaNode = Number((process.versions.node || '0').split('.')[0]);",
  "if (__osinaNode < 22) {",
  "  process.stderr.write('osina: Node.js 22 or newer is required, but ' + process.versions.node + ' is running. Update Node (https://nodejs.org) and run again.\\n');",
  "  process.exit(1);",
  "}",
].join("\n")

// ПОДПИСЬ СБОРКИ (оценка дизайна 08.12, находка 4в). Закрытый ключ Ed25519 —
// секрет сборки образа: переменная OSINA_CLI_SIGNING_KEY (PEM или base64 DER
// PKCS8) или файл OSINA_CLI_SIGNING_KEY_FILE (Dockerfile передаёт секрет
// BuildKit `osina_cli_signing_key` файлом /run/secrets/…). Есть — в программу
// вшивается открытый ключ (по нему `osina update` проверяет следующие сборки),
// рядом кладутся `osina.mjs.sig` и `release-key.pub`. Подписывается МАНИФЕСТ
// (версия, отпечаток сборки, sha256 файла, время выпуска —
// `cliReleaseManifestText`), а не одни байты файла (ревью безопасности 08.12,
// п. 1): иначе сервер выдал бы старую подписанную сборку за новую версию. Нет —
// сборка честно без подписи (`meta.json` signed: false), и `osina update`
// примет её только с `--allow-unsigned`.
const signingText = await (async () => {
  const env = (process.env.OSINA_CLI_SIGNING_KEY ?? "").trim()
  if (env !== "") return env
  const file = (process.env.OSINA_CLI_SIGNING_KEY_FILE ?? "").trim()
  if (file === "") return ""
  return (await readFile(file, "utf8").catch(() => "")).trim()
})()
const privateKey =
  signingText === ""
    ? null
    : createPrivateKey(signingText.includes("BEGIN") ? signingText : { key: Buffer.from(signingText, "base64"), format: "der", type: "pkcs8" })
if (privateKey !== null && privateKey.asymmetricKeyType !== "ed25519") throw new Error("ключ подписи сборки должен быть Ed25519")
// ПРОВЕРКА СБОРКИ ИЗ ОТКРЫТЫХ ИСХОДНИКОВ (публичный репозиторий osina-cli,
// `verify.sh`): без закрытого ключа можно вшить ОТКРЫТЫЙ ключ выпуска
// (OSINA_CLI_RELEASE_PUBKEY, base64 SPKI — как `/cli/release-key.pub`). Тогда
// пересборка повторяет раздаваемый файл байт в байт; подписи она не делает.
const pubkeyOnly = (process.env.OSINA_CLI_RELEASE_PUBKEY ?? "").trim()
const releaseKey = privateKey === null ? pubkeyOnly : createPublicKey(privateKey).export({ format: "der", type: "spki" }).toString("base64")

await mkdir(out, { recursive: true })
// Время выпуска — в манифест и в программу (окончательная сборка): та же
// версия со СТАРШИМ временем выпуска не принимается как обновление (откат на
// старую сборку той же версии). Отпечаток сборки считается без него — он
// по-прежнему зависит только от содержимого.
// OSINA_CLI_RELEASED — точное время выпуска (ISO, как `released` в
// `/cli/version.json`): для пересборки и сверки раздаваемого файла (`verify.sh`).
const releasedExact = (process.env.OSINA_CLI_RELEASED ?? "").trim()
if (releasedExact !== "" && !CLI_RELEASED_RE.test(releasedExact)) throw new Error(`OSINA_CLI_RELEASED не похоже на время выпуска: ${releasedExact}`)
const released =
  releasedExact !== ""
    ? releasedExact
    : (process.env.SOURCE_DATE_EPOCH ?? "") === ""
      ? new Date().toISOString()
      : new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString()
const options = (build) => ({
  entryPoints: [join(root, "src", "main.ts")],
  outfile: join(out, "osina.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  conditions: ["import", "default"],
  define: { OSINA_BUNDLED: "true", OSINA_BUILD: JSON.stringify(build), OSINA_RELEASE_KEY: JSON.stringify(releaseKey), OSINA_RELEASED: JSON.stringify(build === "" ? "" : released), OSINA_DEFAULT_URL: JSON.stringify(RELEASE_DEFAULT_URL) },
  banner: { js: NODE_CHECK },
  legalComments: "none",
  minify: true,
  logLevel: "warning",
})
// ОТПЕЧАТОК СБОРКИ (ревью С9, п. 2): исправление без подъёма номера версии
// всё равно должно дойти до `osina update`. Отпечаток — sha256 сборки с
// пустым отпечатком (то же содержимое программы — тот же отпечаток), затем
// окончательная сборка с ним; он же — в meta.json, сервер отдаёт его в
// version.json. Сумму самого файла вшить нельзя (она от него зависит).
await build(options(""))
const build0 = await readFile(join(out, "osina.mjs"))
const buildId = createHash("sha256").update(build0).digest("hex").slice(0, 16)
await build(options(buildId))
const sigFile = join(out, "osina.mjs.sig")
const keyFile = join(out, "release-key.pub")
if (privateKey === null) {
  await rm(sigFile, { force: true })
  await rm(keyFile, { force: true })
} else {
  const sha256 = createHash("sha256").update(await readFile(join(out, "osina.mjs"))).digest("hex")
  const manifest = cliReleaseManifestText({ version: pkg.version, build: buildId, sha256, released })
  await writeFile(sigFile, sign(null, Buffer.from(manifest, "utf8"), privateKey).toString("base64") + "\n")
  await writeFile(keyFile, releaseKey + "\n")
}
await writeFile(join(out, "meta.json"), JSON.stringify({ version: pkg.version, build: buildId, released, signed: privateKey !== null }) + "\n")
console.log(`osina ${pkg.version} (сборка ${buildId}, ${privateKey === null ? "без подписи" : "подписана"}) → dist/bundle/osina.mjs`)
