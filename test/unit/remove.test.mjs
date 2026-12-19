import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeEntity, removeFromEntitiesList } from '../../scripts/lib/remove.mjs';

test('removeFromEntitiesList keeps the file formatting', () => {
  assert.equal(removeFromEntitiesList('{ "entities": ["A", "Tag", "B"], "x": 1 }', 'Tag'), '{ "entities": ["A", "B"], "x": 1 }');
  assert.equal(removeFromEntitiesList('{\n  "entities": [\n    "A",\n    "Tag"\n  ]\n}', 'Tag'), '{\n  "entities": [\n    "A"\n  ]\n}');
  assert.equal(removeFromEntitiesList('{ "entities": ["Tag"] }', 'Tag'), '{ "entities": [] }');
  assert.equal(removeFromEntitiesList('{ "entities": ["Tags"] }', 'Tag'), '{ "entities": ["Tags"] }');
});

test('removeEntity keeps hand-written prefix files and shared enums', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-remove-'));
  try {
    fs.writeFileSync(path.join(project, '.yo-rc.json'), JSON.stringify({ 'generator-jhipster': { baseName: 'shop', entities: ['Product', 'Order'] } }, null, 2));
    fs.mkdirSync(path.join(project, '.jhipster'));
    fs.writeFileSync(path.join(project, '.jhipster', 'Product.json'), JSON.stringify({ name: 'Product' }));
    fs.writeFileSync(path.join(project, '.jhipster', 'Order.json'), JSON.stringify({ name: 'Order', fields: [{ fieldName: 'status', fieldType: 'ProductStatus' }] }));
    const files = {
      'src/main/java/x/domain/Product.java': 'class Product {}',
      'src/main/java/x/web/rest/ProductResource.java': 'class ProductResource {}',
      'src/test/java/x/web/rest/ProductResourceIT.java': 'class ProductResourceIT {}',
      'src/main/java/x/service/ProductHelper.java': 'class ProductHelper {}',
      'src/main/java/x/domain/enumeration/ProductStatus.java': 'enum ProductStatus { A, B }',
      'src/main/webapp/app/shared/product.utils.ts': 'export const productUtils = {};',
    };
    for (const [rel, content] of Object.entries(files)) {
      fs.mkdirSync(path.join(project, path.dirname(rel)), { recursive: true });
      fs.writeFileSync(path.join(project, rel), content);
    }

    const result = removeEntity(project, 'Product', { dryRun: false });
    assert.equal(result.ok, true);
    assert.ok(result.deleted.includes('.jhipster/Product.json'));
    assert.ok(result.deleted.includes('src/main/java/x/domain/Product.java'));
    assert.ok(result.deleted.includes('src/main/java/x/web/rest/ProductResource.java'));
    assert.ok(result.deleted.includes('src/test/java/x/web/rest/ProductResourceIT.java'));
    for (const kept of [
      'src/main/java/x/service/ProductHelper.java',
      'src/main/java/x/domain/enumeration/ProductStatus.java',
      'src/main/webapp/app/shared/product.utils.ts',
      '.jhipster/Order.json',
    ]) {
      assert.ok(fs.existsSync(path.join(project, kept)), `${kept} must remain`);
      assert.ok(!result.deleted.includes(kept), `${kept} must not be listed as deleted`);
    }
    assert.match(fs.readFileSync(path.join(project, '.jhipster', 'Order.json'), 'utf8'), /ProductStatus/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(project, '.yo-rc.json'), 'utf8'))['generator-jhipster'].entities, ['Order']);
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});
