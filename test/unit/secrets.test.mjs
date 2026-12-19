import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSecrets, stripSecrets } from '../../scripts/lib/secrets.mjs';

const JDL = `application {
  config {
    baseName shop
    jwtSecretKey "c2VjcmV0"
    rememberMeKey "abc"
    packageName com.example.shop
  }
  entities *
}
entity Token { jwtSecretKey String }
`;

test('findSecrets lists secret keys set in application config only', () => {
  assert.deepEqual(findSecrets(JDL), ['jwtSecretKey', 'rememberMeKey']);
  assert.deepEqual(findSecrets('entity A { password String }\n'), []);
});

test('stripSecrets removes those lines and keeps the rest', () => {
  const { jdl, removed } = stripSecrets(JDL);
  assert.deepEqual(removed, ['jwtSecretKey', 'rememberMeKey']);
  assert.doesNotMatch(jdl, /c2VjcmV0|"abc"/);
  assert.match(jdl, /baseName shop\n {4}packageName com\.example\.shop/);
  assert.match(jdl, /entity Token \{ jwtSecretKey String \}/, 'fields named like secrets stay');
});

test('findSecrets and stripSecrets handle inline, comma-separated config entries', () => {
  const jdl = 'application {\n  config { baseName shop, jwtSecretKey "secret-value", packageName com.example.shop }\n  entities *\n}\n';
  assert.deepEqual(findSecrets(jdl), ['jwtSecretKey']);
  const stripped = stripSecrets(jdl);
  assert.deepEqual(stripped.removed, ['jwtSecretKey']);
  assert.doesNotMatch(stripped.jdl, /jwtSecretKey|secret-value/);
  assert.match(stripped.jdl, /config \{ baseName shop, packageName com\.example\.shop \}/);
});

test('stripSecrets keeps structure when a closing brace shares the secret line', () => {
  const jdl = 'application {\n  config {\n    baseName shop\n    jwtSecretKey "secret-value" }\n  entities *\n}\n';
  assert.deepEqual(findSecrets(jdl), ['jwtSecretKey']);
  const stripped = stripSecrets(jdl);
  assert.deepEqual(stripped.removed, ['jwtSecretKey']);
  assert.doesNotMatch(stripped.jdl, /jwtSecretKey|secret-value/);
  assert.match(stripped.jdl, /baseName shop\n}\n {2}entities \*/);
  assert.equal((stripped.jdl.match(/\{/g) ?? []).length, (stripped.jdl.match(/\}/g) ?? []).length, 'braces stay balanced');
});

test('stripSecrets removes adjacent inline secrets without leaving commas or losing values', () => {
  const jdl = 'application {\n  config { baseName shop, jwtSecretKey "a", rememberMeKey "b", packageName com.example.shop }\n  entities *\n}\n';
  const stripped = stripSecrets(jdl);
  assert.deepEqual(stripped.removed, ['jwtSecretKey', 'rememberMeKey']);
  assert.doesNotMatch(stripped.jdl, /jwtSecretKey|rememberMeKey|"a"|"b"/);
  assert.match(stripped.jdl, /config \{ baseName shop, packageName com\.example\.shop \}/);
});

test('findSecrets ignores secret-looking text inside config values and comments', () => {
  const jdl = 'application {\n  config {\n    baseName "jwtSecretKey x"\n    // jwtSecretKey "commented"\n  }\n  entities *\n}\n';
  assert.deepEqual(findSecrets(jdl), []);
});

const app = config => `application {\n  config {\n    baseName shop\n${config}\n    packageName com.example.shop\n  }\n  entities *\n}\nentity Foo\n`;

test('stripSecrets keeps generator-formatted output exactly as before', () => {
  assert.equal(
    stripSecrets(JDL).jdl,
    'application {\n  config {\n    baseName shop\n    packageName com.example.shop\n  }\n  entities *\n}\nentity Token { jwtSecretKey String }\n',
  );
});

for (const [name, config] of [
  ['a block comment between key and value', '    jwtSecretKey /* why */ "s3cr3t"'],
  ['a value on the line after its key', '    jwtSecretKey\n      "s3cr3t"'],
  ['an unquoted value on the line after its key', '    jwtSecretKey\n      s3cr3t'],
  ['a line comment then a value on the next line', '    jwtSecretKey // why\n      "s3cr3t"'],
  ['block and line comments across lines', '    jwtSecretKey /* a\n b */\n    // c\n      /* d */ "s3cr3t"'],
  ['an apostrophe in an earlier unquoted value', "    jhiPrefix don't\n    jwtSecretKey \"s3cr3t\""],
  ['an apostrophe and a commented next-line value', "    jhiPrefix don't\n    jwtSecretKey /* x */\n      // y\n      s3cr3t"],
  ['a key with no value before the secret', '    clientFramework\n    jwtSecretKey "s3cr3t"'],
  ['a single-quoted value', "    jwtSecretKey 's3cr3t value'"],
  ['inline entries with comments and apostrophes', "    jhiPrefix don't, jwtSecretKey /* why */ \"s3cr3t\", rememberMeKey\n s3cr3t"],
]) {
  test(`stripSecrets removes the secret value with ${name}`, () => {
    const jdl = app(config);
    assert.ok(findSecrets(jdl).includes('jwtSecretKey'));
    const stripped = stripSecrets(jdl);
    assert.ok(stripped.removed.includes('jwtSecretKey'));
    assert.doesNotMatch(stripped.jdl, /s3cr3t|jwtSecretKey/);
    assert.match(stripped.jdl, /baseName shop/);
    assert.match(stripped.jdl, /packageName com\.example\.shop\n {2}\}\n {2}entities \*\n\}\nentity Foo\n$/);
    assert.equal((stripped.jdl.match(/\{/g) ?? []).length, (stripped.jdl.match(/\}/g) ?? []).length, 'braces stay balanced');
  });
}

test('stripSecrets keeps an apostrophe in an unquoted value', () => {
  const stripped = stripSecrets(app("    jhiPrefix don't\n    jwtSecretKey \"s3cr3t\""));
  assert.match(stripped.jdl, /jhiPrefix don't\n {4}packageName/);
});
