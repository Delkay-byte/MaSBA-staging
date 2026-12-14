# PWA and Offline Shell

## 1. Implementation

- `vite-plugin-pwa` with **injectManifest** and a custom `src/sw.ts`.
- Workbox precaches the built application shell, CSS, icons and fonts.
- `cleanupOutdatedCaches()` removes old precache entries.
- The service worker caches **static assets only**. Learner records stay in IndexedDB and are never written into the cache.
- Manifest: name, short name, standalone display, theme/background `#111318`, 192/512 PNG icons, a maskable 512 icon and the SVG icon.
- Update mode: **prompt**. A new version is not activated until the teacher chooses **Reload**.
- A message handler activates the waiting worker only after that choice.
- The app registers through `virtual:pwa-register/react`.

## 2. Offline behaviour

- The navigation route is precached, so the app shell loads offline.
- The app shows an **offline banner** and keeps marks editable locally.
- Cloud sync is paused while offline and resumes on reconnect or **Sync now**.
- If an asset is missing from the cache, the browser shows its normal offline error; the app shell itself is precached.

## 3. Background Sync

`src/sw.ts` listens for the `masba-sync` tag and posts `MASBA_SYNC` to open clients. It cannot perform the sync itself because authentication tokens are kept in memory and are deliberately unavailable to the service worker. Startup sync and the manual button are always available. Background Sync is an extra trigger, never the only one.

## 4. GitHub Pages base path

Vite `base` is set from `VITE_BASE_PATH` (`/<repository>/` in CI). The PWA plugin uses the same base for the manifest, service worker scope and precache URLs. Hash routing keeps deep links working on refresh.

## 5. Installation

- Chrome/Edge desktop: install icon in the address bar, or browser menu → Install MaSBA.
- Android Chrome: menu → Add to Home screen / Install app.
- iOS Safari: Share → Add to Home Screen.
- The app is installable when served over HTTPS (GitHub Pages) and has the required manifest icons and service worker.

Real installation on physical devices is **BLOCKED** in this environment; Playwright verifies the manifest link, active service worker and offline reload using Chromium.

## 6. Update and cache safety

1. A new service worker installs but waits.
2. The UI shows "A new version of MaSBA is ready".
3. **Reload** sends `SKIP_WAITING`, then reloads.
4. **Later** dismisses the prompt; the old version keeps working.
5. Old caches are removed after activation.

Do not change to `skipWaiting: true` without a reason: activating during marks entry could mix old and new code.

## 7. Limitations

- iOS may evict service-worker caches or IndexedDB under storage pressure. Keep backups.
- Private browsing may block storage.
- The offline shell does not make cloud features available offline; it makes local features available.
- No push notifications are implemented.
