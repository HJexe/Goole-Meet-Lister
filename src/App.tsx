import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { AttendanceWorkspace } from './components/AttendanceWorkspace';
import { ClassMatcherView } from './components/ClassMatcherView';
import { ExtensionStudioView } from './components/ExtensionStudioView';
import { MeetingSidebar } from './components/MeetingSidebar';
import { PasteCleanerView } from './components/PasteCleanerView';
import { TopBar } from './components/TopBar';
import { SAMPLE_MEETINGS } from './data/sampleMeetings';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/googleAuth';
import {
  fetchGoogleMeetSessions,
  fetchSessionByMeetCode,
} from './services/meetApi';
import type { ActiveTab, AttendeeRecord, MeetSession } from './types/attendance';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('extension');
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [sessions, setSessions] = useState<MeetSession[]>(SAMPLE_MEETINGS);
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    SAMPLE_MEETINGS[0].id
  );
  const [isLoadingMeet, setIsLoadingMeet] = useState(false);
  const [meetFetchError, setMeetFetchError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
      },
      () => {
        setUser(null);
        setAccessToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const syncGoogleMeetings = async (tokenToUse: string) => {
    setIsLoadingMeet(true);
    setMeetFetchError(null);
    try {
      const fetched = await fetchGoogleMeetSessions(tokenToUse);
      setSessions((prev) => {
        const localOnly = prev.filter((s) => s.isSample);
        const combined = [...fetched, ...localOnly];
        return combined;
      });
      if (fetched.length > 0) {
        setSelectedSessionId(fetched[0].id);
      }
    } catch (err) {
      setMeetFetchError(
        err instanceof Error
          ? err.message
          : 'Could not load Google Meet sessions.'
      );
    } finally {
      setIsLoadingMeet(false);
    }
  };

  const handleSignIn = async () => {
    setIsAuthenticating(true);
    setAuthError(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setAccessToken(result.accessToken);
      await syncGoogleMeetings(result.accessToken);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.';
      setAuthError(msg);
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setAccessToken(null);
    setMeetFetchError(null);
    setSessions((prev) => prev.filter((s) => s.isSample));
    setSelectedSessionId(SAMPLE_MEETINGS[0].id);
  };

  const handleLookupMeetCode = async (codeOrUrl: string) => {
    const token = accessToken || getAccessToken();
    if (!token) {
      throw new Error(
        'Sign in with Google first to fetch live Google Meet records by code.'
      );
    }
    const found = await fetchSessionByMeetCode(codeOrUrl, token);
    setSessions((prev) => {
      const withoutDup = prev.filter((s) => s.id !== found.id);
      return [found, ...withoutDup];
    });
    setSelectedSessionId(found.id);
    setActiveTab('attendance');
  };

  const handleUpdateSessionAttendees = (
    sessionId: string,
    attendees: AttendeeRecord[]
  ) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, attendees } : s))
    );
  };

  const handleCreateSessionFromPaste = (newSession: MeetSession) => {
    setSessions((prev) => [newSession, ...prev]);
    setSelectedSessionId(newSession.id);
    setActiveTab('attendance');
  };

  const selectedSession =
    sessions.find((s) => s.id === selectedSessionId) ?? sessions[0];

  const isConnected = Boolean(user && accessToken);

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f6f9] text-slate-900 overflow-x-hidden">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={user}
        isAuthenticating={isAuthenticating}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      {(authError || meetFetchError) && (
        <div
          role="alert"
          className="bg-red-50 border-b border-red-200 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-red-800"
        >
          <span>{authError || meetFetchError}</span>
          <button
            type="button"
            onClick={() => {
              setAuthError(null);
              setMeetFetchError(null);
            }}
            className="font-semibold text-red-900 hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <main className="flex-1 flex flex-col">
        {activeTab === 'attendance' && (
          <div className="flex-1 flex flex-col lg:flex-row">
            <MeetingSidebar
              sessions={sessions}
              selectedSessionId={selectedSession.id}
              onSelectSession={setSelectedSessionId}
              isConnected={isConnected}
              isLoadingMeet={isLoadingMeet}
              onRefreshMeet={() => {
                const token = accessToken || getAccessToken();
                if (token) syncGoogleMeetings(token);
              }}
              onLookupMeetCode={handleLookupMeetCode}
              onOpenPasteView={() => setActiveTab('paste')}
            />
            <AttendanceWorkspace
              session={selectedSession}
              onUpdateSessionAttendees={handleUpdateSessionAttendees}
              isConnected={isConnected}
              onSignIn={handleSignIn}
            />
          </div>
        )}

        {activeTab === 'matcher' && <ClassMatcherView sessions={sessions} />}

        {activeTab === 'paste' && (
          <PasteCleanerView onCreateSession={handleCreateSessionFromPaste} />
        )}

        {activeTab === 'extension' && <ExtensionStudioView />}
      </main>
    </div>
  );
}
