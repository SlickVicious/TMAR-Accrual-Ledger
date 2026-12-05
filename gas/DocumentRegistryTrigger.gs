/**
 * DocumentRegistryTrigger.gs
 *
 * Installable onEdit trigger for the Document Registry tab.
 *
 * What it does on every edit to Document Registry (row 3+):
 *   1. Auto-assigns the next DOC-XXXX ID if col A is blank
 *   2. Auto-stamps today's date in col J (Scan Date) if blank
 *
 * HOW TO INSTALL (one-time):
 *   TMAR menu → Document Registry → Install Auto-ID & Date Trigger
 *   — OR —
 *   Run installDocRegistryTrigger() directly from the Apps Script editor.
 *
 * HOW TO REMOVE:
 *   Run removeDocRegistryTrigger() from the Apps Script editor,
 *   or delete it manually via Triggers (⏱) in the left sidebar.
 */

// ── Trigger handler ───────────────────────────────────────────────────────────

function onEditDocumentRegistry_(e) {
  if (!e || !e.range) return;

  const sheet = e.range.getSheet();
  if (sheet.getName() !== 'Document Registry') return;

  const row = e.range.getRow();
  if (row < 3) return; // rows 1–2 are title / header

  // ── 1. Auto-assign Doc ID (col A) if blank ───────────────────────────────
  const docIdCell = sheet.getRange(row, 1);
  if (!docIdCell.getValue()) {
    const colAVals = sheet.getRange(1, 1, sheet.getMaxRows(), 1).getValues().flat();
    docIdCell.setValue('DOC-' + String(nextDocNumber_(colAVals) + 1).padStart(4, '0'));
  }

  // ── 2. Auto-stamp Scan Date (col J) if blank ─────────────────────────────
  const scanDateCell = sheet.getRange(row, 10);
  if (!scanDateCell.getValue()) {
    const today = new Date();
    const iso   = today.getFullYear() + '-' +
                  String(today.getMonth() + 1).padStart(2, '0') + '-' +
                  String(today.getDate()).padStart(2, '0');
    scanDateCell.setValue(iso);
  }
}

// ── Numbering ─────────────────────────────────────────────────────────────────

/**
 * Highest number in the operative DOC-XXXX series.
 *
 * The registry carries a handful of IDs minted under an older numbering scheme
 * that sit thousands of numbers above the live series (DOC-6231, DOC-6232).
 * A plain max() over column A treats those as the high-water mark and jumps the
 * series by ~2,400.
 *
 * The series is identified by continuity, not by magnitude: a candidate counts
 * as its head only when the three numbers below it are present in the registry.
 * The strays fail that test (6232 has 6231 next to it but no 6230, and 6231 has
 * nothing below it); the live head passes it.
 *
 * The earlier band-membership test — highest thousand-band holding at least ten
 * IDs — returned the right answer only while the series stayed inside a band it
 * already filled. On the mint after DOC-3999 it returned 3999 again and would
 * have issued DOC-4000 repeatedly until band 4 held ten entries. Continuity has
 * no boundary to cross.
 */
function nextDocNumber_(vals) {
  const nums = [];
  for (const v of vals) {
    const s = String(v || '').trim();
    if (/^DOC-\d{4,}$/.test(s)) nums.push(parseInt(s.slice(4), 10));
  }
  if (!nums.length) return 0;

  const set = new Set(nums);
  const desc = [...set].sort((a, b) => b - a);

  for (const m of desc) {
    if (set.has(m - 1) && set.has(m - 2) && set.has(m - 3)) return m;
  }
  return desc[0];
}

// ── Installer ─────────────────────────────────────────────────────────────────

function installDocRegistryTrigger() {
  // Remove any stale copies first
  for (const t of ScriptApp.getProjectTriggers()) {
    if (t.getHandlerFunction() === 'onEditDocumentRegistry_') {
      ScriptApp.deleteTrigger(t);
    }
  }

  ScriptApp.newTrigger('onEditDocumentRegistry_')
    .forSpreadsheet(SpreadsheetApp.getActive())
    .onEdit()
    .create();

  SpreadsheetApp.getUi().alert(
    '✅ Document Registry trigger installed.\n\n' +
    'Any new row added to Document Registry will automatically receive:\n' +
    '  • A DOC-XXXX ID (col A)\n' +
    '  • Today\'s date as Scan Date (col J)'
  );
}

// ── Uninstaller ───────────────────────────────────────────────────────────────

function removeDocRegistryTrigger() {
  let removed = 0;
  for (const t of ScriptApp.getProjectTriggers()) {
    if (t.getHandlerFunction() === 'onEditDocumentRegistry_') {
      ScriptApp.deleteTrigger(t);
      removed++;
    }
  }
  SpreadsheetApp.getUi().alert(
    removed > 0
      ? '✅ Document Registry trigger removed (' + removed + ' deleted).'
      : 'ℹ️ No Document Registry trigger found — nothing to remove.'
  );
}
