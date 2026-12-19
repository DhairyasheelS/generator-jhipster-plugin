import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { HOOKS_ACTIVE_MS, TICKET_MS, hooksActive, issueTicket, markHooksActive, takeTicket } from '../../scripts/lib/state.mjs';
import { guardBash, ticketsFor } from '../../scripts/lib/hooks.mjs';

const JH = path.resolve(import.meta.dirname, '../../scripts/jh.mjs');

let state;
let project;
before(() => {
  state = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-state-'));
  process.env.JHIPSTER_AGENT_STATE_DIR = state;
});
after(() => {
  delete process.env.JHIPSTER_AGENT_STATE_DIR;
  fs.rmSync(state, { recursive: true, force: true });
});

function newProject() {
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-state-project-'));
  fs.writeFileSync(path.join(project, '.yo-rc.json'), JSON.stringify({ 'generator-jhipster': { baseName: 'shop', entities: ['Product'] } }));
  fs.mkdirSync(path.join(project, '.jhipster'));
  fs.writeFileSync(path.join(project, '.jhipster', 'Product.json'), '{"name":"Product"}');
  return project;
}

const jh = (...args) => spawnSync(process.execPath, [JH, ...args], { cwd: project, encoding: 'utf8', env: { ...process.env, JHIPSTER_AGENT_STATE_DIR: state } });

test('hooks count as active only for a while after the shell guard ran', () => {
  const dir = newProject();
  assert.equal(hooksActive(dir), false);
  markHooksActive(dir, 1000);
  assert.equal(hooksActive(dir, 1000 + HOOKS_ACTIVE_MS - 1), true);
  assert.equal(hooksActive(dir, 1000 + HOOKS_ACTIVE_MS), false);
});

test('a ticket is single-use, bound to its action and target, and expires', () => {
  const dir = newProject();
  issueTicket(dir, { action: 'remove', target: 'Product' }, 1000);
  assert.equal(takeTicket(dir, { action: 'remove', target: 'Category' }, 2000), false, 'other entity');
  assert.equal(takeTicket(dir, { action: 'allow-removals', target: '*' }, 2000), false, 'other action');
  assert.equal(takeTicket(dir, { action: 'remove', target: 'Product' }, 2000), true);
  assert.equal(takeTicket(dir, { action: 'remove', target: 'Product' }, 2000), false, 'already used');
  issueTicket(dir, { action: 'remove', target: '*' }, 1000);
  assert.equal(takeTicket(dir, { action: 'remove', target: 'Product' }, 1000 + TICKET_MS), false, 'expired');
});

test('ticketsFor reads the runs a recognized command contains', () => {
  assert.deepEqual(ticketsFor('node "/p/jh.mjs" remove Tag --yes'), [{ action: 'remove', target: 'Tag' }]);
  assert.deepEqual(ticketsFor('node jh.mjs apply m.jdl --allow-removals'), [{ action: 'allow-removals', target: '*' }]);
  // Recognized as destructive by the guard, but not readable here: approve the kind of run for any target.
  assert.deepEqual(ticketsFor('node jh.mjs remove --yes'), [
    { action: 'remove', target: '*' },
    { action: 'allow-removals', target: '*' },
  ]);
});

test('remove --yes runs as before where no hooks run', () => {
  newProject();
  const res = jh('remove', 'Product', '--yes', '--json');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(fs.existsSync(path.join(project, '.jhipster', 'Product.json')), false);
});

test('remove --yes is refused when the hooks are active but did not see the command', () => {
  newProject();
  // The guard sees a harmless command first, then the agent hides the removal in a variable.
  assert.equal(guardBash({ cwd: project, tool_input: { command: 'ls' } }), undefined);
  assert.equal(guardBash({ cwd: project, tool_input: { command: 'H="node jh.mjs"; $H remove Product --y\\es' } })?.ask, undefined);
  const res = jh('remove', 'Product', '--yes');
  assert.equal(res.status, 1);
  assert.match(res.stderr, /REFUSED, nothing was changed/);
  assert.equal(fs.existsSync(path.join(project, '.jhipster', 'Product.json')), true);
});

test('remove --yes goes ahead once after the guard asked the user, then needs a new approval', () => {
  newProject();
  assert.ok(guardBash({ cwd: project, tool_input: { command: `node "${JH}" remove Product --yes` } }).ask);
  const first = jh('remove', 'Product', '--yes', '--json');
  assert.equal(first.status, 0, first.stderr);
  fs.mkdirSync(path.join(project, '.jhipster'), { recursive: true });
  fs.writeFileSync(path.join(project, '.jhipster', 'Product.json'), '{"name":"Product"}');
  const second = jh('remove', 'Product', '--yes');
  assert.equal(second.status, 1);
});

test('apply --allow-removals needs a ticket while the hooks are active; previews do not', () => {
  newProject();
  fs.writeFileSync(path.join(project, 'm.jdl'), 'entity Product { name String }\n');
  markHooksActive(project);
  const res = jh('apply', 'm.jdl', '--allow-removals');
  assert.equal(res.status, 1);
  assert.match(res.stderr, /REFUSED/);
  assert.doesNotMatch(jh('apply', 'm.jdl', '--allow-removals', '--dry-run').stderr, /REFUSED/);
  assert.equal(jh('remove', 'Product').status, 0, 'a preview needs no ticket');
});

test('the shell guard refuses commands that move the approval folder', () => {
  newProject();
  assert.match(guardBash({ cwd: project, tool_input: { command: 'JHIPSTER_AGENT_STATE_DIR=/tmp/x node jh.mjs remove Product --yes' } }).deny, /JHIPSTER_AGENT_STATE_DIR/);
});
