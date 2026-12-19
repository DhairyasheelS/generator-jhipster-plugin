---
name: options
description: Add a language or change an application option (cache, search engine, authentication, build tool...) in an existing JHipster app, without prompts. Use when the user wants to add a language or translations, or change a setting that was chosen when the app was created.
argument-hint: "[language code | option name]"
---

# Languages and application options

Options live in `.yo-rc.json`, which the generator writes: never edit it by hand (the plugin refuses). Change them through the generator, as below. Find an option's name, flag and allowed values first, never guess them:

```bash
jhipster describe --config <name>      # e.g. cacheProvider, searchEngine, languages
```

Start with `git status --short`. Both changes below write many files; a clean tree is what lets the user review them and get back what was overwritten.

## Add a language

Works when the app already has translations on (`enableTranslation` is not `false` in the summary from `jh.mjs context`). Run in the app folder:

```bash
jhipster languages fr de --regenerate-languages --force --skip-install
```

- List language codes after `languages`; existing languages stay. `jhipster describe languages` shows the command, and an unsupported code fails with the list of supported ones.
- Keep `--regenerate-languages`: without it, `jhipster languages` always asks which languages to install, and the prompt fails at once in an agent's shell.
- It adds the language to `.yo-rc.json`, writes `src/main/webapp/i18n/<code>/` (with the entities' translations), `src/main/resources/i18n/messages_<code>.properties`, and registers the language in the client's language files.
- Then check those registrations: with generator-jhipster 9.5.0 (Angular), the run also repeats the native language's entry in `src/main/webapp/i18n/index.ts` and `src/main/webapp/app/shared/language/find-language-from-key.pipe.ts`. A repeated key in an object literal is an error for TypeScript. Look at `git diff` for those files and delete the second, identical line, with your file edit tool.
- To change the native language instead, ask the user first: it is an option change (`--native-language`, below) and rewrites the client.

The new files translate JHipster's own screens and labels; entity and field names stay as they are written in the model ("Créer un nouveau Product"). Tell the user that text they added in the native language's files is not translated.

If `enableTranslation` is `false`, adding a language means turning translations on, which rewrites every client file: treat it as an option change below (`--enable-translation --native-language <code>`; check them with `jhipster describe --config enableTranslation`), then add languages as above.

## Change an application option

There is no command that changes one option in place. Running the application generator with the new value regenerates the app with `--force`: every generated file is written again, entities included, and custom code in them is overwritten (with 9.5.0, changing `--cache-provider` rewrote `Product.java` and dropped a line added by hand). So:

1. Tell the user that, and what the option changes (for example, a new search engine adds services, configuration and dependencies). Get their yes.
2. Check that `git status --short` is clean; if not, ask the user to commit or stash first.
3. Run, in the app folder, with the flag from `jhipster describe --config <name>`:

   ```bash
   jhipster --<option> <value> --force --skip-install --skip-git
   ```

   Several options can go in one run. A JDL `application` block run with `jhipster jdl` uses the config names `describe` shows (`config { cacheProvider caffeine }`) and regenerates the same way.
4. Show the user `git status --short` and `git diff --stat`. For each file with custom code, bring it back with `git checkout -p -- <file>` or by hand, then show the result.
5. Report the next steps from the output (install dependencies, a database migration for the new option) and run them only if the user asks.

Some options change what the app is, not only what it uses: `applicationType`, `databaseType`, `authenticationType`, `buildTool`, `clientFramework`, `packageName`, `baseName`. Changing one of these on an app with custom code is close to generating a new app and porting the code. Say so before anything, and suggest generating a new app beside it instead (see the new-app skill).
