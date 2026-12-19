// Reads the state of a JHipster project from disk. No process is spawned here, so
// these helpers are cheap enough for a SessionStart hook.
import fs from 'node:fs';
import path from 'node:path';

export const YO_RC = '.yo-rc.json';
export const ENTITY_DIR = '.jhipster';

/** Walks up from `start` and returns the first directory holding a .yo-rc.json, or undefined. */
export function findProjectDir(start = process.cwd()) {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, YO_RC))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** Returns the `generator-jhipster` section of .yo-rc.json, or undefined when absent or unreadable. */
export function readYoRc(projectDir) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(projectDir, YO_RC), 'utf8'));
    return raw['generator-jhipster'] ?? undefined;
  } catch {
    return undefined;
  }
}

/** Lists the entity names that have a .jhipster/<Name>.json file. */
export function listEntities(projectDir) {
  const dir = path.join(projectDir, ENTITY_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .map(f => f.slice(0, -'.json'.length))
    .sort();
}

/** Reads every .jhipster/*.json file as raw text, keyed by entity name. */
export function snapshotEntityFiles(projectDir) {
  const out = new Map();
  for (const name of listEntities(projectDir)) {
    out.set(name, fs.readFileSync(path.join(projectDir, ENTITY_DIR, `${name}.json`), 'utf8'));
  }
  return out;
}

/**
 * The shape of every value that may reach an agent's context. A project is untrusted input: a
 * cloned repository can put anything in .yo-rc.json or name a file in .jhipster/ after an
 * instruction. Legitimate projects only hold short identifiers, so whatever else is left out.
 */
export const ENTITY_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
const BASE_NAME = /^[A-Za-z0-9_-]{1,50}$/;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.-]{1,30})?$/;
const PACKAGE_NAME = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*){0,15}$/;
const WORD = /^[A-Za-z0-9][A-Za-z0-9_.+-]{0,39}$/;
const NPM_NAME = /^(@[a-z0-9][a-z0-9._-]{0,50}\/)?[a-z0-9][a-z0-9._-]{0,80}$/;
const MAX_LIST = 50;

const safeWord = (value, shape = WORD) => (typeof value === 'string' && shape.test(value) ? value : undefined);

/** A config value as it may be shown, or undefined if it does not look like a JHipster value. */
export function safeOption(key, value) {
  if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value;
  if (key === 'packageName') return safeWord(value, PACKAGE_NAME);
  if (key === 'blueprints') {
    if (!Array.isArray(value) || value.length > MAX_LIST) return undefined;
    const names = value.map(b => safeWord(typeof b === 'string' ? b : b?.name, NPM_NAME));
    return names.every(Boolean) ? names : undefined;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_LIST) return undefined;
    const words = value.map(v => safeWord(v));
    return words.every(Boolean) ? words : undefined;
  }
  return safeWord(value);
}

/** Entity names from .jhipster/, without the files whose name is not a valid entity name. */
export function entityNames(projectDir) {
  return listEntities(projectDir).filter(n => ENTITY_NAME.test(n));
}

/** Makes text safe to put on one line of an agent's context: no control characters. */
// eslint-disable-next-line no-control-regex
export const oneLine = text => String(text).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ');

const OPTIONS = [
  'applicationType',
  'packageName',
  'authenticationType',
  'databaseType',
  'prodDatabaseType',
  'buildTool',
  'clientFramework',
  'serviceDiscoveryType',
  'cacheProvider',
  'searchEngine',
  'messageBroker',
  'enableTranslation',
  'nativeLanguage',
  'languages',
  'testFrameworks',
  'blueprints',
  'incrementalChangelog',
];

/**
 * A compact, agent-friendly summary of a project. Every value is checked against the shape a
 * JHipster value has; `omitted` lists the .yo-rc.json keys that were left out, and
 * `skippedEntityFiles` counts the .jhipster/ files whose name is not an entity name.
 */
export function describeProject(projectDir) {
  const config = readYoRc(projectDir) ?? {};
  const all = listEntities(projectDir);
  const entities = all.filter(n => ENTITY_NAME.test(n));
  const omitted = [];
  const checked = {};
  for (const key of OPTIONS) {
    if (config[key] === undefined) continue;
    const value = safeOption(key, config[key]);
    if (value === undefined) omitted.push(key);
    else checked[key] = value;
  }
  const baseName = config.baseName === undefined ? undefined : safeWord(config.baseName, BASE_NAME);
  if (config.baseName !== undefined && baseName === undefined) omitted.push('baseName');
  const jhipsterVersion = config.jhipsterVersion === undefined ? undefined : safeWord(config.jhipsterVersion, VERSION);
  if (config.jhipsterVersion !== undefined && jhipsterVersion === undefined) omitted.push('jhipsterVersion');
  return {
    projectDir,
    baseName,
    jhipsterVersion,
    config: checked,
    entities,
    omitted,
    skippedEntityFiles: all.length - entities.length,
  };
}
