// Hook handlers, shared by every agent that runs hooks.
//
// Each handler takes the hook input (parsed JSON from stdin) and returns a neutral result:
//   { context: string }          text for the agent (SessionStart, or a warning after a write)
//   { deny: string }             refuse the tool call, with the reason for the agent
//   { ask: string }              have the agent ask the user to approve the tool call
//   { block: string }            after a tool call: report a problem the agent must fix
//   undefined                    nothing to say
// `formatOutput()` turns it into the JSON a given agent expects. Handlers never throw: a broken
// hook must not block the agent.
import fs from 'node:fs';
import path from 'node:path';
import { describeProject, findProjectDir, listEntities } from './project.mjs';
import { findGenerator } from './generator.mjs';
import { validateJdl } from './jdl.mjs';
import { findSecrets } from './secrets.mjs';

const pluginRoot = () =>
  process.env.JHIPSTER_AGENT_HOME ?? process.env.CLAUDE_PLUGIN_ROOT ?? process.env.PLUGIN_ROOT ?? path.resolve(import.meta.dirname, '..', '..');
export const helperCommand = () => `node "${path.join(pluginRoot(), 'scripts', 'jh.mjs')}"`;

/** The working directory of the session, whatever the agent calls it. */
export function inputCwd(input) {
  return input.cwd ?? input.workspace_roots?.[0] ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
}

/** The shell command of a tool call: Bash (Claude Code, Codex), Shell or beforeShellExecution (Cursor). */
export function inputCommand(input) {
  if (typeof input.command === 'string') return input.command;
  const name = input.tool_name ?? '';
  const command = input.tool_input?.command;
  if (typeof command !== 'string') return undefined;
  return name === 'apply_patch' ? undefined : command;
}

/**
 * The files a tool call writes. Claude Code and Cursor give `file_path`; Codex's apply_patch gives
 * the patch text in `command`, with one `*** Add|Update|Delete File: <path>` line per file.
 */
export function inputFiles(input) {
  const ti = input.tool_input ?? {};
  const files = [];
  for (const key of ['file_path', 'path', 'notebook_path']) if (typeof ti[key] === 'string') files.push(ti[key]);
  if (typeof input.file_path === 'string') files.push(input.file_path);
  const patch = input.tool_name === 'apply_patch' ? ti.command ?? ti.input ?? ti.patch : typeof ti.patch === 'string' ? ti.patch : undefined;
  if (typeof patch === 'string') {
    for (const m of patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)) files.push(m[1].trim());
    for (const m of patch.matchAll(/^\*\*\* Move to: (.+)$/gm)) files.push(m[1].trim());
  }
  return [...new Set(files)];
}

/** SessionStart: in a JHipster project, tell the agent what it is and which skills to use. */
export function sessionStart(input) {
  const projectDir = findProjectDir(inputCwd(input));
  if (!projectDir) return undefined;
  const p = describeProject(projectDir);
  const c = p.config;
  const stack = [c.applicationType, c.buildTool, c.databaseType && `${c.databaseType}${c.prodDatabaseType ? `/${c.prodDatabaseType}` : ''}`, c.clientFramework, c.authenticationType]
    .filter(Boolean)
    .join(', ');
  const entities = p.entities.length ? p.entities.join(', ') : 'none yet';
  const blueprints = (c.blueprints ?? []).map(b => (typeof b === 'string' ? b : b.name)).filter(Boolean);
  const lines = [
    `This is a JHipster project: ${p.baseName ?? 'unnamed'} (${stack || 'config unknown'}), generated with JHipster ${p.jhipsterVersion ?? 'unknown'}, at ${projectDir}.`,
    `Entities: ${entities}.`,
    'This summary is enough to tell the user what the project is; for every option, run the helper with `context`.',
    ...(blueprints.length
      ? [`Blueprints: ${blueprints.join(', ')}. They change the generated code and may add or change options: check \`jhipster describe\` and expect file names that differ from a plain JHipster app.`]
      : []),
    'JHipster skills are installed. For any change to entities, relationships, enums or options, use them rather than editing generated code by hand:',
    '- the entities skill to add, change or remove entities and relationships (export, edit, preview, apply only the changed entities; `remove` for an entity);',
    '- the jdl skill to write or check JDL; the upgrade skill to move to a new JHipster version; the setup skill if the jhipster CLI is missing.',
    `The skills' helper command is: ${helperCommand()}`,
    'Edit files with your file edit tool rather than `sed -i`, whose options differ between Linux and macOS.',
    'Before anything that deletes code, columns or data, show the user what goes and wait for their yes. Run builds, tests or extra migrations only when asked.',
    'Never invent a JHipster option: check `jhipster describe --config <name>` or `jhipster <command> --help`. .jhipster/*.json and .yo-rc.json are written by the generator, not by hand.',
    "The project's own CLAUDE.md or AGENTS.md takes precedence over these hints.",
  ];
  return { context: lines.join('\n') };
}

const ENTITY_FILE = /(^|[\\/])\.jhipster[\\/][^\\/]+\.json$/;

/**
 * Whether a .yo-rc.json is the generator's to write. A new one is not: seeding the config of a new
 * application or deployment folder is how JHipster runs without prompts. Nor is the config of a
 * deployment folder (docker-compose, kubernetes), which holds only the deployment answers.
 */
function generatorOwned(file) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'))['generator-jhipster'];
  } catch (error) {
    return error.code !== 'ENOENT';
  }
  return !(config?.deploymentType && !config.baseName && !config.applicationType);
}

/** PreToolUse on file writes: refuse hand edits of the generator's own config files. */
export function guardEdit(input) {
  if (process.env.JHIPSTER_AGENT_ALLOW_CONFIG_EDITS === '1') return undefined;
  const files = inputFiles(input);
  const cwd = inputCwd(input);
  const yoRc = files.find(f => path.basename(f) === '.yo-rc.json' && generatorOwned(path.resolve(cwd, f)));
  const entityFile = files.find(f => ENTITY_FILE.test(f));
  if (!yoRc && !entityFile) return undefined;
  const escape = ESCAPE_HINT;
  const deny = yoRc
    ? `.yo-rc.json is written by the JHipster generator. Change an option with \`jhipster --<option> <value> --force\` (check the name with \`jhipster describe --config <name>\`), or with a JDL application block. ${escape}`
    : `.jhipster/*.json files are written by the JHipster generator from JDL. Change the model in JDL instead: \`${helperCommand()} export model.jdl\`, edit model.jdl, then \`${helperCommand()} apply model.jdl\` (see the entities skill). ${escape}`;
  return { deny };
}

const ESCAPE_HINT =
  'If a hand edit is really needed, ask the user to set JHIPSTER_AGENT_ALLOW_CONFIG_EDITS=1 in the environment they start the agent from. Never set it yourself.';

// Generator-owned paths, as they appear in a shell command (POSIX or PowerShell).
const PROTECTED_PATH = /(^|[\s"'=/\\])(?:\.yo-rc\.json|\.jhipster[\\/][^\s"';&|]*)/i;
const REDIRECT_TO_PROTECTED = /(>{1,2}|\btee\s+(-a\s+)?)\s*["']?[^\s;&|"']*(?:\.yo-rc\.json|\.jhipster[\\/])/i;
const WRITE_VERB =
  /(^|[\s;&|(])(sed\s+(-[^\s]*\s+)*(-i|--in-place)|perl\s+(-[^\s]*\s+)*-[a-z]*i|mv|rm|truncate|set-content|add-content|out-file|clear-content|remove-item|move-item|rename-item|new-item|set-item|clear-item|tee-object|del|erase|sc|ac|ni|ri|mi)\b|writeFile|writeAllText|writeAllLines|writeAllBytes|appendAllText|appendAllLines|\.write\(|open\([^)]*['"][wa]['"]/i;
// cp, install, ln and Copy-Item write their last argument only: copying a protected file elsewhere is a read.
const COPY_TO_PROTECTED =
  /(^|[\s;&|(])(copy-item|cpi|robocopy|xcopy|copy|cp|install|ln)\s.*[\s"'=/\\](?:\.yo-rc\.json|\.jhipster[\\/][^\s"']*)["']?(?:\s+-[^\s]+(?:\s+\S+)?)*\s*$/i;

/** The parts of a command between ;, &&, ||, &, | and newlines, ignoring quoted ones. */
export function shellSegments(command) {
  const parts = [];
  let start = 0;
  let quote;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === quote) quote = undefined;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
    } else if (c === ';' || c === '\n') {
      parts.push(command.slice(start, i));
      start = i + 1;
    } else if (c === '|') {
      parts.push(command.slice(start, i));
      if (command[i + 1] === '|') i++;
      start = i + 1;
    } else if (c === '&') {
      // Keep redirection operators such as 2>&1 and &> together.
      if (command[i - 1] === '>' || command[i - 1] === '<' || command[i + 1] === '>') continue;
      parts.push(command.slice(start, i));
      if (command[i + 1] === '&') i++;
      start = i + 1;
    }
  }
  parts.push(command.slice(start));
  return parts.map(p => p.trim()).filter(Boolean);
}

/** Splits one shell segment into words, removing quotes but keeping path backslashes. */
export function shellTokens(segment) {
  const tokens = [];
  let word = '';
  let quoted = false;
  let quote;
  for (const c of segment) {
    if (quote) {
      if (c === quote) quote = undefined;
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      quoted = true;
    } else if (/\s/.test(c)) {
      if (word || quoted) tokens.push(word);
      word = '';
      quoted = false;
    } else {
      word += c;
    }
  }
  if (word || quoted) tokens.push(word);
  return tokens;
}

const baseName = token => token.split(/[\\/]/).pop() ?? token;
const ungroup = token => (token ?? '').replace(/^[({!]+/, '').replace(/[)}]+$/, '');
const executableName = token => ungroup(baseName(token ?? '')).replace(/\.(?:cmd|exe|bat|ps1)$/i, '').toLowerCase();

// Wrappers that run the rest of the segment as a command, and their options that take a value.
const SHELL_WRAPPERS = new Set(['builtin', 'command', 'env', 'exec', 'ionice', 'nice', 'nohup', 'stdbuf', 'sudo', 'time', 'timeout']);
const WRAPPER_VALUE_OPTIONS = {
  env: new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string']),
  sudo: new Set(['-u', '--user', '-g', '--group', '-p', '--prompt', '-C', '--close-from', '-h', '--host', '-r', '--role', '-t', '--type', '-U', '--other-user', '-T', '--command-timeout']),
  timeout: new Set(['-s', '--signal', '-k', '--kill-after']),
  nice: new Set(['-n', '--adjustment']),
  ionice: new Set(['-c', '--class', '-n', '--classdata', '-p', '--pid', '-P', '--pgid', '-u', '--uid']),
  stdbuf: new Set(['-i', '--input', '-o', '--output', '-e', '--error']),
  exec: new Set(['-a']),
};

function skipWrapperOptions(name, tokens, i) {
  const valueOptions = WRAPPER_VALUE_OPTIONS[name] ?? new Set();
  while (i < tokens.length && tokens[i].startsWith('-') && tokens[i] !== '-') {
    const option = tokens[i++];
    if (option === '--') break;
    if (valueOptions.has(option) && i < tokens.length) i++;
  }
  return i;
}

/** Index of the executable in a segment, skipping shell wrappers and leading variable assignments. */
function commandIndex(tokens) {
  let i = 0;
  for (;;) {
    while (i < tokens.length && /^[({!)}]+$/.test(tokens[i])) i++;
    while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i++;
    const exe = executableName(tokens[i]);
    if (!SHELL_WRAPPERS.has(exe)) return i;
    i = skipWrapperOptions(exe, tokens, i + 1);
    if (exe === 'timeout' && i < tokens.length && !tokens[i].startsWith('-')) i++;
  }
}

/**
 * A shell command that writes .yo-rc.json or .jhipster/*.json, or sets the plugin's escape
 * variable itself. Reads (cat, jq, grep, Get-Content) and git restores are fine.
 */
export function configWrite(command) {
  if (/\bJHIPSTER_AGENT_ALLOW_CONFIG_EDITS\s*=/.test(command)) return 'sets JHIPSTER_AGENT_ALLOW_CONFIG_EDITS itself';
  if (REDIRECT_TO_PROTECTED.test(command)) return 'redirects output into a generator-owned file';
  for (const part of shellSegments(command)) {
    if (!PROTECTED_PATH.test(part)) continue;
    if (/^\s*git\s+(checkout|restore|diff|show|log|status|add)\b/.test(part)) continue;
    if (WRITE_VERB.test(part) || COPY_TO_PROTECTED.test(part)) return 'writes a generator-owned file from the shell';
  }
  return undefined;
}

/**
 * The helper's two commands that delete model or code: `remove <Entity> --yes` and
 * `apply --allow-removals`. They need the user's approval, whatever the agent decided.
 */
const NESTED_SHELLS = new Set(['bash', 'cmd', 'dash', 'fish', 'ksh', 'powershell', 'pwsh', 'sh', 'zsh']);
const NESTED_COMMAND_FLAG = /^(?:-[a-z]*c|-command|\/[ck])$/i;

function destructiveHelperRunAt(command, depth) {
  if (depth > 4) return undefined;
  for (const part of shellSegments(command)) {
    const tokens = shellTokens(part);
    if (NESTED_SHELLS.has(executableName(tokens[commandIndex(tokens)]))) {
      for (let i = commandIndex(tokens) + 1; i < tokens.length - 1; i++) {
        if (!NESTED_COMMAND_FLAG.test(tokens[i])) continue;
        const nested = destructiveHelperRunAt(tokens[i + 1], depth + 1);
        if (nested) return nested;
      }
    }
    const at = tokens.findIndex(t => baseName(t).toLowerCase() === 'jh.mjs');
    if (at === -1) continue;
    const subcommand = tokens[at + 1];
    const rest = tokens.slice(at + 2);
    if (subcommand === 'remove' && rest.includes('--yes') && !rest.includes('--dry-run')) {
      const entity = rest.find(t => !t.startsWith('--')) ?? 'the';
      return `Deletes the ${entity} entity: its generated files, and its entries in .yo-rc.json, master.xml and the cache configuration. Approve only if you asked for this removal and saw the list of files.`;
    }
    if (subcommand === 'apply' && rest.includes('--allow-removals') && !rest.includes('--dry-run')) {
      return 'Applies a JDL that removes fields or relationships: their columns and data go too. Approve only if you asked for these removals.';
    }
  }
  return undefined;
}

export function destructiveHelperRun(command) {
  return destructiveHelperRunAt(command, 0);
}

function segmentRunsJdl(part) {
  const tokens = shellTokens(part);
  let i = commandIndex(tokens);
  const exe = executableName(tokens[i]);
  if (exe === 'npx') {
    i++;
    while (i < tokens.length && tokens[i].startsWith('-')) i++;
    const pkg = executableName(tokens[i]);
    if (pkg !== 'jhipster' && pkg !== 'generator-jhipster') return false;
    i++;
  } else if (exe === 'jhipster' || exe === 'generator-jhipster') {
    i++;
  } else {
    return false;
  }
  while (i < tokens.length && tokens[i].startsWith('-')) i++;
  const subcommand = ungroup(tokens[i]);
  return subcommand === 'jdl' || subcommand === 'import-jdl';
}

function segmentRunsFullJdl(part) {
  if (!segmentRunsJdl(part)) return false;
  const tokens = shellTokens(part);
  return !tokens.includes('--json-only') && !tokens.some(t => /^JHIPSTER_AGENT_FULL=1$/.test(t));
}

/**
 * PreToolUse on shell commands: `jhipster jdl` on a project that already has entities
 * regenerates, with --force, every entity in the file. Send the agent to the selective apply.
 */
export function guardBash(input) {
  const command = inputCommand(input);
  if (typeof command !== 'string') return undefined;
  const write = process.env.JHIPSTER_AGENT_ALLOW_CONFIG_EDITS === '1' ? undefined : configWrite(command);
  if (write) {
    return {
      deny: [
        `This command ${write}. .yo-rc.json and .jhipster/*.json are written by the JHipster generator, and the user's protection covers shell commands too.`,
        `Change an option with \`jhipster --<option> <value> --force\`, the model with \`${helperCommand()} export\` + edit + \`apply\`, and remove an entity with \`${helperCommand()} remove <Entity>\`.`,
        ESCAPE_HINT,
      ].join('\n'),
    };
  }
  const destructive = destructiveHelperRun(command);
  if (destructive) return { ask: destructive };
  if (!shellSegments(command).some(segmentRunsFullJdl)) return undefined;
  const projectDir = findProjectDir(inputCwd(input));
  if (!projectDir || listEntities(projectDir).length === 0) return undefined;
  const deny = [
    `This project already has entities (${listEntities(projectDir).join(', ')}). \`jhipster jdl\` would regenerate, with --force, every entity in the JDL, overwriting custom code in all of them.`,
    `Use \`${helperCommand()} apply <file>.jdl\` instead: it updates .jhipster/ and regenerates only the entities that changed. Add --dry-run first to list the files it would touch.`,
    'To regenerate everything on purpose (for example to change application options through an application block), prefix the command with JHIPSTER_AGENT_FULL=1.',
  ].join('\n');
  return { deny };
}

/** PostToolUse on file writes: validate written .jdl files and report errors to the agent. */
export async function validateJdlFile(input) {
  const cwd = inputCwd(input);
  const reports = [];
  let failed = false;
  for (const file of inputFiles(input).filter(f => f.endsWith('.jdl'))) {
    const full = path.resolve(cwd, file);
    if (!fs.existsSync(full)) continue;
    const projectDir = findProjectDir(path.dirname(full));
    const generator = findGenerator(projectDir ?? path.dirname(full));
    if (!generator) continue;
    const content = fs.readFileSync(full, 'utf8');
    const result = await validateJdl(content, { projectDir, generator });
    const secrets = findSecrets(content);
    if (secrets.length) {
      result.warnings.push(
        `It contains secrets (${secrets.join(', ')}): remove those lines before sharing or committing it. \`${helperCommand()} export\` writes the model without them.`,
      );
    }
    const warnings = result.warnings.length ? `\nWarnings:\n${result.warnings.join('\n')}` : '';
    if (result.ok === false) {
      failed = true;
      reports.push(`JDL check failed for ${file} (generator-jhipster ${generator.version}):\n${result.errors.join('\n')}${warnings}`);
    } else if (warnings) {
      reports.push(`JDL check passed for ${file} with warnings:\n${result.warnings.join('\n')}`);
    }
  }
  if (!reports.length) return undefined;
  return failed ? { block: reports.join('\n\n') } : { context: reports.join('\n\n') };
}

/**
 * Turns a neutral result into the output an agent expects.
 * - `claude` (default): Claude Code, Codex and other hosts that use Claude Code's hook schema.
 * - `cursor`: Cursor's hook schema (camelCase events, `permission`, `additional_context`).
 */
export function formatOutput(result, { event, format = 'claude' }) {
  if (!result) return undefined;
  if (format === 'cursor') {
    if (result.deny) return { permission: 'deny', agent_message: result.deny, user_message: firstLine(result.deny) };
    if (result.ask) return { permission: 'ask', agent_message: result.ask, user_message: result.ask };
    const text = result.block ?? result.context;
    return text ? { additional_context: text } : undefined;
  }
  if (result.deny) {
    return { hookSpecificOutput: { hookEventName: event, permissionDecision: 'deny', permissionDecisionReason: result.deny } };
  }
  if (result.ask) {
    return { hookSpecificOutput: { hookEventName: event, permissionDecision: 'ask', permissionDecisionReason: result.ask } };
  }
  if (result.block) return { decision: 'block', reason: result.block };
  if (result.context) return { hookSpecificOutput: { hookEventName: event, additionalContext: result.context } };
  return undefined;
}

function firstLine(text) {
  return text.split('\n')[0];
}

export const HOOKS = {
  'session-start': { handler: sessionStart, event: 'SessionStart' },
  'guard-edit': { handler: guardEdit, event: 'PreToolUse' },
  'guard-bash': { handler: guardBash, event: 'PreToolUse' },
  'validate-jdl': { handler: validateJdlFile, event: 'PostToolUse' },
};
