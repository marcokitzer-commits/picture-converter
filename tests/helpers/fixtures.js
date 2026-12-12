'use strict';

const AdmZip = require('adm-zip');
const path = require('path');
const fs = require('fs');

const REAL_TEST_FILE = path.join(__dirname, '..', '..', '_test bilder.xlsx');

function realTestFileExists() {
  return fs.existsSync(REAL_TEST_FILE);
}

function realTestFilePath() {
  return REAL_TEST_FILE;
}

/** Ersetzt xl/worksheets/sheet1.xml in der echten Testdatei durch eigenen XML-Text (für Fehlerfall-Tests). */
function withReplacedSheetXml(sheetXml) {
  const zip = new AdmZip(REAL_TEST_FILE);
  zip.updateFile('xl/worksheets/sheet1.xml', Buffer.from(sheetXml, 'utf8'));
  return zip.toBuffer();
}

function writeBufferToTempFile(buffer, name) {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ekk-test-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, buffer);
  return file;
}

/**
 * Baut eine minimale synthetische XLSX-Datei mit klassischem (zellverankertem)
 * Zeichnungsbild in Zeile 2, Spalte D (oneCellAnchor -> blip -> media/image1.png).
 * Enthält nur die Parts, die unsere Parser tatsächlich lesen (kein vollständiges
 * OOXML-Paket im Sinne einer von Excel erzeugten Datei, aber strukturell
 * äquivalent für die relevanten Teile).
 */
function buildLegacyDrawingFixture({ pngBuffer, article = '12345678', fabric = 'FAB123' }) {
  const zip = new AdmZip();

  zip.addFile(
    'xl/workbook.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
      'utf8'
    )
  );

  zip.addFile(
    'xl/_rels/workbook.xml.rels',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`,
      'utf8'
    )
  );

  zip.addFile(
    'xl/worksheets/sheet1.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>
<row r="1"><c r="A1" t="str"><v>Artikelnr.</v></c></row>
<row r="2"><c r="A2" t="str"><v>${article}</v></c><c r="B2" t="str"><v>${fabric}</v></c></row>
</sheetData>
</worksheet>`,
      'utf8'
    )
  );

  zip.addFile(
    'xl/worksheets/_rels/sheet1.xml.rels',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>
</Relationships>`,
      'utf8'
    )
  );

  zip.addFile(
    'xl/drawings/drawing1.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<xdr:oneCellAnchor>
<xdr:from><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
<xdr:ext cx="100000" cy="100000"/>
<xdr:pic>
<xdr:blipFill><a:blip r:embed="rId1"/></xdr:blipFill>
</xdr:pic>
<xdr:clientData/>
</xdr:oneCellAnchor>
</xdr:wsDr>`,
      'utf8'
    )
  );

  zip.addFile(
    'xl/drawings/_rels/drawing1.xml.rels',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>
</Relationships>`,
      'utf8'
    )
  );

  zip.addFile('xl/media/image1.png', pngBuffer);

  return zip.toBuffer();
}

module.exports = {
  realTestFileExists,
  realTestFilePath,
  withReplacedSheetXml,
  writeBufferToTempFile,
  buildLegacyDrawingFixture,
};
