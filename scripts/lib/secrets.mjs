// Keeps secrets out of JDL files. `jhipster export-jdl` copies the application's config,
// including jwtSecretKey, into the JDL it writes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { runJhipster, tail } from './generator.mjs';
import { topLevelBlocks } from './jdl.mjs';

/** Config keys whose value is a secret. Matched inside `application { config { … } }` only. */
export const SECRET_KEY = /^(jwtSecretKey|rememberMeKey|[A-Za-z]*(?:Secret|Password|Token)[A-Za-z]*)$/;

function skipLineComment(text, i) {
  const end = text.indexOf('\n', i + 2);
  return end === -1 ? text.length : end;
}

function skipBlockComment(text, i) {
  const end = text.indexOf('*/', i + 2);
  return end === -1 ? text.length : end + 2;
}

function skipQuoted(text, i) {
  const quote = text[i];
  let j = i + 1;
  while (j < text.length) {
    if (text[j] === '\\') j += 2;
    else if (text[j] === quote) return j + 1;
    else j++;
  }
  return text.length;
}

function skipTrivia(text, i, end = text.length) {
  while (i < end) {
    const c = text[i];
    if (/\s/.test(c)) i++;
    else if (c === '/' && text[i + 1] === '/') i = Math.max(i + 2, skipLineComment(text, i));
    else if (c === '/' && text[i + 1] === '*') i = skipBlockComment(text, i);
    else break;
  }
  return i;
}

function findClosingBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; ) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      i = Math.max(i + 2, skipLineComment(text, i));
    } else if (c === '/' && text[i + 1] === '*') {
      i = skipBlockComment(text, i);
    } else if (c === '"') {
      i = skipQuoted(text, i);
    } else {
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) return i;
      i++;
    }
  }
  return -1;
}

/** The content ranges of every `application { config { … } }` block. */
function applicationConfigRanges(jdl) {
  const ranges = [];
  for (const block of topLevelBlocks(jdl).filter(b => b.keyword === 'application')) {
    const open = block.headStart ?? jdl.indexOf('{', block.start);
    if (jdl[open] !== '{') continue;
    const limit = block.end - 1;
    let i = open + 1;
    while (i < limit) {
      const c = jdl[i];
      if (c === '/' && jdl[i + 1] === '/') {
        i = Math.max(i + 2, skipLineComment(jdl, i));
      } else if (c === '/' && jdl[i + 1] === '*') {
        i = skipBlockComment(jdl, i);
      } else if (c === '"') {
        i = skipQuoted(jdl, i);
      } else if (/[A-Za-z_]/.test(c)) {
        const start = i++;
        while (i < limit && /[A-Za-z0-9_-]/.test(jdl[i])) i++;
        if (jdl.slice(start, i) === 'config') {
          const j = skipTrivia(jdl, i, limit);
          if (jdl[j] === '{') {
            const close = findClosingBrace(jdl, j);
            if (close !== -1 && close < block.end) {
              ranges.push({ contentStart: j + 1, contentEnd: close });
              i = close + 1;
            }
          }
        }
      } else {
        i++;
      }
    }
  }
  return ranges;
}

function skipSeparators(text, i) {
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c) || c === ',') {
      i++;
    } else if (c === '/' && text[i + 1] === '/') {
      i = Math.max(i + 2, skipLineComment(text, i));
    } else if (c === '/' && text[i + 1] === '*') {
      i = skipBlockComment(text, i);
    } else {
      break;
    }
  }
  return i;
}

function skipBalanced(text, start, open, close) {
  let depth = 0;
  for (let i = start; i < text.length; ) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      i = Math.max(i + 2, skipLineComment(text, i));
    } else if (c === '/' && text[i + 1] === '*') {
      i = skipBlockComment(text, i);
    } else if (c === '"') {
      i = skipQuoted(text, i);
    } else {
      if (c === open) depth++;
      else if (c === close && --depth === 0) return i + 1;
      i++;
    }
  }
  return text.length;
}

function configValueEnd(text, start) {
  const c = text[start];
  if (c === '"') return skipQuoted(text, start);
  if (c === "'") {
    // JDL strings are double-quoted, so an apostrophe may be part of an unquoted value
    // (`jhiPrefix don't`). A single-quoted value is taken whole when it closes on its line.
    const lineEnd = text.indexOf('\n', start);
    const close = text.indexOf("'", start + 1);
    if (close !== -1 && (lineEnd === -1 || close < lineEnd)) return close + 1;
  }
  if (c === '[') return skipBalanced(text, start, '[', ']');
  if (c === '{') return skipBalanced(text, start, '{', '}');
  let i = start;
  while (i < text.length && !/[\s,]/.test(text[i])) i++;
  return i;
}

/**
 * A key with no value followed, on a later line, by a secret key: the secret key starts an entry
 * of its own rather than being read as the first key's value, so its value is still found.
 */
function startsSecretKeyOnLaterLine(text, keyEnd, valueStart) {
  if (!/[\r\n]/.test(text.slice(keyEnd, valueStart))) return false;
  const word = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(text.slice(valueStart));
  return word !== null && SECRET_KEY.test(word[0]);
}

/** Parses `key value` entries of a config block with their source spans. */
function configEntries(text) {
  const entries = [];
  let i = 0;
  while (i < text.length) {
    i = skipSeparators(text, i);
    if (i >= text.length) break;
    if (!/[A-Za-z_]/.test(text[i])) {
      i++;
      continue;
    }
    const keyStart = i++;
    while (i < text.length && /[A-Za-z0-9_-]/.test(text[i])) i++;
    const key = text.slice(keyStart, i);
    const keyEnd = i;
    // The value may follow comments or start on a later line (hand-written JDL).
    const valueStart = skipTrivia(text, keyEnd);
    if (valueStart >= text.length || text[valueStart] === ',' || startsSecretKeyOnLaterLine(text, keyEnd, valueStart)) {
      entries.push({ key, start: keyStart, end: keyEnd });
      i = valueStart;
      continue;
    }
    const valueEnd = configValueEnd(text, valueStart);
    entries.push({ key, start: keyStart, end: valueEnd });
    i = Math.max(valueEnd, valueStart);
  }
  return entries;
}

function removeConfigEntry(text, { start, end }) {
  const lineStart = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  const nextBreak = text.indexOf('\n', end);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;
  const before = text.slice(lineStart, start).trim();
  const after = text.slice(end, lineEnd).trim();

  // The secret is alone on its line: remove the whole line (keeping the newline after it intact).
  if (before === '' && /^,?\s*(?:\/\/.*)?$/.test(after)) {
    const removeEnd = lineEnd < text.length ? lineEnd + 1 : lineEnd;
    return text.slice(0, lineStart) + text.slice(removeEnd);
  }

  // The closing brace shares the secret's line: keep the brace and drop only the entry/indent.
  if (before === '' && /^,?\s*}\s*(?:\/\/.*)?$/.test(after)) {
    const brace = text.indexOf('}', end);
    if (brace !== -1 && brace < lineEnd) return text.slice(0, lineStart) + text.slice(brace);
  }

  let removeStart = start;
  let removeEnd = end;
  let j = end;
  while (j < lineEnd && (text[j] === ' ' || text[j] === '\t')) j++;
  if (text[j] === ',') {
    removeEnd = j + 1;
    while (removeEnd < text.length && (text[removeEnd] === ' ' || text[removeEnd] === '\t')) removeEnd++;
  } else {
    let k = start - 1;
    while (k >= lineStart && (text[k] === ' ' || text[k] === '\t')) k--;
    if (k >= lineStart && text[k] === ',') removeStart = k;
  }
  return text.slice(0, removeStart) + text.slice(removeEnd);
}

/** Returns the secret config keys set in the JDL's application blocks. */
export function findSecrets(jdl) {
  const found = [];
  for (const range of applicationConfigRanges(jdl)) {
    const content = jdl.slice(range.contentStart, range.contentEnd);
    for (const entry of configEntries(content)) {
      if (SECRET_KEY.test(entry.key)) found.push(entry.key);
    }
  }
  return [...new Set(found)];
}

/** Removes the secret key/value entries from application config blocks. */
export function stripSecrets(jdl) {
  const removed = [];
  let out = jdl;
  const ranges = applicationConfigRanges(jdl);
  for (const range of ranges) {
    const content = jdl.slice(range.contentStart, range.contentEnd);
    for (const entry of configEntries(content)) if (SECRET_KEY.test(entry.key)) removed.push(entry.key);
  }
  for (const range of [...ranges].sort((a, b) => b.contentStart - a.contentStart)) {
    const content = jdl.slice(range.contentStart, range.contentEnd);
    const secrets = configEntries(content)
      .filter(entry => SECRET_KEY.test(entry.key))
      .sort((a, b) => b.start - a.start);
    if (!secrets.length) continue;
    let next = content;
    for (const entry of secrets) next = removeConfigEntry(next, entry);
    out = out.slice(0, range.contentStart) + next + out.slice(range.contentEnd);
  }
  return { jdl: out, removed: [...new Set(removed)] };
}

/**
 * Runs `jhipster export-jdl` to a temporary file inside the project, writes the model without
 * secrets to `target`, and removes the temporary file.
 */
export function exportJdl({ projectDir, generator, target, keepSecrets = false }) {
  const tmp = `.jhipster-agent-export-${crypto.randomBytes(4).toString('hex')}.jdl`;
  try {
    const run = runJhipster(generator, ['export-jdl', tmp, '--force'], { cwd: projectDir });
    const tmpPath = path.join(projectDir, tmp);
    if (run.code !== 0 || !fs.existsSync(tmpPath)) {
      return { ok: false, errorOutput: tail(run.output) };
    }
    const exported = fs.readFileSync(tmpPath, 'utf8');
    const { jdl, removed } = keepSecrets ? { jdl: exported, removed: [] } : stripSecrets(exported);
    fs.writeFileSync(target, jdl);
    return { ok: true, target, removed, kept: keepSecrets ? findSecrets(exported) : [] };
  } finally {
    fs.rmSync(path.join(projectDir, tmp), { force: true });
  }
}
