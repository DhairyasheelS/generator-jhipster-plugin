import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('package.json is ready for a provenance publish', () => {
  assert.equal(pkg.private, undefined, 'a private package cannot be published');
  assert.equal(pkg.publishConfig?.provenance, true);
  // npm checks that the provenance statement's repository matches this field.
  assert.equal(pkg.repository?.url, 'git+https://github.com/avdev4j/generator-jhipster-plugin.git');
  assert.equal(pkg.bin['generator-jhipster-plugin'], 'scripts/install.mjs');
});

test('the npm package holds the plugin and nothing else', () => {
  const res = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' });
  assert.equal(res.status, 0, res.stderr);
  const packed = JSON.parse(res.stdout);
  const report = Array.isArray(packed) ? packed[0] : Object.values(packed)[0];
  const files = report.files.map(f => f.path.split('\\').join('/'));
  for (const needed of ['scripts/jh.mjs', 'scripts/install.mjs', 'skills/setup/SKILL.md', 'hooks/hooks.json', '.claude-plugin/plugin.json', 'LICENSE']) {
    assert.ok(files.includes(needed), `missing ${needed}`);
  }
  assert.deepEqual(files.filter(f => /^(test|docs|demo|\.github)\//.test(f)), []);
});
