import { renderHook, act } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setSearchShortcutOn, useSearchFilter } from './useSearchFilter';

const createMockProps = (overrides = {}) => ({
  columns: {
    'a_col1': {
      title: 'Good stuff',
      cards: {
        'card1': { content: 'Great teamwork', votes: 3, createdBy: 'user1' },
        'card2': { content: 'Fast delivery', votes: 1, createdBy: 'user2', comments: { c1: { content: 'Agreed!' } } },
      },
      groups: {
        'group1': { name: 'Positive things', cardIds: ['card1'], votes: 3 }
      }
    },
    'b_col2': {
      title: 'Bad stuff',
      cards: {
        'card3': { content: 'Too many meetings', votes: 5, createdBy: 'user1', groupId: 'group2' },
        'card4': { content: 'Build is slow', votes: 0, createdBy: 'user2' },
      },
      groups: {
        'group2': { name: 'Process issues', cardIds: ['card3'], votes: 5 }
      }
    }
  },
  ...overrides
});

describe('useSearchFilter', () => {
  let mockProps;

  beforeEach(() => {
    vi.clearAllMocks();
    mockProps = createMockProps();
  });

  describe('isFiltering', () => {
    it('should be false when no search query is active', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      expect(result.current.isFiltering).toBe(false);
    });

    it('should be true when searchQuery has text', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('team');
      });
      expect(result.current.isFiltering).toBe(true);
    });

    it('should be false when searchQuery is whitespace only', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('   ');
      });
      expect(result.current.isFiltering).toBe(false);
    });
  });

  describe('matchingCardIds — text search', () => {
    it('should return all cards when no search is active', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      expect(result.current.matchingCardIds.size).toBe(4);
      expect(result.current.matchingCardIds.has('card1')).toBe(true);
      expect(result.current.matchingCardIds.has('card2')).toBe(true);
      expect(result.current.matchingCardIds.has('card3')).toBe(true);
      expect(result.current.matchingCardIds.has('card4')).toBe(true);
    });

    it('should filter by search query in card content (case-insensitive)', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('TEAM');
      });
      expect(result.current.matchingCardIds.has('card1')).toBe(true);
      expect(result.current.matchingCardIds.has('card2')).toBe(false);
      expect(result.current.matchingCardIds.size).toBe(1);
    });

    it('should filter by search query in comment content', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('Agreed');
      });
      expect(result.current.matchingCardIds.has('card2')).toBe(true);
      expect(result.current.matchingCardIds.size).toBe(1);
    });

    it('should handle partial string matches', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('meet');
      });
      expect(result.current.matchingCardIds.has('card3')).toBe(true); // 'Too many meetings'
      expect(result.current.matchingCardIds.size).toBe(1);
    });

    it('should return all cards when search query is whitespace', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('   ');
      });
      expect(result.current.matchingCardIds.size).toBe(4);
      expect(result.current.isFiltering).toBe(false);
    });
  });

  describe('matchingCardIds — hidden cards during Add', () => {
    const renderWithPhase = (initialProps) => renderHook(
      (props) => useSearchFilter(props),
      { initialProps }
    );

    it('does not match other people\'s hidden cards during Add, even by comment text', () => {
      const { result } = renderWithPhase({ ...mockProps, userId: 'user1', retrospectiveMode: true, workflowPhase: 'CREATION' });
      act(() => {
        result.current.setSearchQuery('delivery');
      });
      expect(result.current.matchingCardIds.has('card2')).toBe(false);
      expect(result.current.matchingCardIds.size).toBe(0);

      act(() => {
        result.current.setSearchQuery('Agreed');
      });
      expect(result.current.matchingCardIds.has('card2')).toBe(false);
    });

    it('still matches the current user\'s own cards during Add', () => {
      const { result } = renderWithPhase({ ...mockProps, userId: 'user1', retrospectiveMode: true, workflowPhase: 'CREATION' });
      act(() => {
        result.current.setSearchQuery('team');
      });
      expect(result.current.matchingCardIds.has('card1')).toBe(true);
      expect(result.current.matchingCardIds.size).toBe(1);
    });

    it('does not match other people\'s comments on the user\'s own card during Add', () => {
      const columns = {
        a_col1: {
          title: 'Good stuff',
          cards: {
            card1: {
              content: 'Great teamwork',
              createdBy: 'user1',
              comments: {
                c1: { content: 'Secret feedback', createdBy: 'user2' },
                c2: { content: 'My own note', createdBy: 'user1' },
              },
            },
          },
        },
      };
      const { result } = renderWithPhase({ columns, userId: 'user1', retrospectiveMode: true, workflowPhase: 'CREATION' });
      act(() => {
        result.current.setSearchQuery('Secret');
      });
      expect(result.current.matchingCardIds.has('card1')).toBe(false);

      act(() => {
        result.current.setSearchQuery('own note');
      });
      expect(result.current.matchingCardIds.has('card1')).toBe(true);
    });

    it('matches hidden cards again once they are revealed', () => {
      const { result, rerender } = renderWithPhase({ ...mockProps, userId: 'user1', retrospectiveMode: true, workflowPhase: 'CREATION' });
      act(() => {
        result.current.setSearchQuery('delivery');
      });
      expect(result.current.matchingCardIds.has('card2')).toBe(false);

      rerender({ ...mockProps, userId: 'user1', retrospectiveMode: true, workflowPhase: 'GROUPING' });
      expect(result.current.matchingCardIds.has('card2')).toBe(true);

      rerender({ ...mockProps, userId: 'user1', retrospectiveMode: false, workflowPhase: 'CREATION' });
      expect(result.current.matchingCardIds.has('card2')).toBe(true);
    });
  });

  describe('structured filters — others\' hidden votes, comments and reactions', () => {
    const columns = {
      a_col1: {
        title: 'Cards',
        cards: {
          others: {
            content: 'Others voted and commented',
            createdBy: 'user2',
            votes: 3,
            voters: { user2: 1, user3: 2 },
            comments: { c1: { content: 'Hidden', createdBy: 'user2' } },
            reactions: { '👍': { count: 1, users: { user2: true } } },
          },
          mine: {
            content: 'I voted and commented',
            createdBy: 'user1',
            votes: 1,
            voters: { user1: 1 },
            comments: { c2: { content: 'Mine', createdBy: 'user1' } },
            reactions: { '🎉': { count: 1, users: { user1: true } } },
          },
          none: { content: 'Nothing here', createdBy: 'user2', votes: 0 },
        },
      },
    };
    const renderFiltered = (initialProps) => renderHook(
      (props) => useSearchFilter(props),
      { initialProps: { columns, userId: 'user1', ...initialProps } }
    );
    const matchesFor = (result, filterKey, value) => {
      act(() => {
        result.current.setFilterValue(filterKey, value);
      });
      const ids = [...result.current.matchingCardIds].sort();
      act(() => {
        result.current.clearFilters();
      });
      return ids;
    };

    it.each(['GROUPING', 'INTERACTIONS'])('only counts the user\'s own interactions during %s', (workflowPhase) => {
      const { result } = renderFiltered({ retrospectiveMode: true, workflowPhase });
      expect(matchesFor(result, 'votesPreset', 'has-votes')).toEqual(['mine']);
      expect(matchesFor(result, 'votesPreset', 'no-votes')).toEqual(['none', 'others']);
      expect(matchesFor(result, 'votesPreset', 'top')).toEqual(['mine']);
      expect(matchesFor(result, 'hasComments', true)).toEqual(['mine']);
      expect(matchesFor(result, 'hasComments', false)).toEqual(['none', 'others']);
      expect(matchesFor(result, 'hasReactions', true)).toEqual(['mine']);
      expect(matchesFor(result, 'hasReactions', false)).toEqual(['none', 'others']);
    });

    it.each([
      ['in Discuss', { retrospectiveMode: true, workflowPhase: 'RESULTS' }],
      ['outside a run', { retrospectiveMode: false, workflowPhase: 'CREATION' }],
    ])('counts everyone\'s interactions %s', (_label, props) => {
      const { result } = renderFiltered(props);
      expect(matchesFor(result, 'votesPreset', 'has-votes')).toEqual(['mine', 'others']);
      expect(matchesFor(result, 'votesPreset', 'no-votes')).toEqual(['none']);
      expect(matchesFor(result, 'votesPreset', 'top')).toEqual(['others']);
      expect(matchesFor(result, 'hasComments', true)).toEqual(['mine', 'others']);
      expect(matchesFor(result, 'hasReactions', true)).toEqual(['mine', 'others']);
    });
  });

  describe('matchingGroupIds', () => {
    it('should return empty set when no search is active', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      expect(result.current.matchingGroupIds.size).toBe(0);
    });

    it('should include group if any card inside matches search', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('teamwork');
      });
      expect(result.current.matchingGroupIds.has('group1')).toBe(true);
      expect(result.current.matchingGroupIds.size).toBe(1);
    });

    it('should include group if group name matches search query', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('Process');
      });
      expect(result.current.matchingGroupIds.has('group2')).toBe(true);
    });

    it('should include group if group name matches even when no card matches', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('positive');
      });
      expect(result.current.matchingGroupIds.has('group1')).toBe(true);
      expect(result.current.matchingGroupIds.size).toBe(1);
    });

    it('should exclude group if no cards match and name does not match', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('xyznonexistent');
      });
      expect(result.current.matchingGroupIds.size).toBe(0);
    });

    it('should handle groups with missing cardIds property', () => {
      const props = createMockProps({
        columns: {
          'a_col1': {
            title: 'Test',
            cards: { 'card1': { content: 'test', votes: 1, createdBy: 'user1' } },
            groups: { 'group1': { name: 'Test group' } }
          }
        }
      });
      const { result } = renderHook(() => useSearchFilter(props));
      act(() => {
        result.current.setSearchQuery('test');
      });
      // Groups without cardIds are skipped
      expect(result.current.matchingGroupIds.has('group1')).toBe(false);
    });
  });

  describe('clearSearch', () => {
    it('should reset search query to empty string', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('test');
      });
      expect(result.current.isFiltering).toBe(true);
      act(() => {
        result.current.clearSearch();
      });
      expect(result.current.searchQuery).toBe('');
      expect(result.current.isFiltering).toBe(false);
    });
  });

  describe('openSearch', () => {
    it('should set isOpen to true', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      expect(result.current.isOpen).toBe(false);
      act(() => {
        result.current.openSearch();
      });
      expect(result.current.isOpen).toBe(true);
    });

    it('should set focus on searchInputRef', () => {
      vi.useFakeTimers();
      const { result } = renderHook(() => useSearchFilter(mockProps));
      const mockFocus = vi.fn();
      result.current.searchInputRef.current = { focus: mockFocus };
      act(() => {
        result.current.openSearch();
      });
      act(() => {
        vi.runAllTimers();
      });
      expect(mockFocus).toHaveBeenCalled();
      vi.useRealTimers();
    });
  });

  describe('closeSearch', () => {
    it('should set isOpen to false', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.openSearch();
      });
      expect(result.current.isOpen).toBe(true);
      act(() => {
        result.current.closeSearch();
      });
      expect(result.current.isOpen).toBe(false);
    });

    it('should clear search query when closing', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('test');
        result.current.openSearch();
      });
      act(() => {
        result.current.closeSearch();
      });
      expect(result.current.searchQuery).toBe('');
      expect(result.current.isOpen).toBe(false);
    });
  });

  describe('Escape key', () => {
    const pressEscapeOn = (element, { preventDefault = false } = {}) => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      if (preventDefault) {
        event.preventDefault();
      }
      act(() => {
        element.dispatchEvent(event);
      });
    };

    const renderOpenWithQuery = () => {
      const hook = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        hook.result.current.openSearch();
        hook.result.current.setSearchQuery('test');
      });
      return hook;
    };

    let searchBar;
    let outside;
    beforeEach(() => {
      searchBar = document.createElement('div');
      searchBar.className = 'search-filter-bar';
      searchBar.appendChild(document.createElement('input'));
      outside = document.createElement('textarea');
      document.body.append(searchBar, outside);
    });

    afterEach(() => {
      searchBar.remove();
      outside.remove();
    });

    it('closes and clears search when pressed inside the search bar', () => {
      const { result } = renderOpenWithQuery();
      pressEscapeOn(searchBar.querySelector('input'));
      expect(result.current.isOpen).toBe(false);
      expect(result.current.searchQuery).toBe('');
    });

    it('leaves search open when pressed outside the search UI', () => {
      const { result } = renderOpenWithQuery();
      pressEscapeOn(outside);
      expect(result.current.isOpen).toBe(true);
      expect(result.current.searchQuery).toBe('test');
    });

    it('ignores an Escape that was already handled', () => {
      const { result } = renderOpenWithQuery();
      pressEscapeOn(searchBar.querySelector('input'), { preventDefault: true });
      expect(result.current.isOpen).toBe(true);
      expect(result.current.searchQuery).toBe('test');
    });
  });

  describe('totalCards and matchingCount', () => {
    it('should return correct totalCards count', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      expect(result.current.totalCards).toBe(4);
    });

    it('should return matching count equal to total when no search', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      expect(result.current.matchingCount).toBe(result.current.totalCards);
    });

    it('should return reduced matching count when search is applied', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('team');
      });
      expect(result.current.matchingCount).toBe(1);
      expect(result.current.totalCards).toBe(4);
    });

    it('should return 0 totalCards and matchingCount when columns is null', () => {
      const { result } = renderHook(() => useSearchFilter(createMockProps({ columns: null })));
      expect(result.current.totalCards).toBe(0);
      expect(result.current.matchingCount).toBe(0);
    });

    it('should handle columns with no cards', () => {
      const props = createMockProps({
        columns: { 'a_col1': { title: 'Empty', cards: {} } }
      });
      const { result } = renderHook(() => useSearchFilter(props));
      expect(result.current.totalCards).toBe(0);
    });

    it('should return 0 matching when search finds nothing', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('xyznonexistent');
      });
      expect(result.current.matchingCardIds.size).toBe(0);
      expect(result.current.matchingCount).toBe(0);
    });
  });

  describe('state setters', () => {
    it('should update searchQuery', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.setSearchQuery('test');
      });
      expect(result.current.searchQuery).toBe('test');
    });
  });

  describe('edge cases', () => {
    it('should handle columns with missing cards property', () => {
      const props = createMockProps({
        columns: { 'a_col1': { title: 'No cards' } }
      });
      const { result } = renderHook(() => useSearchFilter(props));
      expect(result.current.totalCards).toBe(0);
      expect(result.current.matchingCardIds.size).toBe(0);
    });

    it('should handle cards with no comments', () => {
      const props = createMockProps({
        columns: {
          'a_col1': {
            title: 'Test',
            cards: { 'card1': { content: 'test', votes: 1, createdBy: 'user1' } }
          }
        }
      });
      const { result } = renderHook(() => useSearchFilter(props));
      act(() => {
        result.current.setSearchQuery('comment');
      });
      expect(result.current.matchingCardIds.has('card1')).toBe(false);
    });
  });

  describe('keyboard shortcuts', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const press = (init) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      act(() => {
        document.dispatchEvent(event);
      });
      return event;
    };

    it.each([
      ['Ctrl', { ctrlKey: true }],
      ['Cmd', { metaKey: true }]
    ])('%s+Shift+F (uppercase key) opens search and toggles the filter panel', (_label, modifier) => {
      const { result } = renderHook(() => useSearchFilter(mockProps));

      const event = press({ key: 'F', shiftKey: true, ...modifier });
      expect(event.defaultPrevented).toBe(true);
      expect(result.current.isOpen).toBe(true);
      expect(result.current.isFilterPanelOpen).toBe(true);

      press({ key: 'F', shiftKey: true, ...modifier });
      expect(result.current.isFilterPanelOpen).toBe(false);
      expect(result.current.isOpen).toBe(true);
    });

    it('Ctrl+Shift+F does not also run the plain Ctrl+F branch', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.openSearch();
      });
      const mockFocus = vi.fn();
      result.current.searchInputRef.current = { focus: mockFocus };

      press({ key: 'F', shiftKey: true, ctrlKey: true });

      expect(result.current.isFilterPanelOpen).toBe(true);
      expect(mockFocus).not.toHaveBeenCalled();
    });

    it('Ctrl+F with Caps Lock (uppercase key) opens search without the filter panel', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));

      const event = press({ key: 'F', ctrlKey: true });

      expect(event.defaultPrevented).toBe(true);
      expect(result.current.isOpen).toBe(true);
      expect(result.current.isFilterPanelOpen).toBe(false);
    });

    it('Ctrl+F with Caps Lock focuses search when it is already open', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.openSearch();
      });
      const mockFocus = vi.fn();
      result.current.searchInputRef.current = { focus: mockFocus };

      press({ key: 'F', ctrlKey: true });

      expect(mockFocus).toHaveBeenCalled();
    });

    it.each([
      ['Ctrl+F', { key: 'f', ctrlKey: true }],
      ['Cmd+F', { key: 'f', metaKey: true }],
      ['Ctrl+Shift+F', { key: 'F', ctrlKey: true, shiftKey: true }],
      ['Cmd+Shift+F', { key: 'F', metaKey: true, shiftKey: true }]
    ])('%s does nothing while a modal dialog is open', (_label, init) => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      const dialog = document.createElement('div');
      dialog.setAttribute('aria-modal', 'true');
      document.body.appendChild(dialog);

      try {
        const event = press(init);

        expect(event.defaultPrevented).toBe(false);
        expect(result.current.isOpen).toBe(false);
        expect(result.current.isFilterPanelOpen).toBe(false);
      } finally {
        dialog.remove();
      }
    });
  });

  describe('/ shortcut', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
      document.body.innerHTML = '';
    });

    const pressSlash = (target = document.body, init = {}) => {
      const event = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true, ...init });
      act(() => {
        target.dispatchEvent(event);
      });
      return event;
    };

    it('opens search and focuses the input without typing the /', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      const input = document.createElement('input');
      document.body.appendChild(input);
      result.current.searchInputRef.current = input;

      const event = pressSlash();
      act(() => {
        vi.runAllTimers();
      });

      expect(event.defaultPrevented).toBe(true);
      expect(result.current.isOpen).toBe(true);
      expect(input).toHaveFocus();
      expect(input.value).toBe('');
      expect(result.current.searchQuery).toBe('');
    });

    it('refocuses the open search input without clearing the query', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      act(() => {
        result.current.openSearch();
        result.current.setSearchQuery('teamwork');
      });
      const mockFocus = vi.fn();
      result.current.searchInputRef.current = { focus: mockFocus };

      const event = pressSlash();

      expect(event.defaultPrevented).toBe(true);
      expect(mockFocus).toHaveBeenCalled();
      expect(result.current.isOpen).toBe(true);
      expect(result.current.searchQuery).toBe('teamwork');
    });

    it.each([
      ['an input', () => document.createElement('input')],
      ['a textarea', () => document.createElement('textarea')],
      ['a select', () => document.createElement('select')],
      ['a contenteditable element', () => {
        const el = document.createElement('div');
        Object.defineProperty(el, 'isContentEditable', { value: true });
        return el;
      }]
    ])('is typed normally into %s', (_label, createTarget) => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      const target = createTarget();
      document.body.appendChild(target);

      const event = pressSlash(target);

      expect(event.defaultPrevented).toBe(false);
      expect(result.current.isOpen).toBe(false);
    });

    it('does nothing while a modal dialog is open', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      const dialog = document.createElement('div');
      dialog.setAttribute('aria-modal', 'true');
      document.body.appendChild(dialog);

      const event = pressSlash();

      expect(event.defaultPrevented).toBe(false);
      expect(result.current.isOpen).toBe(false);
    });

    it('does nothing inside an open menu', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      const menu = document.createElement('div');
      menu.setAttribute('role', 'menu');
      const item = document.createElement('button');
      menu.appendChild(item);
      document.body.appendChild(menu);

      pressSlash(item);

      expect(result.current.isOpen).toBe(false);
    });

    it.each([
      ['Ctrl', { ctrlKey: true }],
      ['Cmd', { metaKey: true }],
      ['Alt', { altKey: true }]
    ])('ignores %s+/', (_label, modifier) => {
      const { result } = renderHook(() => useSearchFilter(mockProps));

      pressSlash(document.body, modifier);

      expect(result.current.isOpen).toBe(false);
    });

    it('ignores a / that was already handled', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      const event = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
      event.preventDefault();
      act(() => {
        document.body.dispatchEvent(event);
      });

      expect(result.current.isOpen).toBe(false);
    });

    it('is ignored when turned off, while Ctrl+F still opens search', () => {
      setSearchShortcutOn(false);
      try {
        const { result } = renderHook(() => useSearchFilter(mockProps));

        const event = pressSlash();
        expect(event.defaultPrevented).toBe(false);
        expect(result.current.isOpen).toBe(false);

        act(() => {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
        });
        expect(result.current.isOpen).toBe(true);
      } finally {
        setSearchShortcutOn(true);
      }
    });
  });

  describe('search input reference', () => {
    it('should provide searchInputRef', () => {
      const { result } = renderHook(() => useSearchFilter(mockProps));
      expect(result.current.searchInputRef).toBeDefined();
      expect(result.current.searchInputRef).toHaveProperty('current');
    });
  });
});
