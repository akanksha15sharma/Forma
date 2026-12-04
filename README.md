# Forma

A frontend-only AI workspace with streamed OpenRouter responses and chat history saved on your device.

Built with React, TypeScript, Vite, Tailwind CSS, shadcn-style UI components, Zustand, TanStack Query, React Router, and Dexie.

## Development

Use Node 22.12 or later within Node 22; `.nvmrc` pins the development version.

```bash
npm ci
npm run dev
```

Connect your own OpenRouter key in **Settings**, start with an available free model, or choose another model from the searchable picker. Paid models use your OpenRouter credits; free models have account and rate limits. Keys stay in memory and must be reconnected after a reload. Conversations and drafts stay in this browser profile; they are not synced across devices or deployment domains.

## Features

- Searchable model picker with Free/Paid filters and USD pricing from OpenRouter.
- Streaming replies with stop, retry, regeneration, and edit-and-resend.
- Local conversation history with rename, pin, search, and confirmed deletion.
- Markdown replies, highlighted code, and message/code copying.
- Responsive navigation, scroll following, and light, dark, and system themes.

## Checks

```bash
npm run check
npm run test:coverage
```

Checks cover formatting, lint, tests, TypeScript, and the production build. Integration tests use mocked OpenRouter streams and an IndexedDB test implementation. They do not replace live API or browser verification.

## Vercel deployment

Import the repository into Vercel with the project root set to this folder. `vercel.json` configures the Vite build, `npm ci`, the `dist` output, response headers, and the SPA rewrite required for direct chat and Settings links. The package engine selects Node 22.

No API key or other environment variable is required. Do not add personal keys to Vercel or `VITE_*` variables; connect them through the app instead. See [Vercel's Vite guide](https://vercel.com/docs/frameworks/frontend/vite).

Before promoting a preview to production:

1. Connect a key, send a short prompt, confirm incremental text, then stop and retry a response.
2. Select a second model and confirm the next reply uses it. Refresh a saved chat and verify messages, drafts, and the selected model survive while the key connection resets.
3. Check the drawer, composer, code blocks, and Settings at phone and desktop widths in both themes.
4. Open `/settings` and a saved `/chat/:conversationId` directly, refresh them, and check for asset or console errors.

Architecture and interview notes: [application](docs/architecture.md), [persistence](docs/persistence.md), and [OpenRouter workflow](docs/openrouter.md).

The shared Button is adapted from shadcn patterns using Radix Slot and class-variance-authority. Dependencies retain their own licenses.
