'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Asset-Auflösung für die UI (index.html/app.js/style.css/design/*).
 *
 * Hintergrund (V1.2-Bugfix — Multi-PC-Fehler "Nicht gefunden"):
 * In V1.0/V1.1 lag die UI als separater Ordner ("ui/") NEBEN der .exe und
 * wurde zur Laufzeit über `path.dirname(process.execPath)` plattenseitig
 * gelesen. Das funktionierte auf dem Entwicklungsrechner (wo der komplette
 * `dist/`-Ordner als Einheit kopiert wurde), schlug aber auf anderen Rechnern
 * fehl, sobald nur die `.exe`-Datei allein weitergegeben/kopiert wurde (exakt
 * der von André beschriebene Fall: "EXE lokal auf Desktop kopiert") oder der
 * `ui/`-Ordner aus anderen Gründen nicht im selben Verzeichnis lag (z. B.
 * unvollständiges Entpacken/Kopieren eines Zips, OneDrive-Platzhalterdateien,
 * Umbenennung). Der Server lieferte dann für jede Route denselben generischen
 * 404 "Nicht gefunden" zurück — und mangels sichtbarer Konsole (die .exe hat
 * das Subsystem WINDOWS_GUI, siehe build/build-win.js) gab es für die Nutzer
 * keinerlei Hinweis auf die Ursache.
 *
 * Fix: Die UI-Dateien werden beim Build (build/build-win.js) als Base64-
 * Strings in ein generiertes Modul (`embedded-assets.generated.js`)
 * geschrieben, das esbuild direkt mit in die Bundle-Datei packt, welche
 * wiederum vollständig in die `.exe` injiziert wird (Node SEA). Damit
 * existiert zur Laufzeit KEINE Abhängigkeit mehr von einem Ordner neben der
 * `.exe`, von `process.cwd()` oder vom Entwicklungsverzeichnis — die UI ist
 * Teil der Binärdatei selbst. Ein separater `ui/`-Ordner wird im gepackten
 * Build nicht mehr benötigt.
 *
 * Im Entwicklungsmodus (`npm start`, Tests) existiert das generierte Modul
 * nicht; dort wird weiterhin direkt von der Festplatte aus `ui/` gelesen,
 * damit Änderungen an UI-Dateien ohne Neu-Build sofort sichtbar sind.
 */

function loadEmbeddedAssets() {
  try {
    // Pfad bewusst nicht als String-Literal in einer Form, die esbuild/SEA
    // überrascht: Datei existiert nur nach dem Build-Schritt "Generiere
    // eingebettete UI-Assets" in build/build-win.js.
    return require('./embedded-assets.generated.js');
  } catch {
    return null;
  }
}

const EMBEDDED_ASSETS = loadEmbeddedAssets();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function mimeFor(filePath) {
  return MIME[path.extname(filePath)] || 'application/octet-stream';
}

/**
 * Liefert { data: Buffer, mime: string } für einen UI-Pfad, oder null, wenn
 * das Asset weder eingebettet noch auf der Festplatte gefunden wurde.
 *
 * @param {string} urlPath z. B. "/", "/app.js", "/design/colors.css"
 * @param {string} diskUiDir Fallback-Verzeichnis für den Entwicklungsmodus
 */
function resolveAsset(urlPath, diskUiDir) {
  if (EMBEDDED_ASSETS) {
    const entry = EMBEDDED_ASSETS[urlPath];
    if (!entry) return null;
    return { data: Buffer.from(entry.base64, 'base64'), mime: entry.mime };
  }
  // Entwicklungsmodus / kein eingebettetes Asset gefunden: von Platte lesen.
  const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
  const filePath = path.join(diskUiDir, relative);
  try {
    const data = fs.readFileSync(filePath);
    return { data, mime: mimeFor(filePath) };
  } catch {
    return null;
  }
}

function isEmbedded() {
  return EMBEDDED_ASSETS !== null;
}

function embeddedAssetCount() {
  return EMBEDDED_ASSETS ? Object.keys(EMBEDDED_ASSETS).length : 0;
}

module.exports = { resolveAsset, isEmbedded, embeddedAssetCount };
