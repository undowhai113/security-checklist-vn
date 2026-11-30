import React from "react";

const TOKEN_RE = /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`)/g;

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const SafeMarkdownText: React.FC<{ text: string }> = ({ text }) => {
  if (!text) return null;

  const paragraphs = text.split(/\n+/).filter((p) => p.trim().length > 0);

  return (
    <>
      {paragraphs.map((paragraph, pIdx) => {
        const nodes: React.ReactNode[] = [];
        let lastIndex = 0;
        let match: RegExpExecArray | null;
        TOKEN_RE.lastIndex = 0;

        while ((match = TOKEN_RE.exec(paragraph)) !== null) {
          if (match.index > lastIndex) {
            nodes.push(paragraph.slice(lastIndex, match.index));
          }
          if (match[2] && match[3] && isSafeHttpUrl(match[3])) {
            nodes.push(
              <a
                key={`${pIdx}-a-${match.index}`}
                href={match[3]}
                target="_blank"
                rel="noopener noreferrer"
              >
                {match[2]}
              </a>
            );
          } else if (match[4]) {
            nodes.push(<strong key={`${pIdx}-b-${match.index}`}>{match[4]}</strong>);
          } else if (match[5]) {
            nodes.push(<code key={`${pIdx}-c-${match.index}`}>{match[5]}</code>);
          } else {
            nodes.push(match[0]);
          }
          lastIndex = TOKEN_RE.lastIndex;
        }

        if (lastIndex < paragraph.length) {
          nodes.push(paragraph.slice(lastIndex));
        }

        return (
          <p key={pIdx} style={pIdx === paragraphs.length - 1 ? { marginBottom: 0 } : undefined}>
            {nodes}
          </p>
        );
      })}
    </>
  );
};
