const MESSAGES = {
  notFound: {
    title: "This board doesn't exist",
    message: 'Check the link, or go to your boards.'
  },
  error: {
    title: 'Could not load this board',
    message: "You may not have access to it, or the connection failed. Check the link, or go to your boards."
  }
};

/**
 * Shown instead of the board when its ID has no board (or it can't be read),
 * so nothing on the page can write to that ID.
 *
 * @param {Object} props
 * @param {'notFound'|'error'} props.reason - Why the board can't be shown
 * @param {Function} props.onGoToDashboard - Leaves for the dashboard
 */
function BoardUnavailable({ reason, onGoToDashboard }) {
  const { title, message } = MESSAGES[reason] || MESSAGES.notFound;

  const handleClick = event => {
    event.preventDefault();
    onGoToDashboard();
  };

  return (
    <main className="error-boundary board-unavailable">
      <div className="error-boundary-content">
        <h1 className="error-boundary-title">{title}</h1>
        <p className="error-boundary-message">{message}</p>
        <div className="error-boundary-actions">
          <a
            href={window.location.pathname}
            className="error-boundary-btn error-boundary-btn-primary"
            onClick={handleClick}
          >
            Go to your boards
          </a>
        </div>
      </div>
    </main>
  );
}

export default BoardUnavailable;
