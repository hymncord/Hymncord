<div align="center">

<img src="./branding/logo.svg" width="96" alt="">

# Hymncord

**A Discord mod with hundreds of plugins.**
Turn on the ones you want, theme the app your way, and keep it all working through Discord updates.

[Download](https://github.com/hymncord/Hymncord/releases) · [Report a problem](https://github.com/hymncord/Hymncord/issues)

</div>

## What you get

- **Hundreds of plugins.** Everything from Vencord and Equicord in one place, plus plugins made just for Hymncord. Each plugin shows where it comes from, so you always know who made it.
- **Themes.** Use themes from the online gallery or your own files, or tweak anything with QuickCSS.
- **Your settings, kept safe.** Sync them across devices with Cloud, or save a backup file.
- **Survives Discord updates.** Hymncord re-applies itself automatically when Discord updates, no reinstall needed.
- **Desktop and browser.** Works in the Discord app on Windows and Linux, in Vesktop, and in Chrome, Edge, Brave, Opera and Firefox. Hymncord's own plugins are coming to Discord Phoenix too.

## Install

Download the file for your system from the [Releases page](https://github.com/hymncord/Hymncord/releases).

### Windows

1. Download `Hymncord-Installer.exe` and run it.
2. If Windows SmartScreen warns you, click **More info → Run anyway**. The installer isn't code-signed yet.
3. Choose **Install**. Discord closes, gets patched, and is ready to start again.

### Linux

```sh
chmod +x Hymncord-Installer-linux
./Hymncord-Installer-linux
```

If Discord is installed system-wide (for example from the `.deb`, or the Gentoo package in `/opt/discord`), run it with `sudo`, or `doas` on systems without sudo: `doas ./Hymncord-Installer-linux`. Flatpak installs are supported; Snap is not.

### Browser

- **Chrome, Edge, Brave, Opera:** unzip `Hymncord-Chrome.zip`, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the unzipped folder.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick `Hymncord-Firefox.zip`. Firefox forgets temporary add-ons when it closes.

### Vesktop

1. Download `Hymncord-Vesktop.zip` and unzip it somewhere it can stay, for example your Documents folder.
2. In Vesktop, open **User Settings > Vesktop**, scroll to **Developer Options** and click **Open Developer Settings**. Under **Vencord Location**, click **Change** and choose the unzipped `Hymncord-Vesktop` folder.
3. Restart Vesktop.

Hymncord can't update itself inside Vesktop. To update, download the zip again and replace the folder's contents. To go back to Vencord, click **Reset** under Vencord Location.

### Discord Phoenix

Phoenix, Discord's new native app, isn't built from web code, so the full Hymncord can't run in it. Hymncord for Phoenix (coming soon) brings Hymncord's own plugins to it, built in: quick-translate, reminders, calc, dnd-timer, pomodoro, quiet-hours, take-a-break, last-seen and lyrics-status. ShrinkUploads isn't available on Phoenix, because Phoenix plugins can't open or re-encode images.

### After installing

Open Discord and go to **Settings → Hymncord**. From there you can browse plugins, pick a theme and set up sync.

## Uninstall

Run the installer again and choose **Uninstall**. Discord is put back exactly as it was. Your Hymncord settings folder is kept in case you come back; delete it by hand if you want a clean slate.

For the browser, remove the extension from your browser's extensions page.

## Build from source

You'll need Node.js 22+, pnpm, Go 1.22+ and `rsvg-convert` (from librsvg).

```sh
git clone https://github.com/hymncord/Hymncord
cd Hymncord
pnpm install --frozen-lockfile
bash installer/build.sh
```

The installers and browser extensions end up in `release/`.

## Credits

Hymncord is built on [Vencord](https://github.com/Vendicated/Vencord) and [Equicord](https://github.com/Equicord/Equicord). Their plugins keep their original authors, and huge thanks to everyone who made them.

Hymncord isn't affiliated with Discord. Client mods are against Discord's Terms of Service; use them at your own risk.

## License

[GPL-3.0-or-later](LICENSE)
