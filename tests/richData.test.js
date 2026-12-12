'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { XlsxPackage } = require('../src/core/xlsxPackage');
const { buildRichDataImageIndex } = require('../src/core/richDataImages');
const { realTestFileExists, realTestFilePath } = require('./helpers/fixtures');

test('Rich-Data-Bildzuordnung: löst vm-Indizes der echten Testdatei korrekt auf', { skip: !realTestFileExists() && 'Testdatei fehlt' }, () => {
  const pkg = new XlsxPackage(realTestFilePath());
  const idx = buildRichDataImageIndex(pkg);

  assert.equal(idx.available, true);
  assert.deepEqual(idx.byVm.get(1), { partName: 'xl/media/image1.png' });
  assert.deepEqual(idx.byVm.get(2), { partName: 'xl/media/image2.png' });
  assert.equal(idx.byVm.get(3), undefined);
});

test('Rich-Data: unbekannter vm-Index liefert kein Ergebnis (kein Rateversuch)', { skip: !realTestFileExists() && 'Testdatei fehlt' }, () => {
  const pkg = new XlsxPackage(realTestFilePath());
  const idx = buildRichDataImageIndex(pkg);
  assert.equal(idx.byVm.has(99), false);
});
