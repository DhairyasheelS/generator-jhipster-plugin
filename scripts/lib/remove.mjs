// Removes an entity from a project: the generator has no command for it, and applying JDL never
// deletes one. The mechanical parts are done here (generated files, .yo-rc.json, master.xml,
// cache configuration); references in hand-shaped files (routes, menu, translations) are listed
// for the agent to edit, because their layout differs between client frameworks and versions.
import fs from 'node:fs';
import path from 'node:path';
import { ENTITY_DIR, YO_RC, entityNames, listEntities } from './project.mjs';
import { SKIPPED_DIRS } from './apply.mjs';
import { camel, entityFiles, kebab } from './entity-files.mjs';

const TEXT_FILE = /\.(java|kt|ts|tsx|vue|js|mjs|html|json|xml|yml|yaml|properties|csv|scss|css)$/;
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Entities whose relationships point to `entity`: they must lose those relationships first. */
export function referencingEntities(projectDir, entity) {
  const out = [];
  for (const name of listEntities(projectDir)) {
    if (name === entity) continue;
    try {
      const json = JSON.parse(fs.readFileSync(path.join(projectDir, ENTITY_DIR, `${name}.json`), 'utf8'));
      for (const r of json.relationships ?? []) {
        if (String(r.otherEntityName).toLowerCase() === entity.toLowerCase()) out.push(`${name}.${r.relationshipName}`);
      }
    } catch {
      // An unreadable entity file is reported by the generator, not here.
    }
  }
  return out;
}

/** Lines to drop from shared files, per file matcher. */
function sharedLineRules(entity) {
  const e = escape(entity);
  return [
    { file: rel => rel.endsWith('/liquibase/master.xml'), line: new RegExp(`_added_entity_(constraints_)?${e}\\.xml"`) },
    { file: rel => /\/CacheConfiguration\.(java|kt)$/.test(rel), line: new RegExp(`\\.${e}(\\.class\\.getName\\(\\)|::class\\.java\\.name)`) },
  ];
}

/** Places that still mention the entity, after the files and lines above are gone. */
function leftovers(projectDir, entity, skip) {
  const k = escape(kebab(entity));
  const c = escape(camel(entity));
  // The class name, the route path ('tag', "/tag"), translation keys (shopApp.tag.home,
  // global.menu.entities.tag) and the menu entry of global.json ("tag": "Tag").
  const pattern = new RegExp(`\\b${escape(entity)}\\b|["'/]${k}["'/]|App\\.${c}\\.|entities\\.${c}\\b|"${c}"\\s*:`);
  const out = [];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIPPED_DIRS.has(e.name) || e.name === ENTITY_DIR) continue;
      const full = path.join(dir, e.name);
      const rel = path.relative(projectDir, full).split(path.sep).join('/');
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && TEXT_FILE.test(e.name) && rel.startsWith('src/') && !skip.has(rel)) {
        fs.readFileSync(full, 'utf8')
          .split(/\r?\n/)
          .forEach((text, i) => {
            if (pattern.test(text)) out.push({ file: rel, line: i + 1, text: text.trim().slice(0, 160) });
          });
      }
    }
  };
  walk(projectDir);
  return out;
}

/**
 * Removes `entity`, or with `dryRun` only reports what would go. Refuses while other entities
 * have relationships to it.
 */
export function removeEntity(projectDir, entity, { dryRun = false } = {}) {
  if (!listEntities(projectDir).includes(entity)) {
    return { ok: false, error: `No entity ${entity} in ${path.join(projectDir, ENTITY_DIR)}. Entities: ${entityNames(projectDir).join(', ') || 'none'}.` };
  }
  const referencedBy = referencingEntities(projectDir, entity);
  if (referencedBy.length) {
    return {
      ok: false,
      referencedBy,
      error: `Other entities have relationships to ${entity}: ${referencedBy.join(', ')}. Removing ${entity} means removing those relationships too: ask the user first. If they agree: export the model, delete the relationships from the JDL, apply it (it stops and lists the removals; apply with --allow-removals only after the user's yes), then preview the removal of ${entity} again.`,
    };
  }

  const files = entityFiles(projectDir, entity);
  const edits = [];
  for (const rule of sharedLineRules(entity)) {
    walkFiles(projectDir, rel => {
      if (!rule.file(rel)) return;
      const full = path.join(projectDir, rel);
      const lines = fs.readFileSync(full, 'utf8').split('\n');
      const kept = lines.filter(l => !rule.line.test(l));
      if (kept.length === lines.length) return;
      edits.push({ file: rel, removedLines: lines.length - kept.length });
      if (!dryRun) fs.writeFileSync(full, kept.join('\n'));
    });
  }

  const yoRcPath = path.join(projectDir, YO_RC);
  const yoRcText = fs.readFileSync(yoRcPath, 'utf8');
  const withoutEntity = removeFromEntitiesList(yoRcText, entity);
  if (withoutEntity !== yoRcText) {
    edits.push({ file: YO_RC, removedLines: 1 });
    if (!dryRun) fs.writeFileSync(yoRcPath, withoutEntity);
  }
  if (!dryRun) for (const rel of files) fs.rmSync(path.join(projectDir, rel), { force: true });
  if (!dryRun) removeEmptyDirs(projectDir, files);

  const skip = new Set(files);
  const remaining = leftovers(projectDir, entity, skip).filter(
    l => !(dryRun && edits.some(e => e.file === l.file) && sharedLineRules(entity).some(r => r.file(l.file) && r.line.test(l.text))),
  );
  return { ok: true, dryRun, entity, deleted: files, edited: edits, remaining };
}

/** Drops one name from the "entities" list of .yo-rc.json, keeping the file's formatting. */
export function removeFromEntitiesList(text, entity) {
  return text.replace(/("entities"\s*:\s*\[)([^\]]*)(\])/, (all, open, items, close) => {
    const names = [...items.matchAll(/"([^"]*)"/g)].map(m => m[1]);
    if (!names.includes(entity)) return all;
    const kept = names.filter(n => n !== entity).map(n => `"${n}"`);
    const multiline = items.includes('\n');
    if (!multiline || !kept.length) return `${open}${kept.join(', ')}${close}`;
    const indent = /\n([ \t]*)"/.exec(items)?.[1] ?? '  ';
    const end = /\n([ \t]*)$/.exec(items)?.[1] ?? '';
    return `${open}\n${kept.map(n => indent + n).join(',\n')}\n${end}${close}`;
  });
}

function walkFiles(projectDir, visit) {
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIPPED_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) visit(path.relative(projectDir, full).split(path.sep).join('/'));
    }
  };
  walk(projectDir);
}

function removeEmptyDirs(projectDir, files) {
  const dirs = [...new Set(files.map(f => path.posix.dirname(f)))].sort((a, b) => b.length - a.length);
  for (let dir of dirs) {
    while (dir && dir !== '.') {
      const full = path.join(projectDir, dir);
      if (!fs.existsSync(full) || fs.readdirSync(full).length) break;
      fs.rmdirSync(full);
      dir = path.posix.dirname(dir);
    }
  }
}
