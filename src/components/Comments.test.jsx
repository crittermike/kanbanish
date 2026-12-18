import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import Comments from './Comments';

vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

describe('Comments', () => {
  const comments = {
    c1: { content: 'First comment', createdBy: 'user1', timestamp: 1 }
  };

  let props;

  const renderComments = (overrides = {}) =>
    render(<Comments {...props} {...overrides} />);

  const openEditor = () => {
    fireEvent.click(screen.getByText('First comment'));
    return screen.getByRole('textbox', { name: 'Edit comment' });
  };

  const pressEnter = element => fireEvent.keyDown(element, { key: 'Enter' });

  beforeEach(() => {
    useBoardContext.mockReturnValue({ showDisplayNames: false });
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    props = {
      comments,
      onAddComment: vi.fn(),
      newComment: '',
      onCommentChange: vi.fn(),
      onEditComment: vi.fn(),
      onDeleteComment: vi.fn(),
      isCommentAuthor: vi.fn().mockReturnValue(true)
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders "No comments yet" when there are no comments', () => {
    renderComments({ comments: {} });
    expect(screen.getByText('No comments yet')).toBeInTheDocument();
  });

  describe('editing', () => {
    it('saves edited text on Enter', () => {
      renderComments();
      const input = openEditor();
      fireEvent.change(input, { target: { value: 'Updated' } });
      pressEnter(input);

      expect(props.onEditComment).toHaveBeenCalledWith('c1', 'Updated');
      expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument();
    });

    it('saves edited text with the Save button', () => {
      renderComments();
      const input = openEditor();
      fireEvent.change(input, { target: { value: 'Saved' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));

      expect(props.onEditComment).toHaveBeenCalledWith('c1', 'Saved');
    });

    it.each([
      ['resolves false', () => Promise.resolve(false)],
      ['rejects', () => Promise.reject(new Error('denied'))]
    ])('keeps the editor open with the typed text when the save %s', async (_label, outcome) => {
      props.onEditComment.mockImplementation(outcome);
      renderComments();
      const input = openEditor();
      fireEvent.change(input, { target: { value: 'Unsaved edit' } });
      pressEnter(input);
      await act(async () => {});

      expect(props.onEditComment).toHaveBeenCalledWith('c1', 'Unsaved edit');
      expect(screen.getByRole('textbox', { name: 'Edit comment' })).toHaveValue('Unsaved edit');
    });

    it('closes the editor once an async save succeeds', async () => {
      props.onEditComment.mockResolvedValue(true);
      renderComments();
      const input = openEditor();
      fireEvent.change(input, { target: { value: 'Saved later' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));

      await waitFor(() =>
        expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument()
      );
    });

    it('keeps a newer draft typed while an earlier save was pending', async () => {
      let resolveFirst;
      props.onEditComment
        .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
        .mockImplementationOnce(() => Promise.resolve(false));
      renderComments();
      const input = openEditor();
      fireEvent.change(input, { target: { value: 'First draft' } });
      pressEnter(input);
      fireEvent.change(input, { target: { value: 'Second draft' } });
      pressEnter(input);
      await act(async () => {
        resolveFirst(true);
      });

      expect(props.onEditComment).toHaveBeenLastCalledWith('c1', 'Second draft');
      expect(screen.getByRole('textbox', { name: 'Edit comment' })).toHaveValue('Second draft');
    });

    it('keeps the editor open when an earlier save succeeds while a newer one is pending', async () => {
      let resolveFirst;
      let resolveSecond;
      props.onEditComment
        .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
        .mockImplementationOnce(() => new Promise(resolve => { resolveSecond = resolve; }));
      renderComments();
      const input = openEditor();
      fireEvent.change(input, { target: { value: 'A' } });
      pressEnter(input);
      fireEvent.change(input, { target: { value: 'B' } });
      pressEnter(input);
      fireEvent.change(input, { target: { value: 'A' } });
      await act(async () => {
        resolveFirst(true);
      });
      expect(screen.getByRole('textbox', { name: 'Edit comment' })).toHaveValue('A');

      await act(async () => {
        resolveSecond(true);
      });
      expect(screen.getByRole('textbox', { name: 'Edit comment' })).toHaveValue('A');
    });

    it('ignores whitespace-only text', () => {
      renderComments();
      const input = openEditor();
      fireEvent.change(input, { target: { value: '   ' } });
      pressEnter(input);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));

      expect(props.onEditComment).not.toHaveBeenCalled();
      expect(screen.getByRole('textbox', { name: 'Edit comment' })).toBeInTheDocument();
    });

    it('cancels editing on Escape without saving', () => {
      renderComments();
      const input = openEditor();
      fireEvent.change(input, { target: { value: 'Discarded' } });
      fireEvent.keyDown(input, { key: 'Escape' });

      expect(props.onEditComment).not.toHaveBeenCalled();
      expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument();
      expect(screen.getByText('First comment')).toBeInTheDocument();
    });

    it('keeps Escape in the editor from reaching parent and document handlers', () => {
      const parentKeyDown = vi.fn();
      const documentKeyDown = vi.fn();
      document.addEventListener('keydown', documentKeyDown);
      try {
        render(
          <div onKeyDown={parentKeyDown}>
            <Comments {...props} />
          </div>
        );
        fireEvent.keyDown(openEditor(), { key: 'Escape' });
      } finally {
        document.removeEventListener('keydown', documentKeyDown);
      }

      expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument();
      expect(parentKeyDown).not.toHaveBeenCalled();
      expect(documentKeyDown).not.toHaveBeenCalled();
    });

    it('restores the read view with the Cancel button', () => {
      renderComments();
      openEditor();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(props.onEditComment).not.toHaveBeenCalled();
      expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument();
      expect(screen.getByText('First comment')).toBeInTheDocument();
    });

    describe('links in your own comment', () => {
      const linkComments = {
        c1: { content: 'See https://example.com for details', createdBy: 'user1', timestamp: 1 }
      };

      it('lets Enter on a link follow it instead of opening the editor', () => {
        renderComments({ comments: linkComments });
        const link = screen.getByRole('link', { name: 'https://example.com' });

        expect(fireEvent.keyDown(link, { key: 'Enter' })).toBe(true);
        expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument();
      });

      it('does not open the editor when the link is clicked', () => {
        renderComments({ comments: linkComments });
        fireEvent.click(screen.getByRole('link', { name: 'https://example.com' }));

        expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument();
      });

      it('still opens the editor from the comment text', () => {
        renderComments({ comments: linkComments });
        fireEvent.keyDown(screen.getByRole('button', { name: /See/ }), { key: 'Enter' });

        expect(screen.getByRole('textbox', { name: 'Edit comment' })).toBeInTheDocument();
      });
    });

    it('alerts and does not open the editor while cards are not revealed', () => {
      renderComments({ interactionsDisabled: true, disabledReason: 'cards-not-revealed' });
      fireEvent.click(screen.getByText('First comment'));

      expect(window.alert).toHaveBeenCalledWith('Comment editing is disabled until cards are revealed');
      expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument();
    });

    it('silently refuses to open the editor when frozen', () => {
      renderComments({ interactionsDisabled: true, disabledReason: 'frozen' });
      fireEvent.click(screen.getByText('First comment'));

      expect(window.alert).not.toHaveBeenCalled();
      expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument();
    });
  });

  describe('deleting', () => {
    it('deletes the comment when confirmed', () => {
      renderComments();
      openEditor();
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

      expect(window.confirm).toHaveBeenCalled();
      expect(props.onDeleteComment).toHaveBeenCalledWith('c1');
    });

    it('does not delete the comment when not confirmed', () => {
      window.confirm.mockReturnValue(false);
      renderComments();
      openEditor();
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

      expect(window.confirm).toHaveBeenCalled();
      expect(props.onDeleteComment).not.toHaveBeenCalled();
    });
  });

  describe('adding', () => {
    const addInput = () => screen.getByRole('combobox', { name: 'Add a comment' });

    it('adds a comment on Enter with non-empty text', () => {
      renderComments({ newComment: 'New one' });
      fireEvent.keyDown(addInput(), { key: 'Enter' });

      expect(props.onAddComment).toHaveBeenCalledTimes(1);
    });

    it('does nothing on Enter with whitespace-only text', () => {
      renderComments({ newComment: '   ' });
      fireEvent.keyDown(addInput(), { key: 'Enter' });

      expect(props.onAddComment).not.toHaveBeenCalled();
    });

    it.each([
      ['isComposing', { isComposing: true }],
      ['keyCode 229', { keyCode: 229 }]
    ])('does not add on Enter during IME composition (%s)', (_label, composition) => {
      renderComments({ newComment: 'かんじ' });
      fireEvent.keyDown(addInput(), { key: 'Enter', ...composition });

      expect(props.onAddComment).not.toHaveBeenCalled();
    });

    it('hides the add form when frozen', () => {
      renderComments({ interactionsDisabled: true, disabledReason: 'frozen' });

      expect(screen.queryByRole('combobox', { name: 'Add a comment' })).not.toBeInTheDocument();
    });
  });

  describe('comment order', () => {
    const renderedContents = () =>
      Array.from(document.querySelectorAll('.comment-content')).map(el => el.textContent);

    it('shows group comments oldest first even when their keys are out of time order', () => {
      renderComments({
        comments: {
          zz9: { content: 'First', createdBy: 'user1', createdAt: 100 },
          aa1: { content: 'Third', createdBy: 'user1', createdAt: 300 },
          mm5: { content: 'Second', createdBy: 'user1', createdAt: 200 }
        }
      });

      expect(renderedContents()).toEqual(['First', 'Second', 'Third']);
    });

    it('orders card comments by timestamp and keeps untimed comments in key order last', () => {
      renderComments({
        comments: {
          b: { content: 'Untimed B', createdBy: 'user1' },
          comment_2: { content: 'Later', createdBy: 'user1', timestamp: 2 },
          a: { content: 'Untimed A', createdBy: 'user1' },
          comment_1: { content: 'Earlier', createdBy: 'user1', timestamp: 1 }
        }
      });

      expect(renderedContents()).toEqual(['Earlier', 'Later', 'Untimed B', 'Untimed A']);
    });
  });
});
