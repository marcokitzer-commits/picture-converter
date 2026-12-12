'use strict';

const { execFile } = require('child_process');

/**
 * Zeigt native Windows-Dialoge über PowerShell/WinForms an. Es wird kein
 * zusätzliches natives npm-Modul benötigt; PowerShell und .NET WinForms
 * sind fester Bestandteil von Windows.
 *
 * Hinweis zur Vorgeschichte (V1.1-Bugfix): Der ursprüngliche Excel-Datei-
 * Dialog (OpenFileDialog) wurde entfernt und durch einen browsernativen
 * Datei-Upload ersetzt (siehe ui/app.js + /api/upload-xlsx in main.js), weil
 * ein per PowerShell aus einer fensterlosen SEA-.exe gestarteter Dialog ohne
 * Eigentümerfenster vom Betriebssystem nicht zuverlässig in den Vordergrund
 * geholt wurde – er öffnete sich für Nutzer unsichtbar hinter dem
 * Browserfenster ("Beim Klicken passiert nichts"). Für die Zielordnerauswahl
 * gibt es keine browserseitige Entsprechung mit echtem Dateisystempfad,
 * daher bleibt hier ein nativer Dialog nötig – er bekommt jedoch jetzt ein
 * unsichtbares, garantiert vordergründiges ("TopMost") Eigentümerfenster,
 * damit er nicht mehr hinter anderen Fenstern verschwinden kann.
 */
function runPowerShell(script) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(`PowerShell-Dialog fehlgeschlagen: ${stderr || err.message}`));
          return;
        }
        resolve(stdout.toString('utf8').trim());
      }
    );
  });
}

async function pickOutputFolder() {
  const script = `
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.StartPosition = 'CenterScreen'
$owner.ShowInTaskbar = $false
$owner.Width = 0
$owner.Height = 0
$owner.TopMost = $true
$owner.Show()
$owner.Activate()
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = 'Zielordner für den Bild-Export auswählen'
$dlg.ShowNewFolderButton = $true
$result = $dlg.ShowDialog($owner)
$owner.Close()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dlg.SelectedPath
}
`;
  const result = await runPowerShell(script);
  return result || null;
}

async function openPath(targetPath) {
  await runPowerShell(`Start-Process -FilePath ${JSON.stringify(targetPath)}`);
}

module.exports = { pickOutputFolder, openPath };
