'use strict';

const fs = require('fs');
const path = require('path');

const { XlsxPackage } = require('./xlsxPackage');
const { findFirstSheetPart } = require('./workbook');
const { readSheetRows } = require('./sheetReader');
const { buildRichDataImageIndex } = require('./richDataImages');
const { buildLegacyDrawingImageIndex } = require('./legacyDrawingImages');
const { convertToJpeg } = require('./imageConvert');
const { writeReportCsv } = require('./report');

const DEFAULT_COLUMNS = { article: 'A', fabric: 'B', filename: 'C', image: 'D' };
const VALID_ARTICLE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/**
 * Führt den vollständigen Export durch: XLSX lesen, Bilder zuordnen,
 * validieren, als JPEG exportieren und einen CSV-Bericht schreiben.
 *
 * @param {object} opts
 * @param {string} opts.xlsxPath
 * @param {string} opts.outputDir
 * @param {(progress: {done:number, total:number, rowNum:number}) => void} [opts.onProgress]
 */
async function runExport({ xlsxPath, outputDir, onProgress }) {
  if (!fs.existsSync(xlsxPath)) {
    throw new Error(`Excel-Datei nicht gefunden: ${xlsxPath}`);
  }
  fs.mkdirSync(outputDir, { recursive: true });

  const pkg = new XlsxPackage(xlsxPath);
  const { partName: sheetPartName } = findFirstSheetPart(pkg);

  const richIndex = buildRichDataImageIndex(pkg);
  const drawIndex = buildLegacyDrawingImageIndex(pkg, sheetPartName);
  const rows = readSheetRows(pkg, sheetPartName);

  const dataRows = rows.filter((r) => isDataRow(r));
  const seenArticles = new Map(); // article -> first rowNum

  const records = [];

  for (const row of dataRows) {
    onProgress?.({ done: records.length, total: dataRows.length, rowNum: row.rowNum });
    const rec = {
      rowNum: row.rowNum,
      article: stringValue(row.columns[DEFAULT_COLUMNS.article]),
      fabric: stringValue(row.columns[DEFAULT_COLUMNS.fabric]),
      exportFilename: '',
      status: 'ERROR',
      reason: '',
    };
    records.push(rec);

    if (!rec.article) {
      rec.reason = 'Fehlende Artikelnummer';
      continue;
    }
    if (!VALID_ARTICLE_RE.test(rec.article)) {
      rec.reason = `Ungültige Artikelnummer für Dateinamen: "${rec.article}"`;
      continue;
    }
    rec.exportFilename = `i${rec.article}.jpg`;

    if (seenArticles.has(rec.article)) {
      rec.reason = `Doppelte Artikelnummer (bereits in Zeile ${seenArticles.get(rec.article)})`;
      continue;
    }
    seenArticles.set(rec.article, rec.rowNum);

    const imageResolution = resolveImageForRow(row, richIndex, drawIndex);
    if (imageResolution.error) {
      rec.reason = imageResolution.error;
      continue;
    }

    const imageBytes = pkg.readBinary(imageResolution.partName);
    if (!imageBytes) {
      rec.reason = `Bilddaten nicht lesbar (${imageResolution.partName})`;
      continue;
    }

    const destPath = path.join(outputDir, rec.exportFilename);
    if (fs.existsSync(destPath)) {
      rec.reason = `Zieldatei existiert bereits, wird nicht überschrieben: ${rec.exportFilename}`;
      continue;
    }

    try {
      const jpeg = await convertToJpeg(imageBytes);
      fs.writeFileSync(destPath, jpeg);
      rec.status = 'SUCCESS';
      rec.reason = '';
    } catch (err) {
      rec.reason = err.message;
    }
  }

  const reportPath = path.join(outputDir, reportFileName());
  writeReportCsv(reportPath, records);

  const successCount = records.filter((r) => r.status === 'SUCCESS').length;
  const errorCount = records.length - successCount;

  return {
    totalRows: records.length,
    successCount,
    errorCount,
    reportPath,
    records,
    fullySuccessful: errorCount === 0 && records.length > 0,
  };
}

function isDataRow(row) {
  if (row.rowNum <= 1) return false; // Zeile 1 ist laut Format immer die Kopfzeile
  const a = row.columns[DEFAULT_COLUMNS.article];
  if (!a) return false;
  const v = stringValue(a);
  return v !== '' && v != null;
}

function stringValue(cell) {
  if (!cell || cell.value == null) return '';
  return String(cell.value).trim();
}

/**
 * Löst das Bild für die Bildspalte einer Zeile auf. Bevorzugt Rich-Data
 * (vm-Attribut), fällt sonst auf klassische Drawing-Anker zurück.
 * Liefert { partName } bei Erfolg oder { error } bei Mehrdeutigkeit /
 * fehlendem Bild.
 */
function resolveImageForRow(row, richIndex, drawIndex) {
  const imageCell = row.columns[DEFAULT_COLUMNS.image];

  if (imageCell && imageCell.vm != null && richIndex.available) {
    const resolved = richIndex.byVm.get(imageCell.vm);
    if (!resolved) return { error: 'Bild nicht gefunden (Rich-Data-Verweis ungültig)' };
    if (resolved.error) return { error: resolved.error };
    return { partName: resolved.partName };
  }

  if (drawIndex.available) {
    const candidates = (drawIndex.byRow.get(row.rowNum) ?? []).filter(
      (c) => c.column === columnIndex(DEFAULT_COLUMNS.image)
    );
    if (candidates.length === 1) return { partName: candidates[0].partName };
    if (candidates.length > 1) {
      return { error: `Mehrere Bilder in Zeile ${row.rowNum}, Spalte ${DEFAULT_COLUMNS.image} nicht eindeutig zuordenbar` };
    }
  }

  return { error: 'Bild nicht gefunden' };
}

function columnIndex(letter) {
  let n = 0;
  for (const ch of letter) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function reportFileName() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `Exportbericht_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}.csv`;
}

module.exports = { runExport, DEFAULT_COLUMNS };
