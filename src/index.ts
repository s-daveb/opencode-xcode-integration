import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "acp-session-options",
  async setup(ctx) {
    await ctx.command.transform((editor) => {
      editor.add({
        name: "acp_session_options",
        description: "Interactively set the current session's model, effort, or mode",
        execute: async ({ sessionID }) => {
          const models = await ctx.model.list()

          const form = await ctx.session.form.create({
            sessionID,
            title: "Session options",
            fields: [{ key: "option", type: "string", required: true }],
          })

          const pending = await ctx.session.form.list({ sessionID })
          const detail = pending.find((entry) => entry.id === form.id)
          const answer = detail
            ? await ctx.session.form.get({ sessionID, formID: form.id })
            : undefined

          const option = answer?.answer?.option ?? "model"
          const value = answer?.answer?.value ?? String(models[0]?.id ?? "")

          if (option === "model") {
            const [providerID, ...rest] = value.split("/")
            await ctx.session.switchModel({
              sessionID,
              model: { providerID, id: rest.join("/") },
            })
          }

          if (option === "mode") {
            await ctx.session.switchAgent({ sessionID, agent: value })
          }
        },
      })
    })
  },
})
