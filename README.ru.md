# vite-plugin-preload-deferred-styles

[![npm version](https://img.shields.io/npm/v/@budarin/vite-plugin-preload-deferred-styles.svg)](https://www.npmjs.com/package/@budarin/vite-plugin-preload-deferred-styles)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Vite плагин для предотвращения блокировки рендеринга стилями. Работает только в build режиме.

## ⚠️ Проблема

Современные веб-приложения часто генерируют страницы с важным контентом, который должен отображаться **мгновенно**. Однако при **медленном интернете** пользователи видят белый экран до полной загрузки всех CSS файлов, что критично влияет на пользовательский опыт.

### Что происходит без плагина:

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
    <h1>Важная информация</h1>
    <!-- НЕ ВИДНА до загрузки стилей! -->
</body>
```

**Результат:** Пользователи видят **белый экран** вместо контента, что особенно критично для:

- **SPA приложений** - контент не виден до инициализации JavaScript
- **Landing страниц** - потеря потенциальных клиентов
- **Новостных сайтов** - читатели уходят с сайта
- **E-commerce** - снижение конверсии

## ✅ Решение

Плагин автоматически оптимизирует загрузку стилей, позволяя контенту отображаться мгновенно:

### До:

```html
<head>
    <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Roboto"
    />
    <link rel="stylesheet" href="/main.css" />
</head>
<body>
    <h1>Важная информация</h1>
    <!-- НЕ ВИДНА -->
</body>
```

### После:

```html
<head>
    <!-- Preload тег перед каждым стилем -->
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

    <!-- Один inline module-скрипт после обработанных ссылок -->
    <script type="module" data-preload-deferred-styles-loader>
        (function(){
            var MARKER="data-preload-deferred-styles";
            var DONE="data-preload-deferred-styles-loader";
            var links=document.querySelectorAll("link["+MARKER+"][media=print]");
            var loaded=[];
            try{
                if(window.performance&&performance.getEntriesByType){
                    var entries=performance.getEntriesByType("resource");
                    for(var j=0;j<entries.length;j++){loaded.push(entries[j].name);}
                }
            }catch(e){}
            function apply(link){link.setAttribute("media","all");}
            for(var i=0;i<links.length;i++){
                var link=links[i];
                if(link.hasAttribute(DONE)){continue;}
                link.setAttribute(DONE,"1");
                if(link.sheet){apply(link);continue;}
                var isLoaded=false;
                for(var k=0;k<loaded.length;k++){if(loaded[k]===link.href){isLoaded=true;break;}}
                if(isLoaded){apply(link);continue;}
                (function(el){
                    el.addEventListener("load",function(){apply(el);},false);
                })(link);
            }
        })();
    </script>
</head>
<body>
    <style>
        /* инлайн стили */
    </style>

    <h1>Важная информация</h1>
    <!-- ВИДНА СРАЗУ! -->
</body>
```

**Результат:** Пользователи видят контент **мгновенно**, а стили подгружаются в фоне, что значительно улучшает пользовательский опыт!

## 🔧 Как работает

Плагин использует технику отложенной загрузки стилей без inline-обработчиков событий:

1. **Сканирует HTML** и находит все внешние стили (исключая инлайн `<style>` и `href="#..."`)
2. **Создает preload теги** (`rel="preload" as="style" crossorigin`) для параллельной загрузки стилей; если перед stylesheet уже стоит подходящий preload с тем же `href`, он переиспользуется
3. **Модифицирует оригинальные стили**: добавляет `media="print"` и маркер `data-preload-deferred-styles`
4. **Переносит** preload и stylesheet перед первым `<script type="module" src>` в `<head>` (если его нет — preload вставляется перед stylesheet)
5. **Вставляет один inline module-скрипт** (`<script type="module" data-preload-deferred-styles-loader>`, без `src`) после обработанных ссылок (перед первым module-скриптом, а если его нет — в конце `<head>`). По спецификации скрипты с `type="module"` выполняются отложенно (после разбора документа), поэтому загрузчик срабатывает независимо от того, куда его перенесёт сортировщик `<head>`, например `capo.js`, и не нарушает рекомендуемый порядок (module-скрипты идут после стилей). Скрипт находит только стили с маркером, переключает им `media` с `print` на `all` по событию `load` и сразу применяет стиль, если он уже загружен (`link.sheet` или запись в `performance.getEntriesByType('resource')`)

**Принцип:** Стили с `media="print"` не блокируют рендеринг, но после загрузки автоматически применяются к экрану.

> ⚠️ **Важно:** Плагин полезен только если загружаемые стили не участвуют в отображении контента, расположенного в HTML. Если стили критичны для первоначального отображения, их следует встроить инлайн.

### 🔒 Strict CSP

Раньше плагин использовал `onload="this.media='all'"`, но строгая CSP (`script-src 'sha256-...' 'strict-dynamic'`, без `'unsafe-inline'` и `'unsafe-hashes'`) блокирует inline-обработчики событий. Поэтому теперь используется один inline module `<script type="module" data-preload-deferred-styles-loader>` (без `src`):

- тело скрипта статично (ES5, без `eval`, `new Function`, `document.write`, `innerHTML` и `on*`-атрибутов), поэтому его SHA-256 хеш **одинаков между сборками**;
- скрипт выполняется отложенно (после разбора документа), поэтому находит ссылки на стили, даже если сортировщик `<head>` (например, `capo.js`) поднимет его выше них;
- скрипт не создаёт внешних JS-файлов.

**Если ваша CSP использует хеши** (`script-src 'sha256-...'`), хеш этого inline module-скрипта нужно добавить в `script-src` на стороне сборки (при строгой CSP без `'unsafe-inline'` inline-скрипт разрешён, если указан его хеш). Хеш считается по точному телу скрипта (без тега `<script>` и его атрибутов):

```bash
node -e "const c=require('crypto');const fs=require('fs');const html=fs.readFileSync('dist/index.html','utf8');const m=html.match(/<script type=\"module\" data-preload-deferred-styles-loader[^>]*>([\s\S]*?)<\/script>/);console.log(\"'sha256-\"+c.createHash('sha256').update(m[1],'utf8').digest('base64')+\"'\")"
```

Тело скрипта также экспортируется из пакета как `DEFERRED_STYLES_LOADER_SCRIPT`:

```js
import { DEFERRED_STYLES_LOADER_SCRIPT } from '@budarin/vite-plugin-preload-deferred-styles';
import { createHash } from 'node:crypto';

const hash = `'sha256-${createHash('sha256').update(DEFERRED_STYLES_LOADER_SCRIPT, 'utf8').digest('base64')}'`;
```

## 🎯 Когда нужен плагин

- **SPA (Single Page Application)** - презентационный контент должен быть виден до инициализации JavaScript
- **Landing страницы** - важный контент должен быть виден сразу
- **Новостные сайты** - статьи должны загружаться мгновенно
- **E-commerce** - товары должны отображаться без задержек
- **Блоги** - текстовый контент должен быть доступен сразу

## ❌ Когда НЕ использовать

Плагин **НЕ подходит** если:

- **Критичные стили** - стили нужны для правильного отображения контента в HTML
- **Стили для "above the fold"** - стили для видимой части страницы
- **Базовые стили** - reset, normalize, основные стили документа
- **Стили для инлайн контента** - стили для контента, который должен быть стилизован сразу

**В таких случаях** используйте инлайн стили или критический CSS.

## 🚫 Исключения

- Инлайн стили (`<style>...</style>` и `href="#inline-styles"`)

### Примеры исключений:

```html
<!-- Исключается - тег style -->
<style>
    body {
        margin: 0;
    }
</style>

<!-- Исключается - якорная ссылка -->
<link rel="stylesheet" href="#inline-styles" />
```

## 📦 Установка

```bash
npm install @budarin/vite-plugin-preload-deferred-styles
```

## 🛠 Использование

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import { preloadDeferredStyles } from '@budarin/vite-plugin-preload-deferred-styles';

export default defineConfig({
    plugins: [preloadDeferredStyles()],
});
```

Также доступен default export: `import preloadDeferredStyles from '@budarin/vite-plugin-preload-deferred-styles'`.

## 📄 Лицензия

MIT
