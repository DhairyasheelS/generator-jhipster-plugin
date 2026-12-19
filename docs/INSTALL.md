# Install for each coding agent

The same skills and the same helper (`scripts/jh.mjs`) serve every agent. What differs is how an agent loads them:

- **As a plugin**, where the agent has a plugin system: skills, hooks and helper come in one install and update together.
- **With the installer**, for any agent that reads `SKILL.md` skills: it copies the skills into the agent's skills folder and, for Codex and Cursor, can add the hooks.

Requirements everywhere: Node 22 or later, and generator-jhipster (`npm install -g generator-jhipster`) or a JHipster project with its own `node_modules`.

## Summary

| Agent | Recommended install | Skills | Hooks |
| :- | :- | :- | :- |
| Claude Code | Plugin | ✓ | ✓ |
| Codex | Plugin, or installer `--agent codex --hooks` | ✓ | ✓ (same hook schema as Claude Code) |
| GitHub Copilot CLI | Plugin | ✓ | not verified |
| GitHub Copilot (cloud agent, VS Code) | Installer `--agent copilot` | ✓ | – |
| Cursor | Installer `--agent cursor --hooks` | ✓ | ✓ (Cursor hook schema, not yet verified in a live session) |
| Antigravity (formerly Gemini CLI) | Plugin, or installer `--agent antigravity` | ✓ | – |
| OpenCode | Installer `--agent opencode` | ✓ | – (no hook support) |
| Windsurf | Installer `--agent windsurf` | ✓ | – |
| Kiro | Installer `--agent kiro` | ✓ | – |
| Any other agent that reads `.agents/skills` | Installer (default) | ✓ | – |

Where hooks are missing, the skills still carry every rule the hooks enforce; the hooks only make them deterministic.

## Plugins

**Claude Code**

```
/plugin marketplace add avdev4j/generator-jhipster-plugin
/plugin install jhipster@jhipster-plugins
```

**Codex**: reads this repository's marketplace and `.codex-plugin/plugin.json`.

```bash
codex plugin marketplace add avdev4j/generator-jhipster-plugin
```

Then install `jhipster` from the plugin directory. The hooks in `hooks/hooks.json` use the schema Codex shares with Claude Code; the helper also understands Codex's `apply_patch` edits.

**GitHub Copilot CLI**: reads `.claude-plugin/plugin.json`.

```bash
copilot plugin install avdev4j/generator-jhipster-plugin
```

**Antigravity**: reads `.antigravity-plugin/plugin.json` and `skills/` (skills only for now).

```bash
agy plugin install https://github.com/avdev4j/generator-jhipster-plugin
```

**Cursor**: `.cursor-plugin/plugin.json` and `hooks/cursor-hooks.json` are ready for Cursor's plugin marketplace. Until the plugin is listed there, use the installer.

## Pin a release

The commands above follow `main`, so every change merged there reaches you at the next update. To get only what has been released, pin a release tag (the list is on the [releases page](https://github.com/avdev4j/generator-jhipster-plugin/releases)); replace `v0.3.0` below with the one you want.

**Claude Code**: add `#<tag>` to the marketplace.

```
/plugin marketplace add avdev4j/generator-jhipster-plugin#v0.3.0
/plugin install jhipster@jhipster-plugins
```

**The installer through npx**: add `#<tag>` to the repository.

```bash
npx github:avdev4j/generator-jhipster-plugin#v0.3.0 --agent cursor --hooks
```

**From a clone**: check out the tag, then run the installer or point the agent at the folder.

```bash
git clone --branch v0.3.0 https://github.com/avdev4j/generator-jhipster-plugin
node generator-jhipster-plugin/scripts/install.mjs --agent codex --hooks
```

For another agent's plugin command, check its documentation for a way to name a branch or tag; if it has none, install with the installer from a tag as above.

To move to a newer release, run the same commands with the new tag. Read the release notes first: they list what changed in the skills and hooks.

## Installer

From a clone:

```bash
git clone https://github.com/avdev4j/generator-jhipster-plugin
node generator-jhipster-plugin/scripts/install.mjs --agent <agent> [--global] [--hooks]
```

Or without cloning:

```bash
npx github:avdev4j/generator-jhipster-plugin --agent <agent> [--global] [--hooks]
```

| Option | Effect |
| :- | :- |
| `--agent <names>` | One or more of `agents` (default), `claude`, `codex`, `copilot`, `cursor`, `opencode`, `windsurf`, `antigravity`, `kiro`, comma-separated, or `all`. `--list` prints each agent's folders. With `--uninstall`, omitting `--agent` removes every agent's installed artifacts. |
| `--global` | Install for your user account instead of the current project. |
| `--project <dir>` | The project to install into (default: the current folder). |
| `--hooks` | Also install the hooks, for `codex` and `cursor`. Existing hooks in the file are kept. The file must be strict JSON (no comments or trailing commas); otherwise nothing is installed. |
| `--uninstall` | Remove the skills and hooks this installer added, and its helper copy once no remaining installation references it. Nothing else is touched: a hooks file that holds none of these hooks is not rewritten. A hooks file that is not strict JSON is skipped with a warning, and its hooks must be removed by hand; the helper copy is then kept for them. |
| `--dry-run` | Print what would change. |

What it does:

1. Copies the helper to `~/.jhipster-agent-plugin` (`--home` or `JHIPSTER_AGENT_HOME` to change it), so skills and hooks keep working when the clone or the npx cache is gone.
2. Copies each skill as `jhipster-<name>` (`jhipster-setup`, `jhipster-new-app`, `jhipster-jdl`, `jhipster-entities`, `jhipster-deploy`, `jhipster-upgrade`) into the agent's skills folder, with the helper's absolute path written in. A folder of the same name that it did not create is left alone.
3. With `--hooks`, merges the hooks into `.codex/hooks.json` or `.cursor/hooks.json` (or the user-level file with `--global`).

Skill folders per agent (project, then `--global`):

| Agent | Project | User |
| :- | :- | :- |
| `agents`, `codex`, `windsurf` | `.agents/skills` | `~/.agents/skills` |
| `antigravity` | `.agents/skills` | `~/.gemini/config/skills` |
| `claude` | `.claude/skills` | `~/.claude/skills` |
| `copilot` | `.github/skills` | `~/.copilot/skills` |
| `cursor` | `.cursor/skills` | `~/.cursor/skills` |
| `opencode` | `.opencode/skills` | `~/.config/opencode/skills` |
| `kiro` | `.kiro/skills` | `~/.kiro/skills` |

Commit the project folders if your team should share the skills; the helper path inside them points to your own home, so each teammate runs the installer once with `--global`, or the project install, on their machine.

To update, run the installer again: it replaces what it installed.
