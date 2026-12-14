import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import {
  AcceptanceCriterion,
  rawMarksMeaning,
  verificationFor,
  AgentSkill,
  AgentsResponse,
  Artifact,
  CreateAgentSkillInput,
  CreateCustomAgentInput,
  CreateMcpServerInput,
  CustomAgent,
  McpServer,
  ProjectDocument,
  ProjectDocumentsResponse,
  ProjectDocumentVersionResponse,
  CreateRunMessageInput,
  ReviseRunResponse,
  RunMessage,
  RunMessagesResponse,
  StageKind,
  SubagentRole,
  Task,
  UpdateCustomAgentInput,
} from "./domain.js"

describe("custom-agent wire schemas", () => {
  it("StageKind decodes the 'custom' literal", () => {
    expect(Schema.decodeUnknownSync(StageKind)("custom")).toBe("custom")
  })

  it("CustomAgent round-trips", () => {
    const value: CustomAgent = {
      id: "11111111-1111-1111-1111-111111111111",
      userId: "local",
      name: "My Agent",
      systemPrompt: "You are helpful.",
      promptTemplate: "{{brief}}",
      model: "claude-haiku-4-5-20251001",
      createdAt: "2026-07-10T00:00:00.000Z",
      updatedAt: "2026-07-10T00:00:00.000Z",
    }
    const encoded = Schema.encodeSync(CustomAgent)(value)
    expect(Schema.decodeUnknownSync(CustomAgent)(encoded)).toEqual(value)
  })

  it("CreateCustomAgentInput accepts optional model", () => {
    const decoded = Schema.decodeUnknownSync(CreateCustomAgentInput)({
      name: "A",
      systemPrompt: "S",
    })
    expect(decoded).toEqual({ name: "A", systemPrompt: "S" })
  })

  it("UpdateCustomAgentInput accepts a partial body", () => {
    expect(
      Schema.decodeUnknownSync(UpdateCustomAgentInput)({ name: "B" }),
    ).toEqual({ name: "B" })
    expect(Schema.decodeUnknownSync(UpdateCustomAgentInput)({})).toEqual({})
  })

  it("McpServer round-trips stdio + http shapes", () => {
    const stdio: McpServer = {
      id: "22222222-2222-2222-2222-222222222222",
      agentId: "11111111-1111-1111-1111-111111111111",
      label: "echo",
      transport: "stdio",
      url: null,
      command: "node",
      args: ["server.mjs"],
      authType: "none",
      createdAt: "2026-07-10T00:00:00.000Z",
    }
    expect(Schema.decodeUnknownSync(McpServer)(Schema.encodeSync(McpServer)(stdio))).toEqual(stdio)

    const http: McpServer = {
      id: "33333333-3333-3333-3333-333333333333",
      agentId: "11111111-1111-1111-1111-111111111111",
      label: "remote",
      transport: "http",
      url: "https://example.com/mcp",
      command: null,
      args: null,
      authType: "bearer",
      createdAt: "2026-07-10T00:00:00.000Z",
    }
    expect(Schema.decodeUnknownSync(McpServer)(Schema.encodeSync(McpServer)(http))).toEqual(http)
  })

  it("CreateMcpServerInput accepts stdio + http bodies", () => {
    expect(
      Schema.decodeUnknownSync(CreateMcpServerInput)({
        label: "echo",
        transport: "stdio",
        command: "node",
        args: ["server.mjs"],
      }),
    ).toEqual({ label: "echo", transport: "stdio", command: "node", args: ["server.mjs"] })
    expect(
      Schema.decodeUnknownSync(CreateMcpServerInput)({
        label: "remote",
        transport: "http",
        url: "https://example.com/mcp",
      }),
    ).toEqual({ label: "remote", transport: "http", url: "https://example.com/mcp" })
  })

  it("CustomAgent round-trips with mcpServers", () => {
    const value: CustomAgent = {
      id: "11111111-1111-1111-1111-111111111111",
      userId: "local",
      name: "My Agent",
      systemPrompt: "You are helpful.",
      promptTemplate: "{{brief}}",
      model: "claude-haiku-4-5-20251001",
      createdAt: "2026-07-10T00:00:00.000Z",
      updatedAt: "2026-07-10T00:00:00.000Z",
      mcpServers: [
        {
          id: "22222222-2222-2222-2222-222222222222",
          agentId: "11111111-1111-1111-1111-111111111111",
          label: "echo",
          transport: "stdio",
          url: null,
          command: "node",
          args: ["server.mjs"],
          authType: "none",
          createdAt: "2026-07-10T00:00:00.000Z",
        },
      ],
    }
    const encoded = Schema.encodeSync(CustomAgent)(value)
    expect(Schema.decodeUnknownSync(CustomAgent)(encoded)).toEqual(value)
  })

  it("AgentSkill round-trips", () => {
    const value: AgentSkill = {
      id: "33333333-3333-3333-3333-333333333333",
      agentId: "11111111-1111-1111-1111-111111111111",
      name: "tone",
      bodyMd: "# Tone\nBe concise.",
      createdAt: "2026-07-10T00:00:00.000Z",
    }
    expect(Schema.decodeUnknownSync(AgentSkill)(Schema.encodeSync(AgentSkill)(value))).toEqual(value)
  })

  it("CreateAgentSkillInput decodes name + bodyMd", () => {
    expect(
      Schema.decodeUnknownSync(CreateAgentSkillInput)({ name: "tone", bodyMd: "Be concise." }),
    ).toEqual({ name: "tone", bodyMd: "Be concise." })
  })

  it("CustomAgent round-trips with skills", () => {
    const value: CustomAgent = {
      id: "11111111-1111-1111-1111-111111111111",
      userId: "local",
      name: "My Agent",
      systemPrompt: "You are helpful.",
      promptTemplate: "{{brief}}",
      model: "claude-haiku-4-5-20251001",
      createdAt: "2026-07-10T00:00:00.000Z",
      updatedAt: "2026-07-10T00:00:00.000Z",
      skills: [
        {
          id: "33333333-3333-3333-3333-333333333333",
          agentId: "11111111-1111-1111-1111-111111111111",
          name: "tone",
          bodyMd: "Be concise.",
          createdAt: "2026-07-10T00:00:00.000Z",
        },
      ],
    }
    const encoded = Schema.encodeSync(CustomAgent)(value)
    expect(Schema.decodeUnknownSync(CustomAgent)(encoded)).toEqual(value)
  })

  it("RunMessage round-trips an agent message with cost + stage", () => {
    const value: RunMessage = {
      id: "44444444-4444-4444-4444-444444444444",
      runId: "55555555-5555-5555-5555-555555555555",
      stageId: "66666666-6666-6666-6666-666666666666",
      role: "agent",
      stageKind: "planner",
      content: "# Roadmap\n1. Do the thing.",
      costUsd: 0.0123,
      consumed: false,
      seq: 2,
      createdAt: "2026-07-10T00:00:00.000Z",
    }
    expect(Schema.decodeUnknownSync(RunMessage)(Schema.encodeSync(RunMessage)(value))).toEqual(value)
  })

  it("RunMessage round-trips a minimal user message (nullable stage fields)", () => {
    const value: RunMessage = {
      id: "77777777-7777-7777-7777-777777777777",
      runId: "55555555-5555-5555-5555-555555555555",
      stageId: null,
      role: "user",
      stageKind: null,
      content: "make it shorter",
      costUsd: null,
      consumed: false,
      seq: 3,
      createdAt: "2026-07-10T00:00:00.000Z",
    }
    expect(Schema.decodeUnknownSync(RunMessage)(Schema.encodeSync(RunMessage)(value))).toEqual(value)
  })

  it("RunMessagesResponse round-trips a message list", () => {
    const value: RunMessagesResponse = {
      messages: [
        {
          id: "88888888-8888-8888-8888-888888888888",
          runId: "55555555-5555-5555-5555-555555555555",
          stageId: "66666666-6666-6666-6666-666666666666",
          role: "system",
          stageKind: "planner",
          content: "Stage planner started",
          costUsd: null,
          consumed: false,
          seq: 1,
          createdAt: "2026-07-10T00:00:00.000Z",
        },
      ],
    }
    const encoded = Schema.encodeSync(RunMessagesResponse)(value)
    expect(Schema.decodeUnknownSync(RunMessagesResponse)(encoded)).toEqual(value)
  })

  it("CreateRunMessageInput decodes content", () => {
    expect(
      Schema.decodeUnknownSync(CreateRunMessageInput)({ content: "make it shorter" }),
    ).toEqual({ content: "make it shorter" })
  })

  it("ReviseRunResponse round-trips the re-entered run", () => {
    const value: ReviseRunResponse = {
      run: {
        id: "55555555-5555-5555-5555-555555555555",
        projectId: "99999999-9999-9999-9999-999999999999",
        taskId: "77777777-7777-7777-7777-777777777777",
        status: "running",
        createdAt: "2026-07-10T00:00:00.000Z",
      },
    }
    const encoded = Schema.encodeSync(ReviseRunResponse)(value)
    expect(Schema.decodeUnknownSync(ReviseRunResponse)(encoded)).toEqual(value)
  })

  it("Artifact round-trips with project document fields", () => {
    const value: Artifact = {
      id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      runId: "55555555-5555-5555-5555-555555555555",
      kind: "roadmap",
      ref: "abc123",
      content: "# Roadmap",
      projectId: "99999999-9999-9999-9999-999999999999",
      title: "Planner",
      agentId: null,
      createdAt: "2026-07-10T00:00:00.000Z",
    }
    expect(Schema.decodeUnknownSync(Artifact)(Schema.encodeSync(Artifact)(value))).toEqual(value)
  })

  it("Artifact round-trips a legacy row omitting the new optional fields", () => {
    const value: Artifact = {
      id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
      runId: "55555555-5555-5555-5555-555555555555",
      kind: "commit",
      ref: "deadbeef",
      createdAt: "2026-07-10T00:00:00.000Z",
    }
    expect(Schema.decodeUnknownSync(Artifact)(Schema.encodeSync(Artifact)(value))).toEqual(value)
  })

  it("ProjectDocumentsResponse round-trips a grouped document with versions", () => {
    const value: ProjectDocumentsResponse = {
      documents: [
        {
          kind: "roadmap",
          title: "Planner",
          agentId: null,
          latestContent: "# Roadmap v2",
          versionCount: 2,
          latestCreatedAt: "2026-07-10T00:01:00.000Z",
          versions: [
            {
              artifactId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
              runId: "55555555-5555-5555-5555-555555555555",
              version: 2,
              createdAt: "2026-07-10T00:01:00.000Z",
            },
            {
              artifactId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
              runId: "55555555-5555-5555-5555-555555555555",
              version: 1,
              createdAt: "2026-07-10T00:00:00.000Z",
            },
          ],
        },
      ],
    }
    const encoded = Schema.encodeSync(ProjectDocumentsResponse)(value)
    expect(Schema.decodeUnknownSync(ProjectDocumentsResponse)(encoded)).toEqual(value)
  })

  it("ProjectDocument round-trips an empty version list", () => {
    const value: ProjectDocument = {
      kind: "roadmap",
      title: null,
      agentId: "11111111-1111-1111-1111-111111111111",
      latestContent: null,
      versionCount: 0,
      latestCreatedAt: "2026-07-10T00:00:00.000Z",
      versions: [],
    }
    expect(Schema.decodeUnknownSync(ProjectDocument)(Schema.encodeSync(ProjectDocument)(value))).toEqual(value)
  })

  it("ProjectDocumentVersionResponse round-trips content", () => {
    const value: ProjectDocumentVersionResponse = {
      artifactId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      content: "# Roadmap",
    }
    const encoded = Schema.encodeSync(ProjectDocumentVersionResponse)(value)
    expect(Schema.decodeUnknownSync(ProjectDocumentVersionResponse)(encoded)).toEqual(value)
  })

  it("AgentsResponse round-trips builtins + custom", () => {
    const value: AgentsResponse = {
      builtins: [
        { kind: "planner", title: "Planner", defaultModel: "m", runnable: true },
      ],
      custom: [],
    }
    const encoded = Schema.encodeSync(AgentsResponse)(value)
    expect(Schema.decodeUnknownSync(AgentsResponse)(encoded)).toEqual(value)
  })
})

describe("шаг конвейера без роли", () => {
  it("StageKind знает шаг «Подъём превью»", () => {
    // Литерал живёт в общем перечне видов стадий, хотя роли за ним нет:
    // человеку нужен отдельный исход «превью не поднялось», а модели за этим
    // шагом не стоит никакой (срез 1 плана `.omc/plans/qa-stand.md`).
    expect(Schema.decodeUnknownSync(StageKind)("preview-lift")).toBe("preview-lift")
  })
})

describe("литералы онбординга", () => {
  it("StageKind знает стадию разговора-онбординга", () => {
    expect(Schema.decodeUnknownSync(StageKind)("onboarding")).toBe("onboarding")
  })

  it("SubagentRole знает роль «Онбординг» — иначе у неё нет строки настроек", () => {
    expect(Schema.decodeUnknownSync(SubagentRole)("Onboarding")).toBe("Onboarding")
  })

  it("Task.mode принимает режим onboarding наравне с task и session", () => {
    const value: Task = {
      id: "t1",
      projectId: "p1",
      title: "Знакомство с проектом",
      brief: "",
      agentId: "onboarding",
      createdAt: new Date().toISOString(),
      mode: "onboarding",
    }
    expect(Schema.decodeUnknownSync(Task)(Schema.encodeSync(Task)(value))).toEqual(value)
  })

  it("RunMessage несёт вид сообщения onboarding-card", () => {
    const value: RunMessage = {
      id: "m1",
      runId: "r1",
      role: "system",
      content: "Введите значение доступа",
      messageKind: "onboarding-card",
      payload: { card: "credential-request", name: "DB_PASSWORD", kind: "password" },
      consumed: false,
      seq: 1,
      createdAt: new Date().toISOString(),
    }
    expect(Schema.decodeUnknownSync(RunMessage)(Schema.encodeSync(RunMessage)(value))).toEqual(value)
  })
})

/**
 * ПОМЕТКА «ЧЕМ ПРОВЕРЯЕТСЯ КРИТЕРИЙ» — срез 2 плана `.omc/plans/qa-stand.md`.
 *
 * Поле необязательное и допускающее пустоту намеренно: экран читает ответы и
 * от сборок сервера постарше, где колонки ещё не было. Контракт без пометки
 * обязан разбираться как прежде — иначе задачи, заведённые до этой работы,
 * перестали бы открываться вовсе.
 */
describe("пометка способа проверки критерия", () => {
  const base = {
    id: "ac1",
    contractId: "c1",
    statement: "видно число находок",
    observableCheck: "открыть карточку",
    createdAt: "2026-09-16T00:00:00.000Z",
  }

  it("критерий БЕЗ пометки разбирается", () => {
    expect(Schema.decodeUnknownSync(AcceptanceCriterion)(base).verification).toBeUndefined()
  })

  it("пустая пометка разбирается тоже — старый сервер её не присылает", () => {
    const value = Schema.decodeUnknownSync(AcceptanceCriterion)({ ...base, verification: null })
    expect(value.verification).toBeNull()
  })

  it("все три значения разбираются", () => {
    for (const verification of ["screen", "test", "human"] as const) {
      const value = Schema.decodeUnknownSync(AcceptanceCriterion)({ ...base, verification })
      expect(value.verification).toBe(verification)
    }
  })

  it("чужое значение разбор отвергает", () => {
    expect(() =>
      Schema.decodeUnknownSync(AcceptanceCriterion)({ ...base, verification: "docs" }),
    ).toThrow()
  })
})

describe("verificationFor / rawMarksMeaning — пометка критерия при способе приёмки", () => {
  it.each([
    ["screen", "ours", "screen"],
    ["screen", "their_pr", "screen"],
    ["screen", "none", "human"],
    [null, "none", "human"],
    [undefined, "ours", "screen"],
    ["test", "none", "test"],
    ["human", "none", "human"],
    ["screen", null, "screen"],
  ] as const)("%s при %s → %s", (mark, mode, expected) => {
    expect(verificationFor(mark, mode)).toBe(expected)
  })

  it("обратный вопрос согласован с прямым", () => {
    expect(rawMarksMeaning("human", "none")).toEqual([null, "screen", "human"])
    expect(rawMarksMeaning("human", "ours")).toEqual(["human"])
    expect(rawMarksMeaning("screen", "ours")).toEqual([null, "screen"])
    expect(rawMarksMeaning("screen", "none")).toEqual([])
  })
})
