'use strict';

const { readRelationships, relsPathFor } = require('./rels');

/**
 * Liest klassische (schwebende, zellverankerte) Excel-Bilder über
 * xl/worksheets/_rels/sheetN.xml.rels -> drawing-Relationship ->
 * xl/drawings/drawingN.xml (oneCellAnchor/twoCellAnchor) -> blip r:embed ->
 * xl/drawings/_rels/drawingN.xml.rels -> media-Datei.
 *
 * Gibt eine Map von Zeilennummer (1-basiert, Excel-Zeile) -> Liste von
 * Treffern zurück, inkl. Spaltenanker, damit der Aufrufer bei mehreren
 * Bildern in derselben Zeile (z. B. Spalte D und E) die richtige Spalte
 * auswählen und Mehrdeutigkeiten erkennen kann.
 */
function buildLegacyDrawingImageIndex(pkg, sheetPartName) {
  const result = { available: false, byRow: new Map() };

  const sheetRelsPath = relsPathFor(sheetPartName);
  if (!pkg.hasPart(sheetRelsPath)) return result;

  const sheetRels = readRelationships(pkg, sheetRelsPath, sheetPartName);
  const drawingPart = [...sheetRels.values()].find((p) => /xl\/drawings\/drawing\d+\.xml$/.test(p));
  if (!drawingPart || !pkg.hasPart(drawingPart)) return result;

  result.available = true;

  const drawingRelsPath = relsPathFor(drawingPart);
  const drawingRels = pkg.hasPart(drawingRelsPath)
    ? readRelationships(pkg, drawingRelsPath, drawingPart)
    : new Map();

  const xml = pkg.readXml(drawingPart);
  const root = xml?.['xdr:wsDr'];
  if (!root) return result;

  const anchors = [
    ...asArray(root['xdr:twoCellAnchor']).map((a) => ({ anchor: a, kind: 'two' })),
    ...asArray(root['xdr:oneCellAnchor']).map((a) => ({ anchor: a, kind: 'one' })),
  ];

  for (const { anchor } of anchors) {
    const from = anchor['xdr:from'];
    if (!from) continue;
    const col = Number(textOf(from['xdr:col']));
    const row = Number(textOf(from['xdr:row']));
    if (!Number.isInteger(row)) continue;

    const pic = anchor['xdr:pic'];
    if (!pic) continue; // andere Shape-Typen (Linien, Textboxen) ignorieren
    const blip = pic?.['xdr:blipFill']?.['a:blip'];
    const rId = blip?.['@_r:embed'];
    if (!rId) continue;
    const partName = drawingRels.get(rId);
    if (!partName) continue;

    const excelRow = row + 1; // Anker ist 0-basiert
    const excelCol = col + 1; // 0-basiert
    const list = result.byRow.get(excelRow) ?? [];
    list.push({ partName, column: excelCol });
    result.byRow.set(excelRow, list);
  }

  return result;
}

function textOf(v) {
  if (v == null) return v;
  if (typeof v === 'object' && '#text' in v) return v['#text'];
  return v;
}

function asArray(v) {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

module.exports = { buildLegacyDrawingImageIndex };
