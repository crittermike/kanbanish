import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useBoardContext } from '../context/BoardContext';
import Comments from './Comments';

vi.mock('../context/BoardContext', () => ({
  useBoardContext: vi.fn()
}));

describe('Comments editor keyboard handling', () => {
  const onEditComment = vi.fn();

  const renderAndStartEditing = (wrapperProps = {}) => {
    render(
      <div {...wrapperProps}>
        <Comments
          comments={{ c1: { content: 'Original', createdBy: 'user1' } }}
          onAddComment={vi.fn()}
          newComment=""
          onCommentChange={vi.fn()}
          onEditComment={onEditComment}
          onDeleteComment={vi.fn()}
          isCommentAuthor={() => true}
        />
      </div>
    );
    fireEvent.click(screen.getByText('Original'));
    return screen.getByRole('textbox', { name: 'Edit comment' });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useBoardContext.mockReturnValue({ showDisplayNames: false });
  });

  it('cancels the edit on Escape without saving', () => {
    const input = renderAndStartEditing();
    fireEvent.change(input, { target: { value: 'Changed' } });

    fireEvent.keyDown(input, { key: 'Escape' });

    expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument();
    expect(screen.getByText('Original')).toBeInTheDocument();
    expect(onEditComment).not.toHaveBeenCalled();
  });

  it('does not let Escape reach an enclosing handler', () => {
    const parentKeyDown = vi.fn();
    const input = renderAndStartEditing({ onKeyDown: parentKeyDown });

    fireEvent.keyDown(input, { key: 'Escape' });

    expect(parentKeyDown).not.toHaveBeenCalled();
  });

  it('saves the edit on Enter', () => {
    const input = renderAndStartEditing();
    fireEvent.change(input, { target: { value: 'Changed' } });

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onEditComment).toHaveBeenCalledWith('c1', 'Changed');
    expect(screen.queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument();
  });

  it('ignores Enter while an IME composition is in progress', () => {
    const input = renderAndStartEditing();
    fireEvent.change(input, { target: { value: 'へんしゅう' } });

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });

    expect(onEditComment).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Edit comment' })).toHaveValue('へんしゅう');
  });

  it('keeps Escape during IME composition from reaching an enclosing handler without cancelling', () => {
    const parentKeyDown = vi.fn();
    const input = renderAndStartEditing({ onKeyDown: parentKeyDown });
    fireEvent.change(input, { target: { value: 'へんしゅう' } });

    fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    fireEvent.keyDown(input, { key: 'Escape', keyCode: 229 });

    expect(parentKeyDown).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Edit comment' })).toHaveValue('へんしゅう');
  });
});
