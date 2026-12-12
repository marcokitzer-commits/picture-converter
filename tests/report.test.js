'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { writeReportCsv } = require('../src/core/report');

test('CSV-Bericht: Spalten, Trennzeichen und Sonderzeichen-Escaping', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ekk-report-')), 'report.csv');
  writeReportCsv(file, [
    { rowNum: 2, article: '10500506', fabric: '3MG31030777', exportFilename: 'i10500506.jpg', status: 'SUCCESS', reason: '' },
    { rowNum: 3, article: '10500496', fabric: '3ME10105216', exportFilename: '', status: 'ERROR', reason: 'Bild nicht gefunden' },
    { rowNum: 4, article: 'X;Y', fabric: 'F"1"', exportFilename: '', status: 'ERROR', reason: 'Enthält; Semikolon' },
  ]);

  const content = fs.readFileSync(file, 'utf8');
  const lines = content.replace(/^﻿/, '').split('\r\n').filter(Boolean);

  assert.equal(lines[0], 'Excel-Zeile;Artikelnummer;Fabric-Artikelnummer;Export-Dateiname;Status;Fehlergrund');
  assert.equal(lines[1], '2;10500506;3MG31030777;i10500506.jpg;SUCCESS;');
  assert.equal(lines[2], '3;10500496;3ME10105216;;ERROR;Bild nicht gefunden');
  assert.equal(lines[3], '4;"X;Y";"F""1""";;ERROR;"Enthält; Semikolon"');
});
