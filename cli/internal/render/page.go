package render

import (
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/villcabo/pressmark/cli/internal/theme"
)

// Bleed marks the document whose cover is painted edge to edge.
const Bleed = "pm-bleed"

var (
	coverOpen  = regexp.MustCompile(`(?i)^\s*<h1[\s>]`)
	coverClose = regexp.MustCompile(`(?i)<hr[\s/>]`)
	anyHeading = regexp.MustCompile(`(?i)<h[1-6][\s>]`)
)

// OpensWithCover reports whether the body opens with a cover: an h1, then an
// <hr> with no other heading in between. Without that <hr> there is no telling
// where the cover ends, and a full-bleed page would swallow the first section.
func OpensWithCover(body []byte) bool {
	open := coverOpen.FindIndex(body)
	if open == nil {
		return false
	}
	rest := body[open[1]:]
	hr := coverClose.FindIndex(rest)
	return hr != nil && !anyHeading.Match(rest[:hr[0]])
}

// UsesMarginBoxes reports whether the bands are CSS margin boxes instead of
// printToPDF templates.
//
// Templates are stamped on every page, a full-bleed cover included; margin
// boxes can be switched off for one named page. It depends on the theme and
// not on the note, so a pack's bands look the same with and without a cover.
func UsesMarginBoxes(t *theme.Resolved) bool {
	return t.Cover != nil && isTrue(t.Cover.Bleed)
}

var marginBoxes = []string{"top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"}

// BleedCSS turns the cover into a named page with no margin. Everything up to
// the first <hr> belongs to it, and leaving that page is what breaks to the
// next.
//
// The widths are forced because content wider than the page makes Chrome
// shrink the whole document to fit it.
func BleedCSS(t *theme.Resolved) string {
	left, right := sideMargins(t, "0mm")
	off := make([]string, len(marginBoxes))
	for i, b := range marginBoxes {
		off[i] = "@" + b + " { content: none; }"
	}
	return "@page pm-cover { margin: 0; background: var(--cover-bg, var(--accent)); " + strings.Join(off, " ") + " }\n" +
		fmt.Sprintf(".%s > :not(hr ~ *) { page: pm-cover; margin-left: %s !important; margin-right: %s !important; }\n", Bleed, left, right) +
		fmt.Sprintf(".%s > table:not(hr ~ *) { width: calc(100%% - %s - %s) !important; }\n", Bleed, left, right) +
		fmt.Sprintf(".%s > hr:first-of-type { page-break-after: auto !important; border: none; margin: 0; height: 0; }\n", Bleed)
}

// MarginBoxCSS emits the header and footer as CSS margin boxes.
func MarginBoxCSS(t *theme.Resolved, vars map[string]string, title, locale string) (string, error) {
	var out []string
	for _, edge := range []struct {
		name string
		band *theme.Band
	}{{"top", t.Header}, {"bottom", t.Footer}} {
		b := edge.band
		if b == nil || !isTrue(b.Enabled) {
			continue
		}
		logo, err := assetURI(t, b.Logo)
		if err != nil {
			return "", err
		}
		line := "none"
		if isTrue(b.Rule) {
			line = "0.5pt solid var(--rule, #e4e7ea)"
		}
		place := "vertical-align: bottom; margin-bottom: 5mm; padding-bottom: 2mm; border-bottom: " + line + ";"
		if edge.name == "bottom" {
			place = "vertical-align: top; margin-top: 4mm; padding-top: 2mm; border-top: " + line + ";"
		}
		common := fmt.Sprintf("font-family: var(--font, sans-serif); font-size: %s; color: %s; %s",
			or(b.FontSize, "7pt"), or(b.Color, "#8a9099"), place)

		for _, side := range []struct {
			name string
			slot *theme.Localized
		}{{"left", b.Left}, {"center", b.Center}, {"right", b.Right}} {
			slot, picture := side.slot, ""
			if side.name == "left" && logo != "" {
				slot = nil
				picture = fmt.Sprintf(` width: 40%%; background: url("%s") no-repeat left bottom / auto %s; background-origin: content-box;`,
					logo, or(b.LogoHeight, "8mm"))
			}
			// An empty center would push the other two into equal thirds. The
			// outer boxes are always there so the rule spans the whole width.
			if side.name == "center" && slot == nil {
				continue
			}
			content := `""`
			if slot != nil {
				content = cssContent(slotParts(slot.Resolve(locale), vars, title))
			}
			out = append(out, fmt.Sprintf("@%s-%s { content: %s; text-align: %s; %s%s }",
				edge.name, side.name, content, side.name, common, picture))
		}
	}
	if len(out) == 0 {
		return "", nil
	}
	return "@page {\n" + strings.Join(out, "\n") + "\n}\n", nil
}

func coverLogo(t *theme.Resolved) (string, error) {
	src, err := assetURI(t, t.Cover.Logo)
	if err != nil || src == "" {
		return "", err
	}
	return fmt.Sprintf("<img class=\"pm-cover-logo\" alt=\"\" src=\"%s\" style=\"display:block;width:%s\">\n",
		src, or(t.Cover.LogoWidth, "50mm")), nil
}

func assetURI(t *theme.Resolved, name *string) (string, error) {
	if name == nil || *name == "" {
		return "", nil
	}
	uri, ok := t.Assets[*name]
	if !ok {
		return "", fmt.Errorf("theme %q: logo %q is not declared in assets", t.ID, *name)
	}
	return uri, nil
}

func sideMargins(t *theme.Resolved, fallback string) (left, right string) {
	if t.Page == nil || t.Page.Margin == nil {
		return fallback, fallback
	}
	return or(t.Page.Margin.Left, fallback), or(t.Page.Margin.Right, fallback)
}

func isTrue(b *bool) bool { return b != nil && *b }

func or(s *string, fallback string) string {
	if s == nil {
		return fallback
	}
	return *s
}

// slotPart is literal text, or a field only the printer can fill.
type slotPart struct{ text, field string }

var placeholder = regexp.MustCompile(`\{\{([^{}]+)\}\}`)

func slotParts(s string, vars map[string]string, title string) []slotPart {
	var parts []slotPart
	text := func(v string) {
		if v != "" {
			parts = append(parts, slotPart{text: v})
		}
	}
	last := 0
	for _, m := range placeholder.FindAllStringSubmatchIndex(s, -1) {
		text(s[last:m[0]])
		last = m[1]
		key := strings.TrimSpace(s[m[2]:m[3]])
		name, isVar := strings.CutPrefix(key, "vars.")
		value, found := vars[name]
		switch {
		case key == "page" || key == "pages" || key == "date" || key == "file":
			parts = append(parts, slotPart{field: key})
		case key == "title":
			text(title)
		case strings.HasPrefix(key, "fm."):
			// A note without the field prints nothing: the placeholder is the
			// format's business, not something the reader should see.
			text(vars[key])
		case isVar && found:
			text(value)
		default:
			text(s[m[0]:m[1]])
		}
	}
	text(s[last:])
	return parts
}

func cssContent(parts []slotPart) string {
	if len(parts) == 0 {
		return `""`
	}
	out := make([]string, len(parts))
	for i, p := range parts {
		switch p.field {
		case "":
			out[i] = cssString(p.text)
		case "page":
			out[i] = "counter(page)"
		case "pages":
			out[i] = "counter(pages)"
		case "date":
			out[i] = cssString(time.Now().Format(time.DateOnly))
		default:
			// CSS has no counterpart for the file's address.
			out[i] = `""`
		}
	}
	return strings.Join(out, " ")
}

// cssString quotes s. It escapes < too: the string sits inside a <style>
// element.
func cssString(s string) string {
	var sb strings.Builder
	sb.WriteByte('"')
	for _, r := range s {
		if strings.ContainsRune("\\\"<\n\r", r) {
			fmt.Fprintf(&sb, `\%x `, r)
			continue
		}
		sb.WriteRune(r)
	}
	sb.WriteByte('"')
	return sb.String()
}
