// ===========================
// ধার খাতা - Loan & Repayment Tracker
// with Google Sheets Sync
// ===========================

(function () {
    'use strict';

    // ---- Config ----
    const STORAGE_KEY = 'caccu_loan_entries';
    const API_URL_KEY = 'loan_tracker_api_url';

    // ---- State ----
    let entries = [];
    let currentSort = { field: null, direction: 'asc' };
    let searchTerm = '';
    let statusFilterVal = 'all';
    let isSyncing = false;

    // ---- DOM Elements ----
    const entryForm = document.getElementById('entryForm');
    const autoDateInput = document.getElementById('autoDate');
    const loanDateInput = document.getElementById('loanDate');
    const reasonInput = document.getElementById('reason');
    const amountInput = document.getElementById('amount');
    const hasInitialRepayment = document.getElementById('hasInitialRepayment');
    const initialRepayFields = document.getElementById('initialRepayFields');
    const initialPaidAmount = document.getElementById('initialPaidAmount');
    const initialPaidDate = document.getElementById('initialPaidDate');
    const initialPaidNote = document.getElementById('initialPaidNote');
    const clearFormBtn = document.getElementById('clearFormBtn');

    const tableBody = document.getElementById('tableBody');
    const grandTotalEl = document.getElementById('grandTotal');
    const grandTotalPaidEl = document.getElementById('grandTotalPaid');
    const grandTotalRemainingEl = document.getElementById('grandTotalRemaining');
    const totalEntriesCount = document.getElementById('totalEntriesCount');
    const totalLoanDisplay = document.getElementById('totalLoanDisplay');
    const totalPaidDisplay = document.getElementById('totalPaidDisplay');
    const totalAmountDisplay = document.getElementById('totalAmountDisplay');
    const emptyState = document.getElementById('emptyState');
    const searchInput = document.getElementById('searchInput');
    const statusFilter = document.getElementById('statusFilter');
    const exportBtn = document.getElementById('exportBtn');
    const deleteAllBtn = document.getElementById('deleteAllBtn');

    // Edit modal elements
    const editModal = document.getElementById('editModal');
    const editForm = document.getElementById('editForm');
    const editIdInput = document.getElementById('editId');
    const editLoanDateInput = document.getElementById('editLoanDate');
    const editReasonInput = document.getElementById('editReason');
    const editAmountInput = document.getElementById('editAmount');
    const modalCloseBtn = document.getElementById('modalClose');
    const cancelEditBtn = document.getElementById('cancelEditBtn');

    // Repay modal elements
    const repayModal = document.getElementById('repayModal');
    const repayModalClose = document.getElementById('repayModalClose');
    const cancelRepayBtn = document.getElementById('cancelRepayBtn');
    const repayForm = document.getElementById('repayForm');
    const repayEntryIdInput = document.getElementById('repayEntryId');
    const repayDateInput = document.getElementById('repayDate');
    const repayAmountInput = document.getElementById('repayAmount');
    const repayNoteInput = document.getElementById('repayNote');
    const fillRemainingBtn = document.getElementById('fillRemainingBtn');
    const repaySummaryReason = document.getElementById('repaySummaryReason');
    const repaySummaryDate = document.getElementById('repaySummaryDate');
    const repayLoanTotal = document.getElementById('repayLoanTotal');
    const repayAlreadyPaid = document.getElementById('repayAlreadyPaid');
    const repayRemaining = document.getElementById('repayRemaining');
    const repayPaidBadge = document.getElementById('repayPaidBadge');
    const repayHistoryList = document.getElementById('repayHistoryList');

    const toastContainer = document.getElementById('toastContainer');
    const sortableHeaders = document.querySelectorAll('.sortable');

    // Sync elements
    const syncDot = document.getElementById('syncDot');
    const syncStatusText = document.getElementById('syncStatusText');
    const syncNowBtn = document.getElementById('syncNowBtn');
    const setupBtn = document.getElementById('setupBtn');
    const setupModal = document.getElementById('setupModal');
    const setupModalClose = document.getElementById('setupModalClose');
    const setupForm = document.getElementById('setupForm');
    const apiUrlInput = document.getElementById('apiUrl');
    const disconnectBtn = document.getElementById('disconnectBtn');
    const copyScriptBtn = document.getElementById('copyScriptBtn');

    // ---- Initialize ----
    function init() {
        loadEntries();
        setAutoDate();
        setDefaultDates();
        renderTable();
        updateStats();
        updateSyncUI();
        bindEvents();

        if (getApiUrl()) {
            syncFromSheet();
        }
    }

    // ===========================
    // Data Normalization (Preserves Legacy Data)
    // ===========================
    function normalizeDateInput(val) {
        if (!val) return '';
        const str = String(val).trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
        const parsed = new Date(str);
        if (isNaN(parsed.getTime())) return '';
        const pad = n => String(n).padStart(2, '0');
        return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
    }

    function roundMoney(num) {
        return Math.round((Number(num) || 0) * 100) / 100;
    }

    function normalizeEntry(raw) {
        const amount = roundMoney(Math.max(0, Number(raw.amount) || 0));
        let repayments = [];

        if (Array.isArray(raw.repayments)) {
            repayments = raw.repayments
                .filter(r => r && Number(r.amount) > 0)
                .map(r => ({
                    id: String(r.id || generateId()),
                    date: normalizeDateInput(r.date) || getCurrentDateString(),
                    amount: roundMoney(r.amount),
                    note: String(r.note || '')
                }));
        }

        let paidAmount = roundMoney(repayments.reduce((sum, r) => sum + r.amount, 0));

        // Backward-compatibility if sheet/legacy entry had paidAmount without repayments array
        if (repayments.length === 0 && Number(raw.paidAmount) > 0) {
            const legacyPaid = roundMoney(Math.min(amount, Number(raw.paidAmount)));
            repayments = [{
                id: generateId(),
                date: normalizeDateInput(raw.lastPaidDate) || normalizeDateInput(raw.loanDate) || getCurrentDateString(),
                amount: legacyPaid,
                note: ''
            }];
            paidAmount = legacyPaid;
        }

        return {
            id: String(raw.id || generateId()),
            entryDate: String(raw.entryDate || new Date().toISOString()),
            loanDate: normalizeDateInput(raw.loanDate) || getCurrentDateString(),
            reason: String(raw.reason || ''),
            amount,
            paidAmount,
            repayments
        };
    }

    function getRemaining(entry) {
        return roundMoney(Math.max(0, (Number(entry.amount) || 0) - (Number(entry.paidAmount) || 0)));
    }

    function getLastPaidDate(entry) {
        if (!entry.repayments || entry.repayments.length === 0) return '';
        const dates = entry.repayments.map(r => r.date).filter(Boolean).sort();
        return dates[dates.length - 1] || '';
    }

    // ===========================
    // LocalStorage
    // ===========================
    function loadEntries() {
        try {
            const data = localStorage.getItem(STORAGE_KEY);
            const parsed = data ? JSON.parse(data) : [];
            entries = Array.isArray(parsed) ? parsed.map(normalizeEntry) : [];
        } catch (e) {
            entries = [];
        }
    }

    function saveEntries() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    }

    function getApiUrl() {
        return localStorage.getItem(API_URL_KEY) || '';
    }

    function setApiUrl(url) {
        localStorage.setItem(API_URL_KEY, url);
    }

    function clearApiUrl() {
        localStorage.removeItem(API_URL_KEY);
    }

    // ===========================
    // Google Sheets API
    // ===========================
    function setSyncStatus(status, text) {
        syncDot.className = 'sync-dot';
        if (status) syncDot.classList.add(status);
        syncStatusText.textContent = text;
    }

    function updateSyncUI() {
        const url = getApiUrl();
        if (url) {
            setSyncStatus('connected', '✅ Google Sheets সংযুক্ত');
            apiUrlInput.value = url;
        } else {
            setSyncStatus('', 'Google Sheets সংযুক্ত নয়');
            apiUrlInput.value = '';
        }
    }

    async function apiRequest(method, body) {
        const url = getApiUrl();
        if (!url) return null;

        try {
            if (method === 'GET') {
                const response = await fetch(url);
                return await response.json();
            } else {
                const response = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain' },
                    body: JSON.stringify(body)
                });
                return await response.json();
            }
        } catch (error) {
            console.error('API Error:', error);
            throw error;
        }
    }

    // ---- Sync FROM Google Sheet (pull) ----
    async function syncFromSheet() {
        const url = getApiUrl();
        if (!url || isSyncing) return;

        isSyncing = true;
        setSyncStatus('syncing', '🔄 সিংক হচ্ছে...');

        try {
            const result = await apiRequest('GET');
            if (result && result.success) {
                const serverEntries = Array.isArray(result.data) ? result.data : [];

                if (result.schemaVersion === 2) {
                    entries = serverEntries.map(normalizeEntry);
                } else {
                    // Old Apps Script still deployed: preserve any local repayments for matching IDs
                    const localMap = new Map(entries.map(e => [e.id, e]));
                    entries = serverEntries.map(raw => {
                        const existing = localMap.get(String(raw.id));
                        if (existing && existing.repayments && existing.repayments.length > 0) {
                            return normalizeEntry({
                                ...raw,
                                paidAmount: existing.paidAmount,
                                repayments: existing.repayments
                            });
                        }
                        return normalizeEntry(raw);
                    });
                    showToast('পুরানো ডাটা লোড হয়েছে! পরিশোধ সিংক করতে সেটআপ থেকে নতুন স্ক্রিপ্ট Deploy করুন।', 'info');
                }

                saveEntries();
                renderTable();
                updateStats();
                setSyncStatus('connected', `✅ সিংক সম্পন্ন — ${new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`);
                if (result.schemaVersion === 2) {
                    showToast('Google Sheets থেকে ডাটা সিংক হয়েছে! ☁️', 'success');
                }
            } else {
                setSyncStatus('error', '❌ সিংক ব্যর্থ');
                showToast('সিংক ব্যর্থ: ' + (result?.error || 'Unknown error'), 'error');
            }
        } catch (error) {
            setSyncStatus('error', '❌ সংযোগ ত্রুটি');
            showToast('Google Sheets এ সংযোগ হচ্ছে না। URL চেক করুন।', 'error');
        }

        isSyncing = false;
    }

    // ---- Sync TO Google Sheet (push single action) ----
    async function syncAction(action, payload) {
        const url = getApiUrl();
        if (!url) return;

        setSyncStatus('syncing', '🔄 সেভ হচ্ছে...');

        try {
            const body = { action, ...payload };
            const result = await apiRequest('POST', body);
            if (result && result.success) {
                setSyncStatus('connected', `✅ সেভ হয়েছে — ${new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`);
            } else {
                setSyncStatus('error', '❌ সেভ ব্যর্থ');
                showToast('Google Sheets এ সেভ হয়নি: ' + (result?.error || ''), 'error');
            }
        } catch (error) {
            setSyncStatus('error', '❌ সংযোগ ত্রুটি');
            showToast('সিংক ত্রুটি — ডাটা লোকালে সেভ আছে', 'error');
        }
    }

    // ---- Full Sync (push all local data to sheet) ----
    async function fullSyncToSheet() {
        const url = getApiUrl();
        if (!url || isSyncing) return;

        isSyncing = true;
        setSyncStatus('syncing', '🔄 ফুল সিংক হচ্ছে...');

        try {
            const result = await apiRequest('POST', {
                action: 'sync',
                entries: entries
            });

            if (result && result.success) {
                setSyncStatus('connected', `✅ ফুল সিংক সম্পন্ন — ${result.count} এন্ট্রি`);
                showToast(`${result.count}টি এন্ট্রি Google Sheets এ সিংক হয়েছে! ✨`, 'success');
            } else {
                setSyncStatus('error', '❌ সিংক ব্যর্থ');
                showToast('ফুল সিংক ব্যর্থ', 'error');
            }
        } catch (error) {
            setSyncStatus('error', '❌ সংযোগ ত্রুটি');
            showToast('সংযোগ ত্রুটি', 'error');
        }

        isSyncing = false;
    }

    // ---- Test Connection ----
    async function testConnection(url) {
        setSyncStatus('syncing', '🔄 সংযোগ পরীক্ষা হচ্ছে...');

        try {
            const response = await fetch(url);
            const data = await response.json();
            return Boolean(data && data.success !== undefined);
        } catch (error) {
            return false;
        }
    }

    // ===========================
    // Setup / Connect
    // ===========================
    function openSetupModal() {
        setupModal.classList.add('active');
        const currentUrl = getApiUrl();
        if (currentUrl) {
            apiUrlInput.value = currentUrl;
        }
    }

    function closeSetupModal() {
        setupModal.classList.remove('active');
    }

    async function handleSetup(e) {
        e.preventDefault();
        const url = apiUrlInput.value.trim();

        if (!url) {
            showToast('URL দিন!', 'error');
            return;
        }

        if (!url.startsWith('https://script.google.com/')) {
            showToast('সঠিক Google Apps Script URL দিন!', 'error');
            return;
        }

        showToast('সংযোগ পরীক্ষা হচ্ছে...', 'info');
        const success = await testConnection(url);

        if (success) {
            setApiUrl(url);
            updateSyncUI();
            closeSetupModal();
            showToast('✅ Google Sheets সংযুক্ত হয়েছে!', 'success');

            if (entries.length > 0) {
                const shouldSync = confirm(`আপনার ${entries.length}টি লোকাল এন্ট্রি আছে। Google Sheets এ আপলোড করতে চান?\n(আগে থেকেই Google Sheet এ ডাটা থাকলে Cancel দিন — তাহলে Sheet থেকে লোড হবে)`);
                if (shouldSync) {
                    await fullSyncToSheet();
                } else {
                    await syncFromSheet();
                }
            } else {
                await syncFromSheet();
            }
        } else {
            setSyncStatus('error', '❌ সংযোগ ব্যর্থ');
            showToast('সংযোগ ব্যর্থ! URL সঠিক কিনা ও Deploy ঠিকমতো হয়েছে কিনা চেক করুন।', 'error');
        }
    }

    function handleDisconnect() {
        if (!getApiUrl()) {
            showToast('কোনো সংযোগ নেই!', 'info');
            return;
        }

        if (!confirm('Google Sheets সংযোগ বিচ্ছিন্ন করতে চান? ডাটা লোকালে থাকবে।')) return;

        clearApiUrl();
        updateSyncUI();
        closeSetupModal();
        showToast('সংযোগ বিচ্ছিন্ন হয়েছে 🔌', 'info');
    }

    // ===========================
    // Apps Script Code for Copy (Synced with google-apps-script.js)
    // ===========================
    const APPS_SCRIPT_CODE = `// =============================================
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
}`;

    async function copyScript() {
        try {
            await navigator.clipboard.writeText(APPS_SCRIPT_CODE);
            showToast('স্ক্রিপ্ট কোড কপি হয়েছে! 📋 এবার Apps Script Editor এ পেস্ট করুন।', 'success');
            copyScriptBtn.textContent = '✅ কপি হয়েছে!';
            setTimeout(() => {
                copyScriptBtn.textContent = '📋 স্ক্রিপ্ট কপি করুন';
            }, 3000);
        } catch (e) {
            showToast('কপি ব্যর্থ — ম্যানুয়ালি কপি করুন', 'error');
        }
    }

    // ===========================
    // Date Helpers
    // ===========================
    function formatDateEN(dateStr) {
        if (!dateStr) return '-';
        // Parse YYYY-MM-DD safely without local timezone shift
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
            const [y, m, d] = dateStr.split('-').map(Number);
            const dt = new Date(y, m - 1, d);
            return dt.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        }
        const date = new Date(dateStr);
        if (isNaN(date.getTime())) return String(dateStr);
        return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    }

    function getCurrentDateTimeString() {
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    }

    function getCurrentDateString() {
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    }

    function setAutoDate() {
        autoDateInput.value = getCurrentDateTimeString();
    }

    function setDefaultDates() {
        const today = getCurrentDateString();
        loanDateInput.value = today;
        initialPaidDate.value = today;
    }

    // ===========================
    // Format Amount
    // ===========================
    function formatAmount(num) {
        return '৳' + Number(num || 0).toLocaleString('en-IN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    // ===========================
    // Toast Notifications
    // ===========================
    function showToast(message, type = 'success') {
        const icons = { success: '✅', error: '❌', info: 'ℹ️' };
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.innerHTML = `
            <span class="toast-icon">${icons[type]}</span>
            <span class="toast-message">${escapeHtml(message)}</span>
        `;
        toastContainer.appendChild(toast);
        setTimeout(() => {
            toast.classList.add('toast-out');
            setTimeout(() => toast.remove(), 300);
        }, 3500);
    }

    // ===========================
    // Generate Unique ID
    // ===========================
    function generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
    }

    // ===========================
    // CRUD Operations
    // ===========================
    function toggleInitialRepayFields() {
        const checked = hasInitialRepayment.checked;
        initialRepayFields.classList.toggle('hidden', !checked);
        if (checked && !initialPaidDate.value) {
            initialPaidDate.value = getCurrentDateString();
        }
    }

    // ---- Add Entry ----
    function addEntry(e) {
        e.preventDefault();

        const loanDate = loanDateInput.value;
        const reason = reasonInput.value.trim();
        const amount = roundMoney(parseFloat(amountInput.value));

        if (!loanDate || !reason || isNaN(amount) || amount <= 0) {
            showToast('সব ঘর সঠিকভাবে পূরণ করুন!', 'error');
            return;
        }

        let paidAmount = 0;
        const repayments = [];

        if (hasInitialRepayment.checked) {
            const initPaid = roundMoney(parseFloat(initialPaidAmount.value));
            const initDate = initialPaidDate.value;
            const initNote = initialPaidNote.value.trim();

            if (isNaN(initPaid) || initPaid <= 0 || !initDate) {
                showToast('পরিশোধের পরিমাণ ও ফেরত দেওয়ার তারিখ দিন!', 'error');
                return;
            }
            if (initPaid > amount + 0.001) {
                showToast('পরিশোধের পরিমাণ ধারের চেয়ে বেশি হতে পারবে না!', 'error');
                return;
            }

            paidAmount = roundMoney(Math.min(amount, initPaid));
            repayments.push({
                id: generateId(),
                date: initDate,
                amount: paidAmount,
                note: initNote
            });
        }

        const entry = {
            id: generateId(),
            entryDate: new Date().toISOString(),
            loanDate,
            reason,
            amount,
            paidAmount,
            repayments
        };

        entries.push(entry);
        saveEntries();
        renderTable();
        updateStats();
        resetForm();
        showToast('নতুন এন্ট্রি সফলভাবে যোগ হয়েছে! ✨', 'success');

        syncAction('add', { entry });
    }

    // ---- Reset Form ----
    function resetForm() {
        entryForm.reset();
        hasInitialRepayment.checked = false;
        toggleInitialRepayFields();
        setAutoDate();
        setDefaultDates();
        loanDateInput.focus();
    }

    // ---- Delete Entry ----
    function deleteEntry(id) {
        if (!confirm('আপনি কি নিশ্চিত এই এন্ট্রি ডিলিট করতে চান?')) return;

        entries = entries.filter(e => e.id !== id);
        saveEntries();
        renderTable();
        updateStats();
        showToast('এন্ট্রি ডিলিট হয়েছে 🗑️', 'info');

        syncAction('delete', { id });
    }

    // ---- Delete All Entries ----
    function deleteAllEntries() {
        if (entries.length === 0) {
            showToast('ডিলিট করার মতো কোনো এন্ট্রি নেই!', 'info');
            return;
        }
        if (!confirm('⚠️ আপনি কি সত্যিই সব এন্ট্রি ডিলিট করতে চান?\nএটি পুনরায় ফিরিয়ে আনা যাবে না!')) return;
        if (!confirm('শেষবার নিশ্চিত হোন — সব ডাটা মুছে যাবে!')) return;

        entries = [];
        saveEntries();
        renderTable();
        updateStats();
        showToast('সকল এন্ট্রি ডিলিট করা হয়েছে', 'info');

        syncAction('deleteAll', {});
    }

    // ---- Edit Entry ----
    function openEditModal(id) {
        const entry = entries.find(e => e.id === id);
        if (!entry) return;

        editIdInput.value = entry.id;
        editLoanDateInput.value = entry.loanDate;
        editReasonInput.value = entry.reason;
        editAmountInput.value = entry.amount;

        editModal.classList.add('active');
        editLoanDateInput.focus();
    }

    function closeEditModal() {
        editModal.classList.remove('active');
        editForm.reset();
    }

    function saveEdit(e) {
        e.preventDefault();

        const id = editIdInput.value;
        const loanDate = editLoanDateInput.value;
        const reason = editReasonInput.value.trim();
        const amount = roundMoney(parseFloat(editAmountInput.value));

        if (!loanDate || !reason || isNaN(amount) || amount <= 0) {
            showToast('সব ঘর সঠিকভাবে পূরণ করুন!', 'error');
            return;
        }

        const entryIndex = entries.findIndex(e => e.id === id);
        if (entryIndex === -1) return;

        const alreadyPaid = entries[entryIndex].paidAmount || 0;
        if (amount < alreadyPaid - 0.001) {
            showToast(`মোট ধার ইতিমধ্যে পরিশোধিত টাকার (${formatAmount(alreadyPaid)}) চেয়ে কম হতে পারবে না!`, 'error');
            return;
        }

        entries[entryIndex].loanDate = loanDate;
        entries[entryIndex].reason = reason;
        entries[entryIndex].amount = amount;

        saveEntries();
        renderTable();
        updateStats();
        closeEditModal();
        showToast('এন্ট্রি আপডেট হয়েছে! ✏️', 'success');

        syncAction('edit', { entry: entries[entryIndex] });
    }

    // ===========================
    // Repayments ("পরিশোধ")
    // ===========================
    function openRepayModal(id) {
        const entry = entries.find(e => e.id === id);
        if (!entry) return;

        repayEntryIdInput.value = entry.id;
        repayDateInput.value = getCurrentDateString();
        repayAmountInput.value = '';
        repayNoteInput.value = '';

        renderRepayModalContent(entry);
        repayModal.classList.add('active');
        if (getRemaining(entry) > 0) {
            repayAmountInput.focus();
        }
    }

    function renderRepayModalContent(entry) {
        const remaining = getRemaining(entry);

        repaySummaryReason.textContent = entry.reason;
        repaySummaryDate.textContent = `ধার: ${formatDateEN(entry.loanDate)}`;
        repayLoanTotal.textContent = formatAmount(entry.amount);
        repayAlreadyPaid.textContent = formatAmount(entry.paidAmount);
        repayRemaining.textContent = formatAmount(remaining);

        if (remaining <= 0) {
            repayForm.classList.add('hidden');
            repayPaidBadge.classList.remove('hidden');
        } else {
            repayForm.classList.remove('hidden');
            repayPaidBadge.classList.add('hidden');
            repayAmountInput.max = remaining;
            fillRemainingBtn.textContent = `পুরো বাকি (${formatAmount(remaining)})`;
        }

        // Render repayment history
        repayHistoryList.innerHTML = '';
        const list = entry.repayments || [];
        if (list.length === 0) {
            repayHistoryList.innerHTML = '<div class="repay-history-empty">এখনও কোনো পরিশোধ করা হয়নি</div>';
            return;
        }

        const sorted = [...list].sort((a, b) => String(b.date).localeCompare(String(a.date)));
        sorted.forEach(item => {
            const div = document.createElement('div');
            div.className = 'repay-history-item';
            div.innerHTML = `
                <div class="repay-history-info">
                    <span class="repay-history-date">📆 ${formatDateEN(item.date)}</span>
                    ${item.note ? `<span class="repay-history-note">${escapeHtml(item.note)}</span>` : ''}
                </div>
                <div class="repay-history-right">
                    <span class="repay-history-amt">${formatAmount(item.amount)}</span>
                    <button type="button" class="repay-history-del" onclick="window._deleteRepay('${entry.id}','${item.id}')" title="এই পরিশোধ মুছুন">🗑️</button>
                </div>
            `;
            repayHistoryList.appendChild(div);
        });
    }

    function closeRepayModal() {
        repayModal.classList.remove('active');
        repayForm.reset();
    }

    function fillRemainingAmount() {
        const entry = entries.find(e => e.id === repayEntryIdInput.value);
        if (!entry) return;
        const rem = getRemaining(entry);
        if (rem > 0) {
            repayAmountInput.value = rem;
        }
    }

    function saveRepayment(e) {
        e.preventDefault();

        const id = repayEntryIdInput.value;
        const date = repayDateInput.value;
        const rawAmt = roundMoney(parseFloat(repayAmountInput.value));
        const note = repayNoteInput.value.trim();

        const idx = entries.findIndex(e => e.id === id);
        if (idx === -1) return;

        const entry = entries[idx];
        const remaining = getRemaining(entry);

        if (!date || isNaN(rawAmt) || rawAmt <= 0) {
            showToast('সঠিক তারিখ ও পরিমাণ দিন!', 'error');
            return;
        }

        if (rawAmt > remaining + 0.001) {
            showToast(`বাকি টাকার (${formatAmount(remaining)}) চেয়ে বেশি পরিশোধ করা যাবে না!`, 'error');
            return;
        }

        const paidNow = roundMoney(Math.min(rawAmt, remaining));
        if (!Array.isArray(entry.repayments)) entry.repayments = [];

        entry.repayments.push({
            id: generateId(),
            date,
            amount: paidNow,
            note
        });
        entry.paidAmount = roundMoney(entry.repayments.reduce((sum, r) => sum + r.amount, 0));

        saveEntries();
        renderTable();
        updateStats();
        renderRepayModalContent(entry);
        repayAmountInput.value = '';
        repayNoteInput.value = '';

        const newRemaining = getRemaining(entry);
        if (newRemaining <= 0) {
            showToast('অভিনন্দন! এই ধার সম্পূর্ণ পরিশোধ হয়েছে! 🎉', 'success');
        } else {
            showToast(`${formatAmount(paidNow)} পরিশোধ হয়েছে! বাকি ${formatAmount(newRemaining)}`, 'success');
        }

        syncAction('edit', { entry });
    }

    function deleteRepayment(entryId, repayId) {
        if (!confirm('এই পরিশোধের রেকর্ডটি মুছে ফেলতে চান?')) return;

        const idx = entries.findIndex(e => e.id === entryId);
        if (idx === -1) return;

        const entry = entries[idx];
        entry.repayments = (entry.repayments || []).filter(r => r.id !== repayId);
        entry.paidAmount = roundMoney(entry.repayments.reduce((sum, r) => sum + r.amount, 0));

        saveEntries();
        renderTable();
        updateStats();
        renderRepayModalContent(entry);
        showToast('পরিশোধের রেকর্ড মুছে ফেলা হয়েছে', 'info');

        syncAction('edit', { entry });
    }

    // ===========================
    // Sorting & Filtering
    // ===========================
    function sortEntries(field) {
        if (currentSort.field === field) {
            currentSort.direction = currentSort.direction === 'asc' ? 'desc' : 'asc';
        } else {
            currentSort.field = field;
            currentSort.direction = 'asc';
        }

        sortableHeaders.forEach(th => {
            th.classList.remove('sort-asc', 'sort-desc');
            if (th.dataset.sort === field) {
                th.classList.add(currentSort.direction === 'asc' ? 'sort-asc' : 'sort-desc');
            }
        });

        renderTable();
    }

    function getFilteredEntries() {
        let filtered = [...entries];

        if (statusFilterVal !== 'all') {
            filtered = filtered.filter(e => {
                const rem = getRemaining(e);
                const paid = e.paidAmount || 0;
                if (statusFilterVal === 'due') return rem > 0;
                if (statusFilterVal === 'partial') return paid > 0 && rem > 0;
                if (statusFilterVal === 'paid') return rem <= 0;
                return true;
            });
        }

        if (searchTerm) {
            const term = searchTerm.toLowerCase();
            filtered = filtered.filter(e => {
                const repayStr = (e.repayments || []).map(r => `${r.date} ${r.note} ${r.amount}`).join(' ').toLowerCase();
                return (
                    e.reason.toLowerCase().includes(term) ||
                    e.amount.toString().includes(term) ||
                    (e.paidAmount || 0).toString().includes(term) ||
                    getRemaining(e).toString().includes(term) ||
                    e.loanDate.includes(term) ||
                    e.entryDate.includes(term) ||
                    repayStr.includes(term)
                );
            });
        }

        if (currentSort.field) {
            filtered.sort((a, b) => {
                let valA, valB;
                switch (currentSort.field) {
                    case 'entryDate':
                        valA = new Date(a.entryDate);
                        valB = new Date(b.entryDate);
                        break;
                    case 'loanDate':
                        valA = new Date(a.loanDate);
                        valB = new Date(b.loanDate);
                        break;
                    case 'amount':
                        valA = a.amount;
                        valB = b.amount;
                        break;
                    case 'paidAmount':
                        valA = a.paidAmount || 0;
                        valB = b.paidAmount || 0;
                        break;
                    case 'remaining':
                        valA = getRemaining(a);
                        valB = getRemaining(b);
                        break;
                    default:
                        return 0;
                }
                if (valA < valB) return currentSort.direction === 'asc' ? -1 : 1;
                if (valA > valB) return currentSort.direction === 'asc' ? 1 : -1;
                return 0;
            });
        }

        return filtered;
    }

    // ===========================
    // Render Table
    // ===========================
    function renderTable() {
        const filtered = getFilteredEntries();
        tableBody.innerHTML = '';

        if (filtered.length === 0) {
            emptyState.classList.add('visible');
            document.querySelector('.table-wrapper table').style.display = 'none';
            return;
        }

        emptyState.classList.remove('visible');
        document.querySelector('.table-wrapper table').style.display = '';

        filtered.forEach((entry, index) => {
            const tr = document.createElement('tr');
            const entryDate = new Date(entry.entryDate);
            const entryDateFormatted = formatDateEN(entry.entryDate);
            const entryTimeFormatted = isNaN(entryDate.getTime())
                ? ''
                : entryDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
            const loanDateFormatted = formatDateEN(entry.loanDate);

            const paid = entry.paidAmount || 0;
            const remaining = getRemaining(entry);
            const repayments = entry.repayments || [];

            let paidDetailsHtml = '<div class="paid-sub-date">পরিশোধ হয়নি</div>';
            if (repayments.length > 0) {
                const sortedRepays = [...repayments].sort((a, b) => String(a.date).localeCompare(String(b.date)));
                paidDetailsHtml = sortedRepays.map(r =>
                    `<div class="paid-sub-date">📆 ${formatDateEN(r.date)} — ${formatAmount(r.amount)}${r.note ? ` (${escapeHtml(r.note)})` : ''}</div>`
                ).join('');
            } else if (paid > 0) {
                const lastPaidDate = getLastPaidDate(entry);
                paidDetailsHtml = lastPaidDate
                    ? `<div class="paid-sub-date">📆 ${formatDateEN(lastPaidDate)}</div>`
                    : '<div class="paid-sub-date">পরিশোধিত</div>';
            }

            let statusBadge = '<span class="status-badge badge-due">বাকি</span>';
            if (remaining <= 0) {
                statusBadge = '<span class="status-badge badge-paid">✅ পরিশোধিত</span>';
            } else if (paid > 0) {
                statusBadge = '<span class="status-badge badge-partial">আংশিক</span>';
            }

            const repayBtnLabel = remaining <= 0 ? '📜 ইতিহাস' : '💳 পরিশোধ';
            const repayBtnClass = remaining <= 0 ? 'btn-repay is-paid' : 'btn-repay';

            tr.innerHTML = `
                <td class="td-sl">${index + 1}</td>
                <td class="td-entry-date">
                    <div>${entryDateFormatted}</div>
                    <div style="font-size:0.72rem;color:var(--text-muted)">${entryTimeFormatted}</div>
                </td>
                <td class="td-date">${loanDateFormatted}</td>
                <td class="td-reason">${escapeHtml(entry.reason)}</td>
                <td class="td-amount">${formatAmount(entry.amount)}</td>
                <td class="td-paid">
                    <div class="paid-main ${paid <= 0 ? 'zero' : ''}">${formatAmount(paid)}</div>
                    ${paidDetailsHtml}
                </td>
                <td class="td-remaining">
                    <div class="rem-main ${remaining <= 0 ? 'cleared' : ''}">${formatAmount(remaining)}</div>
                    ${statusBadge}
                </td>
                <td class="td-actions">
                    <button class="${repayBtnClass}" onclick="window._repayEntry('${entry.id}')" title="পরিশোধ করুন বা ইতিহাস দেখুন">${repayBtnLabel}</button>
                    <button class="btn-edit" onclick="window._editEntry('${entry.id}')" title="এডিট">✏️</button>
                    <button class="btn-delete" onclick="window._deleteEntry('${entry.id}')" title="ডিলিট">🗑️</button>
                </td>
            `;
            tableBody.appendChild(tr);
        });

        const totalLoan = filtered.reduce((sum, e) => sum + e.amount, 0);
        const totalPaid = filtered.reduce((sum, e) => sum + (e.paidAmount || 0), 0);
        const totalRemaining = filtered.reduce((sum, e) => sum + getRemaining(e), 0);

        grandTotalEl.textContent = formatAmount(totalLoan);
        grandTotalPaidEl.textContent = formatAmount(totalPaid);
        grandTotalRemainingEl.textContent = formatAmount(totalRemaining);
    }

    // ===========================
    // HTML Escaping
    // ===========================
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    // ===========================
    // Update Stats
    // ===========================
    function updateStats() {
        const totalLoan = entries.reduce((sum, e) => sum + e.amount, 0);
        const totalPaid = entries.reduce((sum, e) => sum + (e.paidAmount || 0), 0);
        const totalRemaining = entries.reduce((sum, e) => sum + getRemaining(e), 0);

        totalEntriesCount.textContent = entries.length;
        totalLoanDisplay.textContent = formatAmount(totalLoan);
        totalPaidDisplay.textContent = formatAmount(totalPaid);
        totalAmountDisplay.textContent = formatAmount(totalRemaining);
    }

    // ===========================
    // Export PDF
    // ===========================
    function exportPDF() {
        if (entries.length === 0) {
            showToast('এক্সপোর্ট করার মতো কোনো ডাটা নেই!', 'info');
            return;
        }

        const totalLoan = entries.reduce((sum, e) => sum + e.amount, 0);
        const totalPaid = entries.reduce((sum, e) => sum + (e.paidAmount || 0), 0);
        const totalRemaining = entries.reduce((sum, e) => sum + getRemaining(e), 0);

        const now = new Date();
        const printDate = now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
        const printTime = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

        let tableRows = '';
        entries.forEach((entry, i) => {
            const entryDate = new Date(entry.entryDate);
            const entryFormatted = formatDateEN(entry.entryDate);
            const entryTime = isNaN(entryDate.getTime())
                ? ''
                : entryDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
            const loanFormatted = formatDateEN(entry.loanDate);
            const paid = entry.paidAmount || 0;
            const remaining = getRemaining(entry);
            const isEven = i % 2 === 0;

            const repayDatesHtml = (entry.repayments || []).length > 0
                ? entry.repayments.map(r => `<div style="font-size:11px;color:#666">${formatDateEN(r.date)}: ${formatAmount(r.amount)}</div>`).join('')
                : '<div style="font-size:11px;color:#aaa">পরিশোধ হয়নি</div>';

            tableRows += `
                <tr style="background:${isEven ? '#fafafe' : '#ffffff'}">
                    <td style="padding:10px 12px;border-bottom:1px solid #e8e8ef;text-align:center;color:#888;font-weight:600;font-size:13px">${i + 1}</td>
                    <td style="padding:10px 12px;border-bottom:1px solid #e8e8ef;color:#555;font-size:12px">
                        ${entryFormatted}<br><span style="font-size:11px;color:#999">${entryTime}</span>
                    </td>
                    <td style="padding:10px 12px;border-bottom:1px solid #e8e8ef;color:#333;font-size:13px;font-weight:500">${loanFormatted}</td>
                    <td style="padding:10px 12px;border-bottom:1px solid #e8e8ef;color:#333;font-size:13px">${escapeHtml(entry.reason)}</td>
                    <td style="padding:10px 12px;border-bottom:1px solid #e8e8ef;text-align:right;font-weight:700;color:#d97706;font-size:13px;font-variant-numeric:tabular-nums">${formatAmount(entry.amount)}</td>
                    <td style="padding:10px 12px;border-bottom:1px solid #e8e8ef;text-align:right;font-size:13px;font-variant-numeric:tabular-nums">
                        <div style="font-weight:700;color:#059669">${formatAmount(paid)}</div>
                        ${repayDatesHtml}
                    </td>
                    <td style="padding:10px 12px;border-bottom:1px solid #e8e8ef;text-align:right;font-weight:700;color:${remaining <= 0 ? '#059669' : '#dc2626'};font-size:13px;font-variant-numeric:tabular-nums">${formatAmount(remaining)}</td>
                </tr>
            `;
        });

        const pdfHTML = `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <title>ধার খাতা — ${printDate}</title>
            <style>
                @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap');
                * { margin: 0; padding: 0; box-sizing: border-box; }
                body { font-family: 'Inter', 'Segoe UI', sans-serif; background: #fff; color: #333; padding: 32px; }
                .pdf-container { max-width: 920px; margin: 0 auto; }
                .pdf-header { text-align: center; margin-bottom: 24px; padding-bottom: 20px; border-bottom: 3px solid #6366f1; }
                .pdf-header h1 { font-size: 28px; font-weight: 800; color: #6366f1; margin-bottom: 4px; }
                .pdf-header .subtitle { font-size: 13px; color: #999; font-weight: 400; }
                .pdf-meta { display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; margin-bottom: 20px; font-size: 12px; color: #555; }
                .pdf-meta span { background: #f3f0ff; padding: 7px 14px; border-radius: 6px; font-weight: 600; }
                table { width: 100%; border-collapse: collapse; border-radius: 10px; overflow: hidden; box-shadow: 0 1px 10px rgba(0,0,0,0.06); }
                thead th { padding: 12px; background: linear-gradient(135deg, #6366f1, #7c3aed); color: #fff; font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; text-align: left; }
                thead th:first-child { text-align: center; width: 45px; }
                .total-row td { padding: 14px 12px; border-top: 2px solid #6366f1; background: linear-gradient(135deg, #f3f0ff, #eef2ff) !important; font-weight: 700 !important; font-size: 14px; }
                .pdf-footer { margin-top: 28px; text-align: center; font-size: 11px; color: #bbb; padding-top: 14px; border-top: 1px solid #eee; }
                @media print { body { padding: 16px; } .no-print { display: none !important; } @page { margin: 12mm; } }
            </style>
        </head>
        <body>
            <div class="pdf-container">
                <div class="pdf-header">
                    <h1>ধার খাতা</h1>
                    <div class="subtitle">Loan &amp; Repayment Tracker Report</div>
                </div>
                <div class="pdf-meta">
                    <span>📅 তারিখ: ${printDate}, ${printTime}</span>
                    <span>📝 মোট এন্ট্রি: ${entries.length}</span>
                    <span>💰 মোট ধার: ${formatAmount(totalLoan)}</span>
                    <span>✅ মোট পরিশোধ: ${formatAmount(totalPaid)}</span>
                    <span>⏳ বাকি ধার: ${formatAmount(totalRemaining)}</span>
                </div>
                <table>
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>এন্ট্রি ডেট</th>
                            <th>ধারের তারিখ</th>
                            <th>কারণ / Reason</th>
                            <th style="text-align:right">ধার (৳)</th>
                            <th style="text-align:right">পরিশোধ ও তারিখ</th>
                            <th style="text-align:right">বাকি (৳)</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tableRows}
                        <tr class="total-row">
                            <td colspan="4">🧮 সর্বমোট (Grand Total)</td>
                            <td style="text-align:right;color:#d97706">${formatAmount(totalLoan)}</td>
                            <td style="text-align:right;color:#059669">${formatAmount(totalPaid)}</td>
                            <td style="text-align:right;color:#dc2626">${formatAmount(totalRemaining)}</td>
                        </tr>
                    </tbody>
                </table>
                <div class="pdf-footer">
                    ধার খাতা — Loan &amp; Repayment Tracker &bull; Generated on ${printDate}
                </div>
                <div class="no-print" style="text-align:center;margin-top:26px">
                    <button onclick="window.print()" style="padding:12px 32px;background:linear-gradient(135deg,#6366f1,#7c3aed);color:white;border:none;border-radius:8px;font-size:15px;font-weight:600;cursor:pointer;font-family:'Inter',sans-serif;box-shadow:0 4px 15px rgba(99,102,241,0.3)">📥 PDF ডাউনলোড / প্রিন্ট করুন</button>
                    <p style="margin-top:10px;font-size:12px;color:#999">Print dialog এ "Save as PDF" সিলেক্ট করুন</p>
                </div>
            </div>
        </body>
        </html>`;

        const printWindow = window.open('', '_blank');
        if (printWindow) {
            printWindow.document.write(pdfHTML);
            printWindow.document.close();
            showToast('PDF রেডি! নতুন উইন্ডোতে "Save as PDF" দিন 📄', 'success');
        } else {
            showToast('Pop-up ব্লক হয়ে গেছে! Pop-up allow করুন।', 'error');
        }
    }

    // ===========================
    // Expose to global for onclick
    // ===========================
    window._editEntry = openEditModal;
    window._deleteEntry = deleteEntry;
    window._repayEntry = openRepayModal;
    window._deleteRepay = deleteRepayment;

    // ===========================
    // Bind Events
    // ===========================
    function bindEvents() {
        entryForm.addEventListener('submit', addEntry);
        clearFormBtn.addEventListener('click', resetForm);
        hasInitialRepayment.addEventListener('change', toggleInitialRepayFields);
        exportBtn.addEventListener('click', exportPDF);
        deleteAllBtn.addEventListener('click', deleteAllEntries);

        // Edit Modal
        modalCloseBtn.addEventListener('click', closeEditModal);
        cancelEditBtn.addEventListener('click', closeEditModal);
        editForm.addEventListener('submit', saveEdit);
        editModal.addEventListener('click', function (e) {
            if (e.target === editModal) closeEditModal();
        });

        // Repay Modal
        repayModalClose.addEventListener('click', closeRepayModal);
        cancelRepayBtn.addEventListener('click', closeRepayModal);
        repayForm.addEventListener('submit', saveRepayment);
        fillRemainingBtn.addEventListener('click', fillRemainingAmount);
        repayModal.addEventListener('click', function (e) {
            if (e.target === repayModal) closeRepayModal();
        });

        // Search & Filter
        searchInput.addEventListener('input', function () {
            searchTerm = this.value.trim();
            renderTable();
        });
        statusFilter.addEventListener('change', function () {
            statusFilterVal = this.value;
            renderTable();
        });

        // Sorting
        sortableHeaders.forEach(th => {
            th.addEventListener('click', function () {
                sortEntries(this.dataset.sort);
            });
        });

        // Sync events
        setupBtn.addEventListener('click', openSetupModal);
        setupModalClose.addEventListener('click', closeSetupModal);
        setupModal.addEventListener('click', function (e) {
            if (e.target === setupModal) closeSetupModal();
        });
        setupForm.addEventListener('submit', handleSetup);
        disconnectBtn.addEventListener('click', handleDisconnect);
        copyScriptBtn.addEventListener('click', copyScript);

        syncNowBtn.addEventListener('click', function () {
            if (getApiUrl()) {
                syncFromSheet();
            } else {
                openSetupModal();
            }
        });

        setInterval(setAutoDate, 60000);

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                if (editModal.classList.contains('active')) closeEditModal();
                if (repayModal.classList.contains('active')) closeRepayModal();
                if (setupModal.classList.contains('active')) closeSetupModal();
            }
        });
    }

    // ---- Start ----
    document.addEventListener('DOMContentLoaded', init);
})();
