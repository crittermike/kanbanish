import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { computeHealthCheckStats } from '../hooks/useHealthCheck';
import ExportBoardModal from './modals/ExportBoardModal';

// Mock the BoardContext
const mockBoardContext = {
  boardTitle: 'Test Board',
  columns: {
    'column1': {
      title: 'To Do',
      cards: {
        'card1': {
          content: 'Individual card',
          votes: 2,
          comments: {
            'comment1': { content: 'Test comment' }
          },
          reactions: {
            '👍': { count: 1 }
          }
        },
        'card2': {
          content: 'Grouped card 1',
          votes: 3,
          groupId: 'group1',
          comments: {
            'comment2': { content: 'Group comment' }
          },
          reactions: {
            '🎉': { count: 2 }
          }
        },
        'card3': {
          content: 'Grouped card 2', 
          votes: 1,
          groupId: 'group1'
        },
        'card4': {
          content: 'Tagged card',
          votes: 0,
          tags: ['urgent', 'bug']
        }
      },
      groups: {
        'group1': {
          name: 'Test Group',
          votes: 5,
          cardIds: ['card2', 'card3'],
          comments: {
            'gcomment1': { content: 'Group-level comment' }
          },
          reactions: {
            '🔥': { count: 3 }
          }
        }
      }
    }
  }
};

let boardContext = mockBoardContext;

vi.mock('../context/BoardContext', () => ({
  useBoardContext: () => boardContext,
  DEFAULT_BOARD_TITLE: 'My Board'
}));
// Mock the NotificationContext
const { mockShowNotification } = vi.hoisted(() => ({
  mockShowNotification: vi.fn()
}));
vi.mock('../context/NotificationContext', () => ({
  useNotification: () => ({
    showNotification: mockShowNotification,
    notification: { message: '', show: false }
  }),
  NotificationProvider: ({ children }) => children
}));


describe('ExportBoardModal with Card Grouping', () => {
  const mockProps = {
    isOpen: true,
    onClose: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('renders nothing when closed', () => {
    const { container } = render(<ExportBoardModal {...mockProps} isOpen={false} />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('backdrop click closes it, a click inside does not', () => {
    render(<ExportBoardModal {...mockProps} />);

    fireEvent.click(screen.getByRole('dialog'));
    expect(mockProps.onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('dialog').parentElement);
    expect(mockProps.onClose).toHaveBeenCalledTimes(1);
  });

  test('default markdown preview has the board title and column headings', () => {
    render(<ExportBoardModal {...mockProps} />);

    const content = screen.getByRole('textbox').value;
    expect(content.startsWith('# Test Board\n')).toBe(true);
    expect(content).toContain('## To Do');
  });

  test('includes groups in markdown export', () => {
    render(<ExportBoardModal {...mockProps} />);
    
    // Switch to markdown format (should be default)
    const markdownRadio = screen.getByRole('radio', { name: /markdown/i });
    fireEvent.click(markdownRadio);
    
    const exportContent = screen.getByRole('textbox');
    const content = exportContent.value;
    
    // Check that group is present with folder emoji
    expect(content).toContain('📁 Test Group');
    expect(content).toContain('(5 votes)');
    
    // Check that grouped cards are properly formatted as list items
    expect(content).toContain('- **Grouped card 1** (3 votes)');
    expect(content).toContain('- **Grouped card 2** (1 vote)');
    
    // Check that individual card is still present
    expect(content).toContain('### Individual card (2 votes)');
    
    // Check that comments and reactions are preserved for grouped cards (indented under list items)
    expect(content).toContain('  - **Comments:**');
    expect(content).toContain('    - Group comment');
    expect(content).toContain('  - **Reactions:**');
    expect(content).toContain('🎉 (2)');
    
    // Check that individual card is still present as header
    expect(content).toContain('### Individual card (2 votes)');
    
    // Check that ungrouped card comments and reactions are preserved
    expect(content).toContain('**Comments:**');
    expect(content).toContain('- Test comment');
    expect(content).toContain('**Reactions:**');
    expect(content).toContain('👍 (1)');
  });

  test('includes groups in plain text export', () => {
    render(<ExportBoardModal {...mockProps} />);
    
    // Switch to plain text format
    const plainTextRadio = screen.getByRole('radio', { name: /plain text/i });
    fireEvent.click(plainTextRadio);
    
    const exportContent = screen.getByRole('textbox');
    const content = exportContent.value;
    
    // Check that group is present with folder emoji
    expect(content).toContain('📁 Test Group (5 votes)');
    
    // Check that grouped cards are properly indented
    expect(content).toContain('  • Grouped card 1 (3 votes)');
    expect(content).toContain('  • Grouped card 2 (1 vote)');
    
    // Check that individual card is still present
    expect(content).toContain('Individual card (2 votes)');
    
    // Check that comments and reactions are preserved and properly indented for grouped cards
    expect(content).toContain('    Comments:');
    expect(content).toContain('    - Group comment');
    expect(content).toContain('    Reactions:');
    expect(content).toContain('🎉 (2)');
    
    // Check that ungrouped card comments are not indented  
    expect(content).toContain('Comments:\n- Test comment');
    expect(content).toContain('👍 (1)');
  });

  test('writes "1 vote" for one-vote cards and groups in markdown and plain text', () => {
    boardContext = {
      boardTitle: 'Test Board',
      columns: {
        column1: {
          title: 'To Do',
          cards: {
            loose: { content: 'Loose card', votes: 1 },
            grouped: { content: 'Grouped card', votes: 1, groupId: 'g1' }
          },
          groups: { g1: { name: 'One group', votes: 1, cardIds: ['grouped'] } }
        }
      }
    };
    render(<ExportBoardModal {...mockProps} />);

    const markdown = screen.getByRole('textbox').value;
    expect(markdown).toContain('### 📁 One group (1 vote)');
    expect(markdown).toContain('**Grouped card** (1 vote)');
    expect(markdown).toContain('### Loose card (1 vote)');

    fireEvent.click(screen.getByRole('radio', { name: /plain text/i }));
    const text = screen.getByRole('textbox').value;
    expect(text).toContain('📁 One group (1 vote)');
    expect(text).toContain('  • Grouped card (1 vote)');
    expect(text).toContain('Loose card (1 vote)');
    expect(`${markdown}${text}`).not.toContain('1 votes');

    boardContext = mockBoardContext;
  });
});

describe('ExportBoardModal - CSV format', () => {
  const mockProps = {
    isOpen: true,
    onClose: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('generates CSV with correct headers', () => {
    render(<ExportBoardModal {...mockProps} />);

    const csvRadio = screen.getByRole('radio', { name: /csv/i });
    fireEvent.click(csvRadio);

    const exportContent = screen.getByRole('textbox');
    const content = exportContent.value;
    const lines = content.split('\n');

    expect(lines[0]).toBe('Column,Group,Card,Votes,Tags,Comments,Reactions');
  });

  test('includes grouped and ungrouped cards in CSV', () => {
    render(<ExportBoardModal {...mockProps} />);

    const csvRadio = screen.getByRole('radio', { name: /csv/i });
    fireEvent.click(csvRadio);

    const exportContent = screen.getByRole('textbox');
    const content = exportContent.value;

    // Check group row exists with group-level data
    expect(content).toContain('To Do');
    expect(content).toContain('Test Group');
    expect(content).toContain('Grouped card 1');
    expect(content).toContain('Grouped card 2');
    expect(content).toContain('Individual card');
  });

  test('properly escapes CSV fields with commas', () => {
    render(<ExportBoardModal {...mockProps} />);

    const csvRadio = screen.getByRole('radio', { name: /csv/i });
    fireEvent.click(csvRadio);

    const exportContent = screen.getByRole('textbox');
    const content = exportContent.value;

    // Tags should be comma-separated and quoted in CSV
    expect(content).toContain('"urgent, bug"');
  });

  test('includes reactions in CSV format', () => {
    render(<ExportBoardModal {...mockProps} />);

    const csvRadio = screen.getByRole('radio', { name: /csv/i });
    fireEvent.click(csvRadio);

    const exportContent = screen.getByRole('textbox');
    const content = exportContent.value;

    // Card reactions
    expect(content).toContain('🎉 (2)');
    expect(content).toContain('👍 (1)');
    // Group reactions
    expect(content).toContain('🔥 (3)');
  });
});

describe('ExportBoardModal - CSV rows and escaping', () => {
  const HEADER = 'Column,Group,Card,Votes,Tags,Comments,Reactions';

  const renderCsv = () => {
    render(<ExportBoardModal isOpen={true} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: /csv/i }));
    return screen.getByRole('textbox').value;
  };

  beforeEach(() => {
    boardContext = { boardTitle: 'Test Board', columns: {} };
  });

  afterEach(() => {
    boardContext = mockBoardContext;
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

  test('exports columns in the board\'s reordered sequence', () => {
    boardContext.columnOrder = { c_third: 0, b_second: 1, a_first: 2 };
    boardContext.columns = {
      a_first: { title: 'First', cards: { c1: { content: 'One', votes: 0 } } },
      b_second: { title: 'Second', cards: { c2: { content: 'Two', votes: 0 } } },
      c_third: { title: 'Third', cards: { c3: { content: 'Three', votes: 0 } } }
    };

    expect(renderCsv().split('\n')).toEqual([
      HEADER,
      'Third,,Three,0,,,',
      'Second,,Two,0,,,',
      'First,,One,0,,,'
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

  test('neutralizes card text that spreadsheets would run as a formula', () => {
    const contents = ['=1+1', '+1+1', '-1+1', '@SUM(1+1)', '\tcmd'];
    boardContext.columns = {
      a_col: {
        title: 'Col',
        cards: Object.fromEntries(contents.map((content, i) => [`c${i}`, { content, votes: 0 }]))
      }
    };

    expect(renderCsv().split('\n').slice(1)).toEqual([
      'Col,,\'=1+1,0,,,',
      'Col,,\'+1+1,0,,,',
      'Col,,\'-1+1,0,,,',
      'Col,,\'@SUM(1+1),0,,,',
      'Col,,\'\tcmd,0,,,'
    ]);
  });

  test('neutralizes formulas in group names and comments', () => {
    boardContext.columns = {
      a_col: {
        title: 'Col',
        cards: {
          c1: { content: 'Card', votes: 0, groupId: 'g1', comments: { k1: { content: '@evil' } } }
        },
        groups: {
          g1: { name: '=HYPERLINK("x")', cardIds: ['c1'], comments: { k2: { content: '-bad' } } }
        }
      }
    };

    expect(renderCsv().split('\n').slice(1)).toEqual([
      'Col,"\'=HYPERLINK(""x"")",,0,,\'-bad,',
      'Col,"\'=HYPERLINK(""x"")",Card,0,,\'@evil,'
    ]);
  });

  test('neutralizes full-width formula prefixes and formulas after a semicolon', () => {
    const contents = ['＝1+1', '＋1+1', 'note;=1+1;end', 'a; -b;-5'];
    boardContext.columns = {
      a_col: {
        title: 'Col',
        cards: Object.fromEntries(contents.map((content, i) => [`c${i}`, { content, votes: 0 }]))
      }
    };

    expect(renderCsv().split('\n').slice(1)).toEqual([
      'Col,,\'＝1+1,0,,,',
      'Col,,\'＋1+1,0,,,',
      'Col,,note;\'=1+1;end,0,,,',
      'Col,,a; \'-b;\'-5,0,,,'
    ]);
  });

  test('leaves ordinary text and negative vote counts unchanged', () => {
    boardContext.columns = {
      a_col: {
        title: 'Col',
        cards: {
          c1: { content: 'well-known issue', votes: -2 }
        }
      }
    };

    expect(renderCsv()).toBe(`${HEADER}\nCol,,well-known issue,-2,,,`);
  });

  // The preview textarea normalizes line breaks, so read the downloaded file instead
  const downloadCsv = async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:test');
    global.URL.createObjectURL = createObjectURL;
    global.URL.revokeObjectURL = vi.fn();
    vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderCsv();
    fireEvent.click(screen.getByText('Download File'));
    const blob = createObjectURL.mock.calls[0][0];
    const csv = await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(blob);
    });
    vi.restoreAllMocks();
    return csv;
  };

  // Minimal RFC 4180 parser: quotes only open a quoted cell at the start of a cell
  const parseCsv = (text, delimiter, trim = false) => {
    const cells = [];
    let cell = '';
    let atCellStart = true;
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"' && atCellStart) {
        inQuotes = true;
        atCellStart = false;
      } else if (ch === delimiter || ch === '\r' || ch === '\n') {
        cells.push(cell);
        cell = '';
        atCellStart = true;
      } else {
        cell += ch;
        atCellStart = false;
      }
    }
    cells.push(cell);
    return trim ? cells.map(c => c.trim()) : cells;
  };

  test('leaves no formula cell when the export is parsed with , ; or Tab', async () => {
    const contents = ['note;"=1+1;end', 'note\n=1+1;end', 'a\r\n@x', 'b;""+cmd', 'ok;-5', 'note; =1+1;end', 'x; " @y', 'note\t=1+1\tend', 't\t "@z', '\t-cmd'];
    boardContext.columns = {
      a_col: {
        title: 'Col',
        cards: Object.fromEntries(contents.map((content, i) => [`c${i}`, { content, votes: 0 }]))
      }
    };

    const csv = await downloadCsv();

    for (const [delimiter, trim] of [[',', false], [';', false], ['\t', false], [',', true], [';', true], ['\t', true]]) {
      const formulas = parseCsv(csv, delimiter, trim)
        .filter(cell => /^[=+\-@]/.test(cell) && !/^-?\d+$/.test(cell));
      expect(formulas).toEqual([]);
    }
    expect(csv).toContain('note;""\'=1+1;end');
    expect(csv).toContain('note\n\'=1+1;end');
    expect(csv).toContain('a\r\n\'@x');
    expect(csv).toContain('ok;\'-5');
    expect(csv).toContain('note; \'=1+1;end');
    expect(csv).toContain('note\t\'=1+1\tend');
    expect(csv).toContain(',\'\t\'-cmd,');
  });

  test('neutralizes after a leading carriage return and quotes fields containing one', async () => {
    boardContext.columns = {
      a_col: {
        title: 'Col',
        cards: {
          c1: { content: '\r=1+1', votes: 0 },
          c2: { content: 'first\rsecond', votes: 0 }
        }
      }
    };

    expect(await downloadCsv()).toBe(`${HEADER}\nCol,,"\r'=1+1",0,,,\nCol,,"first\rsecond",0,,,`);
  });
});

describe('ExportBoardModal - JSON format', () => {
  const mockProps = {
    isOpen: true,
    onClose: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('generates valid JSON', () => {
    render(<ExportBoardModal {...mockProps} />);

    const jsonRadio = screen.getByRole('radio', { name: /json/i });
    fireEvent.click(jsonRadio);

    const exportContent = screen.getByRole('textbox');
    const content = exportContent.value;

    // Should be valid JSON
    const parsed = JSON.parse(content);
    expect(parsed).toBeDefined();
    expect(parsed.title).toBe('Test Board');
  });

  test('JSON contains complete board structure', () => {
    render(<ExportBoardModal {...mockProps} />);

    const jsonRadio = screen.getByRole('radio', { name: /json/i });
    fireEvent.click(jsonRadio);

    const exportContent = screen.getByRole('textbox');
    const parsed = JSON.parse(exportContent.value);

    // Check top-level structure
    expect(parsed.title).toBe('Test Board');
    expect(parsed.columns).toHaveLength(1);
    expect(parsed.columns[0].title).toBe('To Do');

    // Check groups
    expect(parsed.columns[0].groups).toHaveLength(1);
    expect(parsed.columns[0].groups[0].name).toBe('Test Group');
    expect(parsed.columns[0].groups[0].votes).toBe(5);
    expect(parsed.columns[0].groups[0].cards).toHaveLength(2);

    // Check ungrouped cards
    const ungroupedCards = parsed.columns[0].cards;
    expect(ungroupedCards.length).toBeGreaterThanOrEqual(1);
    const individualCard = ungroupedCards.find(c => c.content === 'Individual card');
    expect(individualCard).toBeDefined();
    expect(individualCard.votes).toBe(2);
  });

  test('JSON includes comments and reactions', () => {
    render(<ExportBoardModal {...mockProps} />);

    const jsonRadio = screen.getByRole('radio', { name: /json/i });
    fireEvent.click(jsonRadio);

    const exportContent = screen.getByRole('textbox');
    const parsed = JSON.parse(exportContent.value);

    // Check card comments
    const individualCard = parsed.columns[0].cards.find(c => c.content === 'Individual card');
    expect(individualCard.comments).toContain('Test comment');
    expect(individualCard.reactions).toEqual([{ emoji: '👍', count: 1 }]);

    // Check group-level data
    const group = parsed.columns[0].groups[0];
    expect(group.comments).toContain('Group-level comment');
    expect(group.reactions).toEqual([{ emoji: '🔥', count: 3 }]);

    // Check grouped card comments
    const groupedCard = group.cards.find(c => c.content === 'Grouped card 1');
    expect(groupedCard.comments).toContain('Group comment');
  });

  test('JSON includes tags', () => {
    render(<ExportBoardModal {...mockProps} />);

    const jsonRadio = screen.getByRole('radio', { name: /json/i });
    fireEvent.click(jsonRadio);

    const exportContent = screen.getByRole('textbox');
    const parsed = JSON.parse(exportContent.value);

    const taggedCard = parsed.columns[0].cards.find(c => c.content === 'Tagged card');
    expect(taggedCard).toBeDefined();
    expect(taggedCard.tags).toEqual(['urgent', 'bug']);
  });
});

describe('ExportBoardModal - format selector UI', () => {
  const mockProps = {
    isOpen: true,
    onClose: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('renders all four format options', () => {
    render(<ExportBoardModal {...mockProps} />);

    expect(screen.getByRole('radio', { name: /markdown/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /plain text/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /csv/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /json/i })).toBeInTheDocument();
  });

  test('format radios form one labelled group and the preview has a name', () => {
    render(<ExportBoardModal {...mockProps} />);

    const group = screen.getByRole('radiogroup', { name: /format/i });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(4);
    radios.forEach(radio => expect(radio).toHaveAttribute('name', 'export-format'));
    expect(screen.getByRole('textbox', { name: /export preview/i })).toBeInTheDocument();
  });

  test('defaults to markdown format', () => {
    render(<ExportBoardModal {...mockProps} />);

    const markdownRadio = screen.getByRole('radio', { name: /markdown/i });
    expect(markdownRadio).toBeChecked();
  });

  test('shows copy and download buttons', () => {
    render(<ExportBoardModal {...mockProps} />);

    expect(screen.getByText('Copy to Clipboard')).toBeInTheDocument();
    expect(screen.getByText('Download File')).toBeInTheDocument();
  });

  test('copy to clipboard calls navigator API', async () => {
    const mockWriteText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: { writeText: mockWriteText }
    });

    render(<ExportBoardModal {...mockProps} />);

    const copyButton = screen.getByText('Copy to Clipboard');
    fireEvent.click(copyButton);

    expect(mockWriteText).toHaveBeenCalled();
  });

  test('copy writes the preview text, then notifies and closes', async () => {
    const mockWriteText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: { writeText: mockWriteText }
    });

    render(<ExportBoardModal {...mockProps} />);
    fireEvent.click(screen.getByRole('radio', { name: /json/i }));
    const preview = screen.getByRole('textbox').value;

    fireEvent.click(screen.getByText('Copy to Clipboard'));

    expect(mockWriteText).toHaveBeenCalledWith(preview);
    await waitFor(() => expect(mockProps.onClose).toHaveBeenCalledTimes(1));
    expect(mockShowNotification).toHaveBeenCalledWith('Copied to clipboard');
  });

  test.each([
    ['rejects', () => ({ writeText: vi.fn().mockRejectedValue(new Error('denied')) })],
    ['is unavailable', () => undefined]
  ])('copy reports failure and stays open when the clipboard %s', async (_label, makeClipboard) => {
    Object.defineProperty(navigator, 'clipboard', { value: makeClipboard(), configurable: true });

    render(<ExportBoardModal {...mockProps} />);
    fireEvent.click(screen.getByText('Copy to Clipboard'));

    await waitFor(() => {
      expect(mockShowNotification).toHaveBeenCalledWith('Couldn\'t copy to the clipboard — use Download instead');
    });
    expect(mockProps.onClose).not.toHaveBeenCalled();
  });
});

describe('ExportBoardModal - download', () => {
  const mockProps = {
    isOpen: true,
    onClose: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  test('download creates a blob and triggers download', () => {
    const mockCreateObjectURL = vi.fn().mockReturnValue('blob:test');
    const mockRevokeObjectURL = vi.fn();
    global.URL.createObjectURL = mockCreateObjectURL;
    global.URL.revokeObjectURL = mockRevokeObjectURL;

    render(<ExportBoardModal {...mockProps} />);

    const downloadButton = screen.getByText('Download File');
    fireEvent.click(downloadButton);

    // Verify Blob was created and URL lifecycle was managed
    expect(mockCreateObjectURL).toHaveBeenCalled();
    const blobArg = mockCreateObjectURL.mock.calls[0][0];
    expect(blobArg).toBeInstanceOf(Blob);
    expect(mockRevokeObjectURL).toHaveBeenCalledWith('blob:test');
    expect(window.HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
  });

  test('download uses correct file extension for each format', () => {
    const mockCreateObjectURL = vi.fn().mockReturnValue('blob:test');
    const mockRevokeObjectURL = vi.fn();
    global.URL.createObjectURL = mockCreateObjectURL;
    global.URL.revokeObjectURL = mockRevokeObjectURL;

    // Track created anchor elements
    const createdLinks = [];
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag) => {
      const el = originalCreateElement(tag);
      if (tag === 'a') {
        createdLinks.push(el);
      }
      return el;
    });

    render(<ExportBoardModal {...mockProps} />);

    // Test markdown (default)
    fireEvent.click(screen.getByText('Download File'));
    expect(createdLinks[createdLinks.length - 1].download).toMatch(/\.md$/);

    // Switch to CSV and download
    fireEvent.click(screen.getByRole('radio', { name: /csv/i }));
    fireEvent.click(screen.getByText('Download File'));
    expect(createdLinks[createdLinks.length - 1].download).toMatch(/\.csv$/);

    // Switch to JSON and download
    fireEvent.click(screen.getByRole('radio', { name: /json/i }));
    fireEvent.click(screen.getByText('Download File'));
    expect(createdLinks[createdLinks.length - 1].download).toMatch(/\.json$/);
    expect(window.HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(3);

    document.createElement.mockRestore();
  });

  test.each([
    ['Retro – 2026-12-21', 'retro-2026-12-21.md'],
    ['Café review', 'café-review.md'],
    ['振り返り', '振り返り.md'],
    ['Ретро', 'ретро.md'],
    ['हिन्दी', 'हिन्दी.md'],
    ['  --Sprint 3!!  ', 'sprint-3.md'],
    ['!!! 🎉 ???', 'my-board.md'],
    ['', 'my-board.md'],
    ['\u0301\u0308', 'my-board.md'],
  ])('download filename for title %j is %s', (boardTitle, expected) => {
    global.URL.createObjectURL = vi.fn().mockReturnValue('blob:test');
    global.URL.revokeObjectURL = vi.fn();
    const createdLinks = [];
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag) => {
      const el = originalCreateElement(tag);
      if (tag === 'a') {
        createdLinks.push(el);
      }
      return el;
    });
    boardContext = { ...mockBoardContext, boardTitle };

    try {
      render(<ExportBoardModal {...mockProps} />);
      fireEvent.click(screen.getByText('Download File'));
      expect(createdLinks[createdLinks.length - 1].download).toBe(expected);
    } finally {
      boardContext = mockBoardContext;
    }
  });
});

describe('ExportBoardModal - hidden cards during Add', () => {
  const mockProps = { isOpen: true, onClose: vi.fn() };
  const hiddenBoardContext = {
    boardTitle: 'Test Board',
    user: { uid: 'me' },
    retrospectiveMode: true,
    workflowPhase: 'CREATION',
    columns: {
      column1: {
        title: 'To Do',
        cards: {
          mine: { content: 'My own card', votes: 0, createdBy: 'me' },
          theirs: {
            content: 'Secret card from someone else',
            votes: 0,
            createdBy: 'other',
            comments: { c1: { content: 'Secret comment' } }
          },
          theirsGrouped: { content: 'Secret grouped card', votes: 0, createdBy: 'other', groupId: 'g1' }
        },
        groups: {
          g1: { name: 'Secret group', votes: 0, cardIds: ['theirsGrouped'] }
        }
      }
    }
  };

  const formats = [/markdown/i, /plain text/i, /csv/i, /json/i];

  const exportIn = formatName => {
    fireEvent.click(screen.getByRole('radio', { name: formatName }));
    return screen.getByRole('textbox').value;
  };

  afterEach(() => {
    boardContext = mockBoardContext;
  });

  test('leaves out other users\' cards in every format during Add', () => {
    boardContext = hiddenBoardContext;
    render(<ExportBoardModal {...mockProps} />);

    formats.forEach(formatName => {
      const content = exportIn(formatName);
      expect(content).toContain('My own card');
      expect(content).not.toContain('Secret card from someone else');
      expect(content).not.toContain('Secret comment');
      expect(content).not.toContain('Secret grouped card');
      expect(content).not.toContain('Secret group');
    });
  });

  test('keeps the user\'s cards in a mixed-author group but redacts the group during Add', () => {
    boardContext = {
      ...hiddenBoardContext,
      columns: {
        column1: {
          title: 'To Do',
          cards: {
            mineGrouped: { content: 'My grouped card', votes: 0, createdBy: 'me', groupId: 'g2' },
            theirsInMixed: { content: 'Hidden mixed card', votes: 0, createdBy: 'other', groupId: 'g2' }
          },
          groups: {
            g2: {
              name: 'Hidden mixed card',
              votes: 3,
              cardIds: ['theirsInMixed', 'mineGrouped'],
              comments: { gc1: { content: 'Mixed group comment' } },
              reactions: { '🔥': { count: 2, users: { other: true } } }
            }
          }
        }
      }
    };
    render(<ExportBoardModal {...mockProps} />);

    formats.forEach(formatName => {
      const content = exportIn(formatName);
      expect(content).toContain('My grouped card');
      expect(content).not.toContain('Hidden mixed card');
      expect(content).not.toContain('Mixed group comment');
      expect(content).not.toContain('🔥');
    });
  });

  test('redacts a group during Add after someone else\'s card was moved out of it', () => {
    boardContext = {
      ...hiddenBoardContext,
      columns: {
        column1: {
          title: 'To Do',
          cards: {
            mineGrouped: { content: 'My grouped card', votes: 0, createdBy: 'me', groupId: 'g3' },
            theirsMovedOut: { content: 'Moved out card', votes: 0, createdBy: 'other' }
          },
          groups: {
            g3: {
              name: 'Moved out card',
              votes: 2,
              cardIds: ['mineGrouped'],
              comments: { gc1: { content: 'Leftover group comment' } },
              reactions: { '🔥': { count: 1, users: { other: true } } }
            }
          }
        }
      }
    };
    render(<ExportBoardModal {...mockProps} />);

    formats.forEach(formatName => {
      const content = exportIn(formatName);
      expect(content).toContain('My grouped card');
      expect(content).not.toContain('Moved out card');
      expect(content).not.toContain('Leftover group comment');
      expect(content).not.toContain('🔥');
    });
  });

  test('includes every card once cards are revealed', () => {
    boardContext = { ...hiddenBoardContext, workflowPhase: 'GROUPING' };
    render(<ExportBoardModal {...mockProps} />);

    formats.forEach(formatName => {
      const content = exportIn(formatName);
      expect(content).toContain('My own card');
      expect(content).toContain('Secret card from someone else');
      expect(content).not.toContain('Secret comment');
      expect(content).toContain('Secret grouped card');
      expect(content).toContain('Secret group');
    });
  });
});

describe('ExportBoardModal - hidden interactions before Discuss', () => {
  const mockProps = { isOpen: true, onClose: vi.fn() };
  const formats = [/markdown/i, /plain text/i, /csv/i, /json/i];
  const interactionsContext = phase => ({
    boardTitle: 'Test Board',
    user: { uid: 'me' },
    retrospectiveMode: true,
    workflowPhase: phase,
    columns: {
      column1: {
        title: 'To Do',
        cards: {
          solo: {
            content: 'Solo card',
            votes: 7,
            voters: { me: 1, other: 6 },
            createdBy: 'other',
            comments: {
              c1: { content: 'My note', createdBy: 'me' },
              c2: { content: 'Their hidden note', createdBy: 'other' }
            },
            reactions: {
              '👍': { count: 1, users: { me: true } },
              '🙈': { count: 4, users: { other: true } }
            }
          },
          grouped: {
            content: 'Grouped card',
            votes: 9,
            voters: { other: 9 },
            createdBy: 'other',
            groupId: 'g1',
            comments: { c3: { content: 'Hidden grouped comment', createdBy: 'other' } }
          }
        },
        groups: {
          g1: {
            name: 'Visible group',
            votes: 11,
            voters: { other: 11 },
            cardIds: ['grouped'],
            comments: { gc: { content: 'Hidden group comment', createdBy: 'other' } },
            reactions: { '🎯': { count: 2, users: { other: true } } }
          }
        }
      }
    }
  });

  const exportIn = formatName => {
    fireEvent.click(screen.getByRole('radio', { name: formatName }));
    return screen.getByRole('textbox').value;
  };

  afterEach(() => {
    boardContext = mockBoardContext;
  });

  test('exports only the current user\'s votes, comments and reactions during Vote', () => {
    boardContext = interactionsContext('INTERACTIONS');
    render(<ExportBoardModal {...mockProps} />);

    formats.forEach(formatName => {
      const content = exportIn(formatName);
      expect(content).toContain('Solo card');
      expect(content).toContain('Visible group');
      expect(content).toContain('My note');
      expect(content).toContain('👍');
      expect(content).not.toContain('Their hidden note');
      expect(content).not.toContain('Hidden grouped comment');
      expect(content).not.toContain('Hidden group comment');
      expect(content).not.toContain('🙈');
      expect(content).not.toContain('🎯');
    });

    [/markdown/i, /plain text/i].forEach(formatName => {
      const content = exportIn(formatName);
      expect(content).toContain('Solo card (1 vote)');
      expect(content).toMatch(/📁 Visible group \n/);
      expect(content).toMatch(/Grouped card(\*\*)? \n/);
      expect(content).not.toMatch(/\((7|9|11) votes\)/);
    });

    expect(exportIn(/csv/i).split('\n')).toEqual([
      'Column,Group,Card,Votes,Tags,Comments,Reactions',
      'To Do,Visible group,Grouped card,0,,,',
      'To Do,,Solo card,1,,My note,👍 (1)'
    ]);

    const json = JSON.parse(exportIn(/json/i));
    const column = json.columns[0];
    expect(column.cards[0].votes).toBe(1);
    expect(column.groups[0].votes).toBe(0);
    expect(column.groups[0].cards[0].votes).toBe(0);
  });

  test('keeps the sign of the current user\'s downvote during Vote', () => {
    const context = interactionsContext('INTERACTIONS');
    context.columns.column1.cards.solo.voters = { me: -1, other: 6 };
    context.columns.column1.groups.g1.voters = { me: -1, other: 11 };
    boardContext = context;
    render(<ExportBoardModal {...mockProps} />);

    expect(exportIn(/markdown/i)).toContain('(-1 vote)');
    expect(exportIn(/plain text/i)).toContain('(-1 vote)');
    expect(exportIn(/csv/i)).toContain('To Do,Visible group,,-1,,,');

    const json = JSON.parse(exportIn(/json/i));
    expect(json.columns[0].cards[0].votes).toBe(-1);
    expect(json.columns[0].groups[0].votes).toBe(-1);
  });

  test.each(['RESULTS', 'POLL', 'POLL_RESULTS'])('exports everyone\'s votes, comments and reactions during %s', phase => {
    boardContext = interactionsContext(phase);
    render(<ExportBoardModal {...mockProps} />);

    formats.forEach(formatName => {
      const content = exportIn(formatName);
      expect(content).toContain('Their hidden note');
      expect(content).toContain('Hidden grouped comment');
      expect(content).toContain('Hidden group comment');
      expect(content).toContain('🙈');
      expect(content).toContain('🎯');
    });

    const json = JSON.parse(exportIn(/json/i));
    const column = json.columns[0];
    expect(column.cards[0].votes).toBe(7);
    expect(column.groups[0].votes).toBe(11);
    expect(column.groups[0].cards[0].votes).toBe(9);
  });
});

describe('ExportBoardModal - multi-line cards', () => {
  beforeEach(() => {
    boardContext = {
      ...mockBoardContext,
      columns: {
        column1: {
          title: 'Ideas',
          cards: {
            card1: {
              content: 'First line\nSecond line',
              votes: 1,
              tags: ['tag'],
              comments: { c1: { content: 'Comment one\nComment two' } }
            },
            card2: {
              content: 'Grouped first\nGrouped second',
              votes: 2,
              groupId: 'group1',
              comments: { c2: { content: 'Nested one\nNested two' } },
              reactions: { '👍': { count: 1 } }
            }
          },
          groups: {
            group1: {
              name: 'Group',
              cardIds: ['card2'],
              comments: { gc: { content: 'Group one\n\nGroup two' } }
            }
          }
        }
      }
    };
  });

  afterEach(() => {
    boardContext = mockBoardContext;
  });

  const renderMarkdown = () => {
    render(<ExportBoardModal isOpen onClose={vi.fn()} />);
    return screen.getByRole('textbox').value;
  };

  test('keeps votes and tags in the heading and puts later lines below it', () => {
    expect(renderMarkdown()).toContain(
      '### First line (1 vote) [tag]\n\nSecond line\n\n**Comments:**\n\n- Comment one\n  Comment two\n'
    );
  });

  test('bolds only the first line of a grouped card and keeps its lines, comments and reactions in the item', () => {
    expect(renderMarkdown()).toContain(
      '- **Grouped first** (2 votes)\n  Grouped second\n' +
      '  - **Comments:**\n    - Nested one\n      Nested two\n' +
      '  - **Reactions:** 👍 (1)\n'
    );
  });

  test('trims whitespace before the line break so the bold first line closes', () => {
    boardContext.columns.column1.cards.card2.content = 'Grouped first \nGrouped second';
    expect(renderMarkdown()).toContain('- **Grouped first** (2 votes)\n  Grouped second\n');
  });

  test('indents continuation lines of a multi-line group comment', () => {
    expect(renderMarkdown()).toContain('**Group Comments:**\n- Group one\n\n  Group two\n');
  });

  const renderPlainText = () => {
    render(<ExportBoardModal isOpen onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: /plain text/i }));
    return screen.getByRole('textbox').value;
  };

  test('plain text keeps votes and tags on the underlined first line and puts later lines below it', () => {
    expect(renderPlainText()).toContain(
      'First line (1 vote) (tags: tag)\n----------\n\nSecond line\n\nComments:\n'
    );
  });

  test('plain text keeps votes on the first line of a grouped card and indents later lines under the bullet', () => {
    expect(renderPlainText()).toContain('  • Grouped first (2 votes)\n    Grouped second\n    Comments:\n');
  });
});

describe('ExportBoardModal - health check and poll results', () => {
  const mockProps = { isOpen: true, onClose: vi.fn() };
  const healthCheckVotes = {
    teamwork: { 'user-a': 5, 'user-b': 4, 'user-c': 4 },
    fun: { 'user-a': 2 }
  };
  const pollVotes = { 'user-a': 4, 'user-b': 3, 'user-c': 4, 'user-d': 4, 'user-e': 4 };
  const ratedContext = {
    ...mockBoardContext,
    getHealthCheckStats: () => computeHealthCheckStats(healthCheckVotes),
    getPollStats: () => ({ average: 3.8, distribution: [0, 0, 1, 4, 0], totalVotes: 5 })
  };

  const exportIn = formatName => {
    fireEvent.click(screen.getByRole('radio', { name: formatName }));
    return screen.getByRole('textbox').value;
  };

  afterEach(() => {
    boardContext = mockBoardContext;
  });

  test('adds Markdown sections after the columns for answered questions and the poll', () => {
    boardContext = ratedContext;
    render(<ExportBoardModal {...mockProps} />);

    const content = exportIn(/markdown/i);
    expect(content).toMatch(/Tagged card[\s\S]*## Health check\n\n- Teamwork: 4.3 \/ 5 \(3 responses\)\n- Fun: 2.0 \/ 5 \(1 response\)\n\n## Poll\n\nPoll: 3.8 \/ 5 \(5 responses\)\n/);
    expect(content).not.toContain('Process');
  });

  test('adds plain text sections', () => {
    boardContext = ratedContext;
    render(<ExportBoardModal {...mockProps} />);

    const content = exportIn(/plain text/i);
    expect(content).toContain('Health check\n============\n\n- Teamwork: 4.3 / 5 (3 responses)\n- Fun: 2.0 / 5 (1 response)\n\n');
    expect(content).toContain('Poll\n====\n\nPoll: 3.8 / 5 (5 responses)\n');
  });

  test('adds aggregate healthCheck and poll fields to JSON', () => {
    boardContext = ratedContext;
    render(<ExportBoardModal {...mockProps} />);

    const parsed = JSON.parse(exportIn(/json/i));
    expect(parsed.healthCheck).toEqual([
      { id: 'teamwork', label: 'Teamwork', average: 4.3, responses: 3 },
      { id: 'fun', label: 'Fun', average: 2, responses: 1 }
    ]);
    expect(parsed.poll).toEqual({ average: 3.8, responses: 5 });
  });

  test('includes the sections even when the board has no columns', () => {
    boardContext = { ...ratedContext, columns: {} };
    render(<ExportBoardModal {...mockProps} />);

    expect(exportIn(/markdown/i)).toContain('No columns found.\n\n## Health check\n\n- Teamwork');
  });

  test('never exports user IDs or individual ratings, and leaves CSV unchanged', () => {
    const { unmount } = render(<ExportBoardModal {...mockProps} />);
    const csvBefore = exportIn(/csv/i);
    unmount();

    boardContext = { ...ratedContext, healthCheckVotes, pollVotes };
    render(<ExportBoardModal {...mockProps} />);
    expect(exportIn(/csv/i)).toBe(csvBefore);
    [/markdown/i, /plain text/i, /json/i].forEach(formatName => {
      const content = exportIn(formatName);
      expect(content).not.toContain('user-a');
      expect(content).not.toContain('distribution');
    });
  });

  test('matches today\'s export when nothing has been answered', () => {
    const outputs = {};
    const formats = [/markdown/i, /plain text/i, /csv/i, /json/i];
    const { unmount } = render(<ExportBoardModal {...mockProps} />);
    formats.forEach(formatName => {
      outputs[formatName] = exportIn(formatName);
    });
    unmount();

    boardContext = {
      ...mockBoardContext,
      getHealthCheckStats: () => computeHealthCheckStats({}),
      getPollStats: () => ({ average: 0, distribution: [0, 0, 0, 0, 0], totalVotes: 0 })
    };
    render(<ExportBoardModal {...mockProps} />);
    formats.forEach(formatName => {
      const content = exportIn(formatName);
      expect(content).toBe(outputs[formatName]);
      expect(content).not.toMatch(/Health check|Poll/);
    });
  });
});

describe('ExportBoardModal - board order', () => {
  const mockProps = { isOpen: true, onClose: vi.fn() };
  // IDs sort the opposite way to creation order, like random generateId() keys can
  const orderContext = sortByVotes => ({
    boardTitle: 'Test Board',
    sortByVotes,
    columns: {
      column1: {
        title: 'To Do',
        cards: {
          a_card: { content: 'Old card', votes: 1, created: 100 },
          b_card: { content: 'New card', votes: 5, created: 300 },
          c_card: {
            content: 'Mid card',
            votes: 3,
            created: 200,
            comments: {
              a_reply: { content: 'Reply', timestamp: 20 },
              b_untimed: { content: 'Untimed' },
              c_first: { content: 'First', timestamp: 10 }
            }
          },
          d_in: { content: 'Late grouped', votes: 1, created: 500, groupId: 'b_group' },
          e_in: { content: 'Early grouped', votes: 4, created: 400, groupId: 'b_group' },
          f_in: { content: 'Other grouped', votes: 2, created: 600, groupId: 'a_group' }
        },
        groups: {
          a_group: { name: 'Old group', votes: 9, created: 50, cardIds: ['f_in'] },
          b_group: {
            name: 'New group',
            votes: 2,
            created: 150,
            cardIds: ['d_in', 'e_in'],
            comments: {
              a_later: { content: 'Later', timestamp: 2 },
              b_earlier: { content: 'Earlier', timestamp: 1 }
            }
          }
        }
      }
    }
  });

  const exportIn = formatName => {
    fireEvent.click(screen.getByRole('radio', { name: formatName }));
    return screen.getByRole('textbox').value;
  };

  const exportedOrder = () => {
    const json = JSON.parse(exportIn(/json/i));
    const column = json.columns[0];
    return {
      groups: column.groups.map(group => group.name),
      groupCards: column.groups.map(group => group.cards.map(card => card.content)),
      cards: column.cards.map(card => card.content),
      comments: column.cards.find(card => card.content === 'Mid card').comments,
      groupComments: column.groups.find(group => group.name === 'New group').comments
    };
  };

  afterEach(() => {
    boardContext = mockBoardContext;
  });

  test('exports newest groups and cards first, grouped cards oldest first and comments by time', () => {
    boardContext = orderContext(false);
    render(<ExportBoardModal {...mockProps} />);

    expect(exportedOrder()).toEqual({
      groups: ['New group', 'Old group'],
      groupCards: [['Early grouped', 'Late grouped'], ['Other grouped']],
      cards: ['New card', 'Mid card', 'Old card'],
      comments: ['First', 'Reply', 'Untimed'],
      groupComments: ['Earlier', 'Later']
    });

    const csvCards = exportIn(/csv/i).split('\n').slice(1).map(row => row.split(',')[2]).filter(Boolean);
    expect(csvCards).toEqual([
      'Early grouped', 'Late grouped', 'Other grouped', 'New card', 'Mid card', 'Old card'
    ]);
    const markdown = exportIn(/markdown/i);
    expect(markdown.indexOf('New group')).toBeLessThan(markdown.indexOf('Old group'));
    expect(markdown.indexOf('First')).toBeLessThan(markdown.indexOf('Reply'));
  });

  test('exports groups and cards by votes when sorting by votes', () => {
    boardContext = orderContext(true);
    render(<ExportBoardModal {...mockProps} />);

    const order = exportedOrder();
    expect(order.groups).toEqual(['Old group', 'New group']);
    expect(order.groupCards).toEqual([['Other grouped'], ['Early grouped', 'Late grouped']]);
    expect(order.cards).toEqual(['New card', 'Mid card', 'Old card']);
    expect(order.comments).toEqual(['First', 'Reply', 'Untimed']);

    const plainText = exportIn(/plain text/i);
    expect(plainText.indexOf('Old group')).toBeLessThan(plainText.indexOf('New group'));
  });

  test('sorts by the votes the current user can see before Discuss', () => {
    const context = orderContext(true);
    context.user = { uid: 'me' };
    context.retrospectiveMode = true;
    context.workflowPhase = 'INTERACTIONS';
    const { cards } = context.columns.column1;
    cards.a_card.voters = { me: 1 };
    cards.b_card.voters = { other: 5 };
    cards.c_card.voters = { other: 3 };
    boardContext = context;
    render(<ExportBoardModal {...mockProps} />);

    expect(exportedOrder().cards).toEqual(['Old card', 'New card', 'Mid card']);
  });

  test('ranks the current user\'s downvotes by size before Discuss, like the board', () => {
    const context = orderContext(true);
    context.user = { uid: 'me' };
    context.retrospectiveMode = true;
    context.workflowPhase = 'INTERACTIONS';
    const { cards } = context.columns.column1;
    cards.a_card.voters = { other: 1 };
    cards.b_card.voters = { other: 5 };
    cards.c_card.voters = { me: -1 };
    boardContext = context;
    render(<ExportBoardModal {...mockProps} />);

    const json = JSON.parse(exportIn(/json/i));
    expect(json.columns[0].cards.map(card => [card.content, card.votes])).toEqual([
      ['Mid card', -1], ['Old card', 0], ['New card', 0]
    ]);
  });
});
