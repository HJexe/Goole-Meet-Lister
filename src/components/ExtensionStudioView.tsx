import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FolderArchive,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import type { MeetSession } from '../types/attendance';
import { exportSessionToCsv, exportSessionToExcel } from '../utils/excelExport';
import {
  downloadChromeExtensionZip,
  getExtensionFiles,
} from '../utils/extensionGenerator';

interface SimulatedMember {
  name: string;
  role: 'Host' | 'Participant';
  minutes: number;
}

const INITIAL_SIM_MEMBERS: SimulatedMember[] = [
  { name: 'Prof. Ananya Kulkarni', role: 'Host', minutes: 42 },
  { name: 'Aarav Patel', role: 'Participant', minutes: 41 },
  { name: 'Maya Lin', role: 'Participant', minutes: 38 },
  { name: 'Liam O’Connor', role: 'Participant', minutes: 24 },
];

const EXTRA_SIM_NAMES = [
  'Sneha Deshmukh',
  'Daniel Kim',
  'Sofia Morales',
  'Rohan Verma',
  'Elena Rostova',
];

type SimListFormat = 'numbered' | 'names' | 'markdown';

export function ExtensionStudioView() {
  const files = getExtensionFiles();
  const [selectedFilename, setSelectedFilename] = useState(files[0].filename);
  const [isZipping, setIsZipping] = useState(false);
  const [downloadedOnce, setDownloadedOnce] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Interactive Popup Simulator state
  const [simMembers, setSimMembers] = useState<SimulatedMember[]>(INITIAL_SIM_MEMBERS);
  const [simAutoTrack, setSimAutoTrack] = useState(true);
  const [simIncludeTime, setSimIncludeTime] = useState(false);
  const [simFormat, setSimFormat] = useState<SimListFormat>('numbered');
  const [simStatus, setSimStatus] = useState('');

  const activeFile = files.find((f) => f.filename === selectedFilename) ?? files[0];

  const handleDownloadZip = async () => {
    setIsZipping(true);
    try {
      await downloadChromeExtensionZip();
      setDownloadedOnce(true);
    } finally {
      setIsZipping(false);
    }
  };

  const handleCopyFileCode = async () => {
    await navigator.clipboard.writeText(activeFile.content);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const buildSimulatedSession = (): MeetSession => ({
    id: 'ext-sim',
    title: 'Google Meet Live Capture',
    meetingCode: 'kxp-mnbv-qrt',
    startTime: new Date().toISOString(),
    endTime: null,
    isSample: true,
    attendees: simMembers.map((m, idx) => ({
      id: `sim-${idx}`,
      name: m.name,
      email: '',
      role: m.role,
      status: 'present',
      firstJoinedAt: new Date(Date.now() - m.minutes * 60000).toISOString(),
      lastLeftAt: new Date().toISOString(),
      durationSeconds: m.minutes * 60,
      sessionCount: 1,
      source: 'extension_sample',
    })),
  });

  const handleSimAddMember = () => {
    const nextCandidate = EXTRA_SIM_NAMES.find(
      (name) => !simMembers.some((m) => m.name === name)
    );
    if (!nextCandidate) {
      setSimStatus('All sample participants are already in the call.');
      return;
    }
    setSimMembers((prev) => [
      ...prev,
      { name: nextCandidate, role: 'Participant', minutes: 1 },
    ]);
    setSimStatus(`Captured "${nextCandidate}" from Meet DOM.`);
  };

  const handleSimCopyList = async () => {
    const text = simMembers
      .map((m, idx) => {
        const dur = simIncludeTime ? ` (${m.minutes}m)` : '';
        if (simFormat === 'names') return `${m.name}${dur}`;
        if (simFormat === 'markdown') return `- [x] **${m.name}**${dur}`;
        return `${idx + 1}. ${m.name}${dur}`;
      })
      .join('\n');
    await navigator.clipboard.writeText(text);
    setSimStatus(`Copied ${simMembers.length} members (${simFormat}).`);
  };

  return (
    <div className="max-w-[1280px] mx-auto p-4 sm:p-6 space-y-6">
      {/* Header + Primary Download Action */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 sm:p-7 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-5">
        <div className="max-w-2xl">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
            MeetList Free Chrome Extension
          </h1>
          <p className="mt-2 text-sm text-slate-300 leading-relaxed tracking-wide">
            Zero-paywall Manifest V3 extension for{' '}
            <span className="font-mono text-xs text-emerald-300">meet.google.com</span>. Automatically captures active participants, tracks duration, and exports native Excel (<span className="font-mono text-xs text-emerald-300">.xlsx</span>), CSV, and clean text lists.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={isZipping}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-600 rounded-xl hover:bg-emerald-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-400"
        >
          <FolderArchive className="w-4 h-4" aria-hidden="true" />
          {isZipping
            ? 'Building .zip…'
            : downloadedOnce
              ? 'Downloaded (.zip) — Download Again'
              : 'Download Extension (.zip)'}
        </button>
      </div>

      {/* 2-Column Studio: Interactive Popup Simulator + Install Steps & Code */}
      <div className="grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start">
        {/* Left: Interactive Chrome Extension Popup Preview */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Extension Popup Simulator
            </h2>
            <button
              type="button"
              onClick={handleSimAddMember}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Simulate Join
            </button>
          </div>

          {/* Authentic 380px Chrome Extension Popup Frame */}
          <div
            aria-label="Chrome extension popup simulator"
            className="w-full max-w-[380px] bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden"
          >
            <div className="px-4 py-2 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between text-[11px] font-mono text-slate-500">
              <span>Chrome Toolbar Popup</span>
              <span>meet.google.com/kxp-mnbv-qrt</span>
            </div>

            <div className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-200">
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold text-slate-900">
                    MeetList Free
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                    kxp-mnbv-qrt · Live tab preview
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={simAutoTrack}
                      onChange={(e) => {
                        setSimAutoTrack(e.target.checked);
                        setSimStatus(
                          e.target.checked ? 'Auto-capture enabled.' : 'Auto-capture paused.'
                        );
                      }}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                    />
                    Auto
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setSimStatus(`Captured ${simMembers.length} active participants.`)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 text-slate-700 transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    Capture
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    exportSessionToExcel(buildSimulatedSession());
                    setSimStatus('Downloaded Excel (.xlsx) workbook.');
                  }}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap transition-colors"
                >
                  <FileSpreadsheet className="w-3 h-3" aria-hidden="true" />
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportSessionToCsv(buildSimulatedSession());
                    setSimStatus('Downloaded CSV file.');
                  }}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap transition-colors"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={handleSimCopyList}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap transition-colors"
                >
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  Copy List
                </button>
              </div>

              <div
                role="group"
                aria-label="Popup list format"
                className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg"
              >
                {(
                  [
                    { id: 'numbered', label: 'Numbered' },
                    { id: 'names', label: 'Names Only' },
                    { id: 'markdown', label: 'Markdown' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setSimFormat(fmt.id)}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                      simFormat === fmt.id
                        ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="tabular-nums">
                  {simMembers.length} members captured
                </span>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={simIncludeTime}
                      onChange={(e) => setSimIncludeTime(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                    />
                    Include time
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setSimMembers(INITIAL_SIM_MEMBERS);
                      setSimStatus('Reset simulated call list.');
                    }}
                    className="text-slate-500 hover:text-slate-800"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <ul className="bg-slate-50/70 border border-slate-200 rounded-xl divide-y divide-slate-200/70 max-h-56 overflow-y-auto">
                {simMembers.map((m, idx) => (
                  <li
                    key={m.name}
                    className="px-3 py-2 flex items-center justify-between text-xs"
                  >
                    <span className="text-slate-900 font-medium truncate pr-2">
                      <span className="font-mono text-slate-400 mr-1.5 tabular-nums">
                        {idx + 1}.
                      </span>
                      {m.name}
                      {m.role === 'Host' ? ' (Host)' : ''}
                    </span>
                    <span className="font-mono text-slate-500 tabular-nums shrink-0">
                      {m.minutes}m
                    </span>
                  </li>
                ))}
              </ul>

              <p className="text-[11px] text-emerald-700 min-h-4">
                {simStatus || 'Click Excel, CSV, or Copy List above to test the popup actions.'}
              </p>
            </div>
          </div>
        </section>

        {/* Right: 4-Step Chrome Install Guide + Source Inspector */}
        <div className="space-y-5 min-w-0">
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="font-display text-sm font-bold text-slate-900">
                Install in Chrome in 30 Seconds
              </h2>
              <span className="text-xs text-slate-500 font-mono">
                Unpacked folder: /chrome-extension
              </span>
            </div>
            <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 text-xs text-slate-600">
              <li className="pt-2.5 border-t border-slate-100">
                <div className="font-semibold text-slate-900">1. Download &amp; Unzip</div>
                <p className="mt-1 leading-relaxed">
                  Click &ldquo;Download Extension (.zip)&rdquo; and extract it—or point directly to the <span className="font-mono text-slate-800">chrome-extension/</span> folder.
                </p>
              </li>
              <li className="pt-2.5 border-t border-slate-100">
                <div className="font-semibold text-slate-900">2. Open Extensions Page</div>
                <p className="mt-1 leading-relaxed">
                  Open Chrome, Edge, or Brave and visit{' '}
                  <span className="font-mono text-slate-800">chrome://extensions</span>.
                </p>
              </li>
              <li className="pt-2.5 border-t border-slate-100">
                <div className="font-semibold text-slate-900">3. Enable Developer Mode</div>
                <p className="mt-1 leading-relaxed">
                  Switch on the &ldquo;Developer mode&rdquo; toggle in the top-right corner of the extensions page.
                </p>
              </li>
              <li className="pt-2.5 border-t border-slate-100">
                <div className="font-semibold text-slate-900">4. Load Unpacked Folder</div>
                <p className="mt-1 leading-relaxed">
                  Click &ldquo;Load unpacked&rdquo;, pick the extension folder, and pin MeetList Free to your toolbar.
                </p>
              </li>
            </ol>
          </section>

          {/* Extension Source Code Tabs */}
          <section className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Extension source files"
                className="flex items-center gap-1 overflow-x-auto"
              >
                {files.map((file) => {
                  const isActive = file.filename === activeFile.filename;
                  return (
                    <button
                      key={file.filename}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setSelectedFilename(file.filename)}
                      className={`px-2.5 py-1 text-xs font-mono rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-slate-900 text-white font-semibold'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {file.filename}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleCopyFileCode}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap transition-colors"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Copy File
                  </>
                )}
              </button>
            </div>

            <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              {activeFile.description}
            </div>

            <pre className="p-4 text-xs font-mono leading-relaxed text-slate-100 bg-slate-950 overflow-x-auto max-h-[340px]">
              <code>{activeFile.content}</code>
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
}
