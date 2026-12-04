# OpenRouter integration

Forma calls OpenRouter directly from the browser. Connect a user-owned key in Settings, choose an account-accessible text model, and send a message. The account pays for inference. A reload preserves chats but requires reconnecting the key.

## Responsibilities

| Layer               | Responsibility                                                                  |
| ------------------- | ------------------------------------------------------------------------------- |
| Connection settings | Password input, connection state, disconnect                                    |
| OpenRouter client   | Private in-memory credential, fixed HTTPS endpoints, timeouts, cancellation     |
| TanStack Query      | Account model metadata, loading and refresh; cache isolated by connection epoch |
| Zustand             | Renderable chat snapshots, drafts and generation progress                       |
| Generation service  | Context selection, stream buffering, checkpoints, stop and explicit retry       |
| Dexie repository    | Transactional message ordering, response status and generation leases           |

```mermaid
flowchart LR
  Settings -->|candidate key| Client[Private client closure]
  Client -->|GET /key| OpenRouter
  Client -->|GET /models/user| OpenRouter
  Client -->|model metadata| Query[TanStack Query]
  Query --> Selector[Model selector]
  Selector --> Store[Zustand]
  Store <--> Repository[Dexie repository]
  Repository <--> DB[(IndexedDB)]
```

The credential has no public getter and is absent from Zustand, query keys, IndexedDB, localStorage and environment variables. The password field clears before validation completes. Disconnect clears the credential and catalog, invalidates the connection epoch and aborts pending requests. Old responses cannot restore a disconnected session. Provider error bodies are never displayed or saved; errors use controlled local messages.

An authenticated browser must hold the key while it is used. Browser extensions, developer tools and injected scripts can inspect that session. Deploy over HTTPS with trusted assets and appropriate content security policy. There is no custom backend or application account synchronization.

## Send, stream and save

```mermaid
sequenceDiagram
  participant UI as Chat UI
  participant Store as Zustand
  participant Service as Generation service
  participant DB as Dexie / IndexedDB
  participant API as OpenRouter
  UI->>Store: Submit draft
  Store->>DB: Save user message and clear draft
  UI->>Service: Start response
  Service->>DB: Reserve assistant message and expiring lease
  Service->>API: POST /chat/completions (stream: true)
  loop SSE chunks
    API-->>Service: Text deltas
    Service-->>UI: Buffered progress
    Service->>DB: Partial checkpoints and lease heartbeat
  end
  API-->>Service: Finish and [DONE]
  Service->>DB: Save complete response; release lease
  Service->>Store: Refresh committed snapshot
```

The parser handles split UTF-8, CRLF, SSE comments, multiline data, usage frames and errors inside successful HTTP streams. A truncated stream is a failure, not a completed answer. Assistant messages render through React Markdown components; provider-controlled HTML is never executed. User messages remain plain text.

The service buffers UI updates for 32 ms and coalesces changed-content checkpoints at 250 ms. A 10-second heartbeat renews a 45-second lease. Responses have a 45-second idle timeout and five-minute total limit. A transactional lease prevents simultaneous requests for the same conversation across tabs; one response runs per page.

Context includes the latest user message and whole earlier completed turns. Failed attempts are excluded. A conservative UTF-8 byte estimate reserves output space; older turns are omitted when necessary and the message shows that omission. This estimate is not a provider tokenizer. An oversized latest message is rejected before inference.

## Stop, retry and reload

```mermaid
stateDiagram-v2
  [*] --> streaming: Reserve assistant attempt
  streaming --> complete: Valid completed stream
  streaming --> stopped: User stop or disconnect
  streaming --> error: Provider, protocol or network failure
  streaming --> interrupted: Lease expires after lost page
  stopped --> streaming: Explicit retry creates new attempt
  error --> streaming: Explicit retry creates new attempt
  interrupted --> streaming: Explicit retry creates new attempt
```

Stop aborts the browser request and retains partial text. Provider cancellation and billing depend on the upstream provider. Retry preserves the failed attempt and creates another assistant attempt for the same user message; it does not duplicate that user message. Paid inference never retries automatically. Model metadata can be refreshed independently.

If the final local save fails, the current buffer remains in memory and **Retry saving response** retries storage without another AI call. Closing the page can lose unsaved text. Checkpoints preserve the last successful partial save. Deleted conversations cannot be recreated by late stream writes.

On reload, schema version 2 migrates earlier messages to completed user messages. Expired streaming leases become interrupted responses. Live leases are left alone; a visible remote stream is checked every five seconds so a crashed page becomes recoverable after its lease expires. Normal focus and visibility refreshes also reconcile persisted state.

## Development workflow

Use `npm run dev`, connect a key through Settings, then select a model. Never put credentials in source files or Vite environment variables. Tests use synthetic credentials and mocked HTTP/SSE responses; they do not spend account credits.

Run `npm run check` and `npm run test:coverage` before publishing. Tests cover connection cancellation, sanitized errors, model filtering, fragmented streaming, timeouts, stop, retry, checkpoint persistence, storage failure, deletion, competing leases, migration and Settings integration. A real account smoke test is still needed to validate current provider availability, CORS and billing behavior in the deployment environment.

For an interview, explain the boundaries first: React renders, Zustand coordinates local UI state, TanStack Query owns remote model metadata, the client owns the ephemeral credential, and Dexie owns durable chat data. The generation service bridges an unreliable network stream and transactional local storage without coupling either to React component lifetimes.

API references: [streaming](https://openrouter.ai/docs/api_reference/streaming), [errors](https://openrouter.ai/docs/api_reference/errors-and-debugging), and [account-filtered models](https://openrouter.ai/docs/api/api-reference/models/list-models-filtered-by-user-provider-preferences-privacy-settings-and-guardrails).

## Message interaction workflow

Assistant responses support headings, emphasis, strikethrough, inline code, fenced code, lists, task lists, quotes, tables and links. `MarkdownMessage` builds React elements; `CodeBlock` highlights common language tokens and provides a source-code copy button. `CopyButton` copies the original message Markdown or code, with accessible success and failure feedback. Remote images become links rather than automatic network requests, and link protocols are limited to HTTP, HTTPS and mailto.

The renderer is a dependency-free chat Markdown subset, not a complete CommonMark implementation. npm registry DNS failure prevented installing the planned Markdown packages. Nested parsing has a depth limit; responses over 150,000 characters render as plain text, inline sections over 50,000 characters skip formatting, and code blocks over 30,000 characters skip token highlighting. These limits preserve readable, copyable content while bounding rendering work. Unknown languages also remain plain code. HTML is always escaped, including inside code fences. Unfinished fences render during streaming.

```mermaid
flowchart TD
  Stream[Streamed source text] --> Markdown[MarkdownMessage]
  Markdown --> Code[CodeBlock and copy source]
  Markdown --> Text[Formatted React elements]
  User[User message] --> Edit[Inline edit and replacement notice]
  Edit --> Transaction[Validate lease, replace prompt, remove later turns, reserve assistant]
  Transaction --> Request[OpenRouter stream]
  Regenerate[Regenerate latest response] --> Attempt[Reserve another assistant attempt]
  Attempt --> Request
  Request --> Save[Checkpoints and final IndexedDB save]
```

**Edit and resend** is available for any saved user message while connected and idle. Its form warns that later messages will be removed. Validation, editing, truncation and response reservation happen in one IndexedDB transaction: if any write fails, the original conversation remains intact and no inference request starts. The composer draft is independent and remains unchanged. The editor retains unsaved changes if connection or model preparation fails.

**Regenerate response** is available on the latest completed reply. It preserves earlier attempts and sends the same latest user prompt again, with the currently selected model. Future turns use the newest successful response for each earlier user prompt. Retry remains available for failed or stopped attempts. These actions are explicit because they can consume account credits.

`useStreamScroll` follows buffered response updates while the reader is within 96 pixels of the bottom. Scrolling up pauses following; **Jump to latest** resumes it. Switching conversations remounts the thread and starts at its latest message. Scrolling uses immediate positioning during streaming so repeated smooth animations do not queue or compete with the reader. Tables and code scroll horizontally on narrow screens, and code blocks have a bounded vertical viewport.

## Model choice and pricing

The searchable picker uses the account-filtered catalog. Search matches model names and provider IDs; All, Free and Paid filters combine with the search. The dialog supports arrow keys, Enter, Escape and focus restoration, and closes on disconnect or generation start.

OpenRouter prompt and completion rates are per token. Forma displays them as USD per million input/output tokens and lists nonzero request or reasoning rates separately. Omitted or null optional request/reasoning fees mean no separate fee. Required input/output prices remain unknown when absent, except for official `:free` catalog entries and `openrouter/free`, whose documented free rates can fill missing prices. Explicit positive charges remain Paid, while malformed values and dynamic negative rates remain unknown. Mixed image/audio output models are excluded because Forma renders text responses.

A chat without a selected model receives an available free model from this catalog, preferring `openrouter/free`, then official `:free` variants, then other zero-rate models. Forma never invents a variant ID or bypasses the account-filtered catalog. Default assignment is conditional and transactional, so it cannot replace a manual selection made concurrently. Existing conversation choices and saved preferences are retained. If no verified free model is available, the picker explains that a model must be selected; generation does not fall back to a paid model automatically. Paid selections show the credit requirement and a link to manage credits. HTTP 402 responses explain account and key spending limits and suggest an explicit free-model retry without making another inference request automatically.

Model prices are listed metadata, not a guaranteed invoice or a balance check. Account restrictions, rate limits and provider routing can still affect availability and final charges. See [OpenRouter model metadata](https://openrouter.ai/docs/api/api-reference/models/list-models-filtered-by-user-provider-preferences-privacy-settings-and-guardrails) and [pricing](https://openrouter.ai/pricing).

The public catalog inspected on 2026-12-04 includes `openrouter/free`, `recursive/flint-v1.1:free` and the alias `~recursive/flint-latest:free`, all with only `prompt` and `completion` in their pricing objects. Regression fixtures preserve those selected response fields. Optional fee omission must not hide these entries, and alias IDs beginning with `~` are valid model choices. This validates catalog handling; authenticated inference still requires a user-owned key.
