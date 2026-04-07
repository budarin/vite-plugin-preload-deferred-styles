# vite-plugin-preload-deferred-styles

[![npm version](https://img.shields.io/npm/v/@budarin/vite-plugin-preload-deferred-styles.svg)](https://www.npmjs.com/package/@budarin/vite-plugin-preload-deferred-styles)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Russian documentation: (https://github.com/budarin/vite-plugin-preload-deferred-styles/blob/master/README.ru.md)

A Vite plugin that helps avoid render-blocking stylesheets. It runs in **build** mode only.

**Requirements:** [Vite](https://vite.dev/) 8 or later.

## The problem

Modern web apps often ship pages where important content should appear **immediately**. On a **slow connection**, users may see a blank screen until every CSS file has loaded, which hurts UX.

### Without the plugin:

```html
<head>
    <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Roboto"
    />
    <link rel="stylesheet" href="/bootstrap.css" />
    <link rel="stylesheet" href="/main.css" />
</head>
<body>
    <h1>Important information</h1>
    <!-- NOT VISIBLE until styles load! -->
</body>
```

**Result:** Users see a **blank screen** instead of content. That is especially painful for:

- **SPAs** — content stays hidden until JavaScript boots
- **Landing pages** — you lose potential customers
- **News sites** — readers bounce
- **E‑commerce** — conversion drops

## The solution

The plugin optimizes how styles load so content can show up right away:

### Before:

```html
<head>
    <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Roboto"
    />
    <link rel="stylesheet" href="/main.css" />
</head>
<body>
    <h1>Important information</h1>
    <!-- NOT VISIBLE -->
</body>
```

### After:

```html
<head>
    <!-- Preload before each stylesheet -->
    <link
        rel="preload"
        href="https://fonts.googleapis.com/css2?family=Roboto"
        as="style"
        crossorigin
    />
    <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Roboto"
        media="print"
        onload="this.media='all'"
    />

    <link rel="preload" href="/main.css" as="style" crossorigin />
    <link
        rel="stylesheet"
        href="/main.css"
        media="print"
        onload="this.media='all'"
    />
</head>
<body>
    <style>
        /* inline styles */
    </style>

    <h1>Important information</h1>
    <!-- VISIBLE RIGHT AWAY! -->
</body>
```

**Result:** Users see content **immediately** while styles continue loading in the background.

## How it works

The plugin uses a deferred stylesheet pattern:

1. **Scans HTML** for external stylesheets (inline styles are not handled the same way)
2. **Adds `<link rel="preload" as="style">`** so downloads can start early
3. **Updates the original `<link rel="stylesheet">`** with `media="print"` and `onload="this.media='all'"`

**Idea:** Stylesheets with `media="print"` do not block rendering; after load, `onload` switches them to apply to the screen.

> **Note:** This is useful only when the loaded CSS is **not** required for the first paint of HTML content. If styles are critical for the initial view, keep them inline or use critical CSS.

## When to use it

- **SPAs** — marketing or static content in HTML should show before JS runs
- **Landing pages** — key content should appear instantly
- **News sites** — articles should be readable as soon as possible
- **E‑commerce** — product info should not wait on non-critical CSS
- **Blogs** — text should be readable immediately

## When not to use it

The plugin is **not** a good fit when:

- **Critical CSS** — the stylesheet is required for correct first paint
- **Above-the-fold styles** — styles for what users see first
- **Base styles** — reset, normalize, or document-wide defaults
- **Styles for inline content** — anything that must look correct on first paint

In those cases, prefer inline styles or critical CSS.

## Exclusions

- Inline `<style>...</style>` blocks
- Stylesheet links with `href="#..."` (e.g. `href="#inline-styles"`)

### Examples of excluded markup:

```html
<!-- Excluded: style tag -->
<style>
    body {
        margin: 0;
    }
</style>

<!-- Excluded: anchor href -->
<link rel="stylesheet" href="#inline-styles" />
```

## Installation

```bash
npm install @budarin/vite-plugin-preload-deferred-styles
```

## Usage

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import { preloadDeferredStyles } from '@budarin/vite-plugin-preload-deferred-styles';

export default defineConfig({
    plugins: [preloadDeferredStyles()],
});
```

## License

MIT
