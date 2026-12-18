import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { entityFiles } from '../../scripts/lib/entity-files.mjs';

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
