// Hymncord installer
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Patches Discord the same way Vencord does:
//   resources/app.asar  -> resources/_app.asar   (original Discord, untouched)
//   resources/app/       (new folder: index.js requires our hymncord.asar)
// Electron prefers the app/ folder over app.asar, so Discord boots through Hymncord.
// After Discord updates, Hymncord's patcher and the background watcher (watch.go) re-apply it.

package main

import (
	"bufio"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"
)

const appName = "Hymncord"

//go:embed payload
var payload embed.FS

var stdin = bufio.NewReader(os.Stdin)

type discordInstall struct {
	Name      string // "Discord", "Discord PTB", ...
	Resources string // path to .../resources
	Flatpak   string // flatpak app id, if any
}

func main() {
	doInstall := flag.Bool("install", false, "install without asking")
	doUninstall := flag.Bool("uninstall", false, "uninstall without asking")
	doWatch := flag.Bool("watch", false, "run the background re-injector (started automatically at login)")
	flag.Parse()

	if *doWatch {
		runWatcher()
		return
	}

	fmt.Printf("\n  %s installer\n  A Discord mod with hundreds of plugins\n\n", appName)

	var err error
	switch {
	case *doInstall:
		err = install(false)
	case *doUninstall:
		err = uninstall(false)
	default:
		err = menu()
	}

	if err != nil {
		fmt.Printf("\n  ✗ %v\n", err)
		if runtime.GOOS == "linux" && errors.Is(err, fs.ErrPermission) {
			fmt.Printf("\n  Discord is installed in a system folder. Run the installer again with %s:\n", rootCmd())
			fmt.Printf("      %s %s\n", rootCmd(), os.Args[0])
		}
		pause()
		os.Exit(1)
	}
	pause()
}

func menu() error {
	fmt.Println("  1) Install / update")
	fmt.Println("  2) Uninstall")
	fmt.Println("  3) Quit")
	switch prompt("\n  Choose [1]: ") {
	case "", "1":
		return install(true)
	case "2":
		return uninstall(true)
	default:
		return nil
	}
}

// ---------- install / uninstall ----------

func install(interactive bool) error {
	if runtime.GOOS != "windows" && os.Geteuid() == 0 && sudoUser() == nil {
		return errUnknownUser()
	}
	installs, err := chooseInstalls(interactive)
	if err != nil {
		return err
	}

	migrateFromLyricord()

	// close Discord first: Windows won't let us replace hymncord.asar while Discord has it open
	closeDiscord()

	fmt.Printf("\n  Copying %s to %s\n", appName, dataRoot())
	if err := writePayload(); err != nil {
		return fmt.Errorf("could not copy files: %w", err)
	}
	patcher := asarPath()

	for _, in := range installs {
		fmt.Printf("  Patching %s (%s)\n", in.Name, in.Resources)
		if err := patch(in.Resources, patcher); err != nil {
			return fmt.Errorf("patching %s failed: %w", in.Name, err)
		}
		if in.Flatpak != "" {
			allowFlatpak(in.Flatpak, patcher)
		}
	}

	fmt.Println("  Setting up auto re-inject after Discord updates")
	if err := setupWatcher(); err != nil {
		fmt.Printf("    (couldn't set it up: %v. Just re-run this installer after Discord updates)\n", err)
	}

	fmt.Printf("\n  ✓ Done! Start Discord, then open Settings → %s to tweak it.\n", appName)
	fmt.Println("    Turn on the plugins you like under Settings → Hymncord → Plugins.")
	fmt.Println("    Hymncord on GitHub: https://github.com/hymncord/Hymncord")
	return nil
}

func uninstall(interactive bool) error {
	installs, err := chooseInstalls(interactive)
	if err != nil {
		return err
	}
	removeWatcher() // first, so it can't re-inject while we undo things
	migrateFromLyricord()
	closeDiscord()
	for _, in := range installs {
		fmt.Printf("  Restoring %s (%s)\n", in.Name, in.Resources)
		if err := unpatch(in.Resources); err != nil {
			return fmt.Errorf("restoring %s failed: %w", in.Name, err)
		}
	}
	for _, f := range []string{asarPath(), filepath.Join(dataRoot(), "LICENSE.txt"), legacyDistDir()} {
		if err := os.RemoveAll(f); err != nil {
			fmt.Printf("  (could not delete %s: %v)\n", f, err)
		}
	}
	fmt.Println("\n  ✓ Hymncord removed (including the background re-injector). Your settings folder was kept.")
	return nil
}

func chooseInstalls(interactive bool) ([]discordInstall, error) {
	installs := findDiscord()
	if len(installs) == 0 {
		return nil, errors.New("couldn't find Discord. Install Discord first (Snap isn't supported, use the .deb, tar.gz or Flatpak)")
	}
	fmt.Println("\n  Found Discord:")
	for i, in := range installs {
		fmt.Printf("    %d) %s  %s\n", i+1, in.Name, in.Resources)
	}
	if !interactive || len(installs) == 1 {
		return installs, nil
	}
	answer := prompt("\n  Which one? (number, or Enter for all): ")
	if answer == "" || strings.EqualFold(answer, "all") {
		return installs, nil
	}
	n, err := strconv.Atoi(answer)
	if err != nil || n < 1 || n > len(installs) {
		return nil, errors.New("invalid choice")
	}
	return installs[n-1 : n], nil
}

// ---------- patching ----------

func patch(resources, patcherPath string) error {
	appAsar := filepath.Join(resources, "app.asar")
	origAsar := filepath.Join(resources, "_app.asar")
	appDir := filepath.Join(resources, "app")

	st, err := os.Lstat(appAsar)
	switch {
	case err == nil && !st.IsDir():
		// Vanilla (or Discord updated app.asar under an old patch): move it aside.
		if exists(origAsar) {
			if err := os.Remove(origAsar); err != nil {
				return err
			}
		}
		if err := os.Rename(appAsar, origAsar); err != nil {
			return err
		}
	case exists(origAsar):
		// Already patched (by us or another Vencord-based mod): just repoint it.
	default:
		return errors.New("app.asar not found, is this really a Discord folder?")
	}

	if err := os.MkdirAll(appDir, 0o755); err != nil {
		return err
	}
	pkg := `{"name":"discord","main":"index.js"}`
	idx := fmt.Sprintf(loaderJS, jsString(patcherPath))
	if err := os.WriteFile(filepath.Join(appDir, "package.json"), []byte(pkg), 0o644); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(appDir, "index.js"), []byte(idx), 0o644)
}

// loaderJS is resources/app/index.js. If Hymncord's file is missing or unreadable (deleted, or installed
// into a folder Discord's user can't read), it starts the original Discord the way Hymncord's patcher
// does, instead of crashing on launch.
const loaderJS = `const hymncord = %s;
if (require("fs").existsSync(hymncord)) {
    require(hymncord);
} else {
    console.error("[Hymncord] " + hymncord + " not found, starting Discord without Hymncord. Run the Hymncord installer again to fix this.");
    const { join } = require("path");
    const asar = join(__dirname, "..", "_app.asar");
    require.main.filename = join(asar, require(join(asar, "package.json")).main);
    require("electron").app.setAppPath(asar);
    require(require.main.filename);
}
`

func unpatch(resources string) error {
	origAsar := filepath.Join(resources, "_app.asar")
	appDir := filepath.Join(resources, "app")
	if !exists(origAsar) {
		fmt.Println("    (not patched, skipping)")
		return nil
	}
	if err := os.RemoveAll(appDir); err != nil {
		return err
	}
	_ = os.Remove(filepath.Join(resources, "app.asar")) // in case Discord dropped a fresh one
	return os.Rename(origAsar, filepath.Join(resources, "app.asar"))
}

// writePayload installs the embedded files (hymncord.asar, LICENSE.txt) into the data folder.
// Each file is written to a temp file first and then swapped in, so an interrupted install
// never leaves a half-written hymncord.asar behind.
func writePayload() error {
	root := dataRoot()
	if err := os.MkdirAll(root, 0o755); err != nil {
		return err
	}
	entries, err := payload.ReadDir("payload")
	if err != nil {
		return err
	}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		data, err := payload.ReadFile("payload/" + e.Name())
		if err != nil {
			return err
		}
		target := filepath.Join(root, e.Name())
		tmp := target + ".new"
		if err := os.WriteFile(tmp, data, 0o644); err != nil {
			return err
		}
		if err := os.Rename(tmp, target); err != nil {
			_ = os.Remove(tmp)
			return err
		}
	}
	// earlier Hymncord versions installed loose files into dist/
	_ = os.RemoveAll(legacyDistDir())
	chownToRealUser(root)
	return nil
}

// ---------- locating things ----------

// dataRoot is Hymncord's folder, the same one Hymncord keeps its settings in
// (<Discord userData>/../Hymncord).
func dataRoot() string {
	if runtime.GOOS == "windows" {
		return filepath.Join(os.Getenv("APPDATA"), appName)
	}
	return filepath.Join(realHome(), ".config", appName)
}

// asarPath is the packaged Hymncord that Discord loads. The built-in updater replaces this file.
func asarPath() string { return filepath.Join(dataRoot(), "hymncord.asar") }

// legacyDistDir is where older Hymncord versions put loose files.
func legacyDistDir() string { return filepath.Join(dataRoot(), "dist") }

func findDiscord() []discordInstall {
	var out []discordInstall
	seen := map[string]bool{}
	add := func(name, res, flatpak string) {
		if res == "" || seen[res] {
			return
		}
		if !exists(filepath.Join(res, "app.asar")) && !exists(filepath.Join(res, "_app.asar")) {
			return
		}
		seen[res] = true
		out = append(out, discordInstall{name, res, flatpak})
	}

	branches := []struct{ dir, name string }{
		{"Discord", "Discord"},
		{"DiscordPTB", "Discord PTB"},
		{"DiscordCanary", "Discord Canary"},
		{"DiscordDevelopment", "Discord Development"},
	}

	if runtime.GOOS == "windows" {
		local := os.Getenv("LOCALAPPDATA")
		for _, b := range branches {
			if app := newestAppDir(filepath.Join(local, b.dir)); app != "" {
				add(b.name, filepath.Join(app, "resources"), "")
			}
		}
		return out
	}

	home := realHome()
	linuxDirs := []struct{ name, path string }{
		{"Discord", "/usr/share/discord"},
		{"Discord", "/usr/lib/discord"},
		{"Discord", "/usr/lib64/discord"},
		{"Discord", "/opt/discord"},
		{"Discord", "/opt/Discord"},
		{"Discord", filepath.Join(home, ".local/share/discord")},
		{"Discord", filepath.Join(home, ".local/share/Discord")},
		{"Discord", filepath.Join(home, "Discord")},
		{"Discord PTB", "/usr/share/discord-ptb"},
		{"Discord PTB", "/usr/lib/discord-ptb"},
		{"Discord PTB", "/opt/discord-ptb"},
		{"Discord PTB", "/opt/DiscordPTB"},
		{"Discord PTB", filepath.Join(home, ".local/share/DiscordPTB")},
		{"Discord Canary", "/usr/share/discord-canary"},
		{"Discord Canary", "/usr/lib/discord-canary"},
		{"Discord Canary", "/opt/discord-canary"},
		{"Discord Canary", "/opt/DiscordCanary"},
		{"Discord Canary", filepath.Join(home, ".local/share/DiscordCanary")},
	}
	for _, d := range linuxDirs {
		add(d.name, filepath.Join(d.path, "resources"), "")
	}

	flatpaks := []struct{ id, name, sub string }{
		{"com.discordapp.Discord", "Discord (Flatpak)", "discord"},
		{"com.discordapp.DiscordCanary", "Discord Canary (Flatpak)", "discord-canary"},
	}
	for _, f := range flatpaks {
		for _, root := range []string{"/var/lib/flatpak/app", filepath.Join(home, ".local/share/flatpak/app")} {
			add(f.name, filepath.Join(root, f.id, "current/active/files", f.sub, "resources"), f.id)
		}
	}
	return out
}

// newestAppDir returns the highest app-x.y.z folder (Squirrel layout on Windows).
func newestAppDir(base string) string {
	entries, err := os.ReadDir(base)
	if err != nil {
		return ""
	}
	var apps []string
	for _, e := range entries {
		if e.IsDir() && strings.HasPrefix(e.Name(), "app-") {
			apps = append(apps, e.Name())
		}
	}
	if len(apps) == 0 {
		return ""
	}
	sort.Slice(apps, func(i, j int) bool { return versionLess(apps[i], apps[j]) })
	return filepath.Join(base, apps[len(apps)-1])
}

func versionLess(a, b string) bool {
	pa := strings.Split(strings.TrimPrefix(a, "app-"), ".")
	pb := strings.Split(strings.TrimPrefix(b, "app-"), ".")
	for i := 0; i < len(pa) || i < len(pb); i++ {
		var x, y int
		if i < len(pa) {
			x, _ = strconv.Atoi(pa[i])
		}
		if i < len(pb) {
			y, _ = strconv.Atoi(pb[i])
		}
		if x != y {
			return x < y
		}
	}
	return false
}

// ---------- platform helpers ----------

func closeDiscord() {
	fmt.Println("  Closing Discord (if it's running)…")
	if runtime.GOOS == "windows" {
		for _, exe := range []string{"Discord.exe", "DiscordPTB.exe", "DiscordCanary.exe", "DiscordDevelopment.exe"} {
			_ = exec.Command("taskkill", "/F", "/IM", exe).Run()
		}
	} else {
		for _, name := range []string{"Discord", "DiscordPTB", "DiscordCanary", "discord"} {
			_ = exec.Command("pkill", "-x", name).Run()
		}
	}
	time.Sleep(1500 * time.Millisecond) // let Windows release the file locks
}

// The Flatpak sandbox can't see ~/.config/Hymncord unless we allow it.
func allowFlatpak(appID, dist string) {
	args := []string{"override", "--filesystem=" + filepath.Dir(dist), appID}
	if os.Geteuid() != 0 {
		args = append([]string{"override", "--user"}, args[1:]...)
	}
	if err := exec.Command("flatpak", args...).Run(); err != nil {
		fmt.Printf("    (couldn't grant Flatpak access, run: flatpak override --user --filesystem=%s %s)\n", filepath.Dir(dist), appID)
	}
}

// When run as root (sudo, doas, pkexec or su), put files in the invoking user's home, not root's.
func realHome() string {
	if u := sudoUser(); u != nil {
		return u.HomeDir
	}
	h, _ := os.UserHomeDir()
	return h
}

// sudoUser is the person who started the installer when it runs as root, or nil when it can't tell.
// Discord runs as that person, so Hymncord has to live in their home folder: one in /root is unreadable
// for them, and Discord crashed on launch because of it.
func sudoUser() *user.User {
	if runtime.GOOS == "windows" || os.Geteuid() != 0 {
		return nil
	}
	byName := func(env string) *user.User {
		if name := os.Getenv(env); name != "" && name != "root" {
			if u, err := user.Lookup(name); err == nil {
				return u
			}
		}
		return nil
	}
	byID := func(id string) *user.User {
		if id != "" && id != "0" {
			if u, err := user.LookupId(id); err == nil {
				return u
			}
		}
		return nil
	}
	// HYMNCORD_USER lets someone name the user outright when nothing below works
	for _, env := range []string{"HYMNCORD_USER", "SUDO_USER", "DOAS_USER"} {
		if u := byName(env); u != nil {
			return u
		}
	}
	if u := byID(os.Getenv("PKEXEC_UID")); u != nil {
		return u
	}
	// su keeps the login uid of whoever logged in; 4294967295 means it isn't tracked on this system
	if b, err := os.ReadFile("/proc/self/loginuid"); err == nil {
		if id := strings.TrimSpace(string(b)); id != "4294967295" {
			return byID(id)
		}
	}
	return nil
}

// errUnknownUser stops an install as root when the real user is unknown, instead of quietly
// installing into root's home where Discord can't read it.
func errUnknownUser() error {
	return fmt.Errorf("running as root, but couldn't tell which user Discord belongs to.\n"+
		"    Run the installer from your normal account with %[1]s:  %[1]s %[2]s\n"+
		"    or name the user:  HYMNCORD_USER=yourname %[2]s", rootCmd(), os.Args[0])
}

// rootCmd is how this system runs things as root: sudo, or doas where there's no sudo (common on Gentoo and Alpine).
func rootCmd() string {
	if _, err := exec.LookPath("sudo"); err != nil {
		if _, err := exec.LookPath("doas"); err == nil {
			return "doas"
		}
	}
	return "sudo"
}

func chownToRealUser(dir string) {
	u := sudoUser()
	if u == nil {
		return
	}
	uid, _ := strconv.Atoi(u.Uid)
	gid, _ := strconv.Atoi(u.Gid)
	_ = filepath.WalkDir(dir, func(p string, _ fs.DirEntry, _ error) error {
		_ = os.Lchown(p, uid, gid)
		return nil
	})
	// ~/.config itself may have just been created by us
	_ = os.Lchown(filepath.Dir(dir), uid, gid)
}

// ---------- small utils ----------

func exists(p string) bool {
	_, err := os.Lstat(p)
	return err == nil
}

func jsString(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

func prompt(msg string) string {
	fmt.Print(msg)
	line, _ := stdin.ReadString('\n')
	return strings.TrimSpace(line)
}

// Keep the console window open when double-clicked on Windows.
func pause() {
	if runtime.GOOS == "windows" {
		prompt("\n  Press Enter to close…")
	}
}
