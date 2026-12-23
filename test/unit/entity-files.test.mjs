import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { entityFiles } from '../../scripts/lib/entity-files.mjs';

const JH = path.resolve(import.meta.dirname, '../../scripts/jh.mjs');

test('entityFiles finds an entity files by the names JHipster gives them, not a longer entity', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-files-'));
  const files = [
    '.yo-rc.json',
    '.jhipster/Customer.json',
    '.jhipster/CustomerOrder.json',
    'src/main/java/x/domain/Customer.java',
    'src/main/java/x/web/rest/CustomerResource.java',
    'src/main/java/x/service/CustomerService.java',
    'src/test/java/x/web/rest/CustomerResourceIT.java',
    'src/test/java/x/domain/CustomerAsserts.java',
    'src/main/java/x/domain/CustomerOrder.java',
    'src/main/java/x/service/CustomerHelper.java',
    'src/main/java/x/domain/enumeration/CustomerStatus.java',
    'src/main/resources/config/liquibase/changelog/20240101000000_added_entity_Customer.xml',
    'src/main/resources/config/liquibase/changelog/20240101000000_added_entity_constraints_Customer.xml',
    'src/main/resources/config/liquibase/fake-data/customer.csv',
    'src/main/resources/config/liquibase/fake-data/customer_order.csv',
    'src/main/webapp/app/entities/customer/customer.tsx',
    'src/main/webapp/app/entities/customer-order/customer-order.tsx',
    'src/main/webapp/app/shared/model/customer.model.ts',
    'src/main/webapp/app/shared/customer.utils.ts',
    'src/main/webapp/i18n/en/customer.json',
    'src/main/webapp/i18n/en/customerOrder.json',
    'src/test/javascript/cypress/e2e/entity/customer.cy.ts',
    'node_modules/x/Customer.java',
  ];
  for (const f of files) {
    fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), '{}');
  }
  assert.deepEqual(entityFiles(dir, 'Customer'), [
    '.jhipster/Customer.json',
    'src/main/java/x/domain/Customer.java',
    'src/main/java/x/web/rest/CustomerResource.java',
    'src/main/java/x/service/CustomerService.java',
    'src/main/resources/config/liquibase/changelog/20240101000000_added_entity_Customer.xml',
    'src/main/resources/config/liquibase/changelog/20240101000000_added_entity_constraints_Customer.xml',
    'src/main/resources/config/liquibase/fake-data/customer.csv',
    'src/main/webapp/app/entities/customer/customer.tsx',
    'src/main/webapp/app/shared/model/customer.model.ts',
    'src/main/webapp/i18n/en/customer.json',
    'src/test/java/x/domain/CustomerAsserts.java',
    'src/test/java/x/web/rest/CustomerResourceIT.java',
    'src/test/javascript/cypress/e2e/entity/customer.cy.ts',
  ].sort());
  fs.rmSync(dir, { recursive: true, force: true });
});

test('entityFiles finds DTO, criteria, callback, reactive helper, mapper and Gatling files without FooId', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-files-'));
  const files = [
    '.jhipster/Order.json',
    'src/main/java/x/domain/Order.java',
    'src/main/java/x/domain/OrderId.java',
    'src/main/java/x/domain/OrderCallback.java',
    'src/main/java/x/domain/OrderHelper.java',
    'src/main/java/x/service/OrderService.java',
    'src/main/java/x/service/criteria/OrderCriteria.java',
    'src/main/java/x/service/dto/OrderDTO.java',
    'src/main/java/x/service/mapper/OrderMapper.java',
    'src/main/java/x/repository/OrderRepository.java',
    'src/main/java/x/repository/OrderSqlHelper.java',
    'src/main/java/x/repository/rowmapper/OrderRowMapper.java',
    'src/test/java/x/service/criteria/OrderCriteriaTest.java',
    'src/test/java/x/service/dto/OrderDTOTest.java',
    'src/test/java/x/service/mapper/OrderMapperTest.java',
    'src/test/java/gatling/simulations/OrderGatlingTest.java',
  ];
  for (const f of files) {
    fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), '{}');
  }
  assert.deepEqual(
    entityFiles(dir, 'Order'),
    files.filter(f => f !== 'src/main/java/x/domain/OrderHelper.java' && f !== 'src/main/java/x/domain/OrderId.java').sort(),
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('entityFiles accounts for entitySuffix and dtoSuffix', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-files-'));
  fs.writeFileSync(path.join(dir, '.yo-rc.json'), JSON.stringify({ 'generator-jhipster': { entitySuffix: 'Entity', dtoSuffix: 'Rest' } }));
  const files = [
    '.jhipster/Book.json',
    'src/main/java/x/domain/BookEntity.java',
    'src/main/java/x/domain/BookEntityCallback.java',
    'src/main/java/x/domain/Book.java',
    'src/test/java/x/domain/BookEntityAsserts.java',
    'src/test/java/x/domain/BookEntityTest.java',
    'src/test/java/x/domain/BookEntityTestSamples.java',
    'src/main/java/x/service/BookService.java',
    'src/main/java/x/service/BookServiceImpl.java',
    'src/main/java/x/web/rest/BookResource.java',
    'src/test/java/x/web/rest/BookResourceIT.java',
    'src/main/java/x/repository/BookRepository.java',
    'src/main/java/x/repository/BookSqlHelper.java',
    'src/main/java/x/service/dto/BookRest.java',
    'src/main/java/x/service/dto/BookDTO.java',
    'src/test/java/x/service/dto/BookRestTest.java',
    'src/main/java/x/service/criteria/BookCriteria.java',
    'src/test/java/x/service/criteria/BookCriteriaTest.java',
  ];
  for (const f of files) {
    fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), '{}');
  }
  assert.deepEqual(
    entityFiles(dir, 'Book'),
    files.filter(f => !/\/(?:Book|BookDTO)\.java$/.test(f)).sort(),
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('entityFiles escapes regex characters in the entity name', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, '.yo-rc.json'), JSON.stringify({ 'generator-jhipster': { baseName: 'shop' } }));
  const files = [
    '.jhipster/Customer.json',
    'src/main/resources/config/liquibase/changelog/20240101000000_added_entity_Customer.xml',
    'src/main/webapp/app/shared/model/customer.model.ts',
    'src/test/javascript/cypress/e2e/entity/customer.cy.ts',
  ];
  for (const f of files) {
    fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), '{}');
  }
  assert.deepEqual(entityFiles(dir, 'Customer('), []);
  assert.deepEqual(entityFiles(dir, 'Foo['), []);
  assert.deepEqual(entityFiles(dir, 'Foo.*'), []);
});

test('jh.mjs files rejects an invalid entity name with a normal CLI error', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-files-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, '.yo-rc.json'), JSON.stringify({ 'generator-jhipster': { baseName: 'shop' } }));
  fs.mkdirSync(path.join(dir, '.jhipster'));
  fs.writeFileSync(path.join(dir, '.jhipster', 'Customer.json'), '{}');

  const bad = spawnSync(process.execPath, [JH, 'files', 'Foo('], { cwd: dir, encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Invalid entity name/);
  assert.doesNotMatch(bad.stderr, /SyntaxError|Invalid regular expression/);

  const good = spawnSync(process.execPath, [JH, 'files', 'Customer'], { cwd: dir, encoding: 'utf8' });
  assert.equal(good.status, 0);
  assert.match(good.stdout, /^\.jhipster\/Customer\.json$/m);
});
