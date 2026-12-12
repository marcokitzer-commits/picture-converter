'use strict';

/**
 * Liest eine .rels-Datei (z. B. xl/_rels/workbook.xml.rels) und liefert eine
 * Map von r:id -> aufgelöster Part-Pfad.
 *
 * @param {import('./xlsxPackage').XlsxPackage} pkg
 * @param {string} relsPartName  Pfad der .rels-Datei, z. B. "xl/richData/_rels/richValueRel.xml.rels"
 * @param {string} ownerPartName  Pfad des Parts, zu dem die .rels gehört, z. B. "xl/richData/richValueRel.xml"
 * @returns {Map<string, string>}
 */
function readRelationships(pkg, relsPartName, ownerPartName) {
  const { resolveRelTarget } = require('./xlsxPackage');
  const xml = pkg.readXml(relsPartName);
  const map = new Map();
  if (!xml || !xml.Relationships) return map;
  const rel = xml.Relationships.Relationship;
  const list = Array.isArray(rel) ? rel : rel ? [rel] : [];
  for (const r of list) {
    const id = r['@_Id'];
    const target = r['@_Target'];
    if (!id || !target) continue;
    const mode = r['@_TargetMode'];
    if (mode === 'External') {
      map.set(id, target);
    } else {
      map.set(id, resolveRelTarget(ownerPartName, target));
    }
  }
  return map;
}

/** Standard OPC-Konvention: .rels einer Datei "foo/bar.xml" liegt unter "foo/_rels/bar.xml.rels". */
function relsPathFor(ownerPartName) {
  const slash = ownerPartName.lastIndexOf('/');
  const dir = slash >= 0 ? ownerPartName.slice(0, slash) : '';
  const file = slash >= 0 ? ownerPartName.slice(slash + 1) : ownerPartName;
  return dir ? `${dir}/_rels/${file}.rels` : `_rels/${file}.rels`;
}

module.exports = { readRelationships, relsPathFor };
