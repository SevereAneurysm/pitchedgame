import { useRef, useState, type ReactNode } from 'react';
import {
  formatPercent,
  gradeAttempt,
  showsGuideNote,
  showsKeyLabels,
  type Grade,
  type Settings,
} from '../../shared/game';
import type { Melody } from '../../shared/melody';
import { Aids } from '../components/Aids';
import { Keyboard } from '../components/Keyboard';
import { PracticeHeader, SettingsLine, Slots } from '../components/bits';
import { usePlayback } from '../hooks/usePlayback';
import { playKey, unlockAudio } from '../lib/audio';
import { spellerFor } from '../lib/spelling';

type PracticeMemoryProps = {
  melody: Melody;
  settings: Settings;
  openSettings: () => void;
  /** Whether key presses should reach this screen. */
  active: boolean;
  onClose: () => void;
};

/**
 * The day's melody again, as often as you like. It's all worked out here in the browser and never
 * sent, so it can't touch a score, streak or leaderboard.
 */
export const PracticeMemory = ({
  melody,
  settings,
  openSettings,
  active,
  onClose,
}: PracticeMemoryProps) => {
  const playback = usePlayback();
  const [playing, setPlaying] = useState(false);
  const [played, setPlayed] = useState<number[]>([]);
  const [grade, setGrade] = useState<Grade | null>(null);
  // Quick key presses can arrive before the screen redraws.
  const latest = useRef<number[]>([]);
  const targets = melody.notes.map((n) => n.midi);
  const speller = spellerFor(melody);

  const listen = async () => {
    await unlockAudio();
    await playback.play(melody, { chord: true, light: settings.highlights });
  };

  const start = () => {
    playback.stop();
    latest.current = [];
    setPlayed([]);
    setGrade(null);
    setPlaying(true);
  };

  const listenAgain = () => {
    setPlaying(false);
    setGrade(null);
    void listen();
  };

  const onPress = (midi: number) => {
    void unlockAudio().then(() => playKey(midi));
    if (!playing || latest.current.length >= targets.length) return;
    latest.current = [...latest.current, midi];
    setPlayed(latest.current);
    if (latest.current.length === targets.length) {
      setGrade(gradeAttempt(targets, latest.current));
      setPlaying(false);
    }
  };

  let body: ReactNode;
  if (grade) {
    body = (
      <>
        <Slots count={grade.marks.length} marks={grade.marks} large />
        <p className="text-lg">
          {grade.mistakes === 0
            ? 'Perfect!'
            : `${formatPercent(grade.accuracy)} accuracy`}
        </p>
        <div className="flex gap-2">
          <button type="button" className="btn btn-quiet" onClick={listenAgain}>
            Listen again
          </button>
          <button type="button" className="btn btn-primary" onClick={start}>
            Try again
          </button>
        </div>
      </>
    );
  } else if (playing) {
    body = (
      <>
        <p className="display text-2xl">Your turn</p>
        <Slots count={targets.length} filled={played.length} />
        <button type="button" className="btn btn-quiet" onClick={listenAgain}>
          Listen again
        </button>
      </>
    );
  } else {
    body = (
      <>
        <Aids
          melody={melody}
          settings={settings}
          playing={playback.playing}
          active={playback.active}
          speller={speller}
        />
        {!playback.playing && (
          <SettingsLine settings={settings} onOpen={openSettings} practice />
        )}
        <div className="flex gap-2">
          <button
            type="button"
            className="btn btn-quiet"
            disabled={playback.playing}
            onClick={() => void listen()}
          >
            Listen
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={playback.playing}
            onClick={start}
          >
            Play it back
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="screen">
        <PracticeHeader onClose={onClose} />
        <div className="w-full max-w-md flex-1 flex flex-col items-center justify-center gap-4 text-center">
          {body}
        </div>
      </div>
      <Keyboard
        lights={settings.highlights ? playback.lights : undefined}
        labels={showsKeyLabels(settings)}
        speller={speller}
        guide={!grade && showsGuideNote(settings) ? (targets[0] ?? null) : null}
        enabled={!playback.playing && active}
        onPress={onPress}
      />
    </>
  );
};
