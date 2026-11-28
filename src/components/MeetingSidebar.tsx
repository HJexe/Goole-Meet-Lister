import { useState, type FormEvent } from 'react';
import { RefreshCw, Search, Plus } from 'lucide-react';
import type { MeetSession } from '../types/attendance';

interface MeetingSidebarProps {
  sessions: MeetSession[];
  selectedSessionId: string;
  onSelectSession: (id: string) => void;
  isConnected: boolean;
  isLoadingMeet: boolean;
  onRefreshMeet: () => void;
  onLookupMeetCode: (codeOrUrl: string) => Promise<void>;
  onOpenPasteView: () => void;
}

export function MeetingSidebar({
  sessions,
  selectedSessionId,
  onSelectSession,
  isConnected,
  isLoadingMeet,
  onRefreshMeet,
  onLookupMeetCode,
  onOpenPasteView,
}: MeetingSidebarProps) {
  const [meetInput, setMeetInput] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const liveSessions = sessions.filter((s) => !s.isSample);
  const sampleSessions = sessions.filter((s) => s.isSample);

  const handleLookupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!meetInput.trim()) {
      setLookupError('Paste a Google Meet link or code like abc-defg-hij.');
      return;
    }
    setLookupError(null);
    setIsLookingUp(true);
    try {
      await onLookupMeetCode(meetInput.trim());
      setMeetInput('');
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setIsLookingUp(false);
    }
  };

  return (
    <aside className="w-full lg:w-[272px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
      {/* Meet Code Lookup */}
      <div className="p-4 border-b border-slate-200">
        <form onSubmit={handleLookupSubmit} className="space-y-2">
          <label
            htmlFor="meet-code-lookup"
            className="block text-xs font-semibold text-slate-700"
          >
            Fetch by Meet link or code
          </label>
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="meet-code-lookup"
                type="text"
                value={meetInput}
                onChange={(e) => {
                  setMeetInput(e.target.value);
                  if (lookupError) setLookupError(null);
                }}
                placeholder="abc-defg-hij"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700 focus:bg-white font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={isLookingUp}
              className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-700"
            >
              {isLookingUp ? 'Loading' : 'Fetch'}
            </button>
          </div>
          {lookupError && (
            <p className="text-xs text-red-600 leading-snug" role="alert">
              {lookupError}
            </p>
          )}
        </form>
      </div>

      {/* Sessions List */}
      <div className="p-4 flex-1 overflow-y-auto space-y-5">
        {isConnected && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-semibold text-slate-500">
                Google Meet &amp; Calendar
              </h2>
              <button
                type="button"
                onClick={onRefreshMeet}
                disabled={isLoadingMeet}
                aria-label="Refresh Google Meet sessions"
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 ${isLoadingMeet ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Sync
              </button>
            </div>
            {isLoadingMeet && liveSessions.length === 0 ? (
              <div className="space-y-2" aria-label="Loading meetings">
                <div className="h-14 rounded-lg bg-slate-100 animate-pulse" />
                <div className="h-14 rounded-lg bg-slate-100 animate-pulse" />
              </div>
            ) : liveSessions.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                No recent Google Meet conference records found in this account.
              </p>
            ) : (
              <ul className="space-y-1">
                {liveSessions.map((session) => (
                  <SessionListItem
                    key={session.id}
                    session={session}
                    isSelected={session.id === selectedSessionId}
                    onSelect={() => onSelectSession(session.id)}
                  />
                ))}
              </ul>
            )}
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold text-slate-500">
              {isConnected ? 'Saved & Sample Meetings' : 'Meeting Sessions'}
            </h2>
            <button
              type="button"
              onClick={onOpenPasteView}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              New capture
            </button>
          </div>
          <ul className="space-y-1">
            {sampleSessions.map((session) => (
              <SessionListItem
                key={session.id}
                session={session}
                isSelected={session.id === selectedSessionId}
                onSelect={() => onSelectSession(session.id)}
              />
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );
}

function SessionListItem({
  session,
  isSelected,
  onSelect,
}: {
  session: MeetSession;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const joinedCount = session.attendees.filter(
    (a) => a.status !== 'invited_absent'
  ).length;
  const dateLabel = new Date(session.startTime).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors border focus-visible:outline-2 focus-visible:outline-emerald-700 ${
          isSelected
            ? 'bg-emerald-50/70 border-emerald-200 text-slate-900'
            : 'bg-white border-transparent hover:bg-slate-50 text-slate-700'
        }`}
      >
        <div className="text-sm font-medium text-slate-900 truncate">
          {session.title}
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 tabular-nums">
          <span className="font-mono text-[11px]">{session.meetingCode}</span>
          <span aria-hidden="true">·</span>
          <span>{dateLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{joinedCount} joined</span>
        </div>
      </button>
    </li>
  );
}
