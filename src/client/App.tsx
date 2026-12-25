import { useCallback, useEffect, useState } from 'react';
import type {
  ClaimResponse,
  InitResponse,
  MemoryState,
  TuningState,
  UserStats,
} from '../shared/api';
import type { Settings } from '../shared/game';
import { DEFAULT_TUNING_SETTINGS, type TuningSettings } from '../shared/tuning';
import { AboutSheet, ReportButton, type AboutPage } from './components/About';
import { HowToPlay } from './components/HowToPlay';
import { SettingsPanel } from './components/SettingsPanel';
import { ReminderButton, ReminderOffer } from './components/ReminderButton';
import { errorText, request, toast } from './lib/api';
import { forgetGuestId, guestId, savedGuestId } from './lib/guest';
import { unlockAudio } from './lib/audio';
import { unlockStrings } from './lib/strings';
import { Memory } from './screens/Memory';
import { Stats } from './screens/Stats';
import { Tuning } from './screens/Tuning';
import { Zen } from './screens/Zen';

type Tab = 'memory' | 'tuning' | 'zen' | 'stats';

const TABS: { key: Tab; label: string }[] = [
  { key: 'memory', label: 'Memory' },
  { key: 'tuning', label: 'Tuning' },
  { key: 'zen', label: 'Zen' },
  { key: 'stats', label: 'Stats' },
];

const HELP_SEEN_KEY = 'pitched:help-seen';

const seenHelp = (): boolean => {
  try {
    return window.localStorage.getItem(HELP_SEEN_KEY) === '1';
  } catch {
    return true;
  }
};

const markHelpSeen = () => {
  try {
    window.localStorage.setItem(HELP_SEEN_KEY, '1');
  } catch {
    // Storage can be unavailable; the help just shows again next time.
  }
};

/**
 * Right after logging in: keeps the games this browser played logged out on this puzzle.
 * Resolves true if any were kept, so the game can load again with them.
 */
const keepGuestGames = async (): Promise<boolean> => {
  const guest = savedGuestId();
  if (!guest) return false;
  try {
    const res = await request<ClaimResponse>('/api/guest/claim', { guest });
    forgetGuestId();
    if (res.moved > 0) {
      toast(
        res.moved === 1
          ? 'Your game is saved to your account.'
          : 'Your games are saved to your account.'
      );
      return true;
    }
  } catch {
    // Try again next time the game opens.
  }
  return false;
};

/** Open on whichever daily game is still to play. */
const firstTab = (memory: MemoryState, tuning: TuningState): Tab =>
  tuning.status === 'playing' ||
  (memory.status === 'done' && tuning.status === 'new')
    ? 'tuning'
    : 'memory';

/** What a finished game says about the other one, or null when that's done too. */
const otherLabel = (
  status: (MemoryState | TuningState)['status'],
  name: string
): string | null =>
  status === 'new'
    ? `Play today’s ${name}`
    : status === 'listening' || status === 'playing'
      ? `Finish your ${name}`
      : null;

export const App = () => {
  const [init, setInit] = useState<InitResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('memory');
  const [memory, setMemory] = useState<MemoryState>({ status: 'new' });
  const [tuning, setTuning] = useState<TuningState>({ status: 'new' });
  const [tuningSettings, setTuningSettings] = useState<TuningSettings>(
    DEFAULT_TUNING_SETTINGS
  );
  const [settings, setSettings] = useState<Settings | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [panel, setPanel] = useState<'settings' | 'help' | AboutPage | null>(
    null
  );
  const [zenActive, setZenActive] = useState(false);
  const [joined, setJoined] = useState(false);
  const [reminderOn, setReminderOn] = useState(false);

  useEffect(() => {
    const load = () => request<InitResponse>('/api/init');
    load()
      .then(async (first) => {
        // Logged in after playing logged out: keep those games, then load with them.
        const data =
          first.loggedIn && (await keepGuestGames()) ? await load() : first;
        // Logged out: make this browser's guest ID, so a game can be resumed and kept later.
        if (!data.loggedIn) guestId();
        setInit(data);
        setMemory(data.memory);
        setTuning(data.tuning);
        setTuningSettings(data.tuningSettings);
        setTab(firstTab(data.memory, data.tuning));
        setSettings(data.settings);
        setStats(data.stats);
        setJoined(data.joined);
        setReminderOn(data.reminders.on);
        if (data.stats.played === 0 && !seenHelp()) setPanel('help');
      })
      .catch((e: unknown) => setLoadError(errorText(e)));
  }, []);

  // Phones only allow sound after a tap: wake the audio on the first one.
  useEffect(() => {
    const wake = () => {
      void unlockAudio().catch(() => undefined);
      void unlockStrings().catch(() => undefined);
    };
    document.addEventListener('pointerup', wake);
    document.addEventListener('keydown', wake);
    return () => {
      document.removeEventListener('pointerup', wake);
      document.removeEventListener('keydown', wake);
    };
  }, []);

  const onZenActive = useCallback(
    (active: boolean) => setZenActive(active),
    []
  );

  if (loadError) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center">
        <p className="display text-2xl mb-2">Pitched didn’t load</p>
        <p className="muted mb-4">{loadError}</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => window.location.reload()}
        >
          Try again
        </button>
        <div className="muted text-sm mt-2">
          <ReportButton />
        </div>
      </div>
    );
  }

  if (!init || !settings || !stats) {
    return (
      <div className="h-full flex items-center justify-center">
        <p className="display text-2xl muted">Pitched</p>
      </div>
    );
  }

  const memoryLocked =
    memory.status === 'listening' || memory.status === 'playing';
  const lockedReason =
    tab === 'memory' && memoryLocked
      ? 'You’ve started today’s Memory, so its settings are locked until you finish. Key labels can still change.'
      : tab === 'zen' && zenActive
        ? 'Settings are locked during a Zen run. Key labels can still change.'
        : null;
  const panelSettings: Settings =
    lockedReason && tab === 'memory' && memoryLocked
      ? { ...memory.settings, labels: settings.labels }
      : settings;

  const changeSettings = (next: Settings) => {
    const updated = lockedReason ? { ...settings, labels: next.labels } : next;
    setSettings(updated);
    if (init.loggedIn) {
      request('/api/settings', { settings: updated }).catch(() => undefined);
    }
  };

  const reminderOffer =
    init.reminders.available && !reminderOn ? (
      <ReminderOffer streak={stats.streak} onChange={setReminderOn} />
    ) : null;

  const openOther = (label: string | null, to: Tab) =>
    label === null ? null : { label, onOpen: () => setTab(to) };

  return (
    <div className="h-full flex flex-col max-w-xl mx-auto">
      <nav className="flex items-center justify-between gap-2 px-3 pt-2">
        <div className="tabs" role="tablist" aria-label="Pitched">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              className="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex">
          {init.reminders.available && (
            <ReminderButton on={reminderOn} onChange={setReminderOn} />
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="How to play"
            onClick={() => setPanel('help')}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <circle
                cx="10"
                cy="10"
                r="8.2"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <path
                d="M7.7 7.6a2.4 2.4 0 1 1 3.4 2.2c-.7.3-1.1.8-1.1 1.5v.4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="10" cy="14.3" r="1" fill="currentColor" />
            </svg>
          </button>
          <button
            type="button"
            className={`icon-btn ${tab === 'memory' || tab === 'zen' ? '' : 'invisible'}`}
            aria-label="Settings"
            onClick={() => setPanel('settings')}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path
                d="M3 5h14M3 10h14M3 15h14"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle
                cx="7"
                cy="5"
                r="1.9"
                fill="var(--ink)"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <circle
                cx="13"
                cy="10"
                r="1.9"
                fill="var(--ink)"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <circle
                cx="8"
                cy="15"
                r="1.9"
                fill="var(--ink)"
                stroke="currentColor"
                strokeWidth="1.6"
              />
            </svg>
          </button>
        </div>
      </nav>

      <main className="flex-1 min-h-0 flex flex-col" hidden={tab !== 'memory'}>
        <Memory
          puzzle={init.puzzle}
          number={init.number}
          today={init.today}
          todayUrl={init.todayUrl}
          loggedIn={init.loggedIn}
          subreddit={init.subreddit}
          joined={joined}
          onJoined={() => setJoined(true)}
          memory={memory}
          setMemory={setMemory}
          settings={settings}
          stats={stats}
          setStats={setStats}
          openSettings={() => setPanel('settings')}
          other={openOther(otherLabel(tuning.status, 'Tuning'), 'tuning')}
          reminderOffer={reminderOffer}
          goZen={() => setTab('zen')}
          visible={tab === 'memory'}
        />
      </main>
      <main className="flex-1 min-h-0 flex flex-col" hidden={tab !== 'tuning'}>
        <Tuning
          puzzle={init.puzzle}
          number={init.number}
          today={init.today}
          todayUrl={init.todayUrl}
          loggedIn={init.loggedIn}
          subreddit={init.subreddit}
          joined={joined}
          onJoined={() => setJoined(true)}
          tuning={tuning}
          setTuning={setTuning}
          settings={tuningSettings}
          setSettings={setTuningSettings}
          setStats={setStats}
          other={openOther(otherLabel(memory.status, 'Memory'), 'memory')}
          reminderOffer={reminderOffer}
          goZen={() => setTab('zen')}
        />
      </main>
      <main className="flex-1 min-h-0 flex flex-col" hidden={tab !== 'zen'}>
        <Zen
          visible={tab === 'zen'}
          loggedIn={init.loggedIn}
          settings={settings}
          bestSoFar={stats.zenBest}
          onBest={(best) => setStats({ ...stats, zenBest: best })}
          onActiveChange={onZenActive}
          openSettings={() => setPanel('settings')}
        />
      </main>
      {tab === 'stats' && (
        <main className="flex-1 min-h-0 flex flex-col">
          <Stats stats={stats} loggedIn={init.loggedIn} />
        </main>
      )}

      {panel === 'settings' && (
        <SettingsPanel
          settings={panelSettings}
          onChange={changeSettings}
          lockedReason={lockedReason}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'help' && (
        <HowToPlay
          onClose={() => {
            markHelpSeen();
            setPanel(null);
          }}
          onOpenAbout={setPanel}
        />
      )}
      {(panel === 'privacy' || panel === 'terms' || panel === 'licences') && (
        <AboutSheet page={panel} onClose={() => setPanel('help')} />
      )}
    </div>
  );
};
