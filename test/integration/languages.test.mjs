// The options skill's language command runs without prompts on a generated app.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findGenerator, runJhipster } from '../../scripts/lib/generator.mjs';

const generator = findGenerator(os.tmpdir());
const skip = generator ? false : 'generator-jhipster is not installed';
const skill = fs.readFileSync(path.resolve(import.meta.dirname, '../../skills/options/SKILL.md'), 'utf8');
const APP = `application {
  config { baseName shop, applicationType monolith, packageName com.example.shop, databaseType sql,
    prodDatabaseType postgresql, buildTool maven, clientFramework angular, testFrameworks [] }
  entities *
}
entity Product { name String required }
`;

let dir;
after(() => dir && fs.rmSync(dir, { recursive: true, force: true }));

test('the language command from the options skill adds a language without asking', { skip }, () => {
  assert.match(skill, /jhipster languages fr de --regenerate-languages --force --skip-install/);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-lang-'));
  fs.writeFileSync(path.join(dir, 'app.jdl'), APP);
  assert.equal(runJhipster(generator, ['jdl', 'app.jdl', '--force', '--skip-git', '--skip-install'], { cwd: dir }).code, 0);
  const run = runJhipster(generator, ['languages', 'fr', '--regenerate-languages', '--force', '--skip-install'], { cwd: dir });
  assert.equal(run.code, 0, run.output.slice(-2000));
  const config = JSON.parse(fs.readFileSync(path.join(dir, '.yo-rc.json'), 'utf8'))['generator-jhipster'];
  assert.ok(config.languages.includes('fr'), config.languages.join(','));
  assert.ok(fs.existsSync(path.join(dir, 'src/main/webapp/i18n/fr/product.json')), 'entity translations written');
});

test('without --regenerate-languages the command prompts, and fails in an agent shell', { skip }, () => {
  const run = runJhipster(generator, ['languages', 'de', '--force', '--skip-install'], { cwd: dir });
  assert.notEqual(run.code, 0);
});
