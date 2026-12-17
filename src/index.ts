import type { Plugin } from 'vite';
import * as cheerio from 'cheerio';

export interface PreloadDeferredStylesOptions {
    // Опции будут добавлены в будущих версиях
}

export const DEFERRED_STYLES_MARKER = 'data-preload-deferred-styles';
export const DEFERRED_STYLES_LOADER_ATTR =
    'data-preload-deferred-styles-loader';
export const DEFERRED_STYLES_MEDIA = 'print';

// Классический inline-скрипт (без src и без type="module"), совместимый со строгим CSP:
// ES5-конструкции, без eval/new Function/document.write/innerHTML/on*-атрибутов.
//
// Тело скрипта статично, поэтому SHA-256 хеш (если script-src использует хеши)
// одинаков между сборками.
//
// Для <link rel="stylesheet" media="print"> браузер не заполняет link.sheet,
// пока media не станет подходящим, поэтому дополнительно проверяется, что ресурс
// уже загружен (performance.getEntriesByType('resource')), а на будущие загрузки
// вешается addEventListener('load', ...).
export const DEFERRED_STYLES_LOADER_SCRIPT = [
    '(function(){',
    'var MARKER="' + DEFERRED_STYLES_MARKER + '";',
    'var DONE="' + DEFERRED_STYLES_LOADER_ATTR + '";',
    'var links=document.querySelectorAll("link["+MARKER+"][media=' +
        DEFERRED_STYLES_MEDIA +
        ']");',
    'var loaded=[];',
    'try{',
    'if(window.performance&&performance.getEntriesByType){',
    'var entries=performance.getEntriesByType("resource");',
    'for(var j=0;j<entries.length;j++){loaded.push(entries[j].name);}',
    '}',
    '}catch(e){}',
    'function apply(link){link.setAttribute("media","all");}',
    'for(var i=0;i<links.length;i++){',
    'var link=links[i];',
    'if(link.hasAttribute(DONE)){continue;}',
    'link.setAttribute(DONE,"1");',
    'if(link.sheet){apply(link);continue;}',
    'var isLoaded=false;',
    'for(var k=0;k<loaded.length;k++){if(loaded[k]===link.href){isLoaded=true;break;}}',
    'if(isLoaded){apply(link);continue;}',
    '(function(el){',
    'el.addEventListener("load",function(){apply(el);},false);',
    '})(link);',
    '}',
    '})();',
].join('');

type Cheerio = ReturnType<typeof cheerio.load>;
type Selection = ReturnType<Cheerio>;

const CLASSIC_SCRIPT_TYPES = [
    '',
    'text/javascript',
    'application/javascript',
    'application/ecmascript',
    'text/ecmascript',
];

const STYLESHEET_SELECTOR = 'link[rel="stylesheet"]';
const PRELOAD_SELECTOR = 'link[rel="preload"][as="style"]';
const MODULE_SCRIPT_SELECTOR = 'head script[type="module"][src]';

function hasRel($element: Selection, value: string): boolean {
    return ($element.attr('rel') ?? '')
        .toLowerCase()
        .split(/\s+/)
        .includes(value);
}

function getExternalHref($stylesheet: Selection): string | null {
    const href = $stylesheet.attr('href');
    if (!href || href.startsWith('#')) {
        return null;
    }

    return href;
}

function isMatchingPreload($preload: Selection, href: string): boolean {
    if ($preload.length === 0) {
        return false;
    }

    const media = ($preload.attr('media') ?? 'all').trim().toLowerCase();

    return (
        hasRel($preload, 'preload') &&
        ($preload.attr('as') ?? '').trim().toLowerCase() === 'style' &&
        (media === '' || media === 'all') &&
        $preload.attr('href') === href
    );
}

function findMatchingPreload(
    $: Cheerio,
    $stylesheet: Selection,
    href: string
): Selection | null {
    const $prev = $stylesheet.prev();
    if (isMatchingPreload($prev, href)) {
        return $prev;
    }

    const $sibling = $stylesheet
        .siblings(PRELOAD_SELECTOR)
        .filter((_, element) => isMatchingPreload($(element), href))
        .first();

    return $sibling.length > 0 ? $sibling : null;
}

function ensurePreload(
    $: Cheerio,
    $stylesheet: Selection,
    href: string
): Selection {
    const $existing = findMatchingPreload($, $stylesheet, href);
    if ($existing) {
        return $existing;
    }

    const $preload = $('<link rel="preload" as="style" crossorigin>').attr(
        'href',
        href
    );
    $stylesheet.before($preload);
    return $preload;
}

function deferStylesheet($stylesheet: Selection): void {
    $stylesheet.removeAttr('onload');
    $stylesheet.attr('media', DEFERRED_STYLES_MEDIA);
    $stylesheet.attr(DEFERRED_STYLES_MARKER, '');
}

function isClassicInlineScript($script: Selection): boolean {
    if ($script.attr('src') !== undefined) {
        return false;
    }

    const typeToken = ($script.attr('type') ?? '')
        .trim()
        .toLowerCase()
        .split(';')[0]
        .trim();

    return CLASSIC_SCRIPT_TYPES.includes(typeToken);
}

function isLoaderScript($script: Selection): boolean {
    if (!isClassicInlineScript($script)) {
        return false;
    }

    return (
        $script.attr(DEFERRED_STYLES_LOADER_ATTR) !== undefined ||
        $script.text().includes(DEFERRED_STYLES_MARKER)
    );
}

function removeLoaderScripts($: Cheerio): void {
    $('script')
        .filter((_, element) => isLoaderScript($(element)))
        .remove();
}

function createLoaderScript($: Cheerio): Selection {
    return $('<script>')
        .attr(DEFERRED_STYLES_LOADER_ATTR, '')
        .text(DEFERRED_STYLES_LOADER_SCRIPT);
}

function insertLoaderScript(
    $: Cheerio,
    $firstModuleScript: Selection,
    $lastStylesheet: Selection
): void {
    const $loaderScript = createLoaderScript($);

    if ($firstModuleScript.length > 0) {
        $firstModuleScript.before($loaderScript);
        return;
    }

    const $head = $('head').first();
    if ($head.length > 0) {
        $head.append($loaderScript);
        return;
    }

    $lastStylesheet.after($loaderScript);
}

function modifyOriginalStyles(html: string): string {
    const $: Cheerio = cheerio.load(html);

    const $stylesheets = $(STYLESHEET_SELECTOR);

    if ($stylesheets.length === 0) {
        return html;
    }

    removeLoaderScripts($);

    const $firstModuleScript = $(MODULE_SCRIPT_SELECTOR).first();
    const pairs: { $preload: Selection; $stylesheet: Selection }[] = [];

    $stylesheets.each((_, element) => {
        const $stylesheet = $(element);
        const href = getExternalHref($stylesheet);

        if (href === null) {
            return;
        }

        const $preload = ensurePreload($, $stylesheet, href);
        deferStylesheet($stylesheet);
        pairs.push({ $preload, $stylesheet });
    });

    if (pairs.length === 0) {
        return $.html();
    }

    if ($firstModuleScript.length > 0) {
        // Инвариант: каждый новый узел вставляется непосредственно перед одним
        // и тем же фиксированным anchor (первым module-скриптом). Поэтому
        // итоговый порядок перед anchor равен порядку вставки. Вставляем
        // в прямом порядке: preload, stylesheet, preload, stylesheet, ...
        for (const { $preload, $stylesheet } of pairs) {
            $firstModuleScript.before($preload);
            $firstModuleScript.before($stylesheet);
        }
    }

    insertLoaderScript($, $firstModuleScript, $stylesheets.last());

    return $.html();
}

/**
 * Vite плагин для предзагрузки и отложенного применения стилей
 */
export function preloadDeferredStyles(): Plugin {
    return {
        name: 'vite-plugin-preload-deferred-styles',
        apply: 'build',
        transformIndexHtml(html: string) {
            return modifyOriginalStyles(html);
        },
    };
}

export default preloadDeferredStyles;
