// Reporting a problem, the privacy policy, the terms, deleting your data, and the licences of what
// Pitched is built with.

import { useEffect, useState } from 'react';
import { navigateTo } from '@devvit/web/client';
import privacy from '../../../PRIVACY.md?raw';
import terms from '../../../TERMS.md?raw';
import { boldParts, parseMarkdown, type Block } from '../../shared/markdown';
import { REPORT_URL } from '../../shared/support';
import { Sheet } from './bits';

export type AboutPage = 'privacy' | 'terms' | 'licences' | 'delete';

const PAGES: { key: AboutPage; label: string }[] = [
  { key: 'privacy', label: 'Privacy policy' },
  { key: 'terms', label: 'Terms' },
  { key: 'licences', label: 'Licences' },
  { key: 'delete', label: 'Delete my data' },
];

/** Opens a message to the moderators of the support subreddit. */
export const ReportButton = () => (
  <button
    type="button"
    className="underline py-2"
    onClick={() => navigateTo(REPORT_URL)}
  >
    Report a problem
  </button>
);

export const AboutLinks = ({
  onOpen,
}: {
  onOpen: (page: AboutPage) => void;
}) => (
  <div className="muted text-sm flex flex-wrap gap-x-4">
    <ReportButton />
    {PAGES.map((page) => (
      <button
        key={page.key}
        type="button"
        className="underline py-2"
        onClick={() => onOpen(page.key)}
      >
        {page.label}
      </button>
    ))}
  </div>
);

export const AboutSheet = ({
  page,
  onOpen,
  onClose,
}: {
  page: Exclude<AboutPage, 'delete'>;
  onOpen: (page: AboutPage) => void;
  onClose: () => void;
}) => {
  if (page === 'licences') return <Licences onClose={onClose} />;
  const blocks = parseMarkdown(page === 'privacy' ? privacy : terms);
  return (
    <Sheet
      title={blocks.find((b) => b.kind === 'title')?.text ?? 'Pitched'}
      onClose={onClose}
    >
      <div className="flex flex-col gap-2.5 text-[0.95rem] leading-relaxed break-words">
        {blocks.map((block, i) => (
          <BlockView key={i} block={block} />
        ))}
        <div className="muted text-sm flex flex-wrap gap-x-4">
          <ReportButton />
          {page === 'privacy' && (
            <button
              type="button"
              className="underline py-2"
              onClick={() => onOpen('delete')}
            >
              Delete my data
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
};

const BlockView = ({ block }: { block: Block }) => {
  const text = boldParts(block.text).map((part, i) =>
    i % 2 === 1 ? <strong key={i}>{part}</strong> : part
  );
  if (block.kind === 'title') return null; // The sheet shows it.
  if (block.kind === 'heading')
    return <h3 className="display text-lg mt-2">{text}</h3>;
  if (block.kind === 'item')
    return (
      <p className="flex gap-2">
        <span aria-hidden="true">•</span>
        <span className="min-w-0">{text}</span>
      </p>
    );
  return <p>{text}</p>;
};

type Licence = {
  name: string;
  version: string;
  identifier?: string;
  text?: string;
};

const isLicences = (value: unknown): value is Licence[] =>
  Array.isArray(value) && value.every((v) => typeof v?.name === 'string');

/** Made by the build (see vite.config.ts), so it always matches what the game contains. */
const loadLicences = async (): Promise<Licence[]> => {
  const response = await fetch('licenses.json');
  const data: unknown = await response.json();
  if (!response.ok || !isLicences(data)) throw new Error('Unexpected response');
  return data;
};

const Licences = ({ onClose }: { onClose: () => void }) => {
  const [licences, setLicences] = useState<Licence[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    loadLicences()
      .then(setLicences)
      .catch(() => setFailed(true));
  }, []);

  return (
    <Sheet title="Licences" onClose={onClose}>
      <p className="muted text-sm mb-2">
        Pitched is made with these open-source libraries and fonts. Tap one to
        read its licence.
      </p>
      {failed && (
        <p className="text-sm">
          The list couldn’t load. Close this and try again.
        </p>
      )}
      {!licences && !failed && <p className="muted text-sm">Loading…</p>}
      {licences?.map((l) => (
        <details key={`${l.name}@${l.version}`} className="text-sm">
          <summary className="py-2 cursor-pointer break-words">
            {l.name} {l.version} <span className="muted">{l.identifier}</span>
          </summary>
          <p className="muted text-xs whitespace-pre-wrap break-words pb-3">
            {l.text}
          </p>
        </details>
      ))}
    </Sheet>
  );
};
