// SPDX-License-Identifier: GPL-3.0-or-later
//
// The watcher runs in the background (started at login) and re-injects Hymncord whenever
// Discord installs a new version or replaces app.asar, so Discord updates never silently
// drop the mod.

package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	watchInterval = 5 * time.Second
	// app.asar must be untouched for this long before we move it, so we never grab a half-written update
	settleTime = 5 * time.Second
	// a Discord started less than this long ago from an unpatched version gets restarted once
	freshStartWindow = 3 * time.Minute
	maxLogSize       = 512 * 1024
)

var asarSizes = map[string]int64{}

func runWatcher() {
	logPath := filepath.Join(dataRoot(), "watcher.log")
	if st, err := os.Stat(logPath); err == nil && st.Size() > maxLogSize {
		_ = os.Remove(logPath)
	}
	if f, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
		log.SetOutput(f)
		defer f.Close()
	}

	if !acquireLock() {
		log.Println("another watcher is already running, exiting")
		return
	}
	log.Println("watcher started")

	failed := map[string]string{} // resources dir -> last error, so we don't spam the log
	for {
		patcher := asarPath()
		if !exists(patcher) {
			log.Println("Hymncord files are gone (uninstalled?), exiting")
			return
		}

		for _, in := range findDiscord() {
			err := checkInstall(in, patcher)
			switch {
			case err != nil && failed[in.Resources] != err.Error():
				log.Printf("could not re-inject %s (%s): %v", in.Name, in.Resources, err)
				failed[in.Resources] = err.Error()
			case err == nil:
				delete(failed, in.Resources)
			}
		}
		time.Sleep(watchInterval)
	}
}

// needsPatch reports whether Discord at this resources dir would currently start without Hymncord.
func needsPatch(resources, patcher string) bool {
	if st, err := os.Lstat(filepath.Join(resources, "app.asar")); err == nil && st.Mode().IsRegular() {
		return true // vanilla, or Discord dropped a fresh app.asar over our patch
	}
	if !exists(filepath.Join(resources, "_app.asar")) {
		return false // nothing we can patch
	}
	idx, err := os.ReadFile(filepath.Join(resources, "app", "index.js"))
	if err != nil {
		return true
	}
	// match both require("…/hymncord.asar") (installer) and require("…/hymncord.asar/patcher.js")
	// (written by Hymncord's own update hook): compare without the closing quote
	q := jsString(patcher)
	return !strings.Contains(string(idx), q[:len(q)-1])
}

func checkInstall(in discordInstall, patcher string) error {
	if !needsPatch(in.Resources, patcher) {
		return nil
	}
	if st, err := os.Stat(filepath.Join(in.Resources, "app.asar")); err == nil {
		// still being written? (recent mtime, or size changed since the last check) -> look again next round
		prev, seen := asarSizes[in.Resources]
		asarSizes[in.Resources] = st.Size()
		if time.Since(st.ModTime()) < settleTime || !seen || prev != st.Size() {
			return nil
		}
	}
	delete(asarSizes, in.Resources)

	// Discord may have just launched from this (unpatched) version: restart it so Hymncord loads.
	fresh := freshDiscordProcesses(filepath.Dir(in.Resources), freshStartWindow)
	if len(fresh) > 0 {
		killProcesses(fresh)
		time.Sleep(2 * time.Second)
	}

	err := patch(in.Resources, patcher)
	if err == nil {
		log.Printf("re-injected %s (%s)", in.Name, in.Resources)
		if in.Flatpak != "" {
			allowFlatpak(in.Flatpak, patcher)
		}
	}
	if len(fresh) > 0 {
		relaunchDiscord(in, fresh)
	}
	return err
}

func acquireLock() bool {
	lock := filepath.Join(dataRoot(), "watcher.pid")
	if data, err := os.ReadFile(lock); err == nil {
		if pid, err := strconv.Atoi(strings.TrimSpace(string(data))); err == nil && pid != os.Getpid() && processAlive(pid) {
			return false
		}
	}
	return os.WriteFile(lock, []byte(fmt.Sprint(os.Getpid())), 0o644) == nil
}

// setupWatcher installs the watcher binary, registers it to start at login and starts it now.
func setupWatcher() error {
	stopWatcher()
	bin := watcherPath()
	if err := writeWatcherBinary(bin); err != nil {
		return err
	}
	if err := registerAutostart(bin); err != nil {
		return err
	}
	chownToRealUser(dataRoot())
	return startDetached(bin, "-watch")
}

func removeWatcher() {
	stopWatcher()
	unregisterAutostart()
	for _, f := range []string{watcherPath(), filepath.Join(dataRoot(), "watcher.pid"), filepath.Join(dataRoot(), "watcher.log")} {
		_ = os.Remove(f)
	}
}
