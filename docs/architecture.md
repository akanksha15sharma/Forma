# Interface architecture

Forma separates the application shell from chat behavior. React Router selects the active conversation, Zustand holds working state backed by Dexie and IndexedDB, and reusable components render the interface.

```mermaid
flowchart TD
    App --> ErrorBoundary
    ErrorBoundary --> AppProviders
    AppProviders --> BrowserRouter
    BrowserRouter --> AppRoutes
    AppRoutes --> ChatStorageGate
    ChatStorageGate --> AppLayout
    AppLayout --> Sidebar
    Sidebar --> ConversationHistory
    AppLayout --> ModelSelector
    AppLayout --> ThemeControls[Theme controls]
    AppLayout --> Outlet
    Outlet --> ChatPage
    Outlet --> SettingsPage
    Outlet --> NotFoundPage
    ChatPage --> WelcomeScreen
    ChatPage --> MessageList
    ChatPage --> MessageComposer
```

## Component responsibilities

| Component             | Responsibility                                                               |
| --------------------- | ---------------------------------------------------------------------------- |
| `AppLayout`           | Desktop layout, mobile dialog lifecycle, model selection, and theme controls |
| `Sidebar`             | Branding, new chat, history, settings link, and collapsed navigation         |
| `ConversationHistory` | Search, active conversation links, and deletion                              |
| `WelcomeScreen`       | Introduction and suggested prompts                                           |
| `MessageComposer`     | Text input, automatic height, length validation, and keyboard submission     |
| `MessageList`         | User and assistant messages, progress, retry and connection notice           |
| `SettingsPage`        | Appearance preference and current connection/storage details                 |
| `Button`              | Shared button variants and Radix Slot composition                            |

The desktop sidebar changes width without unmounting the workspace. Mobile navigation uses a native modal dialog, which supplies focus containment, Escape handling, and an inert background in supporting browsers. The drawer closes after navigation and when the viewport becomes wide enough for the desktop sidebar.

## State ownership

| State                                      | Owner                                                                      | Lifetime                                 |
| ------------------------------------------ | -------------------------------------------------------------------------- | ---------------------------------------- |
| Page and active conversation ID            | React Router                                                               | Current URL                              |
| Conversations, selected models, and drafts | IndexedDB through `ChatRepository`; `useChatStore` mirrors committed state | Across reloads                           |
| Sidebar collapse and mobile drawer         | `useUiStore`                                                               | Current tab session                      |
| Theme preference                           | `useUiStore` and local storage                                             | Across reloads when storage is available |
| Search text                                | `ConversationHistory` component state                                      | Component lifetime                       |
| System color preference                    | `useTheme` media-query subscription                                        | Follows operating-system changes         |
| Remote metadata cache                      | TanStack Query configuration                                               | Account-accessible model catalog         |

The routes are `/`, `/chat/:conversationId`, and `/settings`. Unknown pages and conversation IDs show a recovery link. The storage gate hydrates the chat store before route lookup, so saved conversation URLs can be opened after a reload.

Drafts are keyed by conversation ID. The welcome screen uses the `new` draft key. Sending clears only the submitted draft in the message transaction; switching conversations preserves unfinished input. Each conversation retains its model preference.

IndexedDB is the durable source of truth. Zustand mirrors committed conversations and holds immediate draft input while it is being saved. See [conversation persistence](persistence.md) for the schema and transaction diagrams.

## Message workflow

```mermaid
sequenceDiagram
    actor User
    participant Welcome as WelcomeScreen
    participant Composer as MessageComposer
    participant Store as useChatStore
    participant Page as ChatPage
    participant Router as React Router
    participant History as ConversationHistory
    User->>Welcome: Choose a suggestion
    Welcome->>Store: Set new draft
    Store-->>Composer: Render draft and focus input
    User->>Composer: Send or press Enter
    Composer->>Page: Submit action
    Page->>Store: Validate and save message through Dexie
    Store-->>Page: Return committed conversation ID
    Page->>Router: Open conversation URL
    Store-->>History: Update history order and title
    Store-->>Composer: Clear submitted draft
    Page-->>User: Show message and connection notice
```

Shift + Enter inserts a newline. Enter during IME composition does not submit. Empty, whitespace-only, and oversized messages are rejected in both the UI and the store. Message text is rendered as text, preserving line breaks without interpreting HTML.

After saving the user message, a connected session starts the generation service. It validates the selected model against the account catalog, reserves an assistant attempt and streams the response. See the OpenRouter workflow below for checkpoints, cancellation and recovery.

## Appearance and motion

Semantic CSS variables define both themes. Tailwind exposes the tokens to shared components, while authored CSS handles the shell, composer, and responsive layouts. The four-petal brand mark and line icons are inline SVGs with no external asset requests.

The saved theme is applied before mounting React. `useSyncExternalStore` follows system color changes, and an effect updates the document theme and browser theme color. A denied storage write does not prevent theme changes during the session.

Transitions cover sidebar width, cards, focus states, and the mobile drawer. Reduced-motion preferences disable animation and smooth scrolling. The composer stays outside the scrolling message area, and its textarea grows to a bounded height.

## Checks

```mermaid
flowchart LR
    Change[Change a feature] --> Format[Formatting]
    Change --> Tests[Vitest interaction tests]
    Format --> Lint[Type-aware ESLint]
    Lint --> Types[TypeScript]
    Types --> Build[Vite production build]
    Tests --> Review[Review behavior and layout]
    Build --> Review
```

The interface tests exercise prompt selection, sending, history search and deletion, conversation switching, draft/model isolation, newlines, length limits, sidebar controls, mobile navigation, theme persistence, and missing routes. Store tests cover invalid submissions and message retention.

The tests cover the interface, database transactions, reload recovery, draft races, and query caching. See [conversation persistence](persistence.md) for the storage tests and [dependency security notes](dependencies.md) for the audit status. jsdom tests verify interactions, not actual responsive geometry, native browser focus behavior, or contrast. Browser screenshots could not be captured because the local browser process was denied required socket operations.

## Interview notes

- **Why two Zustand stores?** Navigation and appearance have different lifecycles from the working chat snapshot. Components subscribe to the smallest relevant slice, so typing a message does not rerender the whole shell.
- **Why keep the conversation ID in the URL?** It supports navigation and browser history while keeping a single owner for the active selection. The hydration gate restores the stored conversation before route lookup.
- **Why keep the Query client factory?** Provider model metadata needs async caching, and tests need independent clients. Credentials remain in the private client rather than the query cache.
- **Why validate in both the composer and store?** Disabled controls guide the user; store validation protects actions triggered through other components or keyboard paths.
- **Where will streaming belong?** A chat service will own requests, cancellation, and partial output. Components will render its state; durable messages will continue to be written through IndexedDB repositories.

## AI responses

See [OpenRouter integration](openrouter.md) for the client, stream lifecycle, credential handling and response persistence diagrams. Model choices now come from the connected OpenRouter account rather than a static catalog.
