import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import preloadDeferredStyles, {
    DEFERRED_STYLES_LOADER_ATTR,
    DEFERRED_STYLES_LOADER_SCRIPT,
    DEFERRED_STYLES_MARKER,
    preloadDeferredStyles as namedExport,
} from '../src/index.js';

type Cheerio = ReturnType<typeof cheerio.load>;
type Selection = ReturnType<Cheerio>;

function invokeHook(hook: unknown, html: string): string {
    assert.equal(typeof hook, 'function', 'transformIndexHtml hook must exist');
    return (hook as (html: string) => string).call(null, html);
}

function transform(html: string): string {
    const plugin = preloadDeferredStyles();
    return invokeHook(plugin.transformIndexHtml, html);
}

function load(html: string): Cheerio {
    return cheerio.load(html);
}

function getStylesheets($: Cheerio): Selection {
    return $('link[rel="stylesheet"]');
}

function getPreloads($: Cheerio): Selection {
    return $('link[rel="preload"][as="style"]');
}

function getLoaderScripts($: Cheerio): Selection {
    return $('script').filter((_, element) => {
        return $(element).attr(DEFERRED_STYLES_LOADER_ATTR) !== undefined;
    });
}

function allLinkAttributes($: Cheerio): string[] {
    const attrs: string[] = [];
    $('*').each((_, element) => {
        const node = element as unknown as { attribs?: Record<string, string> };
        for (const name of Object.keys(node.attribs ?? {})) {
            attrs.push(name.toLowerCase());
        }
    });
    return attrs;
}

const HTML_WITH_MODULE_SCRIPT = `<!doctype html>
<html lang="en">
    <head>
        <meta charset="utf-8" />
        <link rel="preload" href="/assets/app.css" as="style" crossorigin />
        <link rel="stylesheet" href="/assets/app.css" />
        <link rel="stylesheet" href="/assets/extra.css" />
        <script type="module" src="/assets/app.js"></script>
    </head>
    <body>
        <div id="app"></div>
    </body>
</html>`;

const HTML_WITHOUT_MODULE_SCRIPT = `<!doctype html>
<html lang="en">
    <head>
        <link rel="stylesheet" href="/assets/app.css" />
    </head>
    <body>
        <div id="app"></div>
    </body>
</html>`;

test('public API: named export и default export возвращают плагин', () => {
    assert.equal(typeof preloadDeferredStyles, 'function');
    assert.equal(preloadDeferredStyles, namedExport);

    const plugin = preloadDeferredStyles();
    assert.equal(plugin.name, 'vite-plugin-preload-deferred-styles');
    assert.equal(plugin.apply, 'build');
    assert.equal(typeof plugin.transformIndexHtml, 'function');
});

test('никаких on*-атрибутов в результате', () => {
    const result = transform(HTML_WITH_MODULE_SCRIPT);
    const $ = load(result);

    for (const attr of allLinkAttributes($)) {
        assert.ok(!/^on/i.test(attr), `unexpected event attribute: ${attr}`);
    }

    assert.ok(
        !/\son[a-z]+\s*=/i.test(result),
        'raw HTML must not contain on* attributes'
    );
    assert.ok(!result.includes('onload'), 'result must not contain onload');
});

test('stylesheet получает marker и media="print", preload стоит перед ним', () => {
    const result = transform(HTML_WITH_MODULE_SCRIPT);
    const $ = load(result);

    const $stylesheets = getStylesheets($);
    assert.equal($stylesheets.length, 2);

    $stylesheets.each((_, element) => {
        const $stylesheet = $(element);
        const href = $stylesheet.attr('href');
        assert.equal($stylesheet.attr('media'), 'print');
        assert.ok($stylesheet.attr(DEFERRED_STYLES_MARKER) !== undefined);

        const $prev = $stylesheet.prev();
        assert.ok(
            $prev.is('link[rel="preload"][as="style"]'),
            'preload must precede stylesheet'
        );
        assert.equal($prev.attr('href'), href);
        assert.ok($prev.attr('crossorigin') !== undefined);
    });
});

test('существующий preload переиспользуется, второй не добавляется', () => {
    const result = transform(HTML_WITH_MODULE_SCRIPT);
    const $ = load(result);

    const preloads = getPreloads($)
        .toArray()
        .map((el) => $(el).attr('href'));
    assert.deepEqual(preloads, ['/assets/app.css', '/assets/extra.css']);
});

test('ровно один классический inline-скрипт стоит после обработанных ссылок', () => {
    const result = transform(HTML_WITH_MODULE_SCRIPT);
    const $ = load(result);

    const $scripts = getLoaderScripts($);
    assert.equal($scripts.length, 1);

    const $script = $scripts.first();
    assert.equal($script.attr('src'), undefined);
    assert.equal($script.attr('type'), undefined);
    assert.equal($script.text(), DEFERRED_STYLES_LOADER_SCRIPT);

    const $firstModule = $('head script[type="module"][src]').first();
    const $stylesheets = getStylesheets($);

    assert.ok(
        $script.index() > $stylesheets.last().index() ||
            $script[0] === $firstModule.prev()[0],
        'script must come after stylesheets'
    );
    assert.equal(
        $firstModule.prev()[0],
        $script[0],
        'script must be right before the module script'
    );
});

test('тело скрипта: ES5, без eval/new Function/document.write/innerHTML/on*-атрибутов', () => {
    const body = DEFERRED_STYLES_LOADER_SCRIPT;

    assert.ok(!/\beval\s*\(/.test(body));
    assert.ok(!/new\s+Function\b/.test(body));
    assert.ok(!/document\.write\b/.test(body));
    assert.ok(!/innerHTML\b/.test(body));
    assert.ok(!/\son[a-z]+\s*=/i.test(body));
    assert.ok(!/<script/i.test(body));
    assert.ok(!/\b(let|const|class)\b/.test(body));
    assert.ok(!/=>/.test(body));
    assert.ok(
        body.includes("addEventListener('load'") ||
            body.includes('addEventListener("load"')
    );
    assert.ok(body.includes('link.sheet'));
    assert.ok(body.includes(DEFERRED_STYLES_MARKER));
});

test('тело скрипта детерминировано: SHA-256 совпадает между сборками', () => {
    const first = transform(HTML_WITH_MODULE_SCRIPT);
    const second = transform(HTML_WITH_MODULE_SCRIPT);

    const hash = (html: string) => {
        const $ = load(html);
        const body = getLoaderScripts($).first().text();
        return createHash('sha256').update(body, 'utf8').digest('hex');
    };

    assert.equal(first, second);
    assert.equal(hash(first), hash(second));

    const $ = load(first);
    const rawScript = $('script')
        .filter((_, el) => {
            return $(el).attr(DEFERRED_STYLES_LOADER_ATTR) !== undefined;
        })
        .first();
    assert.equal(
        rawScript.text(),
        DEFERRED_STYLES_LOADER_SCRIPT,
        'script body must not depend on HTML content'
    );
});

test('несколько stylesheet: порядок preload и stylesheet сохраняется', () => {
    const result = transform(HTML_WITH_MODULE_SCRIPT);
    const $ = load(result);

    const ordered = $('head')
        .children('link')
        .toArray()
        .map((el) => $(el).attr('href'));

    assert.deepEqual(ordered, [
        '/assets/app.css',
        '/assets/app.css',
        '/assets/extra.css',
        '/assets/extra.css',
    ]);
});

test('повторный transformIndexHtml идемпотентен', () => {
    const first = transform(HTML_WITH_MODULE_SCRIPT);
    const second = transform(first);
    const third = transform(second);

    assert.equal(second, first);
    assert.equal(third, first);

    const $ = load(second);
    assert.equal(getLoaderScripts($).length, 1);
    assert.equal(getPreloads($).length, 2);
    assert.equal(getStylesheets($).length, 2);
});

test('HTML без внешних stylesheet: скрипт не добавляется', () => {
    const html = `<!doctype html>
<html>
    <head>
        <style>body { margin: 0 }</style>
        <link rel="stylesheet" href="#inline-styles" />
    </head>
    <body></body>
</html>`;

    const result = transform(html);
    const $ = load(result);

    assert.equal(getLoaderScripts($).length, 0);
    assert.ok(!result.includes(DEFERRED_STYLES_LOADER_ATTR));
});

test('HTML без module-скрипта: скрипт идёт после ссылок в конце head', () => {
    const result = transform(HTML_WITHOUT_MODULE_SCRIPT);
    const $ = load(result);

    const $script = getLoaderScripts($);
    assert.equal($script.length, 1);

    const $head = $('head').first();
    assert.equal($head.children('script').last()[0], $script[0]);
    assert.ok($script.index() > getStylesheets($).last().index());
    assert.ok($script.index() > getPreloads($).last().index());
});

test('ссылки переносятся перед первым module-скриптом', () => {
    const html = `<!doctype html>
<html>
    <head>
        <meta charset="utf-8" />
        <link rel="stylesheet" href="/assets/app.css" />
        <link rel="stylesheet" href="/assets/extra.css" />
        <script type="module" src="/assets/app.js"></script>
    </head>
    <body></body>
</html>`;

    const result = transform(html);
    const $ = load(result);

    const headChildren = $('head')
        .children()
        .toArray()
        .map((el) => {
            const $el = $(el);
            return $el.is('link')
                ? `link:${$el.attr('href')}`
                : `${$el[0].tagName}:${$el.attr('src') ?? ''}`;
        });

    assert.deepEqual(headChildren, [
        'meta:',
        'link:/assets/app.css',
        'link:/assets/app.css',
        'link:/assets/extra.css',
        'link:/assets/extra.css',
        'script:',
        'script:/assets/app.js',
    ]);

    const $firstModule = $('head script[type="module"][src]').first();
    assert.equal($firstModule.prev()[0], getLoaderScripts($)[0]);
    assert.ok(getStylesheets($).last().index() < $firstModule.index());
    assert.ok(getPreloads($).last().index() < $firstModule.index());
});
