const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.AWM_PLAYWRIGHT || 'playwright');

const repo = process.env.AWM_REPO || path.resolve(__dirname, '../..');
const excerpt = '选中的正文';

async function exercise(browser, {width, touch}) {
    const page = await browser.newPage({viewport:{width,height:800},hasTouch:touch});
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('http://selection-discovery.test/**', route => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname.startsWith('/tools-src/')) {
            return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(repo+pathname,'utf8')});
        }
        if (pathname === '/settings.css') {
            return route.fulfill({contentType:'text/css',body:fs.readFileSync(repo+pathname,'utf8')});
        }
        if (pathname === '/scripts/extensions/third-party/dynamic-excerpt/manifest.json') {
            return route.fulfill({json:{display_name:'片段插件'}});
        }
        if (pathname === '/scripts/extensions/third-party/dynamic-excerpt/style.css') {
            return route.fulfill({contentType:'text/css',body:'#notes-actions{min-width:40px}'});
        }
        if (pathname === '/scripts/extensions/third-party/dynamic-excerpt/index.js') {
            return route.fulfill({contentType:'text/javascript',body:`
                export function createExcerptHost() {
                    const host = document.createElement('div');
                    const root = host.attachShadow({mode:'open'});
                    root.innerHTML = '<button type="button" data-command="send-note">影摘</button>';
                    return host;
                }
            `});
        }
        return route.fulfill({contentType:'text/html; charset=utf-8',body:`
            <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
            <link rel="stylesheet" href="/settings.css">
            <link rel="stylesheet" href="/scripts/extensions/third-party/dynamic-excerpt/style.css">
            <style>
                body { margin: 0; font: 16px sans-serif; color: #333; }
                #chat { padding: 115px 12px 90px; }
                #awm-extension-settings { margin: 30px 12px 0; }
                #fixture-layers { position: fixed; inset: 0; pointer-events: none; }
                .fixture-popup { position: fixed; z-index: 8; padding: 5px; background: white; pointer-events: auto; }
                #loose-excerpt { border-radius: 50px; background: black; color: white; cursor: pointer; text-align: center; }
            </style>
            <div id="chat"><article class="mes" mesid="0"><p class="mes_text">保留选中的正文，检查独立动作。</p></article></div>
            <div id="awm-extension-settings"><div class="awm-extension-settings-content" data-awm-extra-tools-slot></div></div>
            <div id="fixture-layers"></div>`});
    });
    await page.goto('http://selection-discovery.test/');
    const boot = () => page.evaluate(async selected => {
        const listeners = new Map();
        const paragraph = document.querySelector('.mes_text');
        const ctx = {characterId:0,chatId:'fixtures',chat:[{mes:paragraph.textContent,swipe_id:0}],
            eventTypes:{EXTENSION_SETTINGS_LOADED:'extensions'},extensionSettings:{disabledExtensions:[]},
            eventSource:{on(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},
                removeListener(type,fn){listeners.get(type)?.delete(fn);}}};
        window.SillyTavern = {getContext:() => ctx};
        window.calls = [];
        window.settings = {selectionToolbarActions:JSON.parse(localStorage.getItem('fixture-toolbar-settings')||'{}')};
        const {bindSelectionSettings} = await import('/tools-src/selection-actions.js');
        const {startSelectionToolbar} = await import('/tools-src/selection-toolbar.js');
        const {createExcerptHost} = await import('/scripts/extensions/third-party/dynamic-excerpt/index.js');
        window.saveSettings = () => localStorage.setItem('fixture-toolbar-settings',JSON.stringify(window.settings.selectionToolbarActions));
        bindSelectionSettings(window.settings,window.saveSettings);
        window.dispose = startSelectionToolbar({settings:window.settings});
        window.select = () => {
            paragraph.dispatchEvent(new Event('selectstart',{bubbles:true}));
            const node = paragraph.firstChild;
            const start = node.textContent.indexOf(selected);
            const selection = getSelection();
            const range = new Range();
            range.setStart(node,start);
            range.setEnd(node,start+selected.length);
            selection.removeAllRanges();
            selection.addRange(range);
            document.dispatchEvent(new Event('selectionchange'));
            return range.getBoundingClientRect();
        };
        const layers = document.querySelector('#fixture-layers');
        const ownAction = (action,key,privateText) => {
            action.addEventListener('click',event=>window.calls.push({key,trusted:event.isTrusted,
                live:getSelection()?.toString(),privateText}));
        };
        window.install = (includeShadow=true) => {
            const area = window.select();
            const privateText = getSelection().toString();
            const owner = 'third-party/dynamic-excerpt';
            const label = '片段插件';
            const put = (element,id,provider,name,offset,parent=layers) => {
                element.id = id;
                element.dataset.extensionId = provider;
                element.dataset.extensionName = name;
                element.className = 'fixture-popup';
                element.style.left = `${Math.max(8, area.left+offset)}px`;
                element.style.top = `${Math.max(8, area.top-55)}px`;
                parent.append(element);
                return element;
            };
            const short = document.createElement('div');
            short.textContent = '摘';
            put(short,'loose-excerpt',owner,label,0);
            ownAction(short,'loose',privateText);
            const tools = document.createElement('div');
            tools.setAttribute('role','toolbar');
            tools.innerHTML = '<button type="button" data-command="annotate">批注</button>';
            put(tools,'notes-actions',owner,label,45);
            delete tools.dataset.extensionId;
            delete tools.dataset.extensionName;
            ownAction(tools.firstElementChild,'notes',privateText);
            const other = document.createElement('button');
            other.type = 'button';
            other.textContent = '摘';
            put(other,'other-excerpt','third-party/comparison-book','比较插件',100);
            ownAction(other,'other',privateText);
            if (includeShadow) {
                const host = createExcerptHost();
                const action = host.shadowRoot.firstElementChild;
                host.id = 'shadow-excerpt';
                action.style.cssText = `position:fixed;left:${area.left+145}px;top:${Math.max(8,area.top-55)}px;cursor:pointer;pointer-events:auto`;
                layers.append(host);
                ownAction(action,'shadow',privateText);
            }
            window.originalShort = short;
        };
        window.disablePlugin = disabled => {
            ctx.extensionSettings.disabledExtensions = disabled ? ['third-party/dynamic-excerpt'] : [];
            for (const listener of listeners.get('extensions')||[])listener();
        };
        window.uninstallPlugin = () => {
            document.querySelectorAll('[data-extension-id="third-party/dynamic-excerpt"]').forEach(node=>node.remove());
            document.querySelector('#notes-actions')?.remove();
            document.querySelector('#shadow-excerpt')?.remove();
        };
    },excerpt);
    await boot();
    const groups = page.locator('[data-awm-selection-provider]');
    const group = title => groups.filter({has:page.getByRole('heading',{name:title,exact:true})});
    const toggle = (title,name) => group(title).getByRole('checkbox',{name,exact:true});
    const known = '片段插件';
    const other = '比较插件';
    assert.equal(await groups.count(),0);
    await page.evaluate(()=>window.install());
    await group(known).waitFor();
    assert.equal(await group(known).count(),1,'multiple popup roots from one plugin share one group');
    assert.equal(await group(other).count(),1,'the same visible label may belong to another plugin');
    await toggle(known,'摘').check();
    await toggle(known,'批注').check();
    await toggle(known,'影摘').check();
    await toggle(other,'摘').uncheck();
    await toggle(other,'摘').check();
    if (!touch) {
        const controls = await group(known).getByRole('checkbox').evaluateAll(controls=>controls.map(control=>control.closest('label').getBoundingClientRect().top));
        assert.ok(Math.max(...controls)-Math.min(...controls)<3,'options appear horizontally in the owner group');
    }
    const loose = page.locator('#loose-excerpt');
    const otherButton = page.locator('#other-excerpt');
    const select = () => page.evaluate(()=>window.select());
    await select();
    await loose.waitFor();
    await page.waitForFunction(()=>{
        const toolbar = document.getElementById('awmSelectionToolbar').getBoundingClientRect();
        const action = window.originalShort.getBoundingClientRect();
        return action.width>0 && toolbar.width>0 && action.left>=toolbar.left-2 && action.right<=toolbar.right+2
            && action.top>=toolbar.top-2 && action.bottom<=toolbar.bottom+2;
    });
    const invoke = async (action,key) => {
        if(touch)await action.tap();else await action.click();
        const calls=await page.evaluate(key=>window.calls.filter(call=>call.key===key),key);
        assert.deepEqual(calls,[{key,trusted:true,live:excerpt,privateText:excerpt}]);
    };
    await invoke(loose,'loose');
    await toggle(known,'摘').uncheck();
    await select();
    await loose.waitFor({state:'hidden'});
    assert.equal(await otherButton.isVisible(),true,'disabling one identically named action leaves the other enabled');
    assert.equal(await toggle(known,'批注').isChecked(),true,'one switch leaves its sibling enabled');
    await invoke(otherButton,'other');
    await select();
    await invoke(page.locator('#shadow-excerpt').getByRole('button',{name:'影摘'}),'shadow');
    await page.evaluate(()=>window.disablePlugin(true));
    await group(known).waitFor({state:'detached'});
    assert.equal(await group(other).count(),1);
    await page.evaluate(()=>window.disablePlugin(false));
    await group(known).waitFor();
    assert.equal(await toggle(known,'摘').isChecked(),false);
    await page.evaluate(()=>window.uninstallPlugin());
    await group(known).waitFor({state:'detached'});
    await page.evaluate(()=>{
        // Remove the other fixture before reinstalling, so it has a unique id.
        document.querySelector('#other-excerpt').remove();
        window.install();
    });
    await group(known).waitFor();
    assert.equal(await toggle(known,'摘').isChecked(),false,'recreated provider retains its own preference');
    assert.equal(await toggle(other,'摘').isChecked(),true);
    const saved = await page.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('fixture-toolbar-settings'))));
    assert.ok(saved.includes(false)&&saved.includes(true),'switches call the settings persistence hook');
    await page.reload();
    await boot();
    await page.evaluate(()=>window.install());
    await group(known).waitFor();
    assert.equal(await toggle(known,'摘').isChecked(),false,'the stored preference also survives a full page reload');
    assert.equal(await toggle(known,'影摘').isChecked(),true);
    await page.locator('#loose-excerpt').waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    await page.close();
}

(async()=>{
    const browser = await chromium.launch({headless:true,executablePath:process.env.AWM_CHROME||undefined});
    try {
        await exercise(browser,{width:1050,touch:false});
        await exercise(browser,{width:390,touch:true});
        console.log('PASS: dynamic non-semantic and open-shadow excerpt actions, automatic docking and owner groups, independent persisted controls, disable/uninstall/reinstall, real desktop click and touch tap');
    } finally {
        await browser.close();
    }
})().catch(error=>{console.error(error);process.exitCode=1;});
