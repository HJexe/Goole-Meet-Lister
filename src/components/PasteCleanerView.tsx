import { useState } from 'react';
import { ArrowRight, Check, Copy, FileSpreadsheet, Sparkles } from 'lucide-react';
import type { MeetSession } from '../types/attendance';
import {
  extractMeetCode,
  formatParticipantListText,
  parseRawParticipantText,
} from '../utils/attendanceLogic';
import { exportSessionToExcel } from '../utils/excelExport';

interface PasteCleanerViewProps {
  onCreateSession: (session: MeetSession) => void;
}

const DEMO_RAW_PASTE = `In the meeting (7)
Prof. Ananya Kulkarni (You)
Meeting host
Prof. Ananya Kulkarni
Mic off
More options
Aarav Patel <aarav.patel@university.edu>
Maya Lin
maya.lin@university.edu
Presentation
1. Liam O'Connor
2. Sneha Deshmukh
Daniel Kim (Presentation)
More options
Sofia Morales`;

export function PasteCleanerView({ onCreateSession }: PasteCleanerViewProps) {
  const [title, setTitle] = useState('Captured Meet Attendance');
  const [meetCodeInput, setMeetCodeInput] = useState('');
  const [rawText, setRawText] = useState('');
  const [copied, setCopied] = useState(false);

  const parsedMembers = parseRawParticipantText(rawText);
  const normalizedCode = extractMeetCode(meetCodeInput) || 'manual-capture';
  const cleanTextList = formatParticipantListText(parsedMembers, 'numbered');

  const buildTempSession = (): MeetSession => ({
    id: `captured-${Date.now()}`,
    title: title.trim() || 'Captured Meet Attendance',
    meetingCode: normalizedCode,
    startTime: new Date().toISOString(),
    endTime: null,
    isSample: true,
    attendees: parsedMembers,
  });

  const handleCopyClean = async () => {
    if (!cleanTextList) return;
    await navigator.clipboard.writeText(cleanTextList);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExportExcel = () => {
    if (parsedMembers.length === 0) return;
    exportSessionToExcel(buildTempSession());
  };

  const handleSaveToWorkspace = () => {
    if (parsedMembers.length === 0) return;
    onCreateSession(buildTempSession());
  };

  return (
    <div className="max-w-[1280px] mx-auto p-4 sm:p-6 space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs">
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
          Paste &amp; Clean Meet Roster
        </h1>
        <p className="mt-1 text-sm text-slate-600 max-w-2xl">
          Copy the participant list directly from any Google Meet &ldquo;People&rdquo; panel or chat roster and paste it below. MeetList automatically strips UI clutter, removes duplicates, and formats a clean Excel workbook and text list.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Left: Input Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="paste-title" className="block text-xs font-semibold text-slate-700 mb-1">
                Meeting title
              </label>
              <input
                id="paste-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Friday Design Review"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-700 focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="paste-code" className="block text-xs font-semibold text-slate-700 mb-1">
                Meet code or link (optional)
              </label>
              <input
                id="paste-code"
                type="text"
                value={meetCodeInput}
                onChange={(e) => setMeetCodeInput(e.target.value)}
                placeholder="abc-defg-hij"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-700 focus:bg-white"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="raw-meet-paste" className="text-xs font-semibold text-slate-700">
                Raw participant text
              </label>
              <button
                type="button"
                onClick={() => setRawText(DEMO_RAW_PASTE)}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                Load sample copy
              </button>
            </div>
            <textarea
              id="raw-meet-paste"
              rows={13}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Paste anything copied from Google Meet here, e.g.:\n\nIn the meeting (12)\nAlex Rivera (You)\nMeeting host\nSamira Khan <samira@company.com>\nMore options`}
              className="w-full p-3 text-xs font-mono leading-relaxed bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700 focus:bg-white"
            />
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Removes UI labels like &ldquo;(You)&rdquo;, &ldquo;Mic off&rdquo;, and duplicate names automatically.</span>
            {rawText && (
              <button
                type="button"
                onClick={() => setRawText('')}
                className="text-slate-600 hover:text-slate-900 font-medium"
              >
                Clear
              </button>
            )}
          </div>
        </section>

        {/* Right: Live Cleaned Output */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Cleaned Member Roster
              </h2>
              <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                {parsedMembers.length} unique member{parsedMembers.length === 1 ? '' : 's'} detected
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyClean}
                disabled={parsedMembers.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Copy List
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={parsedMembers.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-xl hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                Export Excel (.xlsx)
              </button>
            </div>
          </div>

          {parsedMembers.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-sm font-medium text-slate-800">
                Waiting for participant text
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Paste names on the left or click &ldquo;Load sample copy&rdquo; to preview instant deduplication.
              </p>
            </div>
          ) : (
            <>
              <div className="max-h-[300px] overflow-y-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                      <th className="py-2 pl-3 pr-2 w-10 tabular-nums">#</th>
                      <th className="py-2 px-3">Name</th>
                      <th className="py-2 px-3">Email</th>
                      <th className="py-2 px-3">Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {parsedMembers.map((member, idx) => (
                      <tr key={member.id}>
                        <td className="py-2 pl-3 pr-2 font-mono text-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-900">
                          {member.name}
                        </td>
                        <td className="py-2 px-3 text-slate-500">
                          {member.email || '—'}
                        </td>
                        <td className="py-2 px-3 text-slate-600">{member.role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveToWorkspace}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors"
                >
                  Open in Attendance Workspace
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
