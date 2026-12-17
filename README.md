# vite-plugin-preload-deferred-styles

[![npm version](https://img.shields.io/npm/v/@budarin/vite-plugin-preload-deferred-styles.svg)](https://www.npmjs.com/package/@budarin/vite-plugin-preload-deferred-styles)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

**English** | [Русский](./README.ru.md)

A Vite plugin that helps avoid render-blocking stylesheets. It runs in **build** mode only.

**Requirements:** [Vite](https://vite.dev/) 8 or later.

## ⚠️ The problem

Modern web applications often render important content that must appear **instantly**. However, on a **slow network** users see a blank screen until every CSS file has loaded, which hurts the user experience.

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
    <!-- NOT visible until styles have loaded! -->
</body>
```

**Result:** users see a **blank screen** instead of content, which is especially bad for:

- **SPAs** - content is not visible until JavaScript initializes
- **Landing pages** - potential customers are lost
- **News sites** - readers leave
- **E-commerce** - lower conversion

## ✅ The solution

The plugin automatically optimizes stylesheet loading so content appears immediately:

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
    <!-- A preload tag before each stylesheet -->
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
        data-preload-deferred-styles
    />

    <link rel="preload" href="/main.css" as="style" crossorigin />
    <link
        rel="stylesheet"
        href="/main.css"
        media="print"
        data-preload-deferred-styles
    />

    <!-- One inline module script after the processed links -->
    <script type="module" data-preload-deferred-styles-loader>
        (function () {
            var MARKER = 'data-preload-deferred-styles';
            var DONE = 'data-preload-deferred-styles-loader';
            var links = document.querySelectorAll(
                'link[' + MARKER + '][media=print]'
            );
            var loaded = [];
            try {
                if (window.performance && performance.getEntriesByType) {
                    var entries = performance.getEntriesByType('resource');
                    for (var j = 0; j < entries.length; j++) {
                        loaded.push(entries[j].name);
                    }
                }
            } catch (e) {}
            function apply(link) {
                link.setAttribute('media', 'all');
            }
            for (var i = 0; i < links.length; i++) {
                var link = links[i];
                if (link.hasAttribute(DONE)) {
                    continue;
                }
                link.setAttribute(DONE, '1');
                if (link.sheet) {
                    apply(link);
                    continue;
                }
                var isLoaded = false;
                for (var k = 0; k < loaded.length; k++) {
                    if (loaded[k] === link.href) {
                        isLoaded = true;
                        break;
                    }
                }
                if (isLoaded) {
                    apply(link);
                    continue;
                }
                (function (el) {
                    el.addEventListener(
                        'load',
                        function () {
                            apply(el);
                        },
                        false
                    );
                })(link);
            }
        })();
    </script>
</head>
<body>
    <style>
        /* inline styles */
    </style>

    <h1>Important information</h1>
    <!-- VISIBLE IMMEDIATELY! -->
</body>
```

**Result:** users see content **instantly**, while stylesheets load in the background.

## 🔧 How it works

The plugin uses deferred stylesheet loading without inline event handlers:

1. **Scans the HTML** and finds all external stylesheets (inline `<style>` and `href="#..."` are skipped)
2. **Creates preload tags** (`rel="preload" as="style" crossorigin`); a suitable preload with the same `href` that already sits right before the stylesheet is reused
3. **Modifies the original stylesheets** by adding `media="print"` and the `data-preload-deferred-styles` marker
4. **Moves** preloads and stylesheets before the first `<script type="module" src>` in `<head>` (if there is none, the preload is inserted right before the stylesheet)
5. **Inserts a single inline module script** (`<script type="module" data-preload-deferred-styles-loader>`, without `src`) after the processed links (before the first module script, or at the end of `<head>` when there is none). Because `type="module"` scripts are deferred by specification (executed after the document is parsed), the loader runs regardless of where a head sorter such as `capo.js` moves it, and does not break the recommended head order (which places module scripts after stylesheets). The script only touches marked links, switches their `media` from `print` to `all` on the `load` event via `addEventListener`, and applies the stylesheet immediately when it is already loaded (`link.sheet` or an entry in `performance.getEntriesByType('resource')`)

**Principle:** stylesheets with `media="print"` do not block rendering and are applied to the screen automatically once loaded.

> ⚠️ **Important:** the plugin is only useful when the stylesheets are not required to render the content that is already in the HTML. If styles are critical for the first paint, inline them.

### 🔒 Strict CSP

Previously the plugin emitted `onload="this.media='all'"`, but a strict CSP (`script-src 'sha256-...' 'strict-dynamic'`, without `'unsafe-inline'` and `'unsafe-hashes'`) blocks inline event handlers. The plugin now emits one inline module `<script type="module" data-preload-deferred-styles-loader>` (no `src`):

- the script body is static (ES5, no `eval`, `new Function`, `document.write`, `innerHTML` or `on*` attributes), so its SHA-256 hash is **stable between builds**;
- it runs deferred (after the document is parsed), so it finds the stylesheet links even if a head sorter like `capo.js` moves it above them;
- it does not create any external JS files.

**If your page policy uses hashes** (`script-src 'sha256-...'`), the hash of this inline module script must be added to `script-src` on the build side (inline scripts are allowed in a strict CSP without `'unsafe-inline'` when their hash is listed). The hash is computed over the exact script body (without the `<script>` tag and its attributes):

```bash
node -e "const c=require('crypto');const fs=require('fs');const html=fs.readFileSync('dist/index.html','utf8');const m=html.match(/<script type=\"module\" data-preload-deferred-styles-loader[^>]*>([\s\S]*?)<\/script>/);console.log(\"'sha256-\"+c.createHash('sha256').update(m[1],'utf8').digest('base64')+\"'\")"
```

The script body is also exported from the package as `DEFERRED_STYLES_LOADER_SCRIPT`:

```js
import { DEFERRED_STYLES_LOADER_SCRIPT } from '@budarin/vite-plugin-preload-deferred-styles';
import { createHash } from 'node:crypto';

const hash = `'sha256-${createHash('sha256').update(DEFERRED_STYLES_LOADER_SCRIPT, 'utf8').digest('base64')}'`;
```

## 🎯 When you need the plugin

- **SPAs** - presentational content must be visible before JavaScript initializes
- **Landing pages** - important content must be visible right away
- **News sites** - articles must load instantly
- **E-commerce** - products must render without delay
- **Blogs** - text content must be available immediately

## ❌ When NOT to use

The plugin is **not** suitable if:

- **Critical styles** - styles are required to render the content that is in the HTML
- **"Above the fold" styles** - styles for the visible part of the page
- **Base styles** - reset, normalize, base document styles
- **Styles for inline content** - styles for content that must be styled immediately

**In these cases** use inline styles or critical CSS.

## 🚫 Exceptions

- Inline styles (`<style>...</style>` and `href="#inline-styles"`)

### Examples of exceptions:

```html
<!-- Skipped - style tag -->
<style>
    body {
        margin: 0;
    }
</style>

<!-- Skipped - hash link -->
<link rel="stylesheet" href="#inline-styles" />
```

## 📦 Installation

```bash
npm install @budarin/vite-plugin-preload-deferred-styles
```

## 🛠 Usage

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import { preloadDeferredStyles } from '@budarin/vite-plugin-preload-deferred-styles';

export default defineConfig({
    plugins: [preloadDeferredStyles()],
});
```

The default export is also available: `import preloadDeferredStyles from '@budarin/vite-plugin-preload-deferred-styles'`.

## 📄 License

MIT
