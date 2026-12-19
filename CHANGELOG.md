# Changelog

Notable changes to this plugin. Releases are tagged as described in [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- `scripts/install.mjs --uninstall` without `--agent` now removes hooks and skills for every agent (previously only the shared `agents` folder). Pass `--agent` to limit the removal. The shared helper is kept while any installed skill or hook still references it, and when the installation registry is missing.
- Shell and file-write guards cover additional command forms, PowerShell aliases and `[IO.File]` write methods.
- Entity removal recognises additional generated files and the `entitySuffix` / `dtoSuffix` application options.
