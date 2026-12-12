'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { exec } = require('child_process');

const { runExport } = require('../core/exportEngine');
const { pickOutputFolder, openPath } = require('./dialogs');
const { resolveAsset, isEmbedded, embeddedAssetCount } = require('./assets');
const { createLogger } = require('./diagnostics');

const isPackaged = (() => {
  try {
    const sea = require('node:sea');
    return sea.isSea();
  } catch {
    return false;
  }
})();

// V1.2-Bugfix (Multi-PC "Nicht gefunden"): Die UI-Dateien werden seit V1.2
// NICHT mehr zwingend aus einem Ordner neben der .exe gelesen, sondern sind
// als Base64-Strings direkt in die Binärdatei eingebettet (siehe
// src/server/assets.js + build/build-win.js, Schritt "Generiere eingebettete
// UI-Assets"). UI_DIR dient nur noch als Fallback für den Entwicklungsmodus
// (`npm start`, Tests) bzw. als zusätzliche Absicherung, falls ein
// eingebettetes Asset wider Erwarten fehlen sollte.
const UI_DIR = isPackaged
  ? path.join(path.dirname(process.execPath), 'ui')
  : path.join(__dirname, '..', '..', 'ui');

// Logverzeichnis: neben der .exe (Fallback: OS-Temp), damit auf jedem
// Zielrechner nachvollziehbar ist, warum die UI ggf. nicht geladen werden
// konnte — unabhängig vom patchten PE-Subsystem (WINDOWS_GUI), bei dem
// console.log/-error sonst ins Leere liefen (siehe diagnostics.js).
const logger = createLogger(isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..', '..'));
// Fester Standardport für einfaches lokales Wiederfinden; 0 (vom OS zugewiesen)
// falls dieser belegt ist. Über PORT env überschreibbar (z. B. für Tests).
const PORT = process.env.PORT ? Number(process.env.PORT) : 51837;
const AUTO_OPEN_BROWSER = process.env.APP_NO_AUTO_OPEN !== '1';

// Hochgeladene Excel-Dateien landen pro Upload in einem eigenen, zufällig
// benannten Unterordner des OS-Temp-Verzeichnisses – nie im gewählten
// Zielordner des Nutzers, nie unter einem vom Client frei wählbaren Pfad.
const UPLOAD_ROOT = path.join(os.tmpdir(), 'excel-image-exporter-uploads');
const MAX_UPLOAD_BYTES = 300 * 1024 * 1024; // großzügig, aber begrenzt (Rangepläne mit vielen Bildern)

/** Laufende Exporte je Job-ID, damit die UI den Fortschritt per Polling abfragen kann. */
const jobs = new Map();

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    sendJson(res, 500, { error: err.message || 'Unbekannter Fehler' });
  });
});

async function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/') {
    return serveAsset(res, '/');
  }
  if (req.method === 'GET' && (url.pathname === '/app.js' || url.pathname === '/style.css')) {
    return serveAsset(res, url.pathname);
  }
  if (req.method === 'GET' && url.pathname.startsWith('/design/')) {
    return serveAsset(res, url.pathname);
  }

  if (req.method === 'POST' && url.pathname === '/api/upload-xlsx') {
    return handleUploadXlsx(req, res);
  }

  if (req.method === 'POST' && url.pathname === '/api/validate-folder') {
    const body = await readJsonBody(req);
    return sendJson(res, 200, validateFolder(body.path));
  }

  if (req.method === 'POST' && url.pathname === '/api/pick-folder') {
    const folder = await pickOutputFolder();
    return sendJson(res, 200, { path: folder });
  }

  if (req.method === 'POST' && url.pathname === '/api/export') {
    const body = await readJsonBody(req);
    const { xlsxPath, outputDir } = body;
    if (!xlsxPath || !outputDir) {
      return sendJson(res, 400, { error: 'Excel-Datei und Zielordner müssen ausgewählt sein.' });
    }
    if (!fs.existsSync(xlsxPath)) {
      return sendJson(res, 400, {
        error: 'Die hochgeladene Excel-Datei wurde nicht gefunden. Bitte Datei erneut auswählen.',
      });
    }

    const jobId = crypto.randomUUID();
    const job = { status: 'running', progress: { done: 0, total: 0 }, result: null, error: null };
    jobs.set(jobId, job);

    runExport({
      xlsxPath,
      outputDir,
      onProgress: (p) => {
        job.progress = p;
      },
    })
      .then((result) => {
        job.status = 'done';
        job.result = result;
      })
      .catch((err) => {
        job.status = 'failed';
        job.error = err.message;
      })
      .finally(() => {
        cleanupUpload(xlsxPath);
      });

    return sendJson(res, 200, { jobId });
  }

  if (req.method === 'GET' && url.pathname === '/api/export-status') {
    const jobId = url.searchParams.get('jobId');
    const job = jobs.get(jobId);
    if (!job) return sendJson(res, 404, { error: 'Unbekannter Export-Job.' });
    return sendJson(res, 200, job);
  }

  if (req.method === 'POST' && url.pathname === '/api/open-path') {
    const body = await readJsonBody(req);
    if (!body.path) return sendJson(res, 400, { error: 'Kein Pfad angegeben.' });
    await openPath(body.path);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && url.pathname === '/api/shutdown') {
    sendJson(res, 200, { ok: true });
    setTimeout(() => process.exit(0), 200);
    return;
  }

  logger.warn('Unbekannte Route angefragt', { method: req.method, path: url.pathname });
  sendJson(res, 404, { error: 'Nicht gefunden' });
}

/**
 * Nimmt die rohen Bytes einer vom Nutzer im Browser ausgewählten/gezogenen
 * XLSX-Datei entgegen (kein natives Dialogfenster nötig, siehe
 * src/server/dialogs.js für die Begründung) und speichert sie in einem
 * eigenen, serverseitig erzeugten Temp-Ordner. Der Browser liefert dabei nur
 * den Dateinamen und die Bytes, nie einen vollständigen lokalen Pfad – das
 * ist eine Browser-Sicherheitsgrenze (File-API), auf die sich dieser Server
 * nicht hinwegsetzt; der tatsächliche Lesepfad wird ausschließlich
 * serverseitig bestimmt.
 */
async function handleUploadXlsx(req, res) {
  const rawName = req.headers['x-file-name'] || '';
  let originalName;
  try {
    originalName = decodeURIComponent(rawName);
  } catch {
    originalName = '';
  }
  const safeBase = path.basename(originalName).replace(/[^A-Za-z0-9 ._-]/g, '_');
  if (!safeBase || !/\.xlsx$/i.test(safeBase)) {
    return sendJson(res, 400, { error: 'Nur .xlsx-Dateien werden unterstützt.' });
  }

  let buffer;
  try {
    buffer = await readRawBody(req, MAX_UPLOAD_BYTES);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  // XLSX ist ein ZIP-Container; die ersten zwei Bytes ("PK") sind die
  // ZIP-Signatur. Damit erkennen wir falsch benannte/beschädigte Dateien,
  // ohne uns blind auf die Dateiendung zu verlassen.
  if (buffer.length < 2 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    return sendJson(res, 400, {
      error: 'Die Datei ist keine gültige Excel-Datei (.xlsx-Zip-Signatur fehlt).',
    });
  }

  const uploadDir = path.join(UPLOAD_ROOT, crypto.randomUUID());
  fs.mkdirSync(uploadDir, { recursive: true });
  const destPath = path.join(uploadDir, safeBase);
  fs.writeFileSync(destPath, buffer);

  return sendJson(res, 200, { path: destPath, fileName: safeBase, size: buffer.length });
}

function cleanupUpload(xlsxPath) {
  try {
    if (path.resolve(xlsxPath).startsWith(path.resolve(UPLOAD_ROOT) + path.sep)) {
      fs.rmSync(path.dirname(xlsxPath), { recursive: true, force: true });
    }
  } catch {
    // Aufräumen ist best-effort; ein Fehlschlag darf den Export-Job nicht beeinträchtigen.
  }
}

/**
 * Prüft einen vom Nutzer eingegebenen oder per Dialog gewählten Zielordner-
 * Pfad, ohne auf den nativen Ordnerdialog angewiesen zu sein (robuste
 * Alternative: manuelle Pfadeingabe im Frontend). Legt den Ordner bei Bedarf
 * an (idempotent, identisch zum Verhalten beim eigentlichen Export).
 */
function validateFolder(targetPath) {
  if (!targetPath || typeof targetPath !== 'string' || !targetPath.trim()) {
    return { ok: false, error: 'Kein Zielordner angegeben.' };
  }
  try {
    fs.mkdirSync(targetPath, { recursive: true });
    fs.accessSync(targetPath, fs.constants.W_OK);
    return { ok: true, path: targetPath };
  } catch (err) {
    return { ok: false, error: `Zielordner ist nicht nutzbar: ${err.message}` };
  }
}

/**
 * Liefert ein UI-Asset (HTML/JS/CSS) aus. Löst zuerst gegen die in die .exe
 * eingebetteten Assets auf (V1.2-Fix), fällt im Entwicklungsmodus auf das
 * Lesen von Platte zurück (siehe assets.js). Protokolliert Fehlschläge mit
 * technischem Kontext (Pfad, eingebettet ja/nein, UI_DIR) — NIE mit
 * Excel-/Nutzdaten — damit ein "Nicht gefunden" künftig sofort über die
 * Logdatei diagnostizierbar ist, statt nur eine generische Browsermeldung
 * zu zeigen.
 */
function serveAsset(res, urlPath) {
  const asset = resolveAsset(urlPath, UI_DIR);
  if (!asset) {
    logger.error('UI-Asset konnte nicht ausgeliefert werden', {
      urlPath,
      embedded: isEmbedded(),
      embeddedAssetCount: embeddedAssetCount(),
      uiDirFallback: UI_DIR,
      uiDirFallbackExists: (() => {
        try {
          return fs.existsSync(UI_DIR);
        } catch {
          return false;
        }
      })(),
    });
    res.writeHead(404);
    res.end('Nicht gefunden');
    return;
  }
  res.writeHead(200, { 'Content-Type': asset.mime });
  res.end(asset.data);
}

function sendJson(res, status, obj) {
  const data = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(data);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        reject(new Error('Anfrage zu groß'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Ungültige Anfrage'));
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Datei zu groß.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

server.on('error', (err) => {
  logger.error('Serverfehler', { code: err.code, message: err.message });
  if (err.code === 'EADDRINUSE' && PORT !== 0) {
    logger.warn(`Port ${PORT} belegt — versuche vom OS zugewiesenen freien Port.`);
    server.listen(0, '127.0.0.1');
  } else {
    throw err;
  }
});

// Startdiagnose: Diese Werte beantworten direkt die typischen Multi-PC-
// Fehlerbilder (siehe V1.2-Bugfix) — ist die Anwendung gepackt, wird sie
// tatsächlich über node:sea erkannt, sind die UI-Assets eingebettet
// (Soll: ja, Soll-Anzahl der Dateien), welcher Port wurde tatsächlich belegt.
// Enthält bewusst KEINE Excel-/Nutzdaten.
logger.info('Excel Image Exporter startet', {
  isPackaged,
  execPath: process.execPath,
  cwd: process.cwd(),
  platform: process.platform,
  nodeVersion: process.version,
  uiAssetsEmbedded: isEmbedded(),
  embeddedAssetCount: embeddedAssetCount(),
  uiDirFallback: UI_DIR,
  logFile: logger.logPath,
});

if (!isEmbedded()) {
  logger.warn(
    'UI-Assets sind NICHT eingebettet (Entwicklungsmodus oder fehlerhafter Build) — Server liest UI-Dateien von Platte.',
    { uiDirFallback: UI_DIR, uiDirFallbackExists: fs.existsSync(UI_DIR) }
  );
}

process.on('uncaughtException', (err) => {
  logger.error('Unbehandelte Ausnahme (uncaughtException)', { message: err.message, stack: err.stack });
});
process.on('unhandledRejection', (reason) => {
  logger.error('Unbehandelte Promise-Ablehnung (unhandledRejection)', {
    message: reason && reason.message ? reason.message : String(reason),
  });
});

server.listen(PORT, '127.0.0.1', () => {
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/`;
  logger.info(`Excel Image Exporter läuft unter ${url}`, { port });
  if (AUTO_OPEN_BROWSER) openInDefaultBrowser(url);
});

function openInDefaultBrowser(url) {
  try {
    if (process.platform === 'win32') {
      exec(`start "" "${url}"`, { windowsHide: true }, (err) => {
        if (err) logger.error('Browser konnte nicht automatisch gestartet werden', { message: err.message });
      });
    } else {
      exec(`xdg-open "${url}" || open "${url}"`);
    }
  } catch (err) {
    logger.error('Browser konnte nicht automatisch gestartet werden (Ausnahme)', { message: err.message });
  }
}

module.exports = { server };
