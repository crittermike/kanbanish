import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import { sortColumnEntries } from '../utils/columnOrder';
import ColumnsContainer from './ColumnsContainer';

// Mock react-feather
vi.mock('react-feather', () => ({
  Plus: () => <div>plus-icon</div>
}));

// Mock Column component
vi.mock('./Column', () => ({
  default: (props) => (
    <div
      data-testid={`column-${props.columnId}`}
      data-collapsed={props.collapsed}
      data-first={props.isFirstColumn}
      data-last={props.isLastColumn}
      onClick={() => props.onToggleCollapse(props.columnId)}
      role="button"
    >
      {props.columnData.title}
      {props.onMoveColumn && (
        <button type="button" onClick={e => { e.stopPropagation(); props.onMoveColumn(props.columnId, 'right'); }}>
          move-right-{props.columnId}
        </button>
      )}
    </div>
  )
}));

const { mockMoveColumn, mockShowNotification } = vi.hoisted(() => ({
  mockMoveColumn: vi.fn(),
  mockShowNotification: vi.fn()
}));
vi.mock('../utils/boardUtils', () => ({
  moveColumn: mockMoveColumn
}));
vi.mock('../context/NotificationContext', () => ({
  useNotification: () => ({ showNotification: mockShowNotification })
}));

// Mock workflowUtils
vi.mock('../utils/workflowUtils', () => ({
  WORKFLOW_PHASES: {
    CREATION: 'CREATION',
    GROUPING: 'GROUPING',
    INTERACTIONS: 'INTERACTIONS',
    RESULTS: 'RESULTS',
    POLL: 'POLL'
  }
}));

// Mock BoardContext
vi.mock('../context/BoardContext');

describe('ColumnsContainer', () => {
  const mockBoardContext = {
    retrospectiveMode: false,
    workflowPhase: 'CREATION',
    boardId: 'test-board'
  };

  const mockColumns = {
    a_col1: {
      title: 'To Do',
      cards: {
        card1: { id: 'card1', content: 'Task 1', created: 1000 },
        card2: { id: 'card2', content: 'Task 2', created: 2000 }
      },
      groups: {}
    },
    b_col2: {
      title: 'In Progress',
      cards: {},
      groups: {}
    },
    c_col3: {
      title: 'Done',
      cards: {
        card3: { id: 'card3', content: 'Completed', created: 3000 }
      },
      groups: {}
    }
  };

  const mockAddNewColumn = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useBoardContext.mockReturnValue(mockBoardContext);
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  test('renders all columns', () => {
    render(
      <ColumnsContainer
        columns={mockColumns}
        sortByVotes={false}
        addNewColumn={mockAddNewColumn}
      />
    );

    const col1 = screen.getByTestId('column-a_col1');
    const col2 = screen.getByTestId('column-b_col2');
    const col3 = screen.getByTestId('column-c_col3');

    expect(col1).toBeInTheDocument();
    expect(col2).toBeInTheDocument();
    expect(col3).toBeInTheDocument();
  });

  test('passes collapsed prop based on state', () => {
    render(
      <ColumnsContainer
        columns={mockColumns}
        sortByVotes={false}
        addNewColumn={mockAddNewColumn}
      />
    );

    const col1 = screen.getByTestId('column-a_col1');
    expect(col1).toHaveAttribute('data-collapsed', 'false');
  });

  test('persists collapsed state to localStorage', () => {
    const { rerender } = render(
      <ColumnsContainer
        columns={mockColumns}
        sortByVotes={false}
        addNewColumn={mockAddNewColumn}
      />
    );

    // Get the column element and click it to toggle collapse
    const col1 = screen.getByTestId('column-a_col1');
    fireEvent.click(col1);

    // Re-render to ensure state update is applied
    rerender(
      <ColumnsContainer
        columns={mockColumns}
        sortByVotes={false}
        addNewColumn={mockAddNewColumn}
      />
    );

    // Check localStorage
    const stored = localStorage.getItem('kanbanish-collapsed-test-board');
    expect(stored).toBeDefined();
    const collapsedIds = JSON.parse(stored);
    expect(collapsedIds).toContain('a_col1');
  });

  test('loads collapsed state from localStorage', () => {
    // Set up localStorage with collapsed column
    localStorage.setItem(
      'kanbanish-collapsed-test-board',
      JSON.stringify(['a_col1'])
    );

    render(
      <ColumnsContainer
        columns={mockColumns}
        sortByVotes={false}
        addNewColumn={mockAddNewColumn}
      />
    );

    // Check that the column has collapsed state
    const col1 = screen.getByTestId('column-a_col1');
    expect(col1).toHaveAttribute('data-collapsed', 'true');

    // Other columns should not be collapsed
    const col2 = screen.getByTestId('column-b_col2');
    expect(col2).toHaveAttribute('data-collapsed', 'false');
  });

  describe('column order', () => {
    test('sorts by order when present, keeping unordered columns first in ID order', () => {
      const columns = {
        a_col1: { title: 'A', cards: {} },
        c_col3: { title: 'C', cards: {} },
        x_new: { title: 'New', cards: {}, order: 5 },
        b_col2: { title: 'B', cards: {} }
      };
      render(<ColumnsContainer columns={columns} sortByVotes={false} addNewColumn={mockAddNewColumn} />);

      const ids = screen.getAllByTestId(/^column-/).map(el => el.dataset.testid);
      expect(ids).toEqual(['column-a_col1', 'column-b_col2', 'column-c_col3', 'column-x_new']);
      expect(screen.getByTestId('column-a_col1')).toHaveAttribute('data-first', 'true');
      expect(screen.getByTestId('column-x_new')).toHaveAttribute('data-last', 'true');
    });

    test('sorts by the board columnOrder first, ignoring IDs of deleted columns', () => {
      const columnOrder = { c_col3: 0, deleted: 1, a_col1: 2 };
      useBoardContext.mockReturnValue({ ...mockBoardContext, columnOrder });
      render(<ColumnsContainer columns={mockColumns} sortByVotes={false} addNewColumn={mockAddNewColumn} />);

      const ids = screen.getAllByTestId(/^column-/).map(el => el.dataset.testid);
      expect(ids).toEqual(['column-c_col3', 'column-a_col1', 'column-b_col2']);
    });

    test('moves a column through moveColumn', () => {
      mockMoveColumn.mockResolvedValue({ previous: {}, next: {} });
      render(<ColumnsContainer columns={mockColumns} sortByVotes={false} addNewColumn={mockAddNewColumn} />);

      fireEvent.click(screen.getByText('move-right-a_col1'));

      expect(mockMoveColumn).toHaveBeenCalledWith('test-board', 'a_col1', 'right');
    });

    test('shows an error toast when moving a column fails', async () => {
      mockMoveColumn.mockRejectedValueOnce(new Error('permission denied'));
      render(<ColumnsContainer columns={mockColumns} sortByVotes={false} addNewColumn={mockAddNewColumn} />);

      fireEvent.click(screen.getByText('move-right-a_col1'));

      await waitFor(() => {
        expect(mockShowNotification).toHaveBeenCalledWith('Could not move the column. Please try again.');
      });
    });

    test('announces the position from the order the move wrote, in a polite live region', async () => {
      // The server had a fourth column the client hadn't seen yet
      mockMoveColumn.mockResolvedValue({
        previous: { a_col1: 0, b_col2: 1, c_col3: 2, d_col4: 3 },
        next: { b_col2: 0, a_col1: 1, c_col3: 2, d_col4: 3 }
      });
      render(<ColumnsContainer columns={mockColumns} sortByVotes={false} addNewColumn={mockAddNewColumn} />);
      const region = screen.getByTestId('move-announcement');

      fireEvent.click(screen.getByText('move-right-a_col1'));

      await waitFor(() => expect(region).toHaveTextContent('To Do moved to position 2 of 4'));
      expect(region).toHaveAttribute('role', 'status');
      expect(region).toHaveAttribute('aria-live', 'polite');
    });

    test('replaces the live region text node on each successful move, even when the text repeats', async () => {
      const moved = { previous: { a_col1: 0, b_col2: 1, c_col3: 2 }, next: { b_col2: 0, a_col1: 1, c_col3: 2 } };
      mockMoveColumn
        .mockResolvedValueOnce(moved)
        .mockResolvedValueOnce(moved)
        .mockRejectedValueOnce(new Error('nope'));
      render(<ColumnsContainer columns={mockColumns} sortByVotes={false} addNewColumn={mockAddNewColumn} />);
      const region = screen.getByTestId('move-announcement');

      fireEvent.click(screen.getByText('move-right-a_col1'));
      await waitFor(() => expect(region).toHaveTextContent('To Do moved to position 2 of 3'));
      const first = region.firstChild;

      fireEvent.click(screen.getByText('move-right-a_col1'));
      await waitFor(() => expect(region.firstChild).not.toBe(first));
      expect(region.textContent).toBe('To Do moved to position 2 of 3');
      const second = region.firstChild;

      fireEvent.click(screen.getByText('move-right-a_col1'));
      await waitFor(() => expect(mockShowNotification).toHaveBeenCalled());
      expect(region.firstChild).toBe(second);
    });

    test('announces an untitled column as "Column" and nothing when the move fails', async () => {
      const columns = { ...mockColumns, a_col1: { ...mockColumns.a_col1, title: '' } };
      mockMoveColumn.mockRejectedValueOnce(new Error('nope')).mockResolvedValueOnce({
        previous: { a_col1: 0, b_col2: 1, c_col3: 2 },
        next: { b_col2: 0, a_col1: 1, c_col3: 2 }
      });
      render(<ColumnsContainer columns={columns} sortByVotes={false} addNewColumn={mockAddNewColumn} />);
      const region = screen.getByTestId('move-announcement');

      fireEvent.click(screen.getByText('move-right-a_col1'));
      await waitFor(() => expect(mockShowNotification).toHaveBeenCalled());
      expect(region).toBeEmptyDOMElement();

      fireEvent.click(screen.getByText('move-right-a_col1'));
      await waitFor(() => expect(region).toHaveTextContent('Column moved to position 2 of 3'));
    });

    test('records a Column moved action whose undo and redo write the full columnOrder maps from the move', async () => {
      const recordAction = vi.fn();
      const columns = { ...mockColumns, x_new: { title: 'Added', order: 3, cards: {}, groups: {} } };
      // The client still shows the order before someone else's move; undo must use the server's previous order
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction, columnOrder: { c_col3: 0, a_col1: 1, b_col2: 2, x_new: 3 } });
      const movedOrder = { b_col2: 0, a_col1: 1, c_col3: 2, x_new: 3 };
      mockMoveColumn.mockResolvedValue({ previous: { a_col1: 0, b_col2: 1, c_col3: 2, x_new: 3 }, next: movedOrder });
      render(<ColumnsContainer columns={columns} sortByVotes={false} addNewColumn={mockAddNewColumn} />);

      fireEvent.click(screen.getByText('move-right-a_col1'));

      await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1));
      const action = recordAction.mock.calls[0][0];
      expect(action.description).toBe('Column moved');
      expect(action.undo).toEqual([{
        type: 'setChildren',
        path: 'boards/test-board',
        children: { columnOrder: { a_col1: 0, b_col2: 1, c_col3: 2, x_new: 3 } }
      }]);
      expect(action.redo).toEqual([{ type: 'setChildren', path: 'boards/test-board', children: { columnOrder: movedOrder } }]);

      // Undo puts the column back in place without touching column nodes; redo re-applies the move
      const order = op => sortColumnEntries(columns, op.children.columnOrder).map(([id]) => id);
      expect(order(action.undo[0])).toEqual(['a_col1', 'b_col2', 'c_col3', 'x_new']);
      expect(order(action.redo[0])).toEqual(['b_col2', 'a_col1', 'c_col3', 'x_new']);
    });

    test('records no action when the move is rejected', async () => {
      const recordAction = vi.fn();
      useBoardContext.mockReturnValue({ ...mockBoardContext, recordAction });
      mockMoveColumn.mockRejectedValue(new Error('gone'));
      render(<ColumnsContainer columns={mockColumns} sortByVotes={false} addNewColumn={mockAddNewColumn} />);

      fireEvent.click(screen.getByText('move-right-a_col1'));

      await waitFor(() => expect(mockShowNotification).toHaveBeenCalledWith('Could not move the column. Please try again.'));
      expect(recordAction).not.toHaveBeenCalled();
    });

    test('hides move buttons when columns cannot be added', () => {
      useBoardContext.mockReturnValue({ ...mockBoardContext, retrospectiveMode: true, workflowPhase: 'INTERACTIONS' });
      render(<ColumnsContainer columns={mockColumns} sortByVotes={false} addNewColumn={mockAddNewColumn} />);

      expect(screen.queryByText(/move-right/)).not.toBeInTheDocument();
    });
  });
});
