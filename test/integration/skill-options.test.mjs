// The skills never invent options: every flag a skill passes to `jhipster` must be one the
// installed generator lists in its help. Skipped when no generator is installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findGenerator, runJhipster } from '../../scripts/lib/generator.mjs';

const generator = findGenerator(os.tmpdir());
const skip = generator ? false : 'generator-jhipster is not installed';
const root = path.resolve(import.meta.dirname, '../..');

// Every skill's commands are checked.
const CHECKED = fs.readdirSync(path.join(root, 'skills')).filter(n => fs.existsSync(path.join(root, 'skills', n, 'SKILL.md')));
// `jhipster` subcommands to read the help of; anything else is the default app command.
const COMMANDS = new Set(['describe', 'jdl', 'languages', 'entities', 'entity', 'upgrade', 'ci-cd', 'docker-compose', 'kubernetes', 'export-jdl']);

/** `jhipster ...` commands in a skill's text, as [subcommand, flags]. */
function commandsIn(text) {
  const out = [];
  for (const m of text.matchAll(/(?:^|[`\s])jhipster((?: [^`\n|;&]*)?)/gm)) {
    const words = m[1].trim().split(/\s+/).filter(Boolean);
    const sub = COMMANDS.has(words[0]) ? words[0] : 'app';
    // `--<option>` is a placeholder in the text, not a flag.
    const flags = words.filter(w => w.startsWith('--') && !w.includes('<')).map(w => w.split('=')[0]);
    if (flags.length) out.push([sub, flags]);
  }
  return out;
}

const helpCache = new Map();
function help(sub) {
  if (!helpCache.has(sub)) {
    const run = runJhipster(generator, [sub, '--help'], { cwd: os.tmpdir(), timeoutMs: 120_000 });
    // Options every command accepts are listed by the main help.
    const main = helpCache.get('__main') ?? runJhipster(generator, ['--help'], { cwd: os.tmpdir(), timeoutMs: 120_000 }).output;
    helpCache.set('__main', main);
    helpCache.set(sub, `${run.output}\n${main}`);
  }
  return helpCache.get(sub);
}

for (const skill of CHECKED) {
  test(`the ${skill} skill only passes flags the generator lists`, { skip }, () => {
    const text = fs.readFileSync(path.join(root, 'skills', skill, 'SKILL.md'), 'utf8');
    const commands = commandsIn(text);
        for (const [sub, flags] of commands) {
      for (const flag of flags) {
        const name = flag.replace(/^--(no-)?/, '');
        assert.match(help(sub), new RegExp(`--(\\[no-\\])?${name}\\b`), `jhipster ${sub} ${flag}`);
      }
    }
  });
}
