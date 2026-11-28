import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAttendanceStats,
  extractMeetCode,
  filterAttendees,
  formatDuration,
  formatParticipantListText,
  mergeCalendarAndConferenceRecords,
  parseRawParticipantText,
} from './attendanceLogic';

test('extractMeetCode normalizes URLs, bare codes, and compact 10-letter codes', () => {
  assert.equal(extractMeetCode('https://meet.google.com/abc-defg-hij'), 'abc-defg-hij');
  assert.equal(extractMeetCode('https://meet.google.com/XYZ-ABCD-EFG?authuser=1'), 'xyz-abcd-efg');
  assert.equal(extractMeetCode('abc-defg-hij'), 'abc-defg-hij');
  assert.equal(extractMeetCode('abcdefghij'), 'abc-defg-hij');
  assert.equal(extractMeetCode('not a meeting link'), null);
});

test('parseRawParticipantText strips Google Meet UI noise and deduplicates members', () => {
  const raw = `
    In the meeting (4)
    Aarav Patel (You)
    Meeting host
    Aarav Patel
    Mic off
    More options
    Priya Sharma <priya.sharma@acme.edu>
    1. Rohan Verma
    rohan.verma@acme.edu
    Reframe
    Visitor badge
    Presentation
    Elena Rostova
  `;

  const parsed = parseRawParticipantText(raw, '2026-11-27T10:00:00.000Z');
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].name, 'Aarav Patel');
  assert.equal(parsed[0].role, 'Host');
  assert.equal(parsed[1].name, 'Priya Sharma');
  assert.equal(parsed[1].email, 'priya.sharma@acme.edu');
  assert.equal(parsed[2].name, 'Rohan Verma');
  assert.equal(parsed[2].email, 'rohan.verma@acme.edu');
  assert.equal(parsed[3].name, 'Elena Rostova');
});

test('formatDuration formats seconds into concise human strings', () => {
  assert.equal(formatDuration(0), '0m');
  assert.equal(formatDuration(45), '45s');
  assert.equal(formatDuration(312), '5m 12s');
  assert.equal(formatDuration(2700), '45m');
  assert.equal(formatDuration(4500), '1h 15m');
});

test('mergeCalendarAndConferenceRecords computes durations, late/early status, and absent invitees', () => {
  const merged = mergeCalendarAndConferenceRecords({
    conferenceStartTime: '2026-11-27T10:00:00.000Z',
    conferenceEndTime: '2026-11-27T11:00:00.000Z',
    meetParticipants: [
      {
        displayName: 'Host User',
        email: 'host@company.com',
        sessions: [
          { startTime: '2026-11-27T10:00:00.000Z', endTime: '2026-11-27T11:00:00.000Z' },
        ],
      },
      {
        displayName: 'Late Joiner',
        email: 'late@company.com',
        sessions: [
          { startTime: '2026-11-27T10:25:00.000Z', endTime: '2026-11-27T11:00:00.000Z' },
        ],
      },
    ],
    calendarAttendees: [
      { displayName: 'Host User', email: 'host@company.com', organizer: true },
      { displayName: 'Late Joiner', email: 'late@company.com' },
      { displayName: 'Absent Invite', email: 'absent@company.com' },
    ],
  });

  assert.equal(merged.length, 3);
  assert.equal(merged[0].role, 'Host');
  assert.equal(merged[0].status, 'present');
  assert.equal(merged[0].durationSeconds, 3600);

  assert.equal(merged[1].status, 'late');
  assert.equal(merged[1].durationSeconds, 2100);

  assert.equal(merged[2].name, 'Absent Invite');
  assert.equal(merged[2].status, 'invited_absent');
});

test('formatParticipantListText, filterAttendees, and computeAttendanceStats work consistently', () => {
  const records = parseRawParticipantText('Alice\nBob <bob@test.com>', '2026-11-27T10:00:00.000Z');
  records[0].durationSeconds = 1800;
  records[1].durationSeconds = 1200;

  const numbered = formatParticipantListText(records, 'numbered');
  assert.equal(numbered, '1. Alice — 30m\n2. Bob (bob@test.com) — 20m');

  const namesOnly = formatParticipantListText(records, 'names_only');
  assert.equal(namesOnly, 'Alice\nBob');

  const filtered = filterAttendees(records, 'bob@test.com', 'all');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, 'Bob');

  const stats = computeAttendanceStats(records);
  assert.equal(stats.totalCaptured, 2);
  assert.equal(stats.presentCount, 2);
  assert.equal(stats.avgDurationSeconds, 1500);
});
