// Finds the generator-jhipster install a project uses and runs its CLI without a shell.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PKG = 'generator-jhipster';

function readPackage(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    if (pkg.name !== PKG) return undefined;
    // dist/ holds a copy of package.json; only at the package root does the bin path resolve.
    const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.jhipster;
    return bin && fs.existsSync(path.join(dir, bin)) ? pkg : undefined;
  } catch {
    return undefined;
  }
}

function fromRoot(root, source) {
  const pkg = readPackage(root);
  if (!pkg) return undefined;
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.jhipster;
  const jdlExport = pkg.exports?.['./jdl'];
  const jdlFile = typeof jdlExport === 'string' ? jdlExport : jdlExport?.default;
  const found = {
    root,
    source,
    version: pkg.version,
    bin: bin ? path.join(root, bin) : undefined,
    jdlEntry: typeof jdlFile === 'string' ? path.join(root, jdlFile) : undefined,
  };
  // A package whose entry points lead out of its own folder is not a generator install.
  for (const key of ['bin', 'jdlEntry']) {
    if (found[key] && !isInside(found[key], root)) return undefined;
  }
  return found;
}

const realpath = p => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
};

/** Whether `child` is `parent` or inside it, comparing real paths (links resolved). */
export function isInside(child, parent) {
  const sameCase = s => (process.platform === 'win32' || process.platform === 'darwin' ? s.toLowerCase() : s);
  const rel = path.relative(sameCase(realpath(parent)), sameCase(realpath(child)));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Resolves generator-jhipster the way the global `jhipster` binary does: the project's own
 * node_modules first (JHipster apps list it in devDependencies), then the `jhipster` on PATH.
 * Set JHIPSTER_AGENT_GENERATOR to a generator-jhipster folder to force one.
 *
 * With `untrusted` (a list of folders, such as the session's working directory and the project),
 * nothing inside those folders is used: no node_modules walk, no PATH entry, link or forced folder
 * that resolves inside them. Hooks run without asking the user, so they must never load code from
 * the workspace; a command the agent runs, which the user can refuse, may.
 */
export function findGenerator(startDir = process.cwd(), env = process.env, { untrusted } = {}) {
  const roots = (untrusted ?? []).filter(Boolean);
  const trusted = found => (found && !roots.some(r => isInside(found.root, r)) ? found : undefined);
  if (env.JHIPSTER_AGENT_GENERATOR) {
    const forced = trusted(fromRoot(path.resolve(env.JHIPSTER_AGENT_GENERATOR), 'env'));
    if (forced) return forced;
  }
  let dir = path.resolve(startDir);
  for (;;) {
    if (untrusted) break;
    const local = fromRoot(path.join(dir, 'node_modules', PKG), 'local');
    if (local) return local;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const names = process.platform === 'win32' ? ['jhipster.cmd', 'jhipster.ps1', 'jhipster'] : ['jhipster'];
  for (const p of (env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    if (roots.some(r => isInside(p, r))) continue;
    for (const name of names) {
      const candidate = path.join(p, name);
      if (!fs.existsSync(candidate)) continue;
      let real;
      try {
        real = fs.realpathSync(candidate);
      } catch {
        continue;
      }
      // npm on Windows writes a .cmd shim; its package sits in node_modules beside it.
      const guesses = [path.dirname(real), path.join(p, 'node_modules', PKG)];
      for (let d of guesses) {
        for (;;) {
          const found = trusted(fromRoot(d, 'global'));
          if (found) return found;
          const parent = path.dirname(d);
          if (parent === d) break;
          d = parent;
        }
      }
    }
  }
  return undefined;
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
export const stripAnsi = s => s.replace(ANSI, '');

/**
 * Runs `jhipster <args>` with the resolved generator. Never interactive: stdin is closed and
 * CI=true, so a question fails at once instead of hanging.
 */
export function runJhipster(generator, args, { cwd, timeoutMs = 15 * 60 * 1000 } = {}) {
  if (!generator?.bin) throw new Error('generator-jhipster was not found. Run the setup skill.');
  const res = spawnSync(process.execPath, [generator.bin, ...args], {
    cwd,
    env: { ...process.env, CI: 'true', FORCE_COLOR: '0', NO_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs,
    shell: false,
  });
  const output = stripAnsi(`${res.stdout ?? ''}${res.stderr ?? ''}`);
  return {
    args,
    // A run killed by a signal (Ctrl-C, a timeout) has no status: it failed, it did not succeed.
    code: res.status ?? 1,
    signal: res.signal ?? undefined,
    error: res.error?.message,
    output,
    files: parseFileActions(output),
    problems: output
      .split('\n')
      .map(l => l.trim())
      .filter(l => /^(ERROR!|Error:|WARNING!)/.test(l))
      // Expected with --skip-git or outside a repository; not something the agent should act on.
      .filter(l => !l.includes('could not be committed to Git')),
  };
}

/** Extracts the `create foo`, `force bar` ... lines the generator prints for every file. */
export function parseFileActions(output) {
  const files = [];
  for (const line of output.split('\n')) {
    const m = /^\s+(create|force|conflict|identical|skip|delete|remove)\s+(\S.*)$/.exec(line);
    if (m) files.push({ action: m[1], file: m[2].trim() });
  }
  return files;
}

/** The last lines of a run's output, for an error report. */
export function tail(output, lines = 30) {
  return output.split('\n').filter(l => l.trim()).slice(-lines).join('\n');
}
