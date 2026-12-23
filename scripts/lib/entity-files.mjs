// Lists the files JHipster generated for one entity, by the names the generator gives them.
// Used to show what a removal leaves behind; it reads file names only.
import fs from 'node:fs';
import path from 'node:path';
import { listEntities, readYoRc } from './project.mjs';
import { SKIPPED_DIRS } from './apply.mjs';

export const kebab = name => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').toLowerCase();
const snake = name => kebab(name).replaceAll('-', '_');
export const camel = name => name.charAt(0).toLowerCase() + name.slice(1);
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Returns the project-relative paths (with `/`) of the files generated for `entity`. */
export function entityFiles(projectDir, entity) {
  const config = readYoRc(projectDir) ?? {};
  const entitySuffix = typeof config.entitySuffix === 'string' ? config.entitySuffix : '';
  const dtoSuffix = typeof config.dtoSuffix === 'string' ? config.dtoSuffix : 'DTO';
  // A longer entity name that starts with this one (Customer, CustomerOrder) must not match.
  const longer = listEntities(projectDir).filter(n => n !== entity && n.startsWith(entity));
  const k = kebab(entity);
  const entitySnake = snake(entity);
  const entityCamel = camel(entity);
  const frontend = escapeRegExp(k);
  const addedEntityXml = new RegExp(`_added_entity_(constraints_)?${escapeRegExp(entity)}\\.xml$`);
  const sharedModelFile = new RegExp(`/shared/model/${frontend}\\.model\\.tsx?$`);
  const cypressEntityFile = new RegExp(`/cypress/e2e/entity/${frontend}\\.cy\\.ts$`);
  const classNames = new Set();
  const add = suffix => classNames.add(`${entity}${suffix}`);
  // Files named from entityClass (repository, service, resource, criteria, mapper, ...).
  for (const suffix of [
    'Resource',
    'ResourceIT',
    'Service',
    'ServiceImpl',
    'ServiceTest',
    'Repository',
    'RepositoryWithBagRelationships',
    'RepositoryWithBagRelationshipsImpl',
    'RepositoryInternal',
    'RepositoryInternalImpl',
    'SearchRepository',
    'SearchRepositoryInternal',
    'SearchRepositoryInternalImpl',
    'QueryService',
    'Criteria',
    'CriteriaTest',
    'Mapper',
    'MapperTest',
    'SqlHelper',
    'RowMapper',
    'GatlingTest',
  ]) {
    add(suffix);
  }
  // Domain files are named from persistClass (entityClass + entitySuffix).
  for (const suffix of ['', 'Asserts', 'Test', 'TestSamples', 'Callback']) add(`${entitySuffix}${suffix}`);
  // DTO files are named from entityClass + dtoSuffix.
  add(dtoSuffix);
  add(`${dtoSuffix}Test`);
  const generatedClass = base => (base.endsWith('.java') || base.endsWith('.kt')) && classNames.has(base.replace(/\.(?:java|kt)$/, ''));
  const matchers = [
    rel => rel === `.jhipster/${entity}.json`,
    (rel, base) => generatedClass(base) && !longer.some(n => base.startsWith(n)),
    (rel, base) => addedEntityXml.test(base),
    rel => rel.includes('/fake-data/') && path.posix.basename(rel) === `${entitySnake}.csv`,
    rel => rel.includes('/i18n/') && path.posix.basename(rel) === `${entityCamel}.json`,
    rel => rel.includes(`/entities/${k}/`),
    rel => sharedModelFile.test(rel),
    rel => cypressEntityFile.test(rel),
  ];
  const out = [];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIPPED_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        const rel = path.relative(projectDir, full).split(path.sep).join('/');
        if (matchers.some(m => m(rel, e.name))) out.push(rel);
      }
    }
  };
  walk(projectDir);
  return out.sort();
}
