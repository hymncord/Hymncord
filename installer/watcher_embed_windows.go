//go:build windows && !watcheronly

// SPDX-License-Identifier: GPL-3.0-or-later

package main

import _ "embed"

// Built by build.sh (same program, compiled as a windowless GUI app with -tags watcheronly).
//
//go:embed bin/HymncordWatcher.exe
var watcherExe []byte
