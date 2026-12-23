package theme

import (
	"archive/zip"
	"fmt"
	"io/fs"
	"os"
	"path"
	"strings"
)

// Overlay looks in the user's themes first and falls back to the embedded
// ones.
//
// This is needed because inheritance crosses both sources: a user's own
// theme declares extends "_base", and _base lives inside the binary.
type overlay struct{ layers []fs.FS }

func Overlay(layers ...fs.FS) fs.FS {
	var out []fs.FS
	for _, l := range layers {
		if l != nil {
			out = append(out, l)
		}
	}
	return overlay{out}
}

func (o overlay) Open(name string) (fs.File, error) {
	var last error
	for _, l := range o.layers {
		f, err := l.Open(name)
		if err == nil {
			return f, nil
		}
		last = err
	}
	if last == nil {
		last = fs.ErrNotExist
	}
	return nil, last
}

func (o overlay) ReadDir(name string) ([]fs.DirEntry, error) {
	seen := map[string]bool{}
	var out []fs.DirEntry
	var last error
	for _, l := range o.layers {
		e, err := fs.ReadDir(l, name)
		if err != nil {
			last = err
			continue
		}
		for _, x := range e {
			if !seen[x.Name()] {
				seen[x.Name()] = true
				out = append(out, x)
			}
		}
		last = nil
	}
	return out, last
}

// UserDir returns the user's themes: the explicit folder or .zip if given,
// otherwise the default directory, or nil when that one does not exist.
func UserDir(explicit string) (fs.FS, error) {
	if strings.EqualFold(path.Ext(explicit), ".zip") {
		// Never closed: themes are read until the process ends.
		z, err := zip.OpenReader(explicit)
		if err != nil {
			return nil, fmt.Errorf("open theme pack %s: %w", explicit, err)
		}
		return z, nil
	}
	if explicit != "" {
		return os.DirFS(explicit), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, fmt.Errorf("find the home directory: %w", err)
	}
	d := home + "/.config/pressmark/themes"
	if st, err := os.Stat(d); err == nil && st.IsDir() {
		return os.DirFS(d), nil
	}
	return nil, nil
}
