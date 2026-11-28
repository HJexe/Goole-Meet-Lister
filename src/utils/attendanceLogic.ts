import type {
  AttendanceStats,
  AttendanceStatus,
  AttendeeRecord,
  ListFormatMode,
} from '../types/attendance';

/**
 * Extracts a normalized Google Meet code (e.g. "abc-defg-hij") from a full URL or bare code.
 */
export function extractMeetCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Match full URL like https://meet.google.com/abc-defg-hij?authuser=0
  const urlMatch = trimmed.match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
  if (urlMatch?.[1]) {
    return urlMatch[1].toLowerCase();
  }

  // Match bare meet code like abc-defg-hij
  const bareMatch = trimmed.match(/^([a-z]{3}-[a-z]{4}-[a-z]{3})$/i);
  if (bareMatch?.[1]) {
    return bareMatch[1].toLowerCase();
  }

  // Match 10-letter code without hyphens like abcdefghij
  const compactMatch = trimmed.match(/^([a-z]{10})$/i);
  if (compactMatch?.[1]) {
    const raw = compactMatch[1].toLowerCase();
    return `${raw.slice(0, 3)}-${raw.slice(3, 7)}-${raw.slice(7, 10)}`;
  }

  return null;
}

const MEET_UI_NOISE_EXACT = new Set([
  'you',
  '(you)',
  'in the meeting',
  'in meeting',
  'contributors',
  'people',
  'call',
  'meeting host',
  'host',
  'co-host',
  'presentation',
  'your presentation',
  'presenting',
  'mute',
  'unmute',
  'mic off',
  'mic on',
  'more options',
  'more actions',
  'pin to screen',
  'remove from call',
  'raise hand',
  'lower hand',
  'invited',
  'also invited',
  'reframe',
  'visitor badge',
  'external',
  'spotlight',
  'keep_public',
  'devices',
  'frame_person',
  'mic_off',
  'videocam_off',
  'more_vert',
  'push_pin',
  'volume_up',
  'back_hand',
]);

const MEET_UI_NOISE_PATTERNS = [
  /^\(you\)$/i,
  /^in the meeting\s*\(\d+\)$/i,
  /^contributors?\s*\(\d+\)$/i,
  /^also invited\s*\(\d+\)$/i,
  /^\d+\s+others?$/i,
  /^joined\s+at\s+/i,
  /^add\s+people$/i,
  /^search\s+for\s+people$/i,
  /^host\s+controls$/i,
  /^mute\s+all$/i,
  /^(?:all\s+)?participants?\s*\(\d+\)$/i,
];

function isUiNoiseLine(line: string): boolean {
  const lower = line.trim().toLowerCase();
  if (!lower || lower.length < 2) return true;
  if (MEET_UI_NOISE_EXACT.has(lower)) return true;
  if (/^\d+$/.test(lower)) return true; // Lone participant counts like "24"
  return MEET_UI_NOISE_PATTERNS.some((pattern) => pattern.test(lower));
}

function cleanDisplayName(rawName: string): string {
  return rawName
    .replace(/\(\s*you\s*\)/gi, '')
    .replace(/\(\s*presentation\s*\)/gi, '')
    .replace(/\s*-\s*presentation$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses messy copy-pasted text from the Google Meet "People" sidebar,
 * comma/newline-separated rosters, or "Name <email>" lines into deduplicated AttendeeRecord items.
 */
export function parseRawParticipantText(
  rawText: string,
  referenceIso: string = new Date().toISOString()
): AttendeeRecord[] {
  if (!rawText.trim()) return [];

  // Split by newlines, or commas if single-line comma-separated list without emails
  const rawLines = rawText.includes('\n')
    ? rawText.split(/\r?\n/)
    : rawText.split(/[,;]/);

  const seenKeys = new Set<string>();
  const records: AttendeeRecord[] = [];
  let pendingName: string | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) continue;

    // Check if the line explicitly says "Meeting host" right after a name
    if (/^meeting\s+host$/i.test(trimmed) && records.length > 0) {
      records[records.length - 1].role = 'Host';
      continue;
    }

    if (isUiNoiseLine(trimmed)) {
      continue;
    }

    // Handle "Name <email@domain.com>" or "Name - email@domain.com" or "Name\temail@domain.com"
    const angleMatch = trimmed.match(/^(.+?)\s*<([^>\s]+@[^>\s]+\.[^>\s]+)>\s*$/);
    if (angleMatch) {
      const name = cleanDisplayName(angleMatch[1]);
      const email = angleMatch[2].toLowerCase();
      if (name) {
        const key = email || name.toLowerCase();
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          records.push(createParsedRecord(records.length, name, email, referenceIso));
        }
        pendingName = null;
        continue;
      }
    }

    // Handle standalone email line following a display name line
    const emailOnlyMatch = trimmed.match(/^([^\s@]+@[^\s@]+\.[^\s@]+)$/);
    if (emailOnlyMatch) {
      const email = emailOnlyMatch[1].toLowerCase();
      if (pendingName && records.length > 0 && !records[records.length - 1].email) {
        records[records.length - 1].email = email;
        seenKeys.add(email);
        pendingName = null;
        continue;
      }
      if (!seenKeys.has(email)) {
        seenKeys.add(email);
        const derivedName = email
          .split('@')[0]
          .replace(/[._-]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
        records.push(createParsedRecord(records.length, derivedName, email, referenceIso));
      }
      pendingName = null;
      continue;
    }

    // Handle CSV / tab-separated "Name, email"
    const sepMatch = trimmed.match(/^([^,\t]+)[,\t]+([^\s@]+@[^\s@]+\.[^\s@]+)$/);
    if (sepMatch) {
      const name = cleanDisplayName(sepMatch[1]);
      const email = sepMatch[2].trim().toLowerCase();
      const key = email || name.toLowerCase();
      if (name && !seenKeys.has(key)) {
        seenKeys.add(key);
        records.push(createParsedRecord(records.length, name, email, referenceIso));
      }
      pendingName = null;
      continue;
    }

    // Clean numbering prefix like "1. Jane Doe" or "- Jane Doe" or "* Jane Doe"
    const stripped = trimmed.replace(/^(?:\d+[.)]\s+|[-*•]\s+)/, '');
    const cleanedName = cleanDisplayName(stripped);

    if (!cleanedName || isUiNoiseLine(cleanedName)) continue;

    // Google Meet often duplicates the participant's name twice in DOM text copy (avatar initial + full name, or name twice)
    const key = cleanedName.toLowerCase();
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      records.push(createParsedRecord(records.length, cleanedName, '', referenceIso));
      pendingName = cleanedName;
    }
  }

  return records;
}

function createParsedRecord(
  index: number,
  name: string,
  email: string,
  referenceIso: string
): AttendeeRecord {
  return {
    id: `parsed-${index + 1}-${name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`,
    name,
    email,
    role: index === 0 ? 'Host' : 'Participant',
    status: 'present',
    firstJoinedAt: referenceIso,
    lastLeftAt: null,
    durationSeconds: 0,
    sessionCount: 1,
    source: 'pasted_list',
  };
}

/**
 * Formats seconds into a crisp human-readable duration such as "45m 12s" or "1h 12m".
 */
export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '0m';
  }
  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return seconds > 0 && minutes < 10 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  return `${seconds}s`;
}

/**
 * Formats an ISO timestamp into a local short time like "10:04 AM".
 */
export function formatShortTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export interface RawMeetParticipantInput {
  displayName: string;
  email?: string;
  isAnonymous?: boolean;
  isPhone?: boolean;
  sessions: Array<{ startTime: string; endTime?: string | null }>;
}

export interface RawCalendarAttendeeInput {
  displayName?: string;
  email: string;
  organizer?: boolean;
  responseStatus?: string;
}

/**
 * Merges Google Meet conference participant sessions with Google Calendar invited attendees
 * to produce a complete attendance list with durations, late/early status, and absent invitees.
 */
export function mergeCalendarAndConferenceRecords(params: {
  conferenceStartTime: string;
  conferenceEndTime: string | null;
  meetParticipants: RawMeetParticipantInput[];
  calendarAttendees?: RawCalendarAttendeeInput[];
}): AttendeeRecord[] {
  const { conferenceStartTime, conferenceEndTime, meetParticipants, calendarAttendees = [] } = params;
  const startMs = new Date(conferenceStartTime).getTime();
  const endMs = conferenceEndTime ? new Date(conferenceEndTime).getTime() : Date.now();
  const meetingDurationSec = Math.max(60, Math.round((endMs - startMs) / 1000));

  const calendarByEmail = new Map<string, RawCalendarAttendeeInput>();
  for (const cal of calendarAttendees) {
    if (cal.email) {
      calendarByEmail.set(cal.email.toLowerCase(), cal);
    }
  }

  const matchedEmails = new Set<string>();
  const records: AttendeeRecord[] = [];

  for (let idx = 0; idx < meetParticipants.length; idx++) {
    const p = meetParticipants[idx];
    const email = (p.email ?? '').toLowerCase();
    const calEntry = email ? calendarByEmail.get(email) : undefined;
    if (email) matchedEmails.add(email);

    let firstJoinedMs = Infinity;
    let lastLeftMs = -Infinity;
    let totalSec = 0;

    for (const s of p.sessions) {
      const sStart = new Date(s.startTime).getTime();
      const sEnd = s.endTime ? new Date(s.endTime).getTime() : endMs;
      if (!Number.isNaN(sStart) && !Number.isNaN(sEnd)) {
        firstJoinedMs = Math.min(firstJoinedMs, sStart);
        lastLeftMs = Math.max(lastLeftMs, sEnd);
        totalSec += Math.max(0, Math.round((sEnd - sStart) / 1000));
      }
    }

    const hasValidTimes = Number.isFinite(firstJoinedMs) && Number.isFinite(lastLeftMs);
    const lateThresholdMs = startMs + 5 * 60 * 1000; // >5 mins after start
    const earlyLeaveThresholdMs = endMs - 5 * 60 * 1000;

    let status: AttendanceStatus = 'present';
    if (hasValidTimes) {
      if (firstJoinedMs > lateThresholdMs && totalSec < meetingDurationSec * 0.75) {
        status = 'late';
      } else if (conferenceEndTime && lastLeftMs < earlyLeaveThresholdMs && totalSec < meetingDurationSec * 0.8) {
        status = 'left_early';
      }
    }

    const role: AttendeeRecord['role'] = calEntry?.organizer
      ? 'Host'
      : p.isAnonymous || p.isPhone
        ? 'External Guest'
        : 'Participant';

    const displayName =
      p.displayName?.trim() ||
      calEntry?.displayName?.trim() ||
      (email ? email.split('@')[0] : `Participant ${idx + 1}`);

    records.push({
      id: `meet-${idx + 1}-${email || idx}`,
      name: displayName,
      email,
      role,
      status,
      firstJoinedAt: hasValidTimes ? new Date(firstJoinedMs).toISOString() : conferenceStartTime,
      lastLeftAt: hasValidTimes ? new Date(lastLeftMs).toISOString() : conferenceEndTime,
      durationSeconds: totalSec,
      sessionCount: Math.max(1, p.sessions.length),
      source: 'google_meet_api',
    });
  }

  // Append invited calendar attendees who never joined
  for (const cal of calendarAttendees) {
    const email = cal.email?.toLowerCase();
    if (!email || matchedEmails.has(email)) continue;
    // Skip room resources
    if (email.endsWith('resource.calendar.google.com')) continue;

    records.push({
      id: `absent-${email}`,
      name: cal.displayName?.trim() || email.split('@')[0],
      email,
      role: cal.organizer ? 'Host' : 'Invited',
      status: 'invited_absent',
      firstJoinedAt: null,
      lastLeftAt: null,
      durationSeconds: 0,
      sessionCount: 0,
      source: 'calendar_invite',
    });
  }

  return records;
}

/**
 * Formats attendees into a clean copyable text list.
 */
export function formatParticipantListText(
  attendees: AttendeeRecord[],
  mode: ListFormatMode,
  includeAbsent: boolean = false
): string {
  const list = includeAbsent
    ? attendees
    : attendees.filter((a) => a.status !== 'invited_absent');

  if (list.length === 0) return '';

  return list
    .map((item, idx) => {
      const num = idx + 1;
      const emailPart = item.email ? ` (${item.email})` : '';
      const durationPart = item.durationSeconds > 0 ? ` — ${formatDuration(item.durationSeconds)}` : '';
      switch (mode) {
        case 'numbered':
          return `${num}. ${item.name}${emailPart}${durationPart}`;
        case 'names_only':
          return item.name;
        case 'name_email':
          return item.email ? `${item.name} <${item.email}>` : item.name;
        case 'markdown':
          return `- [x] **${item.name}**${emailPart}${durationPart}`;
        default:
          return `${num}. ${item.name}`;
      }
    })
    .join('\n');
}

/**
 * Filters attendees by search query and attendance status.
 */
export function filterAttendees(
  attendees: AttendeeRecord[],
  query: string,
  statusFilter: 'all' | AttendanceStatus
): AttendeeRecord[] {
  const q = query.trim().toLowerCase();
  return attendees.filter((a) => {
    const matchesStatus = statusFilter === 'all' ? true : a.status === statusFilter;
    if (!matchesStatus) return false;
    if (!q) return true;
    return (
      a.name.toLowerCase().includes(q) ||
      a.email.toLowerCase().includes(q) ||
      a.role.toLowerCase().includes(q)
    );
  });
}

/**
 * Computes summary metrics for an attendance roster.
 */
export function computeAttendanceStats(attendees: AttendeeRecord[]): AttendanceStats {
  const joined = attendees.filter((a) => a.status !== 'invited_absent');
  const presentCount = attendees.filter((a) => a.status === 'present').length;
  const lateOrEarlyCount = attendees.filter(
    (a) => a.status === 'late' || a.status === 'left_early'
  ).length;
  const absentCount = attendees.filter((a) => a.status === 'invited_absent').length;

  const totalDur = joined.reduce((acc, item) => acc + (item.durationSeconds || 0), 0);
  const avgDurationSeconds = joined.length > 0 ? Math.round(totalDur / joined.length) : 0;

  return {
    totalCaptured: joined.length,
    presentCount,
    lateOrEarlyCount,
    absentCount,
    avgDurationSeconds,
  };
}

export function getStatusLabel(status: AttendanceStatus): string {
  switch (status) {
    case 'present':
      return 'Present';
    case 'late':
      return 'Joined Late';
    case 'left_early':
      return 'Left Early';
    case 'invited_absent':
      return 'Invited (Absent)';
  }
}
