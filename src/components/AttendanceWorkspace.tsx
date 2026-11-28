import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Clock,
  UserX,
} from 'lucide-react';
import type {
  AttendanceStatus,
  AttendeeRecord,
  ListFormatMode,
  MeetSession,
} from '../types/attendance';
import {
  computeAttendanceStats,
  filterAttendees,
  formatDuration,
  formatParticipantListText,
  formatShortTime,
  getStatusLabel,
} from '../utils/attendanceLogic';
import {
  exportSessionToCsv,
  exportSessionToExcel,
  exportTextListFile,
} from '../utils/excelExport';

interface AttendanceWorkspaceProps {
  session: MeetSession;
  onUpdateSessionAttendees: (sessionId: string, attendees: AttendeeRecord[]) => void;
  isConnected: boolean;
  onSignIn: () => void;
}

const STATUS_FILTERS: Array<{ id: 'all' | AttendanceStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'present', label: 'Present' },
  { id: 'late', label: 'Joined Late' },
  { id: 'left_early', label: 'Left Early' },
  { id: 'invited_absent', label: 'Absent' },
];

const LIST_MODES: Array<{ id: ListFormatMode; label: string }> = [
  { id: 'numbered', label: 'Numbered' },
  { id: 'names_only', label: 'Names' },
  { id: 'name_email', label: 'Name + Email' },
  { id: 'markdown', label: 'Markdown' },
];

export function AttendanceWorkspace({
  session,
  onUpdateSessionAttendees,
  isConnected,
  onSignIn,
}: AttendanceWorkspaceProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AttendanceStatus>('all');
  const [listMode, setListMode] = useState<ListFormatMode>('numbered');
  const [includeAbsentInList, setIncludeAbsentInList] = useState(false);
  const [copiedList, setCopiedList] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<AttendeeRecord['role']>('Participant');
  const [addError, setAddError] = useState<string | null>(null);

  const stats = computeAttendanceStats(session.attendees);
  const filteredAttendees = filterAttendees(session.attendees, searchQuery, statusFilter);
  const formattedList = formatParticipantListText(
    session.attendees,
    listMode,
    includeAbsentInList
  );

  const handleCopyList = async () => {
    if (!formattedList) return;
    try {
      await navigator.clipboard.writeText(formattedList);
      setCopiedList(true);
      setTimeout(() => setCopiedList(false), 2000);
    } catch {
      // Fallback copy via temporary textarea
      const textarea = document.createElement('textarea');
      textarea.value = formattedList;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedList(true);
      setTimeout(() => setCopiedList(false), 2000);
    }
  };

  const handleAddMember = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setAddError('Enter a member name.');
      return;
    }

    const newRecord: AttendeeRecord = {
      id: `manual-${Date.now()}`,
      name: trimmedName,
      email: newEmail.trim().toLowerCase(),
      role: newRole,
      status: 'present',
      firstJoinedAt: new Date().toISOString(),
      lastLeftAt: null,
      durationSeconds: 0,
      sessionCount: 1,
      source: 'manual',
    };

    onUpdateSessionAttendees(session.id, [...session.attendees, newRecord]);
    setNewName('');
    setNewEmail('');
    setAddError(null);
    setShowAddForm(false);
  };

  const handleRemoveMember = (memberId: string) => {
    onUpdateSessionAttendees(
      session.id,
      session.attendees.filter((m) => m.id !== memberId)
    );
  };

  const dateStr = new Date(session.startTime).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="flex-1 min-w-0 p-4 sm:p-6 space-y-5">
      {/* Unobtrusive Workspace Connection Banner when signed out */}
      {!isConnected && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-sm text-slate-700">
            <span className="font-semibold text-slate-900">Viewing sample attendance data.</span>{' '}
            Sign in with Google to pull live attendance from your Google Meet conferences and Calendar events, or use Paste &amp; Clean and the Chrome Extension anytime.
          </div>
          <button
            type="button"
            onClick={onSignIn}
            className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0 underline underline-offset-4"
          >
            Connect Google Meet
          </button>
        </div>
      )}

      {/* Meeting Header & Primary Export Actions */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            {session.title}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
            <span className="font-mono text-slate-700">{session.meetingCode}</span>
            <span aria-hidden="true">·</span>
            <span>{dateStr}</span>
            <span aria-hidden="true">·</span>
            <span>
              {formatShortTime(session.startTime)}
              {session.endTime ? ` – ${formatShortTime(session.endTime)}` : ''}
            </span>
            <span aria-hidden="true">·</span>
            <span>{session.isSample ? 'Sample session' : 'Google Meet'}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {exportFeedback && (
            <span className="text-xs font-medium text-emerald-700" role="status">
              {exportFeedback}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              exportSessionToCsv(session);
              setExportFeedback('Exported CSV');
              setTimeout(() => setExportFeedback(null), 2500);
            }}
            disabled={session.attendees.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-700"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              exportSessionToExcel(session);
              setExportFeedback('Exported Excel (.xlsx)');
              setTimeout(() => setExportFeedback(null), 2500);
            }}
            disabled={session.attendees.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-xl hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-700"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            Export Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* 4-Metric Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Members Joined</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {stats.totalCaptured}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">On Time</div>
          <div className="mt-1 font-display text-2xl font-bold text-emerald-700 tabular-nums">
            {stats.presentCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Late / Left Early</div>
          <div className="mt-1 font-display text-2xl font-bold text-amber-700 tabular-nums">
            {stats.lateOrEarlyCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Avg. Duration</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {formatDuration(stats.avgDurationSeconds)}
          </div>
        </div>
      </div>

      {/* Main Split: Attendance Table + Copyable Plain List */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
        {/* Left: Search, Filter & High-Density Member Grid */}
        <section
          aria-label="Member attendance table"
          className="min-w-0 bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden"
        >
          {/* Toolbar */}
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
                placeholder="Search name or email…"
                aria-label="Search members"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700 focus:bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div
                role="group"
                aria-label="Filter by attendance status"
                className="flex flex-wrap items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg max-w-full"
              >
                {STATUS_FILTERS.map((f) => {
                  const active = statusFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setStatusFilter(f.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowAddForm((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add member
              </button>
            </div>
          </div>

          {/* Inline Add Member Form */}
          {showAddForm && (
            <form
              onSubmit={handleAddMember}
              className="p-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end gap-2.5"
            >
              <div className="flex-1 min-w-0">
                <label htmlFor="add-member-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Full name
                </label>
                <input
                  id="add-member-name"
                  type="text"
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    if (addError) setAddError(null);
                  }}
                  placeholder="e.g. Jordan Taylor"
                  className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-700"
                />
              </div>
              <div className="flex-1 min-w-0">
                <label htmlFor="add-member-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email (optional)
                </label>
                <input
                  id="add-member-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="jordan@company.com"
                  className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-700"
                />
              </div>
              <div className="w-full sm:w-32">
                <label htmlFor="add-member-role" className="block text-xs font-medium text-slate-700 mb-1">
                  Role
                </label>
                <select
                  id="add-member-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as AttendeeRecord['role'])}
                  className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-700"
                >
                  <option value="Participant">Participant</option>
                  <option value="Host">Host</option>
                  <option value="Co-Host">Co-Host</option>
                  <option value="External Guest">External Guest</option>
                </select>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddForm(false);
                    setAddError(null);
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>
              {addError && (
                <p className="text-xs text-red-600 sm:self-center" role="alert">
                  {addError}
                </p>
              )}
            </form>
          )}

          {/* Data Table */}
          {filteredAttendees.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-900">
                No matching members found
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {session.attendees.length === 0
                  ? 'Add members manually or paste a Google Meet participant list to build this roster.'
                  : 'Clear your search or status filter to view all captured members.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 pl-4 pr-2 w-10 tabular-nums">#</th>
                    <th className="py-2.5 px-3">Member</th>
                    <th className="py-2.5 px-3 hidden sm:table-cell">Role</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 hidden md:table-cell tabular-nums">Joined</th>
                    <th className="py-2.5 px-3 hidden md:table-cell tabular-nums">Left</th>
                    <th className="py-2.5 px-3 text-right tabular-nums">Duration</th>
                    <th className="py-2.5 pl-2 pr-4 w-10 text-right">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredAttendees.map((member, index) => (
                    <tr
                      key={member.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-2.5 pl-4 pr-2 text-xs text-slate-400 font-mono tabular-nums">
                        {index + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900 leading-snug">
                          {member.name}
                        </div>
                        {member.email && (
                          <div className="text-xs text-slate-500 truncate max-w-[220px]">
                            {member.email}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600 hidden sm:table-cell whitespace-nowrap">
                        {member.role}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <StatusCell status={member.status} />
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600 font-mono tabular-nums hidden md:table-cell whitespace-nowrap">
                        {formatShortTime(member.firstJoinedAt)}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600 font-mono tabular-nums hidden md:table-cell whitespace-nowrap">
                        {formatShortTime(member.lastLeftAt)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-xs font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {member.status === 'invited_absent'
                          ? '—'
                          : formatDuration(member.durationSeconds)}
                      </td>
                      <td className="py-2.5 pl-2 pr-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member.id)}
                          aria-label={`Remove ${member.name}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right: Plain Text Member List Exporter */}
        <section
          aria-label="Clean member list export"
          className="min-w-0 bg-white border border-slate-200 rounded-2xl shadow-2xs p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Clean Member List
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {includeAbsentInList
                ? session.attendees.length
                : stats.totalCaptured}{' '}
              listed
            </span>
          </div>

          {/* Format selector */}
          <div
            role="group"
            aria-label="List text format"
            className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
          >
            {LIST_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setListMode(m.id)}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  listMode === m.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeAbsentInList}
              onChange={(e) => setIncludeAbsentInList(e.target.checked)}
              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
            />
            Include invited absent members
          </label>

          <textarea
            readOnly
            aria-label="Formatted participant list"
            value={formattedList}
            rows={14}
            placeholder="No participants to display."
            className="w-full p-3 text-xs font-mono leading-relaxed bg-slate-50 border border-slate-200 rounded-lg text-slate-800 resize-y focus:outline-none focus:border-emerald-700"
          />

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCopyList}
              disabled={!formattedList}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {copiedList ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy List
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => exportTextListFile(formattedList, session.title)}
              disabled={!formattedList}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              Save .txt
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function StatusCell({ status }: { status: AttendanceStatus }) {
  switch (status) {
    case 'present':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {getStatusLabel(status)}
        </span>
      );
    case 'late':
    case 'left_early':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {getStatusLabel(status)}
        </span>
      );
    case 'invited_absent':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
          <UserX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {getStatusLabel(status)}
        </span>
      );
  }
}
