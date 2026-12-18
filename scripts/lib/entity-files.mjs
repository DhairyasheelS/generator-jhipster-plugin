// Lists the files JHipster generated for one entity, by the names the generator gives them.
// Used to show what a removal leaves behind; it reads file names only.
import fs from 'node:fs';
import path from 'node:path';
import { listEntities } from './project.mjs';
import { SKIPPED_DIRS } from './apply.mjs';

export const kebab = name => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').toLowerCase();
const snake = name => kebab(name).replaceAll('-', '_');
export const camel = name => name.charAt(0).toLowerCase() + name.slice(1);

/** Returns the project-relative paths (with `/`) of the files generated for `entity`. */
export function entityFiles(projectDir, entity) {
  // A longer entity name that starts with this one (Customer, CustomerOrder) must not match.
  const longer = listEntities(projectDir).filter(n => n !== entity && n.startsWith(entity));
  const k = kebab(entity);
  const frontend = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const classSuffixes = [
    '',
    'Asserts',
    'Test',
    'TestSamples',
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
    'DTO',
    'Mapper',
    'MapperTest',
  ];
  const generatedClass = base =>
    classSuffixes.some(suffix => base === `${entity}${suffix}.java` || base === `${entity}${suffix}.kt`);
  const matchers = [
    rel => rel === `.jhipster/${entity}.json`,
    (rel, base) => generatedClass(base) && !longer.some(n => base.startsWith(n)),
    (rel, base) => new RegExp(`_added_entity_(constraints_)?${entity}\\.xml$`).test(base),
    rel => rel.includes('/fake-data/') && path.posix.basename(rel) === `${snake(entity)}.csv`,
    rel => rel.includes('/i18n/') && path.posix.basename(rel) === `${camel(entity)}.json`,
    rel => rel.includes(`/entities/${k}/`),
    rel => new RegExp(`/shared/model/${frontend}\\.model\\.tsx?$`).test(rel),
    rel => new RegExp(`/cypress/e2e/entity/${frontend}\\.cy\\.ts$`).test(rel),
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
