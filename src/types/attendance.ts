export type AttendanceStatus = 'present' | 'late' | 'left_early' | 'invited_absent';

export type ParticipantSource = 'google_meet_api' | 'calendar_invite' | 'pasted_list' | 'manual' | 'extension_sample';

export interface AttendeeRecord {
  id: string;
  name: string;
  email: string;
  role: 'Host' | 'Co-Host' | 'Participant' | 'External Guest' | 'Invited';
  status: AttendanceStatus;
  firstJoinedAt: string | null; // ISO timestamp
  lastLeftAt: string | null;    // ISO timestamp
  durationSeconds: number;
  sessionCount: number;
  source: ParticipantSource;
  notes?: string;
}

export interface MeetSession {
  id: string;
  title: string;
  meetingCode: string;
  conferenceRecordName?: string;
  calendarEventId?: string;
  startTime: string; // ISO timestamp
  endTime: string | null; // ISO timestamp
  isSample: boolean;
  organizerEmail?: string;
  attendees: AttendeeRecord[];
}

export type ListFormatMode = 'numbered' | 'names_only' | 'name_email' | 'markdown';

export type ActiveTab = 'extension' | 'matcher' | 'attendance' | 'paste';

export interface AttendanceStats {
  totalCaptured: number;
  presentCount: number;
  lateOrEarlyCount: number;
  absentCount: number;
  avgDurationSeconds: number;
}
