import { render, screen, fireEvent, within } from '@testing-library/react';
import { vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import { setStepShortcutsOn } from '../hooks/useStepShortcuts';
import { WORKFLOW_PHASES } from '../utils/workflowUtils';
import StepSwitcher from './StepSwitcher';

vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

const setup = (overrides = {}) => {
  const context = {
    workflowPhase: WORKFLOW_PHASES.CREATION,
    retrospectiveMode: false,
    columns: {},
    goToPhase: vi.fn(),
    endFlow: vi.fn(),
    ...overrides
  };
  useBoardContext.mockReturnValue(context);
  render(<StepSwitcher />);
  return context;
};

const steps = () => within(screen.getByRole('group', { name: 'Steps' }));
const current = () => steps().getAllByRole('button').find(b => b.getAttribute('aria-current') === 'step');

describe('StepSwitcher', () => {
  afterEach(() => vi.restoreAllMocks());

  test('shows Board as current when no steps are running', () => {
    setup();
    expect(steps().getAllByRole('button').map(b => b.getAttribute('aria-label') || b.textContent))
      .toEqual(['Board', 'Health', 'Add', 'Group', 'Vote', 'Discuss', 'Poll']);
    expect(current()).toHaveAccessibleName('Board');
  });

  test('picking a step goes to it', () => {
    const context = setup();
    fireEvent.click(steps().getByRole('button', { name: 'Group' }));
    expect(context.goToPhase).toHaveBeenCalledWith(WORKFLOW_PHASES.GROUPING);
  });

  test('picking Board during Add confirms before revealing cards, even your own', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const context = setup({
      retrospectiveMode: true,
      user: { uid: 'u1' },
      columns: { a: { cards: { c1: { createdBy: 'u1' } } } }
    });
    expect(current()).toHaveTextContent('Add');

    fireEvent.click(steps().getByRole('button', { name: 'Board' }));
    expect(confirm).toHaveBeenCalled();
    expect(context.endFlow).not.toHaveBeenCalled();
  });

  test('a health check opened by a template shows as the current step and Board ends it', () => {
    const context = setup({ workflowPhase: WORKFLOW_PHASES.HEALTH_CHECK_RESULTS });
    expect(current()).toHaveTextContent('Health');

    fireEvent.click(steps().getByRole('button', { name: 'Board' }));
    expect(context.endFlow).toHaveBeenCalled();
  });

  describe('votes left', () => {
    const voting = (votesPerUser, used) => setup({
      retrospectiveMode: true,
      workflowPhase: WORKFLOW_PHASES.INTERACTIONS,
      votingEnabled: true,
      user: { uid: 'u1' },
      votesPerUser,
      getUserVoteCount: () => used
    });

    test('shows votes left on the Vote step', () => {
      voting(5, 2);
      expect(current()).toHaveAccessibleName('Vote, 3 votes left');
      expect(within(current()).getByText('3 votes left')).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Vote (3 left)' })).toBeInTheDocument();
    });

    test('marks the count when no votes are left', () => {
      voting(3, 3);
      expect(current()).toHaveAccessibleName('Vote, 0 votes left');
      expect(within(current()).getByText('0 votes left')).toHaveClass('depleted');
    });

    test('shows plain Vote when votes are unlimited', () => {
      voting(0, 2);
      expect(current()).toHaveAccessibleName('Vote');
      expect(current()).toHaveTextContent(/^Vote$/);
    });
  });

  describe('[ and ] shortcuts', () => {
    const press = (key, options = {}, target = document.body) => fireEvent.keyDown(target, { key, ...options });
    const inStep = workflowPhase => setup({ retrospectiveMode: true, workflowPhase });

    afterEach(() => localStorage.clear());

    test('] goes to the next step and [ to the previous one', () => {
      const context = inStep(WORKFLOW_PHASES.GROUPING);
      press(']');
      expect(context.goToPhase).toHaveBeenLastCalledWith(WORKFLOW_PHASES.INTERACTIONS);
      press('[');
      expect(context.goToPhase).toHaveBeenLastCalledWith(WORKFLOW_PHASES.CREATION);
    });

    test('] from Board starts at Add, and [ from Board does nothing', () => {
      const context = setup();
      press('[');
      expect(context.goToPhase).not.toHaveBeenCalled();
      press(']');
      expect(context.goToPhase).toHaveBeenCalledWith(WORKFLOW_PHASES.CREATION);
    });

    test('stops at Health and Poll without ending the steps', () => {
      const health = inStep(WORKFLOW_PHASES.HEALTH_CHECK_RESULTS);
      press('[');
      expect(health.goToPhase).not.toHaveBeenCalled();
      expect(health.endFlow).not.toHaveBeenCalled();
      press(']');
      expect(health.goToPhase).toHaveBeenCalledWith(WORKFLOW_PHASES.CREATION);
    });

    test('] from Poll does nothing', () => {
      const context = inStep(WORKFLOW_PHASES.POLL_RESULTS);
      press(']');
      expect(context.goToPhase).not.toHaveBeenCalled();
      expect(context.endFlow).not.toHaveBeenCalled();
    });

    test('ignores typing, menus, open dialogs, modifiers and key repeat', () => {
      const context = inStep(WORKFLOW_PHASES.GROUPING);
      const input = document.createElement('input');
      const textarea = document.createElement('textarea');
      const menu = document.createElement('div');
      menu.setAttribute('role', 'menu');
      const menuItem = document.createElement('button');
      menu.appendChild(menuItem);
      document.body.append(input, textarea, menu);

      press(']', {}, input);
      press(']', {}, textarea);
      press(']', {}, screen.getByRole('combobox', { name: 'Step' }));
      press(']', {}, menuItem);
      press(']', { ctrlKey: true });
      press(']', { metaKey: true });
      press(']', { altKey: true });
      press(']', { repeat: true });

      const dialog = document.createElement('div');
      dialog.setAttribute('aria-modal', 'true');
      document.body.appendChild(dialog);
      press(']');

      expect(context.goToPhase).not.toHaveBeenCalled();
      input.remove();
      textarea.remove();
      menu.remove();
      dialog.remove();
    });

    test('can be turned off', () => {
      setStepShortcutsOn(false);
      const context = inStep(WORKFLOW_PHASES.GROUPING);
      press(']');
      expect(context.goToPhase).not.toHaveBeenCalled();
      setStepShortcutsOn(true);
      press(']');
      expect(context.goToPhase).toHaveBeenCalledWith(WORKFLOW_PHASES.INTERACTIONS);
    });
  });
});
