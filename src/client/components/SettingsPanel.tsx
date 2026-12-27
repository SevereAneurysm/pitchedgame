import {
  isEarOnly,
  multiplier,
  type LabelMode,
  type Settings,
} from '../../shared/game';
import { Sheet } from './bits';

type SettingsPanelProps = {
  settings: Settings;
  onChange: (settings: Settings) => void;
  /** Why the difficulty switches can't change right now (key labels always can). */
  lockedReason: string | null;
  onClose: () => void;
};

type Switchable = 'highlights' | 'sheet' | 'names';

const SWITCHES: {
  key: Switchable;
  title: string;
  detail: string;
  bonus: string;
}[] = [
  {
    key: 'highlights',
    title: 'Key highlights',
    detail: 'Keys light up as the melody plays.',
    bonus: '+0.5x when off',
  },
  {
    key: 'sheet',
    title: 'Sheet music',
    detail: 'The melody is written on a staff as it plays.',
    bonus: '+0.3x when off',
  },
  {
    key: 'names',
    title: 'Note names',
    detail: 'The name of each note shows up as it plays.',
    bonus: '+0.2x when off',
  },
];

const LABEL_MODES: { value: LabelMode; text: string }[] = [
  { value: 'auto', text: 'Auto' },
  { value: 'on', text: 'On' },
  { value: 'off', text: 'Off' },
];

export const SettingsPanel = ({
  settings,
  onChange,
  lockedReason,
  onClose,
}: SettingsPanelProps) => {
  const locked = lockedReason !== null;
  const earOnly = isEarOnly(settings);
  const mult = multiplier(settings);

  return (
    <Sheet title="Settings" onClose={onClose}>
      <div className="flex items-baseline gap-2 mb-1">
        <span className="display text-4xl lamp">{mult.toFixed(1)}x</span>
        <span className="muted text-sm">multiplier, up to 2.0x</span>
      </div>
      <p className="muted text-sm mb-2">
        Turn off the aids to earn more points.
      </p>
      {locked && (
        <p
          className="text-sm mb-2 rounded-lg px-3 py-2"
          style={{ background: 'var(--ink-3)' }}
        >
          {lockedReason}
        </p>
      )}

      {SWITCHES.map((s) => (
        <div className="toggle-row" key={s.key}>
          <div>
            <div className="font-semibold">{s.title}</div>
            <div className="muted text-sm">
              {s.detail} {s.bonus}.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={settings[s.key]}
            aria-label={s.title}
            disabled={locked}
            onClick={() => onChange({ ...settings, [s.key]: !settings[s.key] })}
          />
        </div>
      ))}

      <div className="toggle-row">
        <div>
          <div className="font-semibold">Guide note</div>
          <div className="muted text-sm">
            With all three aids off, the first note is marked on the keyboard.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={earOnly && settings.guide}
          aria-label="Guide note"
          disabled={locked || !earOnly}
          onClick={() => onChange({ ...settings, guide: !settings.guide })}
        />
      </div>

      <div className="py-3">
        <div className="flex items-center justify-between gap-3 mb-1">
          <div className="font-semibold">Key labels</div>
          <div className="segmented" role="group" aria-label="Key labels">
            {LABEL_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                aria-pressed={settings.labels === m.value}
                onClick={() => onChange({ ...settings, labels: m.value })}
              >
                {m.text}
              </button>
            ))}
          </div>
        </div>
        <div className="muted text-sm">
          Auto shows them when highlights or note names are on. They don’t
          change your score.
        </div>
      </div>
    </Sheet>
  );
};
