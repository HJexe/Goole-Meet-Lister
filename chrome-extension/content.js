// MeetList Free — Content Script for meet.google.com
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
    const match = window.location.pathname.match(/\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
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
    if (blocked.includes(lower) || /^\d+$/.test(lower)) return true;
    if (/^(?:in the meeting|contributors|participants|also invited)\s*\(?\d*\)?$/i.test(lower)) return true;
    if (/^[a-z0-9_]+$/i.test(lower) && lower.includes('_')) return true; // Material icon ligatures
    return false;
  }

  function cleanName(raw) {
    return String(raw || '')
      .replace(/\(\s*You\s*\)/gi, '')
      .replace(/\(\s*Presentation\s*\)/gi, '')
      .replace(/\s*-\s*Presentation$/i, '')
      .replace(/\s+/g, ' ')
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
      .split(/\r?\n/)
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
      title: document.title.replace(/^Meet\s*-\s*/i, '').trim() || ('Google Meet ' + code),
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
})();