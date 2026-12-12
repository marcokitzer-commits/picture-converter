'use strict';

const { readRelationships } = require('./rels');

/** Findet den Part-Namen des ersten Arbeitsblatts der Arbeitsmappe. */
function findFirstSheetPart(pkg) {
  const wb = pkg.readXml('xl/workbook.xml');
  const sheets = asArray(wb?.workbook?.sheets?.sheet);
  if (!sheets.length) throw new Error('Keine Arbeitsblätter in der Arbeitsmappe gefunden.');
  const rels = readRelationships(pkg, 'xl/_rels/workbook.xml.rels', 'xl/workbook.xml');
  const first = sheets[0];
  const rId = first['@_r:id'];
  const partName = rels.get(rId);
  if (!partName) throw new Error('Konnte Arbeitsblatt-Relationship nicht auflösen.');
  return { partName, name: first['@_name'] };
}

function asArray(v) {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

module.exports = { findFirstSheetPart };
