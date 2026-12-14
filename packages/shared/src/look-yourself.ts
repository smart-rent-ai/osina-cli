/**
 * «ПОСМОТРЕТЬ САМОМУ» — ГДЕ ЧЕЛОВЕКУ СМОТРЕТЬ ПРОДУКТ (план
 * `.omc/plans/self-check-way.md`, срез 0, §1 п. 7 и §6.7).
 *
 * Для аналитика. У критериев с пометкой «вы» (их не проверяют ни наш QA на
 * экране, ни автотесты) экран раньше писал «смотрят глазами на ревью PR», то
 * есть отсылал человека читать код на GitHub, а не смотреть работающий
 * продукт (поломки Г-1 и О-4 разбора 15.10). Теперь рядом с такими
 * критериями на Гейте 4 и в карточке «Нужна ваша проверка» стоит ссылка, где
 * продукт посмотреть, или честное «посмотреть негде». Ответ зависит от
 * способа проверки:
 * - В «ваше тестовое окружение» — адрес тестового окружения и версия на нём;
 * - Б «ваше превью PR» — превью PR заказчика этой версии;
 * - А «у нас» — превью задачи, если кнопка превью у стенда включена; иначе
 *   «посмотреть негде, сверьтесь с описанием PR»;
 * - Г «смотреть нечего» — «посмотреть негде»;
 * - Д «проверяю сам на своём стенде» — адрес стенда заказчика и версия на нём
 *   (та, что увидели при выкладке; `null` — версию не подтвердили).
 *
 * Функция только выбирает из уже известных фактов: сама она ничего не
 * запрашивает и адресов не открывает. Ссылка — только `http(s)` (адрес ввёл
 * человек на онбординге, подменить его на `javascript:` нельзя); ссылка на
 * вкладку превью нашей страницы приходит готовой от экрана.
 */

/** Способ проверки задачи, как его отдаёт сервер (`checkMode`). `null` —
 * способ не записан: у проекта нет шага «Приёмка», это способ А. */
export type LookYourselfMode = "ours" | "their_pr" | "staging" | "none" | "self_check" | null

/** Что уже известно экрану о месте, где можно посмотреть продукт. */
export interface LookYourselfFacts {
  /** В и Д: адрес тестового окружения (В) или стенда заказчика (Д) из
   * подтверждённой проверки «Приёмки». */
  readonly stagingUrl?: string | null
  /** В: версия на тестовом окружении, на которой проверена задача; Д — версия
   * на стенде, которую увидели при выкладке. */
  readonly stagingSha?: string | null
  /** Б: адрес превью PR заказчика, на котором шла последняя проверка. */
  readonly theirPrUrl?: string | null
  /** Б: версия PR, на которой стояло это превью. */
  readonly theirPrSha?: string | null
  /** А: включена ли у стенда кнопка превью для человека (`previewHumanButton`). */
  readonly previewButton?: boolean
  /** А: куда вести человека за превью задачи (вкладка «Превью» нашей страницы). */
  readonly ourPreviewHref?: string | null
}

/** Где смотреть: адрес и чьё это место. `sha` — версия, если известна. */
export interface LookYourselfPlace {
  readonly kind: "link"
  readonly where: "staging" | "their_pr" | "our_preview" | "self_check"
  readonly url: string
  readonly sha: string | null
}

/**
 * Почему посмотреть негде:
 * - `no_screen` — у задачи нет экрана («смотреть нечего»);
 * - `preview_off` — способ А, а кнопка превью у стенда выключена;
 * - `address_unknown` — способ Б или В, но адрес нам пока неизвестен
 *   (проверки на превью PR ещё не было, адрес не прочитался или он не
 *   `http(s)`).
 */
export interface LookYourselfNone {
  readonly kind: "none"
  readonly reason: "no_screen" | "preview_off" | "address_unknown"
}

export type LookYourselfLink = LookYourselfPlace | LookYourselfNone

/** Адрес только `http(s)`; иначе `null`. */
const httpUrl = (raw: string | null | undefined): string | null => {
  const s = raw?.trim() ?? ""
  if (s === "") return null
  try {
    const u = new URL(s)
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null
  } catch {
    return null
  }
}

const shaOf = (raw: string | null | undefined): string | null => {
  const s = raw?.trim() ?? ""
  return s === "" ? null : s
}

export const lookYourselfLink = (mode: LookYourselfMode, facts: LookYourselfFacts): LookYourselfLink => {
  switch (mode) {
    case "staging": {
      const url = httpUrl(facts.stagingUrl)
      return url === null
        ? { kind: "none", reason: "address_unknown" }
        : { kind: "link", where: "staging", url, sha: shaOf(facts.stagingSha) }
    }
    case "their_pr": {
      const url = httpUrl(facts.theirPrUrl)
      return url === null
        ? { kind: "none", reason: "address_unknown" }
        : { kind: "link", where: "their_pr", url, sha: shaOf(facts.theirPrSha) }
    }
    case "none":
      return { kind: "none", reason: "no_screen" }
    // Способ Д «проверяю сам на своём стенде» (`.omc/plans/self-check-way.md`
    // §6.5): адрес стенда заказчика из подтверждённой проверки и версия,
    // которую увидели при выкладке. Адреса нет — честно «адрес неизвестен».
    case "self_check": {
      const url = httpUrl(facts.stagingUrl)
      return url === null
        ? { kind: "none", reason: "address_unknown" }
        : { kind: "link", where: "self_check", url, sha: shaOf(facts.stagingSha) }
    }
    case "ours":
    case null: {
      const href = facts.ourPreviewHref?.trim() ?? ""
      return facts.previewButton === true && href !== ""
        ? { kind: "link", where: "our_preview", url: href, sha: null }
        : { kind: "none", reason: "preview_off" }
    }
  }
}
