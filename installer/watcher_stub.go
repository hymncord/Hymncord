//go:build !windows || watcheronly

// SPDX-License-Identifier: GPL-3.0-or-later

package main

// The watcher build itself (and non-Windows builds) don't embed a watcher.
var watcherExe []byte
