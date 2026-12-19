import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configWrite, destructiveHelperRun, formatOutput, guardBash, guardEdit, inputCommand, inputFiles, sessionStart, shellSegments } from '../../scripts/lib/hooks.mjs';

let project;
let empty;
let state;
before(() => {
  state = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-hooks-state-'));
  process.env.JHIPSTER_AGENT_STATE_DIR = state;
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-hooks-'));
  fs.writeFileSync(
    path.join(project, '.yo-rc.json'),
    JSON.stringify({ 'generator-jhipster': { baseName: 'shop', applicationType: 'monolith', jhipsterVersion: '9.5.0', buildTool: 'maven' } }),
  );
  fs.mkdirSync(path.join(project, '.jhipster'));
  fs.writeFileSync(path.join(project, '.jhipster', 'Product.json'), '{"name":"Product"}');
  fs.mkdirSync(path.join(project, 'src'));
  empty = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-hooks-empty-'));
});
after(() => {
  delete process.env.JHIPSTER_AGENT_STATE_DIR;
  fs.rmSync(state, { recursive: true, force: true });
  fs.rmSync(project, { recursive: true, force: true });
  fs.rmSync(empty, { recursive: true, force: true });
});

test('sessionStart describes a JHipster project, from a subfolder too', () => {
  const { context } = sessionStart({ cwd: path.join(project, 'src') });
  assert.match(context, /JHipster project: shop \(monolith, maven\)/);
  assert.match(context, /Entities: Product\./);
  assert.match(context, /the entities skill/);
  assert.match(context, /helper command is: node ".*jh\.mjs"/);
});

test('sessionStart reads the workspace root when there is no cwd', () => {
  assert.ok(sessionStart({ workspace_roots: [project] }).context);
});

test('sessionStart says nothing outside a JHipster project', () => {
  assert.equal(sessionStart({ cwd: empty }), undefined);
});

test('inputFiles reads file_path and apply_patch headers', () => {
  assert.deepEqual(inputFiles({ tool_input: { file_path: '/p/a.jdl' } }), ['/p/a.jdl']);
  const patch = '*** Begin Patch\n*** Update File: .jhipster/Product.json\n@@\n-a\n+b\n*** Add File: model.jdl\n+entity A\n*** End Patch\n';
  assert.deepEqual(inputFiles({ tool_name: 'apply_patch', tool_input: { command: patch } }), ['.jhipster/Product.json', 'model.jdl']);
});

test('inputCommand reads Bash, Shell and beforeShellExecution inputs, not patches', () => {
  assert.equal(inputCommand({ tool_name: 'Bash', tool_input: { command: 'ls' } }), 'ls');
  assert.equal(inputCommand({ tool_name: 'Shell', tool_input: { command: 'ls' } }), 'ls');
  assert.equal(inputCommand({ command: 'ls', cwd: '/x' }), 'ls');
  assert.equal(inputCommand({ tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch' } }), undefined);
});

test('guardEdit denies .jhipster/*.json and .yo-rc.json, allows the rest', () => {
  assert.ok(guardEdit({ tool_input: { file_path: path.join(project, '.jhipster', 'Product.json') } }).deny);
  assert.ok(guardEdit({ tool_input: { file_path: path.join(project, '.yo-rc.json') } }).deny);
  assert.ok(guardEdit({ tool_name: 'apply_patch', cwd: project, tool_input: { command: '*** Update File: .yo-rc.json\n' } }).deny);
  assert.equal(guardEdit({ tool_input: { file_path: path.join(project, 'src', 'Product.java') } }), undefined);
  assert.equal(guardEdit({ tool_input: { file_path: path.join(project, 'model.jdl') } }), undefined);
});

test('guardEdit allows a new .yo-rc.json and a deployment folder config', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-deploy-'));
  try {
    const file = path.join(dir, '.yo-rc.json');
    assert.equal(guardEdit({ tool_input: { file_path: file } }), undefined, 'new file');
    fs.writeFileSync(file, JSON.stringify({ 'generator-jhipster': { deploymentType: 'docker-compose', appsFolders: ['shop'] } }));
    assert.equal(guardEdit({ tool_input: { file_path: file } }), undefined, 'deployment config');
    fs.writeFileSync(file, '{ not json');
    assert.ok(guardEdit({ tool_input: { file_path: file } }).deny, 'unreadable config stays protected');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('guardEdit can be turned off by the user', () => {
  process.env.JHIPSTER_AGENT_ALLOW_CONFIG_EDITS = '1';
  try {
    assert.equal(guardEdit({ tool_input: { file_path: path.join(project, '.yo-rc.json') } }), undefined);
  } finally {
    delete process.env.JHIPSTER_AGENT_ALLOW_CONFIG_EDITS;
  }
});

test('guardBash denies a full jhipster jdl run on a project with entities', () => {
  for (const command of [
    'jhipster jdl model.jdl',
    'cd x && jhipster import-jdl model.jdl --force',
    'npx -y generator-jhipster jdl m.jdl',
    './node_modules/.bin/jhipster jdl app.jdl',
    'node_modules\\.bin\\jhipster.cmd jdl app.jdl',
    '(cd app && jhipster jdl model.jdl)',
    '(jhipster jdl model.jdl)',
    'echo x & jhipster jdl model.jdl',
    'time jhipster jdl model.jdl',
    'time -p jhipster jdl model.jdl',
    'sudo jhipster jdl model.jdl',
    'sudo -u deploy jhipster jdl model.jdl',
    'nohup jhipster jdl model.jdl',
    'command jhipster jdl model.jdl',
    'exec jhipster jdl model.jdl',
    'env -i jhipster jdl model.jdl',
  ]) {
    assert.ok(guardBash({ cwd: project, tool_input: { command } })?.deny, command);
  }
  assert.ok(guardBash({ cwd: project, command: 'jhipster jdl model.jdl' })?.deny, 'beforeShellExecution input');
});

test('guardBash allows --json-only, an explicit full run, other commands, and new projects', () => {
  for (const command of [
    'jhipster jdl model.jdl --json-only',
    'JHIPSTER_AGENT_FULL=1 jhipster jdl model.jdl',
    'env JHIPSTER_AGENT_FULL=1 jhipster jdl model.jdl',
    'env -i JHIPSTER_AGENT_FULL=1 jhipster jdl model.jdl',
    'time jhipster jdl model.jdl --json-only',
  ]) {
    assert.equal(guardBash({ cwd: project, tool_input: { command } }), undefined, command);
  }
  assert.equal(guardBash({ cwd: project, tool_input: { command: 'jhipster export-jdl model.jdl' } }), undefined);
  assert.equal(guardBash({ cwd: empty, tool_input: { command: 'jhipster jdl app.jdl' } }), undefined);
});

test('guardBash scopes full-run escape flags to their own command segment', () => {
  for (const command of [
    'echo --json-only && jhipster jdl model.jdl',
    'echo JHIPSTER_AGENT_FULL=1 && jhipster jdl model.jdl',
    'echo --json-only | jhipster jdl model.jdl',
    'echo --json-only & jhipster jdl model.jdl',
    'jhipster jdl model.jdl && echo --json-only',
  ]) {
    assert.ok(guardBash({ cwd: project, tool_input: { command } })?.deny, command);
  }
});

test('hooks/hooks.json covers apply_patch and PowerShell like the installer', () => {
  const hooks = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../hooks/hooks.json'), 'utf8'));
  const tools = event => (hooks.hooks[event] ?? []).flatMap(g => (g.matcher ? g.matcher.split('|') : []));
  for (const event of ['PreToolUse', 'PostToolUse']) {
    for (const tool of ['Edit', 'Write', 'MultiEdit', 'apply_patch']) {
      assert.ok(tools(event).includes(tool), `${event} matcher must include ${tool}`);
    }
  }
  assert.ok(tools('PreToolUse').includes('Bash'), 'shell matcher includes Bash');
  assert.ok(tools('PreToolUse').includes('PowerShell'), 'shell matcher includes PowerShell');
});

test('configWrite catches shell writes to generator-owned files and the escape variable', () => {
  for (const command of [
    "sed -i 's/a/b/' .yo-rc.json",
    "sed -i '' -e s/a/b/ .yo-rc.json",
    'perl -pi -e s/a/b/ .jhipster/Product.json',
    "jq '.x=1' .yo-rc.json > tmp && mv tmp .yo-rc.json",
    'echo {} >> .yo-rc.json',
    'cat x | tee .jhipster/Product.json',
    'cp /tmp/x.json .yo-rc.json',
    'rm .jhipster/Product.json',
    `node -e "fs.writeFileSync('.yo-rc.json', x)"`,
    'JHIPSTER_AGENT_ALLOW_CONFIG_EDITS=1 jhipster jdl x.jdl',
    'export JHIPSTER_AGENT_ALLOW_CONFIG_EDITS=1',
    'Set-Content .jhipster/Product.json "{}"',
    'Add-Content -Path .yo-rc.json -Value x',
    'Out-File .jhipster\\Product.json',
    'Remove-Item .yo-rc.json',
    'Set-Content .\\.yo-rc.json "{}"',
    'Remove-Item .jhipster\\Product.json',
    'Move-Item src/x .jhipster\\Product.json',
    'New-Item .jhipster\\Product.json',
    'Copy-Item /tmp/x.json .jhipster\\Product.json',
    'Copy-Item /tmp/x.json .yo-rc.json -Force',
    'sc .yo-rc.json "{}"',
    'ac -Path .jhipster\\Product.json -Value x',
    'ni .jhipster\\Product.json',
    'ri .yo-rc.json',
    'mi src/x .jhipster\\Product.json',
    'cpi /tmp/x.json .yo-rc.json',
    "[IO.File]::WriteAllText('.yo-rc.json', '{}')",
    "[System.IO.File]::WriteAllLines('.jhipster/Product.json', @())",
  ]) {
    assert.ok(configWrite(command), command);
  }
  for (const command of [
    'cat .yo-rc.json',
    'cat .yo-rc.json 2>/dev/null',
    'jq .entities .yo-rc.json',
    'grep -r name .jhipster/',
    'cp .yo-rc.json /tmp/backup.json',
    'Copy-Item .yo-rc.json /tmp/backup.json',
    'cpi .yo-rc.json /tmp/backup.json',
    'Get-Content .yo-rc.json',
    'Get-ChildItem .jhipster',
    "[IO.File]::ReadAllText('.yo-rc.json')",
    'git checkout -- .yo-rc.json',
    'sed -i s/a/b/ src/A.java && cat .yo-rc.json',
    'ls .jhipster',
  ]) {
    assert.equal(configWrite(command), undefined, command);
  }
});

test('configWrite counts short PowerShell aliases only where a command starts', () => {
  for (const command of [
    'ni .jhipster/Foo.json',
    'ni .jhipster\\Product.json -Force',
    'del .yo-rc.json',
    'erase .yo-rc.json',
    'sc .yo-rc.json "{}"',
    'ac -Path .jhipster\\Product.json -Value x',
    'ri .yo-rc.json',
    'mi src/x .jhipster\\Product.json',
    'cpi /tmp/x.json .yo-rc.json',
    'copy x .yo-rc.json',
    'cd app; del .yo-rc.json',
    'Get-Content x | sc .yo-rc.json',
    'sudo del .yo-rc.json',
    '(ni .jhipster/Foo.json)',
    'echo $(ni .jhipster/Foo.json)',
    'Get-ChildItem | ForEach-Object { del .yo-rc.json }',
    'Set-Content .yo-rc.json "{}"',
    'Remove-Item .yo-rc.json',
    "[IO.File]::WriteAllText('.yo-rc.json', '{}')",
    'rm .jhipster/Product.json',
  ]) {
    assert.ok(configWrite(command), command);
  }
  for (const command of [
    'grep ni .yo-rc.json',
    'grep del .yo-rc.json',
    'grep mi .yo-rc.json',
    'grep -n sc .yo-rc.json',
    'grep ac .jhipster/Product.json',
    'grep ri .yo-rc.json',
    'grep erase .yo-rc.json',
    'grep cpi .yo-rc.json',
    'grep copy .yo-rc.json',
    'Select-String -Pattern ni .yo-rc.json',
    'cpi .yo-rc.json /tmp/backup.json',
    'copy .yo-rc.json backup.json',
  ]) {
    assert.equal(configWrite(command), undefined, command);
  }
});

test('configWrite checks copy destinations in linear time', () => {
  for (const command of [
    'cp x .jhipster/a ' + '-a '.repeat(200) + 'b c',
    'cp x .yo-rc.json ' + '-f '.repeat(200) + 'b c',
    'Copy-Item x ' + '"y z" '.repeat(200) + 'b',
  ]) {
    const start = performance.now();
    assert.equal(configWrite(command), undefined, command.slice(0, 40));
    assert.ok(performance.now() - start < 100, `too slow: ${command.slice(0, 40)}`);
  }
  for (const command of [
    'cp /tmp/x.json .yo-rc.json',
    'cp x .jhipster/a ' + '-a '.repeat(200) + 'b',
    'cp -r /tmp/x .jhipster/',
    'cp /tmp/x "./.jhipster/Product.json"',
    "cp /tmp/x '.yo-rc.json'",
    'cp /tmp/x app/.yo-rc.json',
    'install -m 644 x .jhipster\\Product.json',
    'ln -sf /tmp/x .yo-rc.json',
    'Copy-Item /tmp/x.json .yo-rc.json -Force',
    'Copy-Item /tmp/x.json .yo-rc.json -Destination y -Force',
    'Copy-Item -Path x -Destination=.yo-rc.json',
    'xcopy /y x .jhipster\\',
  ]) {
    assert.ok(configWrite(command), command.slice(0, 60));
  }
  for (const command of ['cp .yo-rc.json /tmp/backup.json', 'cp .jhipster/Product.json x -f', 'cp .yo-rc.json x -a b c']) {
    assert.equal(configWrite(command), undefined, command);
  }
});

test('a backslash-newline continues the command instead of splitting it', () => {
  for (const command of ['rm -f \\\n .jhipster/Bar.json', 'rm -f \\\r\n .jhipster/Bar.json', 'cp /tmp/x.json \\\n  .yo-rc.json', 'rm \\\n -f \\\n .jhipster/Bar.json']) {
    assert.ok(configWrite(command), JSON.stringify(command));
    assert.ok(guardBash({ cwd: project, tool_input: { command } }).deny, JSON.stringify(command));
  }
  for (const command of ['node jh.mjs remove Foo \\\n--yes', 'node jh.mjs \\\n  remove Foo \\\n  --yes', 'node jh.mjs apply model.jdl \\\n --allow-removals']) {
    assert.ok(destructiveHelperRun(command), JSON.stringify(command));
    assert.ok(guardBash({ cwd: project, tool_input: { command } }).ask, JSON.stringify(command));
  }
  // A shell removes a backslash-newline outside single quotes. Inside them it is literal, and an
  // escaped backslash does not continue the line. an escaped backslash does not continue the line.
  assert.deepEqual(shellSegments("echo 'a\\\nb'"), ["echo 'a\\\nb'"]);
  assert.deepEqual(shellSegments('echo a\\\\\nrm -f x'), ['echo a\\\\', 'rm -f x']);
  assert.deepEqual(shellSegments('echo a \\\n b'), ['echo a  b']);
  assert.deepEqual(shellSegments('echo "a \\\n b"; ls'), ['echo "a  b"', 'ls']);
  assert.ok(configWrite('rm -f .jhipster/\\\nBar.json'));
  assert.equal(destructiveHelperRun('node jh.mjs remove Foo \\\n--dry-run --yes'), undefined);
});

test('guardBash denies shell writes to .yo-rc.json, unless the user allowed config edits', () => {
  const input = { cwd: project, tool_input: { command: "sed -i 's/maven/gradle/' .yo-rc.json" } };
  assert.match(guardBash(input).deny, /Never set it yourself/);
  process.env.JHIPSTER_AGENT_ALLOW_CONFIG_EDITS = '1';
  try {
    assert.equal(guardBash(input), undefined);
  } finally {
    delete process.env.JHIPSTER_AGENT_ALLOW_CONFIG_EDITS;
  }
});

test('guardBash asks the user before the helper deletes an entity or model removals', () => {
  for (const command of [
    'node "/p/scripts/jh.mjs" remove Category --yes',
    'node jh.mjs apply model.jdl --allow-removals',
    'node jh.mjs apply --allow-removals model.jdl',
    'node jh.mjs export m.jdl && node jh.mjs remove Tag --yes',
    'node jh.mjs remove --yes Product',
    'node jh.mjs remove Product "--yes"',
    'node jh.mjs remove "--yes" Product',
    "bash -c 'node jh.mjs remove Product --yes'",
    'sh -lc "node /p/scripts/jh.mjs apply model.jdl --allow-removals"',
    'bash -c "cd . && node jh.mjs remove Product --yes"',
    'cmd /c "node jh.mjs remove Product --yes"',
    'pwsh -NoProfile -Command "node jh.mjs remove Product --yes"',
    'eval "node /p/scripts/jh.mjs remove Product --yes"',
    "eval 'node /p/scripts/jh.mjs remove Product --yes'",
    'eval -- "node jh.mjs apply model.jdl --allow-removals"',
    'echo $(node /p/scripts/jh.mjs remove Product --yes)',
    'echo "$(node /p/scripts/jh.mjs remove Product --yes)"',
    'echo $(node jh.mjs apply model.jdl --allow-removals)',
    'echo `node /p/scripts/jh.mjs remove Product --yes`',
    'echo "`node /p/scripts/jh.mjs remove Product --yes`"',
    'echo $(echo $(node jh.mjs remove Product --yes))',
    'bash -c \'echo $(node jh.mjs remove Product --yes)\'',
  ]) {
    assert.ok(destructiveHelperRun(command), command);
    assert.ok(guardBash({ cwd: project, tool_input: { command } }).ask, command);
  }
  for (const command of [
    'node jh.mjs remove Category',
    'node jh.mjs remove Category --dry-run',
    'node jh.mjs remove --yes Category --dry-run',
    'node jh.mjs apply model.jdl',
    'node jh.mjs apply model.jdl --dry-run',
    "bash -c 'node jh.mjs remove Category'",
    'grep -c "node jh.mjs remove Category --yes" notes.txt',
    "echo 'node jh.mjs remove Category --yes'",
    'echo "node jh.mjs remove Category --yes"',
    'echo $(grep -c "node jh.mjs remove Category --yes" notes.txt)',
    'echo $(node jh.mjs remove Category --dry-run)',
    "echo '$(node jh.mjs remove Category --yes)'",
  ]) {
    assert.equal(destructiveHelperRun(command), undefined, command);
  }
});

test('guardBash asks before remove --yes in subshells, redirections, nested shells and after escapes or comments', () => {
  for (const command of [
    '(cd app && node jh.mjs remove Foo --yes)',
    '(node jh.mjs remove Foo --yes)',
    '{ node jh.mjs remove Foo --yes; }',
    'node jh.mjs remove Foo --yes>out.txt',
    'node jh.mjs remove Foo --yes 2>&1>out.txt',
    'node jh.mjs remove Foo --yes</dev/null',
    "bash -c -- 'node jh.mjs remove Foo --yes'",
    'sh -c -- "node jh.mjs remove Foo --yes"',
    'sh -c "eval \\"node jh.mjs remove Foo --yes\\""',
    "echo \\'; node jh.mjs remove Foo --yes",
    'echo \\"; node jh.mjs remove Foo --yes',
    "# don't skip the preview\nnode jh.mjs remove Foo --yes",
    "echo done # it's fine\nnode jh.mjs remove Foo --yes",
    '(node jh.mjs apply model.jdl --allow-removals)',
    'node jh.mjs apply model.jdl --allow-removals>out.txt',
  ]) {
    assert.ok(destructiveHelperRun(command), JSON.stringify(command));
    assert.ok(guardBash({ cwd: project, tool_input: { command } }).ask, JSON.stringify(command));
  }
  assert.match(destructiveHelperRun('(cd app && node jh.mjs remove Foo --yes)'), /Deletes the Foo entity/);
  for (const command of [
    '(cd app && node jh.mjs remove Foo --dry-run)',
    '(node jh.mjs remove Foo --yes --dry-run)',
    "bash -c -- 'node jh.mjs remove Foo'",
    'node C:\\p\\scripts\\jh.mjs remove Foo --dry-run',
    'node C:\\p\\scripts\\jh.mjs remove Foo',
  ]) {
    assert.equal(destructiveHelperRun(command), undefined, JSON.stringify(command));
  }
});

test('formatOutput turns ask into each agent approval prompt', () => {
  const claude = formatOutput({ ask: 'Deletes Tag.' }, { event: 'PreToolUse' });
  assert.equal(claude.hookSpecificOutput.permissionDecision, 'ask');
  assert.equal(claude.hookSpecificOutput.permissionDecisionReason, 'Deletes Tag.');
  assert.deepEqual(formatOutput({ ask: 'Deletes Tag.' }, { event: 'beforeShellExecution', format: 'cursor' }), {
    permission: 'ask',
    agent_message: 'Deletes Tag.',
    user_message: 'Deletes Tag.',
  });
});

test('formatOutput writes the Claude Code schema by default', () => {
  assert.deepEqual(formatOutput({ deny: 'no' }, { event: 'PreToolUse' }), {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'no' },
  });
  assert.deepEqual(formatOutput({ block: 'bad' }, { event: 'PostToolUse' }), { decision: 'block', reason: 'bad' });
  assert.deepEqual(formatOutput({ context: 'hi' }, { event: 'SessionStart' }), {
    hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'hi' },
  });
  assert.equal(formatOutput(undefined, { event: 'SessionStart' }), undefined);
});

test('formatOutput writes the Cursor schema', () => {
  assert.deepEqual(formatOutput({ deny: 'no\nmore' }, { event: 'PreToolUse', format: 'cursor' }), {
    permission: 'deny',
    agent_message: 'no\nmore',
    user_message: 'no',
  });
  assert.deepEqual(formatOutput({ block: 'bad' }, { event: 'PostToolUse', format: 'cursor' }), { additional_context: 'bad' });
  assert.deepEqual(formatOutput({ context: 'hi' }, { event: 'SessionStart', format: 'cursor' }), { additional_context: 'hi' });
});
