import { Plugin } from "@opencode/plugin"
import { appendFile } from "fs/promises"

const LOG = "/tmp/opencode/acp-elicitation-demo.log"
const POLL_MS = 1000
const TIMEOUT_MS = 300_000
const COMMAND = "acp_session_options"
const TRAILING_COMMAND = new RegExp(`(?:^|\\n)[ \\t]*/${COMMAND}[ \\t]*$`)

type Ctx = Parameters<NonNullable<Parameters<typeof Plugin.define>[0]["setup"]>>[0]

async function log(line: string) {
  await appendFile(LOG, `${new Date().toISOString()} ${line}\n`)
}

async function runFlow(ctx: Ctx, sessionID: string): Promise<string> {
  const form = await ctx.session.form.create({
    sessionID,
    title: "Session options (demo)",
    // ACP only elicits forms tagged as `question`; anything else is cancelled unshown.
    metadata: { kind: "question" },
    fields: [
      {
        key: "choice",
        type: "string",
        title: "Pick one",
        required: true,
        options: [
          { value: "alpha", label: "Alpha" },
          { value: "beta", label: "Beta" },
          { value: "gamma", label: "Gamma" },
        ],
      },
    ],
  })
  await log(`created form=${form.id} session=${sessionID}`)

  const deadline = Date.now() + TIMEOUT_MS
  while (Date.now() < deadline) {
    const detail = await ctx.session.form.get({ sessionID, formID: form.id })
    const state = detail.state
    if (state.status === "answered") {
      const answer = JSON.stringify(state.answer)
      await log(`answered form=${form.id} answer=${answer}`)
      return `answered ${answer}`
    }
    if (state.status === "cancelled") {
      await log(`cancelled form=${form.id} message=${state.message ?? ""}`)
      return "cancelled"
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  await log(`timeout form=${form.id}`)
  await ctx.session.form.cancel({ sessionID, formID: form.id, message: "timed out" })
  return "timed out"
}

export default Plugin.define({
  id: "acp-session-options",
  async setup(ctx) {
    await ctx.command.transform((editor) => {
      editor.add({
        name: COMMAND,
        description: "Interactively set the current session's model, effort, or mode",
        execute: async ({ sessionID }) => {
          await runFlow(ctx, sessionID)
        },
      })
    })

    // Xcode sends its context block first and the command on the last line, so
    // OpenCode never treats the prompt as a command. Catch that form here.
    await ctx.session.hook("prompt", async (event) => {
      const text = event.prompt.text ?? ""
      if (!TRAILING_COMMAND.test(text)) return
      const result = await runFlow(ctx, event.sessionID)
      event.prompt.text = text.replace(
        TRAILING_COMMAND,
        `\n\n[${COMMAND}] ${result}. Reply with one short sentence confirming this.`,
      )
    })
  },
})
