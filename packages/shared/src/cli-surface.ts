/**
 * ТАБЛИЦА ДЕЙСТВИЙ OSINA CLI — «таблица равенства» (ALL-73, срез С0).
 *
 * Для читателя-аналитика. Здесь перечислено ВСЁ, что сервер умеет делать по
 * запросу человека, — каждая ручка `/api`, без исключений. Про каждую сказано:
 *  - можно ли сделать это через личный ключ доступа (программу `osina`) и
 *    какой уровень ключа для этого нужен: «чтение», «работа», «настройки»
 *    или «решения» (решение заказчика 09.12: прежний «полный» разделён на два);
 *  - решение ли это человека — то, чего система ждёт именно от него по
 *    конкретной задаче или проекту (гейт, одобрение команды на сервере,
 *    продление потолка расходов, «Проект работает»). Такие действия ключ
 *    делает только с правом «решения»;
 *  - меняет ли действие, КТО решает или проверяет на будущее (правила
 *    приёмки, автотесты, агенты, модели ролей). Это право «настройки»;
 *  - если через ключ нельзя — почему: «только веб» (закрытый список причин) или
 *    «никогда через ключ» (опасно для учётной записи или администрирования).
 *
 * Из этой таблицы читают сервер (права ключа, срез С1а), программа `osina`
 * (команды и справка, срез С2) и страж равенства
 * (`packages/server/src/cli-surface-guard.test.ts`). Новая ручка сервера без
 * строки здесь роняет страж: равенство веба и CLI держит машина, а не память.
 *
 * С среза С1а таблицу читает сервер — прослойка прав ключа, и только при
 * включённом рычаге `OSINA_CLI` (по умолчанию выключен); исполнимые условия по
 * телу — рядом, в `cli-key-rules.ts`. Веб её не читает. Принципы — `docs/osina-cli.md`,
 * перечень операций веба — `docs/osina-cli-web-operations.md`, план —
 * `docs/adr/all-73/plan.md`.
 *
 * ПРАВИЛО ДЛЯ ИНЖЕНЕРА. Отметка «решение человека» (`humanDecision`) — поле
 * без умолчания: либо `"yes"`, либо `{ no: "<почему нет>" }`. Строка с
 * `"yes"` по типу допускает только уровень `"decisions"`, строка с
 * `changesWhoDecides: true` — только `"settings"` или `"decisions"`: ошибиться
 * можно лишь осознанно, и тогда поймает страж.
 */

/**
 * УРОВНИ КЛЮЧА (решение заказчика 09.12: «полный» разделён). Одно и то же
 * слово значит и «что есть у ключа», и «что нужно действию».
 *  - `read` — чтение своего;
 *  - `work` — чтение + работа (поставить задачу, написать в ленту, повторить);
 *  - `settings` — работа + настройки проекта и подключения (правила приёмки,
 *    программы и репозитории, автотесты, агенты, модели ролей, секреты,
 *    обзоры администратора). Решений на гейтах НЕ принимает;
 *  - `decisions` — работа + решения человека (гейты 1–4, вливание, ответы
 *    проверки, одобрение команд на сервере, продление потолка, обход Гейта 1).
 *    Настроек НЕ меняет;
 *  - `settings+decisions` — оба права (галочка «также разрешить настройки» у
 *    «решений» при выпуске). Действию это нужно одно: удалить проект целиком.
 * Вложенность не строгая: `read` ⊂ `work` ⊂ `settings`, `work` ⊂ `decisions`,
 * а `settings` и `decisions` друг друга не включают. Ключ подходит действию,
 * если у ключа есть ВСЕ права, которые нужны действию (`cliLevelCovers`).
 * Имя `settings`, а не `admin`: это не администратор сервера — обзоры
 * администратора ключ видит только у человека-администратора.
 */
export type CliLevel = "read" | "work" | "settings" | "decisions" | "settings+decisions"

/** Отдельные права, из которых сложен уровень. */
export type CliRight = "read" | "work" | "settings" | "decisions"

/** Все уровни — в порядке показа человеку. */
export const CLI_LEVELS: readonly CliLevel[] = ["read", "work", "settings", "decisions", "settings+decisions"]

/** Права каждого уровня. */
export const CLI_LEVEL_RIGHTS: Readonly<Record<CliLevel, readonly CliRight[]>> = {
  read: ["read"],
  work: ["read", "work"],
  settings: ["read", "work", "settings"],
  decisions: ["read", "work", "decisions"],
  "settings+decisions": ["read", "work", "settings", "decisions"],
}

/** Хватает ли ключу `have` прав на действие уровня `need`. */
export const cliLevelCovers = (have: CliLevel, need: CliLevel): boolean =>
  CLI_LEVEL_RIGHTS[need].every((r) => CLI_LEVEL_RIGHTS[have].includes(r))

/** Может ли ключ принимать решения человека (гейты, вливание, обход Гейта 1). */
export const cliCanDecide = (level: CliLevel): boolean => CLI_LEVEL_RIGHTS[level].includes("decisions")

/** Может ли ключ менять настройки проекта и подключения. */
export const cliCanConfigure = (level: CliLevel): boolean => CLI_LEVEL_RIGHTS[level].includes("settings")

/** Уровень, в котором есть права обоих: что нужно действию, если строка и тело требуют разного. */
export const cliLevelJoin = (a: CliLevel, b: CliLevel): CliLevel => {
  const rights = new Set([...CLI_LEVEL_RIGHTS[a], ...CLI_LEVEL_RIGHTS[b]])
  if (rights.has("settings") && rights.has("decisions")) return "settings+decisions"
  if (rights.has("settings")) return "settings"
  if (rights.has("decisions")) return "decisions"
  return rights.has("work") ? "work" : "read"
}

/** Права, которых ключу не хватает на действие (пусто — хватает). */
export const cliMissingRights = (have: CliLevel, need: CliLevel): readonly CliRight[] =>
  CLI_LEVEL_RIGHTS[need].filter((r) => !CLI_LEVEL_RIGHTS[have].includes(r))

export type CliMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

/** «Нет, не решение человека» — всегда с причиной. */
export interface CliNo {
  readonly no: string
}

export type CliHumanDecision = "yes" | CliNo

/**
 * ЧЕМ СВЕРЯЕТСЯ РЕШЕНИЕ ЧЕЛОВЕКА, ПРИНЯТОЕ КЛЮЧОМ (оценка дизайна 08.12,
 * находка 3). Ключ принимает решение только по тому, что видел: в адресе
 * запроса — `expect`, отпечаток, снятый при чтении. Сервер пересчитывает его
 * по НАЙДЕННОЙ РУЧКЕ (строке таблицы), а не по имени вызова: одинаково для
 * стабильного имени и для адреса веба.
 *  - `"task"` — отпечаток задачи: поле `expect` ответа `task.attention`
 *    («что задаче нужно»); меняется с новой карточкой, версией договорённости,
 *    кругом PR, исходом проверки;
 *  - `"project"` — отпечаток проекта: поле `expect` ответов `project.view`,
 *    `project.passport.view`, `project.launch.view`, `project.acceptance.view`, `project.check-instruction.view`,
 *    `project.check-setup.view`, `project.context.list`; меняется, когда меняется то, что
 *    подтверждается (паспорт, шаг «Запуск» и его проверка, способ и правила
 *    приёмки, инструкция проверки, «где проверять», документы контекста);
 *  - `{ no }` — не сверяется, с причиной.
 * Поле обязательно у каждой строки «решение человека» (страж).
 */
export type CliExpectBy = "task" | "project" | CliNo

/**
 * Что нужно ключу. «Решение человека» по типу живёт только на уровне
 * «решения»; «меняет, кто решает» — на «настройках» или «решениях».
 */
export type CliGrant =
  | { readonly level: "decisions"; readonly humanDecision: CliHumanDecision; readonly changesWhoDecides: boolean }
  | { readonly level: "settings" | "settings+decisions"; readonly humanDecision: CliNo; readonly changesWhoDecides: boolean }
  | { readonly level: "read" | "work"; readonly humanDecision: CliNo; readonly changesWhoDecides: false }

/**
 * Разделы — как в веб-интерфейсе. По ним сгруппирован перечень операций веба
 * и дерево команд.
 */
export const CLI_SECTIONS = {
  account: "Вход и учётная запись",
  projects: "Список проектов и проект",
  onboarding: "Онбординг и запуск проекта",
  passport: "Паспорт проекта",
  repos: "Репозитории",
  programs: "Программы",
  acceptance: "Приёмка и проверки",
  tasks: "Задачи и лента",
  gates: "Гейты 1–4 и карточки решений",
  failures: "Сбои",
  code: "Код, превью и рабочие места",
  connections: "Подключения: GitHub, Linear, Jira, SSH, MCP, ключи подписки",
  credentials: "Тестовые учётки",
  context: "Контекст и документы",
  attachments: "Вложения",
  agents: "Агенты, роли и навыки",
  usage: "Расходы и лимиты",
  settings: "Настройки и язык",
  admin: "Администрирование",
  service: "Служебное",
} as const

export type CliSection = keyof typeof CLI_SECTIONS

/**
 * «Только веб» — ЗАКРЫТЫЙ список причин. Добавить причину можно только
 * правкой этого списка и его копии в страже (как список открытых путей).
 */
export const CLI_WEB_ONLY_REASONS = {
  "browser-session":
    "Вход по паролю, выход и продление сессии браузера. У программы свой вход — ключ доступа; сессия браузера ей не нужна",
  "run-resume":
    "Служебный перевод прогона из ожидания гейта в «идёт»: ничего не запускает и ломает гейт — после него одобрение уже не продолжит работу. Веб эту ручку не вызывает",
  "oauth-callback":
    "Возврат из чужого сайта после подключения (OAuth). Его открывает браузер; программа печатает ссылку и ждёт окончания подключения",
  "github-webhook": "Сообщения от самого GitHub. Их шлёт GitHub, а не человек",
  "interface-journal": "Журнал интерфейса и диагностика: строки о работе страницы в браузере, не действие человека",
  "live-stream": "Живой поток ленты для открытой страницы. Программе тот же смысл даёт `task log --follow`",
  impersonation: "«Вход как пользователь» у администратора — только в браузере",
  "browser-session-info": "Сведения о сессии браузера (кто вошёл cookie, режим входа). У программы для этого `osina whoami`",
  "cli-login-device":
    "Начало входа по коду, опрос и обмен кода разрешения на ключ (ALL-73, С6б и вход «одной кнопкой»): их зовёт сама программа `osina login` ДО входа, без ключа — ключ она получает именно здесь. Открыты без сессии (`OPEN_PATHS`); ключом не принимаются",
  "no-web-button":
    "Кнопки в вебе нет, а действие меняет состояние или показывает чужое (оценка дизайна 08.12, находка 9): программа умеет то же, что человек в браузере, и ничего сверх",
} as const

export type CliWebOnlyReason = keyof typeof CLI_WEB_ONLY_REASONS

/** «Никогда через ключ» — то, что украденный ключ не должен уметь ни при каком уровне. */
export const CLI_NEVER_REASONS = {
  "account-secret": "Пароль и первый вход: украденный ключ не должен менять способ входа человека",
  "admin-write":
    "Запись в администрировании (приглашения, роли, блокировки, лимиты, ключи подписки, доступ к чужим проектам) — только в браузере (вопрос В-4)",
  impersonation: "«Вход как пользователь» ключом недоступен",
  "key-issue":
    "Выпуск ключей (в том числе подтверждение входа программы по коду, С6б) и отзыв других ключей (ALL-73, С1б): украденный ключ не должен размножаться или отзывать ключи хозяина. Отозвать можно только сам предъявленный ключ (`logout`)",
} as const

export type CliNeverReason = keyof typeof CLI_NEVER_REASONS

interface CliRouteBase {
  readonly method: CliMethod
  /** Образец маршрута ровно так, как он зарегистрирован в hono. */
  readonly path: string
  readonly section: CliSection
  /** Что делает человек — человеческими словами. */
  readonly title: string
}

/** Второе стабильное имя той же ручки (например `pr.approve` и `pr.return` — один гейт 2). */
export interface CliAlias {
  readonly name: string
  readonly title: string
}

/**
 * УСЛОВИЕ ПО ТЕЛУ ЗАПРОСА. Строка остаётся своего уровня («работа»), но запрос,
 * в теле которого есть это поле (или поле с этим значением), требует права
 * `to`: «настройки» или «решения». Так одна ручка обслуживает и обычное
 * действие, и решение человека: «написать в ленту» — работа, «написать с
 * /autopilot» — решения. Проверяет условия общий разбор тела в прослойке прав
 * (срез С1а).
 */
export interface CliBodyCondition {
  /** Поле тела (через точку — вложенное: `payload.acceptance`). */
  readonly field: string
  /**
   * Какое право поднимает поле: «решения» — человек решает по конкретной
   * задаче или тексту (обход Гейта 1, «это не пароль»); «настройки» — меняет
   * правила проекта на будущее (агент по умолчанию, раздел «Приёмка»).
   */
  readonly to: "settings" | "decisions"
  /** Когда поле поднимает уровень — человеческими словами. */
  readonly when: string
  /** Почему это решение человека или меняет, кто решает. */
  readonly why: string
}

export type CliKeyRoute = CliRouteBase & {
  readonly kind: "key"
  /** Стабильное имя: `/api/cli/v1/<имя>` и команда `osina <имя через пробел>`. */
  readonly name: string
  readonly aliases: readonly CliAlias[]
  readonly grant: CliGrant
  /**
   * Закреплён ли вид ответа строгим описанием (правило трёх ступеней). В С0
   * строгих описаний ещё нет: их добавляют срезы С2, С3, С5, С6 для 32
   * горячих действий. Страж не даёт числу незакреплённых строк расти.
   */
  readonly pinned: boolean
  /** Поля тела, которые поднимают уровень до «настроек» или «решений» (только у строк «чтение» и «работа»). */
  readonly bodyRaises: readonly CliBodyCondition[]
  /**
   * Обязательство среза С1а для ключа: что прослойка прав или ручка сделает
   * иначе, чем для браузера (не поднимать превью, маскировать секреты в
   * ответе). Пока ключей нет, это запись-обещание, которую держит страж.
   */
  readonly keyObligation?: string
  /** Пояснение для инженера — то, что в одну строку уровня не влезло. */
  readonly note?: string
  /**
   * Кнопки в вебе нет (ручку не зовёт ни одна кнопка и ни один экран), а ключу
   * действие доступно — почему (оценка дизайна 08.12, находка 9). Страж
   * требует причину у каждой такой строки.
   */
  readonly noWebButton?: string
  /** Чем сверяется решение человека, принятое ключом (`expect`); у строк «решение человека» — обязательно. */
  readonly expectBy?: CliExpectBy
}

export type CliWebOnlyRoute = CliRouteBase & { readonly kind: "web-only"; readonly reason: CliWebOnlyReason }
export type CliNeverRoute = CliRouteBase & { readonly kind: "never"; readonly reason: CliNeverReason }

export type CliRoute = CliKeyRoute | CliWebOnlyRoute | CliNeverRoute

type Access =
  | Omit<CliKeyRoute, keyof CliRouteBase>
  | Omit<CliWebOnlyRoute, keyof CliRouteBase>
  | Omit<CliNeverRoute, keyof CliRouteBase>

// ── Строители строк. Решение человека — всегда явный аргумент, без умолчания.

interface RowOpts {
  readonly aliases?: readonly CliAlias[]
  readonly bodyRaises?: readonly CliBodyCondition[]
  readonly keyObligation?: string
  readonly note?: string
  /** Вид ответа закреплён проверкой в `CLI_RESPONSE_CHECKS` (`cli-key-rules.ts`). */
  readonly pinned?: boolean
  readonly expectBy?: CliExpectBy
  readonly noWebButton?: string
}

const keyAccess = (name: string, grant: CliGrant, opts: RowOpts): Access => ({
  kind: "key",
  name,
  aliases: opts.aliases ?? [],
  grant,
  pinned: opts.pinned ?? false,
  bodyRaises: opts.bodyRaises ?? [],
  ...(opts.keyObligation === undefined ? {} : { keyObligation: opts.keyObligation }),
  ...(opts.note === undefined ? {} : { note: opts.note }),
  ...(opts.expectBy === undefined ? {} : { expectBy: opts.expectBy }),
  ...(opts.noWebButton === undefined ? {} : { noWebButton: opts.noWebButton }),
})

const read = (name: string, humanDecision: CliNo, opts: RowOpts = {}): Access =>
  keyAccess(name, { level: "read", humanDecision, changesWhoDecides: false }, opts)

const work = (name: string, humanDecision: CliNo, opts: RowOpts = {}): Access =>
  keyAccess(name, { level: "work", humanDecision, changesWhoDecides: false }, opts)

/** Корзина «настройки»: меняет правила проекта на будущее, подключения и секреты. */
const configure = (name: string, humanDecision: CliNo, changesWhoDecides: boolean, opts: RowOpts = {}): Access =>
  keyAccess(name, { level: "settings", humanDecision, changesWhoDecides }, opts)

/** Корзина «решения»: то, чего система ждёт от человека по конкретной задаче или проекту. */
const decide = (name: string, humanDecision: CliHumanDecision, changesWhoDecides: boolean, opts: RowOpts = {}): Access =>
  keyAccess(name, { level: "decisions", humanDecision, changesWhoDecides }, opts)

/** Оба права: и настройки, и решения (одна строка — удаление проекта целиком). */
const configureAndDecide = (name: string, humanDecision: CliNo, changesWhoDecides: boolean, opts: RowOpts = {}): Access =>
  keyAccess(name, { level: "settings+decisions", humanDecision, changesWhoDecides }, opts)

/** Подтверждение человека «это не пароль» — повтор отправки после отказа `secret_in_text`. */
const SECRET_CONFIRMED: CliBodyCondition = {
  field: "secretConfirmed", to: "decisions",
  when: "= true",
  why: "человек подтверждает, что в тексте не пароль; агент не должен ставить эту отметку за него",
}

const webOnly = (reason: CliWebOnlyReason): Access => ({ kind: "web-only", reason })
const never = (reason: CliNeverReason): Access => ({ kind: "never", reason })

const at = (method: CliMethod, path: string, section: CliSection, title: string, access: Access): CliRoute =>
  ({ method, path, section, title, ...access })

// ── Частые причины «нет, не решение человека».

/** Решение по задаче: сверяется отпечатком задачи (`expect` из `task.attention`). */
const BY_TASK: CliExpectBy = "task"
/** Решение по проекту без задачи: сверяется отпечатком проекта (`expect` из `project.view` и просмотров раздела). */
const BY_PROJECT: CliExpectBy = "project"

const VIEW: CliNo = { no: "только просмотр" }
const OWN_SETTING: CliNo = { no: "настройка человека или проекта; конвейер её не ждёт" }
const PROJECT_EDIT: CliNo = { no: "правка проекта; ничего не принимает за человека" }
const START: CliNo = { no: "запускает работу; результат всё равно пройдёт гейты" }
const STOP: CliNo = { no: "остановка ничего не принимает и обратима" }
const RETRY: CliNo = { no: "повтор того же шага ничего не принимает за человека; результат пройдёт гейты" }
const SECRET_WRITE: CliNo = { no: "запись подключения или секрета; уровень «настройки» — по последствиям, решения конвейер не ждёт" }
const CONTENT: CliNo = { no: "содержание разговора или материалов, а не согласие с результатом" }
/**
 * Принцип уровней удаления (оценка дизайна 08.12, находка 5; разделение
 * уровней 09.12): необратимое — только ключом, выпущенным с паролем. Что
 * стирает решения человека (задача, прогон) — «решения»; материалы и
 * настройки проекта — «настройки»; проект целиком — оба права. Поимённый
 * список с уровнями — `CLI_IRREVERSIBLE_ACTIONS` ниже (страж).
 */
const IRREVERSIBLE: CliNo = { no: "необратимое удаление материалов или настроек проекта: уровень «настройки» (ключ выпускается с паролем) по последствиям, конвейер этого не ждёт" }
const ERASES_HISTORY: CliNo = {
  no: "удаляет задачу вместе с прогонами, лентой и карточками решений (строка «принято через Osina CLI» тоже): уровень «решения» — стирает решения человека по задаче; след решений ключом остаётся в журнале ключей",
}
/**
 * Обзоры администратора (С9, вопрос А-3, вариант Б — осторожный, умолчание до
 * слова заказчика): просмотр, но всего стенда — люди, расходы, чужие ключи
 * подписки, журнал ключей всех людей. Поэтому только ключ с правом
 * «настройки» (с паролем): CI-ключ администратора «чтение» или «работа» видит
 * только своё. Права «решения» обзор не требует — это не решение по задаче.
 */
const ADMIN_VIEW: CliNo = { no: "только просмотр, но всего стенда — ключ с правом «настройки» (вопрос А-3, вариант Б)" }

/**
 * ВСЕ маршруты `/api` приложения. Порядок — по разделам веба. Изменился
 * маршрут на сервере — меняется строка здесь (иначе страж красный).
 */
export const CLI_SURFACE: readonly CliRoute[] = [
  // ── Вход и учётная запись
  at("POST", "/api/auth/login", "account", "Войти по почте и паролю", webOnly("browser-session")),
  at("POST", "/api/auth/logout", "account", "Выйти", webOnly("browser-session")),
  at("POST", "/api/auth/refresh", "account", "Продлить сессию браузера", webOnly("browser-session")),
  at("POST", "/api/auth/welcome", "account", "Придумать пароль по ссылке-приглашению", never("account-secret")),
  at("POST", "/api/auth/password", "account", "Сменить пароль", never("account-secret")),
  at("PUT", "/api/first-login", "account", "Пройти форму первого входа", never("account-secret")),
  at("GET", "/api/session", "account", "Узнать, кто вошёл в браузере", webOnly("browser-session-info")),
  at("POST", "/api/session/login-as/stop", "account", "Выйти из «входа как пользователь»", webOnly("impersonation")),
  at("GET", "/api/me", "account", "Кто я", read("whoami", VIEW, { pinned: true })),
  at("GET", "/api/me/form-projects", "account", "Проекты, заведённые через форму первого входа", read("me.form-projects", VIEW)),
  // Ключи доступа (ALL-73, С1б): свои ключи и журнал — любым уровнем; отозвать
  // ключом можно только его самого; выпуск и отзыв других — никогда.
  at("GET", "/api/cli-keys", "account", "Мои ключи доступа", read("auth.keys", VIEW, { pinned: true })),
  at("GET", "/api/cli-keys/audit", "account", "Журнал действий моих ключей", read("auth.audit", VIEW)),
  // Оценка дизайна 08.12, находка 3: плашка «через Osina CLI принято N решений с вашего последнего визита».
  at("GET", "/api/cli-keys/decisions", "account", "Решения, принятые моими ключами после моего визита", read("auth.decisions", VIEW, { pinned: true })),
  at(
    "POST",
    "/api/me/cli-key/revoke",
    "account",
    "Отозвать ключ, которым сделан запрос (выйти)",
    read("logout", { no: "отзыв своего же ключа ничего не решает за человека" }, {
      noWebButton: "выход программы (`osina logout`): ключ отзывает только сам себя — права уменьшаются, а не растут; в браузере тот же ключ отзывается в «Ключах доступа»",
    }),
  ),
  at("POST", "/api/cli-keys", "account", "Выпустить ключ доступа", never("key-issue")),
  at("POST", "/api/cli-keys/:id/revoke", "account", "Отозвать ключ доступа", never("key-issue")),
  at("POST", "/api/cli-keys/revoke-all", "account", "Отозвать все ключи доступа", never("key-issue")),
  // Вход программы по коду (ALL-73, С6б): начало и опрос — программа без
  // ключа; показать заявку по коду, подтвердить и отклонить — только человек
  // в браузере (подтверждение выпускает ключ: украденный ключ не должен
  // выпускать себе новые).
  at("POST", "/api/cli-login/start", "account", "Начать вход программы по коду", webOnly("cli-login-device")),
  at("POST", "/api/cli-login/poll", "account", "Спросить, подтверждён ли вход программы", webOnly("cli-login-device")),
  at("POST", "/api/cli-login/lookup", "account", "Показать вход программы по коду", never("key-issue")),
  at("POST", "/api/cli-login/confirm", "account", "Подтвердить вход программы (выпустить ключ)", never("key-issue")),
  at("POST", "/api/cli-login/deny", "account", "Отклонить вход программы", never("key-issue")),
  at("POST", "/api/cli-login/begin", "account", "Зарегистрировать начало входа одной кнопкой (до ссылки)", webOnly("cli-login-device")),
  at("POST", "/api/cli-login/inspect", "account", "Показать, откуда и когда начат вход одной кнопкой", never("key-issue")),
  at("POST", "/api/cli-login/approve", "account", "Разрешить вход программы одной кнопкой (выпустить ключ)", never("key-issue")),
  at("POST", "/api/cli-login/decline", "account", "Отклонить вход программы одной кнопкой", never("key-issue")),
  at("POST", "/api/cli-login/exchange", "account", "Обменять код разрешения на ключ (вход одной кнопкой)", webOnly("cli-login-device")),

  // ── Список проектов и проект
  at("GET", "/api/projects", "projects", "Список проектов", read("project.list", VIEW, { pinned: true })),
  // ── Osina CLI, срез С3: сводки одной ручкой и «что задаче нужно» (`cli-read-routes.ts`).
  at(
    "GET",
    "/api/projects/:id/summary",
    "projects",
    "Проект одним взглядом",
    read("project.view", VIEW, { pinned: true, noWebButton: "сводка для программы из того, что веб показывает на странице проекта; только чтение своего" }),
  ),
  at(
    "GET",
    "/api/tasks/:id/summary",
    "tasks",
    "Задача одним взглядом",
    read("task.view", VIEW, { pinned: true, noWebButton: "сводка для программы из того, что веб показывает на странице задачи; только чтение своего" }),
  ),
  at(
    "GET",
    "/api/tasks/:id/attention",
    "tasks",
    "Что задаче нужно от человека (с ожиданием)",
    read("task.attention", VIEW, {
      pinned: true,
      note: "wait=<секунды до 25> — длинный опрос; since=<отпечаток> — ждать, пока состояние не изменится относительно увиденного; не больше 5 ожиданий на ключ",
      noWebButton: "«что задаче нужно» — то, что веб показывает карточкой в ленте, одним ответом для программы; только чтение своего",
    }),
  ),
  at(
    "GET",
    "/api/task-lookup",
    "tasks",
    "Найти задачу по началу номера",
    read("task.find", VIEW, { pinned: true, noWebButton: "поиск задачи по первым 8 знакам номера среди всех своих проектов — для короткого номера в программе; веб открывает задачу по ссылке" }),
  ),
  at("POST", "/api/projects", "projects", "Создать проект", work("project.create", PROJECT_EDIT)),
  at(
    "PATCH",
    "/api/projects/:id",
    "projects",
    "Переименовать проект или поменять его описание",
    work("project.set", PROJECT_EDIT, {
      bodyRaises: [
        { field: "defaultAgentId", to: "settings", when: "задано", why: "агент по умолчанию для всех задач проекта — меняет, кто решает, насовсем (правило на будущее; подставляется в задачу только ключу с правом «решения»)" },
        { field: "githubRepo", to: "settings", when: "задано", why: "перепривязка репозитория сбрасывает рабочее место проекта" },
      ],
    }),
  ),
  at(
    "DELETE",
    "/api/projects/:id",
    "projects",
    "Удалить проект",
    configureAndDecide("project.delete", { no: "необратимое удаление проекта вместе со всеми задачами, решениями и настройками: нужны оба права — «настройки» и «решения»; конвейер этого не ждёт" }, false),
  ),
  at("GET", "/api/projects/:id/merge-queue", "projects", "Очередь вливания PR проекта", read("project.merge-queue", VIEW)),
  at("POST", "/api/projects/:id/workspace/refresh", "projects", "Загрузить код из GitHub заново", work("project.refresh", START)),

  // ── Онбординг и запуск проекта
  at("GET", "/api/projects/:id/launch-step", "onboarding", "Шаг «Запуск»: состояние", read("project.launch.view", VIEW)),
  at("POST", "/api/projects/:id/launch-step/confirm", "onboarding", "«Проект работает» — подтвердить запуск", decide("project.launch.confirm", "yes", false, { expectBy: BY_PROJECT })),
  at("POST", "/api/projects/:id/launch-step/decline", "onboarding", "Отказаться от запуска проекта у нас", decide("project.launch.decline", "yes", false, { expectBy: BY_PROJECT })),
  at("GET", "/api/projects/:id/launch-suggestion", "onboarding", "Подсказка, как запускать проект", read("project.launch.suggestion", VIEW)),
  at("GET", "/api/projects/:id/launch-check", "onboarding", "Последняя проверка запуска", read("project.launch.check-view", VIEW)),
  at("POST", "/api/projects/:id/launch-check", "onboarding", "Проверить запуск", work("project.launch.check", START)),
  at("GET", "/api/projects/:id/launch-check/:checkId", "onboarding", "Проверка запуска по номеру", read("project.launch.check-get", VIEW)),
  at("POST", "/api/projects/:id/launch-loop/stop", "onboarding", "Остановить автоматические попытки запуска", work("project.launch.loop-stop", STOP)),
  at("POST", "/api/projects/:id/launch-repair", "onboarding", "Починить запуск (или поставить задачу Разработчику)", work("project.launch.repair", START, { pinned: true })),
  at("POST", "/api/projects/:id/dockerfile-task", "onboarding", "«Добавить Dockerfile» — поставить задачу", work("project.launch.dockerfile-task", START)),
  at("GET", "/api/projects/:id/integration-branch", "onboarding", "Ветка, куда вливается работа", read("project.branch.view", VIEW)),
  at(
    "PUT",
    "/api/projects/:id/integration-branch",
    "onboarding",
    "Выбрать ветку, куда вливается работа",
    configure("project.branch.set", { no: "настройка; тело несёт mergeAt (gate2/gate4/manual) и conflictApproval (auto/ask) — когда и кто вливает и разрешает конфликты" }, true, {
      note: "Поле acknowledgeOpenPrs — подтверждение человека «видел открытые PR»; строка и так «настройки»",
    }),
  ),

  // ── Паспорт проекта
  at("GET", "/api/projects/:id/profile", "passport", "Паспорт проекта", read("project.passport.view", VIEW)),
  at(
    "PUT",
    "/api/projects/:id/profile",
    "passport",
    "Сохранить паспорт проекта",
    work("project.passport.set", PROJECT_EDIT, {
      bodyRaises: [
        { field: "payload.acceptance", to: "settings", when: "раздел «Приёмка» меняется", why: "способ приёмки в паспорте — меняет, кто и как принимает работу" },
        SECRET_CONFIRMED,
      ],
    }),
  ),
  at(
    "POST",
    "/api/projects/:id/profile/confirm",
    "passport",
    "«Всё верно» — подтвердить паспорт",
    decide("project.passport.confirm", "yes", false, { expectBy: BY_PROJECT, note: "После подтверждения паспорт становится правилами проекта для всех ролей" }),
  ),

  // ── Репозитории
  at("GET", "/api/projects/:id/repositories", "repos", "Репозитории проекта", read("project.repo.list", VIEW)),
  at("POST", "/api/projects/:id/repositories", "repos", "Добавить репозиторий", work("project.repo.add", PROJECT_EDIT)),
  at(
    "PATCH",
    "/api/projects/:id/repositories/:rid",
    "repos",
    "Изменить репозиторий",
    work("project.repo.set", PROJECT_EDIT, {
      bodyRaises: [
        { field: "branch", to: "settings", when: "есть в теле", why: "ветка дополнительного репозитория — куда вливается работа; как ветка проекта, меняет, кто и когда вливает" },
        { field: "versionCheck", to: "settings", when: "есть в теле", why: "проверка версии тестового окружения решает, на какой версии проверяют работу; меняет, как проверяется" },
      ],
      note: "Ручка понимает только эти два поля: любой осмысленный запрос несёт одно из них, так что на деле правка репозитория требует «настроек». Новое поле без условия попадёт в «работу» — решать при его появлении",
    }),
  ),
  at(
    "DELETE",
    "/api/projects/:id/repositories/:rid",
    "repos",
    "Убрать репозиторий из проекта",
    configure("project.repo.remove", { no: "правка проекта; конвейер её не ждёт" }, true, {
      note: "Вместе с репозиторием снимаются признак «автотесты» и его программа «Автотесты» (removeSecondaryRepository) — меняется, кто проверяет",
    }),
  ),
  at("PUT", "/api/projects/:id/repositories/order", "repos", "Поменять порядок репозиториев", work("project.repo.order", PROJECT_EDIT)),
  at("POST", "/api/projects/:id/repositories/:rid/check", "repos", "Проверить доступ к репозиторию", work("project.repo.check", PROJECT_EDIT)),
  at("PUT", "/api/projects/:id/repositories/:rid/key", "repos", "Задать ключ доступа к репозиторию", configure("project.repo.key-set", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/repositories/:rid/key", "repos", "Убрать ключ доступа к репозиторию", configure("project.repo.key-remove", SECRET_WRITE, false)),
  at("PUT", "/api/projects/:id/repositories/:rid/aqa", "repos", "Команды автотестов репозитория (установка и запуск)", configure("project.repo.test-command", { no: "настройка; меняет, кто проверяет" }, true)),

  // ── Программы
  at("GET", "/api/projects/:id/programs", "programs", "Программы проекта", read("project.program.list", VIEW)),
  at(
    "POST",
    "/api/projects/:id/programs",
    "programs",
    "Добавить программу",
    work("project.program.add", PROJECT_EDIT, {
      bodyRaises: [
        {
          field: "kind", to: "settings",
          when: "задано (в этой ручке поле обязательно — добавление программы на деле всегда требует «настроек»)",
          why: "тип программы решает, кто её проверяет — человек или автотесты",
        },
      ],
    }),
  ),
  at(
    "PATCH",
    "/api/projects/:id/programs/:pid",
    "programs",
    "Изменить программу",
    work("project.program.set", PROJECT_EDIT, {
      bodyRaises: [{ field: "kind", to: "settings", when: "задано", why: "тип программы решает, кто её проверяет — человек или автотесты" }],
    }),
  ),
  at(
    "DELETE",
    "/api/projects/:id/programs/:pid",
    "programs",
    "Удалить программу",
    configure("project.program.remove", { no: "правка проекта; конвейер её не ждёт" }, true, {
      note: "Удалённая программа выпадает из ручной проверки, а удалённые «Автотесты» снимают признак автотестов у репозитория — меняется, кто проверяет",
    }),
  ),
  at(
    "GET",
    "/api/projects/:id/programs/scan",
    "programs",
    "Разбор программ: последний результат",
    read("project.program.scan-view", VIEW, { noWebButton: "итог разбора, который веб показывает в «Программах» из других ручек; только чтение своего" }),
  ),
  at("POST", "/api/projects/:id/programs/scan", "programs", "Разобрать программы проекта заново", work("project.program.scan", START)),
  at("POST", "/api/projects/:id/programs/instruction-ask", "programs", "Спросить роль про инструкцию проверки программ", work("project.program.instruction-ask", CONTENT)),
  at(
    "PUT",
    "/api/contracts/:id/programs",
    "programs",
    "Уточнить программы задачи до Гейта 1",
    work("contract.programs", { no: "уточняет состав договорённости; сам Гейт 1 остаётся за человеком" }),
  ),
  at("POST", "/api/tasks/:id/program-drift", "programs", "Включить изменение программы в задачу", decide("task.program-drift.add", "yes", false, {
      expectBy: BY_TASK,
      pinned: true,
      aliases: [{ name: "task.program-drift.keep", title: "Оставить программу как была (изменение не входит в задачу)" }],
    })),

  // ── Приёмка и проверки
  at("GET", "/api/projects/:id/acceptance/rules", "acceptance", "Правила приёмки", read("project.acceptance.view", VIEW)),
  at("POST", "/api/projects/:id/acceptance/rules", "acceptance", "Сохранить правила приёмки", configure("project.acceptance.set", { no: "настройка; меняет, кто и как принимает" }, true)),
  at("POST", "/api/projects/:id/acceptance/checks", "acceptance", "Проверить способ приёмки", work("project.acceptance.check", START)),
  at("GET", "/api/projects/:id/acceptance/checks/latest", "acceptance", "Последняя проверка способа приёмки", read("project.acceptance.check-view", VIEW)),
  at("GET", "/api/projects/:id/acceptance/checks/:checkId/screenshot", "acceptance", "Снимок экрана проверки", read("project.acceptance.screenshot", VIEW)),
  at("POST", "/api/projects/:id/acceptance/confirm", "acceptance", "Подтвердить способ приёмки", decide("project.acceptance.confirm", "yes", true, { expectBy: BY_PROJECT })),
  at(
    "PUT",
    "/api/projects/:id/acceptance/way-draft",
    "acceptance",
    "Черновик способа приёмки",
    decide("project.acceptance.draft", { no: "черновик; в силу вступает только после подтверждения человеком" }, false, {
      keyObligation:
        "С1а: для ключа писать выбор без метки «выбрал человек» (variantBy: \"human\") — как предложение, по образцу черновика роли; после этого строка опускается до «работы»",
      note: "Сейчас ручка ставит метку «выбрал человек» (acceptance-form-draft.ts): роль и экран считают выбор человеческим. Агент выдал бы свой выбор за выбор человека — до обязательства С1а «решения»: это выбор, которого система ждёт от человека",
    }),
  ),
  at(
    "PUT",
    "/api/projects/:id/acceptance/staging-wait",
    "acceptance",
    "Сколько ждать тестовое окружение",
    configure("project.acceptance.staging-wait", { no: "настройка; меняет раздел «Приёмка» паспорта" }, true, {
      note: "Пишет то же поле payload.acceptance, что и «Сохранить паспорт» под условием по телу: сколько проверка ждёт выкладку, прежде чем остановиться",
    }),
  ),
  at("GET", "/api/projects/:id/acceptance/preview", "acceptance", "Настройка превью для проверки", read("project.acceptance.preview-view", VIEW)),
  at("PUT", "/api/projects/:id/acceptance/preview", "acceptance", "Изменить настройку превью для проверки", configure("project.acceptance.preview-set", { no: "настройка; меняет, как проверяется работа" }, true)),
  at("GET", "/api/projects/:projectId/acceptance/hints", "acceptance", "Подсказки к приёмке", read("project.acceptance.hints", VIEW)),
  at("GET", "/api/projects/:id/aqa", "acceptance", "Автотесты проекта: включены ли", read("project.aqa.view", VIEW)),
  at("PUT", "/api/projects/:id/aqa", "acceptance", "Включить или выключить автотесты проекта", configure("project.aqa.set", { no: "настройка; меняет, кто проверяет" }, true)),
  // Поставщик ИИ проекта (план `chatgpt-subscription`, срезы 4 и 7): выбор в
  // настройках проекта; действует на новые задачи.
  at("GET", "/api/projects/:id/ai-vendor", "projects", "Поставщик ИИ проекта", read("project.ai-vendor.view", VIEW, { pinned: true })),
  at("PATCH", "/api/projects/:id/ai-vendor", "projects", "Выбрать поставщика ИИ проекта (Anthropic или OpenAI)", configure("project.ai-vendor.set", OWN_SETTING, false, { pinned: true })),
  at("GET", "/api/projects/:id/check-instruction", "acceptance", "Инструкция проверки", read("project.check-instruction.view", VIEW)),
  at("PUT", "/api/projects/:id/check-instruction/programs/:pid", "acceptance", "Изменить инструкцию проверки программы", configure("project.check-instruction.set", { no: "настройка; меняет, как проверяется работа" }, true)),
  at("POST", "/api/projects/:id/check-instruction/confirm", "acceptance", "Подтвердить инструкцию проверки", decide("project.check-instruction.confirm", "yes", true, { expectBy: BY_PROJECT })),
  at("GET", "/api/projects/:id/check-setup", "acceptance", "«Где проверять»: настройки", read("project.check-setup.view", VIEW)),
  at("POST", "/api/projects/:id/check-setup/stand", "acceptance", "Сохранить тестовое окружение для проверки", configure("project.check-setup.stand", { no: "настройка; меняет, где проверяется работа" }, true)),
  at("POST", "/api/projects/:id/check-setup/refused", "acceptance", "«Этот проект не проверяем» — включить или снять", decide("project.check-setup.refuse", "yes", true, { expectBy: BY_PROJECT })),
  at("PUT", "/api/criteria/:id/checker", "acceptance", "Выбрать, кто проверяет критерий", decide("task.criterion.checker", { no: "настройка; меняет, кто проверяет" }, true)),
  at("PUT", "/api/criteria/:id/check-place", "acceptance", "Выбрать, где проверять критерий", decide("task.criterion.check-place", { no: "настройка; меняет, как проверяется" }, true)),
  at("POST", "/api/criteria/:id/human-check", "acceptance", "Отметить критерий «Сошлось» («Не сошлось» — замечанием через возврат задачи)", decide("task.criterion.human-check", "yes", false, { expectBy: BY_TASK })),
  at("GET", "/api/criteria/:id/recordings", "acceptance", "Записи проверки критерия", read("task.criterion.recordings", VIEW)),
  at("GET", "/api/tasks/:id/coverage", "acceptance", "Покрытие критериев автотестами", read("task.coverage.view", VIEW, { pinned: true })),
  at("POST", "/api/tasks/:id/coverage/:criterionId/decision", "acceptance", "Решить, что делать с непокрытым критерием", decide("task.coverage.decide", "yes", false, { expectBy: BY_TASK })),
  at(
    "POST",
    "/api/tasks/:id/coverage/:criterionId/done",
    "acceptance",
    "«Сделал» — отметить ручное действие по критерию",
    decide("task.coverage.done", "yes", false, { expectBy: BY_TASK, pinned: true, note: "Агент заявлял бы «человек сделал»: это решение человека" }),
  ),
  at("POST", "/api/tasks/:id/human-checks/reconfirm", "acceptance", "Подтвердить прежние ручные отметки на новой версии", decide("check.reconfirm", "yes", false, { expectBy: BY_TASK })),
  at("POST", "/api/tasks/:id/qa-seeds", "acceptance", "Подтвердить, что данные для проверки QA есть", decide("task.qa-seeds.confirm", "yes", false, {
      expectBy: BY_TASK,
      pinned: true,
      aliases: [
        { name: "task.qa-seeds.skip", title: "Проверять без подготовленных данных" },
        { name: "task.qa-seeds.report-missing", title: "Сообщить QA, каких данных не хватает" },
      ],
    })),
  at("GET", "/api/tasks/:id/test-account", "acceptance", "Тестовая учётка задачи", read("task.test-account.view", VIEW)),
  at("PUT", "/api/tasks/:id/test-account", "acceptance", "Выбрать тестовую учётку задачи", work("task.test-account.set", OWN_SETTING)),
  at(
    "POST",
    "/api/tasks/:id/external-wait/cancel",
    "acceptance",
    "«Не ждать» тестовое окружение",
    decide("task.external-wait-cancel", "yes", false, {
      expectBy: BY_TASK,
      note: "В способе «Проверяю сам» ведёт сразу к проверке человеком с пометкой «версию на стенде мы не подтвердили» (writeSelfCheckReady): человек соглашается проверять без подтверждённой версии",
    }),
  ),

  // ── Задачи и лента
  at("GET", "/api/projects/:id/tasks", "tasks", "Задачи проекта", read("task.list", VIEW, { pinned: true })),
  at(
    "POST",
    "/api/projects/:id/tasks",
    "tasks",
    "Поставить задачу",
    work("task.create", START, {
      pinned: true,
      bodyRaises: [
        { field: "agentId", to: "decisions", when: "задано", why: "запускает выбранного агента мимо ассистента и Гейта 1 — меняет, кто решает" },
        SECRET_CONFIRMED,
        {
          field: "origin", to: "decisions",
          when: "= \"role_action\" (любое другое значение сервер считает «человек»)",
          why: "пометка «текст пришёл от действия роли» снимает перехват паролей без подтверждения человека (acceptClientOrigin, human-text-guard.ts); агент не должен ставить её за человека",
        },
        {
          field: "purpose", to: "decisions",
          when: "= \"launch-fix\"",
          why: "«Починить запуск»: ручка ставит источник «починка запуска» — перехват паролей снят без подтверждения человека, требование пройти шаг «Запуск» не действует",
        },
      ],
      keyObligation:
        "С1а: для ключа без права «решения» первый ход ассистента по тексту этой задачи идёт без инструмента run_pipeline и без delegate к собственным агентам человека — слова «автопилот», «pipeline», «loop» в тексте задачи не запускают конвейер в обход Менеджера и Гейта 1",
    }),
  ),
  at("GET", "/api/projects/:id/tasks/start-preview", "tasks", "Что запустится из выбранных задач", read("task.start-preview", VIEW)),
  at("POST", "/api/projects/:id/tasks/start", "tasks", "Запустить выбранные задачи", work("task.start", START)),
  at("DELETE", "/api/tasks/:id", "tasks", "Удалить задачу", decide("task.delete", ERASES_HISTORY, false)),
  at("PATCH", "/api/tasks/:taskId/language", "tasks", "Язык задачи", work("task.language.set", OWN_SETTING)),
  at("POST", "/api/tasks/:id/split", "tasks", "Разбить задачу на части", work("task.split", START)),
  at("GET", "/api/tasks/:id/runs", "tasks", "Прогоны задачи", read("task.runs", VIEW)),
  at(
    "POST",
    "/api/tasks/:id/runs",
    "tasks",
    "Запустить задачу заново (повтор после сбоя)",
    work("task.run", RETRY, {
      pinned: true,
      aliases: [{ name: "failure.fix", title: "Починить по подсказке / перезапустить шаг с указанием" }],
      bodyRaises: [
        { field: "agentId", to: "decisions", when: "задано", why: "запуск выбранного агента в обход ассистента — меняет, кто ведёт работу" },
        SECRET_CONFIRMED,
      ],
      keyObligation:
        "С1а: для ключа без права «решения» ход ассистента, который повтор заводит заново по тексту задачи и указанию к повтору, идёт без инструмента run_pipeline и без delegate к собственным агентам человека — слова «автопилот», «pipeline», «loop» в этих текстах не запускают конвейер в обход Менеджера и Гейта 1",
      note: "Без agentId — повтор тем же агентом задачи: упавший шаг (stepOnly, triageId — подсказка берётся из строки разбора на сервере) или новый ход; роли по договорённости без одобренного Гейта 1 сервер не запускает. instruction — текст человека к повтору, проверяется перехватом паролей",
    }),
  ),
  at("GET", "/api/tasks/:taskId/plan", "tasks", "План задачи", read("task.plan", VIEW)),
  at("POST", "/api/tasks/:taskId/plan/consensus", "tasks", "Обсудить план консенсусом", work("task.plan-consensus", START)),
  at("POST", "/api/tasks/:id/ask-pm-dev-part", "tasks", "Попросить Менеджера дописать часть для разработки", work("task.ask-pm", CONTENT)),
  at("POST", "/api/tasks/:id/aqa", "tasks", "Запустить автотесты задачи", work("task.aqa", START, { pinned: true })),
  at("POST", "/api/tasks/:id/qa", "tasks", "Запустить проверку QA заново", work("task.qa", RETRY, { pinned: true })),
  at("GET", "/api/tasks/:id/qa-findings", "tasks", "Находки QA по задаче", read("check.view", VIEW, { pinned: true })),
  at("POST", "/api/tasks/:id/revert", "tasks", "Откатить задачу", work("task.revert", { no: "откат только открывает PR отката; влить его — отдельное решение человека («Влить откат», уровень «решения»)" })),
  at("GET", "/api/tasks/:id/revert/preview", "tasks", "Что будет откачено", read("task.revert-preview", VIEW)),
  at("POST", "/api/tasks/:id/revert/cancel", "tasks", "Отменить откат", work("task.revert-cancel", STOP)),
  at(
    "POST",
    "/api/tasks/:id/revert/merged",
    "tasks",
    "Откатить уже влитое",
    decide("task.revert-merged", "yes", false, {
      expectBy: BY_TASK,
      note: "Закрывает на GitHub все невлитые PR задачи и останавливает разрешение конфликта — то же последствие, что у close-remaining-prs",
    }),
  ),
  at(
    "POST",
    "/api/tasks/:id/revert/close",
    "tasks",
    "Закрыть задачу без принятия при откате",
    decide("task.revert-close", "yes", false, { expectBy: BY_TASK, pinned: true, note: "Закрывает задачу без принятия — тот же писатель, что у «Нужна ваша проверка»" }),
  ),
  at("GET", "/api/runs", "tasks", "Все прогоны", read("run.list", VIEW)),
  at("GET", "/api/runs/:id", "tasks", "Прогон", read("run.view", VIEW)),
  at(
    "DELETE",
    "/api/runs/:id",
    "tasks",
    "Удалить прогон",
    decide("run.delete", { no: "удаляются только завершённые или стоящие на гейте прогоны; вместе с лентой пропадают карточки решений — уровень «решения» (оценка дизайна 08.12, находка 5)" }, false),
  ),
  at("POST", "/api/runs/:id/cancel", "tasks", "Остановить задачу", work("task.stop", STOP, { pinned: true })),
  at(
    "POST",
    "/api/runs/stop-all",
    "tasks",
    "Остановить всю работу во всех своих проектах",
    webOnly("no-web-button"),
  ),
  at("GET", "/api/runs/:id/messages", "tasks", "Лента задачи", read("task.log", VIEW, { pinned: true })),
  at(
    "POST",
    "/api/runs/:id/messages",
    "tasks",
    "Написать в ленту задачи",
    work("task.say", CONTENT, {
      pinned: true,
      aliases: [{ name: "task.answer", title: "Ответить на вопрос Менеджера" }],
      bodyRaises: [
        {
          field: "content", to: "decisions",
          when: "текст начинается с /autopilot или /loop (startsPipelineExplicitly; пробелы в начале не мешают)",
          why: "по такому тексту сервер сам запускает конвейер — работа идёт без Менеджера, договорённости и Гейта 1; это обход гейта, решение человека. Слова конвейера в обычной речи не останавливают сообщение: ход ассистента по сообщению ключа без права «решения» идёт без run_pipeline и delegate (второй замок)",
        },
        { field: "mode", to: "decisions", when: "задано", why: "режим конвейера без Гейта 1 — меняет, кто решает" },
        { field: "agentId", to: "decisions", when: "задано", why: "выбранный агент мимо ассистента — меняет, кто решает" },
        SECRET_CONFIRMED,
      ],
      keyObligation:
        "С1а: для ключа без права «решения» ход ассистента по этому сообщению идёт без инструмента run_pipeline и без delegate к собственным агентам человека — агент не запустит конвейер или чужой системный промпт словами в тексте, которые проверка по телу могла не увидеть",
    }),
  ),
  at("GET", "/api/runs/:id/stream", "tasks", "Живая лента для открытой страницы", webOnly("live-stream")),
  at("POST", "/api/runs/:id/resume", "tasks", "Служебно перевести прогон из ожидания гейта в «идёт»", webOnly("run-resume")),
  at("POST", "/api/runs/:id/revise", "tasks", "Доработать завершённый прогон по замечаниям", decide("run.revise", { no: "заново запускает стадию в обход гейтов — меняет, кто решает" }, true)),
  at("GET", "/api/artifacts/:id/content", "tasks", "Документ из ленты", read("artifact.view", VIEW)),
  at("GET", "/api/recordings/:id/content", "tasks", "Запись проверки", read("recording.view", VIEW)),

  // ── Гейты 1–4 и карточки решений
  at("GET", "/api/tasks/:id/contracts", "gates", "Договорённость задачи (Гейт 1)", read("contract.view", VIEW, { pinned: true })),
  at("POST", "/api/contracts/:id/approve", "gates", "Принять договорённость на Гейте 1", decide("contract.approve", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/contracts/:id/request-changes", "gates", "Вернуть договорённость с замечаниями", decide("contract.return", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/contracts/:id/verify", "gates", "«Проверить, что сделано» вместо разработки", decide("contract.verify", "yes", false, { expectBy: BY_TASK })),
  at("GET", "/api/tasks/:id/gates", "gates", "Состояние гейтов задачи", read("task.gates", VIEW)),
  at("GET", "/api/tasks/:id/pull-requests", "gates", "PR задачи (Гейт 2)", read("pr.view", VIEW, { pinned: true })),
  at(
    "GET",
    "/api/tasks/:id/pr-diff",
    "gates",
    "Изменения PR задачи (файлы и разница)",
    read("pr.diff", VIEW, {
      pinned: true,
      note: "pr=<id> — один PR; без него — открытые PR кода задачи (нет открытых — последний)",
      noWebButton: "изменения PR одним ответом для программы, чтобы агент видел их перед Гейтом 2; веб показывает их по коммитам в ленте и ссылкой на GitHub; только чтение своего",
    }),
  ),
  at(
    "POST",
    "/api/pull-requests/:id/gate/2",
    "gates",
    "Принять PR на Гейте 2",
    decide("pr.approve", "yes", false, { expectBy: BY_TASK, pinned: true, aliases: [{ name: "pr.return", title: "Вернуть PR с замечаниями" }] }),
  ),
  at(
    "POST",
    "/api/pull-requests/:id/merge",
    "gates",
    "Влить PR",
    decide("pr.merge", "yes", false, {
      expectBy: BY_TASK,
      pinned: true,
      keyObligation:
        "оценка 4, п. 3: ключом PR, не принятый на Гейте 2, вливается только с явным признаком beforeGate2=true в запросе (адрес или тело); без него — 409 gate2-not-approved; браузеру — как было",
    }),
  ),
  at(
    "POST",
    "/api/tasks/:id/gate/3",
    "gates",
    "Принять итог проверки на Гейте 3",
    decide("check.approve", "yes", false, {
      expectBy: BY_TASK,
      pinned: true,
      aliases: [
        { name: "check.return", title: "Вернуть итог проверки с замечаниями" },
        { name: "check.decide", title: "Решить по каждому критерию: принять или отправить на доработку" },
      ],
    }),
  ),
  at("POST", "/api/tasks/:id/check-answers", "gates", "Ответить на вопросы проверки", decide("contract.answer", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at(
    "POST",
    "/api/tasks/:id/gate/4",
    "gates",
    "Гейт 4: «Сошлось» — принять задачу",
    decide("task.approve", "yes", false, { expectBy: BY_TASK, pinned: true, aliases: [{ name: "task.return", title: "Гейт 4: вернуть на доработку" }] }),
  ),
  at("GET", "/api/tasks/:id/human-review", "gates", "Карточка «Нужна ваша проверка»", read("task.review.view", VIEW, { pinned: true })),
  at(
    "POST",
    "/api/tasks/:id/human-review",
    "gates",
    "«Проверил — принимаю задачу»",
    decide("task.review.approve", "yes", false, {
      expectBy: BY_TASK,
      pinned: true,
      aliases: [
        { name: "task.review.return", title: "Поручить исправление с моим комментарием" },
        { name: "task.review.close", title: "Закрыть без принятия" },
      ],
    }),
  ),
  at("POST", "/api/tasks/:id/verify-now", "gates", "Проверить без разработки", decide("task.verify", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/tasks/:id/verify-close", "gates", "Закрыть задачу по итогу проверки", decide("task.verify-close", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/tasks/:id/close-remaining-prs", "gates", "Закрыть оставшиеся PR закрытой задачи", decide("task.close-prs", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/tasks/:id/close-previous-round-prs", "gates", "Закрыть PR прошлого круга", decide("task.close-round-prs", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/conflicts/:id/approve", "gates", "Согласиться с разрешением конфликта", decide("task.conflict.approve", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/conflicts/:id/comments", "gates", "Вернуть разрешение конфликта с замечаниями", decide("task.conflict.return", "yes", false, { expectBy: BY_TASK })),
  at("POST", "/api/conflicts/:id/to-developer", "gates", "Передать конфликт Разработчику", decide("task.conflict.to-developer", "yes", false, { expectBy: BY_TASK })),
  at("POST", "/api/tasks/:id/tests-pr/merge", "gates", "Влить PR тестов", decide("task.tests-pr.merge", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/tasks/:id/tests-pr/close", "gates", "Закрыть PR тестов", decide("task.tests-pr.close", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/tasks/:id/tests-pr/confirm-test-data", "gates", "«Это тестовые данные — перенести»", decide("task.tests-pr.confirm-test-data", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/tasks/:id/tests-pr/rerun", "gates", "Запустить автотесты заново", work("task.tests-pr.rerun", RETRY, { pinned: true })),
  at("POST", "/api/tasks/:id/tests-pr/retry-transfer", "gates", "Повторить перенос тестов", work("task.tests-pr.retry-transfer", RETRY, { pinned: true })),
  at("POST", "/api/ssh-requests/:id/decision", "gates", "Одобрить команду на сервере (SSH)", decide("task.ssh-request.approve", "yes", false, {
      expectBy: BY_TASK,
      pinned: true,
      aliases: [{ name: "task.ssh-request.deny", title: "Отклонить команду на сервере с объяснением" }],
    })),
  at("POST", "/api/runs/:id/budget-extension", "gates", "Продлить потолок расходов задачи", decide("task.budget-extend", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/tasks/:id/lift-call-budget", "gates", "Снять потолок вызовов и продолжить", decide("failure.lift-call-budget", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at(
    "POST",
    "/api/tasks/:id/repo-unpublished",
    "gates",
    "Оставить неопубликованные изменения в рабочем месте",
    decide("task.repo-unpublished.keep", "yes", false, {
      expectBy: BY_TASK,
      pinned: true,
      aliases: [{ name: "task.repo-unpublished.discard", title: "Отменить неопубликованные изменения" }],
    }),
  ),

  // ── Сбои
  at(
    "GET",
    "/api/tasks/:id/triage",
    "failures",
    "Что случилось — карточка сбоя",
    read("failure.view", VIEW, { pinned: true, noWebButton: "карточка сбоя, которую веб показывает в ленте; только чтение своего" }),
  ),
  at("POST", "/api/tasks/:id/triage", "failures", "Разобраться в сбое", work("failure.triage", RETRY, { pinned: true })),
  at(
    "POST",
    "/api/tasks/:id/failure-card",
    "failures",
    "Повторить шаг после сбоя",
    work("failure.retry", RETRY, {
      pinned: true,
      note: "Ручка общей карточки «Что-то пошло не так» (stepKind generic). Повтор упавшей проверки — запуск той же проверки (task.aqa / task.qa, кнопки «Запустить AQA» / «Запустить QA»); повтор шага Менеджера или Разработчика — «Запустить задачу заново» (task.run). Так шлёт веб, так выбирает и программа (osina failure retry, поле retryVia в «что задаче нужно»)",
      aliases: [
        { name: "failure.to-manager", title: "Вернуть Менеджеру / начать задачу заново" },
        { name: "failure.to-developer", title: "Поручить Разработчику разобраться в сбое" },
      ],
    }),
  ),
  at("POST", "/api/tasks/:id/abandon-fix", "failures", "Отказаться от починки", decide("failure.abandon", "yes", false, { expectBy: BY_TASK, pinned: true })),
  at("POST", "/api/tasks/:id/publish-retry", "failures", "Повторить публикацию", work("failure.publish", RETRY)),

  // ── Код, превью и рабочие места
  at(
    "GET",
    "/api/projects/:id/preview",
    "code",
    "Превью проекта: состояние",
    work("project.preview.view", { no: "просмотр с побочным действием: может поднять превью и продлевает жизнь рабочего места" }, {
      note: "Уровень «работа», а не «чтение»: обработчик поднимает превью, продлевает рабочее место и отдаёт ссылку с пропуском — ключ «чтение» не должен тратить ресурсы стенда и получать пропуск",
    }),
  ),
  at("POST", "/api/projects/:id/preview", "code", "Поднять превью", work("project.preview.start", START)),
  at(
    "GET",
    "/api/projects/:projectId/files",
    "code",
    "Файлы проекта",
    read("project.code.ls", VIEW, { note: "Побочное действие: обработчик делает git fetch в рабочем месте" }),
  ),
  at(
    "GET",
    "/api/projects/:projectId/files/content",
    "code",
    "Содержимое файла",
    read("project.code.cat", VIEW, {
      keyObligation: "С1а: для ключа — только файлы, которые отслеживает git; скрытые от git (.env* и подобные) — отказ",
      note: "Для браузера читает любой файл рабочего места, включая .env*",
    }),
  ),
  at("GET", "/api/projects/:projectId/commits", "code", "Коммиты", read("project.code.commits", VIEW)),
  at("GET", "/api/projects/:projectId/commits/:sha/diff", "code", "Изменения коммита", read("project.code.diff", VIEW)),
  at("GET", "/api/projects/:id/worktrees", "code", "Рабочие места задач", read("project.worktree.list", VIEW)),
  at(
    "DELETE",
    "/api/tasks/:id/worktree",
    "code",
    "Убрать рабочее место задачи",
    work("task.worktree.remove", { no: "без флагов убирает только безопасное место (всё опубликовано)" }, {
      bodyRaises: [
        { field: "force", to: "decisions", when: "в адресе ?force=1|true", why: "убирает место с неопубликованной работой — необратимо" },
        { field: "ignorePreview", to: "decisions", when: "в адресе ?ignorePreview=1|true", why: "убирает место, на котором держится превью проекта" },
      ],
    }),
  ),

  // ── Подключения
  at("GET", "/api/projects/:id/github-token", "connections", "Ключ GitHub проекта: задан ли", read("project.github.token-view", VIEW)),
  at("PUT", "/api/projects/:id/github-token", "connections", "Задать ключ GitHub проекта", configure("project.github.token-set", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/github-token", "connections", "Убрать ключ GitHub проекта", configure("project.github.token-remove", SECRET_WRITE, false)),
  at("GET", "/api/projects/:id/github-ssh-key", "connections", "SSH-ключ GitHub проекта", read("project.github.ssh-view", VIEW)),
  at("PUT", "/api/projects/:id/github-ssh-key", "connections", "Задать SSH-ключ GitHub проекта", configure("project.github.ssh-set", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/github-ssh-key", "connections", "Убрать SSH-ключ GitHub проекта", configure("project.github.ssh-remove", SECRET_WRITE, false)),
  at("POST", "/api/projects/:id/github-ssh-key/generate", "connections", "Создать SSH-ключ GitHub проекта", configure("project.github.ssh-generate", SECRET_WRITE, false)),
  at("POST", "/api/projects/:id/github-ssh-key/check", "connections", "Проверить SSH-ключ GitHub проекта", work("project.github.ssh-check", OWN_SETTING)),
  at("GET", "/api/projects/:id/github-app", "connections", "Приложение GitHub у проекта", read("project.github.app-view", VIEW)),
  at("POST", "/api/projects/:id/github-app/install-url", "connections", "Подключить приложение GitHub (ссылка на установку)", configure("project.github.app-install", SECRET_WRITE, false)),
  at("POST", "/api/projects/:id/github-app/refresh", "connections", "Перечитать установку приложения GitHub", work("project.github.app-refresh", OWN_SETTING)),
  at("GET", "/api/github/app/callback", "connections", "Возврат после установки приложения GitHub", webOnly("oauth-callback")),
  at("POST", "/api/github/app/webhook", "connections", "Сообщения от GitHub", webOnly("github-webhook")),
  at("GET", "/api/me/github-token", "connections", "Личный ключ GitHub: задан ли", read("me.github-token-view", VIEW)),
  at("PUT", "/api/me/github-token", "connections", "Задать личный ключ GitHub", configure("me.github-token-set", SECRET_WRITE, false)),
  at("DELETE", "/api/me/github-token", "connections", "Убрать личный ключ GitHub", configure("me.github-token-remove", SECRET_WRITE, false)),
  at("GET", "/api/me/github-ssh-key", "connections", "Личный SSH-ключ GitHub", read("me.github-ssh-view", VIEW)),
  at("PUT", "/api/me/github-ssh-key", "connections", "Задать личный SSH-ключ GitHub", configure("me.github-ssh-set", SECRET_WRITE, false)),
  at("DELETE", "/api/me/github-ssh-key", "connections", "Убрать личный SSH-ключ GitHub", configure("me.github-ssh-remove", SECRET_WRITE, false)),
  at("POST", "/api/me/github-ssh-key/generate", "connections", "Создать личный SSH-ключ GitHub", configure("me.github-ssh-generate", SECRET_WRITE, false)),
  at("POST", "/api/me/github-ssh-key/check", "connections", "Проверить личный SSH-ключ GitHub", work("me.github-ssh-check", OWN_SETTING)),
  at("POST", "/api/me/github-login/start", "connections", "Войти через GitHub: начать", configure("me.github-login-start", SECRET_WRITE, false)),
  at("POST", "/api/me/github-login/poll", "connections", "Войти через GitHub: дождаться подтверждения", configure("me.github-login-poll", SECRET_WRITE, false)),
  at("DELETE", "/api/me/github-login/pending", "connections", "Войти через GitHub: отменить начатое", configure("me.github-login-cancel", SECRET_WRITE, false)),
  at("DELETE", "/api/me/github-login", "connections", "Отключить вход через GitHub", configure("me.github-login-remove", SECRET_WRITE, false)),
  // Подписка ChatGPT (план `chatgpt-subscription`, срез 5б): вход кодом
  // программы Codex, хранится на стенде у человека.
  at("GET", "/api/me/chatgpt-login", "connections", "Подписка ChatGPT: подключена ли", read("me.chatgpt-login-view", VIEW)),
  at("POST", "/api/me/chatgpt-login/start", "connections", "Подключить ChatGPT: начать вход кодом", configure("me.chatgpt-login-start", SECRET_WRITE, false)),
  at("DELETE", "/api/me/chatgpt-login/pending", "connections", "Подключить ChatGPT: отменить начатое", configure("me.chatgpt-login-cancel", SECRET_WRITE, false)),
  at("DELETE", "/api/me/chatgpt-login", "connections", "Отключить ChatGPT", configure("me.chatgpt-login-remove", SECRET_WRITE, false)),
  at("GET", "/api/projects/:id/linear-key", "connections", "Ключ Linear: задан ли", read("project.linear.key-view", VIEW)),
  at("PUT", "/api/projects/:id/linear-key", "connections", "Задать ключ Linear", configure("project.linear.key-set", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/linear-key", "connections", "Убрать ключ Linear", configure("project.linear.key-remove", SECRET_WRITE, false)),
  at("POST", "/api/projects/:id/linear-oauth/start", "connections", "Подключить Linear одной кнопкой (ссылка)", configure("project.linear.connect", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/linear-oauth", "connections", "Отключить Linear", configure("project.linear.disconnect", SECRET_WRITE, false)),
  at("GET", "/api/linear/oauth/callback", "connections", "Возврат после подключения Linear", webOnly("oauth-callback")),
  // ALL-73, С8: ссылка из `osina project linear connect` — браузер человека получает здесь знак и уходит в Linear.
  at("GET", "/api/linear/oauth/open", "connections", "Открыть подключение Linear по ссылке из программы", webOnly("oauth-callback")),
  at("GET", "/api/projects/:id/linear-mirror", "connections", "«Задачи из Linear двигаются сами»: состояние", read("project.linear.mirror-view", VIEW)),
  at("PUT", "/api/projects/:id/linear-mirror", "connections", "«Задачи из Linear двигаются сами»: включить или выключить", work("project.linear.mirror-set", OWN_SETTING)),
  at("GET", "/api/projects/:id/jira-key", "connections", "Ключ Jira: задан ли", read("project.jira.view", VIEW)),
  at("PUT", "/api/projects/:id/jira-key", "connections", "Задать ключ Jira", configure("project.jira.set", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/jira-key", "connections", "Убрать ключ Jira", webOnly("no-web-button")),
  at("GET", "/api/projects/:id/import/tasks", "connections", "Задачи, уже взятые из трекера", read("project.import.list", VIEW)),
  at("GET", "/api/projects/:id/import/linear/teams", "connections", "Команды Linear", read("project.import.linear-teams", VIEW)),
  at("GET", "/api/projects/:id/import/linear/projects", "connections", "Проекты Linear", read("project.import.linear-projects", VIEW)),
  at("GET", "/api/projects/:id/import/linear/issues", "connections", "Задачи Linear для выбора", read("project.import.linear-issues", VIEW)),
  at("GET", "/api/projects/:id/import/jira/teams", "connections", "Проекты Jira", read("project.import.jira-teams", VIEW)),
  at("GET", "/api/projects/:id/import/jira/issues", "connections", "Задачи Jira для выбора", read("project.import.jira-issues", VIEW)),
  at("POST", "/api/projects/:id/import", "connections", "Взять задачи из трекера", work("project.import.run", PROJECT_EDIT)),
  at("GET", "/api/projects/:id/ssh-servers", "connections", "Серверы SSH проекта", read("project.ssh.list", VIEW)),
  at("POST", "/api/projects/:id/ssh-servers", "connections", "Добавить сервер SSH", configure("project.ssh.add", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/ssh-servers/:serverId", "connections", "Убрать сервер SSH", configure("project.ssh.remove", SECRET_WRITE, false)),
  at(
    "GET",
    "/api/projects/:id/mcp-servers",
    "connections",
    "Серверы MCP проекта",
    read("project.mcp.list", VIEW, { keyObligation: "С1а: для ключа маскировать args и url серверов — в них бывают токены" }),
  ),
  at("POST", "/api/projects/:id/mcp-servers", "connections", "Добавить сервер MCP", configure("project.mcp.add", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/mcp-servers/:serverId", "connections", "Убрать сервер MCP", configure("project.mcp.remove", SECRET_WRITE, false)),
  at("POST", "/api/projects/:id/mcp-servers/:serverId/oauth/start", "connections", "Подключить сервер MCP (ссылка)", configure("project.mcp.connect", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/mcp-servers/:serverId/oauth", "connections", "Отключить сервер MCP", configure("project.mcp.disconnect", SECRET_WRITE, false)),
  at("GET", "/api/mcp/oauth/callback", "connections", "Возврат после подключения сервера MCP", webOnly("oauth-callback")),
  at("GET", "/api/projects/:id/claude-key", "connections", "Ключ подписки Claude проекта: задан ли", read("project.claude.key-view", VIEW)),
  at(
    "PUT",
    "/api/projects/:id/claude-key",
    "connections",
    "Задать ключ подписки Claude проекта",
    configure("project.claude.key-set", SECRET_WRITE, false, {
      bodyRaises: [
        {
          field: "acknowledgeApiBilling", to: "decisions",
          when: "= true",
          why: "согласие платить за задачи через API — решение человека о деньгах; агент не должен давать его за человека",
        },
      ],
    }),
  ),
  at("PATCH", "/api/projects/:id/claude-key", "connections", "Изменить настройки ключа подписки Claude проекта", configure("project.claude.key-options-set", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/claude-key", "connections", "Убрать ключ подписки Claude проекта", configure("project.claude.key-remove", SECRET_WRITE, false)),
  at("GET", "/api/projects/:id/claude-key/account", "connections", "Чей ключ подписки проекта и сколько осталось", read("project.claude.key-account", VIEW)),
  at("GET", "/api/me/claude-token", "connections", "Личный ключ подписки Claude: задан ли", read("me.claude-token-view", VIEW)),
  at("PUT", "/api/me/claude-token", "connections", "Задать личный ключ подписки Claude", configure("me.claude-token-set", SECRET_WRITE, false)),
  at("DELETE", "/api/me/claude-token", "connections", "Убрать личный ключ подписки Claude", configure("me.claude-token-remove", SECRET_WRITE, false)),
  at("GET", "/api/me/claude-token/account", "connections", "Чей личный ключ подписки и сколько осталось", read("me.claude-token-account", VIEW)),
  // Ключ API OpenAI (план `chatgpt-subscription`, срез 5а): экрана ещё нет
  // (срез 7), поэтому ключом недоступно — тем же правилом «ничего сверх
  // браузера», что и выбор поставщика проекта.
  at("GET", "/api/me/openai-key", "connections", "Личный ключ API OpenAI: задан ли", read("me.openai-key-view", VIEW, { pinned: true })),
  at("PUT", "/api/me/openai-key", "connections", "Задать личный ключ API OpenAI", configure("me.openai-key-set", SECRET_WRITE, false, { pinned: true })),
  at("DELETE", "/api/me/openai-key", "connections", "Убрать личный ключ API OpenAI", configure("me.openai-key-remove", SECRET_WRITE, false, { pinned: true })),
  at("GET", "/api/projects/:id/openai-key", "connections", "Ключ API OpenAI проекта: задан ли", read("project.openai.key-view", VIEW, { pinned: true })),
  at("PUT", "/api/projects/:id/openai-key", "connections", "Задать ключ API OpenAI проекта", configure("project.openai.key-set", SECRET_WRITE, false, { pinned: true })),
  at("DELETE", "/api/projects/:id/openai-key", "connections", "Убрать ключ API OpenAI проекта", configure("project.openai.key-remove", SECRET_WRITE, false, { pinned: true })),

  // ── Тестовые учётки
  at("GET", "/api/projects/:id/test-accounts", "credentials", "Тестовые учётки проекта", read("project.test-account.list", VIEW)),
  at("POST", "/api/projects/:id/test-accounts", "credentials", "Добавить тестовую учётку", configure("project.test-account.add", SECRET_WRITE, false)),
  at("PUT", "/api/projects/:id/test-accounts/:aid", "credentials", "Изменить тестовую учётку", configure("project.test-account.set", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/test-accounts/:aid", "credentials", "Удалить тестовую учётку", configure("project.test-account.remove", SECRET_WRITE, false)),
  at("GET", "/api/projects/:id/credentials", "credentials", "Доступы проекта (без значений)", read("project.secret.list", VIEW)),
  at("POST", "/api/projects/:id/credentials", "credentials", "Добавить доступ", configure("project.secret.add", SECRET_WRITE, false)),
  at("PATCH", "/api/projects/:id/credentials/:cid", "credentials", "Изменить доступ", configure("project.secret.info-set", SECRET_WRITE, false)),
  at("DELETE", "/api/projects/:id/credentials/:cid", "credentials", "Удалить доступ", configure("project.secret.remove", SECRET_WRITE, false)),
  at("POST", "/api/projects/:id/credentials/:cid/value", "credentials", "Задать значение доступа", configure("project.secret.value-set", SECRET_WRITE, false)),

  // ── Контекст и документы
  at("GET", "/api/projects/:id/context", "context", "Документы контекста проекта", read("project.context.list", VIEW)),
  at("POST", "/api/projects/:id/context", "context", "Загрузить документ контекста", work("project.context.add", CONTENT, { pinned: true })),
  at(
    "POST",
    "/api/projects/:id/context/:aid/confirm",
    "context",
    "Оставить документ, в котором найдено похожее на секрет",
    decide("project.context.confirm", "yes", false, { expectBy: BY_PROJECT, note: "Человек подтверждает, что найденное — не секрет; до этого документ роли не читают" }),
  ),
  at("GET", "/api/projects/:id/context-sources", "context", "Источники контекста", read("project.source.list", VIEW)),
  at("POST", "/api/projects/:id/context-sources", "context", "Подключить источник контекста", work("project.source.add", CONTENT)),
  at("POST", "/api/projects/:id/context-sources/preview", "context", "Посмотреть источник до подключения", work("project.source.preview", VIEW)),
  at("DELETE", "/api/projects/:id/context-sources/:sid", "context", "Убрать источник контекста", configure("project.source.remove", IRREVERSIBLE, false)),
  at("POST", "/api/projects/:id/context-sources/:sid/preview", "context", "Посмотреть подключённый источник", work("project.source.preview-saved", VIEW)),
  at("POST", "/api/projects/:id/context-sources/:sid/refresh", "context", "Обновить источник контекста", work("project.source.refresh", CONTENT)),
  at("PUT", "/api/projects/:id/context-sources/:sid/selection", "context", "Выбрать страницы источника", work("project.source.select", CONTENT)),
  at("PUT", "/api/projects/:id/context-sources/spec-store", "context", "Где хранить спецификации", work("project.source.spec-store", OWN_SETTING)),
  at("GET", "/api/projects/:id/documents", "context", "Документы проекта", read("project.docs.list", VIEW)),
  at("GET", "/api/projects/:id/documents/:artifactId", "context", "Документ проекта", read("project.docs.view", VIEW)),
  at("POST", "/api/projects/:id/documents/save", "context", "Сохранить новую версию документа", work("project.docs.save", CONTENT, { bodyRaises: [SECRET_CONFIRMED] })),
  at("DELETE", "/api/projects/:id/documents/:artifactId", "context", "Удалить документ", configure("project.docs.remove", IRREVERSIBLE, false)),
  at(
    "DELETE",
    "/api/projects/:id/documents",
    "context",
    "Удалить документы проекта (группой)",
    configure("project.docs.remove-all", { no: "необратимое удаление группы документов: уровень «настройки» по последствиям" }, false),
  ),

  // ── Вложения
  at("GET", "/api/projects/:id/attachments", "attachments", "Вложения проекта", read("project.attachment.list", VIEW)),
  at("POST", "/api/projects/:id/attachments", "attachments", "Приложить файл", work("project.attachment.add", CONTENT, { pinned: true })),
  at("GET", "/api/attachments/:aid/content", "attachments", "Скачать вложение", read("project.attachment.view", VIEW)),
  at("DELETE", "/api/attachments/:aid", "attachments", "Удалить вложение", configure("project.attachment.remove", IRREVERSIBLE, false)),

  // ── Агенты, роли и навыки
  at(
    "GET",
    "/api/agents",
    "agents",
    "Свои агенты",
    read("agent.list", VIEW, { keyObligation: "С1а: для ключа маскировать args и url серверов MCP агентов — в них бывают токены" }),
  ),
  at("POST", "/api/agents", "agents", "Создать агента", work("agent.create", PROJECT_EDIT)),
  at(
    "PATCH",
    "/api/agents/:id",
    "agents",
    "Изменить агента",
    configure("agent.set", { no: "настройка своего агента; конвейер её не ждёт" }, true, {
      note: "Осторожное умолчание: меняет системный промпт и модель агента, которому ассистент передаёт работу (delegate). Открытый вопрос заказчику — docs/osina-cli.md",
    }),
  ),
  at("DELETE", "/api/agents/:id", "agents", "Удалить агента", configure("agent.remove", IRREVERSIBLE, false)),
  at(
    "POST",
    "/api/agents/:id/skills",
    "agents",
    "Добавить навык агенту",
    configure("agent.skill-add", { no: "настройка своего агента; конвейер её не ждёт" }, true, {
      note: "Осторожное умолчание: навык дописывается в промпт агента. Открытый вопрос заказчику — docs/osina-cli.md",
    }),
  ),
  at("DELETE", "/api/agents/:id/skills/:skillId", "agents", "Убрать навык агента", configure("agent.skill-remove", IRREVERSIBLE, false)),
  at("POST", "/api/agents/:id/mcp-servers", "agents", "Подключить сервер MCP агенту", configure("agent.mcp-add", SECRET_WRITE, false)),
  at("DELETE", "/api/agents/:id/mcp-servers/:serverId", "agents", "Отключить сервер MCP агента", configure("agent.mcp-remove", SECRET_WRITE, false)),
  at("POST", "/api/agents/:id/mcp-servers/:serverId/oauth/start", "agents", "Подключить сервер MCP агента (ссылка)", configure("agent.mcp-connect", SECRET_WRITE, false)),
  at("DELETE", "/api/agents/:id/mcp-servers/:serverId/oauth", "agents", "Отключить вход сервера MCP агента", configure("agent.mcp-disconnect", SECRET_WRITE, false)),
  at("GET", "/api/subagents", "agents", "Роли и их модели", read("role.list", VIEW)),
  at(
    "PATCH",
    "/api/subagents/:role",
    "agents",
    "Сменить модель или усилие роли",
    configure("role.set", OWN_SETTING, true, {
      note: "Осторожное умолчание: модель и усилие ролей, которые пишут договорённость, проверяют и ревьюят работу. Открытый вопрос заказчику — docs/osina-cli.md",
    }),
  ),

  // ── Расходы и лимиты
  at("GET", "/api/usage", "usage", "Расходы", read("usage", VIEW, { pinned: true })),
  at("GET", "/api/projects/:id/usage", "usage", "Расходы проекта", read("project.usage", VIEW)),
  at("GET", "/api/tasks/:id/usage", "usage", "Расходы задачи", read("task.usage", VIEW)),
  at("GET", "/api/runs/:id/usage", "usage", "Расходы прогона", read("run.usage", VIEW)),

  // ── Настройки и язык
  at("GET", "/api/config", "settings", "Возможности стенда (что включено)", read("config", VIEW)),
  at("GET", "/api/preferences/language", "settings", "Язык интерфейса", read("settings.language", VIEW)),
  at("PUT", "/api/preferences/language", "settings", "Сменить язык интерфейса", work("settings.language-set", OWN_SETTING)),
  at("GET", "/api/preferences/doc-language", "settings", "Язык документов", read("settings.doc-language", VIEW)),
  at("PUT", "/api/preferences/doc-language", "settings", "Сменить язык документов", work("settings.doc-language-set", OWN_SETTING)),
  at("GET", "/api/preferences/ask-dev-questions", "settings", "Задавать ли вопросы о разработке", read("settings.ask-dev", VIEW)),
  at(
    "PUT",
    "/api/preferences/ask-dev-questions",
    "settings",
    "Задавать ли вопросы о разработке: изменить",
    work("settings.ask-dev-set", OWN_SETTING, {
      bodyRaises: [
        {
          field: "askDevQuestions", to: "settings",
          when: "= false",
          why: "выключает вопросы о разработке человеку: на них отвечает агент Разработчик — меняет, кто решает",
        },
      ],
    }),
  ),

  // ── Администрирование: просмотр — ключом с правом «настройки» (А-3, вариант Б), запись — никогда (В-4)
  at("GET", "/api/admin/overview", "admin", "Обзор стенда", configure("admin.overview", ADMIN_VIEW, false)),
  at("GET", "/api/admin/users", "admin", "Люди стенда", configure("admin.user.list", ADMIN_VIEW, false)),
  at(
    "GET",
    "/api/admin/cli-audit",
    "admin",
    "Журнал действий ключей всех людей стенда",
    configure("admin.audit", ADMIN_VIEW, false, {
      noWebButton: "журнал ключей всего стенда нужен администратору при разборе утечки ключа; только чтение, только администратору и только ключом с правом «настройки»",
    }),
  ),
  at("POST", "/api/admin/users/invite", "admin", "Пригласить человека", never("admin-write")),
  at("DELETE", "/api/admin/users/:id", "admin", "Удалить человека", never("admin-write")),
  at("PATCH", "/api/admin/users/:id/role", "admin", "Сменить роль человека", never("admin-write")),
  at("PATCH", "/api/admin/users/:id/blocked", "admin", "Заблокировать или разблокировать", never("admin-write")),
  at("PATCH", "/api/admin/users/:id/limit", "admin", "Лимит расходов человека", never("admin-write")),
  at("POST", "/api/admin/users/:id/recovery-link", "admin", "Ссылка на смену пароля", never("admin-write")),
  at("POST", "/api/admin/users/:id/login-as", "admin", "Войти как пользователь", never("impersonation")),
  at("GET", "/api/admin/call-budget", "admin", "Потолок вызовов стенда", configure("admin.call-budget", ADMIN_VIEW, false)),
  at("PUT", "/api/admin/call-budget", "admin", "Изменить потолок вызовов стенда", never("admin-write")),
  at("GET", "/api/admin/task-budget", "admin", "Потолок расходов на задачу", configure("admin.task-budget", ADMIN_VIEW, false)),
  at("PUT", "/api/admin/task-budget", "admin", "Изменить потолок расходов на задачу", never("admin-write")),
  at("GET", "/api/admin/projects/:id/claude-key", "admin", "Ключ подписки чужого проекта: задан ли", webOnly("no-web-button")),
  at("PUT", "/api/admin/projects/:id/claude-key", "admin", "Задать ключ подписки чужого проекта", never("admin-write")),
  at("PATCH", "/api/admin/projects/:id/claude-key", "admin", "Изменить ключ подписки чужого проекта", never("admin-write")),
  at("DELETE", "/api/admin/projects/:id/claude-key", "admin", "Убрать ключ подписки чужого проекта", never("admin-write")),
  at("GET", "/api/admin/projects/:id/claude-key/account", "admin", "Чей ключ подписки чужого проекта", webOnly("no-web-button")),
  at("POST", "/api/admin/runs/:id/claude-shared-override", "admin", "Продолжить чужую задачу на подписке стенда", never("admin-write")),
  at("POST", "/api/admin/github-app/sync", "admin", "Опросить все установки приложения GitHub", never("admin-write")),

  // ── Служебное
  at("GET", "/api/health", "service", "Жив ли сервер", read("health", VIEW)),
  at("POST", "/api/app-log", "service", "Строка журнала интерфейса", webOnly("interface-journal")),
  at("GET", "/api/diag/rls", "service", "Диагностика правил доступа к строкам", webOnly("interface-journal")),
]

/**
 * 32 «горячих» действия (§2.3 д плана): строгие описания запроса и ответа,
 * сверка ответа и ручной вывод. Срез, который закрепляет описание, ставит
 * `pinned: true` у строки и уменьшает потолок в страже.
 */
export const CLI_HOT_ACTIONS = [
  "whoami",
  "auth.keys",
  "project.list",
  "project.view",
  "task.list",
  "task.view",
  "usage",
  "task.attention",
  "task.log",
  "task.say",
  "task.answer",
  "task.create",
  "task.stop",
  "contract.view",
  "contract.approve",
  "contract.return",
  "pr.view",
  "pr.approve",
  "pr.return",
  "pr.merge",
  "check.view",
  "contract.answer",
  "check.approve",
  "check.return",
  "task.approve",
  "task.verify",
  "task.verify-close",
  "failure.view",
  "failure.retry",
  "failure.fix",
  "failure.abandon",
  "failure.triage",
] as const

/**
 * Горячие действия, у которых ещё НЕТ ручки на сервере: их добавят срезы. Страж
 * требует, чтобы каждое горячее имя было либо строкой таблицы, либо здесь.
 */
export const CLI_PLANNED_ACTIONS: Readonly<Partial<Record<(typeof CLI_HOT_ACTIONS)[number], string>>> = {}

/**
 * НЕОБРАТИМЫЕ И СТИРАЮЩИЕ ИСТОРИЮ ДЕЙСТВИЯ — поимённо, с требуемым уровнем
 * (оценка дизайна 08.12, находка 5; разделение уровней 09.12). Принцип: что
 * нельзя вернуть кнопкой — только ключ, выпущенный с паролем: уносит ленту с
 * решениями человека — «решения», материалы и настройки проекта —
 * «настройки», проект целиком — оба. Страж сверяет уровень каждой строки и
 * требует, чтобы любое удаление уровня «чтение» или «работа» стояло в
 * `CLI_REVERSIBLE_WORK` с причиной.
 */
export const CLI_IRREVERSIBLE_ACTIONS: Readonly<Record<string, CliLevel>> = {
  "project.delete": "settings+decisions",
  "task.delete": "decisions",
  "run.delete": "decisions",
  "project.docs.remove": "settings",
  "project.docs.remove-all": "settings",
  "project.source.remove": "settings",
  "project.attachment.remove": "settings",
  "agent.remove": "settings",
  "agent.skill-remove": "settings",
  "project.repo.remove": "settings",
  "project.program.remove": "settings",
  "project.secret.remove": "settings",
  "project.test-account.remove": "settings",
}

/**
 * Удаления и остановки уровня «работа» — поимённо, с причиной, почему это
 * обратимо и историю решений не стирает.
 */
export const CLI_REVERSIBLE_WORK: Readonly<Record<string, string>> = {
  "task.worktree.remove":
    "без флагов убирает только место, где всё опубликовано: его можно завести заново из ветки; с force или ignorePreview — уже «решения» (условие по адресу)",
  "task.stop": "остановка одного прогона: лента и решения остаются, задачу можно запустить снова",
  "task.revert-cancel": "отмена начатого отката: ничего не удаляет, откат можно начать снова",
  "project.launch.loop-stop": "останавливает автоматические попытки запуска; запуск можно проверить снова",
}

/**
 * Просмотры, в ответе которых ключ получает поле `expect` — отпечаток проекта
 * для решений по проекту (`expectBy: "project"`). Сервер добавляет поле только
 * вызову ключом; браузер получает прежний ответ.
 */
export const CLI_PROJECT_EXPECT_VIEWS: readonly string[] = [
  "project.view",
  "project.passport.view",
  "project.launch.view",
  "project.acceptance.view",
  "project.check-instruction.view",
  "project.check-setup.view",
  "project.context.list",
]

/** Стабильные имена строки: основное и вторые имена. */
export const cliNamesOf = (row: CliKeyRoute): readonly string[] => [row.name, ...row.aliases.map((a) => a.name)]

/** Имя параметра команды по сегменту пути перед ним: `/projects/:id` → `project`. */
const PARAM_BY_SEGMENT: Readonly<Record<string, string>> = {
  projects: "project",
  runs: "run",
  tasks: "task",
  contracts: "contract",
  "pull-requests": "pr",
  conflicts: "conflict",
  criteria: "criterion",
  "ssh-requests": "request",
  agents: "agent",
  attachments: "attachment",
  artifacts: "artifact",
  recordings: "recording",
  users: "user",
  repositories: "repo",
  programs: "program",
  "context-sources": "source",
  credentials: "credential",
  "test-accounts": "account",
  context: "document",
  documents: "document",
  checks: "check",
  "launch-check": "check",
  coverage: "criterion",
  commits: "commit",
  "mcp-servers": "server",
  "ssh-servers": "server",
  skills: "skill",
  subagents: "role",
}

/**
 * Параметры команды по порядку `:параметров` образца. Сегмента нет в словаре —
 * `null` (страж требует, чтобы такого не было).
 */
export const cliParamsOf = (path: string): readonly (string | null)[] => {
  const segments = path.split("/")
  return segments.flatMap((segment, i) => {
    if (!segment.startsWith(":")) return []
    const before = segments[i - 1] ?? ""
    return [PARAM_BY_SEGMENT[before] ?? null]
  })
}

/**
 * РУЧНЫЕ КОМАНДЫ ПРОГРАММЫ (оценки дизайна 08.12 и 09.12, находка 1). Имя
 * действия и есть слова команды: точка разделяет уровни, дефис — слова внутри
 * уровня (`check.approve` — `osina check approve`, `task.review.approve` —
 * `osina task review approve`). Двух наборов имён нет: в ответе, в адресе
 * `/api/cli/v1/<имя>`, в следе решения в ленте и в команде — одно и то же.
 *
 * Здесь перечислены действия, у которых есть РУЧНАЯ команда: задача
 * позиционным аргументом, понятные флаги, строгий вид ответа. Это обычная
 * поверхность программы — её показывает `osina --help`. Остальные действия
 * таблицы доступны под явным входом `osina x <те же слова>` с пометкой
 * «экспериментальное: имена и поля изменятся»; их имена сгруппированы так
 * же, как ручные (всё о проекте — под `project`, о задаче — под `task`).
 *
 * Словарь: решения на гейтах — `approve` / `return`; «посмотреть /
 * изменить» — `view` / `set`; решение по карточке — глаголом
 * (`task ssh-request approve`, `task program-drift add`).
 *
 * Страж программы (`surface.test.ts`) требует: у каждой ручной команды с
 * одним действием слова — это имя действия, и каждое имя здесь — ручная команда.
 */
export const CLI_MANUAL_ACTIONS: readonly string[] = [
  "whoami", "logout", "health", "usage",
  "auth.keys",
  "project.list", "project.view", "project.create", "project.set", "project.delete", "project.usage", "project.refresh", "project.passport.view", "project.passport.set", "project.passport.confirm", "project.repo.list", "project.repo.add", "project.repo.set", "project.repo.remove", "project.repo.test-command", "project.program.list", "project.program.add", "project.program.set", "project.program.remove", "project.launch.view", "project.launch.check", "project.launch.repair", "project.launch.confirm", "project.acceptance.view", "project.acceptance.set", "project.acceptance.confirm", "project.docs.list", "project.docs.view", "project.context.add", "project.code.ls", "project.code.cat", "project.preview.view", "project.secret.list", "project.secret.remove", "project.ssh.list", "project.ssh.add", "project.ssh.remove", "project.mcp.list", "project.mcp.add", "project.mcp.remove", "project.attachment.add", "project.linear.connect", "project.jira.view", "project.jira.set", "project.context.list",
  "project.check-setup.view", "project.check-setup.stand", "project.check-setup.refuse", "project.check-instruction.view", "project.check-instruction.confirm", "project.acceptance.staging-wait", "project.launch.decline", "project.claude.key-set", "project.import.list", "project.import.linear-teams", "project.import.linear-projects", "project.import.linear-issues", "project.import.jira-teams", "project.import.jira-issues", "project.import.run",
  "task.list", "task.view", "task.attention", "task.log", "task.create", "task.say", "task.answer", "task.stop", "task.split", "task.revert", "task.revert-cancel", "task.delete", "task.language.set", "task.qa", "task.aqa", "task.budget-extend", "task.close-prs", "task.close-round-prs", "task.qa-seeds.confirm", "task.program-drift.add", "task.repo-unpublished.keep", "task.revert-close", "task.approve", "task.return", "task.verify", "task.verify-close", "task.review.view", "task.review.approve", "task.review.return", "task.review.close", "task.coverage.view", "task.coverage.done", "task.ssh-request.approve", "task.conflict.approve", "task.conflict.return", "task.conflict.to-developer", "task.tests-pr.merge", "task.tests-pr.rerun", "task.tests-pr.close", "task.tests-pr.retry-transfer", "task.tests-pr.confirm-test-data", "task.ssh-request.deny", "task.program-drift.keep", "task.repo-unpublished.discard", "task.qa-seeds.skip", "task.qa-seeds.report-missing",
  "task.criterion.human-check", "task.coverage.decide", "task.external-wait-cancel", "task.revert-merged", "task.start",
  "me.claude-token-set", "me.github-token-set",
  "contract.view", "contract.approve", "contract.return",
  "pr.view", "pr.diff", "pr.approve", "pr.return", "pr.merge",
  "check.view", "contract.answer", "check.approve", "check.return", "check.decide",
  "failure.view", "failure.retry", "failure.fix", "failure.abandon", "failure.triage", "failure.to-manager", "failure.to-developer", "failure.lift-call-budget", "failure.publish",
  "admin.user.list", "admin.overview", "admin.audit",
]

const MANUAL: ReadonlySet<string> = new Set(CLI_MANUAL_ACTIONS)

/** Слово входа в экспериментальные команды: `osina x task revert-merged`. */
export const CLI_EXPERIMENTAL_WORD = "x"

/** Слова команды `osina` для действия: ручная — имя через пробел, остальные — `x <имя через пробел>`. */
export const cliCommandOf = (name: string): string => {
  const words = name.split(".").join(" ")
  return MANUAL.has(name) ? words : `${CLI_EXPERIMENTAL_WORD} ${words}`
}

/** Пример вызова для справки: `osina task list --project <project>`. */
export const cliExampleOf = (name: string, row: Pick<CliKeyRoute, "method" | "path" | "grant" | "expectBy">): string => {
  const params = cliParamsOf(row.path).map((p) => `--${p ?? "?"} <${p ?? "?"}>`)
  // Тело: запись секрета — только файлом; остальное — пустой объект JSON (поля
  // экспериментальной команды справка не обещает). Решение человека — с отпечатком.
  const data = row.method === "GET" || row.method === "DELETE" ? [] : cliIsSecretWrite(row) ? ["--from-file <file>"] : ["--data '{}'"]
  const expect = row.expectBy === undefined || typeof row.expectBy !== "string" ? [] : ["--expect <state-token>"]
  return ["osina", cliCommandOf(name), ...params, ...data, ...expect].join(" ")
}

/**
 * Условие по телу проверяется по одному телу (без сервера): `= <значение>`,
 * «задано», «есть в теле». Остальные — по смыслу; их решает сервер.
 */
export const cliWhenCheckableOnBody = (when: string): boolean =>
  when.startsWith("= ") || when.startsWith("задано") || when.startsWith("есть в теле")

/** Запись подключения или секрета: тело — только файлом или через stdin. */
export const cliIsSecretWrite = (row: Pick<CliKeyRoute, "grant">): boolean => row.grant.humanDecision !== "yes" && row.grant.humanDecision.no === SECRET_WRITE.no
