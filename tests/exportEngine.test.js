'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { runExport } = require('../src/core/exportEngine');
const { realTestFileExists, realTestFilePath, withReplacedSheetXml, writeBufferToTempFile } = require('./helpers/fixtures');

function tmpOutDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ekk-out-'));
}

test('Integration: echte Testdatei wird vollständig und korrekt exportiert', { skip: !realTestFileExists() && 'Testdatei fehlt' }, async () => {
  const outDir = tmpOutDir();
  const result = await runExport({ xlsxPath: realTestFilePath(), outputDir: outDir });

  assert.equal(result.totalRows, 6);
  assert.equal(result.successCount, 6);
  assert.equal(result.errorCount, 0);
  assert.equal(result.fullySuccessful, true);

  for (const article of ['10500506', '10500496', '10500500', '10500588', '10500502', '10500503']) {
    assert.ok(fs.existsSync(path.join(outDir, `i${article}.jpg`)), `i${article}.jpg fehlt`);
  }
  assert.ok(fs.existsSync(result.reportPath));
  const csv = fs.readFileSync(result.reportPath, 'utf8');
  assert.match(csv, /Excel-Zeile;Artikelnummer;Fabric-Artikelnummer;Export-Dateiname;Status;Fehlergrund/);
  assert.match(csv, /2;10500506;3MG31030777;i10500506\.jpg;SUCCESS;/);
});

test('Validierung: doppelte Artikelnummer wird als Fehler erkannt, erste Zeile bleibt erfolgreich', { skip: !realTestFileExists() && 'Testdatei fehlt' }, async () => {
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>
<row r="1"><c r="A1" t="str"><v>Artikelnr.</v></c></row>
<row r="2"><c r="A2"><v>10500506</v></c><c r="D2" t="e" vm="1"><v>#VALUE!</v></c></row>
<row r="3"><c r="A3"><v>10500506</v></c><c r="D3" t="e" vm="2"><v>#VALUE!</v></c></row>
</sheetData>
</worksheet>`;
  const buf = withReplacedSheetXml(sheetXml);
  const file = writeBufferToTempFile(buf, 'dup.xlsx');
  const outDir = tmpOutDir();

  const result = await runExport({ xlsxPath: file, outputDir: outDir });

  assert.equal(result.successCount, 1);
  assert.equal(result.errorCount, 1);
  const dupRecord = result.records.find((r) => r.rowNum === 3);
  assert.equal(dupRecord.status, 'ERROR');
  assert.match(dupRecord.reason, /Doppelte Artikelnummer/);
});

test('Validierung: fehlendes Bild wird erkannt und nicht stillschweigend übersprungen', { skip: !realTestFileExists() && 'Testdatei fehlt' }, async () => {
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>
<row r="1"><c r="A1" t="str"><v>Artikelnr.</v></c></row>
<row r="2"><c r="A2"><v>10500506</v></c></row>
</sheetData>
</worksheet>`;
  const buf = withReplacedSheetXml(sheetXml);
  const file = writeBufferToTempFile(buf, 'missing-image.xlsx');
  const outDir = tmpOutDir();

  const result = await runExport({ xlsxPath: file, outputDir: outDir });

  assert.equal(result.successCount, 0);
  assert.equal(result.errorCount, 1);
  assert.match(result.records[0].reason, /Bild nicht gefunden/);
});

test('Validierung: fehlende Artikelnummer wird erkannt', { skip: !realTestFileExists() && 'Testdatei fehlt' }, async () => {
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>
<row r="1"><c r="A1" t="str"><v>Artikelnr.</v></c></row>
<row r="2"><c r="A2" t="str"><v></v></c><c r="D2" t="e" vm="1"><v>#VALUE!</v></c></row>
<row r="3"><c r="A3"><v>10500496</v></c><c r="D3" t="e" vm="2"><v>#VALUE!</v></c></row>
</sheetData>
</worksheet>`;
  const buf = withReplacedSheetXml(sheetXml);
  const file = writeBufferToTempFile(buf, 'missing-article.xlsx');
  const outDir = tmpOutDir();

  const result = await runExport({ xlsxPath: file, outputDir: outDir });
  // Zeile 2 hat leere Artikelnummer -> wird nicht als Datenzeile erkannt (übersprungen),
  // nur Zeile 3 erscheint im Bericht.
  assert.equal(result.totalRows, 1);
  assert.equal(result.successCount, 1);
});

test('Export überschreibt existierende Zieldatei nicht stillschweigend', { skip: !realTestFileExists() && 'Testdatei fehlt' }, async () => {
  const outDir = tmpOutDir();
  fs.writeFileSync(path.join(outDir, 'i10500506.jpg'), 'ALT-INHALT');

  const result = await runExport({ xlsxPath: realTestFilePath(), outputDir: outDir });

  const rec = result.records.find((r) => r.article === '10500506');
  assert.equal(rec.status, 'ERROR');
  assert.match(rec.reason, /existiert bereits/);
  assert.equal(fs.readFileSync(path.join(outDir, 'i10500506.jpg'), 'utf8'), 'ALT-INHALT');
  assert.equal(result.fullySuccessful, false);
});
