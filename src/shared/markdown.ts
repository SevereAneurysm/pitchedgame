// Reads the simple Markdown in PRIVACY.md and TERMS.md, so the game shows the same text as GitHub.
// Only what those two files use: headings, "- " lists, **bold**, and one line per paragraph.

export type Block = {
  kind: 'title' | 'heading' | 'item' | 'text';
  text: string;
};

const PREFIXES = [
  ['# ', 'title'],
  ['## ', 'heading'],
  ['- ', 'item'],
] as const;

export const parseMarkdown = (markdown: string): Block[] =>
  markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => {
      for (const [prefix, kind] of PREFIXES)
        if (line.startsWith(prefix))
          return { kind, text: line.slice(prefix.length) };
      return { kind: 'text', text: line };
    });

/** Splits "a **b** c" into plain and bold parts: every second part is bold. */
export const boldParts = (text: string): string[] => text.split('**');
