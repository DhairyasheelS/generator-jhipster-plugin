// Applies an entity JDL to an existing project, regenerating only the entities it changes.
//
// `jhipster jdl <file>` regenerates, with --force, every entity in the file. On a full model
// exported with `jhipster export-jdl`, that rewrites the whole application. Instead:
//   1. `jhipster jdl <file> --json-only` updates .jhipster/*.json only;
//   2. entity files whose content did not change are restored byte for byte;
//   3. `jhipster entities <changed...>` regenerates the changed and new entities only.
// With --dry-run, the same runs in a throwaway copy of the project and only the list of
// files that would change is reported. Fields and relationships the JDL removes are listed, and a
// real apply refuses to remove any unless `allowRemovals` is set: a stale JDL file would
// otherwise silently drop what was added to the model since it was written.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { ENTITY_DIR, readYoRc, snapshotEntityFiles } from './project.mjs';
import { runJhipster, tail } from './generator.mjs';
import { declaredEntities, stripAppAndDeployment } from './jdl.mjs';
import { describeDiff, entityDiff, removals } from './model-diff.mjs';

/** Folders never copied to a preview and never hashed: dependencies, VCS and build output. */
export const SKIPPED_DIRS = new Set(['node_modules', '.git', 'target', 'build', '.gradle', '.angular', '.idea', '.vscode']);

/**
 * While an apply runs, the model as it was before is kept in this file in the project. A run that
 * is killed (Ctrl-C, a closed terminal, the agent's timeout) leaves it, and the next apply puts the
 * model back from it before starting.
 */
export const JOURNAL = '.jhipster-agent-restore.json';

function safeEntityName(name) {
  return typeof name === 'string' && name.length > 0 && name !== '.' && name !== '..'
    && !name.includes('/') && !name.includes('\\') && !name.includes('\0');
}

function entityFile(entityDir, name) {
  if (!safeEntityName(name)) throw new Error('invalid entity name in apply journal');
  const file = path.join(entityDir, `${name}.json`);
  const rel = path.relative(entityDir, file);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel) || rel.includes(path.sep)) {
    throw new Error('entity file escapes .jhipster');
  }
  return file;
}

function journalProblem(journal) {
  if (!journal || typeof journal !== 'object' || Array.isArray(journal)) return 'the journal must be a JSON object';
  if (journal.yoRc !== undefined && typeof journal.yoRc !== 'string') return 'yoRc must be a string';
  const { entities } = journal;
  if (!entities || typeof entities !== 'object' || Array.isArray(entities)) return 'entities must be an object';
  for (const [name, text] of Object.entries(entities)) {
    if (!safeEntityName(name)) return 'an entity name is not a safe .jhipster filename';
    if (typeof text !== 'string') return 'an entity entry is not a string';
  }
  return undefined;
}

function invalidJournal(reason) {
  return `Ignoring invalid apply recovery journal ${JOURNAL}: ${reason}. The model was not restored; inspect or remove the journal before applying.`;
}

/** Puts back .yo-rc.json and .jhipster/ from an interrupted apply's journal. Returns a note, or undefined. */
export function recoverInterruptedApply(dir) {
  const file = path.join(dir, JOURNAL);
  if (!fs.existsSync(file)) return undefined;
  let journal;
  try {
    journal = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return invalidJournal(`cannot read JSON (${error.message})`);
  }
  const problem = journalProblem(journal);
  if (problem) return invalidJournal(problem);
  restoreEntityFiles(dir, new Map(Object.entries(journal.entities)));
  if (typeof journal.yoRc === 'string') fs.writeFileSync(path.join(dir, '.yo-rc.json'), journal.yoRc);
  fs.rmSync(file, { force: true });
  return 'A previous apply was interrupted: .jhipster/ and .yo-rc.json were put back as they were before it, then this JDL was applied. Check `git status` for files the interrupted run had already regenerated.';
}

export function applyJdl({ projectDir, generator, content, dryRun = false, allowRemovals = false }) {
  if (!dryRun) {
    const recovered = recoverInterruptedApply(projectDir);
    const result = applyIn(projectDir, { generator, content, allowRemovals, journal: true });
    if (recovered) result.notes.unshift(recovered);
    return result;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jhipster-agent-preview-'));
  try {
    const skippedLinks = copyProject(projectDir, tmp);
    // A preview starts from the model as it was before an interrupted apply, as a real apply would.
    recoverInterruptedApply(tmp);
    const before = hashTree(tmp);
    const result = applyIn(tmp, { generator, content, allowRemovals: true, dryRun: true });
    if (skippedLinks.length) {
      result.notes.push(`Left out of the preview copy: ${skippedLinks.length} symbolic link(s) pointing outside the project (${skippedLinks.slice(0, 5).join(', ')}${skippedLinks.length > 5 ? ', ...' : ''}).`);
    }
    const after = hashTree(tmp);
    result.changes = diffTrees(before, after);
    result.dryRun = true;
    return result;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function applyIn(dir, { generator, content, allowRemovals, dryRun = false, journal = false }) {
  const notes = [];
  const config = readYoRc(dir) ?? {};
  const { jdl, removed } = stripAppAndDeployment(content);
  if (removed.length) {
    notes.push(
      `Ignored the ${[...new Set(removed)].join(' and ')} block(s): this command only changes entities. Application options are changed with \`jhipster --<option>\` or a JDL with an application block run by \`jhipster jdl\`.`,
    );
  }
  const declared = declaredEntities(jdl);
  const before = snapshotEntityFiles(dir);
  const missing = [...before.keys()].filter(n => !declared.includes(n));
  if (missing.length && declared.length) {
    notes.push(
      `Not in this JDL, left as they are: ${missing.join(', ')}. Applying JDL never deletes an entity; to remove one, list its files with \`jh.mjs files <Entity>\` (see the entities skill).`,
    );
  }

  const file = path.join(dir, `.jhipster-agent-${crypto.randomBytes(4).toString('hex')}.jdl`);
  const yoRcFile = path.join(dir, '.yo-rc.json');
  const yoRcBefore = fs.existsSync(yoRcFile) ? fs.readFileSync(yoRcFile, 'utf8') : undefined;
  const restoreAll = () => {
    restoreEntityFiles(dir, before);
    if (yoRcBefore !== undefined) fs.writeFileSync(yoRcFile, yoRcBefore);
  };
  fs.writeFileSync(file, jdl);
  const journalFile = path.join(dir, JOURNAL);
  if (journal) fs.writeFileSync(journalFile, JSON.stringify({ yoRc: yoRcBefore, entities: Object.fromEntries(before) }));
  const runs = [];
  try {
    // Step 1, also for incremental changelogs: write the new model, to see what it changes.
    const jsonRun = runJhipster(generator, ['jdl', path.basename(file), '--json-only', '--force', '--skip-git'], { cwd: dir });
    runs.push(jsonRun);
    if (jsonRun.code !== 0) {
      restoreAll();
      return finish({ ok: false, runs, notes, changedEntities: [], modelChanges: [] });
    }

    const after = snapshotEntityFiles(dir);
    const changedEntities = [...after.keys()].filter(name => !before.has(name) || !sameEntity(before.get(name), after.get(name)));
    const modelChanges = changedEntities.map(name => entityDiff(name, before.get(name), after.get(name)));
    const removed = removals(modelChanges);
    if (removed.length) {
      const why = `This JDL removes ${removed.join(', ')}. If that is not what the user asked for, the JDL is older than the model: run \`jh.mjs export\`, make the change in the exported file and apply that.`;
      if (!allowRemovals) {
        restoreAll();
        notes.push(
          `${why} Nothing was changed. STOP: show the user these removals and their data impact (the columns and their data go from the database), and wait for their explicit yes. Only then apply again with --allow-removals.`,
        );
        return finish({ ok: false, runs, notes, changedEntities: [], modelChanges, removed });
      }
      notes.push(dryRun ? `WARNING: ${why} Applying it needs the user's explicit yes, then --allow-removals.` : why);
    }

    if (!changedEntities.length) {
      restoreAll();
      notes.push('No entity changed: nothing was regenerated.');
      return finish({ ok: true, runs, notes, changedEntities, modelChanges, removed });
    }

    if (config.incrementalChangelog) {
      // Incremental changelogs diff the new model against the entity files on disk, which step 1
      // has overwritten: put them back and apply in one run.
      restoreAll();
      notes.push('incrementalChangelog is on: applied in one `jhipster jdl` run, which regenerates every entity in the JDL.');
      const run = runJhipster(generator, ['jdl', path.basename(file), '--force', '--skip-git', '--skip-install'], { cwd: dir });
      runs.push(run);
      return finish({ ok: run.code === 0, runs, notes, changedEntities: declared, modelChanges, removed, fullRun: true });
    }

    for (const [name, text] of after) {
      const old = before.get(name);
      if (old === undefined) continue;
      // Unchanged entities get their file back byte for byte; changed ones keep their original
      // `applications` value (a JDL without an application block writes "*").
      fs.writeFileSync(path.join(dir, ENTITY_DIR, `${name}.json`), changedEntities.includes(name) ? keepApplications(old, text) : old);
    }
    const entitiesRun = runJhipster(generator, ['entities', ...changedEntities, '--force', '--skip-install'], { cwd: dir });
    runs.push(entitiesRun);
    return finish({ ok: entitiesRun.code === 0, runs, notes, changedEntities, modelChanges, removed });
  } finally {
    fs.rmSync(file, { force: true });
    // Reached when the run ends on its own, failed or not; a killed process leaves the journal.
    if (journal) fs.rmSync(journalFile, { force: true });
  }
}

function finish({ ok, runs, notes, changedEntities, modelChanges = [], removed = [], fullRun = false }) {
  const failed = runs.find(r => r.code !== 0);
  return {
    ok,
    changedEntities,
    modelChanges,
    modelSummary: modelChanges.map(describeDiff),
    removed,
    notes,
    commands: runs.map(r => `jhipster ${r.args.join(' ')}`),
    // The --json-only run rewrites every entity file, and unchanged ones are restored: count the
    // entity files that really changed, plus what the regeneration wrote.
    files: [
      ...(fullRun ? [] : changedEntities.map(n => ({ action: 'force', file: `.jhipster/${n}.json` }))),
      ...runs.filter(r => !r.args.includes('--json-only')).flatMap(r => r.files),
    ].filter((f, i, all) => f.action !== 'identical' && all.findIndex(o => o.file === f.file) === i),
    problems: runs.flatMap(r => r.problems),
    errorOutput: failed ? tail(failed.output) : undefined,
  };
}

function normalize(text) {
  const json = JSON.parse(text);
  delete json.applications;
  return JSON.stringify(json);
}

export function sameEntity(a, b) {
  try {
    return normalize(a) === normalize(b);
  } catch {
    return a === b;
  }
}

const APPLICATIONS = /"applications"\s*:\s*(\[[^\]]*\]|"[^"]*")/;
export function keepApplications(oldText, newText) {
  const old = APPLICATIONS.exec(oldText);
  if (!old || !APPLICATIONS.test(newText)) return newText;
  return newText.replace(APPLICATIONS, old[0]);
}

function restoreEntityFiles(dir, before) {
  const entityDir = path.join(dir, ENTITY_DIR);
  if (fs.existsSync(entityDir)) {
    for (const f of fs.readdirSync(entityDir)) {
      if (f.endsWith('.json') && !before.has(f.slice(0, -5))) fs.rmSync(path.join(entityDir, f));
    }
  }
  if (before.size) fs.mkdirSync(entityDir, { recursive: true });
  for (const [name, text] of before) fs.writeFileSync(entityFile(entityDir, name), text);
}

/**
 * Copies a project for a preview: no dependencies or build output, and symlinks resolved so writes
 * can't escape. A link that points outside the project (a shared .env, a secrets folder) is left
 * out: the preview has no use for it and it should not be copied to a temp folder. Returns the
 * links left out, relative to the project.
 */
export function copyProject(from, to) {
  const root = fs.realpathSync(from);
  const skipped = [];
  fs.cpSync(from, to, {
    recursive: true,
    dereference: true,
    filter: src => {
      if (SKIPPED_DIRS.has(path.basename(src))) return false;
      let stat;
      try {
        stat = fs.lstatSync(src);
      } catch {
        return false;
      }
      if (!stat.isSymbolicLink()) return true;
      let target;
      try {
        target = fs.realpathSync(src);
      } catch {
        skipped.push(path.relative(from, src));
        return false; // a broken link
      }
      const rel = path.relative(root, target);
      if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
        skipped.push(path.relative(from, src).split(path.sep).join('/'));
        return false;
      }
      return true;
    },
  });
  return skipped;
}

export function hashTree(root) {
  const out = new Map();
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIPPED_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const rel = path.relative(root, full).split(path.sep).join('/');
        if (rel.startsWith('.jhipster-agent-')) continue;
        out.set(rel, crypto.createHash('sha1').update(fs.readFileSync(full)).digest('hex'));
      }
    }
  };
  walk(root);
  return out;
}

export function diffTrees(before, after) {
  const created = [];
  const modified = [];
  const deleted = [];
  for (const [file, hash] of after) {
    if (!before.has(file)) created.push(file);
    else if (before.get(file) !== hash) modified.push(file);
  }
  for (const file of before.keys()) if (!after.has(file)) deleted.push(file);
  return { created: created.sort(), modified: modified.sort(), deleted: deleted.sort() };
}
