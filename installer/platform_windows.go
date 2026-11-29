// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const (
	createNoWindow  = 0x08000000
	detachedProcess = 0x00000008
	newProcessGroup = 0x00000200
	runKey          = `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`
	watcherExeName  = "HymncordWatcher.exe"
)

// hidden runs helper commands without flashing a console window (the watcher has no console).
func hidden(name string, args ...string) *exec.Cmd {
	cmd := exec.Command(name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
	return cmd
}

func watcherPath() string { return filepath.Join(dataRoot(), watcherExeName) }

// The watcher is a separate GUI-subsystem build of this program (no console window), embedded at build time.
func writeWatcherBinary(path string) error {
	if len(watcherExe) == 0 {
		return os.ErrNotExist
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, watcherExe, 0o755)
}

func registerAutostart(bin string) error {
	return hidden("reg", "add", runKey, "/v", "Hymncord", "/t", "REG_SZ", "/d", `"`+bin+`" -watch`, "/f").Run()
}

func unregisterAutostart() {
	_ = hidden("reg", "delete", runKey, "/v", "Hymncord", "/f").Run()
}

func startDetached(bin string, args ...string) error {
	cmd := exec.Command(bin, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: detachedProcess | newProcessGroup}
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

func stopWatcher() {
	_ = hidden("taskkill", "/F", "/IM", watcherExeName).Run()
	time.Sleep(500 * time.Millisecond) // let Windows release the exe so it can be overwritten
}

func processAlive(pid int) bool {
	out, err := hidden("tasklist", "/FI", "PID eq "+strconv.Itoa(pid), "/NH").Output()
	return err == nil && strings.Contains(string(out), watcherExeName)
}

// freshDiscordProcesses returns the exe names of Discord processes running from versionDir
// that were started within the given window.
func freshDiscordProcesses(versionDir string, window time.Duration) []string {
	script := `Get-Process Discord,DiscordPTB,DiscordCanary,DiscordDevelopment -ErrorAction SilentlyContinue | ` +
		`ForEach-Object { "$($_.Path)|$([int]((Get-Date)-$_.StartTime).TotalSeconds)" }`
	out, err := hidden("powershell", "-NoProfile", "-NonInteractive", "-Command", script).Output()
	if err != nil {
		return nil
	}

	prefix := strings.ToLower(filepath.Clean(versionDir)) + `\`
	seen := map[string]bool{}
	var exes []string
	for _, line := range strings.Split(string(out), "\n") {
		path, age, ok := strings.Cut(strings.TrimSpace(line), "|")
		if !ok || !strings.HasPrefix(strings.ToLower(path), prefix) {
			continue
		}
		secs, err := strconv.Atoi(age)
		if err != nil || time.Duration(secs)*time.Second > window {
			return nil // someone's been using this Discord for a while: don't kill it, it'll pick us up next launch
		}
		exe := filepath.Base(path)
		if !seen[exe] {
			seen[exe] = true
			exes = append(exes, exe)
		}
	}
	return exes
}

func killProcesses(exes []string) {
	for _, exe := range exes {
		_ = hidden("taskkill", "/F", "/IM", exe).Run()
	}
}

func relaunchDiscord(in discordInstall, exes []string) {
	// resources -> app-x.y.z -> Discord root, which holds Squirrel's Update.exe
	root := filepath.Dir(filepath.Dir(in.Resources))
	for _, exe := range exes {
		_ = startDetached(filepath.Join(root, "Update.exe"), "--processStart", exe)
	}
}

func oldWatcherFile() string { return "LyricordWatcher.exe" }

func stopOldWatcher() {
	_ = hidden("taskkill", "/F", "/IM", "LyricordWatcher.exe").Run()
	time.Sleep(500 * time.Millisecond)
}

func removeOldAutostart() {
	_ = hidden("reg", "delete", runKey, "/v", "Lyricord", "/f").Run()
}
