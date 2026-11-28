import * as XLSX from 'xlsx';
import type { AttendeeRecord } from '../types/attendance';
import { parseRawParticipantText } from './attendanceLogic';

export interface ClassStudent {
  id: string;
  rollNo: string;
  name: string;
  email: string;
}

export interface PresentEntry {
  name: string;
  email: string;
  durationSeconds: number;
}

export type MatchConfidence = 'Exact' | 'Email' | 'Fuzzy' | 'Manual' | 'None';

export interface MatchedClassRow {
  student: ClassStudent;
  isPresent: boolean;
  matchedMeetName: string | null;
  durationSeconds: number;
  confidence: MatchConfidence;
}

export interface ClassMatchResult {
  rows: MatchedClassRow[];
  unmatchedPresent: PresentEntry[];
  stats: {
    totalStudents: number;
    presentCount: number;
    absentCount: number;
    attendanceRatePct: number;
    unmatchedCount: number;
  };
}

export type MatchedListFormat =
  | 'markdown_checklist'
  | 'present_only'
  | 'absent_only'
  | 'numbered_status';

/**
 * Normalizes a student/participant name for resilient matching across
 * "Last, First", middle initials, "(You)", "(Host)", and punctuation.
 */
export function normalizePersonName(raw: string): string {
  let s = raw
    .replace(/\(\s*(?:you|host|co-host|presentation|external)\s*\)/gi, '')
    .trim();

  // Convert "Last, First" -> "First Last"
  if (s.includes(',')) {
    const parts = s
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 2) {
      s = `${parts[1]} ${parts[0]}`;
    }
  }

  return s
    .toLowerCase()
    .replace(/^(?:prof\.|dr\.|mr\.|ms\.|mrs\.)\s+/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeName(normalized: string): string[] {
  return normalized
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= b.length; j++) {
      prev[j] = curr[j];
    }
  }
  return prev[b.length];
}

function isFuzzyNameMatch(normA: string, normB: string): boolean {
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const tokensA = tokenizeName(normA);
  const tokensB = tokenizeName(normB);

  // Same tokens in different order (e.g. "Patel Aarav" vs "Aarav Patel")
  if (tokensA.length >= 2 && tokensA.length === tokensB.length) {
    const sortedA = [...tokensA].sort().join(' ');
    const sortedB = [...tokensB].sort().join(' ');
    if (sortedA === sortedB) return true;
  }

  // First + Last match ignoring middle name/initial (e.g. "Aarav S Patel" vs "Aarav Patel")
  if (tokensA.length >= 2 && tokensB.length >= 2) {
    const firstLastA = `${tokensA[0]} ${tokensA[tokensA.length - 1]}`;
    const firstLastB = `${tokensB[0]} ${tokensB[tokensB.length - 1]}`;
    if (firstLastA === firstLastB) return true;
  }

  // Minor typo tolerance for full names >= 6 chars
  if (normA.length >= 6 && normB.length >= 6) {
    const dist = levenshtein(normA, normB);
    const maxAllowed = normA.length >= 12 ? 2 : 1;
    if (dist <= maxAllowed) return true;
  }

  return false;
}

/**
 * Parses a Master Class Roster from Markdown (checklists, bullets, tables),
 * CSV lines, or plain newline-separated student names.
 */
export function parseClassRosterText(raw: string): ClassStudent[] {
  if (!raw.trim()) return [];

  const lines = raw.split(/\r?\n/);
  const students: ClassStudent[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;

    // Skip Markdown headings & horizontal rules
    if (/^#{1,6}\s+/.test(line) || /^[-*_]{3,}$/.test(line)) continue;

    // Skip Markdown table separator rows like | --- | --- |
    if (/^\|?[\s:-]+\|[\s|:-]*$/.test(line)) continue;

    let rollNo = '';
    let name = '';
    let email = '';

    // Strip Markdown checklist & bullet/number prefixes unless it's a Markdown table row starting with "|"
    if (!line.startsWith('|')) {
      line = line
        .replace(/^[-*•]\s*\[[ xX]\]\s*/, '')
        .replace(/^(?:\d+[.)]\s+|[-*•]\s+)/, '')
        .replace(/\*\*/g, '')
        .trim();
      if (!line) continue;
    }

    // Handle pipe-delimited rows: | Roll | Name | Email | or CS01 | Name | Email
    if (line.includes('|')) {
      const cells = line
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());

      // Skip table header row
      if (
        cells.some((c) => /^(?:name|student|student name|member|roll|id)$/i.test(c))
      ) {
        continue;
      }

      for (const cell of cells) {
        if (!cell) continue;
        if (/@/.test(cell) && !email) {
          email = cell.toLowerCase();
        } else if (/^[a-z0-9-]{1,10}$/i.test(cell) && /\d/.test(cell) && !rollNo) {
          rollNo = cell;
        } else if (!name) {
          name = cell.replace(/\*\*/g, '').trim();
        }
      }
    } else {
      // Skip common CSV header lines
      if (/^(?:#|roll|id|name|student)/i.test(line) && /name|student/i.test(line)) {
        continue;
      }

      // Check "Name <email>"
      const angle = line.match(/^(.+?)\s*<([^>\s]+@[^>\s]+\.[^>\s]+)>\s*$/);
      if (angle) {
        name = angle[1].trim();
        email = angle[2].toLowerCase();
      } else if (line.includes('\t') || line.includes(',')) {
        const parts = line.split(/[,\t]/).map((p) => p.trim()).filter(Boolean);
        const isLastFirstFormat =
          !line.includes('\t') &&
          parts.length === 2 &&
          !/@/.test(line) &&
          !/\d/.test(parts[0]) &&
          !/\d/.test(parts[1]);

        if (isLastFirstFormat) {
          name = line;
        } else {
          for (const part of parts) {
            if (/@/.test(part) && !email) {
              email = part.toLowerCase();
            } else if (/^[a-z0-9-]{1,10}$/i.test(part) && /\d/.test(part) && !rollNo) {
              rollNo = part;
            } else if (!name) {
              name = part;
            }
          }
        }
      } else {
        // Optional trailing email or duration in parentheses
        const parenEmail = line.match(/^(.+?)\s*\(([^)\s]+@[^)\s]+\.[^)\s]+)\)\s*$/);
        if (parenEmail) {
          name = parenEmail[1].trim();
          email = parenEmail[2].toLowerCase();
        } else {
          name = line.replace(/\s*\(\d+\s*m(?:in)?\)\s*$/i, '').trim();
        }
      }
    }

    if (!name) continue;
    const key = email || normalizePersonName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    students.push({
      id: `cls-${students.length + 1}-${key.slice(0, 12).replace(/\s+/g, '_')}`,
      rollNo: rollNo || String(students.length + 1),
      name,
      email,
    });
  }

  return students;
}

/**
 * Parses an uploaded Excel (.xlsx / .xls) or CSV buffer into ClassStudent records.
 */
export function parseClassRosterWorkbook(buffer: ArrayBuffer): ClassStudent[] {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];

  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
  });

  if (rows.length === 0) return [];

  const sampleKeys = Object.keys(rows[0]);
  const nameKey =
    sampleKeys.find((k) =>
      /^(?:student\s*name|member\s*name|full\s*name|name|student)$/i.test(k.trim())
    ) ||
    sampleKeys.find((k) => /name|student/i.test(k)) ||
    sampleKeys.find((k) => !/^(?:#|no|roll|id|email|status|duration)$/i.test(k.trim())) ||
    sampleKeys[0];

  const rollKey = sampleKeys.find((k) =>
    /^(?:#|roll|roll\s*no|roll\s*number|student\s*id|id)$/i.test(k.trim())
  );
  const emailKey = sampleKeys.find((k) => /email|e-mail|mail/i.test(k));

  const students: ClassStudent[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rawName = String(row[nameKey] ?? '').trim();
    if (!rawName) continue;

    const email = emailKey ? String(row[emailKey] ?? '').trim().toLowerCase() : '';
    const rollNo = rollKey ? String(row[rollKey] ?? '').trim() : String(students.length + 1);
    const key = email || normalizePersonName(rawName);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    students.push({
      id: `xls-${students.length + 1}`,
      rollNo: rollNo || String(students.length + 1),
      name: rawName,
      email,
    });
  }

  return students;
}

/**
 * Parses present attendees from a pasted Markdown/text list or Meet copy.
 */
export function parsePresentText(raw: string): PresentEntry[] {
  if (!raw.trim()) return [];
  // Strip Markdown bold/checkbox syntax and trailing (Xm) durations before delegating
  const cleanedLines = raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^[-*•]\s*\[[ xX]\]\s*/, '')
        .replace(/\*\*/g, '')
        .replace(/\s*\(\d+\s*m(?:in)?\)\s*$/i, '')
        .replace(/\s+—\s+\d+h?\s*\d*m?.*$/i, '')
        .trim()
    )
    .join('\n');

  const parsed: AttendeeRecord[] = parseRawParticipantText(cleanedLines);
  return parsed.map((p) => ({
    name: p.name,
    email: p.email,
    durationSeconds: p.durationSeconds,
  }));
}

/**
 * Matches a Master Class List against Present Meet Participants.
 */
export function matchClassWithPresent(
  classList: ClassStudent[],
  presentList: PresentEntry[]
): ClassMatchResult {
  const usedPresentIndices = new Set<number>();

  const rows: MatchedClassRow[] = classList.map((student) => {
    const normStudent = normalizePersonName(student.name);
    const studentEmail = student.email.trim().toLowerCase();

    // 1. Email match
    if (studentEmail) {
      const idx = presentList.findIndex(
        (p, i) =>
          !usedPresentIndices.has(i) &&
          p.email &&
          p.email.trim().toLowerCase() === studentEmail
      );
      if (idx !== -1) {
        usedPresentIndices.add(idx);
        return {
          student,
          isPresent: true,
          matchedMeetName: presentList[idx].name,
          durationSeconds: presentList[idx].durationSeconds,
          confidence: 'Email',
        };
      }
    }

    // 2. Exact normalized name match
    const exactIdx = presentList.findIndex(
      (p, i) =>
        !usedPresentIndices.has(i) &&
        normalizePersonName(p.name) === normStudent
    );
    if (exactIdx !== -1) {
      usedPresentIndices.add(exactIdx);
      return {
        student,
        isPresent: true,
        matchedMeetName: presentList[exactIdx].name,
        durationSeconds: presentList[exactIdx].durationSeconds,
        confidence: 'Exact',
      };
    }

    // 3. Fuzzy / reordered / middle-initial / 1-typo match
    const fuzzyIdx = presentList.findIndex(
      (p, i) =>
        !usedPresentIndices.has(i) &&
        isFuzzyNameMatch(normStudent, normalizePersonName(p.name))
    );
    if (fuzzyIdx !== -1) {
      usedPresentIndices.add(fuzzyIdx);
      return {
        student,
        isPresent: true,
        matchedMeetName: presentList[fuzzyIdx].name,
        durationSeconds: presentList[fuzzyIdx].durationSeconds,
        confidence: 'Fuzzy',
      };
    }

    return {
      student,
      isPresent: false,
      matchedMeetName: null,
      durationSeconds: 0,
      confidence: 'None',
    };
  });

  const unmatchedPresent = presentList.filter((_, i) => !usedPresentIndices.has(i));
  const presentCount = rows.filter((r) => r.isPresent).length;
  const totalStudents = rows.length;
  const absentCount = totalStudents - presentCount;
  const attendanceRatePct =
    totalStudents > 0 ? Math.round((presentCount / totalStudents) * 100) : 0;

  return {
    rows,
    unmatchedPresent,
    stats: {
      totalStudents,
      presentCount,
      absentCount,
      attendanceRatePct,
      unmatchedCount: unmatchedPresent.length,
    },
  };
}

export function formatMatchedOutputList(
  rows: MatchedClassRow[],
  mode: MatchedListFormat
): string {
  if (rows.length === 0) return '';

  if (mode === 'present_only') {
    return rows
      .filter((r) => r.isPresent)
      .map((r, i) => `${i + 1}. ${r.student.name}`)
      .join('\n');
  }

  if (mode === 'absent_only') {
    return rows
      .filter((r) => !r.isPresent)
      .map((r, i) => `${i + 1}. ${r.student.name}`)
      .join('\n');
  }

  if (mode === 'markdown_checklist') {
    return rows
      .map(
        (r) =>
          `- [${r.isPresent ? 'x' : ' '}] ${r.student.name}${
            r.student.rollNo ? ` (${r.student.rollNo})` : ''
          }`
      )
      .join('\n');
  }

  return rows
    .map(
      (r, i) =>
        `${i + 1}. ${r.student.name} — ${r.isPresent ? 'Present' : 'Absent'}`
    )
    .join('\n');
}

export function exportMatchedClassToExcel(
  className: string,
  result: ClassMatchResult
): void {
  const wb = XLSX.utils.book_new();

  const sheetRows = result.rows.map((r) => ({
    'Roll / ID': r.student.rollNo,
    'Student Name': r.student.name,
    'Email': r.student.email || '—',
    'Status': r.isPresent ? 'Present' : 'Absent',
    'Meet Display Name': r.matchedMeetName || '—',
    'Match Type': r.confidence,
    'Duration (min)':
      r.durationSeconds > 0 ? Math.max(1, Math.round(r.durationSeconds / 60)) : 0,
  }));

  const mainSheet = XLSX.utils.json_to_sheet(sheetRows);
  mainSheet['!cols'] = [
    { wch: 12 },
    { wch: 26 },
    { wch: 28 },
    { wch: 12 },
    { wch: 24 },
    { wch: 12 },
    { wch: 15 },
  ];
  XLSX.utils.book_append_sheet(wb, mainSheet, 'Class Attendance');

  const summarySheet = XLSX.utils.json_to_sheet([
    { Metric: 'Class / Section', Value: className || 'Class Roster' },
    { Metric: 'Total Class Students', Value: result.stats.totalStudents },
    { Metric: 'Present', Value: result.stats.presentCount },
    { Metric: 'Absent', Value: result.stats.absentCount },
    { Metric: 'Attendance Rate', Value: `${result.stats.attendanceRatePct}%` },
    { Metric: 'Unmatched Meet Guests', Value: result.stats.unmatchedCount },
  ]);
  summarySheet['!cols'] = [{ wch: 24 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

  if (result.unmatchedPresent.length > 0) {
    const guestSheet = XLSX.utils.json_to_sheet(
      result.unmatchedPresent.map((g, i) => ({
        '#': i + 1,
        'Meet Display Name': g.name,
        'Email': g.email || '—',
      }))
    );
    guestSheet['!cols'] = [{ wch: 6 }, { wch: 28 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(wb, guestSheet, 'Unmatched Guests');
  }

  const slug =
    (className || 'class_attendance')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'class_attendance';
  const datePart = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${slug}_matched_${datePart}.xlsx`);
}
