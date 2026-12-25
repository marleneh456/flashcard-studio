# Flashcard Studio — Device Sync and Storage Manager

## 1. Back up your flashcards before updating

On both the laptop and phone, open your existing Flashcard Studio website and select Backup (or Export backup in the mobile deck menu). Keep both JSON backup files private. If the two devices have different cards, preserve both backups and manually reconcile them before running Device Sync. Do not clear website data.

## 2. Update your website

1. Extract the ZIP file.
2. Copy all the files into your existing Flashcard Studio GitHub Pages website repository, replacing matching files. Do not delete the .git folder or change the website URL.
3. Commit and push the update. Wait for GitHub Pages to deploy, then open the same HTTPS website URL on both devices. Refresh or close and reopen the site if the previous version appears.
4. On a phone, tap the menu button (☰) to open the sidebar. You should see Device Sync and Storage Manager under Synchronization. Open Device Sync and check for "Connection version 5" near the bottom of the dialog.

The data repository created next is separate from the website code repository. Never upload your private data backups or token into the public website repository.

## 3. Create a PRIVATE GitHub data repository

1. Sign in at https://github.com/new.
2. Repository name: flashcard-studio-data
3. Visibility: Private
4. Turn Add README on.
5. Click Create repository.

Do not turn on GitHub Pages for this private repository. No additional files, clone, server, or API setup are required. For example, your repository name to enter into the app is yourusername/flashcard-studio-data, not a URL.

Official GitHub repository instructions:
https://docs.github.com/en/repositories/creating-and-managing-repositories/quickstart-for-repositories

## 4. Create a fine-grained GitHub personal access token

1. Open https://github.com/settings/personal-access-tokens
2. Click Generate new token.
3. Token name: Flashcard Studio Sync
4. Expiration: choose a reasonable period such as 90 days. Renew when it expires.
5. Resource owner: your personal GitHub account.
6. Repository access: Only select repositories.
7. Select flashcard-studio-data only.
8. Under repository permissions, set Contents to Read and write. Metadata read-only is automatically included. No other permissions are needed.
9. Click Generate token.
10. Copy the token (starts with github_pat_) immediately and keep it in a secure password manager if you have one.

Never share the token, paste it into source files, or commit it to GitHub. Revoke it in GitHub Settings if it is exposed. The website retains it only in memory while connected; it must be entered again after a reload or when you reopen the site. The repository name and non-secret last-sync hash are stored locally.

Official token instructions:
https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens

## 5. Sync laptop and phone

Assuming the laptop holds the correct, most complete collection:

### Laptop
1. Open Flashcard Studio at its HTTPS GitHub Pages URL.
2. Open Device Sync in the sidebar.
3. Enter yourusername/flashcard-studio-data and the fine-grained token.
4. Click Connect.
5. Click Upload This Device. Confirm after checking both backups.
6. Wait for Synced to GitHub.

### Phone
1. Open the same updated Flashcard Studio website.
2. Tap the menu, then Device Sync.
3. Enter the exact same private repository and token.
4. Click Connect.
5. Click Download GitHub Copy. Confirm after backing up the phone.
6. Wait for Synced from GitHub and verify the flashcards, decks, images, stars, mastered progress, and test scores.

If the phone contains the correct data, reverse the directions. Never upload an outdated copy over the correct shared copy.

### Ongoing synchronization

Automatic sync checks every 15 seconds while the website is open, online, visible, and connected. It pauses while editing cards or while a game/test is active. Sync Now checks immediately. The website does not sync when closed. Reconnect after reloading either device.

A first connection without a shared version requires an explicit upload. Two independently changed versions are not automatically merged. If copies conflict, download local backups from both devices, decide which version to keep, then use Upload This Device or Download GitHub Copy. Restoring a backup pauses automatic sync until you choose a copy.

The app syncs decks (including custom colors), all card text and images, mastered/starred status and completed test history. It does not overwrite local per-device navigation or save unfinished games/tests. Every download is verified before replacing local storage. Changed card groups are uploaded incrementally and the manifest update uses its previous GitHub SHA to reject conflicting writes.

## 6. Storage Manager (GitHub is optional)

Open Storage Manager in the sidebar. You can use it without an internet connection or GitHub account:
- View storage type, deck/card/image count, serialized collection size and browser storage estimate.
- Refresh usage.
- Protect storage: request persistent browser storage when supported (the browser may decline).
- Download all flashcards: export the complete private JSON backup, not a PDF.
- Retry local save when a previous save failed.

Browser quotas are estimates across the same origin and may include other GitHub Pages apps. Clearing browser data can still remove the local collection. Keep private backups.

## Troubleshooting

- **Token invalid/expired:** generate a new fine-grained token and reconnect.
- **Repository not found:** use username/repository, choose your personal owner, allow access to precisely the private data repo, and ensure it has README.
- **Denied access:** grant Contents: Read and write. GitHub may enforce rate limits.
- **Private data repository required:** select Private and do not enable Pages in the data repository.
- **No cloud copy:** upload the correct device first.
- **Local and remote differ:** back up both and choose a copy manually. No changes are silently merged.
- **Connection to api.github.com could not be established:** open https://api.github.com/ in another tab. If that page does not load, check your internet or try another browser/network. If it opens, reload your updated Flashcard Studio site with Ctrl+F5 (Windows) and retry. Do not clear site storage. Make sure the Device Sync dialog says Connection version 5.
- **Offline:** keep editing locally or use backups. Sync again when online.
- The collection sync limit is 250 MiB of serialized card data, not an estimate of GitHub storage capacity. Browser memory, local quota, GitHub limits, and existing image limits also apply. Old chunks and commit history remain in the private repository; deleting cards from the app does not erase earlier Git commits. Use local backup for larger collections.

## Validation

Simulated GitHub API tests verified initial upload, exact restore of a multi-chunk collection, image data and test history, incremental change upload, two-device conflicts, stale manifest rejection, data-integrity verification, and refusal of public/Pages repositories. The app logic regression and PDF export tests also pass. Live GitHub login, actual iPhone/laptop browser behavior and real browser storage quotas were not tested here. No live account or repository was changed.
