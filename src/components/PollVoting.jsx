import { useId, useState } from 'react';
import { ArrowLeft, BarChart2, Star, Users } from 'react-feather';
import { useBoardContext } from '../context/BoardContext';
import PollResults from './PollResults';

const PollVoting = () => {
  const { userPollVote, submitPollVote, activeUsers, pollVotes, presenceData } = useBoardContext();
  const [hoveredRating, setHoveredRating] = useState(0);
  const [showResults, setShowResults] = useState(false);
  const questionId = useId();

  const handleVote = rating => {
    submitPollVote(rating);
  };

  const handleMouseEnter = rating => {
    setHoveredRating(rating);
  };

  const handleMouseLeave = () => {
    setHoveredRating(0);
  };

  const getRatingDescription = rating => {
    const descriptions = {
      1: 'Not useful at all',
      2: 'Slightly useful',
      3: 'Moderately useful',
      4: 'Very useful',
      5: 'Extremely useful'
    };
    return descriptions[rating] || '';
  };

  const getDisplayRating = () => {
    return hoveredRating || userPollVote || 0;
  };

  // Only answers from people on the board now, so the count never exceeds activeUsers
  const votedCount = Object.keys(pollVotes || {}).filter(uid => presenceData?.[uid]).length;
  const allVoted = activeUsers > 0 && votedCount >= activeUsers;
  // Below 99 while anyone hasn't answered, so rounding (e.g. 199 of 200) never shows 100%
  const progressPercentage = allVoted
    ? 100
    : activeUsers > 0 ? Math.min(99, Math.round((votedCount / activeUsers) * 100)) : 0;

  // Live results update as others answer
  if (showResults) {
    return (
      <div className="poll-live-results">
        <button type="button" className="health-check-toggle-btn" onClick={() => setShowResults(false)}>
          <ArrowLeft size={14} aria-hidden="true" />
          Your answer
        </button>
        <PollResults />
      </div>
    );
  }

  return (
    <div className="poll-voting">
      <div className="poll-question">
        <h3 id={questionId}>How useful was this?</h3>
        <p>Rate from 1 (not useful) to 5 (extremely useful)</p>
      </div>

      <div className="voting-progress">
        <div className="progress-header">
          <div className="progress-title">
            <Users size={16} />
            <span>Voting Progress</span>
          </div>
          <div className="progress-stats">
            {votedCount} of {activeUsers} participants have voted ({progressPercentage}%)
          </div>
        </div>
        <div className="progress-bar">
          <div
            className="progress-fill"
            style={{ width: `${progressPercentage}%` }}
          />
        </div>
        {allVoted && (
          <div className="progress-complete">
            ✓ All participants have voted! Ready to view results.
          </div>
        )}
      </div>

      <div className="rating-container">
        <div className="stars" role="group" aria-labelledby={questionId}>
          {[1, 2, 3, 4, 5].map(rating => (
            <button
              key={rating}
              type="button"
              className={`star-button ${getDisplayRating() >= rating ? 'active' : ''}`}
              onClick={() => handleVote(rating)}
              onMouseEnter={() => handleMouseEnter(rating)}
              onMouseLeave={handleMouseLeave}
              aria-label={`${rating} out of 5: ${getRatingDescription(rating)}`}
              aria-pressed={userPollVote === rating}
            >
              <Star
                aria-hidden="true"
                size={32}
                fill={getDisplayRating() >= rating ? '#ffd700' : 'none'}
                color={getDisplayRating() >= rating ? '#ffd700' : '#ccc'}
              />
            </button>
          ))}
        </div>

        <div className="rating-info">
          <div className="rating-number">
            {getDisplayRating() > 0 && (
              <span className="current-rating">{getDisplayRating()}/5</span>
            )}
          </div>
          <div className="rating-description">
            {getDisplayRating() > 0 && getRatingDescription(getDisplayRating())}
          </div>
        </div>
      </div>

      {userPollVote && (
        <div className="vote-status">
          <p className="vote-submitted">
            ✓ Your vote has been submitted: {userPollVote}/5 stars
          </p>
          <p className="vote-change-info">
            You can change your vote by clicking a different star rating.
          </p>
        </div>
      )}

      {!userPollVote && (
        <div className="vote-prompt">
          <p>Click on a star to submit your rating</p>
        </div>
      )}

      <button type="button" className="health-check-toggle-btn" onClick={() => setShowResults(true)}>
        <BarChart2 size={14} aria-hidden="true" />
        See results
      </button>
    </div>
  );
};

export default PollVoting;
