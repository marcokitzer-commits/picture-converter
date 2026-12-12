'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { buildEmbeddedAssetsSource } = require('../build/build-win');

/**
 * Regressionstests für den Multi-PC-Bugfix: Die UI darf nicht mehr von
 * einem externen Ordner neben der .exe abhängen. Diese Tests verifizieren
 * die Build-seitige Asset-Einbettung (buildEmbeddedAssetsSource) direkt,
 * ohne einen vollständigen Windows-Build auszuführen (der nur unter Windows
 * läuft, siehe build-win.js).
 */

test('buildEmbeddedAssetsSource: erzeugt ein Modul mit allen UI-Dateien, inkl. index.html als "/"', () => {
  const uiDir = path.join(__dirname, '..', 'ui');
  const source = buildEmbeddedAssetsSource(uiDir);

  assert.match(source, /module\.exports = /);

  // eslint-disable-next-line no-new-func
  const moduleObj = { exports: {} };
  // Quellcode enthält nur ein JSON-serialisierbares Objektliteral + 'use strict' + Kommentare.
  new Function('module', 'exports', source)(moduleObj, moduleObj.exports);
  const assets = moduleObj.exports;

  assert.ok(assets['/'], 'index.html muss als "/" eingebettet sein');
  assert.ok(assets['/app.js'], 'app.js muss eingebettet sein');
  assert.ok(assets['/style.css'], 'style.css muss eingebettet sein');
  assert.ok(assets['/tokens.css'], 'tokens.css muss eingebettet sein');

  // Stichprobe: Base64-Dekodierung liefert echten HTML-Inhalt zurück.
  const html = Buffer.from(assets['/'].base64, 'base64').toString('utf8');
  assert.match(html, /<html/i);
  assert.equal(assets['/'].mime, 'text/html; charset=utf-8');
});

test('buildEmbeddedAssetsSource: keine Dateien werden übersprungen (Anzahl stimmt mit Festplatte überein)', () => {
  const fs = require('fs');
  const uiDir = path.join(__dirname, '..', 'ui');

  function countFiles(dir) {
    let count = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) count += countFiles(path.join(dir, entry.name));
      else count += 1;
    }
    return count;
  }

  const source = buildEmbeddedAssetsSource(uiDir);
  const moduleObj = { exports: {} };
  new Function('module', 'exports', source)(moduleObj, moduleObj.exports);

  assert.equal(Object.keys(moduleObj.exports).length, countFiles(uiDir));
});
