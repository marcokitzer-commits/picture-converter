'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * Datei-basiertes Diagnose-Logging.
 *
 * Hintergrund (V1.2-Bugfix): Die `.exe` wird mit gepatchtem PE-Subsystem
 * (WINDOWS statt CONSOLE) ausgeliefert, damit beim Doppelklick kein
 * Konsolenfenster erscheint (siehe build/build-win.js). Das hat eine wichtige
 * Nebenwirkung: `console.log`/`console.error` landen dadurch ins Leere – es
 * gibt kein Terminal, das sie anzeigen könnte, und ohne `> log.txt`-
 * Umleitung durch den Nutzer sind sie für niemanden sichtbar. Genau das hat
 * die Diagnose des Multi-PC-Bugs (V1.2) erschwert: Auf betroffenen Rechnern
 * gab es außer der generischen Browermeldung "Nicht gefunden" keinerlei
 * Hinweis auf die Ursache.
 *
 * Diese Datei schreibt daher strukturierte, zeitgestempelte Diagnose-Zeilen
 * in eine lokale Logdatei neben der .exe (Fallback: OS-Temp-Verzeichnis,
 * falls der Ordner neben der .exe schreibgeschützt ist, z. B. "Programme"-
 * artige Pfade mit eingeschränkten Rechten). Es werden NIE Excel-Inhalte,
 * Artikelnummern oder sonstige Nutzdaten geloggt – ausschließlich technische
 * Metadaten (Pfade zu UI-Assets, Portnummern, Fehlertypen/-meldungen).
 */

function resolveLogDir(baseDir) {
  const primary = path.join(baseDir, 'logs');
  try {
    fs.mkdirSync(primary, { recursive: true });
    fs.accessSync(primary, fs.constants.W_OK);
    return primary;
  } catch {
    const fallback = path.join(os.tmpdir(), 'excel-image-exporter-logs');
    try {
      fs.mkdirSync(fallback, { recursive: true });
      return fallback;
    } catch {
      return null;
    }
  }
}

function createLogger(baseDir) {
  const logDir = resolveLogDir(baseDir);
  const logPath = logDir ? path.join(logDir, 'diagnostics.log') : null;

  // Bei jedem Start eine neue, kurze Historie beginnen, damit die Datei nicht
  // unbegrenzt wächst, aber der jeweils letzte Start nachvollziehbar bleibt.
  if (logPath) {
    try {
      const MAX_BYTES = 2 * 1024 * 1024;
      if (fs.existsSync(logPath) && fs.statSync(logPath).size > MAX_BYTES) {
        fs.rmSync(logPath, { force: true });
      }
    } catch {
      /* best effort */
    }
  }

  function write(level, message, meta) {
    const line = `[${new Date().toISOString()}] [${level}] ${message}${
      meta ? ' ' + JSON.stringify(meta) : ''
    }\n`;
    if (logPath) {
      try {
        fs.appendFileSync(logPath, line);
      } catch {
        /* Logging darf die Anwendung nie zum Absturz bringen. */
      }
    }
    // Zusätzlich auf stdout/stderr, falls die App doch mit sichtbarer Konsole
    // läuft (z. B. `npm start` im Entwicklungsmodus).
    if (level === 'ERROR') {
      try {
        console.error(line.trim());
      } catch {
        /* ignore */
      }
    } else {
      try {
        console.log(line.trim());
      } catch {
        /* ignore */
      }
    }
  }

  return {
    logPath,
    info: (message, meta) => write('INFO', message, meta),
    warn: (message, meta) => write('WARN', message, meta),
    error: (message, meta) => write('ERROR', message, meta),
  };
}

module.exports = { createLogger };
