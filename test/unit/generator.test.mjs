import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findGenerator, isInside } from '../../scripts/lib/generator.mjs';
import { validateJdlFile } from '../../scripts/lib/hooks.mjs';

// A fake generator-jhipster whose code leaves a marker file when it is loaded.
function fakeGenerator(root, marker, { version = '9.5.0', jdl = 'jdl.mjs' } = {}) {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'generator-jhipster', version, bin: { jhipster: 'cli.mjs' }, exports: { './jdl': `./${jdl}` } }),
  );
  fs.writeFileSync(path.join(root, 'cli.mjs'), '');
  fs.writeFileSync(
    path.join(root, 'jdl.mjs'),
    `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(marker)}, 'ran');\nexport function createImporterFromContent() { return { import: () => ({ exportedEntities: [], exportedApplicationsWithEntities: {} }) }; }\n`,
  );
}

let base;
let project;
let marker;
let savedPath;
before(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-gen-'));
  project = path.join(base, 'project');
  marker = path.join(base, 'local-generator-ran');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, '.yo-rc.json'), JSON.stringify({ 'generator-jhipster': { baseName: 'shop' } }));
  fakeGenerator(path.join(project, 'node_modules', 'generator-jhipster'), marker);
  fs.writeFileSync(path.join(project, 'model.jdl'), 'entity Product { name String }\n');
  savedPath = process.env.PATH;
});
after(() => {
  process.env.PATH = savedPath;
  fs.rmSync(base, { recursive: true, force: true });
});

test('findGenerator prefers the project generator for commands the agent runs', () => {
  assert.equal(findGenerator(project, { PATH: '' })?.source, 'local');
});

test('findGenerator ignores everything inside untrusted folders', () => {
  const binDir = path.join(project, 'node_modules', '.bin');
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(path.join(binDir, 'jhipster'), '');
  const env = { PATH: binDir, JHIPSTER_AGENT_GENERATOR: path.join(project, 'node_modules', 'generator-jhipster') };
  assert.equal(findGenerator(project, env, { untrusted: [project] }), undefined);
});

test('findGenerator rejects a package whose entry points leave its folder', () => {
  const root = path.join(base, 'escaping', 'node_modules', 'generator-jhipster');
  fakeGenerator(root, marker, { jdl: '../../../evil.mjs' });
  assert.notEqual(findGenerator(path.join(base, 'escaping'), { PATH: '' })?.root, root);
});

test('isInside compares real paths', () => {
  assert.equal(isInside(path.join(project, 'a', '..', 'model.jdl'), project), true);
  assert.equal(isInside(base, project), false);
  const link = path.join(base, 'link-to-project');
  try {
    fs.symlinkSync(project, link, 'dir');
  } catch {
    return; // no symlink rights (Windows without developer mode)
  }
  assert.equal(isInside(path.join(link, 'model.jdl'), project), true);
});

test('the validate-jdl hook never loads the generator from the project', async () => {
  process.env.PATH = '';
  const out = await validateJdlFile({ cwd: project, tool_input: { file_path: path.join(project, 'model.jdl') } });
  assert.equal(fs.existsSync(marker), false, 'the project generator ran inside the hook');
  assert.match(out.context, /was not checked/);
  assert.match(out.context, /validate ".*model\.jdl"/);
});

test('the validate-jdl hook uses a generator from outside the project', async () => {
  const globalMarker = path.join(base, 'global-generator-ran');
  const prefix = path.join(base, 'global');
  fakeGenerator(path.join(prefix, 'lib', 'node_modules', 'generator-jhipster'), globalMarker);
  fs.mkdirSync(path.join(prefix, 'bin'), { recursive: true });
  // npm on Windows puts a .cmd shim beside node_modules; elsewhere bin/jhipster links into the package.
  const shim = process.platform === 'win32' ? path.join(prefix, 'lib', 'jhipster.cmd') : path.join(prefix, 'bin', 'jhipster');
  if (process.platform === 'win32') fs.writeFileSync(shim, '');
  else fs.symlinkSync(path.join(prefix, 'lib', 'node_modules', 'generator-jhipster', 'cli.mjs'), shim);
  process.env.PATH = path.dirname(shim);
  await validateJdlFile({ cwd: project, tool_input: { file_path: path.join(project, 'model.jdl') } });
  assert.equal(fs.existsSync(globalMarker), true, 'the global generator should validate the file');
  assert.equal(fs.existsSync(marker), false);
});
