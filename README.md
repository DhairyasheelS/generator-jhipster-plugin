# JHipster plugin for coding agents

Skills and hooks that teach a coding agent to drive the [JHipster](https://www.jhipster.tech) generator: create an application from JDL, change entities without regenerating the rest of the app, upgrade JHipster, and keep generator-owned files safe.

The plugin uses your own `jhipster` CLI from the agent's shell. It adds no server and no dependency.

> Status: early (0.3.0). Tested with generator-jhipster 9.5.0 on Node 22 and 24 (Linux and Windows), and with 10.0.0-beta.0 on Node 24.

## What it does

| | |
| :- | :- |
| `/jhipster:setup` | Checks Node and generator-jhipster, and summarises the project in the current folder. |
| `/jhipster:new-app` | Writes an `app.jdl` with you, checks it, and generates the application. |
| `/jhipster:jdl` | Writes and fixes JDL, with a reference of fields, validations, relationships and options. |
| `/jhipster:entities` | Changes the model of an existing app: export, edit, preview, then regenerate only the entities that changed. |
| `/jhipster:deploy` | Generates Docker Compose, Kubernetes or CI/CD pipeline files, with the answers given up front instead of prompts. |
| `/jhipster:blueprints` | Creates an app with a blueprint, adds one to an existing app, and works with the files a blueprint changes. |
| `/jhipster:options` | Adds a language, or changes an application option on an existing app, with a review of what the regeneration overwrote. |
| `/jhipster:upgrade` | Upgrades to a newer JHipster with `jhipster upgrade` and git, and resolves conflicts with you. |

The agent picks these skills on its own from your request; the slash commands are there when you want one explicitly.

Hooks, active in every session:

- **Session start**: in a JHipster project, tells the agent the app's stack, version and entities, and which skill to use. Silent elsewhere.
- **Protected files**: hand edits of `.jhipster/*.json` and an existing application `.yo-rc.json` are refused, with the JDL route to take instead. Creating a new `.yo-rc.json`, or editing the one of a Docker Compose or Kubernetes deployment folder, is allowed: that is how the generator runs without prompts. Set `JHIPSTER_AGENT_ALLOW_CONFIG_EDITS=1` to allow them. Shell commands are covered twice: known write commands are refused up front, and any other command that changes these files without running the generator (a script, `dd`, `git apply`...) has them put back right after it runs.
- **No accidental full regeneration**: `jhipster jdl` on a project that has entities is refused, because it would overwrite every entity in the file; the agent is pointed to the selective apply. Prefix a command with `JHIPSTER_AGENT_FULL=1` to run it anyway. If a run the guard did not recognize still regenerates several existing entities, the agent is told right after it, and asked to check `git diff` with you before going on.
- **You approve deletions**: removing an entity (`remove <Entity> --yes`) or applying a JDL that drops fields (`apply --allow-removals`) asks for your approval first. While the hooks run, the helper refuses these commands unless the hook saw them and asked you, so a command written in an unusual way fails instead of skipping the question.
- **JDL check on write**: every `.jdl` file the agent writes is checked with the generator's own parser, and errors go straight back to the agent. The hook only uses a generator installed outside the project (a global `generator-jhipster`), never code from the project's `node_modules`; with a project-local generator only, it asks the agent to run the check as a command instead.

The hooks catch an agent's mistakes; they are not a sandbox against an agent or a repository that sets out to get around them. See the [threat model](docs/DESIGN.md#threat-model).

## Install

Requirements: Node 22 or later, and generator-jhipster (`npm install -g generator-jhipster`) or a JHipster project with its own `node_modules`.

In Claude Code:

```
/plugin marketplace add avdev4j/generator-jhipster-plugin
/plugin install jhipster@jhipster-plugins
```

These commands follow `main`. To install a released version only, add the tag: `/plugin marketplace add avdev4j/generator-jhipster-plugin#v0.3.0` (other agents: [Pin a release](docs/INSTALL.md#pin-a-release)).

To try a local checkout: `claude --plugin-dir /path/to/generator-jhipster-plugin`.

### Other coding agents

The skills follow the open `SKILL.md` format, so the same skills and helper work in other agents:

| Agent | Install |
| :- | :- |
| Codex | `codex plugin marketplace add avdev4j/generator-jhipster-plugin`, or `npx github:avdev4j/generator-jhipster-plugin --agent codex --hooks` |
| GitHub Copilot CLI | `copilot plugin install avdev4j/generator-jhipster-plugin` |
| GitHub Copilot (cloud agent, VS Code) | `npx github:avdev4j/generator-jhipster-plugin --agent copilot` |
| Cursor | `npx github:avdev4j/generator-jhipster-plugin --agent cursor --hooks` |
| Antigravity (formerly Gemini CLI) | `agy plugin install https://github.com/avdev4j/generator-jhipster-plugin` |
| OpenCode, Windsurf, Kiro | `npx github:avdev4j/generator-jhipster-plugin --agent opencode` (or `windsurf`, `kiro`) |
| Any agent reading `.agents/skills` | `npx github:avdev4j/generator-jhipster-plugin` |

Add `--global` to install for your user instead of the current project, and `--uninstall` to remove it. Hooks are available for Claude Code, Codex and Cursor; elsewhere the skills carry the same rules. Details per agent: [docs/INSTALL.md](docs/INSTALL.md).

## The helper CLI

Skills and hooks call `scripts/jh.mjs`. You can run it too:

```bash
node scripts/jh.mjs context                       # environment and project summary
node scripts/jh.mjs validate model.jdl            # check JDL in under a second
node scripts/jh.mjs apply model.jdl --dry-run     # list the model changes and the files they touch
node scripts/jh.mjs apply model.jdl               # apply it, regenerating only changed entities;
                                                  # stops before removing fields (--allow-removals)
node scripts/jh.mjs export model.jdl              # export the model to JDL, without secrets
node scripts/jh.mjs files Product                 # list the files generated for an entity
node scripts/jh.mjs remove Tag                    # preview removing an entity; --yes once agreed
```

Add `--json` for machine-readable output.

## How it works

See [docs/DESIGN.md](docs/DESIGN.md) for the choices behind the plugin and the generator changes that would let it drop its workarounds. Contributors and coding agents: see [AGENTS.md](AGENTS.md). To report a vulnerability, see [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE)
