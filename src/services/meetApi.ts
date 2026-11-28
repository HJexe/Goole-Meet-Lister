import type { MeetSession } from '../types/attendance';
import {
  extractMeetCode,
  mergeCalendarAndConferenceRecords,
  type RawCalendarAttendeeInput,
  type RawMeetParticipantInput,
} from '../utils/attendanceLogic';

interface MeetSpaceResponse {
  name?: string;
  meetingUri?: string;
  meetingCode?: string;
}

interface MeetConferenceRecordResponse {
  name: string;
  startTime: string;
  endTime?: string;
  space?: string;
}

interface MeetParticipantResponse {
  name: string;
  earliestStartTime?: string;
  latestEndTime?: string;
  signedinUser?: {
    user?: string;
    displayName?: string;
  };
  anonymousUser?: {
    displayName?: string;
  };
  phoneUser?: {
    displayName?: string;
  };
}

interface MeetSessionResponse {
  name: string;
  startTime: string;
  endTime?: string;
}

interface CalendarEventResponse {
  id: string;
  summary?: string;
  hangoutLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  organizer?: { email?: string; displayName?: string };
  attendees?: Array<{
    email?: string;
    displayName?: string;
    organizer?: boolean;
    responseStatus?: string;
  }>;
}

async function fetchJson<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.error?.message) {
        detail = errBody.error.message;
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(detail);
  }

  return res.json() as Promise<T>;
}

async function fetchSpaceCode(spaceName: string, accessToken: string): Promise<string | null> {
  try {
    const space = await fetchJson<MeetSpaceResponse>(
      `https://meet.googleapis.com/v2/${spaceName}`,
      accessToken
    );
    return space.meetingCode ?? extractMeetCode(space.meetingUri ?? '') ?? null;
  } catch {
    return null;
  }
}

async function fetchConferenceParticipants(
  conferenceRecordName: string,
  fallbackStartTime: string,
  fallbackEndTime: string | null,
  accessToken: string
): Promise<RawMeetParticipantInput[]> {
  const data = await fetchJson<{ participants?: MeetParticipantResponse[] }>(
    `https://meet.googleapis.com/v2/${conferenceRecordName}/participants?pageSize=250`,
    accessToken
  );

  const participants = data.participants ?? [];
  const results: RawMeetParticipantInput[] = [];

  for (const p of participants) {
    const displayName =
      p.signedinUser?.displayName ||
      p.anonymousUser?.displayName ||
      p.phoneUser?.displayName ||
      'Guest Participant';

    let sessions: Array<{ startTime: string; endTime?: string | null }> = [];
    try {
      const sessData = await fetchJson<{ participantSessions?: MeetSessionResponse[] }>(
        `https://meet.googleapis.com/v2/${p.name}/participantSessions?pageSize=50`,
        accessToken
      );
      if (sessData.participantSessions && sessData.participantSessions.length > 0) {
        sessions = sessData.participantSessions.map((s) => ({
          startTime: s.startTime,
          endTime: s.endTime ?? fallbackEndTime,
        }));
      }
    } catch {
      // Fallback to earliestStartTime/latestEndTime if participantSessions call is skipped
    }

    if (sessions.length === 0) {
      sessions = [
        {
          startTime: p.earliestStartTime ?? fallbackStartTime,
          endTime: p.latestEndTime ?? fallbackEndTime,
        },
      ];
    }

    results.push({
      displayName,
      isAnonymous: Boolean(p.anonymousUser),
      isPhone: Boolean(p.phoneUser),
      sessions,
    });
  }

  return results;
}

/**
 * Fetches recent Google Calendar events with Meet links and matches them with
 * Google Meet conferenceRecords & participant attendance logs.
 */
export async function fetchGoogleMeetSessions(accessToken: string): Promise<MeetSession[]> {
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const sevenDaysAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const [calendarRes, recordsRes] = await Promise.allSettled([
    fetchJson<{ items?: CalendarEventResponse[] }>(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(
        thirtyDaysAgo
      )}&timeMax=${encodeURIComponent(
        sevenDaysAhead
      )}&singleEvents=true&orderBy=startTime&maxResults=40`,
      accessToken
    ),
    fetchJson<{ conferenceRecords?: MeetConferenceRecordResponse[] }>(
      'https://meet.googleapis.com/v2/conferenceRecords?pageSize=20',
      accessToken
    ),
  ]);

  const calendarEvents =
    calendarRes.status === 'fulfilled' ? calendarRes.value.items ?? [] : [];
  const conferenceRecords =
    recordsRes.status === 'fulfilled' ? recordsRes.value.conferenceRecords ?? [] : [];

  if (calendarRes.status === 'rejected' && recordsRes.status === 'rejected') {
    throw new Error(
      recordsRes.reason?.message ||
        calendarRes.reason?.message ||
        'Unable to reach Google Meet or Calendar APIs.'
    );
  }

  // Index Calendar events by normalized Meet code
  const calendarByCode = new Map<string, CalendarEventResponse>();
  for (const ev of calendarEvents) {
    const code = extractMeetCode(ev.hangoutLink ?? '');
    if (code) {
      calendarByCode.set(code, ev);
    }
  }

  const sessions: MeetSession[] = [];
  const matchedCodes = new Set<string>();

  // Hydrate up to 12 most recent conference records with participants
  const recentRecords = [...conferenceRecords]
    .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
    .slice(0, 12);

  for (const rec of recentRecords) {
    const code = rec.space ? await fetchSpaceCode(rec.space, accessToken) : null;
    const calEvent = code ? calendarByCode.get(code) : undefined;
    if (code) matchedCodes.add(code);

    let meetParticipants: RawMeetParticipantInput[] = [];
    try {
      meetParticipants = await fetchConferenceParticipants(
        rec.name,
        rec.startTime,
        rec.endTime ?? null,
        accessToken
      );
    } catch {
      meetParticipants = [];
    }

    const calendarAttendees: RawCalendarAttendeeInput[] = (calEvent?.attendees ?? [])
      .filter((a): a is RawCalendarAttendeeInput => Boolean(a.email))
      .map((a) => ({
        email: a.email!,
        displayName: a.displayName,
        organizer: a.organizer,
        responseStatus: a.responseStatus,
      }));

    const attendees = mergeCalendarAndConferenceRecords({
      conferenceStartTime: rec.startTime,
      conferenceEndTime: rec.endTime ?? null,
      meetParticipants,
      calendarAttendees,
    });

    sessions.push({
      id: rec.name,
      title: calEvent?.summary || `Google Meet (${code || 'Session'})`,
      meetingCode: code || 'meet-session',
      conferenceRecordName: rec.name,
      calendarEventId: calEvent?.id,
      startTime: rec.startTime,
      endTime: rec.endTime ?? null,
      isSample: false,
      organizerEmail: calEvent?.organizer?.email,
      attendees,
    });
  }

  // Also surface recent/upcoming Calendar Meet events that don't have a conferenceRecord yet
  for (const ev of calendarEvents) {
    const code = extractMeetCode(ev.hangoutLink ?? '');
    if (!code || matchedCodes.has(code)) continue;
    const startIso = ev.start?.dateTime || ev.start?.date || now.toISOString();
    const endIso = ev.end?.dateTime || ev.end?.date || null;
    const calendarAttendees = (ev.attendees ?? []).filter((a) => Boolean(a.email));

    sessions.push({
      id: `cal-${ev.id}`,
      title: ev.summary || `Scheduled Meet (${code})`,
      meetingCode: code,
      calendarEventId: ev.id,
      startTime: startIso,
      endTime: endIso,
      isSample: false,
      organizerEmail: ev.organizer?.email,
      attendees: calendarAttendees.map((a, idx) => ({
        id: `cal-att-${ev.id}-${idx}`,
        name: a.displayName || a.email!.split('@')[0],
        email: a.email!,
        role: a.organizer ? 'Host' : 'Invited',
        status: 'invited_absent',
        firstJoinedAt: null,
        lastLeftAt: null,
        durationSeconds: 0,
        sessionCount: 0,
        source: 'calendar_invite',
      })),
    });
  }

  return sessions.sort(
    (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
  );
}

/**
 * Fetches attendance for a specific Google Meet code or URL.
 */
export async function fetchSessionByMeetCode(
  input: string,
  accessToken: string
): Promise<MeetSession> {
  const code = extractMeetCode(input);
  if (!code) {
    throw new Error('Enter a valid Google Meet link or code (e.g. abc-defg-hij).');
  }

  const filter = encodeURIComponent(`space.meeting_code="${code}"`);
  const data = await fetchJson<{ conferenceRecords?: MeetConferenceRecordResponse[] }>(
    `https://meet.googleapis.com/v2/conferenceRecords?filter=${filter}&pageSize=10`,
    accessToken
  );

  const records = data.conferenceRecords ?? [];
  if (records.length === 0) {
    throw new Error(
      `No completed or active Google Meet record found for "${code}". If you are currently in this call as a participant without Workspace Meet API host logs, use the Chrome Extension or Paste & Clean tab.`
    );
  }

  const latest = [...records].sort(
    (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
  )[0];

  const meetParticipants = await fetchConferenceParticipants(
    latest.name,
    latest.startTime,
    latest.endTime ?? null,
    accessToken
  );

  const attendees = mergeCalendarAndConferenceRecords({
    conferenceStartTime: latest.startTime,
    conferenceEndTime: latest.endTime ?? null,
    meetParticipants,
  });

  return {
    id: latest.name,
    title: `Google Meet (${code})`,
    meetingCode: code,
    conferenceRecordName: latest.name,
    startTime: latest.startTime,
    endTime: latest.endTime ?? null,
    isSample: false,
    attendees,
  };
}
