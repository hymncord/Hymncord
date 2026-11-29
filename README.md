# <img src="./branding/logo.svg" width="40" align="left" alt="Hymncord"> Hymncord

A Discord mod with hundreds of plugins: everything from [Vencord](https://github.com/Vendicated/Vencord) and [Equicord](https://github.com/Equicord/Equicord), plus Hymncord's own (LyricsStatus, Reminders, DndTimer, QuietHours, TakeABreak, Pomodoro and Calc).

## Install

Grab the installer for your system from `release/` (or build it, see below) and run it:

- **Windows:** `Hymncord-Installer.exe` (SmartScreen may warn because it's unsigned: *More info → Run anyway*)
- **Linux:** `chmod +x Hymncord-Installer-linux && ./Hymncord-Installer-linux`
  (use `sudo` if Discord is installed system-wide, e.g. from the `.deb`)

Then open Discord, go to *Settings → Hymncord → Plugins* and turn on what you like.

The installer also sets up a tiny background helper that re-injects Hymncord automatically
after Discord updates itself. Uninstalling (run the installer again → *Uninstall*) removes everything.

### Discord in the browser

- **Chrome / Edge / Brave / Opera:** unzip `Hymncord-Chrome.zip`, open `chrome://extensions`,
  turn on *Developer mode*, click *Load unpacked* and pick the unzipped folder.
- **Firefox:** open `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on…* → pick `Hymncord-Firefox.zip`.
  Firefox removes temporary add-ons when it closes; a permanent install needs the zip signed by Mozilla
  (free, via an unlisted upload on addons.mozilla.org).

## Build

Requires Node.js 22+, pnpm, Go 1.22+ and `rsvg-convert`.

```sh
pnpm install --frozen-lockfile
bash installer/build.sh   # builds the mod and both installers into release/
```

## License

GPL-3.0-or-later, see [LICENSE](LICENSE).
