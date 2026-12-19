// The after-hook reads the output of a real `jhipster jdl` run that regenerates existing entities.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findGenerator, runJhipster } from '../../scripts/lib/generator.mjs';
import { checkBash, guardBash } from '../../scripts/lib/hooks.mjs';

const generator = findGenerator(os.tmpdir());
const skip = generator ? false : 'generator-jhipster is not installed';
const APP = `application {
  config { baseName shop, applicationType monolith, packageName com.example.shop, databaseType sql,
    prodDatabaseType postgresql, buildTool maven, clientFramework angular, testFrameworks [] }
  entities *
}
entity Product { name String required }
entity Category { label String required }
`;

let dir;
let state;
after(() => {
  delete process.env.JHIPSTER_AGENT_STATE_DIR;
  for (const d of [dir, state]) if (d) fs.rmSync(d, { recursive: true, force: true });
});

test('a second full jhipster jdl run is reported as overwriting both entities', { skip }, () => {
  state = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-regen-state-'));
  process.env.JHIPSTER_AGENT_STATE_DIR = state;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-regen-'));
  fs.writeFileSync(path.join(dir, 'app.jdl'), APP);
  const args = ['jdl', 'app.jdl', '--force', '--skip-git', '--skip-install'];
  assert.equal(runJhipster(generator, args, { cwd: dir }).code, 0);
  // As if the agent had hidden the command from the guard, which then let it through.
  const input = { cwd: dir, tool_use_id: 'toolu_it', tool_input: { command: 'J=jhipster; $J jdl app.jdl --force' } };
  assert.equal(guardBash(input)?.deny, undefined);
  const run = runJhipster(generator, args, { cwd: dir });
  assert.equal(run.code, 0);
  const out = checkBash({ ...input, tool_response: { stdout: run.output, stderr: '' } });
  assert.match(out?.block ?? '', /regenerated 2 entities with --force \(Category, Product\)/);
});
