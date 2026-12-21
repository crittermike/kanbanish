import { useState, useEffect, useCallback, useRef } from 'react';
import { Clipboard, Download, FileText, AlignLeft, Grid, Code } from 'react-feather';
import { useBoardContext, DEFAULT_BOARD_TITLE } from '../../context/BoardContext';
import { useNotification } from '../../context/NotificationContext';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { copyText } from '../../utils/clipboard';
import { sortColumnEntries } from '../../utils/columnOrder';
import { sortCommentsByTime } from '../../utils/commentOrder';
import { filterVisibleInteractionData } from '../../utils/retrospectiveModeUtils';
import { shouldObfuscateCards, WORKFLOW_PHASES } from '../../utils/workflowUtils';

const INTERACTIONS_REVEALED_PHASES = [
  WORKFLOW_PHASES.RESULTS,
  WORKFLOW_PHASES.POLL,
  WORKFLOW_PHASES.POLL_RESULTS
];

const FORMAT_OPTIONS = [
  { value: 'markdown', label: 'Markdown', icon: FileText, ext: '.md' },
  { value: 'plaintext', label: 'Plain Text', icon: AlignLeft, ext: '.txt' },
  { value: 'csv', label: 'CSV', icon: Grid, ext: '.csv' },
  { value: 'json', label: 'JSON', icon: Code, ext: '.json' },
];

const formatVotes = votes => `(${votes} ${Math.abs(votes) === 1 ? 'vote' : 'votes'})`;

const ExportBoardModal = ({ isOpen, onClose }) => {
  const [format, setFormat] = useState('markdown');
  const [exportedContent, setExportedContent] = useState('');
  const {
    boardTitle, columns, columnOrder, user, workflowPhase, retrospectiveMode, sortByVotes, getHealthCheckStats, getPollStats
  } = useBoardContext();
  const { showNotification } = useNotification();
  const modalRef = useRef(null);
  useFocusTrap(modalRef, isOpen, { onClose });

  /**
   * Get a normalized structure of the board data for export
   * @returns {object} Normalized board data with sorted columns, groups, and cards
   */
  const getBoardStructure = useCallback(() => {
    const boardData = {
      title: boardTitle || DEFAULT_BOARD_TITLE,
      columns: []
    };

    if (!columns || Object.keys(columns).length === 0) {
      return boardData;
    }

    // Sort columns in the same order as displayed on the board
    const sortedColumns = sortColumnEntries(columns, columnOrder);

    // While cards are hidden (Add step), leave out cards the current user didn't create
    const hideOthersCards = shouldObfuscateCards(workflowPhase, retrospectiveMode);
    const isCardHidden = card => hideOthersCards && card.createdBy !== user?.uid && !card.carriedOver;

    // Until Discuss, export only the current user's own votes, comments and reactions, like the board shows
    const hideOthersInteractions = retrospectiveMode && !INTERACTIONS_REVEALED_PHASES.includes(workflowPhase);
    const withVisibleInteractions = item => {
      const visible = filterVisibleInteractionData(item, user?.uid, hideOthersInteractions);
      if (!hideOthersInteractions || !visible) {
        return visible;
      }
      // Keep the sign of the user's own vote so a downvote exports as -1
      return { ...visible, votes: (user?.uid && item.voters?.[user.uid]) || 0 };
    };

    // Order items like the board: by visible votes when sorting by votes, otherwise by creation time
    // While others' votes are hidden the board ranks by the size of the user's own vote (see getVisibleVotes)
    const sortVotes = item => (hideOthersInteractions ? Math.abs(item.votes || 0) : item.votes || 0);
    const byVotes = (a, b) => sortVotes(b) - sortVotes(a);
    const newestFirst = (a, b) => (b.created || 0) - (a.created || 0);
    const oldestFirst = (a, b) => (a.created || 0) - (b.created || 0);
    const itemOrder = sortByVotes ? byVotes : newestFirst;
    const groupCardOrder = sortByVotes ? byVotes : oldestFirst;

    // Process each column
    sortedColumns.forEach(([_columnId, column]) => {
      if (!column) {
        return;
      }

      const processedColumn = {
        title: column.title || 'Untitled Column',
        cards: []
      };

      // Process groups first, then ungrouped cards
      const processedGroups = [];
      const ungroupedCards = [];

      // Process groups
      if (column.groups) {
        const sortedGroups = Object.values(column.groups)
          .filter(rawGroup => rawGroup && rawGroup.cardIds)
          .map(withVisibleInteractions)
          .sort(itemOrder);
        sortedGroups.forEach(group => {
          if (hideOthersCards && !group.cardIds.some(cardId => {
            const card = column.cards?.[cardId];
            return card && !isCardHidden(card);
          })) {
            return;
          }

          // Group name, votes, comments and reactions can describe hidden cards, including ones
          // since moved out of the group, so leave them out for every group while cards are hidden
          const redactGroup = hideOthersCards;

          const processedGroup = {
            name: redactGroup ? 'Unnamed Group' : group.name,
            votes: redactGroup ? 0 : group.votes || 0,
            comments: [],
            reactions: [],
            cards: []
          };

          // Process group comments
          if (!redactGroup && group.comments && Object.keys(group.comments).length > 0) {
            sortCommentsByTime(group.comments).forEach(([_commentId, comment]) => {
              if (comment && comment.content) {
                processedGroup.comments.push(comment.content);
              }
            });
          }

          // Process group reactions
          if (!redactGroup && group.reactions && Object.keys(group.reactions).length > 0) {
            const validReactions = Object.entries(group.reactions)
              .filter(([_emoji, reactionData]) => (reactionData?.count || 0) > 0);

            validReactions.forEach(([emoji, reactionData]) => {
              if (emoji) {
                const count = reactionData?.count || 0;
                processedGroup.reactions.push({ emoji, count });
              }
            });
          }

          // Process cards in this group
          const groupCards = group.cardIds
            .map(cardId => withVisibleInteractions(column.cards?.[cardId]))
            .filter(Boolean)
            .sort(groupCardOrder);
          groupCards.forEach(card => {
            if (!isCardHidden(card)) {
              const processedCard = {
                content: card.content,
                votes: card.votes || 0,
                color: card.color || null,
                tags: card.tags || [],
                comments: [],
                reactions: []
              };

              // Process comments
              if (card.comments && Object.keys(card.comments).length > 0) {
                sortCommentsByTime(card.comments).forEach(([_commentId, comment]) => {
                  if (comment && comment.content) {
                    processedCard.comments.push(comment.content);
                  }
                });
              }

              // Process reactions
              if (card.reactions && Object.keys(card.reactions).length > 0) {
                const validReactions = Object.entries(card.reactions)
                  .filter(([_emoji, reactionData]) => (reactionData?.count || 0) > 0);

                validReactions.forEach(([emoji, reactionData]) => {
                  if (emoji) {
                    const count = reactionData?.count || 0;
                    processedCard.reactions.push({ emoji, count });
                  }
                });
              }

              processedGroup.cards.push(processedCard);
            }
          });

          processedGroups.push(processedGroup);
        });
      }

      // Process ungrouped cards
      if (column.cards) {
        const sortedCards = Object.values(column.cards)
          .filter(Boolean)
          .map(withVisibleInteractions)
          .sort(itemOrder);
        sortedCards.forEach(card => {
          // Only include cards that are not in any group
          if (!card.groupId && !isCardHidden(card)) {
            const processedCard = {
              content: card.content,
              votes: card.votes || 0,
              color: card.color || null,
              tags: card.tags || [],
              comments: [],
              reactions: []
            };

            // Process comments
            if (card.comments && Object.keys(card.comments).length > 0) {
              sortCommentsByTime(card.comments).forEach(([_commentId, comment]) => {
                if (comment && comment.content) {
                  processedCard.comments.push(comment.content);
                }
              });
            }

            // Process reactions
            if (card.reactions && Object.keys(card.reactions).length > 0) {
              const validReactions = Object.entries(card.reactions)
                .filter(([_emoji, reactionData]) => (reactionData?.count || 0) > 0);

              validReactions.forEach(([emoji, reactionData]) => {
                if (emoji) {
                  const count = reactionData?.count || 0;
                  processedCard.reactions.push({ emoji, count });
                }
              });
            }

            ungroupedCards.push(processedCard);
          }
        });
      }

      // Store both groups and ungrouped cards
      processedColumn.groups = processedGroups;
      processedColumn.cards = ungroupedCards;

      boardData.columns.push(processedColumn);
    });

    return boardData;
  }, [columns, columnOrder, boardTitle, user, workflowPhase, retrospectiveMode, sortByVotes]);

  /**
   * Aggregate health check and poll results (never individual ratings)
   * @returns {{ healthCheck: Array, poll: object|null }} Answered questions and the poll, if answered
   */
  const getRatingsSummary = useCallback(() => {
    const healthCheck = (getHealthCheckStats?.() || [])
      .filter(question => question.totalVotes > 0)
      .map(question => ({
        id: question.id,
        label: question.label,
        average: roundAverage(question.average),
        responses: question.totalVotes
      }));
    const pollStats = getPollStats?.();
    const poll = pollStats?.totalVotes > 0
      ? { average: roundAverage(pollStats.average), responses: pollStats.totalVotes }
      : null;
    return { healthCheck, poll };
  }, [getHealthCheckStats, getPollStats]);

  /**
   * Health check and poll sections shared by the Markdown and plain text exports
   * @param {Function} heading - Formats a section heading
   * @returns {string} The sections, or '' when nothing has been answered
   */
  const formatRatingsSections = useCallback(heading => {
    const { healthCheck, poll } = getRatingsSummary();
    let text = '';
    if (healthCheck.length > 0) {
      text += heading('Health check');
      healthCheck.forEach(question => {
        text += `- ${question.label}: ${formatRating(question)}\n`;
      });
      text += '\n';
    }
    if (poll) {
      text += `${heading('Poll')}Poll: ${formatRating(poll)}\n\n`;
    }
    return text;
  }, [getRatingsSummary]);

  const generateMarkdownExport = useCallback(() => {
    const boardData = getBoardStructure();
    const ratings = formatRatingsSections(title => `## ${title}\n\n`);
    let markdown = `# ${boardData.title}\n\n`;

    if (boardData.columns.length === 0) {
      return ratings ? `${markdown}No columns found.\n\n${ratings}` : `${markdown}No columns found.`;
    }

    boardData.columns.forEach(column => {
      markdown += `## ${column.title}\n\n`;

      // Export groups first
      if (column.groups && column.groups.length > 0) {
        column.groups.forEach(group => {
          // Group heading with vote count
          const groupVoteCount = group.votes;
          markdown += `### 📁 ${group.name} ${groupVoteCount ? formatVotes(groupVoteCount) : ''}\n\n`;

          // Group comments
          if (group.comments.length > 0) {
            markdown += '**Group Comments:**\n';
            group.comments.forEach(comment => {
              markdown += `${indentedListItem('- ', comment)}\n`;
            });
            markdown += '\n';
          }

          // Group reactions
          if (group.reactions.length > 0) {
            markdown += '**Group Reactions:** ';
            group.reactions.forEach((reaction, index, array) => {
              markdown += `${reaction.emoji} (${reaction.count})${index < array.length - 1 ? ', ' : ''}`;
            });
            markdown += '\n\n';
          }

          // Cards within the group as list items
          group.cards.forEach(card => {
            const voteCount = card.votes;
            const tagsStr = card.tags && card.tags.length > 0 ? ` [${card.tags.join('] [')}]` : '';
            // Bold only the first line so `**` never spans a line break
            const [firstLine, moreLines] = splitLines(card.content);
            // Trim so the bold never ends in whitespace, which Markdown won't close
            const cardItem = [`**${firstLine.trim()}** ${voteCount ? formatVotes(voteCount) : ''}${tagsStr}`, ...moreLines].join('\n');
            markdown += `${indentedListItem('- ', cardItem)}\n`;

            // Comments - indented under the list item
            if (card.comments.length > 0) {
              markdown += '  - **Comments:**\n';
              card.comments.forEach(comment => {
                markdown += `${indentedListItem('    - ', comment)}\n`;
              });
            }

            // Reactions - indented under the list item
            if (card.reactions.length > 0) {
              markdown += '  - **Reactions:** ';
              card.reactions.forEach((reaction, index, array) => {
                markdown += `${reaction.emoji} (${reaction.count})${index < array.length - 1 ? ', ' : ''}`;
              });
              markdown += '\n';
            }

            markdown += '\n';
          });

          markdown += '\n';
        });
      }

      // Export ungrouped cards
      column.cards.forEach(card => {
        // Card content as heading with vote count
        const voteCount = card.votes;
        const tagsStr = card.tags && card.tags.length > 0 ? ` [${card.tags.join('] [')}]` : '';

        // The first line is the heading; any further lines follow as body text
        const [firstLine, moreLines] = splitLines(card.content);
        markdown += `### ${firstLine} ${voteCount ? formatVotes(voteCount) : ''}${tagsStr}\n\n`;
        if (moreLines.length > 0) {
          markdown += `${moreLines.join('\n')}\n\n`;
        }

        // Comments
        if (card.comments.length > 0) {
          markdown += '**Comments:**\n\n';
          card.comments.forEach(comment => {
            markdown += `${indentedListItem('- ', comment)}\n`;
          });
          markdown += '\n';
        }

        // Reactions
        if (card.reactions.length > 0) {
          markdown += '**Reactions:** ';
          card.reactions.forEach((reaction, index, array) => {
            markdown += `${reaction.emoji} (${reaction.count})${index < array.length - 1 ? ', ' : ''}`;
          });
          markdown += '\n\n';
        }
      });

      markdown += '\n';
    });

    return markdown + ratings;
  }, [getBoardStructure, formatRatingsSections]);

  const generatePlainTextExport = useCallback(() => {
    const boardData = getBoardStructure();
    let text = `${boardData.title}\n\n`;
    const ratings = formatRatingsSections(title => `${title}\n${'='.repeat(title.length)}\n\n`);

    if (boardData.columns.length === 0) {
      return ratings ? `${text}No columns found.\n\n${ratings}` : `${text}No columns found.`;
    }

    boardData.columns.forEach(column => {
      const title = column.title;
      text += `${title}\n${'='.repeat(title.length)}\n\n`;

      // Export groups first
      if (column.groups && column.groups.length > 0) {
        column.groups.forEach(group => {
          // Group heading with vote count
          const groupVoteCount = group.votes;
          const groupTitle = `📁 ${group.name} ${groupVoteCount ? formatVotes(groupVoteCount) : ''}`;
          text += `${groupTitle}\n${'-'.repeat(groupTitle.length)}\n\n`;

          // Group comments
          if (group.comments.length > 0) {
            text += 'Group Comments:\n';
            group.comments.forEach(comment => {
              text += `- ${comment}\n`;
            });
            text += '\n';
          }

          // Group reactions
          if (group.reactions.length > 0) {
            text += 'Group Reactions: ';
            group.reactions.forEach((reaction, index, array) => {
              text += `${reaction.emoji} (${reaction.count})${index < array.length - 1 ? ', ' : ''}`;
            });
            text += '\n\n';
          }

          // Cards within the group
          group.cards.forEach(card => {
            const voteCount = card.votes;
            const tagsStr = card.tags && card.tags.length > 0 ? ` (tags: ${card.tags.join(', ')})` : '';
            // Votes and tags go on the first line; further lines stay indented under the bullet
            const [firstLine, moreLines] = splitLines(card.content);
            const cardItem = [`${firstLine} ${voteCount ? formatVotes(voteCount) : ''}${tagsStr}`, ...moreLines].join('\n');
            text += `${indentedListItem('  • ', cardItem)}\n`;

            // Comments
            if (card.comments.length > 0) {
              text += '    Comments:\n';
              card.comments.forEach(comment => {
                text += `    - ${comment}\n`;
              });
            }

            // Reactions
            if (card.reactions.length > 0) {
              text += '    Reactions: ';
              card.reactions.forEach((reaction, index, array) => {
                text += `${reaction.emoji} (${reaction.count})${index < array.length - 1 ? ', ' : ''}`;
              });
              text += '\n';
            }

            text += '\n';
          });

          text += '\n';
        });
      }

      // Export ungrouped cards
      column.cards.forEach(card => {
        // Card content as heading with vote count
        const voteCount = card.votes;
        const tagsStr = card.tags && card.tags.length > 0 ? ` (tags: ${card.tags.join(', ')})` : '';
        // The first line is the underlined heading; any further lines follow below it
        const [firstLine, moreLines] = splitLines(card.content);
        text += `${firstLine} ${voteCount ? formatVotes(voteCount) : ''}${tagsStr}\n${'-'.repeat(firstLine.length)}\n\n`;
        if (moreLines.length > 0) {
          text += `${moreLines.join('\n')}\n\n`;
        }

        // Comments
        if (card.comments.length > 0) {
          text += 'Comments:\n';
          card.comments.forEach(comment => {
            text += `- ${comment}\n`;
          });
          text += '\n';
        }

        // Reactions
        if (card.reactions.length > 0) {
          text += 'Reactions: ';
          card.reactions.forEach((reaction, index, array) => {
            text += `${reaction.emoji} (${reaction.count})${index < array.length - 1 ? ', ' : ''}`;
          });
          text += '\n\n';
        }
      });

      text += '\n';
    });

    return text + ratings;
  }, [getBoardStructure, formatRatingsSections]);

  const generateCsvExport = useCallback(() => {
    const boardData = getBoardStructure();
    const rows = [];

    // CSV header
    rows.push(['Column', 'Group', 'Card', 'Votes', 'Tags', 'Comments', 'Reactions']);

    if (boardData.columns.length === 0) {
      return rows.map(row => row.map(escapeCsvField).join(',')).join('\n');
    }

    boardData.columns.forEach(column => {
      // Export grouped cards
      if (column.groups && column.groups.length > 0) {
        column.groups.forEach(group => {
          // Add group row itself if it has votes/comments/reactions
          if (group.votes || group.comments.length > 0 || group.reactions.length > 0) {
            rows.push([
              column.title,
              group.name,
              '',
              Number(group.votes),
              '',
              group.comments.join('; '),
              group.reactions.map(r => `${r.emoji} (${r.count})`).join(', ')
            ]);
          }

          // Add each card in the group
          group.cards.forEach(card => {
            rows.push([
              column.title,
              group.name,
              card.content,
              Number(card.votes),
              (card.tags || []).join(', '),
              card.comments.join('; '),
              card.reactions.map(r => `${r.emoji} (${r.count})`).join(', ')
            ]);
          });
        });
      }

      // Export ungrouped cards
      column.cards.forEach(card => {
        rows.push([
          column.title,
          '',
          card.content,
          Number(card.votes),
          (card.tags || []).join(', '),
          card.comments.join('; '),
          card.reactions.map(r => `${r.emoji} (${r.count})`).join(', ')
        ]);
      });
    });

    return rows.map(row => row.map(escapeCsvField).join(',')).join('\n');
  }, [getBoardStructure]);

  const generateJsonExport = useCallback(() => {
    const boardData = getBoardStructure();
    const { healthCheck, poll } = getRatingsSummary();
    if (healthCheck.length > 0) {
      boardData.healthCheck = healthCheck;
    }
    if (poll) {
      boardData.poll = poll;
    }
    return JSON.stringify(boardData, null, 2);
  }, [getBoardStructure, getRatingsSummary]);

  // Generate export content when modal is opened or format changes
  useEffect(() => {
    if (isOpen) {
      try {
        const generators = {
          markdown: generateMarkdownExport,
          plaintext: generatePlainTextExport,
          csv: generateCsvExport,
          json: generateJsonExport,
        };
        const generator = generators[format];
        setExportedContent(generator ? generator() : generateMarkdownExport());
      } catch {
        // Error generating export - silent fallback
        setExportedContent('Error generating export. Please try again.');
      }
    }
  }, [isOpen, format, columns, boardTitle, generateMarkdownExport, generatePlainTextExport, generateCsvExport, generateJsonExport]);

  /**
   * Note on column ordering and card grouping:
   *
   * We rely on the natural ordering of column IDs to determine export order.
   * When columns are created via templates or manually, they receive IDs with
   * alphabetical prefixes (a_, b_, c_, etc.) to ensure consistent ordering.
   *
   * Within a column, groups and ungrouped cards follow the board's sort: by the
   * votes the exporting user can see when sorting by votes, otherwise newest
   * first. Cards in a group follow the group's sort (votes, otherwise oldest
   * first), and comments are exported oldest first.
   *
   * For card grouping, the export respects the grouping structure by:
   * 1. Exporting all card groups first within each column
   * 2. Then exporting any ungrouped individual cards
   * 3. Groups are identified by the 📁 emoji prefix in the export
   * 4. Cards within groups are indented/nested under the group heading
   *
   * This approach ensures that the export order matches what users see on the board
   * and preserves the organizational structure created through card grouping.
   */

  const copyToClipboard = () => {
    copyText(exportedContent)
      .then(() => {
        showNotification('Copied to clipboard');
        onClose();
      })
      .catch(() => {
        showNotification('Couldn\'t copy to the clipboard — use Download instead');
      });
  };

  const downloadFile = () => {
    const formatOption = FORMAT_OPTIONS.find(f => f.value === format);
    const ext = formatOption ? formatOption.ext : '.txt';
    const title = toFilenameSlug(boardTitle) || toFilenameSlug(DEFAULT_BOARD_TITLE);
    const filename = `${title}${ext}`;

    const mimeTypes = {
      markdown: 'text/markdown',
      plaintext: 'text/plain',
      csv: 'text/csv',
      json: 'application/json',
    };

    const blob = new Blob([exportedContent], { type: mimeTypes[format] || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!isOpen) {
    return null;
  }

  return (
    <div className="modal-overlay" onClick={onClose} role="presentation">
      <div ref={modalRef} className="modal-container export-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="export-board-title">
        <div className="modal-header">
          <h2 id="export-board-title">Export Board</h2>
          <button className="close-button" onClick={onClose} aria-label="Close">&times;</button>
        </div>
        <div className="modal-body">
          <div className="format-selector" role="radiogroup" aria-label="Format">
            {FORMAT_OPTIONS.map(opt => {
              const Icon = opt.icon;
              return (
                <div className="format-option" key={opt.value}>
                  <label className={`format-label ${format === opt.value ? 'selected' : ''}`}>
                    <input
                      type="radio"
                      name="export-format"
                      value={opt.value}
                      checked={format === opt.value}
                      onChange={() => setFormat(opt.value)}
                      className="format-radio"
                    />
                    <Icon size={16} className="format-icon" />
                    <span className="format-name">{opt.label}</span>
                  </label>
                </div>
              );
            })}
          </div>
          <div className="export-preview">
            <textarea
              readOnly
              value={exportedContent}
              className="export-content"
              aria-label="Export preview"
            />
          </div>
        </div>
        <div className="modal-footer">
          <button
            className="primary-button"
            onClick={copyToClipboard}
          >
            <Clipboard size={16} />
            Copy to Clipboard
          </button>
          <button
            className="primary-button export-download-button"
            onClick={downloadFile}
          >
            <Download size={16} />
            Download File
          </button>
          <button
            className="secondary-button"
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

function toFilenameSlug(title) {
  const slug = (title || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return /[\p{L}\p{N}]/u.test(slug) ? slug : '';
}

function roundAverage(average) {
  return Math.round(average * 10) / 10;
}

/** e.g. `4.2 / 5 (6 responses)` */
function formatRating({ average, responses }) {
  return `${average.toFixed(1)} / 5 (${responses} ${responses === 1 ? 'response' : 'responses'})`;
}

/**
 * Split card or comment text into its first line and the remaining lines,
 * dropping blank lines at the start and end.
 */
function splitLines(text) {
  const lines = String(text ?? '').split(/\r\n|\r|\n/);
  while (lines.length > 1 && lines[0].trim() === '') {
    lines.shift();
  }
  while (lines.length > 1 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  const [first, ...rest] = lines;
  return [first, rest];
}

/**
 * List item whose continuation lines are indented under the text after the bullet,
 * so multi-line text stays inside the item.
 */
function indentedListItem(bullet, text) {
  const [first, rest] = splitLines(text);
  const indent = ' '.repeat(bullet.length);
  return [`${bullet}${first}`, ...rest.map(line => (line.trim() ? `${indent}${line}` : ''))].join('\n');
}

// Includes full-width variants, which some locales also treat as formula starts
const FORMULA_PREFIX = /^[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/;

// Spreadsheets importing with `;` or Tab as the separator start a new cell
// after it and a new row after a line break, so each of these segments is checked
const SEGMENT_SEPARATOR = /([;\t\r\n])/;

function neutralizeFormula(segment) {
  // Leading quotes open a quoted cell under `;` parsing and leading spaces are
  // trimmed by some imports; the formula follows them
  const [, lead, rest] = segment.match(/^([" ]*)([\s\S]*)$/);
  return FORMULA_PREFIX.test(rest) ? `${lead}'${rest}` : segment;
}

/**
 * Escape a CSV field value, wrapping in quotes if it contains
 * commas, quotes, or line breaks. Values that a spreadsheet would run as a
 * formula get a leading apostrophe so they show as text (OWASP CSV Injection).
 * Text after each `;`, Tab and line break is checked too, since spreadsheets
 * importing with `;` or Tab as the separator split the field there.
 */
function escapeCsvField(value) {
  if (value == null) {
    return '';
  }
  // Numbers such as negative vote counts are ours, not user text
  if (typeof value === 'number') {
    return String(value);
  }
  const parts = String(value).split(SEGMENT_SEPARATOR);
  const str = parts
    .map((part, i) => {
      if (i % 2) {
        return part;
      }
      // A leading Tab is itself a formula prefix for a comma-separated import
      if (i === 0 && part === '' && parts[1] === '\t') {
        return "'";
      }
      return neutralizeFormula(part);
    })
    .join('');
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export default ExportBoardModal;
