import React from 'react';

const URL_PATTERN = /(https?:\/\/[^\s)]+)/g;

/**
 * Renders chat message text with plain-text URLs turned into clickable links
 * and newlines preserved as <br/>. Chatbot replies can include URLs (e.g. the
 * PAGASA ENSO monitoring link in the El Niño/La Niña answer) that would
 * otherwise render as inert text the user has to copy-paste manually.
 */
export const renderMessageText = (text: string): React.ReactNode =>
  text.split('\n').map((line, lineIndex, lines) => {
    const parts = line.split(URL_PATTERN);
    return (
      <React.Fragment key={lineIndex}>
        {parts.map((part, partIndex) =>
          /^https?:\/\//.test(part) ? (
            <a key={partIndex} href={part} target="_blank" rel="noopener noreferrer">
              {part}
            </a>
          ) : (
            <React.Fragment key={partIndex}>{part}</React.Fragment>
          )
        )}
        {lineIndex < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
