# opencode-acp-session-options

An OpenCode plugin that adds an ACP slash command for `opencode acp` sessions:

- **Command:** `/acp_session_options`
- **Purpose:** interactively set the active session's configuration options and apply the choice:
  1. **Model** — pick from the models available to the session.
  2. **Effort** — pick a variant when one is available for the selected model.
  3. **Session mode** — plan / build.

## How it works

- The command presents choices to the user through the ACP client's elicitation
  (`elicitation/create` with `mode: "form"` and a `requestedSchema`), or through the
  client's `question` / `user-input` tools.
- OpenCode cancels unanswered questions and does not send forms that may collect secrets.
- Switching the model goes through the ACP protocol (`session/set_config_option`), not just
  command metadata; `session/set_mode` sets the agent.

## Scope

- The plugin registers the command only when the ACP session's launch cwd is inside an
  Xcode context (home-derived paths: `~/Developer/XCode`, `~/Library/Developer/Xcode/CodingAssistant`).
- The launch cwd is the deciding flag for whether `/acp_session_options` is defined.

## Development

- `package.json` — plugin package (`@opencode/plugin` dependency, exports `./src/index.ts`).
- `src/index.ts` — command registration and option-setting logic.
