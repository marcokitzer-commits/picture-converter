'use strict';

const AdmZip = require('adm-zip');
const { XMLParser } = require('fast-xml-parser');

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  preserveOrder: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
});

/**
 * Lädt eine XLSX-Datei (ZIP-Container) und stellt Lesezugriff auf die
 * enthaltenen Teile (XML-Parts und Binärdaten, z. B. Bilder) bereit.
 */
class XlsxPackage {
  constructor(filePath) {
    this._zip = new AdmZip(filePath);
    this._entriesByName = new Map();
    for (const entry of this._zip.getEntries()) {
      this._entriesByName.set(entry.entryName.replace(/\\/g, '/'), entry);
    }
  }

  hasPart(partName) {
    return this._entriesByName.has(normalize(partName));
  }

  /** Liefert den rohen Binärinhalt eines Teils, oder null falls nicht vorhanden. */
  readBinary(partName) {
    const entry = this._entriesByName.get(normalize(partName));
    if (!entry) return null;
    return entry.getData();
  }

  /** Liefert den Textinhalt (UTF-8) eines Teils, oder null falls nicht vorhanden. */
  readText(partName) {
    const data = this.readBinary(partName);
    return data ? data.toString('utf8') : null;
  }

  /** Liefert ein geparstes XML-Objekt eines Teils, oder null falls nicht vorhanden. */
  readXml(partName) {
    const text = this.readText(partName);
    if (text == null) return null;
    return xmlParser.parse(text);
  }

  listParts() {
    return Array.from(this._entriesByName.keys());
  }
}

function normalize(partName) {
  return partName.replace(/^\/+/, '').replace(/\\/g, '/');
}

/**
 * Löst einen relativen Ziel-Pfad aus einer .rels-Datei gegen den Ordner
 * auf, in dem das Quell-Part liegt (OPC-Konvention: Targets sind relativ
 * zum Ordner des Parts, dessen _rels/-Unterordner sie enthält).
 */
function resolveRelTarget(sourcePartName, target) {
  if (target.startsWith('/')) return normalize(target);
  const sourceDir = sourcePartName.includes('/')
    ? sourcePartName.slice(0, sourcePartName.lastIndexOf('/'))
    : '';
  const combined = sourceDir ? `${sourceDir}/${target}` : target;
  return normalize(resolveDots(combined));
}

function resolveDots(path) {
  const parts = path.split('/');
  const out = [];
  for (const p of parts) {
    if (p === '.' || p === '') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  return out.join('/');
}

module.exports = { XlsxPackage, resolveRelTarget };
