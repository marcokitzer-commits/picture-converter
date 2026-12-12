'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { realTestFileExists, realTestFilePath, buildLegacyDrawingFixture } = require('./helpers/fixtures');
const { Jimp } = require('jimp');

async function makeSyntheticXlsxBytes() {
  const png = await new Jimp({ width: 2, height: 2, color: 0x336699ff }).getBuffer('image/png');
  return buildLegacyDrawingFixture({ pngBuffer: png, article: '10000001' });
}

/**
 * Regressionstests für die HTTP-API hinter der Dateiauswahl (P0-Bugfix
 * V1.1): der native Excel-Dateidialog wurde durch einen Browser-Upload
 * ersetzt (siehe src/server/dialogs.js, src/server/main.js). Diese Tests
 * decken den Upload-Endpunkt, die Zielordner-Validierung und den
 * vollständigen Upload->Export-Fluss über HTTP ab — sie ersetzen KEINEN
 * manuellen Test des tatsächlichen Browser-Klick-/Drag&Drop-Verhaltens
 * oder des nativen Ordnerdialogs (siehe docs/ABSCHLUSSBERICHT.md, Abschnitt
 * "Offene Punkte" für die dafür nötigen manuellen Prüfungen).
 */

let server;
let baseUrl;
let tmpOutputDir;

before(async () => {
  process.env.PORT = '0';
  process.env.APP_NO_AUTO_OPEN = '1';
  delete require.cache[require.resolve('../src/server/main.js')];
  ({ server } = require('../src/server/main.js'));
  await new Promise((resolve) => {
    if (server.listening) return resolve();
    server.once('listening', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  tmpOutputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ekk-server-test-out-'));
});

after(() => {
  server.close();
  fs.rmSync(tmpOutputDir, { recursive: true, force: true });
});

test('Upload: gültige .xlsx-Bytes werden angenommen und serverseitig gespeichert', async () => {
  const bytes = await makeSyntheticXlsxBytes();
  const res = await fetch(`${baseUrl}/api/upload-xlsx`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent('Testdatei.xlsx'),
    },
    body: bytes,
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.fileName, 'Testdatei.xlsx');
  assert.ok(fs.existsSync(data.path), 'hochgeladene Datei muss serverseitig existieren');
  assert.equal(fs.readFileSync(data.path).length, bytes.length);
});

test('Upload: falsche Dateiendung wird abgelehnt', async () => {
  const res = await fetch(`${baseUrl}/api/upload-xlsx`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent('notizen.txt'),
    },
    body: Buffer.from('PK\x03\x04egal'),
  });
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.match(data.error, /\.xlsx/);
});

test('Upload: Datei mit .xlsx-Endung aber ohne ZIP-Signatur wird abgelehnt (keine Rateversuche)', async () => {
  const res = await fetch(`${baseUrl}/api/upload-xlsx`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent('kaputt.xlsx'),
    },
    body: Buffer.from('dies ist kein ZIP/XLSX'),
  });
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.match(data.error, /gültige Excel-Datei/);
});

test('Zielordner-Validierung: vorhandener, beschreibbarer Ordner wird akzeptiert', async () => {
  const res = await fetch(`${baseUrl}/api/validate-folder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: tmpOutputDir }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
});

test('Zielordner-Validierung: noch nicht existierender Unterordner wird angelegt und akzeptiert', async () => {
  const target = path.join(tmpOutputDir, 'neuer-unterordner');
  const res = await fetch(`${baseUrl}/api/validate-folder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: target }),
  });
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.ok(fs.existsSync(target));
});

test('Zielordner-Validierung: leerer Pfad wird abgelehnt', async () => {
  const res = await fetch(`${baseUrl}/api/validate-folder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: '' }),
  });
  const data = await res.json();
  assert.equal(data.ok, false);
});

test('Voller Ablauf über HTTP: Upload -> Export -> Status -> Bericht (echte Testdatei)', { skip: !realTestFileExists() }, async () => {
  const bytes = fs.readFileSync(realTestFilePath());
  const uploadRes = await fetch(`${baseUrl}/api/upload-xlsx`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent('_test bilder.xlsx') },
    body: bytes,
  });
  const upload = await uploadRes.json();
  assert.ok(upload.path);

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ekk-server-test-export-'));
  const exportRes = await fetch(`${baseUrl}/api/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ xlsxPath: upload.path, outputDir: outDir }),
  });
  assert.equal(exportRes.status, 200);
  const { jobId } = await exportRes.json();

  let job;
  for (let i = 0; i < 100; i++) {
    const statusRes = await fetch(`${baseUrl}/api/export-status?jobId=${jobId}`);
    job = await statusRes.json();
    if (job.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(job.status, 'done');
  assert.ok(job.result.successCount > 0);
  assert.ok(fs.existsSync(job.result.reportPath));

  // Nach Jobabschluss wird die hochgeladene Temp-Datei aufgeräumt.
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(fs.existsSync(upload.path), false, 'Upload-Temp-Datei sollte nach Exportabschluss entfernt sein');

  fs.rmSync(outDir, { recursive: true, force: true });
});

test('Export ohne vorherigen Upload (ungültiger Pfad) liefert verständlichen Fehler', async () => {
  const res = await fetch(`${baseUrl}/api/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ xlsxPath: 'C:\\pfad\\existiert\\nicht.xlsx', outputDir: tmpOutputDir }),
  });
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.match(data.error, /nicht gefunden/);
});
