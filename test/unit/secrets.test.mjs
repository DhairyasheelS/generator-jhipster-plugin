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
