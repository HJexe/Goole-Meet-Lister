let currentSession = null;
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
    .join('\n');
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
  const csv = '\ufeff' + rows.map((r) => r.join(',')).join('\n');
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

queryActiveMeetTab();