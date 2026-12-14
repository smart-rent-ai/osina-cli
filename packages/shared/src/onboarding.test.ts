import { Either, Schema } from "effect"
import { describe, expect, it } from "vitest"
import {
  PREVIEW_SITE_SLOT_PORTS,
  previewSiteSlots,
  taskBlockedByLaunchStep,
  noneConfirmable,
  CredentialListItem,
  CredentialPayload,
  CredentialValueSet,
  CURRENT_ENVELOPE_SCHEMA,
  CURRENT_PROFILE_SCHEMA,
  decodeFragmentEnvelope,
  decodeProfilePayload,
  decodeStoredProfilePayload,
  decodeQuickActionsCard,
  FRAGMENT_PAYLOAD_SCHEMAS,
  FRAGMENT_TYPES,
  FragmentEnvelope,
  LAUNCH_COMMAND_MAX_CHARS,
  LAUNCH_DIR_BACKSLASH_MESSAGE,
  LAUNCH_DIR_MAX_CHARS,
  LAUNCH_DIR_RELATIVE_MESSAGE,
  LAUNCH_DIR_UP_MESSAGE,
  LAUNCH_PREPARE_MAX_STEPS,
  LAUNCH_PREPARE_STEP_MAX_CHARS,
  LAUNCH_START_PATH_MAX_CHARS,
  LAUNCH_START_PATH_SLASH_MESSAGE,
  normalizeLaunchDir,
  normalizeStartPath,
  decodeOnboardingCard,
  LAUNCH_LOOP_OUTCOME_KEYS,
  LAUNCH_LOOP_STOP_REASONS,
  launchLoopOutcomeKey,
  OnboardingCard,
  OnboardingCredentialDigestItem,
  OnboardingCredentialRequestCard,
  ProfileLaunch,
  ProfilePayload,
  ProfileRun,
  ProfileView,
  ProjectProfile,
  requiredProfileSchema,
  RUN_INSTRUCTION_MAX_CHARS,
  RUN_QUIRK_MAX_CHARS,
  RUN_QUIRKS_MAX,
  tryDecodeOnboardingCard,
  type LaunchFieldErrorCode,
} from "./onboarding.js"

const source = { kind: "form" } as const

describe("конверт фрагмента", () => {
  it("разбирает конверт каждого из двенадцати видов", () => {
    for (const type of FRAGMENT_TYPES) {
      expect(FRAGMENT_PAYLOAD_SCHEMAS[type]).toBeDefined()
    }
    expect(FRAGMENT_TYPES).toHaveLength(12)
  })

  it("черновик разделов программы: только программа обязательна, лишнее поле — отказ", () => {
    const envelope = (payload: unknown) => ({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "check_instruction_draft",
      payload,
      source,
      confidence: "stated",
    })
    expect(Either.isRight(decodeFragmentEnvelope(envelope({ programId: "p1" })))).toBe(true)
    expect(
      Either.isRight(decodeFragmentEnvelope(envelope({ programId: "p1", run: "docker compose up api", database: "DATABASE_URL", loginPath: "/admin" }))),
    ).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({})))).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({ programId: "p1", value: "x" })))).toBe(true)
  })

  it("отметка «не знаю»: только программа и названия разделов, свободный текст не проходит", () => {
    const envelope = (payload: unknown) => ({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "check_instruction_skip",
      payload,
      source,
      confidence: "stated",
    })
    expect(Either.isRight(decodeFragmentEnvelope(envelope({ programId: "p1", sections: ["loginPath"] })))).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({ programId: "p1", sections: [] })))).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({ programId: "p1", sections: ["пароль 123"] })))).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({ programId: "p1", sections: ["run"], note: "x" })))).toBe(true)
  })

  it("черновик полей «Приёмки»: все поля необязательны, лишнее поле и значение секрета — отказ", () => {
    const envelope = (payload: unknown) => ({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "acceptance_form_draft",
      payload,
      source,
      confidence: "stated",
    })
    expect(Either.isRight(decodeFragmentEnvelope(envelope({})))).toBe(true)
    expect(
      Either.isRight(
        decodeFragmentEnvelope(
          envelope({
            variant: "staging",
            stagingUrl: "https://stage.shop.test",
            environment: "staging",
            previewData: "isolated",
            productionHost: "shop.test",
            access: { testAccountCredential: "QA_BOT_LOGIN", loginPath: "/signin" },
          }),
        ),
      ),
    ).toBe(true)
    // «Кто вливает» и «сколько ждать» — настройки проекта, роль их не пишет
    // (`onboarding-min.md` С4, Sec L-2): громкий отказ.
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({ mergeAt: "manual" })))).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({ stagingWaitMinutes: 60 })))).toBe(true)
    // Лишнее поле — отказ всего конверта, а не тихое отбрасывание.
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({ stagingUrl: "https://x.test", note: "x" })))).toBe(true)
    // Значение секрета в доступе — тоже лишнее поле (И-14).
    expect(
      Either.isLeft(decodeFragmentEnvelope(envelope({ access: { testAccountCredential: "QA_BOT_LOGIN", value: "a:b" } }))),
    ).toBe(true)
    // Имя доступа — по образцу «Доступов»; хост боевого — без схемы.
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({ access: { bypassCredential: "qa bot" } })))).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({ productionHost: "https://shop.test" })))).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope({ variant: "elsewhere" })))).toBe(true)
  })

  it("черновик особых указаний: от одного до восьми пунктов по 300 знаков", () => {
    const envelope = (notes: readonly string[]) => ({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "acceptance_draft",
      payload: { notes },
      source,
      confidence: "stated",
    })
    expect(Either.isRight(decodeFragmentEnvelope(envelope(["проверять на телефоне"])))).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope([])))).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope(["x".repeat(301)])))).toBe(true)
    expect(Either.isLeft(decodeFragmentEnvelope(envelope(Array.from({ length: 9 }, () => "п"))))).toBe(true)
  })

  it("принимает черновик исполняемых полей «Запуска» — теми же правилами, что и анкета", () => {
    // Форма содержимого — ровно ProfileLaunch: у исполняемых полей одна граница
    // на оба входа (анкета и разговор), второй записи правил быть не должно.
    const decoded = decodeFragmentEnvelope({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "launch_draft",
      payload: { command: "npm run dev -- --host 0.0.0.0 --port 5173", port: 5173 },
      source,
      confidence: "inferred",
    })
    expect(Either.isRight(decoded)).toBe(true)
    // Пустая команда — отказ: блок без команды не исполняет ничего.
    const empty = decodeFragmentEnvelope({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "launch_draft",
      payload: { command: "   " },
      source,
      confidence: "stated",
    })
    expect(Either.isLeft(empty)).toBe(true)
  })

  it("принимает инструкцию запуска", () => {
    const envelope = {
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "run_instruction",
      payload: { text: "pnpm dev", quirks: ["нужен Postgres на 54322"] },
      source,
      confidence: "stated",
    }
    const decoded = decodeFragmentEnvelope(envelope)
    expect(Either.isRight(decoded)).toBe(true)
  })

  it("не разбирает конверт с незнакомым видом", () => {
    const decoded = decodeFragmentEnvelope({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "deploy_secret",
      payload: { text: "что-нибудь" },
      source,
      confidence: "stated",
    })
    expect(Either.isLeft(decoded)).toBe(true)
  })

  it("не разбирает конверт другой версии", () => {
    const decoded = decodeFragmentEnvelope({
      schema: 2,
      type: "knowledge_link",
      payload: { title: "Доки", url: "https://example.com", kind: "docs" },
      source,
      confidence: "stated",
    })
    expect(Either.isLeft(decoded)).toBe(true)
  })

  it("отказывает громко, если в учётных данных прислали значение", () => {
    // Зафиксированное поведение: лишнее поле — ошибка, а не молча выброшенный мусор.
    // Тихое отбрасывание выглядело бы для отправителя как «приняли», и он бы не узнал,
    // что секрет никуда не сохранился.
    const decoded = decodeFragmentEnvelope({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "credential",
      payload: { name: "DATABASE_URL", kind: "password", value: "s3cret" },
      source,
      confidence: "stated",
    })
    expect(Either.isLeft(decoded)).toBe(true)
  })

  it("в разобранных учётных данных поля значения нет", () => {
    const decoded = Schema.decodeUnknownSync(CredentialPayload)({
      name: "API_TOKEN",
      kind: "token",
      note: "боевой контур",
    })
    expect(Object.keys(decoded)).toEqual(["name", "kind", "note"])
  })

  it("отвергает имя доступа не по форме переменной окружения", () => {
    const decoded = decodeFragmentEnvelope({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "credential",
      payload: { name: "database-url", kind: "password" },
      source,
      confidence: "stated",
    })
    expect(Either.isLeft(decoded)).toBe(true)
  })

  it("отвергает инструкцию длиннее потолка и лишние особенности", () => {
    const tooLong = decodeFragmentEnvelope({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "run_instruction",
      payload: { text: "x".repeat(RUN_INSTRUCTION_MAX_CHARS + 1) },
      source,
      confidence: "stated",
    })
    expect(Either.isLeft(tooLong)).toBe(true)

    const tooMany = decodeFragmentEnvelope({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "run_instruction",
      payload: { text: "pnpm dev", quirks: Array(RUN_QUIRKS_MAX + 1).fill("ой") },
      source,
      confidence: "stated",
    })
    expect(Either.isLeft(tooMany)).toBe(true)

    const quirkTooLong = decodeFragmentEnvelope({
      schema: CURRENT_ENVELOPE_SCHEMA,
      type: "run_instruction",
      payload: { text: "pnpm dev", quirks: ["y".repeat(RUN_QUIRK_MAX_CHARS + 1)] },
      source,
      confidence: "stated",
    })
    expect(Either.isLeft(quirkTooLong)).toBe(true)
  })

  it("конверт кодируется и разбирается обратно", () => {
    const value: FragmentEnvelope = {
      schema: 1,
      type: "preference",
      payload: { key: "language", value: "ru" },
      source: { kind: "agent", runId: "r-1", stageId: "s-1", messageSeq: 4 },
      confidence: "inferred",
    }
    const encoded = Schema.encodeSync(FragmentEnvelope)(value)
    expect(Schema.decodeUnknownSync(FragmentEnvelope)(encoded)).toEqual(value)
  })
})

describe("карточка быстрых действий", () => {
  it("принимает до четырёх кнопок закрытого набора видов", () => {
    const decoded = decodeQuickActionsCard({
      card: "quick-actions",
      actions: [
        { kind: "reply", label: "Вариант 1", message: "Вариант 1 — без бэкенда" },
        { kind: "launch_check", label: "Проверить запуск" },
        { kind: "create_task", label: "Поставить задачу", title: "Починить порт", brief: "…" },
        { kind: "open_passport", label: "Открыть «Паспорт»" },
      ],
    })
    expect(Either.isRight(decoded)).toBe(true)
  })

  it("карточка подтверждения запуска разбирается и несёт записанные поля", () => {
    const decoded = decodeOnboardingCard({
      card: "launch-confirm",
      launch: {
        command: "npx quasar dev --host 0.0.0.0 --port 8080",
        port: 8080,
        prepare: ["npm install"],
      },
    })
    expect(Either.isRight(decoded)).toBe(true)
    // Значений доступов в карточке нет и быть не может: их нет в схеме.
    expect(JSON.stringify(decoded)).not.toContain("password")
  })

  it("подтверждение паспорта — тоже кнопка: у роли есть чем закрыть черновик", () => {
    // Вид заведён 2026-08-24: роль просила «нажмите „Всё верно“», а нажимать
    // было негде — карточка паспорта приходит только в конце разговора.
    const decoded = decodeQuickActionsCard({
      card: "quick-actions",
      actions: [
        { kind: "confirm_passport", label: "Всё верно, подтвердить" },
        { kind: "launch_check", label: "Проверить запуск" },
      ],
    })
    expect(Either.isRight(decoded)).toBe(true)
  })

  it("пятая кнопка, пустой список и незнакомый вид — отказ", () => {
    const base = { kind: "launch_check", label: "Кнопка" }
    expect(
      Either.isLeft(
        decodeQuickActionsCard({ card: "quick-actions", actions: Array(5).fill(base) }),
      ),
    ).toBe(true)
    expect(Either.isLeft(decodeQuickActionsCard({ card: "quick-actions", actions: [] }))).toBe(true)
    expect(
      Either.isLeft(
        decodeQuickActionsCard({
          card: "quick-actions",
          // Вид, дающий модели новое действие, не пройдёт: набор закрыт схемой.
          actions: [{ kind: "run_shell", label: "Запустить" }],
        }),
      ),
    ).toBe(true)
  })

  it("лишнее поле — отказ: кнопка не может нести скрытый груз", () => {
    const decoded = decodeQuickActionsCard({
      card: "quick-actions",
      actions: [{ kind: "reply", label: "Ок", message: "Ок", value: "hunter2" }],
    })
    expect(Either.isLeft(decoded)).toBe(true)
  })
})

describe("паспорт проекта", () => {
  const payload: ProfilePayload = {
    knowledge: [
      { title: "Доки", url: "https://example.com", kind: "docs", confidence: "stated" },
    ],
    infra: [{ text: "Postgres 16", category: "db", confidence: "stated" }],
    run: { instruction: "pnpm dev", quirks: ["порт 5174"], confidence: "stated" },
    answers: { "run.how": "pnpm dev" },
  }

  it("текущая версия формы паспорта — 6 (срез М7: серверы превью)", () => {
    // Константа — «какую самую новую версию понимает ЭТА сборка при чтении», а
    // не «какую версию она штампует». Штампуемая версия считается по
    // содержимому (`requiredProfileSchema`), и тесты ниже стерегут именно это.
    expect(CURRENT_PROFILE_SCHEMA).toBe(6)
  })

  it("requiredProfileSchema: непустой список серверов превью требует читателя версии 6, пустой — нет (срез М7)", () => {
    const withServers = (servers: readonly { programId: string; command: string; port: number }[]): ProfilePayload => ({
      ...payload,
      run: { ...payload.run, launch: { command: "pnpm dev", servers } },
    })
    expect(
      requiredProfileSchema(withServers([{ programId: "33333333-3333-4333-8333-333333333333", command: "npm start", port: 3000 }])),
    ).toBe(6)
    expect(requiredProfileSchema(withServers([]))).toBe(2)
  })

  it("requiredProfileSchema: содержимое без признаков версии 3 требует читателя версии 2 (главный критерий среза 5)", () => {
    // Ни в одном из полей ProfilePayload сегодня нет ничего, что появилось бы
    // после версии 2, — значит любое законное содержимое читается версией 2, а
    // не «сегодняшней версией кода». Именно это делает добавление нового поля
    // безопасным: паспорта без него не получают более новую версию.
    //
    // Литерал `2`, а не `CURRENT_PROFILE_SCHEMA`, — намеренно: база функции
    // (`PROFILE_SCHEMA_BASE` в onboarding.ts) НЕ связана с этой константой.
    // Когда срез 6 поднимет `CURRENT_PROFILE_SCHEMA` до 3, этот тест обязан
    // остаться зелёным; сравнение с константой стало бы зелёным и при
    // случайном возврате базы к `let required = CURRENT_PROFILE_SCHEMA` —
    // ровно той регрессии, ради которой пишется этот тест.
    expect(requiredProfileSchema(payload)).toBe(2)
    expect(requiredProfileSchema({ ...payload, run: { confidence: "stated" } })).toBe(2)
  })

  it("requiredProfileSchema: НАСТОЯЩИЙ признак версии 3 — непустой список соседних служб (срез 6)", () => {
    // Здесь проверяется уже не устройство, а сама строка таблицы. Смысл её в
    // дне отката: паспорт, где служб нет, остаётся версии 2 и читается старым
    // сервером — то есть выкатка среза 6 не отнимает раздел «Запуск» у всех
    // проектов сразу, а только у тех, кто службами воспользовался.
    const withLaunch: ProfilePayload = {
      ...payload,
      run: { confidence: "stated", launch: { command: "pnpm dev" } },
    }
    expect(requiredProfileSchema(withLaunch)).toBe(2)
    // Пустой список — тоже версия 2: ничего нового такой паспорт не просит.
    expect(
      requiredProfileSchema({
        ...payload,
        run: { confidence: "stated", launch: { command: "pnpm dev", services: [] } },
      }),
    ).toBe(2)
    expect(
      requiredProfileSchema({
        ...payload,
        run: {
          confidence: "stated",
          launch: {
            command: "pnpm dev",
            services: [{ kind: "postgres", envName: "DATABASE_URL" }],
          },
        },
      }),
    ).toBe(3)
  })

  it("requiredProfileSchema: устройство таблицы допускает признак версии 3 (заготовка среза 6 — полей v3 ещё нет)", () => {
    // Полей версии 3 в ProfilePayload пока не существует, поэтому здесь нельзя
    // честно проверить настоящий признак — вместо этого тест передаёт СВОЮ,
    // искусственную таблицу «признак → версия» вторым аргументом и проверяет
    // ровно то устройство, которым срез 6 воспользуется: добавит в
    // PROFILE_SCHEMA_LEVELS (onboarding.ts) одну строку вида ниже, и старое
    // содержимое (без признака) продолжит получать версию 2.
    const syntheticLevels = [
      { version: 3, matches: (p: ProfilePayload) => p.answers["synthetic.v3"] !== undefined },
    ]
    expect(requiredProfileSchema(payload, syntheticLevels)).toBe(2)
    const withSyntheticField: ProfilePayload = {
      ...payload,
      answers: { ...payload.answers, "synthetic.v3": "да" },
    }
    expect(requiredProfileSchema(withSyntheticField, syntheticLevels)).toBe(3)
  })

  it("requiredProfileSchema: удаление признака версии 3 не понижает версию ниже нужной оставшемуся содержимому", () => {
    // Два независимых признака — искусственный "v3" и искусственный "v4".
    // Убрали только v4-признак — версия падает ровно до той, что нужна
    // оставшемуся (v3-признаку), а не до базовой 2 и не остаётся зависшей на 4.
    const syntheticLevels = [
      { version: 3, matches: (p: ProfilePayload) => p.answers["synthetic.v3"] !== undefined },
      { version: 4, matches: (p: ProfilePayload) => p.answers["synthetic.v4"] !== undefined },
    ]
    const both: ProfilePayload = {
      ...payload,
      answers: { ...payload.answers, "synthetic.v3": "да", "synthetic.v4": "да" },
    }
    expect(requiredProfileSchema(both, syntheticLevels)).toBe(4)
    const { "synthetic.v4": _removed, ...answersWithoutV4 } = both.answers
    const withoutV4: ProfilePayload = { ...both, answers: answersWithoutV4 }
    expect(requiredProfileSchema(withoutV4, syntheticLevels)).toBe(3)
  })

  it("паспорт версии 1 (без раздела запуска) разбирается схемой версии 2", () => {
    // Ровно то, что лежит в базе у проектов, заполненных до среза 2′-А: миграции
    // данных нет, значит старая строка обязана читаться как есть.
    const v1 = {
      knowledge: [],
      infra: [],
      run: { instruction: "pnpm dev", quirks: ["порт 5174"], confidence: "stated" },
      answers: {},
    }
    const decoded = decodeProfilePayload(v1)
    expect(Either.isRight(decoded)).toBe(true)
    if (Either.isRight(decoded)) {
      expect(decoded.right.run.launch).toBeUndefined()
      expect(decoded.right.run.instruction).toBe("pnpm dev")
    }
  })

  it("содержимое паспорта разбирается и кодируется обратно", () => {
    const encoded = Schema.encodeSync(ProfilePayload)(payload)
    expect(Schema.decodeUnknownSync(ProfilePayload)(encoded)).toEqual(payload)
  })

  it("не разбирает содержимое с посторонним полем", () => {
    expect(Either.isLeft(decodeProfilePayload({ ...payload, credentials: [] }))).toBe(true)
  })

  it("паспорт из базы с лишним полем читается, лишнее наружу не выходит (ALL-61, срез 2.1)", () => {
    const decoded = decodeStoredProfilePayload({ ...payload, credentials: [{ value: "hunter2" }], fieldFromNewerVersion: 1 })
    expect(Either.isRight(decoded)).toBe(true)
    if (Either.isRight(decoded)) {
      expect(decoded.right).toEqual(payload)
      expect(JSON.stringify(decoded.right)).not.toContain("hunter2")
    }
    // Форма известных полей по-прежнему строгая.
    expect(Either.isLeft(decodeStoredProfilePayload({ ...payload, knowledge: "не список" }))).toBe(true)
  })

  it("паспорт целиком разбирается", () => {
    const profile: ProjectProfile = {
      id: "11111111-1111-1111-1111-111111111111",
      projectId: "22222222-2222-2222-2222-222222222222",
      schemaVersion: CURRENT_PROFILE_SCHEMA,
      payload,
      status: "confirmed",
      confirmedAt: "2026-08-19T00:00:00.000Z",
      confirmedBy: "local",
      createdAt: "2026-08-19T00:00:00.000Z",
      updatedAt: "2026-08-19T00:00:00.000Z",
    }
    const encoded = Schema.encodeSync(ProjectProfile)(profile)
    expect(Schema.decodeUnknownSync(ProjectProfile)(encoded)).toEqual(profile)
  })
})

describe("ответ вкладки «Паспорт»", () => {
  it("отдаёт список доступов без значений и состояние доставки", () => {
    const view: ProfileView = {
      profile: null,
      credentials: [
        {
          id: "33333333-3333-3333-3333-333333333333",
          name: "DATABASE_URL",
          kind: "password",
          note: null,
          hasValue: true,
          forLaunch: false,
          forPreview: false,
          createdAt: "2026-08-19T00:00:00.000Z",
          updatedAt: "2026-08-19T00:00:00.000Z",
          lastUsedAt: null,
        },
      ],
      rulesDelivery: { state: "none", message: "паспорт ещё не подтверждён" },
    }
    const encoded = Schema.encodeSync(ProfileView)(view)
    expect(Schema.decodeUnknownSync(ProfileView)(encoded)).toEqual(view)
    expect(Object.keys(CredentialListItem.fields)).not.toContain("value")
    expect(Object.keys(CredentialListItem.fields)).not.toContain("valueEncrypted")
  })

  it("паспорт более новой версии помечается отдельным полем, а не пустотой", () => {
    const view: ProfileView = {
      profile: null,
      credentials: [],
      rulesDelivery: { state: "none", message: "…" },
      schemaTooNew: true,
    }
    expect(Schema.decodeUnknownSync(ProfileView)(Schema.encodeSync(ProfileView)(view))).toEqual(
      view,
    )
  })

  it("значение доступа обязано быть непустым", () => {
    expect(() => Schema.decodeUnknownSync(CredentialValueSet)({ value: "" })).toThrow()
    expect(Schema.decodeUnknownSync(CredentialValueSet)({ value: "s3cret" })).toEqual({
      value: "s3cret",
    })
  })
})


// ---- раздел «Запуск»: исполняемая часть -----------------------------------

const launchPayload = (launch: unknown) => ({
  knowledge: [],
  infra: [],
  run: { confidence: "stated", launch },
  answers: {},
})

const launchAccepted = (launch: unknown) => Either.isRight(decodeProfilePayload(launchPayload(launch)))

describe("блок «Запуск» в паспорте", () => {
  it("принимает полностью заполненный блок", () => {
    const launch = {
      command: "pnpm dev",
      dir: "apps/web",
      port: 3000,
      prepare: ["pnpm install", "pnpm db:migrate"],
      startPath: "/admin",
    }
    const decoded = decodeProfilePayload(launchPayload(launch))
    expect(Either.isRight(decoded)).toBe(true)
    if (Either.isRight(decoded)) expect(decoded.right.run.launch).toEqual(launch)
  })

  it("принимает блок из одной команды — остальные поля необязательны", () => {
    expect(launchAccepted({ command: "npm start" })).toBe(true)
  })

  it("не принимает блок без команды: исполнять было бы нечего", () => {
    expect(launchAccepted({ dir: "apps/web", port: 3000 })).toBe(false)
    expect(launchAccepted({ command: "" })).toBe(false)
    expect(launchAccepted({ command: "   " })).toBe(false)
  })

  it("не принимает команду длиннее потолка", () => {
    expect(launchAccepted({ command: "a".repeat(LAUNCH_COMMAND_MAX_CHARS) })).toBe(true)
    expect(launchAccepted({ command: "a".repeat(LAUNCH_COMMAND_MAX_CHARS + 1) })).toBe(false)
  })

  it("не принимает каталог, уводящий за пределы проекта", () => {
    expect(launchAccepted({ command: "pnpm dev", dir: "../secrets" })).toBe(false)
    expect(launchAccepted({ command: "pnpm dev", dir: "apps/../../etc" })).toBe(false)
    expect(launchAccepted({ command: "pnpm dev", dir: "/etc" })).toBe(false)
    expect(launchAccepted({ command: "pnpm dev", dir: "apps\\web" })).toBe(false)
    expect(launchAccepted({ command: "pnpm dev", dir: "apps/w\u0007eb" })).toBe(false)
    expect(launchAccepted({ command: "pnpm dev", dir: "a".repeat(LAUNCH_DIR_MAX_CHARS + 1) })).toBe(
      false,
    )
    expect(launchAccepted({ command: "pnpm dev", dir: "apps/web" })).toBe(true)
  })

  it("принимает только существующие порты и только целые", () => {
    for (const port of [0, 65536, 3000.5, -1]) {
      expect(launchAccepted({ command: "pnpm dev", port })).toBe(false)
    }
    for (const port of [1, 3000, 65535]) {
      expect(launchAccepted({ command: "pnpm dev", port })).toBe(true)
    }
  })

  it("не принимает шестой шаг подготовки и слишком длинный шаг", () => {
    const five = Array.from({ length: LAUNCH_PREPARE_MAX_STEPS }, (_, i) => `шаг ${i}`)
    expect(launchAccepted({ command: "pnpm dev", prepare: five })).toBe(true)
    expect(launchAccepted({ command: "pnpm dev", prepare: [...five, "шестой"] })).toBe(false)
    expect(
      launchAccepted({
        command: "pnpm dev",
        prepare: ["a".repeat(LAUNCH_PREPARE_STEP_MAX_CHARS + 1)],
      }),
    ).toBe(false)
  })

  it("не принимает стартовую страницу без ведущей косой черты", () => {
    expect(launchAccepted({ command: "pnpm dev", startPath: "admin" })).toBe(false)
    expect(
      launchAccepted({ command: "pnpm dev", startPath: `/${"a".repeat(LAUNCH_START_PATH_MAX_CHARS)}` }),
    ).toBe(false)
    expect(launchAccepted({ command: "pnpm dev", startPath: "/admin" })).toBe(true)
  })

  it("не принимает постороннее поле внутри блока", () => {
    expect(launchAccepted({ command: "pnpm dev", env: { TOKEN: "s3cret" } })).toBe(false)
  })

  it("соседние службы: закрытый набор видов и имя переменной по правилам доступа", () => {
    const pg = { kind: "postgres", envName: "DATABASE_URL" }
    expect(launchAccepted({ command: "pnpm dev", services: [pg] })).toBe(true)
    expect(
      launchAccepted({ command: "pnpm dev", services: [pg, { kind: "redis", envName: "REDIS_URL" }] }),
    ).toBe(true)
    // Набор ЗАКРЫТ: то, чего система поднять не умеет, в паспорт не попадает —
    // иначе человек подтвердил бы обещание, которого никто не исполнит.
    expect(launchAccepted({ command: "pnpm dev", services: [{ kind: "mysql", envName: "DB" }] })).toBe(
      false,
    )
    // Имя переменной — то же правило, что у имени доступа: это буквально имя
    // переменной окружения, и двух написаний у него быть не может.
    expect(launchAccepted({ command: "pnpm dev", services: [{ kind: "postgres", envName: "database_url" }] })).toBe(false)
    expect(launchAccepted({ command: "pnpm dev", services: [{ kind: "postgres", envName: "" }] })).toBe(false)
    expect(launchAccepted({ command: "pnpm dev", services: [{ kind: "postgres", envName: "DB-URL" }] })).toBe(false)
    // Пароля в паспорте нет и быть не может: он рождается при запуске.
    expect(
      launchAccepted({
        command: "pnpm dev",
        services: [{ kind: "postgres", envName: "DATABASE_URL", password: "s3cret" }],
      }),
    ).toBe(false)
    // Больше двух служб — это уже архитектура, а не «проекту нужна база».
    expect(
      launchAccepted({
        command: "pnpm dev",
        services: [pg, { kind: "redis", envName: "REDIS_URL" }, { kind: "redis", envName: "R2" }],
      }),
    ).toBe(false)
  })

  it("пустой шаг подготовки не сохраняется: он снял бы страховку, ничего не сделав", () => {
    // Список из одной строки пробелов непуст по длине — значит исполнитель
    // счёл бы, что человек сказал, чем готовить проект, и пропустил бы
    // установку зависимостей. Превью после этого умирает на пустом
    // node_modules, а причина не видна нигде.
    const out = Schema.decodeUnknownEither(ProfileLaunch)({
      command: "pnpm dev",
      prepare: ["pnpm install", "  "],
    })
    expect(out._tag).toBe("Left")
    const ok = Schema.decodeUnknownEither(ProfileLaunch)({
      command: "pnpm dev",
      prepare: ["pnpm install"],
    })
    expect(ok._tag).toBe("Right")
  })

  it("у блока запуска нет пометки домысла, а у рассказа словами она обязательна", () => {
    // Пометка «домыслено моделью» на исполняемом поле означала бы, что система
    // исполняет придуманное — этого не должно быть выразимо в самой форме.
    expect(Object.keys(ProfileLaunch.fields)).toEqual([
      "command",
      "dir",
      "port",
      "prepare",
      "startPath",
      "services",
      "sites",
      "servers",
    ])
    expect(Object.keys(ProfileLaunch.fields)).not.toContain("confidence")
    expect(Object.keys(ProfileRun.fields)).toContain("confidence")
    expect(Either.isLeft(decodeProfilePayload({
      knowledge: [],
      infra: [],
      run: { launch: { command: "pnpm dev" } },
      answers: {},
    }))).toBe(true)
    expect(
      launchAccepted({ command: "pnpm dev", confidence: "inferred" }),
    ).toBe(false)
  })
})

describe("проверка полей запуска (одна на форму и на сервер)", () => {
  // Отказ несёт два поля: `code` — машинное имя причины, по которому экран
  // берёт фразу из своего словаря (RU/EN), и `reason` — готовую русскую фразу
  // для сервера и клиентов без словаря. Код добавлен осознанно коммитом
  // «паспорт и проверка запуска говорят на языке человека» (922d572, 01.09);
  // тест проверяет оба поля, чтобы имя причины не разъехалось с фразой.
  const dirCases: ReadonlyArray<
    readonly [string, string, { readonly value?: string; readonly reason?: string; readonly code?: LaunchFieldErrorCode }]
  > = [
    ["пусто — каталога нет, запуск из корня", "", { value: undefined }],
    ["пробелы по краям срезаются", "  apps/web  ", { value: "apps/web" }],
    ["завершающая косая черта срезается", "apps/web/", { value: "apps/web" }],
    ["только косая черта — это корень контейнера", "/", { code: "dir_relative", reason: LAUNCH_DIR_RELATIVE_MESSAGE }],
    ["ведущая косая черта отвергается", "/srv/app", { code: "dir_relative", reason: LAUNCH_DIR_RELATIVE_MESSAGE }],
    ["подъём вверх отвергается", "../etc", { code: "dir_up", reason: LAUNCH_DIR_UP_MESSAGE }],
    ["подъём вверх в середине пути отвергается", "apps/../..", { code: "dir_up", reason: LAUNCH_DIR_UP_MESSAGE }],
    ["две точки внутри имени — это имя, а не подъём", "apps/..web", { value: "apps/..web" }],
    ["обратная косая отвергается", "apps\\web", { code: "dir_backslash", reason: LAUNCH_DIR_BACKSLASH_MESSAGE }],
    ["многосегментный путь разрешён", "apps/web/src", { value: "apps/web/src" }],
  ]

  it.each(dirCases)("каталог: %s", (_name, raw, expected) => {
    const result = normalizeLaunchDir(raw)
    if (expected.reason === undefined) {
      expect(result).toEqual({ ok: true, value: expected.value })
    } else {
      expect(result).toEqual({ ok: false, code: expected.code, reason: expected.reason })
    }
  })

  it("каталог: непечатаемый символ отвергается", () => {
    expect(normalizeLaunchDir("apps/w\u0000eb").ok).toBe(false)
  })

  const pathCases: ReadonlyArray<
    readonly [string, string, { readonly value?: string; readonly reason?: string; readonly code?: LaunchFieldErrorCode }]
  > = [
    ["пусто — проверяем главную страницу", "", { value: "/" }],
    ["адрес от корня принимается", "/admin", { value: "/admin" }],
    ["пробелы по краям срезаются", "  /admin  ", { value: "/admin" }],
    ["без ведущей косой черты отвергается", "admin", { code: "start_path_slash", reason: LAUNCH_START_PATH_SLASH_MESSAGE }],
  ]

  it.each(pathCases)("стартовая страница: %s", (_name, raw, expected) => {
    const result = normalizeStartPath(raw)
    if (expected.reason === undefined) {
      expect(result).toEqual({ ok: true, value: expected.value })
    } else {
      expect(result).toEqual({ ok: false, code: expected.code, reason: expected.reason })
    }
  })

  it("стартовая страница: слишком длинный адрес отвергается", () => {
    expect(normalizeStartPath(`/${"a".repeat(LAUNCH_START_PATH_MAX_CHARS)}`).ok).toBe(false)
    expect(normalizeStartPath(`/${"a".repeat(LAUNCH_START_PATH_MAX_CHARS - 1)}`).ok).toBe(true)
  })
})

describe("карточка онбординга", () => {
  const credentialRequest = {
    card: "credential-request",
    name: "DB_PASSWORD",
    kind: "password",
    note: "пароль к базе заказов",
  } as const

  const profileRequest = {
    card: "profile-request",
    profile: {
      knowledge: [{ title: "Документация", url: "https://example.com/docs", kind: "docs" }],
      infra: [{ text: "нужна база Postgres", category: "db" }],
      run: { instruction: "поднимается одной командой", quirks: ["перед стартом нужны миграции"] },
      inferred: [{ section: "infra", text: "кажется, очередь тоже нужна" }],
      credentials: { names: [{ name: "DB_PASSWORD", kind: "password", hasValue: false }] },
    },
  } as const

  const infraOptions = {
    card: "infra-options",
    requirement: "нужна база Postgres",
    options: [{ title: "Managed Postgres", pros: ["не надо администрировать"], cons: ["дороже"] }],
  } as const

  const branches: ReadonlyArray<readonly [string, unknown]> = [
    ["запрос доступа", credentialRequest],
    ["запрос подтверждения паспорта", profileRequest],
    ["варианты инфраструктуры (заготовка среза 3)", infraOptions],
    [
      "запрос ключа доступа к GitHub",
      { card: "github-token-request", repo: "owner/name", reason: "permission-denied" },
    ],
    ["приёмка ждёт решения: роль записала указания", { card: "acceptance-request", reason: "draft" }],
    [
      "приёмка ждёт решения: паспорт подтверждён",
      { card: "acceptance-request", reason: "passport_confirmed" },
    ],
    ["просьба поправить инструкцию проверки: поля", { card: "acceptance-change", what: "fields" }],
    ["просьба поправить инструкцию проверки: указания", { card: "acceptance-change", what: "notes" }],
  ]

  it.each(branches)("разбирается ветвь: %s", (_name, raw) => {
    const decoded = decodeOnboardingCard(raw)
    expect(Either.isRight(decoded)).toBe(true)
    const view = tryDecodeOnboardingCard(raw)
    expect(view.ok).toBe(true)
  })

  it("объединение перечисляет ровно десять ветвей — разбор на чтении обязан быть исчерпывающим", () => {
    // Четвёртая — «быстрые действия» (2026-08-21), пятая — «подтвердите
    // команду запуска» (2026-08-25), шестая — «ключ доступа к GitHub»
    // (срез 4 плана `project-github-token.md`), седьмая — «чем закончилась
    // автоматическая проверка запуска» (срез 5 плана `launch-check-autoloop`),
    // восьмая — «приёмка ждёт решения» (панель «Приёмка» карточкой в ленте),
    // девятая — «предложение поправить инструкцию проверки» (`qa-form.md` §3.6).
    // Десятая — «нашли программы» (`all8-finish`, срез 3).
    // Меняя число, обнови и исчерпывающий разбор экрана (`onboardingCards.ts`,
    // ветвь never).
    expect(OnboardingCard.members).toHaveLength(10)
  })

  it("карточка исхода петли: перечень причин закрыт, а имя текста выводится одним правилом", () => {
    // Закрытость перечня — это и есть защита от молчаливого конца петли: новая
    // причина без фразы не пройдёт ни схему здесь, ни перебор на экране.
    expect(LAUNCH_LOOP_OUTCOME_KEYS).toEqual(["success", "exhausted", ...LAUNCH_LOOP_STOP_REASONS])
    expect(
      tryDecodeOnboardingCard({
        card: "launch-loop-outcome",
        outcome: "success",
        attempt: 1,
        attemptLimit: 3,
        previewPort: 20001,
      }),
    ).toMatchObject({ ok: true })
    // Причины вне перечня не бывает: у неё не было бы ни фразы, ни шага.
    expect(
      tryDecodeOnboardingCard({
        card: "launch-loop-outcome",
        outcome: "stopped",
        reason: "потому что",
        attempt: 1,
        attemptLimit: 3,
      }),
    ).toEqual({ ok: false })
    expect(
      launchLoopOutcomeKey({
        card: "launch-loop-outcome",
        outcome: "stopped",
        reason: "quota_exhausted",
        attempt: 2,
        attemptLimit: 3,
      }),
    ).toBe("quota_exhausted")
    expect(
      launchLoopOutcomeKey({
        card: "launch-loop-outcome",
        outcome: "exhausted",
        attempt: 3,
        attemptLimit: 3,
      }),
    ).toBe("exhausted")
  })

  it("карточка «приёмка ждёт решения» не несёт состояния — только причину появления", () => {
    // Состояние панель читает сама из действующих точек; лишнее поле здесь
    // значило бы второй источник правды о приёмке.
    expect(tryDecodeOnboardingCard({ card: "acceptance-request", reason: "draft" })).toMatchObject({
      ok: true,
    })
    expect(tryDecodeOnboardingCard({ card: "acceptance-request", reason: "другая" })).toEqual({
      ok: false,
    })
    expect(
      tryDecodeOnboardingCard({ card: "acceptance-request", reason: "draft", rules: [] }),
    ).toEqual({ ok: false })
  })

  it("карточка-просьба о правке инструкции несёт только «что предложено» — значений в ней нет", () => {
    expect(tryDecodeOnboardingCard({ card: "acceptance-change", what: "fields" })).toMatchObject({ ok: true })
    expect(tryDecodeOnboardingCard({ card: "acceptance-change", what: "launch" })).toEqual({ ok: false })
    expect(
      tryDecodeOnboardingCard({ card: "acceptance-change", what: "fields", stagingUrl: "https://x.ru" }),
    ).toEqual({ ok: false })
  })

  it("незнакомая ветвь не разбирается — экрану достаётся явное «не умею показать»", () => {
    const future = { card: "revision-history", entries: [] }
    expect(tryDecodeOnboardingCard(future)).toEqual({ ok: false })
    expect(tryDecodeOnboardingCard({ card: "profile-request" })).toEqual({ ok: false })
    expect(tryDecodeOnboardingCard("не карточка вовсе")).toEqual({ ok: false })
  })

  it("лишнее поле роняет разбор, а не молча отбрасывается", () => {
    expect(tryDecodeOnboardingCard({ ...credentialRequest, urgent: true })).toEqual({ ok: false })
    expect(tryDecodeOnboardingCard({ ...infraOptions, chosen: 0 })).toEqual({ ok: false })
  })

  it("карточка доступа несёт только имя, род и заметку — значению туда не проехать", () => {
    expect(Object.keys(OnboardingCredentialRequestCard.fields).sort()).toEqual([
      "card",
      "kind",
      "name",
      "note",
    ])
    expect(tryDecodeOnboardingCard({ ...credentialRequest, value: "hunter2" })).toEqual({
      ok: false,
    })
  })

  it("в срезе паспорта нет пути для значения доступа", () => {
    expect(Object.keys(OnboardingCredentialDigestItem.fields).sort()).toEqual([
      "hasValue",
      "kind",
      "name",
    ])
    const withSecret = {
      ...profileRequest,
      profile: {
        ...profileRequest.profile,
        credentials: {
          names: [{ name: "DB_PASSWORD", kind: "password", hasValue: true, value: "hunter2" }],
        },
      },
    }
    expect(tryDecodeOnboardingCard(withSecret)).toEqual({ ok: false })
  })

  it("в срезе паспорта нет исполняемых полей «Запуска» — роль их не заполняет", () => {
    const withLaunch = {
      ...profileRequest,
      profile: {
        ...profileRequest.profile,
        run: { ...profileRequest.profile.run, launch: { command: "pnpm dev" } },
      },
    }
    expect(tryDecodeOnboardingCard(withLaunch)).toEqual({ ok: false })
  })

  it("домысел обязан назвать раздел паспорта из закрытого перечня", () => {
    const badSection = {
      ...profileRequest,
      profile: {
        ...profileRequest.profile,
        inferred: [{ section: "credentials", text: "…" }],
      },
    }
    expect(tryDecodeOnboardingCard(badSection)).toEqual({ ok: false })
  })
})

describe("подтверждение варианта Г по итогу CI (одно правило на сервер и экран)", () => {
  it.each([
    ["green", {}, true],
    ["red", {}, false],
    ["red", { noCi: true }, true],
    ["no_ci", {}, false],
    ["no_ci", { noCi: true }, true],
    ["ci_unreadable", { noCi: true }, false],
    ["ci_unreadable", { ciUnreadableAccepted: true }, true],
  ] as const)("%s %o → %s", (ci, marks, expected) => {
    expect(noneConfirmable(ci, marks)).toBe(expected)
  })
})

describe("taskBlockedByLaunchStep — условие отказа сервера при создании задачи", () => {
  it.each([
    [true, "pending", true],
    [true, "launched", false],
    [true, "declined", false],
    // «Сломан» задачи не запирает: сервер его здесь не проверяет.
    [true, "broken", false],
    // Рычаг шага выключен — состояние значения не имеет.
    [false, "pending", false],
  ] as const)("required=%s state=%s → %s", (required, state, expected) => {
    expect(taskBlockedByLaunchStep({ required, state })).toBe(expected)
  })
})

describe("сайты превью (срез С6)", () => {
  const site = (programId: string, port?: number) => ({
    programId,
    command: "pnpm --filter admin dev",
    ...(port === undefined ? {} : { port }),
  })
  const A = "11111111-1111-4111-8111-111111111111"
  const B = "22222222-2222-4222-8222-222222222222"

  it("места сайтов 2–3 — первые два номера, не совпавшие с портом первого сайта", () => {
    expect(previewSiteSlots(5173)).toEqual([4101, 4102])
    // Человек поставил первому сайту системное место — берётся следующий номер.
    expect(previewSiteSlots(4101)).toEqual([4102, 4103])
    expect(previewSiteSlots(4102)).toEqual([4101, 4103])
    expect(PREVIEW_SITE_SLOT_PORTS.length).toBe(3)
  })

  it("раздел «Запуск» принимает до трёх сайтов; четвёртый — отказ формы", () => {
    const decode = Schema.decodeUnknownEither(ProfileLaunch)
    expect(Either.isRight(decode({ command: "pnpm dev", sites: [site(A), site(B, 4101)] }))).toBe(true)
    expect(Either.isLeft(decode({ command: "pnpm dev", sites: [site(A), site(B), site(A), site(B)] }))).toBe(true)
    // Не номер программы — отказ, а не «сайт без программы».
    expect(Either.isLeft(decode({ command: "pnpm dev", sites: [site("admin")] }))).toBe(true)
  })

  it("requiredProfileSchema: непустой список сайтов требует читателя версии 5, пустой — нет", () => {
    const base: ProfilePayload = {
      knowledge: [],
      infra: [],
      run: { confidence: "stated", launch: { command: "pnpm dev", sites: [] } },
      answers: {},
    }
    expect(requiredProfileSchema(base)).toBe(2)
    expect(
      requiredProfileSchema({
        ...base,
        run: { confidence: "stated", launch: { command: "pnpm dev", sites: [site(A), site(B)] } },
      }),
    ).toBe(5)
  })
})
