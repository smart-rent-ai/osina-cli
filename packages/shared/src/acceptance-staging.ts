import { Schema } from "effect"
import { normalizeProductionHost, type AcceptanceFormDraft, type ProfileAcceptance } from "./acceptance-preview.js"

/**
 * ШАГ «ПРИЁМКА», ВАРИАНТ В — «ВАШЕ ТЕСТОВОЕ ОКРУЖЕНИЕ ПОСЛЕ ВЛИВАНИЯ»
 * (`.omc/plans/acceptance-staging.md` §1.2–§1.3, §3.1, срез С1).
 *
 * Для читателя-аналитика. У заказчика есть тестовое окружение (staging) —
 * постоянный сайт, куда его CI сам выкладывает основную ветку после каждого
 * вливания. При варианте В система вливает работу задачи после одобрения
 * кода, ждёт, пока на staging появится версия с этой задачей, и QA проверяет
 * там. На панели «Приёмка» человек отвечает на вопросы:
 * - адрес staging и окружение GitHub, в которое CI его выкладывает (по нему
 *   система узнаёт, какая версия сейчас на staging);
 * - какие там данные: только тестовые — или есть настоящие, и тогда проверяем
 *   только под отдельной учёткой для проверок (обычный пользователь сайта,
 *   заведённый для нас, со своими данными и без доступа к чужим);
 * - адрес боевого сайта (туда наш браузер не ходит) или «боевого сайта нет»;
 * - сколько ждать выкладку, прежде чем сказать «не дождались».
 *
 * Ответы живут в том же разделе паспорта «Приёмка», что и у варианта Б.
 */

/** Потолок ожидания выкладки по умолчанию — решение заказчика 28.09: 2 часа
 * заказчикам и 1 час для self-dev-ai (там выкатка стенда ~10–25 минут). */
export const STAGING_WAIT_DEFAULT_MINUTES = 120
export const STAGING_WAIT_SELF_MINUTES = 60

/**
 * Потолок ожидания по умолчанию для проекта. `ownStand` — адрес staging
 * совпадает с адресом самого стенда: это self-dev-ai, который проверяет сам
 * себя на своём стенде (§1.4). Один ответ на сервер и экран.
 */
export const stagingWaitDefault = (ownStand: boolean): number =>
  ownStand ? STAGING_WAIT_SELF_MINUTES : STAGING_WAIT_DEFAULT_MINUTES

/** Действующий потолок ожидания: ответ человека или умолчание. */
export const stagingWaitMinutesOf = (form: ProfileAcceptance, ownStand: boolean): number =>
  form.stagingWaitMinutes ?? stagingWaitDefault(ownStand)

/**
 * ПОМЕТКИ СНИМКА ПРОВЕРКИ В СВЕРХ ОТВЕТОВ (`acceptance_checks.plan`,
 * `.omc/plans/onboarding-min.md` С4). Необязательные: старые снимки их не
 * знают и читаются как «нет».
 * - `loginWall` — мягкий признак входа (О-1): учётки у проверки не было, а
 *   страница после загрузки похожа на вход (путь совпал со страницей входа или
 *   видно поле пароля). Исход остаётся `found`: QA увидит только страницу
 *   входа, и карточка сразу предлагает поля учётки.
 * - `ownStand` — площадка распознана как наш собственный стенд (§1.4): у него
 *   свой потолок ожидания, а подтверждать его без учётки нельзя.
 */
export type StagingCheckMarks = {
  readonly loginWall?: true
  readonly ownStand?: true
}

/** Хост адреса staging (без схемы и пути) или `null`, если это не адрес. */
export const stagingHostOf = (url: string | undefined): string | null => {
  if (url === undefined) return null
  try {
    const parsed = new URL(url.trim())
    return parsed.protocol === "https:" ? parsed.hostname.toLowerCase().replace(/\.$/, "") : null
  } catch {
    return null
  }
}

/**
 * В адресе тестового окружения спрятан секрет или лишнее: логин и пароль
 * (`https://user:pass@host`), параметры (`?token=…`) или якорь. Адрес
 * показывается на карточке, уходит роли в бриф и в журнал проверки — секрету
 * там не место; вход на сайт — только через «Доступы». Не адрес вовсе —
 * `false` (об этом скажет другая проверка).
 */
export const stagingUrlHasSecret = (url: string | undefined): boolean => {
  if (url === undefined) return false
  const raw = url.trim()
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return false
  }
  return parsed.username !== "" || parsed.password !== "" || raw.includes("?") || raw.includes("#")
}

/** Почему по разделу нельзя начинать проверку варианта В. */
export type StagingFormRefusal =
  /** Адреса staging нет или он не https. */
  | "staging_url_missing"
  /** В адресе staging логин, пароль, параметры или якорь. */
  | "staging_url_has_secret"
  /** Окружение GitHub, куда выкладывается staging, не названо. */
  | "environment_missing"
  /** На вопрос о данных ещё не ответили. */
  | "data_unanswered"
  /** Данные настоящие или неизвестны, а отдельной учётки нет — В не подходит. */
  | "real_data"
  /** «Есть настоящие, проверяем под учёткой» — а учётка не выбрана. */
  | "isolated_without_account"
  /** Нет ни боевого адреса, ни «боевого сайта нет». */
  | "production_missing"
  /** Адрес staging и есть боевой сайт — туда не ходим. */
  | "staging_is_production"

/** Можно ли начинать проверку В по этим ответам. Одно правило на сервер и экран. */
export const stagingFormRefusal = (form: ProfileAcceptance | null): StagingFormRefusal | null => {
  if (stagingUrlHasSecret(form?.stagingUrl)) return "staging_url_has_secret"
  const host = stagingHostOf(form?.stagingUrl)
  if (form === null || host === null) return "staging_url_missing"
  if (form.environment === undefined || form.environment.trim() === "") return "environment_missing"
  if (form.previewData === undefined) return "data_unanswered"
  if (form.previewData === "real_or_unknown") return "real_data"
  if (form.previewData === "isolated" && form.access?.testAccountCredential === undefined) {
    return "isolated_without_account"
  }
  if (form.productionHost === undefined && form.noProduction !== true) return "production_missing"
  if (form.productionHost !== undefined && hostIsProduction(host, form.productionHost)) return "staging_is_production"
  return null
}

/** Хост staging — это боевой сайт или его поддомен (`www.` не в счёт). Одно
 * правило на проверку раздела и на черновик роли. */
const hostIsProduction = (stagingHost: string, productionHost: string): boolean => {
  const production = normalizeProductionHost(productionHost)
  if (production === null) return false
  const base = production.replace(/^www\./, "")
  return stagingHost === base || stagingHost.endsWith(`.${base}`)
}

/**
 * СЛИТЬ ЧЕРНОВИК ПОЛЕЙ «ПРИЁМКИ» С НОВОЙ ЗАПИСЬЮ РОЛИ (`.omc/plans/acceptance-chat-fill.md`
 * Р-2). Роль спрашивает по одному вопросу и записывает ответы по мере их
 * получения, поэтому новая запись дополняет черновик, а не заменяет его:
 * иначе каждый ответ стирал бы предыдущие. Названное заново поле побеждает;
 * способы входа (`access`) сливаются по отдельности. Взаимоисключающие ответы
 * снимают друг друга: адрес боевого сайта отменяет «боевого сайта нет» и
 * наоборот, названный файл выкладки отменяет «выкладывает внешний хостинг».
 */
export const mergeAcceptanceFormDraft = (
  prev: AcceptanceFormDraft | null,
  next: AcceptanceFormDraft,
): AcceptanceFormDraft => {
  const base: AcceptanceFormDraft = prev ?? {}
  const { noProduction, productionHost, externalHosting, deployWorkflow, ...rest } = { ...base, ...next }
  const access2 =
    base.access === undefined && next.access === undefined ? undefined : { ...base.access, ...next.access }
  const production =
    next.productionHost !== undefined
      ? { productionHost: next.productionHost }
      : next.noProduction === true
        ? { noProduction: true as const }
        : {
            ...(productionHost === undefined ? {} : { productionHost }),
            ...(noProduction === undefined ? {} : { noProduction }),
          }
  const deploy =
    next.deployWorkflow !== undefined
      ? { deployWorkflow: next.deployWorkflow }
      : next.externalHosting === true
        ? { externalHosting: true as const }
        : {
            ...(deployWorkflow === undefined ? {} : { deployWorkflow }),
            ...(externalHosting === undefined ? {} : { externalHosting }),
          }
  return { ...rest, ...production, ...deploy, ...(access2 === undefined ? {} : { access: access2 }) }
}

/** Почему черновик полей «Приёмки» не записан. */
export type AcceptanceFormDraftRefusal =
  /** Названный вариант на этом стенде выключен (или его ещё нет). */
  | "variant_unavailable"
  /** Роль назвала «Запустить у нас», а он проекту не предлагается: без
   * премиума — только проекту, где он уже действует (срез С4 `all32-slots`). */
  | "ours_premium"
  /** Адрес тестового окружения — не `https://…`. */
  | "staging_url_not_https"
  /** В адресе тестового окружения логин, пароль, параметры или якорь. */
  | "staging_url_has_secret"
  /** Адрес тестового окружения совпадает с боевым сайтом. */
  | "staging_is_production"

/**
 * Проверка черновика ПОСЛЕ слияния — чистая функция, одно правило на сервер
 * и тесты. `variants` — какие варианты без нашего превью включены на стенде
 * ({@link acceptanceVariantsOn} из `onboarding.ts`); «запустить у нас»
 * доступен, если проекту он предлагается (`oursOffered`, срез С4). Вариант проверяется, только если его назвала ЭТА запись
 * (`incoming`): вариант, записанный раньше и выключенный на стенде позже, не
 * должен запирать запись остальных полей — карточка сама покажет его «скоро».
 * Боевой сайт — и из черновика, и из уже сохранённого раздела «Приёмка»
 * (`savedProductionHost`): адрес тестового окружения не может совпадать ни с
 * одним. Существование названных доступов здесь НЕ проверяется: роль
 * записывает имя в том же ходе, что и сам доступ, а проверку делает
 * «Проверить» на карточке.
 */
export const acceptanceFormDraftRefusal = (
  draft: AcceptanceFormDraft,
  variants: readonly ("their_pr" | "staging" | "none" | "self_check")[],
  opts: {
    readonly incoming?: AcceptanceFormDraft
    readonly savedProductionHost?: string
    /** Предлагается ли проекту «Запустить у нас» (`acceptanceOursOffered`);
     * нет поля — предлагается, как до среза С4. */
    readonly oursOffered?: boolean
  } = {},
): AcceptanceFormDraftRefusal | null => {
  const named = (opts.incoming ?? draft).variant
  if (named === "ours" && opts.oursOffered === false) return "ours_premium"
  if (named !== undefined && named !== "ours" && !variants.includes(named)) {
    return "variant_unavailable"
  }
  if (draft.stagingUrl !== undefined) {
    if (stagingUrlHasSecret(draft.stagingUrl)) return "staging_url_has_secret"
    const host = stagingHostOf(draft.stagingUrl)
    if (host === null) return "staging_url_not_https"
    const productions = [draft.productionHost, opts.savedProductionHost].filter(
      (h): h is string => h !== undefined,
    )
    if (productions.some((p) => hostIsProduction(host, p))) return "staging_is_production"
  }
  return null
}

/** Окружение GitHub, которое по имени — боевое: туда не ходим (§3.5 п. 3).
 * `production`, `prod`, `live` и их варианты с приставкой (`prod-eu`,
 * `production_2`, `live-shop`), без учёта регистра. */
export const isProductionEnvironment = (name: string): boolean =>
  /^(production|prod|live)([-_.\s].*)?$/i.test(name.trim())

/**
 * ИСХОД ПРОВЕРКИ ВАРИАНТА В НА ОНБОРДИНГЕ (§1.3).
 *
 * - `found` — нашли версию staging по выкладкам GitHub в названное окружение,
 *   она есть в ветке, куда система вливает работу проекта, наш браузер
 *   открыл staging (и вошёл учёткой), есть снимок экрана;
 * - `no_github` / `no_key` / `github_error` / `token_scope` — GitHub не
 *   прочитан (нет репозитория, ключа, ответа или прав на выкладки);
 * - `no_deployments` — в окружении нет ни одной удачной выкладки;
 * - `staging_not_from_branch` — версия staging не из ветки, куда система
 *   вливает работу проекта: наши вливания туда не попадут;
 * - `deploy_workflow_unknown` — не определили, кто выкатывает staging:
 *   workflow выкладки в ветке нет (или их несколько), а в окружении есть
 *   выкладки Actions (`detail: not_detected`) или вперемешку Actions и
 *   внешнего хостинга (`mixed`); или названного человеком файла нет в ветке
 *   (`not_found`). Без этого выкладки служебных workflow неотличимы от
 *   настоящей — проверка отказывает. Выкладки только внешнего хостинга
 *   (GitHub App) без workflow — не отказ, а источник `app`;
 * - `production_refused` — окружение боевое или адрес staging ведёт на боевой
 *   сайт;
 * - `unsafe_target` — адрес не https, нестандартный порт, внутренняя сеть;
 * - `unreachable` / `auth_failed` — staging не открылся / не пустили (в том
 *   числе вход учёткой не удался — `detail: login_failed`);
 * - `access_unreadable` — доступ не прочитан; `browser_unavailable` — нет
 *   браузера; `screenshot_failed` — снимок не снялся; `interrupted` —
 *   проверку прервал перезапуск сервера.
 */
export const StagingOutcome = Schema.Literal(
  "found",
  "no_github",
  "no_key",
  "github_error",
  "token_scope",
  "no_deployments",
  "staging_not_from_branch",
  "deploy_workflow_unknown",
  "production_refused",
  "unsafe_target",
  "unreachable",
  "auth_failed",
  "access_unreadable",
  "browser_unavailable",
  "screenshot_failed",
  "interrupted",
  /** Наш собственный стенд: учётка для проверок — администратор (или роль не
   * прочитана; без учётки — когда страницы входа нет, `onboarding-min.md` С4,
   * Н-1). Проверять под ней нельзя. */
  "account_privileged",
)
export type StagingOutcome = typeof StagingOutcome.Type

/**
 * ВЫКЛАДКА ОСНОВНОЙ ВЕТКИ, НАЙДЕННАЯ В КОДЕ (подсказка панели, §1.3). Workflow
 * GitHub Actions, который на push в ветку выкладывает её в окружение.
 * `deployPaths` — только из ЯВНОГО `on.push.paths` (папки, изменения в которых
 * запускают выкладку); при `paths-ignore`, `!…`, `workflow_run` или нескольких
 * таких workflow поле пусто — «неизвестно», и система не утверждает «не
 * раскатывается», а просто ждёт.
 */
export const StagingDeployHint = Schema.Struct({
  /** Путь файла workflow (`.github/workflows/deploy-stage.yml`). */
  workflow: Schema.String,
  /** Окружение GitHub из `environment:` задания. */
  environment: Schema.String,
  /** Ветка, push в которую запускает выкладку. */
  branch: Schema.String,
  deployPaths: Schema.optional(Schema.Array(Schema.String)),
})
export type StagingDeployHint = typeof StagingDeployHint.Type

/**
 * ПРОВЕРКА ИДЁТ НЕ НА НАШЕМ ПРЕВЬЮ, А НА САЙТЕ ЗАКАЗЧИКА: превью PR (Б) или
 * тестовое окружение после вливания (В). Одно правило на все места, где
 * решается «поднимать ли наше превью» (`.omc/plans/acceptance-staging.md` §3.1,
 * перепись литерала `'their_pr'`).
 */
export const isExternalTarget = (mode: string | null | undefined): mode is "their_pr" | "staging" =>
  mode === "their_pr" || mode === "staging"

/**
 * КОД ВЛИВАЕТСЯ ДО ПРОВЕРКИ (`.omc/plans/self-check-way.md` §6.0). Для
 * читателя-аналитика: при способах В «тестовое окружение» и Д «проверяю сам на
 * своём стенде» код задачи вливается в основную ветку сразу после одобрения на
 * Гейте 2, а смотрят его уже на стенде заказчика, после выкладки. Отсюда общие
 * правила обоих способов: вливание «на Гейте 2» (не «на Гейте 4»), ожидание
 * выкладки, откат влитого. Одно правило вместо сравнений с `'staging'`.
 */
export const mergesBeforeCheck = (mode: string | null | undefined): mode is "staging" | "self_check" =>
  mode === "staging" || mode === "self_check"

/**
 * НАШ БРАУЗЕР НЕ ОТКРЫВАЕТСЯ (`.omc/plans/self-check-way.md` §6.0). Для
 * читателя-аналитика: при Г «смотреть нечего» показать продукт негде, а при Д
 * его смотрит сам человек на своём стенде — наш QA в обоих случаях не
 * участвует. Поэтому критерий «на экране» читается как «проверите вы», а
 * превью у нас не поднимается.
 */
export const noOurBrowser = (mode: string | null | undefined): mode is "none" | "self_check" =>
  mode === "none" || mode === "self_check"

/**
 * ОТМЕТКИ СПОСОБА Д НА ЗАДАЧЕ (`.omc/plans/self-check-way.md` §6.1, В-2):
 * - `self_check_waiting` — код влит (или вливается), ждём выкладку на стенд
 *   заказчика;
 * - `self_check_ready` — код на стенде (или человек сказал «не ждать»):
 *   ждём проверки человека.
 * Ставит их конвейер Д: старт проверок после Гейта 2, хвост AQA и фоновый
 * проход ожидания (`staging-wait.ts`).
 */
export const SELF_CHECK_MARK_CODES = ["self_check_waiting", "self_check_ready"] as const
export type SelfCheckMarkCode = (typeof SELF_CHECK_MARK_CODES)[number]
export const isSelfCheckMark = (value: string | null | undefined): value is SelfCheckMarkCode =>
  value === "self_check_waiting" || value === "self_check_ready"

/**
 * ОСТАНОВКИ ОЖИДАНИЯ СПОСОБА Д (`.omc/plans/self-check-way.md` §6.4). Коды —
 * те же, что у способа В: ключу GitHub не хватает прав, ключа нет, настройки
 * проверки не читаются, выкладка с правкой задачи упала, вливание откатили.
 * Для читателя-аналитика: на таких остановках ждать дальше бесполезно — у
 * задачи остаются кнопки «Проверить выкладку снова», «Не ждать — проверю сам
 * сейчас» и «Закрыть без принятия».
 */
export const SELF_CHECK_STOP_CODES = [
  "token_scope",
  "github_unreadable",
  "plan_unreadable",
  "deployment_failed",
  "staging_reverted",
] as const
export type SelfCheckStopCode = (typeof SELF_CHECK_STOP_CODES)[number]

/** Остановки Д, с которых «Не ждать — проверю сам сейчас» ведёт к проверке
 * (§6.1, строка «Не ждать»): все, кроме «вливание откатили» — откаченный код
 * проверять нечего. */
export const SELF_CHECK_NOT_WAITING_FROM = [
  "self_check_waiting",
  "token_scope",
  "github_unreadable",
  "plan_unreadable",
  "deployment_failed",
] as const

/**
 * ЧТО ИЗВЕСТНО О ВЕРСИИ НА СТЕНДЕ, КОГДА ЗАДАЧА Д ГОТОВА К ПРОВЕРКЕ
 * (`.omc/plans/self-check-way.md` §6.4 «Переход в self_check_ready»). Едет в
 * строке ленты перехода — из неё собирается карточка «Проверьте на своём
 * стенде» (срез 3):
 * - `stagingUrl` — адрес стенда из подтверждённой проверки;
 * - `stagingSha` — версия на стенде (`null` — не знаем: окружение GitHub не
 *   названо или человек сказал «не ждать»);
 * - `mergeSha` — коммит вливания задачи;
 * - `deployedAt` — когда версию выложили (время GitHub); нет — `seenAt`,
 *   когда мы её увидели;
 * - `neighbourTasks`/`neighbourOthers` — что ещё на стенде, влитое после
 *   задачи: названия задач этого проекта и число прочих изменений;
 * - `unconfirmed` — версию на стенде мы не подтвердили;
 * - `noDeploy` — правка не выкладывается на стенд (файлы вне путей выкладки).
 */
export type SelfCheckReadyFacts = {
  readonly stagingUrl: string
  readonly stagingSha: string | null
  readonly mergeSha: string | null
  readonly deployedAt?: string
  readonly seenAt: string
  readonly neighbourTasks: readonly string[]
  readonly neighbourOthers: number
  readonly unconfirmed: boolean
  readonly noDeploy: boolean
}

/**
 * МОЖНО ЛИ НАЧИНАТЬ ПРОВЕРКУ СПОСОБА Д по ответам раздела «Приёмка» — одно
 * правило на сервер и экран (`.omc/plans/self-check-way.md` §3, §6.2). Нужен
 * только адрес стенда без секретов в нём. Окружение GitHub необязательно: без
 * него мы не узнаем, когда стенд обновился, и человек подтверждает это
 * отдельно. Вопросы о данных, учётке и боевом сайте у Д не задаются — наш
 * браузер стенд не открывает.
 */
export const selfCheckFormRefusal = (
  form: ProfileAcceptance | null,
): "staging_url_has_secret" | "staging_url_missing" | null => {
  if (stagingUrlHasSecret(form?.stagingUrl)) return "staging_url_has_secret"
  if (form === null || stagingHostOf(form.stagingUrl) === null) return "staging_url_missing"
  return null
}

/** Пометка снимка проверки способа Д: `deployDetect` — названо окружение
 * GitHub, и по его выкладкам мы узнаём, что код задачи уже на стенде. Нет —
 * узнать нельзя, карточка придёт сразу после вливания с предупреждением. */
export type SelfCheckMarks = {
  readonly deployDetect: boolean
}

/**
 * КОД ПРОВЕРЯЮЩЕГО (развилка (л), §2.4): задача, чей дифф затрагивает эти
 * пути, меняет саму проверку — при варианте В её проверяет уже изменённый
 * проверяющий. Гейты 3–4 помечают такую задачу «изменение затрагивает
 * проверку — посмотрите сами». Данные, не код: список правится здесь.
 */
export const CHECKER_PATHS: readonly string[] = [
  "packages/server/src/_orchestrator/**",
  "packages/server/src/subagents/**",
  "packages/server/src/_orchestrator/ui-check-bridge.ts",
  "packages/server/src/_orchestrator/ui-scenario.ts",
  "packages/server/src/_orchestrator/verification-target.ts",
  "packages/server/src/_orchestrator/target-guard.ts",
  "packages/server/src/onboarding/launch-env.ts",
  "packages/server/src/app.ts",
]

/**
 * ПУТЬ ПОДХОДИТ ПОД ШАБЛОН — упрощённые правила шаблонов путей GitHub
 * Actions: `**` — любые папки, `*` — любые символы внутри одного имени, `?` —
 * один символ; шаблон, оканчивающийся на `/`, закрывает всё под папкой.
 */
export const pathMatchesGlob = (path: string, glob: string): boolean => {
  const pattern = glob.endsWith("/") ? `${glob}**` : glob
  let re = ""
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i] ?? ""
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        const slash = pattern[i + 2] === "/"
        re += slash ? "(?:.*/)?" : ".*"
        i += slash ? 2 : 1
      } else {
        re += "[^/]*"
      }
    } else if (ch === "?") {
      re += "[^/]"
    } else {
      re += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&")
    }
  }
  return new RegExp(`^${re}$`).test(path)
}

/** Затрагивает ли дифф код проверяющего. */
export const touchesChecker = (files: readonly string[]): boolean =>
  files.some((f) => CHECKER_PATHS.some((g) => pathMatchesGlob(f, g)))

/**
 * ОЖИДАНИЕ ТЕСТОВОГО ОКРУЖЕНИЯ (`.omc/plans/acceptance-staging.md` §3.5–§3.6,
 * срез С2). Не остановка, а отметка на задаче: проверка не идёт и места
 * параллельной работы не занимает, а фоновый проход сам начнёт её, когда на
 * staging появится версия с задачей.
 * - `staging_waiting` — код одобрен: ждём вливания и выкладки; потолок
 *   ожидания отсчитывается с одобрения кода на Гейте 2;
 * - `gate2_pending` — код ещё не одобрен (проверку запустили до Гейта 2):
 *   ждём без потолка — время решения человека в потолок не входит.
 */
export const STAGING_WAIT_CODES = ["staging_waiting", "gate2_pending"] as const
export type StagingWaitCode = (typeof STAGING_WAIT_CODES)[number]
export const isStagingWaitCode = (value: string | null | undefined): value is StagingWaitCode =>
  value === "staging_waiting" || value === "gate2_pending"

/**
 * ПРОГОН, ЗАКРЫТЫЙ ОЖИДАНИЕМ ВЫКЛАДКИ. Когда проверке смотреть ещё нечего (код
 * не влит или не выложен на тестовое окружение), прогон кончается, а задача
 * получает отметку ожидания — дальше проверку начнёт фоновый проход сам. В базе
 * такой прогон записан как `failed` с этой причиной (на неё опираются проход и
 * запросы), но для человека это не сбой: экран показывает «ждёт выкладку» и не
 * предлагает «Повторить». Пишет причину `core.ts` (ветка `lifted.kind === "wait"`).
 * Когда ожидание передало работу проверке (или проверка стала не нужна),
 * прогон становится `done` с той же причиной — «ожидание выкладки завершено»
 * (`settleStagingWaitRun` на сервере).
 */
export const STAGING_WAIT_RUN_ERROR = "waiting for staging"
export const isStagingWaitRunError = (error: string | null | undefined): boolean =>
  error === STAGING_WAIT_RUN_ERROR

/** Чего ждём — для строки «Ждём тестовое окружение» (§1.2). */
export type StagingWaitReason = "gate2_pending" | "merge_pending" | "deploy_pending" | "unreadable"

/** Сколько раз подряд система сама повторяет проверку: «staging сказал
 * готово, а подъём не дошёл до цели» (на пару вливание:версия) и «staging не
 * работал / выкладка упала не по вине задачи — вышла новая версия» (N11). */
export const STAGING_RETRY_MAX = 3

/** Имя службы нашей системы в ответе `/api/health`: так проверка узнаёт, что
 * тестовое окружение — стенд self-dev-ai (он проверяет сам себя), даже если
 * адрес другой (IP, второе имя) — §11 п. 9. */
export const SELF_DEV_STAND_SERVICE = "self-developer-ai"

/**
 * «ПРИНЯТЬ БЕЗ ПРОВЕРКИ НА ТЕСТОВОМ ОКРУЖЕНИИ» (`.omc/plans/acceptance-staging.md`
 * §11 п. 1). Для читателя-аналитика. При варианте В задачу можно принять
 * (Гейт 4 «сошлось»), только когда последняя влитая версия прошла проверку на
 * staging. Бывает, что проверить её там нельзя вовсе: правка только
 * документации не раскатывается, выкладка не пришла или упала, окружение не
 * работает или не пускает, человек нажал «Не ждать», проверку оборвал
 * перезапуск. Тогда задача с такой остановкой принимается отдельной кнопкой с
 * подтверждением, а в истории остаётся отметка «не проверено на тестовом
 * окружении».
 *
 * Список — ровно семь остановок §11 п. 1 (он главнее остального плана): там
 * проверить на staging действительно нельзя или человек сам отказался ждать.
 * НЕ входят: «вливание откатили» (`staging_reverted` — свой путь: новый ход
 * или удаление задачи), «код не влит» (`not_merged` — невлитое не
 * принимается никогда), наши сбои чтения и остановки, которые лечатся
 * исправлением настроек (права ключа GitHub, роль учётки, боевой или
 * небезопасный адрес, запуск не состоялся) — их карточки говорят, что
 * поправить, и «Повторить проверку» после этого проверит по-настоящему.
 */
export const ACCEPT_UNVERIFIED_STOP_CODES = [
  "no_deploy_expected",
  "cancelled",
  "staging_not_updated",
  "deployment_failed",
  "staging_broken",
  "auth_failed",
  "interrupted",
] as const
export type AcceptUnverifiedStopCode = (typeof ACCEPT_UNVERIFIED_STOP_CODES)[number]

/** Можно ли при этой остановке задачи принять её без проверки на staging. */
export const canAcceptUnverified = (code: string | null | undefined): code is AcceptUnverifiedStopCode =>
  code !== null && code !== undefined && (ACCEPT_UNVERIFIED_STOP_CODES as readonly string[]).includes(code)

/**
 * ПОЧЕМУ ГЕЙТ 4 «СОШЛОСЬ» У ЗАДАЧИ В ЗАКРЫТ (§3.7, §11 п. 1):
 * - `unmerged` — есть невлитый PR кода задачи (в том числе публикация ещё
 *   идёт): принять невлитое исправление нельзя никогда;
 * - `unverified` — последняя влитая версия ещё не прошла проверку на staging
 *   (ждём выкладку, проверка идёт или остановилась).
 * `null` — закрыт не был: принять можно.
 */
export const StagingGate4Block = Schema.Literal("unmerged", "unverified")
export type StagingGate4Block = typeof StagingGate4Block.Type

/**
 * СОСТОЯНИЕ ЗАДАЧИ ВАРИАНТА В ДЛЯ ЭКРАНА (ответ `GET /api/runs/:id`). Один
 * ответ сервера на «Следующий шаг», «Путь задачи», карточку Гейта 4 и метку
 * задачи — экран его не пересчитывает.
 */
export const StagingTaskState = Schema.Struct({
  /** Отметка на задаче: ожидание (`waiting`) или остановка проверки. */
  stop: Schema.NullOr(
    Schema.Struct({
      code: Schema.String,
      check: Schema.Literal("qa", "aqa"),
      waiting: Schema.Boolean,
    }),
  ),
  /** Код задачи влит, а задача не принята (Гейт 4 текущего круга не «сошлось»):
   * метка «Влита · не принята». */
  mergedNotAccepted: Schema.Boolean,
  /** Почему «сошлось» закрыто; `null` — открыто. */
  gate4Block: Schema.NullOr(StagingGate4Block),
  /** Остановка позволяет «Принять без проверки на тестовом окружении». */
  acceptUnverified: Schema.Boolean,
  /** Версия staging, на которой проверено последнее вливание задачи. */
  verifiedSha: Schema.NullOr(Schema.String),
  /** Задачу приняли без проверки на тестовом окружении. */
  acceptedUnverified: Schema.Boolean,
  /** Адрес тестового окружения из подтверждённой проверки «Приёмки» — ссылка
   * «Посмотреть самому» у критериев «вы» (план `self-check-way.md`, срез 0).
   * Нет / `null` — адрес не прочитался (старый сервер или проверки нет). */
  stagingUrl: Schema.optional(Schema.NullOr(Schema.String)),
  /** ПРОВЕРКИ НЕТ И САМА ОНА НЕ НАЧНЁТСЯ (разбор 15.10, В-4): код задачи влит,
   * задача не принята, последняя влитая версия не проверена на тестовом
   * окружении, а ни ожидания, ни остановки, ни работающей роли, ни карточки
   * Гейтов 2–4 нет (так бывает, когда исправление бросили или закрыли его PR).
   * Выход — «Проверить заново» или «Принять без проверки на тестовом
   * окружении». Нет поля — старый сервер. */
  idleUnverified: Schema.optional(Schema.Boolean),
  /** ПРОВЕРЯТЬ НА ТЕСТОВОМ ОКРУЖЕНИИ НЕЧЕГО: в договорённости задачи нет
   * критериев ни «на экране», ни «автотестом» — проверка не начнётся никогда,
   * и «Проверить заново» ответило бы отказом (живой прогон МР12, 23.10). Нет
   * поля — старый сервер. */
  nothingToCheck: Schema.optional(Schema.Boolean),
  /** Экранных критериев нет, а «автотестом» есть: «Проверить заново» зовёт
   * AQA, а не охоту QA (та ответила бы отказом). Нет поля — QA, как раньше. */
  recheckAqa: Schema.optional(Schema.Boolean),
})
export type StagingTaskState = typeof StagingTaskState.Type

/**
 * СОСТОЯНИЕ ЗАДАЧИ СПОСОБА Д ДЛЯ ЭКРАНА (`.omc/plans/self-check-way.md` §6.6,
 * ответ `GET /api/runs/:id`). Для аналитика: где сейчас задача, которую
 * человек проверяет сам на своём стенде, — «Следующий шаг» и «Путь задачи»
 * берут это готовым и сами не пересчитывают:
 * - `merging` — код одобрен, но ещё не влит: вливание в очереди (`queued`),
 *   спор с основной веткой (`conflict`) или отказ вливания (`refused`,
 *   причина — `mergeReason`, ключ строки ленты);
 * - `waiting` — код влит, ждём выкладку на стенд (`sinceAt` — с какого момента);
 * - `unreadable` — ждём, но GitHub не отвечает дольше 30 минут;
 * - `stopped` — ожидание не поможет (`stopCode`): ключу не хватает прав, ключа
 *   нет, настройки не читаются, выкладка упала, вливание откатили;
 * - `ready` — код на стенде (или человек сказал «не ждать»): ждём проверки
 *   человека; `unconfirmed` — версию на стенде мы не подтвердили;
 *   `fixAnswer` — Разработчик после «Нужны доработки» не нашёл, что менять;
 * - `abandoned_fix` — PR доработки закрыт без вливания, на стенде прежняя
 *   версия.
 */
export const SelfCheckPhase = Schema.Literal("merging", "waiting", "unreadable", "stopped", "ready", "abandoned_fix")
export type SelfCheckPhase = typeof SelfCheckPhase.Type

export const SelfCheckTaskState = Schema.Struct({
  phase: SelfCheckPhase,
  /** Остановка ожидания (только у `stopped`). */
  stopCode: Schema.optional(Schema.Literal(...SELF_CHECK_STOP_CODES)),
  /** Версию на стенде мы не подтвердили (только у `ready`). */
  unconfirmed: Schema.optional(Schema.Boolean),
  /** С какого момента задача в этом состоянии (ISO). */
  sinceAt: Schema.String,
  /** Что с вливанием (только у `merging`). */
  mergeIssue: Schema.optional(Schema.Literal("queued", "conflict", "refused")),
  /** Ключ строки ленты с причиной отказа вливания (только у `refused`). */
  mergeReason: Schema.optional(Schema.String),
  /** Ответ Разработчика после «Нужны доработки» без нового PR (С-20). */
  fixAnswer: Schema.optional(Schema.String),
  /** Адрес стенда из подтверждённой проверки «Приёмки». */
  stagingUrl: Schema.optional(Schema.NullOr(Schema.String)),
  /** Версия на стенде, которую увидели при выкладке. */
  stagingSha: Schema.optional(Schema.NullOr(Schema.String)),
})
export type SelfCheckTaskState = typeof SelfCheckTaskState.Type
