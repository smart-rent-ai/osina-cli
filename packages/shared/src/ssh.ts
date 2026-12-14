/**
 * СЕРВЕРЫ, ДОСТУПНЫЕ ЧЕРЕЗ SSH — общий словарь сервера и экрана.
 *
 * Для читателя-аналитика. К проекту можно подключить чужой сервер: сказать его
 * адрес, имя пользователя и приватный ключ. После этого роль «Менеджер» (PM)
 * получает право ПОПРОСИТЬ выполнить на нём команду — например, посмотреть,
 * какие таблицы есть в базе или что лежит в каталоге приложения, — чтобы
 * дописать в договорённость (контракт) настоящие детали, а не догадки.
 *
 * Просьба не равна выполнению. Каждая команда сначала показывается человеку
 * карточкой в ленте прогона: вот текст команды, вот зачем она. Пока человек не
 * нажал «Подтвердить», на сервере не происходит НИЧЕГО. «Отклонить» возможно
 * только с комментарием — роль должна узнать причину, иначе она попробует то же
 * самое снова.
 *
 * ЗНАЧЕНИЕ КЛЮЧА И ПАРОЛЬНАЯ ФРАЗА СЮДА НЕ ПОПАДАЮТ НИКОГДА — ни в один тип
 * этого файла. Наружу уходят только отпечаток, признаки «задан / не задан» и
 * даты, ровно как у SSH-ключа GitHub (`githubSshKey.ts`). Нарушение видно прямо
 * по подписям типов.
 */

/** Порт по умолчанию: его подставляют и форма, и сервер, если человек молчит. */
export const SSH_DEFAULT_PORT = 22

/** Что система рассказывает о подключённом сервере. Секретов здесь нет. */
export interface ProjectSshServer {
  readonly id: string
  readonly projectId: string
  /** Короткое имя, которым сервер называют в разговоре и в карточке. */
  readonly label: string
  readonly host: string
  readonly port: number
  readonly username: string
  /** Отпечаток (`SHA256:…`) публичной половины ключа — по нему человек узнаёт,
   * какой именно ключ лежит на стенде. Пусто — посчитать не удалось. */
  readonly fingerprint: string | null
  /** Приватный ключ сохранён (его значение не отдаётся никогда). */
  readonly keySet: boolean
  /** У ключа есть парольная фраза (её значение тоже не отдаётся). */
  readonly passphraseSet: boolean
  readonly createdAt: string
  readonly updatedAt: string
}

/** Судьба одной просьбы выполнить команду. */
export type SshCommandRequestStatus =
  /** Карточка показана, человек ещё не ответил — на сервере не было ничего. */
  | "pending"
  /** Человек подтвердил, команда выполнена (успешно или с ненулевым кодом). */
  | "approved"
  /** Человек отказал с комментарием — на сервере не было ничего. */
  | "rejected"
  /** Человек подтвердил, но выполнить не удалось (сервер недоступен и т. п.). */
  | "failed"

/**
 * `messageKind: "ssh-command-request"` — карточка «выполнить команду на
 * сервере?». Текст команды и цель показываются ДОСЛОВНО: человек подтверждает
 * ровно то, что увидел, и сервер выполняет ровно эту же строку.
 *
 * Ни ключа, ни парольной фразы в карточке нет и быть не может — в схеме для них
 * нет поля.
 */
export interface SshCommandRequestPayload {
  readonly card: "ssh-command"
  /** Строка `ssh_command_requests`, к которой относятся обе кнопки. */
  readonly requestId: string
  readonly serverLabel: string
  /** «пользователь@хост:порт» — куда пойдёт команда, одной строкой. */
  readonly target: string
  readonly command: string
  readonly purpose: string
}

/** Разбор содержимого карточки. Негодное содержимое — `null`: экран покажет
 * объяснение вместо пустого места, а не тихо пропустит вопрос к человеку. */
export const tryDecodeSshCommandCard = (value: unknown): SshCommandRequestPayload | null => {
  if (typeof value !== "object" || value === null) return null
  const r = value as Record<string, unknown>
  if (r.card !== "ssh-command") return null
  const str = (v: unknown): string | null =>
    typeof v === "string" && v.trim().length > 0 ? v : null
  const requestId = str(r.requestId)
  const command = str(r.command)
  if (requestId === null || command === null) return null
  return {
    card: "ssh-command",
    requestId,
    serverLabel: str(r.serverLabel) ?? "",
    target: str(r.target) ?? "",
    command,
    purpose: str(r.purpose) ?? "",
  }
}

/** Потолок длины команды. Не ограничение НАБОРА команд (его нет вовсе), а
 * защита карточки: строку в километр человек не прочитает, а подтверждать
 * непрочитанное — то же самое, что не подтверждать. */
export const SSH_COMMAND_MAX_LENGTH = 4000

/** Потолок длины описания цели — столько же, сколько у заголовка карточки. */
export const SSH_PURPOSE_MAX_LENGTH = 500

/** Сколько вывода команды сохраняется и показывается. Дальше — обрезка с
 * пометкой: лента не должна превращаться в файл журнала. */
export const SSH_OUTPUT_MAX_LENGTH = 20_000
