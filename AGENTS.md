# AGENTS.md — Kanbanish

> AI agent reference for working on this codebase. Read this before making changes.

## Project Overview

Kanbanish is a real-time collaborative kanban board with a guided add → group → vote → discuss flow. Single-page React app backed by Firebase Realtime Database. No backend server — all state is synced directly through Firebase.

- **Live site**: https://www.kanbanish.com (deployed to GitHub Pages)
- **Repo**: https://github.com/crittermike/kanbanish

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | React 19 (JSX, no TypeScript) |
| Build | Vite |
| Database | Firebase Realtime Database |
| Auth | Firebase Anonymous Auth (no login UI) |
| Drag & Drop | react-dnd (HTML5 backend) |
| Icons | react-feather |
| Testing | Vitest + React Testing Library + jest-dom |
| Linting | ESLint (flat config) with react, react-hooks, import, jsx-a11y |
| Styles | Pure CSS with custom properties (no Tailwind, no CSS-in-JS) |
| CI/CD | GitHub Actions (test on PR, auto-deploy on push to main) |

## Project Structure

```
src/
├── index.jsx                    # Entry point (renders App)
├── App.jsx                      # Root: template URL handling, view gating (Dashboard vs Board)
├── setupTests.js                # Test setup (imports @testing-library/jest-dom)
│
├── data/
│   └── boardTemplates.js       # BOARD_TEMPLATES array — all template definitions (columns, icons, tags)
│
├── context/
│   └── BoardContext.jsx         # State provider + Firebase listeners (~450 lines, orchestrates hooks)
│
├── components/
│   ├── Board.jsx                # Main board layout: header, settings panel, columns (600+ lines)
│   ├── Dashboard.jsx            # Landing page: one-click template tiles, join, recent boards
│   ├── BoardUnavailable.jsx     # Shown instead of the board when its ID has no board or can't be read
│   ├── Column.jsx               # Single column with cards; header ⋮ "Column actions" menu (HeaderMenu): Move left/right, Collapse, Delete
│   ├── Card.jsx                 # Individual card (content, votes, reactions, comments)
│   ├── CardGroup.jsx            # Grouped cards container
│   ├── CardHoverActions.jsx     # Hover action buttons on cards
│   ├── CardReactions.jsx        # Emoji reactions display
│   ├── CardCreationIndicator.jsx # Shows who's typing
│   ├── Comments.jsx             # Comment thread on cards/groups
│   ├── EmojiPicker.jsx          # Emoji selection popover
│   ├── UserCounter.jsx          # Active users indicator
│   ├── VotingControls.jsx       # Vote up/down buttons
│   ├── StepSwitcher.jsx         # Header step control: Board | Health › Add › Group › Vote › Discuss › Poll (Vote shows votes left)
│   ├── ResultsView.jsx          # Results phase display
│   ├── PollVoting.jsx           # 1-5 star poll input
│   ├── PollResults.jsx          # Poll results display
│   ├── HealthCheckVoting.jsx    # Health check voting input
│   ├── HealthCheckResults.jsx   # Health check results display
│   └── modals/
│       ├── ExportBoardModal.jsx
│       ├── KeyboardShortcutsModal.jsx # Keyboard shortcuts help (press ? or Board actions menu)
│       ├── StartNextBoardModal.jsx    # Start next board: choose columns whose cards to copy
│       └── NewBoardTemplateModal.jsx  # "All templates" picker (one click creates)
│
├── hooks/
│   ├── usePoll.js                   # Poll voting operations (submitPollVote, getPollStats)
│   ├── useHealthCheck.js            # Health check voting (submitHealthCheckVote, getHealthCheckStats)
│   ├── useBoardSettings.js          # Board settings CRUD (updateVotingEnabled, etc.)
│   ├── usePresence.js               # User presence tracking, card creation activity indicators
│   ├── useVoting.js                 # Vote operations (resetAllVotes, upvoteGroup, downvoteGroup, vote counting)
│   ├── useGroups.js                 # Card grouping (moveCard, createCardGroup, ungroupCards, removeAllGrouping)
│   ├── useWorkflow.js               # Start/end the steps and phase transitions
│   ├── useDiscussedItems.js         # Shared "already discussed" marks for the Discuss jump list
│   ├── useCardOperations.jsx        # Card CRUD, voting, reactions, comments
│   ├── useGroupOperations.jsx       # Group-level reactions and comments
│   ├── useVoteCounterVisibility.jsx # Whether "Vote · N" (votes left) shows in StepSwitcher
│   ├── useKeyboardShortcutsHelp.js  # `?` key opens the keyboard shortcuts dialog
│   ├── useTimerTabTitle.js          # Prefixes the tab title with a running timer's time left (Timer)
│   ├── useColumnTimerTabTitle.js    # Same for the running column timer, from board state in Board (stays while its column is collapsed or hidden)
│   ├── useAddCardShortcut.js        # `N` key opens the focused (or first) column's add-card form (can be turned off in the shortcuts dialog)
│   └── useRecentBoards.js           # localStorage-backed recent boards list (add, remove, pin)
│
├── utils/
│   ├── firebase.js              # Firebase init + re-exports (database, auth, signInAnonymously, get, ref)
│   ├── boardUtils.js            # addColumn(), addCard(), createBoardFromTemplate() helpers
│   ├── helpers.js               # Re-export barrel (imports from ids, emoji, urlSettings, linkify)
│   ├── ids.js                   # generateId() — unique ID generation
│   ├── emoji.js                 # Default COMMON_EMOJIS array
│   ├── emojiSearch.js           # Shared lazy loader for bundled English Emojibase search data
│   ├── emojiSearchData.js       # Local label, tag, and shortcode search index (lazy chunk)
│   ├── urlSettings.js           # parseBool(), parseUrlSettings()
│   ├── linkify.js               # linkifyText() — URL detection in text
│   ├── platform.js              # isMacPlatform() — shared Mac detection for shortcut handling/labels
│   ├── cssUrl.js                # toCssUrl() — quoted, escaped CSS url("...") for custom background URLs
│   ├── clipboard.js             # copyText() — clipboard write that rejects (never throws) when unavailable or denied
│   ├── columnOrder.js           # sortColumnEntries(), getNextColumnOrder(), getMovedColumnOrders() — column display order
│   ├── documentTitle.js         # DEFAULT_BOARD_TITLE, getBoardDocumentTitle() — base tab title shared by Board and the timers
│   ├── formatTime.js            # formatTime() — m:ss countdown text shared by Timer, ColumnTimer and the tab title
│   ├── customTimer.js           # parseCustomTimerSeconds() — shared custom-minutes validation for Timer/ColumnTimer
│   ├── exclusiveTimer.js        # startExclusiveTimer() — sets one timer and clears the others in one board transaction
│   ├── timerPause.js            # pauseRunningTimer() — pauses the global or a column timer from current server state
│   ├── serverTime.js            # serverNow(), elapsedSecondsSince() — server-aligned time (`.info/serverTimeOffset`) for timer startedAt/elapsed
│   ├── reactionToggle.js        # toggleReaction() — card/group reaction toggle in one transaction
│   ├── commentOrder.js          # sortCommentsByTime() — oldest-first comment order shared by Comments and the export
│   ├── cardMove.js              # moveCardInColumns() — card move transactions shared by moveCard and undo/redo `move` ops
│   ├── cardColors.js            # CARD_COLORS — named card color palette shared by CardColorPicker/SearchFilterBar
│   ├── cardCount.js             # formatCardCount() — "1 card" / "N cards" label
│   ├── groupCollapse.js         # Per-board localStorage of which groups each person collapsed (CardGroup toggle)
│   ├── workflowUtils.js         # WORKFLOW_PHASES enum, phase permission checks
│   └── retrospectiveModeUtils.js # Reveal phase logic
│
└── styles/
    ├── index.css                # CSS entry point, imports all component CSS
    └── components/
        ├── variables.css        # CSS custom properties (dark/light themes)
        ├── base.css
        ├── header.css
        ├── buttons.css
        ├── columns.css
        ├── cards.css
        ├── card-groups.css
        ├── modals.css
        ├── emoji-reactions.css
        ├── template-select.css
        ├── results.css
        ├── workflow.css
        ├── poll.css
        ├── health-check.css
        └── state-utilities.css
```

## Architecture

### State Management

All application state is managed through `BoardContext.jsx` (~450 lines), which serves as the orchestration layer. It:

1. Initializes Firebase connection and anonymous auth
2. Subscribes to Firebase Realtime Database via `onValue` listeners
3. Delegates domain operations to 7 extracted hooks (see Hook Architecture below)
4. Exposes all board state and operations to the component tree via context
5. Manages board creation, joining, URL settings parsing

### Hook Architecture

Domain logic is extracted from BoardContext into focused hooks. Each hook:
- **Receives dependencies as parameters** (not from context — avoids circular deps)
- Returns operation functions wrapped in `useCallback`
- BoardContext calls each hook, destructures the return, and spreads into context value
- **The context value shape is unchanged** — consumers still use `useBoardContext()`

**Hook call order in BoardContext** (order matters for inter-hook dependencies):

```javascript
// 1. usePresence — no hook dependencies
const { activeUsers, ... } = usePresence({ boardId, user });
// 2. useBoardSettings — no hook dependencies
const { updateBoardSettings, ... } = useBoardSettings({ boardId, user, ... });
// 3. usePoll — no hook dependencies
const { submitPollVote, getPollStats } = usePoll({ boardId, user, ... });
// 4. useHealthCheck — no hook dependencies
const { submitHealthCheckVote, ... } = useHealthCheck({ boardId, user, ... });
// 5. useVoting — depends on activeUsers from usePresence
const { resetAllVotes, ... } = useVoting({ boardId, user, columns, activeUsers, ... });
// 6. useGroups — no hook dependencies
const { moveCard, ..., removeAllGrouping } = useGroups({ boardId, user, columns });
// 7. useWorkflow — depends on updateBoardSettings AND removeAllGrouping
const { startFlow, endFlow, ... } = useWorkflow({ updateBoardSettings, columns, ..., removeAllGrouping });
```

| Hook | Responsibility | Key exports |
|------|---------------|-------------|
| `usePresence` | User presence tracking, card creation indicators | `activeUsers`, `usersAddingCards`, `startCardCreation`, `stopCardCreation` |
| `useBoardSettings` | Board settings CRUD | `updateBoardSettings` + 6 setting-specific wrappers |
| `usePoll` | Poll voting | `submitPollVote`, `getPollStats` |
| `useHealthCheck` | Health check voting | `submitHealthCheckVote`, `getHealthCheckStats` |
| `useVoting` | Vote operations and counting | `resetAllVotes`, `getTotalVotes`, `getUserVoteCount`, `upvoteGroup`, `downvoteGroup` |
| `useGroups` | Card grouping | `moveCard`, `createCardGroup`, `ungroupCards`, `removeAllGrouping` |
| `useWorkflow` | Starting/ending the steps, phase transitions | `startFlow`, `endFlow`, `goToPhase` |

**There is no routing library.** The board ID comes from the `?board=` query parameter. If none is provided, a new board is created.

### Data Flow

```
URL (?board=xyz) → BoardContext (Firebase listener) → Components (read from context)
User action → Component → Context method → Firebase set()/remove() → Firebase listener fires → State updates → Re-render
```

All Firebase writes use `set()` and `remove()` — never `update()`. This is an intentional pattern throughout the codebase.

### Component Architecture

- `App.jsx` gates between Dashboard and Board views based on `?board=` URL param
- `BoardContext` exposes `boardStatus` (`loading` → `ready`, `notFound` or `error`): a `?board=` ID with no board (or only leftover `presence`/`cardCreationActivity`) is `notFound`, a cancelled board listener is `error` (with a "Could not load this board" toast). In those states `App.jsx` renders `BoardUnavailable` (message + "Go to your boards") instead of `Board`, and presence isn't written, so nothing creates a ghost board at that ID. A `?board=` ID that isn't a single Firebase path segment (empty, whitespace or `/ . # $ [ ]`, checked by `isValidBoardId` in `utils/boardLink.js`) renders `BoardUnavailable` without mounting `BoardProvider` (an empty `?board=` counts as present, so it never falls back to the Dashboard or `?template=` creation); `extractBoardId` (validating a pasted URL's `board` param untrimmed) and `linkToPreviousBoard` reject such IDs too
- `App.jsx` also handles `?template=<id>` URL param: auto-creates a board from a matching template and redirects to it (see URL Settings below)
- `App.jsx` uses `window.history.pushState` for URL management (no React Router)
- `Board.jsx` is the main layout: header bar, settings panel, and columns grid
- Components consume context via `useBoardContext()` hook
- Domain operations are extracted into hooks: 7 in `hooks/` called by BoardContext, plus `useCardOperations` and `useGroupOperations` used directly by components

### URL Settings

Board settings can be pre-configured via URL parameters:

```
?voting=true&downvotes=false&multivote=true&votes=5&retro=true&sort=votes&theme=dark
```

Parsed in `urlSettings.js` (re-exported via `helpers.js`) → `parseUrlSettings()`. Applied on board creation.

Additionally, `?template=<id>` creates a board from a predefined template and redirects to it. The dashboard's template tiles and the "All templates" picker are `<a href="?template=<id>">` links, so they can be bookmarked or opened in a new tab; a plain click creates the board in place. Template IDs match the `id` field in `src/data/boardTemplates.js` (e.g., `?template=lean-coffee`, `?template=retro`, `?template=big-orca`). This is handled in `App.jsx`, not `urlSettings.js`.

## Firebase Data Model

```
boards/{boardId}/
  title: string
  created: timestamp
  owner: string (uid)
  previousBoardId?: string (board series: link to the predecessor board)
  nextBoardId?: string     (board series: link to the successor board)
  columnOrder?/{columnId}: number (display rank; Move left/right recomputes the whole map from server state in one runTransaction on the board)
  columns/{columnId}/
    title: string
    order?: number   (fallback position for columns not in columnOrder; set on new columns)
    cards/{cardId}/
      content: string
      votes: number
      created: timestamp (server-aligned via serverNow(), compared with flowStartedAt)
      createdBy: string (uid)
      carriedOver?: true (copied from the previous board by Start next board; readable to everyone during Add)
      groupId?: string
      voters/{userId}: number (+1 or -1)
      reactions/{emoji}/
        count: number
        users/{userId}: boolean
      comments/{commentId}/
        content: string
        timestamp: number
        createdBy: string (uid)
    groups/{groupId}/
      name: string
      created: timestamp
      expanded: boolean
      votes: number
      voters/{userId}: number
      cardIds: string[]
      reactions/...   (same structure as cards)
      comments/...    (same structure as cards)
  settings/
    votingEnabled: boolean
    downvotingEnabled: boolean
    multipleVotesAllowed: boolean
    votesPerUser: number
    sortByVotes: boolean
    retrospectiveMode: boolean   (true while the steps are running)
    workflowPhase: string
    resultsViewIndex: number
    flowStartedAt: timestamp     (when the current run started; server-aligned via serverNow())
  presence/{userId}/             (removed on unmount, and by the server via onDisconnect when the client drops; re-armed on every .info/connected reconnect, and written only once that connection's onDisconnect registration has settled (a failed registration is logged and presence is still written); tabs share a uid, so a live tab rewrites its entry as soon as it sees it removed)
    lastSeen: timestamp (server-aligned: local time + `.info/serverTimeOffset`, checked against a 30 s window in the same time base)
    uid: string
  cardCreationActivity/{userId}/
    columnId: string
    lastUpdated: timestamp
    uid: string
  discussedItems/{runKey}/{itemId}: true (runKey = run's flowStartedAt, or `none` without one; Discuss items that have been current this run; cleared when a run starts, other runs' marks ignored)
  poll/votes/{userId}: number (1-5)
  healthCheck/votes/{questionId}/{userId}: number (1-5)

users/{userId}/preferences/
  darkMode: boolean
```

### Key Data Conventions

- **Column IDs** are prefixed with an alphabet character for sort order: `a_xxx`, `b_xxx`, `c_xxx`
- **Column order** comes from `sortColumnEntries()` in `utils/columnOrder.js`: columns in the board's `columnOrder` map come first by rank, then the rest by their optional `order`, with columns lacking both first in ID order (so older boards keep their layout). Moves (`moveColumn` in `utils/boardUtils.js`) compute the new `columnOrder` map with `getMovedColumnOrders` inside one `runTransaction` on `boards/{id}` from the server's current `columns` and `columnOrder`, so a stale snapshot can't swap with a deleted neighbour or revert someone else's move; they write nothing and reject when the board or column is gone or the column is already at that edge, never touch column nodes (which would recreate a deleted column) and retry SDK-cancelled (`Error("set")`) transactions. A successful move resolves with `{ previous, next }`, the full rank maps of the server's display order before the move and the one it wrote, both from the committed transaction run, and records a "Column moved" undo action whose undo/redo are `setChildren` ops on `boards/{id}` writing the `previous` or `next` `columnOrder` map (so undo never reverts a concurrent move this client hadn't seen), so they never touch column nodes or recreate a deleted board. Use it anywhere columns are listed in display order.
- **Card/comment authorship** tracked via `createdBy` field (Firebase anonymous UID)
- **Comment writes** (add, edit, and undo/redo that restores a comment, a `setChild` op in `useUndoRedo`) write `comments/{id}` inside the card or group in one `runTransaction` (`setChildOfExistingNode` in `utils/cardEdit.js`) and fail instead of recreating a card or group someone else deleted or moved
- **Voting** uses a `voters` map with `+1`/`-1` values; `votes` field is the running total; card and group votes write both in one `runTransaction` on the card or group node so they stay in step, the total never goes below zero and the vote limit is rechecked against the latest entry; a transaction the SDK cancels for an overlapping local write (`Error("set")`) is retried; Reset all votes clears only `votes`/`voters` on each card and group in its own `runTransaction`, so it keeps concurrent edits and never recreates deleted or moved items
- **Card adds** (one card or a pasted list, `addCardsWithData` in `utils/boardUtils.js`) write every new card into the column in one `runTransaction` (`setChildrenOfExistingNode` in `utils/cardEdit.js`), and redo of "Card added" records one `setChildren` op (all the cards in one transaction), so adding to a column someone else deleted writes nothing and fails instead of recreating it as an untitled ghost column; SDK-cancelled (`Error("set")`) transactions are retried without the cards or comments this client removed meanwhile (card and comment deletes and undo/redo `remove` ops pass their `remove()` promise to `supersedeChildWrites`; a retry drops a write only once that removal succeeded, and keeps it if the removal failed); `Column` records "Card added" when the cards appear locally (the `onCards` callback), not when the write settles, so a delete during a retry stays later in the undo stack, and discards it if the add fails
- **Undo of card deletes** records a `restoreCard` op (`restoreCardToColumn` in `utils/cardEdit.js`) that writes the card into its column in one `runTransaction`: it fails with "Undo failed" instead of recreating a column someone else deleted, drops the card's `groupId` when that group is gone so it comes back ungrouped instead of nowhere, and re-adds the card to the group's `cardIds` when the group exists without it; an SDK-cancelled (`Error("set")`) retry is dropped once this client's delete of the restored card (`supersedeChildWrites`) succeeded
- **Undo of "Column added"** records a `removeEmptyColumn` op (`removeEmptyColumn` in `utils/cardEdit.js`) that removes the column in one `runTransaction` only while it has no cards and no groups (checked on the server; a renamed empty column is still removed); if anyone added a card or group meanwhile it writes nothing and fails with "Undo failed", keeping the entry on the undo stack; SDK-cancelled (`Error("set")`) transactions are retried
- **Redo of "Column deleted"** records a `removeUnchangedColumn` op (`removeUnchangedColumn` in `utils/cardEdit.js`, with the column's card and group IDs at delete time) that removes the column in one `runTransaction` only while every card and group in it is one of those (edited or removed ones don't block it); if anyone added a card or group after the undo it writes nothing and fails with "Redo failed", keeping the entry on the redo stack; a missing column is a no-op and SDK-cancelled (`Error("set")`) transactions are retried
- **Card text edits** (and their undo/redo, a `patch` op in `useUndoRedo`) merge only the changed fields into the current card in one `runTransaction` (`utils/cardEdit.js`) and fail instead of recreating a card someone else deleted or moved
- **Card color, labels and description** (and their undo/redo, `patch` ops) write `color`/`tags`/`description` into the existing card via `patchExistingNode` and fail with an error toast and no undo entry instead of recreating a card someone else deleted or moved
- **Group and column renames** (and group expand/collapse) patch `name`/`title`/`expanded` into the existing group or column node via `patchExistingNode` (undo/redo record `patch` ops), so a stale rename, collapse, undo or redo never recreates an ungrouped group or deleted column; a rename of a missing target shows an error, a collapse of one is ignored; `patchExistingNode` retries SDK-cancelled (`Error("set")`) transactions
- **Column timer writes**: set default (`useColumnTimer`) patches `defaultTimerSeconds` into the existing column via `patchExistingNode`, so a stale write on a deleted column shows the timer error toast instead of recreating it as an untitled ghost column; pause shares the global timer's pause (`pauseRunningTimer` in `utils/timerPause.js`) on `boards/{id}/columns/{columnId}/timer`, so a stale pause never brings back a column timer someone reset, restarted or cleared by starting another timer
- **Global timer pause** (`pauseTimer` in `useTimer`, via `pauseRunningTimer` in `utils/timerPause.js`) first waits for a pending local start on the board (`pendingTimerStart`, so an offline Start then Pause saves the new timer paused) and is dropped if a later local timer action superseded it meanwhile, then runs one `runTransaction` on `boards/{id}/timer` that computes `pausedRemaining` from the current server timer, writes nothing when the timer is gone and commits an already-paused one unchanged (so a stale pause never recreates a reset timer or restores a restarted one, and a stale cache is checked on the server) and retries SDK-cancelled (`Error("set")`) transactions unless a later timer action on this client superseded it (`supersedeTimerStarts`/`currentTimerGeneration`); the paused timer reaches `timerData` through the board listener only
- **Timer exclusion**: starting, resuming or restarting the global timer or a column timer goes through `startExclusiveTimer` (`utils/exclusiveTimer.js`), one `runTransaction` on `boards/{id}` that sets the new timer and clears every other timer from current server state, so concurrent starts can't erase each other (the last commit wins); it fails with the timer error toast instead of recreating a deleted column or board and retries SDK-cancelled (`Error("set")`) transactions, except when a later timer action on this client (pause, reset or another start, which call `supersedeTimerStarts`) cancelled it; the started timer reaches `timerData` through the board listener only; undo of "Column deleted" restores a running column timer paused with the time it had left, so it never runs alongside another timer
- **Cross-column card moves** (`moveCard` in `useGroups`, via `moveCardInColumns` in `utils/cardMove.js`) run one `runTransaction` on `boards/{id}/columns` that removes the card, writes its current value (only `groupId` changed) to the target and updates both groups' `cardIds`; if the card or the target column or group is gone they write nothing, record no undo and reject so the caller shows an error; SDK-cancelled (`Error("set")`) transactions are retried
- **Same-column group moves** (dragging a card into/out of a group in its column, `moveCard` in `useGroups`) run one `runTransaction` on `boards/{id}/columns/{columnId}` that writes the card's `groupId` and both groups' `cardIds` from the current column; if the card or the target group is gone they write nothing, record no undo and reject; SDK-cancelled transactions are retried
- **Undo/redo of card moves** record a semantic `move` op (`cardId`, `fromColumnId`, `toColumnId`, `groupId`; undo targets the card's group before the move, if it existed, and its `beforeCardId`, the card that followed it there, so it goes back in the same place while that card is still in the group, else at the end) that `useUndoRedo` replays through the same move transactions against current state, so only this card is added to or removed from `cardIds`; it fails without writing when the card is no longer in `fromColumnId` or the group is gone
- **Reactions** track both count and per-user state for toggling; a toggle flips the user's marker and sets `count` to the number of reactors in one `runTransaction` on the `reactions/{emoji}` node (`utils/reactionToggle.js`), retrying SDK-cancelled (`Error("set")`) transactions
- **Groups** hold a `cardIds` array; cards reference their group via `groupId`
- **Ungrouping** (`ungroupCards`, `removeAllGrouping` per column, and undo of "Cards grouped"/redo of "Cards ungrouped", an `ungroup` op in `useUndoRedo`) runs `ungroupInColumn` (`utils/cardEdit.js`): one `runTransaction` on the column that removes the group(s) and clears `groupId` on every card currently pointing at them, from server state rather than the cached `cardIds`, so no card is left pointing at a missing group (such a card shows nowhere)
- **Grouping writes** (create group, redo of "Cards grouped", undo of "Cards ungrouped", a `group` op in `useUndoRedo`) run one `runTransaction` on the column (`groupExistingCards` in `utils/cardEdit.js`) that writes the group and sets `groupId` only on its cards that still exist, dropping deleted ones from `cardIds`; if none exist it writes nothing and fails

## Steps (Health → Add → Group → Vote → Discuss → Poll)

There is no mode toggle and no user-facing name for the flow ("retro", "session", etc. are intentionally avoided). The steps are the board's view: `StepSwitcher` is a control in the header (a Board icon, a divider, then `Health › Add › Group › Vote › Discuss › Poll`, collapsing to a `<select>` on mobile). Under the hood `retrospectiveMode: true` means a run is in progress.

```
HEALTH_CHECK → HEALTH_CHECK_RESULTS → CREATION → GROUPING → INTERACTIONS → RESULTS → POLL → POLL_RESULTS
```

- Picking a step calls `goToPhase`. From Board it starts a run at that step (`startFlow`: clears earlier health check/poll answers, voting on, records `flowStartedAt`); otherwise it jumps straight to the step. Going back to Add confirms and undoes this run's grouping.
- Picking Board calls `endFlow` (`retrospectiveMode: false`, back to CREATION). Groups and votes stay. Ending during Add confirms first because it reveals hidden cards.
- During Add, everyone sees only their own cards, including cards from earlier runs. Going back to Add only removes groups containing this run's cards (created at or after `flowStartedAt`).
- Health and Poll are ordinary steps. A health check on its own is just Health, then Board.
- Retro-tagged templates (and `?retro=true`) create boards already in the Add step.
- The Big Orca template opens on Health without a run (`retrospectiveMode: false` + a health phase). The switcher still shows Health as current; picking another step starts a run and keeps the answers.
- In Discuss, every item that has been current is marked discussed for everyone (`discussedItems`, outside `settings` because they're a per-run map, not a board setting; settings writes only touch the changed keys, each at `settings/{key}`). The jump list dims those items and its toggle shows "N of M discussed". Starting a run clears the marks.
- While answering, "See results" in `HealthCheckVoting` / `PollVoting` shows the live results.

Defined in `workflowUtils.js` as the `WORKFLOW_PHASES` enum. Each phase restricts what actions are available (e.g., voting only in INTERACTIONS, card creation only in CREATION). Phase permission logic is in the `canPerformAction()` and related functions in `workflowUtils.js`.

`retrospectiveModeUtils.js` derives the reveal state (`hidden` → `interactive` → `frozen`) from the current phase.

## Board Series

Boards can be linked into an ordered chain so users can page back to earlier boards (e.g. to review a previous retro's commitments). Works whether or not the steps are used — it links *boards*, independent of workflow phases.

- Pointers live on the board node in Firebase (shared, not localStorage): `boards/{boardId}/previousBoardId` and `nextBoardId`. Linking A→B sets `B.previousBoardId = A` and `A.nextBoardId = B` (doubly-linked, adjacent paging only).
- Operations live in `src/hooks/useBoardSeries.js`: `startNextBoard` (clones the current board's column structure + settings with empty cards, except columns passed in `copyColumnIds`, whose cards are copied with only text, color, labels and description, as ungrouped `carriedOver: true` cards in the order the source column shows them (group contents included; by visible votes when it sorts by votes); while the source is in the hidden Add step, teammates' hidden cards are left out; links pointers, returns the new ID), `linkToPreviousBoard`, `unlinkFromSeries`. Wired through `BoardContext`.
- **Chain integrity**: replacing an existing link detaches the displaced neighbour's reciprocal pointer (no dangling back-references); `linkToPreviousBoard` walks the target's predecessor chain (bounded) and refuses links that would create a cycle; `unlinkFromSeries` splices the two neighbours together when removing a middle board.
- `BoardSeriesPager` (in the header via `BoardHeader`) renders `← Previous / Next →`, shown only when a pointer exists. Navigation reuses App's `?board=` mechanism (`handleOpenBoard`).
- **Gotcha**: `BoardGate` in `App.jsx` is keyed on `key={activeBoardId}` so navigating board→board remounts `BoardProvider` and re-subscribes (the provider does not resync `initialBoardId` on its own).
- Entry points: "Start next board" (opens `StartNextBoardModal`, one unchecked "Copy cards from <column>" box per column; it can't be dismissed while Start is pending) and "Link to previous board" in the header's Board actions menu (`BoardActionsMenu`); the latter opens `LinkPreviousBoardModal` (recent-boards picker or paste a URL/ID, parsed by `utils/boardLink.js`).

## Styling

### CSS Architecture

- Pure CSS with custom properties for theming
- All styles in `src/styles/components/` — one file per component/concern
- `variables.css` defines the theme: dark mode is default, light mode via `.light-mode` class on `<html>`
- Theme toggle writes preference to Firebase at `users/{uid}/preferences/darkMode`
- No CSS modules, no BEM — just descriptive class names

### Theme Variables (in `variables.css`)

Dark theme is `:root` defaults. Light theme overrides via `html.light-mode`. Key variables:
- `--bg-primary`, `--bg-secondary`, `--bg-card`
- `--text-primary`, `--text-secondary`
- `--border-color`, `--accent-color`

## Testing

### Setup

- **Framework**: Vitest with jsdom environment, globals enabled
- **Setup file**: `src/setupTests.js` (imports `@testing-library/jest-dom`)
- **Workers**: Isolated threads; keep file isolation enabled for independent mocks and globals
- **Config**: `vitest.config.js` — outputs `vitest.results.json`
- **Test files**: Co-located with components as `*.test.jsx`

### Commands

```bash
npm test          # Run all tests once
npm run test:watch # Run tests in watch mode
npm run test:e2e   # Run isolated emulator e2e tests (requires Java 21+ and installed Chromium)
```

E2e specs use two workers, local Auth/Realtime Database emulators, and isolated browser contexts for different users. Install emulator tooling separately with `npm ci --prefix e2e`; do not add it to the app's dependencies. The harness builds the app with fixed demo-project config, needs no `.env` or cloud credentials, and owns server startup/teardown. Reuse `e2e/helpers.js` and assert user-visible readiness instead of sleeping or retrying mutations. Never reset the entire emulator database while parallel tests run. Retries are disabled; use `npm run test:e2e -- --repeat-each=5` for stability checks. Emulator rules are test fixtures, not production rules.

### Conventions

- Tests use React Testing Library (`render`, `screen`, `fireEvent`, `waitFor`)
- `BoardContext` is typically mocked in tests with a custom provider wrapper
- Firebase is mocked — no real database calls in tests

## Linting & Code Style

### ESLint (flat config in `eslint.config.js`)

Key rules:
- `react-hooks/exhaustive-deps`: **error** (not warning)
- `no-unused-vars`: error, but vars prefixed with `_` are ignored
- Import ordering enforced (alphabetical, grouped by builtin → external → internal)
- jsx-a11y plugin for accessibility

### Formatting

- 2-space indentation
- LF line endings
- UTF-8 encoding
- No trailing whitespace
- Enforced by `.editorconfig`

### VSCode Integration

`.vscode/settings.json` configures ESLint auto-fix on save.

```bash
npm run lint       # Check for lint errors
npm run lint:fix   # Auto-fix lint errors
npm run lint:check # Same as lint (alias)
```

## CI/CD

### Test Workflow (`.github/workflows/test.yml`)

- Triggers on: PRs targeting main, and reusable workflow calls from deployment
- Runs on: Ubuntu latest, Node 22; e2e also uses Java 21
- Parallel jobs: `unit-tests` (lint, unit tests, production build) and `e2e-tests` (built app against local Firebase emulators, no secrets)

### Deploy Workflow (`.github/workflows/deploy-to-github-pages.yml`)

- Triggers on: push to main
- Calls the test workflow and waits for both jobs to pass on the same commit before deploying; production deployments are serialized
- Builds with Vite and pushes the build to the `gh-pages` branch, which GitHub Pages serves at www.kanbanish.com
- This is the only deploy workflow; base path is always `/` (custom domain)

## npm Scripts

| Script | Command | Purpose |
|---|---|---|
| `dev` / `start` | `vite --port 3000` | Development server |
| `build` | `vite build` | Production build to `build/` |
| `preview` | `vite preview` | Preview production build |
| `test` | `vitest run` | Run tests once |
| `test:watch` | `vitest` | Tests in watch mode |
| `lint` | `eslint .` | Check lint errors |
| `lint:fix` | `eslint . --fix` | Auto-fix lint errors |
| `lint:check` | `eslint .` | Alias for lint |

## Known Issues & Technical Debt

1. **Firebase config comes from env vars** in `src/utils/firebase.js` (`VITE_FIREBASE_*`) and **throws if any are missing** — local `npm run dev` needs a `.env` (copy `.env.example`); deploy injects secrets. E2e supplies fixed local emulator config without secrets. The production project is "big-orca" on Firebase. (The web config values are public client config, shipped in the deployed bundle.)
2. **No TypeScript** — all files are `.jsx`. No type checking beyond ESLint.
3. **No routing library** — board ID is managed via query params manually.

## Working on This Codebase

### Adding a New Feature

1. If it needs new Firebase operations → add a new hook in `src/hooks/` or extend an existing one. Wire it into `BoardContext.jsx`.
2. If it only needs existing state → consume `useBoardContext()` directly in your component
3. If it's a new UI element → create component in `src/components/`, add corresponding CSS in `src/styles/components/`
4. If it needs workflow phase awareness → check `workflowUtils.js` for phase permissions
5. Add tests as `ComponentName.test.jsx` (components) or `hookName.test.js` (hooks) alongside the source
6. Run `npm run lint:fix && npm test && npm run build` before committing

### Adding a New Board Template

Templates are defined in `src/data/boardTemplates.js` as a `BOARD_TEMPLATES` array (default export). Each template has `{ id, name, description, columns, icon, tags }`, plus optional `shortName` (board title prefix) and `defaultSettings`. Without `defaultSettings`, the board mode is inferred from tags (`src/utils/templateUtils.js`). New boards are titled `<shortName or name> – <date>`. To add a template:
1. Add a new entry to the `BOARD_TEMPLATES` array in `src/data/boardTemplates.js`
2. The template is automatically available in the "All templates" picker and via `?template=<id>` URL param
3. The `id` field is the slug used in URLs (e.g., `lean-coffee` → `?template=lean-coffee`)

### Modifying the Firebase Schema

Firebase paths are referenced in the domain hooks (`usePresence`, `useVoting`, `useGroups`, etc.) and in `BoardContext.jsx` (for the main `onValue` listener). When changing the schema:
1. Update the `onValue` listener in `BoardContext.jsx` that reads the data
2. Update the write function(s) in the relevant hook that use `set()` / `remove()`
3. Ensure the data model section above is updated

### Testing Approach

- Mock `BoardContext` with a wrapper that provides test values
- Mock Firebase modules (`src/utils/firebase.js`)
- Use React Testing Library idioms: query by role/text, not implementation details
- Run `npm test` to verify

### Testing Gotchas

- **`window.location` replacement**: When replacing `window.location` in tests (`delete window.location; window.location = {...}`), also mock `window.history.pushState` as a no-op — jsdom throws `DOMException` when `pushState` is called with a replaced location object.
- **Firebase auth mocks**: When testing code that uses `auth.onAuthStateChanged`, the callback should fire asynchronously (`Promise.resolve().then(() => cb(...))`) to avoid `ReferenceError` from variables referenced before the return value is assigned.
- **Always run `npm run build`** in addition to tests — Vite's production build (Rollup) catches import/export errors that Vitest (with its more lenient module resolution) does not. For example, importing a symbol not exported by a module will pass tests but fail the build.
