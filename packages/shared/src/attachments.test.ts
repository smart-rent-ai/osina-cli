import { describe, expect, it } from "vitest"
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_ACCEPT_WITH_DOCX,
  attachmentDownloadName,
  cleanAttachmentName,
  attachmentOnlyMessageText,
  attachmentTypeByName,
  checkAttachmentBytes,
  isAttachmentRefusal,
  isCleanUtf8,
  safeAttachmentName,
} from "./attachments.js"

const bytes = (...xs: number[]) => new Uint8Array(xs)
const text = (s: string) => new TextEncoder().encode(s)

describe("белый список по имени", () => {
  it.each([
    ["скрин.png", "image", "image/png"],
    ["photo.JPG", "image", "image/jpeg"],
    ["a.jpeg", "image", "image/jpeg"],
    ["anim.gif", "image", "image/gif"],
    ["pic.webp", "image", "image/webp"],
    ["ТЗ на доработку.pdf", "pdf", "application/pdf"],
    ["prices.csv", "text", "text/plain; charset=utf-8"],
    ["main.ts", "text", "text/plain; charset=utf-8"],
    ["page.html", "text", "text/plain; charset=utf-8"],
    [".env", "text", "text/plain; charset=utf-8"],
    [".env.local", "text", "text/plain; charset=utf-8"],
    [".env.production", "text", "text/plain; charset=utf-8"],
    ["Dockerfile", "text", "text/plain; charset=utf-8"],
  ])("%s → %s", (name, kind, mime) => {
    const r = attachmentTypeByName(name)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.type.kind).toBe(kind)
      expect(r.type.mime).toBe(mime)
    }
  })

  it.each([
    ["ТЗ.docx", "office_deferred"],
    ["prices.xlsx", "office_deferred"],
    ["IMG_0001.HEIC", "heic"],
    ["logo.svg", "svg"],
    ["setup.exe", "type_not_allowed"],
    ["archive.zip", "type_not_allowed"],
    ["noext", "type_not_allowed"],
    [".env.anything", "type_not_allowed"],
  ])("%s → отказ %s", (name, refusal) => {
    expect(attachmentTypeByName(name)).toEqual({ ok: false, refusal })
  })

  it("accept для телефона содержит картинки, PDF и текст", () => {
    expect(ATTACHMENT_ACCEPT).toContain("image/png")
    expect(ATTACHMENT_ACCEPT).toContain("application/pdf")
    expect(ATTACHMENT_ACCEPT).toContain(".csv")
    expect(ATTACHMENT_ACCEPT).not.toContain(".svg")
  })
})

describe("проверка первых байт", () => {
  const png = { kind: "image" as const, mime: "image/png" }
  const jpeg = { kind: "image" as const, mime: "image/jpeg" }
  const gif = { kind: "image" as const, mime: "image/gif" }
  const webp = { kind: "image" as const, mime: "image/webp" }
  const pdf = { kind: "pdf" as const, mime: "application/pdf" }
  const txt = { kind: "text" as const, mime: "text/plain; charset=utf-8" }

  it("настоящие сигнатуры проходят", () => {
    expect(checkAttachmentBytes(png, bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBeNull()
    expect(checkAttachmentBytes(jpeg, bytes(0xff, 0xd8, 0xff, 0xe0))).toBeNull()
    expect(checkAttachmentBytes(gif, text("GIF89a...."))).toBeNull()
    expect(checkAttachmentBytes(webp, text("RIFF\0\0\0\0WEBPVP8 "))).toBeNull()
    expect(checkAttachmentBytes(pdf, text("%PDF-1.7\n"))).toBeNull()
    expect(checkAttachmentBytes(txt, text("Привет, мир"))).toBeNull()
  })

  it("переименованный .exe под видом PNG — отказ", () => {
    expect(checkAttachmentBytes(png, text("MZ\x90\0\x03"))).toBe("bytes_mismatch")
    expect(checkAttachmentBytes(pdf, text("<html>"))).toBe("bytes_mismatch")
  })

  it("текст не в UTF-8 или с нулевым байтом — отказ", () => {
    expect(checkAttachmentBytes(txt, bytes(0xcf, 0xf0, 0xe8))).toBe("not_utf8")
    expect(checkAttachmentBytes(txt, text("a\0b"))).toBe("not_utf8")
    expect(isCleanUtf8(text("ok"))).toBe(true)
  })

  it.each([
    ["ТЗ.doc", "office_legacy"],
    ["slides.pptx", "office_legacy"],
    ["prices.xlsx", "spreadsheet_as_csv"],
    ["prices.ods", "spreadsheet_as_csv"],
    ["prices.xlsm", "spreadsheet_as_csv"],
  ] as const)("с «Контекстом проекта» %s → %s", (name, refusal) => {
    expect(attachmentTypeByName(name, { docx: true })).toEqual({ ok: false, refusal })
  })

  it("без «Контекста проекта» офис — ровно как до него: Word, Excel, PowerPoint → office_deferred, .xlsm — не из списка", () => {
    for (const name of ["ТЗ.doc", "ТЗ.docx", "a.xls", "a.xlsx", "a.ppt", "a.pptx", "a.odt", "a.ods", "a.odp", "a.rtf"]) {
      expect(attachmentTypeByName(name)).toEqual({ ok: false, refusal: "office_deferred" })
      expect(attachmentTypeByName(name, { docx: false })).toEqual({ ok: false, refusal: "office_deferred" })
    }
    expect(attachmentTypeByName("a.xlsm")).toEqual({ ok: false, refusal: "type_not_allowed" })
    expect(ATTACHMENT_ACCEPT).not.toContain(".docx")
    expect(ATTACHMENT_ACCEPT).not.toContain("wordprocessingml")
  })

  it("Word .docx: принимается как текст с переводом, первые байты — zip", () => {
    const r = attachmentTypeByName("ТЗ на кабинет.docx", { docx: true })
    expect(r.ok && r.type.convert).toBe("docx")
    if (!r.ok) return
    expect(r.type.kind).toBe("text")
    expect(checkAttachmentBytes(r.type, bytes(0x50, 0x4b, 0x03, 0x04, 0x14))).toBeNull()
    expect(checkAttachmentBytes(r.type, text("Привет, это не архив"))).toBe("bytes_mismatch")
    expect(ATTACHMENT_ACCEPT_WITH_DOCX).toContain(".docx")
    expect(ATTACHMENT_ACCEPT_WITH_DOCX.startsWith(ATTACHMENT_ACCEPT)).toBe(true)
  })

  it("пустой файл — отказ", () => {
    expect(checkAttachmentBytes(txt, new Uint8Array())).toBe("empty_file")
  })
})

describe("безопасное имя", () => {
  it.each([
    ["ТЗ на доработку.pdf", "TZ-na-dorabotku.pdf"],
    ["снимок шапки.png", "snimok-shapki.png"],
    ["../../etc/passwd", "passwd"],
    [".env", "env"],
    ["Отчёт (финал).CSV", "Otchet-final.csv"],
    ["???.png", "file.png"],
    ["", "file"],
  ])("%s → %s", (input, expected) => {
    expect(safeAttachmentName(input)).toBe(expected)
  })

  it("длинное имя обрезается, расширение уцелевает", () => {
    const r = safeAttachmentName(`${"a".repeat(300)}.png`)
    expect(r.endsWith(".png")).toBe(true)
    expect(r.length).toBeLessThanOrEqual(80 + 4)
  })
})

describe("прочее", () => {
  it("коды отказа распознаются", () => {
    expect(isAttachmentRefusal("too_large")).toBe(true)
    expect(isAttachmentRefusal("nope")).toBe(false)
  })
  it("сообщение из одних файлов — имена через запятую", () => {
    expect(attachmentOnlyMessageText(["ТЗ.pdf", "макет.png"])).toBe("ТЗ.pdf, макет.png")
  })
})

describe("ревью безопасности: имена", () => {
  it("управляющие знаки и смена направления письма вычищаются", () => {
    expect(cleanAttachmentName("отчёт\u202efdp.exe")).toBe("отчётfdp.exe")
    expect(cleanAttachmentName("a\u0000b\nc\u2066.png")).toBe("abc.png")
    expect(cleanAttachmentName("\u0000\u202e")).toBe("")
  })
  it("исполняемое на скачивание получает .txt, остальное — как есть", () => {
    expect(attachmentDownloadName("run.sh")).toBe("run.sh.txt")
    expect(attachmentDownloadName("page.HTML")).toBe("page.HTML.txt")
    expect(attachmentDownloadName("ТЗ.pdf")).toBe("ТЗ.pdf")
    expect(attachmentDownloadName("data.csv")).toBe("data.csv")
  })
})

