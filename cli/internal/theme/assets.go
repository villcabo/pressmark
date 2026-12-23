package theme

import (
	"encoding/base64"
	"fmt"
	"io/fs"
	"path"
	"strings"
)

var mimeTypes = map[string]string{
	".svg":   "image/svg+xml",
	".png":   "image/png",
	".jpg":   "image/jpeg",
	".jpeg":  "image/jpeg",
	".webp":  "image/webp",
	".woff2": "font/woff2",
	".woff":  "font/woff",
	".ttf":   "font/ttf",
	".otf":   "font/otf",
}

// dataURI inlines a file of the pack id, so the document has no paths to break
// and nothing to fetch while printing. Its TypeScript twin is src/assets.ts.
func dataURI(fsys fs.FS, id, file string) (string, error) {
	if !isInsidePack(file) {
		return "", fmt.Errorf("invalid path %q", file)
	}
	mime, ok := mimeTypes[strings.ToLower(path.Ext(file))]
	if !ok {
		return "", fmt.Errorf("unsupported file type %q", file)
	}
	b, err := fs.ReadFile(fsys, path.Join(id, file))
	if err != nil {
		return "", fmt.Errorf("could not find %q: %w", file, err)
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(b), nil
}

// isInsidePack reports whether a path stays inside the pack that declares it.
// Packs get shared, so one must not be able to pull another file into a PDF.
func isInsidePack(file string) bool {
	return file != "." && fs.ValidPath(file) && !strings.ContainsAny(file, `\:`)
}

func inlineAssets(fsys fs.FS, t *Theme) error {
	for name, file := range t.Assets {
		uri, err := dataURI(fsys, t.ID, file)
		if err != nil {
			return err
		}
		t.Assets[name] = uri
	}
	return nil
}

func fontFaceCSS(fsys fs.FS, id string, fonts []Font) (string, error) {
	var sb strings.Builder
	for _, f := range fonts {
		sources := make([]string, 0, len(f.Files))
		for _, file := range f.Files {
			uri, err := dataURI(fsys, id, file)
			if err != nil {
				return "", err
			}
			sources = append(sources, `url("`+uri+`")`)
		}
		var weight any = "normal"
		if f.Weight != nil {
			weight = f.Weight
		}
		style := f.Style
		if style == "" {
			style = "normal"
		}
		fmt.Fprintf(&sb, "@font-face { font-family: \"%s\"; font-weight: %v; font-style: %s; src: %s; }\n",
			f.Family, weight, style, strings.Join(sources, ", "))
	}
	return sb.String(), nil
}
