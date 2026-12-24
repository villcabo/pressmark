// Package browser drives Chrome over CDP. There is no Puppeteer, no Node:
// just the Chrome already installed on the machine.
package browser

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/chromedp/cdproto/page"
	"github.com/chromedp/chromedp"
)

type PDFOptions struct {
	PaperWidth   float64 // inches
	PaperHeight  float64
	MarginTop    float64
	MarginRight  float64
	MarginBottom float64
	MarginLeft   float64
	Background   bool
	Scale        float64
	Header       string
	Footer       string
	ShowBands    bool
	Landscape    bool
}

type Chrome struct {
	alloc  context.CancelFunc
	ctx    context.Context
	cancel context.CancelFunc
}

// New starts Chrome exactly once. Converting 20 files should not start 20
// browsers: that's why the instance is reused.
func New(ctx context.Context, execPath string) (*Chrome, error) {
	opts := append(chromedp.DefaultExecAllocatorOptions[:],
		chromedp.NoSandbox,
		chromedp.DisableGPU,
		chromedp.Flag("hide-scrollbars", true),
		chromedp.Flag("disable-extensions", true),
	)
	if execPath != "" {
		opts = append(opts, chromedp.ExecPath(execPath))
	}
	allocCtx, allocCancel := chromedp.NewExecAllocator(ctx, opts...)
	taskCtx, taskCancel := chromedp.NewContext(allocCtx)

	if err := chromedp.Do(taskCtx); err != nil {
		taskCancel()
		allocCancel()
		return nil, fmt.Errorf("could not start Chrome: %w", err)
	}
	return &Chrome{alloc: allocCancel, ctx: taskCtx, cancel: taskCancel}, nil
}

func (c *Chrome) Close() {
	c.cancel()
	c.alloc()
}

// PDF loads the HTML and prints it.
//
// The HTML is written to a temp file NEXT TO the source .md and loaded with
// file://. It sounds convoluted and it isn't: it's the only thing that makes
// relative image paths resolve the way the author wrote them.
func (c *Chrome) PDF(htmlDoc []byte, baseDir string, opts PDFOptions, prep ...Prep) ([]byte, error) {
	tmp, err := os.CreateTemp(baseDir, ".pressmark-*.html")
	if err != nil {
		return nil, fmt.Errorf("could not create the temp file in %s: %w", baseDir, err)
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(htmlDoc); err != nil {
		tmp.Close()
		return nil, err
	}
	tmp.Close()

	abs, err := filepath.Abs(tmp.Name())
	if err != nil {
		return nil, err
	}

	ctx, cancel := context.WithTimeout(c.ctx, 90*time.Second)
	defer cancel()

	actions := []chromedp.Action[chromedp.Void]{
		chromedp.Navigate("file://" + abs),
		chromedp.WaitReady("body"),
		// Without this, a typeface still loading prints with the fallback font
		// and the document comes out with different metrics.
		AwaitJS(`document.fonts.ready`),
	}
	for _, p := range prep {
		actions = append(actions, p(&opts))
	}

	if err := chromedp.Do(ctx, actions...); err != nil {
		return nil, err
	}

	pdfOpts := []chromedp.PDFOption{
		chromedp.PDFMargins(opts.MarginTop, opts.MarginRight, opts.MarginBottom, opts.MarginLeft),
		// PreferCSSPageSize stays off: the size comes from theme.json, not from
		// an @page that slipped into the CSS. Single source of truth.
		func(p *page.PrintToPDFParams) {
			p.PaperWidth, p.PaperHeight = opts.PaperWidth, opts.PaperHeight
			p.PrintBackground = &opts.Background
			p.Landscape = &opts.Landscape
			p.Scale = opts.Scale
			p.DisplayHeaderFooter = &opts.ShowBands
			if opts.ShowBands {
				p.HeaderTemplate, p.FooterTemplate = opts.Header, opts.Footer
			}
		},
	}
	return chromedp.Run(ctx, chromedp.PrintToPDF(pdfOpts...))
}

// Prep is a step that runs with the page loaded and BEFORE printing. This is
// where mermaid comes in: it waits for its asynchronous render to resolve.
type Prep func(*PDFOptions) chromedp.Action[chromedp.Void]

// AwaitJS evaluates an expression and WAITS for its promise to resolve.
//
// This is the piece that makes mmdc unnecessary. The old script pre-rendered
// diagrams with a separate binary because "Puppeteer prints without waiting
// for mermaid's asynchronous render". That was true of the closed pipeline of
// md-to-pdf, not of CDP: driving Chrome ourselves lets us ask for
// awaitPromise and there is no race to lose.
func AwaitJS(expr string) chromedp.Action[chromedp.Void] {
	return chromedp.Evaluate[chromedp.Void](expr, chromedp.EvalAwaitPromise)
}
