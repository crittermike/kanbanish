import { Star, Users } from 'react-feather';
import { useBoardContext } from '../context/BoardContext';
import { getScoreRatingLevel } from '../utils/ratingUtils';

const PollResults = () => {
  const { getPollStats, pollVotes, presenceData, activeUsers } = useBoardContext();
  const stats = getPollStats();

  // Counted like PollVoting: answers from people on the board now, over activeUsers.
  // Rounded down so it never reads 100% while someone present hasn't answered.
  const answeredCount = Object.keys(pollVotes || {}).filter(uid => presenceData?.[uid]).length;
  const responseRate = activeUsers > 0
    ? `${Math.min(100, Math.floor((answeredCount * 100) / activeUsers))}%`
    : '—';

  const getBarWidth = count => {
    if (stats.totalVotes === 0) {
      return 0;
    }
    return (count / stats.totalVotes) * 100;
  };

  return (
    <div className="poll-results">
      <div className="results-header">
        <h3>Poll results</h3>
        <div className="participation-stats">
          <Users size={16} />
          <span>{stats.totalVotes} participant{stats.totalVotes !== 1 ? 's' : ''}</span>
        </div>
      </div>

      {stats.totalVotes > 0 ? (
        <>
          <div className="overall-score">
            <div className="score-display">
              <div className="average-rating">
                <span className={`score-number score-color-${getScoreRatingLevel(stats.average)}`}>{stats.average.toFixed(1)}</span>
                <span className="score-separator">/</span>
                <span className="score-max">5.0</span>
              </div>
              <div className="stars-display">
                {[1, 2, 3, 4, 5].map(rating => {
                  const fill = Math.min(1, Math.max(0, Math.round((stats.average - rating + 1) * 2) / 2));
                  return (
                    <span key={rating} className="star-slot" data-fill={fill}>
                      <Star size={20} fill="none" color={fill > 0 ? '#ffd700' : '#ccc'} />
                      {fill > 0 && (
                        <span className="star-fill" style={{ width: `${fill * 100}%` }}>
                          <Star size={20} fill="#ffd700" color="#ffd700" />
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="distribution-chart">
            <h4>Vote Distribution</h4>
            <div className="chart">
              {stats.distribution.map((count, index) => {
                const rating = index + 1;
                const percentage = ((count / stats.totalVotes) * 100).toFixed(1);
                return (
                  <div key={rating} className="chart-row">
                    <div className="rating-label">
                      <Star size={14} fill="#ffd700" color="#ffd700" />
                      <span>{rating}</span>
                    </div>
                    <div className="bar-container">
                      <div
                        className="bar"
                        style={{
                          width: `${getBarWidth(count)}%`
                        }}
                        data-rating={rating}
                      />
                    </div>
                    <div className="count-label">
                      <span className="count">{count}</span>
                      <span className="percentage">({percentage}%)</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="results-summary">
            <div className="summary-cards">
              <div className="summary-card">
                <h5>Highest Rating</h5>
                <div className="summary-value">
                  {Math.max(...stats.distribution.map((count, index) => count > 0 ? index + 1 : 0))}
                  <Star size={14} fill="#ffd700" color="#ffd700" />
                </div>
              </div>
              <div className="summary-card">
                <h5>Most Common</h5>
                <div className="summary-value">
                  {stats.distribution.indexOf(Math.max(...stats.distribution)) + 1}
                  <Star size={14} fill="#ffd700" color="#ffd700" />
                </div>
              </div>
              <div className="summary-card">
                <h5>Response Rate</h5>
                <div className="summary-value">{responseRate}</div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="no-votes">
          <p>No votes have been submitted yet.</p>
          <p>Participants need to complete the poll phase first.</p>
        </div>
      )}
    </div>
  );
};

export default PollResults;
