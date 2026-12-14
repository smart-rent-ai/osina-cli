import { describe, expect, it } from "vitest"
import { noteHasSecret } from "./acceptance-rules.js"
import {
  findTaskTextSecrets,
  redactTaskTextSecrets,
  TASK_TEXT_SCAN_MAX_CHARS,
  taskTextHasSecret,
  taskTextSecretKind,
} from "./task-text-secret.js"

/**
 * УЗКИЙ ФИЛЬТР (`.omc/plans/test-creds.md`, С1): каждая строка таблицы
 * «Инженерного раздела» — в обе стороны, плюс корпус из кода, логов и ключей
 * i18n, на котором фильтр обязан молчать (критерий — не больше одного
 * срабатывания).
 *
 * Ключи с префиксом собираются из кусков: целиком они выглядели бы для
 * сканеров секретов настоящими, а это заглушки.
 */
const GHP = "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"
const SK_LIVE = "sk" + "_live_" + "51HabcdEFGhijkLMNop"
const SK_TEST = "sk" + "_test_" + "4eC39HqLyjWDarjtT1zdp7dc"
const PK_TEST = "pk" + "_test_" + "TYooMQauvdEDq54NiTphI7jx"
const AKIA = "AK" + "IA" + "IOSFODNN7EXAMPLE"
const JWT = "ey" + "JhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"

describe("таблица плана: что ловит узкий фильтр", () => {
  const positives: readonly [string, string, string][] = [
    ["почта и «пароль» словом", "войди как manager@shop.ru пароль Qwerty12", "password"],
    ["почта, разделитель, слово с буквой и цифрой", "manager@shop.ru / Qwerty12", "login_pair"],
    ["почта через двоеточие", "учётка manager@shop.ru:Qwerty12 для проверки", "login_pair"],
    ["«пароль:» и значение на следующей строке", "Логин: manager@shop.ru\nПароль:\nQwerty12", "password"],
    ["ключ GitHub", `вот токен ${GHP} для деплоя`, "key_prefix"],
    ["боевой ключ Stripe", `STRIPE=${SK_LIVE}`, "key_prefix"],
    ["тестовый ключ Stripe — тоже ловится", `ключ из README: ${SK_TEST}`, "key_prefix"],
    ["публичный тестовый ключ — тоже ловится", `pk: ${PK_TEST}`, "key_prefix"],
    ["ключ AWS", `aws ${AKIA}`, "key_prefix"],
    ["JWT", `Authorization: Bearer ${JWT}`, "jwt"],
    ["user:pass@host", "зайди на admin:S3cret@shop.ru", "url_credentials"],
    ["строка подключения к базе", "DATABASE_URL=postgres://app:Hunter22@db.shop.ru:5432/app", "url_credentials"],
    ["«password: …» с цифрой", "password: hunter2", "password"],
    ["«пароль менеджера: …»", "пароль менеджера: Qwerty12", "password"],
    ["«password is …»", "the password is hunter22", "password"],
    ["«пароль — …»", "пароль — Kotik2024!", "password"],
    ["«пароль: …» одними буквами в конце строки", "Логин admin, пароль: qwerty", "password"],
    ["JSON с паролем", '{"login":"manager","password":"Qwerty12"}', "password"],
    ["«пароль = …»", "пароль = 123456", "password"],
    ["слова между «пароль» и тире", "Пароль от тестового стенда — Kx9pLm22", "password"],
    ["значение сразу после «пароль», дальше тире", "Пароль Qwerty12 считаю раскрытым — смените его", "password"],
    ["значение, слова и короткое тире", "пароль Qwe12 от стенда - ok", "password"],
    ["password, значение и тире", "password hunter22 - use it", "password"],
    ["пароль в кавычках с пробелом", 'password: "my secret 12"', "password"],
    ["пароль в ёлочках с пробелом", "пароль: «Qwerty 12»", "password"],
    ["пустая строка между «пароль:» и значением", "Пароль:\n\nQwerty12", "password"],
  ]
  for (const [name, text, kind] of positives) {
    it(`ловит: ${name}`, () => {
      expect(taskTextSecretKind(text)).toBe(kind)
      expect(taskTextHasSecret(text)).toBe(true)
    })
  }
})

describe("таблица плана: что узкий фильтр пропускает, а фильтр заметок ловит", () => {
  const negatives: readonly [string, string, boolean][] = [
    // [название, текст, ловит ли фильтр заметок сегодня — колонка «сейчас»]
    ["значение — имя переменной окружения", "API key: process.env.STRIPE_KEY", true],
    ["значение — имя константы", "токен: GITHUB_TOKEN", true],
    ["значение — выражение", "token: res.data.token", true],
    ["значение — схема zod", "password: z.string().min(8)", true],
    ["«ключ» без известного префикса", "ключ: AC-1", true],
    ["«ключ» обычной речью", "Ключ: 5 минут", true],
    ["ключ i18n", "Добавь ключ i18n onboarding.title2", true],
    ["docker-образ по дайджесту", "образ node:22@sha256:abc123", true],
    ["номер карты", "карта 4276 3800 1234 5679", true],
    ["длинный токен без префикса", "id запроса Xk9fQ2mZr7TpL4vWb8NcYs3Hd1", true],
  ]
  for (const [name, text, notesToday] of negatives) {
    it(`пропускает: ${name}`, () => {
      expect(taskTextHasSecret(text)).toBe(false)
      expect(noteHasSecret(text)).toBe(notesToday)
    })
  }
})

describe("пограничные случаи формы «пароль …»", () => {
  const clean: readonly string[] = [
    "пароль не короче 8 символов",
    "Password: must contain digits",
    "password field is required",
    "поле password: string",
    "password?: string;",
    "password: required",
    "password: ${{ secrets.DB_PASSWORD }}",
    "password=$DB_PASS",
    "if (password === input) return",
    "const password = hashedPassword",
    "password: user.password,",
    "\"password\":\"***\"",
    "\"password\":\"[REDACTED]\"",
    "password hashing uses argon2id",
    "сбросить пароль через почту",
    "Пароль:\nсм. письмо от администратора",
    "pwd: /home/app",
    "версия пароля v2.1.0",
    'password: "must contain digits"',
    "Пароль:\n\nсм. письмо от администратора",
    "пароль от сайта - см. письмо",
  ]
  for (const text of clean) {
    it(`молчит: ${JSON.stringify(text)}`, () => expect(findTaskTextSecrets(text)).toEqual([]))
  }

  it("mailto: и почта в заголовке — не учётка", () => {
    expect(taskTextHasSecret("пиши на mailto:bob@shop.ru")).toBe(false)
    expect(taskTextHasSecret("cc:bob@shop.ru")).toBe(false)
  })

  it("строка подключения с одинаковыми именем и паролем (заготовка для разработки) — не учётка", () => {
    expect(taskTextHasSecret("postgres://postgres:postgres@localhost:5432/app")).toBe(false)
  })

  it("git-адрес по SSH — не учётка", () => {
    expect(taskTextHasSecret("git@github.com:org/repo1.git")).toBe(false)
  })
})

/**
 * КОРПУС С1: код, JSON-логи, ключи i18n, docker-образы, `process.env`,
 * схемы zod. Ни одного настоящего пароля здесь нет — значит, каждое
 * срабатывание ложное. Критерий плана: не больше одного на корпусе.
 */
const CORPUS: readonly string[] = [
  "const apiKey = process.env.OPENAI_API_KEY ?? ''",
  "export const env = z.object({ DATABASE_URL: z.string().url(), JWT_SECRET: z.string().min(32) })",
  "const schema = z.object({ email: z.string().email(), password: z.string().min(8).max(64) })",
  "type LoginForm = { email: string; password: string; remember?: boolean }",
  "await signIn({ email: form.email, password: form.password })",
  "if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new Unauthorized()",
  "res.cookie('token', session.token, { httpOnly: true, secure: true })",
  "headers: { Authorization: `Bearer ${token}` }",
  "const { data } = await axios.get(`${API_URL}/users/${id}`)",
  '{"level":"info","time":1727712345678,"msg":"request completed","reqId":"req-1a2b","responseTime":42}',
  '{"ts":"2026-10-06T12:31:08.123Z","level":"error","event":"login_failed","user":"manager@shop.ru","reason":"invalid_password"}',
  '{"timestamp":1696512345123,"traceId":"4bf92f3577b34da6a3ce929d0e0e4736","spanId":"00f067aa0ba902b7"}',
  '{"level":30,"time":1696512345999,"pid":4211,"hostname":"web-7d9f8","msg":"GET /api/health 200"}',
  "2026-10-06 12:30:01 ERROR [auth] password reset token expired for user_id=4821",
  "[12:30:05] WARN  token refresh failed: 401 Unauthorized (retry 2/3)",
  "Error: connect ECONNREFUSED 127.0.0.1:5432 at TCPConnectWrapper.onStreamRead",
  "t('onboarding.passwordHint'), t('auth.form.password.label'), t('errors.token_expired')",
  "\"auth.password.placeholder\": \"Введите пароль\",",
  "\"settings.apiKey.title\": \"API key\", \"settings.apiKey.hint\": \"Ключ хранится зашифрованным\"",
  "Добавь ключ i18n onboarding.title2 и onboarding.subtitle3",
  "FROM node:22-alpine@sha256:9f3c1a0e2b4d6f8a1c3e5b7d9f0a2c4e6b8d0f1a3c5e7b9d1f3a5c7e9b1d3f5a",
  "image: postgres:16.4@sha256:4ec37d2a07a0067f176fdcc9d4bb633a5724d2cc4f8b5e7d6b2c8a1b3d5e7f90",
  "docker pull ghcr.io/org/app:1.4.2 && docker run -p 8080:8080 ghcr.io/org/app:1.4.2",
  "services:\n  db:\n    image: postgres:16\n    environment:\n      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}",
  "env:\n  DATABASE_PASSWORD: ${{ secrets.DATABASE_PASSWORD }}\n  NODE_ENV: production",
  "Ключ: 5 минут на ответ, токен: GITHUB_TOKEN, API key: process.env.STRIPE_KEY",
  "ключ: AC-1 — критерий про корзину",
  "Сделай страницу смены пароля: старый пароль, новый пароль, повтор нового пароля",
  "Пароль должен быть не короче 8 символов и содержать цифру",
  "Добавь кнопку «Показать пароль» в форму входа",
  "При неверном пароле показать «Неверный логин или пароль» и не очищать поле email",
  "Напиши на support@shop.ru, если форма не отправляется",
  "Автор: Анна <anna@shop.ru>, ревьюер: bob@shop.ru",
  "git clone git@github.com:shop/storefront2.git && cd storefront2",
  "npm i jsonwebtoken@9.0.2 bcrypt@5.1.1 @types/bcrypt@5.0.2",
  "const hash = await argon2.hash(password, { type: argon2.argon2id })",
  "password hashing: sha256 → bcrypt",
  "Хеш пароля хранится в колонке password_hash (bcrypt, cost 12)",
  "SELECT id, email, password_hash FROM users WHERE email = $1",
  "UPDATE users SET password = crypt($2, gen_salt('bf')) WHERE id = $1",
  "curl -H 'Authorization: Bearer $TOKEN' https://api.shop.ru/v2/orders?limit=50",
  "redis://localhost:6379/0, amqp://rabbitmq:5672",
  "postgres://postgres:postgres@localhost:5432/shop_dev",
  "Ошибка в токенизаторе: token 'pwd' ожидался после 'cd'",
  "commit 3f2a9c1e8b7d6a5f4e3d2c1b0a9f8e7d6c5b4a3f\nAuthor: Dev <dev@shop.ru>",
  "Карточка заказа #48213: сумма 12 990 ₽, оплата картой ****4242",
  "Таймаут 30000ms на /api/checkout, retry=3, backoff=exponential",
  "uuid: 550e8400-e29b-41d4-a716-446655440000",
  "useEffect(() => { if (token) refresh(token) }, [token])",
  "password reset link expires in 24h — проверь письмо",
  "мне нужна форма регистрации: имя, email, пароль, подтверждение пароля",
  // Почта и разделитель в рабочей переписке — пометка, а не пароль.
  "user=bob@shop.ru / step2 login ok",
  "reviewer: anna@shop.ru: LGTM2",
  "QA: qa@shop.ru / sprint42",
]

describe("корпус С1: код, логи, i18n, docker", () => {
  it("в корпусе не меньше 40 текстов", () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(40)
  })

  it("срабатываний не больше одного", () => {
    const hits = CORPUS.filter((text) => taskTextHasSecret(text))
    expect(hits).toEqual([])
  })
})

describe("границы найденного значения и замена", () => {
  it("находит именно значение, а не слово «пароль»", () => {
    const text = "войди как manager@shop.ru пароль Qwerty12, проверь корзину"
    const [m] = findTaskTextSecrets(text)
    expect(m).toBeDefined()
    expect(text.slice(m!.start, m!.end)).toBe("Qwerty12")
  })

  it("замена трогает только значение", () => {
    expect(redactTaskTextSecrets("войди как manager@shop.ru пароль Qwerty12, проверь корзину", "[скрыто]")).toBe(
      "войди как manager@shop.ru пароль [скрыто], проверь корзину",
    )
    expect(redactTaskTextSecrets("manager@shop.ru / Qwerty12", "[скрыто]")).toBe("manager@shop.ru / [скрыто]")
    expect(redactTaskTextSecrets("Пароль:\nQwerty12\nдальше текст", "[скрыто]")).toBe(
      "Пароль:\n[скрыто]\nдальше текст",
    )
    expect(redactTaskTextSecrets("зайди на admin:S3cret@shop.ru", "[скрыто]")).toBe("зайди на admin:[скрыто]@shop.ru")
  })

  it("без находок текст возвращается как есть", () => {
    const text = "обычная задача без паролей"
    expect(redactTaskTextSecrets(text, "[скрыто]")).toBe(text)
  })

  it("несколько значений в одном тексте заменяются все", () => {
    expect(
      redactTaskTextSecrets(`пароль Qwerty12\nтокен ${GHP}`, "[скрыто]"),
    ).toBe("пароль [скрыто]\nтокен [скрыто]")
  })

  it("хвостовая пунктуация скрывается вместе со значением", () => {
    expect(redactTaskTextSecrets("password: Pa55w0rd!?", "[скрыто]")).toBe("password: [скрыто]")
    expect(redactTaskTextSecrets("пароль: Qwerty12! дальше", "[скрыто]")).toBe("пароль: [скрыто] дальше")
  })

  it("пароль в кавычках с пробелом скрывается до закрывающей кавычки", () => {
    expect(redactTaskTextSecrets('password: "my secret 12" ok', "[скрыто]")).toBe('password: "[скрыто]" ok')
    expect(redactTaskTextSecrets("пароль: «Qwerty 12»", "[скрыто]")).toBe("пароль: «[скрыто]»")
  })

  it("значение сразу после «пароль» скрывается, даже если дальше в строке тире", () => {
    expect(redactTaskTextSecrets("Пароль Qwerty12 считаю раскрытым — смените его", "[скрыто]")).toBe(
      "Пароль [скрыто] считаю раскрытым — смените его",
    )
  })

  it("запятая внутри значения не обрывает его, запятая с пробелом — обрывает", () => {
    expect(redactTaskTextSecrets("пароль: abc,def12", "[скрыто]")).toBe("пароль: [скрыто]")
    expect(redactTaskTextSecrets("пароль Qwerty12, проверь", "[скрыто]")).toBe("пароль [скрыто], проверь")
  })

  it("пустая строка между «пароль:» и значением не мешает", () => {
    expect(redactTaskTextSecrets("Пароль:\n\nQwerty12\nдальше", "[скрыто]")).toBe("Пароль:\n\n[скрыто]\nдальше")
    expect(redactTaskTextSecrets("Пароль:\r\n  \r\nQwerty12\r\n", "[скрыто]")).toBe("Пароль:\r\n  \r\n[скрыто]\r\n")
  })

  it("текст сверх потолка не проверяется", () => {
    const head = "а".repeat(TASK_TEXT_SCAN_MAX_CHARS)
    expect(taskTextHasSecret(`${head} пароль Qwerty12`)).toBe(false)
    expect(taskTextHasSecret(`пароль Qwerty12 ${head}`)).toBe(true)
  })
})

/**
 * ЦЕНА ФИЛЬТРА (ревью безопасности, М-1): 256 тысяч знаков любого вида — не
 * дольше сотни миллисекунд на разработческой машине. Порог в тесте взят с
 * запасом на медленную машину CI; цель плана — ≤ 100 мс, замер — в отчёте PR.
 */
describe("цена фильтра на длинном тексте", () => {
  const n = TASK_TEXT_SCAN_MAX_CHARS
  const inputs: readonly [string, string][] = [
    ["пустые строки", "\n".repeat(n)],
    ["короткие строки", "a\n".repeat(n / 2)],
    ["«password:» и значение построчно", "password:\nabc1\n".repeat(Math.floor(n / 15))],
    ["«пароль Qwe1» в одну строку", "пароль Qwe1 ".repeat(Math.floor(n / 12))],
    ["почты в одну строку", "a@b.ru / x ".repeat(Math.floor(n / 11))],
    ["открытые кавычки после «password:»", 'password: "abc '.repeat(Math.floor(n / 15))],
    ["«пароль:» построчно", "пароль:\n".repeat(Math.floor(n / 8))],
    ["«пароль - » в одну строку", "пароль - ".repeat(Math.floor(n / 9))],
  ]
  for (const [name, text] of inputs) {
    it(`${name}: быстро`, () => {
      findTaskTextSecrets(text)
      const t0 = performance.now()
      findTaskTextSecrets(text)
      expect(performance.now() - t0).toBeLessThan(500)
    })
  }
})
