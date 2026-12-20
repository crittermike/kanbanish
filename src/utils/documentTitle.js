export const DEFAULT_BOARD_TITLE = 'Untitled Board';

export const DEFAULT_DOCUMENT_TITLE = 'Kanbanish | Real-time anonymous kanban board';

// Untitled boards keep the default HTML title (for SEO) instead of "Untitled Board"
export const getBoardDocumentTitle = boardTitle =>
  boardTitle && boardTitle !== DEFAULT_BOARD_TITLE ? `${boardTitle} - Kanbanish` : DEFAULT_DOCUMENT_TITLE;
