# Glyphdrop: More Than Your Keys

Type any Unicode character like a Windows Alt code: hold the activation key, type the number, release.
By Matteo Mit Zwei T, with Claude.

| Input | Result |
| --- | --- |
| Alt + 2192 | → |
| Alt + 20AC | € |
| Alt + 40 | @ |
| Alt + 1F600 | 😀 |

## Settings

- Activation key(s): up to 3 keys (default: left Alt)
- Also accept the normal number keys (top row)
- Hexadecimal (default) or decimal numbers
- Preview while typing, start with the system, English or German

Hex letters A-F come from the normal keyboard. Start with a number (use a leading 0 if needed). Backspace deletes, Esc cancels.

## Platforms

- **Windows:** works right away. Programs running as administrator only receive input if Glyphdrop runs as administrator too. Anti-cheat software may dislike keyboard hooks, so quit the app before such games.
- **Linux (X11 and Wayland):** run `scripts/linux-setup.sh` once, then log out and back in. The character is inserted through the clipboard (Shift+Insert). Only previous *text* in the clipboard is restored.
- **macOS:** allow the app under System Settings → Privacy & Security → Accessibility, then restart it. The app is not signed.

## Build the installers

On GitHub: **Actions → Build Installers → Run workflow**, or push a tag such as `v1.0.0` to create a release with all installers.
