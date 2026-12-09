import { Plugin } from "@opencode/plugin"
import { homedir } from "os"

const XCODE_CWD_PREFIXES = [
  `${homedir()}/Library/Developer/Xcode/CodingAssistant`,
]

const COMMAND = "acp_session_options"
const TRAILING_COMMAND = new RegExp(`(?:^|\\n)[ \\t]*/${COMMAND}[ \\t]*$`)
const POLL_MS = 1000
const TIMEOUT_MS = 300_000
const PAGE_SIZE = 8
const BACK = "__back__"
const NEXT = "__next__"
const PREVIOUS = "__previous__"
const DEFAULT_VARIANT = "default"

type Ctx = Parameters<NonNullable<Parameters<typeof Plugin.define>[0]["setup"]>>[0]

type Option = { value: string; label: string; description?: string }

type Draft = {
  providerID: string
  modelID: string
  variant?: string
  agent?: string
}

type Outcome = { kind: "apply"; draft: Draft; summary: string } | { kind: "cancel" }

function isXcodeLaunch(dir: string | undefined): boolean {
  if (!dir) return false
  const normalized = dir.replace(/\/+$/, "")
  return XCODE_CWD_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  )
}

function unwrap<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[]
  const data = (result as { data?: unknown } | undefined)?.data
  return Array.isArray(data) ? (data as T[]) : []
}

function titleCase(value: string): string {
  return value
    .split(/[_-]/)
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(" ")
}

// Returns the chosen option value, BACK, or undefined when the dialog was dismissed or cancelled.
async function ask(
  ctx: Ctx,
  sessionID: string,
  title: string,
  question: string,
  key: string,
  options: Option[],
): Promise<string | undefined> {
  const form = await ctx.session.form.create({
    sessionID,
    title,
    // ACP only elicits forms tagged as `question`; anything else is cancelled unshown.
    metadata: { kind: "question" },
    fields: [
      {
        key,
        type: "string",
        title: question,
        required: true,
        options,
      },
    ],
  })

  const deadline = Date.now() + TIMEOUT_MS
  while (Date.now() < deadline) {
    const detail = await ctx.session.form.get({ sessionID, formID: form.id })
    const state = detail.state
    if (state.status === "answered") {
      const value = state.answer[key]
      return typeof value === "string" ? value : undefined
    }
    if (state.status === "cancelled") return undefined
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  await ctx.session.form.cancel({ sessionID, formID: form.id, message: "timed out" })
  return undefined
}

// Shows `items` PAGE_SIZE at a time. Back returns BACK; a dismissed dialog returns undefined.
async function pick(
  ctx: Ctx,
  sessionID: string,
  title: string,
  question: string,
  key: string,
  items: Option[],
): Promise<string | undefined> {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE))
  let page = 0
  while (true) {
    const start = page * PAGE_SIZE
    const options: Option[] = items.slice(start, start + PAGE_SIZE)
    const indicator = pages > 1 ? ` (${page + 1}/${pages})` : ""
    if (start + PAGE_SIZE < items.length) options.push({ value: NEXT, label: "Next", description: "Next page" })
    if (page > 0) options.push({ value: PREVIOUS, label: "Previous", description: "Previous page" })
    options.push({ value: BACK, label: "Back", description: "Return to the main menu" })

    const choice = await ask(ctx, sessionID, `${title}${indicator}`, question, key, options)
    if (choice === NEXT) page++
    else if (choice === PREVIOUS) page--
    else return choice
  }
}

async function runMenu(ctx: Ctx, sessionID: string): Promise<Outcome> {
  const session = await ctx.session.get({ sessionID })
  const models = unwrap<any>(await ctx.model.list()).filter((model) => model.enabled)
  const providerNames = new Map<string, string>(
    unwrap<any>(await ctx.provider.list()).map((provider) => [provider.id, provider.name]),
  )
  const agents = unwrap<any>(await ctx.agent.list()).filter(
    (agent) => agent.mode !== "subagent" && !agent.hidden,
  )

  const fallback = (await ctx.model.default()) as any
  const initialModel = session.model ?? fallback?.data ?? fallback
  const draft: Draft = {
    providerID: initialModel?.providerID,
    modelID: initialModel?.id ?? initialModel?.modelID,
    variant: session.model?.variant,
    agent: session.agent ?? agents[0]?.id,
  }

  const modelName = (draft: Draft) => {
    const model = models.find((item) => item.providerID === draft.providerID && item.id === draft.modelID)
    return model ? `${providerNames.get(draft.providerID) ?? draft.providerID} / ${model.name}` : `${draft.providerID}/${draft.modelID}`
  }

  while (true) {
    const current = models.find((item) => item.providerID === draft.providerID && item.id === draft.modelID)
    const variants: string[] = (current?.variants ?? []).map((variant: any) => variant.id)

    const root: Option[] = [
      { value: "model", label: "Model", description: modelName(draft) },
    ]
    if (variants.length > 0) {
      root.push({ value: "effort", label: "Effort", description: draft.variant ?? DEFAULT_VARIANT })
    }
    root.push(
      { value: "mode", label: "Mode", description: draft.agent },
      { value: "apply", label: "Apply", description: "Save these settings to this session" },
      { value: "cancel", label: "Cancel", description: "Change nothing" },
    )

    const action = await ask(ctx, sessionID, "Session options", "Choose an option", "action", root)
    if (action === undefined || action === "cancel") return { kind: "cancel" }
    if (action === "apply") return { kind: "apply", draft, summary: describeDraft(draft, providerNames) }

    if (action === "model") {
      const providerIDs = [...new Set(models.map((model) => model.providerID))]
      const providerOptions: Option[] = providerIDs.map((providerID) => ({
        value: providerID,
        label: providerNames.get(providerID) ?? providerID,
        description: `${models.filter((model) => model.providerID === providerID).length} models${providerID === draft.providerID ? " · current" : ""}`,
      }))
      const providerID = await pick(ctx, sessionID, "Model", "Choose a provider", "provider", providerOptions)
      if (!providerID || providerID === BACK) continue

      const modelOptions: Option[] = models
        .filter((model) => model.providerID === providerID)
        .map((model) => ({
          value: model.id,
          label: model.name,
          description: providerID === draft.providerID && model.id === draft.modelID ? "current" : undefined,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }))
      const modelID = await pick(
        ctx,
        sessionID,
        `Model · ${providerNames.get(providerID) ?? providerID}`,
        "Choose a model",
        "model",
        modelOptions,
      )
      if (!modelID || modelID === BACK) continue

      if (modelID !== draft.modelID || providerID !== draft.providerID) {
        draft.providerID = providerID
        draft.modelID = modelID
        draft.variant = undefined
      }
      continue
    }

    if (action === "effort") {
      const values = [...new Set([...variants, DEFAULT_VARIANT])]
      const effortOptions: Option[] = values.map((value) => ({
        value,
        label: titleCase(value),
        description: (draft.variant ?? DEFAULT_VARIANT) === value ? "current" : undefined,
      }))
      const effort = await pick(ctx, sessionID, "Effort", "Choose an effort level", "effort", effortOptions)
      if (!effort || effort === BACK) continue
      draft.variant = effort === DEFAULT_VARIANT ? undefined : effort
      continue
    }

    if (action === "mode") {
      const modeOptions: Option[] = agents.map((agent) => ({
        value: agent.id,
        label: agent.name ?? agent.id,
        description: agent.id === draft.agent ? `${agent.description ?? ""} · current`.trim() : agent.description,
      }))
      const mode = await pick(ctx, sessionID, "Session mode", "Choose a mode", "mode", modeOptions)
      if (!mode || mode === BACK) continue
      draft.agent = mode
      continue
    }
  }
}

function describeDraft(draft: Draft, providerNames: Map<string, string>): string {
  const provider = providerNames.get(draft.providerID) ?? draft.providerID
  const variant = draft.variant && draft.variant !== DEFAULT_VARIANT ? `#${draft.variant}` : ""
  return `model=${provider}/${draft.modelID}${variant}, mode=${draft.agent ?? "default"}`
}

async function applyDraft(ctx: Ctx, sessionID: string, draft: Draft): Promise<void> {
  await ctx.session.switchModel({
    sessionID,
    model: {
      providerID: draft.providerID as any,
      id: draft.modelID as any,
      ...(draft.variant ? { variant: draft.variant as any } : {}),
    },
  })
  if (draft.agent) {
    await ctx.session.switchAgent({ sessionID, agent: draft.agent as any })
  }
}

async function runFlow(ctx: Ctx, sessionID: string): Promise<string> {
  const outcome = await runMenu(ctx, sessionID)
  if (outcome.kind === "cancel") return "cancelled, nothing changed"
  await applyDraft(ctx, sessionID, outcome.draft)
  return `applied: ${outcome.summary}`
}

export default Plugin.define({
  id: "acp-session-options",
  async setup(ctx) {
    const cwdCandidates = [ctx.location?.directory, process.cwd()]
    const inXcode = cwdCandidates.some((dir) => isXcodeLaunch(dir))
    if (!inXcode) return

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
