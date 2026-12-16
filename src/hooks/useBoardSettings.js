import { ref, set } from 'firebase/database';
import { useCallback } from 'react';
import { database } from '../utils/firebase';

/**
 * Hook for board settings management.
 *
 * Writes board settings to Firebase (one child path per changed key), plus convenience
 * wrappers for individual setting toggles.
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID
 * @param {Object|null} params.user - Current Firebase user
 * @param {Object} params.setters - State setter functions
 * @param {Function} [params.showNotification] - Shows a toast when settings fail to save
 * @returns {Object} Settings operations
 */
export const useBoardSettings = ({ boardId, user, setters, showNotification }) => {
  const {
    setVotingEnabled, setDownvotingEnabled, setMultipleVotesAllowed,
    setVotesPerUser, setSortByVotesState, setRetrospectiveMode,
    setWorkflowPhase, setResultsViewIndex, setShowDisplayNames, setDetailNavigationHintsDismissed,
    setBackgroundId, setCustomBackgroundCss, setCustomBackgroundSize,
    setFlowStartedAt
  } = setters;

  const applySettingsLocally = useCallback((newSettings) => {
    if (newSettings.votingEnabled !== undefined) {
      setVotingEnabled(newSettings.votingEnabled);
    }
    if (newSettings.downvotingEnabled !== undefined) {
      setDownvotingEnabled(newSettings.downvotingEnabled);
    }
    if (newSettings.multipleVotesAllowed !== undefined) {
      setMultipleVotesAllowed(newSettings.multipleVotesAllowed);
    }
    if (newSettings.votesPerUser !== undefined) {
      setVotesPerUser(newSettings.votesPerUser);
    }
    if (newSettings.sortByVotes !== undefined) {
      setSortByVotesState(newSettings.sortByVotes);
    }
    if (newSettings.retrospectiveMode !== undefined) {
      setRetrospectiveMode(newSettings.retrospectiveMode);
    }
    if (newSettings.workflowPhase !== undefined) {
      setWorkflowPhase(newSettings.workflowPhase);
    }
    if (newSettings.resultsViewIndex !== undefined) {
      setResultsViewIndex(newSettings.resultsViewIndex);
    }
    if (newSettings.showDisplayNames !== undefined) {
      setShowDisplayNames(newSettings.showDisplayNames);
    }
    if (newSettings.detailNavigationHintsDismissed !== undefined) {
      setDetailNavigationHintsDismissed(newSettings.detailNavigationHintsDismissed);
    }
    if (newSettings.backgroundId !== undefined) {
      setBackgroundId(newSettings.backgroundId);
    }
    if (newSettings.customBackgroundCss !== undefined) {
      setCustomBackgroundCss(newSettings.customBackgroundCss);
    }
    if (newSettings.customBackgroundSize !== undefined) {
      setCustomBackgroundSize(newSettings.customBackgroundSize);
    }
    if (newSettings.flowStartedAt !== undefined) {
      setFlowStartedAt(newSettings.flowStartedAt);
    }
  }, [
    setVotingEnabled, setDownvotingEnabled, setMultipleVotesAllowed,
    setVotesPerUser, setSortByVotesState, setRetrospectiveMode,
    setWorkflowPhase, setResultsViewIndex, setShowDisplayNames, setDetailNavigationHintsDismissed,
    setBackgroundId, setCustomBackgroundCss, setCustomBackgroundSize,
    setFlowStartedAt
  ]);

  const updateBoardSettings = useCallback((newSettings) => {
    if (boardId && user) {
      // Write each changed key to its own child path so concurrent changes to
      // other settings aren't reverted by this browser's stale local copy.
      const writes = Object.entries(newSettings)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => set(ref(database, `boards/${boardId}/settings/${key}`), value));

      return Promise.all(writes)
        .then(() => {
          applySettingsLocally(newSettings);
        })
        .catch(error => {
          console.error('Error updating board settings:', error);
          showNotification?.('Couldn\'t save the board settings');
        });
    } else {
      // If we're not connected to a board yet, just update the local state
      applySettingsLocally(newSettings);
      return Promise.resolve();
    }
  }, [boardId, user, applySettingsLocally, showNotification]);

  // Convenience wrappers
  const updateVotingEnabled = useCallback((enabled) => {
    updateBoardSettings({ votingEnabled: enabled });
  }, [updateBoardSettings]);

  const updateDownvotingEnabled = useCallback((enabled) => {
    updateBoardSettings({ downvotingEnabled: enabled });
  }, [updateBoardSettings]);

  const updateMultipleVotesAllowed = useCallback((allowed) => {
    updateBoardSettings({ multipleVotesAllowed: allowed });
  }, [updateBoardSettings]);

  const updateVotesPerUser = useCallback((limit) => {
    updateBoardSettings({ votesPerUser: limit });
  }, [updateBoardSettings]);

  const updateShowDisplayNames = useCallback((enabled) => {
    updateBoardSettings({ showDisplayNames: enabled });
  }, [updateBoardSettings]);

  const setSortByVotes = useCallback((enabled) => {
    updateBoardSettings({ sortByVotes: enabled });
  }, [updateBoardSettings]);

  return {
    updateBoardSettings,
    updateVotingEnabled,
    updateDownvotingEnabled,
    updateMultipleVotesAllowed,
    updateVotesPerUser,
    setSortByVotes,
    updateShowDisplayNames
  };
};
