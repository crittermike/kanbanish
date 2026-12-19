import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { useState } from 'react';
import '@testing-library/jest-dom';
import { vi, describe, test, beforeEach, expect } from 'vitest';
import SettingsPanel from './SettingsPanel';

// Mock NotificationContext
vi.mock('../context/NotificationContext', () => ({
  useNotification: () => ({
    showNotification: vi.fn(),
    notification: { message: '', show: false }
  })
}));

// Mock Timer component
vi.mock('./Timer', () => ({
  default: () => <div data-testid="timer" />
}));

describe('SettingsPanel', () => {
  const defaultProps = {
    copyShareUrl: vi.fn(),
    handleExportBoard: vi.fn(),
    votingEnabled: true,
    updateVotingEnabled: vi.fn(),
    downvotingEnabled: true,
    updateDownvotingEnabled: vi.fn(),
    multipleVotesAllowed: false,
    updateMultipleVotesAllowed: vi.fn(),
    retrospectiveMode: false,
    sortDropdownOpen: true,
    setSortDropdownOpen: vi.fn(),
    resetAllVotes: vi.fn(),
    darkMode: true,
    updateDarkMode: vi.fn(),
    showDisplayNames: false,
    updateShowDisplayNames: vi.fn(),
    votesPerUser: 0,
    updateVotesPerUser: vi.fn(),
    backgroundId: 'none',
    setBoardBackground: vi.fn(),
    onStartNextBoard: vi.fn(),
    onOpenLinkPrevious: vi.fn(),
    onUnlinkSeries: vi.fn(),
    showSort: true,
    sortByVotes: false,
    setSortByVotes: vi.fn(),
  };

  const openActions = () => fireEvent.click(screen.getByRole('button', { name: 'Board actions' }));

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Header buttons', () => {
    test('keeps only timer, board actions and settings in the header', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} />);
      expect(screen.queryByRole('button', { name: /share/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /theme/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^sort/i })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Board actions' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Board settings' })).toBeInTheDocument();
    });
  });

  describe('Settings dialog', () => {
    test('groups preferences under Voting and Board with no tabs', () => {
      render(<SettingsPanel {...defaultProps} />);

      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      const voting = screen.getByRole('region', { name: 'Voting' });
      const board = screen.getByRole('region', { name: 'Board' });

      expect(within(voting).getByRole('switch', { name: 'Allow voting' })).toBeVisible();
      expect(within(voting).getByText('Votes per person')).toBeVisible();
      expect(within(voting).getByRole('switch', { name: 'Allow downvoting' })).toBeVisible();
      expect(within(voting).getByRole('switch', { name: 'Allow users to vote multiple times on the same card' })).toBeVisible();

      expect(within(board).getByRole('switch', { name: 'Anonymous' })).toBeVisible();
      expect(within(board).queryByRole('switch', { name: /retro/i })).not.toBeInTheDocument();
      expect(within(board).getByRole('switch', { name: 'Custom background' })).toBeVisible();
    });

    test('holds preferences only, no one-off actions', () => {
      render(<SettingsPanel {...defaultProps} />);
      const dialog = screen.getByRole('dialog');

      for (const name of ['Export board', 'Start next board', 'Link to previous board', 'Reset all votes']) {
        expect(within(dialog).queryByRole('button', { name })).not.toBeInTheDocument();
      }
      expect(within(dialog).queryByText('Theme')).not.toBeInTheDocument();
      expect(within(dialog).queryByText(/sort/i)).not.toBeInTheDocument();
    });

    test('hides vote rules when voting is off', () => {
      render(<SettingsPanel {...defaultProps} votingEnabled={false} />);
      expect(screen.queryByText('Votes per person')).not.toBeInTheDocument();
      expect(screen.queryByRole('switch', { name: 'Allow downvoting' })).not.toBeInTheDocument();
    });

    test('toggling voting calls updateVotingEnabled', () => {
      render(<SettingsPanel {...defaultProps} />);
      fireEvent.click(screen.getByRole('switch', { name: 'Allow voting' }));
      expect(defaultProps.updateVotingEnabled).toHaveBeenCalledWith(false);
    });

    test('Anonymous is the inverse of display names', () => {
      render(<SettingsPanel {...defaultProps} showDisplayNames={true} />);
      const anonymous = screen.getByRole('switch', { name: 'Anonymous' });
      expect(anonymous).toHaveAttribute('aria-checked', 'false');
      fireEvent.click(anonymous);
      expect(defaultProps.updateShowDisplayNames).toHaveBeenCalledWith(false);
    });

    describe('Custom votes per person', () => {
      const typeDigits = (input, digits) => {
        let text = '';
        for (const digit of digits) {
          text += digit;
          fireEvent.change(input, { target: { value: text } });
        }
      };

      test('typing 30 saves 30 once, on Enter, and keeps showing it', () => {
        render(<SettingsPanel {...defaultProps} />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });

        typeDigits(input, '30');
        expect(defaultProps.updateVotesPerUser).not.toHaveBeenCalled();
        expect(input).toHaveValue(30);

        fireEvent.keyDown(input, { key: 'Enter' });
        fireEvent.blur(input);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledTimes(1);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledWith(30);
        expect(input).toHaveValue(30);
      });

      test('saves 55 on blur', () => {
        render(<SettingsPanel {...defaultProps} />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });

        typeDigits(input, '55');
        fireEvent.blur(input);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledTimes(1);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledWith(55);
      });

      test('clamps values above 99 to 99', () => {
        render(<SettingsPanel {...defaultProps} />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });

        typeDigits(input, '150');
        fireEvent.blur(input);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledTimes(1);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledWith(99);
      });

      test('clearing a custom limit and leaving resets it to Unlimited', () => {
        render(<SettingsPanel {...defaultProps} votesPerUser={7} />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });
        expect(input).toHaveValue(7);

        fireEvent.change(input, { target: { value: '' } });
        fireEvent.blur(input);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledTimes(1);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledWith(0);
      });

      test('leaving without changes saves nothing', () => {
        render(<SettingsPanel {...defaultProps} votesPerUser={7} />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });

        fireEvent.focus(input);
        fireEvent.blur(input);
        typeDigits(input, '7');
        fireEvent.blur(input);
        expect(defaultProps.updateVotesPerUser).not.toHaveBeenCalled();
      });

      test('saves the typed limit when Escape closes Settings', () => {
        const StatefulPanel = () => {
          const [open, setOpen] = useState(true);
          return <SettingsPanel {...defaultProps} sortDropdownOpen={open} setSortDropdownOpen={setOpen} />;
        };
        render(<StatefulPanel />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });

        typeDigits(input, '30');
        fireEvent.keyDown(input, { key: 'Escape' });
        expect(screen.queryByRole('spinbutton', { name: 'Custom votes per person' })).not.toBeInTheDocument();
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledTimes(1);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledWith(30);
      });

      test('preset buttons still save right away', () => {
        render(<SettingsPanel {...defaultProps} />);
        fireEvent.click(screen.getByRole('button', { name: '5' }));
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledWith(5);
      });

      test('keeps a typed value when someone else changes the limit mid-edit', () => {
        const { rerender } = render(<SettingsPanel {...defaultProps} votesPerUser={0} />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });

        typeDigits(input, '30');
        rerender(<SettingsPanel {...defaultProps} votesPerUser={5} />);
        expect(input).toHaveValue(30);

        fireEvent.keyDown(input, { key: 'Enter' });
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledTimes(1);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledWith(30);
        expect(input).toHaveValue(30);

        rerender(<SettingsPanel {...defaultProps} votesPerUser={30} />);
        expect(input).toHaveValue(30);
      });

      test('keeps a cleared custom limit when someone else changes the limit mid-edit', () => {
        const { rerender } = render(<SettingsPanel {...defaultProps} votesPerUser={30} />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });

        fireEvent.change(input, { target: { value: '' } });
        rerender(<SettingsPanel {...defaultProps} votesPerUser={5} />);
        expect(input).toHaveValue(null);

        fireEvent.blur(input);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledTimes(1);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledWith(0);
      });

      test('saves a value again after someone else overrode an earlier save', () => {
        const { rerender } = render(<SettingsPanel {...defaultProps} votesPerUser={0} />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });

        typeDigits(input, '30');
        fireEvent.blur(input);
        rerender(<SettingsPanel {...defaultProps} votesPerUser={30} />);
        rerender(<SettingsPanel {...defaultProps} votesPerUser={5} />);
        expect(input).toHaveValue(null);

        typeDigits(input, '30');
        rerender(<SettingsPanel {...defaultProps} votesPerUser={10} />);
        fireEvent.blur(input);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledTimes(2);
        expect(defaultProps.updateVotesPerUser).toHaveBeenLastCalledWith(30);
      });

      test('saves a retyped value when someone else overrode it before the save came back', () => {
        const { rerender } = render(<SettingsPanel {...defaultProps} votesPerUser={0} />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });

        typeDigits(input, '30');
        fireEvent.blur(input);
        rerender(<SettingsPanel {...defaultProps} votesPerUser={5} />);

        fireEvent.change(input, { target: { value: '' } });
        typeDigits(input, '30');
        fireEvent.blur(input);
        expect(defaultProps.updateVotesPerUser).toHaveBeenCalledTimes(2);
        expect(defaultProps.updateVotesPerUser).toHaveBeenLastCalledWith(30);
      });

      test('a preset clears a typed draft', () => {
        render(<SettingsPanel {...defaultProps} votesPerUser={0} />);
        const input = screen.getByRole('spinbutton', { name: 'Custom votes per person' });

        typeDigits(input, '30');
        fireEvent.click(screen.getByRole('button', { name: '5' }));
        expect(defaultProps.updateVotesPerUser).toHaveBeenLastCalledWith(5);
        expect(input).toHaveValue(null);
      });
    });
  });

  describe('While the steps are running', () => {
    test('hides Allow voting but keeps vote rules', () => {
      render(<SettingsPanel {...defaultProps} votingEnabled={false} retrospectiveMode={true} />);

      expect(screen.queryByRole('switch', { name: 'Allow voting' })).not.toBeInTheDocument();
      expect(screen.getByText('Votes per person')).toBeVisible();
      expect(screen.getByRole('switch', { name: 'Allow downvoting' })).toBeVisible();
    });
  });

  describe('Custom background', () => {
    test('is off with no picker when the board uses the default background', () => {
      render(<SettingsPanel {...defaultProps} backgroundId="none" />);

      expect(screen.getByRole('switch', { name: 'Custom background' })).toHaveAttribute('aria-checked', 'false');
      expect(screen.queryByRole('tablist', { name: 'Background categories' })).not.toBeInTheDocument();
    });

    test('turning it on reveals the picker without changing the background', () => {
      render(<SettingsPanel {...defaultProps} backgroundId="none" />);

      fireEvent.click(screen.getByRole('switch', { name: 'Custom background' }));
      expect(screen.getByRole('tablist', { name: 'Background categories' })).toBeVisible();
      expect(screen.queryByRole('button', { name: /^Default/ })).not.toBeInTheDocument();
      expect(defaultProps.setBoardBackground).not.toHaveBeenCalled();
    });

    test('is on with the picker shown when the board has a background', () => {
      render(<SettingsPanel {...defaultProps} backgroundId="slate" />);

      expect(screen.getByRole('switch', { name: 'Custom background' })).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('button', { name: 'Slate (selected)' })).toBeVisible();
    });

    test('turning it off restores the default background', () => {
      render(<SettingsPanel {...defaultProps} backgroundId="slate" />);

      fireEvent.click(screen.getByRole('switch', { name: 'Custom background' }));
      expect(defaultProps.setBoardBackground).toHaveBeenCalledWith('none');
      expect(screen.queryByRole('tablist', { name: 'Background categories' })).not.toBeInTheDocument();
    });
  });

  describe('Board actions menu', () => {
    test('is closed until the button is clicked', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} />);
      const button = screen.getByRole('button', { name: 'Board actions' });

      expect(button).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();

      openActions();
      expect(button).toHaveAttribute('aria-expanded', 'true');
      const menu = screen.getByRole('menu', { name: 'Board actions' });
      expect(within(menu).getAllByRole('menuitem').map(i => i.textContent)).toEqual([
        'Copy board link',
        'Export board',
        'Start next board',
        'Link to previous board',
        'Reset all votes',
      ]);
    });

    test('sort options show the current choice and change it', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} sortByVotes={false} />);
      openActions();
      const group = screen.getByRole('group', { name: 'Sort by' });
      expect(within(group).getByRole('menuitemradio', { name: 'Newest' })).toHaveAttribute('aria-checked', 'true');
      expect(within(group).getByRole('menuitemradio', { name: 'Most votes' })).toHaveAttribute('aria-checked', 'false');

      fireEvent.click(screen.getByRole('menuitemradio', { name: 'Most votes' }));
      expect(defaultProps.setSortByVotes).toHaveBeenCalledWith(true);
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    test('selecting the current sort does not write', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} sortByVotes={true} />);
      openActions();
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'Most votes' }));
      expect(defaultProps.setSortByVotes).not.toHaveBeenCalled();
    });

    test('hides sort options when sorting is unavailable', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} showSort={false} />);
      openActions();
      expect(screen.queryByRole('group', { name: 'Sort by' })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitemradio')).not.toBeInTheDocument();
    });

    test('Copy board link copies the share URL', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} />);
      openActions();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Copy board link' }));
      expect(defaultProps.copyShareUrl).toHaveBeenCalled();
    });

    test('Dark mode switch shows the current theme and toggles it without closing', () => {
      const { rerender } = render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} darkMode={true} />);
      openActions();
      const item = screen.getByRole('menuitemcheckbox', { name: 'Dark mode' });
      expect(item).toHaveAttribute('aria-checked', 'true');
      fireEvent.click(item);
      expect(defaultProps.updateDarkMode).toHaveBeenCalledWith(false);
      expect(screen.getByRole('menu')).toBeInTheDocument();

      rerender(<SettingsPanel {...defaultProps} sortDropdownOpen={false} darkMode={false} />);
      expect(screen.getByRole('menuitemcheckbox', { name: 'Dark mode' })).toHaveAttribute('aria-checked', 'false');
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Dark mode' }));
      expect(defaultProps.updateDarkMode).toHaveBeenCalledWith(true);
    });

    test('runs export, series, and reset actions', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} previousBoardId="prev" />);

      const actions = [
        ['Export board', defaultProps.handleExportBoard],
        ['Start next board', defaultProps.onStartNextBoard],
        ['Link to previous board', defaultProps.onOpenLinkPrevious],
        ['Remove from series', defaultProps.onUnlinkSeries],
        ['Reset all votes', defaultProps.resetAllVotes],
      ];
      for (const [name, handler] of actions) {
        openActions();
        fireEvent.click(screen.getByRole('menuitem', { name }));
        expect(handler).toHaveBeenCalled();
      }
    });

    test('hides Remove from series when the board is not linked', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} />);
      openActions();
      expect(screen.queryByRole('menuitem', { name: 'Remove from series' })).not.toBeInTheDocument();
    });

    test('hides Reset all votes when voting is off', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} votingEnabled={false} />);
      openActions();
      expect(screen.queryByRole('menuitem', { name: 'Reset all votes' })).not.toBeInTheDocument();
    });

    test('Escape closes the menu and returns focus to the button', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} />);
      openActions();
      expect(screen.getByRole('menuitemradio', { name: 'Newest' })).toHaveFocus();

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Board actions' })).toHaveFocus();
    });

    test('arrow keys move between items', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} />);
      openActions();
      const menu = screen.getByRole('menu');

      fireEvent.keyDown(menu, { key: 'ArrowDown' });
      expect(screen.getByRole('menuitemradio', { name: 'Most votes' })).toHaveFocus();
      fireEvent.keyDown(menu, { key: 'ArrowDown' });
      expect(screen.getByRole('menuitem', { name: 'Copy board link' })).toHaveFocus();
      fireEvent.keyDown(menu, { key: 'End' });
      expect(screen.getByRole('menuitem', { name: 'Reset all votes' })).toHaveFocus();
      fireEvent.keyDown(menu, { key: 'ArrowUp' });
      expect(screen.getByRole('menuitemcheckbox', { name: 'Dark mode' })).toHaveFocus();
      fireEvent.keyDown(menu, { key: 'Home' });
      expect(screen.getByRole('menuitemradio', { name: 'Newest' })).toHaveFocus();
    });

    test('clicking outside closes the menu', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} />);
      openActions();
      fireEvent.mouseDown(document.body);
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });
  });

  describe('Dialog interactions', () => {
    test('does not render the dialog when closed', () => {
      render(<SettingsPanel {...defaultProps} sortDropdownOpen={false} />);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    test('Escape key closes the dialog once', () => {
      render(<SettingsPanel {...defaultProps} />);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(defaultProps.setSortDropdownOpen).toHaveBeenCalledTimes(1);
      expect(defaultProps.setSortDropdownOpen).toHaveBeenCalledWith(false);
    });

    test('clicking overlay closes the dialog', () => {
      render(<SettingsPanel {...defaultProps} />);
      fireEvent.click(document.querySelector('.modal-overlay'));
      expect(defaultProps.setSortDropdownOpen).toHaveBeenCalledWith(false);
    });

    const StatefulPanel = () => {
      const [open, setOpen] = useState(false);
      return <SettingsPanel {...defaultProps} sortDropdownOpen={open} setSortDropdownOpen={setOpen} />;
    };

    const openSettingsWithKeyboard = async () => {
      const gear = screen.getByRole('button', { name: 'Board settings' });
      gear.focus();
      fireEvent.click(gear);
      const dialog = screen.getByRole('dialog', { name: 'Board Settings' });
      await waitFor(() => expect(dialog).toContainElement(document.activeElement));
      return { gear, dialog };
    };

    test('moves focus into the dialog when it opens', async () => {
      render(<StatefulPanel />);
      const { dialog } = await openSettingsWithKeyboard();
      expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus();
    });

    test('Tab and Shift+Tab wrap within the dialog', async () => {
      render(<StatefulPanel />);
      const { dialog } = await openSettingsWithKeyboard();
      const focusable = dialog.querySelectorAll('button:not([disabled]), input:not([disabled])');
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      last.focus();
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(first).toHaveFocus();

      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(last).toHaveFocus();
    });

    test('returns focus to the Board settings button after Escape', async () => {
      render(<StatefulPanel />);
      const { gear } = await openSettingsWithKeyboard();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(gear).toHaveFocus();
    });

    test('returns focus to the Board settings button after the close button', async () => {
      render(<StatefulPanel />);
      const { gear, dialog } = await openSettingsWithKeyboard();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(gear).toHaveFocus();
    });

    test('clicking inside the modal does not close it', () => {
      render(<SettingsPanel {...defaultProps} />);
      fireEvent.click(document.querySelector('.modal-container'));
      expect(defaultProps.setSortDropdownOpen).not.toHaveBeenCalled();
    });
  });
});
