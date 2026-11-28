import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  Copy,
  FileSpreadsheet,
  FileText,
  Search,
  Sparkles,
  Upload,
  UserCheck,
  UserX,
} from 'lucide-react';
import type { MeetSession } from '../types/attendance';
import {
  exportMatchedClassToExcel,
  formatMatchedOutputList,
  matchClassWithPresent,
  parseClassRosterText,
  parseClassRosterWorkbook,
  parsePresentText,
  type ClassStudent,
  type MatchedListFormat,
  type PresentEntry,
} from '../utils/classMatcher';
import { exportTextListFile } from '../utils/excelExport';

interface ClassMatcherViewProps {
  sessions: MeetSession[];
}

type MatchFilter = 'all' | 'present' | 'absent' | 'guests';

const SAMPLE_CLASS_MARKDOWN = `# CS-304 Algorithms — Student Roster
- [ ] CS01 | Prof. Ananya Kulkarni | prof.kulkarni@university.edu
- [ ] CS02 | Aarav Patel | aarav.patel@university.edu
- [ ] CS03 | Maya Lin | maya.lin@university.edu
- [ ] CS04 | Liam O'Connor | liam.oconnor@university.edu
- [ ] CS05 | Sneha Deshmukh | sneha.d@university.edu
- [ ] CS06 | Daniel Kim | daniel.kim@university.edu
- [ ] CS07 | Sofia Morales | sofia.morales@university.edu
- [ ] CS08 | Rohan Verma | rohan.verma@university.edu
- [ ] CS09 | Kavya Nair | kavya.nair@university.edu`;

const SAMPLE_PRESENT_TEXT = `1. Prof. Ananya Kulkarni
2. Aarav Patel
3. Maya Lin
4. Liam O'Connor
5. Sneha Deshmukh
6. Daniel Kim
7. Sofia Morales
8. Guest TA (External)`;

const OUTPUT_FORMATS: Array<{ id: MatchedListFormat; label: string }> = [
  { id: 'markdown_checklist', label: 'Checklist (.md)' },
  { id: 'present_only', label: 'Present Only' },
  { id: 'absent_only', label: 'Absent Only' },
  { id: 'numbered_status', label: 'Full Status' },
];

export function ClassMatcherView({ sessions }: ClassMatcherViewProps) {
  const [className, setClassName] = useState('CS-304 Algorithms');
  const [rawClassText, setRawClassText] = useState('');
  const [uploadedWorkbookStudents, setUploadedWorkbookStudents] = useState<ClassStudent[] | null>(
    null
  );
  const [classSourceLabel, setClassSourceLabel] = useState<string | null>(null);

  const [rawPresentText, setRawPresentText] = useState('');
  const [presentSourceLabel, setPresentSourceLabel] = useState<string | null>(null);

  // Manual status overrides keyed by student.id and guest assignments (studentId -> guestName)
  const [manualOverrides, setManualOverrides] = useState<Record<string, boolean>>({});
  const [guestAssignments, setGuestAssignments] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<MatchFilter>('all');
  const [outputFormat, setOutputFormat] = useState<MatchedListFormat>('markdown_checklist');
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const classFileInputRef = useRef<HTMLInputElement>(null);
  const presentFileInputRef = useRef<HTMLInputElement>(null);

  const classList: ClassStudent[] = useMemo(() => {
    if (uploadedWorkbookStudents) return uploadedWorkbookStudents;
    return parseClassRosterText(rawClassText);
  }, [uploadedWorkbookStudents, rawClassText]);

  const presentList: PresentEntry[] = useMemo(() => {
    return parsePresentText(rawPresentText);
  }, [rawPresentText]);

  const baseMatchResult = useMemo(
    () => matchClassWithPresent(classList, presentList),
    [classList, presentList]
  );

  // Apply manual overrides & guest assignments cleanly on top of automatic match
  const finalResult = useMemo(() => {
    const assignedGuestNames = new Set(Object.values(guestAssignments));
    const rows = baseMatchResult.rows.map((row) => {
      if (row.student.id in guestAssignments) {
        return {
          ...row,
          isPresent: true,
          confidence: 'Manual' as const,
          matchedMeetName: guestAssignments[row.student.id],
        };
      }
      if (row.student.id in manualOverrides) {
        const overriddenPresent = manualOverrides[row.student.id];
        return {
          ...row,
          isPresent: overriddenPresent,
          confidence: 'Manual' as const,
          matchedMeetName: overriddenPresent
            ? row.matchedMeetName || 'Marked manually'
            : null,
        };
      }
      return row;
    });

    const unmatchedPresent = baseMatchResult.unmatchedPresent.filter(
      (g) => !assignedGuestNames.has(g.name)
    );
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
  }, [baseMatchResult, manualOverrides, guestAssignments]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return finalResult.rows.filter((row) => {
      if (filterMode === 'present' && !row.isPresent) return false;
      if (filterMode === 'absent' && row.isPresent) return false;
      if (filterMode === 'guests') return false;
      if (!q) return true;
      return (
        row.student.name.toLowerCase().includes(q) ||
        row.student.rollNo.toLowerCase().includes(q) ||
        row.student.email.toLowerCase().includes(q) ||
        (row.matchedMeetName ?? '').toLowerCase().includes(q)
      );
    });
  }, [finalResult.rows, filterMode, searchQuery]);

  const outputText = useMemo(
    () => formatMatchedOutputList(finalResult.rows, outputFormat),
    [finalResult.rows, outputFormat]
  );

  const handleUploadClassFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);
    setManualOverrides({});
    setGuestAssignments({});

    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
        const buf = await file.arrayBuffer();
        const students = parseClassRosterWorkbook(buf);
        if (students.length === 0) {
          setFileError(`No student rows found in "${file.name}". Ensure a Name column exists.`);
          return;
        }
        setUploadedWorkbookStudents(students);
        setRawClassText(
          students.map((s) => `${s.rollNo} | ${s.name}${s.email ? ` | ${s.email}` : ''}`).join('\n')
        );
        setClassSourceLabel(file.name);
      } else {
        const text = await file.text();
        setUploadedWorkbookStudents(null);
        setRawClassText(text);
        setClassSourceLabel(file.name);
      }
    } catch {
      setFileError(`Could not read "${file.name}". Please upload a valid .xlsx, .xls, .csv, or .md file.`);
    } finally {
      e.target.value = '';
    }
  };

  const handleUploadPresentFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);
    setManualOverrides({});
    setGuestAssignments({});

    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
        const buf = await file.arrayBuffer();
        const entries = parseClassRosterWorkbook(buf);
        setRawPresentText(
          entries.map((p, idx) => `${idx + 1}. ${p.name}${p.email ? ` <${p.email}>` : ''}`).join('\n')
        );
        setPresentSourceLabel(file.name);
      } else {
        const text = await file.text();
        setRawPresentText(text);
        setPresentSourceLabel(file.name);
      }
    } catch {
      setFileError(`Could not read "${file.name}".`);
    } finally {
      e.target.value = '';
    }
  };

  const handleLoadFromMeetSession = (sessionId: string) => {
    const found = sessions.find((s) => s.id === sessionId);
    if (!found) return;
    const joined = found.attendees.filter((a) => a.status !== 'invited_absent');
    setRawPresentText(
      joined
        .map((a, idx) => `${idx + 1}. ${a.name}${a.email ? ` <${a.email}>` : ''}`)
        .join('\n')
    );
    setPresentSourceLabel(`Session: ${found.title}`);
    setManualOverrides({});
    setGuestAssignments({});
  };

  const handleCopyOutput = async () => {
    if (!outputText) return;
    await navigator.clipboard.writeText(outputText);
    setCopiedOutput(true);
    setTimeout(() => setCopiedOutput(false), 1800);
  };

  const toggleStudentStatus = (studentId: string, currentlyPresent: boolean) => {
    setManualOverrides((prev) => ({
      ...prev,
      [studentId]: !currentlyPresent,
    }));
    if (currentlyPresent) {
      setGuestAssignments((prev) => {
        if (!(studentId in prev)) return prev;
        const next = { ...prev };
        delete next[studentId];
        return next;
      });
    }
  };

  const handleAssignGuestToStudent = (guestName: string, studentId: string) => {
    if (!studentId) return;
    setGuestAssignments((prev) => ({
      ...prev,
      [studentId]: guestName,
    }));
  };

  return (
    <div className="max-w-[1280px] mx-auto p-4 sm:p-6 space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            Class Roster Matcher
          </h1>
          <p className="text-sm text-slate-600">
            Import your existing class list (Markdown, <span className="font-mono text-xs text-slate-800">.xlsx</span>, <span className="font-mono text-xs text-slate-800">.xls</span>, or <span className="font-mono text-xs text-slate-800">.csv</span>) and automatically mark students Present or Absent against your Google Meet attendance list.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <input
            type="text"
            aria-label="Class or section name"
            value={className}
            onChange={(e) => setClassName(e.target.value)}
            placeholder="Class name"
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl text-slate-900 w-44 focus:outline-none focus:border-emerald-700 focus:bg-white"
          />
          <button
            type="button"
            onClick={() => exportTextListFile(outputText, `${className}_matched.md`)}
            disabled={finalResult.rows.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            Export .txt / .md
          </button>
          <button
            type="button"
            onClick={() => exportMatchedClassToExcel(className, finalResult)}
            disabled={finalResult.rows.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-xl hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            Export Matched Excel (.xlsx)
          </button>
        </div>
      </div>

      {fileError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs text-red-800 flex items-center justify-between gap-4"
        >
          <span>{fileError}</span>
          <button
            type="button"
            onClick={() => setFileError(null)}
            className="font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 2-Column Input Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Card 1: Master Class List */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                1. Master Class List
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {classList.length} student{classList.length === 1 ? '' : 's'} loaded
                {classSourceLabel ? ` · ${classSourceLabel}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setUploadedWorkbookStudents(null);
                  setRawClassText(SAMPLE_CLASS_MARKDOWN);
                  setClassSourceLabel('Sample Markdown roster');
                  setManualOverrides({});
                  setGuestAssignments({});
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                Load sample
              </button>
              <button
                type="button"
                onClick={() => classFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Upload .xlsx / .md
              </button>
              <input
                ref={classFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.md,.txt"
                onChange={handleUploadClassFile}
                className="hidden"
                aria-label="Upload class roster file"
              />
            </div>
          </div>

          <textarea
            aria-label="Master class student list"
            rows={8}
            value={rawClassText}
            onChange={(e) => {
              setUploadedWorkbookStudents(null);
              setClassSourceLabel(null);
              setRawClassText(e.target.value);
              setManualOverrides({});
            }}
            placeholder={`Paste Markdown checklist, table, or names—or upload an Excel (.xlsx / .xls) file:\n\n- [ ] CS01 | Aarav Patel\n- [ ] CS02 | Maya Lin\n- [ ] CS03 | Rohan Verma`}
            className="w-full flex-1 p-3 text-xs font-mono leading-relaxed bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700 focus:bg-white"
          />
        </section>

        {/* Card 2: Present Students from Google Meet */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                2. Present Meet Students
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {presentList.length} attendee{presentList.length === 1 ? '' : 's'} detected
                {presentSourceLabel ? ` · ${presentSourceLabel}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Import from existing Meet session"
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) handleLoadFromMeetSession(e.target.value);
                }}
                className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-emerald-700 max-w-[160px]"
              >
                <option value="" disabled>
                  From Meet session…
                </option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setRawPresentText(SAMPLE_PRESENT_TEXT);
                  setPresentSourceLabel('Sample Meet capture');
                  setManualOverrides({});
                  setGuestAssignments({});
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                Load sample
              </button>
              <button
                type="button"
                onClick={() => presentFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Upload Meet .xlsx
              </button>
              <input
                ref={presentFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.md,.txt"
                onChange={handleUploadPresentFile}
                className="hidden"
                aria-label="Upload Meet attendance file"
              />
            </div>
          </div>

          <textarea
            aria-label="Present Google Meet students list"
            rows={8}
            value={rawPresentText}
            onChange={(e) => {
              setPresentSourceLabel(null);
              setRawPresentText(e.target.value);
              setManualOverrides({});
            }}
            placeholder={`Paste the member list copied from the MeetList Chrome Extension, or upload its .xlsx export:\n\n1. Aarav Patel\n2. Maya Lin`}
            className="w-full flex-1 p-3 text-xs font-mono leading-relaxed bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700 focus:bg-white"
          />
        </section>
      </div>

      {/* Results Strip & Table */}
      {classList.length > 0 && (
        <>
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-xs font-medium text-slate-500">Class Size</div>
              <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                {finalResult.stats.totalStudents}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-slate-500">Present</div>
              <div className="mt-1 font-display text-2xl font-bold text-emerald-700 tabular-nums">
                {finalResult.stats.presentCount}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-slate-500">Absent</div>
              <div className="mt-1 font-display text-2xl font-bold text-red-600 tabular-nums">
                {finalResult.stats.absentCount}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-slate-500">Attendance Rate</div>
              <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                {finalResult.stats.attendanceRatePct}%
              </div>
            </div>
            <div className="p-4 col-span-2 sm:col-span-1">
              <div className="text-xs font-medium text-slate-500">Unmatched Guests</div>
              <div className="mt-1 font-display text-2xl font-bold text-amber-700 tabular-nums">
                {finalResult.stats.unmatchedCount}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_350px] gap-5 items-start">
            {/* Left: Matched Class Roster Table */}
            <section
              aria-label="Matched class attendance table"
              className="min-w-0 bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden"
            >
              <div className="p-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-xs">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter students…"
                    aria-label="Filter matched students"
                    className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700 focus:bg-white"
                  />
                </div>

                <div
                  role="group"
                  aria-label="Filter matched results"
                  className="flex flex-wrap items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg"
                >
                  {(
                    [
                      { id: 'all', label: `All (${finalResult.stats.totalStudents})` },
                      { id: 'present', label: `Present (${finalResult.stats.presentCount})` },
                      { id: 'absent', label: `Absent (${finalResult.stats.absentCount})` },
                      { id: 'guests', label: `Guests (${finalResult.stats.unmatchedCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilterMode(f.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        filterMode === f.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filterMode === 'guests' ? (
                <div className="p-4">
                  {finalResult.unmatchedPresent.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      Every Meet participant matched a student in your class list.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {finalResult.unmatchedPresent.map((guest) => {
                        const absentStudents = finalResult.rows.filter((r) => !r.isPresent);
                        return (
                          <li
                            key={guest.name}
                            className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
                          >
                            <div>
                              <div className="font-medium text-slate-900">{guest.name}</div>
                              {guest.email && (
                                <div className="text-xs text-slate-500">{guest.email}</div>
                              )}
                            </div>
                            {absentStudents.length > 0 && (
                              <select
                                aria-label={`Assign ${guest.name} to an absent student`}
                                defaultValue=""
                                onChange={(e) =>
                                  handleAssignGuestToStudent(guest.name, e.target.value)
                                }
                                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-emerald-700"
                              >
                                <option value="" disabled>
                                  Match to absent student…
                                </option>
                                {absentStudents.map((r) => (
                                  <option key={r.student.id} value={r.student.id}>
                                    {r.student.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : filteredRows.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  No students match the current filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                        <th className="py-2.5 pl-4 pr-2 w-16 font-mono">Roll</th>
                        <th className="py-2.5 px-3">Student</th>
                        <th className="py-2.5 px-3 hidden sm:table-cell">Meet Match</th>
                        <th className="py-2.5 px-3 hidden md:table-cell">Type</th>
                        <th className="py-2.5 pl-3 pr-4 text-right">Status (Click to toggle)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredRows.map((row) => (
                        <tr
                          key={row.student.id}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-2.5 pl-4 pr-2 text-xs font-mono text-slate-500 tabular-nums">
                            {row.student.rollNo}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900">
                              {row.student.name}
                            </div>
                            {row.student.email && (
                              <div className="text-xs text-slate-500 truncate max-w-[220px]">
                                {row.student.email}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600 hidden sm:table-cell">
                            {row.matchedMeetName || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-500 hidden md:table-cell">
                            {row.confidence === 'None' ? '—' : row.confidence}
                          </td>
                          <td className="py-2.5 pl-3 pr-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                toggleStudentStatus(row.student.id, row.isPresent)
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                                row.isPresent
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                  : 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
                              }`}
                            >
                              {row.isPresent ? (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                  Present
                                </>
                              ) : (
                                <>
                                  <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                                  Absent
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Right: Copyable Matched Output List */}
            <section
              aria-label="Matched output list"
              className="min-w-0 bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Marked Attendance List
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {finalResult.stats.presentCount}/{finalResult.stats.totalStudents} present
                </span>
              </div>

              <div
                role="group"
                aria-label="Matched list output format"
                className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
              >
                {OUTPUT_FORMATS.map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setOutputFormat(fmt.id)}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      outputFormat === fmt.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>

              <textarea
                readOnly
                aria-label="Formatted matched class list"
                value={outputText}
                rows={13}
                className="w-full p-3 text-xs font-mono leading-relaxed bg-slate-50 border border-slate-200 rounded-xl text-slate-800 resize-y focus:outline-none focus:border-emerald-700"
              />

              <button
                type="button"
                onClick={handleCopyOutput}
                disabled={!outputText}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 disabled:opacity-50 transition-colors"
              >
                {copiedOutput ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Copied Marked List
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy Marked List
                  </>
                )}
              </button>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
