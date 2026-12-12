'use strict';

const fs = require('fs');

const HEADER = ['Excel-Zeile', 'Artikelnummer', 'Fabric-Artikelnummer', 'Export-Dateiname', 'Status', 'Fehlergrund'];

/**
 * Schreibt den Exportbericht als CSV (Semikolon-getrennt, Excel-DE-freundlich).
 * @param {string} filePath
 * @param {Array<{rowNum:number, article:string, fabric:string, exportFilename:string, status:string, reason:string}>} records
 */
function writeReportCsv(filePath, records) {
  const lines = [HEADER.join(';')];
  for (const r of records) {
    lines.push(
      [csvField(r.rowNum), csvField(r.article), csvField(r.fabric), csvField(r.exportFilename), csvField(r.status), csvField(r.reason)].join(
        ';'
      )
    );
  }
  // BOM, damit Excel UTF-8 (z. B. Umlaute in Fehlermeldungen) korrekt erkennt
  fs.writeFileSync(filePath, '﻿' + lines.join('\r\n') + '\r\n', 'utf8');
}

function csvField(value) {
  const s = value == null ? '' : String(value);
  if (/[;"\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

module.exports = { writeReportCsv };
