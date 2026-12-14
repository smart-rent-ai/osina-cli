import { Schema } from "effect"

/**
 * ШАГ «ПРИЁМКА», ВАРИАНТ Б — «ВАШЕ ПРЕВЬЮ НА КАЖДЫЙ PR»
 * (`.omc/plans/acceptance-mode.md` §1.2–§1.4, §3.1, §4 С4).
 *
 * Для читателя-аналитика. Хостинг заказчика (Vercel, Netlify) сам выкладывает
 * каждую ветку по своей ссылке. Чтобы наш браузер мог ходить туда вместо
 * нашего превью, человек отвечает на панели «Приёмка» на несколько вопросов:
 * - работает ли превью с настоящими данными клиентов — «да / не знаю»
 *   закрывает вариант Б: мы не можем проверить, к какой базе подключено
 *   чужое превью, и полагаемся на ответ человека;
 * - адрес боевого сайта (туда наш браузер не ходит никогда) или «боевого
 *   сайта пока нет»;
 * - что нужно, чтобы открыть превью: ничего, ключ обхода защиты Vercel или
 *   пароль на сайт. Сами значения хранятся в «Доступах» проекта, здесь —
 *   только ИМЕНА доступов.
 *
 * Ответы живут в разделе паспорта «Приёмка» (`payload.acceptance`). Проверка
 * варианта берёт их оттуда и запоминает отпечаток: подтвердить вариант можно,
 * только пока ответы не менялись после успешной проверки.
 */

/** Имя доступа проекта — та же форма, что у «Доступов». */
const CredentialName = Schema.String.pipe(Schema.pattern(/^[A-Z0-9_]{1,64}$/))

/** Где искать выкладку PR на GitHub: выкладки (`deployments`, так пишет
 * Vercel) или статусы коммита (`statuses`, так пишет Netlify). Не задано —
 * смотрим оба. */
export const PreviewSource = Schema.Literal("github_deployment", "commit_status")
export type PreviewSource = typeof PreviewSource.Type

/** Ответ на вопрос о данных превью: «свои тестовые» или «настоящие / не
 * знаю». Второй ответ закрывает вариант Б. Третий — только у варианта В
 * («тестовое окружение после вливания»): «есть настоящие, проверяем под
 * отдельной учёткой» (`isolated`); он принимается лишь вместе с учёткой для
 * проверок (`access.testAccountCredential`). */
export const PreviewData = Schema.Literal("test", "real_or_unknown", "isolated")
export type PreviewData = typeof PreviewData.Type

/** Имя хоста: латиница, цифры, дефисы, точки, домен верхнего уровня буквами.
 * Без схемы, порта и пути. */
const HOST_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/** Доступы, которыми открывается превью, — ИМЕНА из «Доступов» проекта. */
export const ProfileAcceptanceAccess = Schema.Struct({
  /** Ключ обхода защиты Vercel («Protection Bypass for Automation»). */
  bypassCredential: Schema.optional(CredentialName),
  /** Пароль на сайт (HTTP basic auth); значение — «логин:пароль». */
  basicAuthCredential: Schema.optional(CredentialName),
  /** Вариант В: отдельная учётка для проверок — обычный пользователь сайта
   * заказчика, заведённый только для нас; значение — «почта:пароль». Вход
   * делает наш браузер формой входа ДО проверки, в отдельном окне без записи
   * экрана (`launch-env.ts`). */
  testAccountCredential: Schema.optional(CredentialName),
  /** Вариант В: путь страницы входа на сайте (по умолчанию `/login`). */
  loginPath: Schema.optional(Schema.String.pipe(Schema.pattern(/^\/[^\s?#]{0,199}$/))),
})
export type ProfileAcceptanceAccess = typeof ProfileAcceptanceAccess.Type

/** Адрес API сайта: только `https://хост` (без пути, порта и логина). */
export const API_ORIGIN_PATTERN = /^https:\/\/(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/** Файл workflow выкладки, названный человеком: имя `*.yml|yaml`, можно с
 * папкой `.github/workflows/`. */
export const DEPLOY_WORKFLOW_PATTERN = /^(\.github\/workflows\/)?[\w.-]+\.ya?ml$/

/** Полный путь файла workflow выкладки из ответа человека. */
export const deployWorkflowPath = (name: string): string =>
  name.startsWith(".github/workflows/") ? name : `.github/workflows/${name}`

/**
 * РАЗДЕЛ ПАСПОРТА «ПРИЁМКА» — параметры варианта Б
 * (`.omc/plans/acceptance-mode.md` §3.1, `ProfileAcceptance`).
 */
export const ProfileAcceptance = Schema.Struct({
  previewData: Schema.optional(PreviewData),
  source: Schema.optional(PreviewSource),
  /** Имя окружения выкладки (например «Preview»), если их несколько. */
  environment: Schema.optional(Schema.String.pipe(Schema.minLength(1), Schema.maxLength(100))),
  /** Имя статуса коммита (например «netlify/site/deploy-preview»). */
  statusContext: Schema.optional(Schema.String.pipe(Schema.minLength(1), Schema.maxLength(200))),
  /** Хост боевого сайта: туда наш браузер не ходит никогда. */
  productionHost: Schema.optional(Schema.String.pipe(Schema.pattern(HOST_PATTERN))),
  /** «Боевого сайта пока нет» — осознанный ответ вместо адреса. */
  noProduction: Schema.optional(Schema.Literal(true)),
  access: Schema.optional(ProfileAcceptanceAccess),
  /** Вариант В: адрес тестового окружения (staging) — постоянный сайт, куда
   * CI заказчика выкладывает ветку, в которую система вливает работу. */
  stagingUrl: Schema.optional(Schema.String.pipe(Schema.minLength(1), Schema.maxLength(500))),
  /** Вариант В: сколько ждать выкладку версии с задачей, минут (10–1440).
   * Не задано — умолчание стенда (`stagingWaitDefault`). */
  stagingWaitMinutes: Schema.optional(
    Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(10), Schema.lessThanOrEqualTo(1440)),
  ),
  /** Вариант В: файл workflow, которым выкатывается staging, — если система
   * не нашла его в коде сама (`deploy-stage.yml` или
   * `.github/workflows/deploy-stage.yml`). */
  deployWorkflow: Schema.optional(Schema.String.pipe(Schema.pattern(DEPLOY_WORKFLOW_PATTERN))),
  /** Вариант В: «staging выкладывает внешний хостинг» (Vercel, Netlify…) —
   * версией считаются только выкладки не от `github-actions[bot]`. */
  externalHosting: Schema.optional(Schema.Literal(true)),
  /** Вариант В: пути сайта, куда браузер проверки не уходит никогда
   * (настройки учётки, выход). Не задано — {@link DEFAULT_FORBIDDEN_PATHS}. */
  forbiddenPaths: Schema.optional(
    Schema.Array(Schema.String.pipe(Schema.pattern(/^\/[^\s?#]{0,199}$/))).pipe(Schema.maxItems(20)),
  ),
  /** Вариант В: другие адреса того же сайта, куда он ходит за данными (API на
   * своём адресе, `https://api.shop.test`). Запрещённые пути (выход, смена
   * пароля учётки) действуют и на них — иначе страница вышла бы из учётки
   * запросом к API мимо запрета. Только источники `https://хост`. */
  apiOrigins: Schema.optional(Schema.Array(Schema.String.pipe(Schema.pattern(API_ORIGIN_PATTERN))).pipe(Schema.maxItems(10))),
})
export type ProfileAcceptance = typeof ProfileAcceptance.Type

/**
 * ЧЕРНОВИК ПОЛЕЙ КАРТОЧКИ «ПРИЁМКА» ОТ РОЛИ ОНБОРДИНГА
 * (`.omc/plans/acceptance-chat-fill.md`, срез С1).
 *
 * Для читателя-аналитика. Человек рассказывает роли своими словами, где и как
 * проверять работу («тестовое окружение https://…, раскатывает CI по main,
 * вливаю сам»), а роль раскладывает услышанное по полям карточки. Это только
 * ПРЕДЛОЖЕНИЕ: оно лежит отдельно от сохранённых ответов раздела «Приёмка» и
 * ничего не меняет, пока человек не нажмёт на карточке «Проверить» и не
 * подтвердит вариант. Запись прямо в раздел сделала бы уже пройденную
 * проверку недействительной без ведома человека.
 *
 * Поля — подмножество раздела {@link ProfileAcceptance} с теми же
 * ограничениями (схемы полей взяты оттуда, а не переписаны), плюс выбранный
 * вариант. Доступы — только ИМЕНА записей «Доступов»; значения в черновик
 * не попадают никогда.
 *
 * «Кто вливает» и «сколько ждать выкладку» сюда больше не входят
 * (`.omc/plans/onboarding-min.md` С4, ревью Sec L-2): это настройки всего
 * проекта, их меняет только человек в настройках проекта. Роль, приславшая
 * эти поля, получает громкий отказ конверта; старые черновики с ними
 * читаются без них ({@link LEGACY_FORM_DRAFT_KEYS}).
 */
export const AcceptanceFormDraft = Schema.Struct({
  /** Какой способ проверки человек назвал в разговоре или выбрал в форме. */
  variant: Schema.optional(Schema.Literal("ours", "their_pr", "staging", "none", "self_check")),
  /** Кто записал `variant` (`.omc/plans/onboarding-min.md` С3, М-8): `human` —
   * человек выбрал ответ в форме (ручка `PUT /acceptance/way-draft`); нет
   * метки (или `role`) — роль записала со слов человека. Экран не подписывает
   * выбор человека «предложено ролью». Роль это поле не присылает; её запись
   * с вариантом метку снимает. Сервер пишет только `human`: старый сервер
   * после отката PR черновик с меткой не прочтёт, и так задет только выбор,
   * сделанный в форме, а не поля роли. */
  variantBy: Schema.optional(Schema.Literal("human", "role")),
  stagingUrl: ProfileAcceptance.fields.stagingUrl,
  environment: ProfileAcceptance.fields.environment,
  deployWorkflow: ProfileAcceptance.fields.deployWorkflow,
  externalHosting: ProfileAcceptance.fields.externalHosting,
  previewData: ProfileAcceptance.fields.previewData,
  productionHost: ProfileAcceptance.fields.productionHost,
  noProduction: ProfileAcceptance.fields.noProduction,
  access: ProfileAcceptance.fields.access,
  apiOrigins: ProfileAcceptance.fields.apiOrigins,
})
export type AcceptanceFormDraft = typeof AcceptanceFormDraft.Type

/** Поля, которые черновики до среза С4 могли содержать: при чтении они
 * отбрасываются, а не делают черновик нечитаемым. */
export const LEGACY_FORM_DRAFT_KEYS = ["mergeAt", "stagingWaitMinutes"] as const

/**
 * Каноническая строка черновика полей: ключи по алфавиту на всех уровнях.
 * Нужна, чтобы «Проверить» очищало ровно тот черновик, который человек видел
 * на карточке: сервер сравнивает строку увиденного с тем, что лежит в колонке
 * сейчас, и черновик, дописанный ролью после открытия карточки, не теряется.
 */
export const acceptanceFormDraftCanonical = (draft: AcceptanceFormDraft): string => {
  const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted)
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, sorted(Reflect.get(value, k))]),
      )
    }
    return value
  }
  return JSON.stringify(sorted(draft))
}

/**
 * ПУТИ, КУДА БРАУЗЕР ПРОВЕРКИ НЕ ХОДИТ (вариант В, `.omc/plans/acceptance-staging.md`
 * §3.8): настройки учётки, служебные страницы и выход. Учётка для проверок —
 * обычный пользователь сайта заказчика: сменить на ней пароль или выйти
 * значило бы сломать все следующие проверки. Уход всей страницы на такой путь
 * прерывается привратником, шаг сценария `goto` на него отвергается.
 */
export const DEFAULT_FORBIDDEN_PATHS: readonly string[] = [
  "/settings",
  "/admin",
  "/logout",
  "/signout",
  "/sign-out",
  "/auth/logout",
  // Те же действия через API одностраничного приложения: выход, смена
  // пароля, админка (у self-dev-ai — `/api/auth/logout`, `/api/auth/password`,
  // `/api/admin/*`).
  "/api/auth/logout",
  "/api/auth/password",
  "/api/logout",
  "/api/admin",
]

/**
 * Путь запроса в каноническом виде: без запроса и якоря, с раскрытыми `%xx`
 * (`/%73ettings` — это `/settings`), со схлопнутыми `//`, `.` и `..`. Раскрытие
 * повторяется, пока путь меняется (двойное кодирование), но не больше трёх раз.
 * На каждом шаге после раскрытия `\` становится `/` (`/%5Csettings`), а
 * параметры сегмента `;…` отрезаются (`/settings;x` — это `/settings` для
 * серверов, понимающих такие параметры).
 */
export const canonicalPath = (path: string): string => {
  let current = (path.split(/[?#]/)[0] ?? "").replace(/\\/g, "/")
  for (let i = 0; i < 3; i += 1) {
    let decoded = current
    try {
      decoded = decodeURIComponent(current)
    } catch {
      decoded = current
    }
    const flat = decoded.replace(/\\/g, "/").replace(/;[^/]*/g, "")
    const normal = new URL(flat.replace(/\/{2,}/g, "/"), "https://x.invalid").pathname
    if (normal === current) break
    current = normal
  }
  return current
}

/**
 * ДЕЙСТВИЯ СТЕНДА, КОТОРЫЕ БРАУЗЕР ПРОВЕРКИ НЕ СОВЕРШАЕТ НИКОГДА (вариант В,
 * свой стенд — self-dev-ai проверяет сам себя, §11 п. 4). Для
 * читателя-аналитика: охота ходит по экранам демо-проекта учёткой QA-бота и
 * могла бы нажать решение гейта, влить PR, остановить ход, удалить задачу или
 * сменить ключи учётки. Рамка задания это запрещает, а здесь — жёсткий запрет
 * запросов: такие запросы к сайту обрываются привратником. Запись «МЕТОД
 * путь», `*` — один любой сегмент пути (идентификатор); запись без метода —
 * путь закрыт для любого метода.
 *
 * ТОЛЬКО ДЛЯ СВОЕГО СТЕНДА: набор добавляется к запретам варианта В, лишь
 * когда площадка распознана как стенд self-dev-ai (адрес стенда или ответ
 * `/api/health` с `SELF_DEV_STAND_SERVICE`). У заказчика удаление и
 * отмена на его сайте — обычные проверяемые действия. Цена: стенд, который
 * не распознан (адрес другой и `/api/health` не ответил), этих запретов не
 * получает — остаётся рамка задания.
 */
export const STAND_ACTION_FORBIDDEN_PATHS: readonly string[] = [
  // Ключи учётки для проверок — подписка Claude, ключ GitHub и SSH-ключ
  // GitHub. Закрыта только ЗАПИСЬ (сменить, удалить, сгенерировать,
  // проверить — `PUT`/`DELETE`/`POST`/`PATCH`, вложенные пути вроде
  // `POST …/github-ssh-key/generate` тоже). Чтение статуса (`GET`) открыто:
  // главная страница стенда спрашивает «ключ задан?» при каждом открытии, а
  // ответ — только «задан/нет», дата и логин, без значения ключа. Закрытое
  // чтение давало в консоли `ERR_BLOCKED_BY_CLIENT`, и QA принимал его за
  // сломанный браузер.
  ...["/api/me/claude-token", "/api/me/github-token", "/api/me/github-ssh-key"].flatMap((path) =>
    ["PUT", "DELETE", "POST", "PATCH"].map((method) => `${method} ${path}`),
  ),
  "POST /api/contracts/*/approve",
  "POST /api/contracts/*/request-changes",
  "POST /api/pull-requests/*/gate",
  "POST /api/pull-requests/*/merge",
  "POST /api/tasks/*/gate",
  "POST /api/tasks/*/external-wait/cancel",
  "POST /api/runs/*/cancel",
  "DELETE /api/tasks/*",
  "DELETE /api/runs/*",
  "DELETE /api/projects/*",
  // Паспорт проекта: сохранение черновика сбрасывает «подтверждён», и проект
  // перестаёт принимать задачи (стенд 15.10: QA нажал «Сохранить черновик»).
  "PUT /api/projects/*/profile",
  "POST /api/projects/*/profile/confirm",
]

/** Путь запрещённый, если совпадает с запретом или лежит под ним
 * (`/settings` закрывает `/settings/password`, но не `/settingsx`). Путь
 * сравнивается в каноническом виде ({@link canonicalPath}). Запрет вида
 * «МЕТОД путь» действует только на этот метод (`method`, по умолчанию `GET` —
 * переход страницы); `*` в запрете — один любой сегмент. */
export const isForbiddenPath = (path: string, forbidden: readonly string[], method = "GET"): boolean => {
  const clean = (p: string): string => (p.length > 1 ? p.replace(/\/+$/, "") : p).toLowerCase()
  const target = clean(canonicalPath(path))
  const targetSegments = target.split("/")
  return forbidden.some((raw) => {
    const withMethod = /^([A-Za-z]+)\s+(\S+)$/.exec(raw.trim())
    if (withMethod !== null && (withMethod[1] ?? "").toUpperCase() !== method.toUpperCase()) return false
    const f = clean(withMethod === null ? raw : (withMethod[2] ?? ""))
    if (f === "" || f === "/") return false
    if (!f.includes("*")) return target === f || target.startsWith(`${f}/`)
    const segments = f.split("/")
    return (
      segments.length <= targetSegments.length &&
      segments.every((seg, i) => seg === "*" ? (targetSegments[i] ?? "") !== "" : seg === targetSegments[i])
    )
  })
}

/**
 * Привести введённый человеком боевой адрес к хосту: «https://Shop.com/cart»,
 * «shop.com» и «www.shop.com.» дают «shop.com»/«www.shop.com». `null` —
 * это не адрес сайта (пусто, IP-адрес, одно слово без точки).
 */
export const normalizeProductionHost = (input: string): string | null => {
  const raw = input.trim()
  if (raw === "") return null
  let host: string
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`).hostname
  } catch {
    return null
  }
  const clean = host.toLowerCase().replace(/\.$/, "")
  return HOST_PATTERN.test(clean) ? clean : null
}

/**
 * Ведёт ли хост на боевой сайт: сам боевой хост, его поддомены и форма с
 * `www.` (боевой «www.shop.com» закрывает и «shop.com», и «api.shop.com»).
 * Одно правило для привратника и для выбора выкладки.
 */
export const isProductionHost = (host: string, productionHost: string | null | undefined): boolean => {
  if (productionHost === null || productionHost === undefined || productionHost === "") return false
  const clean = (h: string): string => h.toLowerCase().replace(/\.$/, "")
  const base = clean(productionHost).replace(/^www\./, "")
  const h = clean(host)
  return h === base || h.endsWith(`.${base}`)
}

/** Почему по разделу нельзя начинать проверку Б. */
export type AcceptanceFormRefusal =
  /** Данные превью настоящие или неизвестны — Б не подходит. */
  | "real_data"
  /** На вопрос о данных превью ещё не ответили. */
  | "data_unanswered"
  /** Нет ни боевого адреса, ни «боевого сайта пока нет». */
  | "production_missing"

/** Можно ли начинать проверку Б по этим ответам. Одно правило на сервер и
 * экран. */
export const acceptanceFormRefusal = (form: ProfileAcceptance | null): AcceptanceFormRefusal | null => {
  if (form === null || form.previewData === undefined) return "data_unanswered"
  if (form.previewData !== "test") return "real_data"
  if (form.productionHost === undefined && form.noProduction !== true) return "production_missing"
  return null
}

/**
 * Каноническая строка ответов варианта Б — основа отпечатка `form_hash`.
 * Ключи по алфавиту, пустое выброшено: одинаковые по смыслу ответы дают одну
 * строку. Черновик указаний сюда не входит (он хранится отдельно), поэтому его
 * запись пройденную проверку Б не сбрасывает. Ожидание выкладки тоже не
 * входит (`onboarding-min.md` С4): оно меняется в настройках проекта и не
 * должно гасить «Да, это наше тестовое окружение» у удачной проверки.
 */
export const acceptanceFormCanonical = (form: ProfileAcceptance): string => {
  const access = form.access ?? {}
  const parts: Record<string, string> = {}
  const put = (key: string, value: string | undefined): void => {
    if (value !== undefined && value !== "") parts[key] = value
  }
  put("access.basicAuthCredential", access.basicAuthCredential)
  put("access.bypassCredential", access.bypassCredential)
  put("access.loginPath", access.loginPath)
  put("access.testAccountCredential", access.testAccountCredential)
  put("apiOrigins", form.apiOrigins === undefined ? undefined : form.apiOrigins.join("\n"))
  put("deployWorkflow", form.deployWorkflow)
  put("environment", form.environment)
  put("externalHosting", form.externalHosting === true ? "true" : undefined)
  put("forbiddenPaths", form.forbiddenPaths === undefined ? undefined : form.forbiddenPaths.join("\n"))
  put("noProduction", form.noProduction === true ? "true" : undefined)
  put("previewData", form.previewData)
  put("productionHost", form.productionHost)
  put("source", form.source)
  put("stagingUrl", form.stagingUrl)
  put("statusContext", form.statusContext)
  return JSON.stringify(Object.keys(parts).sort().map((k) => [k, parts[k]]))
}

/**
 * ИСХОД ПРОВЕРКИ ВАРИАНТА Б (`.omc/plans/acceptance-mode.md` §1.4, §3.6).
 *
 * - `found` — нашли PR с выкладкой, наш браузер её открыл, версия выкладки —
 *   последний коммит PR на GitHub; есть снимок экрана;
 * - `no_previews` — ни у одного открытого PR нет готовой выкладки: откройте
 *   любой PR, дождитесь превью и проверьте снова;
 * - `no_github` / `no_key` / `github_error` / `token_scope` — GitHub не
 *   прочитан (нет репозитория, ключа, ответа или прав на выкладки);
 * - `deployment_failed` / `deployment_skipped` — выкладка упала / хостинг её
 *   пропустил;
 * - `merge_commit_build` — хостинг собрал коммит слияния, а не сам PR;
 * - `production_refused` — выкладка ведёт на боевой сайт: туда не ходим;
 * - `unsafe_target` — адрес ведёт не по https, не на стандартный порт, во
 *   внутреннюю сеть или на машину стенда;
 * - `version_mismatch` — пока проверяли, в PR появился новый коммит;
 * - `unreachable` / `auth_failed` — превью не открылось / не пустили;
 * - `access_unreadable` — доступ не прочитан (нет значения, не тот вид);
 * - `browser_unavailable` — на стенде нет браузера;
 * - `screenshot_failed` — превью открылось, но снимок экрана не снялся: без
 *   снимка человеку нечем убедиться, что это его проект, — не засчитано;
 * - `interrupted` — проверку прервал перезапуск сервера.
 */
export const TheirPrOutcome = Schema.Literal(
  "found",
  "no_previews",
  "no_github",
  "no_key",
  "github_error",
  "token_scope",
  "deployment_failed",
  "deployment_skipped",
  "merge_commit_build",
  "production_refused",
  "unsafe_target",
  "version_mismatch",
  "unreachable",
  "auth_failed",
  "access_unreadable",
  "browser_unavailable",
  "screenshot_failed",
  "interrupted",
)
export type TheirPrOutcome = typeof TheirPrOutcome.Type

/** Автор PR, на котором прошла проверка: наш бот или человек. */
export const PreviewPrAuthor = Schema.Literal("ours", "human")
export type PreviewPrAuthor = typeof PreviewPrAuthor.Type

/**
 * ОСТАНОВКА ПРОВЕРКИ НА ПРЕВЬЮ ЗАКАЗЧИКА (`.omc/plans/acceptance-mode.md` §1.5,
 * §3.6, срез С5).
 *
 * Для читателя-аналитика. У проекта с вариантом Б проверка (охота QA или
 * автотесты AQA) идёт по превью PR на хостинге заказчика. Если превью нет, оно
 * не открылось или на нём не та версия кода, проверка останавливается с
 * названной причиной: в ленте — одна карточка «дело на вашей стороне» и кнопка
 * «Повторить проверку». Задача Разработчику не ставится, проект сломанным не
 * считается, и сама система проверку не повторяет.
 *
 * Причины делятся на две стороны — только чтобы честно подписать карточку:
 * - «на вашей стороне» (`EXTERNAL_SIDE_CODES`): выкладки нет или она упала,
 *   хостинг пропустил сборку, собрал коммит слияния, на превью не та версия,
 *   превью не открылось, не пустили, адрес ведёт на боевой сайт или во
 *   внутреннюю сеть, у ключа GitHub нет прав на выкладки;
 * - «на нашей стороне»: параметры варианта Б или доступ не прочитались, PR ещё
 *   не опубликован (или в нём нет последнего коммита задачи), GitHub не ответил
 *   (или у проекта нет ключа), ожидание выкладки прервал перезапуск сервера
 *   (`interrupted`) или проверку остановили до итога (`cancelled`: кнопка
 *   «Остановить» или сбой посреди подъёма).
 */
export const EXTERNAL_SIDE_CODES = [
  "no_deployment",
  // Вариант В (`.omc/plans/acceptance-staging.md` §3.1): выкладка версии с
  // задачей не пришла до потолка; тестовое окружение не открывается или
  // отвечает ошибками; вливание откатили; вливание не раскатывается (правка
  // вне путей выкладки).
  "staging_not_updated",
  "staging_broken",
  "staging_reverted",
  "no_deploy_expected",
  "deployment_failed",
  "deployment_skipped",
  "version_mismatch",
  "merge_commit_build",
  "unreachable",
  "auth_failed",
  "production_refused",
  "unsafe_target",
  "token_scope",
  // Вариант В, свой стенд: учётка для проверок — администратор. Подъём
  // проверки роль больше не смотрит (ALL-59), код остаётся ради карточек
  // прежних остановок и отказа при НАСТРОЙКЕ приёмки (`staging-check.ts`).
  "account_privileged",
] as const
export type ExternalSideCode = (typeof EXTERNAL_SIDE_CODES)[number]

export const OUR_SIDE_STOP_CODES = [
  "plan_unreadable",
  "access_unreadable",
  "pr_not_published",
  "github_unreadable",
  "interrupted",
  "cancelled",
  // Вариант В: код задачи так и не влили до потолка ожидания.
  "not_merged",
  // Вариант В: версия с задачей готова, а запустить проверку не удалось до
  // потолка ожидания (потолок расходов, нет ключа роли…) — причина в `detail`.
  "start_refused",
  // «Настройте, где проверять» (план «Manual QA и AQA как два агента», срез 6):
  // новому кругу негде проверять, задача стоит до сохранения настроек.
  // `setup_resuming` — промежуточная отметка «проверка запускается» между
  // сохранением настроек и стартом.
  "setup_required",
  "setup_resuming",
  // Автотесты AQA ждут команду запуска тестов (план «Manual QA и AQA как два
  // агента», срез 2а): карточка «Не знаю, как запустить тесты», сохранение
  // команды стартует AQA само. `aqa_resuming` — промежуточная отметка «проверка
  // запускается» между сохранением команды и стартом.
  "aqa_no_test_command",
  "aqa_resuming",
] as const
export type OurSideStopCode = (typeof OUR_SIDE_STOP_CODES)[number]

export type ExternalStopCode = ExternalSideCode | OurSideStopCode

export const isExternalSideCode = (value: string): value is ExternalSideCode =>
  (EXTERNAL_SIDE_CODES as readonly string[]).includes(value)

/**
 * ГДЕ ПРОВЕРЯЛИ НА ПРЕВЬЮ ЗАКАЗЧИКА — адрес выкладки PR, её версия (последний
 * коммит PR, прочитанный с GitHub) и номер PR. Показывается на Гейте 4: «вот
 * превью именно этой версии».
 */
export const AcceptanceTarget = Schema.Struct({
  url: Schema.String,
  sha: Schema.String,
  pr: Schema.NullOr(Schema.Number),
})
export type AcceptanceTarget = typeof AcceptanceTarget.Type
