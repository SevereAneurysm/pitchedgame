import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  InitResponse,
  MemoryState,
  Mode,
  TuningState,
  UserStats,
} from '../shared/api';
import type { Settings } from '../shared/game';
import { DEFAULT_TUNING_SETTINGS, type TuningSettings } from '../shared/tuning';
import { AboutSheet, ReportButton, type AboutPage } from './components/About';
import { DeleteData } from './components/DeleteData';
import { HowToPlay, type HelpAction } from './components/HowToPlay';
import { SettingsPanel } from './components/SettingsPanel';
import { EndCard } from './components/EndCard';
import { ReminderBell } from './components/ReminderButton';
import { errorText, request, toast } from './lib/api';
import { KEPT_MESSAGE, makeGuestId } from './lib/guest';
import { askInit, earlyInit } from './lib/init';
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

const underWay = (s: MemoryState | TuningState): boolean =>
  s.status === 'listening' || s.status === 'playing';

/**
 * The state to show after loading again while the game is open. A game under way here carries on,
 * unless it was finished somewhere else.
 */
const keepPlaying = <T extends MemoryState | TuningState>(
  mine: T,
  theirs: T
): T => (underWay(mine) && theirs.status !== 'done' ? mine : theirs);

/** Open on whichever daily game is still to play. */
const firstTab = (memory: MemoryState, tuning: TuningState): Mode =>
  tuning.status === 'playing' ||
  ((memory.status === 'done' || memory.status === 'deleted') &&
    tuning.status === 'new')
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
      ? `Finish ${name}`
      : null;

/** The button at the bottom of the help. Only an unfinished game is worth going to. */
const helpAction = (state: MemoryState | TuningState): HelpAction =>
  state.status === 'new' ? 'play' : underWay(state) ? 'continue' : 'close';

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
  /** The game the help is showing. */
  const [helpMode, setHelpMode] = useState<Mode>('memory');
  const [zenActive, setZenActive] = useState(false);
  const [joined, setJoined] = useState(false);
  const [reminderOn, setReminderOn] = useState(false);
  /** When the next puzzle comes, by this device's clock. */
  const [nextAt, setNextAt] = useState(Infinity);
  const loading = useRef(false);
  const lastLoad = useRef(0);
  /** Goes up when Memory should start afresh from what the server has. */
  const [memoryRound, setMemoryRound] = useState(0);
  const memoryNow = useRef(memory);
  /** Memory is waiting for the server or playing the melody, so it knows best. */
  const memoryBusy = useRef(false);
  const onMemoryBusy = useCallback((busy: boolean) => {
    memoryBusy.current = busy;
  }, []);
  useEffect(() => {
    memoryNow.current = memory;
  });

  /** Everything that can change while the game is open. `serverWins`: even over a game under way. */
  const update = useCallback((data: InitResponse, serverWins: boolean) => {
    if (data.needsGuestId) makeGuestId();
    if (data.kept > 0) toast(KEPT_MESSAGE);
    setInit(data);
    setNextAt(Date.now() + data.nextInMs);
    setTuning((mine) =>
      serverWins ? data.tuning : keepPlaying(mine, data.tuning)
    );
    if (serverWins) {
      setMemory(data.memory);
      setMemoryRound((n) => n + 1);
    } else if (!memoryBusy.current) {
      setMemory((mine) => keepPlaying(mine, data.memory));
      if (underWay(data.memory) && !underWay(memoryNow.current))
        setMemoryRound((n) => n + 1);
    }
    setStats(data.stats);
    setJoined((was) => was || data.joined);
    setReminderOn(data.reminders.on);
  }, []);

  const open = useCallback(
    (data: InitResponse) => {
      update(data, true);
      setSettings(data.settings);
      setTuningSettings(data.tuningSettings);
      const first = firstTab(data.memory, data.tuning);
      setTab(first);
      setHelpMode(first);
      if (data.stats.played === 0 && !seenHelp()) setPanel('help');
    },
    [update]
  );

  useEffect(() => {
    (earlyInit() ?? askInit())
      .then(open)
      .catch((e: unknown) => setLoadError(errorText(e)));
  }, [open]);

  const refresh = useCallback(
    (serverWins: boolean) => {
      if (loading.current) return;
      loading.current = true;
      lastLoad.current = Date.now();
      askInit()
        .then((data) => update(data, serverWins))
        .catch(() => undefined) // The game still works. It tries again later.
        .finally(() => {
          loading.current = false;
        });
    },
    [update]
  );
  /** The server turned something down, so this copy of the game is out of date. */
  const onStale = useCallback(() => refresh(true), [refresh]);

  // The game can be left open for a long time. Load again when the next puzzle comes, while
  // today's post is still on its way, and when a logged-out player comes back (maybe logged in).
  const waitingForPost =
    init !== null && init.puzzle !== init.today && init.todayUrl === null;
  const loggedOut = init !== null && !init.loggedIn;
  useEffect(() => {
    if (!init) return;
    const check = (cameBack: boolean) => {
      const now = Date.now();
      const since = now - lastLoad.current;
      const due =
        (now > nextAt && since > 15_000) ||
        (waitingForPost && since > 30_000) ||
        (cameBack && loggedOut && since > 2000);
      if (!due || document.hidden) return;
      refresh(false);
    };
    const timer = window.setInterval(() => check(false), 5000);
    const back = () => check(true);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [init, nextAt, waitingForPost, loggedOut, refresh]);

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
        <p className="display text-2xl mb-2">Pitched couldn’t load</p>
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
      ? 'You can’t change these until you finish today’s Memory, except for key labels.'
      : tab === 'zen' && zenActive
        ? 'You can’t change these in the middle of a run, except for key labels.'
        : null;
  const panelSettings: Settings =
    lockedReason && tab === 'memory' && memoryLocked
      ? { ...memory.settings, labels: settings.labels }
      : settings;

  const changeSettings = (next: Settings) => {
    const updated = lockedReason ? { ...settings, labels: next.labels } : next;
    setSettings(updated);
    if (init.loggedIn) {
      // Not sent again if it fails: a late retry could undo a newer change.
      request('/api/settings', { settings: updated }).catch(() => undefined);
    }
  };

  const closeHelp = () => {
    markHelpSeen();
    setPanel(null);
  };

  /** Their data is gone, so everything on screen is out of date. Starts again, like a new visit. */
  const onDeleted = () => {
    toast('Your data has been deleted');
    setPanel(null);
    setInit(null);
    setJoined(false);
    memoryBusy.current = false;
    askInit()
      .then(open)
      .catch((e: unknown) => setLoadError(errorText(e)));
  };

  const openOther = (label: string | null, to: Tab) =>
    label === null ? null : { label, onOpen: () => setTab(to) };

  /** Both games end the same way, apart from which other game is left. */
  const endCard =
    (other: { label: string; onOpen: () => void } | null) =>
    (finished: boolean) => (
      <EndCard
        puzzle={init.puzzle}
        today={init.today}
        todayUrl={init.todayUrl}
        nextAt={nextAt}
        loggedIn={init.loggedIn}
        finished={finished}
        streak={stats.streak}
        subreddit={init.subreddit}
        joined={joined}
        onJoined={() => setJoined(true)}
        canRemind={init.reminders.available && !reminderOn}
        onReminders={setReminderOn}
        other={other}
        goZen={() => setTab('zen')}
      />
    );

  // Someone who starts just before midnight can still share when they finish.
  const canShare = init.loggedIn && init.puzzle >= init.today - 1;

  return (
    <div className="h-full flex flex-col max-w-xl mx-auto">
      <nav className="flex items-center justify-between gap-1 px-3 pt-2">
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
            <ReminderBell on={reminderOn} onChange={setReminderOn} />
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="How to play"
            onClick={() => {
              setHelpMode(tab === 'tuning' ? 'tuning' : 'memory');
              setPanel('help');
            }}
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
          key={memoryRound}
          puzzle={init.puzzle}
          number={init.number}
          memory={memory}
          setMemory={setMemory}
          settings={settings}
          setStats={setStats}
          openSettings={() => setPanel('settings')}
          canShare={canShare}
          endCard={endCard(
            openOther(otherLabel(tuning.status, 'Tuning'), 'tuning')
          )}
          onStale={onStale}
          onBusy={onMemoryBusy}
          active={tab === 'memory' && panel === null}
        />
      </main>
      <main className="flex-1 min-h-0 flex flex-col" hidden={tab !== 'tuning'}>
        <Tuning
          puzzle={init.puzzle}
          number={init.number}
          loggedIn={init.loggedIn}
          tuning={tuning}
          setTuning={setTuning}
          settings={tuningSettings}
          setSettings={setTuningSettings}
          setStats={setStats}
          canShare={canShare}
          endCard={endCard(
            openOther(otherLabel(memory.status, 'Memory'), 'memory')
          )}
          onStale={onStale}
        />
      </main>
      <main className="flex-1 min-h-0 flex flex-col" hidden={tab !== 'zen'}>
        <Zen
          active={tab === 'zen' && panel === null}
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
          mode={helpMode}
          onMode={setHelpMode}
          actions={{
            memory: helpAction(memory),
            tuning: helpAction(tuning),
          }}
          onPlay={(mode) => {
            closeHelp();
            setTab(mode);
          }}
          onClose={closeHelp}
          onOpenAbout={setPanel}
        />
      )}
      {(panel === 'privacy' || panel === 'terms' || panel === 'licences') && (
        <AboutSheet
          page={panel}
          onOpen={setPanel}
          onClose={() => setPanel('help')}
        />
      )}
      {panel === 'delete' && (
        <DeleteData
          loggedIn={init.loggedIn}
          subreddit={init.subreddit}
          onDeleted={onDeleted}
          onClose={() => setPanel('help')}
        />
      )}
    </div>
  );
};
