# AGENTS.md

## Project

- Working directory: `/private/tmp/opencode/opencode-dev`. Currently an empty scaffold — no git repo, manifests, or build tooling detected.

## Commands

- None yet. No build/lint/test commands found; add entries here as tooling is introduced.

## OpenCode

- Always load the `opencode` skill before answering questions or editing OpenCode config. Source of truth: https://opencode.ai/docs/
- Work in V2; do not recommend deprecated V1 config fields (https://opencode.ai/docs/migrate-v1).
- Config lives in global `~/.config/opencode/opencode.json(c)` and project `opencode.json(c)` / `.opencode/opencode.json(c)`; discovery merges from the filesystem root down to the working directory, direct configs first, then `.opencode/` configs. MCP servers are configured under `mcp.servers`; remote servers use OAuth by default, and header auth uses `{env:MCP_API_KEY}`.
- Config changes apply live without a restart; OpenCode reloads agents, commands, skills, MCP servers, and plugins on save. Use `/reload` to force a full reload.

## Current work: ACP slash commands

- Current focus: a single ACP slash command, `/acp_session_options`, that asks the user to set session configuration options and applies the choice:
  - 1. Model — pick from the available models.
  - 2. Effort — pick a variant when one is available for the selected model.
  - 3. Session mode — plan / build.
- For each option, present several values via the ACP client's elicitation — `elicitation/create` with `mode: "form"` and a `requestedSchema` — or the client's `question` / `user-input` tools. OpenCode cancels unanswered questions and does not send forms that may collect secrets.
- ACP returns per-session config options after `session/new`, `session/load`, `session/resume`, or `session/fork`: `model` (enabled models as `provider/model`, `#variant` sets effort), `effort` (thought level), and `mode` (visible primary agents).
- To switch the model, send the ACP request `session/set_config_option` with `{ "sessionId": "...", "configId": "model", "value": "provider/model" }`; OpenCode then sends `config_option_update` to the client. `session/set_mode` also sets the agent.
- Caveat: a command's frontmatter `model` only overrides the model for that command run; changing the session's active model requires the protocol call above, not just command metadata.
- Scope: the plugin registers the command only when the ACP session's launch cwd is inside an Xcode context (`/Users/sdavid/Developer/XCode`, `/Users/sdavid/Library/Developer/Xcode/CodingAssistant`); the launch cwd is the deciding flag for whether `/acp_session_options` is defined.

## Key ACP facts

- Switching the model is a protocol call, not just a command template: send `session/set_config_option` with `{ "sessionId": "...", "configId": "model", "value": "provider/model" }`; `session/set_mode` also sets the agent; a `#variant` suffix sets effort.
- Commands are defined via `.opencode/commands/*.md` (project), global `~/.config/opencode/commands/` (global), or `commands` in the OpenCode JSON/JSONC config. Markdown body is the template; use `$ARGUMENTS` / positional `$1`, `$2`; frontmatter supports `description`, `agent`, `model`, `subagent`. ACP sends `available_commands_update`; prompts starting with `/<name>` run in the current session (built-in `compact` included).
- `opencode acp` starts a private OpenCode server for its own use (no shared background service, no network port); it exits when the client closes stdin.

## Troubleshooting

- Check `opencode service status` and `opencode api get /api/info`; logs at `~/.local/share/opencode/log/opencode.log`; use `OPENCODE_LOG_LEVEL=DEBUG` for verbose logs.
