//go:build !windows

// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
)

func watcherPath() string { return filepath.Join(dataRoot(), "hymncord-watcher") }

// On Linux the watcher is simply a copy of this binary started with -watch.
func writeWatcherBinary(path string) error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	if same, _ := filepath.EvalSymlinks(self); same == path {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	src, err := os.Open(self)
	if err != nil {
		return err
	}
	defer src.Close()
	tmp := path + ".tmp"
	dst, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(dst, src); err != nil {
		dst.Close()
		return err
	}
	dst.Close()
	return os.Rename(tmp, path)
}

func autostartFile() string {
	return filepath.Join(realHome(), ".config", "autostart", "hymncord-watcher.desktop")
}

func registerAutostart(bin string) error {
	desktop := fmt.Sprintf(`[Desktop Entry]
Type=Application
Name=Hymncord watcher
Comment=Re-injects Hymncord after Discord updates
Exec="%s" -watch
NoDisplay=true
X-GNOME-Autostart-enabled=true
`, bin)
	path := autostartFile()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(path, []byte(desktop), 0o644); err != nil {
		return err
	}
	chownToRealUser(filepath.Dir(path))
	return nil
}

func unregisterAutostart() { _ = os.Remove(autostartFile()) }

func startDetached(bin string, args ...string) error {
	cmd := exec.Command(bin, args...)
	attr := &syscall.SysProcAttr{Setsid: true}
	// when installed as root (sudo, doas, ...), run the watcher as the real user, not root
	if u := sudoUser(); u != nil {
		uid, _ := strconv.Atoi(u.Uid)
		gid, _ := strconv.Atoi(u.Gid)
		attr.Credential = &syscall.Credential{Uid: uint32(uid), Gid: uint32(gid)}
		cmd.Env = append(os.Environ(), "HOME="+u.HomeDir)
	}
	cmd.SysProcAttr = attr
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

func stopWatcher() {
	_ = exec.Command("pkill", "-f", "hymncord-watcher -watch").Run()
	time.Sleep(300 * time.Millisecond)
}

func processAlive(pid int) bool { return syscall.Kill(pid, 0) == nil }

// Linux Discord doesn't swap itself out from under a running process like Squirrel does,
// and the patcher self-heals package updates, so no restart dance is needed here.
func freshDiscordProcesses(string, time.Duration) []string { return nil }
func killProcesses([]string)                               {}
func relaunchDiscord(discordInstall, []string)             {}

func oldWatcherFile() string { return "lyricord-watcher" }

func stopOldWatcher() {
	_ = exec.Command("pkill", "-f", "lyricord-watcher -watch").Run()
	time.Sleep(300 * time.Millisecond)
}

func removeOldAutostart() {
	_ = os.Remove(filepath.Join(realHome(), ".config", "autostart", "lyricord-watcher.desktop"))
}
