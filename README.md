# DuoPaint

A shared drawing canvas hosted on Windows or macOS. Browsers can draw simultaneously with independent tools, zoom, and pan. All fonts, icons, code, and QR generation are local.

![DuoPaint on desktop with a shared lighthouse drawing, an iPad cursor, three canvas tabs and the Images panel](docs/media/desktop.png)

## Quick start from source

Install Node.js 20.12 or newer on the computer that will host your board. In a terminal, run

```sh
git clone https://github.com/Sergan4ik/DuoPaint.git
cd DuoPaint
npm ci
npm start
```

Open [DuoPaint](http://127.0.0.1:4317/) on the host. Choose **Connect**, scan the QR code on a second device on the same trusted Wi-Fi, then approve it in **Participants**. Keep the terminal open while drawing. Press Ctrl+C to stop the server.

The host's **Images** panel automatically collects new clipboard images while the local page is connected. Turn off **Auto-capture** in that panel to pause it. Other devices see an image only after you place it on the canvas.

After `npm ci`, you can also use the Windows or Mac launchers below. To make the standalone Mac ZIP, see [Development](#development).

## Connect an AI assistant

The optional [DuoPaint MCP server](mcp/README.md) lets a local MCP client such as Codex inspect a canvas, draw, add labels and manage its own edits. Start DuoPaint on the same computer before using the tools.

## Use a Mac

**Join an existing board.** On the host, choose **Connect** and copy the address. Open that address in Safari or Chrome on the Mac, then approve the Mac in **Participants** on the host. No installation is needed for guests.

**Host a new board.** Extract the whole DuoPaint-macOS.zip folder. Double-click **Start DuoPaint.command**. It opens your browser and leaves the server running when you close Terminal. Use **Stop DuoPaint.command** to stop it. The ZIP includes the runtime for both Apple Silicon and Intel. Keep the two commands together with their app folder.

The launch scripts are unsigned. From Terminal in the extracted DuoPaint folder you can also run `/bin/bash "Start DuoPaint.command"` or `/bin/bash "Stop DuoPaint.command"`. If macOS asks for local network access, allow it for the host to accept connections from your other devices.

Each host has its own drawings. Mac data lives in `~/Library/Application Support/DuoPaint/`. Replacing the extracted folder keeps your boards. To transfer an existing Windows board, stop both servers and copy only `data/board.jsonl` to that Mac data folder. Back up any existing destination journal first. The hosts do not automatically mirror each other.

**Mac controls.** Use two fingers to pan the canvas and pinch to zoom. With a mouse, hold Option while scrolling to zoom. Use ⌘+ and ⌘− to zoom, ⌘0 to fit, ⌘Z to undo, ⇧⌘Z to redo, ⌘S to export, ⌘C to copy, ⌘D to duplicate and ⌘V to paste.

## Open the board on Windows

1. Double-click **Start DuoPaint.cmd**. The browser opens at http://127.0.0.1:4317/. The server stays running when you close the tab.
2. Connect the iPad to the same home network as the PC. A wired PC works with a Wi-Fi tablet.
3. On the PC, choose **Connect**, then scan the QR code with the iPad Camera. Open it in Safari or launch the saved Home Screen shortcut. In **Participants** on the PC, match the four characters shown on the iPad and choose **Approve**. The online counter opens this panel at any time.
4. Double-click **Stop DuoPaint.cmd** when finished. After restarting Windows, run **Start DuoPaint.cmd** again.

New browsers need approval before seeing any drawings. The host can decline a request or remove a connected device to revoke its access. Each browser remembers its own approval across restarts. A Home Screen app may need approval separately from Safari. If the PC address stays the same, the plain LAN URL works without an invite fragment. Use a trusted network because local HTTP is unencrypted. To revoke all approvals, stop DuoPaint, move data/approved.json out of the folder and start again.

## Draw together

Open the same canvas tab on two devices. Each person can choose a brush and color, and both can see each other's strokes as they draw.

![Two simultaneous cursors draw gulls above the lighthouse and yellow rays around the sun](docs/media/draw-together.gif)

### Follow a participant

Tap the online count, then **Follow** beside the host or any connected participant. Your view tracks their active tab, pan and zoom. The visible area fits your screen even if the aspect ratios differ. Only the DuoPaint canvas is shared.

You can keep drawing. If the other person moves or changes tabs during your stroke, your view catches up when you lift the pen. Tap the **Following** badge, press Escape, pan, zoom or select a different tab to stop. Following ends on disconnect.

## Shared canvas tabs

- Tap **+** at the top to create a canvas. Its tab appears on all devices. A green dot marks a tab another device is viewing. Scroll the tab strip sideways for more canvases.
- Tap a tab to switch on this device. Choose the same tab on both devices to draw together. A newly connected device starts on the desktop’s current tab. Each browser tab remembers its selection on reload and keeps its own pan and zoom while switching.
- Tap the active tab or the down arrow to rename or archive it. Names and archives are shared. Archiving takes everyone viewing that canvas to another open tab. Restore it from the same menu, including its undo history. One tab always stays open.
- Drawings, clear, undo, redo and PNG exports are separate for each canvas. Approved participants have access to every canvas, including archived ones. The original drawing is in **Canvas 1**.

## Image history

Open **Images** on the right. Click a thumbnail to paste into the active canvas, then move or resize it and choose **Place**. Escape cancels. Use **×** on a thumbnail to remove it, or **Clear** to empty the panel. On narrow screens the images button opens the panel.

![A sailboat from the Images panel is resized with a corner handle, moved onto the water and placed on the shared canvas](docs/media/place-image.gif)

On the computer hosting DuoPaint, **Auto-capture** listens for new clipboard images while the local DuoPaint page is connected, even in the background. Use **Win + Shift + S** on Windows or **Control + Shift + Command + 4** on Mac. Screenshots saved only as files can be imported with the image button. Turn off **Auto-capture** to pause listening. Hiding the panel keeps it running.

Each browser tab keeps up to 20 recent images (32 MiB) across all its canvases. Refreshing or closing that browser tab clears its list. Only placed images enter the shared drawing. Guests, including iPad users, see images they paste into DuoPaint and selections they copy there. They never receive the host clipboard feed.

## Draw

<p align="center">
  <img src="docs/media/phone.png" width="31%" alt="Phone layout with the four drawing tools and swipeable color palette">
  <img src="docs/media/tools.png" width="31%" alt="More tools open on a phone, showing shapes, color tools and image actions">
  <img src="docs/media/night.png" width="31%" alt="Night theme with separate outline and fill controls for drawing shapes">
</p>

- Tap the expand icon at the top right or press **V** to hide the controls. The canvas stays in place. Use the same button again or press Escape to bring the controls back.
- On a phone, the left toolbar keeps Brush, Chisel marker, Eraser, Select objects and Select area within reach. Tap **More tools** (three dots) for shapes, Fill, Picker, Pan, Import, Paste and Clear. When one of these tools is selected, its icon replaces the dots. Tap it to reopen the menu.
- Swipe the color row sideways to see every swatch. Drag the size slider to see the brush width in pixels. Selection actions take the place of the palette until you place or dismiss the selection.
- Tap the moon or sun beside Undo and Redo or press **N**. The host sets the default theme for every canvas and the server remembers it after restarting. Guests follow automatically. On a guest device, choosing a different theme changes only that browser. To resume syncing, open **Participants** and check **Match host theme**, or switch back to the host’s current theme. Drawing and PNG colors stay the same.
- Choose **Rectangle** or **Ellipse**, then pick a style above the palette. **Outline** draws a border. **Solid** fills with the current color. **Both** uses the palette for the border and the **Fill** swatch for the interior. Set the border width with the size slider.

- Draw with a mouse, finger, S Pen or Apple Pencil. Pressure varies line width on supported pens. Pen-only mode turns on when the pen is first detected unless you already made a choice. Tap the crossed-out touchpad beside zoom to toggle it. In this mode a single touch on the canvas is ignored. Use two fingers to navigate or select the hand tool to pan with one.
- On the Galaxy S26 Ultra, open the PC’s Connect link in Samsung Internet or Chrome and approve the phone on the PC. Hover for a tip preview, draw with pressure, or tilt the chisel marker. Hold the S Pen button while touching the canvas to erase temporarily. Releasing it restores the brush. If Android handles the button itself or the browser omits hover events, use the eraser in the toolbar. No Bluetooth pairing is needed.
- Select the second tool, **Chisel marker**, for a flat tip. Tilt changes its shape and direction. If the browser reports barrel rotation, rolling the Pencil Pro sets the tip angle instead. Hover previews the full-size tip where supported. The regular brush stays round.
- On iPad, [set up Apple Pencil Pro squeeze to undo](#undo-with-apple-pencil-pro).
- Pinch with two fingers to zoom and pan. On desktop use the wheel to zoom, or hold Space and drag to pan. The corner-frame button fits the whole drawing into view.
- Use the rainbow circle for a custom color. The paint bucket fills enclosed regions. The dotted background is a drawing guide.
- Copy an image or screenshot and press **Ctrl+V** or **⌘V** on the canvas. You can also use the clipboard button below the image button. On iPad or when direct clipboard access is unavailable, touch and hold inside the box and choose **Paste**. Copy the picture itself using **Copy Image**. Web links alone are ignored.
- A pasted image starts selected in the center of your view. Drag inside the rectangle to move it. Corner handles keep its proportions. Side handles stretch one axis. **Place** or Enter shares it with everyone as one undoable edit. **Erase**, ×, or Escape discards the preview without affecting the drawing underneath.
- While the image is selected, **Copy** copies just the image. **Duplicate** places the current image and leaves a new copy selected. The image button and drag and drop still import directly. Raster imports are limited to 2048 pixels per side and 8 MiB after PNG encoding as a data URL.
- **Export** downloads the whole drawing on white without the grid or cursors. The PNG is cropped to the drawing bounds plus a margin, up to 4096 pixels per side and 12 megapixels.
- Each browser profile has its own undo history. Clear affects everyone, and the browser that cleared can undo it. Wait for the green dot before drawing. An interrupted stroke may be lost when a connection drops.

| Keys | Action |
| --- | --- |
| B, M, E, F, I | Brush, chisel marker, eraser, fill, color picker |
| L, R, O | Line, rectangle, ellipse |
| H, 0 | Pan tool, fit drawing |
| A, S | Select and move objects, select an area |
| Ctrl+G, Ctrl+Shift+G | Group, ungroup (use ⌘ on Apple devices) |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |
| Ctrl+S | Export PNG |
| Ctrl+V or ⌘V | Paste image |

## Undo with Apple Pencil Pro

Safari doesn't send the barrel squeeze directly to the canvas. Set up an [iPad shortcut](https://support.apple.com/guide/shortcuts/run-shortcuts-with-apple-pencil-pro-apdbe445a3a2/ios) once for the browser or Home Screen app you draw in.

1. On the approved iPad, tap the online count to open **Participants**. Expand **Apple Pencil Pro · Squeeze to undo** and tap **Copy shortcut URL**. If the address stays visible, copy it manually.
2. In Shortcuts, create **DuoPaint Undo**. Add **Get Contents of URL**, paste the private URL, expand the action and set **Method** to **POST**. Leave the request body empty.
3. Go to **Settings → Apple Pencil → Squeeze → Shortcut** and choose **DuoPaint Undo**. Return to DuoPaint, draw a stroke and squeeze. Allow the local connection if prompted.

One squeeze undoes your last edit on the visible canvas. It cancels an unfinished stroke or an unplaced image first. **Redo** restores a completed edit. Keep only one DuoPaint window visible on that iPad. The shortcut cannot edit a closed or hidden board. Pencil double-tap is a separate gesture.

Keep the URL private. **Disable** revokes it. Copy a new URL into Shortcuts after disabling, getting a new device approval or changing the host address.

## Move and group objects

Choose the **arrow** in the left toolbar or press **A**. Tap a stroke, shape, fill or placed image to select it. Drag it to move it. You can move artwork drawn by other participants too.

- Drag from empty space to enclose several whole objects. For separate objects, tap **Multi** and tap each one to add or remove it, or hold Shift while clicking.
- Tap **Group** to keep the selection together. Drag any member to move the group. Tap **Ungroup** to select the pieces separately again. Tap empty space, **×** or Escape to deselect.
- Others see the move when you release. Each move, group or ungroup is one edit in your undo history. Groups stay together across reloads.

An imported image is one object. Eraser marks and rectangular erasures stay where they were applied. To copy a portion of the visible result, use **Select area**.

## Select part of a drawing

Choose the dashed rectangle in the left toolbar or press **S**. Drag across the artwork with a mouse, Pencil or finger. The selection box is visible only to you.

- **Duplicate** (Ctrl+D or ⌘D) previews a copy. Drag it into position or tap its destination, then choose **Place** or press Enter. Press Esc to cancel.
- **Copy** (Ctrl+C or ⌘C) saves the visible artwork as a transparent PNG on the system clipboard when allowed. If clipboard access is unavailable, open the clipboard button and choose **Paste copied selection** on this device. You can switch canvas tabs before pasting. Local copies last until you reload or disconnect from the room.
- **Erase** (Delete or Backspace) clears the rectangle across strokes and imported images. Placing or erasing is a single shared edit you can undo.

## Storage and network

Completed edits including imported images and cleared drawings are kept in board.jsonl in the host data folder. On Windows this is the data folder alongside the launcher. Stop the app before copying or moving the journal. Move it out of the folder for a fresh board. It grows over time, so archive it periodically for image-heavy work.

The server listens on IPv4 loopback and one private LAN interface, TCP port 4317. Only the host computer can retrieve pairing details. For connection issues, check that the host is awake, scan a fresh link, and avoid guest Wi-Fi or wireless client isolation. If the host changes networks, restart the server. DuoPaint does not change firewall settings.

To select another network adapter, set PAINT_IP to the host's private address before starting. Set PAINT_IP to local for loopback only.

## Development

For a source checkout, use Node.js 20.12 or newer. Run `npm ci` and `npm start` for foreground mode. The server reads static files at launch, so restart after editing them. Run `python3 build-macos.py` from the source checkout to create the offline ZIP in dist. The first build downloads both pinned Node.js archives and checks their SHA-256 digests.

Run `npx playwright install chromium webkit` and `npm test` to test simultaneous browsers through loopback and LAN addresses on port 14317. Tests use Edge on Windows and Playwright Chromium on Mac, along with WebKit and a temporary board.
