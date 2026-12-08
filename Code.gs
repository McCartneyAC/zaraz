/**
 * Зараз — Google Sheets backend.
 *
 * Paste this into Extensions → Apps Script in a new Google Sheet, run setup()
 * once, then deploy as a web app (Execute as: Me, Who has access: Anyone).
 * Full steps are in README.md.
 *
 * The app sends one POST per sync: the tasks and log events that changed on
 * that device, plus how much of the log it has already seen. This script
 * saves them and answers with every task and the log rows the device lacks.
 */

const TASK_COLS = ['id', 'text', 'firstStep', 'importance', 'size', 'due', 'milestone', 'snoozeUntil', 'cooldownUntil',
  'plan', 'bundle', 'notes', 'status', 'created', 'updated', 'lastWorked', 'doneAt', 'starts', 'skips', 'minutes'];
const LOG_COLS = ['id', 'ts', 'local', 'session', 'taskId', 'taskText', 'type', 'reason', 'feelBefore', 'feelAfter',
  'minutes', 'theme', 'sticker', 'note'];
const DATE_COLS = ['due', 'milestone'];

/** Run once from the editor. Creates the two tabs and a token. */
function setup() {
  const ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, 'tasks', TASK_COLS);
  ensureSheet_(ss, 'log', LOG_COLS);
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('TOKEN', token);
  }
  Logger.log('Your Зараз token (paste it into the app on each device): ' + token);
}

/** Run this if the token ever leaks. Every device then needs the new one. */
function newToken() {
  const token = Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('TOKEN', token);
  Logger.log('New token: ' + token);
}

function ensureSheet_(ss, name, cols) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
  sh.setFrozenRows(1);
  // Plain text everywhere, so Sheets doesn't turn "2026-12-10" into a date.
  sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
  return sh;
}

/** Opening the URL in a browser shows this; handy for checking the deployment. */
function doGet() {
  return json_({ ok: true, app: 'zaraz', note: 'The app talks to this with POST.' });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'bad request' });
  }
  const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token || body.token !== token) return json_({ ok: false, error: 'wrong token' });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActive();
    const tasksSheet = ss.getSheetByName('tasks') || ensureSheet_(ss, 'tasks', TASK_COLS);
    const logSheet = ss.getSheetByName('log') || ensureSheet_(ss, 'log', LOG_COLS);
    upsertTasks_(tasksSheet, body.tasks || []);
    appendLog_(logSheet, body.log || []);

    const total = Math.max(0, logSheet.getLastRow() - 1);
    let since = Number(body.since) || 0;
    if (since < 0 || since > total) since = 0; // the sheet was edited by hand; resend everything
    return json_({
      ok: true,
      tasks: readRows_(tasksSheet, TASK_COLS, 2, Math.max(0, tasksSheet.getLastRow() - 1)),
      log: readRows_(logSheet, LOG_COLS, since + 2, total - since),
      logCount: total
    });
  } finally {
    lock.releaseLock();
  }
}

/** Newest version of each task wins, judged by its `updated` timestamp. */
function upsertTasks_(sh, tasks) {
  if (!tasks.length) return;
  const last = sh.getLastRow();
  const existing = last > 1 ? sh.getRange(2, 1, last - 1, TASK_COLS.length).getValues() : [];
  const updCol = TASK_COLS.indexOf('updated');
  const rowOf = {};
  existing.forEach((r, i) => { rowOf[String(r[0])] = i; });
  const fresh = [];
  tasks.forEach(t => {
    if (!t || !t.id) return;
    const row = TASK_COLS.map(c => cellIn_(t[c]));
    const i = rowOf[String(t.id)];
    if (i === undefined) {
      rowOf[String(t.id)] = -1;
      fresh.push(row);
    } else if (i >= 0 && Number(t.updated) > Number(existing[i][updCol] || 0)) {
      sh.getRange(i + 2, 1, 1, row.length).setNumberFormat('@').setValues([row]);
      existing[i] = row;
    }
  });
  if (fresh.length) {
    sh.getRange(sh.getLastRow() + 1, 1, fresh.length, TASK_COLS.length).setNumberFormat('@').setValues(fresh);
  }
}

/** Log rows are append-only; an event already in the sheet is skipped. */
function appendLog_(sh, events) {
  if (!events.length) return;
  const last = sh.getLastRow();
  const seen = new Set(last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0])) : []);
  const rows = [];
  events.forEach(ev => {
    if (!ev || !ev.id || seen.has(String(ev.id))) return;
    seen.add(String(ev.id));
    rows.push(LOG_COLS.map(c => cellIn_(ev[c])));
  });
  if (rows.length) {
    sh.getRange(last + 1, 1, rows.length, LOG_COLS.length).setNumberFormat('@').setValues(rows);
  }
}

function readRows_(sh, cols, startRow, count) {
  if (count <= 0) return [];
  const header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const values = sh.getRange(startRow, 1, count, header.length).getValues();
  return values.filter(r => r[0] !== '').map(r => {
    const o = {};
    cols.forEach(c => {
      const j = header.indexOf(c);
      o[c] = j < 0 ? '' : cellOut_(r[j], c);
    });
    return o;
  });
}

function cellIn_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'boolean') return String(v);
  return v;
}

function cellOut_(v, col) {
  if (v instanceof Date) {
    return DATE_COLS.indexOf(col) >= 0
      ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd')
      : v.toISOString();
  }
  return v;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Lets you fix a task by typing in the `tasks` tab: any hand edit stamps the
 * row as updated, so the app takes your version on its next sync.
 */
function onEdit(e) {
  const sh = e.range.getSheet();
  if (sh.getName() !== 'tasks' || e.range.getRow() < 2) return;
  const updCol = TASK_COLS.indexOf('updated') + 1;
  if (e.range.getColumn() <= updCol && e.range.getLastColumn() >= updCol) return;
  for (let r = e.range.getRow(); r <= e.range.getLastRow(); r++) {
    sh.getRange(r, updCol).setNumberFormat('@').setValue(Date.now());
  }
}
