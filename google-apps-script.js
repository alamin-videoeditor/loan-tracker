// =============================================
// Google Apps Script — ধার খাতা (Loan Tracker)
// =============================================
// এই কোডটি Google Apps Script Editor এ পেস্ট করুন।
// এটি আপনার Google Sheet কে একটি API হিসেবে কাজ করাবে।
// পুরানো LoanData শীটের সব ডাটা অক্ষত রেখে পরিশোধের কলাম ও RepaymentHistory ট্যাব যুক্ত করে।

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
    // Preserve all existing LoanData rows and only add missing headers on row 1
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
  sheet.setColumnWidth(1, 170); // ID
  sheet.setColumnWidth(2, 190); // Entry Date
  sheet.setColumnWidth(3, 125); // Loan Date
  sheet.setColumnWidth(4, 240); // Reason
  sheet.setColumnWidth(5, 120); // Amount
  sheet.setColumnWidth(6, 120); // Paid Amount
  sheet.setColumnWidth(7, 120); // Remaining
  sheet.setColumnWidth(8, 125); // Last Paid Date
  sheet.setColumnWidth(9, 320); // Repayment History (human-readable)
  sheet.setColumnWidth(10, 260); // Repayments JSON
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

// ---- Handle GET requests (Read all entries) ----
function doGet(e) {
  try {
    const sheet = setupSheet();
    const lastRow = sheet.getLastRow();

    if (lastRow <= 1) {
      return sendJSON({ success: true, schemaVersion: 2, data: [] });
    }

    const data = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
    const entries = data
      .filter(row => row[0])
      .map(row => {
        const amount = Number(row[4]) || 0;
        let repayments = [];
        // Read JSON from Col 10 (index 9), fallback to Col 9 (index 8) if migrated from earlier 9-col format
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

    return sendJSON({ success: true, schemaVersion: 2, data: entries });
  } catch (error) {
    return sendJSON({ success: false, error: error.message });
  }
}

// ---- Handle POST requests (Add / Edit / Delete / DeleteAll / Sync) ----
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const action = body.action;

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

// ---- Add Entry ----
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

// ---- Edit / Upsert Entry (also used for repayments) ----
function handleEdit(body) {
  const sheet = setupSheet();
  const entry = body.entry;
  const rowIndex = findRowById(sheet, entry.id);

  // Upsert: if entry wasn't in sheet yet (e.g. added offline), insert it instead of failing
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

// ---- Delete Entry ----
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

// ---- Delete All Entries ----
function handleDeleteAll() {
  const sheet = setupSheet();
  const lastRow = sheet.getLastRow();

  if (lastRow > 1) {
    sheet.deleteRows(2, lastRow - 1);
  }

  rebuildHistorySheet([]);
  return sendJSON({ success: true, message: 'All entries deleted' });
}

// ---- Full Sync (Replace all data) ----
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

// ---- Helper: Find row by ID ----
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

// ---- Helper: Send JSON Response ----
function sendJSON(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
