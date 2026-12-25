FLASHCARD STUDIO
================

GET STARTED — WINDOWS / MAC
1. Extract the entire ZIP into a folder.
2. Open index.html in Chrome, Edge, Firefox, or Safari.
3. The sample Networking basics deck is ready for practice. Create a new deck
   using the + next to My decks, or edit/delete the sample.

PHONE / TABLET
For the most consistent experience on iPhone and Android, host the extracted
files together on a static website (for example GitHub Pages) and open the URL
in your phone browser. No backend or API is required. On a small screen, tap
the menu icon to open your decks. Local HTML files may not run JavaScript
correctly when opened from some mobile file-preview apps.
When opened on HTTPS, the included service worker attempts to cache the app
for offline revisits after the first successful load.

FEATURES
- My decks: create, name, color, describe, edit, and delete study decks.
  Choose a preset deck color, tap the custom rainbow color picker, or enter
  a six-digit hex color. Custom colors are saved and synchronized.
- Add flashcards: text and one or more images on each side; upload or paste
  supported image formats. Edit, duplicate, delete, or star cards later.
- Flashcards: tap a card or Flip button to see the answer. Use Previous/Next,
  shuffle, filter, or mark cards as mastered or still learning. Answer text
  is aligned to the blue paper rules, including wrapped text and resized screens.
- On a laptop, Space flips and the arrow keys move between study cards when
  not typing in a field or operating another control.
- Mini games: Match pairs, Memory cards, and Quick quiz use the deck contents.
  Games need at least two distinct question/answer pairs or answers.
- Practice test: choose count, type, and front/back direction. Review scores,
  your answers and correct answers. Written responses use normalized exact
  matching; use the review's manual grading button for equivalent responses.
  Image-only answers use multiple choice when possible.
- Test history stores completed scores.
- Device Sync: optional private GitHub repository synchronization across
  laptop and phone. See SYNC-SETUP.md.
- Storage Manager: view local usage, request persistent storage, export all
  data and retry local saves without needing GitHub.
- Download PDF exports all flashcards from the current deck or every deck,
  with both sides and all images. Choose US Letter or A4. Long cards continue
  on later pages without clipping. Animated GIFs become still images in PDFs.
  The PDF is generated locally; ordinary text is selectable and characters
  unsupported by the standard PDF font are rendered at high resolution.
  On some mobile browsers, the PDF opens in a preview for saving or sharing.
- Export Backup saves all decks, text, images, stars, mastery, and test
  history as a JSON file. Import Backup restores that file, replacing current
  workspace data (after confirmation).

STORAGE
Your flashcards are saved in your browser using IndexedDB, with localStorage as
a fallback if IndexedDB cannot be opened. Data is specific to the browser
profile, file origin, and device; clearing browser data may remove it.
Back up regularly. Export from one device and import on the other to transfer
data manually, or optionally set up private GitHub Device Sync as explained
in SYNC-SETUP.md. Automatic sync only runs while open, connected and online.
Images over approximately 850 KB (except GIFs) may be resized and compressed to
save storage. Uploaded images are limited to 15 MB per image.
This is a standalone static site: no accounts, external libraries, or
network requests are required for its study features. Optional Device Sync
uses the official GitHub API and requires a private repository and token.

FILES
index.html    — website interface
style.css     — responsive layout and card styles
app.js        — flashcards, games, tests, storage, and backup behavior
pdf-export.js — local PDF generation
sync-engine.js — private GitHub sync protocol
device-sync.js — sync and storage management controls
SYNC-SETUP.md  — setup and troubleshooting
sw.js         — optional offline cache on HTTPS hosting
