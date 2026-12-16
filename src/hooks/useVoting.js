import { ref, runTransaction } from 'firebase/database';
import { useCallback } from 'react';
import { useNotification } from '../context/NotificationContext';
import { database } from '../utils/firebase';

const MAX_CANCELLED_VOTE_RETRIES = 3;

// Transaction update for a vote reset: leaves a missing item missing and keeps every other field
const clearVotes = item => {
  if (item === null) {
    return item;
  }
  const { voters: _voters, ...rest } = item;
  return { ...rest, votes: 0 };
};

/**
 * Hook for voting operations across cards and groups.
 *
 * Handles vote counting, resetting, and group upvote/downvote with limit checks.
 *
 * @param {Object} params
 * @param {string|null} params.boardId - Current board ID
 * @param {Object|null} params.user - Current Firebase user
 * @param {Object} params.columns - Board columns data
 * @param {number} params.activeUsers - Number of active users
 * @param {number} params.votesPerUser - Votes allowed per user
 * @param {boolean} params.multipleVotesAllowed - Whether multiple votes are allowed

 * @returns {Object} Voting operations
 */
export const useVoting = ({
  boardId, user, columns, activeUsers,
  votesPerUser, multipleVotesAllowed
}) => {
  const { showNotification } = useNotification();
  // Calculate total votes across all cards and groups
  const getTotalVotes = useCallback(() => {
    let totalVotes = 0;

    Object.values(columns).forEach(column => {
      // Sum votes from all cards
      if (column.cards) {
        Object.values(column.cards).forEach(card => {
          totalVotes += card.votes || 0;
        });
      }

      // Sum votes from all groups
      if (column.groups) {
        Object.values(column.groups).forEach(group => {
          totalVotes += group.votes || 0;
        });
      }
    });

    return totalVotes;
  }, [columns]);

  // Calculate total votes cast by a specific user across all cards and groups
  const getUserVoteCount = useCallback((userId) => {
    if (!userId) return 0;
    
    let userVotes = 0;

    Object.values(columns).forEach(column => {
      // Count votes from all cards
      if (column.cards) {
        Object.values(column.cards).forEach(card => {
          if (card.voters && card.voters[userId]) {
            userVotes += Math.abs(card.voters[userId]); // Use absolute value to count both upvotes and downvotes
          }
        });
      }

      // Count votes from all groups
      if (column.groups) {
        Object.values(column.groups).forEach(group => {
          if (group.voters && group.voters[userId]) {
            userVotes += Math.abs(group.voters[userId]); // Use absolute value to count both upvotes and downvotes
          }
        });
      }
    });

    return userVotes;
  }, [columns]);

  // Calculate total votes remaining across all active users
  const getTotalVotesRemaining = useCallback(() => {
    if (!activeUsers || activeUsers === 0) return 0;
    
    const totalPossibleVotes = activeUsers * votesPerUser;
    const totalVotesCast = getTotalVotes();
    
    return Math.max(0, totalPossibleVotes - totalVotesCast);
  }, [activeUsers, votesPerUser, getTotalVotes]);

  // Reset all votes in the board
  const resetAllVotes = useCallback(() => {
    if (!boardId || !user) {
      return false;
    }

    // Confirm before proceeding
    const confirmMessage = 'Are you sure you want to reset all votes to zero? This cannot be undone.';
    if (!window.confirm(confirmMessage)) {
      return false;
    }

    // Clear only votes and voters on each item's latest value, so changes made since this render
    // (comments, edits, deletes, moves) are kept and deleted or moved items are not recreated
    const resetItem = async (path, label) => {
      const itemRef = ref(database, path);
      try {
        // The SDK cancels a pending transaction with Error('set') when this client writes an
        // overlapping path; retry those instead of failing
        for (let attempt = 0; ; attempt++) {
          try {
            return await runTransaction(itemRef, clearVotes);
          } catch (error) {
            if (error?.message !== 'set' || attempt >= MAX_CANCELLED_VOTE_RETRIES) {
              throw error;
            }
          }
        }
      } catch (error) {
        console.error(`Error resetting votes for ${label}:`, error);
        throw error;
      }
    };

    const writes = [];
    Object.entries(columns).forEach(([columnId, column]) => {
      Object.keys(column.cards || {}).forEach(cardId => {
        writes.push(resetItem(`boards/${boardId}/columns/${columnId}/cards/${cardId}`, `card ${cardId}`));
      });
      Object.keys(column.groups || {}).forEach(groupId => {
        writes.push(resetItem(`boards/${boardId}/columns/${columnId}/groups/${groupId}`, `group ${groupId}`));
      });
    });

    // One toast for the whole reset, not one per failed write
    Promise.allSettled(writes).then(results => {
      if (results.some(r => r.status === 'rejected')) {
        showNotification('Error resetting votes');
      }
    });

    return true;
  }, [boardId, user, columns, showNotification]);

  // Commit a group vote's total and this user's voter entry together against the server's current
  // group, so concurrent votes (other people, double clicks or a vote reset) are never lost, the
  // total never goes below zero, and the single-vote toggle and vote limit use the latest entry.
  const applyGroupVote = useCallback(async (columnId, groupId, delta, cachedUserVote) => {
    const userId = user.uid;
    // Votes on other items come from the cached count, minus this group's cached entry
    const otherItemsUsage = Math.max(0, getUserVoteCount(userId) - Math.abs(cachedUserVote));
    let rejection = null;
    const applyVote = group => {
      rejection = null;
      if (group === null) {
        return group;
      }
      const total = group.votes || 0;
      const userVote = group.voters?.[userId] || 0;
      // With single votes, clicking again after voting clears the existing vote
      const change = !multipleVotesAllowed && userVote !== 0 ? -userVote : delta;
      if (total + change < 0) {
        rejection = 'negative';
        return undefined;
      }
      const newUserVote = userVote + change;
      if (delta > 0 && votesPerUser > 0 && Math.abs(newUserVote) > Math.abs(userVote) &&
        otherItemsUsage + Math.abs(newUserVote) > votesPerUser) {
        rejection = 'limit';
        return undefined;
      }
      const voters = { ...group.voters };
      if (newUserVote === 0) {
        delete voters[userId];
      } else {
        voters[userId] = newUserVote;
      }
      return { ...group, votes: total + change, voters };
    };

    const groupRef = ref(database, `boards/${boardId}/columns/${columnId}/groups/${groupId}`);
    try {
      let result;
      // The SDK cancels a pending transaction with Error('set') when this client writes an
      // overlapping path (a rename, reaction, comment or vote reset); retry those instead of failing
      for (let attempt = 0; ; attempt++) {
        try {
          result = await runTransaction(groupRef, applyVote);
          break;
        } catch (error) {
          if (error?.message !== 'set' || attempt >= MAX_CANCELLED_VOTE_RETRIES) {
            throw error;
          }
        }
      }
      if (!result.committed && rejection === 'negative') {
        showNotification("Can't have negative votes");
      } else if (!result.committed && rejection === 'limit') {
        showNotification(`You've reached your vote limit (${votesPerUser} votes)`);
      }
    } catch (error) {
      console.error('Error updating group votes:', error);
      showNotification('Error saving vote');
    }
  }, [boardId, user, multipleVotesAllowed, votesPerUser, getUserVoteCount, showNotification]);

  // Upvote a group
  const upvoteGroup = useCallback((columnId, groupId) => {
    if (!boardId || !user) {
      return;
    }

    const currentGroup = columns[columnId]?.groups?.[groupId];
    if (!currentGroup) {
      return;
    }

    const userCurrentVote = currentGroup.voters?.[user.uid] || 0;

    // Check vote limit - skip if votesPerUser is 0 (unlimited)
    if (votesPerUser > 0) {
      const currentUserVotes = getUserVoteCount(user.uid);
      
      // For multiple votes allowed, check if adding this vote would exceed the limit
      if (multipleVotesAllowed) {
        if (currentUserVotes >= votesPerUser) {
          showNotification(`You've reached your vote limit (${votesPerUser} votes)`);
          return;
        }
      } else {
        // For single votes, check if user has already cast the maximum votes
        if (userCurrentVote === 0 && currentUserVotes >= votesPerUser) {
          showNotification(`You've reached your vote limit (${votesPerUser} votes)`);
          return;
        }
      }
    }

    return applyGroupVote(columnId, groupId, 1, userCurrentVote);
  }, [boardId, user, columns, multipleVotesAllowed, votesPerUser, getUserVoteCount, showNotification, applyGroupVote]);

  // Downvote a group
  const downvoteGroup = useCallback((columnId, groupId) => {
    if (!boardId || !user) {
      return;
    }

    const currentGroup = columns[columnId]?.groups?.[groupId];
    if (!currentGroup) {
      return;
    }

    return applyGroupVote(columnId, groupId, -1, currentGroup.voters?.[user.uid] || 0);
  }, [boardId, user, columns, applyGroupVote]);

  return {
    resetAllVotes,
    getTotalVotes,
    getUserVoteCount,
    getTotalVotesRemaining,
    upvoteGroup,
    downvoteGroup
  };
};
