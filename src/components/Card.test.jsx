import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ref, set, remove, runTransaction } from 'firebase/database';
import { useDrag } from 'react-dnd';
import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import { COMMON_EMOJIS } from '../utils/emoji';
import Card from './Card';

// Mock firebase and react-dnd
vi.mock('firebase/database', () => {
  const mockDatabase = {};
  return {
    ref: vi.fn(),
    set: vi.fn().mockResolvedValue(),
    remove: vi.fn().mockResolvedValue(),
    runTransaction: vi.fn().mockResolvedValue({ committed: true, snapshot: { exists: () => true } }),
    getDatabase: vi.fn().mockReturnValue(mockDatabase)
  };
});

vi.mock('react-dnd', () => ({
  useDrag: vi.fn().mockReturnValue([{ isDragging: false }, vi.fn()]),
  useDrop: vi.fn().mockReturnValue([{ isOver: false }, vi.fn()])
}));

// Mock ReactDOM.createPortal
vi.mock('react-dom', () => ({
  ...vi.importActual('react-dom'),
  createPortal: element => element,
  default: {
    createPortal: element => element
  }
}));

// Mock BoardContext
vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));
const { mockShowNotification } = vi.hoisted(() => ({
  mockShowNotification: vi.fn()
}));
vi.mock('../context/NotificationContext', () => ({
  useNotification: () => ({
    showNotification: mockShowNotification,
    notification: { message: '', show: false }
  }),
  NotificationProvider: ({ children }) => children
}));


describe('Card Component', () => {
  const mockCardData = {
    content: 'Test card content',
    votes: 5,
    reactions: {
      '👍': {
        count: 2,
        users: {
          'user123': true
        }
      }
    },
    comments: {
      'comment1': {
        content: 'Test comment',
        timestamp: 1618812345678
      }
    }
  };

  const mockProps = {
    cardId: 'card123',
    cardData: mockCardData,
    columnId: 'column1',
  };

  const mockBoardContext = {
    boardId: 'board123',
    user: { uid: 'user123' },
    votingEnabled: true,
    downvotingEnabled: true,
    multipleVotesAllowed: false,
    workflowPhase: 'INTERACTIONS', // Allow interactions for testing
    retrospectiveMode: false // Allow editing for testing
  };

  beforeEach(() => {
    useBoardContext.mockReturnValue(mockBoardContext);
    window.confirm = vi.fn().mockImplementation(() => true); // Auto confirm any confirms
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  test('renders card content correctly', () => {
    render(<Card {...mockProps} />);

    expect(screen.getByText('Test card content')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument(); // Votes count
  });

  test('renders emoji reactions', () => {
    render(<Card {...mockProps} />);

    const emojiReaction = screen.getByTestId('emoji-reaction');
    expect(emojiReaction).toHaveTextContent('👍');
    expect(screen.getByText('2')).toBeInTheDocument(); // Emoji reaction count
  });

  test('allows editing card content', async () => {
    render(<Card {...mockProps} />);

    // Click the edit button to enter edit mode
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));

    // Check if textarea appears
    const textarea = screen.getByRole('textbox', { name: 'Edit card content' });
    expect(textarea).toBeInTheDocument();
    expect(textarea).toHaveValue('Test card content');

    // Edit the text
    fireEvent.change(textarea, { target: { value: 'Updated card content' } });
    expect(textarea).toHaveValue('Updated card content');

    // Save changes
    fireEvent.click(screen.getByText('Save'));

    // Wait for the async operations to complete
    await waitFor(() => {
      expect(ref).toHaveBeenCalled();
      expect(runTransaction).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  test('shows comments when comments button is clicked', () => {
    render(<Card {...mockProps} />);

    // Find and click the comments button
    const commentsButton = screen.getByTitle('Toggle comments');
    fireEvent.click(commentsButton);

    // Check if comments section appears
    expect(screen.getByText('Comments')).toBeInTheDocument();
    expect(screen.getByText('Test comment')).toBeInTheDocument();
  });

  test('comments button does not have special styling', () => {
    render(<Card {...mockProps} />);
    const commentsButton = screen.getByTitle('Toggle comments');
    expect(commentsButton).not.toHaveClass('has-comments');
  });

  test('comments button does not have special styling when no comments exist', () => {
    const mockPropsNoComments = {
      ...mockProps,
      cardData: {
        ...mockProps.cardData,
        comments: {}
      }
    };
    
    render(<Card {...mockPropsNoComments} />);

    // Find the comments button
    const commentsButton = screen.getByTitle('Toggle comments');
    
    // Check that it does not have the 'has-comments' class when there are no comments
    expect(commentsButton).not.toHaveClass('has-comments');
  });

  test('allows adding upvotes', async () => {
    render(<Card {...mockProps} />);

    // Find and click the upvote button
    const upvoteButton = screen.getByTitle('Upvote');
    fireEvent.click(upvoteButton);

    // Wait for the async operations to complete
    await waitFor(() => {
      expect(runTransaction).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  test('hides downvote button when downvotingEnabled is false', () => {
    // Override the mock for this specific test
    useBoardContext.mockReturnValue({
      ...mockBoardContext,
      downvotingEnabled: false
    });

    render(<Card {...mockProps} />);

    // Upvote button should be visible
    expect(screen.getByTitle('Upvote')).toBeInTheDocument();

    // Downvote button should not be visible
    expect(screen.queryByTitle('Downvote')).not.toBeInTheDocument();
  });

  test('shows a remove-vote button when the user has multiple upvotes even if downvotingEnabled is false', () => {
    useBoardContext.mockReturnValue({
      ...mockBoardContext,
      downvotingEnabled: false,
      multipleVotesAllowed: true
    });

    // Set up card data with the user having upvoted
    const cardWithUserVotes = {
      ...mockCardData,
      voters: {
        'user123': 2 // User has 2 upvotes
      }
    };

    render(<Card {...mockProps} cardData={cardWithUserVotes} />);

    // Upvote button should be visible
    expect(screen.getByTitle('Upvote')).toBeInTheDocument();

    // The down arrow only removes the user's own votes
    expect(screen.getByRole('button', { name: 'Remove vote' })).toBeInTheDocument();
  });

  test('allows removing downvotes', async () => {
    // Use a modified card with user votes
    const cardWithUserVotes = {
      ...mockCardData,
      voters: {
        'user123': 2 // User has 2 upvotes
      }
    };

    render(<Card {...mockProps} cardData={cardWithUserVotes} />);

    // Find and click the downvote button
    const downvoteButton = screen.getByTitle('Downvote');
    fireEvent.click(downvoteButton);

    // Wait for the async operations to complete
    await waitFor(() => {
      expect(runTransaction).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  test('allows deleting the card', async () => {
    render(<Card {...mockProps} />);

    // Enter edit mode via edit button
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));

    // Click delete button
    fireEvent.click(screen.getByText('Delete'));

    // Wait for the async operations to complete
    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalled();
      expect(remove).toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Card deleted', expect.objectContaining({ actionLabel: 'Undo', timeoutMs: 6000 }));
    });
  });

  test('applies drag attributes to card element', () => {
    // Override the mock to simulate dragging
    useDrag.mockReturnValueOnce([{ isDragging: true }, vi.fn()]);

    render(<Card {...mockProps} />);

    // Check if the card div has the dragging class
    const cardElement = screen.getByText('Test card content').closest('.card');
    expect(cardElement).toHaveClass('dragging');
  });

  test('shows emoji picker when clicking the + icon', () => {
    render(<Card {...mockProps} />);

    // Find and click the add reaction button
    const addReactionButton = screen.getByTitle('Add reaction');
    fireEvent.click(addReactionButton);

    // Check if the emoji picker appears with emoji options
    const emojiPicker = screen.getByTestId('emoji-picker');
    expect(emojiPicker).toBeInTheDocument();

    // Check if emoji options are present
    const emojiOptions = screen.getAllByTestId('emoji-option');
    expect(emojiOptions.length).toBeGreaterThan(0);
  });

  test('allows adding and removing emoji reactions', async () => {
    // Start with a card that has no reactions
    const cardWithoutReactions = {
      ...mockCardData,
      reactions: {}
    };

    // Apply the reaction transaction to the card data
    runTransaction.mockImplementationOnce(async (_ref, update) => {
      cardWithoutReactions.reactions = { [COMMON_EMOJIS[0]]: update(null) };
      return { committed: true };
    });

    render(<Card {...mockProps} cardData={cardWithoutReactions} />);

    // Open emoji picker
    const addReactionButton = screen.getByTitle('Add reaction');
    fireEvent.click(addReactionButton);

    // Add a reaction
    const emojiOptions = screen.getAllByTestId('emoji-option');
    const firstEmoji = emojiOptions[0];
    const emojiText = firstEmoji.textContent;
    fireEvent.click(firstEmoji);

    // Verify reaction was added and wait for it to appear in the DOM
    await waitFor(() => {
      expect(runTransaction).toHaveBeenCalledTimes(1);
      expect(mockShowNotification).not.toHaveBeenCalled();
      const addedReaction = screen.getByTestId('emoji-reaction');
      expect(addedReaction).toHaveTextContent(emojiText);
    });

    // Remove the reaction
    let removed;
    runTransaction.mockImplementationOnce(async (_ref, update) => {
      removed = update(cardWithoutReactions.reactions[COMMON_EMOJIS[0]]);
      return { committed: true };
    });
    const addedReaction = screen.getByTestId('emoji-reaction');
    fireEvent.click(addedReaction);

    // Verify reaction was removed
    await waitFor(() => {
      expect(removed).toEqual({ count: 0, users: {} });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  test('allows adding comments', async () => {
    render(<Card {...mockProps} />);

    // Open comments section
    const commentsButton = screen.getByTitle('Toggle comments');
    fireEvent.click(commentsButton);

    // Add a comment
    const commentInput = screen.getByPlaceholderText('Add a comment...');
    fireEvent.change(commentInput, { target: { value: 'New test comment' } });
    fireEvent.keyDown(commentInput, { key: 'Enter', code: 13, charCode: 13 });

    // Verify comment was added
    await waitFor(() => {
      expect(runTransaction).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  test('handles keyboard shortcuts for editing', async () => {
    // Mock the edit transaction to update the cardData
    runTransaction.mockImplementationOnce(() => {
      mockCardData.content = 'Updated content';
      return Promise.resolve({ committed: true, snapshot: { exists: () => true } });
    });

    render(<Card {...mockProps} />);

    // Enter edit mode via edit button
    const _cardContent = screen.getByTestId('card-content');
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));

    // Edit content
    const textarea = screen.getByRole('textbox');
    fireEvent.change(textarea, { target: { value: 'Updated content' } });

    // Save with Enter key
    fireEvent.keyDown(textarea, { key: 'Enter', code: 13, charCode: 13 });

    // Verify changes were saved
    await waitFor(() => {
      expect(runTransaction).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    // Wait for the updated content to appear and verify it's in the document
    await waitFor(() => {
      const cardContent = screen.getByTestId('card-content');
      expect(cardContent).toHaveTextContent('Updated content');
    });

    // Enter edit mode again
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));

    // Cancel with Escape key
    const textareaAfterClick = screen.getByRole('textbox');
    fireEvent.keyDown(textareaAfterClick, { key: 'Escape', code: 27, charCode: 27 });

    // Verify edit mode was cancelled
    await waitFor(() => {
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    });
  });

  test('prevents negative vote count', async () => {
    // Set initial votes to 0
    const cardWithZeroVotes = {
      ...mockCardData,
      votes: 0
    };

    render(<Card {...mockProps} cardData={cardWithZeroVotes} />);

    // Try to downvote
    const downvoteButton = screen.getByTitle('Downvote');
    fireEvent.click(downvoteButton);

    // Verify vote count didn't change and notification was shown
    await waitFor(() => {
      expect(set).not.toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith("Can't have negative votes");
    });
  });

  test('requires confirmation for card deletion', async () => {
    window.confirm.mockReturnValueOnce(false);
    render(<Card {...mockProps} />);

    // Enter edit mode via edit button
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));

    // Click delete button
    fireEvent.click(screen.getByText('Delete'));

    // Verify card wasn't deleted
    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });
  });

  test('removes reaction when clicking an existing reaction', async () => {
    // Start with a card that has a reaction
    const cardWithReaction = {
      ...mockCardData,
      reactions: {
        [COMMON_EMOJIS[0]]: {
          count: 1,
          users: {
            [mockBoardContext.user.uid]: true
          }
        }
      }
    };

    let removed;
    runTransaction.mockImplementationOnce(async (_ref, update) => {
      removed = update(cardWithReaction.reactions[COMMON_EMOJIS[0]]);
      return { committed: true };
    });

    render(<Card {...mockProps} cardData={cardWithReaction} />);

    // Click the existing reaction
    const existingReaction = screen.getByTestId('emoji-reaction');
    fireEvent.click(existingReaction);

    // Verify reaction was removed
    await waitFor(() => {
      expect(removed).toEqual({ count: 0, users: {} });
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  test('prevents adding empty comments', async () => {
    render(<Card {...mockProps} />);

    // Open comments section
    const commentsButton = screen.getByTitle('Toggle comments');
    fireEvent.click(commentsButton);

    // Try to add an empty comment
    const commentInput = screen.getByPlaceholderText('Add a comment...');
    fireEvent.keyPress(commentInput, { key: 'Enter', code: 13, charCode: 13 });

    // Verify no comment was added
    await waitFor(() => {
      expect(set).not.toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  test('deletes card when saving empty content', async () => {
    render(<Card {...mockProps} />);

    // Enter edit mode via edit button
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));

    // Clear the content
    const textarea = screen.getByRole('textbox');
    fireEvent.change(textarea, { target: { value: '' } });

    // Save with Enter key
    fireEvent.keyDown(textarea, { key: 'Enter', code: 13, charCode: 13 });

    // Verify card was deleted
    await waitFor(() => {
      expect(remove).toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Card deleted', expect.objectContaining({ actionLabel: 'Undo', timeoutMs: 6000 }));
    });
  });

  test('allows editing comments', async () => {
    render(<Card {...mockProps} />);

    // Open comments section
    const commentsButton = screen.getByTitle('Toggle comments');
    fireEvent.click(commentsButton);

    // Check if the comment content is displayed
    expect(screen.getByText('Test comment')).toBeInTheDocument();

    // Click on the comment to enter edit mode
    fireEvent.click(screen.getByText('Test comment'));

    // Check if the edit input appears with the correct value
    const commentEditInput = screen.getAllByRole('textbox').find(input => input.classList.contains('comment-edit-input'));
    expect(commentEditInput).toBeInTheDocument();
    expect(commentEditInput).toHaveValue('Test comment');

    // Edit the comment
    fireEvent.change(commentEditInput, { target: { value: 'Updated comment' } });
    expect(commentEditInput).toHaveValue('Updated comment');

    // Save the edited comment
    const saveButton = screen.getByText('Save');
    fireEvent.click(saveButton);

    // Verify comment was updated
    await waitFor(() => {
      expect(ref).toHaveBeenCalledWith(expect.anything(), expect.stringMatching(/\/cards\/[^/]+$/));
      expect(runTransaction).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  test('allows deleting comments', async () => {
    render(<Card {...mockProps} />);

    // Open comments section
    const commentsButton = screen.getByTitle('Toggle comments');
    fireEvent.click(commentsButton);

    // Click on the comment to enter edit mode
    fireEvent.click(screen.getByText('Test comment'));

    // Click delete button
    const deleteButton = screen.getByText('Delete');
    fireEvent.click(deleteButton);

    // Verify comment was deleted
    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalled();
      expect(remove).toHaveBeenCalled();
      expect(mockShowNotification).toHaveBeenCalledWith('Comment deleted', expect.objectContaining({ actionLabel: 'Undo', timeoutMs: 6000 }));
    });
  });

  test('can cancel comment editing', async () => {
    render(<Card {...mockProps} />);

    // Open comments section
    const commentsButton = screen.getByTitle('Toggle comments');
    fireEvent.click(commentsButton);

    // Click on the comment to enter edit mode
    fireEvent.click(screen.getByText('Test comment'));

    // Edit the comment
    const commentEditInput = screen.getAllByRole('textbox').find(input => input.classList.contains('comment-edit-input'));
    fireEvent.change(commentEditInput, { target: { value: 'Changed but not saved' } });

    // Cancel the edit
    const cancelButton = screen.getByText('Cancel');
    fireEvent.click(cancelButton);

    // Verify the original comment is still there
    expect(screen.getByText('Test comment')).toBeInTheDocument();

    // Verify no database calls were made
    expect(set).not.toHaveBeenCalled();
    expect(runTransaction).not.toHaveBeenCalled();
  });

  test('allows saving comment with Enter key', async () => {
    render(<Card {...mockProps} />);

    // Open comments section
    const commentsButton = screen.getByTitle('Toggle comments');
    fireEvent.click(commentsButton);

    // Click on the comment to enter edit mode
    fireEvent.click(screen.getByText('Test comment'));

    // Edit the comment
    const commentEditInput = screen.getAllByRole('textbox').find(input => input.classList.contains('comment-edit-input'));
    fireEvent.change(commentEditInput, { target: { value: 'Updated with Enter key' } });

    // Save with Enter key
    fireEvent.keyDown(commentEditInput, { key: 'Enter', code: 'Enter' });

    // Verify comment was updated
    await waitFor(() => {
      expect(ref).toHaveBeenCalled();
      expect(runTransaction).toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  test('prevents adding empty comments when editing', async () => {
    render(<Card {...mockProps} />);

    // Open comments section
    const commentsButton = screen.getByTitle('Toggle comments');
    fireEvent.click(commentsButton);

    // Click on the comment to enter edit mode
    fireEvent.click(screen.getByText('Test comment'));

    // Clear the comment
    const commentEditInput = screen.getAllByRole('textbox').find(input => input.classList.contains('comment-edit-input'));
    fireEvent.change(commentEditInput, { target: { value: '   ' } });

    // Try to save
    fireEvent.click(screen.getByText('Save'));

    // Verify no update was made
    await waitFor(() => {
      expect(set).not.toHaveBeenCalled();
    });
  });

  test('requires confirmation for comment deletion', async () => {
    // Mock confirm to return false for this test
    window.confirm.mockReturnValueOnce(false);

    render(<Card {...mockProps} />);

    // Open comments section
    const commentsButton = screen.getByTitle('Toggle comments');
    fireEvent.click(commentsButton);

    // Click on the comment to enter edit mode
    fireEvent.click(screen.getByText('Test comment'));

    // Click delete button
    const deleteButton = screen.getByText('Delete');
    fireEvent.click(deleteButton);

    // Verify comment wasn't deleted
    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });
  });

  test('hides voting controls when voting is disabled', () => {
    // Mock the context with voting disabled
    useBoardContext.mockReturnValue({
      ...mockBoardContext,
      votingEnabled: false
    });

    render(<Card {...mockProps} />);

    // Voting controls should not be rendered
    expect(screen.queryByTitle('Upvote')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Downvote')).not.toBeInTheDocument();
    expect(screen.queryByText('5')).not.toBeInTheDocument(); // Votes count should not be visible
  });

  test('respects multiple votes allowed setting', async () => {
    // Mock the context with multiple votes allowed
    useBoardContext.mockReturnValue({
      ...mockBoardContext,
      multipleVotesAllowed: true
    });
    runTransaction.mockClear();
    mockShowNotification.mockClear();

    render(<Card {...mockProps} />);

    // Upvote the card twice
    const upvoteButton = screen.getByTitle('Upvote');
    fireEvent.click(upvoteButton);
    fireEvent.click(upvoteButton);

    // Both votes are saved
    await waitFor(() => {
      expect(runTransaction).toHaveBeenCalledTimes(2);
    });
    expect(mockShowNotification).not.toHaveBeenCalled();
  });

  test('does not enforce vote limit when votesPerUser is 0 (unlimited)', async () => {
    // Mock the context with unlimited votes
    useBoardContext.mockReturnValue({
      ...mockBoardContext,
      retrospectiveMode: false,
      votesPerUser: 0, // Unlimited
      getUserVoteCount: vi.fn(() => 5) // User has many votes
    });
    runTransaction.mockClear();
    mockShowNotification.mockClear();

    render(<Card {...mockProps} />);

    // Try to upvote
    fireEvent.click(screen.getByTitle('Upvote'));

    // Verify vote was allowed (not blocked by limit)
    await waitFor(() => {
      expect(runTransaction).toHaveBeenCalled();
    });
    expect(mockShowNotification).not.toHaveBeenCalled();
  });

  test('enforces vote limit when votesPerUser > 0', async () => {
    // Mock the context with a low vote limit
    useBoardContext.mockReturnValue({
      ...mockBoardContext,
      retrospectiveMode: false, // Does not need to be true anymore
      votesPerUser: 1, // Low limit to test
      getUserVoteCount: vi.fn(() => 1) // User already at limit
    });

    // Reset mocks to track calls
    set.mockClear();
    mockShowNotification.mockClear();

    render(<Card {...mockProps} />);

    // Try to upvote when user is at limit
    const upvoteButton = screen.getByTitle('No votes left');
    fireEvent.click(upvoteButton);

    // Verify vote was blocked by limit
    await waitFor(() => {
      expect(mockShowNotification).toHaveBeenCalledWith("You've reached your vote limit (1 votes)");
    });

    // Verify the vote was NOT recorded (set was not called)
    expect(set).not.toHaveBeenCalled();
  });
  test('hover bar has only edit, reaction and comment actions, and clicking the card opens details', () => {
    const onExpandCard = vi.fn();
    const { container } = render(<Card {...mockProps} onExpandCard={onExpandCard} />);

    expect(screen.getByRole('button', { name: 'Edit card' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add reaction' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Toggle comments' })).toBeInTheDocument();
    expect(container.querySelector('.card-hover-actions [aria-label="Open card details"]')).toBeNull();

    fireEvent.click(screen.getByTestId('card-content'));
    expect(onExpandCard).toHaveBeenCalledWith('card123', 'column1');
  });

  test('announces the comment count as words, not a bare number', () => {
    const { container, rerender } = render(<Card {...mockProps} />);

    expect(screen.getByText('1 comment')).toHaveClass('visually-hidden');
    expect(container.querySelector('.comment-badge svg')).toHaveAttribute('aria-hidden', 'true');

    const comments = {
      c1: { content: 'One', timestamp: 1 },
      c2: { content: 'Two', timestamp: 2 },
      c3: { content: 'Three', timestamp: 3 }
    };
    rerender(<Card {...mockProps} cardData={{ ...mockCardData, comments }} />);

    expect(screen.getByText('3 comments')).toHaveClass('visually-hidden');
    expect(screen.getByText('3')).toHaveAttribute('aria-hidden', 'true');
  });

  test('no hover actions during Add, even when the card can open details', () => {
    useBoardContext.mockReturnValue({ ...mockBoardContext, retrospectiveMode: true, workflowPhase: 'CREATION' });
    const { container } = render(<Card {...mockProps} onExpandCard={vi.fn()} />);

    expect(container.querySelector('.card-hover-actions')).toBeNull();
  });

  describe('opening details from the keyboard', () => {
    test.each(['Enter', ' '])('pressing %j on the focused card content opens details', key => {
      const onExpandCard = vi.fn();
      render(<Card {...mockProps} cardData={{ ...mockCardData, content: 'Ship it' }} onExpandCard={onExpandCard} />);

      const content = screen.getByRole('button', { name: 'Ship it' });
      expect(content).toHaveAttribute('tabindex', '0');
      expect(content).toHaveAccessibleDescription('Open card details');
      content.focus();
      fireEvent.keyDown(content, { key });

      expect(onExpandCard).toHaveBeenCalledTimes(1);
      expect(onExpandCard).toHaveBeenCalledWith('card123', 'column1');
    });

    test('ignores other keys and keys from nested elements', () => {
      const onExpandCard = vi.fn();
      render(<Card {...mockProps} cardData={{ ...mockCardData, content: 'See https://example.com' }} onExpandCard={onExpandCard} />);

      const content = screen.getByRole('button', { name: 'See https://example.com' });
      fireEvent.keyDown(content, { key: 'a' });
      fireEvent.keyDown(screen.getByRole('link'), { key: 'Enter' });

      expect(onExpandCard).not.toHaveBeenCalled();
    });

    test('neither a click nor a key opens details during the Group step', () => {
      useBoardContext.mockReturnValue({ ...mockBoardContext, retrospectiveMode: true, workflowPhase: 'GROUPING' });
      const onExpandCard = vi.fn();
      render(<Card {...mockProps} onExpandCard={onExpandCard} />);

      const content = screen.getByTestId('card-content');
      expect(content).not.toHaveAttribute('tabindex');
      expect(screen.queryByRole('button', { description: 'Open card details' })).not.toBeInTheDocument();
      fireEvent.keyDown(content, { key: 'Enter' });
      fireEvent.click(content);

      expect(onExpandCard).not.toHaveBeenCalled();
    });

    test('hidden cards during Add are not focusable', () => {
      useBoardContext.mockReturnValue({ ...mockBoardContext, retrospectiveMode: true, workflowPhase: 'CREATION' });
      render(<Card {...mockProps} cardData={{ ...mockCardData, createdBy: 'someone-else' }} onExpandCard={vi.fn()} />);

      const content = screen.getByRole('img', { name: 'Hidden card' });
      expect(content).not.toHaveAttribute('tabindex');
      expect(screen.queryByRole('button', { description: 'Open card details' })).not.toBeInTheDocument();
    });

    test('highlights the search term in card text', () => {
      render(<Card {...mockProps} cardData={{ ...mockCardData, content: 'Ship the Release' }} searchHighlight="release" />);

      expect(screen.getByTestId('card-content').querySelector('mark.search-highlight')).toHaveTextContent('Release');
    });

    test('hidden cards during Add never show a search highlight', () => {
      useBoardContext.mockReturnValue({ ...mockBoardContext, retrospectiveMode: true, workflowPhase: 'CREATION' });
      const { container } = render(<Card {...mockProps} cardData={{ ...mockCardData, content: 'Secret release', createdBy: 'someone-else' }} searchHighlight="release" />);

      expect(screen.getByRole('img', { name: 'Hidden card' })).toBeInTheDocument();
      expect(container.querySelector('mark')).toBeNull();
      expect(container).not.toHaveTextContent('release');
    });

    test("cards carried over from the previous board stay readable to everyone during Add", () => {
      useBoardContext.mockReturnValue({ ...mockBoardContext, retrospectiveMode: true, workflowPhase: 'CREATION' });
      render(<Card {...mockProps} cardData={{ ...mockCardData, content: 'Carried', createdBy: 'someone-else', carriedOver: true }} />);

      expect(screen.queryByRole('img', { name: 'Hidden card' })).not.toBeInTheDocument();
      expect(screen.getByText('Carried')).toBeInTheDocument();
    });

    test('each card is announced by its own text', () => {
      render(
        <>
          <Card {...mockProps} cardId="card1" cardData={{ ...mockCardData, content: 'First idea' }} onExpandCard={vi.fn()} />
          <Card {...mockProps} cardId="card2" cardData={{ ...mockCardData, content: 'Second idea' }} onExpandCard={vi.fn()} />
        </>
      );

      const buttons = screen.getAllByRole('button', { description: 'Open card details' });
      expect(buttons.map(button => button.textContent)).toEqual(['First idea', 'Second idea']);
      expect(screen.getByRole('button', { name: 'First idea' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Second idea' })).toBeInTheDocument();
    });
  });
});
