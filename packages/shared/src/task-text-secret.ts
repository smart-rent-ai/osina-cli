/**
 * УЗКИЙ ФИЛЬТР ПАРОЛЕЙ В СВОБОДНОМ ТЕКСТЕ ЧЕЛОВЕКА (план `.omc/plans/test-creds.md`,
 * срез С1, «Инженерный раздел»).
 *
 * Для читателя-аналитика. Человек пишет задачу, сообщение в чат или замечание
 * на гейте — и иногда кладёт туда логин и пароль от сайта для проверки. Такой
 * текст видят роли, модель и журнал трасс, а через память ролей он может уехать
 * в PR. Этот фильтр узнаёт «похоже на пароль», чтобы сервер мог переспросить
 * человека до записи.
 *
 * ПОЧЕМУ НЕ ФИЛЬТР ЗАМЕТОК (`noteHasSecret`, `acceptance-rules.ts`). Тот строже и
 * ловит лишнее там, где человек пишет код и логи: `process.env.STRIPE_KEY`,
 * `token: res.data.token`, ключи i18n, docker-образы `node:22@sha256:…`, метки
 * времени из JSON-логов (проходят проверку номера карты примерно в 9% случаев).
 * Для пункта «особого указания» это терпимо, для задачи с логом сборки — нет.
 * Поэтому здесь свой, узкий набор узоров, и фильтр заметок он не заменяет.
 *
 * ЧТО ЛОВИТ (вид узора — машинное имя, его видит журнал сервера):
 * - `password` — «пароль Qwerty12», «password: hunter2», «пароль менеджера: …»,
 *   «пароль:» и значение на следующей строке; значение — не имя переменной, не
 *   выражение кода и не заглушка («string», «required», «***»);
 * - `login_pair` — почта, явный разделитель (`/`, `|`, `:`) и слово с буквой и
 *   цифрой: `manager@shop.ru / Qwerty12`;
 * - `url_credentials` — `user:pass@host.ru`, в том числе внутри строки
 *   подключения к базе;
 * - `key_prefix` — ключи с известным префиксом: `ghp_…`, `github_pat_…`,
 *   `sk_live_…`, `sk_test_…`, `pk_test_…`, `sk-…`, `xoxb-…`, `AKIA…`, `AIza…`,
 *   `glpat-…`; тестовые ключи из README тоже ловятся — их законность фильтр не
 *   различит, человек отвечает «это не пароль»;
 * - `jwt` — `eyJ….….…`.
 *
 * ЧЕГО НЕ ЛОВИТ — сознательно: «ключ / token / секрет» без известного префикса,
 * номер карты, длинный токен без префикса, пароль из одних букв без слова
 * «пароль», почта и пароль через пробел без разделителя. Текст сверх
 * {@link TASK_TEXT_SCAN_MAX_CHARS} знаков не проверяется.
 *
 * КАК ИЩЕТ. Ни один узор не пересекает перевод строки, поэтому каждый идёт
 * одним проходом по всему тексту, без разбора на строки; для формы
 * «пароль:» с пустым хвостом значение берётся со следующей непустой строки. Так цена фильтра не зависит от числа
 * строк: 256 тысяч знаков любого вида — десятки миллисекунд. Найденным
 * считается само ЗНАЧЕНИЕ (слово после «пароль», часть после почты, ключ
 * целиком) вместе с хвостовой пунктуацией — по этим границам вторая линия
 * журнала трасс заменяет его пометкой, не трогая окружающий текст.
 */

/** Вид узнанного узора — машинное имя для ответа 422 и журнала сервера. */
export type TaskTextSecretKind = "password" | "login_pair" | "url_credentials" | "key_prefix" | "jwt"

/** Одно найденное значение: вид узора и границы значения в исходном тексте. */
export interface TaskTextSecretMatch {
  readonly kind: TaskTextSecretKind
  readonly start: number
  readonly end: number
}

/** Сколько знаков текста проверяется (256 тысяч). Хвост сверх потолка не
 * проверяется — это записано в рисках плана. */
export const TASK_TEXT_SCAN_MAX_CHARS = 256_000

// ---- ключи с известным префиксом и JWT ------------------------------------

const KEY_PATTERNS: readonly RegExp[] = [
  /(?<![A-Za-z0-9_])(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}/g,
  /(?<![A-Za-z0-9_-])sk-(?:ant-)?[A-Za-z0-9_-]{16,}/g,
  /(?<![A-Za-z0-9_])gh[pousr]_[A-Za-z0-9]{12,}/g,
  /(?<![A-Za-z0-9_])github_pat_[A-Za-z0-9_]{20,}/g,
  /(?<![A-Za-z0-9_])xox[abpr]-[A-Za-z0-9-]{10,}/g,
  /(?<![A-Za-z0-9_])AKIA[0-9A-Z]{16}(?![0-9A-Z])/g,
  /(?<![A-Za-z0-9_])AIza[0-9A-Za-z_-]{30,}/g,
  /(?<![A-Za-z0-9_])glpat-[A-Za-z0-9_-]{20,}/g,
]

const JWT = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/g

// ---- user:pass@host --------------------------------------------------------

/** Группа 1 — всё до пароля (имя и двоеточие), группа 2 — пароль. Хост обязан
 * быть адресом с точкой или `localhost`: `node:22@sha256:abc` — не учётка. */
const URL_CREDENTIALS =
  /((?<![\p{L}\p{N}._%+-])([\p{L}\p{N}._%+-]{1,64}):)([^\s:/@"'<>`]{1,128})@(?:localhost|[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+)/gu

/** Схемы и заголовки, после которых двоеточие — не учётка: `mailto:bob@x.ru`. */
const NOT_A_USER = new Set(["mailto", "email", "e-mail", "почта", "sip", "tel", "xmpp", "to", "from", "cc", "bcc"])

// ---- почта / пароль ---------------------------------------------------------

/** Группа 1 — почта с разделителем, дальше значение берётся разбором. */
const LOGIN_PAIR =
  /((?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}[ \t]*[/|:][ \t]*)/gu

// ---- «пароль …» -------------------------------------------------------------

const PASSWORD_WORD = "(?:парол\\p{L}{0,3}|password|passwd|pwd)(?![\\p{L}\\p{N}_])"
/** «пароль: …», «пароль менеджера = …», `"password":"…"`. Значение — после
 * совпадения, разбором. `==`/`===` (сравнение в коде) сюда не подпадает:
 * после разделителя не должно идти второе `=`. */
const PASSWORD_COLON = new RegExp(
  `(?<![\\p{L}\\p{N}_])${PASSWORD_WORD}["'»]?(?:[ \\t]+[\\p{L}\\p{N}_-]+){0,2}?[ \\t]*[:=](?![=>])[ \\t]*`,
  "giu",
)
/** «пароль Qwerty12», «password is hunter2», «пароль — Qwerty12»: значение
 * сразу после слова. Без двоеточия значение обязано содержать и букву, и цифру. */
const PASSWORD_SPACED = new RegExp(
  `(?<![\\p{L}\\p{N}_])${PASSWORD_WORD}(?:[ \\t]+(?:is|это|—|–|-))?[ \\t]+`,
  "giu",
)
/** «Пароль от тестового стенда — Kx9pLm22»: от одного до трёх слов между словом
 * «пароль» и тире, значение — после тире. Отдельный проход, а не ветка
 * {@link PASSWORD_SPACED}: иначе в «Пароль Qwerty12 считаю раскрытым — смените
 * его» значением стало бы слово после тире, а сам пароль потерялся бы. */
const PASSWORD_DASHED = new RegExp(
  `(?<![\\p{L}\\p{N}_])${PASSWORD_WORD}(?:[ \\t]+[\\p{L}\\p{N}_]+){1,3}[ \\t]+(?:—|–|-)[ \\t]+`,
  "giu",
)
const PASSWORD_WORD_ONLY = new RegExp(`^${PASSWORD_WORD}$`, "iu")

/** Названия типов, заглушки и слова-описания: после «password:» это описание
 * поля, а не пароль. */
const PLACEHOLDERS = new Set([
  "string", "text", "number", "int", "integer", "boolean", "bool", "uuid", "email", "url", "date",
  "datetime", "null", "nil", "none", "undefined", "optional", "required", "hidden", "masked", "empty",
  "redacted", "secret", "hashed", "encrypted", "changeme", "example", "placeholder", "true", "false",
  "строка", "текст", "число", "обязательно", "обязательное", "обязательный", "скрыт", "скрыто",
  "пусто", "нет", "любой", "любое",
])

/** Имена алгоритмов и кодировок: «password sha256» — не пароль. */
const ALGORITHM_WORDS = new Set([
  "sha1", "sha224", "sha256", "sha384", "sha512", "md5", "bcrypt", "argon2", "argon2i", "argon2d",
  "argon2id", "scrypt", "pbkdf2", "utf8", "utf16", "base64", "base32", "aes128", "aes256", "rsa2048",
  "rsa4096", "hs256", "hs512", "rs256", "es256", "x509", "oauth2", "http2",
])

const hasLetter = (s: string): boolean => /\p{L}/u.test(s)
const hasDigit = (s: string): boolean => /\p{N}/u.test(s)

/** Значение похоже на код, а не на пароль: выражение, имя переменной,
 * подстановка, путь, версия. */
const looksLikeCode = (value: string): boolean =>
  /^[$%{<[(#&*@/\\~.]/.test(value) ||
  /[()[\]{}<>]/.test(value) ||
  /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(value) ||
  /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(value) ||
  /^v?\d+(?:\.\d+)+[a-z0-9.-]*$/i.test(value) ||
  /^(.)\1*$/u.test(value)

/** Найденное значение. `value` — для проверки «пароль ли это» (кавычки сняты,
 * хвостовая пунктуация отброшена); `[start, end)` — что заменяет вторая линия
 * чистки трасс: хвостовая пунктуация входит туда вместе со значением
 * («Pa55w0rd!?» скрывается целиком, а не «[скрыто]!?»). `lastOnLine` — за
 * значением в строке ничего нет: буквенное значение после «пароль:» считается
 * паролем только так («Password: must contain digits» — объяснение,
 * «пароль: qwerty» — пароль). `spaced` — значение в кавычках с пробелом
 * внутри («password: "my secret 12"»). */
interface ValueToken {
  readonly value: string
  readonly start: number
  readonly end: number
  readonly lastOnLine: boolean
  readonly spaced: boolean
}

const QUOTES: Readonly<Record<string, string>> = { '"': '"', "'": "'", "`": "`", "«": "»" }

/** Самое длинное значение в кавычках, которое ищется до закрывающей кавычки.
 * Потолок держит поиск линейным: без него каждая открытая кавычка без пары
 * просматривала бы строку до конца. */
const QUOTED_MAX = 128

const TRAILING_PUNCT = new Set([".", "!", "?", ")", "]", "}", ":"])
const REST_SKIP = new Set(['"', "'", "`", "»", ",", ";", ".", "!", "?", ")", "]", "}"])

/** Пробельный знак — тот же набор, что `\s` в регулярных выражениях, но без
 * вызова регулярного выражения на каждый знак: разбор значения идёт по
 * знакам, и на длинном тексте это заметная доля цены. */
const isSpaceAt = (text: string, i: number): boolean => {
  const c = text.charCodeAt(i)
  return (
    c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff
  )
}

/** За позицией `i` до конца строки — только закрывающие знаки и пробелы.
 * Останавливается на первом значащем знаке, поэтому сумма просмотров по всем
 * находкам в строке линейна. */
const restIsEmpty = (text: string, i: number, lineEnd: number): boolean => {
  let j = i
  while (j < lineEnd && REST_SKIP.has(text[j]!)) j += 1
  while (j < lineEnd) {
    if (!isSpaceAt(text, j)) return false
    j += 1
  }
  return true
}

/** Слово со смещения `from` до конца строки `lineEnd`: кавычки сняты (в
 * кавычках значение берётся до закрывающей, пробелы внутри допускаются),
 * хвостовая пунктуация отброшена для проверки, но входит в границы замены.
 * `null` — слова нет. */
const takeToken = (text: string, from: number, lineEnd: number): ValueToken | null => {
  let i = from
  while (i < lineEnd && (text[i] === " " || text[i] === "\t")) i += 1
  const close = QUOTES[text[i] ?? ""]
  if (close !== undefined) {
    const limit = Math.min(lineEnd, i + 1 + QUOTED_MAX)
    let q = i + 1
    while (q < limit && text[q] !== close) q += 1
    if (q < limit && q > i + 1) {
      const value = text.slice(i + 1, q)
      if (value.trim() !== "") {
        return { value, start: i + 1, end: q, lastOnLine: restIsEmpty(text, q + 1, lineEnd), spaced: /\s/u.test(value) }
      }
    }
    i += 1
  }
  const start = i
  // Запятая и точка с запятой обрывают значение, только если за ними пробел
  // или конец строки: «пароль Qwerty12, проверь» — значение «Qwerty12», а
  // «пароль: abc,def12» — значение «abc,def12» целиком (ревью Л-2).
  while (i < lineEnd && !isSpaceAt(text, i) && text[i] !== close) {
    if ((text[i] === "," || text[i] === ";") && (i + 1 >= lineEnd || isSpaceAt(text, i + 1))) break
    i += 1
  }
  let valueEnd = i
  while (valueEnd > start && TRAILING_PUNCT.has(text[valueEnd - 1]!)) valueEnd -= 1
  if (valueEnd <= start) return null
  return { value: text.slice(start, valueEnd), start, end: i, lastOnLine: restIsEmpty(text, i, lineEnd), spaced: false }
}

/** Значение после слова «пароль»: пароль ли это. `colon` — было ли
 * двоеточие/равно (с ним допускается значение из одних букв или цифр). */
const isPasswordValue = (token: ValueToken, colon: boolean): boolean => {
  const value = token.value
  if (value.length < (colon ? 3 : 4)) return false
  // Дешёвые проверки — первыми: на длинном тексте их зовут на каждое
  // совпадение, а выражения «похоже на код» дороже.
  const letter = hasLetter(value)
  const digit = hasDigit(value)
  if (!letter && !digit) return false
  if (!colon && !(letter && digit)) return false
  const lower = value.toLowerCase()
  if (PLACEHOLDERS.has(lower) || ALGORITHM_WORDS.has(lower) || PASSWORD_WORD_ONLY.test(value)) return false
  if (looksLikeCode(value)) return false
  if (letter && digit) return true
  // Несколько слов в кавычках без цифры — фраза («"must contain digits"»).
  if (token.spaced) return false
  if (!letter) return value.length >= 4
  // Одни буквы: только последним словом строки и не именем из кода.
  if (!token.lastOnLine) return false
  if (value.includes("_") || /^[a-z]+[A-Z]/.test(value)) return false
  return value.length >= 4
}

/** Значение после «почта /»: похоже на пароль, а не на пометку из рабочей
 * переписки. Нужны строчная буква, цифра и не меньше 6 знаков. Пометкой, а не
 * паролем считаются слово из латинских букв с одной цифрой на конце («step2»,
 * «LGTM2») и слово из строчных латинских букв с числом на конце («sprint42»,
 * «release2024»): у пароля в паре с почтой есть заглавная или цифра внутри
 * («Qwerty12», «Adm1n2024»). Адрес и путь — тоже не пароль. */
const isPairValue = (token: ValueToken): boolean => {
  const value = token.value
  if (token.spaced || value.length < 6 || !/\p{Ll}/u.test(value) || !hasDigit(value)) return false
  if (/^[A-Za-z]+\d$/.test(value) || /^[a-z]+\d+$/.test(value)) return false
  if (value.includes("@") || value.includes("/") || looksLikeCode(value)) return false
  return !ALGORITHM_WORDS.has(value.toLowerCase())
}

/** Пароль из `user:pass@host`. */
const isUrlPassword = (user: string, pass: string): boolean => {
  if (NOT_A_USER.has(user.toLowerCase())) return false
  if (pass === user) return false
  if (/^[$%{<*]/.test(pass) || /^(.)\1*$/u.test(pass)) return false
  return hasLetter(pass) || hasDigit(pass)
}

/** Конец строки (позиция перевода строки или конец текста) для позиций,
 * которые приходят по возрастанию — как совпадения одного прохода `matchAll`.
 * Перевод строки ищется один раз на строку, а не на каждое совпадение: иначе
 * длинная строка с тысячами совпадений просматривалась бы тысячи раз. */
const lineEnds = (text: string): ((pos: number) => number) => {
  let cached = -1
  return (pos) => {
    if (pos > cached) {
      const nl = text.indexOf("\n", pos)
      cached = nl === -1 ? text.length : nl
    }
    return cached
  }
}

/** Узоры, которые не пересекают перевод строки, — одним проходом по всему
 * тексту: ключи, JWT, `user:pass@host`, «почта / пароль». */
const scanWhole = (text: string, out: TaskTextSecretMatch[]): void => {
  for (const re of KEY_PATTERNS) {
    for (const m of text.matchAll(re)) out.push({ kind: "key_prefix", start: m.index, end: m.index + m[0].length })
  }
  // Предпроверки подстрокой: без «eyJ» нет JWT, без «@» нет ни
  // `user:pass@host`, ни «почта / пароль» — и проход по тексту не нужен.
  if (text.includes("eyJ")) {
    for (const m of text.matchAll(JWT)) out.push({ kind: "jwt", start: m.index, end: m.index + m[0].length })
  }
  if (!text.includes("@")) return
  for (const m of text.matchAll(URL_CREDENTIALS)) {
    const user = m[2] ?? ""
    const pass = m[3] ?? ""
    if (!isUrlPassword(user, pass)) continue
    const start = m.index + (m[1] ?? "").length
    out.push({ kind: "url_credentials", start, end: start + pass.length })
  }
  const lineEnd = lineEnds(text)
  for (const m of text.matchAll(LOGIN_PAIR)) {
    const from = m.index + (m[1] ?? "").length
    const token = takeToken(text, from, lineEnd(from))
    if (token !== null && isPairValue(token)) out.push({ kind: "login_pair", start: token.start, end: token.end })
  }
}

/** Узоры «пароль …» — тоже одним проходом по всему тексту: они, как и
 * остальные, не пересекают перевод строки. Для «пароль:» с пустым хвостом
 * значение берётся со следующей непустой строки. */
const scanPasswords = (text: string, out: TaskTextSecretMatch[]): void => {
  const push = (token: ValueToken): void => {
    out.push({ kind: "password", start: token.start, end: token.end })
  }
  const colonLineEnd = lineEnds(text)
  for (const m of text.matchAll(PASSWORD_COLON)) {
    const after = m.index + m[0].length
    const le = colonLineEnd(after)
    const token = takeToken(text, after, le)
    if (token !== null) {
      if (isPasswordValue(token, true)) push(token)
      continue
    }
    // Окно из двух непустых строк: «пароль:» в конце строки, значение — на
    // следующей строке, где есть текст (пустые между ними пропускаются).
    if (!restIsEmpty(text, after, le) || le >= text.length) continue
    let p = le + 1
    while (p < text.length && isSpaceAt(text, p)) p += 1
    if (p >= text.length) continue
    const nl = text.indexOf("\n", p)
    const next = takeToken(text, p, nl === -1 ? text.length : nl)
    if (next !== null && isPasswordValue(next, true)) push(next)
  }
  for (const re of [PASSWORD_SPACED, PASSWORD_DASHED]) {
    const lineEnd = lineEnds(text)
    for (const m of text.matchAll(re)) {
      const after = m.index + m[0].length
      const token = takeToken(text, after, lineEnd(after))
      if (token !== null && isPasswordValue(token, false)) push(token)
    }
  }
}

/**
 * Все найденные значения, по порядку и без перекрытий (из двух перекрытых
 * остаётся раннее). Пусто — ничего похожего на пароль.
 */
export const findTaskTextSecrets = (text: string): TaskTextSecretMatch[] => {
  const scanned = text.length > TASK_TEXT_SCAN_MAX_CHARS ? text.slice(0, TASK_TEXT_SCAN_MAX_CHARS) : text
  const found: TaskTextSecretMatch[] = []
  scanWhole(scanned, found)
  scanPasswords(scanned, found)
  found.sort((a, b) => a.start - b.start || b.end - a.end)
  const out: TaskTextSecretMatch[] = []
  for (const m of found) {
    const prev = out[out.length - 1]
    if (prev !== undefined && m.start < prev.end) continue
    out.push(m)
  }
  return out
}

/** Вид первого найденного узора; `null` — ничего похожего на пароль. */
export const taskTextSecretKind = (text: string): TaskTextSecretKind | null =>
  findTaskTextSecrets(text)[0]?.kind ?? null

/** Похоже ли на пароль или ключ — см. описание модуля. */
export const taskTextHasSecret = (text: string): boolean => taskTextSecretKind(text) !== null

/**
 * Заменить найденные значения пометкой, не трогая окружающий текст. Нужна
 * второй линии чистки журнала трасс: «пароль Qwerty12» → «пароль [скрыто]».
 */
export const redactTaskTextSecrets = (text: string, replacement: string): string => {
  const matches = findTaskTextSecrets(text)
  if (matches.length === 0) return text
  let out = ""
  let cursor = 0
  for (const m of matches) {
    out += text.slice(cursor, m.start) + replacement
    cursor = m.end
  }
  return out + text.slice(cursor)
}
