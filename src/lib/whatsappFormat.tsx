import type { ReactNode } from 'react';

/**
 * Safely renders WhatsApp-formatted text (*bold*, _italic_, ~strikethrough~)
 * into React nodes without raw HTML injection.
 */
export function renderWhatsAppFormattedText(text: string): ReactNode {
  if (!text) return null;

  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const tokens: ReactNode[] = [];
    // Matches *bold*, _italic_, or ~strike~
    const pattern = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(line)) !== null) {
      if (match.index > lastIndex) {
        tokens.push(line.slice(lastIndex, match.index));
      }
      const raw = match[0];
      const inner = raw.slice(1, -1);
      if (raw.startsWith('*')) {
        tokens.push(
          <strong key={`${lineIdx}-${match.index}`} className="font-bold">
            {inner}
          </strong>
        );
      } else if (raw.startsWith('_')) {
        tokens.push(
          <em key={`${lineIdx}-${match.index}`} className="italic">
            {inner}
          </em>
        );
      } else if (raw.startsWith('~')) {
        tokens.push(
          <del key={`${lineIdx}-${match.index}`} className="line-through opacity-85">
            {inner}
          </del>
        );
      }
      lastIndex = match.index + raw.length;
    }

    if (lastIndex < line.length) {
      tokens.push(line.slice(lastIndex));
    }

    return (
      <span key={`line-${lineIdx}`}>
        {tokens.length > 0 ? tokens : '\u00A0'}
        {lineIdx < lines.length - 1 && <br />}
      </span>
    );
  });
}

export function formatFileSize(bytes?: number | null): string {
  const n = Number(bytes || 0);
  if (n <= 0) return '0 KB';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export const QUICK_REPLY_EMOJIS = [
  '👋', '🙏', '✅', '⚡', '📦', '💳', '🧾', '🚚',
  '🎉', '❤️', '👍', '📞', '📍', '⏰', '🔔', '💼',
  '📄', '🎥', '🖼️', '🎧', '😊', '🤝', '⭐', '🔥',
];
