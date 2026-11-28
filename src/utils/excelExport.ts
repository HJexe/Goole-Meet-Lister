import * as XLSX from 'xlsx';
import type { MeetSession } from '../types/attendance';
import {
  computeAttendanceStats,
  formatDuration,
  formatShortTime,
  getStatusLabel,
} from './attendanceLogic';

function sanitizeFilename(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'google_meet_attendance';
}

export function exportSessionToExcel(session: MeetSession): void {
  const stats = computeAttendanceStats(session.attendees);
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Participant Roster
  const rows = session.attendees.map((member, index) => ({
    '#': index + 1,
    'Member Name': member.name,
    'Email Address': member.email || '—',
    'Role': member.role,
    'Attendance Status': getStatusLabel(member.status),
    'First Joined': formatShortTime(member.firstJoinedAt),
    'Last Left': formatShortTime(member.lastLeftAt),
    'Duration': formatDuration(member.durationSeconds),
    'Duration (Minutes)': Math.round((member.durationSeconds / 60) * 10) / 10,
    'Sessions': member.sessionCount,
  }));

  const rosterSheet = XLSX.utils.json_to_sheet(rows);
  rosterSheet['!cols'] = [
    { wch: 5 },
    { wch: 26 },
    { wch: 30 },
    { wch: 15 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 18 },
    { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(workbook, rosterSheet, 'Attendance List');

  // Sheet 2: Meeting Summary
  const summaryRows = [
    { Field: 'Meeting Title', Value: session.title },
    { Field: 'Google Meet Code', Value: session.meetingCode },
    { Field: 'Date', Value: new Date(session.startTime).toLocaleDateString() },
    { Field: 'Start Time', Value: formatShortTime(session.startTime) },
    { Field: 'End Time', Value: formatShortTime(session.endTime) },
    { Field: 'Total Members Joined', Value: stats.totalCaptured },
    { Field: 'Present (Full/Nominal)', Value: stats.presentCount },
    { Field: 'Late or Left Early', Value: stats.lateOrEarlyCount },
    { Field: 'Invited (Absent)', Value: stats.absentCount },
    { Field: 'Average Duration', Value: formatDuration(stats.avgDurationSeconds) },
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 24 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Meeting Summary');

  const datePart = new Date(session.startTime).toISOString().slice(0, 10);
  const filename = `${sanitizeFilename(session.title)}_${datePart}.xlsx`;
  XLSX.writeFile(workbook, filename);
}

export function exportSessionToCsv(session: MeetSession): void {
  const headers = [
    '#',
    'Member Name',
    'Email Address',
    'Role',
    'Attendance Status',
    'First Joined',
    'Last Left',
    'Duration',
    'Sessions',
  ];

  const escapeCsv = (val: string | number): string => {
    const str = String(val);
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.join(','),
    ...session.attendees.map((m, idx) =>
      [
        idx + 1,
        m.name,
        m.email || '',
        m.role,
        getStatusLabel(m.status),
        formatShortTime(m.firstJoinedAt),
        formatShortTime(m.lastLeftAt),
        formatDuration(m.durationSeconds),
        m.sessionCount,
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ];

  const blob = new Blob(['\ufeff' + lines.join('\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  triggerBlobDownload(blob, `${sanitizeFilename(session.title)}_attendance.csv`);
}

export function exportTextListFile(content: string, title: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
  triggerBlobDownload(blob, `${sanitizeFilename(title)}_list.txt`);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
