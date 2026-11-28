import JSZip from 'jszip';

export interface ExtensionFileSpec {
  filename: string;
  language: 'json' | 'javascript' | 'html' | 'css' | 'text';
  description: string;
  content: string;
}

export const EXTENSION_MANIFEST_JSON = `{
  "manifest_version": 3,
  "name": "MeetList Free — Google Meet Attendance",
  "version": "1.2.0",
  "description": "Capture Google Meet participant lists with zero paywalls and export directly to Excel (.xlsx), CSV, and clean text lists.",
  "permissions": [
    "activeTab",
    "scripting",
    "storage",
    "downloads"
  ],
  "host_permissions": [
    "https://meet.google.com/*"
  ],
  "action": {
    "default_popup": "popup.html",
    "default_title": "MeetList Free — Capture Attendance",
    "default_icon": {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  },
  "icons": {
    "16": "icons/icon16.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  },
  "content_scripts": [
    {
      "matches": ["https://meet.google.com/*"],
      "js": ["content.js"],
      "run_at": "document_idle"
    }
  ]
}`;

export const EXTENSION_XLSX_LITE_JS = `// Dependency-free OOXML (.xlsx) workbook generator for Manifest V3 extensions.
(() => {
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function escapeXml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function columnLetter(colIndex) {
    let n = colIndex + 1;
    let result = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      result = String.fromCharCode(65 + rem) + result;
      n = Math.floor((n - 1) / 26);
    }
    return result;
  }

  function buildWorksheetXml(rows) {
    const rowXml = rows
      .map((row, rIdx) => {
        const rNum = rIdx + 1;
        const cellsXml = row
          .map((val, cIdx) => {
            const ref = columnLetter(cIdx) + rNum;
            if (typeof val === 'number' && Number.isFinite(val)) {
              return '<c r="' + ref + '"><v>' + val + '</v></c>';
            }
            return '<c r="' + ref + '" t="inlineStr"><is><t>' + escapeXml(val) + '</t></is></c>';
          })
          .join('');
        return '<row r="' + rNum + '">' + cellsXml + '</row>';
      })
      .join('');

    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetData>' + rowXml + '</sheetData></worksheet>'
    );
  }

  function createStoredZip(entries) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.name);
      const data = entry.data;
      const crc = crc32(data);

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5421, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);
      localParts.push(localHeader, data);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5421, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);
      centralParts.push(centralHeader);

      offset += localHeader.length + data.length;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    const out = new Uint8Array(offset + centralSize + eocd.length);
    let cursor = 0;
    for (const p of localParts) { out.set(p, cursor); cursor += p.length; }
    for (const p of centralParts) { out.set(p, cursor); cursor += p.length; }
    out.set(eocd, cursor);
    return out;
  }

  window.buildMeetListXlsxBlob = function buildMeetListXlsxBlob(sheetName, rows) {
    const encoder = new TextEncoder();
    const safeSheet = escapeXml(String(sheetName || 'Attendance').slice(0, 31));
    const contentTypes =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '</Types>';
    const rootRels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>';
    const workbook =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="' + safeSheet + '" sheetId="1" r:id="rId1"/></sheets></workbook>';
    const workbookRels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '</Relationships>';

    const bytes = createStoredZip([
      { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
      { name: '_rels/.rels', data: encoder.encode(rootRels) },
      { name: 'xl/workbook.xml', data: encoder.encode(workbook) },
      { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRels) },
      { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(buildWorksheetXml(rows)) },
    ]);

    return new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  };
})();`;

export const EXTENSION_CONTENT_JS = `// MeetList Free — Content Script for meet.google.com
// Idempotent so dynamic injection via chrome.scripting works cleanly on already-open Meet tabs.

(() => {
  if (window.__meetListFreeInjected) {
    return;
  }
  window.__meetListFreeInjected = true;

  const STORAGE_KEY_PREFIX = 'meetlist_session_';
  let isAutoTracking = true;
  let syncTimeout = null;

  function getMeetingCode() {
    const match = window.location.pathname.match(/\\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
    return match ? match[1].toLowerCase() : 'active-meeting';
  }

  function isNoiseLabel(text) {
    const lower = text.trim().toLowerCase();
    if (!lower || lower.length < 2) return true;
    const blocked = [
      'you', '(you)', 'meeting host', 'co-host', 'presentation', 'your presentation',
      'more options', 'more actions', 'mute', 'unmute', 'mic off', 'mic on',
      'pin to screen', 'pin', 'unpin', 'remove from call', 'raise hand', 'lower hand',
      'in the meeting', 'contributors', 'add people', 'search for people',
      'host controls', 'mute all', 'devices', 'frame_person', 'reframe',
      'visitor badge', 'external', 'spotlight', 'apply visual effects',
      'backgrounds and effects', 'turn off camera', 'turn on camera',
      'mic_off', 'mic_none', 'mic', 'videocam_off', 'videocam',
      'more_vert', 'push_pin', 'keep', 'keep_off', 'volume_up', 'back_hand',
      'present_to_all', 'visual_effects', 'backgrounds_and_effects',
      'call_end', 'closed_caption', 'chat', 'info', 'people'
    ];
    if (blocked.includes(lower) || /^\\d+$/.test(lower)) return true;
    if (/^(?:in the meeting|contributors|participants|also invited)\\s*\\(?\\d*\\)?$/i.test(lower)) return true;
    if (/^[a-z0-9_]+$/i.test(lower) && lower.includes('_')) return true; // Material icon ligatures
    return false;
  }

  function cleanName(raw) {
    return String(raw || '')
      .replace(/\\(\\s*You\\s*\\)/gi, '')
      .replace(/\\(\\s*Presentation\\s*\\)/gi, '')
      .replace(/\\s*-\\s*Presentation$/i, '')
      .replace(/\\s+/g, ' ')
      .trim();
  }

  function extractNameFromListItem(item) {
    // 1. Direct data-self-name attribute
    const selfNameEl = item.querySelector('[data-self-name]');
    if (selfNameEl && selfNameEl.textContent) {
      const cleaned = cleanName(selfNameEl.textContent);
      if (cleaned && !isNoiseLabel(cleaned)) return cleaned;
    }

    // 2. Visible text lines inside the participant row (handles modern Meet DOM reliably)
    const rawLines = (item.innerText || item.textContent || '')
      .split(/\\r?\\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of rawLines) {
      const cleaned = cleanName(line);
      if (cleaned && !isNoiseLabel(cleaned)) {
        return cleaned;
      }
    }

    // 3. Fallback to aria-label on the listitem
    const aria = item.getAttribute('aria-label') || '';
    if (aria) {
      const firstPart = cleanName(aria.split(',')[0]);
      if (firstPart && !isNoiseLabel(firstPart)) return firstPart;
    }

    return null;
  }

  function scrapeVisibleParticipants() {
    const foundNames = new Map();

    // Strategy 1: People drawer list items ([role="listitem"])
    const listItems = document.querySelectorAll('[role="listitem"]');
    listItems.forEach((item) => {
      const pid = item.getAttribute('data-participant-id') || '';
      const name = extractNameFromListItem(item);
      if (name) {
        const isHost = /meeting host/i.test(item.textContent || '');
        foundNames.set(name.toLowerCase(), {
          name,
          participantId: pid,
          role: isHost ? 'Host' : 'Participant',
        });
      }
    });

    // Strategy 2: Video tiles on main Meet stage (works even when People panel is closed)
    // Strictly avoid buttons/icons (e.g. "Reframe", "Visitor badge", "More options").
    const tileNodes = document.querySelectorAll('[data-participant-id], [data-requested-participant-id]');
    tileNodes.forEach((tile) => {
      const pid = tile.getAttribute('data-participant-id') || tile.getAttribute('data-requested-participant-id') || '';
      const selfNameEl = tile.querySelector('[data-self-name]');
      const candidate = selfNameEl ? selfNameEl.textContent : '';
      const cleaned = cleanName(candidate);
      if (cleaned && !isNoiseLabel(cleaned) && !foundNames.has(cleaned.toLowerCase())) {
        foundNames.set(cleaned.toLowerCase(), {
          name: cleaned,
          participantId: pid,
          role: 'Participant',
        });
      }
    });

    return Array.from(foundNames.values());
  }

  function findScrollablePeopleContainer() {
    const firstItem = document.querySelector('[role="listitem"]');
    if (!firstItem) return null;
    let el = firstItem.parentElement;
    while (el && el !== document.body) {
      const style = window.getComputedStyle(el);
      const isScrollable = (style.overflowY === 'auto' || style.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 20;
      if (isScrollable) return el;
      el = el.parentElement;
    }
    return null;
  }

  // Sweeps virtualized Google Meet contributor lists (e.g. 35+ participants) without losing scroll position
  async function sweepPeopleListIfVirtual() {
    const collected = new Map();
    const collectNow = () => {
      for (const p of scrapeVisibleParticipants()) {
        const key = p.name.toLowerCase();
        const prev = collected.get(key);
        if (!prev || p.role === 'Host') {
          collected.set(key, p);
        }
      }
    };

    collectNow();
    const scroller = findScrollablePeopleContainer();
    if (!scroller) {
      return Array.from(collected.values());
    }

    const originalTop = scroller.scrollTop;
    const step = Math.max(200, Math.floor(scroller.clientHeight * 0.75));
    const maxScroll = scroller.scrollHeight - scroller.clientHeight;

    for (let pos = 0; pos <= maxScroll; pos += step) {
      scroller.scrollTop = pos;
      await new Promise((r) => setTimeout(r, 45));
      collectNow();
    }
    scroller.scrollTop = maxScroll;
    await new Promise((r) => setTimeout(r, 45));
    collectNow();

    scroller.scrollTop = originalTop;
    return Array.from(collected.values());
  }

  async function syncAttendanceSnapshot(force = false, sweepScroll = false) {
    if (!isAutoTracking && !force) return null;
    const code = getMeetingCode();
    const key = STORAGE_KEY_PREFIX + code;
    const visible = sweepScroll
      ? await sweepPeopleListIfVirtual()
      : scrapeVisibleParticipants();
    const nowIso = new Date().toISOString();

    const stored = await chrome.storage.local.get(key);
    const session = stored[key] || {
      meetingCode: code,
      title: document.title.replace(/^Meet\\s*-\\s*/i, '').trim() || ('Google Meet ' + code),
      startedAt: nowIso,
      updatedAt: nowIso,
      autoTracking: isAutoTracking,
      members: {},
    };

    session.autoTracking = isAutoTracking;
    const visibleKeys = new Set(visible.map((v) => v.name.toLowerCase()));

    for (const person of visible) {
      const mKey = person.name.toLowerCase();
      const existing = session.members[mKey];
      if (existing) {
        const elapsedSec = Math.round((Date.now() - new Date(existing.lastSeenAt).getTime()) / 1000);
        if (!existing.isPresentNow) {
          existing.sessionCount = (existing.sessionCount || 1) + 1;
        }
        existing.durationSeconds += elapsedSec > 0 && elapsedSec < 30 ? elapsedSec : 5;
        existing.lastSeenAt = nowIso;
        existing.isPresentNow = true;
        if (person.role === 'Host') existing.role = 'Host';
      } else {
        session.members[mKey] = {
          name: person.name,
          role: person.role,
          firstJoinedAt: nowIso,
          lastSeenAt: nowIso,
          durationSeconds: 5,
          sessionCount: 1,
          isPresentNow: true,
        };
      }
    }

    for (const [mKey, record] of Object.entries(session.members)) {
      if (!visibleKeys.has(mKey)) {
        record.isPresentNow = false;
      }
    }

    session.updatedAt = nowIso;
    await chrome.storage.local.set({ [key]: session });
    return session;
  }

  const observer = new MutationObserver(() => {
    if (!isAutoTracking || syncTimeout) return;
    syncTimeout = setTimeout(() => {
      syncTimeout = null;
      syncAttendanceSnapshot(false, false).catch(() => {});
    }, 1500);
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  setInterval(() => {
    syncAttendanceSnapshot(false, false).catch(() => {});
  }, 5000);

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'CAPTURE_NOW') {
      syncAttendanceSnapshot(true, true)
        .then((session) => sendResponse({ ok: true, session }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    if (msg.type === 'TOGGLE_TRACKING') {
      isAutoTracking = Boolean(msg.enabled);
      syncAttendanceSnapshot(true, false)
        .then((session) => sendResponse({ ok: true, isAutoTracking, session }))
        .catch(() => sendResponse({ ok: true, isAutoTracking }));
      return true;
    }
    if (msg.type === 'CLEAR_SESSION') {
      const key = STORAGE_KEY_PREFIX + getMeetingCode();
      chrome.storage.local.remove(key).then(() => sendResponse({ ok: true }));
      return true;
    }
    return false;
  });
})();`;

export const EXTENSION_POPUP_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>MeetList Free</title>
    <link rel="stylesheet" href="popup.css" />
  </head>
  <body>
    <header class="header">
      <div>
        <h1>MeetList Free</h1>
        <p id="meeting-meta" class="meta">Checking active Google Meet tab…</p>
      </div>
      <div class="header-controls">
        <label class="toggle-label">
          <input id="auto-track-toggle" type="checkbox" checked />
          <span>Auto</span>
        </label>
        <button id="refresh-btn" class="btn-secondary" type="button">Capture</button>
      </div>
    </header>

    <div class="actions">
      <button id="export-excel-btn" class="btn-primary" type="button">Export Excel (.xlsx)</button>
      <button id="export-csv-btn" class="btn-secondary" type="button">Export CSV</button>
      <button id="copy-list-btn" class="btn-secondary" type="button">Copy List</button>
    </div>

    <div class="format-bar" role="group" aria-label="List format">
      <button type="button" class="fmt-btn active" data-fmt="numbered">Numbered</button>
      <button type="button" class="fmt-btn" data-fmt="names">Names Only</button>
      <button type="button" class="fmt-btn" data-fmt="markdown">Markdown</button>
    </div>

    <div class="list-header">
      <span id="member-count">0 members captured</span>
      <div class="list-header-actions">
        <label class="toggle-label">
          <input id="include-duration-toggle" type="checkbox" />
          <span>Include time</span>
        </label>
        <button id="clear-btn" class="link-danger" type="button">Clear</button>
      </div>
    </div>

    <ul id="member-list" class="member-list"></ul>

    <p id="status-msg" class="status-msg"></p>
    <script src="xlsx-lite.js"></script>
    <script src="popup.js"></script>
  </body>
</html>`;

export const EXTENSION_POPUP_CSS = `* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 376px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: #f8fafc;
  color: #0f172a;
  padding: 14px;
}
.header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid #e2e8f0;
}
.header-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}
.toggle-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #475569;
  cursor: pointer;
}
h1 { font-size: 15px; font-weight: 700; }
.meta { font-size: 11px; color: #64748b; margin-top: 2px; }
.actions {
  display: grid;
  grid-template-columns: 1.4fr 1fr 1fr;
  gap: 6px;
  margin: 10px 0;
}
button {
  cursor: pointer;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  padding: 7px 10px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #0f172a;
}
.btn-primary {
  background: #047857;
  border-color: #047857;
  color: #ffffff;
}
.btn-primary:hover { background: #065f46; }
.btn-secondary:hover { background: #f1f5f9; }
.format-bar {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  background: #e2e8f0;
  padding: 3px;
  border-radius: 7px;
  margin-bottom: 10px;
}
.fmt-btn {
  border: none;
  background: transparent;
  padding: 4px 6px;
  font-size: 11px;
  font-weight: 500;
  color: #475569;
}
.fmt-btn.active {
  background: #ffffff;
  color: #0f172a;
  font-weight: 600;
}
.list-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: #475569;
  margin-bottom: 8px;
}
.list-header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
.link-danger {
  border: none;
  background: transparent;
  color: #dc2626;
  padding: 2px 4px;
  font-size: 11px;
}
.member-list {
  list-style: none;
  max-height: 240px;
  overflow-y: auto;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
}
.member-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 10px;
  border-bottom: 1px solid #f1f5f9;
  font-size: 12px;
}
.member-item:last-child { border-bottom: none; }
.member-dur { font-variant-numeric: tabular-nums; color: #64748b; font-size: 11px; }
.status-msg { margin-top: 8px; font-size: 11px; color: #047857; min-height: 16px; }`;

export const EXTENSION_POPUP_JS = `let currentSession = null;
let listFormat = 'numbered';
let includeDurationInCopy = false;

function formatMinutes(sec) {
  const m = Math.max(1, Math.round((sec || 0) / 60));
  return m + 'm';
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatListText(members) {
  return members
    .map((m, i) => {
      const dur = includeDurationInCopy ? ' (' + formatMinutes(m.durationSeconds) + ')' : '';
      if (listFormat === 'names') return m.name + dur;
      if (listFormat === 'markdown') return '- [x] **' + m.name + '**' + dur;
      return (i + 1) + '. ' + m.name + dur;
    })
    .join('\\n');
}

function setStatus(text) {
  document.getElementById('status-msg').textContent = text;
}

function renderSession(session) {
  currentSession = session;
  const metaEl = document.getElementById('meeting-meta');
  const countEl = document.getElementById('member-count');
  const listEl = document.getElementById('member-list');
  const toggleEl = document.getElementById('auto-track-toggle');

  if (!session || !session.members) {
    metaEl.textContent = 'Open a meet.google.com tab to capture';
    countEl.textContent = '0 members captured';
    listEl.innerHTML = '<li class="member-item">Join a Google Meet call and click Capture.</li>';
    return;
  }

  if (typeof session.autoTracking === 'boolean') {
    toggleEl.checked = session.autoTracking;
  }

  const members = Object.values(session.members);
  metaEl.textContent = session.meetingCode + ' · ' + session.title;
  countEl.textContent = members.length + ' member' + (members.length === 1 ? '' : 's') + ' captured';

  if (members.length === 0) {
    listEl.innerHTML = '<li class="member-item">Open the People panel in Meet, then click Capture.</li>';
    return;
  }

  listEl.innerHTML = members
    .map((m, idx) =>
      '<li class="member-item">' +
        '<span>' + (idx + 1) + '. ' + escapeHtml(m.name) + (m.role === 'Host' ? ' (Host)' : '') + '</span>' +
        '<span class="member-dur">' + formatMinutes(m.durationSeconds) + '</span>' +
      '</li>'
    )
    .join('');
}

function sendMessageAsync(tabId, payload) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, payload, (resp) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(resp);
      }
    });
  });
}

async function getActiveMeetTab() {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const tab = tabs[0];
  if (tab && tab.url && tab.url.includes('meet.google.com')) {
    return tab;
  }
  const meetTabs = await chrome.tabs.query({ url: 'https://meet.google.com/*' });
  return meetTabs.find((t) => t.active) || meetTabs[0] || null;
}

async function sendToMeetTabWithAutoInject(payload) {
  const tab = await getActiveMeetTab();
  if (!tab || !tab.id) {
    return null;
  }

  try {
    return await sendMessageAsync(tab.id, payload);
  } catch {
    // Tab was already open before extension loaded: inject content.js automatically without reloading!
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });
    return await sendMessageAsync(tab.id, payload);
  }
}

async function queryActiveMeetTab() {
  setStatus('Scanning Google Meet participants…');
  try {
    const resp = await sendToMeetTabWithAutoInject({ type: 'CAPTURE_NOW' });
    if (!resp) {
      renderSession(null);
      setStatus('No meet.google.com tab found.');
      return;
    }
    if (!resp.ok) {
      setStatus(resp.error || 'Could not capture participants.');
      return;
    }
    renderSession(resp.session);
    const count = Object.keys((resp.session && resp.session.members) || {}).length;
    setStatus(count > 0 ? 'Captured ' + count + ' members.' : 'Open the People panel in Meet, then click Capture.');
  } catch (err) {
    setStatus('Unable to access Meet tab: ' + (err && err.message ? err.message : 'Try clicking Capture again.'));
  }
}

document.querySelectorAll('.fmt-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.fmt-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    listFormat = btn.getAttribute('data-fmt') || 'numbered';
  });
});

document.getElementById('include-duration-toggle').addEventListener('change', (e) => {
  includeDurationInCopy = Boolean(e.target.checked);
});

document.getElementById('auto-track-toggle').addEventListener('change', async (e) => {
  try {
    const resp = await sendToMeetTabWithAutoInject({ type: 'TOGGLE_TRACKING', enabled: e.target.checked });
    if (resp && resp.session) renderSession(resp.session);
    setStatus(e.target.checked ? 'Auto-capture enabled.' : 'Auto-capture paused.');
  } catch {
    setStatus('Open a Google Meet tab first.');
  }
});

document.getElementById('refresh-btn').addEventListener('click', queryActiveMeetTab);

document.getElementById('copy-list-btn').addEventListener('click', async () => {
  if (!currentSession) return;
  const members = Object.values(currentSession.members || {});
  if (members.length === 0) return;
  const text = formatListText(members);
  await navigator.clipboard.writeText(text);
  setStatus('Copied ' + members.length + ' members (' + listFormat + ').');
});

document.getElementById('export-csv-btn').addEventListener('click', () => {
  if (!currentSession) return;
  const members = Object.values(currentSession.members || {});
  if (members.length === 0) return;
  const rows = [['#', 'Name', 'Role', 'First Joined', 'Last Seen', 'Duration (min)', 'Sessions']];
  members.forEach((m, i) => {
    rows.push([
      i + 1,
      '"' + String(m.name).replace(/"/g, '""') + '"',
      m.role || 'Participant',
      new Date(m.firstJoinedAt).toLocaleTimeString(),
      new Date(m.lastSeenAt).toLocaleTimeString(),
      Math.max(1, Math.round((m.durationSeconds || 0) / 60)),
      m.sessionCount || 1
    ]);
  });
  const csv = '\\ufeff' + rows.map((r) => r.join(',')).join('\\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  chrome.downloads.download({ url, filename: 'meet-attendance-' + currentSession.meetingCode + '.csv' });
  setStatus('CSV downloaded.');
});

document.getElementById('export-excel-btn').addEventListener('click', () => {
  if (!currentSession || typeof window.buildMeetListXlsxBlob !== 'function') return;
  const members = Object.values(currentSession.members || {});
  if (members.length === 0) return;
  const rows = [['#', 'Member Name', 'Role', 'First Joined', 'Last Seen', 'Duration (min)', 'Sessions']];
  members.forEach((m, i) => {
    rows.push([
      i + 1,
      m.name,
      m.role || 'Participant',
      new Date(m.firstJoinedAt).toLocaleTimeString(),
      new Date(m.lastSeenAt).toLocaleTimeString(),
      Math.max(1, Math.round((m.durationSeconds || 0) / 60)),
      m.sessionCount || 1
    ]);
  });
  const blob = window.buildMeetListXlsxBlob('Attendance List', rows);
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({ url, filename: 'meet-attendance-' + currentSession.meetingCode + '.xlsx' });
  setStatus('Excel workbook (.xlsx) downloaded.');
});

document.getElementById('clear-btn').addEventListener('click', async () => {
  try {
    await sendToMeetTabWithAutoInject({ type: 'CLEAR_SESSION' });
    renderSession(null);
    setStatus('Session cleared.');
  } catch {
    renderSession(null);
  }
});

queryActiveMeetTab();`;

export const EXTENSION_README = `MeetList Free — Chrome Extension (Zero Paywall)
=============================================

How to install in Chrome / Edge / Brave (takes 30 seconds):

1. Unzip this folder (or load the /chrome-extension directory directly).
2. Open Chrome and navigate to: chrome://extensions
3. Turn ON "Developer mode" (toggle in the top-right corner).
4. Click "Load unpacked" and select the extension folder.
   (If you are updating from an older version, click the Refresh icon on the extension card.)

How to use during a Google Meet call:
- Join any meeting at https://meet.google.com/
- Open the People panel in Meet so all participants are listed.
- Click the MeetList Free extension icon in your toolbar (works immediately without reloading the Meet tab!).
- Click "Export Excel (.xlsx)", "Export CSV", or "Copy List" — completely free!
`;

export function getExtensionFiles(): ExtensionFileSpec[] {
  return [
    {
      filename: 'manifest.json',
      language: 'json',
      description: 'Manifest V3 configuration with activeTab, scripting, storage, and downloads permissions for meet.google.com.',
      content: EXTENSION_MANIFEST_JSON,
    },
    {
      filename: 'content.js',
      language: 'javascript',
      description: 'Idempotent Meet DOM scanner with virtual-scroll sweep for 35+ participants, reconnect tracking, and host detection.',
      content: EXTENSION_CONTENT_JS,
    },
    {
      filename: 'popup.js',
      language: 'javascript',
      description: 'Popup controller with automatic scripting injection on already-open Meet tabs, list formatting, CSV, and .xlsx export.',
      content: EXTENSION_POPUP_JS,
    },
    {
      filename: 'xlsx-lite.js',
      language: 'javascript',
      description: 'Zero-dependency pure-JS OOXML (.xlsx) workbook builder compatible with Chrome Extension CSP.',
      content: EXTENSION_XLSX_LITE_JS,
    },
    {
      filename: 'popup.html',
      language: 'html',
      description: 'Popup markup with auto-capture toggle, format switcher, and export actions.',
      content: EXTENSION_POPUP_HTML,
    },
    {
      filename: 'popup.css',
      language: 'css',
      description: 'Compact, high-contrast extension popup styling.',
      content: EXTENSION_POPUP_CSS,
    },
    {
      filename: 'README.txt',
      language: 'text',
      description: 'Step-by-step instructions to load unpacked in chrome://extensions.',
      content: EXTENSION_README,
    },
  ];
}

async function generatePngIconBlob(size: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create canvas context for extension icon');
  }

  const radius = Math.round(size * 0.22);
  ctx.fillStyle = '#047857';
  ctx.beginPath();
  ctx.moveTo(radius, 0);
  ctx.lineTo(size - radius, 0);
  ctx.quadraticCurveTo(size, 0, size, radius);
  ctx.lineTo(size, size - radius);
  ctx.quadraticCurveTo(size, size, size - radius, size);
  ctx.lineTo(radius, size);
  ctx.quadraticCurveTo(0, size, 0, size - radius);
  ctx.lineTo(0, radius);
  ctx.quadraticCurveTo(0, 0, radius, 0);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  const pad = Math.round(size * 0.24);
  const barHeight = Math.max(2, Math.round(size * 0.11));
  const gap = Math.max(2, Math.round(size * 0.1));
  for (let row = 0; row < 3; row++) {
    const y = pad + row * (barHeight + gap);
    const widthFactor = row === 0 ? 0.52 : row === 1 ? 0.42 : 0.48;
    ctx.fillRect(pad, y, Math.round(size * widthFactor), barHeight);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode icon PNG'));
    }, 'image/png');
  });
}

export async function downloadChromeExtensionZip(): Promise<void> {
  const zip = new JSZip();
  const files = getExtensionFiles();

  for (const file of files) {
    zip.file(file.filename, file.content);
  }

  const iconsFolder = zip.folder('icons');
  if (iconsFolder) {
    const [icon16, icon48, icon128] = await Promise.all([
      generatePngIconBlob(16),
      generatePngIconBlob(48),
      generatePngIconBlob(128),
    ]);
    iconsFolder.file('icon16.png', icon16);
    iconsFolder.file('icon48.png', icon48);
    iconsFolder.file('icon128.png', icon128);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'meetlist-free-chrome-extension.zip';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
