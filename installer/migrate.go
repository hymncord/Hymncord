// SPDX-License-Identifier: GPL-3.0-or-later
//
// Hymncord used to be called Lyricord. Clean up an old Lyricord install so the two
// don't fight: stop its watcher, drop its autostart entry and files, and carry the
// settings over.

package main

import (
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
)

const oldName = "Lyricord"

func oldDataRoot() string {
	return filepath.Join(filepath.Dir(dataRoot()), oldName)
}

func migrateFromLyricord() {
	old := oldDataRoot()
	if !exists(old) {
		return
	}
	fmt.Println("  Found an old Lyricord install, moving it over to Hymncord")

	stopOldWatcher()
	removeOldAutostart()

	// keep the user's settings (plugin options, saved status, etc.)
	oldSettings := filepath.Join(old, "settings")
	newSettings := filepath.Join(dataRoot(), "settings")
	if exists(oldSettings) && !exists(newSettings) {
		if err := copyDir(oldSettings, newSettings); err != nil {
			fmt.Printf("    (couldn't copy settings: %v)\n", err)
		}
	}

	for _, f := range []string{"dist", oldWatcherFile(), "watcher.pid", "watcher.log"} {
		_ = os.RemoveAll(filepath.Join(old, f))
	}
	// remove the folder if nothing else is left in it
	_ = os.Remove(old)
	chownToRealUser(dataRoot())
}

func copyDir(src, dst string) error {
	return filepath.WalkDir(src, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(src, p)
		target := filepath.Join(dst, rel)
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		in, err := os.Open(p)
		if err != nil {
			return err
		}
		defer in.Close()
		out, err := os.Create(target)
		if err != nil {
			return err
		}
		defer out.Close()
		_, err = io.Copy(out, in)
		return err
	})
}
