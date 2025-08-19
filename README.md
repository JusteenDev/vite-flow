## Flow Vite Plugin

A small Vite plugin that generates a lightweight trace (dependency/flow graph) from a project's `src/` files, serves it over a simple REST API, and broadcasts updates over Socket.IO for live UIs.

This repository includes the plugin implementation at `flow/index.js` and a companion UI (built with Vite) under `flow/ui` that can be served from the plugin.

## What it does

- Scans the project's `src/` directory and builds a minimal trace object: a list of `steps` with `id`, `label`, and `next` targets.
- Watches the `src/` directory for changes and regenerates the trace automatically.
- Exposes a simple HTTP endpoint: `GET /api/trace` which returns the latest trace JSON.
- Publishes live updates via Socket.IO on the path `/__flow/socket.io` using the event `flow:traceUpdate`.
- Serves a static UI from `flow/ui/dist` at the URL prefix `/__flow/` (if `ui/dist` exists).
- Logs a helpful message with the UI URL once the dev server is listening.

## Contract

- Input: a Vite dev server running with a project that has a `src/` directory.
- Output: an in-memory `trace` object and real-time updates sent to connected Socket.IO clients. Also available via `GET /api/trace`.
- Error modes: when trace generation fails the API will return an object like `{ error: "Failed to generate trace" }` and the plugin logs the underlying error.

## Supported file types

- JavaScript and TypeScript source files with extensions: `.js`, `.jsx`, `.ts`, `.tsx`.
- Only static import statements are parsed (simple regex). Imports that start with `.` (relative imports) are resolved against the `src/` directory.

## Installation / usage

The plugin is a local module in this repo. In your Vite config import and add it to the `plugins` array.

Example (`vite.config.js`):

```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import flowPlugin from "./flow/index.js"; // adjust path as required

export default defineConfig({
  plugins: [react(), flowPlugin()],
});
```

Notes:

- The plugin uses `server.httpServer` and Vite's `configureServer` hook, so it runs in dev mode.
- The plugin determines the project root from Vite's resolved `config.root`.

## API & Socket events

- REST: `GET /api/trace` — returns the latest trace JSON (Content-Type: `application/json`).
- Socket.IO: connect to the server with the Socket.IO client using path `/__flow/socket.io` and listen for `flow:traceUpdate` messages.

Client example (browser):

```js
// fetch the current trace
fetch("/api/trace")
  .then((r) => r.json())
  .then((trace) => console.log(trace));

// live updates using socket.io-client
import { io } from "socket.io-client";
const socket = io({ path: "/__flow/socket.io" });
socket.on("flow:traceUpdate", (trace) => console.log("trace update", trace));
```

If your UI runs in a separate Vite dev server (see `flow/ui/vite.config.js`), the repo includes a sample proxy config to forward `/api` and websocket paths to the main server.

## Serving the UI

The plugin will serve a built UI (if present) from `flow/ui/dist` at the route prefix `/__flow/`.

Workflow to build and serve the UI from this repo:

1. Build the UI in `flow/ui` (for example `npm run build` inside `flow/ui`).
2. Ensure `flow/ui/dist` exists and contains the built app.
3. Start Vite for the project that uses the plugin — the plugin will mount the UI automatically.

Example log message produced when the dev server is listening:

```
[flow] flow UI is available at http://localhost:5173/__flow/
```

## Development notes & implementation details

- The trace generator walks `src/` recursively and adds a node for each JS/TS file. It parses import statements with a regex and resolves relative imports, trying extensions `.js`,`.jsx`,`.ts`,`.tsx` when necessary.
- Trace shape (example):

```json
{
  "updated": "2025-08-19T...",
  "steps": [
    { "id": "App.jsx", "label": "App.jsx", "next": ["components/Button.jsx"] },
    ...
  ]
}
```

- The plugin uses `fs.watch(..., { recursive: true })` to detect file changes and regenerate the trace. This is simple and fast for dev but may have OS differences; consider using chokidar for more robust file watching if needed.
- Socket.IO is initialized on the dev server's underlying HTTP server and configured with path `/__flow/socket.io`. For local dev the plugin currently allows all CORS origins — this is intentional for development but should be tightened for production.

## Limitations and TODOs

- Import parsing is based on a lightweight regex and does not handle dynamic imports, template strings, conditional import logic, or bundler alias resolution.
- Currently there are no plugin options (e.g., custom `watchPath`, `uiDistPath`, or CORS settings). If you need customization, add an options object to the exported function and wire it into the internals.
- `fs.watch` recursive behavior varies across platforms; switching to `chokidar` would improve robustness.

## Troubleshooting

- If `GET /api/trace` returns `{ error: 'Failed to generate trace' }`, check the server logs for the underlying parse error.
- If the UI at `/__flow/` 404s, confirm you built the UI and `flow/ui/dist` exists.
- If real-time updates don't arrive, make sure the Socket.IO client is connecting to the correct path (`/__flow/socket.io`) and that your dev server's port matches the client.

## Security

- The plugin is intended for development use. It enables permissive CORS for Socket.IO and serves static files from a local `ui/dist`. Do not expose this server publicly without hardening authentication, CORS, and origin restrictions.

## License

MIT-style permission is assumed for the example code in this repo. Adapt as needed.
