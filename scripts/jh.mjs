#!/usr/bin/env node
// Helper CLI of the JHipster agent plugin. Skills call it for what the jhipster CLI does not do
// yet; every subcommand is a stop-gap meant to move upstream into generator-jhipster.
//
//   jh.mjs context [dir] [--json]            project + generator summary (no generator run)
//   jh.mjs validate <file.jdl> [--json]      check JDL with the generator's own parser, in-process
//   jh.mjs apply <file.jdl> [--dry-run] [--allow-removals] [--json]
//                                            apply entity JDL, regenerating only changed entities
//   jh.mjs export [file.jdl] [--keep-secrets] export the model to JDL (default model.jdl), no secrets
//   jh.mjs files <Entity> [--json]           list the files generated for an entity
//   jh.mjs remove <Entity> [--yes] [--json]  preview removing an entity; --yes (after the user
//                                            agreed) deletes its files and shared references
//   jh.mjs hook <session-start|guard-edit|guard-bash|check-bash|validate-jdl> [--format claude|cursor]
//                                            hook entry point (reads the hook input on stdin)
import fs from 'node:fs';
import path from 'node:path';
import { ENTITY_NAME, describeProject, findProjectDir, oneLine } from './lib/project.mjs';
import { findGenerator } from './lib/generator.mjs';
import { validateJdl } from './lib/jdl.mjs';
import { applyJdl } from './lib/apply.mjs';
import { exportJdl } from './lib/secrets.mjs';
import { entityFiles } from './lib/entity-files.mjs';
import { removeEntity } from './lib/remove.mjs';
import { HOOKS, formatOutput, unexpectedValues } from './lib/hooks.mjs';
import { hooksActive, takeTicket } from './lib/state.mjs';

const MIN_NODE = 22;

async function main(argv) {
  const [cmd, ...rest] = argv;
  const flags = new Set(rest.filter(a => a.startsWith('--')));
  const args = rest.filter((a, i) => !a.startsWith('--') && rest[i - 1] !== '--format');
  const json = flags.has('--json');

  switch (cmd) {
    case 'context':
      return context(args[0], json);
    case 'validate':
      return validate(args[0], json);
    case 'apply':
      return apply(args[0], { dryRun: flags.has('--dry-run'), allowRemovals: flags.has('--allow-removals'), json });
    case 'export':
      return exportModel(args[0] ?? 'model.jdl', { keepSecrets: flags.has('--keep-secrets'), json });
    case 'files':
      return files(args[0], json);
    case 'remove':
      return remove(args[0], { dryRun: flags.has('--dry-run') || !flags.has('--yes'), json });
    case 'hook':
      return hook(args[0], rest.find(a => a.startsWith('--format='))?.slice(9) ?? (rest.includes('--format') ? rest[rest.indexOf('--format') + 1] : 'claude'));
    default:
      process.stdout.write(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 14).map(l => l.replace(/^\/\/ ?/, '')).join('\n') + '\n');
      return cmd ? 2 : 0;
  }
}

function context(dirArg, json) {
  const start = path.resolve(dirArg ?? process.cwd());
  const projectDir = findProjectDir(start);
  const generator = findGenerator(projectDir ?? start);
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const project = projectDir ? describeProject(projectDir) : undefined;
  const out = {
    node: process.versions.node,
    nodeOk: nodeMajor >= MIN_NODE,
    generator: generator ? { version: generator.version, source: generator.source, root: generator.root } : null,
    project: project ?? null,
  };
  if (json) {
    print(out);
  } else {
    const lines = [`Node ${out.node}${out.nodeOk ? '' : ` (JHipster needs Node ${MIN_NODE} or later)`}`];
    lines.push(generator ? `generator-jhipster ${generator.version} (${generator.source}: ${generator.root})` : 'generator-jhipster: NOT FOUND. Install it with `npm install -g generator-jhipster`.');
    if (project) {
      lines.push(`Project ${project.baseName ?? '?'} at ${project.projectDir}, generated with JHipster ${project.jhipsterVersion ?? '?'}`);
      if (generator && project.jhipsterVersion && generator.version !== project.jhipsterVersion) {
        lines.push(`Note: the project was generated with ${project.jhipsterVersion}, the generator found is ${generator.version}. Use the upgrade skill to move versions on purpose.`);
      }
      lines.push(`Config: ${Object.entries(project.config).map(([k, v]) => `${k}=${Array.isArray(v) ? `[${v.join(',')}]` : v}`).join(', ')}`);
      lines.push(`Entities (${project.entities.length}): ${project.entities.join(', ') || 'none'}`);
      lines.push(...unexpectedValues(project));
    } else {
      lines.push(`No .yo-rc.json in ${start} or above: not inside a JHipster project.`);
    }
    process.stdout.write(lines.join('\n') + '\n');
  }
  return generator && out.nodeOk ? 0 : 1;
}

async function validate(file, json) {
  if (!file) return usage('validate <file.jdl>');
  const full = path.resolve(file);
  const projectDir = findProjectDir(path.dirname(full));
  const generator = findGenerator(projectDir ?? path.dirname(full));
  const result = await validateJdl(fs.readFileSync(full, 'utf8'), { projectDir, generator });
  if (json) {
    print({ file: full, generator: generator?.version ?? null, ...result });
  } else {
    const head = result.ok ? `OK: ${file} is valid JDL (generator-jhipster ${generator.version}).` : `INVALID: ${file}`;
    const lines = [head, ...result.errors.map(e => `error: ${e}`), ...result.warnings.map(w => `warning: ${w}`)];
    if (result.ok) {
      lines.push(`Entities: ${result.entities.join(', ') || 'none'}`);
      for (const a of result.applications ?? []) lines.push(`Application ${a.baseName} (${a.applicationType}): ${a.entities.join(', ') || 'no entities'}`);
    }
    process.stdout.write(lines.join('\n') + '\n');
  }
  return result.ok ? 0 : 1;
}

function apply(file, { dryRun, allowRemovals, json }) {
  if (!file) return usage('apply <file.jdl> [--dry-run] [--allow-removals]');
  const full = path.resolve(file);
  const projectDir = findProjectDir(path.dirname(full));
  if (!projectDir) {
    process.stderr.write(`No .yo-rc.json above ${full}. To create an application, run \`jhipster jdl <file>\` in an empty folder (see the jhipster:new-app skill).\n`);
    return 1;
  }
  if (allowRemovals && !dryRun && !approved(projectDir, { action: 'allow-removals', target: '*' })) {
    process.stderr.write(unapproved(`apply ${file} --allow-removals`, 'Without removals to make, run it without --allow-removals.'));
    return 1;
  }
  const generator = findGenerator(projectDir);
  if (!generator) {
    process.stderr.write('generator-jhipster was not found. Run the jhipster:setup skill.\n');
    return 1;
  }
  const result = applyJdl({ projectDir, generator, content: fs.readFileSync(full, 'utf8'), dryRun, allowRemovals });
  if (json) {
    print({ projectDir, generator: generator.version, ...result });
    return result.ok ? 0 : 1;
  }
  const lines = [];
  lines.push(
    result.ok
      ? `${dryRun ? 'Preview (nothing was written)' : 'Applied'}: ${result.changedEntities.length ? `entities ${result.changedEntities.join(', ')}` : 'no entity changed'}.`
      : result.removed.length && !result.errorOutput
        ? 'STOPPED before removing fields or relationships. Nothing was written.'
        : `FAILED${dryRun ? ' (preview, nothing was written)' : ''}.`,
  );
  if (result.modelSummary.length) lines.push('model changes:', ...result.modelSummary.map(l => `  ${l}`));
  for (const n of result.notes) lines.push(`note: ${n}`);
  lines.push(`ran: ${result.commands.join(' && ')}`);
  if (result.changes) {
    const { created, modified, deleted } = result.changes;
    lines.push(`would create ${created.length}, modify ${modified.length}, delete ${deleted.length} file(s):`);
    const all = [...created.map(f => `  + ${f}`), ...modified.map(f => `  ~ ${f}`), ...deleted.map(f => `  - ${f}`)];
    const LIMIT = 60;
    lines.push(...all.slice(0, LIMIT));
    if (all.length > LIMIT) lines.push(`  ... ${all.length - LIMIT} more (use --json for the full list)`);
  } else if (result.ok) {
    lines.push(`${result.files.length} file(s) written. Review them with \`git status\` and \`git diff\`.`);
  }
  for (const p of result.problems) lines.push(p);
  if (result.errorOutput) lines.push('--- generator output (last lines) ---', result.errorOutput);
  process.stdout.write(lines.join('\n') + '\n');
  return result.ok ? 0 : 1;
}

function exportModel(file, { keepSecrets, json }) {
  const target = path.resolve(file);
  const projectDir = findProjectDir(path.dirname(target));
  if (!projectDir) {
    process.stderr.write(`No .yo-rc.json above ${target}: not inside a JHipster project.\n`);
    return 1;
  }
  const generator = findGenerator(projectDir);
  if (!generator) {
    process.stderr.write('generator-jhipster was not found. Run the setup skill.\n');
    return 1;
  }
  const result = exportJdl({ projectDir, generator, target, keepSecrets });
  if (json) print(result);
  else if (!result.ok) process.stdout.write(`FAILED: jhipster export-jdl\n${result.errorOutput}\n`);
  else {
    const lines = [`Exported the model to ${path.relative(process.cwd(), target) || target}.`];
    if (result.removed.length) lines.push(`Removed secrets: ${result.removed.join(', ')}. The file is safe to share and commit.`);
    if (result.kept.length) lines.push(`WARNING: the file contains secrets (${result.kept.join(', ')}). Do not commit or share it.`);
    process.stdout.write(lines.join('\n') + '\n');
  }
  return result.ok ? 0 : 1;
}

function files(entity, json) {
  if (!entity) return usage('files <Entity>');
  const projectDir = findProjectDir(process.cwd());
  if (!projectDir) {
    process.stderr.write('Not inside a JHipster project.\n');
    return 1;
  }
  if (!ENTITY_NAME.test(entity)) {
    process.stderr.write(
      `Invalid entity name ${JSON.stringify(oneLine(entity).slice(0, 80))}. Entity names start with a letter and contain only letters and digits.\n`,
    );
    return 1;
  }
  const list = entityFiles(projectDir, entity);
  if (json) print({ projectDir, entity, files: list });
  else process.stdout.write(list.length ? `${list.join('\n')}\n` : `No generated files found for ${entity}.\n`);
  return list.length ? 0 : 1;
}

const CONFIRM_REMOVE = entity =>
  `Nothing was changed. STOP: show the user this list and the data impact (the ${entity} table and its data stay in existing databases), and wait for their explicit yes. Only then run \`jh.mjs remove ${entity} --yes\`.`;

function remove(entity, { dryRun, json }) {
  if (!entity) return usage('remove <Entity> [--yes]');
  const projectDir = findProjectDir(process.cwd());
  if (!projectDir) {
    process.stderr.write('Not inside a JHipster project.\n');
    return 1;
  }
  if (!dryRun && !approved(projectDir, { action: 'remove', target: entity })) {
    process.stderr.write(unapproved(`remove ${entity} --yes`));
    return 1;
  }
  const result = removeEntity(projectDir, entity, { dryRun });
  if (result.ok && dryRun) result.needsConfirmation = CONFIRM_REMOVE(entity);
  if (json) {
    print({ projectDir, ...result });
    return result.ok ? 0 : 1;
  }
  if (!result.ok) {
    process.stdout.write(`NOT REMOVED: ${result.error}\n`);
    return 1;
  }
  const verb = dryRun ? 'Would delete' : 'Deleted';
  const lines = [`${verb} ${result.deleted.length} file(s) of ${entity}${dryRun ? ' (preview, nothing was changed)' : ''}:`, ...result.deleted.map(f => `  - ${f}`)];
  if (result.edited.length) lines.push(`${dryRun ? 'Would edit' : 'Edited'}:`, ...result.edited.map(e => `  ~ ${e.file} (${e.removedLines} line(s) removed)`));
  if (result.remaining.length) {
    lines.push(`Still mentioning ${entity}${dryRun ? ' (after the changes above)' : ''}: edit these by hand, removing the whole route, menu entry or translation they belong to:`);
    lines.push(...result.remaining.map(l => `  ${l.file}:${l.line}: ${l.text}`));
  }
  if (dryRun) lines.push(CONFIRM_REMOVE(entity));
  else lines.push('A database that already has the table keeps it and its data. Tell the user; write a changeset that drops it only if they ask.');
  process.stdout.write(lines.join('\n') + '\n');
  return 0;
}

/**
 * Whether a destructive run may go ahead. Where the plugin's hooks run, the shell guard asks the
 * user to approve these commands and leaves a one-time ticket: no ticket means the guard did not
 * recognize the command, so the user was never asked. Where no hooks run, the flags and the
 * skills' stops are the safeguard, as before.
 */
function approved(projectDir, ticket) {
  return !hooksActive(projectDir) || takeTicket(projectDir, ticket);
}

const unapproved = (command, extra = '') =>
  `REFUSED, nothing was changed: the user did not approve this run. The plugin's hooks are active in this project and ask the user before \`${command}\`, but they did not see this command. Run it as a plain command, \`node "${path.resolve(process.argv[1])}" ${command}\`, not through a variable, an alias, eval or a script, so the user is asked.${extra ? ` ${extra}` : ''}\n`;

async function hook(name, format) {
  const spec = HOOKS[name];
  if (!spec) return usage('hook <session-start|guard-edit|guard-bash|check-bash|validate-jdl> [--format claude|cursor]');
  let input = {};
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    // No or bad input: act on the current directory.
  }
  try {
    const out = formatOutput(await spec.handler(input), { event: spec.event, format });
    if (out) print(out);
  } catch (error) {
    // A hook must never break the session; report on stderr, which only shows in debug mode.
    process.stderr.write(`jhipster plugin hook ${name}: ${error?.message ?? error}\n`);
  }
  return 0;
}

function usage(text) {
  process.stderr.write(`usage: jh.mjs ${text}\n`);
  return 2;
}

function print(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

main(process.argv.slice(2)).then(
  code => {
    process.exitCode = code ?? 0;
  },
  error => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exitCode = 1;
  },
);
