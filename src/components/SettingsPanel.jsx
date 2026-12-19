import { useCallback, useEffect, useRef, useState } from 'react';
import { Settings } from 'react-feather';
import { useFocusTrap } from '../hooks/useFocusTrap';
import BackgroundPicker from './BackgroundPicker';
import BoardActionsMenu from './BoardActionsMenu';
import Timer from './Timer';

const VOTE_PRESETS = [3, 5, 10];
const MAX_VOTES_PER_USER = 99;

const ToggleRow = ({ label, checked, onChange, ariaLabel, hint }) => (
  <div className="settings-row">
    <div className="settings-toggle-row">
      <span className="settings-toggle-label">{label}</span>
      <button
        className="settings-toggle-switch"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        aria-label={ariaLabel || label}
      >
        <span className="settings-toggle-knob"></span>
      </button>
    </div>
    {hint && <p className="settings-hint">{hint}</p>}
  </div>
);

/**
 * Right side of the board header (search, timer, board actions menu, settings) and the Board Settings modal.
 * Settings holds board preferences only; sort, theme and one-off actions live in the board actions menu.
 */
const SettingsPanel = ({
  copyShareUrl,
  handleExportBoard,
  votingEnabled,
  updateVotingEnabled,
  downvotingEnabled,
  updateDownvotingEnabled,
  multipleVotesAllowed,
  updateMultipleVotesAllowed,
  retrospectiveMode,
  sortDropdownOpen,
  setSortDropdownOpen,
  showSort,
  sortByVotes,
  setSortByVotes,
  resetAllVotes,
  darkMode,
  updateDarkMode,
  showDisplayNames,
  updateShowDisplayNames,
  votesPerUser,
  updateVotesPerUser,
  leading,
  children,
  backgroundId,
  setBoardBackground,
  customBackgroundCss,
  setCustomBackground,
  customBackgroundSize,
  setCustomBackgroundSize,
  previousBoardId,
  nextBoardId,
  onStartNextBoard,
  onOpenLinkPrevious,
  onUnlinkSeries,
  onOpenShortcuts
}) => {
  // Voting is always on while the steps are running
  const votingActive = votingEnabled || retrospectiveMode;
  const isCustomVoteLimit = votesPerUser > 0 && !VOTE_PRESETS.includes(votesPerUser);
  // Text typed into the custom vote limit; saved once on Enter or blur, not per keystroke
  const [voteLimitDraft, setVoteLimitDraft] = useState(null);
  const savedVoteLimitRef = useRef(null);
  // True while the draft has edits that haven't been committed yet
  const voteLimitDirtyRef = useRef(false);
  // Whether the edit started from a custom limit, so clearing it means Unlimited
  const voteLimitEditFromCustomRef = useRef(false);

  useEffect(() => {
    if (voteLimitDirtyRef.current) {
      // Someone else changed the limit mid-edit: keep the typed value, and save it on commit
      savedVoteLimitRef.current = null;
      return;
    }
    if (savedVoteLimitRef.current !== null && savedVoteLimitRef.current !== votesPerUser) {
      // Still waiting for this person's saved limit to come back
      return;
    }
    setVoteLimitDraft(null);
    savedVoteLimitRef.current = null;
  }, [votesPerUser]);

  const changeVoteLimitDraft = (value) => {
    if (!voteLimitDirtyRef.current) {
      voteLimitEditFromCustomRef.current = isCustomVoteLimit;
      // A fresh edit always saves on commit, even a value an earlier edit already saved
      savedVoteLimitRef.current = null;
    }
    voteLimitDirtyRef.current = true;
    setVoteLimitDraft(value);
  };

  const selectVoteLimitPreset = (limit) => {
    voteLimitDirtyRef.current = false;
    savedVoteLimitRef.current = null;
    setVoteLimitDraft(null);
    updateVotesPerUser(limit);
  };

  const commitVoteLimitDraft = () => {
    const clearsCustomLimit = voteLimitDirtyRef.current && voteLimitEditFromCustomRef.current;
    voteLimitDirtyRef.current = false;
    voteLimitEditFromCustomRef.current = false;
    if (voteLimitDraft === null) {
      return;
    }
    const val = parseInt(voteLimitDraft, 10);
    if (isNaN(val) || val <= 0) {
      setVoteLimitDraft(null);
      if ((isCustomVoteLimit || clearsCustomLimit) && votesPerUser !== 0) {
        updateVotesPerUser(0);
      }
      return;
    }
    const limit = Math.min(val, MAX_VOTES_PER_USER);
    if (limit === votesPerUser) {
      setVoteLimitDraft(null);
      return;
    }
    // Keep showing the new value until the saved limit comes back
    setVoteLimitDraft(String(limit));
    if (savedVoteLimitRef.current !== limit) {
      savedVoteLimitRef.current = limit;
      updateVotesPerUser(limit);
    }
  };
  const hasBackground = !!backgroundId && backgroundId !== 'none';
  const [backgroundOpen, setBackgroundOpen] = useState(hasBackground);

  // Sync the background toggle with the board each time the modal opens
  useEffect(() => {
    if (sortDropdownOpen) {
      setBackgroundOpen(hasBackground);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortDropdownOpen]);

  const handleBackgroundToggle = (on) => {
    setBackgroundOpen(on);
    if (!on && hasBackground) {
      setBoardBackground('none');
    }
  };

  const handleOverlayClick = useCallback((e) => {
    if (e.target.classList.contains('modal-overlay')) {
      setSortDropdownOpen(false);
    }
  }, [setSortDropdownOpen]);

  const closeSettings = useCallback(() => setSortDropdownOpen(false), [setSortDropdownOpen]);
  const settingsModalRef = useRef(null);
  useFocusTrap(settingsModalRef, sortDropdownOpen, { onClose: closeSettings });

  return (
    <div className="action-buttons">
      {leading}
      <Timer />
      {children}
      <BoardActionsMenu
        showSort={showSort}
        sortByVotes={sortByVotes}
        onSortChange={setSortByVotes}
        onShare={copyShareUrl}
        darkMode={darkMode}
        onToggleDarkMode={updateDarkMode}
        onExportBoard={handleExportBoard}
        onStartNextBoard={onStartNextBoard}
        onOpenLinkPrevious={onOpenLinkPrevious}
        onUnlinkSeries={onUnlinkSeries}
        inSeries={!!(previousBoardId || nextBoardId)}
        onResetVotes={votingActive ? resetAllVotes : null}
        onOpenShortcuts={onOpenShortcuts}
      />
      <button
        id="settings-dropdown-button"
        className="btn icon-btn settings-toggle-btn"
        onClick={() => setSortDropdownOpen(!sortDropdownOpen)}
        aria-expanded={sortDropdownOpen}
        aria-haspopup="dialog"
        title="Board settings"
        aria-label="Board settings"
      >
        <Settings size={16} aria-hidden="true" />
      </button>

      {sortDropdownOpen && (
        <div className="modal-overlay" role="presentation" onClick={handleOverlayClick}>
          <div ref={settingsModalRef} className="modal-container settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 id="settings-modal-title">Board Settings</h2>
              <button className="close-button" onClick={() => setSortDropdownOpen(false)} aria-label="Close">&times;</button>
            </div>

            <div className="modal-body settings-content">
              <section className="settings-group" aria-labelledby="settings-group-voting">
                <h3 id="settings-group-voting" className="settings-group-title">Voting</h3>

                {!retrospectiveMode && (
                  <ToggleRow
                    label="Allow voting"
                    checked={votingEnabled}
                    onChange={updateVotingEnabled}
                  />
                )}

                {votingActive && (
                  <>
                    <div className="settings-row settings-vote-limit">
                      <span className="settings-toggle-label" id="votes-per-person-label">Votes per person</span>
                      <div className="vote-limit-preset-buttons" role="group" aria-labelledby="votes-per-person-label">
                        <button
                          className={`vote-limit-preset ${votesPerUser === 0 ? 'active' : ''}`}
                          aria-pressed={votesPerUser === 0}
                          onClick={() => selectVoteLimitPreset(0)}
                        >
                          Unlimited
                        </button>
                        {VOTE_PRESETS.map(val => (
                          <button
                            key={val}
                            className={`vote-limit-preset ${votesPerUser === val ? 'active' : ''}`}
                            aria-pressed={votesPerUser === val}
                            onClick={() => selectVoteLimitPreset(val)}
                          >
                            {val}
                          </button>
                        ))}
                        <div className={`vote-limit-custom-inline ${isCustomVoteLimit ? 'active' : ''}`}>
                          <input
                            type="number"
                            className="vote-limit-input"
                            min="1"
                            max={MAX_VOTES_PER_USER}
                            aria-label="Custom votes per person"
                            value={voteLimitDraft ?? (isCustomVoteLimit ? votesPerUser : '')}
                            onChange={e => changeVoteLimitDraft(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitVoteLimitDraft();
                              } else if (e.key === 'Escape') {
                                // Escape closes Settings, which unmounts the input without a blur
                                commitVoteLimitDraft();
                              }
                            }}
                            onBlur={commitVoteLimitDraft}
                            placeholder="#"
                          />
                        </div>
                      </div>
                    </div>

                    <ToggleRow
                      label="Allow downvoting"
                      checked={downvotingEnabled}
                      onChange={updateDownvotingEnabled}
                    />
                    <ToggleRow
                      label="Multiple votes per card"
                      ariaLabel="Allow users to vote multiple times on the same card"
                      checked={multipleVotesAllowed}
                      onChange={updateMultipleVotesAllowed}
                    />
                  </>
                )}
              </section>

              <section className="settings-group" aria-labelledby="settings-group-board">
                <h3 id="settings-group-board" className="settings-group-title">Board</h3>

                <ToggleRow
                  label="Anonymous"
                  checked={!showDisplayNames}
                  onChange={(anonymous) => updateShowDisplayNames(!anonymous)}
                />

                <ToggleRow
                  label="Custom background"
                  checked={backgroundOpen}
                  onChange={handleBackgroundToggle}
                />

                {backgroundOpen && (
                  <div className="settings-row settings-background">
                    <BackgroundPicker
                      currentBackgroundId={backgroundId}
                      onSelectBackground={setBoardBackground}
                      customBackgroundCss={customBackgroundCss}
                      onSetCustomBackground={setCustomBackground}
                      customBackgroundSize={customBackgroundSize}
                      onSetCustomBackgroundSize={setCustomBackgroundSize}
                    />
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SettingsPanel;
