import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JOURNAL, copyProject, diffTrees, keepApplications, recoverInterruptedApply, sameEntity } from '../../scripts/lib/apply.mjs';
import { parseFileActions, runJhipster } from '../../scripts/lib/generator.mjs';

const entity = apps => `{
  "annotations": { "changelogDate": "20231222165018" },
  "applications": ${apps},
  "fields": [{ "fieldName": "label", "fieldType": "String" }],
  "name": "Category"
}
`;

test('sameEntity ignores the applications value', () => {
  assert.equal(sameEntity(entity('["shop"]'), entity('["*"]')), true);
  assert.equal(sameEntity(entity('["shop"]'), entity('["shop"]').replace('label', 'title')), false);
});

test('keepApplications restores the original applications value', () => {
  const kept = keepApplications(entity('["shop"]'), entity('["*"]').replace('label', 'title'));
  assert.match(kept, /"applications": \["shop"\]/);
  assert.match(kept, /title/);
});

test('diffTrees reports created, modified and deleted files', () => {
  const before = new Map([['a', '1'], ['b', '2'], ['c', '3']]);
  const after = new Map([['a', '1'], ['b', '9'], ['d', '4']]);
  assert.deepEqual(diffTrees(before, after), { created: ['d'], modified: ['b'], deleted: ['c'] });
});

test('parseFileActions reads the generator file lines', () => {
  const out = '    force .jhipster/Product.json\n   create src/Tag.java\nINFO! something\n identical README.md\n';
  assert.deepEqual(parseFileActions(out), [
    { action: 'force', file: '.jhipster/Product.json' },
    { action: 'create', file: 'src/Tag.java' },
    { action: 'identical', file: 'README.md' },
  ]);
});

test('copyProject leaves out links that point outside the project', t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-copy-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const project = path.join(base, 'project');
  const outside = path.join(base, 'secrets');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, '.env'), 'TOKEN=secret');
  fs.writeFileSync(path.join(project, 'src', 'A.java'), 'class A {}');
  try {
    fs.symlinkSync(path.join(outside, '.env'), path.join(project, '.env'));
    fs.symlinkSync(outside, path.join(project, 'shared'), 'dir');
    fs.symlinkSync(path.join(project, 'src', 'A.java'), path.join(project, 'B.java'));
  } catch {
    t.skip('no rights to create symbolic links');
    return;
  }
  const copy = path.join(base, 'copy');
  const skipped = copyProject(project, copy);
  assert.deepEqual(skipped.sort(), ['.env', 'shared']);
  assert.equal(fs.existsSync(path.join(copy, '.env')), false);
  assert.equal(fs.existsSync(path.join(copy, 'shared')), false);
  assert.equal(fs.readFileSync(path.join(copy, 'B.java'), 'utf8'), 'class A {}', 'a link inside the project is copied as a file');
  assert.equal(fs.lstatSync(path.join(copy, 'B.java')).isSymbolicLink(), false);
});

test('invalid apply journals are left alone and never delete or write entity files', t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-journal-invalid-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const cases = [
    ['truncated JSON', '{"yoRc":'],
    ['missing entities', '{"yoRc":null}'],
    ['traversal entity key', JSON.stringify({ entities: { '../outside': 'x' } })],
    ['non-string entity content', JSON.stringify({ entities: { Product: { bad: true } } })],
  ];
  for (const [label, text] of cases) {
    const dir = path.join(base, label.replaceAll(' ', '-'));
    fs.mkdirSync(path.join(dir, '.jhipster'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.yo-rc.json'), '{"after":true}');
    fs.writeFileSync(path.join(dir, '.jhipster', 'Product.json'), '{"current":true}');
    fs.writeFileSync(path.join(dir, JOURNAL), text);
    const note = recoverInterruptedApply(dir);
    assert.match(note, /invalid apply recovery journal/i, label);
    assert.equal(fs.readFileSync(path.join(dir, '.jhipster', 'Product.json'), 'utf8'), '{"current":true}', label);
    assert.equal(fs.readFileSync(path.join(dir, '.yo-rc.json'), 'utf8'), '{"after":true}', `${label}: yo-rc stays`);
    assert.equal(fs.readFileSync(path.join(dir, JOURNAL), 'utf8'), text, `${label}: journal stays`);
    assert.equal(fs.existsSync(path.join(base, 'outside.json')), false, `${label}: no traversal file`);
  }
});

test('an interrupted apply is recovered from its journal', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-journal-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.jhipster'));
  fs.writeFileSync(path.join(dir, '.yo-rc.json'), '{"after":true}');
  fs.writeFileSync(path.join(dir, '.jhipster', 'Product.json'), '{"rewritten":true}');
  fs.writeFileSync(path.join(dir, '.jhipster', 'Tag.json'), '{"new":true}');
  fs.writeFileSync(path.join(dir, JOURNAL), JSON.stringify({ yoRc: '{"before":true}', entities: { Product: '{"original":true}' } }));
  assert.match(recoverInterruptedApply(dir), /previous apply was interrupted/);
  assert.equal(fs.readFileSync(path.join(dir, '.yo-rc.json'), 'utf8'), '{"before":true}');
  assert.equal(fs.readFileSync(path.join(dir, '.jhipster', 'Product.json'), 'utf8'), '{"original":true}');
  assert.equal(fs.existsSync(path.join(dir, '.jhipster', 'Tag.json')), false);
  assert.equal(fs.existsSync(path.join(dir, JOURNAL)), false);
  assert.equal(recoverInterruptedApply(dir), undefined, 'nothing to recover the second time');
});

test('a generator run killed by a signal counts as failed', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-signal-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'cli.mjs');
  fs.writeFileSync(bin, "process.kill(process.pid, 'SIGTERM'); setTimeout(() => {}, 5000);\n");
  const run = runJhipster({ bin }, ['jdl', 'x.jdl'], { cwd: dir });
  if (process.platform === 'win32') {
    assert.notEqual(run.code, 0);
    return;
  }
  assert.equal(run.signal, 'SIGTERM');
  assert.notEqual(run.code, 0);
});
