'use strict';

const { readRelationships } = require('./rels');

/**
 * Baut eine Map von vm-Index (wie er in Zellattributen "vm" auftaucht, 1-basiert)
 * -> { partName } für Bilder, die über das neue Excel Rich-Data-Format
 * ("Bilder in Zellen") eingebettet sind.
 *
 * Zuordnungskette (siehe docs/ARCHITECTURE.md):
 *   Zelle vm="N" (1-basiert)
 *     -> xl/metadata.xml: valueMetadata/bk[N-1]/rc/@v = K
 *     -> xl/metadata.xml: futureMetadata/bk[*] mit xlrd:rvb/@i == K  (Reihenfolge nicht garantiert == K)
 *     -> rdrichvalue.xml: rvData/rv[K] (0-basiert), erster <v> = J
 *     -> richValueRel.xml: rel[J] (0-basiert, Dateireihenfolge) -> r:id
 *     -> richValueRel.xml.rels: r:id -> Target (Bild-Part)
 *
 * Gibt zusätzlich Diagnoseinformationen zurück, wenn die Struktur unerwartet ist
 * (z. B. Rich-Value-Typ ist kein _localImage-Bild), damit der Aufrufer die
 * betroffene Zeile als Fehler markieren kann statt sie stillschweigend zu ignorieren.
 */
function buildRichDataImageIndex(pkg) {
  const result = {
    /** @type {Map<number, {partName: string}|{error: string}>} vm (1-basiert) -> Auflösung */
    byVm: new Map(),
    available: false,
  };

  if (!pkg.hasPart('xl/metadata.xml') || !pkg.hasPart('xl/richData/rdrichvalue.xml')) {
    return result;
  }
  if (!pkg.hasPart('xl/richData/richValueRel.xml')) {
    return result;
  }

  result.available = true;

  const metadata = pkg.readXml('xl/metadata.xml');
  const rvDataXml = pkg.readXml('xl/richData/rdrichvalue.xml');
  const structureXml = pkg.hasPart('xl/richData/rdrichvaluestructure.xml')
    ? pkg.readXml('xl/richData/rdrichvaluestructure.xml')
    : null;

  const relMap = readRelationships(
    pkg,
    'xl/richData/_rels/richValueRel.xml.rels',
    'xl/richData/richValueRel.xml'
  );
  const richValueRelXml = pkg.readXml('xl/richData/richValueRel.xml');
  const relList = asArray(richValueRelXml?.richValueRels?.rel).map((r) => r['@_r:id'] ?? r['@_id']);

  // structure-type je rv-Eintrag ermitteln (rv/@s ist Index in rdrichvaluestructure.xml/s[])
  const structures = asArray(structureXml?.rvStructures?.s);
  const structureIsLocalImage = structures.map((s) => s['@_t'] === '_localImage');

  const rvList = asArray(rvDataXml?.rvData?.rv);

  // futureMetadata/bk[*] in Dateireihenfolge, jeweils mit rvb/@i Attribut
  const futureBk = asArray(metadata?.metadata?.futureMetadata?.bk);
  const rvbIndexByBkPosition = futureBk.map((bk) => {
    const ext = bk?.extLst?.ext;
    const extList = asArray(ext);
    for (const e of extList) {
      const rvb = e['xlrd:rvb'];
      if (rvb && rvb['@_i'] !== undefined) return Number(rvb['@_i']);
    }
    return null;
  });

  const valueMetadataBk = asArray(metadata?.metadata?.valueMetadata?.bk);

  valueMetadataBk.forEach((bk, idx) => {
    const vm = idx + 1; // vm-Attribut ist 1-basiert
    const rc = bk?.rc;
    if (!rc || rc['@_t'] !== '1') {
      return; // kein Rich-Value-Verweis (anderer Metadatentyp)
    }
    const k = Number(rc['@_v']);
    if (!Number.isInteger(k) || k < 0 || k >= rvbIndexByBkPosition.length) {
      result.byVm.set(vm, { error: 'Ungültiger futureMetadata-Verweis' });
      return;
    }
    const rvIndex = rvbIndexByBkPosition[k];
    if (rvIndex == null || rvIndex < 0 || rvIndex >= rvList.length) {
      result.byVm.set(vm, { error: 'Ungültiger rdrichvalue-Verweis' });
      return;
    }
    const rv = rvList[rvIndex];
    const structIdx = rv['@_s'] !== undefined ? Number(rv['@_s']) : 0;
    if (structureIsLocalImage.length && structureIsLocalImage[structIdx] === false) {
      result.byVm.set(vm, { error: 'Rich-Value ist kein Bild (nicht unterstützter Rich-Data-Typ)' });
      return;
    }
    const values = asArray(rv.v);
    if (!values.length) {
      result.byVm.set(vm, { error: 'Rich-Value ohne Werte' });
      return;
    }
    const relIndex = Number(values[0]);
    if (!Number.isInteger(relIndex) || relIndex < 0 || relIndex >= relList.length) {
      result.byVm.set(vm, { error: 'Ungültiger richValueRel-Index' });
      return;
    }
    const rId = relList[relIndex];
    const partName = relMap.get(rId);
    if (!partName) {
      result.byVm.set(vm, { error: 'Bild-Relationship nicht auflösbar' });
      return;
    }
    result.byVm.set(vm, { partName });
  });

  return result;
}

function asArray(v) {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

module.exports = { buildRichDataImageIndex };
