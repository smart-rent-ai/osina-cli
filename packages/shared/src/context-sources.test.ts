import { describe, expect, it } from "vitest"
import {
  SPEC_CONTRACT_PARTS,
  canHoldSpec,
  contextSourceCategory,
  driveCodeFileName,
  isContextSourceKind,
  parseSourceLink,
  specDocPath,
  specFeatureName,
  specFeaturePath,
} from "./context-sources.js"

/** Какие ссылки подходят какому сервису (задача ALL-9). Те же правила читают
 * и веб (отказ под полем сразу), и сервер (проверка ещё раз). */
describe("parseSourceLink", () => {
  it("Confluence: пространство и страница Atlassian Cloud", () => {
    expect(parseSourceLink("confluence", "https://acme.atlassian.net/wiki/spaces/DOC/overview")).toEqual({
      ok: true,
      kind: "confluence",
      site: "https://acme.atlassian.net",
      spaceKey: "DOC",
      pageId: null,
    })
    expect(parseSourceLink("confluence", "https://Acme.atlassian.net/wiki/spaces/DOC/pages/123456/Glossary")).toMatchObject({
      ok: true,
      site: "https://acme.atlassian.net",
      pageId: "123456",
    })
    expect(parseSourceLink("confluence", "https://acme.atlassian.net/wiki/spaces/~5f1e2/pages/77")).toMatchObject({
      ok: true,
      spaceKey: "~5f1e2",
      pageId: "77",
    })
  })

  it("Confluence: чужой адрес, не https, не та часть сайта — отказ", () => {
    for (const url of [
      "https://example.com/abc",
      "http://acme.atlassian.net/wiki/spaces/DOC",
      "https://acme.atlassian.net.evil.io/wiki/spaces/DOC",
      "https://acme.atlassian.net/jira/software/projects/X",
      "https://acme.atlassian.net/wiki/spaces/DOC/pages/abc",
      "не ссылка",
    ]) {
      expect(parseSourceLink("confluence", url), url).toEqual({ ok: false, refusal: "bad_link" })
    }
  })

  it("Figma: файл, дизайн и ветка", () => {
    expect(parseSourceLink("figma", "https://www.figma.com/file/AbCdEf123456/Shop")).toEqual({ ok: true, kind: "figma", fileKey: "AbCdEf123456" })
    expect(parseSourceLink("figma", "https://figma.com/design/AbCdEf123456/Shop?node-id=1-2")).toMatchObject({ fileKey: "AbCdEf123456" })
    expect(parseSourceLink("figma", "https://www.figma.com/design/AbCdEf123456/branch/BrAnCh654321/Shop")).toMatchObject({
      fileKey: "BrAnCh654321",
    })
    expect(parseSourceLink("figma", "https://example.com/abc")).toEqual({ ok: false, refusal: "bad_link" })
    expect(parseSourceLink("figma", "https://www.figma.com/proto/AbCdEf123456/Shop")).toEqual({ ok: false, refusal: "bad_link" })
  })

  it("Google Drive: только папка; отдельный файл — «вставьте ссылку на папку»", () => {
    expect(parseSourceLink("gdrive", "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn")).toEqual({
      ok: true,
      kind: "gdrive",
      folderId: "1AbCdEfGhIjKlMn",
    })
    expect(parseSourceLink("gdrive", "https://drive.google.com/drive/u/1/folders/1AbCdEfGhIjKlMn?usp=sharing")).toMatchObject({
      folderId: "1AbCdEfGhIjKlMn",
    })
    for (const url of [
      "https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view",
      "https://drive.google.com/open?id=1AbCdEfGhIjKlMn",
      "https://docs.google.com/document/d/1AbCdEfGhIjKlMn/edit",
      "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn/edit",
    ]) {
      expect(parseSourceLink("gdrive", url), url).toEqual({ ok: false, refusal: "gdrive_not_folder" })
    }
    expect(parseSourceLink("gdrive", "https://example.com/abc")).toEqual({ ok: false, refusal: "bad_link" })
  })

  it("имя файла с кодом и виды источников", () => {
    expect(driveCodeFileName("ab12cd34ef")).toBe("sdai-ab12cd34ef.txt")
    expect(isContextSourceKind("figma")).toBe(true)
    expect(isContextSourceKind("dropbox")).toBe(false)
  })

  // ── Хранилище спецификации (задача ALL-23, часть 2) ──────────────────────

  it("Figma — дизайны и не может быть хранилищем спецификации; Confluence и Drive — документация", () => {
    expect(contextSourceCategory("figma")).toBe("designs")
    expect(contextSourceCategory("confluence")).toBe("docs")
    expect(contextSourceCategory("gdrive")).toBe("docs")
    expect(canHoldSpec("figma")).toBe(false)
    expect(canHoldSpec("confluence")).toBe(true)
    expect(canHoldSpec("gdrive")).toBe(true)
  })

  it("путь контракта фичи: feature-spec/<фича>/{product,dev,qa}", () => {
    expect(SPEC_CONTRACT_PARTS).toEqual(["product", "dev", "qa"])
    expect(specFeaturePath("Корзина")).toBe("feature-spec/Корзина")
    expect(SPEC_CONTRACT_PARTS.map((p) => specDocPath("Корзина", p))).toEqual([
      "feature-spec/Корзина/product",
      "feature-spec/Корзина/dev",
      "feature-spec/Корзина/qa",
    ])
  })

  it("имя фичи не ломает путь: косые, переводы строк и пустое имя", () => {
    // Косая в имени фичи означала бы лишний уровень вложенности, которого
    // человек не просил, — она становится пробелом.
    expect(specFeatureName("оплата/карта")).toBe("оплата карта")
    expect(specFeatureName(" корзина\n\tживёт ")).toBe("корзина живёт")
    expect(specFeatureName("   ")).toBe("feature")
    expect(specFeatureName("я".repeat(200))).toHaveLength(120)
  })
})
