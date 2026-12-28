# DuoPaint MCP

Run this optional bridge on the computer hosting DuoPaint. It uses standard input and output and connects to the running app over loopback. It opens no new network listener. The other devices keep using their regular DuoPaint links.

## Setup

Use the source checkout with Node.js 22.12 or newer recommended. Install the main app as described in the [project README](../README.md). From the project root, run these commands once in PowerShell.

```powershell
npm.cmd ci --prefix ./mcp
codex mcp add duopaint -- (Get-Command node.exe).Source (Resolve-Path ./mcp/server.mjs).Path
codex mcp get duopaint
```

For another stdio MCP client, choose the absolute path to Node as the command and pass the absolute path to `mcp/server.mjs` as a single argument. If the host uses a different port or data directory, set `DUOPAINT_PORT` or `PAINT_DATA` in the MCP client's environment to match the host.

Start DuoPaint normally, then open a fresh chat with the MCP client. Restart the client if the tools are missing. Try asking “Use DuoPaint to create a new canvas named Garden, draw a sunflower in the center, then show me the result.”

## Tools

| Tool | Purpose |
| --- | --- |
| `list_canvases` | Get tab names, IDs, archive flags and the default open tab. |
| `get_canvas` | Return a PNG of committed artwork with world coordinates. Request a region for a close-up and choose a background color for contrast. |
| `create_canvas` | Create a shared tab without switching the human participants away from theirs. |
| `draw` | Add up to 100 marks per call. Brush points accept optional pressure. Lines use endpoints. Rectangles and ellipses use opposite corners and optional fill. |
| `add_text` | Place a label as a transparent PNG. |
| `change_history` | Undo or redo AI edits on one tab. All MCP clients on this host share one AI history. Each mark or label is one step. |

Use an explicit open canvas ID for edits. World coordinates increase to the right and down. The blank view centers on (0, 0). A batch is applied in order. If a call is interrupted, check the canvas before retrying.

## Access and testing

Only connect a trusted client. It can read artwork on any open tab and add shared edits without participant approval. Canvas names and previews returned to the assistant may be sent to its model provider. The tools do not expose the room key, clipboard, participant management, file browsing, or clear-board controls. Remove the Codex registration with `codex mcp remove duopaint`.

Run `node mcp/test.mjs` from the project root with the main development dependencies and Edge on Windows or Playwright Chromium elsewhere. The test uses an isolated server, temporary drawings and a simulated clipboard.
