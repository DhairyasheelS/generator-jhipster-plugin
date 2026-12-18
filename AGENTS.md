# Working on this repository

Instructions for coding agents and contributors. Everything in this repository is written in English.

## What this is

An agent plugin for [JHipster](https://www.jhipster.tech). It does not wrap the generator in a server: it teaches an agent that already has a shell to use the `jhipster` CLI well, and guards the few places where a wrong command costs a lot.

- `skills/<name>/SKILL.md`: what the agent loads on demand. Keep each under 6 KB and its `description` under 300 characters; move detail to `skills/<name>/references/`.
- `hooks/hooks.json`: SessionStart context, guards on generator-owned files and full regenerations, JDL checks after writes.
- `scripts/jh.mjs`: the helper CLI the skills and hooks call. No dependencies, Node 22+.
- `scripts/lib/*.mjs`: its modules. `generator.mjs` finds and runs generator-jhipster, `jdl.mjs` reads and validates JDL, `apply.mjs` does the selective apply, `hooks.mjs` the hook handlers.
- `scripts/install.mjs`: installs the skills (and hooks for Codex and Cursor) for agents other than Claude Code; `docs/INSTALL.md` documents it.
- `.codex-plugin/`, `.cursor-plugin/`, `.antigravity-plugin/`: the same plugin for other agents' plugin systems; `hooks/cursor-hooks.json` is Cursor's hook schema.
- `docs/DESIGN.md`: why it is built this way. Update it when a decision changes.

## Rules

- Skills never invent JHipster options. They point to `jhipster describe` and `--help`, which are the source of truth.
- Hooks must never throw or block on their own failure: an error is written to stderr and the hook prints nothing.
- Every workaround in `scripts/` for something the generator does not do yet is listed in `docs/DESIGN.md` under "Upstream", with the generator change that would remove it.
- Name other coding agents only where needed to install or support them (`docs/INSTALL.md`, `scripts/install.mjs`).

## Commands

```bash
npm install        # dev tools only (ESLint); the plugin itself has no dependencies
npm run check      # manifests, skill frontmatter and size, relative links, hook paths
npm run lint       # ESLint on every .mjs file
npm run test:unit  # fast, no generator needed
npm test           # also runs the integration tests against the generator-jhipster on PATH
claude plugin validate .
claude --plugin-dir .   # try the plugin locally
```

Run `npm run check`, `npm run lint` and `npm test` before considering a change done. CI runs them on Node 22 and 24 with JHipster 9.5.0, on Windows, and against the next JHipster major; see [docs/CI.md](docs/CI.md).

When changing a skill, try it in a real session on a generated app (the script is in [docs/TESTING.md](docs/TESTING.md)), and keep the version in `package.json` and every `*-plugin/plugin.json` in step (`npm run check` enforces it). Releases are tags; see [docs/RELEASING.md](docs/RELEASING.md).
