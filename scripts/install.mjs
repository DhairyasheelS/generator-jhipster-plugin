#!/usr/bin/env node
// Installs the JHipster skills (and, where the agent supports them, the hooks) for coding agents
// that are not using the plugin package. No dependencies.
//
//   node scripts/install.mjs [--agent <name,...>|all] [--global] [--project <dir>] [--hooks]
//                            [--home <dir>] [--uninstall] [--dry-run] [--list]
//
// 1. The helper (scripts/) is copied to a stable home, ~/.jhipster-agent-plugin by default,
//    so skills and hooks keep working after this checkout or the npx cache is gone.
// 2. Each skill is copied to the agent's skills folder as jhipster-<name>, with the helper's
//    absolute path written into it.
// 3. With --hooks, the hooks are merged into the agent's hook config (Codex and Cursor).
// Every file it writes is marked, so --uninstall removes only what it installed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = path.resolve(import.meta.dirname, '..');
const MARKER = '.generator-jhipster-plugin';
const PREFIX = 'jhipster-';
const HOOK_TAG = 'jh.mjs" hook ';

/**
 * Where each agent looks for skills and hooks. `~` is the user's home. Agents that read the
 * shared `.agents/skills` folder use it, so one copy serves all of them.
 */
export const AGENTS = {
  agents: {
    label: 'Shared .agents/skills folder (Codex, Cursor, GitHub Copilot, Windsurf, OpenCode, Antigravity and other agents that read it)',
    skills: { project: '.agents/skills', global: '~/.agents/skills' },
  },
  claude: { label: 'Claude Code (prefer the plugin: /plugin install)', skills: { project: '.claude/skills', global: '~/.claude/skills' } },
  codex: {
    label: 'Codex',
    skills: { project: '.agents/skills', global: '~/.agents/skills' },
    hooks: { project: '.codex/hooks.json', global: '~/.codex/hooks.json', format: 'claude' },
  },
  copilot: { label: 'GitHub Copilot (CLI, cloud agent, VS Code)', skills: { project: '.github/skills', global: '~/.copilot/skills' } },
  cursor: {
    label: 'Cursor',
    skills: { project: '.cursor/skills', global: '~/.cursor/skills' },
    hooks: { project: '.cursor/hooks.json', global: '~/.cursor/hooks.json', format: 'cursor' },
  },
  opencode: { label: 'OpenCode', skills: { project: '.opencode/skills', global: '~/.config/opencode/skills' } },
  windsurf: { label: 'Windsurf', skills: { project: '.agents/skills', global: '~/.agents/skills' } },
  antigravity: { label: 'Antigravity (formerly Gemini CLI)', skills: { project: '.agents/skills', global: '~/.gemini/config/skills' } },
  kiro: { label: 'Kiro', skills: { project: '.kiro/skills', global: '~/.kiro/skills' } },
};

export function parseArgs(argv) {
  const opts = { agents: ['agents'], agentsSpecified: false, global: false, project: process.cwd(), hooks: false, uninstall: false, dryRun: false, list: false, home: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--agent' || a === '-a') {
      opts.agents = value().split(',').map(s => s.trim()).filter(Boolean);
      opts.agentsSpecified = true;
    } else if (a.startsWith('--agent=')) {
      opts.agents = a.slice(8).split(',').filter(Boolean);
      opts.agentsSpecified = true;
    } else if (a === '--global' || a === '-g') opts.global = true;
    else if (a === '--project') opts.project = path.resolve(value());
    else if (a === '--home') opts.home = path.resolve(value());
    else if (a === '--hooks') opts.hooks = true;
    else if (a === '--uninstall') opts.uninstall = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--list') opts.list = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`unknown argument ${a}`);
  }
  if (opts.agents.includes('all')) opts.agents = Object.keys(AGENTS);
  if (opts.uninstall && !opts.agentsSpecified) opts.agents = Object.keys(AGENTS);
  for (const name of opts.agents) if (!AGENTS[name]) throw new Error(`unknown agent "${name}". Known: ${Object.keys(AGENTS).join(', ')}, all`);
  return opts;
}

function resolvePath(p, { project, homeDir }) {
  if (p.startsWith('~/')) return path.join(homeDir, p.slice(2));
  return path.join(project, p);
}

/** Plans and performs the install. Returns the list of actions, as text, for the report. */
export function install(opts, { homeDir = os.homedir(), source = SOURCE, warn = message => process.stderr.write(`${message}\n`) } = {}) {
  const actions = [];
  const touched = new Set();
  const cleaned = new Set();
  const write = (file, content) => {
    actions.push(`write ${file}`);
    if (opts.dryRun) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  const remove = target => {
    actions.push(`remove ${target}`);
    if (!opts.dryRun) fs.rmSync(target, { recursive: true, force: true });
  };
  const where = { project: opts.project, homeDir };
  const scope = opts.global ? 'global' : 'project';
  const home = opts.home ?? process.env.JHIPSTER_AGENT_HOME ?? path.join(homeDir, '.jhipster-agent-plugin');
  const helper = `node "${path.join(home, 'scripts', 'jh.mjs')}"`;
  const version = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8')).version;
  const skillNames = fs.readdirSync(path.join(source, 'skills')).filter(n => fs.existsSync(path.join(source, 'skills', n, 'SKILL.md')));

  // Hook configs are read before anything changes, so a file that cannot be parsed stops an
  // install before it starts, and is skipped by an uninstall that still removes everything else.
  const hookFiles = new Map();
  const unparsedHookFiles = new Set();
  if (opts.hooks || opts.uninstall) {
    for (const agent of opts.agents) {
      const spec = AGENTS[agent].hooks;
      if (!spec) continue;
      const file = resolvePath(spec[scope], where);
      if (hookFiles.has(file) || unparsedHookFiles.has(file) || !fs.existsSync(file)) continue;
      const text = fs.readFileSync(file, 'utf8');
      try {
        hookFiles.set(file, JSON.parse(text));
      } catch (error) {
        if (!opts.uninstall) throw new Error(`${file} is not valid JSON (${error.message}); fix it before installing hooks`, { cause: error });
        unparsedHookFiles.add(file);
        actions.push(`skip ${file}: not valid JSON`);
        warn(`warning: skipped ${file}: it is not valid JSON (${error.message}). The JHipster hooks in it, if any, were not removed; delete the entries that run jh.mjs by hand.`);
      }
    }
  }

  // 1. The helper's home.
  if (!opts.uninstall && path.resolve(home) !== path.resolve(source)) {
    for (const rel of listFiles(path.join(source, 'scripts'))) {
      write(path.join(home, 'scripts', rel), fs.readFileSync(path.join(source, 'scripts', rel)));
    }
    for (const f of ['package.json', 'LICENSE']) write(path.join(home, f), fs.readFileSync(path.join(source, f)));
    write(path.join(home, MARKER), `${version}\n`);
  }

  // 2. Skills, once per distinct folder.
  const skillDirs = [...new Set(opts.agents.map(a => resolvePath(AGENTS[a].skills[scope], where)))];
  for (const dir of skillDirs) {
    for (const name of skillNames) {
      const dest = path.join(dir, PREFIX + name);
      const ours = fs.existsSync(path.join(dest, MARKER));
      if (fs.existsSync(dest) && !ours) {
        actions.push(`skip ${dest}: exists and was not installed by this plugin`);
        continue;
      }
      if (ours) {
        remove(dest);
        if (opts.uninstall) cleaned.add(dest);
      }
      if (opts.uninstall) continue;
      for (const rel of listFiles(path.join(source, 'skills', name))) {
        let content = fs.readFileSync(path.join(source, 'skills', name, rel));
        if (rel.endsWith('.md')) content = adaptSkillText(content.toString('utf8'), { home, skillNames });
        write(path.join(dest, rel), content);
      }
      write(path.join(dest, MARKER), `${version}\n`);
      touched.add(dest);
    }
  }

  // 3. Hooks.
  if (opts.hooks || opts.uninstall) {
    for (const agent of opts.agents) {
      const spec = AGENTS[agent].hooks;
      if (!spec) {
        if (opts.hooks) actions.push(`skip hooks for ${agent}: not supported by this installer (skills only)`);
        continue;
      }
      const file = resolvePath(spec[scope], where);
      if (unparsedHookFiles.has(file)) continue;
      const current = hookFiles.get(file);
      // Uninstall rewrites a hook config only when it holds one of our entries.
      if (opts.uninstall && !hasOurHooks(current)) continue;
      const cleanedConfig = removeOurHooks(current ?? {});
      const next = opts.uninstall ? cleanedConfig : addHooks(cleanedConfig, { helper, format: spec.format });
      write(file, `${JSON.stringify(next, null, 2)}\n`);
      if (opts.uninstall) cleaned.add(file);
      else if (opts.hooks) touched.add(file);
    }
  }

  // 4. The helper home is shared by every agent and project that installed it. Keep track of
  //    owners, and remove the home only when no artifact still references it.
  if (opts.uninstall) {
    const registryState = readRegistry(home);
    const registry = registryState.targets;
    for (const target of cleaned) registry.delete(target);
    // A hook config that was skipped but may still run our hooks keeps the helper they call.
    const skippedOurs = [...unparsedHookFiles].filter(file => /jh\.mjs\\?" hook /.test(fs.readFileSync(file, 'utf8')));
    const remainingRegistry = [...registry].filter(target => pathReferencesHome(target, home) || skippedOurs.includes(target));
    const remainingDiscovered = discoveredReferences({ home, project: opts.project, homeDir }).filter(target => !cleaned.has(target));
    const remaining = new Set([...remainingRegistry, ...remainingDiscovered, ...skippedOurs]);
    if (!opts.dryRun && registryState.known && fs.existsSync(path.join(home, MARKER))) writeRegistry(home, new Set(remainingRegistry));
    // Without a complete registry, another project may still use this helper. Keep it rather than
    // guess from the current project and global skill folders alone.
    if (remaining.size === 0 && registryState.known && !opts.home && fs.existsSync(path.join(home, MARKER))) remove(home);
  } else if (touched.size && !opts.dryRun) {
    const registry = readRegistry(home).targets;
    for (const target of touched) registry.add(target);
    writeRegistry(home, registry);
  }
  return actions;
}

function registryPath(home) {
  return path.join(home, '.installations.json');
}

function readRegistry(home) {
  try {
    const data = JSON.parse(fs.readFileSync(registryPath(home), 'utf8'));
    if (!Array.isArray(data)) return { known: false, targets: new Set() };
    return { known: true, targets: new Set(data.filter(p => typeof p === 'string')) };
  } catch {
    return { known: false, targets: new Set() };
  }
}

function writeRegistry(home, targets) {
  if (!fs.existsSync(path.join(home, MARKER))) return;
  fs.writeFileSync(registryPath(home), `${JSON.stringify([...targets].sort(), null, 2)}\n`);
}

function hookFileReferencesHome(file, home) {
  if (!fs.existsSync(file)) return false;
  try {
    const config = JSON.parse(fs.readFileSync(file, 'utf8'));
    const candidates = [home, path.resolve(home), home.split(path.sep).join('/'), path.join(home, 'scripts', 'jh.mjs')];
    for (const groups of Object.values(config?.hooks ?? {})) {
      if (!Array.isArray(groups)) continue;
      for (const group of groups) {
        const entries = Array.isArray(group?.hooks) ? group.hooks : [group];
        for (const entry of entries) {
          if (isOurs(entry) && candidates.some(c => entry.command.includes(c))) return true;
        }
      }
    }
  } catch {
    // An unreadable hook file is not evidence that the helper is still referenced.
  }
  return false;
}

function pathReferencesHome(target, home) {
  try {
    const stat = fs.statSync(target);
    if (stat.isDirectory()) return fs.existsSync(path.join(target, MARKER));
    if (stat.isFile()) return hookFileReferencesHome(target, home);
  } catch {
    // A missing artifact no longer references the helper.
  }
  return false;
}

function discoveredReferences({ home, project, homeDir }) {
  const refs = new Set();
  const where = { project, homeDir };
  for (const spec of Object.values(AGENTS)) {
    for (const scope of ['project', 'global']) {
      const dir = resolvePath(spec.skills[scope], where);
      if (fs.existsSync(dir)) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (!entry.isDirectory() || !entry.name.startsWith(PREFIX)) continue;
          const target = path.join(dir, entry.name);
          if (fs.existsSync(path.join(target, MARKER))) refs.add(target);
        }
      }
      if (spec.hooks) {
        const file = resolvePath(spec.hooks[scope], where);
        if (hookFileReferencesHome(file, home)) refs.add(file);
      }
    }
  }
  return [...refs];
}

/** Skill text for a copy: prefixed names, absolute helper path. */
export function adaptSkillText(text, { home, skillNames }) {
  let out = text.replaceAll('${CLAUDE_PLUGIN_ROOT}', home.split(path.sep).join('/'));
  out = out.replace(/^name:\s*(\S+)\s*$/m, (_, n) => `name: ${PREFIX}${n}`);
  const names = skillNames.map(n => n.replace(/[-]/g, '\\-')).join('|');
  out = out.replace(new RegExp(`\`(${names})\` skill`, 'g'), (_, n) => `\`${PREFIX}${n}\` skill`);
  return out;
}

function isOurs(entry) {
  return typeof entry?.command === 'string' && entry.command.includes(HOOK_TAG);
}

/** Whether a hook config holds at least one entry this installer added, in either schema. */
export function hasOurHooks(config) {
  for (const groups of Object.values(config?.hooks ?? {})) {
    if (!Array.isArray(groups)) continue;
    for (const g of groups) {
      if (Array.isArray(g?.hooks) ? g.hooks.some(isOurs) : isOurs(g)) return true;
    }
  }
  return false;
}

/** Removes the hook entries this installer added, in either schema, keeping everything else. */
export function removeOurHooks(config) {
  const out = structuredClone(config);
  for (const [event, groups] of Object.entries(out.hooks ?? {})) {
    if (!Array.isArray(groups)) continue;
    const kept = groups
      .map(g => (Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter(h => !isOurs(h)) } : g))
      .filter(g => (Array.isArray(g.hooks) ? g.hooks.length > 0 : !isOurs(g)));
    if (kept.length) out.hooks[event] = kept;
    else delete out.hooks[event];
  }
  return out;
}

/** Adds this plugin's hooks to an agent hook config. */
export function addHooks(config, { helper, format }) {
  const out = structuredClone(config);
  out.hooks ??= {};
  const cmd = (name, extra = '') => `${helper} hook ${name}${extra}`;
  const add = (event, entry) => (out.hooks[event] ??= []).push(entry);
  if (format === 'cursor') {
    out.version ??= 1;
    const f = ' --format cursor';
    add('sessionStart', { command: cmd('session-start', f) });
    add('preToolUse', { matcher: 'Write', command: cmd('guard-edit', f) });
    add('beforeShellExecution', { command: cmd('guard-bash', f) });
    add('afterShellExecution', { command: cmd('check-bash', f) });
    add('postToolUse', { matcher: 'Write', command: cmd('validate-jdl', f) });
    return out;
  }
  const group = (matcher, name, timeout = 10) => ({ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command: cmd(name), timeout }] });
  add('SessionStart', group(undefined, 'session-start'));
  add('PreToolUse', group('Edit|Write|MultiEdit|apply_patch', 'guard-edit'));
  add('PreToolUse', group('Bash|PowerShell', 'guard-bash'));
  add('PostToolUse', group('Edit|Write|MultiEdit|apply_patch', 'validate-jdl', 30));
  add('PostToolUse', group('Bash', 'check-bash'));
  return out;
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(full, base));
    else if (e.isFile()) out.push(path.relative(base, full));
  }
  return out;
}

const HELP = `Install the JHipster skills for coding agents.

Usage: node scripts/install.mjs [options]

  --agent <names>   comma-separated agents, or "all" (default: agents; with --uninstall: all)
  --global          install for the user (default: the project in --project)
  --project <dir>   project folder (default: current folder)
  --hooks           also install hooks, for agents that support them here (codex, cursor)
  --home <dir>      where the helper is kept (default: ~/.jhipster-agent-plugin)
  --uninstall       remove what this installer added (all agents unless --agent is given)
  --dry-run         print what would change, change nothing
  --list            list the agents and their folders
`;

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${HELP}`);
    return 2;
  }
  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (opts.list) {
    for (const [name, a] of Object.entries(AGENTS)) {
      process.stdout.write(`${name.padEnd(12)} ${a.label}\n${''.padEnd(12)} skills: ${a.skills.project} | ${a.skills.global}${a.hooks ? `\n${''.padEnd(12)} hooks:  ${a.hooks.project} | ${a.hooks.global}` : ''}\n`);
    }
    return 0;
  }
  const actions = install(opts);
  process.stdout.write(`${opts.dryRun ? 'Would' : 'Did'}:\n${actions.map(a => `  ${a}`).join('\n')}\n`);
  if (!opts.uninstall && !opts.dryRun) {
    process.stdout.write('\nRestart the agent (or start a new session) to load the skills. Check the setup with the jhipster-setup skill.\n');
  }
  return 0;
}

const invokedDirectly = (() => {
  try {
    return fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();
if (invokedDirectly) {
  main().then(code => (process.exitCode = code));
}
