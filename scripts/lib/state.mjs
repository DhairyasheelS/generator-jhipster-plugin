// Small per-project state shared between the hooks and the helper CLI, kept outside the project in
// the user's cache folder: one folder per project, named after a hash of its real path.
//
// - `hooks-active`: touched by the shell guard on every command it sees in the project. When it is
//   fresh, the plugin's hooks are running for this agent, so the helper can count on them.
// - `ticket-*.json`: one-time approvals. The shell guard writes one when it recognizes a
//   destructive helper command and asks the user to approve it; the helper takes it before acting.
//   A command the guard did not recognize (through a variable, an alias, eval or a script) has no
//   ticket, so the helper refuses it instead of running it unapproved.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** How long the hooks count as active after the shell guard last ran. */
export const HOOKS_ACTIVE_MS = 30 * 60 * 1000;
/** How long a ticket stays valid: time for the user to read the approval prompt. */
export const TICKET_MS = 15 * 60 * 1000;

/** The cache folder. JHIPSTER_AGENT_STATE_DIR moves it (tests); the shell guard refuses commands that set it. */
export function stateRoot(env = process.env) {
  return env.JHIPSTER_AGENT_STATE_DIR ?? path.join(os.homedir(), '.cache', 'jhipster-agent-plugin');
}

function projectState(projectDir, { create = false } = {}) {
  let real;
  try {
    real = fs.realpathSync.native(projectDir);
  } catch {
    real = path.resolve(projectDir);
  }
  if (process.platform === 'win32' || process.platform === 'darwin') real = real.toLowerCase();
  const dir = path.join(stateRoot(), crypto.createHash('sha256').update(real).digest('hex').slice(0, 24));
  if (create) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/** Records that the plugin's hooks just ran for this project. */
export function markHooksActive(projectDir, now = Date.now()) {
  const file = path.join(projectState(projectDir, { create: true }), 'hooks-active');
  fs.writeFileSync(file, String(now));
}

/** Whether the plugin's hooks ran for this project recently. */
export function hooksActive(projectDir, now = Date.now()) {
  try {
    const at = Number(fs.readFileSync(path.join(projectState(projectDir), 'hooks-active'), 'utf8'));
    return Number.isFinite(at) && now - at < HOOKS_ACTIVE_MS;
  } catch {
    return false;
  }
}

/** Writes a one-time approval for `action` ('remove' or 'allow-removals') on `target` ('*' for any). */
export function issueTicket(projectDir, { action, target = '*' }, now = Date.now()) {
  const dir = projectState(projectDir, { create: true });
  const file = path.join(dir, `ticket-${now}-${crypto.randomBytes(6).toString('hex')}.json`);
  fs.writeFileSync(file, JSON.stringify({ action, target, created: now }), { mode: 0o600 });
  return file;
}

/** Takes (and deletes) a valid ticket for `action` on `target`. Expired tickets are deleted too. */
export function takeTicket(projectDir, { action, target }, now = Date.now()) {
  const dir = projectState(projectDir);
  let names;
  try {
    names = fs.readdirSync(dir).filter(n => n.startsWith('ticket-') && n.endsWith('.json')).sort();
  } catch {
    return false;
  }
  let taken = false;
  for (const name of names) {
    const file = path.join(dir, name);
    let ticket;
    try {
      ticket = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      fs.rmSync(file, { force: true });
      continue;
    }
    if (!(now - ticket.created < TICKET_MS && ticket.created <= now)) {
      fs.rmSync(file, { force: true });
      continue;
    }
    if (taken || ticket.action !== action || (ticket.target !== '*' && ticket.target !== target)) continue;
    // Deleting first makes the ticket single-use, even with two runs at once.
    try {
      fs.rmSync(file);
      taken = true;
    } catch {
      // Another run took it.
    }
  }
  return taken;
}

/** Saves a JSON value under `name` for this project (for example a snapshot taken before a command). */
export function saveState(projectDir, name, value, now = Date.now()) {
  const dir = projectState(projectDir, { create: true });
  // Snapshots of commands whose after-hook never ran (an agent without one) are dropped after an hour.
  for (const old of fs.readdirSync(dir).filter(n => n.startsWith('snapshot-'))) {
    try {
      if (now - fs.statSync(path.join(dir, old)).mtimeMs > 60 * 60 * 1000) fs.rmSync(path.join(dir, old), { force: true });
    } catch {
      // Gone already.
    }
  }
  fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(value), { mode: 0o600 });
}

/** Reads and deletes a value saved with saveState, or returns undefined. */
export function takeState(projectDir, name) {
  const file = path.join(projectState(projectDir), `${name}.json`);
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.rmSync(file, { force: true });
    return value;
  } catch {
    return undefined;
  }
}
