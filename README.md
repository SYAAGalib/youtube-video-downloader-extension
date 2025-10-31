# YouTube Downloader Dropdown Extension

This Chrome extension adds a dropdown button directly to YouTube watch pages so you can pick a video or audio stream and download it via the browser's `chrome.downloads` API.

## Features

- Inline dropdown button that sits alongside YouTube's native controls.
- Lists both combined (audio+video) and adaptive streams with clear quality labels.
- Uses the browser's download manager, so files save with your usual preferences.
- Persists your last-used format for quick repeat downloads.

## Project Structure

```
youtube-video-downloader-extension/
├── manifest.json
├── README.md
├── assets/
│   └── icons/
│       ├── icon-16.png
│       ├── icon-32.png
│       ├── icon-48.png
│       └── icon-128.png
└── src/
    ├── background/
    │   ├── decipher.js
    │   └── service-worker.js
    ├── content/
    │   ├── index.js
    │   └── styles.css
    ├── options/
    │   ├── index.html
    │   └── options.js
    └── page/
        └── page-bridge.js
```

## Getting Started

1. Clone this repository or download its source.
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (toggle in the top right).
4. Click **Load unpacked** and choose the project folder.
5. Open any YouTube video — the dropdown button will appear near the action buttons.

### Preferences

- Open the extension card inside `chrome://extensions` and click **Extension options** to access the preferences page.
- Choose your default stream type (video+audio, video-only, or audio-only) and a minimum quality. These preferences are synced via `chrome.storage.sync` and highlight the closest matching option inside the dropdown.
- Preferences are loaded on each YouTube navigation and react live if you keep the options page open while changing values.

## Development

- All extension logic lives inside the `src/` directory.
- The background service worker handles download requests and signature deciphering.
- The content script renders the UI and communicates with the page and background worker.
- Styles are scoped through a shadow root so they don't clash with YouTube's CSS.
- The `decipher.js` helper fetches the active YouTube player script, extracts the signature and `n` parameter transformers, and caches them per player version.

To iterate quickly, toggle the extension off/on or hit the refresh icon in `chrome://extensions` after changes.

### Regenerate icons

The repository ships with a helper script that produces simple PNG icons (handy during development):

```fish
python scripts/generate_icons.py
```

Run it any time you want to refresh the icon set or tweak the color inside the script.

## Permissions

- `downloads` – required to hand off the final media URL to Chrome's download manager.
- `storage` – used for saving user preferences (last selected quality/type).
- `tabs` – lets the background worker push status notifications back to content scripts.
- Host permissions – allow the extension to read YouTube player data and fetch media URLs.

## Troubleshooting

- If the dropdown doesn't show up, reload the YouTube page or ensure you're on a standard watch URL.
- If downloads fail, YouTube may have updated its signature scheme; pull the latest updates from this repo.
- Check the background service worker logs through the Extensions debugging tools for detailed errors.
- Some high-bitrate streams rely on YouTube's `n` throttling parameter. The extension detects and transforms it, but extreme player updates may temporarily break this logic until the helper scripts are refreshed.

## Roadmap

- Add progressive download progress indicator in the UI.
- Cache decipher routines per player version to avoid redundant fetches.
- Support playlist pages with bulk selection.
