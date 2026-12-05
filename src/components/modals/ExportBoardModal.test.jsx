import { render, screen, fireEvent } from '@testing-library/react';
import { vi, describe, test, expect, beforeEach } from 'vitest';
import ExportBoardModal from './ExportBoardModal';

let boardContext = { boardTitle: 'Test Board', columns: {} };

vi.mock('../../context/BoardContext', () => ({
  DEFAULT_BOARD_TITLE: 'Untitled Board',
  useBoardContext: () => boardContext
}));

vi.mock('../../context/NotificationContext', () => ({
  useNotification: () => ({ showNotification: vi.fn() })
}));

const HEADER = 'Column,Group,Card,Votes,Tags,Comments,Reactions';

const renderCsv = () => {
  render(<ExportBoardModal isOpen={true} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('radio', { name: /CSV/ }));
  return screen.getByRole('textbox').value;
};

describe('ExportBoardModal CSV export', () => {
  beforeEach(() => {
    boardContext = { boardTitle: 'Test Board', columns: {} };
  });

  test('exports only the header row for an empty board', () => {
    expect(renderCsv()).toBe(HEADER);
  });

  test('exports grouped cards before ungrouped cards, with columns in ID order', () => {
    boardContext.columns = {
      b_second: {
        title: 'Second',
        cards: {
          card3: { content: 'Third card', votes: 0 }
        }
      },
      a_first: {
        title: 'First',
        cards: {
          loose: { content: 'Loose card', votes: 1 },
          grouped: { content: 'Grouped card', votes: 2, groupId: 'g1' }
        },
        groups: {
          g1: { name: 'Theme', cardIds: ['grouped'] }
        }
      }
    };

    expect(renderCsv().split('\n')).toEqual([
      HEADER,
      'First,Theme,Grouped card,2,,,',
      'First,,Loose card,1,,,',
      'Second,,Third card,0,,,'
    ]);
  });

  test('quotes and escapes fields containing commas, double quotes and newlines', () => {
    boardContext.columns = {
      a_col: {
        title: 'Col',
        cards: {
          c1: { content: 'Hello, "world"\nnext line', votes: 0 }
        }
      }
    };

    expect(renderCsv()).toBe(`${HEADER}\nCol,,"Hello, ""world""\nnext line",0,,,`);
  });
});
