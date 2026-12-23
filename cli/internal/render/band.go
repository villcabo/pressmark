package render

import (
	"fmt"
	"html"
	"strings"

	"github.com/villcabo/pressmark/cli/internal/theme"
)

// Chrome renders the header and footer in a context SEPARATE from the
// document: they don't see the page CSS and don't inherit font size.
// Everything goes in inline styles, and the size has to be declared or it
// comes out illegible.
//
// We inject the side margin ourselves from page.margin. That's the whole
// point: in the old format it was hand-written in the template and ended up
// 1mm off from the body across the 6 themes.
func BandHTML(t *theme.Resolved, b *theme.Band, vars map[string]string, title, locale string) (string, error) {
	if b == nil || !isTrue(b.Enabled) {
		return "<span></span>", nil // Chrome requires something; a real empty string breaks it
	}
	logo, err := assetURI(t, b.Logo)
	if err != nil {
		return "", err
	}

	left, right := sideMargins(t, "0")
	var sb strings.Builder
	fmt.Fprintf(&sb, `<div style="width:100%%;box-sizing:border-box;`+
		`font-family:'Inter','Segoe UI',sans-serif;font-size:%s;color:%s;`+
		`padding:0 %s 0 %s;display:flex;justify-content:space-between;align-items:center;`,
		or(b.FontSize, "7pt"), or(b.Color, "#8a9099"), right, left)
	if isTrue(b.Rule) {
		sb.WriteString("border-top:0.5pt solid #e4e7ea;padding-top:2mm;")
	}
	sb.WriteString(`">`)

	// Always three slots, even if empty: otherwise flex throws the centering off.
	for i, s := range []*theme.Localized{b.Left, b.Center, b.Right} {
		sb.WriteString("<span>")
		switch {
		case i == 0 && logo != "":
			fmt.Fprintf(&sb, `<img src="%s" style="height:%s">`, logo, or(b.LogoHeight, "8mm"))
		case s != nil:
			sb.WriteString(templateContent(slotParts(s.Resolve(locale), vars, title)))
		}
		sb.WriteString("</span>")
	}
	sb.WriteString("</div>")
	return sb.String(), nil
}

// MergeVars joins the theme's vars with the frontmatter fields, which become
// accessible as {{fm.key}}. That way a footer can carry the document's
// system or environment without the theme knowing anything about that
// document.
func MergeVars(vars map[string]theme.Localized, fm map[string]string, locale string) map[string]string {
	out := make(map[string]string, len(vars)+len(fm))
	for k, v := range vars {
		out[k] = v.Resolve(locale)
	}
	for k, v := range fm {
		out["fm."+k] = v
	}
	return out
}

// templateContent writes the parts for a printToPDF template. Chrome fills in
// the elements carrying these classes on its own.
func templateContent(parts []slotPart) string {
	classes := map[string]string{"page": "pageNumber", "pages": "totalPages", "date": "date", "file": "url"}
	var sb strings.Builder
	for _, p := range parts {
		if p.field == "" {
			sb.WriteString(html.EscapeString(p.text))
			continue
		}
		fmt.Fprintf(&sb, `<span class="%s"></span>`, classes[p.field])
	}
	return sb.String()
}
