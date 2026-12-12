'use strict';

/**
 * Reproduzierbarer Windows-Build: bündelt die Core-Engine + den Server mit
 * esbuild zu einer einzigen CJS-Datei, erzeugt daraus via Node SEA
 * (Single Executable Applications) eine eigenständige ExcelImageExporter.exe
 * und kopiert die UI-Dateien daneben. Keine Node.js/Python-Installation auf
 * dem Zielrechner nötig; keine Netzwerkzugriffe während des Builds außer
 * dem bereits lokal installierten node_modules.
 *
 * Aufruf: node build/build-win.js
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const TMP_DIR = path.join(__dirname, '.tmp'); // Build-Artefakte, NICHT das build/-Skriptverzeichnis selbst
const DIST_DIR = path.join(ROOT, 'dist');
const BUNDLE_PATH = path.join(TMP_DIR, 'bundle.cjs');
const SEA_CONFIG_PATH = path.join(TMP_DIR, 'sea-config.json');
const BLOB_PATH = path.join(TMP_DIR, 'sea-prep.blob');
const EXE_NAME = 'ExcelImageExporter.exe';
const EXE_PATH = path.join(DIST_DIR, EXE_NAME);
const UI_DIR = path.join(ROOT, 'ui');
const GENERATED_ASSETS_PATH = path.join(ROOT, 'src', 'server', 'embedded-assets.generated.js');

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/**
 * Liest alle Dateien unter ui/ rekursiv und baut eine Map
 * urlPath -> { mime, base64 }, die esbuild anschließend direkt mit ins
 * Bundle packt (siehe src/server/assets.js für die Laufzeitauflösung).
 *
 * Root-Cause-Fix V1.2: Vorher lag die UI als separater Ordner neben der
 * .exe und musste vom Nutzer mitkopiert werden — ein einzelner, auf einen
 * anderen Rechner kopierter .exe-Fund (ohne begleitenden "ui"-Ordner) führte
 * dort zuverlässig zu "Nicht gefunden" für jede Route. Durch das Einbetten
 * der Assets direkt in die Binärdatei entfällt diese externe Abhängigkeit
 * vollständig.
 */
function buildEmbeddedAssetsSource(uiDir) {
  const assets = {};

  function walk(dir, urlPrefix) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const url = urlPrefix + entry.name;
      if (entry.isDirectory()) {
        walk(abs, url + '/');
      } else {
        const urlPath = entry.name === 'index.html' && urlPrefix === '/' ? '/' : url;
        const ext = path.extname(entry.name);
        assets[urlPath] = {
          mime: MIME_BY_EXT[ext] || 'application/octet-stream',
          base64: fs.readFileSync(abs).toString('base64'),
        };
      }
    }
  }

  walk(uiDir, '/');

  return `'use strict';\n// AUTOGENERIERT von build/build-win.js — nicht manuell bearbeiten.\n// Eingebettete UI-Assets (siehe src/server/assets.js für die Verwendung).\nmodule.exports = ${JSON.stringify(assets)};\n`;
}

/**
 * Der SEA-Sentinel-Fuse ist an die konkrete Node.js-Build-Version gebunden
 * (Hash + ":0"/":1"-Suffix unterscheiden sich je Release). Er muss daher aus
 * der tatsächlich verwendeten node.exe ausgelesen werden, statt einen festen
 * Wert anzunehmen – ein falscher/veralteter Wert führt sonst zu
 * "Could not find the sentinel" beim Injizieren.
 */
function readSeaFuseFromNodeBinary(nodeExePath) {
  const buf = fs.readFileSync(nodeExePath);
  const marker = Buffer.from('NODE_SEA_FUSE_');
  const start = buf.indexOf(marker);
  if (start === -1) {
    throw new Error(
      `Konnte den SEA-Fuse-Marker nicht in ${nodeExePath} finden. Diese Node.js-Version unterstützt vermutlich kein Single Executable Application Fuse-Toggling.`
    );
  }
  // Der Marker endet mit ":0" (Fuses deaktiviert) oder ":1" (aktiviert), gefolgt von Nullbytes/anderem Binärmüll.
  const end = buf.indexOf(0x00, start);
  const raw = buf.slice(start, end === -1 ? start + 80 : end).toString('latin1');
  const match = /^NODE_SEA_FUSE_[0-9a-f]+(?=:[01])/.exec(raw);
  if (!match) {
    throw new Error(`Unerwartetes Fuse-Format in ${nodeExePath}: "${raw}"`);
  }
  // postject erwartet den Marker OHNE das ":0"/":1"-Statussuffix –
  // es sucht selbst nach dem Doppelpunkt direkt dahinter.
  return match[0];
}

/**
 * Setzt im PE-Header der Kopie das Subsystem-Feld von CONSOLE (3) auf
 * WINDOWS (2), damit beim Doppelklick kein Konsolenfenster aufgeht. Node
 * selbst schreibt dann nicht mehr sichtbar auf stdout/stderr (unkritisch,
 * da die Anwendung im Browser bedient wird, nicht im Terminal).
 *
 * Siehe PE/COFF-Spezifikation: e_lfanew (Offset 0x3C) zeigt auf die
 * PE-Signatur; IMAGE_FILE_HEADER (20 Byte) folgt direkt danach;
 * Subsystem liegt bei Offset 0x44 im (64-Bit-)IMAGE_OPTIONAL_HEADER64.
 */
function patchPeSubsystemToWindows(exePath) {
  const buf = fs.readFileSync(exePath);
  if (buf.readUInt16LE(0) !== 0x5a4d) {
    throw new Error('Keine gültige PE-Datei (fehlende "MZ"-Signatur).');
  }
  const peOffset = buf.readUInt32LE(0x3c);
  if (buf.readUInt32LE(peOffset) !== 0x00004550) {
    throw new Error('Keine gültige PE-Signatur ("PE\\0\\0") gefunden.');
  }
  const optionalHeaderOffset = peOffset + 4 + 20;
  const magic = buf.readUInt16LE(optionalHeaderOffset);
  if (magic !== 0x20b) {
    throw new Error(`Unerwartetes Optional-Header-Format (Magic 0x${magic.toString(16)}), erwartet PE32+ (0x20b).`);
  }
  const subsystemOffset = optionalHeaderOffset + 0x44;
  const current = buf.readUInt16LE(subsystemOffset);
  const IMAGE_SUBSYSTEM_WINDOWS_GUI = 2;
  if (current === IMAGE_SUBSYSTEM_WINDOWS_GUI) return; // bereits gesetzt
  buf.writeUInt16LE(IMAGE_SUBSYSTEM_WINDOWS_GUI, subsystemOffset);
  fs.writeFileSync(exePath, buf);
}

function step(label, fn) {
  process.stdout.write(`\n==> ${label}\n`);
  fn();
}

function main() {
  if (process.platform !== 'win32') {
    console.error('Dieser Build erzeugt eine Windows-.exe und muss unter Windows ausgeführt werden.');
    process.exit(1);
  }

  step('Bereinige build/.tmp und dist/', () => {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
    fs.rmSync(DIST_DIR, { recursive: true, force: true });
    fs.mkdirSync(TMP_DIR, { recursive: true });
    fs.mkdirSync(DIST_DIR, { recursive: true });
  });

  step('Generiere eingebettete UI-Assets (src/server/embedded-assets.generated.js)', () => {
    fs.rmSync(GENERATED_ASSETS_PATH, { force: true });
    fs.writeFileSync(GENERATED_ASSETS_PATH, buildEmbeddedAssetsSource(UI_DIR));
  });

  try {
    step('Bündle Server + Core-Engine mit esbuild (src/server/main.js -> build/.tmp/bundle.cjs)', () => {
      esbuild.buildSync({
        entryPoints: [path.join(ROOT, 'src', 'server', 'main.js')],
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node22',
        minify: true,
        outfile: BUNDLE_PATH,
      });
    });
  } finally {
    // Die generierte Datei ist reines Build-Artefakt (siehe .gitignore) und
    // soll den Quellcode-Baum nicht dauerhaft verschmutzen; esbuild hat ihren
    // Inhalt zu diesem Zeitpunkt bereits ins Bundle kopiert.
    step('Entferne temporäre src/server/embedded-assets.generated.js wieder', () => {
      fs.rmSync(GENERATED_ASSETS_PATH, { force: true });
    });
  }

  step('Schreibe SEA-Konfiguration', () => {
    fs.writeFileSync(
      SEA_CONFIG_PATH,
      JSON.stringify(
        {
          main: 'bundle.cjs',
          output: 'sea-prep.blob',
          disableExperimentalSEAWarning: true,
        },
        null,
        2
      )
    );
  });

  step('Erzeuge SEA-Blob (node --experimental-sea-config)', () => {
    execFileSync(process.execPath, ['--experimental-sea-config', SEA_CONFIG_PATH], {
      cwd: TMP_DIR,
      stdio: 'inherit',
    });
  });

  step(`Kopiere node.exe als Basis für ${EXE_NAME}`, () => {
    fs.copyFileSync(process.execPath, EXE_PATH);
  });

  step('Injiziere SEA-Blob in die Kopie (postject)', () => {
    const seaFuse = readSeaFuseFromNodeBinary(EXE_PATH);
    console.log(`Verwende SEA-Fuse: ${seaFuse}`);
    const postjectCli = require.resolve('postject/dist/cli.js');
    execFileSync(
      process.execPath,
      [postjectCli, EXE_PATH, 'NODE_SEA_BLOB', BLOB_PATH, '--sentinel-fuse', seaFuse, '--overwrite'],
      { stdio: 'inherit' }
    );
  });

  step('Patche PE-Subsystem auf WINDOWS (kein Konsolenfenster)', () => {
    patchPeSubsystemToWindows(EXE_PATH);
  });

  step('Kopiere UI-Dateien zusätzlich nach dist/ui (nur Referenz/Debugging, zur Laufzeit NICHT benötigt)', () => {
    // Seit V1.2 sind die UI-Assets direkt in die .exe eingebettet (siehe
    // oben, "Generiere eingebettete UI-Assets"), die Anwendung benötigt
    // diesen Ordner zur Laufzeit nicht mehr. Er wird dennoch zur
    // menschlichen Inspektion (z. B. Diff gegen eine künftige UI-Änderung)
    // mitgeliefert, ist aber keine Voraussetzung mehr für den Betrieb der
    // .exe — insbesondere kann die .exe allein kopiert/verteilt werden.
    const uiDist = path.join(DIST_DIR, 'ui');
    fs.cpSync(path.join(ROOT, 'ui'), uiDist, { recursive: true });
  });

  step('Fertig', () => {
    const stat = fs.statSync(EXE_PATH);
    console.log(`${EXE_PATH} (${(stat.size / 1024 / 1024).toFixed(1)} MB)`);
    console.log(
      'Verteilung: dist/ExcelImageExporter.exe genügt allein (UI ist eingebettet). ' +
        'dist/ui/ liegt nur zur Referenz bei und muss nicht mitkopiert werden.'
    );
  });
}

if (require.main === module) {
  main();
}

module.exports = { buildEmbeddedAssetsSource };
