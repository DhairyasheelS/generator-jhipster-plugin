// Light JDL helpers: find top-level blocks, and validate JDL with the generator's own importer.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { entityNames, readYoRc } from './project.mjs';
import { stripAnsi } from './generator.mjs';

/**
 * Lists the top-level statements that open a `{ }` block, skipping comments and strings.
 * Each item is { keyword, name, start, end } where `end` is the index after the closing brace.
 */
export function topLevelBlocks(jdl) {
  const blocks = [];
  let depth = 0;
  let stmtStart = 0;
  let open;
  for (let i = 0; i < jdl.length; i++) {
    const c = jdl[i];
    if (c === '/' && jdl[i + 1] === '/') {
      const nl = jdl.indexOf('\n', i);
      i = nl === -1 ? jdl.length : nl;
      continue;
    }
    if (c === '/' && jdl[i + 1] === '*') {
      const close = jdl.indexOf('*/', i + 2);
      i = close === -1 ? jdl.length : close + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < jdl.length && jdl[j] !== '"') j += jdl[j] === '\\' ? 2 : 1;
      i = j;
      continue;
    }
    if (c === '{') {
      if (depth === 0) {
        const head = stripComments(jdl.slice(stmtStart, i)).trim();
        // The keyword is the first word after any annotations such as @ChangelogDate("...").
        const words = head.replace(/@\w+(\([^)]*\))?/g, ' ').trim().split(/\s+/);
        open = { keyword: words[0] ?? '', name: words[1], start: stmtStart, headStart: i };
      }
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0 && open) {
        blocks.push({ ...open, end: i + 1 });
        open = undefined;
        stmtStart = i + 1;
      }
      if (depth < 0) depth = 0;
    } else if (depth === 0 && c === '\n') {
      // A statement without braces (e.g. `dto * with mapstruct`) ends at a newline.
      const line = stripComments(jdl.slice(stmtStart, i)).trim();
      if (line && !line.startsWith('@')) stmtStart = i + 1;
    }
  }
  return blocks;
}

function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ');
}

/** Field types JHipster 8 and 9 generate (lib/jhipster/field-types.js in generator-jhipster). */
export const FIELD_TYPES = new Set([
  'String', 'Integer', 'Long', 'BigDecimal', 'Float', 'Double', 'UUID', 'Boolean', 'LocalDate', 'LocalTime',
  'ZonedDateTime', 'Instant', 'Duration', 'Blob', 'AnyBlob', 'ImageBlob', 'TextBlob', 'byte[]', 'ByteBuffer',
]);

/** The generator's reserved-word checks, when this version ships them where we expect. */
async function loadReservedKeywords(generator) {
  try {
    const file = path.join(generator.root, 'dist', 'lib', 'jhipster', 'reserved-keywords.js');
    if (!fs.existsSync(file)) return undefined;
    const mod = await import(pathToFileURL(file).href);
    return typeof mod.isReservedClassName === 'function' ? mod : undefined;
  } catch {
    return undefined;
  }
}

/** Names declared with `entity X` at the top level. */
export function declaredEntities(jdl) {
  const names = [];
  const re = /^[ \t]*(?:@\w+(?:\([^)\n]*\))?\s*)*entity\s+([A-Za-z_]\w*)/gm;
  for (const m of stripComments(jdl).matchAll(re)) names.push(m[1]);
  return [...new Set(names)];
}

/** Removes the `application { }` and `deployment { }` blocks, returning the rest and what was removed. */
export function stripAppAndDeployment(jdl) {
  const removed = [];
  let out = '';
  let last = 0;
  for (const b of topLevelBlocks(jdl)) {
    if (b.keyword === 'application' || b.keyword === 'deployment') {
      out += jdl.slice(last, b.start);
      last = b.end;
      removed.push(b.keyword);
    }
  }
  out += jdl.slice(last);
  return { jdl: out, removed };
}

/**
 * Validates JDL with generator-jhipster's own importer, in-process, in a few hundred milliseconds.
 * - In a project, entities that exist in .jhipster/ but are not declared in the JDL are declared
 *   as empty stubs first, so a partial JDL may refer to them, as it may when applied.
 * - Entities declared but listed by no `application` block are reported: JHipster drops them.
 * Returns { ok, errors, warnings, entities, applications }. `ok` is null when no generator was found.
 */
export async function validateJdl(content, { projectDir, generator } = {}) {
  if (!generator?.jdlEntry) {
    return { ok: null, errors: ['generator-jhipster was not found; run the setup skill.'], warnings: [] };
  }
  const config = projectDir ? readYoRc(projectDir) : undefined;
  const declared = new Set(declaredEntities(content));
  const stubs = projectDir ? entityNames(projectDir).filter(n => !declared.has(n)) : [];
  const hasApplication = topLevelBlocks(content).some(b => b.keyword === 'application');
  const text = stubs.length ? `${content}\n${stubs.map(n => `entity ${n}`).join('\n')}\n` : content;

  const warnings = [];
  const errors = [];
  const restore = captureConsole(msg => warnings.push(msg));
  let state;
  try {
    const mod = await import(pathToFileURL(generator.jdlEntry).href);
    const importer = mod.createImporterFromContent(text, {
      applicationName: config?.baseName ?? (hasApplication ? undefined : 'app'),
      applicationType: config?.applicationType ?? (hasApplication ? undefined : 'monolith'),
      skipDeploymentFileGeneration: true,
    });
    state = importer.import();
  } catch (error) {
    errors.push(cleanError(error));
  } finally {
    restore();
  }

  let entities = [];
  let applications = [];
  if (state) {
    // The importer accepts these; the generator fails on them later, after writing files.
    const reserved = await loadReservedKeywords(generator);
    const clientFramework = config?.clientFramework;
    for (const entity of state.exportedEntities ?? []) {
      if (stubs.includes(entity.name)) continue;
      if (reserved?.isReservedClassName(entity.name)) {
        errors.push(`${entity.name}: a Java, TypeScript or JHipster reserved word; JHipster refuses it as an entity name. Pick a more specific name.`);
      }
      for (const field of entity.fields ?? []) {
        const where = `${entity.name}.${field.fieldName}`;
        if (field.fieldValues === undefined && !FIELD_TYPES.has(field.fieldType)) {
          errors.push(`${where}: unknown field type '${field.fieldType}'. Use one of ${[...FIELD_TYPES].join(', ')}, or a declared enum.`);
          continue;
        }
        if (reserved?.isReservedFieldName?.(field.fieldName, clientFramework)) {
          errors.push(`${where}: '${field.fieldName}' is a reserved word in the generated code. Rename the field.`);
        }
      }
    }
    entities = (state.exportedEntities ?? []).map(e => e.name).filter(n => !stubs.includes(n));
    const apps = Object.values(state.exportedApplicationsWithEntities ?? {});
    applications = apps.map(a => ({
      baseName: a.config?.baseName,
      applicationType: a.config?.applicationType,
      entities: (a.entities ?? []).map(e => e.name),
    }));
    if (hasApplication) {
      const listed = new Set(applications.flatMap(a => a.entities));
      for (const name of declared) {
        if (!listed.has(name)) {
          warnings.push(
            `Entity ${name} is declared but no application lists it in \`entities\`, so JHipster will ignore it. Add it to the application's \`entities\` list, or use \`entities *\`.`,
          );
        }
      }
    }
  }
  return { ok: errors.length === 0, errors: dedupe(errors), warnings: dedupe(warnings), entities, applications };
}

// The importer logs through console and straight to stdout/stderr. Collect warnings, drop info.
function captureConsole(sink) {
  const take = text => {
    for (const raw of String(text).split('\n')) {
      const line = stripAnsi(raw).trim();
      if (!line || /^INFO!/.test(line)) continue;
      sink(line.replace(/^WARNING!\s*/, ''));
    }
  };
  const saved = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
    saved[k] = console[k];
    console[k] = (...args) => take(args.map(String).join(' '));
  }
  const out = process.stdout.write;
  const err = process.stderr.write;
  process.stdout.write = chunk => (take(chunk), true);
  process.stderr.write = chunk => (take(chunk), true);
  return () => {
    Object.assign(console, saved);
    process.stdout.write = out;
    process.stderr.write = err;
  };
}

function cleanError(error) {
  const msg = String(error?.message ?? error);
  return msg.replace(/\n\s*\n/g, '\n').trim();
}

function dedupe(list) {
  return [...new Set(list)];
}
