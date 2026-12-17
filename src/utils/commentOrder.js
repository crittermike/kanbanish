const commentTime = comment => {
  const time = comment?.createdAt ?? comment?.timestamp;
  return typeof time === 'number' ? time : null;
};

// Firebase returns children by key, and comment keys are random, so sort
// by creation time. Comments without a time keep key order, after timed ones.
export const sortCommentsByTime = comments =>
  Object.entries(comments).sort(([, a], [, b]) => {
    const timeA = commentTime(a);
    const timeB = commentTime(b);
    if (timeA === null || timeB === null) {
      return (timeA === null) - (timeB === null);
    }
    return timeA - timeB;
  });
