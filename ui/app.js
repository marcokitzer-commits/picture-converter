'use strict';

const dropZone = document.getElementById('dropZone');
const xlsxFileInput = document.getElementById('xlsxFileInput');
const dropZoneIdle = document.getElementById('dropZoneIdle');
const dropZoneFile = document.getElementById('dropZoneFile');
const xlsxFileName = document.getElementById('xlsxFileName');
const clearFileBtn = document.getElementById('clearFileBtn');
const xlsxStatus = document.getElementById('xlsxStatus');

const outputDirInput = document.getElementById('outputDir');
const pickFolderBtn = document.getElementById('pickFolderBtn');
const folderStatus = document.getElementById('folderStatus');
const exportBtn = document.getElementById('exportBtn');

const progressCard = document.getElementById('progressCard');
const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');

const resultCard = document.getElementById('resultCard');
const resultTitle = document.getElementById('resultTitle');
const statTotal = document.getElementById('statTotal');
const statSuccess = document.getElementById('statSuccess');
const statError = document.getElementById('statError');
const openReportBtn = document.getElementById('openReportBtn');
const openFolderBtn = document.getElementById('openFolderBtn');

const errorCard = document.getElementById('errorCard');
const errorText = document.getElementById('errorText');

const state = { xlsxPath: null, xlsxFileName: null, outputDir: null, outputDirValid: false, lastResult: null };

function updateExportButton() {
  exportBtn.disabled = !(state.xlsxPath && state.outputDirValid);
}

function showError(message) {
  errorCard.classList.remove('hidden');
  errorText.textContent = message;
}

function hideError() {
  errorCard.classList.add('hidden');
}

function setFieldStatus(el, kind, message) {
  el.textContent = message || '';
  el.classList.remove('field-status--ok', 'field-status--error');
  if (kind === 'ok') el.classList.add('field-status--ok');
  if (kind === 'error') el.classList.add('field-status--error');
}

async function postJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Unbekannter Fehler');
  return data;
}

// ---------------------------------------------------------------------
// Excel-Auswahl: Klick (verstecktes <input type="file">) oder Drag & Drop.
// Es wird kein nativer Windows-Dateidialog mehr verwendet (siehe
// src/server/dialogs.js für die Begründung) — stattdessen werden die
// Datei-Bytes direkt an den lokalen Server hochgeladen.
// ---------------------------------------------------------------------

function resetXlsxSelection() {
  state.xlsxPath = null;
  state.xlsxFileName = null;
  dropZoneIdle.classList.remove('hidden');
  dropZoneFile.classList.add('hidden');
  setFieldStatus(xlsxStatus, null, '');
  updateExportButton();
}

dropZone.addEventListener('click', () => xlsxFileInput.click());
dropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    xlsxFileInput.click();
  }
});
clearFileBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  xlsxFileInput.value = '';
  resetXlsxSelection();
});

xlsxFileInput.addEventListener('change', () => {
  if (xlsxFileInput.files[0]) uploadXlsxFile(xlsxFileInput.files[0]);
});

['dragenter', 'dragover'].forEach((evt) =>
  dropZone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropZone.classList.add('dropzone--active');
  })
);
['dragleave', 'drop'].forEach((evt) =>
  dropZone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropZone.classList.remove('dropzone--active');
  })
);
dropZone.addEventListener('drop', (e) => {
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) uploadXlsxFile(file);
});

async function uploadXlsxFile(file) {
  hideError();
  if (!/\.xlsx$/i.test(file.name)) {
    setFieldStatus(xlsxStatus, 'error', `Ungültiges Dateiformat: "${file.name}" ist keine .xlsx-Datei.`);
    resetXlsxSelection();
    return;
  }

  setFieldStatus(xlsxStatus, null, 'Datei wird hochgeladen…');
  try {
    const bytes = await file.arrayBuffer();
    const res = await fetch('/api/upload-xlsx', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: bytes,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload fehlgeschlagen');

    state.xlsxPath = data.path;
    state.xlsxFileName = data.fileName;
    xlsxFileName.textContent = data.fileName;
    dropZoneIdle.classList.add('hidden');
    dropZoneFile.classList.remove('hidden');
    setFieldStatus(xlsxStatus, 'ok', 'Datei ausgewählt.');
  } catch (err) {
    resetXlsxSelection();
    setFieldStatus(xlsxStatus, 'error', 'Datei konnte nicht übernommen werden: ' + err.message);
  }
  updateExportButton();
}

// ---------------------------------------------------------------------
// Zielordner: nativer Dialog (mit Vordergrund-Fix) + editierbares Textfeld
// als robuste Alternative, falls der native Dialog in einer Umgebung
// einmal nicht nutzbar sein sollte. Beide Wege validieren serverseitig.
// ---------------------------------------------------------------------

let folderDialogHintTimer = null;

pickFolderBtn.addEventListener('click', async () => {
  hideError();
  setFieldStatus(folderStatus, null, 'Dialog wird geöffnet…');
  folderDialogHintTimer = setTimeout(() => {
    setFieldStatus(
      folderStatus,
      null,
      'Der Dialog öffnet sich manchmal hinter dem Browserfenster – ggf. Alt+Tab drücken. ' +
        'Alternativ den Pfad direkt in das Textfeld eintragen.'
    );
  }, 4000);
  try {
    const { path } = await postJson('/api/pick-folder');
    if (path) {
      outputDirInput.value = path;
      await validateFolder(path);
    } else {
      setFieldStatus(folderStatus, null, '');
    }
  } catch (err) {
    setFieldStatus(folderStatus, 'error', 'Zielordner konnte nicht ausgewählt werden: ' + err.message);
  } finally {
    clearTimeout(folderDialogHintTimer);
  }
});

let folderValidateTimer = null;
outputDirInput.addEventListener('input', () => {
  state.outputDirValid = false;
  updateExportButton();
  clearTimeout(folderValidateTimer);
  const value = outputDirInput.value.trim();
  if (!value) {
    setFieldStatus(folderStatus, null, '');
    return;
  }
  setFieldStatus(folderStatus, null, 'Wird geprüft…');
  folderValidateTimer = setTimeout(() => validateFolder(value), 500);
});

async function validateFolder(targetPath) {
  try {
    const data = await postJson('/api/validate-folder', { path: targetPath });
    if (data.ok) {
      state.outputDir = targetPath;
      state.outputDirValid = true;
      setFieldStatus(folderStatus, 'ok', 'Zielordner ist nutzbar.');
    } else {
      state.outputDirValid = false;
      setFieldStatus(folderStatus, 'error', data.error);
    }
  } catch (err) {
    state.outputDirValid = false;
    setFieldStatus(folderStatus, 'error', err.message);
  }
  updateExportButton();
}

// ---------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------

exportBtn.addEventListener('click', async () => {
  hideError();
  resultCard.classList.add('hidden');
  progressCard.classList.remove('hidden');
  progressCard.classList.remove('progress--done');
  progressFill.style.width = '0%';
  progressText.textContent = 'Export wird gestartet…';
  exportBtn.disabled = true;

  try {
    const { jobId } = await postJson('/api/export', {
      xlsxPath: state.xlsxPath,
      outputDir: state.outputDir,
    });
    await pollJob(jobId);
  } catch (err) {
    progressCard.classList.add('hidden');
    showError('Export fehlgeschlagen: ' + err.message);
  }
  updateExportButton();
});

async function pollJob(jobId) {
  for (;;) {
    const res = await fetch(`/api/export-status?jobId=${encodeURIComponent(jobId)}`);
    const job = await res.json();
    if (!res.ok) throw new Error(job.error || 'Status unbekannt');

    const { done, total } = job.progress || { done: 0, total: 0 };
    const pct = total ? Math.round((done / total) * 100) : 0;
    progressFill.style.width = pct + '%';
    progressText.textContent = total ? `Verarbeite Artikel ${done} von ${total}…` : 'Excel-Datei wird gelesen…';

    if (job.status === 'done') {
      progressCard.classList.add('hidden');
      showResult(job.result);
      return;
    }
    if (job.status === 'failed') {
      progressCard.classList.add('hidden');
      throw new Error(job.error);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
}

function showResult(result) {
  state.lastResult = result;
  resultCard.classList.remove('hidden');
  resultCard.classList.remove('result--success', 'result--partial', 'result--failed');

  if (result.fullySuccessful) {
    resultTitle.textContent = 'Export erfolgreich abgeschlossen';
    resultCard.classList.add('result--success');
  } else if (result.successCount > 0) {
    resultTitle.textContent = 'Export teilweise erfolgreich – bitte Bericht prüfen';
    resultCard.classList.add('result--partial');
  } else {
    resultTitle.textContent = 'Export fehlgeschlagen – bitte Bericht prüfen';
    resultCard.classList.add('result--failed');
  }

  statTotal.textContent = result.totalRows;
  statSuccess.textContent = result.successCount;
  statError.textContent = result.errorCount;
}

openReportBtn.addEventListener('click', async () => {
  if (!state.lastResult) return;
  try {
    await postJson('/api/open-path', { path: state.lastResult.reportPath });
  } catch (err) {
    showError('Bericht konnte nicht geöffnet werden: ' + err.message);
  }
});

openFolderBtn.addEventListener('click', async () => {
  if (!state.outputDir) return;
  try {
    await postJson('/api/open-path', { path: state.outputDir });
  } catch (err) {
    showError('Zielordner konnte nicht geöffnet werden: ' + err.message);
  }
});
