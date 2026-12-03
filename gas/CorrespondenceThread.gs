/**
 * CorrespondenceThread.gs — the relation layer for correspondence.
 *
 * Designed 2026-12-02 at the operator's direction ("I agree workbook"). The physical document
 * always lives where its class puts it. THIS is where the associations live: which matter a
 * letter serves, which notice it answers, which green card proves it was posted.
 *
 * Deliberately does NOT duplicate Document Registry. The artifact authority stays there
 * (DOC-#### -> path). These three tabs add only what the registry cannot express:
 *
 *   Matters             one row per unit of work
 *   Matter Events       the lifecycle of a matter, each event naming the artifact that proves it
 *   Correspondence Edges one row per relationship between two refs (DOC / MAT / MAIL / package)
 *
 * A "ref" is a string: DOC-3864, MAT-2022-NCDOR, MAIL-010, PKG-NYS-DOH-LONGFORM.
 * Role is carried on the edge that links an artifact to its matter, so Document Registry needs
 * no new column and there is still exactly one row per document in the workbook.
 *
 * Idempotent: createCorrespondenceTabs() may be run any number of times. It creates only what is
 * missing, and never touches rows below the header band.
 */

var CT_TABS_ = [
  {
    name: 'Matters',
    color: '1F3864',
    title: 'MATTERS — the unit of work a correspondence belongs to',
    desc: 'One row per matter. A matter is the thing you would name if someone asked "what is this ' +
          'correspondence about?". Never a folder, never a document: a subject. Add a row when a ' +
          'dispute, filing chain, application or estate process opens; close it when the last ' +
          'response arrives. matter_id is referenced by Matter Events and Correspondence Edges.',
    headers: ['matter_id', 'title', 'category', 'status', 'opened', 'closed', 'primary_party',
              'authority', 'owner', 'summary', 'document_count', 'notes'],
    widths:  [130, 260, 120, 90, 90, 90, 160, 200, 110, 320, 90, 240],
    samples: ['MAT-2022-NCDOR', 'NCDOR 2022 & 2025 Departmental Review', 'tax', 'open',
              '2026-10-15', '', 'North Carolina Dept. of Revenue', 'N.C.G.S. 105-241.11', 'CWIV',
              'State departmental review of the 2022 and 2025 returns; two notices, one per spouse.',
              '', '']
  },
  {
    name: 'Matter Events',
    color: '375623',
    title: 'MATTER EVENTS — what happened, in order, and the artifact that proves it',
    desc: 'One row per lifecycle event. event is a closed list: drafted, executed, assembled, posted, ' +
          'delivered, acknowledged, answered, closed, reopened. evidenced_by names the DOC-#### or ' +
          'MAIL-### that proves the event happened. An event with no artifact is a gap; an artifact ' +
          'that evidences no event is an orphan.',
    headers: ['event_id', 'matter_id', 'event', 'date', 'evidenced_by', 'channel', 'counterparty',
              'note'],
    widths:  [110, 130, 110, 90, 150, 110, 180, 300],
    samples: ['EVT-0001', 'MAT-2022-NCDOR', 'posted', '2026-10-15', 'MAIL-013', 'USPS Certified',
              'NCDOR — Central Examination', 'Postmark governs the 45-day window.']
  },
  {
    name: 'Correspondence Edges',
    color: '7030A0',
    title: 'CORRESPONDENCE EDGES — one row per relationship',
    desc: 'Directional and typed. from_ref -> relation -> to_ref. Reads in both directions: to ask ' +
          '"what proves this letter?" filter to_ref; to ask "what did this green card prove?" filter ' +
          'from_ref. relation is a closed list: proves, encloses, part_of, answered_by, supersedes, ' +
          'filed_with, evidences, role_of.',
    headers: ['edge_id', 'from_ref', 'relation', 'to_ref', 'date', 'role', 'note'],
    widths:  [100, 150, 130, 160, 90, 130, 300],
    samples: ['EDG-0001', 'MAIL-013', 'proves', 'DOC-3400', '2026-10-15', 'proof-of-posting',
              'Certified receipt for the NCDOR departmental review letter.']
  }
];

var CT_ROLES_ = ['outgoing', 'proof-of-posting', 'enclosure', 'package-part', 'received-response',
                 'notice', 'evidence', 'internal-draft', 'superseded'];
var CT_RELATIONS_ = ['proves', 'encloses', 'part_of', 'answered_by', 'supersedes', 'filed_with',
                     'evidences', 'role_of'];
var CT_EVENTS_ = ['drafted', 'executed', 'assembled', 'posted', 'delivered', 'acknowledged',
                  'answered', 'closed', 'reopened'];
var CT_HEADER_ROW_ = 5;   // rows 1-3 title band, row 4 spacer, row 5 headers, data from row 6

/**
 * The workbook is opened BY ID, never via getActiveSpreadsheet(). This script is container-bound
 * to the RETIRED pre-cutover workbook (1k6J2s0x…, renamed TMAR_PreCutover_Original_20261021), so
 * getActiveSpreadsheet() creates tabs in a file nobody reads. Every SyncCenter writer resolves the
 * system of record through TMAR_SPREADSHEET_ID_; do the same here.
 */
var CT_BOOK_ID_ = '1aj86dabbSV5lcK-RvGvjBi98RsmgTM8To9AD2X9ks1k';

function ctBook_() {
  var id = (typeof TMAR_SPREADSHEET_ID_ !== 'undefined' && TMAR_SPREADSHEET_ID_) ? TMAR_SPREADSHEET_ID_ : CT_BOOK_ID_;
  return SpreadsheetApp.openById(id);
}

function createCorrespondenceTabs() {
  var ss = ctBook_();
  var created = [], exists = [], out = [];

  CT_TABS_.forEach(function (spec) {
    var sh = ss.getSheetByName(spec.name);
    if (sh) { exists.push(spec.name); out.push(ctStyle_(sh, spec)); return; }
    sh = ss.insertSheet(spec.name);
    created.push(spec.name);
    out.push(ctStyle_(sh, spec));
  });

  return { status: 'ok', created: created, already_present: exists, detail: out };
}

function ctStyle_(sh, spec) {
  var n = spec.headers.length;
  sh.getRange(1, 1, 1, n).merge()
    .setValue(spec.title)
    .setFontSize(16).setFontWeight('bold').setFontColor('#1F3864')
    .setVerticalAlignment('middle')
    .setBackground('#FFFFFF');
  sh.setRowHeight(1, 30);

  sh.getRange(2, 1, 2, n).merge()
    .setValue(spec.desc)
    .setFontSize(10).setFontColor('#808080').setBackground('#FFF2CC')
    .setVerticalAlignment('top').setWrap(true);
  sh.setRowHeight(2, 34);

  sh.getRange(CT_HEADER_ROW_, 1, 1, n)
    .setValues([spec.headers])
    .setFontSize(11).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#1F3864')
    .setVerticalAlignment('middle');
  sh.setRowHeight(CT_HEADER_ROW_, 26);

  spec.widths.forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });

  if (!sh.getRange(6, 1).getValue() && spec.samples && spec.samples.length) {
    // The sample row is a FORMAT EXAMPLE and is prefixed so it can never be mistaken for data.
    var row = spec.samples.map(function (v, i) { return i === 0 ? 'EXAMPLE — delete' : v; });
    sh.getRange(6, 1, 1, n).setValues([row])
      .setFontStyle('italic').setFontColor('#C00000').setBackground('#F2F2F2');
  }

  sh.setFrozenRows(CT_HEADER_ROW_);
  sh.setTabColor(spec.color);
  try { sh.hideGridlines ? sh.hideGridlines() : null; } catch (e) {}
  return { tab: sh.getName(), columns: n, header_row: CT_HEADER_ROW_ };
}

/** Read-only coherence report. Names orphans, never edits. */
function ctReport() {
  var ss = ctBook_();
  var matters = ctRows_(ss, 'Matters');
  var events = ctRows_(ss, 'Matter Events');
  var edges = ctRows_(ss, 'Correspondence Edges');

  var matterIds = {};
  matters.forEach(function (r) { if (r.matter_id) matterIds[r.matter_id] = true; });

  var orphanEvents = events.filter(function (r) { return r.matter_id && !matterIds[r.matter_id]; })
                           .map(function (r) { return r.event_id; });
  var unevidenced = events.filter(function (r) { return !r.evidenced_by; })
                          .map(function (r) { return r.event_id; });
  var dangling = edges.filter(function (r) {
    return (String(r.from_ref).indexOf('MAT-') === 0 && !matterIds[r.from_ref]) ||
           (String(r.to_ref).indexOf('MAT-') === 0 && !matterIds[r.to_ref]);
  }).map(function (r) { return r.edge_id; });

  var badRole = edges.filter(function (r) { return r.role && CT_ROLES_.indexOf(r.role) === -1; })
                     .map(function (r) { return r.edge_id; });
  var badRel = edges.filter(function (r) { return r.relation && CT_RELATIONS_.indexOf(r.relation) === -1; })
                    .map(function (r) { return r.edge_id; });
  var badEvent = events.filter(function (r) { return r.event && CT_EVENTS_.indexOf(r.event) === -1; })
                       .map(function (r) { return r.event_id; });

  var layout = {};
  CT_TABS_.forEach(function (spec) {
    var sh = ss.getSheetByName(spec.name);
    if (!sh) { layout[spec.name] = 'MISSING'; return; }
    var rows = sh.getRange(1, 1, 8, 1).getValues().map(function (r) { return String(r[0]).slice(0, 42); });
    layout[spec.name] = rows.map(function (v, i) { return (i + 1) + ':' + v; }).filter(function (x) { return x.split(':')[1]; });
  });

  return {
    status: 'ok',
    layout: layout,
    counts: { matters: matters.length, events: events.length, edges: edges.length },
    orphan_events: orphanEvents,
    unevidenced_events: unevidenced,
    dangling_matter_refs: dangling,
    invalid_role: badRole,
    invalid_relation: badRel,
    invalid_event: badEvent
  };
}

function ctRows_(ss, tab) {
  var sh = ss.getSheetByName(tab);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last <= CT_HEADER_ROW_) return [];
  var headers = sh.getRange(CT_HEADER_ROW_, 1, 1, sh.getLastColumn()).getValues()[0];
  var data = sh.getRange(CT_HEADER_ROW_ + 1, 1, last - CT_HEADER_ROW_, headers.length).getValues();
  return data.filter(function (r) { return String(r[0]).indexOf('EXAMPLE') !== 0 && r.join('').trim(); })
             .map(function (r) {
               var o = {};
               headers.forEach(function (h, i) { o[h] = r[i]; });
               return o;
             });
}
