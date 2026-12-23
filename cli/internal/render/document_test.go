package render

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/villcabo/pressmark/cli/internal/theme"
)

func TestDocumentConformance(t *testing.T) {
	raw, err := os.ReadFile("../../../testdata/conformance/document.json")
	if err != nil {
		t.Fatalf("could not read the cases: %v", err)
	}
	var fixture struct {
		Lang  string            `json:"lang"`
		Vars  map[string]string `json:"vars"`
		Cases []struct {
			Name        string      `json:"name"`
			Why         string      `json:"why"`
			Title       string      `json:"title"`
			Theme       theme.Theme `json:"theme"`
			Body        string      `json:"body"`
			Contains    []string    `json:"contains"`
			Lacks       []string    `json:"lacks"`
			Header      *string     `json:"header"`
			Footer      *string     `json:"footer"`
			ExpectError string      `json:"expectError"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatalf("invalid document.json: %v", err)
	}
	if len(fixture.Cases) == 0 {
		t.Fatal("document.json is empty")
	}

	for _, c := range fixture.Cases {
		t.Run(c.Name, func(t *testing.T) {
			r := &theme.Resolved{Theme: c.Theme}
			doc, err := HTML(Doc{Title: c.Title, Body: []byte(c.Body), Lang: fixture.Lang, Theme: r, Vars: fixture.Vars})
			if c.ExpectError != "" {
				if err == nil || !strings.Contains(err.Error(), c.ExpectError) {
					t.Fatalf("%s\n  want an error with %q, got %v", c.Why, c.ExpectError, err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			for _, s := range c.Contains {
				if !strings.Contains(string(doc), s) {
					t.Errorf("%s\n  missing %q in\n%s", c.Why, s, doc)
				}
			}
			for _, s := range c.Lacks {
				if strings.Contains(string(doc), s) {
					t.Errorf("%s\n  should not contain %q", c.Why, s)
				}
			}
			for _, b := range []struct {
				want *string
				band *theme.Band
			}{{c.Header, r.Header}, {c.Footer, r.Footer}} {
				if b.want == nil {
					continue
				}
				if got := band(t, r, b.band, fixture.Vars, c.Title, fixture.Lang); got != *b.want {
					t.Errorf("%s\n  want %s\n  got  %s", c.Why, *b.want, got)
				}
			}
		})
	}
}
