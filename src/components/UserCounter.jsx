import { useState, useRef, useEffect, useId } from 'react';
import { Users } from 'react-feather';
import { useBoardContext } from '../context/BoardContext';
import { getInitials } from '../utils/avatarColors';
import { WORKFLOW_PHASES } from '../utils/workflowUtils';

/**
 * UserCounter component displays the number of active users viewing the board
 */
function UserCounter() {
  const {
    activeUsers,
    boardId,
    presenceData,
    retrospectiveMode,
    workflowPhase,
    votingEnabled,
    votesPerUser,
    getUserVoteCount
  } = useBoardContext();
  const [showPopover, setShowPopover] = useState(false);
  const containerRef = useRef(null);
  const buttonRef = useRef(null);
  const popoverId = useId();

  useEffect(() => {
    if (!showPopover) {
      return undefined;
    }

    function handleClickOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setShowPopover(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setShowPopover(false);
        buttonRef.current?.focus();
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showPopover]);

  // Don't show if no board is loaded
  if (!boardId) {
    return null;
  }

  const usersList = Object.values(presenceData || {});

  const showVotingProgress = Boolean(retrospectiveMode)
    && workflowPhase === WORKFLOW_PHASES.INTERACTIONS
    && Boolean(votingEnabled)
    && votesPerUser > 0
    && typeof getUserVoteCount === 'function';
  const doneVotingCount = showVotingProgress
    ? Object.keys(presenceData || {}).filter(uid => getUserVoteCount(uid) >= votesPerUser).length
    : 0;

  const label = `${activeUsers} ${activeUsers === 1 ? 'user' : 'users'} viewing this board`;
  const hasUsers = usersList.length > 0;
  const isOpen = showPopover && hasUsers;

  return (
    <div className="user-counter" ref={containerRef}>
      <button
        type="button"
        ref={buttonRef}
        className="user-counter-toggle"
        onClick={() => setShowPopover(!showPopover)}
        title={label}
        aria-label={label}
        aria-expanded={isOpen}
        aria-controls={isOpen ? popoverId : undefined}
      >
        <Users size={16} aria-hidden="true" />
        <span className="user-count" aria-hidden="true">{activeUsers}</span>
      </button>

      {isOpen && (
        <div className="user-counter-popover" id={popoverId}>
          {showVotingProgress && (
            <p className="user-counter-voting-progress">
              {doneVotingCount} of {usersList.length} done voting
            </p>
          )}
          <ul className="user-counter-list">
            {usersList.map((user) => {
              const displayName = user.displayName || 'Anonymous';
              const color = user.color || 'var(--text-muted)';
              const initials = getInitials(displayName);
              
              return (
                <li key={user.uid} className="user-counter-item">
                  <div className="user-counter-avatar" style={{ backgroundColor: color }}>
                    {initials}
                  </div>
                  <span className="user-counter-name">{displayName}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

export default UserCounter;
