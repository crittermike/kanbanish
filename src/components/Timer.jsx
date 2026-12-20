/* global requestAnimationFrame, cancelAnimationFrame */
import { useState, useEffect, useCallback, useRef } from 'react';
import { Clock, Play, Pause, RotateCcw, Square } from 'react-feather';
import { useBoardContext } from '../context/BoardContext';
import { useNotification } from '../context/NotificationContext';
import { useOnClickOutside } from '../hooks/useOnClickOutside';
import { CUSTOM_TIMER_MAX_MINUTES, CUSTOM_TIMER_MIN_MINUTES, parseCustomTimerSeconds } from '../utils/customTimer';
import { formatTime } from '../utils/formatTime';
import { elapsedSecondsSince } from '../utils/serverTime';
import { playDing } from '../utils/sound';

const PRESET_DURATIONS = [
  { label: '1m', seconds: 60 },
  { label: '3m', seconds: 180 },
  { label: '5m', seconds: 300 },
  { label: '10m', seconds: 600 }
];

const RING_RADIUS = 46;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const getUrgencyState = (remaining, total) => {
  if (total === 0) return 'normal';
  const ratio = remaining / total;
  if (ratio <= 0) return 'expired';
  if (ratio <= 0.2) return 'critical';
  if (ratio <= 0.5) return 'warning';
  return 'normal';
};

const Timer = () => {
  const {
    timerData,
    startTimer,
    pauseTimer,
    resumeTimer,
    resetTimer,
    restartTimer
  } = useBoardContext();
  const { showNotification } = useNotification();

  const [remaining, setRemaining] = useState(0);
  const [showSetup, setShowSetup] = useState(false);
  const [customMinutes, setCustomMinutes] = useState('');
  const hasNotifiedRef = useRef(false);
  const animationRef = useRef(null);
  const setupRef = useRef(null);
  const openerRef = useRef(null);
  const lastStartedAtRef = useRef(null);

  const handleClickOutside = useCallback(() => {
    setShowSetup(false);
  }, []);

  useOnClickOutside(setupRef, handleClickOutside);

  useEffect(() => {
    if (!showSetup) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        setShowSetup(false);
        openerRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showSetup]);

  // Compute remaining time from timer data
  const updateRemaining = useCallback(() => {
    if (!timerData) {
      setRemaining(0);
      return;
    }

    if (timerData.isRunning && timerData.startedAt) {
      const elapsed = elapsedSecondsSince(timerData.startedAt);
      const timeLeft = Math.max(0, timerData.duration - elapsed);
      setRemaining(timeLeft);

      if (timeLeft <= 0 && !hasNotifiedRef.current) {
        hasNotifiedRef.current = true;
        playDing();
        showNotification('⏰ Time\'s up!');
      }
    } else if (timerData.pausedRemaining !== null && timerData.pausedRemaining !== undefined) {
      setRemaining(timerData.pausedRemaining);
    } else {
      setRemaining(0);
    }
  }, [timerData, showNotification]);

  // Animation loop for smooth countdown
  useEffect(() => {
    if (timerData?.isRunning) {
      // Only reset notification guard when startedAt actually changes (new timer started)
      if (timerData.startedAt !== lastStartedAtRef.current) {
        lastStartedAtRef.current = timerData.startedAt;
        hasNotifiedRef.current = false;
      }
      updateRemaining();
      const tick = () => {
        updateRemaining();
        animationRef.current = requestAnimationFrame(tick);
      };
      animationRef.current = requestAnimationFrame(tick);
      // Animation frames pause in background tabs; keep checking for expiry once a second.
      const intervalId = setInterval(updateRemaining, 1000);

      return () => {
        clearInterval(intervalId);
        if (animationRef.current) {
          cancelAnimationFrame(animationRef.current);
        }
      };
    } else {
      updateRemaining();
    }
  }, [timerData, updateRemaining]);

  const handleStartPreset = (seconds) => {
    startTimer(seconds);
    setShowSetup(false);
    hasNotifiedRef.current = false;
  };

  const customSeconds = parseCustomTimerSeconds(customMinutes);

  const handleStartCustom = () => {
    if (customSeconds !== null) {
      startTimer(customSeconds);
      setShowSetup(false);
      setCustomMinutes('');
      hasNotifiedRef.current = false;
    }
  };

  const handleCustomKeyDown = (e) => {
    if (e.key === 'Enter') {
      handleStartCustom();
    }
  };

  const handleRestart = () => {
    restartTimer();
    hasNotifiedRef.current = false;
  };

  const handleStop = () => {
    resetTimer();
    hasNotifiedRef.current = false;
  };

  const totalDuration = timerData?.duration || 0;
  const progress = totalDuration > 0 ? remaining / totalDuration : 0;
  const dashoffset = RING_CIRCUMFERENCE * (1 - progress);
  const urgency = getUrgencyState(remaining, totalDuration);
  const isRunning = timerData?.isRunning || false;
  const isPaused = timerData && !timerData.isRunning && timerData.pausedRemaining > 0;
  const hasTimer = timerData != null;

  // Timer is expired when running timer reaches zero
  const timerExpired = hasTimer && remaining <= 0 && (isRunning || (timerData?.pausedRemaining !== null && timerData?.pausedRemaining <= 0));

  // If no active timer, show setup UI for everyone
  if (!hasTimer) {
    return (
      <div className="timer-setup-container" ref={setupRef}>
        <button
          ref={openerRef}
          className="btn icon-btn timer-start-btn"
          onClick={() => setShowSetup(!showSetup)}
          title="Set timer"
          aria-expanded={showSetup}
        >
          <Clock size={16} />
        </button>
        {showSetup && (
          <div className="timer-setup-popover">
            <div className="timer-presets">
              {PRESET_DURATIONS.map(({ label, seconds }) => (
                <button
                  key={seconds}
                  className="btn timer-preset-btn"
                  onClick={() => handleStartPreset(seconds)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="timer-custom">
              <input
                type="number"
                className="timer-custom-input"
                placeholder="min"
                min={CUSTOM_TIMER_MIN_MINUTES}
                max={CUSTOM_TIMER_MAX_MINUTES}
                step="0.5"
                value={customMinutes}
                onChange={(e) => setCustomMinutes(e.target.value)}
                onKeyDown={handleCustomKeyDown}
                aria-label="Custom timer duration in minutes"
              />
              <button
                className="btn primary-btn timer-custom-start"
                onClick={handleStartCustom}
                disabled={customSeconds === null}
                title="Start custom timer"
                aria-label="Start custom timer"
              >
                <Play size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
  // Active timer display (visible to all users)
  return (
    <div
      className={`timer-container timer-active ${urgency} ${timerExpired ? 'expired' : ''}`}
      role="timer"
      aria-label={`${formatTime(remaining)} remaining`}
    >
      <div className="timer-ring-container">
        <svg
          className="timer-svg"
          viewBox="0 0 100 100"
          aria-hidden="true"
        >
          {/* Background ring */}
          <circle
            className="timer-ring-bg"
            cx="50"
            cy="50"
            r={RING_RADIUS}
          />
          {/* Progress ring */}
          <circle
            className="timer-ring-progress"
            cx="50"
            cy="50"
            r={RING_RADIUS}
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={dashoffset}
          />
        </svg>
        <div className="timer-display">
          <span className="timer-time">{formatTime(remaining)}</span>
        </div>
      </div>

      <div className="timer-controls">
        {isRunning && remaining > 0 ? (
          <button
            className="btn icon-btn timer-control-btn"
            onClick={pauseTimer}
            title="Pause timer"
            aria-label="Pause timer"
          >
            <Pause size={14} />
          </button>
        ) : isPaused && remaining > 0 ? (
          <button
            className="btn icon-btn timer-control-btn"
            onClick={resumeTimer}
            title="Resume timer"
            aria-label="Resume timer"
          >
            <Play size={14} />
          </button>
        ) : null}
        <button
          className="btn icon-btn timer-control-btn timer-reset-btn"
          onClick={handleRestart}
          title="Restart timer"
          aria-label="Restart timer"
        >
          <RotateCcw size={14} />
        </button>
        <button
          className="btn icon-btn timer-control-btn timer-stop-btn"
          onClick={handleStop}
          title="Stop timer"
          aria-label="Stop timer"
        >
          <Square size={14} />
        </button>
      </div>
    </div>
  );
};

export default Timer;
