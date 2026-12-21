import { useEffect, useState } from 'react';
import { RotateCcw, Users } from 'react-feather';
import { useBoardContext } from '../context/BoardContext';
import { computeHealthCheckStats } from '../hooks/useHealthCheck';
import { database, get, ref } from '../utils/firebase';
import { getScoreLabel, getScoreRatingLevel } from '../utils/ratingUtils';

const averageOfAverages = (questions) => (
  questions.length > 0
    ? questions.reduce((sum, q) => sum + q.average, 0) / questions.length
    : 0
);

const TrendIndicator = ({ current, previous, testId }) => {
  if (previous === null || previous === undefined) {
    return null;
  }
  const delta = current - previous;
  // Round the magnitude so increases and decreases of the same size match.
  // The small epsilon keeps float error (e.g. 3.25 - 3.2 = 0.0499…) from
  // rounding a half-tenth change down.
  const rounded = Math.round((Math.abs(delta) + 1e-9) * 10) / 10;
  if (rounded === 0) {
    return null;
  }
  const up = delta > 0;
  const amount = rounded.toFixed(1);
  return (
    <span className={`health-trend ${up ? 'health-trend-up' : 'health-trend-down'}`} data-testid={testId}>
      <span aria-hidden="true">{up ? '▲' : '▼'}{amount}</span>
      <span className="visually-hidden">{`${up ? 'up' : 'down'} ${amount} since the previous board`}</span>
    </span>
  );
};

/**
 * Reads the previous board's health check votes once (no listener) and
 * returns its per-question stats, or null when there is nothing to compare.
 */
const usePreviousHealthStats = (previousBoardId) => {
  const [previous, setPrevious] = useState(null);

  useEffect(() => {
    setPrevious(null);
    if (!previousBoardId) {
      return undefined;
    }
    let cancelled = false;
    get(ref(database, `boards/${previousBoardId}/healthCheck/votes`))
      .then(snapshot => {
        if (cancelled || !snapshot.exists()) {
          return;
        }
        const withVotes = computeHealthCheckStats(snapshot.val()).filter(q => q.totalVotes > 0);
        if (withVotes.length > 0) {
          setPrevious({
            byId: Object.fromEntries(withVotes.map(q => [q.id, q.average])),
            overall: averageOfAverages(withVotes)
          });
        }
      })
      .catch(error => {
        console.error('Error loading previous board health check:', error);
      });
    return () => {
      cancelled = true;
    };
  }, [previousBoardId]);

  return previous;
};

const HealthCheckResults = () => {
  const { getHealthCheckStats, healthCheckVotes, resetHealthCheck, previousBoardId } = useBoardContext();
  const stats = getHealthCheckStats();
  const previousStats = usePreviousHealthStats(previousBoardId);

  const questionsWithVotes = stats.filter(q => q.totalVotes > 0);

  const participantIds = new Set();
  Object.values(healthCheckVotes || {}).forEach(questionVotes => {
    Object.keys(questionVotes).forEach(uid => participantIds.add(uid));
  });
  const totalParticipants = participantIds.size;

  const overallAverage = averageOfAverages(questionsWithVotes);

  const handleReset = () => {
    if (window.confirm('Reset the health check? This will clear all votes and cannot be undone.')) {
      resetHealthCheck();
    }
  };

  if (questionsWithVotes.length === 0) {
    return (
      <div className="health-check-results">
        <p className="health-check-empty">No votes yet</p>
      </div>
    );
  }

  const overallLevel = getScoreRatingLevel(overallAverage);

  return (
    <div className="health-check-results">
      <div className="health-results-summary">
        <span className={`health-results-overall score-color-${overallLevel}`} data-testid="health-overall-score">
          {overallAverage.toFixed(1)}
        </span>
        {previousStats && (
          <TrendIndicator current={overallAverage} previous={previousStats.overall} testId="health-overall-trend" />
        )}
        <span className={`health-results-label score-color-${overallLevel}`}>{getScoreLabel(overallAverage)}</span>
        <span className="health-results-participants">
          <Users size={14} aria-hidden="true" />
          {totalParticipants}
          <span className="visually-hidden">{totalParticipants === 1 ? ' participant' : ' participants'}</span>
        </span>
      </div>

      <ul className={`health-check-bars${previousStats ? ' has-trend' : ''}`}>
        {stats.map(question => {
          const level = getScoreRatingLevel(question.average);
          const maxCount = Math.max(1, ...question.distribution);
          return (
            <li key={question.id} className="health-bar-row" data-testid={`health-result-${question.id}`}>
              <span className="health-bar-name" title={question.description}>{question.label}</span>
              <div className="health-bar-container">
                <div
                  className="health-bar-fill"
                  data-rating={level}
                  style={{ width: question.totalVotes > 0 ? `${(question.average / 5) * 100}%` : '0%' }}
                />
              </div>
              <span className="health-bar-score">
                {question.totalVotes > 0 ? (
                  <span className={`score-color-${level}`}>{question.average.toFixed(1)}</span>
                ) : (
                  <span className="no-data">—</span>
                )}
              </span>
              {previousStats && (
                <span className="health-bar-trend">
                  {question.totalVotes > 0 && (
                    <TrendIndicator
                      current={question.average}
                      previous={previousStats.byId[question.id]}
                      testId={`health-trend-${question.id}`}
                    />
                  )}
                </span>
              )}
              <div
                className="health-bar-dist"
                role="img"
                aria-label={`${question.label} vote distribution: ${question.distribution
                  .map((count, index) => `${index + 1}: ${count}`)
                  .join(', ')}`}
              >
                {question.distribution.map((count, index) => (
                  <span
                    key={index}
                    className="dist-bar"
                    data-rating={index + 1}
                    title={`${index + 1}: ${count}`}
                    style={{ height: `${Math.max(8, (count / maxCount) * 100)}%`, opacity: count > 0 ? 1 : 0.2 }}
                  />
                ))}
              </div>
            </li>
          );
        })}
      </ul>

      <button type="button" className="health-check-reset-btn" onClick={handleReset}>
        <RotateCcw size={12} />
        Reset health check
      </button>
    </div>
  );
};

export default HealthCheckResults;
