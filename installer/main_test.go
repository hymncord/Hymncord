package main

import (
	"os"
	"os/user"
	"path/filepath"
	"strings"
	"testing"
)

func TestPatchWritesLoaderWithFallback(t *testing.T) {
	res := t.TempDir()
	if err := os.WriteFile(filepath.Join(res, "app.asar"), []byte("asar"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := patch(res, "/home/someone/.config/Hymncord/hymncord.asar"); err != nil {
		t.Fatal(err)
	}
	if !exists(filepath.Join(res, "_app.asar")) || exists(filepath.Join(res, "app.asar")) {
		t.Fatal("app.asar should have been moved to _app.asar")
	}
	idx, err := os.ReadFile(filepath.Join(res, "app", "index.js"))
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`const hymncord = "/home/someone/.config/Hymncord/hymncord.asar";`,
		`existsSync(hymncord)`,
		`join(__dirname, "..", "_app.asar")`,
	} {
		if !strings.Contains(string(idx), want) {
			t.Errorf("index.js is missing %q:\n%s", want, idx)
		}
	}

	// patching again (an update) repoints without touching _app.asar
	if err := patch(res, "/elsewhere/hymncord.asar"); err != nil {
		t.Fatal(err)
	}
	idx, _ = os.ReadFile(filepath.Join(res, "app", "index.js"))
	if !strings.Contains(string(idx), `"/elsewhere/hymncord.asar"`) {
		t.Error("second patch didn't repoint")
	}

	if err := unpatch(res); err != nil {
		t.Fatal(err)
	}
	if !exists(filepath.Join(res, "app.asar")) || exists(filepath.Join(res, "app")) {
		t.Error("unpatch didn't restore Discord")
	}
}

// Writes a patched resources folder for an end to end run with a real Discord copy:
// HYMNCORD_E2E_RES=/path/to/copy/resources HYMNCORD_E2E_ASAR=/path/to/hymncord.asar go test -run E2E
func TestPatchE2E(t *testing.T) {
	res, asar := os.Getenv("HYMNCORD_E2E_RES"), os.Getenv("HYMNCORD_E2E_ASAR")
	if res == "" {
		t.Skip("set HYMNCORD_E2E_RES and HYMNCORD_E2E_ASAR")
	}
	if err := patch(res, asar); err != nil {
		t.Fatal(err)
	}
}

func TestSudoUserDetection(t *testing.T) {
	me, err := user.Current()
	if err != nil {
		t.Fatal(err)
	}
	if os.Geteuid() != 0 {
		// not root: never redirect anywhere, whatever the environment says
		t.Setenv("SUDO_USER", me.Username)
		if sudoUser() != nil {
			t.Error("sudoUser should be nil when not running as root")
		}
		t.Skip("the rest needs root: sudo go test -run SudoUser")
	}
	for _, env := range []string{"HYMNCORD_USER", "SUDO_USER", "DOAS_USER"} {
		t.Run(env, func(t *testing.T) {
			for _, e := range []string{"HYMNCORD_USER", "SUDO_USER", "DOAS_USER", "PKEXEC_UID"} {
				t.Setenv(e, "")
			}
			t.Setenv(env, "nobody")
			if u := sudoUser(); u == nil || u.Username != "nobody" {
				t.Errorf("%s=nobody not picked up, got %v", env, u)
			}
		})
	}
	t.Run("root is never the answer", func(t *testing.T) {
		t.Setenv("SUDO_USER", "root")
		if u := sudoUser(); u != nil && u.Uid == "0" {
			t.Error("SUDO_USER=root must not count")
		}
	})
}
