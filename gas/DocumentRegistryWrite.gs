/**
 * DocumentRegistryWrite.gs — append rows to the Document Registry with
 * EXPLICIT DOC IDs, headlessly.
 *
 * Why this exists: the registry is the DOC-ID authority. A document minted
 * with an ID but never registered leaves the tab behind the real state, and
 * the next auto-ID assignment (DocumentRegistryTrigger.gs) mints from
 * whatever the tab knows — which is how a live series drifts.
 *
 * The stock registrar is the Drive scan (runDriveFileCabinetScan →
 * applyDriveFileCabinetScan). It mints IDs itself and is deliberately not
 * allowlisted. This function is the opposite: it takes IDs the caller has
 * already assigned and writes them, refusing anything that would overwrite
 * or duplicate.
 *
 * Rules enforced here:
 *   1. Additive only. Never edits or deletes an existing row.
 *   2. Refuses a row whose DOC ID already exists in column A.
 *   3. Refuses a row whose Full File Path already exists, unless force:true.
 *   4. Refuses a row with no DOC ID, no filename, or no path.
 *   5. Writes in one setValues call; inherits formatting from the row above.
 */

var DOC_REGISTRY_SHEET_ = 'Document Registry';
// Header row and first data row are detected at runtime, not fixed here.

/**
 * registerDocumentRows(rows, opts)
 *
 * rows: array of objects, keys matching the registry header row:
 *   docId, filename, documentType, taxYear, person, mrAccount,
 *   fwmBinderTab, fullFilePath, sourceDirectory, scanDate, digitalCopyPath, notes
 *
 * opts: { dryRun: boolean, force: boolean }
 *
 * Returns: { status, appended: [ {docId, filename} ], skipped: [ {docId, reason} ],
 *            dryRun, nextId }
 */
function docRegBook_() {
  // Web App context: getActiveSpreadsheet() resolves to the stale pre-cutover
  // bound file, not the system of record. Resolve by ID, as ctBook_ does.
  var id = (typeof TMAR_SPREADSHEET_ID_ !== 'undefined' && TMAR_SPREADSHEET_ID_)
    ? TMAR_SPREADSHEET_ID_
    : '1aj86dabbSV5lcK-RvGvjBi98RsmgTM8To9AD2X9ks1k';
  return SpreadsheetApp.openById(id);
}

function registerDocumentRows(rows, opts) {
  opts = opts || {};
  var dryRun = !!opts.dryRun;
  var force = !!opts.force;

  var ss = docRegBook_();
  var sh = ss.getSheetByName(DOC_REGISTRY_SHEET_);
  if (!sh) throw new Error('Sheet not found: ' + DOC_REGISTRY_SHEET_);

  // Find the header row by content — the tab carries one or two title bands
  // above it and the band count is not fixed.
  var headerRow = -1;
  var probe = sh.getRange(1, 1, Math.min(12, sh.getLastRow()), Math.max(sh.getLastColumn(), 1)).getValues();
  for (var i = 0; i < probe.length; i++) {
    var cells = probe[i].map(function (c) { return String(c).trim().toLowerCase(); });
    if (cells.indexOf('doc id') >= 0 && cells.indexOf('filename') >= 0) { headerRow = i + 1; break; }
  }
  if (headerRow < 0) throw new Error('Could not locate the registry header row in ' + DOC_REGISTRY_SHEET_ + ' (searched rows 1-12).');

  var headers = probe[headerRow - 1].map(function (h) { return String(h).trim(); });

  var col = function (name) {
    var want = name.toLowerCase();
    for (var i = 0; i < headers.length; i++) {
      if (headers[i].toLowerCase() === want) return i;
    }
    return -1;
  };

  var cId    = col('Doc ID');
  var cFile  = col('Filename');
  var cPath  = col('Full File Path');
  if (cId < 0 || cFile < 0 || cPath < 0) {
    throw new Error('Registry header row missing Doc ID / Filename / Full File Path. Found: ' + headers.join(' | '));
  }

  var lastRow = sh.getLastRow();
  var width   = Math.max(sh.getLastColumn(), headers.length);
  var firstDataRow = headerRow + 1;
  var existing = lastRow >= firstDataRow
    ? sh.getRange(firstDataRow, 1, lastRow - firstDataRow + 1, width).getValues()
    : [];

  var seenIds = {};
  var seenPaths = {};
  existing.forEach(function (r) {
    var id = String(r[cId] || '').trim();
    var p  = String(r[cPath] || '').trim();
    if (id) seenIds[id] = true;
    if (p) seenPaths[p] = true;
  });

  var keyMap = {
    docId: 'doc id', filename: 'filename', documentType: 'document type',
    taxYear: 'tax year', person: 'person', mrAccount: 'mr account',
    fwmBinderTab: 'fwm binder tab', fullFilePath: 'full file path',
    sourceDirectory: 'source directory', scanDate: 'scan date',
    digitalCopyPath: 'digital copy path', notes: 'notes'
  };

  var appended = [], skipped = [], out = [];

  rows.forEach(function (row) {
    var id   = String(row.docId || '').trim();
    var file = String(row.filename || '').trim();
    var path = String(row.fullFilePath || '').trim();

    if (!id || !file || !path) {
      skipped.push({ docId: id || '(blank)', reason: 'missing docId, filename or fullFilePath' });
      return;
    }
    if (seenIds[id]) {
      skipped.push({ docId: id, reason: 'DOC ID already in registry' });
      return;
    }
    if (seenPaths[path] && !force) {
      skipped.push({ docId: id, reason: 'path already in registry: ' + path });
      return;
    }
    if (!/^DOC-\d{4,}$/.test(id)) {
      skipped.push({ docId: id, reason: 'malformed DOC ID' });
      return;
    }

    var line = new Array(width).fill('');
    Object.keys(keyMap).forEach(function (k) {
      var ci = col(keyMap[k]);
      if (ci >= 0 && row[k] !== undefined && row[k] !== null) line[ci] = row[k];
    });

    seenIds[id] = true;
    seenPaths[path] = true;
    out.push(line);
    appended.push({ docId: id, filename: file });
  });

  if (!dryRun && out.length) {
    var start = lastRow + 1;
    sh.getRange(start, 1, out.length, width).setValues(out);
    // inherit the formatting of the row above the first new row
    if (lastRow >= headerRow) {
      sh.getRange(lastRow, 1, 1, width).copyTo(
        sh.getRange(start, 1, out.length, width),
        SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    }
  }

  return {
    status: 'ok',
    dryRun: dryRun,
    appended: appended,
    skipped: skipped,
    lastRowBefore: lastRow,
    lastRowAfter: dryRun ? lastRow : sh.getLastRow()
  };
}