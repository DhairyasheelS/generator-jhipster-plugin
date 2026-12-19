---
name: blueprints
description: Use a JHipster blueprint, which replaces parts of the generator (another backend language, a native build, a different client). Use when the user wants to create an app with a blueprint, add one to an existing app, or work in an app whose .yo-rc.json lists blueprints.
argument-hint: "[blueprint name]"
---

# JHipster blueprints

A blueprint is an npm package, named `generator-jhipster-<name>`, that overrides some of the generator's sub-generators. It changes the generated code and can add commands and options. Once an application uses one, every `jhipster` command run in it goes through the blueprint.

Never pick a blueprint for the user, and never guess its options: ask which one they want, read its README, and check what it adds with `jhipster --help` and `jhipster <command> --help` once it is installed.

## Names and versions

- `--blueprints <names>` takes a comma-separated list. A short name gets the prefix: `--blueprints kotlin` means `generator-jhipster-kotlin`. Scoped packages keep their name (`@acme/generator-jhipster-x`).
- A version can follow the name: `--blueprints kotlin@2.1.0`. Ask the user which version; a blueprint is built for a range of JHipster versions, so it must match the installed generator (check its README or `peerDependencies`).
- The generator records each blueprint, with its version, in `.yo-rc.json` (`blueprints`), and in the app's `package.json` devDependencies.

## New application

1. Install the blueprint where the generator can find it, before generating. In the new, empty app folder:

   ```bash
   npm install -g generator-jhipster-<name>@<version>
   ```

   A global install matches a global `jhipster`. If the blueprint is missing, the generator tries to install it by itself: install it first, so the user sees what is installed and which version.

2. Name it in the JDL `application` block, so it is part of the model (see the new-app skill):

   ```
   application {
     config { baseName shop, blueprints [<name>] }
   }
   ```

   or on the command line: `jhipster jdl app.jdl --blueprints <name> --skip-install`.

3. After generation, the app's `package.json` lists the blueprint; `npm install` in the app installs it locally, and from then on the global `jhipster` uses the local generator and blueprint.

## Existing application

Adding a blueprint to an existing app regenerates it: every file the blueprint overrides is written again with `--force`, custom code included. Before anything:

1. Tell the user what will be regenerated, and that a blueprint can replace whole layers (a Kotlin blueprint rewrites the Java server). Get their yes.
2. Make sure `git status --short` is clean, so the change can be reviewed and undone.
3. Install the blueprint locally, as a devDependency of the app:

   ```bash
   npm install --save-dev generator-jhipster-<name>@<version>
   ```

4. Regenerate with the blueprint, skipping the dependency install so you can review first:

   ```bash
   jhipster --blueprints <name> --force --skip-install
   ```

   This is a full regeneration on purpose: if the plugin's shell guard objects, explain the reason to the user and prefix `JHIPSTER_AGENT_FULL=1` only with their yes.

5. Show the user `git status` and `git diff --stat`, and help them bring back custom code with `git checkout -p -- <file>` or by hand.

## Working in an app that has blueprints

The session summary lists them. Everything else in these skills applies, with three differences:

- `jh.mjs files <Entity>` and `remove` know the files plain JHipster generates. A blueprint can name or place them differently: check the list against `git ls-files` before removing anything.
- Options and defaults can differ: check `jhipster describe --config <name>` and `jhipster --help` in the app.
- Before `jhipster upgrade`, check that the blueprint has a release for the target JHipster version (the upgrade skill).

To run one command without the blueprints, the generator has `--disable-blueprints`; use it only when the user asks, since the result no longer matches the app.

## Removing a blueprint

The generator has no command to remove a blueprint. Removing one means editing `.yo-rc.json` and regenerating, which the plugin protects: tell the user the steps (remove it from `blueprints` in `.yo-rc.json` and from `package.json`, then regenerate with `--force` on a clean git tree) and let them make the `.yo-rc.json` edit, or set `JHIPSTER_AGENT_ALLOW_CONFIG_EDITS=1` themselves.
