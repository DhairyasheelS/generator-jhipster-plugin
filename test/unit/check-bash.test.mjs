import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBash, guardBash, sanctionedConfigWrite } from '../../scripts/lib/hooks.mjs';

const YO = JSON.stringify({ 'generator-jhipster': { baseName: 'shop', buildTool: 'maven' } });
let state;
let project;
before(() => {
  state = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-check-state-'));
  process.env.JHIPSTER_AGENT_STATE_DIR = state;
});
after(() => {
  delete process.env.JHIPSTER_AGENT_STATE_DIR;
  fs.rmSync(state, { recursive: true, force: true });
});
beforeEach(() => {
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-check-'));
  fs.writeFileSync(path.join(project, '.yo-rc.json'), YO);
  fs.mkdirSync(path.join(project, '.jhipster'));
  fs.writeFileSync(path.join(project, '.jhipster', 'Product.json'), '{"name":"Product"}');
});

/** Runs a "command": the pre-hook, then `effect` in place of the shell, then the post-hook. */
function run(command, effect, id = 'toolu_1') {
  const input = { cwd: project, tool_name: 'Bash', tool_use_id: id, tool_input: { command } };
  const pre = guardBash(input);
  if (pre?.deny) return { pre };
  effect?.();
  return { pre, post: checkBash(input) };
}

const read = f => fs.readFileSync(path.join(project, f), 'utf8');

test('a write the guard did not predict is put back and reported', () => {
  for (const [command, effect] of [
    ['dd if=/tmp/x of=.yo-rc.json', () => fs.writeFileSync(path.join(project, '.yo-rc.json'), '{}')],
    ['cd .jhipster && echo {} > Product.json', () => fs.writeFileSync(path.join(project, '.jhipster', 'Product.json'), '{}')],
    ['python3 tweak.py', () => fs.writeFileSync(path.join(project, '.jhipster', 'Order.json'), '{}')],
    ['git apply model.patch', () => fs.rmSync(path.join(project, '.jhipster', 'Product.json'))],
  ]) {
    const { post } = run(command, effect);
    assert.match(post?.block ?? '', /put back/, command);
    assert.equal(read('.yo-rc.json'), YO, command);
    assert.equal(read('.jhipster/Product.json'), '{"name":"Product"}', command);
    assert.equal(fs.existsSync(path.join(project, '.jhipster', 'Order.json')), false, command);
  }
});

test('generator, helper and git restore runs may change the files', () => {
  for (const command of ['jhipster --build-tool gradle --force', 'npx generator-jhipster@9.5.0 entities Product', 'node "/p/scripts/jh.mjs" apply m.jdl', 'git checkout -- .yo-rc.json', 'git stash pop']) {
    const { post } = run(command, () => fs.writeFileSync(path.join(project, '.yo-rc.json'), '{"x":1}'));
    assert.equal(post, undefined, command);
    fs.writeFileSync(path.join(project, '.yo-rc.json'), YO);
  }
});

test('commands that leave the files alone pass silently', () => {
  assert.equal(run('ls -la').post, undefined);
  assert.equal(run('cat .yo-rc.json').post, undefined);
});

test('the user can allow config edits', () => {
  process.env.JHIPSTER_AGENT_ALLOW_CONFIG_EDITS = '1';
  try {
    const { post } = run('dd of=.yo-rc.json', () => fs.writeFileSync(path.join(project, '.yo-rc.json'), '{}'));
    assert.equal(post, undefined);
    assert.equal(read('.yo-rc.json'), '{}');
  } finally {
    delete process.env.JHIPSTER_AGENT_ALLOW_CONFIG_EDITS;
  }
});

test('without a snapshot from the pre-hook, the post-hook does nothing', () => {
  fs.writeFileSync(path.join(project, '.yo-rc.json'), '{}');
  assert.equal(checkBash({ cwd: project, tool_use_id: 'never-seen', tool_input: { command: 'dd of=.yo-rc.json' } }), undefined);
});

test('sanctionedConfigWrite does not take a path for a generator run', () => {
  assert.equal(sanctionedConfigWrite('cat .jhipster/Product.json'), false);
  assert.equal(sanctionedConfigWrite('echo x > .jhipster/Product.json'), false);
  assert.equal(sanctionedConfigWrite('jhipster jdl m.jdl'), true);
  assert.equal(sanctionedConfigWrite('node node_modules/generator-jhipster/dist/cli/jhipster.cjs jdl m.jdl'), true);
});

test('the installer adds the after-hook for Codex and Cursor', async () => {
  const { addHooks } = await import('../../scripts/install.mjs');
  const codex = addHooks({}, { helper: 'node "/h/jh.mjs"', format: 'claude' });
  assert.ok(codex.hooks.PostToolUse.some(g => g.matcher === 'Bash' && g.hooks[0].command.endsWith('hook check-bash')));
  const cursor = addHooks({}, { helper: 'node "/h/jh.mjs"', format: 'cursor' });
  assert.match(cursor.hooks.afterShellExecution[0].command, /check-bash --format cursor$/);
});
