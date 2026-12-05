const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.AWM_PLAYWRIGHT || 'playwright');

const repo = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(repo, 'index.js'), 'utf8');
const searchCode = source.slice(source.indexOf('    let mmPresetNativeModule='), source.indexOf('    async function mmBackupOpen('));
const nativeMock = `
    export const oai_settings = window.preset;
    export const openai_setting_names = {fixture: 0};
    export const openai_settings = [];
    export const getChatCompletionPreset = settings => structuredClone(settings);
    export const promptManager = {serviceSettings: oai_settings, render() {}};
`;

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.AWM_CHROME || undefined, headless: true });
    try {
        for (const viewport of [{width: 1200, height: 790}, {width: 390, height: 844}]) {
            const page = await browser.newPage({ viewport, hasTouch: viewport.width < 600 });
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.route('http://preset.test/**', route => {
                const pathname = new URL(route.request().url()).pathname;
                const js = pathname.endsWith('.js');
                const body = pathname === '/scripts/openai.js' ? nativeMock
                    : js ? 'export const getPresetPromptGroupState = () => window.groups;'
                        : '<div id="completion_prompt_manager"><div class="completion_prompt_manager_header_advanced">提示词</div></div>';
                return route.fulfill({ body, contentType: js ? 'text/javascript' : 'text/html; charset=utf-8' });
            });
            await page.goto('http://preset.test/');
            await page.addStyleTag({ path: path.join(repo, 'settings.css') });
            await page.evaluate(code => {
                const root = document, hostWindow = window;
                window.enabled = true;
                window.preset = {
                    preset_settings_openai: 'fixture',
                    prompts: ['a', 'loose', 'b', 'off'].map(identifier => ({identifier, name: identifier, content: '匹配正文'})),
                    prompt_order: [{character_id: 100001, order: ['a', 'loose', 'b', 'off'].map(identifier => ({identifier, enabled: true}))}],
                    extensions: {entryGrouping: [{id: 'g', name: '实际分组', memberIdentifiers: ['a', 'b']}]},
                };
                window.groups = {
                    groups: [{id: 'g', name: '实际分组'}, {id: 'off', name: '停用分组', enabled: false}],
                    prompts: {a: {groupId: 'g'}, b: {groupId: 'g'}, off: {groupId: 'off'}},
                };
                const mmToolDialogBind = () => {};
                const mmFeatures = () => ({search: window.enabled});
                const mmLog = () => {};
                window.writes = [];
                const mmSettingsFetch = async (_, body) => {
                    window.writes.push(body);
                    return new Response(JSON.stringify({name: body.name}));
                };
                eval(code + '; mmPresetSearchWatch(); window.reattach = mmPresetSearchAttach;');
            }, searchCode);
            const entry = page.getByRole('button', {name: '搜索当前预设'});
            await entry.click();
            const results = page.locator('[data-results]');
            await results.getByRole('button', {name:'a', exact:true}).waitFor();
            assert.deepEqual(await results.locator('.awm-preset-entry-name').allTextContents(), ['a', 'loose', 'b']);
            await page.getByRole('searchbox').fill('匹配');
            await results.locator('mark').first().waitFor();
            assert.deepEqual(await results.locator('.awm-preset-result-group').evaluateAll(sections =>
                sections.map(section => [...section.querySelectorAll('.awm-preset-entry-name')].map(node => node.textContent))), [['a'], ['b']]);
            await page.getByRole('combobox', {name:'搜索范围'}).selectOption('all');
            assert.match(await results.locator('.awm-preset-result-group').last().textContent(), /停用分组分组已关闭/);
            await results.getByRole('button', {name:'b', exact:true}).click();
            await page.locator('[data-full] .awm-preset-body').click();
            await page.getByRole('textbox', {name:'条目正文', exact:true}).fill('更新匹配正文');
            await page.getByRole('button', {name:'保存', exact:true}).click();
            await page.waitForFunction(() => writes.length || document.querySelector('[data-save-status]').textContent);
            assert.equal(await page.locator('[data-save-status]').textContent(), '');
            assert.deepEqual(await page.evaluate(() => writes.map(({preset}) => [preset.prompts[2].content, preset.extensions.entryGrouping[0].memberIdentifiers])), [
                ['更新匹配正文', ['a', 'b']],
            ]);
            await page.getByRole('button', {name:'关闭搜索'}).click();
            await page.locator('#awmPresetSearchDialog').waitFor({state:'detached'});
            await page.evaluate(() => document.querySelector('#completion_prompt_manager').insertAdjacentHTML('beforeend',
                '<div class="completion_prompt_manager_list_head"><span class="prompt_manager_prompt_tokens"></span></div>'));
            await page.locator('.prompt_manager_prompt_tokens #awmPresetSearchButton').waitFor();
            assert.equal(await entry.count(), 1);
            await page.evaluate(() => { enabled = false; reattach(); });
            assert.equal(await entry.count(), 0);
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('PASS: grouped search, split order, disabled group, search highlight, independent edit/save preserving metadata, fallback/remount and hide at desktop and 390px');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
