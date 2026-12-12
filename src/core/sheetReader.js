'use strict';

/**
 * Liest xl/sharedStrings.xml und liefert ein Array von Strings (Index = si).
 */
function readSharedStrings(pkg) {
  if (!pkg.hasPart('xl/sharedStrings.xml')) return [];
  const xml = pkg.readXml('xl/sharedStrings.xml');
  const items = asArray(xml?.sst?.si);
  return items.map((si) => extractText(si));
}

function extractText(si) {
  if (si == null) return '';
  if (typeof si === 'string') return si;
  if (si.t !== undefined) return textValue(si.t);
  // Rich text: <si><r><t>..</t></r><r><t>..</t></r></si>
  const runs = asArray(si.r);
  if (runs.length) {
    return runs.map((r) => textValue(r.t)).join('');
  }
  return '';
}

function textValue(t) {
  if (t == null) return '';
  if (typeof t === 'string') return t;
  if (typeof t === 'object' && '#text' in t) return String(t['#text']);
  return String(t);
}

/** Spaltenbuchstaben aus einer Zellreferenz wie "D12" extrahieren -> "D". */
function columnOf(cellRef) {
  const m = /^([A-Z]+)(\d+)$/.exec(cellRef);
  return m ? m[1] : null;
}

function rowNumberOf(cellRef) {
  const m = /^([A-Z]+)(\d+)$/.exec(cellRef);
  return m ? Number(m[2]) : null;
}

/**
 * Liest ein Worksheet und liefert eine Liste von Zeilen mit den für den
 * Bildexport relevanten Spalten A (Artikelnummer), B (Fabric-Nr., Spalte
 * konfigurierbar), C (Ziel-Dateiname) und D (rohe Zellinfo inkl. vm-Attribut
 * für Rich-Data-Bildauflösung).
 *
 * @param {import('./xlsxPackage').XlsxPackage} pkg
 * @param {string} sheetPartName z. B. "xl/worksheets/sheet1.xml"
 */
function readSheetRows(pkg, sheetPartName) {
  const sharedStrings = readSharedStrings(pkg);
  const xml = pkg.readXml(sheetPartName);
  const rows = asArray(xml?.worksheet?.sheetData?.row);

  return rows.map((row) => {
    const rowNum = Number(row['@_r']);
    const cells = asArray(row.c);
    const byColumn = {};
    for (const c of cells) {
      const ref = c['@_r'];
      const col = columnOf(ref);
      if (!col) continue;
      byColumn[col] = {
        ref,
        type: c['@_t'] ?? null,
        vm: c['@_vm'] !== undefined ? Number(c['@_vm']) : null,
        value: cellValue(c, sharedStrings),
        formula: c.f !== undefined ? textValue(typeof c.f === 'object' ? c.f['#text'] : c.f) : null,
      };
    }
    return { rowNum, columns: byColumn };
  });
}

function cellValue(c, sharedStrings) {
  const type = c['@_t'];
  if (type === 'str' || type === 'n' || type === undefined) {
    const raw = c.v;
    if (raw === undefined) return null;
    return typeof raw === 'object' ? raw['#text'] : raw;
  }
  if (type === 's') {
    const idx = Number(typeof c.v === 'object' ? c.v['#text'] : c.v);
    return sharedStrings[idx] ?? null;
  }
  if (type === 'e') {
    return null; // Formelfehler, z. B. #VALUE! bei Rich-Data-Zellen (Bildwert, kein Text)
  }
  if (type === 'b') {
    const raw = typeof c.v === 'object' ? c.v['#text'] : c.v;
    return raw === '1';
  }
  return c.v !== undefined ? (typeof c.v === 'object' ? c.v['#text'] : c.v) : null;
}

function asArray(v) {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

module.exports = { readSharedStrings, readSheetRows, columnOf, rowNumberOf };
