'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { Jimp } = require('jimp');
const { XlsxPackage } = require('../src/core/xlsxPackage');
const { buildLegacyDrawingImageIndex } = require('../src/core/legacyDrawingImages');
const { runExport } = require('../src/core/exportEngine');
const { buildLegacyDrawingFixture, writeBufferToTempFile } = require('./helpers/fixtures');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function makePng() {
  const img = new Jimp({ width: 4, height: 4, color: 0xff0000ff });
  return img.getBuffer('image/png');
}

test('Legacy-Drawing: Anker in Zeile 2 Spalte D wird korrekt aufgelöst', async () => {
  const png = await makePng();
  const buf = buildLegacyDrawingFixture({ pngBuffer: png, article: '99999999' });
  const file = writeBufferToTempFile(buf, 'legacy.xlsx');
  const pkg = new XlsxPackage(file);
  const idx = buildLegacyDrawingImageIndex(pkg, 'xl/worksheets/sheet1.xml');

  assert.equal(idx.available, true);
  const hit = idx.byRow.get(2);
  assert.equal(hit.length, 1);
  assert.equal(hit[0].partName, 'xl/media/image1.png');
  assert.equal(hit[0].column, 4); // Spalte D
});

test('Legacy-Drawing: End-to-End-Export über exportEngine', async () => {
  const png = await makePng();
  const buf = buildLegacyDrawingFixture({ pngBuffer: png, article: '99999999', fabric: 'FABXYZ' });
  const file = writeBufferToTempFile(buf, 'legacy.xlsx');
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ekk-out-'));

  const result = await runExport({ xlsxPath: file, outputDir: outDir });

  assert.equal(result.successCount, 1);
  assert.equal(result.errorCount, 0);
  assert.ok(fs.existsSync(path.join(outDir, 'i99999999.jpg')));
});
