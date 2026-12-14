/** Печать ответа без закреплённого вида и подтверждение опасных действий. */
import { flagBool, type Ctx } from "./command.js"
import { CliError, EXIT, type ExitCode } from "./errors.js"
import type { HttpResponse } from "./http.js"
import { stripControl } from "./output.js"
import { FOREIGN_MARK, foreignInline } from "./read-commands.js"

/**
 * Ответ как есть. `--json` → `{ok:true, unpinned:true, data}`; человеку — JSON
 * с отступами или текст; не-текстовый ответ — байтами в stdout (в `--json` —
 * base64).
 */
export const printUnpinned = (ctx: Ctx, res: HttpResponse, unpinned: boolean, untrusted: readonly string[] = []): ExitCode => {
  const body = res.body
  if (ctx.out.json) {
    const data =
      body instanceof Uint8Array ? { contentType: res.contentType, base64: Buffer.from(body).toString("base64") } : (body ?? null)
    ctx.out.jsonOk(data, unpinned, untrusted)
    return EXIT.ok
  }
  if (body === undefined) ctx.out.info("Done.")
  else if (body instanceof Uint8Array) ctx.out.raw(body)
  else if (typeof body === "string") ctx.out.data(body)
  else ctx.out.data(JSON.stringify(body, null, 2))
  return EXIT.ok
}

/**
 * Подтверждение «Точно?». `--yes` — согласие заранее. Без терминала вопрос не
 * задаётся: код 8 (нужно --yes). В терминале — вопрос в stderr; ответ не
 * «y/да» — код 3 `confirmation-declined`: человек сказал «нет», повторять нечего.
 *
 * `what` — ТОЛЬКО слова программы: предмет называется номером, версией, id
 * (оценка 3, п. 2). Чужой текст (название задачи, имя сервера) — `shown`:
 * в терминале он печатается перед вопросом отдельными строками с меткой `│ `,
 * в отказ «нужно подтверждение» не попадает вовсе.
 */
export const confirm = async (ctx: Ctx, what: string, shown: readonly { readonly label: string; readonly text: string }[] = []): Promise<void> => {
  if (flagBool(ctx.values, "yes")) return
  if (!ctx.io.stdinIsTTY || !ctx.io.stderrIsTTY) {
    throw new CliError({
      code: "confirmation-required",
      exit: EXIT.confirm,
      message: `${what}: confirmation is needed, but there is no terminal`,
      next: "Repeat with --yes, but only if the person asked for exactly this action",
    })
  }
  const lines = shown.map((x) => `${x.label}: ${FOREIGN_MARK}${stripControl(foreignInline(x.text))}\n`).join("")
  const answer = (await ctx.io.prompt(`${lines}${what}. Are you sure? [y/N] `)).trim().toLowerCase()
  if (answer === "y" || answer === "yes") return
  throw new CliError({ code: "confirmation-declined", exit: EXIT.refused, message: "Cancelled: not confirmed", next: "Do nothing: the person declined" })
}
