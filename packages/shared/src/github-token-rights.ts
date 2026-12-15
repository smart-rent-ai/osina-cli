/**
 * КАКОЙ КЛЮЧ GITHUB ПРОСИТЬ У ЧЕЛОВЕКА — один источник (живой проход 15.12).
 *
 * Для читателя-аналитика. Агент, у которого проект остался без доступа к
 * GitHub, не знал, какие права назвать человеку: прежние тексты говорили
 * только «Contents и Pull requests», а без права Workflows GitHub отвергает
 * ветку, которая трогает `.github/workflows`. Здесь — перечень разрешений
 * тонкого ключа (github_pat_…), которым пользуются программа `osina`, таблица
 * кодов отказов и подсказка на экране (ru/en): поменять перечень — здесь.
 *
 * Названия разрешений и уровней — как на странице GitHub (она английская),
 * поэтому в русском тексте экрана они тоже по-английски.
 */

/** Разрешение тонкого ключа (Repository permissions) и нужный уровень. */
export interface GithubTokenPermission {
  readonly names: readonly string[]
  readonly access: "Read and write" | "Read-only"
  /** Пояснение по-английски (для программы `osina`); `null` — без пояснения. */
  readonly whyEn: string | null
}

export const GITHUB_FINE_GRAINED_PERMISSIONS: readonly GithubTokenPermission[] = [
  { names: ["Contents"], access: "Read and write", whyEn: null },
  { names: ["Pull requests"], access: "Read and write", whyEn: null },
  { names: ["Workflows"], access: "Read and write", whyEn: "otherwise GitHub rejects pushing branches that touch .github/workflows" },
  { names: ["Actions", "Commit statuses", "Checks"], access: "Read-only", whyEn: null },
  { names: ["Metadata"], access: "Read-only", whyEn: "automatic" },
]

/** «Contents — Read and write; …; Metadata — Read-only» — без пояснений (для экрана). */
export const githubFineGrainedPermissionsText = (withWhy = false): string =>
  GITHUB_FINE_GRAINED_PERMISSIONS.map((p) => `${p.names.join(", ")} — ${p.access}${withWhy && p.whyEn !== null ? ` (${p.whyEn})` : ""}`).join("; ")

/** Какой ключ просить: тонкий с перечнем или классический (для агента, по-английски). */
export const GITHUB_TOKEN_KINDS_EN =
  `Ask the person for a fine-grained GitHub token (github_pat_…) limited to this repository, Repository permissions: ${githubFineGrainedPermissionsText(true)}. ` +
  "Or a classic token (ghp_…) with the repo scope (wider: all the person's repositories)."

/** Третий путь — приложение GitHub: ставит человек в браузере. */
export const GITHUB_APP_WAY_EN = "Or the GitHub app: the person presses “Connect GitHub” on the project settings page."

/** Как ключ попадает в Osina: только файлом/stdin или самим человеком на странице настроек. */
export const GITHUB_TOKEN_HANDOVER_EN =
  "The token goes only as a file or stdin: osina project github set --token --from-file <file> (or --from-file - < file), or the person enters it on the project settings page; never paste it into the chat."

/** Подсказка «что делать», когда у проекта нет рабочего доступа к GitHub: ключ или приложение. */
export const GITHUB_ACCESS_NEXT_EN = `${GITHUB_TOKEN_KINDS_EN} ${GITHUB_APP_WAY_EN} ${GITHUB_TOKEN_HANDOVER_EN}`

/** Подсказка, когда нужен ключ проекта (приложение GitHub на сервере не настроено). */
export const GITHUB_TOKEN_NEXT_EN = `${GITHUB_TOKEN_KINDS_EN} ${GITHUB_TOKEN_HANDOVER_EN}`

/**
 * Та же подсказка без «этого репозитория» и без команды проекта: коды ключа
 * (`token-rejected`, `bad-token`, …) приходят и от личного ключа
 * (`/api/me/github-token`), и от входа через GitHub — проекта там может не быть.
 */
export const GITHUB_TOKEN_NEXT_NEUTRAL_EN =
  `Ask the person for a fine-grained GitHub token (github_pat_…) with access to every repository it should cover, Repository permissions: ${githubFineGrainedPermissionsText(true)}. ` +
  "Or a classic token (ghp_…) with the repo scope (wider: all the person's repositories). " +
  "The token goes only as a file or stdin (--from-file <file>), or the person enters it on the settings page in the browser; never paste it into the chat."
