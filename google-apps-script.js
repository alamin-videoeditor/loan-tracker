const SHEET_NAME = 'LoanData';
const HISTORY_SHEET_NAME = 'RepaymentHistory';

const HEADERS = [
  'ID',
  'Entry Date',
  'Loan Date',
  'Reason',
  'Amount',
  'Paid Amount',
  'Remaining',
  'Last Paid Date',
  'Repayment History',
  'Repayments JSON'
];

const HISTORY_HEADERS = [
  'Repayment ID',
  'Loan ID',
  'Loan Date',
  'Reason',
  'Loan Amount',
  'Paid Date',
  'Paid Amount',
  'Note'
];

// =============================================
// Authentication Helpers (PropertiesService)
// =============================================
function hashPassword(password, salt) {
  const raw = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(salt) + ':' + String(password),
    Utilities.Charset.UTF_8
  );
  return raw.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
}

function isAuthConfigured() {
  const props = PropertiesService.getScriptProperties();
  return Boolean(props.getProperty('AUTH_USER') && props.getProperty('AUTH_PASS_HASH'));
}

function getStoredTokens() {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty('AUTH_TOKENS');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function saveStoredTokens(tokens) {
  const props = PropertiesService.getScriptProperties();
  // Keep latest 10 active device tokens
  const trimmed = tokens.slice(-10);
  props.setProperty('AUTH_TOKENS', JSON.stringify(trimmed));
}

function issueToken() {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  const tokens = getStoredTokens();
  tokens.push(token);
  saveStoredTokens(tokens);
  return token;
}

function isValidToken(token) {
  if (!token) return false;
  if (!isAuthConfigured()) return false;
  const tokens = getStoredTokens();
  return tokens.indexOf(String(token)) !== -1;
}

// Run this function manually from Apps Script Editor if you ever forget your password!
// এটি চালালে শুধু লগইন পাসওয়ার্ড রিসেট হবে — আপনার কোনো ধারের ডাটা ডিলিট হবে না।
function resetAuthFromEditor() {
  const props = PropertiesService.getScriptProperties();
  props.deleteProperty('AUTH_USER');
  props.deleteProperty('AUTH_SALT');
  props.deleteProperty('AUTH_PASS_HASH');
  props.deleteProperty('AUTH_TOKENS');
}

function handleSetupAuth(body) {
  if (isAuthConfigured()) {
    return sendJSON({ success: false, error: 'অ্যাকাউন্ট ইতিমধ্যে সেটআপ করা আছে! লগইন করুন।' });
  }

  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (username.length < 3) {
    return sendJSON({ success: false, error: 'ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে!' });
  }
  if (password.length < 4) {
    return sendJSON({ success: false, error: 'পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে!' });
  }

  const salt = Utilities.getUuid();
  const passHash = hashPassword(password, salt);

  const props = PropertiesService.getScriptProperties();
  props.setProperty('AUTH_USER', username);
  props.setProperty('AUTH_SALT', salt);
  props.setProperty('AUTH_PASS_HASH', passHash);

  const token = issueToken();
  return sendJSON({ success: true, token: token, username: username });
}

function handleLogin(body) {
  if (!isAuthConfigured()) {
    return sendJSON({ success: false, code: 'SETUP_REQUIRED', error: 'প্রথমে অ্যাকাউন্ট তৈরি করুন।' });
  }

  const props = PropertiesService.getScriptProperties();
  const storedUser = String(props.getProperty('AUTH_USER') || '').trim().toLowerCase();
  const storedSalt = String(props.getProperty('AUTH_SALT') || '');
  const storedHash = String(props.getProperty('AUTH_PASS_HASH') || '');

  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!username || !password) {
    return sendJSON({ success: false, error: 'ইউজারনেম এবং পাসওয়ার্ড দিন!' });
  }

  const inputHash = hashPassword(password, storedSalt);
  if (username !== storedUser || inputHash !== storedHash) {
    return sendJSON({ success: false, error: 'ইউজারনেম বা পাসওয়ার্ড ভুল হয়েছে!' });
  }

  const token = issueToken();
  return sendJSON({ success: true, token: token, username: storedUser });
}

function handleLogout(body) {
  const token = String(body.token || '');
  if (token) {
    const tokens = getStoredTokens().filter(t => t !== token);
    saveStoredTokens(tokens);
  }
  return sendJSON({ success: true });
}

function handleChangePassword(body) {
  if (!isValidToken(body.token)) {
    return sendJSON({ success: false, code: 'AUTH_REQUIRED', error: 'লগইন মেয়াদ শেষ হয়েছে, আবার লগইন করুন।' });
  }

  const props = PropertiesService.getScriptProperties();
  const storedSalt = String(props.getProperty('AUTH_SALT') || '');
  const storedHash = String(props.getProperty('AUTH_PASS_HASH') || '');
  const oldPassword = String(body.oldPassword || '');
  const newPassword = String(body.newPassword || '');

  if (hashPassword(oldPassword, storedSalt) !== storedHash) {
    return sendJSON({ success: false, error: 'পুরানো পাসওয়ার্ড সঠিক নয়!' });
  }
  if (newPassword.length < 4) {
    return sendJSON({ success: false, error: 'নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে!' });
  }

  const newSalt = Utilities.getUuid();
  const newHash = hashPassword(newPassword, newSalt);
  props.setProperty('AUTH_SALT', newSalt);
  props.setProperty('AUTH_PASS_HASH', newHash);
  props.setProperty('AUTH_TOKENS', JSON.stringify([]));

  const newToken = issueToken();
  return sendJSON({ success: true, token: newToken, message: 'পাসওয়ার্ড পরিবর্তন হয়েছে!' });
}

// ---- Setup: LoanData Sheet Headers (Backward-Compatible) ----
function setupSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();

  if (lastRow === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    styleHeaderRange(sheet.getRange(1, 1, 1, HEADERS.length));
    sheet.setFrozenRows(1);
    setColumnWidths(sheet);
  } else if (lastCol < HEADERS.length) {
    const startCol = lastCol + 1;
    const missingHeaders = HEADERS.slice(lastCol);
    const headerRange = sheet.getRange(1, startCol, 1, missingHeaders.length);
    headerRange.setValues([missingHeaders]);
    styleHeaderRange(headerRange);
    setColumnWidths(sheet);
  }

  return sheet;
}

// ---- Setup: RepaymentHistory Sheet ----
function setupHistorySheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(HISTORY_SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(HISTORY_SHEET_NAME);
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HISTORY_HEADERS.length).setValues([HISTORY_HEADERS]);
    styleHeaderRange(sheet.getRange(1, 1, 1, HISTORY_HEADERS.length), '#059669');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 160);
    sheet.setColumnWidth(2, 160);
    sheet.setColumnWidth(3, 120);
    sheet.setColumnWidth(4, 240);
    sheet.setColumnWidth(5, 120);
    sheet.setColumnWidth(6, 120);
    sheet.setColumnWidth(7, 120);
    sheet.setColumnWidth(8, 220);
  }

  return sheet;
}

function styleHeaderRange(range, bg) {
  range
    .setFontWeight('bold')
    .setBackground(bg || '#6366f1')
    .setFontColor('#ffffff');
}

function setColumnWidths(sheet) {
  sheet.setColumnWidth(1, 170);
  sheet.setColumnWidth(2, 190);
  sheet.setColumnWidth(3, 125);
  sheet.setColumnWidth(4, 240);
  sheet.setColumnWidth(5, 120);
  sheet.setColumnWidth(6, 120);
  sheet.setColumnWidth(7, 120);
  sheet.setColumnWidth(8, 125);
  sheet.setColumnWidth(9, 320);
  sheet.setColumnWidth(10, 260);
}

// ---- Date formatting helper for Google Sheets Date objects ----
function formatCellDate(val, includeTime) {
  if (!val) return '';
  if (val instanceof Date) {
    const tz = Session.getScriptTimeZone() || 'Asia/Dhaka';
    return includeTime
      ? val.toISOString()
      : Utilities.formatDate(val, tz, 'yyyy-MM-dd');
  }
  return String(val);
}

// ---- Human-readable repayment history summary ----
function formatRepaymentSummary(repayments) {
  if (!Array.isArray(repayments) || repayments.length === 0) return '';
  const sorted = repayments.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  return sorted
    .map(r => {
      const amt = Number(r.amount) || 0;
      const notePart = r.note ? ' (' + r.note + ')' : '';
      return (r.date || '-') + ': ৳' + amt.toLocaleString('en-IN') + notePart;
    })
    .join(' | ');
}

// ---- Build row values from entry object ----
function entryToRow(entry) {
  const amount = Number(entry.amount) || 0;
  const repayments = Array.isArray(entry.repayments) ? entry.repayments : [];
  const paidAmount = repayments.length > 0
    ? repayments.reduce((sum, r) => sum + (Number(r.amount) || 0), 0)
    : (Number(entry.paidAmount) || 0);
  const remaining = Math.max(0, amount - paidAmount);
  const lastPaidDate = repayments.length > 0
    ? repayments.map(r => r.date || '').filter(Boolean).sort().slice(-1)[0] || ''
    : (entry.lastPaidDate || '');
  const readableHistory = formatRepaymentSummary(repayments);

  return [
    String(entry.id),
    String(entry.entryDate),
    String(entry.loanDate),
    String(entry.reason),
    amount,
    paidAmount,
    remaining,
    lastPaidDate,
    readableHistory,
    JSON.stringify(repayments)
  ];
}

// ---- Sync RepaymentHistory tab for a single loan ----
function syncHistoryForLoan(entry) {
  const hSheet = setupHistorySheet();
  const lastRow = hSheet.getLastRow();

  if (lastRow > 1) {
    const loanIds = hSheet.getRange(2, 2, lastRow - 1, 1).getValues();
    for (let i = loanIds.length - 1; i >= 0; i--) {
      if (String(loanIds[i][0]) === String(entry.id)) {
        hSheet.deleteRow(i + 2);
      }
    }
  }

  const repayments = Array.isArray(entry.repayments) ? entry.repayments : [];
  if (repayments.length > 0) {
    const rows = repayments.map(r => [
      String(r.id || ''),
      String(entry.id),
      String(entry.loanDate || ''),
      String(entry.reason || ''),
      Number(entry.amount) || 0,
      String(r.date || ''),
      Number(r.amount) || 0,
      String(r.note || '')
    ]);
    const startRow = hSheet.getLastRow() + 1;
    hSheet.getRange(startRow, 1, rows.length, HISTORY_HEADERS.length).setValues(rows);
    hSheet.getRange(startRow, 5, rows.length, 1).setNumberFormat('#,##0.00');
    hSheet.getRange(startRow, 7, rows.length, 1).setNumberFormat('#,##0.00');
    hSheet.getRange(startRow, 3, rows.length, 1).setNumberFormat('@');
    hSheet.getRange(startRow, 6, rows.length, 1).setNumberFormat('@');
  }
}

function deleteHistoryForLoanId(loanId) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const hSheet = ss.getSheetByName(HISTORY_SHEET_NAME);
  if (!hSheet) return;
  const lastRow = hSheet.getLastRow();
  if (lastRow <= 1) return;

  const loanIds = hSheet.getRange(2, 2, lastRow - 1, 1).getValues();
  for (let i = loanIds.length - 1; i >= 0; i--) {
    if (String(loanIds[i][0]) === String(loanId)) {
      hSheet.deleteRow(i + 2);
    }
  }
}

function rebuildHistorySheet(entries) {
  const hSheet = setupHistorySheet();
  const lastRow = hSheet.getLastRow();
  if (lastRow > 1) {
    hSheet.deleteRows(2, lastRow - 1);
  }

  if (!entries || entries.length === 0) return;

  const rows = [];
  entries.forEach(entry => {
    const repayments = Array.isArray(entry.repayments) ? entry.repayments : [];
    repayments.forEach(r => {
      rows.push([
        String(r.id || ''),
        String(entry.id),
        String(entry.loanDate || ''),
        String(entry.reason || ''),
        Number(entry.amount) || 0,
        String(r.date || ''),
        Number(r.amount) || 0,
        String(r.note || '')
      ]);
    });
  });

  if (rows.length > 0) {
    hSheet.getRange(2, 1, rows.length, HISTORY_HEADERS.length).setValues(rows);
    hSheet.getRange(2, 5, rows.length, 1).setNumberFormat('#,##0.00');
    hSheet.getRange(2, 7, rows.length, 1).setNumberFormat('#,##0.00');
    hSheet.getRange(2, 3, rows.length, 1).setNumberFormat('@');
    hSheet.getRange(2, 6, rows.length, 1).setNumberFormat('@');
  }
}

// ---- Handle GET requests ----
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};

    // Public status check returns NO data, only whether auth account has been configured
    if (params.action === 'status') {
      return sendJSON({
        success: true,
        schemaVersion: 3,
        authSupported: true,
        configured: isAuthConfigured()
      });
    }

    if (!isAuthConfigured()) {
      return sendJSON({
        success: false,
        code: 'SETUP_REQUIRED',
        configured: false,
        error: 'প্রথমে অ্যাকাউন্ট তৈরি করুন।'
      });
    }

    if (!isValidToken(params.token)) {
      return sendJSON({
        success: false,
        code: 'AUTH_REQUIRED',
        configured: true,
        error: 'লগইন প্রয়োজন।'
      });
    }

    const sheet = setupSheet();
    const lastRow = sheet.getLastRow();

    if (lastRow <= 1) {
      return sendJSON({ success: true, schemaVersion: 3, authSupported: true, data: [] });
    }

    const data = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
    const entries = data
      .filter(row => row[0])
      .map(row => {
        const amount = Number(row[4]) || 0;
        let repayments = [];
        const jsonCandidate = row[9] || (row[8] && String(row[8]).trim().startsWith('[') ? row[8] : '');
        if (jsonCandidate) {
          try {
            const parsed = JSON.parse(String(jsonCandidate));
            if (Array.isArray(parsed)) repayments = parsed;
          } catch (err) {
            repayments = [];
          }
        }
        const paidFromCell = Number(row[5]) || 0;
        const paidAmount = repayments.length > 0
          ? repayments.reduce((sum, r) => sum + (Number(r.amount) || 0), 0)
          : paidFromCell;
        const lastPaidDate = formatCellDate(row[7], false);

        return {
          id: String(row[0]),
          entryDate: formatCellDate(row[1], true),
          loanDate: formatCellDate(row[2], false),
          reason: String(row[3] || ''),
          amount: amount,
          paidAmount: paidAmount,
          lastPaidDate: lastPaidDate,
          repayments: repayments
        };
      });

    return sendJSON({ success: true, schemaVersion: 3, authSupported: true, data: entries });
  } catch (error) {
    return sendJSON({ success: false, error: error.message });
  }
}

// ---- Handle POST requests ----
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const action = body.action;

    // Auth endpoints (public)
    if (action === 'setupAuth') return handleSetupAuth(body);
    if (action === 'login') return handleLogin(body);
    if (action === 'logout') return handleLogout(body);
    if (action === 'changePassword') return handleChangePassword(body);

    // Data endpoints require valid auth token
    if (!isAuthConfigured()) {
      return sendJSON({ success: false, code: 'SETUP_REQUIRED', error: 'প্রথমে অ্যাকাউন্ট তৈরি করুন।' });
    }
    if (!isValidToken(body.token)) {
      return sendJSON({ success: false, code: 'AUTH_REQUIRED', error: 'লগইন মেয়াদ শেষ হয়েছে, আবার লগইন করুন।' });
    }

    switch (action) {
      case 'add':
        return handleAdd(body);
      case 'edit':
        return handleEdit(body);
      case 'delete':
        return handleDelete(body);
      case 'deleteAll':
        return handleDeleteAll();
      case 'sync':
        return handleSync(body);
      default:
        return sendJSON({ success: false, error: 'Unknown action: ' + action });
    }
  } catch (error) {
    return sendJSON({ success: false, error: error.message });
  }
}

function handleAdd(body) {
  const sheet = setupSheet();
  const row = entryToRow(body.entry);

  sheet.appendRow(row);
  const lastRow = sheet.getLastRow();
  sheet.getRange(lastRow, 5, 1, 3).setNumberFormat('#,##0.00');
  sheet.getRange(lastRow, 3).setNumberFormat('@');
  sheet.getRange(lastRow, 8).setNumberFormat('@');

  syncHistoryForLoan(body.entry);

  return sendJSON({ success: true, message: 'Entry added' });
}

function handleEdit(body) {
  const sheet = setupSheet();
  const entry = body.entry;
  const rowIndex = findRowById(sheet, entry.id);

  if (rowIndex === -1) {
    return handleAdd(body);
  }

  const row = entryToRow(entry);
  sheet.getRange(rowIndex, 3, 1, HEADERS.length - 2).setValues([row.slice(2)]);
  sheet.getRange(rowIndex, 5, 1, 3).setNumberFormat('#,##0.00');
  sheet.getRange(rowIndex, 3).setNumberFormat('@');
  sheet.getRange(rowIndex, 8).setNumberFormat('@');

  syncHistoryForLoan(entry);

  return sendJSON({ success: true, message: 'Entry updated' });
}

function handleDelete(body) {
  const sheet = setupSheet();
  const rowIndex = findRowById(sheet, body.id);

  if (rowIndex === -1) {
    return sendJSON({ success: false, error: 'Entry not found' });
  }

  sheet.deleteRow(rowIndex);
  deleteHistoryForLoanId(body.id);
  return sendJSON({ success: true, message: 'Entry deleted' });
}

function handleDeleteAll() {
  const sheet = setupSheet();
  const lastRow = sheet.getLastRow();

  if (lastRow > 1) {
    sheet.deleteRows(2, lastRow - 1);
  }

  rebuildHistorySheet([]);
  return sendJSON({ success: true, message: 'All entries deleted' });
}

function handleSync(body) {
  const sheet = setupSheet();
  const entries = body.entries;
  const lastRow = sheet.getLastRow();

  if (lastRow > 1) {
    sheet.deleteRows(2, lastRow - 1);
  }

  if (entries && entries.length > 0) {
    const rows = entries.map(entryToRow);
    sheet.getRange(2, 1, rows.length, HEADERS.length).setValues(rows);
    sheet.getRange(2, 5, rows.length, 3).setNumberFormat('#,##0.00');
    sheet.getRange(2, 3, rows.length, 1).setNumberFormat('@');
    sheet.getRange(2, 8, rows.length, 1).setNumberFormat('@');
  }

  rebuildHistorySheet(entries);
  return sendJSON({ success: true, message: 'Sync complete', count: entries ? entries.length : 0 });
}

function findRowById(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return -1;

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      return i + 2;
    }
  }
  return -1;
}

function sendJSON(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
