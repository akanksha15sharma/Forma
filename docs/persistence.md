# Conversation persistence

IndexedDB is the durable source of truth. Dexie owns database access, and the Zustand chat store exposes a working snapshot to React. Conversation mutations commit before the store publishes them. Draft input updates immediately and is saved through the same ordered queue.

```mermaid
flowchart LR
    Controls[Chat controls] --> Actions[Zustand actions]
    Actions --> Queue[Ordered save queue]
    Queue --> Repository[ChatRepository]
    Repository --> Dexie
    Dexie --> Database[(IndexedDB)]
    Database --> Snapshot[Committed snapshot]
    Snapshot --> Zustand[Zustand chat state]
    Zustand --> Controls
    Controls --> Draft[Immediate draft state]
    Draft --> Queue
```

## Files

| File                                                  | Responsibility                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------- |
| `src/lib/db/database.ts`                              | Database name, version, tables, and record types                 |
| `src/lib/db/chat-repository.ts`                       | Transactions, validation, ordering, and snapshot reads           |
| `src/features/chat/chat-store.ts`                     | Hydration, save queue, pending drafts, and error state           |
| `src/features/chat/components/chat-storage-gate.tsx`  | Startup loading/retry, tab refresh, and unsaved-write protection |
| `src/features/chat/components/storage-status.tsx`     | Visible write failures and draft retry                           |
| `src/features/chat/selectors/search-conversations.ts` | Case-insensitive title and message search                        |

## Schema

The initial database version is 1. Conversations and messages are separate so a draft or title change does not rewrite message history.

```mermaid
erDiagram
    CONVERSATIONS ||--o{ MESSAGES : contains
    CONVERSATIONS ||--o| DRAFTS : has
    CONVERSATIONS {
        string id PK
        string title
        string modelId
        boolean pinned
        boolean titleEdited
        number messageCount
        number activityOrder
        number createdAt
        number updatedAt
    }
    MESSAGES {
        string id PK
        string conversationId FK
        number position
        string content
        number createdAt
    }
    DRAFTS {
        string id PK
        string content
        number updatedAt
    }
    PREFERENCES {
        string id PK
        string preferredModelId
        number revision
    }
```

Message records have an index on `conversationId` for cascade deletion and a compound index on conversation and position. The position preserves message order even when timestamps match. Foreign keys in the diagram describe relationships; the repository enforces them through transactions.

The `new` draft belongs to the welcome screen and has no conversation yet. Clicking **New chat** creates a stored empty conversation with its own draft key, preserving any unfinished welcome-screen draft.

Preferences use the single `chat` record. Its revision increments within every write transaction. Conversation activity order copies that revision only when a chat is created or receives a message, giving stable recency ordering without relying on the device clock. Pinned conversations sort first.

## Startup and reload

```mermaid
sequenceDiagram
    participant Page as AppRoutes
    participant Gate as ChatStorageGate
    participant Store as Zustand store
    participant Repo as ChatRepository
    participant DB as IndexedDB
    Page->>Gate: Mount at the current URL
    Gate->>Store: Hydrate once
    Store->>Repo: Read snapshot
    Repo->>DB: Read conversations, messages, drafts, preferences
    DB-->>Store: Consistent snapshot
    Store-->>Gate: Ready
    Gate-->>Page: Render the requested conversation
```

The gate waits for hydration before route lookup, so a saved conversation URL does not briefly show a missing-page screen. Opening the database unsuccessfully shows a retry screen; it never clears data or silently switches to temporary storage.

Tab focus and visibility changes refresh the snapshot. Concurrent appends read current records inside IndexedDB transactions rather than writing an old in-memory conversation over newer messages. Draft edits to the same conversation in separate tabs use the last committed write.

## Writes and draft safety

Sending writes the message, updates conversation details, and removes the submitted draft in one transaction. Deleting removes the conversation, messages, and draft together. An error rolls back the transaction. This follows [Dexie's transaction model](<https://dexie.org/docs/Dexie/Dexie.transaction()>).

Drafts save on each change without a debounce timer. Typing remains immediate in Zustand. Each pending draft has a local version, so completing an older write or reading a snapshot cannot replace newer input. Draft saves update only the draft record; they do not reload all message history on every keystroke.

The composer reports saving and unsaved-draft states. Failed draft writes retain their text in memory and offer retry. Leaving the page while writes remain pending activates the browser's unsaved-change protection. As with any asynchronous storage, a forced process termination can interrupt an uncommitted write.

If a write commits but refreshing the UI fails, the store reports a read-recovery error rather than claiming that the write failed. Retrying hydration recovers the saved conversation without creating a duplicate.

Custom titles survive the first message and subsequent messages. Rename accepts 1–80 characters after whitespace normalization. Pinning and renaming preserve message recency; sending updates it. Search scans hydrated titles and message text, normalizes Unicode, and ignores case. The search query itself is temporary interface state.

## Storage scope

Data stays in this browser profile on this origin. It is not account synchronization or a backup. Clearing site data, private browsing restrictions, or browser eviction can remove it. Theme preference remains in local storage; chat data uses IndexedDB.

## Tests and verification

Repository tests cover empty chat creation, custom titles, pin order, persisted search, cascade deletion, transaction rollback, and concurrent appends. Store tests cover hydration, model preferences, duplicate submission prevention, newer drafts during a send, failed writes, and recovery. Route tests include a database close/reopen and component remount with a saved URL, draft, title, and pin.

The test environment uses `fake-indexeddb` with real Dexie transactions. The suite covers the interface, query cache, and persistence layer. Schema version 2 adds assistant roles, response states and expiring generation leases; see [OpenRouter persistence](openrouter.md) for checkpoint and interruption recovery. See [toolchain migration and security status](dependencies.md) for the installed runner version and remaining audit findings.

```bash
npm install
npm run check
npm run test:coverage
```
