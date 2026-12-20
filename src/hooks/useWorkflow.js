import { useCallback } from 'react';
import { sortColumnEntries } from '../utils/columnOrder';
import { serverNow } from '../utils/serverTime';
import { WORKFLOW_PHASES, hasCardAddedSince } from '../utils/workflowUtils';

const isHealthOrPoll = phase => [
  WORKFLOW_PHASES.HEALTH_CHECK, WORKFLOW_PHASES.HEALTH_CHECK_RESULTS,
  WORKFLOW_PHASES.POLL, WORKFLOW_PHASES.POLL_RESULTS
].includes(phase);

/**
 * Hook for workflow phase transitions and results navigation.
 *
 * Manages the Health → Add → Group → Vote → Discuss → Poll steps: starting
 * and ending a run, jumping between steps, and navigating the sorted results
 * view. `retrospectiveMode` means a run is in progress.
 *
 * @param {Object} params
 * @param {Function} params.updateBoardSettings - Function to update board settings in Firebase
 * @param {Object} params.columns - Board columns data
 * @param {Object} [params.columnOrder] - The board's columnId → rank map (display order)
 * @param {string} params.workflowPhase - Current workflow phase
 * @param {boolean} params.retrospectiveMode - Whether a run is in progress
 * @param {number} params.resultsViewIndex - Current results view index
 * @param {Function} params.removeAllGrouping - Function to remove card groups
 * @param {number|null} params.flowStartedAt - When the current run started
 * @param {Function} params.resetPoll - Clears poll answers
 * @param {Function} params.resetHealthCheck - Clears health check answers
 * @param {Function} params.resetDiscussedItems - Clears the Discuss step's discussed marks
 * @param {Function} [params.showNotification] - Shows an error toast when a write fails
 * @returns {Object} Workflow operations
 */
export const useWorkflow = ({
  updateBoardSettings, columns, columnOrder, workflowPhase, retrospectiveMode = false,
  resultsViewIndex, removeAllGrouping, flowStartedAt = null, resetPoll, resetHealthCheck,
  resetDiscussedItems, showNotification
}) => {
  // A new run starts without earlier health check and poll answers or discussed marks
  const startFlow = useCallback((phase = WORKFLOW_PHASES.CREATION) => {
    resetHealthCheck?.();
    resetPoll?.();
    resetDiscussedItems?.();
    updateBoardSettings({
      retrospectiveMode: true,
      votingEnabled: true,
      workflowPhase: phase,
      resultsViewIndex: 0,
      flowStartedAt: serverNow()
    });
  }, [updateBoardSettings, resetHealthCheck, resetPoll, resetDiscussedItems]);

  // Groups and votes stay on the board
  const endFlow = useCallback(() => {
    updateBoardSettings({
      retrospectiveMode: false,
      workflowPhase: WORKFLOW_PHASES.CREATION,
      resultsViewIndex: 0
    });
  }, [updateBoardSettings]);

  // Jumps to a step, starting a run first if none is in progress
  const goToPhase = useCallback(phase => {
    if (!retrospectiveMode) {
      // A health check opened by a template carries on into the steps with its answers
      if (isHealthOrPoll(workflowPhase)) {
        resetDiscussedItems?.();
        updateBoardSettings({
          retrospectiveMode: true,
          votingEnabled: true,
          workflowPhase: phase,
          resultsViewIndex: 0,
          flowStartedAt: serverNow()
        });
      } else {
        startFlow(phase);
      }
      return;
    }
    if (phase === workflowPhase) {
      return;
    }
    if (phase === WORKFLOW_PHASES.RESULTS) {
      updateBoardSettings({ workflowPhase: phase, resultsViewIndex: 0 });
      return;
    }
    if (phase !== WORKFLOW_PHASES.CREATION) {
      updateBoardSettings({ workflowPhase: phase });
      return;
    }

    // Going back to Add undoes this run's grouping; groups from earlier runs stay
    const hasGroups = Object.values(columns || {}).some(column =>
      Object.values(column.groups || {}).some(group =>
        !flowStartedAt || hasCardAddedSince(column, group, flowStartedAt)
      )
    );
    if (!hasGroups) {
      updateBoardSettings({ workflowPhase: phase });
      return;
    }
    if (!window.confirm('Going back to Add will undo grouping. This cannot be undone. Continue?')) {
      return;
    }
    // Settings write failures are reported by updateBoardSettings, so only grouping failures are toasted here
    removeAllGrouping(flowStartedAt).then(
      () => updateBoardSettings({ workflowPhase: phase }),
      error => {
        console.error('Failed to remove grouping:', error);
        showNotification?.('Couldn\'t undo grouping. Still on the current step — please try again.');
      }
    );
  }, [
    retrospectiveMode, workflowPhase, columns, flowStartedAt, startFlow, updateBoardSettings,
    removeAllGrouping, resetDiscussedItems, showNotification
  ]);

  // Get sorted items (cards and groups) for results view
  const getSortedItemsForResults = useCallback(() => {
    const allItems = [];

    // Walk columns in display order so tied items follow the columns people see
    sortColumnEntries(columns, columnOrder).forEach(([columnId, columnData]) => {

      // Add individual cards (not in groups)
      Object.keys(columnData.cards || {}).forEach(cardId => {
        const card = columnData.cards[cardId];
        if (!card.groupId) {
          allItems.push({
            type: 'card',
            id: cardId,
            columnId,
            data: card,
            votes: card.votes || 0
          });
        }
      });

      // Add groups
      Object.keys(columnData.groups || {}).forEach(groupId => {
        const group = columnData.groups[groupId];
        allItems.push({
          type: 'group',
          id: groupId,
          columnId,
          data: group,
          votes: group.votes || 0
        });
      });
    });

    // Sort by votes (descending); the stable sort keeps display order for ties
    return allItems.sort((a, b) => b.votes - a.votes);
  }, [columns, columnOrder]);

  // Results navigation
  const navigateResults = useCallback(direction => {
    if (workflowPhase !== WORKFLOW_PHASES.RESULTS) {
      return;
    }

    const sortedItems = getSortedItemsForResults();
    const maxIndex = sortedItems.length - 1;

    // The item list can shrink during Discuss (e.g. undoing an ungroup), so step from a valid index
    const baseIndex = maxIndex >= 0
      ? Math.max(0, Math.min(resultsViewIndex, maxIndex))
      : resultsViewIndex;

    let newIndex = baseIndex;
    if (direction === 'next' && baseIndex < maxIndex) {
      newIndex = baseIndex + 1;
    } else if (direction === 'prev' && baseIndex > 0) {
      newIndex = baseIndex - 1;
    }

    updateBoardSettings({ resultsViewIndex: newIndex });
  }, [workflowPhase, resultsViewIndex, getSortedItemsForResults, updateBoardSettings]);

  // Jump straight to one item in discussion order; invalid indexes are ignored
  const goToResult = useCallback(index => {
    if (workflowPhase !== WORKFLOW_PHASES.RESULTS || !Number.isInteger(index)) {
      return;
    }

    const itemCount = getSortedItemsForResults().length;
    if (index < 0 || index >= itemCount || index === resultsViewIndex) {
      return;
    }

    updateBoardSettings({ resultsViewIndex: index });
  }, [workflowPhase, resultsViewIndex, getSortedItemsForResults, updateBoardSettings]);

  return {
    startFlow,
    endFlow,
    goToPhase,
    navigateResults,
    goToResult,
    getSortedItemsForResults
  };
};
