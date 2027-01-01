'use strict';

(function () {
    const AWM_SCRIPT_URL = document.currentScript?.src || '';
    const ID = 'ame-style-management-v05';
    const PANEL_ID = 'awm-panel-v03';
    const STYLE_ID = 'awm-style-v05';

    let root = document;
    let hostWindow = window;

    try {
        if (window.parent && window.parent.document) {
            root = window.parent.document;
            hostWindow = window.parent;
        }
    } catch (_) {}

    function mmSilentError(stage, err) {
        if (hostWindow.__awmDebugCatch !== true) return;
        const name = typeof err?.name === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(err.name) ? err.name : 'Error';
        try { hostWindow.console?.debug?.('[鲜虾鱼板面:catch]', stage, name); } catch {}
    }

    const DEFAULT = {
        styles: [],
        quotes: [],
        quoteGroups: [],
        settings: { randomCount: 3 },
        mianmian: { drafts: { char: {}, user: {} }, active: { char: '', user: '' } }
    };

    // 数据存储：使用酒馆助手的全局变量。
    // 这是酒馆服务器端的持久数据，不属于世界书，也不会自动进入上下文。
    // 变量名只作为本插件的数据容器，不参与任何提示词注入。
    const TAVERN_DATA_KEY = '鲜虾鱼板面.data.v1';
    const mmHelper=()=>hostWindow.TavernHelper||globalThis.TavernHelper;
    const mmHelperFn=name=>typeof hostWindow[name]==='function'?hostWindow[name]
        :typeof globalThis[name]==='function'?globalThis[name]
        :typeof mmHelper()?.[name]==='function'?mmHelper()[name].bind(mmHelper()):null;
    let tavernDataReady = false;
    let runtimeData = null;

    const clone = x => JSON.parse(JSON.stringify(x));

    function unique(arr) {
        return [...new Set((arr || []).map(x => String(x || '').trim()).filter(Boolean))];
    }

    function mmParseTags(value) {
        const values=Array.isArray(value)?value:[value];
        return [...new Set(values.flatMap(x=>String(x||'').split(/[、,，\r\n]+/)).map(x=>x.trim()
            .replace(/^["'“”‘’]+|["'“”‘’]+$/g,'').trim()
            .replace(/^[-*•]\s*/, '').trim().replace(/\s+/g,' ')).filter(Boolean))];
    }
    function normalizeStyle(s) {
        const name = String(s?.name || '').trim();
        const content = String(s?.content || '');
        const oldGroup = String(s?.group || '').trim();
        const tags = mmParseTags(s?.tags || []);
        if (oldGroup) tags.push(...oldGroup.split(/[,，、\s]+/));
        return {
            id: s?.id || uid('style'),
            name,
            author: String(s?.author || ''),
            note: String(s?.note || ''),
            tags: unique(tags),
            content
        };
    }

    function normalizeData(x) {
        return {
            styles: Array.isArray(x?.styles) ? x.styles.map(normalizeStyle) : [],
            quotes: Array.isArray(x?.quotes) ? x.quotes : [],
            quoteGroups: Array.isArray(x?.quoteGroups) ? x.quoteGroups : [],
            settings: Object.assign({}, DEFAULT.settings, x?.settings || {}),
            mianmian: x?.mianmian || clone(DEFAULT.mianmian)
        };
    }

    function loadLocalData() {
        try {
            const raw = mmRetiredLocal(ID) ? null : hostWindow.localStorage.getItem(ID);
            const legacyRaw = raw || (mmRetiredLocal('ame-style-management-v03') ? null : hostWindow.localStorage.getItem('ame-style-management-v03'));
            return legacyRaw ? normalizeData(JSON.parse(legacyRaw)) : clone(DEFAULT);
        } catch (_) { return clone(DEFAULT); }
    }

    let hydratedDataBackend;
    let tavernDataWriteTail;
    let tavernReadRetryAt = 0;
    let draftAvatarDatabase;
    const MM_DRAFT_AVATAR_KEY = '鲜虾鱼板面.draft-avatars.v1';
    const draftAvatarCache = new Map();

    function mmTavernDataBackend() {
        if (mmHelperFn('getVariables') && mmHelperFn('insertOrAssignVariables')) return 'helper';
        if (hostWindow.SillyTavern?.getContext?.()?.accountStorage) return 'account';
        return null;
    }

    function canUseTavernStorage() {
        return Boolean(mmTavernDataBackend());
    }

    function mmDataTime(data) {
        return Number.isFinite(data?.updatedAt) ? data.updatedAt : 0;
    }

    function mmUnpackData(stored) {
        if (!stored || typeof stored !== 'object') return null;
        const value = mmNormalize(stored);
        value.updatedAt = mmDataTime(stored);
        for (const side of ['char', 'user']) {
            for (const [key, draft] of Object.entries(value.mianmian.drafts[side])) {
                const ref = stored.mianmian?.drafts?.[side]?.[key]?.avatarDataRef;
                if (ref) draft.avatarDataRef = ref;
            }
        }
        return value;
    }

    function readTavernData(backend = mmTavernDataBackend()) {
        try {
            if (backend === 'helper') {
                return mmUnpackData(mmHelperFn('getVariables')({ type: 'global' })?.[TAVERN_DATA_KEY]);
            }
            const account = hostWindow.SillyTavern?.getContext?.()?.accountStorage;
            return mmUnpackData(JSON.parse(account?.getItem(TAVERN_DATA_KEY) || 'null'));
        } catch (err) {
            mmLog('settingsRead','settings','tavern-read-failed','',err,{backend});
            return undefined;
        }
    }

    function mmOwnedStorage(store,key,value,remove=false){
        if(typeof key!=='string'||!(/^(鲜虾鱼板面\.|ame-style-management-v0[35](?:_|$))/.test(key)))throw Error('已阻止非鱼板面字段写入：'+key);
        const before=store.getItem(key);if(remove)store.removeItem(key);else store.setItem(key,value);
        const after=store.getItem(key);mmLog('settingsWrite','settings',before===after?'unchanged':'field-updated','',undefined,{storage:store===hostWindow.localStorage?'localStorage':'accountStorage',fields:before===after?[]:[key],operation:remove?'remove':'set',serverConfirmed:false});
    }
    function writeTavernData(data, backend = mmTavernDataBackend()) {
        if (backend === 'helper') {
            const write = mmHelperFn('insertOrAssignVariables');
            const request = (tavernDataWriteTail || Promise.resolve()).then(() => write(
                { [TAVERN_DATA_KEY]: clone(data) }, { type: 'global' },
            ));
            tavernDataWriteTail = request.then(() => {
                mmLog('settingsWrite','settings','requested','',undefined,{backend,serverConfirmed:false});
            }).catch(error => {
                mmLog('settingsWrite','settings','tavern-write-failed','',error,{backend});
            });
            return request;
        }
        if (backend !== 'account') return false;
        const context = hostWindow.SillyTavern?.getContext?.();
        mmOwnedStorage(context.accountStorage,TAVERN_DATA_KEY,JSON.stringify(data));
        hostWindow.SillyTavern?.getContext?.()?.saveSettingsDebounced?.();
        mmLog('settingsWrite','settings','requested','',undefined,{backend,serverConfirmed:false});
        return true;
    }

    function clearTavernData() {
        if (!canUseTavernStorage()) return false;
        try {
            if (!mmHelperFn('getVariables') || !mmHelperFn('insertOrAssignVariables')) mmOwnedStorage(hostWindow.SillyTavern.getContext().accountStorage,TAVERN_DATA_KEY,undefined,true);
            else if (mmHelperFn('deleteVariable')) mmHelperFn('deleteVariable')(TAVERN_DATA_KEY, { type: 'global' });
            else {
                throw Error('缺少单字段删除接口，未清空资料；已阻止整体替换全局变量');
            }
            return true;
        } catch (err) {
            console.error('[鲜虾鱼板面] 删除酒馆数据失败');
            return false;
        }
    }

    function hydrateTavernData() {
        const mode = mmStorageMode();
        const backend = mode === 'browser' ? 'browser' : mmTavernDataBackend();
        if (tavernDataReady && hydratedDataBackend === backend && (!tavernReadRetryAt || Date.now() < tavernReadRetryAt)) return;

        const remote = backend && backend !== 'browser' ? readTavernData(backend) : null;
        const fallback = backend === 'helper' ? readTavernData('account') : null;
        const mirror = mmReadSafetyMirror();
        const preferred = mmReadSelected(mode, remote, fallback, mirror);
        const latest = mmDataTime(runtimeData) > mmDataTime(preferred) ? runtimeData : preferred;
        runtimeData = latest;
        tavernDataReady = true;
        hydratedDataBackend = backend;
        tavernReadRetryAt = remote === undefined ? Date.now() + 500 : 0;
        const updatedAt = mmDataTime(latest);
        const refreshMirror = backend && (!mirror || mmDataTime(mirror) < updatedAt);
        const refreshTavern = backend && backend !== 'browser' && remote !== undefined
            && (!remote || mmDataTime(remote) < updatedAt);
        if (refreshMirror || refreshTavern) {
            const { core, value, avatarWrites } = mmPackData(latest, updatedAt);
            let wrote = false;
            if (refreshMirror) {
                try {
                    mmWriteSafetyMirror(core);
                    wrote = true;
                } catch (error) {
                    mmLog('settingsWrite','settings','mirror-write-failed','',error);
                }
            }
            if (refreshTavern) {
                try {
                    wrote = Boolean(writeTavernData(core, backend)) || wrote;
                } catch (error) {
                    mmLog('settingsWrite','settings','tavern-write-failed','',error,{backend});
                }
            }
            if (wrote) {
                runtimeData = value;
                mmStoreDraftAvatars(avatarWrites);
            }
        }
        mmRestoreDraftAvatars(runtimeData);
    }

    function load() {
        hydrateTavernData();
        return runtimeData || loadLocalData();
    }

    hostWindow.__awmStyleDataSource = () => {
        try { return load()?.styles || []; } catch (_) { return []; }
    };

    function saveLocalData(data) {
        try { hostWindow.localStorage.setItem(ID, JSON.stringify(clone(data))); } catch (_) {}
    }

    function mmBroadcastStyleChanges(changedIds, reason) {
        const ids = [...new Set(changedIds)];
        if (ids.length) hostWindow.dispatchEvent(new CustomEvent('awm-styles-updated', { detail: { changedIds: ids, reason } }));
    }

    function save(data) {
        mmWriteData(data);
    }

    // 文风列表的折叠状态单独保存，不混进文风数据本身。
    // 这样编辑/保存后重新渲染文风页时，可以恢复文件夹和单个文风的展开状态。
    const UI_STATE_KEY = ID + '_ui_state_v1';
    let styleUIState = { folders: {}, styles: {} };

    function loadUIState() {
        try {
            const raw = hostWindow.localStorage.getItem(UI_STATE_KEY);
            if (!raw) return { folders: {}, styles: {} };
            const x = JSON.parse(raw);
            return {
                // FB-08：文风分组每次打开默认全折叠，不从本地存储恢复旧展开态。
                folders: {},
                styles: x && x.styles && typeof x.styles === 'object' ? x.styles : {}
            };
        } catch (_) {
            return { folders: {}, styles: {} };
        }
    }

    function saveUIState() {
        try {
            if(tavernDataReady&&Array.isArray(runtimeData?.styles)){
                const ids=new Set(runtimeData.styles.map(item=>String(item.id))),authors=new Set(runtimeData.styles.map(item=>item.author||'未署名'));
                for(const id of Object.keys(styleUIState.styles))if(!ids.has(id))delete styleUIState.styles[id];
                for(const author of Object.keys(styleUIState.folders))if(!authors.has(author))delete styleUIState.folders[author];
            }
            const encoded=JSON.stringify({ folders: {}, styles: styleUIState.styles });
            if(hostWindow.localStorage.getItem(UI_STATE_KEY)!==encoded)hostWindow.localStorage.setItem(UI_STATE_KEY,encoded);
        } catch (_) {}
    }

    styleUIState = loadUIState();

    function uid(prefix) {
        return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    }

    function esc(v) {
        const el = root.createElement('div');
        el.textContent = String(v ?? '');
        return el.innerHTML;
    }

    let mmLastToast={message:'',type:'',time:0};
    function toast(msg, type = 'info', force = false) {
        const now=Date.now();if(!force&&mmLastToast.message===msg&&mmLastToast.type===type&&now-mmLastToast.time<8000)return;
        mmLastToast={message:msg,type,time:now};
        try {
            if (hostWindow.toastr?.[type]) {
                hostWindow.toastr[type](msg, '', {timeOut:type==='error'?6500:3200,extendedTimeOut:1500,closeButton:true,escapeHtml:true});
                return;
            }
        } catch (_) {}
        console.log('[文风管理]', msg);
    }

    // Wait for committed Chinese input; clear immediately and cancel on detached controls.
    function mmBindSearch(input,run,delay=140){
        let timer=0,composing=false;
        const cancel=()=>{hostWindow.clearTimeout(timer);timer=0;};
        const flush=()=>{cancel();if(input.isConnected&&!composing)run(input.value);};
        const schedule=e=>{cancel();if(composing||e?.isComposing)return;if(!input.value)flush();else timer=hostWindow.setTimeout(flush,delay);};
        input.addEventListener('compositionstart',()=>{composing=true;cancel();});
        input.addEventListener('compositionend',()=>{composing=false;schedule();});
        input.addEventListener('input',schedule);
        return {cancel,flush};
    }

    // ============================================================
    // 4. CSS / 主题样式
    // ============================================================
    function addStyle() {
        if (root.getElementById(STYLE_ID)) return;
        const s = root.createElement('style');
        s.id = STYLE_ID;
        s.textContent = `
#awm-panel-v03{display:none;position:fixed;z-index:99999;left:0;top:0;width:min(680px,calc(100vw - 24px));height:min(680px,calc(100dvh - 32px));background:var(--SmartThemeBlurTintColor);color:var(--SmartThemeBodyColor);border:1px solid var(--SmartThemeBorderColor);border-radius:var(--mainBorderRadius,10px);box-shadow:0 10px 35px rgba(0,0,0,.35);overflow:hidden;font-family:var(--mainFontFamily);font-size:var(--mainFontSize)}
#awm-panel-v03 *{box-sizing:border-box}
.awm-head{height:44px;display:flex;align-items:center;justify-content:space-between;padding:0 16px;border-bottom:1px solid var(--SmartThemeBorderColor);cursor:default;user-select:none}
.awm-title{font-weight:700;font-size:1.05em}
.awm-head button,.awm-tab,.awm-btn{box-sizing:border-box;border:1px solid var(--SmartThemeBorderColor);background:var(--SmartThemeBlurTintColor);color:var(--SmartThemeBodyColor);border-radius:var(--mainBorderRadius,7px);padding:8px 8px;cursor:pointer;font:inherit;line-height:1.2;display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;min-height:34px}.awm-toolbar>.awm-btn,.awm-toolbar>.awm-import{height:34px;min-height:34px;padding:0 8px;line-height:1.2;display:inline-flex;align-items:center;justify-content:center}
.awm-head button:hover,.awm-tab:hover,.awm-btn:hover{background:var(--SmartThemeQuoteColor)}
.awm-tabs{display:flex;gap:4px;padding:4px 8px;border-bottom:1px solid var(--SmartThemeBorderColor)}
.awm-tab{border-color:transparent;background:transparent}.awm-tab.active{background:var(--SmartThemeQuoteColor);border-color:var(--SmartThemeBorderColor)}
.awm-main{height:calc(100% - 96px);overflow:hidden;padding:8px var(--awm-page-pad,24px);display:flex;flex-direction:column;min-height:0}
.awm-editor-top{display:flex;align-items:center;gap:8px;flex:0 0 auto;margin-bottom:8px}.awm-style-name{flex:1;min-width:0}.awm-style-editor .awm-style-content{flex:1 1 auto;min-height:0;height:auto;margin-top:4px}.awm-count-line{flex:0 0 auto;text-align:left;padding-top:4px;font-size:.85em;opacity:.68}.awm-import-picker{max-width:190px;min-width:100px}.awm-tag-editor{display:flex;align-items:center;gap:4px;flex-wrap:wrap;min-height:34px;padding:4px 8px;border:1px solid var(--SmartThemeBorderColor);border-radius:var(--mainBorderRadius,7px);background:var(--SmartThemeBlurTintColor)}.awm-tag-editor-input{flex:1 1 120px;min-width:90px;border:0;outline:0;background:transparent;color:var(--SmartThemeBodyColor);font:inherit;font-size:.78em;padding:4px 4px}.awm-tag-x{border:0;background:transparent;color:inherit;cursor:pointer;padding:0 4px}
.awm-toolbar{display:flex;gap:4px;margin-bottom:8px;flex-wrap:nowrap}
.awm-style-note{flex:0 0 auto!important;display:flex;flex-direction:column;gap:4px;min-height:0}

/* V12.3: reserve useful space for body text before optional metadata. */
#awm-panel-v03 .awm-style-editor{min-height:0;overflow-y:auto}
#awm-panel-v03 .awm-style-editor>#fAuthor{flex:0 0 auto;height:38px;margin:0}
#awm-panel-v03 .awm-style-editor>.awm-tag-editor{flex:0 0 auto}
#awm-panel-v03 .awm-style-editor>#fContent{flex:1 0 180px;min-height:180px;overflow:auto}
#awm-panel-v03 .awm-style-note{margin-top:8px}
#awm-panel-v03 .awm-style-note>#fNote{flex:none;height:64px;min-height:48px;max-height:120px}
#awm-panel-v03.awm-style-focus{left:var(--awm-focus-x)!important;top:var(--awm-focus-y)!important;width:var(--awm-focus-w)!important;height:var(--awm-focus-h)!important;min-height:0!important;max-height:none!important;transform:none!important}
#awm-panel-v03.awm-style-focus>.awm-head,#awm-panel-v03.awm-style-focus>.awm-tabs,#awm-panel-v03.awm-style-focus .awm-layout-handle,#awm-panel-v03.awm-style-focus .awm-layout-handle-left{display:none!important}
#awm-panel-v03.awm-style-focus #awmMain{height:100%!important;padding:8px var(--awm-page-pad,16px)!important;min-height:0}
#awm-panel-v03.awm-style-focus .awm-style-editor{overflow:hidden;gap:0}
#awm-panel-v03.awm-style-focus #fAuthor,#awm-panel-v03.awm-style-focus #fTagsEditor,#awm-panel-v03.awm-style-focus .awm-style-note,#awm-panel-v03.awm-style-focus #fReplacePanel,#awm-panel-v03.awm-style-focus #fName,#awm-panel-v03.awm-style-focus #fImportPicker,#awm-panel-v03.awm-style-focus #fShowReplace,#awm-panel-v03.awm-style-focus .awm-editor-top label{display:none!important}
#awm-panel-v03.awm-style-focus .awm-editor-top{justify-content:flex-end;flex:0 0 auto;margin:0 0 4px}
#awm-panel-v03.awm-style-focus .awm-editor-top button{min-height:40px}
#awm-panel-v03.awm-style-focus .awm-style-editor>#fContent{flex:1 1 0!important;height:0!important;min-height:0!important;max-height:none!important;margin:0;resize:none}

.awm-style-note label{font-size:13px}
.awm-style-note textarea{height:85px;min-height:75px;max-height:min(24vh,200px);resize:vertical}
.awm-folder>summary{display:flex;align-items:center;gap:8px;min-width:0;white-space:nowrap;list-style:none}
.awm-folder>summary::-webkit-details-marker{display:none}
.awm-folder>summary::marker{content:''}
.awm-folder-fold{flex:0 0 14px;width:14px;text-align:center;font-size:14px;line-height:1}
.awm-folder-fold::before{content:'▸'}
.awm-folder[open] .awm-folder-fold::before{content:'▾'}
.awm-folder>summary .style-group-select{flex:none;margin:0}
.awm-folder-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.awm-folder>summary .awm-meta{flex:none}
.awm-input,.awm-select,.awm-area{background:var(--black70a);color:var(--SmartThemeBodyColor);border:1px solid var(--SmartThemeBorderColor);border-radius:var(--mainBorderRadius,7px);padding:8px;font-family:inherit}
.awm-input{flex:1;min-width:0}.awm-area{width:100%;min-height:0;resize:none;white-space:pre-wrap;line-height:1.6}
.awm-card{border:1px solid var(--SmartThemeBorderColor);border-radius:var(--mainBorderRadius,9px);padding:16px;margin-bottom:16px;background:var(--black30a)}
.awm-meta{opacity:.65;font-size:.85em}.awm-note{opacity:.7;margin-left:8px}.awm-count{opacity:.55;font-size:.8em;margin-left:8px;flex-shrink:0}.awm-card-actions{display:flex;align-items:center;gap:4px;margin-left:auto;flex-shrink:0}.awm-copy{margin-left:0}.awm-actions{display:flex;gap:8px;margin-top:8px}.awm-empty{text-align:center;opacity:.5;padding:40px 8px}
.awm-form{display:grid;gap:8px}.awm-form > .awm-input{flex:0 0 auto}.awm-form > div:last-child{flex:1 1 0;min-height:0}.awm-label{font-size:.85em;opacity:.75}
.awm-chip{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--SmartThemeBorderColor);border-radius:999px;padding:4px 8px;margin:4px}
.awm-list{flex:1 1 auto;min-height:0;max-height:none;overflow:auto}.awm-quote-row{padding:8px;border-bottom:1px solid var(--SmartThemeBorderColor)}
.awm-quote-row label{display:flex;gap:8px;align-items:flex-start}
.awm-details summary{cursor:pointer;list-style:none}.awm-details summary::-webkit-details-marker{display:none}
.awm-details summary:before{content:"›";display:inline-block;margin-right:8px;transition:transform .15s ease}.awm-details[open] summary:before{transform:rotate(90deg)}

.awm-tag[data-tag="cot" i],.awm-tag[data-list-tag="cot" i],.awm-tag[data-batch-tag="cot" i],.awm-tag[data-suggest-tag="cot" i],.awm-tag[data-filter-tag="cot" i]{background:#eee5f6!important;color:#674780!important;border-color:#c6afd7!important}.awm-tag.active[data-filter-tag="cot" i],.awm-tag.active[data-batch-tag="cot" i]{background:#d9c6e9!important;color:#4e3268!important}
.awm-note{margin-left:8px;opacity:.62;font-weight:400}.awm-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px}.awm-tags-row{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 0 28px}.awm-tag{display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid var(--SmartThemeBorderColor);border-radius:999px;font-size:.78em;opacity:.82;cursor:pointer}.awm-tag:hover{background:var(--SmartThemeQuoteColor);opacity:1}.awm-tag.active{background:var(--SmartThemeQuoteColor);opacity:1;border-color:var(--SmartThemeBodyColor)}.awm-tag-x{border:0;background:transparent;color:inherit;padding:0;cursor:pointer;font-size:1em;line-height:1}.awm-tag-filter-wrap{display:flex;flex-direction:column;gap:4px;margin:0 0 8px;flex:0 0 auto}.awm-tag-filter{display:flex;flex-wrap:wrap;gap:4px;min-width:0}.awm-tag-filter:empty{display:none}.awm-tag-suggestions{display:flex;flex-wrap:wrap;gap:4px;padding:4px 0;max-height:90px;overflow:auto}.awm-tag-suggestions .awm-tag{margin:0}.awm-tag-editor{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:8px;border:1px solid var(--SmartThemeBorderColor);border-radius:var(--mainBorderRadius,7px);background:var(--SmartThemeBlurTintColor)}.awm-tag-editor .awm-tag{margin:0}.awm-tag-editor input{border:0;outline:none;background:transparent;color:var(--SmartThemeBodyColor);font:inherit;font-size:.78em;min-width:110px;flex:1;padding:4px}.awm-hint{font-size:.78em;opacity:.55;margin-top:4px}.awm-switch{position:relative;display:inline-flex;align-items:center}.awm-switch input{position:absolute;opacity:0;pointer-events:none}.awm-switch span{display:block;width:38px;height:22px;border-radius:999px;background:var(--SmartThemeBorderColor);position:relative;cursor:pointer}.awm-switch span:after{content:'';position:absolute;width:18px;height:18px;left:2px;top:2px;border-radius:50%;background:var(--SmartThemeBodyColor);transition:transform .15s ease}.awm-switch input:checked+span{background:var(--SmartThemeQuoteColor)}.awm-switch input:checked+span:after{transform:translateX(16px)}.awm-check{width:16px;height:16px;flex:0 0 auto}.awm-folder{border-bottom:1px solid var(--SmartThemeBorderColor);margin-bottom:4px}.awm-folder>summary{cursor:pointer;padding:4px 4px;font-weight:700}.awm-batch{display:flex;gap:4px;align-items:center;flex-wrap:wrap;margin-bottom:8px} .awm-batch-tools{display:flex;gap:4px;align-items:center;margin-left:auto}.awm-batch-pop-wrap{position:relative}.awm-batch-pop{position:absolute;right:0;top:calc(100% + 5px);z-index:20;min-width:230px;max-width:min(360px,80vw);padding:8px;background:var(--SmartThemeBlurTintColor);border:1px solid var(--SmartThemeBorderColor);border-radius:var(--mainBorderRadius,9px);box-shadow:0 8px 25px rgba(0,0,0,.25)}.awm-batch-pop-list{display:flex;flex-wrap:wrap;gap:4px;max-height:180px;overflow:auto}.awm-batch-new{display:flex;gap:4px;margin-top:8px}.awm-batch-new .awm-input{min-width:0}.awm-batch-new .awm-btn{flex:0 0 auto}.awm-select-tags{display:flex;gap:4px;flex-wrap:wrap;max-height:80px;overflow:auto}
.awm-import{position:relative;overflow:hidden;white-space:nowrap}.awm-import input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
@media (max-width:600px){
#awm-panel-v03{width:min(620px,calc(100vw - 20px));height:min(620px,calc(100dvh - 28px));border-radius:8px}
.awm-head{padding:0 8px}
.awm-tab,.awm-btn,.awm-head button{padding:4px 8px;font-size:.86em}
.awm-main{padding:8px var(--awm-page-pad,16px)}
.awm-area{min-height:210px;max-height:none}
.awm-toolbar{gap:4px;margin-bottom:4px}.awm-toolbar>.awm-btn,.awm-toolbar>.awm-import{height:32px;min-height:32px;padding:0 8px}
.awm-card{padding:12px;margin-bottom:16px}
}
`;
        root.head.appendChild(s);
    }

    // ============================================================
    // 5. 面板外壳 / 打开 / 关闭 / 拖动 / 视口
    // ============================================================
    function makePanel() {
        if (root.getElementById(PANEL_ID)) return;

        const panel = root.createElement('div');
        panel.id = PANEL_ID;
        panel.innerHTML = `
            <div class="awm-head">
                <div class="awm-title">🍥 鲜虾鱼板面</div>
                <div class="awm-head-nav"><div class="awm-tabs">
                    <button class="awm-tab active" data-page="mianmian" data-mm-side="char" title="Char" aria-label="Char">C</button>
                    <button class="awm-tab" data-page="mianmian" data-mm-side="user" title="User" aria-label="User">U</button>
                    <button class="awm-tab" data-page="styles">文风</button>
                    <button class="awm-tab" data-page="genstats">记录</button>
                    <button class="awm-tab" data-page="settings">设置</button>
                </div><button id="awmClose" type="button">×</button></div>
            </div>
            <div class="awm-main" id="awmMain"></div>
        `;
        // 优先挂到 <html> 而不是 <body>：部分前端在移动端窄屏下会给 <body>（或其外层包裹
        // 容器）加 transform/filter/perspective 来做抽屉滑动动画，这会让所有子元素的
        // position:fixed 变成"相对该祖先定位"而不是相对真实屏幕视口，导致百分比/vw/vh
        // 计算出来的居中位置整体偏移。挂到 <html> 上通常能避开这个坑。
        (root.documentElement || root.body).appendChild(panel);

        mmTrackPanelActions(panel);
        awmEnhanceStyleUI(panel);
        panel.querySelector('#awmClose').onclick = close;
        enableDrag();
        panel.querySelectorAll('[data-page]').forEach(b => {
            b.onclick = () => {
                if(mmWriteLocked()||!mmPageEnabled(b.dataset.page))return;
                if (b.dataset.mmSide) {
                    mmSelectCuTab(b.dataset.mmSide);
                } else render(b.dataset.page);
            };
        });
    }


    // 面板位置按设备独立保存于浏览器界面设置，与角色卡及草稿数据隔离。
    const AWM_LAYOUT_KEY = '鲜虾鱼板面.panelLayout.v1';
    function awmLayoutDevice() { return hostWindow.innerWidth <= 600 ? 'mobile' : 'desktop'; }
    function awmParseJsonObject(raw) {
        if (!raw || typeof raw !== 'string') return null;
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
        } catch (_) { return null; }
    }
    function awmLayoutReadMerged(key) {
        let localObj = null, accountObj = null;
        try { localObj = awmParseJsonObject(hostWindow.localStorage.getItem(key)); } catch (_) {}
        try { accountObj = awmParseJsonObject(hostWindow.SillyTavern?.getContext?.()?.accountStorage?.getItem?.(key)); } catch (_) {}
        return { localObj: localObj || {}, accountObj: accountObj || {} };
    }
    function awmLayoutState() {
        try {
            const dev = awmLayoutDevice();
            const { localObj, accountObj } = awmLayoutReadMerged(AWM_LAYOUT_KEY);
            const localState = localObj[dev] && typeof localObj[dev] === 'object' ? localObj[dev] : {};
            const accountState = accountObj[dev] && typeof accountObj[dev] === 'object' ? accountObj[dev] : {};
            const mergedSlots = { ...(localState.slots || {}), ...(accountState.slots || {}) };
            const hasAccountDev = Object.keys(accountState).length > 0;
            const primary = hasAccountDev ? accountState : localState;
            const slotCandidate = +primary.slot || +localState.slot;
            return {
                locked: hasAccountDev ? !!accountState.locked : !!localState.locked,
                slot: [1, 2, 3].includes(slotCandidate) ? slotCandidate : 1,
                slots: mergedSlots,
                current: primary.current || localState.current || null,
            };
        } catch (_) { return { locked: false, slot: 1, slots: {}, current: null }; }
    }
    function awmLayoutWrite(state) {
        try {
            const dev = awmLayoutDevice();
            const { localObj, accountObj } = awmLayoutReadMerged(AWM_LAYOUT_KEY);
            const all = { ...localObj, ...accountObj, [dev]: state };
            hostWindow.localStorage.setItem(AWM_LAYOUT_KEY, JSON.stringify(all));
            const ctx=hostWindow.SillyTavern?.getContext?.();
            if(ctx?.accountStorage?.setItem){mmOwnedStorage(ctx.accountStorage,AWM_LAYOUT_KEY,JSON.stringify(all));ctx.saveSettingsDebounced?.();}
        } catch (error) { toast('位置保存失败：' + error.message, 'error'); }
    }

    function mmFeatureSlot(key) {
        try {
            const { localObj, accountObj } = awmLayoutReadMerged(AWM_LAYOUT_KEY + '.bindings');
            const raw = Object.prototype.hasOwnProperty.call(accountObj, key) ? accountObj[key] : localObj[key];
            return [1, 2, 3].includes(+raw) ? +raw : 0;
        } catch (_) { return 0; }
    }
    function mmFeaturePosition(key) {
        const state=awmLayoutState(),slot=mmFeatureSlot(key);
        return slot ? state.slots[slot]||null : null;
    }
    function mmRefitOpenToolDialogs() {
        for (const id of ['awmPresetSearchDialog', 'awmChatBackupDialog']) {
            const dlg = root.getElementById(id);
            if (dlg?.open) mmToolDialogFit(dlg);
        }
    }
    function mmSyncFeaturePositionSelects(scopeRoot) {
        const container = scopeRoot || root.getElementById('awm-extension-settings');
        if (!container) return;
        container.querySelectorAll('select[data-awm-feature-slot]').forEach(select => {
            const key = select.dataset.awmFeatureSlot;
            if (!key) return;
            const targetVal = String(mmFeatureSlot(key));
            if (select.value !== targetVal) select.value = targetVal;
        });
    }
    function mmFeatureLayoutBind(main) {
        for(const [id,key] of [['awmEditorEnabled','mianmian'],['awmStylesEnabled','styles'],['awmSearchEnabled','search'],['awmBackupEnabled','backup']]){
            const label=main.querySelector('#'+id)?.closest('label');if(!label)continue;
            let row=label.closest('.awm-feature-position-row');
            if(!row){row=root.createElement('div');row.className='awm-feature-position-row';label.before(row);row.append(label);}
            let select=row.querySelector('select[data-awm-feature-slot="'+key+'"]');
            if(!select){
                select=root.createElement('select');
                select.dataset.awmFeatureSlot=key;
                select.setAttribute('aria-label',label.textContent.trim()+'位置');
                select.innerHTML='<option value="0">默认</option><option value="1">位置 1</option><option value="2">位置 2</option><option value="3">位置 3</option>';
                row.append(select);
            }
            select.value=String(mmFeatureSlot(key));
            select.onchange=()=>{
                try{
                    const ctx=hostWindow.SillyTavern?.getContext?.();
                    const { localObj, accountObj } = awmLayoutReadMerged(AWM_LAYOUT_KEY+'.bindings');
                    const all={ ...localObj, ...accountObj, [key]: +select.value };
                    const serialized=JSON.stringify(all);
                    try{hostWindow.localStorage.setItem(AWM_LAYOUT_KEY+'.bindings',serialized);}catch(_){}
                    if(ctx?.accountStorage?.setItem){
                        mmOwnedStorage(ctx.accountStorage,AWM_LAYOUT_KEY+'.bindings',serialized);
                        awmLayoutWrite(awmLayoutState());
                        ctx.saveSettingsDebounced?.();
                    }
                    mmRefitOpenToolDialogs();
                    if(+select.value&&!mmFeaturePosition(key))toast('此位置尚未保存，请在面板设置中保存到此槽','warning');
                }catch(error){toast('位置绑定保存失败：'+error.message,'error');}
            };
        }
    }
    function mmApplyPagePosition(page) {
        const value=mmFeaturePosition(page);
        if(value)awmLayoutApply(value);else awmLayoutRestore();
    }

    function awmLayoutViewport() {
        const vv = hostWindow.visualViewport;
        return { x: vv?.offsetLeft || 0, y: vv?.offsetTop || 0, w: vv?.width || hostWindow.innerWidth, h: vv?.height || hostWindow.innerHeight };
    }
    const awmMobileViewport = { width: 0, orientation: null, stableH: 0, base: null, band: null, keyboard: false, closing: false };
    let awmPanelBaselines = new WeakMap();
    function awmReadViewport() {
        const vp = awmLayoutViewport(), state = awmMobileViewport;
        const width = hostWindow.innerWidth, orientation = hostWindow.screen?.orientation?.angle ?? hostWindow.orientation ?? null;
        if (!state.base || width !== state.width || orientation !== state.orientation) {
            Object.assign(state, { width, orientation, stableH: vp.h, base: { ...vp }, band: null, keyboard: false, closing: false });
            awmPanelBaselines = new WeakMap();
        } else if (vp.h > state.stableH) {
            state.stableH = vp.h;
        }
        const mobile = awmLayoutDevice() === 'mobile';
        const virtualKeyboard = hostWindow.navigator?.virtualKeyboard;
        const overlay = virtualKeyboard?.overlaysContent ? virtualKeyboard.boundingRect : null;
        if (mobile && overlay?.height > 0 && overlay.width >= vp.w / 2) {
            vp.h = Math.max(1, Math.min(vp.h, overlay.top - vp.y));
        }
        const editable = root.activeElement?.closest?.('textarea,input:not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]),[contenteditable]:not([contenteditable="false"])');
        const loss = state.stableH - vp.h;
        const keyboard = mobile && (loss >= 120 || Boolean(editable && loss >= 80));
        state.closing = mobile && !keyboard && (state.keyboard || state.closing);
        state.keyboard = keyboard;
        const adapting = keyboard || state.closing;
        if (!adapting) state.base = { ...vp, h: state.stableH };
        return { vp, base: state.base, mobile, keyboard, adapting };
    }
    function awmKeyboardPlacement(baseTop, baseHeight, band) {
        const available = band.bottom - band.top;
        if (baseHeight > available) return { top: band.top, height: available };
        return { top: Math.max(band.top, Math.min(baseTop, band.bottom - baseHeight)), height: baseHeight };
    }
    function awmMobileDefaultHeight(available) {
        return Math.min(Math.round(available * .72), 540);
    }
    function awmNarrowPanelWidth(vp) {
        // A phone in landscape may be wider than the 600px mobile breakpoint.
        // Fit between the outer character columns instead of restoring a desktop slot width.
        const frameWidth = +hostWindow.outerWidth;
        const zoom = +hostWindow.devicePixelRatio;
        const zoomWidth = zoom > 0 && zoom < 1 ? vp.w * zoom : vp.w;
        const visibleWidth = Number.isFinite(frameWidth) && frameWidth > 0 ? Math.min(vp.w, frameWidth, zoomWidth) : Math.min(vp.w, zoomWidth);
        if (awmLayoutDevice() !== 'desktop' || visibleWidth > 800) return null;
        const margin = vp.w * .02;
        return { left: vp.x + margin, width: Math.round(vp.w - margin * 2) };
    }
    function awmLayoutVerticalBand({ ignoreSendForm = false, viewport: vp = awmLayoutViewport() } = {}) {
        const visible = selector => {
            const element = root.querySelector(selector);
            if (!element || hostWindow.getComputedStyle(element).display === 'none') return null;
            const rect = element.getBoundingClientRect();
            return rect.height >= 8 && rect.bottom > vp.y && rect.top < vp.y + vp.h ? rect : null;
        };
        const topBar = visible('#top-bar') || visible('#top_bar');
        const sendForm = ignoreSendForm ? null : (visible('#send_form') || visible('#chat-input-container'));
        const inset = Math.min(8, Math.max(0, (vp.h - 1) / 2));
        let top = vp.y + inset, bottom = vp.y + vp.h - inset;
        if (topBar) top = Math.min(bottom - 1, Math.max(top, topBar.bottom + 8));
        if (sendForm && sendForm.top > top) bottom = Math.min(bottom, sendForm.top - 8);
        return { top, bottom: Math.max(top + 1, bottom) };
    }
    // All windows share the same measured screen boundaries. No layout is saved here.
    function awmLayoutConstrain(panel, viewport, verticalBand) {
        const view = viewport ? null : awmReadViewport();
        const vp = viewport ?? view.vp;
        const band = verticalBand ?? awmLayoutVerticalBand({
            ignoreSendForm: panel.id === 'awmPresetSearchDialog' || panel.id === 'awmChatBackupDialog' || Boolean(view?.adapting),
            viewport: vp,
        });
        panel.style.boxSizing = 'border-box';
        const inset = vp.w * .02;
        const maxWidth = Math.max(1, vp.w - inset * 2), minWidth = Math.min(maxWidth, 240);
        // Measure once in layout-viewport coordinates, then correct for theme zoom and bounds.
        const rect = panel.getBoundingClientRect(), computed = hostWindow.getComputedStyle(panel);
        const scaleX = rect.width / (parseFloat(computed.width) || rect.width) || 1;
        const scaleY = rect.height / (parseFloat(computed.height) || rect.height) || 1;
        const width = Math.max(minWidth, Math.min(maxWidth, rect.width));
        const height = Math.min(band.bottom - band.top, rect.height);
        const left = Math.max(vp.x + inset, Math.min(vp.x + vp.w - width - inset, rect.left));
        const top = Math.max(band.top, Math.min(band.bottom - height, rect.top));
        if (Math.abs(width - rect.width) > .25) panel.style.width = (width / scaleX) + 'px';
        if (Math.abs(height - rect.height) > .25) panel.style.height = (height / scaleY) + 'px';
        if (Math.abs(left - rect.left) > .25) panel.style.left = ((parseFloat(panel.style.left) || 0) + (left - rect.left) / scaleX) + 'px';
        if (Math.abs(top - rect.top) > .25) panel.style.top = ((parseFloat(panel.style.top) || 0) + (top - rect.top) / scaleY) + 'px';
    }
    function awmLayoutFitHeight(panel, band = awmLayoutVerticalBand()) {
        const available = band.bottom - band.top;
        panel.style.height = (awmLayoutDevice() === 'mobile' ? awmMobileDefaultHeight(available) : Math.round(available)) + 'px';
        return band;
    }
    function awmLayoutCapture() {
        const panel = root.getElementById(PANEL_ID), view = awmReadViewport();
        const vp = view.adapting ? view.base : view.vp;
        const rect = (view.adapting && awmPanelBaselines.get(panel)) || panel.getBoundingClientRect();
        return { x: (rect.left - vp.x) / vp.w, y: (rect.top - vp.y) / vp.h,
            size: awmLayoutDevice() === 'mobile' ? rect.height : rect.width };
    }
    function awmLayoutApply(value, view = awmReadViewport()) {
        const panel = root.getElementById(PANEL_ID);
        if (!panel || panel.style.display === 'none' || !value) return;
        const { vp, mobile } = view;
        if (mobile) {
            const base = view.adapting ? view.base : vp;
            const band = (view.adapting && awmMobileViewport.band) || awmLayoutVerticalBand({ ignoreSendForm: view.adapting, viewport: base });
            const available = band.bottom - band.top;
            const height = Math.min(available, +value.size > 0 ? +value.size : awmMobileDefaultHeight(available));
            const top = Math.max(band.top, Math.min(band.bottom - height, base.y + (+value.y || 0) * base.h));
            const left = base.x + (+value.x || 0) * base.w;
            if (view.adapting) {
                const width = awmPanelBaselines.get(panel)?.width || panel.getBoundingClientRect().width;
                const rect = { top, height, left, width };
                awmPanelBaselines.set(panel, rect);
                awmFitPanelForKeyboard(panel, view);
            } else {
                Object.assign(panel.style, { left: left + 'px', top: top + 'px', height: height + 'px' });
                awmLayoutConstrain(panel, vp, band);
                awmPanelBaselines.set(panel, panel.getBoundingClientRect());
            }
            return;
        }
        panel.style.width = Math.round(Math.min(vp.w - 16, Math.max(240, +value.size || 680))) + 'px';
        const band = awmLayoutFitHeight(panel);
        const rect = panel.getBoundingClientRect();
        const left = vp.x + Math.max(0, Math.min(vp.w - rect.width, (+value.x || 0) * vp.w));
        panel.style.left = (parseFloat(panel.style.left) || 0) + left - rect.left + 'px';
        panel.style.top = (parseFloat(panel.style.top) || 0) + band.top - rect.top + 'px';
        awmLayoutConstrain(panel, vp, band);
    }
    function awmFitPanelForKeyboard(panel, view) {
        const band = view.toolBand ??= awmLayoutVerticalBand({ ignoreSendForm: true, viewport: view.vp });
        let base = awmPanelBaselines.get(panel);
        if (!base) {
            const rest = awmMobileViewport.band || awmLayoutVerticalBand({ ignoreSendForm: true, viewport: view.base });
            const available = rest.bottom - rest.top, height = awmMobileDefaultHeight(available);
            const rect = panel.getBoundingClientRect();
            base = { top: rest.top + (available - height) / 2, height, left: rect.left, width: rect.width };
            awmPanelBaselines.set(panel, base);
        }
        const { top, height } = awmKeyboardPlacement(base.top, base.height, band);
        Object.assign(panel.style, { left: base.left + 'px', top: top + 'px', height: height + 'px' });
        awmLayoutConstrain(panel, view.vp, band);
    }
    function awmLayoutRestore() {
        const state = awmLayoutState();
        if (state.locked && state.slots[state.slot]) awmLayoutApply(state.slots[state.slot]);
        else if (!state.locked && state.current) awmLayoutApply(state.current);
        else if (state.locked) {
            const panel = root.getElementById(PANEL_ID);
            if (panel && panel.style.display !== 'none') {
                const narrow = awmNarrowPanelWidth(awmLayoutViewport());
                if (narrow) panel.style.width = narrow.width + 'px';
                const band = awmLayoutFitHeight(panel);
                const rect = panel.getBoundingClientRect(), vp = awmLayoutViewport();
                panel.style.left = (parseFloat(panel.style.left) || 0) + (narrow?.left ?? vp.x + (vp.w - rect.width) / 2) - rect.left + 'px';
                const top = band ? (awmLayoutDevice() === 'mobile' ? band.top + (band.bottom - band.top - rect.height) / 2 : band.top)
                    : vp.y + (vp.h - rect.height) / 2;
                panel.style.top = (parseFloat(panel.style.top) || 0) + top - rect.top + 'px';
                awmLayoutConstrain(panel);
            }
        }
    }
    function awmLayoutShowLock(panel) {
        panel.classList.toggle('awm-layout-unlocked', !awmLayoutState().locked);
    }
    function awmLayoutEnsureHandle(panel) {
        if (panel.querySelector('.awm-layout-handle')) return;
        for (const side of ['left','right']) {
            const handle = root.createElement('div');
            handle.className = side === 'left' ? 'awm-layout-handle-left' : 'awm-layout-handle';
            handle.setAttribute('aria-label', side === 'left' ? '拖动左边缘调整面板宽度' : '调整面板大小');
            panel.appendChild(handle);
            let start = null;
            handle.addEventListener('pointerdown', e => {
                if (awmLayoutState().locked) return;
                e.preventDefault(); e.stopPropagation();
                const rect = panel.getBoundingClientRect();
                start = { x:e.clientX,y:e.clientY,w:rect.width,h:rect.height,left:rect.left,top:rect.top };
                handle.setPointerCapture(e.pointerId);
            });
            handle.addEventListener('pointermove', e => {
                if (!start || awmLayoutState().locked) return;
                const vp = awmLayoutViewport();
                if (awmLayoutDevice() === 'mobile') {
                    const band = awmLayoutVerticalBand();
                    const limit = (band ? band.bottom : vp.y + vp.h - 8) - start.top;
                    panel.style.height = Math.max(Math.min(220, limit), Math.min(limit, start.h + e.clientY - start.y)) + 'px';
                } else if (side === 'right') {
                    const limit = vp.x + vp.w - start.left - 8;
                    panel.style.width = Math.max(240,Math.min(limit,start.w + e.clientX - start.x)) + 'px';
                } else {
                    const right = start.left + start.w;
                    const left = Math.max(vp.x + 8,Math.min(right - 240,start.left + e.clientX - start.x));
                    panel.style.transform = 'none'; panel.style.left = left + 'px';
                    panel.style.width = right - left + 'px';
                }
                awmLayoutConstrain(panel);
            });
            for (const type of ['pointerup','pointercancel']) handle.addEventListener(type, () => {
                if (start) { const state = awmLayoutState(); state.current = awmLayoutCapture(); awmLayoutWrite(state); }
                start = null;
            });
        }
    }
    function awmLayoutBindSettings(main) {
        const lock = main.querySelector('#awmLayoutLock'), slot = main.querySelector('#awmLayoutSlot');
        const refresh = () => { const state = awmLayoutState(); lock.textContent = state.locked ? '🔒 已锁定' : '🔓 调整中'; slot.value = String(state.slot); awmLayoutShowLock(root.getElementById(PANEL_ID)); };
        lock.onclick = () => {
            const state = awmLayoutState(); state.locked = !state.locked;
            const panel = root.getElementById(PANEL_ID);
            if (panel?.style.display !== 'none') state.current = awmLayoutCapture();
            if (state.locked && state.current) state.slots[state.slot] = state.current;
            awmLayoutWrite(state); refresh(); mmRefitOpenToolDialogs();
        };
        slot.onchange = () => {
            const state = awmLayoutState(); state.slot = +slot.value;
            awmLayoutWrite(state);
            if (state.slots[state.slot]) { awmLayoutApply(state.slots[state.slot]); toast('已切换位置 ' + state.slot, 'success'); }
            else toast('此位置尚未保存；调整后点击保存到此槽', 'warning');
            mmRefitOpenToolDialogs();
        };
        main.querySelector('#awmLayoutSave').onclick = () => {
            const state = awmLayoutState(), panel = root.getElementById(PANEL_ID);
            const position = panel?.style.display !== 'none' ? awmLayoutCapture() : state.current;
            if (!position) return toast('请先打开面板并调整位置', 'warning');
            state.slots[state.slot] = position; state.current = position; awmLayoutWrite(state); mmRefitOpenToolDialogs(); toast('位置 ' + state.slot + ' 已保存', 'success');
        };
        main.querySelector('#awmLayoutReset').onclick = () => {
            const panel = root.getElementById(PANEL_ID), state = awmLayoutState();
            if (panel?.style.display === 'none') {
                state.current = null; delete state.slots[state.slot]; awmLayoutWrite(state); mmRefitOpenToolDialogs();
                return toast('下次打开面板将恢复默认位置', 'success');
            }
            panel.style.width = ''; panel.style.height = ''; panel.style.left = '0px'; panel.style.top = '0px';
            const narrow = awmNarrowPanelWidth(awmLayoutViewport());
            if (narrow) panel.style.width = narrow.width + 'px';
            const band = awmLayoutFitHeight(panel);
            const rect = panel.getBoundingClientRect(), vp = awmLayoutViewport();
            panel.style.left = ((narrow?.left ?? vp.x + (vp.w - rect.width) / 2) - rect.left) + 'px';
            const top = band ? (awmLayoutDevice() === 'mobile' ? band.top + (band.bottom - band.top - rect.height) / 2 : band.top)
                : vp.y + (vp.h - rect.height) / 2;
            panel.style.top = (top - rect.top) + 'px';
            awmLayoutConstrain(panel);
            state.current = awmLayoutCapture(); if (state.locked) state.slots[state.slot] = state.current; awmLayoutWrite(state); mmRefitOpenToolDialogs();
            toast('已恢复默认位置', 'success');
        };
        refresh();
    }

    function enableDrag() {
        const panel = root.getElementById(PANEL_ID);
        const head = panel?.querySelector('.awm-head');
        if (!panel || !head || head.dataset.dragReady) return;
        head.dataset.dragReady = '1';

        let dragging = false;
        let offsetX = 0;
        let offsetY = 0;

        head.addEventListener('pointerdown', e => {
            if (awmLayoutState().locked || e.target.closest('button,input,select,textarea,[role=button]')) return;
            const rect = panel.getBoundingClientRect();
            dragging = true;
            offsetX = e.clientX - rect.left;
            offsetY = e.clientY - rect.top;
            panel.style.left = rect.left + 'px';
            panel.style.top = rect.top + 'px';
            panel.style.transform = 'none';
            head.setPointerCapture?.(e.pointerId);
        });

        head.addEventListener('pointermove', e => {
            if (!dragging) return;
            const vp = awmLayoutViewport();
            panel.style.left = Math.max(vp.x, Math.min(vp.x + vp.w - panel.offsetWidth, e.clientX - offsetX)) + 'px';
            const band = awmLayoutVerticalBand();
            const desiredTop = e.clientY - offsetY;
            panel.style.top = (band ? (awmLayoutDevice() === 'mobile'
                ? Math.max(band.top, Math.min(band.bottom - panel.offsetHeight, desiredTop)) : band.top)
                : Math.max(vp.y, Math.min(vp.y + vp.h - panel.offsetHeight, desiredTop))) + 'px';
            awmLayoutConstrain(panel);
        });

        head.addEventListener('pointerup', () => {
            if (dragging) { const state = awmLayoutState(); state.current = awmLayoutCapture(); awmLayoutWrite(state); }
            dragging = false;
        });
        head.addEventListener('pointercancel', () => {
            dragging = false;
        });
    }

    // 用"实测偏移量修正"来居中，而不是依赖 CSS 的 50%/vw/dvh 百分比计算。
    // 原理：不管 position:fixed 的 containing block 是不是被上层某个 transform/
    // filter 祖先劫持了（常见于移动端抽屉滑动动画），getBoundingClientRect() 读到
    // 的永远是元素在屏幕上的真实渲染位置。用"真实位置"和"期望的可视视口中心"
    // 算出一个差值，再把这个差值叠加到当前的 left/top 上——这样无论 left/top 的
    // 百分比基准是不是被劫持，最终在屏幕上的落点都会被拉到真正居中的地方。
    // 同时用 window.visualViewport（存在的话）代替 innerWidth/innerHeight，
    // 顺便解决手机地址栏收起/展开导致可视视口和布局视口不一致的问题。
    let awmStyleFocus = null;
    function awmFitStyleFocus(view) {
        if (!awmStyleFocus) return;
        if (!view) { awmQueueViewportLayout(); return; }
        const focus=awmStyleFocus, { vp, keyboard }=view;
        if (focus.sawKeyboard && !keyboard) { awmEndStyleFocus(); return; }
        focus.sawKeyboard ||= keyboard;
        focus.panel.style.setProperty('--awm-focus-x',(vp.x+4)+'px');
        focus.panel.style.setProperty('--awm-focus-y',(vp.y+4)+'px');
        focus.panel.style.setProperty('--awm-focus-w',Math.max(1,vp.w-8)+'px');
        focus.panel.style.setProperty('--awm-focus-h',Math.max(1,vp.h-8)+'px');
    }
    function awmEndStyleFocus() {
        if (!awmStyleFocus) return;
        const {panel,input,blur,blurTimer}=awmStyleFocus;
        awmStyleFocus=null;
        hostWindow.clearTimeout(blurTimer);
        input?.removeEventListener('blur',blur);
        panel.classList.remove('awm-style-focus');
        for(const key of ['x','y','w','h'])panel.style.removeProperty('--awm-focus-'+key);
        mmLog('styleEditor','mobileFocus','closed');
        centerPanel();
    }
    function awmStartStyleFocus() {
        if (awmStyleFocus || awmLayoutDevice()!=='mobile') return;
        const panel=root.getElementById(PANEL_ID);
        if(!panel)return;
        const input=root.getElementById('fContent');
        const focus={panel,input,sawKeyboard:false,blurTimer:0,blur:null};
        focus.blur=()=>{
            hostWindow.clearTimeout(focus.blurTimer);
            focus.blurTimer=hostWindow.setTimeout(()=>{
                if(awmStyleFocus===focus&&root.activeElement!==input)awmEndStyleFocus();
            },120);
        };
        input?.addEventListener('blur',focus.blur);
        awmStyleFocus=focus;
        panel.classList.add('awm-style-focus');
        awmFitStyleFocus();
        mmLog('styleEditor','mobileFocus','opened','',undefined,{
            viewportHeight:hostWindow.visualViewport?.height||hostWindow.innerHeight,
            contentHeight:root.getElementById('fContent')?.clientHeight});
    }

    function centerPanel(view = awmReadViewport()) {
        if(awmStyleFocus){awmFitStyleFocus();return;}
        const panel = root.getElementById(PANEL_ID);
        if (!panel || panel.style.display === 'none') return;
        if (view.adapting) {
            const state = awmLayoutState(), position = mmFeaturePosition(awmCurrentPage)
                || (state.locked ? state.slots[state.slot] : state.current);
            if (position) awmLayoutApply(position, view);
            else awmFitPanelForKeyboard(panel, view);
            return;
        }
        awmMobileViewport.band = awmLayoutVerticalBand({ viewport: view.vp });
        if(mmFeaturePosition(awmCurrentPage)){
            mmApplyPagePosition(awmCurrentPage);
            if(view.mobile)awmPanelBaselines.set(panel,panel.getBoundingClientRect());
            return;
        }
        const layout = awmLayoutState();
        if (layout.locked || layout.current) {
            awmLayoutRestore();
            if(view.mobile)awmPanelBaselines.set(panel,panel.getBoundingClientRect());
            return;
        }

        const { w: vw, h: vh, x: offsetX, y: offsetY } = view.vp;

        const narrow = awmNarrowPanelWidth(view.vp);
        panel.style.width = (narrow?.width ?? Math.min(panel.getBoundingClientRect().width, Math.max(220, vw - 16))) + 'px';
        if (awmLayoutDevice() === 'mobile') panel.style.height = '';
        const band = awmLayoutFitHeight(panel, awmMobileViewport.band);
        const rect = panel.getBoundingClientRect();
        const curLeft = parseFloat(panel.style.left) || 0;
        const curTop = parseFloat(panel.style.top) || 0;

        const desiredLeft = narrow?.left ?? offsetX + (vw - rect.width) / 2;
        const desiredTop = band ? (awmLayoutDevice() === 'mobile'
            ? band.top + (band.bottom - band.top - rect.height) / 2 : band.top)
            : offsetY + (vh - rect.height) / 2;

        panel.style.left = (curLeft + (desiredLeft - rect.left)) + 'px';
        panel.style.top = (curTop + (desiredTop - rect.top)) + 'px';
        awmLayoutConstrain(panel, view.vp, band);
        if(view.mobile)awmPanelBaselines.set(panel,panel.getBoundingClientRect());
    }

    let vvBound = false;
    let layoutBoundsObserver = null;
    let awmViewportBound = false, awmViewportFrame = 0, awmViewportSettle = 0, awmWasKeyboard = false;
    const awmViewportDialogs = new Set();
    function awmQueueViewportLayout() {
        if (awmViewportFrame) return;
        awmViewportFrame = hostWindow.requestAnimationFrame(() => {
            awmViewportFrame = 0;
            const view = awmReadViewport();
            if (view.keyboard) {
                hostWindow.clearTimeout(awmViewportSettle);awmViewportSettle=0;
            } else if (awmWasKeyboard || (awmMobileViewport.closing && !awmViewportSettle)) {
                awmViewportSettle=hostWindow.setTimeout(()=>{
                    awmViewportSettle=0;awmMobileViewport.closing=false;awmQueueViewportLayout();
                },120);
            }
            if (awmWasKeyboard !== view.keyboard) mmLog('viewport','mobileKeyboard',view.keyboard?'opened':'closed');
            awmWasKeyboard = view.keyboard;
            if (awmStyleFocus) awmFitStyleFocus(view);
            else if (vvBound) centerPanel(view);
            for (const dialog of awmViewportDialogs) mmToolDialogFit(dialog, view);
            mmLauncherClamp(root.getElementById('awm-launcher-v54'), view);
        });
    }
    function awmBindSharedViewport() {
        if (!awmViewportBound) {
            awmViewportBound = true;
            hostWindow.addEventListener('resize', awmQueueViewportLayout, { passive: true });
            hostWindow.visualViewport?.addEventListener('resize', awmQueueViewportLayout, { passive: true });
            hostWindow.visualViewport?.addEventListener('scroll', awmQueueViewportLayout, { passive: true });
            hostWindow.navigator?.virtualKeyboard?.addEventListener?.('geometrychange', awmQueueViewportLayout);
            if(hostWindow.ResizeObserver)layoutBoundsObserver=new hostWindow.ResizeObserver(awmQueueViewportLayout);
        }
        for (const selector of ['#top-bar', '#top_bar', '#send_form', '#chat-input-container']) {
            const node = root.querySelector(selector);
            if (node) layoutBoundsObserver?.observe(node);
        }
        awmReadViewport();
    }
    function bindViewportListeners() {
        if (vvBound) return;
        vvBound = true;
        awmBindSharedViewport();
    }
    function unbindViewportListeners() {
        vvBound = false;
    }

    // 手动收录只临时收起面板，保留当前页、草稿及滚动位置。
    let selectionPickPanel = null, selectionPickBound = false;
    const notifySelectionPanel = visible => root.dispatchEvent(new hostWindow.CustomEvent('awm-selection-panel', {detail: visible}));
    const onSelectionPicking = event => {
        const panel = root.getElementById(PANEL_ID);
        if (event.detail) {
            if (!panel?.getClientRects().length) return;
            selectionPickPanel = {panel, display: panel.style.display};
            awmPauseContrastObservers();
            panel.style.display = 'none';
            notifySelectionPanel(false);
        } else if (selectionPickPanel) {
            const previous = selectionPickPanel;
            selectionPickPanel = null;
            if (previous.panel !== panel || !panel?.isConnected) return;
            panel.style.display = previous.display;
            if (panel.style.display !== 'none') { awmResumeContrastObservers(panel); awmFixContrast(); }
            notifySelectionPanel(true);
        }
    };
    function mmEnsurePanelHostListeners() {
        if (!selectionPickBound && root.addEventListener) {
            root.addEventListener('awm-selection-picking', onSelectionPicking);
            selectionPickBound = true;
        }
        const stCtx = hostWindow.SillyTavern?.getContext?.() || {};
        const stEvents = stCtx.eventSource, chatChangedEv = stCtx.eventTypes?.CHAT_CHANGED || 'chat_id_changed';
        if (stEvents?.on && !mmRuntime.chatChangeOff) {
            const onStChatChanged = () => {
                mmRuntime.contextStale.char = true; mmRuntime.contextStale.user = true;
                const exp = mmRuntime.expandState;
                if (exp && typeof mmCloseExpandField === 'function') {
                    const cur = mmCurrentTarget(exp.side);
                    if (mmDraftKey(exp.side, cur) !== exp.targetKey) {
                        mmCloseExpandField({ commit: true, restoreFocus: false, reason: 'chat-changed' });
                        mmPersistCurrent(exp.side);
                    }
                }
            };
            stEvents.on(chatChangedEv, onStChatChanged);
            mmRuntime.chatChangeOff = () => stEvents.removeListener?.(chatChangedEv, onStChatChanged);
        }
    }
    function open() {
        mmEnsurePanelHostListeners();
        addStyle();
        makePanel();
        const panel = root.getElementById(PANEL_ID);
        panel.style.left = '0px';
        panel.style.top = '0px';
        panel.style.width = '';
        panel.style.height = '';
        panel.style.display = 'block';
        notifySelectionPanel(true);
        awmResumeContrastObservers(panel);
        awmFixContrast();
        awmLayoutEnsureHandle(panel);
        awmLayoutShowLock(panel);
        hydrateTavernData();
        styleUIState.folders = {};
        if (!mmReuseMianIfSafe()) render(awmCurrentPage);
        mmLog('panel', 'panel', 'open');
        centerPanel();
        // 面板首次插入 DOM 时字体/图片等可能还没完成排版，下一帧再校正一次更保险。
        (hostWindow.requestAnimationFrame || hostWindow.setTimeout)(() => { if(mmFeaturePosition(awmCurrentPage))mmApplyPagePosition(awmCurrentPage);else if (awmLayoutState().locked || awmLayoutState().current) awmLayoutRestore(); else centerPanel(); }, 16);
        bindViewportListeners();
    }

    function close() {
        awmEndStyleFocus();
        const p = root.getElementById(PANEL_ID);
        awmCaptureStyleView();
        if (typeof mmCloseExpandField === 'function') mmCloseExpandField({ commit: true, restoreFocus: false, reason: 'panel-close' });
        if (root.getElementById('awmMian')) {
            mmPersistCurrent('char'); mmPersistCurrent('user');
            if (mmRuntime.layoutObserver) { try { mmRuntime.layoutObserver.disconnect(); } catch (_) {} mmRuntime.layoutObserver = null; }
            for (const side of ['char', 'user']) {
                if (mmRuntime.frames[side] && !mmRuntime.ready[side]) mmDisposePane(side, 'close-mid-load');
            }
        }
        awmPauseContrastObservers();
        if (p) p.style.display = 'none';
        selectionPickPanel = null;
        notifySelectionPanel(false);
        mmLog('panel', 'panel', 'close');
        unbindViewportListeners();
    }

    // ============================================================
    // 6. 文风数据 / 搜索 / 筛选 / 列表
    // ============================================================
    function findStyleName(data, ids) {
        return (ids || []).map(id => data.styles.find(s => s.id === id)?.name).filter(Boolean).join('、');
    }

    let awmCurrentPage='mianmian';
    const awmStyleView={scroll:0,query:'',tags:[],selected:[]};
    function awmCaptureStyleView() {
        const list=root.getElementById('asq2StyleList');if(!list)return;
        awmStyleView.scroll=list.scrollTop;
        awmStyleView.query=root.getElementById('asq2StyleSearch')?.value||'';
        awmStyleView.selected=[...list.querySelectorAll('.style-select:checked')].map(x=>x.value);
    }
    function awmSyncNav() {
        const host=root.getElementById('awmMian');
        const single=host?.dataset.mmFocus || (host?.classList.contains('awm-mm-narrow')?mmRuntime.active:'');
        root.querySelectorAll('#'+PANEL_ID+' .awm-tab').forEach(b=>{
            b.hidden=!mmPageEnabled(b.dataset.page);
            b.classList.toggle('active',b.dataset.page===awmCurrentPage && (!b.dataset.mmSide || !single || b.dataset.mmSide===single));
        });
    }
    function render(page) {
        if(page==='mask'||page==='worldbook')page='mianmian';
        const main = root.getElementById('awmMain');
        if (!main) return;
        if (mmWriteLocked()) return;
        if (!mmPageEnabled(page)) page='settings';
        main.classList.remove('awm-panel-settings');
        if (typeof mmCloseExpandField === 'function') mmCloseExpandField({ commit: true, restoreFocus: false, reason: 'tab-switch' });
        if (root.getElementById('awmMian')) {
            mmPersistCurrent('char'); mmPersistCurrent('user');
            // A pending load cannot finish into a destroyed frame.
            if (mmRuntime.loadWaiters.char || mmRuntime.loadWaiters.user) return;
        }
        awmEndStyleFocus();
        awmCaptureStyleView();
        // Cancel any orphaned backup-clean confirmation when navigating away so
        // the backup cleaner never deadlocks in a busy state.
        if (awmCurrentPage === 'settings' && page !== 'settings') mmBackupConfirmResolve?.(false);
        awmCurrentPage=page;
        if (page !== 'mianmian' && root.getElementById('awmMian')) mmDisposeMian('tab-switch');
        if (page === 'mianmian') renderMian(main);
        if (page === 'styles') renderStyles(main);
        if (page === 'settings') renderPanelSettings(main);
        if (page === 'genstats') renderGenStats(main);
        awmSyncNav(); awmFixContrast(); mmApplyPagePosition(page);
    }

    // ============================================================
    // 文风库：筛选、文件夹、多选、批量作者/标签
    // ============================================================
    function renderStyles(main) {
        main.innerHTML = `
            <div class="awm-toolbar">
                <input class="awm-input" id="asq2StyleSearch" placeholder="搜索文风标题、备注、标签和正文">
                <button class="awm-btn" id="asq2NewStyle">＋ 新建</button>
                <label class="awm-btn awm-import" style="cursor:pointer">导入
                    <input id="asq2StyleFile" type="file" accept=".txt,.docx,.doc,.pdf,.json">
                </label>
            </div>
            <div class="awm-tag-filter-wrap" id="asq2TagFilterWrap">
                <div class="awm-tag-filter" id="asq2TagFilter"></div>
                <div class="awm-tag-suggestions" id="asq2TagSuggestions" style="display:none"></div>
            </div>
            <div class="awm-batch">
                <label class="awm-chip" id="asq2SelectAllWrap" hidden><input type="checkbox" id="asq2SelectAll" class="awm-check"> 全选</label>
                <span class="awm-meta" id="asq2SelectedCount" hidden>已选 0</span>
                <div id="asq2BatchTools" class="awm-batch-tools" style="display:none">
                    <div class="awm-batch-pop-wrap">
                        <button class="awm-btn" id="asq2AuthorBtn" type="button">作者</button>
                        <div class="awm-batch-pop" id="asq2AuthorPop" style="display:none"></div>
                    </div>
                    <div class="awm-batch-pop-wrap">
                        <button class="awm-btn" id="asq2TagBtn" type="button">标签</button>
                        <div class="awm-batch-pop" id="asq2TagPop" style="display:none"></div>
                    </div>
                    <button class="awm-btn" id="asq2BatchDelete" type="button">删除</button>
                </div>
            </div>
            <div id="asq2StyleList" class="awm-list"></div>
        `;

        const selectedTags = new Set(awmStyleView.tags);
        main.querySelector('#asq2StyleSearch').value=awmStyleView.query;
        const clearSelection=()=>{main.querySelectorAll('.style-select,.style-group-select,#asq2SelectAll').forEach(x=>x.checked=false);awmStyleView.selected=[];};
        const getSelectedIds = () => [...main.querySelectorAll('.style-select:checked')].map(x => x.value);

        const renderBatchPopups = (data, allTags) => {
            const authorPop = main.querySelector('#asq2AuthorPop');
            const tagPop = main.querySelector('#asq2TagPop');
            if (!authorPop || !tagPop) return;
            const authors = unique(data.styles.map(s => s.author));
            authorPop.innerHTML = `
                <div class="awm-batch-pop-list">
                    ${authors.map(a => `<button type="button" class="awm-tag" data-batch-author="${esc(a)}">${esc(a)}</button>`).join('') || '<span class="awm-meta">暂无作者</span>'}
                </div>
                <div class="awm-batch-new"><input class="awm-input" id="asq2NewAuthor" placeholder="新建作者"><button class="awm-btn" id="asq2CreateAuthor" type="button">新建</button></div>`;
            const ids = getSelectedIds();
            const selectedStyles = data.styles.filter(s => ids.includes(s.id));
            const allSelectedHave = tag => selectedStyles.length > 0 && selectedStyles.every(s => (s.tags || []).includes(tag));
            tagPop.innerHTML = `
                <div class="awm-batch-pop-list">
                    ${allTags.map(t => `<button type="button" class="awm-tag ${allSelectedHave(t) ? 'active' : ''}" data-batch-tag="${esc(t)}">${esc(t)}</button>`).join('') || '<span class="awm-meta">暂无标签</span>'}
                </div>
                <div class="awm-batch-new"><input class="awm-input" id="asq2NewTag" placeholder="新建标签"><button class="awm-btn" id="asq2CreateTag" type="button">新建</button></div>`;
            authorPop.querySelectorAll('[data-batch-author]').forEach(b => b.onclick = () => {
                const idsNow = getSelectedIds(); if (!idsNow.length) return;
                const next = load(); next.styles.forEach(s => { if (idsNow.includes(s.id)) s.author = b.dataset.batchAuthor; });
                save(next); clearSelection(); authorPop.style.display='none'; renderFilters(); refresh();
            });
            tagPop.querySelectorAll('[data-batch-tag]').forEach(b => b.onclick = () => {
                const idsNow = getSelectedIds(); if (!idsNow.length) return;
                const next = load(); const targets = next.styles.filter(s => idsNow.includes(s.id)); const tag = b.dataset.batchTag;
                const allHave = targets.length > 0 && targets.every(s => (s.tags || []).includes(tag));
                targets.forEach(s => { s.tags = unique(s.tags || []); s.tags = allHave ? s.tags.filter(t => t !== tag) : unique([...s.tags, tag]); });
                save(next); renderFilters(); refresh();
            });
            authorPop.querySelector('#asq2CreateAuthor').onclick = () => {
                const value = authorPop.querySelector('#asq2NewAuthor').value.trim(); const idsNow = getSelectedIds(); if (!value || !idsNow.length) return;
                const next = load(); next.styles.forEach(s => { if (idsNow.includes(s.id)) s.author = value; });
                save(next); clearSelection(); authorPop.style.display='none'; renderFilters(); refresh();
            };
            tagPop.querySelector('#asq2CreateTag').onclick = () => {
                const value = tagPop.querySelector('#asq2NewTag').value.trim(); const idsNow = getSelectedIds(); if (!value || !idsNow.length) return;
                const next = load(); next.styles.forEach(s => { if (idsNow.includes(s.id)) s.tags = mmParseTags([...(s.tags || []), value]); });
                save(next); renderFilters(); refresh();
            };
        };

        const renderFilters = () => {
            awmStyleView.tags=[...selectedTags];
            const data = load();
            const allTags = unique(data.styles.flatMap(s => s.tags || [])).sort((a,b) => a.localeCompare(b,'zh-CN'));
            const box = main.querySelector('#asq2TagFilter');
            const input = main.querySelector('#asq2StyleSearch');
            const suggestionBox = main.querySelector('#asq2TagSuggestions');

            // 文风页不再常驻显示全部标签，只显示已经选中的搜索标签。
            box.innerHTML = [...selectedTags].map(tag => `<span class="awm-tag active" data-filter-tag="${esc(tag)}">${esc(tag)} <button class="awm-tag-x" type="button" data-remove-filter-tag="${esc(tag)}">×</button></span>`).join('');
            box.querySelectorAll('[data-remove-filter-tag]').forEach(b => b.onclick = e => {
                e.stopPropagation();
                selectedTags.delete(b.dataset.removeFilterTag);
                renderFilters();
                refresh();
            });

            // 输入搜索词时，只联想已有标签；不会把全部标签铺开。
            const keyword = input?.value.trim().toLowerCase() || '';
            if (suggestionBox) {
                const matches = keyword ? allTags.filter(t => !selectedTags.has(t) && t.toLowerCase().includes(keyword)).slice(0, 12) : [];
                suggestionBox.innerHTML = matches.map(t => `<button type="button" class="awm-tag" data-suggest-tag="${esc(t)}">${esc(t)}</button>`).join('');
                suggestionBox.style.display = matches.length ? 'flex' : 'none';
                suggestionBox.querySelectorAll('[data-suggest-tag]').forEach(b => b.onclick = e => {
                    e.stopPropagation();
                    selectedTags.add(b.dataset.suggestTag);
                    input.value = '';
                    renderFilters();
                    refresh();
                    input.focus();
                });
            }

            renderBatchPopups(data, allTags);
        };

        const getFiltered = (key = main.querySelector('#asq2StyleSearch').value.trim().toLowerCase()) => {
            const data = load();
            return data.styles.filter(s => {
                const tagOK = !selectedTags.size || [...selectedTags].every(t => (s.tags||[]).includes(t));
                return tagOK && (!key || [s.name,s.author,s.note,...(s.tags||[]),s.content]
                    .some(value=>String(value??'').toLowerCase().includes(key)));
            });
        };

        const syncBatchTools = () => {
            const n = main.querySelectorAll('.style-select:checked').length;
            main.querySelector('#asq2SelectedCount').textContent='已选 '+n;
            main.querySelector('#asq2SelectAllWrap').hidden=!n;
            main.querySelector('#asq2SelectedCount').hidden=!n;
            main.querySelector('#asq2BatchTools').style.display=n?'flex':'none';
            if(!n){main.querySelector('#asq2AuthorPop').style.display='none';main.querySelector('#asq2TagPop').style.display='none';}
        };

        let lastRenderedSearching = false;
        const captureOpenState = () => {
            if (!lastRenderedSearching) {
                main.querySelectorAll('.awm-folder[data-folder-key]').forEach(el => {
                    styleUIState.folders[el.dataset.folderKey] = !!el.open;
                });
            }
            main.querySelectorAll('.awm-details[data-style-key]').forEach(el => {
                styleUIState.styles[el.dataset.styleKey] = !!el.open;
            });
        };

        const refresh = () => {
            captureOpenState();
            const query=main.querySelector('#asq2StyleSearch').value.trim();
            const isSearching = Boolean(query || selectedTags.size);
            lastRenderedSearching = isSearching;
            const list=getFiltered(query.toLowerCase()), selected=new Set(getSelectedIds()), folders=new Map();
            const byId=new Map(list.map(style=>[String(style.id),style]));
            const scroll=main.querySelector('#asq2StyleList').scrollTop;
            list.forEach(s=>{const f=s.author||'未署名';if(!folders.has(f))folders.set(f,[]);folders.get(f).push(s);});
            main.querySelector('#asq2StyleList').innerHTML=[...folders.entries()].map(([author,styles])=>`
                <details class="awm-folder" data-folder-key="${esc(author)}" ${(isSearching || styleUIState.folders[author] === true) ? 'open' : ''}><summary><span class="awm-folder-fold" aria-hidden="true"></span><input type="checkbox" class="style-group-select awm-check" data-author="${esc(author)}" aria-label="选择此作者组"><span class="awm-folder-name">${mmHighlight(author,query)}</span><span class="awm-meta">（${styles.length}）</span></summary>
                ${styles.map(s=>`<div class="awm-card"><div style="display:flex;align-items:center;gap:8px;min-width:0">
                    <input type="checkbox" class="style-select awm-check" value="${esc(s.id)}" ${selected.has(s.id)?'checked':''}>
                    <details class="awm-details" data-style-key="${esc(s.id)}" ${Object.prototype.hasOwnProperty.call(styleUIState.styles, s.id) && styleUIState.styles[s.id] ? 'open' : ''} style="flex:1;min-width:0"><summary style="cursor:pointer;user-select:none;display:flex;align-items:center;gap:4px;min-width:0;flex-wrap:nowrap">
                        <b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0">${mmHighlight(s.name,query)}</b>
                        
                        <span class="awm-count" style="flex:0 0 auto">${s.content.length}字</span>
                        <span class="awm-card-actions"><button class="awm-btn" data-copy="${esc(s.id)}" type="button">复制</button><button class="awm-btn" data-edit="${esc(s.id)}" type="button">编辑</button></span>
                    </summary>
                    <div data-style-body style="white-space:pre-wrap;line-height:1.6;margin-top:8px;max-height:280px;overflow:auto"></div></details></div>
                    ${(s.tags&&s.tags.length)?`<div class="awm-tags-row">${s.tags.map(t=>`<span class="awm-tag" data-list-tag="${esc(t)}">${mmHighlight(t,query)}</span>`).join('')}</div>`:''}
                    </div>`).join('')}</details>`).join('') || '<div class="awm-empty">还没有符合条件的文风</div>';
            function fillOpenStyle(el){
                const body=el.querySelector('[data-style-body]'),style=byId.get(el.dataset.styleKey);
                if(!el.open||!body||body.dataset.rendered||!style||!el.closest('.awm-folder')?.open)return;
                body.innerHTML=mmHighlight(style.content,query);
                body.dataset.rendered='true';
            }
            function bindOpenState(el, state, key, fill, persist = true){
                let last=el.open;
                el.addEventListener('toggle',()=>{
                    if(el.open===last)return;
                    last=el.open;
                    if(persist){
                        state[key]=last;
                        saveUIState();
                    }else if(!isSearching){
                        state[key]=last;
                    }
                    if(last)fill();
                });
            }
            main.querySelectorAll('.awm-folder[data-folder-key]').forEach(el=>{
                bindOpenState(el,styleUIState.folders,el.dataset.folderKey,()=>el.querySelectorAll('.awm-details[open]').forEach(fillOpenStyle),false);
            });
            main.querySelectorAll('.awm-details[data-style-key]').forEach(el=>{
                fillOpenStyle(el);
                bindOpenState(el,styleUIState.styles,el.dataset.styleKey,()=>fillOpenStyle(el));
            });
            main.querySelector('#asq2SelectAll').checked=list.length>0&&list.every(s=>selected.has(s.id)); syncBatchTools();
            main.querySelectorAll('.style-select').forEach(x=>x.onchange=()=>{syncBatchTools();renderBatchPopups(load(),unique(load().styles.flatMap(s=>s.tags||[])));});
            main.querySelectorAll('.style-group-select').forEach(check=>{
                const children=[...check.closest('.awm-folder').querySelectorAll('.style-select')];
                check.checked=children.every(x=>x.checked);check.indeterminate=children.some(x=>x.checked)&&!check.checked;
                check.onclick=e=>e.stopPropagation();
                check.onchange=()=>{children.forEach(x=>x.checked=check.checked);syncBatchTools();renderBatchPopups(load(),unique(load().styles.flatMap(s=>s.tags||[])));};
            });
            main.querySelector('#asq2StyleList').scrollTop=scroll;
            main.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const s=load().styles.find(x=>x.id===b.dataset.copy);if(!s)return;try{if(hostWindow.navigator?.clipboard?.writeText)await hostWindow.navigator.clipboard.writeText(s.content);else{const ta=root.createElement('textarea');ta.value=s.content;ta.style.position='fixed';ta.style.opacity='0';root.body.appendChild(ta);ta.select();root.execCommand('copy');ta.remove();}toast('已复制文风正文','success');}catch(_){toast('复制失败，请手动复制','warning');}});
            main.querySelectorAll('[data-edit]').forEach(b=>b.onclick=e=>{e.stopPropagation();captureOpenState();awmCaptureStyleView();editStyle(b.dataset.edit);});
            main.querySelectorAll('[data-list-tag]').forEach(b=>b.onclick=e=>{e.stopPropagation();const t=b.dataset.listTag;selectedTags.has(t)?selectedTags.delete(t):selectedTags.add(t);renderFilters();refresh();});
        };
        const styleSearch=mmBindPerfSearch(main.querySelector('#asq2StyleSearch'),()=>{renderFilters();refresh();},180);
        main.querySelector('#asq2StyleSearch').onkeydown=e=>{
            if(e.key!=='Enter'||e.isComposing||e.keyCode===229||styleSearch.isComposing())return;
            const value=e.currentTarget.value.trim();
            if(!value)return;
            const exact=unique(load().styles.flatMap(s=>s.tags||[])).find(t=>t.toLowerCase()===value.toLowerCase());
            if(exact && !selectedTags.has(exact)){
                e.preventDefault();
                selectedTags.add(exact);
                e.currentTarget.value='';
                renderFilters();
                refresh();
            }
        };
        main.querySelector('#asq2NewStyle').onclick=()=>editStyle();
        // 统一导入入口：TXT / DOCX 进入文风编辑器，JSON 进入 JSON 条目选择器。
        main.querySelector('#asq2StyleFile').onchange=async e=>{
            const file=e.target.files?.[0];
            if(!file)return;
            const ext=file.name.toLowerCase().split('.').pop();
            try{
                if(ext==='json'){
                    const raw=await file.text();
                    const candidates=parseJSONStyleCandidates(raw);
                    openStyleJsonImportPicker(candidates,file.name);
                }else if(ext==='txt'||ext==='docx'||ext==='doc'||ext==='pdf'){
                    const text=await readDocument(file),blocks=parseStyleBlocks(text);
                    if(blocks.length>1)openStyleJsonImportPicker(blocks.map(b=>({...b,author:'',tags:[]})),file.name);
                    else {
                        const block=blocks[0]||{name:'',content:text};
                        const name=awmInferImportName(block,file.name),candidate={...block,name,author:'',tags:[]};
                        if(awmStyleMatches(load().styles,name).length)await awmImportStyles([candidate]);
                        else await editStyle(null,file);
                    }
                }else{
                    toast('暂不支持这种文件格式','warning');
                }
            }catch(err){
                toast((ext==='json'?'JSON 导入失败：':'文件读取失败：')+err.message,'error');
            }finally{
                e.target.value='';
            }
        };
        main.querySelector('#asq2SelectAll').onchange=e=>{const ids=new Set(getFiltered().map(s=>s.id));main.querySelectorAll('.style-select').forEach(x=>x.checked=e.target.checked&&ids.has(x.value));syncBatchTools();renderBatchPopups(load(),unique(load().styles.flatMap(s=>s.tags||[])));};
        main.querySelector('#asq2AuthorBtn').onclick=()=>{const p=main.querySelector('#asq2AuthorPop');p.style.display=p.style.display==='none'?'block':'none';main.querySelector('#asq2TagPop').style.display='none';};
        main.querySelector('#asq2TagBtn').onclick=()=>{const p=main.querySelector('#asq2TagPop');p.style.display=p.style.display==='none'?'block':'none';main.querySelector('#asq2AuthorPop').style.display='none';};
        main.querySelector('#asq2BatchDelete').onclick=()=>deleteSelectedStyles(main);
        renderFilters(); refresh();
        main.querySelectorAll('.style-select').forEach(x=>x.checked=awmStyleView.selected.includes(x.value));syncBatchTools();
        const list=main.querySelector('#asq2StyleList');list.scrollTop=awmStyleView.scroll;
        hostWindow.requestAnimationFrame(()=>{if(list.isConnected)list.scrollTop=awmStyleView.scroll;});
    }

    // ============================================================
    // 文风编辑：紧凑标签输入
    // ============================================================
    // ============================================================
    // 7. 文风编辑 / 导入 / 作者 / 标签 / 字数
    // ============================================================
    function makeTagEditor(tags) {
        const initial=mmParseTags(tags);
        return `<div class="awm-tag-editor" id="fTagsEditor">${initial.map(t=>`<span class="awm-tag" data-tag="${esc(t)}">${esc(t)} <button class="awm-tag-x" type="button" data-remove-tag="${esc(t)}">×</button></span>`).join('')}<input class="awm-tag-editor-input" id="fTagInput" placeholder="输入标签，回车添加"></div>`;
    }
    function readTagsFromEditor(main){return [...main.querySelectorAll('[data-tag]')].map(x=>x.dataset.tag);}
    function bindTagEditor(main){
        const editor=main.querySelector('#fTagsEditor'),input=main.querySelector('#fTagInput'); if(!editor||!input)return;
        const addTag=value=>{for(const tag of mmParseTags(value)){
            if([...editor.querySelectorAll('[data-tag]')].some(x=>x.dataset.tag===tag))continue;
            const chip=root.createElement('span');chip.className='awm-tag';chip.dataset.tag=tag;
            chip.innerHTML=`${esc(tag)} <button class="awm-tag-x" type="button" data-remove-tag="${esc(tag)}">×</button>`;editor.insertBefore(chip,input);
        }input.value='';};
        input.addEventListener('paste',e=>{const text=e.clipboardData?.getData('text/plain');if(text&&/[、,，\r\n]/.test(text)){e.preventDefault();addTag(text)}});
        input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addTag(input.value);}});
        editor.addEventListener('click',e=>{const b=e.target.closest('[data-remove-tag]');if(b)b.parentElement.remove();});
    }

    // ============================================================
    // 文风编辑：名称 / 作者 / 标签 / 正文 / 导入
    // ============================================================
    async function editStyle(id, initialFile){
        awmCaptureStyleView();
        let imported=!!initialFile;
        const main=root.getElementById('awmMain'), oldData=load(), old=id?oldData.styles.find(x=>x.id===id):null;
        main.innerHTML=`<div class="awm-form awm-style-editor" style="height:100%;display:flex;flex-direction:column">
            <div class="awm-editor-top"><input class="awm-input awm-style-name" id="fName" placeholder="文风名称" value="${esc(old?.name||'')}">
                <div class="awm-actions" style="margin:0"><button class="awm-btn" id="fShowReplace" type="button" aria-expanded="false">替换</button><label class="awm-btn" style="cursor:pointer">导入<input id="fFile" type="file" accept=".txt,.docx,.pdf" style="display:none"></label><button class="awm-btn" id="fCancel" type="button">取消</button><button class="awm-btn" id="fSave" type="button">完成</button></div></div>
            <div class="awm-mm-style-replace" id="fReplacePanel" hidden><input class="awm-input" id="awmStyleFind" placeholder="查找正文词语"><input class="awm-input" id="awmStyleReplacement" placeholder="替换为"><button class="awm-btn" id="awmStyleReplaceAll" type="button">替换文风库全部正文</button></div>
            <input class="awm-input" id="fAuthor" placeholder="作者（可留空）" value="${esc(old?.author||'')}">
            ${makeTagEditor(old?.tags||[])}
            <textarea class="awm-area awm-style-content" id="fContent" placeholder="把文风当作 TXT 直接编辑。换行会原样保留……">${esc(old?.content||'')}</textarea>
            <div class="awm-count-line"><span id="fCount">${(old?.content||'').length}字</span></div>
            <div class="awm-style-note"><label for="fNote">备注</label><textarea id="fNote" class="awm-area" placeholder="写一些自己的话或感想……">${esc(old?.note||'')}</textarea></div></div>`;
        bindTagEditor(main);
        const countEl=main.querySelector('#fCount'),contentEl=main.querySelector('#fContent');
        contentEl.addEventListener('focus',awmStartStyleFocus);
        contentEl.addEventListener('input',()=>countEl.textContent=contentEl.value.length+'字');
        main.querySelector('#fShowReplace').onclick=()=>{
            const panel=main.querySelector('#fReplacePanel');panel.hidden=!panel.hidden;
            main.querySelector('#fShowReplace').setAttribute('aria-expanded',String(!panel.hidden));
            if(!panel.hidden)panel.querySelector('input').focus();
        };
        main.querySelector('#awmStyleReplaceAll').onclick=()=>{
            const find=main.querySelector('#awmStyleFind').value,replacement=main.querySelector('#awmStyleReplacement').value;
            if(!find)return toast('请先输入要替换的词','warning');
            const count=load().styles.reduce((n,item)=>n+(item.content.split(find).length-1),0);
            if(!count)return toast('文风正文没有找到这个词','warning');
            mmMountConfirm();
            mmOpenConfirm('批量替换文风正文','在文风库全部正文中将「'+find+'」替换为「'+replacement+'」，共 '+count+' 处。标题、标签、摘抄和酒馆角色卡不会改变。',()=>{
                const next=clone(load()),changedIds=[];
                for(const item of next.styles){
                    const content=item.content.split(find).join(replacement);
                    if(content!==item.content){item.content=content;changedIds.push(item.id);}
                }
                save(next);mmBroadcastStyleChanges(changedIds,'replace-all');
                if(id&&next.styles.some(item=>item.id===id)){
                    contentEl.value=contentEl.value.split(find).join(replacement);
                    countEl.textContent=contentEl.value.length+'字';
                }
                toast('已替换 '+count+' 处','success');
            });
        };
        main.querySelector('#fSave').onclick=async()=>{
            const pending=main.querySelector('#fTagInput');if(pending?.value.trim())pending.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
            const name=main.querySelector('#fName').value.trim();if(!name){awmEndStyleFocus();main.querySelector('#fName').focus();return toast('请填写文风名称','warning');}
            const author=main.querySelector('#fAuthor').value.trim(),tags=readTagsFromEditor(main),content=contentEl.value,next=load(),target=id?next.styles.find(x=>x.id===id):null;
            const prepared=awmPrepareStyle({name,author,tags,content,note:main.querySelector('#fNote').value});
            if(imported&&!target){await awmImportStyles([prepared]);return;}
            const styleId=target?.id||uid('style');
            if(target)Object.assign(target,prepared);else next.styles.push({id:styleId,...prepared});
            save(next);mmBroadcastStyleChanges([styleId],'save');render('styles');
        };
        main.querySelector('#fCancel').onclick=()=>render('styles');
        const loadImportedFile=async file=>{
            imported=true;
            const text=await readDocument(file),blocks=parseStyleBlocks(text),baseName=file.name.replace(/\.[^.]+$/,'');
            if(blocks.length<=1){
                const block=blocks[0]||{name:'',content:text};
                main.querySelector('#fName').value=block.name||baseName;
                main.querySelector('#fAuthor').value='';
                contentEl.value=block.content||text;
                const prepared=awmPrepareStyle({content:contentEl.value});contentEl.value=prepared.content;main.querySelector('#fNote').value=prepared.note;
                countEl.textContent=contentEl.value.length+'字';
                return;
            }
            let picker=main.querySelector('#fImportPicker');
            if(!picker){
                picker=root.createElement('select');
                picker.id='fImportPicker';
                picker.className='awm-select awm-import-picker';
                main.querySelector('.awm-editor-top').insertBefore(picker,main.querySelector('.awm-actions'));
            }
            picker.innerHTML=blocks.map((b,i)=>`<option value="${i}">${esc(b.name||(baseName+' #'+(i+1)))}</option>`).join('');
            const fill=()=>{
                const block=blocks[Number(picker.value)]||blocks[0];
                main.querySelector('#fName').value=block.name||baseName;
                main.querySelector('#fAuthor').value='';
                contentEl.value=block.content||'';
                const prepared=awmPrepareStyle({content:contentEl.value});contentEl.value=prepared.content;main.querySelector('#fNote').value=prepared.note;
                countEl.textContent=contentEl.value.length+'字';
            };
            picker.onchange=fill;fill();
        };

        main.querySelector('#fFile').onchange=async e=>{
            const file=e.target.files?.[0];if(!file)return;
            try{await loadImportedFile(file);}
            catch(err){toast('文件读取失败：'+err.message,'error');}
            finally{e.target.value='';}
        };

        if(initialFile) await loadImportedFile(initialFile);
    }

    // ============================================================
    // JSON 批量导入文风：兼容几种常见结构——
    //   1) 纯数组 [{name/title, content/text}, ...]
    //   2) { styles: [...] }（本插件自己的数据结构）
    //   3) { prompts: [...] }（SillyTavern 预设/正文本预设常见结构，
    //      用 name/identifier 当标题，content 当正文）
    //   4) 兜底：把顶层每个字符串字段当成一条候选
    // 只负责"解析出候选列表"，具体导入哪些由用户在弹窗里勾选决定。
    // ============================================================
    function parseJSONStyleCandidates(raw) {
        let obj;
        try { obj = JSON.parse(raw); } catch (_) { throw new Error('不是合法的 JSON 文件'); }

        let items = [];
        if (Array.isArray(obj)) items = obj;
        else if (obj && Array.isArray(obj.styles)) items = obj.styles;
        else if (obj && Array.isArray(obj.prompts)) items = obj.prompts;
        else if (obj && obj.entries && typeof obj.entries === 'object' && !Array.isArray(obj.entries)) {
            // SillyTavern 世界书/Lorebook 导出格式：entries 是以 "0"/"1"/... 为 key 的对象，
            // 标题字段是 comment，正文字段是 content。
            items = Object.values(obj.entries);
        } else if (obj && typeof obj === 'object') {
            items = Object.entries(obj).filter(([, v]) => typeof v === 'string').map(([k, v]) => ({ name: k, content: v }));
        }
        if (!items.length) throw new Error('没在这个 JSON 里找到可识别的文风内容');

        const candidates = items.map(it => {
            if (typeof it === 'string') return { name: '', content: it, tags: [], author: '' };
            const name = it.name ?? it.title ?? it.comment ?? it.identifier ?? it.id ?? '';
            const content = it.content ?? it.text ?? it.prompt ?? it.value ?? '';
            const tags = mmParseTags(it.tags || []);
            const author = typeof it.author === 'string' ? it.author : '';
            return { name: String(name || '').trim(), content: String(content ?? ''), tags, author, note:String(it.note||'') };
        }).filter(c => c.content.trim().length > 0);

        if (!candidates.length) throw new Error('这些条目都没有正文内容，没法导入');
        return candidates;
    }

    // 导入前先弹一个可勾选的列表，字数太少（很可能是占位/结构标记，不是真正的文风正文）
    // 的条目默认不勾，其余交给用户自己判断，避免几十条里的垃圾条目也被无脑导入。
    function openStyleJsonImportPicker(candidates, fileName) {
        const panel = root.getElementById(PANEL_ID);
        if (!panel || panel.style.display === 'none') return;
        if (panel.querySelector('#awm-json-import')) return;

        const MIN_LEN = 2000;
        const layer = root.createElement('div');
        layer.id = 'awm-json-import';
        layer.style.cssText = [
            'position:absolute',
            'z-index:20',
            'inset:0',
            'display:flex',
            'align-items:center',
            'justify-content:center',
            'padding:12px',
            'box-sizing:border-box',
            'background:rgba(0,0,0,.22)'
        ].join(';');

        const box = root.createElement('div');
        box.className = 'awm-modal-box';
        box.style.cssText = [
            'box-sizing:border-box',
            'width:min(420px,100%)',
            'max-height:calc(100% - 24px)',
            'padding:var(--awm-page-pad,16px)',
            'background:var(--SmartThemeBlurTintColor,#222)',
            'color:var(--SmartThemeBodyColor)',
            'border:1px solid var(--SmartThemeBorderColor,#666)',
            'border-radius:10px',
            'box-shadow:0 10px 35px #0008',
            'display:flex',
            'flex-direction:column',
            'overflow:hidden'
        ].join(';');

        box.innerHTML = `
            <div style="margin-bottom:8px;flex:0 0 auto">
                在「${esc(fileName)}」里找到 <b>${candidates.length}</b> 条，勾选要导入的文风（少于 2000 字的默认不勾选）：
            </div>
            <div style="margin-bottom:8px;flex:0 0 auto;display:flex;align-items:center;min-height:30px">
                <label style="cursor:pointer;display:inline-flex;align-items:center;gap:8px;white-space:nowrap;line-height:1.2"><input type="checkbox" id="jsonSelectAll" style="flex:0 0 auto;margin:0;width:18px;height:18px"> <span>全选 / 全不选</span></label><span style="margin-left:auto;font-size:.8em;opacity:.7">沿勾选栏拖动连选</span>
            </div>
            <div id="jsonImportList" style="flex:1 1 auto;min-height:0;overflow:auto;border:1px solid var(--SmartThemeBorderColor);border-radius:7px;padding:8px"></div>
            <div style="margin-top:8px;text-align:right;flex:0 0 auto">
                <button class="awm-btn" id="jsonImportCancel" type="button">取消</button>
                <button class="awm-btn" id="jsonImportOk" type="button">导入选中</button>
            </div>
        `;

        const list = box.querySelector('#jsonImportList');
        list.innerHTML = candidates.map((c, i) => `
            <label style="display:flex;align-items:center;gap:8px;padding:4px 4px;border-bottom:1px solid var(--SmartThemeBorderColor);cursor:pointer">
                <input type="checkbox" class="json-pick" data-i="${i}" ${c.content.trim().length >= MIN_LEN ? 'checked' : ''}>
                <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.name || '（未命名）')}</span>
                <span style="opacity:.6;font-size:.82em;flex:0 0 auto">${c.content.length}字</span>
            </label>`).join('');

        layer.appendChild(box);
        panel.appendChild(layer);

        const checks = () => [...box.querySelectorAll('.json-pick')];
        const all=box.querySelector('#jsonSelectAll');
        const sync=()=>{const items=checks(),n=items.filter(x=>x.checked).length;all.checked=n===items.length;all.indeterminate=n>0&&n<items.length;};
        all.onchange = e => {checks().forEach(x => x.checked = e.target.checked);sync();};
        let anchor=null,gesture=null,suppressClick=false;
        checks().forEach(x=>{x.style.cssText='flex:0 0 24px;width:24px;height:24px;margin:0;touch-action:none';});
        const range=(from,to,value)=>{const items=checks();for(let i=Math.min(from,to);i<=Math.max(from,to);i++)items[i].checked=value;sync();};
        list.addEventListener('pointerdown',e=>{
            const input=e.target.closest('.json-pick');if(!input||e.button!==0)return;
            const index=Number(input.dataset.i);e.preventDefault();suppressClick=true;
            gesture={id:e.pointerId,from:e.shiftKey&&anchor!==null?anchor:index,to:index,value:!input.checked};
            range(gesture.from,index,gesture.value);anchor=index;list.setPointerCapture(e.pointerId);
        });
        list.addEventListener('pointermove',e=>{
            if(!gesture||e.pointerId!==gesture.id)return;e.preventDefault();
            const bounds=list.getBoundingClientRect();
            if(e.clientY<bounds.top+28)list.scrollTop-=18;else if(e.clientY>bounds.bottom-28)list.scrollTop+=18;
            const rows=checks();let nearest=gesture.to,distance=Infinity;
            rows.forEach((input,i)=>{const r=input.getBoundingClientRect(),d=Math.abs(e.clientY-r.top-r.height/2);if(d<distance){distance=d;nearest=i;}});
            range(gesture.to,nearest,gesture.value);gesture.to=nearest;
        });
        const end=e=>{if(!gesture||e.pointerId!==gesture.id)return;gesture=null;if(list.hasPointerCapture(e.pointerId))list.releasePointerCapture(e.pointerId);hostWindow.setTimeout(()=>suppressClick=false,0);};
        list.addEventListener('pointerup',end);list.addEventListener('pointercancel',end);
        list.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopPropagation();return;}
            const input=e.target.closest('label')?.querySelector('.json-pick');if(!input)return;
            if(e.target!==input)return;
            const index=Number(input.dataset.i);if(e.shiftKey&&anchor!==null)range(anchor,index,input.checked);anchor=index;sync();
        });
        list.addEventListener('change',sync);sync();
        box.querySelector('#jsonImportCancel').onclick = () => layer.remove();
        box.querySelector('#jsonImportOk').onclick = () => {
            const chosenIdx = checks().filter(x => x.checked).map(x => Number(x.dataset.i));
            if (!chosenIdx.length) { toast('请至少选一条', 'warning'); return; }

            layer.remove();
            awmImportStyles(chosenIdx.map((i,n)=>({...candidates[i],name:candidates[i].name||('导入文风 '+(n+1)),author:candidates[i].author||String(fileName||'').replace(/\.[^.]+$/,'')}))).catch(err=>toast('导入失败：'+err.message,'error'));
        };
    }

    // ============================================================
    // 文风批量删除：只删除选中的文风，并同步清理摘抄关联
    // ============================================================
    function deleteSelectedStyles(main) {
        const ids = [...main.querySelectorAll('.style-select:checked')].map(x => x.value);
        if (!ids.length) return toast('请先选择文风', 'warning');
        if (root.getElementById('awm-delete-confirm')) return;

        const panel = root.getElementById(PANEL_ID);
        if (!panel) return;

        const layer = root.createElement('div');
        layer.id = 'awm-delete-confirm';
        layer.style.cssText = 'position:absolute;z-index:20;inset:0;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;background:rgba(0,0,0,.22)';

        const box = root.createElement('div');
        box.className = 'awm-modal-box';
        box.style.cssText = 'box-sizing:border-box;width:min(420px,100%);max-width:100%;padding:var(--awm-page-pad,16px);background:var(--SmartThemeBlurTintColor,#222);color:var(--SmartThemeBodyColor);border:1px solid var(--SmartThemeBorderColor,#666);border-radius:10px;box-shadow:0 10px 35px #0008';
        box.innerHTML = '<div style="margin-bottom:8px">确定删除已选的 ' + ids.length + ' 个文风？</div><button class="awm-btn" id="awmYes">删除</button> <button class="awm-btn" id="awmNo">取消</button>';
        layer.appendChild(box);
        panel.appendChild(layer);

        box.querySelector('#awmYes').onclick = () => {
            const data = load();
            const idSet = new Set(ids);
            data.styles = data.styles.filter(s => !idSet.has(s.id));
            data.quotes.forEach(q => q.styles = (q.styles || []).filter(id => !idSet.has(id)));
            save(data);
            layer.remove();
            render('styles');
        };
        box.querySelector('#awmNo').onclick = () => layer.remove();
    }

    function deleteStyle(id) {
        const data = load();
        const s = data.styles.find(x => x.id === id);
        if (!s) return;

        if (root.getElementById('awm-delete-confirm')) return;
        const panel = root.getElementById(PANEL_ID);
        if (!panel) return;

        const layer = root.createElement('div');
        layer.id = 'awm-delete-confirm';
        layer.style.cssText = 'position:absolute;z-index:20;inset:0;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;background:rgba(0,0,0,.22)';

        const box = root.createElement('div');
        box.className = 'awm-modal-box';
        box.style.cssText = 'box-sizing:border-box;width:min(420px,100%);max-width:100%;padding:var(--awm-page-pad,16px);background:var(--SmartThemeBlurTintColor,#222);color:var(--SmartThemeBodyColor);border:1px solid var(--SmartThemeBorderColor,#666);border-radius:10px;box-shadow:0 10px 35px #0008';
        box.innerHTML = '<div style="margin-bottom:8px">确定删除「' + esc(s.name) + '」？</div><button class="awm-btn" id="awmYes">删除</button> <button class="awm-btn" id="awmNo">取消</button>';
        layer.appendChild(box);
        panel.appendChild(layer);

        box.querySelector('#awmYes').onclick = () => {
            const next = load();
            next.styles = next.styles.filter(x => x.id !== id);
            next.quotes.forEach(q => q.styles = (q.styles || []).filter(x => x !== id));
            save(next);
            layer.remove();
            render('styles');
        };
        box.querySelector('#awmNo').onclick = () => layer.remove();
    }


    // ============================================================

    function awmPrepareStyle(style) {
        const text=String(style.content||'');let note=String(style.note||'').trim(),cursor=0;
        while(cursor<text.length){
            const start=text.indexOf('{{',cursor);if(start<0)break;
            let depth=1,i=start+2;
            while(i<text.length&&depth){if(text.slice(i,i+2)==='{{'){depth++;i+=2;}else if(text.slice(i,i+2)==='}}'){depth--;i+=2;}else i++;}
            if(depth)break;
            const inner=text.slice(start+2,i-2).trim();
            // Preserve the source body, and avoid appending the same extracted note on each save.
            if(inner&&!/^(?:user|char)$/i.test(inner)&&!('\n\n'+note+'\n\n').includes('\n\n'+inner+'\n\n'))note=[note,inner].filter(Boolean).join('\n\n');
            cursor=i;
        }
        return {...style,tags:mmParseTags(style.tags||[]),content:text,note};
    }
    function awmStyleKey(name) {
        return String(name||'').normalize('NFKC').toLowerCase().replace(/\([^)]*\)|（[^）]*）|\[[^\]]*\]/g,'')
            .replace(/\bv\d+(?:\.\d+)*\b/g,'').replace(/[^\p{L}\p{N}]/gu,'');
    }
    function awmStyleScore(a,b) {
        a=awmStyleKey(a);b=awmStyleKey(b);if(!a||!b)return 0;if(a===b)return 1;if(Math.min(a.length,b.length)<4)return 0;
        let row=Array.from({length:b.length+1},(_,i)=>i);
        for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}
        return 1-row[b.length]/Math.max(a.length,b.length);
    }
    function awmStyleNameSuffixes(name){
        const parts=String(name||'').normalize('NFKC').split(/[-‐‑‒–—:|／/]+/u);
        return parts.slice(1).map((_,i)=>awmStyleKey(parts.slice(i+1).join('-'))).filter(Boolean);
    }
    function awmStyleMatches(styles,name){
        const key=awmStyleKey(name),suffixes=awmStyleNameSuffixes(name);
        return styles.map(s=>{
            const oldKey=awmStyleKey(s.name);
            const score=key&&key===oldKey?1:
                (oldKey&&(suffixes.includes(oldKey)||awmStyleNameSuffixes(s.name).includes(key))) ? .97 : awmStyleScore(s.name,name);
            return {s,score};
        }).filter(x=>x.score>=.82).sort((a,b)=>b.score-a.score).map(x=>x.s);
    }
    function awmInferImportName(block,fileName){
        const styles=load().styles;
        const base=String(fileName||'').replace(/\.[^.]+$/,'').trim();
        const fileMatch=styles.find(s=>awmStyleKey(s.name)===awmStyleKey(base));
        if(fileMatch)return fileMatch.name;
        if(String(block?.name||'').trim())return String(block.name).trim();
        const raw=String(block?.content||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(0,8);
        const heading=raw.map(line=>line.replace(/^#{1,6}\s*|^\*+|\*+$|^【|】$|^《|》$/g,'').replace(/^(?:文风|标题|名称|writing style|title)\s*[:：]\s*/i,'').trim())
            .filter(line=>line.length>0&&line.length<=90);
        for(const line of heading){const exact=styles.find(s=>awmStyleKey(s.name)===awmStyleKey(line));if(exact)return exact.name;}
        for(const line of heading){const matches=awmStyleMatches(styles,line);if(matches.length&&awmStyleScore(matches[0].name,line)>=.9)return matches[0].name;}
        return base;
    }
    function awmStyleDiff(oldText,newText) {
        const a=oldText.split('\n'),b=newText.split('\n');
        if(a.length*b.length>160000){
            const oldChanged=new Set(),newChanged=new Set();
            for(let i=0;i<Math.max(a.length,b.length);i++)if(a[i]!==b[i]){if(i<a.length)oldChanged.add(i);if(i<b.length)newChanged.add(i);}
            return {oldChanged,newChanged};
        }
        const dp=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
        for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)
            dp[i][j]=a[i]===b[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
        const oldChanged=new Set(),newChanged=new Set();let i=0,j=0;
        while(i<a.length&&j<b.length){
            if(a[i]===b[j]){i++;j++;}
            else if(dp[i+1][j]>=dp[i][j+1])oldChanged.add(i++);
            else newChanged.add(j++);
        }
        while(i<a.length)oldChanged.add(i++);
        while(j<b.length)newChanged.add(j++);
        return {oldChanged,newChanged};
    }
    function awmCompareStyle(incoming,matches,index,total) {
        return new Promise(resolve=>{
            const panel=root.getElementById(PANEL_ID),layer=root.createElement('div');layer.id='awm-style-compare';
            layer.style.cssText='position:absolute;inset:0;z-index:50;padding:12px;display:flex;background:#0006';
            layer.innerHTML=`<div class="awm-compare-box"><div>对比文风 ${index+1} / ${total}</div><select aria-label="匹配的已有文风"></select><div class="awm-compare-summary" role="status"></div><div class="awm-compare-cols"><section><b data-old-title></b><pre data-old-content></pre></section><section><b data-new-title></b><pre data-new-content></pre></section></div><div class="awm-compare-actions"><button class="awm-btn" data-choice="old">保留旧版</button><button class="awm-btn" data-choice="new">仅替换正文</button><button class="awm-btn" data-choice="skip" title="新增新版，保留旧版">跳过</button><span style="font-size:12px">替换只改正文；跳过保留两版</span></div></div>`;
            const select=layer.querySelector('select');matches.forEach(s=>{const o=root.createElement('option');o.value=s.id;o.textContent=s.name;select.appendChild(o)});select.hidden=matches.length===1;
            const format=s=>String(s.content||'');
            const paint=(node,lines,changed,kind)=>{
                node.innerHTML=lines.map((line,i)=>changed.has(i)?'<span class="awm-diff-'+kind+'">'+esc(line||' ')+'</span>':esc(line||' ')).join('\n');
            };
            const draw=()=>{
                const old=matches.find(x=>x.id===select.value)||matches[0],oldText=format(old),newText=format(incoming);
                const diff=awmStyleDiff(oldText,newText);
                layer.querySelector('[data-old-title]').textContent='旧版 · '+old.name;
                layer.querySelector('[data-new-title]').textContent='新版 · '+incoming.name;
                layer.querySelector('.awm-compare-summary').textContent=diff.oldChanged.size||diff.newChanged.size
                    ? '旧版变化 '+diff.oldChanged.size+' 行 · 新版变化 '+diff.newChanged.size+' 行（着色处）'
                    : '两版内容相同';
                paint(layer.querySelector('[data-old-content]'),oldText.split('\n'),diff.oldChanged,'old');
                paint(layer.querySelector('[data-new-content]'),newText.split('\n'),diff.newChanged,'new');
            };
            select.onchange=draw;draw();
            let answered=false;layer.querySelectorAll('[data-choice]').forEach(b=>b.onclick=event=>{if(answered||event.detail>1)return;answered=true;event.stopPropagation();const id=select.value;layer.remove();resolve({choice:b.dataset.choice,id})});panel.appendChild(layer);awmFixContrast();
        });
    }
    let awmStyleImportBusy=false;
    async function awmImportStyles(candidates) {
        if(awmStyleImportBusy){toast('当前导入尚未完成','warning');return;}
        awmStyleImportBusy=true;
        const operations = [];
        let preview = clone(load().styles);
        let added=0,updated=0,kept=0,identical=0;
        const batch=uid('import');
        const log=(status,details)=>mmLog('styleImport','styles',status,'',undefined,{batch,...details});
        log('started',{total:candidates.length});
        const applyOperations = styles => {
            const byId = new Map(styles.map(style => [style.id, style]));
            for (const operation of operations) {
                const target = byId.get(operation.id);
                if (operation.add) {
                    if (!target) {
                        const added = { ...operation.add };
                        styles.push(added);
                        byId.set(added.id, added);
                    }
                } else if (target) {
                    target.content = operation.content;
                }
            }
            return styles;
        };
        const addStyle = incoming => {
            const addedStyle = { ...incoming, id: uid('style') };
            operations.push({ id: addedStyle.id, add: addedStyle });
            preview.push(addedStyle);
            added++;
        };
        try{
            for(let i=0;i<candidates.length;i++){
                const incoming=awmPrepareStyle(candidates[i]);
                const matches=awmStyleMatches(preview,incoming.name);
                const same=preview.find(s=>String(s.content||'')===incoming.content);
                if(same){identical++;log('identical-skipped',{index:i+1,total:candidates.length,matchedId:same.id});continue;}
                if(!matches.length){addStyle(incoming);log('added',{index:i+1,reason:'unmatched'});continue;}
                log('review',{index:i+1,total:candidates.length,matchCount:matches.length,matchedIds:matches.map(s=>s.id)});
                const answer=await awmCompareStyle(incoming,matches,i,candidates.length);
                preview=applyOperations(clone(load().styles));
                if(answer.choice==='new'){
                    const old=preview.find(s=>s.id===answer.id);
                    if(old){
                        old.content=incoming.content;
                        operations.push({ id: old.id, content: incoming.content });
                        updated++;
                        log('body-replaced',{index:i+1,matchedId:old.id});
                    } else {
                        addStyle(incoming);
                        log('added',{index:i+1,reason:'matched-style-removed',matchedId:answer.id});
                    }
                }else if(answer.choice==='skip'){
                    addStyle(incoming);
                    log('added',{index:i+1,reason:'skip-keep-both',matchedId:answer.id});
                }else{kept++;log('kept-old',{index:i+1,matchedId:answer.id});}
                await new Promise(resolve=>hostWindow.requestAnimationFrame(resolve));
                preview=applyOperations(clone(load().styles));
            }
            if(operations.length){
                const latest=clone(load());
                latest.styles=applyOperations(latest.styles);
                const validIds=new Set(latest.styles.map(style=>style.id));
                save(latest);
                mmBroadcastStyleChanges(operations.map(operation=>operation.id).filter(id=>validIds.has(id)),'import');
            }
            render('styles');log('completed',{added,updated,kept,identical});
            toast('导入完成：新增 '+added+'，正文更新 '+updated+'，保留旧版 '+kept+'，正文相同 '+identical,'success');
        }catch(error){log('failed',{message:error.message});throw error;}
        finally{awmStyleImportBusy=false;}
    }
    function awmTagTone(tag){return /^@/.test(tag.trim())?'red':tag.trim().toUpperCase()==='NSFW'?'yellow':'';}
    function mmBindPerfSearch(input, run, delay, {invalidate,prepare} = {}) {
        let composing=false,timer=0;
        const cancel=()=>hostWindow.clearTimeout(timer);
        const queue=event=>{
            cancel();invalidate?.();
            if(composing||event?.isComposing)return;
            const value=input.value, context=prepare?.(value);
            timer=hostWindow.setTimeout(()=>{if(input.isConnected&&input.value===value&&!composing)run(value,context);},delay);
        };
        input.addEventListener('compositionstart',()=>{composing=true;cancel();invalidate?.();});
        input.addEventListener('compositionend',()=>{composing=false;queue();});
        input.addEventListener('input',queue);
        return {cancel,isComposing:()=>composing};
    }
    const awmContrastPalette=new WeakMap();
    function awmFixContrast() {
        const panel=root.getElementById(PANEL_ID);if(!panel||panel.style.display==='none')return;
        const cs=hostWindow.getComputedStyle(panel);
        const parse=v=>{v=v.trim();if(/^#[0-9a-f]{3,8}$/i.test(v)){let hex=v.slice(1);if(hex.length===3||hex.length===4)hex=[...hex].map(x=>x+x).join('');return [0,2,4].map(i=>parseInt(hex.slice(i,i+2),16));}const m=v.match(/[\d.]+/g);return m?.length>=3?m.slice(0,3).map(Number):null;};
        let bg=parse(cs.backgroundColor)||[248,246,239],fg=parse(hostWindow.getComputedStyle(root.documentElement).getPropertyValue('--SmartThemeBodyColor'))||parse(cs.color)||[40,45,40];
        const lum=c=>c.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
        if((Math.max(lum(bg),lum(fg))+.05)/(Math.min(lum(bg),lum(fg))+.05)<4.5)fg=lum(bg)>.179?[25,25,25]:[245,245,245];
        const background='rgb('+bg.join(',')+')',foreground='rgb('+fg.join(',')+')',signature=background+'|'+foreground;
        const apply=(element,properties)=>{
            if(!element||awmContrastPalette.get(element)===signature)return;
            for(const [key,value] of properties)element.style.setProperty(key,value);
            awmContrastPalette.set(element,signature);
        };
        apply(panel,[['--SmartThemeBodyColor',foreground],['--black70a',background],['--black30a',background],['--awm-safe-bg',background],['--awm-safe-ink',foreground]]);
        panel.querySelectorAll('.awm-tag').forEach(el=>{const tone=awmTagTone(el.dataset.tag||el.dataset.listTag||el.dataset.batchTag||el.dataset.suggestTag||el.textContent.replace(/×/g,'').trim());if(el.dataset.tone!==tone)el.dataset.tone=tone});
        for(const side of ['char','user'])apply(mmFrame(side)?.contentDocument?.body,[['--bg',background],['--panel',background],['--ink',foreground]]);
    }
    let awmContrastEntries = [];
    let awmContrastRefresh = null;
    let awmContrastFrame = 0;
    function awmPauseContrastObservers() {
        if (awmContrastFrame) { hostWindow.cancelAnimationFrame?.(awmContrastFrame); awmContrastFrame = 0; }
        for (const item of awmContrastEntries) { try { item.observer.disconnect(); } catch (_) {} }
    }
    function awmResumeContrastObservers(panel) {
        const targetPanel = panel || root.getElementById(PANEL_ID);
        if (!targetPanel?.isConnected || targetPanel.style.display === 'none' || !awmContrastEntries.length) return;
        for (const item of awmContrastEntries) {
            try {
                item.observer.disconnect();
                const node = item.kind === 'panel' ? targetPanel : item.kind === 'html' ? root.documentElement : root.body;
                if (node) item.observer.observe(node, item.options);
            } catch (_) {}
        }
    }
    function awmDisposeContrastObservers() {
        awmPauseContrastObservers();
        awmContrastEntries = [];
        awmContrastRefresh = null;
        const panel = root.getElementById(PANEL_ID);
        if (panel) delete panel.dataset.awmStyleUiBound;
    }
    function awmEnhanceStyleUI(panel) {
        if (!panel) return;
        if (panel.dataset.awmStyleUiBound === '1' && awmContrastEntries.length) {
            awmResumeContrastObservers(panel);
            return;
        }
        panel.dataset.awmStyleUiBound = '1';
        if (!panel.querySelector('style[data-awm-style-ui]')) {
            const style=root.createElement('style');style.dataset.awmStyleUi='1';style.textContent=`
        #${PANEL_ID}{color:var(--awm-safe-ink,var(--SmartThemeBodyColor))}
        #${PANEL_ID} .awm-input,#${PANEL_ID} .awm-select,#${PANEL_ID} .awm-area,#${PANEL_ID} .awm-modal-box,#${PANEL_ID} .awm-dialog,#${PANEL_ID} .awm-mm-dialog,#${PANEL_ID} select,#${PANEL_ID} .awm-tag-editor-input{background:var(--awm-safe-bg)!important;color:var(--awm-safe-ink)!important}
        #${PANEL_ID} .awm-btn,#${PANEL_ID} .awm-tag,#${PANEL_ID} .awm-tab{color:var(--awm-safe-ink)}
        #${PANEL_ID} .awm-card,#${PANEL_ID} .awm-folder,#${PANEL_ID} .awm-tag-editor{background:var(--awm-safe-bg);color:var(--awm-safe-ink)}
        #${PANEL_ID} .awm-tag[data-tone="yellow"]{background:#ffe184!important;color:#513800!important}
        #${PANEL_ID} .awm-tag[data-tone="red"]{background:#f7b5b5!important;color:#6e1111!important}
        #${PANEL_ID} [hidden]{display:none!important}
        #${PANEL_ID} .awm-folder-name{font-size:1.08em;font-weight:700}
        #${PANEL_ID} .awm-folder>summary .awm-meta{font-size:.78em;font-weight:400}
        #${PANEL_ID} .awm-details>summary>b{font-size:.94em;font-weight:500}
        #${PANEL_ID} .awm-details .awm-count{font-size:.75em;font-weight:400}
        #${PANEL_ID} .awm-compare-summary{font-size:12px;opacity:.84}
        #${PANEL_ID} .awm-diff-old{background:#f9d7d2;color:#5b1f1f;box-decoration-break:clone}
        #${PANEL_ID} .awm-diff-new{background:#d5efd8;color:#153f23;box-decoration-break:clone}
        .awm-compare-box{container-type:inline-size;width:100%;min-width:0;min-height:0;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:10px;background:var(--awm-safe-bg);color:var(--awm-safe-ink)}
        .awm-compare-box select{width:100%;max-width:100%;min-width:0}.awm-compare-cols b{overflow-wrap:anywhere}
        .awm-compare-cols{display:grid;grid-template-columns:1fr 1fr;gap:12px;flex:1;min-height:0;overflow:auto}.awm-compare-cols section{display:flex;flex-direction:column;min-height:0;min-width:0}.awm-compare-cols pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;min-height:0}.awm-compare-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
        @container(max-width:680px){.awm-compare-cols{grid-template-columns:1fr;grid-template-rows:1fr 1fr}}
        `;panel.appendChild(style);
        }
        awmDisposeContrastObservers();
        panel.dataset.awmStyleUiBound = '1';
        awmContrastRefresh=()=>{
            if(awmContrastFrame)return;
            const currentPanel=root.getElementById(PANEL_ID);
            if(!currentPanel?.isConnected||currentPanel.style.display==='none')return;
            awmContrastFrame=hostWindow.requestAnimationFrame(()=>{awmContrastFrame=0;awmFixContrast();});
        };
        awmContrastEntries=[
            {kind:'panel',observer:new MutationObserver(awmContrastRefresh),options:{childList:true,subtree:true}},
            {kind:'html',observer:new MutationObserver(awmContrastRefresh),options:{attributes:true,attributeFilter:['style','class']}},
        ];
        if(root.body)awmContrastEntries.push({kind:'body',observer:new MutationObserver(awmContrastRefresh),options:{attributes:true,attributeFilter:['style','class']}});
        awmResumeContrastObservers(panel);
        awmContrastRefresh();
    }
    // 9. 设置 / 酒馆文风库
    // ============================================================
    // ============================================================
    // 8b. 生成记录与 Token 统计页面（F2，仅 UI，数据来自 window.__awmGenerationStats）
    // ============================================================
    let disposeGenStats = null;
    function renderGenStats(main) {
        disposeGenStats?.();
        main.innerHTML = '';
        const wrap = root.createElement('div'); wrap.className = 'awm-gs';
        main.append(wrap);
        const el = (tag, cls, text) => { const n = root.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
        const api = () => hostWindow.__awmGenerationStats;
        if (!api()) { wrap.append(el('p', 'awm-gs-empty', '生成记录模块尚未加载，请稍后重新打开本页。')); return; }
        const f = { fromDate: '', toDate: '', model: '', region: '', preset: '', channel: '', status: '' };
        let shown = 60;
        const fmtInt = n => Number(n).toLocaleString('zh-CN');
        const tokenText = (value, source) => value === null || value === undefined ? '未知' : fmtInt(value) + (source === 'estimated' ? '（估算）' : '');
        const fmtTime = ts => { const d = new Date(ts), p = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); };
        const fmtSec = ms => Number.isFinite(ms) ? (ms / 1000).toFixed(1) + ' 秒' : '未知';
        const flag = code => /^[A-Za-z]{2}$/.test(code || '') ? String.fromCodePoint(...[...code.toUpperCase()].map(c => 127397 + c.charCodeAt(0))) : '🌐';
        const TYPE = { normal: '普通生成', reroll: '重 R', continue: '续写' };
        const STATUS = { success: '成功', failed: '失败', aborted: '中断' };
        const statsBar = el('div', 'awm-gs-cards');
        const filterBar = el('div', 'awm-gs-filters');
        const actionBar = el('div', 'awm-gs-actions');
        const confirmBox = el('div', 'awm-gs-confirm'); confirmBox.hidden = true;
        const regionBox = el('div', 'awm-gs-regions');
        const list = el('div', 'awm-gs-list');
        const note = el('p', 'awm-gs-note', '');
        wrap.append(statsBar, regionBox, filterBar, actionBar, confirmBox, list, note);

        const mkSelect = (key, label) => {
            const s = el('select', 'awm-gs-select'); s.setAttribute('aria-label', label); s.dataset.key = key;
            s.onchange = () => { f[key] = s.value; shown = 60; refresh(false); };
            return s;
        };
        const selects = { model: mkSelect('model', '模型'), preset: mkSelect('preset', '预设'), channel: mkSelect('channel', '渠道'), region: mkSelect('region', '地区') };
        const labels = { model: '全部模型', preset: '全部预设', channel: '全部渠道', region: '全部地区' };
        const mkDate = (key, label) => { const i = el('input', 'awm-gs-date'); i.type = 'date'; i.setAttribute('aria-label', label); i.title = label; i.onchange = () => { f[key] = i.value; shown = 60; refresh(false); }; return i; };
        const fromInput = mkDate('fromDate', '起始日期'), toInput = mkDate('toDate', '截止日期');
        const statusSel = el('select', 'awm-gs-select'); statusSel.setAttribute('aria-label', '状态');
        [['', '全部状态'], ['success', '成功'], ['failed', '失败'], ['aborted', '中断']].forEach(([v, t]) => { const o = el('option', '', t); o.value = v; statusSel.append(o); });
        statusSel.onchange = () => { f.status = statusSel.value; shown = 60; refresh(false); };
        const dateGroup = el('div', 'awm-gs-dates'); dateGroup.append(fromInput, el('span', '', '至'), toInput);
        filterBar.append(dateGroup, selects.model, selects.preset, selects.channel, selects.region, statusSel);

        const syncOptions = () => {
            const opts = api().getFilterOptions?.() || {};
            const map = { model: opts.models, preset: opts.presets, channel: opts.channels, region: opts.regions };
            for (const key of Object.keys(selects)) {
                const s = selects[key], values = Array.isArray(map[key]) ? map[key] : [];
                if (f[key] && !values.includes(f[key])) f[key] = '';
                s.textContent = '';
                const all = el('option', '', labels[key]); all.value = ''; s.append(all);
                values.forEach(v => { const o = el('option', '', v); o.value = v; s.append(o); });
                s.value = f[key];
            }
        };
        const activeFilters = () => Object.fromEntries(Object.entries(f).filter(([, v]) => v));
        const download = (name, text, mime) => {
            const blob = new Blob([text], { type: mime }), url = URL.createObjectURL(blob), a = root.createElement('a');
            a.href = url; a.download = name; root.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500);
        };
        const mkBtn = (text, fn, cls = '') => { const b = el('button', 'awm-btn ' + cls, text); b.type = 'button'; b.onclick = fn; return b; };
        const recipes = () => {
            const value = hostWindow.__awmRecipeFavorites;
            if (!value) throw Error('收藏配方模块尚未就绪');
            return value;
        };
        const binding = () => {
            const value = hostWindow.__awmPresetApiBinding;
            if (!value) throw Error('API 预设模块尚未就绪');
            return value;
        };
        const openApiPreset = async preset => {
            const save = hostWindow.__awmOpenPresetApiBindingDialog;
            if (typeof save !== 'function') return toast('快捷套餐尚未就绪', 'warning');
            try { await save(typeof preset === 'string' ? preset : undefined); }
            catch (_) { toast('套餐保存框打开失败', 'warning'); }
        };
        const copyPartial = async text => {
            try {
                if (hostWindow.navigator?.clipboard?.writeText) await hostWindow.navigator.clipboard.writeText(text);
                else {
                    const field = el('textarea', 'awm-gs-copy'); field.value = text;
                    field.style.cssText = 'position:fixed;opacity:0'; wrap.append(field);
                    const previous = root.activeElement;
                    try { field.focus(); field.select(); if (!root.execCommand('copy')) throw Error('copy-failed'); }
                    finally { field.remove(); previous?.focus?.({preventScroll:true}); }
                }
                toast('已复制半成品', 'success');
            } catch (_) { toast('复制失败，请展开后手动复制', 'warning'); }
        };
        const mkAsyncBtn = (label, action, operation) => {
            const button = mkBtn(label, async () => {
                if (button.disabled) return;
                button.disabled = true;
                try {
                    const result = await action();
                    if (operation === 'apply' && !result?.applied) {
                        mmLog('recipeUi', 'preset', 'failed', '', undefined, {operation, reason: result?.reason || 'not-applied'});
                        toast('配方未完整应用，请打开 API 预设核对（' + (result?.reason || '未就绪') + '）', 'warning');
                    } else {
                        mmLog('recipeUi', 'preset', 'completed', '', undefined, {operation});
                        toast(operation === 'apply' ? '已调用配方' : '已保存', 'success');
                    }
                    await renderRecipes();
                } catch (error) {
                    mmLog('recipeUi', 'preset', 'failed', '', undefined, {operation});
                    toast(error.message || '操作失败', 'warning');
                } finally { button.disabled = false; }
            });
            return button;
        };
        const recipeBox = el('details', 'awm-gs-recipes');
        const recipeList = el('div', 'awm-gs-recipe-list');
        const recipeActions = el('div', 'awm-gs-recipe-actions');
        recipeBox.append(el('summary', '', '收藏配方'), recipeActions, recipeList);
        recipeActions.append(mkAsyncBtn('收藏当前配置', () => {
            const current = binding();
            return recipes().save({...current.captureCurrentAsBinding(), preset: current.getCurrentPresetName()});
        }, 'save'), mkBtn('保存套餐', openApiPreset));
        actionBar.after(recipeBox);
        let recipeSeq = 0;
        const renderRecipes = async () => {
            const mine = ++recipeSeq;
            try {
                const saved = await recipes().list();
                if (mine !== recipeSeq || !wrap.isConnected) return;
                recipeList.textContent = '';
                if (!saved.length) recipeList.append(el('p', 'awm-gs-empty', '暂无收藏配方'));
                for (const recipe of saved) {
                    const item = el('article', 'awm-gs-recipe');
                    const channel = recipe.chatCompletionSource || recipe.profileName || '沿用当前渠道';
                    item.append(el('b', '', recipe.model || '沿用当前模型'), el('p', '', '预设：' + (recipe.preset || '沿用当前') + ' · 渠道：' + channel), el('p', 'awm-gs-recipe-note', recipe.note || '暂无备注'));
                    const actions = el('div', 'awm-gs-recipe-actions');
                    actions.append(mkAsyncBtn('一键调用', () => recipes().apply(recipe.id), 'apply'), mkBtn('编辑备注', () => {
                        if (item.querySelector('.awm-gs-recipe-note-editor')) return;
                        const editor = el('div', 'awm-gs-recipe-note-editor');
                        const input = el('textarea', 'awm-gs-recipe-note-input');
                        input.value = recipe.note || ''; input.maxLength = 2000; input.setAttribute('aria-label', '配方备注');
                        editor.append(input, mkAsyncBtn('保存备注', () => recipes().updateNote(recipe.id, input.value), 'note'), mkBtn('取消', () => editor.remove()));
                        item.append(editor); input.focus();
                    }), mkAsyncBtn('删除', () => recipes().remove(recipe.id), 'remove'), mkBtn('保存套餐', () => openApiPreset(recipe.preset)));
                    item.append(actions); recipeList.append(item);
                }
            } catch (_) {
                if (mine !== recipeSeq || !wrap.isConnected) return;
                recipeList.textContent = '收藏配方读取失败，请稍后重新打开';
            }
        };
        const stamp = () => fmtTime(Date.now()).replace(/[: ]/g, '-');
        const exportBtn = format => mkBtn('导出 ' + format.toUpperCase(), () => {
            try {
                const text = api().exportData(activeFilters(), format);
                download('生成记录-' + stamp() + '.' + format, format === 'csv' ? '\ufeff' + text : text, format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json');
            } catch (error) { toast(error.message || '导出失败', 'warning'); }
        });
        const showConfirm = mode => {
            confirmBox.textContent = ''; confirmBox.hidden = false;
            const count = api().list(activeFilters()).length;
            confirmBox.append(el('p', '', mode === 'all' ? '确认清空全部生成记录？此操作不可撤销。' : '确认清理当前筛选出的 ' + count + ' 条记录？此操作不可撤销。'));
            const row = el('div', 'awm-gs-confirm-row');
            row.append(mkBtn('取消', () => { confirmBox.hidden = true; }), mkBtn('确认清理', async () => {
                try {
                    if (mode === 'all') await api().clear({ all: true });
                    else await api().clear({ ids: api().list(activeFilters()).map(r => r.id) });
                    toast('已清理生成记录', 'success');
                } catch (error) { toast(error.message || '清理失败', 'warning'); }
                confirmBox.hidden = true; refresh(true);
            }, 'awm-gs-danger'));
            confirmBox.append(row);
        };
        const refreshRegionBtn = mkBtn('刷新地区', async () => {
            refreshRegionBtn.disabled = true;
            refreshRegionBtn.textContent = '检测中…';
            try {
                const res = await api().refreshRegion();
                if (res && res.country && res.country !== '未知') {
                    toast('当前出口地区：' + flag(res.countryCode) + ' ' + res.country, 'success', true);
                } else {
                    toast('地区探测失败（网络/代理暂不可达），请稍后重试', 'warning', true);
                }
                refresh(true);
            } catch (error) {
                toast(error.message || '地区检测失败', 'warning', true);
            } finally {
                refreshRegionBtn.disabled = false;
                refreshRegionBtn.textContent = '刷新地区';
            }
        });
        actionBar.append(exportBtn('json'), exportBtn('csv'),
            refreshRegionBtn,
            mkBtn('清理筛选结果', () => showConfirm('filtered'), 'awm-gs-danger'),
            mkBtn('清空全部', () => showConfirm('all'), 'awm-gs-danger'));

        const card = (label, value, sub) => {
            const c = el('div', 'awm-gs-card'); c.append(el('span', 'awm-gs-card-label', label), el('b', 'awm-gs-card-value', value));
            if (sub) c.append(el('small', 'awm-gs-card-sub', sub)); return c;
        };
        const renderStats = () => {
            const s = api().getSummary(activeFilters());
            statsBar.textContent = '';
            const known = (v, n) => !n ? '未知' : fmtInt(v);
            const tokenSub = (n, actual, est) => !n ? '' : '实际 ' + fmtInt(actual || 0) + ' · 估算 ' + fmtInt(est || 0);
            statsBar.append(
                card('生成次数', fmtInt(s.total || 0), '成功 ' + (s.succeeded || 0) + ' · 失败 ' + (s.failed || 0) + ' · 中断 ' + (s.aborted || 0)),
                card('输入 Token', known(s.inputTokensTotal, s.inputKnownCount), tokenSub(s.inputKnownCount, s.inputTokensActual, s.inputTokensEstimated)),
                card('已知输出 Token', known(s.outputTokensTotal, s.outputKnownCount), tokenSub(s.outputKnownCount, s.outputTokensActual, s.outputTokensEstimated)),
                card('重 R 次数', fmtInt(s.rerolls || 0)),
                card('成功率', Number.isFinite(s.successRate) ? Number(s.successRate).toFixed(1) + '%' : '未知'),
                card('平均成功耗时', Number.isFinite(s.avgSuccessDurationMs) && s.succeeded ? fmtSec(s.avgSuccessDurationMs) : '未知'));
        };
        const renderRegions = rows => {
            regionBox.textContent = '';
            const currentRegion = api().getRegion?.() || null;
            const counts = new Map();
            rows.forEach(r => { const k = r.region || '未知'; const o = counts.get(k) || { n: 0, code: r.regionCode }; o.n++; counts.set(k, o); });
            if (!counts.size && (!currentRegion || currentRegion.country === '未知')) { regionBox.hidden = true; return; }
            regionBox.hidden = false;
            if (currentRegion && currentRegion.country && currentRegion.country !== '未知') {
                const chip = el('span', 'awm-gs-chip awm-gs-chip-current', '当前：' + flag(currentRegion.countryCode) + ' ' + currentRegion.country);
                chip.title = '来源：' + (currentRegion.provider || '未知') + ' · 浏览器出口（不代表酒馆后端/反代节点）';
                regionBox.append(chip);
            }
            if (counts.size) {
                regionBox.append(el('span', 'awm-gs-regions-title', '地区分布'));
                [...counts.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8).forEach(([name, o]) => {
                    regionBox.append(el('span', 'awm-gs-chip', flag(o.code) + ' ' + name + ' · ' + o.n));
                });
            }
        };
        const renderList = rows => {
            list.textContent = '';
            if (!rows.length) { list.append(el('p', 'awm-gs-empty', '暂无符合条件的生成记录')); note.textContent = ''; return; }
            const sorted = rows.slice().sort((a, b) => b.startedAt - a.startedAt);
            const cleanModel = name => api().normalizeModelName?.(name) || name || '未知模型';
            sorted.slice(0, shown).forEach(r => {
                const item = el('article', 'awm-gs-item awm-gs-' + (r.status || 'unknown'));
                const head = el('div', 'awm-gs-item-head');
                head.append(el('b', 'awm-gs-model', cleanModel(r.model)), el('span', 'awm-gs-badge awm-gs-badge-' + (r.status || 'unknown'), STATUS[r.status] || r.status || '未知'));
                const meta = el('div', 'awm-gs-item-meta');
                meta.append(
                    el('span', '', fmtTime(r.startedAt)),
                    el('span', '', flag(r.regionCode) + ' ' + (r.region || '未知')),
                    el('span', 'awm-gs-channel', '渠道：' + (r.channel || '未知')),
                    el('span', '', TYPE[r.type] || r.type || '未知类型')
                );
                const grid = el('div', 'awm-gs-item-grid');
                [['预设', r.preset || '未知'], ['输入 Token', tokenText(r.inputTokens, r.inputSource)], ['输出 Token', tokenText(r.outputTokens, r.outputSource)], ['耗时', fmtSec(r.durationMs)]].forEach(([k, v]) => {
                    const cell = el('div', 'awm-gs-kv'); cell.append(el('small', '', k), el('span', '', v)); grid.append(cell);
                });
                item.append(head, meta, grid);
                if (r.status !== 'success' && (r.localizedError || r.error || r.errorCode)) {
                    const message = r.localizedError || '生成未完成';
                    item.append(el('p', 'awm-gs-error-message', message + (r.errorCode ? '（错误码：' + r.errorCode + '）' : '')));
                    if (r.error) {
                        const d = el('details', 'awm-gs-error');
                        d.append(el('summary', '', '查看原始错误'), el('pre', '', r.error)); item.append(d);
                    }
                }
                if (r.status !== 'success' && r.partialText) {
                    const d = el('details', 'awm-gs-partial');
                    d.append(el('summary', '', '查看已生成半成品（' + [...r.partialText].length + ' 字）'), el('pre', '', r.partialText),
                        mkBtn('复制半成品', () => copyPartial(r.partialText)));
                    item.append(d);
                }
                const actions = el('div', 'awm-gs-recipe-actions');
                const saveRecipe = mkAsyncBtn('收藏配方', () => recipes().save({ recipeSnapshot: r.recipeSnapshot }), 'save');
                const useRecipe = mkAsyncBtn('快速调用', () => binding().applyRecipe(r.recipeSnapshot), 'apply');
                saveRecipe.disabled = useRecipe.disabled = !r.recipeSnapshot;
                actions.append(saveRecipe, useRecipe, mkBtn('保存套餐', () => openApiPreset(r.recipeSnapshot?.preset || r.preset)));
                item.append(actions);
                list.append(item);
            });
            if (sorted.length > shown) {
                list.append(mkBtn('显示更多（还有 ' + (sorted.length - shown) + ' 条）', () => { shown += 60; refresh(false); }, 'awm-gs-more'));
            }
            note.textContent = '共 ' + sorted.length + ' 条本次打开记录（刷新或关闭酒馆后自动清空）；Token 标注“估算”为酒馆接口估算值，“未知”表示无法获取。';
        };
        let seq = 0;
        const refresh = async rebuildOptions => {
            const mine = ++seq;
            try { await api().ensureLoaded(); } catch (error) { note.textContent = error.message || '生成记录读取失败'; }
            if (mine !== seq || !wrap.isConnected) return;
            if (rebuildOptions !== false) syncOptions();
            const rows = api().list(activeFilters());
            renderStats(); renderRegions(rows); renderList(rows);
        };
        let updateTimer = 0;
        const onUpdate = () => {
            if (!wrap.isConnected) { hostWindow.removeEventListener('awm-generation-stats-updated', onUpdate); return; }
            clearTimeout(updateTimer); updateTimer = setTimeout(() => refresh(true), 200);
        };
        hostWindow.addEventListener('awm-generation-stats-updated', onUpdate);
        const onRecipesChanged = () => {
            if (!wrap.isConnected) { hostWindow.removeEventListener('awm-recipe-favorites-changed', onRecipesChanged); return; }
            void renderRecipes();
        };
        hostWindow.addEventListener('awm-recipe-favorites-changed', onRecipesChanged);
        // Dispose both listeners when navigation replaces this page.
        const dispose = new hostWindow.MutationObserver(() => {
            if (!wrap.isConnected) cleanupStats();
        });
        function cleanupStats() {
            if (disposeGenStats !== cleanupStats) return;
            disposeGenStats = null;
            clearTimeout(updateTimer); ++seq; ++recipeSeq;
            hostWindow.removeEventListener('awm-generation-stats-updated', onUpdate);
            hostWindow.removeEventListener('awm-recipe-favorites-changed', onRecipesChanged);
            dispose.disconnect();
        }
        disposeGenStats = cleanupStats;
        dispose.observe(main, {childList:true});
        void renderRecipes();
        refresh(true);
    }

    function renderPanelSettings(main) {
        main.innerHTML = `<section class="awm-card" aria-labelledby="awmLayoutTitle">
            <h3 id="awmLayoutTitle">面板位置与大小</h3>
            <div class="awm-layout-controls">
                <button class="awm-btn" id="awmLayoutLock" type="button"></button>
                <select class="awm-select" id="awmLayoutSlot" aria-label="面板位置槽"><option value="1">位置 1</option><option value="2">位置 2</option><option value="3">位置 3</option></select>
                </div><div class="awm-layout-actions"><button class="awm-btn" id="awmLayoutSave" type="button">保存到此槽</button>
                <button class="awm-btn" id="awmLayoutReset" type="button">恢复默认位置</button>
            </div>
        </section>`;
        main.insertAdjacentHTML('beforeend', `<section class="awm-extension-card" aria-labelledby="awmStorageTitle">
          <h3 id="awmStorageTitle">数据存储</h3>
          <label class="awm-extension-line awm-storage-line"><span>存储位置</span><select id="awmStorageMode"><option value="tavern">酒馆（默认）</option><option value="browser">浏览器</option></select></label>
          <div class="awm-extension-actions"><button class="menu_button" id="awmImportData" type="button">导入数据</button><button class="menu_button" id="awmExportData" type="button">导出数据</button><button class="menu_button" id="awmClearTavernData" type="button">清除鱼板面数据</button></div>
        </section><section class="awm-extension-card" id="awmBackupSection" aria-labelledby="awmBackupTitle">
          <div class="awm-backup-heading"><h3 id="awmBackupTitle">备份管理</h3><span id="awmBackupSaveStatus" role="status" aria-live="polite"></span></div>
          <div class="awm-backup-fields">
            <label class="awm-backup-field"><span>保留时间</span><select id="awmBackupRetention"><option value="off">不开启</option><option value="1d">1天</option><option value="7d">7天</option><option value="30d">30天</option><option value="3m">3个月</option><option value="6m">6个月</option><option value="1y">1年</option></select></label>
            <div><label class="awm-backup-field"><span>清理时间</span><select id="awmBackupSchedule"><option value="startup">酒馆加载完成 5 分钟后</option><option value="daily">每天</option><option value="weekly">每周</option></select></label>
              <div class="awm-backup-extra" id="awmBackupDaily" hidden><input id="awmBackupDailyTime" type="time" aria-label="每日清理时刻" value="04:00"></div>
              <div class="awm-backup-extra" id="awmBackupWeekly" hidden><select id="awmBackupWeeklyDay" aria-label="每周清理日期"><option value="0">周日</option><option value="1">周一</option><option value="2">周二</option><option value="3">周三</option><option value="4">周四</option><option value="5">周五</option><option value="6">周六</option></select><input id="awmBackupWeeklyTime" type="time" aria-label="每周清理时刻" value="04:00"></div>
            </div>
          </div>
          
          <div class="awm-extension-actions awm-backup-actions"><button class="menu_button" id="awmBackupManual" type="button">查看备份</button><button class="menu_button" id="awmBackupEmpty" type="button">扫描空备份</button><button class="menu_button" id="awmBackupScan" type="button">检查备份</button><button class="menu_button" id="awmBackupClean" type="button">立即清理</button></div>
          <p id="awmBackupPanelStatus" class="awm-backup-status" role="status"></p><div id="awmBackupConfirm" class="awm-backup-confirm" hidden>
            <p id="awmBackupConfirmMessage"></p>
            <div class="awm-extension-actions"><button class="menu_button" id="awmBackupConfirmCancel" data-backup-confirm type="button">取消</button><button class="menu_button" id="awmBackupConfirmAccept" data-backup-confirm type="button">确认清理</button></div>
          </div>
          
        </section><section class="awm-extension-card" aria-labelledby="awmLogTitle">
          <h3 id="awmLogTitle">诊断日志</h3>
          <div class="awm-extension-actions"><button class="menu_button" id="awmExportMmLog" type="button">导出日志</button><button class="menu_button" id="awmClearMmLog" type="button">清空日志</button></div>
        </section>`);
        const primary=root.createElement('div');primary.className='awm-settings-primary';
        while(main.firstChild)primary.append(main.firstChild);
        main.append(primary);
        main.insertAdjacentHTML('beforeend', `<div class="awm-settings-secondary">
          <section class="awm-extension-card awm-feature-switches"><div class="awm-feature-position-row awm-inline-mode-row"><label class="awm-extension-toggle checkbox_label"><input id="awmPanelInlineEditEnabled" data-awm-inline-edit type="checkbox" checked><span>正文编辑</span></label><select id="awmPanelInlineSaveMode" data-awm-inline-mode aria-label="正文保存模式"><option value="each">逐段保存</option><option value="batch">集中保存</option></select></div></section>
          <div class="awm-extra-tools-settings" data-awm-extra-tools-slot></div>
        </div>`);
        main.classList.add('awm-panel-settings');
        bindInlineSettings(main);
        hostWindow.__awmBindExtraToolsSettings?.();
        mmOrbControls();
        awmLayoutBindSettings(main);
        bindDataSettings(main);
        mmBackupBind(main);
    }
    // BEGIN V9.7 isolated backup cleaner (V12.5 non-blocking state machine).
    const MM_BACKUP_DEFAULT = { enabled: true, retention: 'off', schedule: 'startup', dailyTime: '04:00', weeklyDay: '0', weeklyTime: '04:00', lastRun: 0, lastAutomaticRun: 0 };
    let mmBackupTimer = 0, mmBackupStopped = false;
    let mmBackupDeleteBusy = false, mmBackupAutoActive = false, mmBackupAutoPhase = 'idle';
    let mmBackupScanInflight = null, mmBackupScanRetention = '', mmBackupScanProgress = '';
    let mmBackupLastScan = null, mmBackupConfirmResolve = null;
    const mmBackupBusyState = () => mmBackupDeleteBusy;

    // This dedicated key never contains styles, C/U drafts or layout data.
    const MM_BACKUP_PREF_KEY='鲜虾鱼板面.backupCleaner.v1';
    let mmBackupReadError=null;
    let mmBackupPrefs=null,mmBackupPrefsReading=null,mmBackupPrefsQueue=Promise.resolve(),mmBackupPrefsSequence=0;
    async function mmBackupServerSettings(){
        let timer;
        const body=await Promise.race([
            (async()=>{const response=await mmSettingsFetch('/api/settings/get',{});return response.json();})(),
            new Promise((_,reject)=>{timer=hostWindow.setTimeout(()=>reject(Error('酒馆设置读取超时')),20000);})
        ]).finally(()=>hostWindow.clearTimeout(timer));
        const settings=typeof body.settings==='string'?JSON.parse(body.settings):body.settings;
        if(!settings||typeof settings!=='object'||Array.isArray(settings))throw Error('无法读取酒馆设置');
        return settings;
    }
    function mmBackupDecodePrefs(settings){
        const global=settings.extension_settings?.variables?.global;
        if(global?.[MM_BACKUP_PREF_KEY])return global[MM_BACKUP_PREF_KEY];
        const raw=settings.accountStorage?.[MM_BACKUP_PREF_KEY];
        if(raw)return typeof raw==='string'?JSON.parse(raw):raw;
        return null;
    }
    function mmBackupCheckPrefs(value){
        if(!value||typeof value!=='object'||Array.isArray(value))throw Error('清理设置格式异常');
        if(!['off','1d','7d','30d','3m','6m','1y'].includes(value.retention))throw Error('清理保留期限无效');
        return {...MM_BACKUP_DEFAULT,...value};
    }
    async function mmBackupReadPreferences(){
        if(mmBackupPrefs){mmBackupReadError=null;return mmBackupPrefs;}
        if(mmBackupPrefsReading)return mmBackupPrefsReading;
        const sequence=mmBackupPrefsSequence;
        mmBackupReadError=null;
        mmBackupPrefsReading=(async()=>{
            // A slow helper must not prevent reading the server copy.
            const localRead=()=>{
                const ctx=hostWindow.SillyTavern?.getContext?.();let local=null;
                try{local=mmHelperFn('getVariables')?.({type:'global'})?.[MM_BACKUP_PREF_KEY];}catch(_){}
                if(!local)try{local=mmBackupDecodePrefs({extension_settings:ctx?.extensionSettings,accountStorage:{[MM_BACKUP_PREF_KEY]:ctx?.accountStorage?.getItem?.(MM_BACKUP_PREF_KEY)}});}catch(_){}
                if(local)try{return mmBackupCheckPrefs(local);}catch(_){}
                return null;
            };
            let settings,local;
            for(let attempt=0;attempt<2;attempt++){
                if(sequence!==mmBackupPrefsSequence&&mmBackupPrefs)return mmBackupPrefs;
                local=localRead();if(local){mmBackupPrefs=local;return local;}
                try{settings=await mmBackupServerSettings();break;}
                catch(error){
                    if(sequence!==mmBackupPrefsSequence&&mmBackupPrefs)return mmBackupPrefs;
                    local=localRead();if(local){mmBackupPrefs=local;return local;}
                    if(attempt===1)throw error;
                    await new Promise(resolve=>hostWindow.setTimeout(resolve,1500));
                }
            }
            if(sequence!==mmBackupPrefsSequence)return mmBackupPrefs;
            let value=mmBackupDecodePrefs(settings);
            if(!value){const raw=settings.accountStorage?.['鲜虾鱼板面.v2.preferences'];if(raw)value=JSON.parse(raw).value;}
            if(!value){const raw=settings.accountStorage?.['ame-style-management-v05_backup_preferences_v1'];if(raw)value=JSON.parse(raw);}
            if(!value){try{value=JSON.parse(hostWindow.localStorage.getItem(AWM_LAYOUT_KEY)||'{}').backupCleaner;}catch{}}
            mmBackupPrefs=value?mmBackupCheckPrefs(value):{...MM_BACKUP_DEFAULT};return mmBackupPrefs;
        })().then(value=>{mmBackupReadError=null;return value;}).catch(error=>{
            if(sequence!==mmBackupPrefsSequence&&mmBackupPrefs){mmBackupReadError=null;return mmBackupPrefs;}
            mmBackupReadError=error;throw error;
        }).finally(()=>{mmBackupPrefsReading=null;});
        return mmBackupPrefsReading;
    }
    function mmBackupSettings(){return {...MM_BACKUP_DEFAULT,...(mmBackupPrefs||{})};}
    async function mmBackupPersist(changes){
        const next=mmBackupCheckPrefs({...MM_BACKUP_DEFAULT,...mmBackupPrefs,...changes});
        // Keep lastRun and retention only; discard unrelated V8.4 preferences during migration.
        const value=Object.fromEntries(Object.keys(MM_BACKUP_DEFAULT).map(key=>[key,next[key]]));
        mmBackupReadError=null;mmBackupPrefs=value;const sequence=++mmBackupPrefsSequence;
        const task=mmBackupPrefsQueue.catch(()=>{}).then(async()=>{
            if(sequence!==mmBackupPrefsSequence)return;
            const ctx=hostWindow.SillyTavern?.getContext?.(),insert=mmHelperFn('insertOrAssignVariables');
            if(insert){await insert({[MM_BACKUP_PREF_KEY]:clone(value)},{type:'global'});mmLog('settingsWrite','settings','field-updated','',undefined,{fields:['extension_settings.variables.global.'+MM_BACKUP_PREF_KEY],serverConfirmed:false});}
            else if(ctx?.accountStorage?.setItem)mmOwnedStorage(ctx.accountStorage,MM_BACKUP_PREF_KEY,JSON.stringify(value));
            else throw Error('酒馆设置保存接口尚未就绪，未保存');
            if(!insert)ctx?.saveSettingsDebounced?.();
            if(typeof ctx?.saveSettingsDebounced?.flush==='function')await ctx.saveSettingsDebounced.flush();
            // Native saving may be debounced. Confirm the server copy, not the in-memory value.
            const end=Date.now()+15000;let pause=500;
            while(true){
                if(sequence!==mmBackupPrefsSequence)return;
                const actual=mmBackupDecodePrefs(await mmBackupServerSettings());
                if(actual&&Object.keys(MM_BACKUP_DEFAULT).every(key=>({...MM_BACKUP_DEFAULT,...actual})[key]===value[key]))break;
                if(Date.now()>=end)throw Error('酒馆尚未确认保存，请重试');
                await new Promise(resolve=>hostWindow.setTimeout(resolve,pause));
                pause=Math.min(4000,pause*2);
            }
            mmLog('backupPreferences','settings','committed','',undefined,{retention:value.retention});
        });
        mmBackupPrefsQueue=task;await task;
        if(sequence!==mmBackupPrefsSequence)await mmBackupPrefsQueue;
    }

    // V9.7: retired copies stay in place until the shared retention expires.
    const MM_RETIRED_KEY = '鲜虾鱼板面.retiredCopies.v1';
    function mmRetiredLocal(key) {
        try { return !!JSON.parse(hostWindow.localStorage.getItem(MM_RETIRED_KEY)||'{}')[key]; }
        catch (_) { return false; }
    }
    async function mmContentDigest(raw){
        const bytes=new TextEncoder().encode(raw);
        if(hostWindow.crypto?.subtle?.digest){
            try{return Array.from(new Uint8Array(await hostWindow.crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');}catch{}
        }
        const k=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
        const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
        const data=new Uint8Array(Math.ceil((bytes.length+9)/64)*64);data.set(bytes);data[bytes.length]=128;
        const view=new DataView(data.buffer),bits=bytes.length*8;
        view.setUint32(data.length-8,Math.floor(bits/4294967296));view.setUint32(data.length-4,bits>>>0);
        const w=new Uint32Array(64),r=(x,n)=>(x>>>n)|(x<<(32-n));
        for(let offset=0;offset<data.length;offset+=64){
            for(let i=0;i<16;i++)w[i]=view.getUint32(offset+i*4);
            for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=(r(a,7)^r(a,18)^(a>>>3))+w[i-16]+(r(b,17)^r(b,19)^(b>>>10))+w[i-7];}
            let [a,b,c,d,e,f,g,j]=h;
            for(let i=0;i<64;i++){const t1=(j+(r(e,6)^r(e,11)^r(e,25))+((e&f)^(~e&g))+k[i]+w[i])>>>0,t2=((r(a,2)^r(a,13)^r(a,22))+((a&b)^(a&c)^(b&c)))>>>0;j=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
            [a,b,c,d,e,f,g,j].forEach((v,i)=>h[i]=(h[i]+v)>>>0);
        }
        return h.map(x=>x.toString(16).padStart(8,'0')).join('');
    }
    async function mmRetiredCleanup(retention, automatic = false) {
        if(automatic)await mmBackupWaitIdle();
        const cutoff=mmBackupCutoff(retention);
        if(cutoff===null || mmStorageMode()!=='tavern')return;
        const ctx=hostWindow.SillyTavern?.getContext?.(), account=ctx?.accountStorage;
        if(!account?.removeItem || !account?.setItem)throw Error('旧副本清理：账户存储尚未就绪');
        const server=await mmBackupServerSettings();
        const stored=mmHelperFn('getVariables')&&mmHelperFn('insertOrAssignVariables')
            ? server.extension_settings?.variables?.global?.[TAVERN_DATA_KEY]
            : JSON.parse(server.accountStorage?.[TAVERN_DATA_KEY]||'null');
        // Never hydrate, migrate, or write current editor data from this task.
        const currentMatches=()=>{const current=runtimeData||readTavernData();return current && JSON.stringify(mmNormalize(stored))===JSON.stringify(mmNormalize(current));};
        if(!stored || !Array.isArray(stored.styles) || !stored.mianmian || !currentMatches())
            throw Error('旧副本清理：当前数据尚未通过服务器核验，下次重试');
        const domains=['styles','char','user','preferences','extras','personaTags','notes'];
        const local=hostWindow.localStorage;
        const plans=[
            {store:local, keys:[ID,'ame-style-management-v03',MM_LOCAL_KEY,...domains.map(x=>'鲜虾鱼板面.v2.'+x),...domains.map(x=>'鲜虾鱼板面.unsaved.v84.'+x)]},
            {store:account, keys:domains.map(x=>'鲜虾鱼板面.v2.'+x).concat('ame-style-management-v05_backup_preferences_v1')}
        ];
        const digest=mmContentDigest;
        let removed=0;
        for(const plan of plans){
            const rawLedger=plan.store===account?server.accountStorage?.[MM_RETIRED_KEY]:local.getItem(MM_RETIRED_KEY);
            const ledger=JSON.parse(rawLedger||'{}');
            if(!ledger || typeof ledger!=='object' || Array.isArray(ledger))throw Error('旧副本清理记录损坏，未删除');
            let changed=false;
            for(const key of plan.keys){
                if(automatic)await mmBackupWaitIdle();
                const raw=plan.store===account?server.accountStorage?.[key]:local.getItem(key);
                if(raw==null){if(ledger[key]){delete ledger[key];changed=true;}continue;}
                if(typeof raw!=='string')throw Error('旧副本格式异常，未删除：'+key);
                // Malformed records are reported, not silently discarded.
                const value=JSON.parse(raw);if(!value || typeof value!=='object')throw Error('旧副本内容异常：'+key);
                const hash=await digest(raw),previous=ledger[key];
                const originalTime=key.startsWith('鲜虾鱼板面.v2.')?value.updated:
                    key.startsWith('鲜虾鱼板面.unsaved.v84.')?value.time:null;
                const dated=typeof originalTime==='number'&&Number.isFinite(originalTime)&&originalTime>0&&originalTime<=Date.now();
                const same=previous?.hash===hash;
                const fallback=same&&Number.isFinite(previous.retiredAt)&&previous.retiredAt>0&&previous.retiredAt<=Date.now()?previous.retiredAt:Date.now();
                const retiredAt=dated?originalTime:fallback;
                if(!same||previous.retiredAt!==retiredAt){ledger[key]={hash,retiredAt};changed=true;}
                if(retiredAt>=cutoff)continue;
                // Recheck after asynchronous work; a concurrent edit cancels deletion.
                if(mmStorageMode()!=='tavern' || !currentMatches())throw Error('当前数据发生变化，旧副本清理已暂停');
                if(plan.store.getItem(key)!==raw)continue;
                if(plan.store===account){const latest=await mmBackupServerSettings();if(latest.accountStorage?.[key]!==raw)continue;}
                if(plan.store.getItem(key)!==raw)continue;
                mmOwnedStorage(plan.store,key,undefined,true);delete ledger[key];changed=true;removed++;
            }
            if(changed){
                const encoded=JSON.stringify(ledger);mmOwnedStorage(plan.store,MM_RETIRED_KEY,encoded);
                if(plan.store===account){
                    ctx.saveSettingsDebounced?.();
                    if(typeof ctx.saveSettingsDebounced?.flush==='function')await ctx.saveSettingsDebounced.flush();
                    const check=await mmBackupServerSettings();
                    if(check.accountStorage?.[MM_RETIRED_KEY]!==encoded)throw Error('旧副本清理记录等待酒馆保存，下次重试');
                }
            }
        }
        mmLog('retiredCopies','clean','completed','',undefined,{removed});
    }

    function mmBackupCutoff(retention, now = Date.now()) {
        if (retention === 'off') return null;
        const days = { '1d': 1, '7d': 7, '30d': 30 };
        if (days[retention]) return now - days[retention] * 86400000;
        const date = new Date(now);
        if (retention === '1y') date.setFullYear(date.getFullYear() - 1);
        else if (retention === '3m' || retention === '6m') date.setMonth(date.getMonth() - Number(retention[0]));
        else return null;
        return date.getTime();
    }
    function mmBackupTime(item) {
        const match = String(item.file_name || '').match(/_(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:\D|$)/);
        if (match) {
            const date = new Date(+match[1], +match[2] - 1, +match[3], +match[4], +match[5], +match[6]);
            if (date.getFullYear() === +match[1] && date.getMonth() === +match[2] - 1 && date.getDate() === +match[3] && date.getHours() === +match[4] && date.getMinutes() === +match[5] && date.getSeconds() === +match[6]) return date.getTime();
        }
        for (const key of ['date', 'time', 'timestamp', 'created_at', 'mtime', 'modified_at']) {
            if (!item[key]) continue;
            const time = new Date(item[key]).getTime();
            if (Number.isFinite(time)) return time;
        }
        return 0;
    }
    function mmBackupSize(item) {
        const value = item.file_size;
        if (value == null || value === '') return 0;
        if (Number.isFinite(+value) && +value >= 0) return +value;
        const match = String(value).match(/^\s*([\d.]+)\s*(B|KB|MB|GB|TB)?\s*$/i);
        return match ? (+match[1] || 0) * ({ B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 }[(match[2] || 'B').toUpperCase()]) : 0;
    }
    function mmBackupFormat(bytes) {
        let i = 0; const units = ['B', 'KB', 'MB', 'GB'];
        while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }
        return (i ? bytes.toFixed(1) : Math.round(bytes)) + ' ' + units[i];
    }
    function mmSettingsFetchTimeout(path) {
        if (path === '/api/backups/chat/get') return 90000;
        if (path === '/api/data-maid/report') return 45000;
        if (path === '/api/backups/chat/download') return 45000;
        return 30000;
    }
    async function mmSettingsFetch(path, body, options = {}) {
        if(path==='/api/settings/save')throw Error('鱼板面禁止整体写入酒馆设置');
        const st = hostWindow.SillyTavern, context = st?.getContext?.();
        const provider = st?.getRequestHeaders || context?.getRequestHeaders || hostWindow.getRequestHeaders;
        if (typeof provider !== 'function') throw new Error('酒馆请求接口不可用');
        const headers = provider.call(st);
        const timeoutMs = Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
            ? Number(options.timeoutMs)
            : mmSettingsFetchTimeout(path);
        const externalSignal = options.signal || null;
        const controller = new AbortController();
        let timedOut = false;
        const onExternalAbort = () => controller.abort();
        if (externalSignal) {
            if (externalSignal.aborted) {
                const canceled = new Error('请求已取消');
                canceled.mmCanceled = true;
                throw canceled;
            }
            externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        }
        const timer = hostWindow.setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
        try {
            const candidates = [hostWindow.fetch, globalThis.fetch];
            const original = candidates.find(fn => typeof fn?.__baiBaiToolkitOriginalFetch === 'function');
            const request = original?.__baiBaiToolkitOriginalFetch || hostWindow.fetch;
            const response = await request.call(hostWindow, path, { method: 'POST', credentials: 'same-origin', headers, cache: path==='/api/backups/chat/download'?'no-store':'no-cache', signal: controller.signal, ...(body ? { body: JSON.stringify(body) } : {}) });
            if (!response.ok) {
                const isGatewayTimeout = response.status === 502 || response.status === 504 || response.status === 524;
                const err = new Error(isGatewayTimeout
                    ? ('酒馆/反代响应超时（HTTP '+response.status+'）：'+path)
                    : ('酒馆接口 HTTP '+response.status));
                err.status = response.status;
                if (isGatewayTimeout) err.mmTimeout = true;
                throw err;
            }
            return response;
        } catch (error) {
            if (controller.signal.aborted) {
                if (!timedOut && externalSignal?.aborted) {
                    const canceled = new Error('请求已取消');
                    canceled.mmCanceled = true;
                    throw canceled;
                }
                const timeoutErr = new Error('酒馆请求超时（已等待 '+Math.round(timeoutMs / 1000)+' 秒）：'+path);
                timeoutErr.mmTimeout = true;
                timeoutErr.timeoutMs = timeoutMs;
                throw timeoutErr;
            }
            throw error;
        } finally {
            hostWindow.clearTimeout(timer);
            externalSignal?.removeEventListener?.('abort', onExternalAbort);
        }
    }
    let mmBackupReport=null, mmBackupNativeLimit=false, mmDataMaidUnsupported=false;
    async function mmBackupFetch(path, body, options = {}) {
        if(path==='/api/backups/chat/get'){
            if(mmBackupReport?.token)await mmSettingsFetch('/api/data-maid/finalize',{token:mmBackupReport.token}).catch(()=>{});
            if(!mmDataMaidUnsupported){
                try{
                    const response=await mmSettingsFetch('/api/data-maid/report',{},options),report=await response.json();
                    if(!report.token||!report.report)throw new Error('数据清理接口返回无效列表');
                    mmBackupReport={token:report.token,items:[...(report.report.chatBackups||[]).map(x=>({...x,kind:'chat'})),...(report.report.settingsBackups||[]).map(x=>({...x,kind:'settings'}))]};
                    mmBackupNativeLimit=false;
                    return new Response(JSON.stringify(mmBackupReport.items.map(x=>({file_name:x.name,file_size:x.size,mtime:x.mtime,time:x.mtime,kind:x.kind}))),{status:200,headers:{'Content-Type':'application/json'}});
                }catch(error){
                    if(error?.mmCanceled)throw error;
                    if(error?.status===404||error?.status===405||error?.status===501)mmDataMaidUnsupported=true;
                    mmBackupReport=null;mmBackupNativeLimit=true;mmLog('backupCleaner','settings','settings-delete-unavailable',error);
                    return mmSettingsFetch(path,body,options); // Older ST still supports chat backups; don't claim settings were removed.
                }
            }
            mmBackupReport=null;mmBackupNativeLimit=true;
            return mmSettingsFetch(path,body,options);
        }
        if(path==='/api/backups/chat/delete'&&mmBackupReport){
            const item=mmBackupReport.items.find(x=>x.name===body.name);
            if(!item?.hash)throw new Error('该文件不在酒馆返回的备份清单中');
            return mmSettingsFetch('/api/data-maid/delete',{token:mmBackupReport.token,hashes:[item.hash]},options);
        }
        return mmSettingsFetch(path,body,options);
    }
    let mmBackupLastActivity=Date.now();
    function mmBackupActivity(){mmBackupLastActivity=Date.now();}
    function mmBackupIdleInit(){
        for(const type of ['pointerdown','keydown','input','wheel','touchmove','scroll'])root.addEventListener(type,mmBackupActivity,{capture:true,passive:true});
        root.addEventListener('visibilitychange',mmBackupActivity,{passive:true});
    }
    function mmBackupCanWork(){
        const ctx=hostWindow.SillyTavern?.getContext?.()||{};
        const generating=typeof ctx.isGenerating==='function'?ctx.isGenerating():ctx.isGenerating;
        const stop=root.getElementById('mes_stop');
        return !generating&&!ctx.is_send_press&&!(stop&&hostWindow.getComputedStyle(stop).display!=='none'&&hostWindow.getComputedStyle(stop).visibility!=='hidden')
            &&Date.now()>=mmBackupReadyAt+300000&&Date.now()-mmBackupLastActivity>=60000;
    }
    async function mmBackupWaitIdle(){
        while(true){
            if(mmBackupStopped||!mmBackupAutoEnabled()||root.getElementById('awmChatBackupDialog')?.open){const e=Error('自动任务已让出');e.mmYield=true;throw e;}
            if(mmBackupCanWork())return;
            await new Promise(resolve=>hostWindow.setTimeout(resolve,2000));
        }
    }
    async function mmBackupScan(retention, automatic = false) {
        const cutoff = mmBackupCutoff(retention);
        if (cutoff === null) return { files: [], bytes: 0, total: 0, skipped: 0, empty: 0 };
        // Reuse an in-flight scan for the same retention instead of blocking or double-scanning.
        if (mmBackupScanInflight && mmBackupScanRetention === retention) {
            mmLog('backupManualScan', 'reuse-inflight', 'ok', '', undefined, { automatic, retention });
            return mmBackupScanInflight;
        }
        const began = Date.now();
        const task = (async () => {
            if (automatic) await mmBackupWaitIdle();
            const list = await (await mmBackupFetch('/api/backups/chat/get')).json();
            if (!Array.isArray(list)) throw new Error('备份列表格式异常');
            const result = { files: [], bytes: 0, total: 0, skipped: 0, empty: 0, scannedAt: Date.now(), retention };
            let scanIndex = 0, checked = 0;
            mmLog('backupCleaner', 'scan', 'listed', '', undefined, { count: list.length, automatic });
            const worker = async () => {
                while (scanIndex < list.length && !mmBackupStopped && (!automatic || mmBackupAutoEnabled())) {
                    if (automatic) await mmBackupWaitIdle();
                    const item = list[scanIndex++];
                    // Never pass settings backups, paths or arbitrary file names to deletion.
                    const name = String(item?.file_name || '');
                    if (!name || /[/\\]/.test(name) || name.includes('..')) continue;
                    result.total++;
                    const time = mmBackupTime(item);
                    let reason = time && time < cutoff ? 'expired' : '';
                    if (!reason && mmBackupValidName(name)) {
                        try {
                            const response = await mmSettingsFetch('/api/backups/chat/download', { name });
                            if (mmBackupLastMessage(await response.text()).emptyConfirmed) { reason = 'empty'; result.empty++; }
                        } catch (error) {
                            result.skipped++;
                            mmLog('backupCleaner', 'empty-check', 'failed', error.message);
                        }
                        if (mmBackupStopped) break;
                    }
                    if (reason) { const size = mmBackupSize(item); result.files.push({ name, size, reason }); result.bytes += size; }
                    else if (!time) result.skipped++;
                    checked++;
                    mmBackupScanProgress = '检查备份：' + checked + ' / ' + list.length;
                    if (!automatic || checked % 20 === 0 || checked === list.length) {
                        const prev = mmBackupLastScan ? '（上次：待清理 ' + mmBackupLastScan.files.length + ' 个）' : '';
                        mmBackupStatus(mmBackupScanProgress + prev);
                    }
                    if (automatic) await new Promise(resolve => hostWindow.setTimeout(resolve, 250));
                }
            };
            await Promise.all(Array.from({ length: Math.min(automatic ? 1 : 4, Math.max(1, list.length)) }, worker));
            mmBackupLastScan = result;
            mmBackupPending = { retention, count: result.files.length, bytes: result.bytes };
            mmLog('backupCleaner', 'scan', 'completed', '', began, { automatic, total: result.total, eligible: result.files.length, bytes: result.bytes, skipped: result.skipped });
            return result;
        })();
        mmBackupScanInflight = task;
        mmBackupScanRetention = retention;
        try {
            return await task;
        } finally {
            if (mmBackupScanInflight === task) {
                mmBackupScanInflight = null;
                mmBackupScanRetention = '';
                mmBackupScanProgress = '';
            }
        }
    }
    let mmBackupPending=null;
    function mmBackupIdleStatus(){
        const prefs=mmBackupSettings();
        const parts=[];
        if(mmBackupPending&&mmBackupPending.retention===prefs.retention){
            parts.push('待清理备份：'+mmBackupPending.count+' 个 · '+mmBackupFormat(mmBackupPending.bytes));
        }
        if(mmBackupAutoEnabled()){
            parts.push(prefs.lastAutomaticRun?'上次自动清理：'+new Date(prefs.lastAutomaticRun).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'尚未自动清理');
        }
        return parts.length?parts.join(' · '):'尚未检查';
    }
    function mmBackupStatus(message) {
        root.querySelectorAll('#awmBackupStatus,#awmBackupPanelStatus').forEach(node=>node.textContent=message);
    }
    // Non-blocking UI lock: NEVER disable manual browse/search/empty-scan/check or dim the entire card.
    // Only restrict conflicting delete actions while an actual deletion is executing.
    function mmBackupSetBusy(deleteRunning = mmBackupDeleteBusy, action = '') {
        const area = root.getElementById('awmBackupSection');
        if (!area) return;
        area.setAttribute('aria-busy', String(Boolean(deleteRunning)));
        area.querySelectorAll('button,input,select').forEach(node => { node.disabled = false; });
        const clean = area.querySelector('#awmBackupClean');
        if (clean) {
            clean.disabled = Boolean(deleteRunning);
            clean.textContent = deleteRunning && action === 'clean' ? '清理中…' : '立即清理';
        }
    }
    function mmBackupConfirm(scan) {
        const box = root.getElementById('awmBackupConfirm');
        const message = root.getElementById('awmBackupConfirmMessage');
        const accept = root.getElementById('awmBackupConfirmAccept');
        const cancel = root.getElementById('awmBackupConfirmCancel');
        if (!box || !message || !accept || !cancel) throw new Error('清理确认区域未加载');
        message.textContent = '将删除 ' + scan.files.length + ' 个过期或空白备份，释放约 ' + mmBackupFormat(scan.bytes) + '。原始聊天记录不会删除。';
        box.hidden = false;
        mmBackupStatus('请确认是否清理');
        return new Promise(resolve => {
            const finish = approved => {
                if (box.isConnected) box.hidden = true;
                accept.onclick = cancel.onclick = null;
                mmBackupConfirmResolve = null;
                resolve(approved);
            };
            mmBackupConfirmResolve = finish;
            accept.onclick = () => finish(true);
            cancel.onclick = () => finish(false);
        });
    }
    async function mmBackupRun(action = 'clean', automatic = false) {
        if (mmBackupStopped || (automatic && !mmBackupAutoEnabled())) return;
        if (automatic && mmBackupAutoActive) return;
        if (action === 'clean' && !automatic && mmBackupDeleteBusy) {
            mmBackupStatus('当前已有清理任务正在删除备份，请稍候；查看与检索不受影响');
            return;
        }
        const settings = mmBackupSettings();
        if (mmBackupCutoff(settings.retention) === null) {
            if (!automatic) mmBackupStatus('请先选择保留时间，当前未开启清理');
            return;
        }
        const began = Date.now();
        if (automatic) { mmBackupAutoActive = true; mmBackupAutoPhase = 'waiting-idle'; }
        mmLog('backupCleaner', action, automatic ? 'automatic-start' : 'manual-start', '', undefined, { retention: settings.retention });
        try {
            if (automatic) {
                // Waiting for idle NEVER locks UI controls or alters the visible status to a frozen progress state.
                await mmBackupWaitIdle();
                mmBackupAutoPhase = 'scanning';
            } else {
                const prev = mmBackupLastScan ? '（上次结果：待清理 ' + mmBackupLastScan.files.length + ' 个 · ' + mmBackupFormat(mmBackupLastScan.bytes) + '）' : '';
                mmBackupStatus((action === 'scan' ? '正在检查备份…' : '正在准备清理扫描…') + prev);
            }
            if (action === 'clean') {
                try { await mmRetiredCleanup(settings.retention, automatic); }
                catch (error) { if (error.mmYield) throw error; mmLog('retiredCopies', 'clean', 'failed', error.message); }
            }
            const scan = await mmBackupScan(settings.retention, automatic);
            if (mmBackupStopped || (automatic && !mmBackupAutoEnabled())) return;
            if (action === 'scan') {
                mmBackupStatus('待清理备份：' + scan.files.length + ' 个 · ' + mmBackupFormat(scan.bytes) + (scan.skipped ? '（跳过 ' + scan.skipped + ' 个）' : ''));
                return;
            }
            if (!scan.files.length) {
                if (automatic) { try { await mmBackupPersist({ lastAutomaticRun: Date.now() }); } catch (error) { mmLog('backupPreferences', 'lastAutomaticRun', 'failed', error.message); } }
                mmBackupStatus(mmBackupIdleStatus());
                mmLog('backupCleaner', 'clean', 'completed', '', began, { automatic, deleted: 0 });
                return;
            }
            if (!automatic && !await mmBackupConfirm(scan)) { mmBackupStatus(mmBackupIdleStatus()); return; }
            if (mmBackupStopped) return;
            if (mmBackupDeleteBusy) {
                if (!automatic) mmBackupStatus('另一项删除任务正在执行，请稍后重试');
                return;
            }
            mmBackupDeleteBusy = true;
            if (automatic) mmBackupAutoPhase = 'cleaning';
            mmBackupSetBusy(true, 'clean');
            let index = 0, deleted = 0, expired = 0, empty = 0, freed = 0, failed = 0;
            const worker = async () => {
                while (index < scan.files.length && !mmBackupStopped && (!automatic || mmBackupAutoEnabled())) {
                    if (automatic) await mmBackupWaitIdle();
                    const item = scan.files[index++];
                    try { await mmBackupFetch('/api/backups/chat/delete', { name: item.name }); deleted++; if (item.reason === 'empty') empty++; else expired++; freed += item.size; }
                    catch (_) { failed++; }
                    mmBackupStatus('已处理 ' + (deleted + failed) + ' / ' + scan.files.length + ' 个备份…');
                    if (automatic && index < scan.files.length) await new Promise(resolve => hostWindow.setTimeout(resolve, 250));
                }
            };
            await Promise.all(Array.from({ length: Math.min(automatic ? 1 : 4, scan.files.length) }, worker));
            if (deleted) hostWindow.dispatchEvent(new Event('awm-chat-backups-changed'));
            if (mmBackupStopped) return;
            const age = { '1d': '1 天', '7d': '7 天', '30d': '30 天', '3m': '3 个月', '6m': '6 个月', '1y': '1 年' }[settings.retention];
            const counts = [expired ? age + '前的多余备份 ' + expired + ' 个' : '', empty ? '无消息备份 ' + empty + ' 个' : ''].filter(Boolean).join('、');
            const result = (automatic ? '自动清理掉 ' + (counts || '备份 0 个') : '已清理 ' + deleted + ' 个备份') + '，释放 ' + mmBackupFormat(freed) + ' 空间' + (failed ? '；失败 ' + failed + ' 个，可重新扫描' : '');
            mmLog('backupCleaner', 'clean', failed ? 'partial' : 'completed', '', began, { automatic, retention: settings.retention, deleted, expired, empty, freed, failed });
            try { await mmBackupPersist({ lastRun: Date.now(), ...(automatic ? { lastAutomaticRun: Date.now() } : {}) }); }
            catch (error) { mmLog('backupPreferences', 'lastRun', 'failed', error.message); }
            mmBackupPending = { retention: settings.retention, count: failed, bytes: Math.max(0, scan.bytes - freed) };
            mmBackupStatus(result + (mmBackupNativeLimit ? '；当前酒馆缺少设置备份删除接口，仅处理聊天备份' : ''));
            toast(result, failed ? 'warning' : 'success');
        } catch (error) {
            if (automatic && error.mmYield) {
                mmBackupStatus(mmBackupIdleStatus());
                if (!mmBackupStopped && mmBackupAutoEnabled()) {
                    hostWindow.clearTimeout(mmBackupTimer);
                    const resume = () => {
                        if (mmBackupStopped || !mmBackupAutoEnabled()) return;
                        if (mmBackupDeleteBusy || mmBackupAutoActive) { mmBackupTimer = hostWindow.setTimeout(resume, 10000); return; }
                        mmBackupRun('clean', true);
                    };
                    mmBackupTimer = hostWindow.setTimeout(resume, 10000);
                }
                return;
            }
            mmBackupStatus((automatic ? '自动清理失败：' : '备份' + (action === 'scan' ? '检查' : '清理') + '失败：') + (error.message || '未知错误') + '（可重新检索）');
            mmLog('backupCleaner', action, 'failed', error.message, began);
            if (automatic) toast('自动清理失败', 'error');
        } finally {
            const report = mmBackupReport; mmBackupReport = null;
            if (report?.token) await mmSettingsFetch('/api/data-maid/finalize', { token: report.token }).catch(error => mmLog('backupCleaner', 'settings', 'finalize-failed', error));
            if (automatic) { mmBackupAutoActive = false; mmBackupAutoPhase = 'idle'; }
            mmBackupDeleteBusy = false;
            if (!mmBackupStopped) mmBackupSetBusy(false);
        }
    }
    let mmBackupReadyPromise=null,mmBackupReadyAt=0,mmBackupStartupDone=false,mmBackupScheduleSeq=0;
    function mmBackupWaitReady(){
        if(mmBackupReadyPromise)return mmBackupReadyPromise;
        mmBackupReadyPromise=(async()=>{
            const ctx=hostWindow.SillyTavern?.getContext?.();
            const events=ctx?.eventSource?{eventSource:ctx.eventSource,event_types:ctx.eventTypes||ctx.event_types}:await import('/scripts/events.js').catch(()=>null);
            if(!events?.eventSource?.on){
                if(ctx){mmBackupReadyAt=mmBackupReadyAt||Date.now();return;}
                throw Error('尚未连接酒馆初始化事件，自动清理未启动');
            }
            await new Promise(resolve=>{
                const type=events.event_types?.APP_READY||'app_ready';
                let timer=0;
                const ready=()=>{if(mmBackupReadyAt)return;mmBackupReadyAt=Date.now();hostWindow.clearTimeout(timer);events.eventSource.removeListener?.(type,ready);resolve();};
                // Fallback timeout ensures backup preferences and manual retrieval never hang
                // if APP_READY already fired before registration without replay.
                timer=hostWindow.setTimeout(ready,8000);
                events.eventSource.on(type,ready);
            });
        })().catch(error=>{mmBackupReadyPromise=null;throw error;});
        return mmBackupReadyPromise;
    }
    function mmBackupAutoEnabled(){const prefs=mmBackupSettings();return prefs.enabled!==false&&prefs.retention!=='off';}
    async function mmBackupSchedule(startup = false) {
        const seq=++mmBackupScheduleSeq;
        try {await mmBackupWaitReady();if(mmBackupStopped||seq!==mmBackupScheduleSeq)return;await mmBackupReadPreferences();}catch(error){mmBackupStatus('清理设置暂未读到，清理未启动；重新打开设置可重试');mmLog('backupPreferences','settings','unavailable',error.message);return;}
        if(seq!==mmBackupScheduleSeq)return;
        hostWindow.clearTimeout(mmBackupTimer);
        if (mmBackupStopped) return;
        const settings = mmBackupSettings();
        if (settings.enabled===false || mmBackupCutoff(settings.retention) === null) return;
        if (settings.schedule === 'startup') {
            if(!mmBackupStartupDone)mmBackupTimer=hostWindow.setTimeout(()=>{
                if(mmBackupStopped||!mmBackupAutoEnabled()||mmBackupSettings().schedule!=='startup')return;
                mmBackupStartupDone=true;mmBackupRun('clean',true);
            },Math.max(0,mmBackupReadyAt+300000-Date.now()));
            return;
        }
        if (!['daily', 'weekly'].includes(settings.schedule)) return;
        const value = settings.schedule === 'weekly' ? settings.weeklyTime : settings.dailyTime;
        const [hour, minute] = (/^\d{2}:\d{2}$/.test(value) ? value : '04:00').split(':').map(Number);
        const now = new Date(), next = new Date(now);
        next.setHours(hour, minute, 0, 0);
        if (settings.schedule === 'weekly') {
            const day = Math.max(0, Math.min(6, Number(settings.weeklyDay) || 0));
            next.setDate(next.getDate() + (day - now.getDay() + 7) % 7);
            if (next <= now) next.setDate(next.getDate() + 7);
        } else if (next <= now) next.setDate(next.getDate() + 1);
        mmBackupTimer = hostWindow.setTimeout(async () => { await mmBackupRun('clean', true); mmBackupSchedule(); }, Math.max(1000, next.getTime() - Date.now(),mmBackupReadyAt+300000-Date.now()));
    }
    // 独立聊天备份弹窗；正文仅存在当前弹窗内，不写入鱼板面数据。
    function mmBackupValidName(name) {
        return /^chat_[^/\\]+\.jsonl$/i.test(name) && !name.includes('..');
    }
    async function mmBackupList(options = {}) {
        const list = await (await mmSettingsFetch('/api/backups/chat/get', undefined, {
            timeoutMs: 90000,
            signal: options.signal,
        })).json();
        if (!Array.isArray(list)) throw new Error('备份列表格式异常');
        return list.filter(item => mmBackupValidName(String(item?.file_name || '')))
            .map(item => ({ name: String(item.file_name), time: mmBackupTime(item), size: mmBackupSize(item) }))
            .sort((a, b) => b.time - a.time || b.name.localeCompare(a.name));
    }
    // Full-floor & swipe-branch parser with per-line error resilience for full-text backup search.
    function mmBackupParseFull(text) {
        const source=String(text||'').replace(/^\uFEFF/,'').trim();
        let records=[], corruptedLines=0;
        if(source){
            try{
                const whole=JSON.parse(source);
                if(Array.isArray(whole))records=whole;
                else if(Array.isArray(whole?.chat))records=whole.chat;
                else if(Array.isArray(whole?.messages))records=whole.messages;
                else records=[whole];
            }catch(_){
                for(const line of source.split(/\r?\n/)){
                    const trimmed=line.trim();
                    if(!trimmed)continue;
                    try{records.push(JSON.parse(trimmed));}
                    catch(__){corruptedLines++;}
                }
            }
        }
        let last=null,nonempty=null,count=0,unknown=false,header=null;
        const entries=[], searchParts=[];
        for(const item of records){
            if(item&&typeof item==='object'&&typeof item.mes==='string'){
                const floor=count;
                last=item;count++;
                const role=item.is_system?'system':item.is_user?'user':'assistant';
                const speaker=String(item.name||'');
                const date=String(item.send_date||'');
                if(item.mes.trim())nonempty=item;
                const seenTexts=new Set();
                const pushVariant=(variantText,isBranch,branchIndex)=>{
                    if(typeof variantText!=='string'||!variantText.trim())return;
                    if(seenTexts.has(variantText))return;
                    seenTexts.add(variantText);
                    entries.push({floor,role,name:speaker,date,text:variantText,lower:variantText.toLocaleLowerCase(),isBranch,branchIndex});
                    searchParts.push(speaker,variantText);
                };
                pushVariant(item.mes,false,Number.isInteger(item.swipe_id)?item.swipe_id:0);
                if(Array.isArray(item.swipes)){
                    item.swipes.forEach((swipeText,idx)=>{
                        pushVariant(swipeText,true,idx);
                    });
                }
            }else if(item&&typeof item==='object'&&!Array.isArray(item)&&
                ['chat_metadata','user_name','character_name','create_date','chat_create_date'].some(k=>Object.hasOwn(item,k))){
                header=header||item;
            }else{
                unknown=true;
            }
        }
        const emptyConfirmed=count===0&&!unknown&&corruptedLines===0;
        const shown=last?(last.mes.trim()?last:nonempty):null;
        return {
            header,
            name:String(shown?.name||''),
            text:last?(shown?.mes||'最后一条消息为空。'):(emptyConfirmed?'此备份没有聊天消息。':'此备份格式无法识别，未判断为空文件。'),
            date:String(shown?.send_date||''),
            count,
            entries,
            corruptedLines,
            emptyLast:Boolean(last&&!last.mes.trim()),
            emptyConfirmed,
            searchText:searchParts.join('\n').toLocaleLowerCase(),
        };
    }
    function mmBackupLastMessage(text) {
        return mmBackupParseFull(text);
    }
    hostWindow.__awmBackupApi={
        getState:()=>({
            autoActive:mmBackupAutoActive,
            autoPhase:mmBackupAutoPhase,
            deleteBusy:mmBackupDeleteBusy,
            scanning:Boolean(mmBackupScanInflight),
            scanProgress:mmBackupScanProgress,
            lastScan:mmBackupLastScan?{total:mmBackupLastScan.total,eligible:mmBackupLastScan.files.length,bytes:mmBackupLastScan.bytes,scannedAt:mmBackupLastScan.scannedAt}:null,
        }),
        openBrowser:(scanEmpty=false)=>mmBackupOpen(scanEmpty),
        triggerScan:()=>mmBackupRun('scan',false),
        parseBackup:mmBackupParseFull,
    };
    // Shared read-only geometry for auxiliary dialogs; never moves or saves the main editor.
    function mmToolDialogFit(dialog, view = awmReadViewport()) {
        if (!dialog?.open) return;
        const { vp, mobile, adapting }=view;
        const baseline=adapting?view.base:vp;
        const baseBand=view.toolBaseBand??=awmLayoutVerticalBand({ignoreSendForm:true,viewport:baseline});
        const main=root.getElementById(PANEL_ID),visible=main&&hostWindow.getComputedStyle(main).display!=='none';
        const bound=mmFeaturePosition(dialog.id==='awmPresetSearchDialog'?'search':'backup');
        const rect=!bound&&visible?((adapting&&awmPanelBaselines.get(main))||main.getBoundingClientRect()):null;
        const state=awmLayoutState(),saved=bound||(state.locked?state.slots[state.slot]:state.current);
        const narrow=awmNarrowPanelWidth(baseline),available=baseBand.bottom-baseBand.top;
        const margin=rect?0:8;
        const width=Math.min(vp.w-margin*2,rect?.width||(mobile?vp.w-24:(bound?.size||narrow?.width||saved?.size||680)));
        const baseHeight=Math.min(available,rect?.height||(mobile?(+saved?.size>0?+saved.size:awmMobileDefaultHeight(available)):available));
        const left=rect?.left??(bound?baseline.x+(+bound.x||0)*baseline.w:null)??narrow?.left??(saved?baseline.x+(+saved.x||0)*baseline.w:(baseline.x+(baseline.w-width)/2));
        const preferredTop=rect?.top??(saved?baseline.y+(+saved.y||0)*baseline.h:(mobile?baseBand.top+(available-baseHeight)/2:baseBand.top));
        const {top:baseTop}=awmKeyboardPlacement(preferredTop,baseHeight,baseBand);
        const band=adapting?(view.toolBand??=awmLayoutVerticalBand({ignoreSendForm:true,viewport:vp})):baseBand;
        const {top,height}=awmKeyboardPlacement(baseTop,baseHeight,band);
        Object.assign(dialog.style,{width:Math.max(0,width)+'px',height:Math.max(0,height)+'px',
            left:Math.max(vp.x+margin,Math.min(vp.x+vp.w-width-margin,left))+'px',
            top:top+'px'});
        awmLayoutConstrain(dialog,vp,band);
    }
    function mmToolDialogBind(dialog) {
        dialog.classList.add('awm-tool-dialog');
        awmViewportDialogs.add(dialog);
        awmBindSharedViewport();
        dialog.addEventListener('close',()=>awmViewportDialogs.delete(dialog),{once:true});
        mmToolDialogFit(dialog);
    }

    // Reads references in the CURRENT preset, not the saved preset file or a separate search database.
    let mmPresetNativeModule=null;
    async function mmPresetNative() {
        if (!mmPresetNativeModule) mmPresetNativeModule=import('/scripts/openai.js').catch(()=>null);
        return mmPresetNativeModule;
    }
    function mmPresetActiveCharacterId(manager) {
        const active=manager?.activeCharacter;
        if(active&&typeof active==='object'){
            if(active.id!==undefined&&active.id!==null&&String(active.id)!=='')return active.id;
        }else if(active!==undefined&&active!==null&&String(active)!==''){
            return active;
        }
        const strategy=manager?.configuration?.promptOrder?.strategy||'global';
        return strategy==='global'?(manager?.configuration?.promptOrder?.dummyId??100001):null;
    }
    function mmPresetFindPromptOrder(settings,activeId) {
        if(activeId===undefined||activeId===null||!Array.isArray(settings?.prompt_order))return null;
        const item=settings.prompt_order.find(x=>x&&x.character_id!==undefined&&x.character_id!==null&&String(x.character_id)===String(activeId));
        return Array.isArray(item?.order)?item.order:null;
    }
    function mmPresetEntries(native,scope,groupState) {
        const context=hostWindow.SillyTavern?.getContext?.();
        const manager=native?.promptManager;
        const settings=manager?.serviceSettings||context?.chatCompletionSettings||native?.oai_settings;
        if (!Array.isArray(settings?.prompts)||!Array.isArray(settings?.prompt_order))throw Error('当前预设数据尚未就绪，请稍后重新打开。');
        const activeId=mmPresetActiveCharacterId(manager);
        const order=mmPresetFindPromptOrder(settings,activeId);
        if (!Array.isArray(order))throw Error('当前预设的条目链接尚未就绪，请稍后重新打开。');
        const byId=new Map(),seen=new Set(),entries=[];
        const groups=new Map((groupState?.groups||[]).map(group=>[group.id,group]));
        for(const prompt of settings.prompts)if(prompt&&!byId.has(prompt.identifier))byId.set(prompt.identifier,prompt);
        const liveFields=mmPresetLiveFields();
        for (const ref of order) {
            if(!ref||seen.has(ref.identifier))continue;
            seen.add(ref.identifier);
            const prompt=byId.get(ref.identifier);
            if(!prompt)continue;
            const group=groups.get(groupState?.prompts?.[ref.identifier]?.groupId);
            const entryEnabled=Boolean(ref.enabled);
            if(scope==='all'||(entryEnabled&&group?.enabled!==false)){
                entries.push({...mmPresetReadCurrentFields(prompt,liveFields),searchGroup:group,searchEnabled:entryEnabled});
            }
        }
        return entries;
    }
    function mmPresetResolveOrder(native) {
        const context=hostWindow.SillyTavern?.getContext?.();
        const manager=native?.promptManager;
        const settings=manager?.serviceSettings||context?.chatCompletionSettings||native?.oai_settings;
        if (!Array.isArray(settings?.prompts)||!Array.isArray(settings?.prompt_order))throw Error('当前预设数据尚未就绪，请稍后重新打开。');
        const activeId=mmPresetActiveCharacterId(manager);
        const order=mmPresetFindPromptOrder(settings,activeId);
        if (!Array.isArray(order))throw Error('当前预设的条目链接尚未就绪，请稍后重新打开。');
        return {context,manager,settings,order,activeId};
    }
    function mmPresetEditLocateDebugState() {
        const target=typeof globalThis!=='undefined'?globalThis:hostWindow;
        let state=target.__awmPresetEditLocateDebug;
        if(!state||typeof state!=='object'){
            const logs=[];
            state={
                enabled:false,
                logs,
                clear(){logs.length=0;},
                getLogs(){return logs.slice();},
            };
            target.__awmPresetEditLocateDebug=state;
            if(hostWindow&&hostWindow!==target)hostWindow.__awmPresetEditLocateDebug=state;
        }
        return state;
    }
    function mmPresetEditLocateLog(action,meta={}) {
        const state=mmPresetEditLocateDebugState();
        if(!state.enabled)return;
        const record={
            ts:Date.now(),
            action:String(action||''),
            field:meta.field==='name'||meta.field==='content'?meta.field:'',
            hitIndex:Number.isFinite(meta.hitIndex)?meta.hitIndex:-1,
            hitCount:Number.isFinite(meta.hitCount)?meta.hitCount:0,
            start:Number.isFinite(meta.start)?meta.start:-1,
            end:Number.isFinite(meta.end)?meta.end:-1,
            scrollTop:Number.isFinite(meta.scrollTop)?Math.round(meta.scrollTop):-1,
            targetScrollTop:Number.isFinite(meta.targetScrollTop)?Math.round(meta.targetScrollTop):-1,
            clientHeight:Number.isFinite(meta.clientHeight)?Math.round(meta.clientHeight):-1,
            reasonCode:String(meta.reasonCode||'OK'),
        };
        state.logs.push(record);
        if(state.logs.length>100)state.logs.splice(0,state.logs.length-100);
        try{console.debug('[awm-preset-edit-locate]',record);}catch(_){}
    }
    function mmPresetToggleDebugState() {
        const target=typeof globalThis!=='undefined'?globalThis:hostWindow;
        let state=target.__awmPresetSearchToggleDebug;
        if(!state||typeof state!=='object'){
            const logs=[];
            state={
                enabled:false,
                logs,
                clear(){logs.length=0;},
                getLogs(){return logs.slice();},
            };
            target.__awmPresetSearchToggleDebug=state;
            if(hostWindow&&hostWindow!==target)hostWindow.__awmPresetSearchToggleDebug=state;
        }
        return state;
    }
    function mmPresetToggleLog(action, presetGen, targetEnabled, durationMs, reasonCode, ok) {
        const state=mmPresetToggleDebugState();
        if(!state.enabled)return;
        const record={
            ts:Date.now(),
            action:String(action||'toggle'),
            presetGen:Number(presetGen)||0,
            targetEnabled:Boolean(targetEnabled),
            durationMs:Math.max(0,Math.round(Number(durationMs)||0)),
            reasonCode:String(reasonCode||'OK'),
            ok:Boolean(ok),
        };
        state.logs.push(record);
        if(state.logs.length>100)state.logs.splice(0,state.logs.length-100);
        try{console.debug('[awm-preset-toggle]',record);}catch(_){}
    }
    function mmPresetSyncNativeToggleDom(identifier, enabled) {
        const idStr=String(identifier);
        const managerEl=root.getElementById('completion_prompt_manager');
        if(!managerEl)return;
        const rows=managerEl.querySelectorAll('[data-pm-identifier]');
        for(const row of rows){
            if(row.getAttribute('data-pm-identifier')!==idStr)continue;
            row.classList.toggle('completion_prompt_manager_prompt_disabled',!enabled);
            const icon=row.querySelector('.prompt-manager-toggle-action');
            if(icon){
                icon.classList.toggle('fa-toggle-on',Boolean(enabled));
                icon.classList.toggle('fa-toggle-off',!enabled);
            }
        }
    }
    function mmPresetLiveFields() {
        const fields = new Map();
        const visible = field => field?.getClientRects?.().length > 0;
        for (const id of ['main','nsfw','jailbreak']) {
            const quick = root.getElementById(id+'_prompt_quick_edit_textarea');
            if (visible(quick)) fields.set(id,{content:quick.value});
        }
        const id = root.getElementById('completion_prompt_manager_popup_entry_form_save')?.dataset?.pmPrompt;
        if (id) {
            const body = root.getElementById('completion_prompt_manager_popup_entry_form_prompt');
            if (visible(body)) {
                const name = root.getElementById('completion_prompt_manager_popup_entry_form_name');
                fields.set(id,visible(name)?{name:name.value,content:body.value}:{content:body.value});
            }
        }
        return fields;
    }
    function mmPresetReadCurrentFields(prompt, liveFields = mmPresetLiveFields()) {
        const fields = liveFields.get(String(prompt.identifier));
        return fields ? {...prompt,...fields} : prompt;
    }
    function mmPresetMatches(text,keyword) {
        if(!keyword)return [];
        const escaped=keyword.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
        return Array.from(String(text??'').matchAll(new RegExp(escaped,'giu')),m=>({start:m.index,end:m.index+m[0].length}));
    }
    function mmPresetHits(prompt,keyword) {
        return ['name','content'].flatMap(source=>mmPresetMatches(prompt[source],keyword).map(hit=>({...hit,source})));
    }
    // One preview per matching sentence; original hit indexes/counts still drive full-text navigation.
    function mmPresetHitGroups(prompt,hits) {
        const groups=[];let source=null,text='',cursor=0,start=0,lastStart=-1;
        for(let index=0;index<hits.length;index++){
            const hit=hits[index];
            if(hit.source!==source){source=hit.source;text=String(prompt[source]??'');cursor=0;start=0;lastStart=-1;}
            while(cursor<hit.start){if(/[。！？!?；;\n]/.test(text[cursor]))start=cursor+1;cursor++;}
            if(start===lastStart)continue;
            groups.push({hit,index});lastStart=start;
        }
        return groups;
    }
    function mmPresetHighlight(node,text,keyword,marks=null,source='',hitRecords=null) {
        text=String(text??'');let cursor=0;
        for(const hit of mmPresetMatches(text,keyword)){
            node.append(root.createTextNode(text.slice(cursor,hit.start)));
            const mark=root.createElement('mark');mark.textContent=text.slice(hit.start,hit.end);
            node.append(mark);marks?.push(mark);
            hitRecords?.push({source,start:hit.start,end:hit.end,mark});
            cursor=hit.end;
        }
        node.append(root.createTextNode(text.slice(cursor)));
    }
    function mmPresetSnippet(text,hit) {
        text=String(text??'');const separators=/[。！？!?；;\n]/;
        let start=hit.start,end=hit.end;
        while(start>0&&hit.start-start<72&&!separators.test(text[start-1]))start--;
        while(end<text.length&&end-hit.end<72&&!separators.test(text[end]))end++;
        if(end<text.length&&separators.test(text[end]))end++;
        return (start>0&&!separators.test(text[start-1])?'…':'')+text.slice(start,end)+(end<text.length&&!separators.test(text[end-1])?'…':'');
    }
    // Native quick-edit textareas save on blur. Block only the handoff blur, never rewrite their values.
    function mmPresetFocusState(field=root.activeElement) {
        if(!field||!field.matches('textarea,input,select'))return null;
        if(!field.closest('#openai_settings,#completion_prompt_manager,#quick-edit-container,#completion_prompt_manager_popup')&&
            !field.matches('[data-pm-prompt],[id$="_prompt_quick_edit_textarea"],[id^="completion_prompt_manager_popup_entry_form_"]'))return null;
        return {field,start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection,scrollTop:field.scrollTop,scrollLeft:field.scrollLeft};
    }
    function mmPresetWithoutBlur(state,action) {
        const stop=event=>{if(event.target===state?.field)event.stopImmediatePropagation();};
        root.addEventListener('blur',stop,true);root.addEventListener('focusout',stop,true);
        try{return action();}finally{root.removeEventListener('blur',stop,true);root.removeEventListener('focusout',stop,true);}
    }

    async function mmPresetSaveEntries(native, expectedName, drafts, status) {
        const settings=native?.promptManager?.serviceSettings||native?.oai_settings;
        if(!settings||typeof native?.getChatCompletionPreset!=='function')throw Error('当前酒馆缺少预设保存接口');
        const check=()=>{if(settings.preset_settings_openai!==expectedName)throw Error('当前预设已切换，编辑内容已保留');};
        const snapshot=()=>{
            check();
            const value=structuredClone(native.getChatCompletionPreset(settings));
            value.prompts=value.prompts.map(prompt=>({...prompt,...mmPresetReadCurrentFields(prompt)}));
            return value;
        };
        const save=async value=>{
            const response=await mmSettingsFetch('/api/presets/save',{apiId:'openai',name:expectedName,preset:value});
            const result=await response.json();
            if(result.name!==expectedName)throw Error('预设保存返回的名称不一致');
            const index=native.openai_setting_names?.[expectedName];
            if(index!==undefined&&native.openai_settings)native.openai_settings[index]=structuredClone(value);
        };
        const next=snapshot();
        for(const [identifier,fields] of drafts){
            const prompt=next.prompts.find(p=>p.identifier===identifier);
            if(!prompt||prompt.marker)throw Error('修改的条目不存在或不是可编辑正文，草稿已保留');
            for(const key of ['name','content'])if(Object.hasOwn(fields,key))prompt[key]=fields[key];
        }
        status('正在保存全部修改…');
        await save(next);
        check();
        for(const stored of next.prompts){
            const live=settings.prompts.find(p=>p.identifier===stored.identifier);
            if(live)Object.assign(live,stored);
            const quick=root.getElementById(stored.identifier+'_prompt_quick_edit_textarea');
            if(quick)quick.value=stored.content||'';
            const button=root.getElementById('completion_prompt_manager_popup_entry_form_save');
            if(button?.dataset.pmPrompt===String(stored.identifier)){
                const body=root.getElementById('completion_prompt_manager_popup_entry_form_prompt');
                if(body)body.value=stored.content||'';
                const name=root.getElementById('completion_prompt_manager_popup_entry_form_name');
                if(name)name.value=stored.name||'';
            }
        }
        hostWindow.SillyTavern?.getContext?.()?.saveSettingsDebounced?.();
        native.promptManager?.render?.();
        mmLog('presetEdit','preset','saved','',undefined,{count:drafts.size});
        status('已保存');
    }

    async function mmPresetVerifySource(native, reason, bridge=hostWindow.__awmPresetStyleBridge) {
        if (!bridge?.syncInsertedStylesFromSource) return;
        try {
            await bridge.syncInsertedStylesFromSource({native, reason});
            mmLog('presetSourceCheck', 'preset', 'completed', '', undefined, {reason});
        } catch (_) { mmLog('presetSourceCheck', 'preset', 'failed', '', undefined, {reason}); }
    }
    async function mmPresetSearchOpen() {
        if(!mmFeatures().search)return;
        const existing=root.getElementById('awmPresetSearchDialog');
        if(existing){existing.querySelector('[data-search]')?.focus();return;}
        let focus=mmPresetFocusState(),restoreOnClose=false;
        const dialog=root.createElement('dialog');
        dialog.id='awmPresetSearchDialog';dialog.setAttribute('aria-labelledby','awmPresetSearchTitle');dialog.setAttribute('aria-modal','false');
        dialog.innerHTML=`<div class="awm-tool-shell">
            <header class="awm-tool-head"><h3 id="awmPresetSearchTitle">预设全文搜索</h3><button type="button" data-close aria-label="关闭搜索">×</button></header>
            <div class="awm-preset-workspace"><div class="awm-preset-pane-controls">
            <div class="awm-preset-mode-bar" data-mode-bar role="tablist" aria-label="弹窗模式">
                <button type="button" role="tab" data-mode="search" aria-selected="true" class="active">搜索模式</button>
                <button type="button" role="tab" data-mode="insert" aria-selected="false" hidden>插入模式</button>
            </div>
            <div class="awm-preset-search-bar"><input type="search" data-search placeholder="搜索名称和正文" aria-label="搜索预设名称和正文" autocomplete="off"><select data-scope aria-label="搜索范围"><option value="enabled">仅已启用</option><option value="all">全部</option></select></div>
            <div class="awm-preset-insert-grid" data-insert-panel hidden>
                <select data-style-category aria-label="文风作者筛选"></select>
                <select data-style-select aria-label="选择文风条目"></select>
                <button type="button" data-style-insert>插入</button>
                <button type="button" data-style-update>更新预设</button>
            </div>
            <div class="awm-preset-summary-row"><p class="awm-preset-summary" data-summary role="status" aria-live="polite">读取当前预设…</p><button type="button" data-save hidden disabled>保存</button></div>
            <span class="awm-preset-save-status" data-save-status role="status"></span>
            </div><div class="awm-preset-pane-stage"><div class="awm-preset-results" data-results tabindex="0"></div>
            <section class="awm-preset-view" data-view hidden><nav><button type="button" data-back>‹ 返回结果</button><div class="awm-preset-navigation"><button type="button" data-prev>上一个</button><span data-position aria-live="polite"></span><button type="button" data-next>下一个</button></div></nav><div class="awm-preset-full" data-full tabindex="0" aria-label="条目完整正文"></div></section></div></div>
        </div>`;
        (root.documentElement||root.body).appendChild(dialog);
        // Search interactions cannot bubble into the preset manager or its keyboard/save handlers.
        for(const type of ['click','dblclick','input','change','keydown','keyup','pointerdown','pointerup'])dialog.addEventListener(type,event=>event.stopPropagation());
        const q=key=>dialog.querySelector('[data-'+key+']');
        const el=(tag,className,text)=>{const node=root.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
        const notify=(msg,type='info')=>{try{if(typeof toast==='function')toast(msg,type,true);}catch(_){}};
        let native=null,readGroups=null,styleBridge=null,ready=false,timer=null,viewId=null,marks=[],position=0,resultScroll=0;
        let saving=false,draftName='',presetDirty=false,lastFocusedId='';
        let mode='search',searchQuery='',insertQuery='',searchScope='enabled',selectedCategory='',selectedStyleId='',matchedStyles=[],scrollRestoreSeq=0;
        let presetGen=1,lastObservedPresetName='';
        let entryState=null,hits=[],mirrorEl=null,calibrationCleanup=null;
        const drafts=new Map();
        const togglingIds=new Set();
        mmPresetToggleDebugState();
        mmPresetEditLocateDebugState();
        const hasPending=()=>drafts.size>0||presetDirty;
        const currentName=()=>(native?.promptManager?.serviceSettings||native?.oai_settings)?.preset_settings_openai;
        const syncPresetGen=()=>{
            const cur=String(currentName()||'');
            if(lastObservedPresetName&&cur!==lastObservedPresetName)presetGen++;
            lastObservedPresetName=cur;
            return {gen:presetGen,name:cur};
        };
        const paintToggleVisual=(btn,isEnabled,isBusy=false)=>{
            if(!btn)return;
            btn.setAttribute('aria-checked',String(Boolean(isEnabled)));
            btn.setAttribute('aria-busy',String(Boolean(isBusy)));
            // 同一轮重复激活由同步锁拦截，下一次用户输入前再禁用按钮。
            if(isBusy)hostWindow.queueMicrotask(()=>{btn.disabled=btn.getAttribute('aria-busy')==='true';});
            else btn.disabled=false;
        };
        const toggleEntryEnabled=async(identifier,toggleBtn)=>{
            const idKey=String(identifier);
            const startTs=Date.now();
            const genInfo=syncPresetGen();
            if(!ready||!alive()){
                mmPresetToggleLog('toggle',genInfo.gen,false,Date.now()-startTs,'NOT_READY',false);
                return;
            }
            if(saving){
                mmPresetToggleLog('toggle',genInfo.gen,false,Date.now()-startTs,'BUSY_SAVING',false);
                return;
            }
            if(togglingIds.has(idKey)){
                mmPresetToggleLog('toggle',genInfo.gen,false,Date.now()-startTs,'LOCKED_CONCURRENT',false);
                return;
            }
            let resolved;
            try{
                resolved=mmPresetResolveOrder(native);
            }catch(err){
                mmPresetToggleLog('toggle',genInfo.gen,false,Date.now()-startTs,'RESOLVE_FAILED',false);
                q('save-status').textContent='开关切换失败：'+err.message;
                notify('开关切换失败：'+err.message,'error');
                return;
            }
            const {context:opContext,manager:opManager,settings:opSettings,order:opOrder}=resolved;
            const opPresetName=String(opSettings.preset_settings_openai||'');
            if(!opPresetName){
                mmPresetToggleLog('toggle',genInfo.gen,false,Date.now()-startTs,'MISSING_PRESET_NAME',false);
                q('save-status').textContent='当前预设名称缺失，无法保存开关状态';
                notify('当前预设名称缺失，无法保存开关状态','error');
                return;
            }
            const opRef=opOrder.find(item=>item&&String(item.identifier)===idKey);
            if(!opRef){
                mmPresetToggleLog('toggle',genInfo.gen,false,Date.now()-startTs,'ENTRY_NOT_FOUND',false);
                q('save-status').textContent='未找到对应预设条目，无法切换开关';
                notify('未找到对应预设条目，无法切换开关','error');
                return;
            }
            const prevEnabled=Boolean(opRef.enabled);
            const nextEnabled=!prevEnabled;
            const opGen=genInfo.gen;
            const scrollKeep=captureResultsScroll();
            const isSamePresetActive=()=>{
                const latestGen=syncPresetGen();
                const liveSettings=native?.promptManager?.serviceSettings||hostWindow.SillyTavern?.getContext?.()?.chatCompletionSettings||native?.oai_settings;
                return latestGen.gen===opGen&&String(currentName()||'')===opPresetName&&liveSettings===opSettings;
            };
            togglingIds.add(idKey);
            paintToggleVisual(toggleBtn,nextEnabled,true);
            try{
                if(!isSamePresetActive()){
                    mmPresetToggleLog('toggle',opGen,nextEnabled,Date.now()-startTs,'STALE_PRESET_SWITCHED',false);
                    paintToggleVisual(toggleBtn,prevEnabled,false);
                    q('save-status').textContent='预设已切换，旧开关操作已取消';
                    notify('预设已切换，旧开关操作已取消','warning');
                    return;
                }
                opRef.enabled=nextEnabled;
                const snapshotBase=typeof native?.getChatCompletionPreset==='function'
                    ?structuredClone(native.getChatCompletionPreset(opSettings))
                    :structuredClone(opSettings);
                snapshotBase.prompts=opSettings.prompts.map(prompt=>({...structuredClone(prompt),...mmPresetReadCurrentFields(prompt)}));
                snapshotBase.prompt_order=structuredClone(opSettings.prompt_order);
                if(opSettings.extensions)snapshotBase.extensions=structuredClone(opSettings.extensions);
                const response=await mmSettingsFetch('/api/presets/save',{apiId:'openai',name:opPresetName,preset:snapshotBase});
                if(!response||response.ok===false){
                    throw Error('保存请求失败'+(response?.status?'（'+response.status+'）':''));
                }
                const result=typeof response.json==='function'?await response.json():response;
                if(result?.name!==opPresetName)throw Error('预设保存返回的名称不一致');
                if(!isSamePresetActive()){
                    opRef.enabled=prevEnabled;
                    mmPresetToggleLog('toggle',opGen,nextEnabled,Date.now()-startTs,'STALE_PRESET_SWITCHED',false);
                    if(alive()){
                        q('save-status').textContent='预设已切换，已阻止旧操作写入当前预设';
                        notify('预设已切换，已阻止旧操作写入当前预设','warning');
                    }
                    return;
                }
                if(native?.oai_settings&&native.oai_settings!==opSettings){
                    native.oai_settings.prompt_order=opSettings.prompt_order;
                }
                const presetIndex=native?.openai_setting_names?.[opPresetName];
                if(presetIndex!==undefined&&Array.isArray(native?.openai_settings)){
                    native.openai_settings[presetIndex]=structuredClone(snapshotBase);
                }
                mmPresetSyncNativeToggleDom(idKey,nextEnabled);
                try{hostWindow.__awmPresetPromptConditions?.noteManualToggle?.(idKey,nextEnabled);}catch(err){mmSilentError('preset-note-toggle',err);}
                try{opContext?.saveSettingsDebounced?.();}catch(err){mmSilentError('preset-save-debounced',err);}
                try{opManager?.render?.();}catch(err){mmSilentError('preset-manager-render',err);}
                mmLog('presetToggle','preset','saved','',undefined,{enabled:nextEnabled});
                mmPresetToggleLog('toggle',opGen,nextEnabled,Date.now()-startTs,'OK',true);
                togglingIds.delete(idKey);
                if(alive()){
                    if(!hasPending())q('save-status').textContent='';
                    renderResults(scrollKeep);
                }
            }catch(error){
                if(isSamePresetActive()){
                    opRef.enabled=prevEnabled;
                    if(native?.oai_settings&&native.oai_settings!==opSettings){
                        native.oai_settings.prompt_order=opSettings.prompt_order;
                    }
                    mmPresetSyncNativeToggleDom(idKey,prevEnabled);
                    try{opManager?.render?.();}catch(err){mmSilentError('preset-manager-render',err);}
                }
                mmLog('presetToggle','preset','failed',error?.message||'');
                mmPresetToggleLog('toggle',opGen,nextEnabled,Date.now()-startTs,'SAVE_FAILED_ROLLBACK',false);
                togglingIds.delete(idKey);
                if(alive()){
                    paintToggleVisual(toggleBtn,prevEnabled,false);
                    const msg='开关保存失败，已恢复原状态：'+(error?.message||'未知错误');
                    q('save-status').textContent=msg;
                    notify(msg,'error');
                    renderResults(scrollKeep);
                }
            }finally{
                togglingIds.delete(idKey);
            }
        };
        const isStyleEntry=identifier=>Boolean(styleBridge?.isAwmStyleIdentifier?.(identifier));
        const syncDirtyBadge=()=>{
            const saveBtn=q('save'),updateBtn=q('style-update');
            const isInsert=mode==='insert';
            if(saveBtn){
                const showSave=!isInsert&&drafts.size>0;
                saveBtn.hidden=!showSave;
                if(!saving)saveBtn.textContent='保存';
                saveBtn.classList.toggle('awm-preset-dirty',drafts.size>0);
            }
            if(updateBtn){
                if(!saving)updateBtn.textContent='更新预设';
                updateBtn.classList.toggle('awm-preset-dirty',hasPending());
            }
        };
        const captureResultsScroll=()=>{
            const scroller=q('results');
            if(scroller&&!scroller.hidden)resultScroll=scroller.scrollTop;
            return resultScroll;
        };
        const restoreResultsScroll=targetTop=>{
            const scroller=q('results');
            if(!scroller||scroller.hidden)return;
            const clamp=top=>Math.max(0,Math.min(top,Math.max(0,scroller.scrollHeight-scroller.clientHeight)));
            scroller.scrollTop=clamp(targetTop);
            resultScroll=scroller.scrollTop;
            const seq=++scrollRestoreSeq;
            const raf=hostWindow.requestAnimationFrame||(fn=>hostWindow.setTimeout(fn,0));
            raf(()=>{
                if(seq!==scrollRestoreSeq||!alive()||scroller.hidden)return;
                scroller.scrollTop=clamp(targetTop);
                resultScroll=scroller.scrollTop;
            });
        };
        q('results').addEventListener('scroll',()=>{
            if(!q('results').hidden){
                scrollRestoreSeq++;
                resultScroll=q('results').scrollTop;
            }
        },{passive:true});

        const activeSearchKeyword=()=>mode==='search'?q('search').value.trim():searchQuery.trim();
        const activeStyleKeyword=()=>mode==='insert'?q('search').value.trim():insertQuery.trim();
        const effectiveScope=()=>searchScope;
        const entries=(scopeOverride=null)=>{
            if(hasPending()&&draftName&&currentName()!==draftName)throw Error('预设已切换，请切回「'+draftName+'」保存未完成的修改');
            return mmPresetEntries(native,scopeOverride||effectiveScope(),readGroups()).map(p=>({...p,...drafts.get(p.identifier)}));
        };
        const getSelectedStyle=()=>matchedStyles.find(s=>s.id===selectedStyleId)||null;
        const renderStylePicker=()=>{
            const panel=q('insert-panel'),catSelect=q('style-category'),styleSelect=q('style-select'),insertBtn=q('style-insert'),updateBtn=q('style-update');
            if(!panel||!catSelect||!styleSelect||!insertBtn||!updateBtn)return;
            if(!styleBridge||!ready||mode!=='insert'){
                panel.hidden=true;
                return;
            }
            let allStyles=[];
            try{allStyles=styleBridge.searchStyles({});}catch(_){allStyles=[];}
            let catInfo={authors:[]};
            try{catInfo=styleBridge.listStyleCategories()||{authors:[]};}catch(err){mmSilentError('style-categories',err);}
            const catOptions=[];
            const seenCat=new Set();
            const pushCat=val=>{const v=String(val||'').trim();if(v&&!seenCat.has(v)){seenCat.add(v);catOptions.push(v);}};
            for(const a of catInfo.authors||[])pushCat(a);
            if(allStyles.some(s=>!s.author))pushCat('未署名');
            if(selectedCategory&&!catOptions.includes(selectedCategory))selectedCategory='';

            catSelect.replaceChildren();
            const allOpt=root.createElement('option');
            allOpt.value='';allOpt.textContent='全部作者';
            catSelect.append(allOpt);
            for(const cat of catOptions){
                const opt=root.createElement('option');
                opt.value=cat;opt.textContent=cat;
                catSelect.append(opt);
            }
            catSelect.value=selectedCategory;

            const styleQuery=activeStyleKeyword();
            try{matchedStyles=styleBridge.searchStyles({query:styleQuery,author:selectedCategory,exactAuthor:true});}catch(_){matchedStyles=[];}
            let insertedSet=new Set();
            try{insertedSet=new Set(styleBridge.listInsertedStyles({native}).map(item=>item.identifier));}catch(err){mmSilentError('style-inserted-list',err);}
            if(selectedStyleId&&!matchedStyles.some(s=>s.id===selectedStyleId)){
                selectedStyleId=matchedStyles[0]?.id||'';
            }else if(!selectedStyleId&&matchedStyles.length){
                selectedStyleId=matchedStyles[0].id;
            }

            styleSelect.replaceChildren();
            if(!matchedStyles.length){
                const emptyOpt=root.createElement('option');
                emptyOpt.value='';
                emptyOpt.textContent=styleQuery||selectedCategory?'无匹配文风':'暂无鱼板面文风';
                styleSelect.append(emptyOpt);
                styleSelect.value='';
                styleSelect.disabled=true;
                insertBtn.disabled=true;
            }else{
                for(const style of matchedStyles){
                    const isInserted=insertedSet.has(style.promptIdentifier);
                    const opt=root.createElement('option');
                    opt.value=style.id;
                    const parts=[style.name];
                    if(style.author)parts.push(style.author);
                    opt.textContent=parts.join(' · ')+(isInserted?' [已插]':'');
                    styleSelect.append(opt);
                }
                styleSelect.value=selectedStyleId;
                styleSelect.disabled=saving;
                insertBtn.disabled=saving||!selectedStyleId;
            }
            catSelect.disabled=saving;
            updateBtn.disabled=saving;
            panel.hidden=false;
            syncDirtyBadge();
        };
        const ejectStyle=identifier=>{
            if(saving||!ready||!styleBridge)return;
            const scrollKeep=captureResultsScroll();
            try{
                if(hasPending()&&draftName&&currentName()!==draftName){
                    throw Error('预设已切换，请切回「'+draftName+'」后再操作');
                }
                const targetPreset=currentName();
                const res=styleBridge.removeInsertedStyle(identifier,{native,strictPrefix:true});
                if(!res.removed){
                    notify('该文风条目已不在当前预设中','info');
                    renderStylePicker();restoreResultsScroll(scrollKeep);return;
                }
                drafts.delete(identifier);
                if(!draftName)draftName=targetPreset;
                presetDirty=true;
                syncDirtyBadge();
                q('save-status').textContent='已撤出文风「'+res.name+'」，点击「更新预设」写入保存';
                notify('已撤出文风「'+res.name+'」','info');
                if(viewId===identifier){viewId=null;marks=[];q('view').hidden=true;q('results').hidden=false;}
                renderResults(scrollKeep);
            }catch(error){
                q('save-status').textContent='撤出失败：'+error.message;
                notify('撤出失败：'+error.message,'error');
                restoreResultsScroll(scrollKeep);
            }
        };
        const deleteInsertedEntry=async identifier=>{
            if(saving||!ready||!styleBridge)return;
            const scrollKeep=captureResultsScroll();
            try{
                if(hasPending()&&draftName&&currentName()!==draftName){
                    throw Error('预设已切换，请切回「'+draftName+'」后再操作');
                }
                const targetPreset=currentName();
                const res=styleBridge.removeInsertedStyle(identifier,{native,strictPrefix:true,allCharacterOrders:true});
                if(!res.removed){
                    notify('该条目已不在当前预设中','info');
                    renderStylePicker();restoreResultsScroll(scrollKeep);return;
                }
                drafts.delete(identifier);
                if(!draftName)draftName=targetPreset;
                presetDirty=true;
                if(viewId===identifier){viewId=null;marks=[];q('view').hidden=true;q('results').hidden=false;}
                saving=true;
                const controls=[...dialog.querySelectorAll('button,input,select,textarea')];
                const disabled=controls.map(node=>node.disabled);controls.forEach(node=>node.disabled=true);
                try{
                    await styleBridge.updateActivePreset({
                        native,
                        expectedName:draftName||targetPreset,
                        drafts:new Map(drafts),
                        readLiveFields:mmPresetReadCurrentFields,
                        fetchSave:payload=>mmSettingsFetch('/api/presets/save',payload),
                        onStatus:text=>{const btn=q('style-update');if(btn)btn.textContent=text==='已保存'?'更新预设':'更新中…';},
                    });
                    drafts.clear();presetDirty=false;draftName='';lastFocusedId='';
                    q('save-status').textContent='已删除「'+res.name+'」并更新预设';
                    notify('已删除条目「'+res.name+'」并更新预设','success');
                }catch(saveError){
                    q('save-status').textContent='已移除「'+res.name+'」，但保存预设失败：'+saveError.message;
                    notify('删除后更新预设失败：'+saveError.message,'error');
                }finally{
                    saving=false;
                    controls.forEach((node,i)=>node.disabled=disabled[i]);
                    syncDirtyBadge();
                    renderResults(scrollKeep);
                }
            }catch(error){
                q('save-status').textContent='删除失败：'+error.message;
                notify('删除失败：'+error.message,'error');
                restoreResultsScroll(scrollKeep);
            }
        };
        const insertAtTarget=({anchorIdentifier,anchorTitle='',groupId=null,groupName='',insertBefore=false})=>{
            if(saving||!ready||!styleBridge||mode!=='insert')return;
            const scrollKeep=captureResultsScroll();
            const chosen=getSelectedStyle();
            if(!chosen){
                notify('请先在上方搜索并选择一条鱼板面文风','warning');
                restoreResultsScroll(scrollKeep);
                return;
            }
            try{
                if(hasPending()&&draftName&&currentName()!==draftName){
                    throw Error('预设已切换，请切回「'+draftName+'」后再操作');
                }
                const targetPreset=currentName();
                const res=styleBridge.insertStyleToPreset(chosen.id,{
                    native,
                    anchorIdentifier,
                    insertBefore,
                    groupId:groupId||null,
                });
                if(!draftName)draftName=targetPreset;
                presetDirty=true;
                lastFocusedId=res.identifier;
                syncDirtyBadge();
                const verb=res.action==='updated'?'已覆盖更新':'已插入';
                const groupTag=res.groupName?(' · 分组「'+res.groupName+'」'):(groupName&&res.groupId?(' · 分组「'+groupName+'」'):'');
                const where=res.placement==='before-anchor'
                    ?('（分组「'+(groupName||res.groupName||'目标分组')+'」开头）')
                    :res.placement==='after-anchor'
                        ?('（位于「'+(anchorTitle||res.anchorIdentifier)+'」下方'+groupTag+'）')
                        :res.placement==='in-place'
                            ?('（原位更新'+groupTag+'）')
                            :('（预设末尾'+groupTag+'）');
                q('save-status').textContent=verb+'「'+res.name+'」'+where+'，待保存';
                notify(verb+'文风「'+res.name+'」'+where+'，请点击「更新预设」保存','success');
                renderResults(scrollKeep);
            }catch(error){
                q('save-status').textContent='插入失败：'+error.message;
                notify('插入失败：'+error.message,'error');
                restoreResultsScroll(scrollKeep);
            }
        };
        const abortCalibration=()=>{
            if(typeof calibrationCleanup==='function'){
                const fn=calibrationCleanup;calibrationCleanup=null;fn();
            }
        };
        const ensureMirrorEl=()=>{
            if(mirrorEl?.isConnected)return mirrorEl;
            const node=root.createElement('div');
            node.setAttribute('aria-hidden','true');
            node.style.cssText='position:fixed;visibility:hidden;pointer-events:none;top:-9999px;left:-9999px;margin:0;overflow:hidden;white-space:pre-wrap;contain:layout style;';
            (root.body||dialog).appendChild(node);
            mirrorEl=node;
            return node;
        };
        const measureTextareaHit=(textarea,start,end)=>{
            const mirror=ensureMirrorEl();
            const cs=hostWindow.getComputedStyle?hostWindow.getComputedStyle(textarea):null;
            if(!cs||!textarea.clientWidth)return {top:0,height:0};
            const copyProps=['paddingTop','paddingRight','paddingBottom','paddingLeft','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','fontFamily','fontSize','fontWeight','fontStyle','fontVariant','lineHeight','letterSpacing','wordSpacing','tabSize','textIndent','textTransform','wordBreak','overflowWrap','direction'];
            for(const prop of copyProps){
                if(cs[prop]!==undefined)mirror.style[prop]=cs[prop];
            }
            mirror.style.boxSizing='border-box';
            mirror.style.borderStyle='solid';
            mirror.style.borderColor='transparent';
            mirror.style.whiteSpace='pre-wrap';
            const borderX=(parseFloat(cs.borderLeftWidth)||0)+(parseFloat(cs.borderRightWidth)||0);
            mirror.style.width=(textarea.clientWidth+borderX)+'px';
            mirror.style.height='auto';
            const val=String(textarea.value||'');
            const s=Math.max(0,Math.min(val.length,Number(start)||0));
            const e=Math.max(s,Math.min(val.length,Number(end)||s));
            const marker=root.createElement('span');
            marker.dataset.mirrorHit='1';
            marker.textContent=val.slice(s,e)||'\u200b';
            mirror.replaceChildren(root.createTextNode(val.slice(0,s)),marker);
            const fallbackH=parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)||20;
            return {top:marker.offsetTop||0,height:marker.offsetHeight||fallbackH};
        };
        const computeTargetScrollTop=(textarea,start,end)=>{
            const measured=measureTextareaHit(textarea,start,end);
            const maxScroll=Math.max(0,textarea.scrollHeight-textarea.clientHeight);
            const raw=measured.top-Math.max(0,textarea.clientHeight*0.3);
            return Math.max(0,Math.min(maxScroll,Math.round(raw)));
        };
        const locateTextareaHit=(textarea,hit,{focusEditor=true,action='ENTER_EDIT',hitIndex=position,hitCount=hits.length}={})=>{
            abortCalibration();
            if(!textarea?.isConnected||!hit)return;
            const now=()=>hostWindow.performance?.now?.()??Date.now();
            if(focusEditor){try{textarea.focus({preventScroll:true});}catch(_){try{textarea.focus();}catch(__){}}}
            try{textarea.setSelectionRange?.(hit.start,hit.end);}catch(_){}
            let expectedTop=computeTargetScrollTop(textarea,hit.start,hit.end);
            let programmaticUntil=now()+80;
            let lastW=textarea.clientWidth,lastH=textarea.clientHeight;
            textarea.scrollTop=expectedTop;
            mmPresetEditLocateLog(action,{field:'content',hitIndex,hitCount,start:hit.start,end:hit.end,scrollTop:textarea.scrollTop,targetScrollTop:expectedTop,clientHeight:textarea.clientHeight,reasonCode:'LOCATED'});
            const windowEnd=now()+500;
            let active=true,rafId=0,ro=null;
            const timers=[];
            const cleanup=()=>{
                if(!active)return;
                active=false;
                for(const id of timers)hostWindow.clearTimeout(id);
                timers.length=0;
                if(rafId&&hostWindow.cancelAnimationFrame){hostWindow.cancelAnimationFrame(rafId);rafId=0;}
                ro?.disconnect?.();ro=null;
                for(const ev of ['wheel','touchstart','pointerdown','keydown','input','compositionstart']){
                    textarea.removeEventListener(ev,onUserTakeover,true);
                }
                textarea.removeEventListener('scroll',onScroll,true);
                root.removeEventListener('selectionchange',onSelectionChange,true);
                hostWindow.visualViewport?.removeEventListener('resize',onViewportChange);
                hostWindow.visualViewport?.removeEventListener('scroll',onViewportChange);
                if(calibrationCleanup===cleanup)calibrationCleanup=null;
            };
            const handoff=reasonCode=>{
                if(!active)return;
                cleanup();
                mmPresetEditLocateLog('USER_HANDOFF',{field:'content',hitIndex,hitCount,start:hit.start,end:hit.end,scrollTop:textarea.scrollTop,targetScrollTop:expectedTop,clientHeight:textarea.clientHeight,reasonCode});
            };
            const onUserTakeover=ev=>handoff('USER_'+String(ev?.type||'EVENT').toUpperCase());
            const onScroll=()=>{
                if(!active)return;
                if(now()>programmaticUntil&&Math.abs(textarea.scrollTop-expectedTop)>8)handoff('USER_SCROLL');
            };
            const onSelectionChange=()=>{
                if(!active||root.activeElement!==textarea||now()<=programmaticUntil)return;
                if(textarea.selectionStart!==hit.start||textarea.selectionEnd!==hit.end)handoff('USER_SELECTION');
            };
            const recalibrate=reasonCode=>{
                if(!active)return;
                if(!textarea.isConnected||now()>windowEnd){cleanup();return;}
                const sizeChanged=textarea.clientWidth!==lastW||textarea.clientHeight!==lastH;
                if(sizeChanged){
                    lastW=textarea.clientWidth;lastH=textarea.clientHeight;
                    expectedTop=computeTargetScrollTop(textarea,hit.start,hit.end);
                }
                if(sizeChanged||Math.abs(textarea.scrollTop-expectedTop)>8){
                    programmaticUntil=now()+80;
                    textarea.scrollTop=expectedTop;
                    mmPresetEditLocateLog('RECALIBRATE',{field:'content',hitIndex,hitCount,start:hit.start,end:hit.end,scrollTop:textarea.scrollTop,targetScrollTop:expectedTop,clientHeight:textarea.clientHeight,reasonCode});
                }
            };
            const onViewportChange=()=>recalibrate('VISUAL_VIEWPORT');
            for(const ev of ['wheel','touchstart','pointerdown','keydown','input','compositionstart']){
                textarea.addEventListener(ev,onUserTakeover,{capture:true,passive:true});
            }
            textarea.addEventListener('scroll',onScroll,{capture:true,passive:true});
            root.addEventListener('selectionchange',onSelectionChange,true);
            hostWindow.visualViewport?.addEventListener('resize',onViewportChange);
            hostWindow.visualViewport?.addEventListener('scroll',onViewportChange);
            if(typeof hostWindow.ResizeObserver==='function'){
                ro=new hostWindow.ResizeObserver(()=>recalibrate('RESIZE_OBSERVER'));
                ro.observe(textarea);
            }
            if(hostWindow.requestAnimationFrame){
                rafId=hostWindow.requestAnimationFrame(()=>{rafId=0;recalibrate('RAF');});
            }
            timers.push(hostWindow.setTimeout(()=>recalibrate('TIMER_150'),150));
            timers.push(hostWindow.setTimeout(()=>recalibrate('TIMER_350'),350));
            timers.push(hostWindow.setTimeout(()=>cleanup(),520));
            calibrationCleanup=cleanup;
        };
        const rebuildEntryHits=()=>{
            if(!entryState){hits=[];marks=[];return;}
            const next=[];
            for(const key of ['name','content']){
                const field=entryState.fields[key];
                if(!field)continue;
                if(field.editing&&field.node?.isConnected){
                    if(entryState.keyword){
                        for(const m of mmPresetMatches(field.node.value,entryState.keyword)){
                            next.push({source:key,start:m.start,end:m.end,mark:null});
                        }
                    }
                }else if(Array.isArray(field.records)){
                    for(const rec of field.records){
                        if(rec.mark?.isConnected)next.push(rec);
                    }
                }
            }
            hits=next;
            marks=next.map(h=>h.mark).filter(Boolean);
        };
        const syncPositionUi=()=>{
            if(!hits.length){q('position').textContent='0 / 0';q('prev').disabled=q('next').disabled=true;return;}
            position=Math.max(0,Math.min(position,hits.length-1));
            q('position').textContent=(position+1)+' / '+hits.length;
            q('prev').disabled=q('next').disabled=hits.length<2;
        };
        const editField=(node,prompt,key)=>{
            if(prompt.marker)return;
            node.tabIndex=0;node.setAttribute('aria-label',key==='name'?'点击编辑条目名称':'点击编辑条目正文');
            const begin=event=>{
                if(saving)return;
                const fieldPreset=currentName();
                const kw=entryState?entryState.keyword:activeSearchKeyword();
                let chosen=null;
                if(kw&&entryState){
                    rebuildEntryHits();
                    const clickedMark=event?.target?.closest?.('mark');
                    if(clickedMark){
                        const idx=hits.findIndex(h=>h.source===key&&h.mark===clickedMark);
                        if(idx>=0)chosen=hits[idx];
                    }
                    if(!chosen&&hits[position]?.source===key)chosen=hits[position];
                    if(!chosen)chosen=hits.find(h=>h.source===key)||null;
                }
                const input=el(key==='name'?'input':'textarea','awm-preset-inline-editor');
                input.value=prompt[key]||'';input.setAttribute('aria-label',key==='name'?'条目名称':'条目正文');
                if(key==='content'){input.rows=2;q('full').classList.add('awm-preset-editing-content');q('full').scrollTop=0;}
                input.oninput=()=>{
                    if(!hasPending())draftName=fieldPreset;
                    drafts.set(prompt.identifier,{...drafts.get(prompt.identifier),[key]:input.value});
                    prompt[key]=input.value;
                    q('save-status').textContent='';
                    syncDirtyBadge();
                    if(entryState){rebuildEntryHits();syncPositionUi();}
                };
                if(entryState)entryState.fields[key]={node:input,editing:true,marks:[],records:[]};
                q('full').querySelectorAll('.awm-current-hit').forEach(el=>el.classList.remove('awm-current-hit'));
                node.replaceWith(input);
                if(!kw){
                    input.focus();
                    mmPresetEditLocateLog('ENTER_EDIT',{field:key,hitIndex:-1,hitCount:0,start:-1,end:-1,reasonCode:'NO_KEYWORD'});
                    return;
                }
                rebuildEntryHits();
                if(chosen){
                    let resolved=hits.findIndex(h=>h.source===key&&h.start===chosen.start&&h.end===chosen.end);
                    if(resolved<0)resolved=hits.findIndex(h=>h.source===key);
                    if(resolved>=0){
                        position=resolved;syncPositionUi();
                        const hit=hits[position];
                        if(key==='content'){
                            locateTextareaHit(input,hit,{focusEditor:true,action:'ENTER_EDIT',hitIndex:position,hitCount:hits.length});
                        }else{
                            try{input.focus({preventScroll:true});}catch(_){input.focus();}
                            try{input.setSelectionRange?.(hit.start,hit.end);}catch(_){}
                            mmPresetEditLocateLog('ENTER_EDIT',{field:'name',hitIndex:position,hitCount:hits.length,start:hit.start,end:hit.end,reasonCode:'LOCATED'});
                        }
                        return;
                    }
                }
                try{input.focus({preventScroll:true});}catch(_){input.focus();}
                syncPositionUi();
                mmPresetEditLocateLog('ENTER_EDIT',{field:key,hitIndex:position,hitCount:hits.length,start:-1,end:-1,reasonCode:'NO_FIELD_HIT'});
            };
            node.onclick=begin;node.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();begin(event);}};
        };
        const alive=()=>dialog.isConnected&&dialog.open;
        const fail=error=>{abortCalibration();entryState=null;hits=[];viewId=null;marks=[];q('view').hidden=true;q('results').hidden=false;q('summary').textContent=error.message;q('results').replaceChildren();};
        const jump=(index,{focusEditor=true}={})=>{
            q('full').querySelectorAll('.awm-current-hit').forEach(el=>el.classList.remove('awm-current-hit'));
            rebuildEntryHits();
            if(!hits.length){syncPositionUi();return;}
            position=(index+hits.length)%hits.length;
            syncPositionUi();
            const hit=hits[position];
            const field=entryState?.fields?.[hit.source];
            if(field?.editing&&field.node?.isConnected){
                if(hit.source==='content'){
                    locateTextareaHit(field.node,hit,{focusEditor,action:'NAV_JUMP',hitIndex:position,hitCount:hits.length});
                }else{
                    if(focusEditor){try{field.node.focus({preventScroll:true});}catch(_){field.node.focus();}}
                    try{field.node.setSelectionRange?.(hit.start,hit.end);}catch(_){}
                    mmPresetEditLocateLog('NAV_JUMP',{field:'name',hitIndex:position,hitCount:hits.length,start:hit.start,end:hit.end,reasonCode:'LOCATED'});
                }
                return;
            }
            const mark=hit.mark;
            if(!mark?.isConnected)return;
            mark.classList.add('awm-current-hit');
            const scroller=q('full'),a=mark.getBoundingClientRect(),b=scroller.getBoundingClientRect();
            scroller.scrollTop+=a.top-b.top-Math.max(0,(scroller.clientHeight-a.height)/2);
        };
        const showEntry=(identifier,index=0,focusView=true)=>{
            if(saving||mode==='insert')return;
            try{
                abortCalibration();
                const prompt=entries().find(x=>x.identifier===identifier);
                if(!prompt){entryState=null;hits=[];viewId=null;q('view').hidden=true;q('results').hidden=false;renderResults(resultScroll);return;}
                captureResultsScroll();
                viewId=identifier;marks=[];hits=[];position=0;q('full').replaceChildren();q('full').classList.remove('awm-preset-editing-content');
                const kw=activeSearchKeyword();
                const titleMarks=[],titleRecords=[],bodyMarks=[],bodyRecords=[];
                const title=el('h4','awm-preset-full-title');if(prompt.name)mmPresetHighlight(title,prompt.name,kw,titleMarks,'name',titleRecords);else title.textContent='未命名条目';
                const body=el('div','awm-preset-body');mmPresetHighlight(body,prompt.content,kw,bodyMarks,'content',bodyRecords);
                entryState={prompt,keyword:kw,fields:{name:{node:title,editing:false,marks:titleMarks,records:titleRecords},content:{node:body,editing:false,marks:bodyMarks,records:bodyRecords}}};
                if(prompt.searchGroup)q('full').append(el('p','awm-preset-result-group-label',prompt.searchGroup.name));
                q('full').append(title,body);editField(title,prompt,'name');editField(body,prompt,'content');
                q('results').hidden=true;q('view').hidden=false;
                rebuildEntryHits();
                jump(Math.min(index,Math.max(0,hits.length-1)),{focusEditor:false});if(focusView)q('full').focus({preventScroll:true});
            }catch(error){fail(error);}
        };
        const renderResults=(preservedScroll=null)=>{
            if(!alive()||!ready||saving)return;
            hostWindow.clearTimeout(timer);
            const targetScroll=typeof preservedScroll==='number'?preservedScroll:captureResultsScroll();
            try{
                abortCalibration();entryState=null;hits=[];
                const isInsert=mode==='insert';
                const text=isInsert?'':activeSearchKeyword();
                const prompts=entries(isInsert?'all':searchScope);
                viewId=null;marks=[];q('view').hidden=true;q('results').hidden=false;q('results').replaceChildren();
                const fragment=root.createDocumentFragment();let count=0,items=0,groupId,groupSection,groupSegmentEntries=[];
                const finalizeGroupSection=()=>{
                    if(!isInsert||!groupSection||!groupSegmentEntries.length)return;
                    const firstEntry=groupSegmentEntries[0];
                    const lastEntry=groupSegmentEntries[groupSegmentEntries.length-1];
                    const grp=firstEntry.searchGroup;
                    const heading=groupSection.querySelector('.awm-preset-result-group-label');
                    if(heading&&grp){
                        heading.classList.add('awm-preset-group-insertable');
                        heading.tabIndex=0;
                        heading.setAttribute('role','button');
                        heading.title='点击将所选文风插入分组「'+grp.name+'」内开头';
                        const triggerGroupHead=ev=>{
                            ev.stopPropagation();
                            insertAtTarget({
                                anchorIdentifier:firstEntry.identifier,
                                anchorTitle:firstEntry.name||firstEntry.identifier,
                                groupId:grp.id,
                                groupName:grp.name,
                                insertBefore:true,
                            });
                        };
                        heading.onclick=triggerGroupHead;
                        heading.onkeydown=ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();triggerGroupHead(ev);}};
                    }
                    if(grp){
                        groupSection.onclick=ev=>{
                            if(ev.target!==groupSection)return;
                            insertAtTarget({
                                anchorIdentifier:lastEntry.identifier,
                                anchorTitle:lastEntry.name||lastEntry.identifier,
                                groupId:grp.id,
                                groupName:grp.name,
                                insertBefore:false,
                            });
                        };
                    }
                };
                for(const prompt of prompts){
                    const group=prompt.searchGroup;
                    if(groupId!==group?.id){
                        finalizeGroupSection();
                        groupId=group?.id;groupSection=null;groupSegmentEntries=[];
                    }
                    const hits=text?mmPresetHits(prompt,text):[];if(text&&!hits.length)continue;
                    count+=hits.length;items++;
                    const isAwm=isInsert&&isStyleEntry(prompt.identifier);
                    const row=el('article','awm-preset-result'+(isAwm?' awm-preset-result-awm-style':'')+(isInsert&&lastFocusedId===prompt.identifier?' awm-preset-result-recent':'')+(isInsert?' awm-preset-insert-target':''));
                    row.dataset.entryId=prompt.identifier;
                    if(group?.id)row.dataset.groupId=group.id;
                    const head=el('div','awm-preset-result-head');
                    const name=el('button','awm-preset-entry-name');name.type='button';mmPresetHighlight(name,prompt.name||'未命名条目',text);
                    if(isInsert){
                        const doInsert=ev=>{
                            ev.stopPropagation();
                            insertAtTarget({
                                anchorIdentifier:prompt.identifier,
                                anchorTitle:prompt.name||prompt.identifier,
                                groupId:group?.id||null,
                                groupName:group?.name||'',
                                insertBefore:false,
                            });
                        };
                        name.title='点击将所选文风插入到此条目正下方'+(group?'（纳入分组「'+group.name+'」）':'');
                        name.onclick=doInsert;
                        row.onclick=ev=>{
                            if(ev.target.closest('[data-awm-preset-toggle="1"],.awm-preset-style-eject-btn,.awm-preset-style-delete-btn'))return;
                            doInsert(ev);
                        };
                    }else{
                        name.onclick=()=>showEntry(prompt.identifier);
                    }
                    head.append(name);
                    if(isInsert&&isAwm)head.append(el('span','awm-preset-style-badge','鱼板面'));
                    if(!isInsert&&text)head.append(el('span','awm-preset-hit-count',hits.length+' 处'));
                    if(isInsert&&styleBridge&&isAwm){
                        const rowActions=el('div','awm-preset-row-actions');
                        const ejectBtn=el('button','awm-preset-style-eject-btn','撤出');
                        ejectBtn.type='button';ejectBtn.dataset.rowEject=prompt.identifier;
                        ejectBtn.setAttribute('aria-label','撤出文风 '+(prompt.name||prompt.identifier));
                        ejectBtn.onclick=ev=>{ev.stopPropagation();ejectStyle(prompt.identifier);};
                        rowActions.append(ejectBtn);
                        const delBtn=el('button','awm-preset-style-delete-btn','删除');
                        delBtn.type='button';delBtn.dataset.rowDelete=prompt.identifier;
                        delBtn.setAttribute('aria-label','删除条目 '+(prompt.name||prompt.identifier));
                        delBtn.title='从当前预设删除该条目并立即保存';
                        delBtn.onclick=ev=>{ev.stopPropagation();deleteInsertedEntry(prompt.identifier);};
                        rowActions.append(delBtn);
                        head.append(rowActions);
                    }
                    {
                        const toggleBtn=el('button','awm-preset-entry-toggle');
                        toggleBtn.type='button';
                        toggleBtn.setAttribute('role','switch');
                        toggleBtn.setAttribute('data-awm-preset-toggle','1');
                        toggleBtn.dataset.entryId=String(prompt.identifier);
                        toggleBtn.setAttribute('aria-label','切换条目启用状态');
                        const thumb=el('span','awm-preset-toggle-thumb');
                        thumb.setAttribute('aria-hidden','true');
                        toggleBtn.append(thumb);
                        paintToggleVisual(toggleBtn,Boolean(prompt.searchEnabled),togglingIds.has(String(prompt.identifier)));
                        for(const evType of ['pointerdown','mousedown','dblclick']){
                            toggleBtn.addEventListener(evType,ev=>ev.stopPropagation());
                        }
                        toggleBtn.addEventListener('keydown',ev=>{
                            if(ev.key==='Enter'||ev.key===' '){ev.stopPropagation();}
                        });
                        toggleBtn.onclick=ev=>{
                            ev.preventDefault();
                            ev.stopPropagation();
                            void toggleEntryEnabled(prompt.identifier,toggleBtn);
                        };
                        head.append(toggleBtn);
                    }
                    row.append(head);
                    if(!isInsert){
                        mmPresetHitGroups(prompt,hits).forEach(({hit,index})=>{
                            const link=el('button','awm-preset-hit');link.type='button';link.setAttribute('aria-label',(hit.source==='name'?'名称':'正文')+'第 '+(index+1)+' 处命中，查看完整正文');
                            if(hit.source==='name')link.append(el('span','awm-preset-name-label','名称 · '));
                            mmPresetHighlight(link,mmPresetSnippet(prompt[hit.source],hit),text);
                            link.onclick=()=>showEntry(prompt.identifier,index);row.append(link);
                        });
                    }
                    if(group&&!groupSection){
                        groupSection=el('section','awm-preset-result-group');
                        groupSection.dataset.groupId=group.id;
                        const heading=el('h4','awm-preset-result-group-label',group.name);
                        if(group.enabled===false)heading.append(el('span','awm-preset-group-disabled','分组已关闭'));
                        if(isInsert)heading.append(el('span','awm-preset-group-insert-hint','点击插到组内'));
                        groupSection.append(heading);
                        fragment.append(groupSection);
                    }
                    if(groupSection)groupSegmentEntries.push(prompt);
                    (groupSection||fragment).append(row);
                }
                finalizeGroupSection();
                q('summary').textContent=isInsert
                    ?('插入模式 · 全部 '+items+' 个条目（点击任意条目直接在其下方插入）')
                    :(text?items+' 个条目 · '+count+' 处命中':'当前预设 · '+items+' 个条目');
                if(!items)fragment.append(el('p','awm-preset-empty',text?'没有匹配的条目。':'当前范围没有条目。'));
                q('results').append(fragment);
                syncDirtyBadge();
                restoreResultsScroll(targetScroll);
            }catch(error){fail(error);}
        };
        const setMode=nextMode=>{
            if(saving)return;
            const targetMode=nextMode==='insert'&&styleBridge?'insert':'search';
            if(targetMode===mode)return;
            const scrollKeep=captureResultsScroll();
            if(mode==='search')searchQuery=q('search').value;
            else insertQuery=q('search').value;
            mode=targetMode;
            dialog.classList.toggle('awm-preset-mode-insert',mode==='insert');
            dialog.querySelectorAll('[data-mode]').forEach(btn=>{
                const active=btn.dataset.mode===mode;
                btn.classList.toggle('active',active);
                btn.setAttribute('aria-selected',String(active));
            });
            const searchInput=q('search'),scopeSelect=q('scope');
            if(mode==='insert'){
                if(viewId!==null){viewId=null;marks=[];q('view').hidden=true;q('results').hidden=false;}
                searchInput.value=insertQuery;
                searchInput.placeholder='搜索鱼板面文风（名称或正文关键词）';
                searchInput.setAttribute('aria-label','搜索鱼板面文风名称和正文');
                scopeSelect.value=searchScope;
                scopeSelect.disabled=false;
                scopeSelect.title='切换可插入的预设条目范围';
            }else{
                searchInput.value=searchQuery;
                searchInput.placeholder='搜索名称和正文';
                searchInput.setAttribute('aria-label','搜索预设名称和正文');
                scopeSelect.value=searchScope;
                scopeSelect.disabled=false;
                scopeSelect.title='切换预设搜索范围';
                if(!drafts.size)q('save-status').textContent='';
            }
            syncDirtyBadge();
            renderStylePicker();
            renderResults(scrollKeep);
        };

        const saveAllChanges=async()=>{
            if(saving||!ready)return;
            const scrollKeep=captureResultsScroll();
            const id=viewId,name=hasPending()&&draftName?draftName:currentName();
            saving=true;
            const controls=[...dialog.querySelectorAll('button,input,select,textarea')];
            const disabled=controls.map(node=>node.disabled);controls.forEach(node=>node.disabled=true);
            try{
                const onStatus=text=>{
                    const done=text==='已保存';
                    if(mode==='insert'){
                        const btn=q('style-update');
                        if(btn)btn.textContent=done?'更新预设':'更新中…';
                    }else{
                        q('save').textContent=done?'保存':'保存中…';
                    }
                };
                if(styleBridge){
                    await styleBridge.updateActivePreset({
                        native,
                        expectedName:name,
                        drafts:new Map(drafts),
                        readLiveFields:mmPresetReadCurrentFields,
                        fetchSave:payload=>mmSettingsFetch('/api/presets/save',payload),
                        onStatus,
                    });
                }else{
                    await mmPresetSaveEntries(native,name,new Map(drafts),onStatus);
                }
                drafts.clear();presetDirty=false;draftName='';lastFocusedId='';
                q('save-status').textContent='';
                saving=false;
                syncDirtyBadge();
                renderResults(scrollKeep);
                if(id!==null&&mode==='search')showEntry(id);
                notify('已更新预设「'+name+'」','success');
            }catch(error){
                q('save-status').textContent='保存未完成：'+error.message;
                notify('更新预设失败：'+error.message,'error');
                mmLog('presetEdit','preset','failed',error.message);
            }finally{
                saving=false;
                controls.forEach((node,i)=>node.disabled=disabled[i]);
                renderStylePicker();
                syncDirtyBadge();
                if(viewId===null)restoreResultsScroll(scrollKeep);
            }
        };

        q('save').onclick=()=>saveAllChanges();
        q('style-update').onclick=()=>saveAllChanges();
        q('style-insert').onclick=()=>insertAtTarget({anchorIdentifier:'',insertBefore:false});
        q('style-category').onchange=()=>{
            selectedCategory=q('style-category').value;
            const scrollKeep=captureResultsScroll();
            renderStylePicker();
            restoreResultsScroll(scrollKeep);
        };
        const categorySelect=q('style-category');
        // Keep the existing option nodes when the picker renders the same category list.
        const categoryHtml=Object.getOwnPropertyDescriptor(hostWindow.Element.prototype,'innerHTML');
        if(categoryHtml?.get&&categoryHtml?.set){
            let lastSource=categoryHtml.get.call(categorySelect),lastMarkup=lastSource;
            Object.defineProperty(categorySelect,'innerHTML',{
                configurable:true,get:categoryHtml.get,
                set(markup){
                    if(markup===lastSource&&categoryHtml.get.call(this)===lastMarkup)return;
                    categoryHtml.set.call(this,markup);
                    lastSource=markup;lastMarkup=categoryHtml.get.call(this);
                },
            });
        }
        const replaceCategories=categorySelect.replaceChildren.bind(categorySelect);
        categorySelect.replaceChildren=(...nodes)=>{
            const next=nodes.flatMap(node=>node?.nodeType===11?[...node.childNodes]:[node]);
            if(next.length===categorySelect.childNodes.length&&next.every((node,i)=>node?.isEqualNode?.(categorySelect.childNodes[i])))return;
            replaceCategories(...nodes);
        };
        q('style-select').onchange=()=>{
            selectedStyleId=q('style-select').value;
            const insertBtn=q('style-insert');
            if(insertBtn)insertBtn.disabled=saving||!selectedStyleId;
        };
        dialog.querySelectorAll('[data-mode]').forEach(btn=>{
            btn.onclick=()=>setMode(btn.dataset.mode);
        });
        mmBindPerfSearch(q('search'),(_,queryMode)=>{
            if(!dialog.open||mode!==queryMode)return;
            if(mode!=='insert'){if(!q('search').value.trim())abortCalibration();renderResults();return;}
            const scrollKeep=captureResultsScroll();
            renderStylePicker();
            restoreResultsScroll(scrollKeep);
        },180,{
            invalidate:()=>hostWindow.clearTimeout(timer),
            prepare:value=>{
                if(mode==='insert')insertQuery=value;
                else{searchQuery=value;if(!value.trim())abortCalibration();}
                return mode;
            },
        });
        q('scope').onchange=()=>{
            searchScope=q('scope').value;
            renderResults();
        };
        q('back').onclick=()=>{abortCalibration();entryState=null;hits=[];viewId=null;marks=[];q('view').hidden=true;q('results').hidden=false;restoreResultsScroll(resultScroll);q('results').focus({preventScroll:true});};
        q('prev').onclick=()=>jump(position-1);q('next').onclick=()=>jump(position+1);
        const closeSearch=()=>{if(saving)return;restoreOnClose=dialog.contains(root.activeElement);dialog.close();};
        q('close').onclick=closeSearch;
        dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeSearch();}});
        const context=hostWindow.SillyTavern?.getContext?.(),event=context?.eventTypes?.OAI_PRESET_CHANGED_AFTER||context?.event_types?.OAI_PRESET_CHANGED_AFTER;
        const changed=()=>{
            if(!ready||!alive()||saving||(viewId!==null&&dialog.querySelector('.awm-preset-inline-editor')))return;
            const scrollKeep=captureResultsScroll();
            renderStylePicker();
            if(viewId!==null&&mode==='search')showEntry(viewId,position,false);
            else renderResults(scrollKeep);
        };
        const onPresetChanged=()=>{
            presetGen++;
            lastObservedPresetName=String(currentName()||'');
            changed();
        };
        if(event)context.eventSource?.on?.(event,onPresetChanged);
        hostWindow.addEventListener('awm-preset-styles-changed',changed);
        let editTimer=null;
        const edited=event=>{
            const target=event.target;
            if(dialog.contains(target)||!target.closest?.('#openai_settings,#completion_prompt_manager,#quick-edit-container,#completion_prompt_manager_popup'))return;
            hostWindow.clearTimeout(editTimer);editTimer=hostWindow.setTimeout(changed,100);
        };
        const handoff=event=>{
            if(!dialog.contains(event.relatedTarget))return;
            const state=mmPresetFocusState(event.target);
            if(state){focus=state;event.stopImmediatePropagation();}
        };
        for(const type of ['input','change','click'])root.addEventListener(type,edited,true);
        for(const type of ['blur','focusout'])root.addEventListener(type,handoff,true);
        dialog.addEventListener('close',()=>{
            abortCalibration();
            mirrorEl?.remove?.();mirrorEl=null;
            entryState=null;hits=[];
            hostWindow.clearTimeout(editTimer);
            hostWindow.removeEventListener('awm-preset-styles-changed',changed);
            for(const type of ['input','change','click'])root.removeEventListener(type,edited,true);
            for(const type of ['blur','focusout'])root.removeEventListener(type,handoff,true);
            hostWindow.clearTimeout(timer);
            if(event){const off=context.eventSource?.removeListener||context.eventSource?.off;off?.call(context.eventSource,event,onPresetChanged);}
            dialog.remove();marks=[];
            if(restoreOnClose&&focus?.field.isConnected)mmPresetWithoutBlur(focus,()=>{
                focus.field.focus({preventScroll:true});
                if(typeof focus.start==='number'&&typeof focus.field.setSelectionRange==='function')focus.field.setSelectionRange(focus.start,focus.end,focus.direction||'none');
                focus.field.scrollTop=focus.scrollTop;focus.field.scrollLeft=focus.scrollLeft;
            });
        },{once:true});
        mmPresetWithoutBlur(focus,()=>{dialog.show();mmToolDialogBind(dialog);{const coarse=!!hostWindow.matchMedia?.('(pointer: coarse)')?.matches;if(!coarse&&!(hostWindow.innerWidth<=600))q('search').focus({preventScroll:true});}});
        try{
            const [host,tools]=await Promise.all([mmPresetNative(),import('./vendor/selected-tools.js?v=19.0')]);
            if(!alive())return;
            native=host;readGroups=tools.getPresetPromptGroupState;
            styleBridge=tools.presetStyleBridge||hostWindow.__awmPresetStyleBridge||null;
            await mmPresetVerifySource(native,'preset-dialog-open',styleBridge);
            if(!alive())return;
            ready=true;q('save').disabled=false;
            syncPresetGen();
            if(styleBridge){
                const insertTab=dialog.querySelector('[data-mode="insert"]');
                if(insertTab)insertTab.hidden=false;
            }
            renderResults(0);
        }catch(error){
            if(!alive())return;
            fail(Error('预设搜索初始化失败，请重新打开'));
            console.warn('[鱼板面] 预设搜索分组初始化失败',error);
        }
    }
    function mmPresetSearchAttach() {
        if(!mmFeatures().search){root.getElementById('awmPresetSearchButton')?.remove();return;}
        // Use the prompt-list title row, alongside BaiBai's search when installed.
        const manager=root.getElementById('completion_prompt_manager');
        const header=manager?.querySelector('.completion_prompt_manager_list_head')
            ||manager?.querySelector('.completion_prompt_manager_header_advanced');
        const mount=header?.querySelector('.bai-bai-preset-list-head-actions,.awm-compat-preset-list-head-actions')||header?.querySelector('.prompt_manager_prompt_tokens')||header;
        const buttons=[...root.querySelectorAll('#awmPresetSearchButton')];
        const existing=buttons.find(button=>button.parentElement===mount);
        buttons.forEach(button=>{if(button!==existing)button.remove();});
        if(!header||existing)return;
        const button=root.createElement('button');button.id='awmPresetSearchButton';button.type='button';button.textContent='';
        button.title='搜索当前预设';button.setAttribute('aria-label','搜索当前预设');
        // Prevent a pointer press from blurring quick-edit before the guarded modal handoff.
        button.addEventListener('pointerdown',event=>{event.preventDefault();event.stopPropagation();});
        button.addEventListener('mousedown',event=>{event.preventDefault();event.stopPropagation();});
        for(const type of ['pointerup','mouseup','keydown','keyup'])button.addEventListener(type,event=>event.stopPropagation());
        button.onclick=event=>{event.preventDefault();event.stopPropagation();mmPresetSearchOpen();};
        button.className='menu_button interactable';
        button.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" style="display:block;pointer-events:none;flex:none"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="m15 15 6 6" stroke="currentColor" stroke-width="2.5"/></svg>';
        button.style.cssText='flex:0 0 auto;margin:0;display:inline-flex;align-items:center;justify-content:center;min-width:28px;min-height:28px';
        mount.append(button);
    }
    let mmPresetSearchObserver=null, panelObserver=null;
    function mmPresetSearchUnwatch(event) {
        if(event?.persisted)return;
        mmPresetSearchObserver?.disconnect();
        panelObserver?.disconnect();
        mmPresetSearchObserver=panelObserver=null;
        hostWindow?.removeEventListener?.('pagehide',mmPresetSearchUnwatch);
    }
    function mmPresetSearchWatch() {
        if(typeof mmPresetToggleDebugState==='function')mmPresetToggleDebugState();
        mmPresetSearchAttach();
        if(mmPresetSearchObserver)return;
        let queued=false;
        const targets='#completion_prompt_manager,.completion_prompt_manager_list_head,.completion_prompt_manager_header_advanced,#awmPresetSearchButton';
        const searchObserver=mmPresetSearchObserver=new hostWindow.MutationObserver(records=>{
            if(queued||!records.some(record=>!record.target.closest?.('#chat')&&(
                record.target.closest?.('.completion_prompt_manager_list_head')||
                [...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&
                    (node.matches(targets)||node.querySelector(targets))))))return;
            queued=true;hostWindow.queueMicrotask(()=>{queued=false;if(searchObserver===mmPresetSearchObserver)mmPresetSearchAttach();});
        });
        mmPresetSearchObserver.observe(root.body,{childList:true,subtree:true});
        let visible=false,scheduled=false;
        const checkPanel=()=>{
            const panel=root.getElementById('completion_prompt_manager');
            const now=Boolean(panel?.isConnected&&panel.getClientRects().length&&hostWindow.getComputedStyle(panel).visibility!=='hidden');
            const opened=now&&!visible;visible=now;
            if(opened)void mmPresetNative().then(native=>mmPresetVerifySource(native,'native-preset-panel-open')).catch(()=>mmLog('presetSourceCheck','preset','failed'));
        };
        panelObserver=new hostWindow.MutationObserver(records=>{
            if(scheduled||!records.some(record=>{
                const target=record.target;
                if(target.closest?.('#chat'))return false;
                if(record.type==='attributes'){
                    const panel=root.getElementById('completion_prompt_manager');
                    return target===panel||target.contains?.(panel);
                }
                return [...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&(node.id==='completion_prompt_manager'||node.querySelector?.('#completion_prompt_manager')));
            }))return;
            scheduled=true;hostWindow.queueMicrotask(()=>{scheduled=false;if(searchObserver===mmPresetSearchObserver)checkPanel();});
        });
        panelObserver.observe(root.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','hidden','open','aria-expanded']});
        hostWindow?.addEventListener?.('pagehide',mmPresetSearchUnwatch);
        checkPanel();
    }

    async function mmBackupOpen(scanEmptyOnOpen = false) {
        scanEmptyOnOpen=scanEmptyOnOpen===true;
        const existing = root.getElementById('awmChatBackupDialog');
        if (existing) { if (!existing.open) existing.showModal();if(scanEmptyOnOpen)existing.querySelector('[data-empty]')?.click(); return; }
        const dialog = root.createElement('dialog');
        dialog.id = 'awmChatBackupDialog'; dialog.className = 'awm-chat-backup-dialog';
        dialog.setAttribute('aria-labelledby', 'awmChatBackupDialogTitle');
        dialog.innerHTML = `<div class="awm-chat-backup-shell">
            <header><h3 id="awmChatBackupDialogTitle">聊天备份</h3><button type="button" data-close aria-label="关闭">×</button></header>
            <div class="awm-chat-backup-tools"><label><input type="checkbox" data-all> 全选</label><input type="search" data-search placeholder="搜索聊天内容关键词" aria-label="搜索聊天内容关键词"><button type="button" data-refresh>重新扫描</button><button type="button" data-empty>扫描空备份</button></div>
            <div class="awm-chat-backup-list" data-list></div>
            <div class="awm-chat-backup-confirm" data-confirm hidden><p data-confirm-text></p><div><button type="button" data-cancel>取消</button><button type="button" data-accept>确认删除</button></div></div>
            <footer><span data-count>已选 0 个</span><button type="button" data-remove disabled>删除所选备份</button></footer>
            <p class="awm-chat-backup-status" data-status role="status" aria-live="polite">扫描中…</p>
        </div>`;
        (root.documentElement || root.body).appendChild(dialog);
        const q = key => dialog.querySelector('[data-' + key + ']');
        let files = [], busy = false, scanSeq = 0, emptyScanning=false, readScanning=false, scanController=null;
        const picks = new Set(), cache = new Map(), pending = new Map(), searchErrors = new Map();
        let searchTimer = null, searchSeq = 0, searching = false, searchHits = [];
        const keyword = () => q('search').value.trim().toLocaleLowerCase();
        const visibleFiles = () => {
            const text = keyword();
            return !text ? files : files.filter(item => cache.get(item.name)?.searchText.includes(text));
        };
        const copyPlainText = async value => {
            try {
                if (hostWindow.navigator?.clipboard?.writeText) {
                    await hostWindow.navigator.clipboard.writeText(value);
                    return true;
                }
            } catch (_) {}
            const ta = root.createElement('textarea');
            ta.value = value;
            ta.readOnly = true;
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
            dialog.append(ta);
            try { ta.focus({ preventScroll: true }); ta.select(); return Boolean(root.execCommand?.('copy')); }
            finally { ta.remove(); }
        };
        const appendHighlighted = (container, sourceText, queryLower) => {
            if (!queryLower) { container.textContent = sourceText; return; }
            const lower = sourceText.toLocaleLowerCase();
            let pos = 0, idx;
            while ((idx = lower.indexOf(queryLower, pos)) !== -1) {
                if (idx > pos) container.append(root.createTextNode(sourceText.slice(pos, idx)));
                const mark = root.createElement('mark');
                mark.textContent = sourceText.slice(idx, idx + queryLower.length);
                container.append(mark);
                pos = idx + queryLower.length;
            }
            if (pos < sourceText.length) container.append(root.createTextNode(sourceText.slice(pos)));
        };
        const makeSnippet = (fullText, queryLower) => {
            const flat = String(fullText || '').replace(/\s+/g, ' ').trim();
            if (!queryLower) return flat.length > 160 ? flat.slice(0, 160) + '…' : flat;
            const idx = flat.toLocaleLowerCase().indexOf(queryLower);
            if (idx < 0) return flat.length > 160 ? flat.slice(0, 160) + '…' : flat;
            const start = Math.max(0, idx - 48);
            const end = Math.min(flat.length, idx + queryLower.length + 72);
            return (start > 0 ? '…' : '') + flat.slice(start, end) + (end < flat.length ? '…' : '');
        };
        const buildFullTextHits = queryLower => {
            if (!queryLower) return [];
            const dedup = new Map();
            for (const file of files) {
                const parsed = cache.get(file.name);
                if (!parsed?.entries?.length) continue;
                for (const entry of parsed.entries) {
                    if (!entry.lower.includes(queryLower) && !entry.name.toLocaleLowerCase().includes(queryLower)) continue;
                    // Deduplicate identical floor contents across multiple backups while preserving all backup sources.
                    const sig = entry.role + '\0' + entry.name + '\0' + entry.floor + '\0' + entry.text;
                    let hit = dedup.get(sig);
                    if (!hit) {
                        hit = {
                            floor: entry.floor,
                            role: entry.role,
                            name: entry.name,
                            date: entry.date,
                            text: entry.text,
                            isBranch: entry.isBranch,
                            branchIndex: entry.branchIndex,
                            sources: [],
                        };
                        dedup.set(sig, hit);
                    }
                    if (!hit.sources.some(s => s.name === file.name)) {
                        hit.sources.push({ name: file.name, time: file.time, size: file.size });
                    }
                }
            }
            return [...dedup.values()].sort((a, b) => (b.sources[0]?.time || 0) - (a.sources[0]?.time || 0) || b.floor - a.floor);
        };
        const readMessage = async item => {
            if (cache.has(item.name)) return cache.get(item.name);
            if (pending.has(item.name)) return pending.get(item.name);
            const generation = scanSeq;
            const task = (async () => {
                const response = await mmBackupFetch('/api/backups/chat/download', { name: item.name });
                const message = mmBackupParseFull(await response.text());
                if (alive() && generation === scanSeq) cache.set(item.name, message);
                return message;
            })();
            pending.set(item.name, task);
            try { return await task; }
            finally { if (pending.get(item.name) === task) pending.delete(item.name); }
        };
        const alive = () => dialog.isConnected && dialog.open;
        const status = (text, isError = null) => {
            if (!alive()) return;
            const node = q('status');
            node.textContent = text;
            const errFlag = isError !== null ? Boolean(isError) : /^(?:扫描失败|扫描未完成|删除失败|恢复未完成)/.test(String(text || ''));
            node.classList.toggle('awm-chat-backup-status-error', errFlag);
        };
        const listWithProgress = async (seq, initialText) => {
            scanController?.abort();
            const controller = new AbortController();
            scanController = controller;
            const startedAt = Date.now();
            status(initialText, false);
            const waitTicker = hostWindow.setInterval(() => {
                if (!alive() || seq !== scanSeq || controller.signal.aborted) return;
                const elapsed = Math.floor((Date.now() - startedAt) / 1000);
                if (elapsed >= 5) {
                    status('备份较多或磁盘/代理响应较慢，仍在等待酒馆返回列表（已等待 ' + elapsed + ' 秒）…', false);
                }
            }, 1000);
            try {
                return await mmBackupList({ signal: controller.signal });
            } finally {
                hostWindow.clearInterval(waitTicker);
                if (scanController === controller) scanController = null;
            }
        };
        const el = (tag, className, text) => {
            const node = root.createElement(tag); if (className) node.className = className;
            if (text !== undefined) node.textContent = text; return node;
        };
        const update = () => {
            q('count').textContent = '已选 ' + picks.size + ' 个 · 约 ' + mmBackupFormat(files.filter(x => picks.has(x.name)).reduce((a, x) => a + x.size, 0));
            const visible = visibleFiles();
            q('all').checked = visible.length > 0 && visible.every(x => picks.has(x.name));
            q('all').indeterminate = visible.some(x => picks.has(x.name)) && !q('all').checked;
            q('remove').disabled = busy || mmBackupDeleteBusy || !picks.size;
            q('all').disabled = busy; q('confirm').hidden = true;
        };
        const setBusy = value => {
            busy = value;
            dialog.querySelectorAll('button,input').forEach(node => { node.disabled = value; });
            if(emptyScanning||readScanning)q('close').disabled=false;
            if (!value) update();
        };
        const renderSearchHits = queryLower => {
            const list = q('list'); list.replaceChildren();
            if (!searchHits.length) {
                list.append(el('p', '', searching ? '正在全文检索所有楼层与历史分支…' : '没有在任何备份楼层或历史分支中匹配到该关键词。'));
                update();
                return;
            }
            const frag = root.createDocumentFragment();
            const cap = Math.min(searchHits.length, 300);
            for (let i = 0; i < cap; i++) {
                const hit = searchHits[i];
                const row = el('article', 'awm-chat-backup-row awm-backup-search-hit');
                const head = el('div', 'awm-chat-backup-line');
                const toggle = el('button', 'awm-chat-backup-toggle'); toggle.type = 'button'; toggle.setAttribute('aria-expanded', 'false');
                const roleLabel = hit.role === 'user' ? 'User' : hit.role === 'system' ? 'System' : 'Char';
                const floorTag = '第 ' + hit.floor + ' 楼' + (hit.isBranch ? ' · 重 R 分支 #' + (hit.branchIndex + 1) : '');
                const title = el('span', 'awm-chat-backup-name', floorTag + ' · [' + roleLabel + '] ' + (hit.name || '未署名'));
                const srcSummary = hit.sources.length > 1
                    ? hit.sources[0].name + ' 等 ' + hit.sources.length + ' 份备份'
                    : hit.sources[0].name;
                const info = el('span', 'awm-chat-backup-info', srcSummary + (hit.date ? ' · ' + hit.date : ''));
                const sign = el('span', 'awm-chat-backup-sign', '+'); sign.setAttribute('aria-hidden', 'true');
                toggle.append(title, info, sign);
                const copyBtn = el('button', 'awm-chat-backup-restore', '复制原文'); copyBtn.type = 'button';
                copyBtn.onclick = async () => {
                    const ok = await copyPlainText(hit.text);
                    status(ok ? '已复制第 ' + hit.floor + ' 楼完整原文' : '复制失败，请展开后手动复制');
                    mmLog('backupView', 'copy-hit', ok ? 'completed' : 'failed', '', undefined, { floor: hit.floor, length: hit.text.length });
                };
                head.append(toggle, copyBtn);
                const snippetBox = el('p', 'awm-backup-hit-snippet');
                appendHighlighted(snippetBox, makeSnippet(hit.text, queryLower), queryLower);
                const detail = el('div', 'awm-chat-backup-detail'); detail.hidden = true;
                toggle.onclick = () => {
                    const open = detail.hidden;
                    detail.hidden = !open;
                    toggle.setAttribute('aria-expanded', String(open));
                    sign.textContent = open ? '−' : '+';
                    if (open && !detail.childElementCount) {
                        detail.append(el('small', '', '来源备份（' + hit.sources.length + ' 份）：' + hit.sources.map(s => s.name).join('、')));
                        const fullPre = el('p', 'awm-backup-hit-full');
                        fullPre.style.whiteSpace = 'pre-wrap';
                        appendHighlighted(fullPre, hit.text, queryLower);
                        detail.append(fullPre);
                        mmLog('backupView', 'open-hit', 'completed', '', undefined, { floor: hit.floor, sources: hit.sources.length });
                    }
                };
                row.append(head, snippetBox, detail);
                frag.append(row);
            }
            if (searchHits.length > cap) {
                frag.append(el('p', '', '已展示前 ' + cap + ' 条去重命中结果（共 ' + searchHits.length + ' 条），可输入更精确关键词缩小范围。'));
            }
            list.append(frag);
            update();
        };
        const render = () => {
            const queryLower = keyword();
            if (queryLower) { renderSearchHits(queryLower); return; }
            const list = q('list'); list.replaceChildren();
            if (!files.length) list.append(el('p', '', '没有聊天备份。'));
            for (const item of files) {
                const row = el('article', 'awm-chat-backup-row'), line = el('div', 'awm-chat-backup-line');
                const check = el('input'); check.type = 'checkbox'; check.checked = picks.has(item.name);
                check.setAttribute('aria-label', '选择 ' + item.name);
                check.onchange = () => { check.checked ? picks.add(item.name) : picks.delete(item.name); update(); };
                const toggle = el('button', 'awm-chat-backup-toggle'); toggle.type = 'button'; toggle.setAttribute('aria-expanded', 'false');
                const title = el('span', 'awm-chat-backup-name', item.name);
                const info = el('span', 'awm-chat-backup-info', (item.time ? new Date(item.time).toLocaleString() : '日期未知') + ' · 约 ' + mmBackupFormat(item.size));
                const sign = el('span', 'awm-chat-backup-sign', '+'); sign.setAttribute('aria-hidden', 'true');
                toggle.append(title, info, sign); line.append(check, toggle);
                const restore=el('button','awm-chat-backup-restore','恢复为聊天');restore.type='button';restore.setAttribute('aria-label','恢复备份 '+item.name);
                restore.onclick=async()=>{
                    if(busy)return;setBusy(true);status('正在读取备份…');
                    try{
                        if(typeof hostWindow.__awmBackupRestore!=='function')await import('./vendor/selected-tools.js?v=19.0');
                        if(typeof hostWindow.__awmBackupRestore!=='function')throw Error('备份恢复尚未加载，请重试');
                        const result=await hostWindow.__awmBackupRestore({name:item.name,parentDialog:dialog,readText:async()=>await(await mmBackupFetch('/api/backups/chat/download',{name:item.name})).text()});
                        if(result)status('已恢复为聊天文件：'+(result.name||result.fileName||'新聊天')+'。原备份保留。');else status('已取消恢复');
                    }catch(error){status('恢复未完成：'+error.message);}finally{if(alive())setBusy(false);}
                };
                line.append(restore);
                const detail = el('div', 'awm-chat-backup-detail'); detail.hidden = true;
                let reading = false;
                toggle.onclick = async () => {
                    if (reading || busy) return;
                    if (!detail.hidden) { detail.hidden = true; toggle.setAttribute('aria-expanded', 'false'); sign.textContent = '+'; return; }
                    detail.hidden = false; toggle.setAttribute('aria-expanded', 'true'); sign.textContent = '−';
                    reading = true; toggle.disabled = true; detail.textContent = '…';
                    mmLog('backupPreview', 'chat', 'clicked');
                    try {
                        const message = await readMessage(item);
                        if (!alive() || !row.isConnected) return;
                        detail.replaceChildren();
                        detail.append(el('small', '', '共 ' + message.count + ' 条消息 · ' + (message.emptyLast ? '最后一条为空，显示上一条有正文的消息' : '最后一条消息')));
                        detail.append(el('div', 'awm-chat-backup-speaker', message.name + (message.date ? ' · ' + message.date : '')));
                        const body = el('p', '', message.text);
                        body.style.whiteSpace = 'pre-wrap';
                        detail.append(body);
                        const copyLatest = el('button', 'awm-chat-backup-restore', '复制原文'); copyLatest.type = 'button';
                        copyLatest.onclick = async () => {
                            const ok = await copyPlainText(message.text);
                            status(ok ? '已复制该条消息原文' : '复制失败');
                        };
                        detail.append(copyLatest);
                        mmLog('backupPreview', 'chat', 'completed', '', undefined, { messageCount: message.count, emptyLast: message.emptyLast });
                    } catch (error) {
                        if (alive() && row.isConnected) detail.textContent = '读取失败：' + error.message + '。收起后可重试。';
                        mmLog('backupPreview', 'chat', 'failed', error);
                    } finally { reading = false; if (alive() && row.isConnected) toggle.disabled = busy; }
                };
                row.append(line, detail); list.append(row);
            }
            update();
        };
        const searchContents = async () => {
            const seq = ++searchSeq, text = keyword(), began = Date.now();
            searching = !!text; searchErrors.clear();
            searchHits = text ? buildFullTextHits(text) : [];
            render();
            if (!text) { status('共 ' + files.length + ' 个聊天备份。支持全楼层与历史重 R 关键词搜索；查看与搜索均为只读。'); return; }
            const targets = files.slice(); let cursor = 0, completed = 0, lastRenderAt = 0;
            const current = () => alive() && seq === searchSeq;
            const report = (forceRender = false) => {
                if (!current()) return;
                const now = Date.now();
                if (forceRender || now - lastRenderAt >= 280) {
                    lastRenderAt = now;
                    searchHits = buildFullTextHits(text);
                    render();
                }
                status('全文检索中：已扫描 ' + completed + ' / ' + targets.length + ' 份备份 · 命中 ' + searchHits.length + ' 条去重楼层/分支' + (searchErrors.size ? ' · 失败 ' + searchErrors.size + ' 份' : ''));
            };
            report(true);
            const worker = async () => {
                while (current() && cursor < targets.length) {
                    const item = targets[cursor++];
                    try { await readMessage(item); }
                    catch (error) { if (current()) searchErrors.set(item.name, error.message); }
                    if (!current()) return;
                    completed++;
                    report(false);
                    // Yield briefly every 4 files so large backup sets never freeze UI interactions.
                    if (completed % 4 === 0) await new Promise(r => hostWindow.setTimeout(r, 0));
                }
            };
            await Promise.all(Array.from({ length: Math.min(3, Math.max(1, targets.length)) }, worker));
            if (!current()) return;
            searching = false;
            searchHits = buildFullTextHits(text);
            render();
            const elapsedMs = Date.now() - began;
            status('全文检索完成（' + (elapsedMs / 1000).toFixed(1) + 's）· 扫描 ' + targets.length + ' 份备份 · 命中 ' + searchHits.length + ' 条（已跨备份去重并保留来源）' + (searchErrors.size ? '；' + searchErrors.size + ' 份读取失败，可点击重新扫描重试。' : '。'));
            mmLog('backupFullTextSearch', 'chat', searchErrors.size ? 'partial' : 'completed', '', began, { totalFiles: targets.length, hits: searchHits.length, failed: searchErrors.size });
        };
        const scan = async () => {
            if (busy) return;
            const seq = ++scanSeq; ++searchSeq; hostWindow.clearTimeout(searchTimer); searching = false; readScanning = true; setBusy(true);
            try {
                const next = await listWithProgress(seq, '正在读取聊天备份列表…');
                if (!alive() || seq !== scanSeq) return;
                files = next; picks.clear(); cache.clear(); pending.clear(); searchErrors.clear(); render();
                status('共 ' + files.length + ' 个聊天备份。点击一行展开消息；删除仅影响备份副本。', false);
                mmLog('backupBrowser', 'chat', 'listed', '', undefined, { count: files.length });
            } catch (error) {
                if (error?.mmCanceled || !alive() || seq !== scanSeq) return;
                const hint = error?.mmTimeout
                    ? '。可能是备份数量较多、磁盘较慢或反代超时偏短，可点击「重新扫描」重试。'
                    : '。可点击「重新扫描」重试。';
                status('扫描失败：' + error.message + hint, true);
                mmLog('backupBrowser', 'chat', 'failed', error);
            } finally {
                readScanning = false;
                if (alive() && seq === scanSeq) { setBusy(false); if (keyword()) await searchContents(); }
            }
        };
        const scanEmpty=async()=>{
            if(busy)return;
            const seq=++scanSeq;++searchSeq;hostWindow.clearTimeout(searchTimer);searching=false;emptyScanning=true;
            q('search').value='';picks.clear();cache.clear();searchErrors.clear();setBusy(true);
            let checked=0,failed=0;
            try{
                const next=await listWithProgress(seq,'正在读取备份列表以扫描空备份…');if(!alive()||seq!==scanSeq)return;files=next;
                for(const item of files){
                    if(!alive()||seq!==scanSeq)return;
                    try{const response=await mmBackupFetch('/api/backups/chat/download',{name:item.name});const message=mmBackupLastMessage(await response.text());if(!alive()||seq!==scanSeq)return;if(message.emptyConfirmed)picks.add(item.name);}
                    catch(_){failed++;}
                    checked++;status('扫描空备份：'+checked+' / '+files.length+' · 找到 '+picks.size+' 个',false);
                }
                render();status((picks.size?'已选中全部 '+picks.size+' 个空备份，可自行取消勾选或删除。':'未发现空备份。')+(failed?' '+failed+' 个读取失败，未选中。':''),false);
            }catch(error){
                if(error?.mmCanceled||!alive()||seq!==scanSeq)return;
                const hint=error?.mmTimeout?'。可点击「扫描空备份」或「重新扫描」重试。':'';
                status('扫描未完成：'+error.message+hint,true);
            }
            finally{emptyScanning=false;if(alive()&&seq===scanSeq){render();setBusy(false);}}
        };
        q('empty').onclick=scanEmpty;
        q('refresh').onclick = scan;
        mmBindPerfSearch(q('search'),()=>{
            if(!alive())return;
            searching=!!keyword();render();
            status(searching ? '正在搜索聊天内容…' : '共 ' + files.length + ' 个聊天备份。');
            void searchContents();
        },240,{invalidate:()=>{++searchSeq;hostWindow.clearTimeout(searchTimer);}});
        q('all').onchange = () => { const checked = q('all').checked; visibleFiles().forEach(x => checked ? picks.add(x.name) : picks.delete(x.name)); render(); };
        q('remove').onclick = () => {
            q('confirm-text').textContent = '删除所选的 ' + picks.size + ' 个聊天备份？原始聊天记录保留。'; q('confirm').hidden = false;
        };
        q('cancel').onclick = () => { q('confirm').hidden = true; };
        q('accept').onclick = async () => {
            if (busy || !picks.size) return;
            if (mmBackupDeleteBusy) { status('另一项删除任务正在执行，请稍后再试；查看与搜索不受影响。'); return; }
            const names = [...picks]; let deleted = 0, failed = 0;
            mmBackupDeleteBusy = true; mmBackupSetBusy(true, 'clean'); setBusy(true); q('confirm').hidden = true;
            q('accept').textContent = '…'; status('核对备份列表…');
            mmLog('backupManualDelete', 'chat', 'clicked', '', undefined, { selected: names.length });
            try {
                const current = new Set((await mmBackupList()).map(x => x.name));
                for (const name of names) {
                    if (!current.has(name)) { files = files.filter(x => x.name !== name); picks.delete(name); continue; }
                    try { await mmSettingsFetch('/api/backups/chat/delete', { name }); deleted++; files = files.filter(x => x.name !== name); picks.delete(name); cache.delete(name); }
                    catch (error) { failed++; mmLog('backupManualDelete', 'chat', 'file-failed', error); }
                    status('已处理 ' + (deleted + failed) + ' / ' + names.length + ' 个…');
                }
                if (deleted) hostWindow.dispatchEvent(new Event('awm-chat-backups-changed'));
                if (alive()) { render(); status('已删除 ' + deleted + ' 个备份' + (failed ? '；失败 ' + failed + ' 个，保留勾选以便重试。' : '。原始聊天记录保留。')); }
                mmLog('backupManualDelete', 'chat', failed ? 'partial' : 'completed', '', undefined, { deleted, failed });
            } catch (error) { status('删除失败：' + error.message); mmLog('backupManualDelete', 'chat', 'failed', error); }
            finally { mmBackupDeleteBusy = false; mmBackupSetBusy(false); if (alive()) { q('accept').textContent = '确认删除'; setBusy(false); } }
        };
        const close = () => { if (!busy||emptyScanning||readScanning) dialog.close(); };
        q('close').onclick = close;
        dialog.addEventListener('cancel', event => { if (busy&&!emptyScanning&&!readScanning) event.preventDefault(); });
        dialog.addEventListener('close', () => { scanSeq++; searchSeq++; scanController?.abort(); scanController = null; hostWindow.clearTimeout(searchTimer); cache.clear(); pending.clear(); searchErrors.clear(); picks.clear(); dialog.remove(); }, { once: true });
        dialog.showModal(); mmToolDialogBind(dialog);if(scanEmptyOnOpen)await scanEmpty();else await scan();
    }

    function mmBackupSaveStatus(text){const node=root.getElementById('awmBackupSaveStatus');if(node)node.textContent=text;}
    async function mmBackupBind(main) {
        const section = main.querySelector('#awmBackupSection');
        if (!section) return;
        section.querySelector('#awmBackupManual').onclick=()=>mmBackupOpen();
        section.querySelector('#awmBackupEmpty').onclick=()=>mmBackupOpen(true);
        const q = id => section.querySelector('#' + id), settings = mmBackupSettings();
        mmLog('backupPreferences', 'settings', 'restored', '', undefined, { retention: settings.retention, schedule: settings.schedule });
        q('awmBackupRetention').value = settings.retention;
        q('awmBackupSchedule').value = settings.schedule;
        q('awmBackupDailyTime').value = settings.dailyTime;
        q('awmBackupWeeklyDay').value = settings.weeklyDay;
        q('awmBackupWeeklyTime').value = settings.weeklyTime;
        const sync = () => {
            const mode = q('awmBackupSchedule').value;
            q('awmBackupDaily').hidden = mode !== 'daily';
            q('awmBackupWeekly').hidden = mode !== 'weekly';
        };
        let saveSequence=0;
        ['awmBackupRetention', 'awmBackupSchedule', 'awmBackupDailyTime', 'awmBackupWeeklyDay', 'awmBackupWeeklyTime'].forEach(id => {
            const persist = async () => {
                mmLog('backupPreferences', 'settings', 'changed', '', undefined, { field: id, value: q(id).value });
                const sequence=++saveSequence;sync();mmBackupSaveStatus('…');
                try {
                    await mmBackupPersist({ ...(id==='awmBackupRetention'?{enabled:q('awmBackupRetention').value!=='off'}:{}), retention: q('awmBackupRetention').value, schedule: q('awmBackupSchedule').value, dailyTime: q('awmBackupDailyTime').value || '04:00', weeklyDay: q('awmBackupWeeklyDay').value, weeklyTime: q('awmBackupWeeklyTime').value || '04:00' });
                    if(sequence!==saveSequence)return;
                    mmBackupPending=null;mmBackupSchedule();mmBackupSyncToggle();mmBackupStatus(mmBackupIdleStatus());mmBackupSaveStatus('设置已保存');
                } catch (error) { if(sequence===saveSequence){mmBackupSaveStatus('保存失败');mmBackupStatus('设置保存失败：'+error.message);}mmLog('backupPreferences','settings','failed',error); }
            };
            q(id).onchange = persist;

        });
        q('awmBackupManual').onclick = ()=>mmBackupOpen();
        q('awmBackupScan').onclick = ()=>mmBackupRun('scan', false);
        q('awmBackupClean').onclick = ()=>mmBackupRun('clean', false);
        sync(); mmBackupSyncToggle(); mmBackupSetBusy(mmBackupBusyState());
        if(mmBackupScanProgress) mmBackupStatus(mmBackupScanProgress + (mmBackupLastScan ? '（上次：待清理 ' + mmBackupLastScan.files.length + ' 个）' : ''));
        else if(!mmBackupBusyState()) mmBackupStatus(mmBackupReadError?'清理设置暂未读到，重新打开设置可重试':mmBackupIdleStatus());
        try{
            await mmBackupReadPreferences();
            if(!section.isConnected||saveSequence)return;
            const loaded=mmBackupSettings();
            q('awmBackupRetention').value=loaded.retention;
            q('awmBackupSchedule').value=loaded.schedule;
            q('awmBackupDailyTime').value=loaded.dailyTime;
            q('awmBackupWeeklyDay').value=loaded.weeklyDay;
            q('awmBackupWeeklyTime').value=loaded.weeklyTime;
            sync();mmBackupSyncToggle();if(!mmBackupBusyState()&&!mmBackupScanProgress)mmBackupStatus(mmBackupIdleStatus());
        }catch(error){if(!saveSequence){mmBackupStatus('清理设置暂未读到，清理未启动；重新打开设置可重试');mmLog('backupPreferences','settings','failed',error.message);}}
    }
    hostWindow.addEventListener('pagehide', () => { mmBackupStopped = true; hostWindow.clearTimeout(mmBackupTimer); mmBackupConfirmResolve?.(false); });
    // END V9.7 isolated backup cleaner.

    const MM_FEATURE_KEY='鲜虾鱼板面.features.v1';
    function mmFeatures() {
        try {
            const account=hostWindow.SillyTavern?.getContext?.()?.accountStorage;
            const stored=JSON.parse(account?.getItem?.(MM_FEATURE_KEY)||hostWindow.localStorage.getItem(MM_FEATURE_KEY)||'{}');
            return {editor:true,styles:true,search:true,inlineEdit:true,...stored};
        } catch (_) { return {editor:true,styles:true,search:true,inlineEdit:true}; }
    }
    function mmPageEnabled(page) {
        const flags=mmFeatures();return page==='mianmian'?flags.editor:page==='styles'?flags.styles:true;
    }
    function mmFeatureApply() {
        awmSyncNav();
        const panel=root.getElementById(PANEL_ID);
        if(panel&&panel.style.display!=='none'&&!mmPageEnabled(awmCurrentPage))render('settings');
        if(!mmFeatures().search)root.getElementById('awmPresetSearchDialog')?.close();
        mmPresetSearchAttach();
        mmSyncInlineSettings();
        hostWindow.__awmInlineFeatureSync?.();
    }
    function mmFeatureSet(key,enabled) {
        if(mmWriteLocked()||mmRuntime.loadWaiters.char||mmRuntime.loadWaiters.user)throw Error('请等待当前操作完成');
        if((key==='inlineEdit'&&!enabled||key==='inlineSaveMode')&&hostWindow.__awmInlineHasPending?.()){
            mmLog('inlineEdit','settings','blocked');
            throw Error('请先完成保存或撤销正文修改');
        }
        const value=JSON.stringify({...mmFeatures(),[key]:key==='inlineSaveMode'?(enabled==='batch'?'batch':'each'):!!enabled});
        const ctx=hostWindow.SillyTavern?.getContext?.();
        if(ctx?.accountStorage?.setItem){mmOwnedStorage(ctx.accountStorage,MM_FEATURE_KEY,value);ctx.saveSettingsDebounced?.();}
        else hostWindow.localStorage.setItem(MM_FEATURE_KEY,value);
        mmFeatureApply();
        hostWindow.__awmBindExtraToolsSettings?.();
    }
    function mmSyncInlineSettings(){
        const {inlineEdit,inlineSaveMode}=mmFeatures();
        for(const input of root.querySelectorAll('[data-awm-inline-edit]'))input.checked=inlineEdit;
        for(const mode of root.querySelectorAll('[data-awm-inline-mode]')){
            mode.value=inlineSaveMode==='batch'?'batch':'each';
            mode.disabled=!inlineEdit;
        }
    }
    function bindInlineSettings(main){
        const input=main.querySelector('[data-awm-inline-edit]'),mode=main.querySelector('[data-awm-inline-mode]');
        const change=(key,value)=>{
            try{mmFeatureSet(key,value);}
            catch(error){mmSyncInlineSettings();toast(error.message,'warning');}
        };
        if(input)input.onchange=()=>change('inlineEdit',input.checked);
        if(mode)mode.onchange=()=>change('inlineSaveMode',mode.value);
        mmSyncInlineSettings();
    }

    // 两个快捷入口仅保留在扩展设置抽屉内，主面板不再重复镜像。
    let mmQuickObserver;
    function mmSyncQuickEntries(){
        const source=root.getElementById('awmQuickEntries');
        if(!source)return;
        const buttons=[...source.querySelectorAll(':scope > button')].filter(b=>
            !b.hidden&&b.getAttribute('aria-hidden')!=='true'&&hostWindow.getComputedStyle(b).display!=='none'&&b.style.visibility!=='hidden');
        source.dataset.visibleCount=String(buttons.length);
        if(source.parentElement)source.parentElement.hidden=!buttons.length;
    }
    function mmObserveQuickEntries(main){
        mmQuickObserver?.disconnect();
        const grid=main.querySelector('#awmQuickEntries');
        if(!grid)return;
        mmQuickObserver=new hostWindow.MutationObserver(mmSyncQuickEntries);
        mmQuickObserver.observe(grid,{childList:true,subtree:true,characterData:true,attributes:true,
            attributeFilter:['hidden','style','class','disabled','aria-hidden','title']});
        mmSyncQuickEntries();
    }
    function bindExtensionSettings(main) {
        mmFeatureLayoutBind(main);
        for(const [id,key] of [['awmEditorEnabled','editor'],['awmStylesEnabled','styles'],['awmSearchEnabled','search']]) {
            const input=main.querySelector('#'+id);if(!input)continue;input.checked=mmFeatures()[key];
            input.onchange=()=>{try{mmFeatureSet(key,input.checked);}catch(error){input.checked=mmFeatures()[key];toast(error.message,'warning');}};
        }
        bindInlineSettings(main);
        mmObserveQuickEntries(main);
        const launcherToggle=main.querySelector('#awmLauncherVisible');
        launcherToggle.checked=mmLauncherVisible();
        launcherToggle.onchange=()=>{try{mmSetLauncherVisible(launcherToggle.checked);}catch(error){launcherToggle.checked=mmLauncherVisible();toast(error.message,'warning');}};
        const launcherSize=main.querySelector('#awmLauncherSize');
        launcherSize.value=hostWindow.localStorage.getItem(MM_LAUNCHER_KEY+'.size')||'56';
        main.querySelector('#awmLauncherSizeValue').textContent=launcherSize.value+'px';
        launcherSize.oninput=()=>{main.querySelector('#awmLauncherSizeValue').textContent=mmLauncherSize(launcherSize.value)+'px';};
        main.querySelector('#awmResetLauncher').onclick=()=>{
            hostWindow.localStorage.removeItem(MM_LAUNCHER_KEY+'.position');
            const button=root.getElementById('awm-launcher-v54');
            if(button){button.style.left=button.style.top='';button.style.right='18px';button.style.bottom='95px';}
            mmSetLauncherVisible(true);launcherToggle.checked=true;
        };
        const toggle=main.querySelector('#awmBackupEnabled');toggle.disabled=false;
        mmBackupWaitReady().then(()=>mmBackupReadPreferences()).then(()=>{toggle.disabled=false;mmBackupSyncToggle();if(!mmBackupBusyState()&&!mmBackupScanProgress)mmBackupStatus(mmBackupIdleStatus());}).catch(error=>{mmBackupStatus('清理设置暂未读到，清理未启动；重新打开设置可重试');mmLog('backupPreferences','settings','failed',error.message);});
        toggle.onchange=async()=>{
            const previous=mmBackupSettings();toggle.disabled=true;
            const enabled=toggle.checked;
            hostWindow.clearTimeout(mmBackupTimer);
            try {
                await mmBackupPersist({enabled,retention:enabled&&previous.retention==='off'?'7d':previous.retention});
                mmBackupSchedule();mmBackupStatus(mmBackupIdleStatus());
                const select=root.getElementById('awmBackupRetention');if(select)select.value=mmBackupSettings().retention;
            } catch(error){mmBackupStatus('设置保存失败：'+error.message);}
            finally{toggle.disabled=false;mmBackupSyncToggle();}
        };
        mmFeatureApply();
        hostWindow.__awmBindExtraToolsSettings?.();
    }
    function mmBackupSyncToggle() {
        const toggle=root.getElementById('awmBackupEnabled'),prefs=mmBackupSettings();
        if(toggle)toggle.checked=prefs.enabled!==false&&prefs.retention!=='off';
    }
    function bindDataSettings(main) {
        main.querySelector('#awmStorageMode').value=mmStorageMode();
        main.querySelector('#awmExportMmLog').onclick = mmExportDiagnostics;
        main.querySelector('#awmClearMmLog').onclick = () => { mmDiagnostics.length = 0; mmPersistDiagnostics();toast('诊断日志已清空', 'success'); };
        main.querySelector('#awmImportData').onclick = importAllData;
        main.querySelector('#awmExportData').onclick = exportAllData;
        main.querySelector('#awmStorageMode').onchange = async e => {
            const previous = mmStorageMode();
            try { await mmSwitchStorage(e.target.value); }
            catch (err) { e.target.value = previous; toast('切换失败：' + err.message, 'error'); }
        };

        main.querySelector('#awmClearTavernData').onclick=()=>{
            if(mmStorageMode() === 'tavern' && !canUseTavernStorage()) return toast('当前没有可用的酒馆持久化接口','warning');
            const ok=mmStorageMode() === 'browser' ? (hostWindow.localStorage.removeItem(MM_LOCAL_KEY), true) : clearTavernData();
            if(!ok) return toast('清除失败','error');
            runtimeData=clone(DEFAULT);
            tavernDataReady=true;
            toast('已清除鲜虾鱼板面数据','success');
            if(root.getElementById(PANEL_ID)?.style.display !== 'none') render('styles');
        };
    }

    // 11. 文档解析 / 文风块 / 数据导入导出
    // ============================================================
    function extractAuthor(text) {
        const src = String(text || '').replace(/\r\n?/g, '\n');

        // 先抓明确的作者字段。
        const explicit = [
            /(?:^|\n)\s*(?:作者|作\s*者)\s*[:：=＝\-—]\s*["“”\'‘’]?([^\n\r"“”\'‘’<>]+?)["“”\'‘’]?\s*$/im,
            /(?:^|\n)\s*(?:author|written\s+by|created\s+by)\s*[:：=＝\-—]?\s*["“”\'‘’]?([^\n\r"“”\'‘’<>]+?)["“”\'‘’]?\s*$/im,
            /<author>\s*([^<\n]+?)\s*<\/author>/i,
            /\[(?:author|作者)\]\s*[:：=＝\-—]?\s*([^\n]+)/i,
            /(?:^|\n)\s*(?:by|作者为|作者是|作家为|作家是)\s*[:：=＝\-—]?\s*["“”\'‘’]?([^\n\r"“”\'‘’<>]+?)["“”\'‘’]?\s*$/im
        ];
        for (const re of explicit) {
            const m = src.match(re);
            if (m?.[1]) return cleanAuthor(m[1]);
        }

        // 没有“作者：”时，从文档前部寻找“人名 + 作者/作品/文风”等明确上下文。
        const head = src.split('\n').slice(0, 40).join('\n');
        const contextual = [
            /([\u4e00-\u9fff]{2,4})\s*[（(\[]\s*(?:作者|作家|原作者)\s*[）)\]]/i,
            /(?:作者|作家|原作者)\s*[：: ]\s*([\u4e00-\u9fff]{2,4})/i,
            /([\u4e00-\u9fff]{2,4})\s*(?:的)?\s*(?:文风|写作风格|写法|笔法)/i,
            /(?:文风|写作风格|写法|笔法)\s*(?:参考|模仿|仿照|取自|来自)\s*([\u4e00-\u9fff]{2,4})/i,
            /(?:style|writing style)\s*(?:of|by)\s*([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,3})/i,
            /([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){1,3})\s*[（(]\s*(?:author|writer)\s*[）)]/i
        ];
        for (const re of contextual) {
            const m = head.match(re);
            if (m?.[1]) return cleanAuthor(m[1]);
        }

        // 最后仅在“作者/作家/author”附近抓人名，避免从正文随便抽一个名字。
        const nearby = [
            /(?:作者|作家|原作者|author|writer)[^\n]{0,30}?([\u4e00-\u9fff]{2,4})/i,
            /([\u4e00-\u9fff]{2,4})[^\n]{0,30}?(?:作者|作家|原作者)/i
        ];
        for (const re of nearby) {
            const m = src.match(re);
            if (m?.[1]) return cleanAuthor(m[1]);
        }

        return '';
    }

    function cleanAuthor(value) {
        return String(value || '')
            .replace(/^[\s:：=＝\-—,，、]+|[\s\"“”'‘’<>]+$/g, '')
            .replace(/^(?:作者|作家|原作者)\s*[:：=＝]?\s*/i, '')
            .trim();
    }

    function parseStyleBlocks(text) {
        const src = String(text || '').replace(/\r\n?/g, '\n');
        const re = /<writing_style:([^>\n]+)>\s*([\s\S]*?)\s*<\/writing_style:\1>/gi;
        const blocks = [];
        let m;
        while ((m = re.exec(src))) {
            blocks.push({ name: m[1].trim(), content: m[2].replace(/^\n+|\n+$/g, '') });
        }
        return blocks.length ? blocks : [{ name: '', content: src }];
    }

    // ============================================================
    // 文档读取：TXT / DOCX / DOC / PDF
    // 不加载外部网络解析器。
    // DOCX：直接读取 ZIP 内的 word/document.xml。
    // PDF：使用酒馆页面已经加载的 PDF.js。
    // ============================================================
    // ============================================================
    // 文档读取：TXT / DOCX / DOC / PDF / JSON
    // 优先使用酒馆自己随前端提供的库：
    //   /lib/jszip.min.js  -> DOCX
    //   /lib/pdf.mjs       -> PDF
    // 不依赖 esm.sh / jsDelivr，也不要求 window.JSZip / window.pdfjsLib
    // ============================================================
    let mammothPromise=null;
    function getBaseUrl(){return new URL('.',hostWindow.location.href).href;}
    async function ensureMammoth(){
        if(hostWindow.mammoth?.extractRawText)return hostWindow.mammoth;
        if(mammothPromise)return mammothPromise;
        mammothPromise=(async()=>{
            const script=AWM_SCRIPT_URL||[...root.scripts].map(s=>s.src).find(src=>/\/(?:鲜虾鱼板面|mianmian|mianmianmianmianmian)\/index\.js(?:\?|$)/.test(decodeURI(src)));
            if(!script)throw Error('无法确定鱼板面安装目录，请刷新酒馆后重试');
            const url=new URL('vendor/mammoth.browser.js',script).href;
            await new Promise((resolve,reject)=>{
                const node=root.createElement('script');let timer;
                const finish=error=>{hostWindow.clearTimeout(timer);node.onload=node.onerror=null;if(error){node.remove();reject(error);}else resolve();};
                node.src=url;node.onload=()=>finish(hostWindow.mammoth?.extractRawText?null:Error('DOCX 解析器未正确初始化'));
                node.onerror=()=>finish(Error('无法加载 DOCX 解析器，请确认更新时包含 vendor 文件夹'));
                timer=hostWindow.setTimeout(()=>finish(Error('DOCX 解析器加载超时，请重试')),15000);
                (root.head||root.documentElement).appendChild(node);
            });
            return hostWindow.mammoth;
        })();
        try{return await mammothPromise;}catch(error){mammothPromise=null;throw error;}
    }
    async function readDocx(file){
        const mammoth=await ensureMammoth();
        const result=await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()});
        if(!result.value.trim())throw Error('DOCX 未提取到文字，请确认文档正文不是图片');
        return result.value;
    }
    function awmPdfPageText(items){
        const lines=[];let line=null;
        for(const item of items){
            if(typeof item.str!=='string'||!item.transform)continue;
            const x=item.transform[4],y=item.transform[5],height=Math.max(1,Math.abs(item.height)||Math.hypot(item.transform[2],item.transform[3])||12);
            if(!line||Math.abs(line.y-y)>Math.max(2,height*.3)){
                line={y,height,x,parts:[]};lines.push(line);
            }
            line.parts.push({...item,x,height});line.height=Math.max(line.height,height);
            if(item.hasEOL)line=null;
        }
        if(!lines.length)return '';
        const margin=Math.min(...lines.filter(l=>l.parts.some(p=>p.str.trim())).map(l=>l.x));
        const output=[];let previous=null;
        for(const row of lines){
            let text='',end=null,last='';
            for(const part of row.parts){
                if(/^\s+$/.test(part.str)&&part.width<part.height*.12)continue;
                const value=part.str.replace(/[\u2f00-\u2fdf]/g,c=>c.normalize('NFKC')).replace(/[⻛⻓⻆]/g,c=>({'⻛':'风','⻓':'长','⻆':'角'})[c]);
                const gap=end===null?0:part.x-end;
                // Preserve actual spaces; infer a missing word gap only from geometry.
                if(text&&value&&!/\s$/.test(text)&&!/^\s/.test(value)){
                    const cjk=/[\u2e80-\u9fff\uf900-\ufaff]/;
                    const threshold=cjk.test(last.slice(-1))&&cjk.test(value[0])?part.height*.65:part.height*.18;
                    if(gap>threshold)text+=' '.repeat(Math.min(8,Math.max(1,Math.round(gap/(part.height*.28)))));
                }
                text+=value;last=value||last;end=part.x+(part.width||0);
            }
            if(!text.trim())continue;
            if(previous&&previous.y-row.y>Math.max(previous.height,row.height)*1.65)output.push('');
            const indent=Math.min(32,Math.max(0,Math.round((row.x-margin)/(row.height*.5))));
            output.push(' '.repeat(indent)+text.replace(/\s+$/,''));previous=row;
        }
        return output.join('\n');
    }
    function awmPdfReflow(pages){
        const blocks=[];let blank=false,fenced=false;
        const kind=t=>/^```|^~~~/.test(t)?'fence':/^#{1,6}\s/.test(t)?'heading':/^<\/?[^<>]+>$/.test(t)?'tag':/^(?:[-*+•]\s|\d+[.)、]\s*)/.test(t)?'list':/^[;；⬇]/.test(t)?'label':/^\|.*\|$/.test(t)?'table':'text';
        const join=(a,b)=>a+(/[\u2e80-\u9fff\uf900-\ufaff，。！？；：、）】》]$/.test(a)||/^[\u2e80-\u9fff\uf900-\ufaff，。！？；：、）】》]/.test(b)||/[-/\u00ad]$/.test(a)?'':' ')+b;
        for(const page of pages){
            blank=false;
            for(const raw of page.trim().split('\n')){
                const text=raw.trim();if(!text){blank=true;continue;}
                const type=kind(text),last=blocks.at(-1);
                if(type==='fence'){blocks.push({text:raw,type,blank});fenced=!fenced;blank=false;continue;}
                if(fenced||type==='table'){blocks.push({text:raw,type:'literal',blank});blank=false;continue;}
                if(!last||type!=='text'||!['text','list'].includes(last.type)||blank){
                    blocks.push({text:raw.trimEnd(),type,blank:blank||(type==='heading'&&/^##/.test(text))});
                }else last.text=join(last.text,text);
                blank=false;
            }
        }
        return blocks.map((b,i)=>(i&&b.blank?'\n':'')+b.text).join('\n');
    }
    async function readPdf(file){
        const base=getBaseUrl();let pdfjs=hostWindow.pdfjsLib,lastError;
        if(!pdfjs?.getDocument){
            for(const filename of ['pdf.min.mjs','pdf.mjs']){
                try{
                    const mod=await import(new URL('lib/'+filename,base).href);
                    pdfjs=mod.getDocument?mod:hostWindow.pdfjsLib;
                    if(!pdfjs?.getDocument)throw Error('PDF 解析器没有可用接口');
                    if(pdfjs.GlobalWorkerOptions)pdfjs.GlobalWorkerOptions.workerSrc=new URL('lib/'+filename.replace('pdf.','pdf.worker.'),base).href;
                    break;
                }catch(error){pdfjs=null;lastError=error;}
            }
        }
        if(!pdfjs?.getDocument)throw Error('无法加载酒馆 PDF 解析器：'+(lastError?.message||''));
        const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())});let text;
        try{
            const pdf=await task.promise,pages=[];
            for(let i=1;i<=pdf.numPages;i++){
                const page=await pdf.getPage(i),content=await page.getTextContent();
                pages.push(awmPdfPageText(content.items));page.cleanup?.();
            }
            text=awmPdfReflow(pages);
        }finally{await task.destroy?.();}
        if(!String(text||'').trim())throw Error('PDF 未提取到文字，可能是扫描件或图片型 PDF，需要文字识别');
        return text;
    }

    async function readDocument(file) {
        const ext = file.name.toLowerCase().split('.').pop();

        if (ext === 'txt') return await file.text();
        if (ext === 'json') return await file.text();
        if (ext === 'docx') return await readDocx(file);
        if (ext === 'pdf') return await readPdf(file);

        if (ext === 'doc') {
            throw new Error(
                '旧版 .doc 是二进制 Word 格式，无法用 DOCX 读取器直接解析；' +
                '请将 .doc 另存为 .docx 或 .txt 后导入'
            );
        }

        throw new Error('暂不支持这种文件格式');
    }

    // ============================================================
    // 全部数据：鲜虾鱼板面专用 .mian 文件
    // 说明：不做加密。导出的是完整 JSON，只使用 .mian 扩展名，
    // 导入时同时检查扩展名和插件标识，避免误导入普通 JSON。
    // ============================================================
    const DATA_FILE_FORMAT = '鲜虾鱼板面';
    const DATA_FILE_VERSION = 1;
    const DATA_FILE_PLUGIN = 'ame-style-management-v05';

    function makeDataPackage(data){
        return {
            format: DATA_FILE_FORMAT,
            plugin: DATA_FILE_PLUGIN,
            version: DATA_FILE_VERSION,
            data: data
        };
    }

    function parseDataPackage(text){
        let pack;
        try{
            pack=JSON.parse(String(text||'').replace(/^\uFEFF/,'').trim());
        }catch(_){
            throw new Error('文件内容不是有效的 JSON');
        }

        if(
            !pack ||
            pack.format !== DATA_FILE_FORMAT ||
            pack.plugin !== DATA_FILE_PLUGIN ||
            pack.version !== DATA_FILE_VERSION
        ){
            throw new Error('这不是鲜虾鱼板面的 .mian 数据文件');
        }

        const x=pack.data;
        if(!x || !Array.isArray(x.styles) || !Array.isArray(x.quotes) || !Array.isArray(x.quoteGroups)){
            throw new Error('.mian 文件的数据结构无效');
        }

        return {
            styles:x.styles.map(normalizeStyle),
            quotes:x.quotes,
            quoteGroups:unique(x.quoteGroups),
            settings:Object.assign({},DEFAULT.settings,x.settings||{}),
            mianmian:x.mianmian||clone(DEFAULT.mianmian)
        };
    }

    function exportAllData(){
        try{
            mmPersistCurrent('char'); mmPersistCurrent('user');
            const pack=makeDataPackage(load());
            const text=JSON.stringify(pack,null,2);
            const blob=new Blob([text],{type:'application/json;charset=utf-8'});
            const url=hostWindow.URL.createObjectURL(blob);
            const a=root.createElement('a');
            a.href=url;
            a.download='鲜虾鱼板面_数据备份.mian';
            (root.body||root.documentElement).appendChild(a);
            a.click();
            a.remove();
            hostWindow.setTimeout(()=>hostWindow.URL.revokeObjectURL(url),1000);
            toast('已导出全部数据','success');
        }catch(err){
            console.error('[鲜虾鱼板面] 导出失败');
            toast('导出失败：'+err.message,'error');
        }
    }

    function importAllData(){
        // 不要因为上一次文件选择被取消而锁死按钮。
        // 移动端从文件选择器返回时，用户取消选择通常不会触发 change，
        // 因此这里复用已有 input，并在每次打开前清空 value。
        let input=root.getElementById('awm-data-file-input');

        if(!input){
            input=root.createElement('input');
            input.id='awm-data-file-input';
            input.type='file';
            input.accept='.mian';
            input.style.display='none';
            (root.body||root.documentElement).appendChild(input);
        }

        input.value='';

        input.onchange=async()=>{
            const file=input.files?.[0];
            if(!file)return;

            if(!/\.mian$/i.test(file.name)){
                toast('只能导入 .mian 数据文件','error');
                input.value='';
                return;
            }

            try{
                const text=await file.text();
                const next=parseDataPackage(text);
                // .mian 已通过格式校验，直接覆盖当前插件数据。
                // 不使用浏览器 confirm，避免酒馆/手机端弹窗兼容问题。
                const changedIds=next.styles.map(style=>style.id);
                save(next);
                mmBroadcastStyleChanges(changedIds,'import-all');
                render('styles');
                toast('数据导入成功','success');
            }catch(err){
                toast('数据导入失败：'+err.message,'error');
            }finally{
                // 保留 input 本身，这样移动端取消后仍可再次点击。
                input.value='';
            }
        };

        // 某些移动端在文件选择器返回后会保留旧的文件状态，
        // 先清空 value 再 click，确保下一次一定能重新选择。
        try{
            input.click();
        }catch(err){
            console.error('[鲜虾鱼板面] 文件选择器打开失败');
            toast('无法打开文件选择器','error');
        }
    }

    // ============================================================
    // ============================================================
    // 面面：双列编辑器、草稿、酒馆角色/User 写回
    // 角色卡和 User 的原始资料只在打开时读取，不存入插件备份。
    // ============================================================
    const MM_STORAGE_CHOICE = ID + '_storage_choice_v1';
    const MM_LOCAL_KEY = ID + '_all_data_v2';
    const MM_EDITOR_ASSET_PATHS = {
        editor: './vendor/mm-editor.html?v=19.0',
        user: './vendor/mm-user.html?v=19.0',
    };
    const mmEditorHtmlCache = { editor: '', user: '' };
    const mmEditorHtmlInflight = { editor: null, user: null };
    function mmEditorAssetUrl(kind) {
        const rel = MM_EDITOR_ASSET_PATHS[kind === 'user' ? 'user' : 'editor'];
        return new URL(rel, import.meta.url).href;
    }
    function mmLoadEditorHtml(kind) {
        const key = kind === 'user' ? 'user' : 'editor';
        if (mmEditorHtmlCache[key]) return Promise.resolve(mmEditorHtmlCache[key]);
        if (mmEditorHtmlInflight[key]) return mmEditorHtmlInflight[key];
        const began = Date.now();
        const task = (async () => {
            const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = ctrl ? hostWindow.setTimeout(() => ctrl.abort(), 8000) : 0;
            try {
                const url = mmEditorAssetUrl(key);
                const res = await fetch(url, { cache: 'default', signal: ctrl?.signal });
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const html = await res.text();
                if (!html || html.length < 64) throw new Error('模板内容为空');
                mmEditorHtmlCache[key] = html;
                mmLog('asset', key, 'loaded', '', began);
                return html;
            } catch (err) {
                const msg = err?.name === 'AbortError' ? new Error('加载超时（8s）') : err;
                mmLog('asset', key, 'failed', msg, began);
                throw msg;
            } finally {
                if (timer) hostWindow.clearTimeout(timer);
                mmEditorHtmlInflight[key] = null;
            }
        })();
        mmEditorHtmlInflight[key] = task;
        return task;
    }
    function mmEditorLoadingHtml() {
        return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>html,body{height:100%;margin:0;display:grid;place-items:center;font:13px/1.6 system-ui,-apple-system,"Noto Sans SC",sans-serif;background:var(--bg,#f6f4f1);color:var(--ink,#555)}</style></head><body><div>正在加载编辑器…</div></body></html>';
    }
    function mmEditorErrorHtml(reason) {
        const safe = String(reason || '网络异常').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>html,body{height:100%;margin:0;display:grid;place-items:center;font:13px/1.6 system-ui,-apple-system,"Noto Sans SC",sans-serif;background:var(--bg,#f6f4f1);color:var(--ink,#333)}.box{text-align:center;padding:16px;max-width:320px}.msg{margin:0 0 12px;opacity:.8;word-break:break-word}button{height:34px;padding:0 16px;border:1px solid #c9c3bc;border-radius:8px;background:var(--panel,#fff);color:var(--ink,#333);cursor:pointer;font:inherit}</style></head><body><div class="box"><p class="msg">编辑器加载失败：' + safe + '</p><button type="button" onclick="this.disabled=true;this.textContent=\'正在重试…\';parent.postMessage({source:\'mianmian-editor\',action:\'retryLoad\'},\'*\')">重新加载</button></div></body></html>';
    }
    const mmRuntime = {
        frames: {}, ready: { char: false, user: false }, target: { char: null, user: null },
        pendingLoad: { char: null, user: null }, rawCards: { char: null }, loadedTarget: { char: null, user: null }, loadedWorldbooks: { char: null, user: null }, preserveWorldbookDraft: { char: false, user: false }, active: 'char', loading: { char: false, user: false },
        requestSeq: { char: 0, user: 0 }, loadWaiters: { char: null, user: null }, autosaveTimers: {}, pendingWrite: null,
        activeOperation: { char: null, user: null }, lastOperation: { char: null, user: null }, operationSequence: 0, currentDraft: {}, bookClaims: new Set(), status: {}, statusTimers: {},
        paneCleanups: { char: null, user: null }, frameTokens: { char: 0, user: 0 }, contextStale: { char: false, user: false }, chatChangeOff: null,
        readFailed: { char: false, user: false }, readError: { char: '', user: '' }, loadedCardTarget: { char: null, user: null }, expandState: null
    };
    const MM_DIAGNOSTICS_KEY='鲜虾鱼板面.diagnostics.session.v1';
    const mmDiagnostics = (()=>{try{const saved=JSON.parse(hostWindow.sessionStorage.getItem(MM_DIAGNOSTICS_KEY)||'[]');return Array.isArray(saved)?saved.slice(-1000):[];}catch{return [];}})();
    let mmDiagnosticsTimer;
    function mmPersistDiagnostics(){try{hostWindow.sessionStorage.setItem(MM_DIAGNOSTICS_KEY,JSON.stringify(mmDiagnostics));}catch{}}

    function mmRedactSensitive(raw) {
        return String(raw || '')
            .replace(/(?:sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|Bearer\s+[A-Za-z0-9._-]{10,})/g, '[redacted]')
            .replace(/https?:\/\/\S+/g, '[url]')
            .slice(0, 260);
    }
    function mmLog(stage, side, status, error, began, details = null) {
        const safe = error ? mmRedactSensitive(error.message || error) : '';
        const previous = mmDiagnostics[mmDiagnostics.length - 1];
        if (status === 'failed' && previous?.stage === stage && previous?.side === side && previous?.status === status && previous?.error === safe && JSON.stringify(previous.details||null)===JSON.stringify(details||null)) { previous.repeats = (previous.repeats || 1) + 1; previous.time = new Date().toISOString();mmPersistDiagnostics(); return; }
        const operation = mmRuntime.activeOperation?.[side] || (stage === 'write' && status === 'failed' ? mmRuntime.lastOperation?.[side] : null);
        mmDiagnostics.push({ time: new Date().toISOString(), session: mmRuntime.sessionId, operationId: operation?.id || '',
            stage, side, targetKind: (operation?.target || mmRuntime.target[side])?.kind || '', targetId: (operation?.target || mmRuntime.target[side])?.id || '',
            targetName: (operation?.target || mmRuntime.target[side])?.name || '', status, elapsedMs: began ? Date.now() - began : 0,
            details: details || undefined, error: safe });
        if (mmDiagnostics.length > 1000) mmDiagnostics.shift();
        hostWindow.clearTimeout(mmDiagnosticsTimer);if(status==='failed')mmPersistDiagnostics();else mmDiagnosticsTimer=hostWindow.setTimeout(mmPersistDiagnostics,500);
    }
    hostWindow.__awmLog = mmLog;
    mmRuntime.sessionId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    function mmBeginOperation(side, target, kind) {
        const operation = { id: mmRuntime.sessionId + '-' + (++mmRuntime.operationSequence), kind, target: { ...target }, began: Date.now() };
        mmRuntime.activeOperation[side] = operation;
        return operation;
    }
    function mmEndOperation(side, operation) {
        if (mmRuntime.activeOperation[side] === operation) { mmRuntime.lastOperation[side] = operation; mmRuntime.activeOperation[side] = null; }
    }
    hostWindow.addEventListener('pagehide', mmPersistDiagnostics);
    const MM_DIAG_DAY_KEY = '鲜虾鱼板面.logExportDay.v1';
    function mmNextLogName() {
        const today = new Date();
        const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].join('-');
        let stored;
        try { stored = JSON.parse(hostWindow.localStorage.getItem(MM_DIAG_DAY_KEY) || '{}'); } catch (_) { stored = {}; }
        const number = stored.day === day ? (Number(stored.number) || 0) + 1 : 1;
        try { hostWindow.localStorage.setItem(MM_DIAG_DAY_KEY, JSON.stringify({ day, number })); } catch (_) {}
        return '鱼板' + (today.getMonth() + 1) + '.' + today.getDate() + '.' + number + '.json';
    }
    function mmExportDiagnostics() {
        mmLog('ui', 'settings', 'export-log');
        const blob = new Blob([JSON.stringify({ version: '19.0', events: mmDiagnostics, frontend: mmInlineEnvironment() }, null, 2)], { type: 'application/json' });
        const link = root.createElement('a'); link.href = URL.createObjectURL(blob);
        link.download = mmNextLogName(); link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    }
    // Record actions across the whole panel without reading user-entered text or selector values.
    function mmTrackPanelActions(panel) {
        if (panel.dataset.mmDiagBound) return;
        panel.dataset.mmDiagBound = '1';
        panel.addEventListener('click', e => {
            const control = e.target.closest('button,[role="button"],label.awm-btn');
            if (!control || !panel.contains(control)) return;
            const page = panel.querySelector('.awm-tab.active')?.dataset.page || 'panel';
            const type = control.id === 'awmExportMmLog' ? 'export-log-click'
                : control.id === 'awmClearMmLog' ? 'clear-log-click'
                : control.dataset.page ? 'navigation'
                : control.dataset.mmNew !== undefined ? 'new-click'
                : control.dataset.mmSave !== undefined ? 'save-click'
                : control.dataset.mmOverwrite !== undefined ? 'overwrite-click'
                : control.id === 'iRandom' || control.id === 'iManual' ? 'inject-click'
                : 'button-click';
            mmLog('ui', page, type);
        }, true);
        let editTimer = 0;
        panel.addEventListener('input', e => {
            if (!e.target.matches('input,textarea,[contenteditable]')) return;
            clearTimeout(editTimer);
            editTimer = hostWindow.setTimeout(() => {
                const page = panel.querySelector('.awm-tab.active')?.dataset.page || 'panel';
                mmLog('ui', page, 'edit');
            }, 850);
        }, true);
        panel.addEventListener('change', e => {
            if (e.target.matches('input,select')) {
                const page = panel.querySelector('.awm-tab.active')?.dataset.page || 'panel';
                mmLog('ui', page, 'control-change');
            }
        }, true);
    }
    function mmApi(name) {
        const fn = mmHelperFn(name);
        if (typeof fn !== 'function') throw new Error('酒馆助手未提供 ' + name + ' 接口');
        return fn;
    }
    const MM_PERSONA_TAG_KEY = '鲜虾鱼板面.personaTags.v1';
    function mmTagMap() {
        try { return JSON.parse(hostWindow.localStorage.getItem(MM_PERSONA_TAG_KEY) || '{}'); }
        catch (_) { return {}; }
    }
    function mmPersonaTags(id) { const map=mmTagMap();return Array.isArray(map[id]) ? [...map[id]] : []; }
    // 酒馆本地标签归属于头像文件名；角色卡 data.tags 是导出时的副本。
    function mmNativeCharTags(avatarId) {
        const ctx = hostWindow.SillyTavern?.getContext?.();
        const ids = ctx?.tagMap?.[avatarId];
        if (!Array.isArray(ids) || !Array.isArray(ctx?.tags)) return null;
        return [...new Set(ids.map(id => ctx.tags.find(tag => tag.id === id)?.name).filter(Boolean))];
    }
    function mmSaveNativeCharTags(avatarId, wanted) {
        const ctx = hostWindow.SillyTavern?.getContext?.();
        if (!avatarId || !Array.isArray(ctx?.tags) || !ctx.tagMap || typeof ctx.saveSettingsDebounced !== 'function')
            throw new Error('酒馆标签接口不可用，未能覆盖角色标签');
        const names = [...new Set(wanted.map(tag => String(tag).trim()).filter(Boolean))];
        // 在保存前准备定义，避免把新标签名误当成 tag ID。
        for (const name of names) {
            if (ctx.tags.some(tag => tag.name === name)) continue;
            ctx.tags.push({ id: hostWindow.crypto?.randomUUID?.() || String(Date.now()) + Math.random(),
                name, color: '', color2: '', folder_type: '', sort_order: ctx.tags.length, create_date: Date.now() });
        }
        ctx.tagMap[avatarId] = names.map(name => ctx.tags.find(tag => tag.name === name).id);
        ctx.saveSettingsDebounced();
        mmLog('settingsWrite','settings','requested','',undefined,{fields:['tags','tag_map.'+avatarId],serverConfirmed:false});
        const actual = mmNativeCharTags(avatarId);
        if (JSON.stringify(actual) !== JSON.stringify(names)) throw new Error('酒馆角色标签回读校验失败');
        mmLog('writeTags', 'char', 'saved', '', mmRuntime.activeOperation?.char?.began,
            { avatar: avatarId, count: names.length });
    }

    function mmSavePersonaTags(id, tags) {
        if (!id) throw new Error('缺少 User 头像 ID，标签未保存');
        const map = mmTagMap();
        const wanted=[...new Set((tags || []).map(x => String(x).trim()).filter(Boolean))];
        if(JSON.stringify(map[id])===JSON.stringify(wanted))return;
        map[id] = wanted;
        mmOwnedStorage(hostWindow.localStorage,MM_PERSONA_TAG_KEY,JSON.stringify(map));
        if (JSON.stringify(mmPersonaTags(id)) !== JSON.stringify(map[id])) throw new Error('User 标签保存校验失败');
        mmRefreshPersonaTags();
    }
    function mmRefreshPersonaTags() {
        const map = mmTagMap();
        // The original persona cards carry their avatar identifier on data-avatar-id.
        root.querySelectorAll('.avatar-container[data-avatar-id]').forEach(card => {
            if (card.closest('#awm-panel-v03')) return;
            const id = card.getAttribute('data-avatar-id');
            if (!Object.hasOwn(map,id)) return;
            let box = card.querySelector('.awm-persona-tags');
            if (!box) { box = root.createElement('div'); box.className = 'awm-persona-tags'; (card.querySelector('.character_select_container') || card).appendChild(box); }
            const wanted = Array.isArray(map[id])?map[id]:[];
            if (JSON.stringify([...box.children].map(node => node.textContent)) === JSON.stringify(wanted)) return;
            box.replaceChildren();
            for (const tag of wanted) {
                const label = root.createElement('span'); label.className = 'awm-persona-tag'; label.textContent = tag; box.appendChild(label);
            }
        });
    }
    function mmUnwatchPersonaTags() {
        if (hostWindow.__awmPersonaTagTimer) {
            hostWindow.clearTimeout?.(hostWindow.__awmPersonaTagTimer);
            hostWindow.__awmPersonaTagTimer = 0;
        }
        if (hostWindow.__awmPersonaTagObserver) {
            try { hostWindow.__awmPersonaTagObserver.disconnect(); } catch (_) {}
            hostWindow.__awmPersonaTagObserver = null;
        }
    }
    function mmWatchPersonaTags() {
        if (hostWindow.__awmPersonaTagObserver) return;
        const relevant=node=>node?.nodeType===1 && (node.matches('.avatar-container[data-avatar-id]')||node.querySelector('.avatar-container[data-avatar-id]'));
        const observer = new MutationObserver(records => {
            const changed=records.some(record=>{
                const target=record.target.nodeType===1?record.target:record.target.parentElement;
                if(target?.closest('.awm-persona-tags,#awm-panel-v03,#awmChatBackupDialog,#chat'))return false;
                return !!target?.closest('.avatar-container[data-avatar-id]') || [...record.addedNodes].some(relevant);
            });
            if(!changed)return;
            hostWindow.clearTimeout(hostWindow.__awmPersonaTagTimer);hostWindow.__awmPersonaTagTimer=hostWindow.setTimeout(mmRefreshPersonaTags,90);
        });
        observer.observe(root.body || root.documentElement, { childList: true, subtree: true });
        hostWindow.__awmPersonaTagObserver = observer;
        mmRefreshPersonaTags();
    }
    function mmStorageMode() {
        try { return hostWindow.localStorage.getItem(MM_STORAGE_CHOICE) === 'browser' ? 'browser' : 'tavern'; }
        catch (_) { return 'tavern'; }
    }
    function mmNormalize(x) {
        const data = normalizeData(x);
        const old = x && typeof x.mianmian === 'object' ? x.mianmian : {};
        data.mianmian = {
            drafts: {
                char: old.drafts && typeof old.drafts.char === 'object' && old.drafts.char ? old.drafts.char : {},
                user: old.drafts && typeof old.drafts.user === 'object' && old.drafts.user ? old.drafts.user : {}
            },
            active: {
                char: typeof old.active?.char === 'string' ? old.active.char : '',
                user: typeof old.active?.user === 'string' ? old.active.user : ''
            },
            collections: old.collections && typeof old.collections === 'object' ? old.collections : { char: { items: [], folders: [], tagColors: {} }, user: { items: [], folders: [], tagColors: {} } }
        };
        return data;
    }
    function mmReadBrowser() {
        try { const text = mmStorageMode()==='tavern' && mmRetiredLocal(MM_LOCAL_KEY) ? null : hostWindow.localStorage.getItem(MM_LOCAL_KEY); return text ? mmNormalize(JSON.parse(text)) : null; }
        catch (_) { return null; }
    }
    function mmReadSafetyMirror() {
        try {
            return mmUnpackData(JSON.parse(hostWindow.localStorage.getItem(MM_LOCAL_KEY) || 'null'));
        } catch (error) {
            mmLog('settingsRead','settings','mirror-read-failed','',error);
            return null;
        }
    }
    function mmReadSelected(
        mode = mmStorageMode(),
        remote = mode === 'tavern' ? readTavernData() : null,
        fallback = mode === 'tavern' ? readTavernData('account') : null,
        mirror = mmReadSafetyMirror(),
    ) {
        if (mode === 'browser') return mirror || loadLocalData();
        return [remote, fallback, mirror].reduce((latest, candidate) =>
            candidate && (!latest || mmDataTime(candidate) > mmDataTime(latest)) ? candidate : latest, null
        ) || loadLocalData();
    }
    function mmWriteSafetyMirror(core) {
        hostWindow.localStorage.setItem(MM_LOCAL_KEY, JSON.stringify(core));
    }
    function mmWriteData(data) {
        const mode = mmStorageMode();
        const backend = mode === 'browser' ? 'browser' : mmTavernDataBackend();
        const updatedAt = Math.max(Date.now(), mmDataTime(runtimeData) + 1, mmDataTime(data) + 1);
        const { core, value, avatarWrites } = mmPackData(data, updatedAt);
        let mirrorError;
        try {
            mmWriteSafetyMirror(core);
        } catch (error) {
            mirrorError = error;
            mmLog('settingsWrite','settings','mirror-write-failed','',error);
        }

        if (mode === 'tavern') {
            try {
                const target = backend === hydratedDataBackend && tavernReadRetryAt ? null : backend;
                const saved = writeTavernData(core, target);
                if (!saved) throw new Error('酒馆存储接口尚未就绪');
                if (mirrorError && typeof saved.catch === 'function') {
                    void saved.catch(() => toast('酒馆与浏览器数据均未保存，请重试', 'error'));
                }
            } catch (error) {
                if (mirrorError) throw error;
                mmLog('settingsWrite','settings','mirror-only','',error,{backend});
            }
        } else if (mirrorError) {
            throw mirrorError;
        }
        mmStoreDraftAvatars(avatarWrites);
        runtimeData = value;
        tavernDataReady = true;
        return true;
    }
    async function mmSwitchStorage(mode) {
        if (mode === mmStorageMode()) return;
        const current = load();
        const { core, value, avatarWrites } = mmPackData(current, Math.max(Date.now(), mmDataTime(current) + 1));
        const backend = mode === 'browser' ? 'browser' : mmTavernDataBackend();
        if (mode === 'tavern') {
            if (!backend || readTavernData(backend) === undefined) throw new Error('酒馆变量接口不可用');
            await writeTavernData(core, backend);
            if (mmDataTime(readTavernData(backend)) !== core.updatedAt) throw new Error('酒馆存储校验失败');
        }
        mmWriteSafetyMirror(core);
        mmStoreDraftAvatars(avatarWrites);
        hostWindow.localStorage.setItem(MM_STORAGE_CHOICE, mode);
        runtimeData = value;
        tavernDataReady = true;
        hydratedDataBackend = backend;
        toast('已切换为' + (mode === 'tavern' ? '酒馆' : '浏览器') + '存储', 'success');
    }
    function mmHighlight(value, query) {
        const raw = String(value ?? ''), q = String(query || '').trim();
        if (!q) return esc(raw);
        const low = raw.toLowerCase(), needle = q.toLowerCase();
        let out = '', pos = 0, index;
        while ((index = low.indexOf(needle, pos)) >= 0) {
            out += esc(raw.slice(pos, index)) + '<mark class="awm-mm-mark">' + esc(raw.slice(index, index + q.length)) + '</mark>';
            pos = index + q.length;
        }
        return out + esc(raw.slice(pos));
    }
    function mmSearchBoth(query) {
        let total = 0;
        for (const side of ['char', 'user']) {
            try { total += Number(mmFrame(side)?.contentWindow?.__mmSearchAll?.(query) || 0); }
            catch (err) { mmSilentError('mm-search-all', err); }
        }
        const count = root.querySelector('#awmMian [data-mm-count]');
        if (count) count.textContent = query ? '当前两栏 ' + total + ' 处' : '';
    }
    function mmReplaceBoth(find, replacement) {
        if (!find) return toast('请先输入要替换的词', 'warning');
        let hits = 0;
        for (const side of ['char', 'user']) {
            try {
                const card = mmFrame(side)?.contentWindow?.__mmSnapshot?.()?.card?.data;
                if (!card) continue;
                const values = ['description','personality','scenario','first_mes','mes_example','creator_notes','system_prompt','post_history_instructions'].map(k => String(card[k] || ''))
                    .concat(card.alternate_greetings || []).concat((card.character_book?.entries || []).flatMap(e => [e.comment || '', e.content || '', ...(e.keys || [])]));
                hits += values.reduce((n, v) => n + (String(v).split(find).length - 1), 0);
            } catch (err) { mmSilentError('mm-card-count', err); }
        }
        if (!hits) return toast('当前打开的两栏没有找到这个词', 'warning');
        mmOpenConfirm('替换面面当前两栏', '在当前打开的 Character 和 User 编辑稿中，将「' + find + '」替换为「' + replacement + '」，共 ' + hits + ' 处。只保存到面面草稿，不覆盖酒馆原卡。', () => {
            let replaced = 0;
            for (const side of ['char', 'user']) {
                try { replaced += Number(mmFrame(side)?.contentWindow?.__mmReplaceAll?.(find, replacement) || 0); mmPersistCurrent(side); }
                catch (err) { toast(side + ' 替换失败：' + err.message, 'error'); }
            }
            mmSearchBoth(root.querySelector('#awmMian [data-mm-find]')?.value || '');
            toast('面面草稿已替换 ' + replaced + ' 处', 'success');
        });
    }
    function mmEsc(value) { return esc(value); }
    function mmIsValidTargetId(side, id) {
        if (typeof id !== 'string') return false;
        const clean = id.trim();
        if (!clean) return false;
        return side === 'char' ? /\.png$/i.test(clean) : true;
    }
    function mmDraftKey(side, target) {
        if (!target || typeof target !== 'object') return '';
        const kind = target.kind || 'new';
        if (kind === 'placeholder') return '';
        if (kind === 'existing') return mmIsValidTargetId(side, target.id) ? 'existing:' + target.id : '';
        const name = String(target.id || target.name || '').trim();
        return name ? kind + ':' + name : '';
    }
    function mmIsOwnedDraft(side, draft, target) {
        if (!draft?.card?.data || !target || target.kind === 'placeholder') return false;
        if (draft.side && draft.side !== side) return false;
        const expectedKey = mmDraftKey(side, target);
        if (!expectedKey) return false;
        const draftTarget = draft.target;
        if (!draftTarget || draftTarget.kind !== target.kind) return false;
        if (target.kind === 'existing') {
            if (!mmIsValidTargetId(side, draftTarget.id) || draftTarget.id !== target.id) return false;
        } else if (mmDraftKey(side, draftTarget) !== expectedKey) {
            return false;
        }
        if (draft.ownerKey && draft.ownerKey !== expectedKey) return false;
        return true;
    }
    function mmFindOwnedDraft(side, target, draftsSource) {
        const key = mmDraftKey(side, target);
        if (!key || !draftsSource || typeof draftsSource !== 'object') return null;
        const bucket = draftsSource[side] && typeof draftsSource[side] === 'object' && !draftsSource.card
            ? draftsSource[side] : draftsSource;
        const candidate = bucket?.[key];
        return mmIsOwnedDraft(side, candidate, target) ? candidate : null;
    }
    function mmDeleteTargetDraft(side, key) {
        clearTimeout(mmRuntime.autosaveTimers[side]);
        mmRuntime.currentDraft[side] = null;
        if (!key) return;
        const value = mmNormalize(load());
        if (Object.hasOwn(value.mianmian.drafts[side], key)) {
            delete value.mianmian.drafts[side][key];
            if (value.mianmian.active[side] === key) value.mianmian.active[side] = '';
            mmWriteData(value);
            mmDeleteDraftAvatar(side, key);
            mmLog('draftCache', side, 'target-cleared');
        }
    }
    function mmClearSideDraftCache(side) {
        clearTimeout(mmRuntime.autosaveTimers[side]);
        const value = mmNormalize(load());
        const avatarKeys = Object.keys(value.mianmian.drafts[side]);
        value.mianmian.drafts[side] = {};
        value.mianmian.active[side] = '';
        mmRuntime.currentDraft[side] = null;
        mmWriteData(value);
        for (const key of avatarKeys) mmDeleteDraftAvatar(side, key);
        mmLog('draftCache', side, 'cleared');
    }
    function mmIsEmptyDraft(d) { return !d || !d.card || !d.card.data; }
    function mmFrame(side) { return mmRuntime.frames[side]; }
    function mmPost(side, msg) {
        const f = mmFrame(side);
        if (!f?.contentWindow || !mmRuntime.ready[side]) return;
        // The helper script and editor are sibling frames. A postMessage from the
        // helper is not from window.parent; invoke the explicit same-origin bridge.
        try {
            if (typeof f.contentWindow.__mmReceive !== 'function') throw new Error('编辑器通信尚未就绪');
            f.contentWindow.__mmReceive({ source: 'mianmian-host', ...msg });
        } catch (error) { mmLog('bridge', side, 'failed', error); mmStatus(side, '操作未送达：' + error.message, true); }
    }
    function mmOpenDraftAvatarDatabase() {
        if (!draftAvatarDatabase) {
            draftAvatarDatabase = new Promise((resolve, reject) => {
                const request = hostWindow.indexedDB.open(MM_DRAFT_AVATAR_KEY, 1);
                request.onupgradeneeded = () => request.result.createObjectStore('drafts');
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            }).catch(error => {
                draftAvatarDatabase = null;
                throw error;
            });
        }
        return draftAvatarDatabase;
    }
    async function mmDraftAvatarStorage(key, record) {
        const db = await mmOpenDraftAvatarDatabase();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('drafts', record === undefined ? 'readonly' : 'readwrite');
            const store = tx.objectStore('drafts');
            const request = record === null ? store.delete(key) : record ? store.put(record, key) : store.get(key);
            tx.oncomplete = () => resolve(request.result);
            tx.onabort = () => reject(tx.error || request.error);
        });
    }
    function mmDeleteDraftAvatar(side, key) {
        const slot = side + ':' + key;
        draftAvatarCache.delete(slot);
        void mmDraftAvatarStorage(slot, null).catch(error => mmLog('draftAvatar',side,'delete-failed','',error));
    }
    function mmRestoreDraftAvatars(value) {
        for (const side of ['char', 'user']) {
            for (const [key, draft] of Object.entries(value.mianmian?.drafts?.[side] || {})) {
                if (draft.avatarData || !draft.avatarDataRef) continue;
                const slot = side + ':' + key;
                const ref = draft.avatarDataRef;
                const cached = draftAvatarCache.get(slot);
                if (cached?.ref === ref) {
                    if (cached.avatarData) draft.avatarData = cached.avatarData;
                    continue;
                }
                void mmDraftAvatarStorage(slot).then(record => {
                    if (record?.ref !== ref || draft.avatarDataRef !== ref) return;
                    if (!draftAvatarCache.has(slot)) draftAvatarCache.set(slot, record);
                    draft.avatarData = record.avatarData;
                    const live = runtimeData?.mianmian?.drafts?.[side]?.[key];
                    if (live?.avatarDataRef === ref && !live.avatarData) live.avatarData = record.avatarData;
                }).catch(error => mmLog('draftAvatar',side,'read-failed','',error));
            }
        }
    }
    function mmPackData(data, updatedAt) {
        const value = mmUnpackData(data);
        value.updatedAt = updatedAt;
        const drafts = { char: {}, user: {} };
        const avatarWrites = [];
        for (const side of ['char', 'user']) {
            for (const [key, draft] of Object.entries(value.mianmian.drafts[side])) {
                const slot = side + ':' + key;
                if (draft.avatarData) {
                    const cached = draftAvatarCache.get(slot);
                    if (cached?.avatarData === draft.avatarData) {
                        draft.avatarDataRef = cached.ref;
                    } else {
                        draft.avatarDataRef = uid('avatar');
                        avatarWrites.push({ side, slot, ref: draft.avatarDataRef, avatarData: draft.avatarData });
                    }
                }
                const { avatarData, ...metadata } = draft;
                drafts[side][key] = metadata;
            }
        }
        const core = { ...value, mianmian: { ...value.mianmian, drafts } };
        return { core, value, avatarWrites };
    }
    function mmStoreDraftAvatars(writes) {
        for (const { side, slot, ref, avatarData } of writes) {
            const record = { ref, avatarData };
            draftAvatarCache.set(slot, record);
            void mmDraftAvatarStorage(slot, record).catch(error => {
                if (draftAvatarCache.get(slot) === record) draftAvatarCache.delete(slot);
                mmLog('draftAvatar',side,'write-failed','',error);
                toast('头像草稿保存失败，文风与草稿正文已保存','warning');
            });
        }
    }
    function mmCloneHostData(value) {
        if (value == null || typeof value !== 'object') return value;
        try { return structuredClone(value); }
        catch (_) { return JSON.parse(JSON.stringify(value)); }
    }
    function mmDraftSave(side, message, silent = false, capturedTarget = mmRuntime.target[side]) {
        if (mmRuntime.readFailed?.[side]) {
            mmLog('saveDraft', side, 'blocked-read-failed');
            if (!silent) toast('当前资料读取失败，已禁止保存，请先刷新重试', 'error');
            return false;
        }
        const rawCard = message?.card;
        if (!rawCard?.data || !capturedTarget || capturedTarget.kind === 'placeholder') return false;
        const card = mmCloneHostData(rawCard);
        if (capturedTarget.name && card.data.name !== capturedTarget.name) return false;
        const key = mmDraftKey(side, capturedTarget);
        if (!key) {
            mmLog('saveDraft', side, 'blocked-uncertain-identity');
            if (!silent) toast('当前资料身份不明确，已禁止保存', 'error');
            return false;
        }
        if (key !== mmDraftKey(side, mmRuntime.target[side])) return false;
        const loadedKey = mmDraftKey(side, mmRuntime.loadedCardTarget?.[side]);
        if (!loadedKey || loadedKey !== key) {
            mmLog('saveDraft', side, 'blocked-loaded-mismatch');
            if (!silent) toast('编辑器当前内容与所选目标不一致，已禁止保存', 'error');
            return false;
        }
        const safeUserTags = Array.isArray(message?.userTags) ? mmCloneHostData(message.userTags) : null;
        try{if(side==='user'&&capturedTarget.kind==='existing'&&safeUserTags)mmSavePersonaTags(capturedTarget.id,safeUserTags);}catch(err){mmStatus(side,'标签未保存：'+err.message,true);}
        const current=load(), previous=current.mianmian?.drafts?.[side]?.[key];
        const avatarData = typeof message?.avatarData === 'string' ? message.avatarData : '';
        if(previous && current.mianmian?.active?.[side]===key && (silent||previous.confirmed)
            && previous.side===side && previous.ownerKey===key
            && JSON.stringify(previous.target)===JSON.stringify(capturedTarget)
            && JSON.stringify(previous.card)===JSON.stringify(card)
            && previous.avatarData===avatarData){
            if(!silent){if(side==='user'&&capturedTarget.kind==='existing'&&safeUserTags)mmSavePersonaTags(capturedTarget.id,safeUserTags);toast('面面草稿已保存','success');}
            return true;
        }
        const value = mmNormalize(current);
        const pendingAvatar = silent && !avatarData && !previous?.avatarData && previous?.avatarDataRef;
        value.mianmian.drafts[side][key] = {
            side, ownerKey: key,
            target: { ...capturedTarget }, card,
            avatarData, avatarDataRef: pendingAvatar || '', modified: Date.now(),
            confirmed: !silent || !!value.mianmian.drafts[side][key]?.confirmed
        };
        if (mmDraftKey(side, mmRuntime.target[side]) === key) {
            value.mianmian.active[side] = key;
            mmRuntime.currentDraft[side] = { targetKey: key, card: mmCloneHostData(card), avatarData, ...(safeUserTags ? { userTags: safeUserTags } : {}) };
        }
        try { mmWriteData(value);
            if (previous?.avatarDataRef && !avatarData && !pendingAvatar) mmDeleteDraftAvatar(side, key);
            if (!silent && side === 'user' && capturedTarget.kind === 'existing' && safeUserTags) mmSavePersonaTags(capturedTarget.id, safeUserTags);
            mmLog('saveDraft', side, 'success'); if (!silent) toast('面面草稿已保存', 'success'); return true; }
        catch (err) { mmLog('saveDraft', side, 'failed', err); toast('草稿保存失败：' + err.message, 'error'); return false; }
    }
    function mmPersistCurrent(side) {
        const frame = mmFrame(side);
        if (!frame?.isConnected || !mmRuntime.ready[side] || mmRuntime.readFailed?.[side]) return;
        const target = mmRuntime.target[side];
        const key = mmDraftKey(side, target);
        if (!key || mmDraftKey(side, mmRuntime.loadedCardTarget?.[side]) !== key) return;
        try {
            const snapshot = frame.contentWindow?.__mmSnapshot?.();
            if (snapshot) { clearTimeout(mmRuntime.autosaveTimers[side]); mmDraftSave(side, mmCloneHostData(snapshot), true, { ...target }); return; }
        } catch (err) { mmSilentError('mm-draft-snapshot', err); }
        mmPost(side, { action: 'hostCommand', command: 'saveDraft' });
    }
    function mmDebounceDraft(side, msg) {
        clearTimeout(mmRuntime.autosaveTimers[side]);
        if (mmRuntime.readFailed?.[side]) return;
        const capturedTarget = mmRuntime.target[side] && { ...mmRuntime.target[side] };
        const key = mmDraftKey(side, capturedTarget);
        if (!key || mmDraftKey(side, mmRuntime.loadedCardTarget?.[side]) !== key) return;
        mmRuntime.autosaveTimers[side] = hostWindow.setTimeout(() => mmDraftSave(side, msg, true, capturedTarget), 300);
    }
    function mmCheckReceipt(card, receipt) {
        const d = card.data;
        if (!receipt || receipt.name !== d.name || receipt.descriptionLength !== String(d.description || '').replace(/\r\n?/g, '\n').length ||
            receipt.firstMessageLength !== String(d.first_mes || '').length ||
            receipt.greetingCount !== (d.alternate_greetings || []).length ||
            receipt.bookCount !== (d.character_book?.entries || []).length)
            throw new Error('编辑器显示的资料与酒馆读取结果不一致');
    }
    function mmApplyData(side, target, card, avatarData = '', options = {}) {
        clearTimeout(mmRuntime.autosaveTimers[side]);
        const readFailed = Boolean(options?.readFailed);
        const nextKey = mmDraftKey(side, target);
        if (mmRuntime.expandState?.side === side && (readFailed || mmRuntime.expandState.targetKey !== nextKey)) {
            if (typeof mmCloseExpandField === 'function') mmCloseExpandField({ commit: false, restoreFocus: false, side, reason: readFailed ? 'read-failed' : 'apply-data' });
        }
        mmRuntime.target[side] = target;
        mmRuntime.readFailed[side] = readFailed;
        mmRuntime.readError[side] = readFailed ? String(options?.errorMessage || '读取失败') : '';
        if (readFailed || !nextKey || target?.kind === 'placeholder') {
            mmRuntime.loadedCardTarget[side] = null;
            mmRuntime.currentDraft[side] = null;
        } else {
            mmRuntime.loadedCardTarget[side] = { ...target };
            mmRuntime.currentDraft[side] = structuredClone({ targetKey: nextKey, card, avatarData });
        }
        if (side === 'user' && !Array.isArray(card.data._mmUserTags)) card.data._mmUserTags = !readFailed && target.kind === 'existing' ? mmPersonaTags(target.id) : [];
        if (side === 'char' && !Array.isArray(card.data._mmCharTags)) card.data._mmCharTags = readFailed ? [] : (mmNativeCharTags(target.id) ?? (Array.isArray(mmRuntime.rawCards.char?.data?.tags) ? [...mmRuntime.rawCards.char.data.tags] : []));
        if (mmRuntime.ready[side]) {
            try {
                const win = mmFrame(side)?.contentWindow;
                if (typeof win?.__mmLoad !== 'function') throw new Error('编辑器加载接口未就绪');
                const receipt = win.__mmLoad(card, avatarData);
                mmCheckReceipt(card, receipt);
                if (!readFailed) hostWindow.__awmMountCuMask?.(mmFrame(side)?.contentDocument,mmRuntime.target[side],side);
                if (!readFailed) {
                    mmRuntime.loadWaiters[side]?.resolve(receipt);
                    mmRuntime.loadWaiters[side] = null;
                }
            } catch (err) {
                mmRuntime.loadWaiters[side]?.reject(err);
                mmRuntime.loadWaiters[side] = null;
                if (!mmRuntime.loadWaiters[side]) mmLog('render', side, 'failed', err);
                mmRuntime.rawCards[side] = null;
                mmRuntime.loadedCardTarget[side] = null;
                // mmSelect owns the single user-facing error for this read.
            }
        } else mmRuntime.pendingLoad[side] = { target, card, avatarData, options: readFailed ? { readFailed: true, errorMessage: mmRuntime.readError[side] } : {} };
        const pane = root.querySelector('#awmMian [data-mm-pane="' + side + '"]');
        if (pane) {
            if (readFailed) {
                pane.dataset.mmReadFailed = 'true';
                pane.dataset.mmConnected = 'false';
                const label = target?.name || (side === 'char' ? 'CHAR' : 'User');
                pane.querySelector('[data-mm-title]').textContent = label + ' · 读取失败';
                pane.querySelector('[data-mm-title]').title = '尚未连接酒馆资料';
            } else {
                delete pane.dataset.mmReadFailed;
                pane.querySelector('[data-mm-title]').textContent = target.name || (side === 'char' ? 'CHAR' : 'User');
            }
            pane.querySelector('[data-mm-search]').value = '';
        }
    }
    function mmEditorCard(name, data, book) {
        const d = { name, description: data?.description || '', personality: data?.personality || '',
            scenario: data?.scenario || '', first_mes: data?.first_mes || data?.first_messages?.[0] || '',
            alternate_greetings: data?.alternate_greetings || data?.first_messages?.slice(1) || [],
            mes_example: data?.mes_example || '', creator_notes: data?.creator_notes || '',
            system_prompt: data?.system_prompt || '', post_history_instructions: data?.post_history_instructions || '',
            character_book: book || { name: '', entries: [] } };
        return { spec: 'chara_card_v2', spec_version: '2.0', data: d };
    }
    function mmBookFingerprint(book) {
        return JSON.stringify({name:book?.name||'',entries:(book?.entries||[]).map(e=>({
            id:e._mmRaw?.uid ?? e.id, name:e.comment||'', content:e.content||'',
            keys:e.keys||[], order:e.insertion_order||1
        }))});
    }
    function mmBookName(side, source) {
        return side === 'user' ? (source?.lorebook || '') : (source?.worldbook || '');
    }
    function mmToEditorEntry(entry) {
        const raw = JSON.parse(JSON.stringify(entry));
        return {
            id: 'wb_' + entry.uid, comment: entry.name || '',
            keys: entry.strategy?.keys || [], secondary_keys: entry.strategy?.keys_secondary?.keys || [],
            content: entry.content || '', enabled: entry.enabled !== false,
            constant: entry.strategy?.type === 'constant',
            selective: entry.strategy?.type === 'selective',
            insertion_order: entry.position?.order || 1,
            _mmRaw: raw
        };
    }
    function mmReadEmbeddedBook(book, name) {
        const entries = Array.isArray(book.entries) ? book.entries : Object.values(book.entries || {});
        return { name: String(book.name || name + ' 世界书'), entries: entries.map((entry, index) => ({
            id: 'embedded_' + index, comment: String(entry.comment || entry.name || ''),
            content: String(entry.content || ''),
            keys: Array.isArray(entry.keys) ? entry.keys : entry.strategy?.keys || [],
            secondary_keys: Array.isArray(entry.secondary_keys) ? entry.secondary_keys : entry.strategy?.keys_secondary?.keys || [],
            enabled: entry.enabled !== false, constant: entry.constant === true || entry.strategy?.type === 'constant',
            selective: entry.selective === true || entry.strategy?.type === 'selective',
            insertion_order: entry.insertion_order || entry.position?.order || index + 1, _mmEmbeddedRaw: structuredClone(entry)
        })), _mmEmbedded: true };
    }
    async function mmReadBook(name) {
        if (!name) return { name: '', entries: [] };
        try { const entries = await mmApi('getWorldbook')(name); return { name, entries: Array.isArray(entries) ? entries.map(mmToEditorEntry) : [] }; }
        catch (err) { mmLog('readBook', '', 'failed', err); return { name, entries: [], _mmBookReadFailed: true }; }
    }
    function mmNames(side) {
        const names = mmApi(side === 'char' ? 'getCharacterNames' : 'getPersonaNames')();
        if (!Array.isArray(names)) throw new Error('酒馆返回的名称列表无效');
        return names;
    }
    function mmCharacterChoices() {
        const cards = hostWindow.SillyTavern?.getContext?.()?.characters || hostWindow.characters || [];
        const indexed = cards.filter(card => card?.name && /\.png$/i.test(card.avatar || ''));
        const choices = indexed.map(card => ({ name: card.name, id: card.avatar }));
        const counts = new Map();
        for (const card of indexed) counts.set(card.name, (counts.get(card.name) || 0) + 1);
        for (const name of mmNames('char')) {
            const remaining = counts.get(name) || 0;
            if (remaining) counts.set(name, remaining - 1);
            else choices.push({ name, id: '' });
        }
        return choices;
    }
    function mmPersonaIdentity(name) {
        const ids = mmApi('getPersonaIds')();
        const matching = ids.filter(id => mmApi('getPersona')(id)?.name === name);
        if (matching.length !== 1) throw new Error(matching.length ? '有同名 User，请从列表指定资料' : '无法定位 User 的头像 ID');
        return matching[0];
    }
    async function mmCharacterIdentity(name) {
        const context = () => hostWindow.SillyTavern?.getContext?.();
        const find = () => {
            const cards = context()?.characters || hostWindow.characters || [];
            const matching = cards.filter(card => card?.name === name && /\.png$/i.test(card.avatar || ''));
            if (matching.length > 1) throw new Error('有同名 Character，请从列表指定角色');
            return matching[0]?.avatar;
        };
        const cached = find();
        if (cached) return cached;
        const ctx = context();
        if (typeof ctx?.getCharacters === 'function') {
            try { await ctx.getCharacters(); }
            catch(error) { mmLog('characterIdentity','char','list-refresh-failed',error); }
            const refreshed = find();
            if (refreshed) return refreshed;
        }
        const card = await mmApi('getCharacter')(name);
        if (card?.name !== name || !/\.png$/i.test(card.avatar || '')) throw new Error('酒馆未返回该角色的头像 ID');
        return card.avatar;
    }
    // Same raw character endpoint and FormData fields used by the supplied character manager.
    async function mmRawFetch(path, body) {
        if(path==='/api/settings/save')throw Error('鱼板面禁止整体写入酒馆设置');
        const headerProvider = hostWindow.getRequestHeaders || hostWindow.SillyTavern?.getContext?.()?.getRequestHeaders;
        const headers = typeof headerProvider === 'function'
            ? { ...headerProvider() } : { 'Content-Type': 'application/json' };
        if (body instanceof FormData) delete headers['Content-Type'];
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        let response;
        try { response = await hostWindow.fetch(path, { method: 'POST', credentials: 'same-origin', headers, body, signal: controller.signal }); }
        catch (error) { if (controller.signal.aborted) throw new Error('酒馆请求超过15秒，写入结果待核对；编辑稿已保留'); throw error; }
        finally { clearTimeout(timer); }
        if (!response.ok) throw new Error('酒馆角色卡接口 ' + response.status + '：' + (await response.text()).slice(0,160));
        return response;
    }
    async function mmReadRawCharacter(avatarId) {
        if (typeof avatarId !== 'string' || !/\.png$/i.test(avatarId)) throw new Error('无法取得角色卡头像 ID，已阻止不完整读取');
        const full = await (await mmRawFetch('/api/characters/get', JSON.stringify({ avatar_url: avatarId }))).json();
        const card = full?.data?.name ? full.data : full;
        if (!card || typeof card !== 'object' || !Object.hasOwn(card,'description')) throw new Error('酒馆未返回完整角色卡正文');
        return { full, data: card, avatarId };
    }
    async function mmWriteRawCharacter(avatarId, edited, expectedName, worldbookName, embeddedBook, preRead = null) {
        const raw = preRead || await mmReadRawCharacter(avatarId);
        const card = raw.data;
        if (card.name !== expectedName) throw new Error('原始角色卡不是当前编辑的角色，已停止覆盖');
        const before = { ...card };
        const keys = ['description','first_mes','personality','scenario','mes_example','creator_notes','system_prompt','post_history_instructions'];
        for (const key of keys) card[key] = String(edited[key] || '');
        card.alternate_greetings = Array.isArray(edited.alternate_greetings) ? edited.alternate_greetings.map(String) : [];
        if(Array.isArray(edited.tags))card.tags=[...edited.tags];
        if (worldbookName) {
            card.worldbook = worldbookName;
            card.extensions = { ...(card.extensions || {}), world: worldbookName };
        }
        if (embeddedBook && Array.isArray(embeddedBook.entries)) {
            card.character_book = { ...(card.character_book || {}), name: embeddedBook.name || worldbookName,
                entries: embeddedBook.entries.map(e => ({ ...(e._mmEmbeddedRaw || {}),
                    comment: e.comment || '', keys: Array.isArray(e.keys) ? e.keys : [],
                    content: e.content || '', insertion_order: Number(e.insertion_order) || 1,
                    enabled: e.enabled !== false })) };
        }
        const dataKeys = [...keys,'alternate_greetings','tags','worldbook','extensions','character_book'];
        const changed = Object.fromEntries(dataKeys.filter(key => Object.hasOwn(card,key) &&
            JSON.stringify(card[key]) !== JSON.stringify(before[key])).map(key => [key,card[key]]));
        const legacyKeys = ['description','personality','scenario','first_mes','mes_example'];
        const v1 = Object.fromEntries(legacyKeys.filter(key => JSON.stringify(card[key]) !== JSON.stringify(before[key])).map(key => [key,card[key]]));
        let verified = raw;
        if (Object.keys(changed).length || Object.keys(v1).length) {
            const patch = {avatar:avatarId,...v1,data:changed};
            mmLog('writeCharacter', 'char', 'patch-start', '', mmRuntime.activeOperation?.char?.began,
                { fields:[...Object.keys(v1),...Object.keys(changed)], payloadChars:JSON.stringify(patch).length });
            await mmRawFetch('/api/characters/merge-attributes',JSON.stringify(patch));
            mmLog('writeCharacter', 'char', 'patch-done', '', mmRuntime.activeOperation?.char?.began);
            verified = await mmReadRawCharacter(avatarId);
            mmLog('writeCharacter', 'char', 'readback', '', mmRuntime.activeOperation?.char?.began);
        } else mmLog('writeCharacter', 'char', 'no-changes');
        const check = verified.data;
        const wrong = [...keys,'alternate_greetings'].filter(key => JSON.stringify(check[key] ?? (key === 'alternate_greetings' ? [] : '')) !== JSON.stringify(card[key]));
        if (embeddedBook && Array.isArray(embeddedBook.entries) &&
            JSON.stringify((check.character_book?.entries || []).map(e => e.content || '')) !==
            JSON.stringify(embeddedBook.entries.map(e => e.content || '')))
            throw new Error('角色卡内嵌世界书没有保存新正文');
        if (wrong.length) throw new Error('酒馆原始角色卡未保存：' + wrong.join('、'));
        mmSyncCharacterMetadata(avatarId, verified);
        return verified;
    }
    function mmSyncCharacterMetadata(avatarId, verified) {
        try {
            const ctx = hostWindow.SillyTavern?.getContext?.();
            const cached = (ctx?.characters || hostWindow.characters || []).find(card => card?.avatar === avatarId);
            if (!cached) return;
            // Reuse the verified card while preserving the active chat, identity and UI-only metadata.
            const fields = ['description','first_mes','personality','scenario','mes_example','creator_notes',
                'system_prompt','post_history_instructions','alternate_greetings','tags','worldbook','extensions','character_book'];
            const patch = Object.fromEntries(fields.filter(key => Object.hasOwn(verified.data,key)).map(key => [key, verified.data[key]]));
            Object.assign(cached, patch);
            cached.data = { ...cached.data, ...patch };
            mmLog('refreshCharacter','char','metadata-synced','',mmRuntime.activeOperation?.char?.began);
        } catch(error) { mmLog('refreshCharacter','char','failed-after-save',error); }
    }
    async function mmSelect(side, name, explicitId, forceFresh = false) {
        if (mmWriteLocked()) return false;
        const previousTarget = mmRuntime.target[side] && { ...mmRuntime.target[side] };
        if (typeof mmCloseExpandField === 'function' && mmRuntime.expandState?.side === side) {
            mmCloseExpandField({ commit: true, restoreFocus: false, side, reason: 'target-switch' });
        }
        mmPersistCurrent(side);
        mmInlineBusy(side,'read',true);
        const seq = ++mmRuntime.requestSeq[side];
        mmRuntime.loadedTarget[side] = null;
        const selectedPane = root.querySelector('#awmMian [data-mm-pane="' + side + '"]');
        if (selectedPane) { selectedPane.dataset.mmConnected = 'false'; selectedPane.querySelector('[data-mm-title]').title = '正在连接酒馆资料'; }
        mmRuntime.loadWaiters[side]?.reject(new Error('已切换读取目标'));
        mmRuntime.loadWaiters[side] = null;
        const began = Date.now();
        let target = null;
        try {
            let resolvedId = '', resolvedName = String(name || '').trim();
            const hasExplicitId = mmIsValidTargetId(side, explicitId);
            if (side === 'char') {
                const choices = mmCharacterChoices();
                if (hasExplicitId) {
                    const matched = choices.find(card => card.id === explicitId);
                    if (!matched) throw new Error('酒馆中找不到所选角色');
                    resolvedId = explicitId;
                    resolvedName = String(matched.name || resolvedName).trim();
                } else {
                    const matches = choices.filter(card => card.name === resolvedName);
                    if (!matches.length) throw new Error('酒馆中找不到 ' + resolvedName);
                    if (matches.length > 1) throw new Error('有同名 Character，请从列表指定角色');
                    resolvedId = matches[0].id || await mmCharacterIdentity(resolvedName);
                    if (seq !== mmRuntime.requestSeq[side]) return false;
                    if (!mmIsValidTargetId('char', resolvedId)) throw new Error('无法确定角色头像 ID，已阻止读取');
                }
            } else {
                const ids = mmApi('getPersonaIds')();
                if (!Array.isArray(ids)) throw new Error('酒馆返回的 User 列表无效');
                if (hasExplicitId) {
                    if (!ids.includes(explicitId)) throw new Error('酒馆中找不到所选 User');
                    resolvedId = explicitId;
                } else {
                    resolvedId = mmPersonaIdentity(resolvedName);
                    if (!mmIsValidTargetId('user', resolvedId)) throw new Error('无法定位 User 头像 ID，已阻止读取');
                }
            }
            target = { kind: 'existing', name: resolvedName, id: resolvedId };
            const previousKey = previousTarget ? mmDraftKey(side, previousTarget) : '';
            const nextKey = mmDraftKey(side, target);
            if (forceFresh) mmDeleteTargetDraft(side, nextKey);
            else if (previousTarget && previousKey !== nextKey) {
                clearTimeout(mmRuntime.autosaveTimers[side]);
                mmRuntime.currentDraft[side] = null;
                mmRuntime.rawCards[side] = null;
            }
            mmRuntime.target[side] = target;
            const drafts = mmNormalize(load()).mianmian.drafts[side];
            const saved = forceFresh ? null : mmFindOwnedDraft(side, target, drafts);
            let card, avatarData = '';
            const source = await mmApi(side === 'char' ? 'getCharacter' : 'getPersona')(resolvedId);
            if (seq !== mmRuntime.requestSeq[side]) return false;
            if (!source) throw new Error('酒馆未返回所选资料');
            if ((side === 'char' && source.avatar && source.avatar !== resolvedId) ||
                (side === 'user' && source.avatar_id !== resolvedId && source.avatar !== resolvedId))
                throw new Error('酒馆返回的资料与所选头像 ID 不一致');
            if (source.name) {
                if (hasExplicitId) { resolvedName = String(source.name).trim() || resolvedName; target = { kind: 'existing', name: resolvedName, id: resolvedId }; mmRuntime.target[side] = target; }
                else if (source.name !== resolvedName) throw new Error('酒馆返回的资料与所选头像 ID 不一致');
            } else if (side === 'user') throw new Error('酒馆返回的 User 资料缺少名称');
            let cardData = source?.data?.data || source?.data || source || {};
            if (side === 'char') {
                const avatarId = resolvedId;
                const raw = await mmReadRawCharacter(avatarId);
                if (seq !== mmRuntime.requestSeq[side]) return false;
                if (raw.avatarId !== resolvedId) throw new Error('原始角色卡头像 ID 与所选角色不一致');
                if (raw.data.name) {
                    if (hasExplicitId) { resolvedName = String(raw.data.name).trim() || resolvedName; target = { kind: 'existing', name: resolvedName, id: resolvedId }; mmRuntime.target[side] = target; }
                    else if (raw.data.name !== resolvedName) throw new Error('原始角色卡与所选角色名称不一致');
                }
                const typed = cardData;
                cardData = { ...raw.data, ...typed };
                if (!String(typed.description || '').trim()) cardData.description = raw.data.description || '';
                if (!Array.isArray(typed.first_messages) || !typed.first_messages.length || typed.first_messages.every(x => !String(x || '').trim()))
                    cardData.first_messages = [raw.data.first_mes || '', ...(raw.data.alternate_greetings || [])];
                // The helper's projected worldbook may be stale after an import or a chat switch.
                cardData.worldbook = raw.data.extensions?.world || raw.data.worldbook || '';
                cardData.first_mes = cardData.first_messages?.[0] || raw.data.first_mes || '';
                cardData.alternate_greetings = cardData.first_messages?.slice(1) || raw.data.alternate_greetings || [];
                mmRuntime.rawCards.char = raw;
            }
            const embedded = side === 'char' ? mmRuntime.rawCards.char?.data?.character_book : null;
            const hasEmbedded = embedded && (Array.isArray(embedded.entries) ? embedded.entries.length > 0 : embedded.entries && typeof embedded.entries === 'object' && Object.keys(embedded.entries).length > 0);
            let boundName = '';
            if (side === 'char') {
                try { boundName = mmApi('getCharWorldbookNames')(resolvedName)?.primary || ''; }
                catch (error) { mmLog('readBook',side,'binding-unavailable',error,began); }
            }
            const rawName = side === 'char' ? mmRuntime.rawCards.char?.data?.extensions?.world || mmRuntime.rawCards.char?.data?.worldbook || '' : '';
            const bookName = side === 'char'
                ? rawName || (hasEmbedded ? '' : boundName || mmBookName(side, source))
                : mmBookName(side, cardData) || mmBookName(side, source);
            if (side === 'char') mmLog('readBook',side,'source-names','',began,
                {bound:boundName,raw:rawName,helper:mmBookName(side,source),embedded:embedded?.name||'',selected:bookName});
            const standaloneBook = bookName && mmApi('getWorldbookNames')().includes(bookName);
            const book = standaloneBook ? await mmReadBook(bookName) : hasEmbedded ? mmReadEmbeddedBook(embedded, resolvedName) : bookName ? await mmReadBook(bookName) : { name: '', entries: [] };
            if (seq !== mmRuntime.requestSeq[side]) return false;
            mmLog('readBook',side,standaloneBook?'tavern-worldbook':hasEmbedded?'embedded-character-card':bookName?'missing-linked-book':'no-book','',began,
                {name:book.name||bookName||'',entries:book.entries.length});
            mmLog('readFields', side, `description:${String(cardData.description||'').length};greetings:${(cardData.first_messages||[]).length};entries:${book.entries.length}`);
            const fromTavern = mmEditorCard(resolvedName, cardData, book);
            if (side === 'char') fromTavern.data._mmCharTags = mmNativeCharTags(resolvedId) ?? (Array.isArray(mmRuntime.rawCards.char?.data?.tags) ? [...mmRuntime.rawCards.char.data.tags] : []);
            let sourceAvatar = '';
            try { sourceAvatar = side === 'char' ? await mmApi('getCharAvatarPath')(resolvedId) : mmApi('getPersonaAvatarPath')(resolvedId); }
            catch (err) { mmSilentError('mm-avatar-path', err); }
            if (seq !== mmRuntime.requestSeq[side]) return false;
            fromTavern.data.name = resolvedName;
            mmRuntime.loadedWorldbooks[side] = { name: book.name, entries: structuredClone(book.entries), failed: !!book._mmBookReadFailed, embedded: !!book._mmEmbedded };
            const verifiedSaved = saved && mmIsOwnedDraft(side, saved, target) ? saved : null;
            const savedHasBody = Boolean(verifiedSaved?.card?.data);
            card = savedHasBody ? mmCloneHostData(verifiedSaved.card) : fromTavern;
            card.data.name = resolvedName;
            if (book._mmBookReadFailed && !savedHasBody) card.data.character_book = book;
            if (side === 'char' && !card.data._mmCharTagsDirty) card.data._mmCharTags = [...fromTavern.data._mmCharTags];
            mmRuntime.preserveWorldbookDraft[side] = savedHasBody;
            avatarData = savedHasBody ? verifiedSaved.avatarData || sourceAvatar || '' : sourceAvatar || '';
            if (seq !== mmRuntime.requestSeq[side] || !mmRuntime.frames[side]?.isConnected) return false;
            const waiter = new Promise((resolve, reject) => {
                const timer = hostWindow.setTimeout(() => {
                    if (mmRuntime.loadWaiters[side]?.seq === seq) mmRuntime.loadWaiters[side] = null;
                    try { const snapshot=mmFrame(side)?.contentWindow?.__mmSnapshot?.();
                        if(snapshot?.card&&JSON.stringify(snapshot.card.data)===JSON.stringify(card.data)){resolve({name:card.data.name});return;}
                    }catch(err){mmSilentError('mm-timeout-snapshot',err);}
                    reject(new Error('编辑器等待超过 30 秒，请稍后刷新这一栏'));
                }, 30000);
                mmRuntime.loadWaiters[side] = { seq,
                    resolve: value => { clearTimeout(timer); resolve(value); },
                    reject: error => { clearTimeout(timer); reject(error); } };
            });
            mmApplyData(side, target, card, avatarData);
            const receipt = await waiter;
            if (seq !== mmRuntime.requestSeq[side] || !mmRuntime.frames[side]?.isConnected) return false;
            mmRuntime.loadedTarget[side] = resolvedId;
            mmRuntime.readFailed[side] = false;
            mmRuntime.readError[side] = '';
            if (selectedPane) { selectedPane.dataset.mmConnected = 'true'; selectedPane.querySelector('[data-mm-title]').title = '已连接酒馆资料：' + resolvedId; }
            const sourceHasContent = ['description','personality','scenario','first_mes','mes_example','creator_notes'].some(k => !!String(fromTavern.data[k]||'').trim()) ||
                fromTavern.data.alternate_greetings.length > 0 || book.entries.length > 0;
            mmLog('read', side, book._mmBookReadFailed ? 'bookFailed' : sourceHasContent ? 'rendered' : 'sourceEmpty',
                book._mmBookReadFailed ? '关联世界书未读取成功' : sourceHasContent ? '' : '酒馆接口返回空设定、空开场白和空世界书', began);

            mmStatus(side,book._mmBookReadFailed?'正文已读取，世界书未读到，可稍后刷新':'',!!book._mmBookReadFailed);
            return true;
        } catch (err) { if (seq === mmRuntime.requestSeq[side]) {
            mmRuntime.loadedTarget[side] = null;
            mmRuntime.rawCards[side] = null;
            mmRuntime.loadedWorldbooks[side] = null;
            if (!mmRuntime.frames[side]?.isConnected) {
                mmLog('read', side, 'aborted-disposed', err, began);
                return false;
            }
            const ownedDraft = !forceFresh && target ? mmFindOwnedDraft(side, target, mmNormalize(load()).mianmian.drafts) : null;
            if (ownedDraft) {
                const draftCard = mmCloneHostData(ownedDraft.card);
                if (target.name) draftCard.data.name = target.name;
                mmApplyData(side, target, draftCard, ownedDraft.avatarData || '');
                mmLog('isolation', side, 'failed-restored-own-draft', err, began);
                mmStatus(side, '读取未完成，已恢复当前资料草稿（未连接酒馆）：' + err.message, true);
            } else {
                const failedTarget = target || { kind: 'placeholder', name: String(name || '').trim(), id: '' };
                const blankCard = mmEditorCard(failedTarget.name || (side === 'char' ? 'CHAR' : 'User'), {}, null);
                mmApplyData(side, failedTarget, blankCard, '', { readFailed: true, errorMessage: err.message });
                mmLog('isolation', side, 'failed-locked', err, began);
                mmStatus(side, '读取未完成：' + err.message + '（已锁定保存，请刷新重试）', true);
            }
            mmLog('read', side, 'failed', err, began);
            return false;
        } } finally { if (seq === mmRuntime.requestSeq[side]) mmInlineBusy(side,'read',false); }
    }
    function mmNew(side, name) {
        const clean = String(name || '').trim();
        if (!clean || clean === 'current') return toast('请输入有效名称', 'warning');
        if (mmNames(side).includes(clean)) return toast('酒馆已有同名项目，请在搜索框选择', 'warning');
        if (typeof mmCloseExpandField === 'function' && mmRuntime.expandState?.side === side) {
            mmCloseExpandField({ commit: true, restoreFocus: false, side, reason: 'new-target' });
        }
        mmPersistCurrent(side);
        ++mmRuntime.requestSeq[side];
        const target = { kind: 'new', name: clean, id: clean };
        mmRuntime.rawCards[side] = null;
        mmRuntime.loadedTarget[side] = null;
        mmRuntime.loadedWorldbooks[side] = null;
        mmRuntime.preserveWorldbookDraft[side] = false;
        const saved = mmFindOwnedDraft(side, target, mmNormalize(load()).mianmian.drafts);
        mmApplyData(side, target, saved?.card ? mmCloneHostData(saved.card) : mmEditorCard(clean, {}, null), saved?.avatarData || '');
        if (!saved) {
            if (mmRuntime.ready[side]) mmPost(side, { action: 'templateNew', name: clean });
            else mmRuntime.pendingTemplate = { side, name: clean };
        }
        toast('已建立面面模板稿；尚未写入酒馆', 'success');
    }
    function mmOpenConfirm(title, detail, action, confirmLabel = '确认写入') {
        const box = root.getElementById('awmMianConfirm');
        if (!box) return;
        box.querySelector('[data-mm-confirm-title]').textContent = title;
        box.querySelector('[data-mm-confirm-detail]').textContent = detail;
        box.style.display = 'flex';
        const ok = box.querySelector('[data-mm-confirm-ok]');
        const cancel = box.querySelector('[data-mm-confirm-cancel]');
        ok.textContent = confirmLabel;
        cancel.onclick = () => {
            box.style.display = 'none';
            const side = ['char','user'].find(s => mmRuntime.activeOperation[s]);
            if (side) { const operation = mmRuntime.activeOperation[side]; mmLog('overwrite', side, 'cancelled'); mmEndOperation(side, operation); }
            mmRuntime.pendingWrite?.(); mmRuntime.pendingWrite = null;
        };
        ok.onclick = async () => {
            if (ok.disabled) return;
            ok.disabled = true; const label = ok.textContent; ok.textContent = '……';
            try { await action(); box.style.display = 'none'; }
            catch (err) { toast('写入或核对未完成：' + err.message, 'error'); }
            finally { ok.disabled = false; ok.textContent = label; mmRuntime.pendingWrite?.(); mmRuntime.pendingWrite = null; }
        };
    }
    const mmPendingBookRenames = new Map();
    async function mmFinishBookRename(side, target, name) {
        const key=side+':'+target.id, pending=mmPendingBookRenames.get(key);
        if(!pending || pending.name!==name)return;
        const {oldName,source,written}=pending;
        try {
            const latest=await (await mmSettingsFetch('/api/worldinfo/get',{name})).json();
            if(!mmCardEqual(latest.entries,written.entries))throw Error('新世界书内容发生变化，旧书暂时保留');
            const native=await import('/scripts/world-info.js');
            if(typeof native.updateWorldInfoList!=='function')throw Error('世界书列表刷新接口不可用，旧书暂时保留');
            await native.updateWorldInfoList();
            if(mmApi('getWorldbookNames')().includes(oldName)){
                const old=await (await mmSettingsFetch('/api/worldinfo/get',{name:oldName})).json();
                if(!mmCardEqual(old,source))throw Error('原世界书已被其他操作修改，旧书暂时保留');
                await mmSettingsFetch('/api/worldinfo/delete',{name:oldName});
            }
            native.worldInfoCache?.delete(oldName);
            await native.updateWorldInfoList();
            if(mmApi('getWorldbookNames')().includes(oldName))throw Error('旧名称仍在世界书列表中');
            mmPendingBookRenames.delete(key);
            mmRuntime.bookClaims.delete(side+':'+target.id+':'+oldName);
            mmLog('renameWorldbook',side,'completed','',undefined,{oldName,newName:name});
        } catch(error) {
            mmLog('renameWorldbook',side,'cleanup-pending',error,undefined,{oldName,newName:name});
            throw Error('新名称已保存并绑定，改名清理未完成：'+error.message+'；请重试保存');
        }
    }
    async function mmStoreBook(side, book, target, oldBookName) {
        let name = String(book.name || (book.entries?.length ? target.name+' 世界书' : '')).trim();
        if (!name) return '';
        if (book._mmBookReadFailed) throw new Error('世界书读取失败，不能覆盖');
        const known = mmApi('getWorldbookNames')();
        let exists = known.includes(name);
        if (exists && name !== oldBookName && !mmRuntime.bookClaims.has(side+':'+target.id+':'+name)) {
            const original = mmRuntime.loadedWorldbooks[side];
            if (original?.embedded && original.name === name) {
                const previous = await mmApi('getWorldbook')(name);
                const same = Array.isArray(previous) && previous.length === original.entries.length &&
                    previous.every((entry,i) => entry.name === original.entries[i].comment &&
                        String(entry.content||'').replace(/\r\n?/g,'\n') === String(original.entries[i].content||'').replace(/\r\n?/g,'\n'));
                if (!same) {
                    const base = name; let number = 2;
                    while (known.includes(name)) name = base+' ('+(number++)+')';
                    book.name = name; exists = false;
                    mmLog('writeBook',side,'import-name-collision','',mmRuntime.activeOperation[side]?.began,{original:base,created:name});
                }
            } else throw new Error('世界书名称与其他世界书重名，请修改名称');
        }
        const native=await import('/scripts/world-info.js');
        if(typeof native.createWorldInfoEntry!=='function'||typeof native.saveWorldInfo!=='function')
            throw Error('酒馆原生世界书接口不可用，未覆盖');
        const edits=book.entries||[];
        // 编辑器允许改世界书名。条目 UID 属于原书，不能拿新名称下的空书校验旧 UID。
        // 先从当前资料所绑定的原书读取完整原生条目，再迁移到新名称。
        const originalName=String(oldBookName||'').trim();
        const renaming=!!originalName && originalName!==name && known.includes(originalName) && !exists;
        const sourceName=renaming?originalName:name;
        if(originalName && originalName!==name && !known.includes(originalName) &&
           mmRuntime.loadedWorldbooks[side]?.name===originalName)
            throw Error('原关联世界书已不存在，已停止重命名，未改动世界书');
        const live=exists||renaming
            ?await (await mmSettingsFetch('/api/worldinfo/get',{name:sourceName})).json()
            :{entries:{}};
        if(!live.entries||Array.isArray(live.entries)||typeof live.entries!=='object')throw Error('世界书原始数据无法读取，未覆盖');
        const renameKey=side+':'+target.id;
        const pendingRename=mmPendingBookRenames.get(renameKey);
        if(pendingRename && pendingRename.name!==name)throw Error('上次改名尚未完成，请先用上次的新名称保存，再次改名');
        const renameSource=renaming?structuredClone(live):null;
        mmLog('writeBook',side,'source-resolved','',undefined,{oldName:originalName,newName:name,sourceName,renaming,entryCount:edits.length});
        const before=structuredClone(live.entries),written=[];
        const snapshot=mmRuntime.loadedWorldbooks[side];
        const knownUids=new Set((snapshot?.name===sourceName?snapshot.entries:[]).map(e=>e._mmRaw?.uid).filter(Number.isInteger));
        const retained=new Set();
        for(const e of edits){
            const uid=e._mmRaw?.uid ?? (/^wb_\d+$/.test(String(e.id))?Number(String(e.id).slice(3)):null);
            let entry;
            if(uid!==null){
                entry=live.entries[uid];
                if(!entry)throw Error('世界书条目已在酒馆删除，请重新读取后再保存');
                if(retained.has(uid))throw Error('世界书条目 ID 重复，未覆盖');
            }else{
                entry=native.createWorldInfoEntry(name,live);
                if(!entry)throw Error('世界书默认条目创建失败');

            }
            entry.comment=String(e.comment??'');
            entry.content=String(e.content||'');entry.key=Array.isArray(e.keys)?e.keys:[];
            retained.add(entry.uid);written.push(entry.uid);
        }
        for(const uid of knownUids)if(!retained.has(uid))delete live.entries[uid];
        if(!exists){const created=await mmApi('createWorldbook')(name,[]);if(!created)throw Error('世界书未创建成功：'+name);}
        await native.saveWorldInfo(name,live,true);
        mmRuntime.bookClaims.add(side+':'+target.id+':'+name);
        const check=await (await mmSettingsFetch('/api/worldinfo/get',{name})).json();
        const norm=v=>String(v||'').replace(/\r\n?/g,'\n');
        if(edits.some((e,i)=>{const a=check.entries?.[written[i]];return !a||String(a.comment??'')!==String(e.comment??'')||norm(a.content)!==norm(e.content)||JSON.stringify(a.key||[])!==JSON.stringify(e.keys||[]);}))
            throw Error('世界书写入回读不一致：'+name);
        for(const [uid,original] of Object.entries(before)){
            const a=check.entries?.[uid];if(!a)continue;
            const metadata=e=>({...e,comment:undefined,content:undefined,key:undefined});
            if(JSON.stringify(metadata(a))!==JSON.stringify(metadata(original)))throw Error('世界书原条目参数核对不一致：'+uid);
        }
        const actual=await mmApi('getWorldbook')(name);
        if(renaming || pendingRename)mmPendingBookRenames.set(renameKey,{
            oldName:pendingRename?.oldName||originalName,name,
            source:pendingRename?.source||renameSource,written:structuredClone(check)
        });
        book.name=name;
        edits.forEach((e,i)=>{e._mmRaw=structuredClone(actual.find(a=>a.uid===written[i]));});
        mmRuntime.loadedWorldbooks[side] = {name,entries:structuredClone(book.entries||[]),failed:false,embedded:false};
        mmLog('writeBook',side,'verified',null,null,{name,count:actual.length,uids:actual.map(e=>e.uid)});
        return name;
    }
    function mmBoundCharBook(target, raw) {
        const linked = raw?.data?.extensions?.world || raw?.data?.worldbook || '';
        if (linked) return linked;
        try { return mmApi('getCharWorldbookNames')(target.name)?.primary || ''; }
        catch (error) {
            mmLog('bindWorldbook','char','helper-unavailable',error);
            return '';
        }
    }
    async function mmEnsureCharBookLink(target, name, raw) {
        let card = raw || await mmReadRawCharacter(target.id);
        if (card.data.extensions?.world !== name || card.data.worldbook !== name) {
            mmLog('bindWorldbook','char','card-link-start','',mmRuntime.activeOperation.char?.began,{name});
            await mmRawFetch('/api/characters/merge-attributes',JSON.stringify({
                avatar:target.id,data:{worldbook:name,extensions:{...(card.data.extensions||{}),world:name}}
            }));
            card = await mmReadRawCharacter(target.id);
        }
        if (card.data.extensions?.world !== name && card.data.worldbook !== name)
            throw new Error('角色卡世界书关联未写入：'+name);
        if (card !== raw) mmSyncCharacterMetadata(target.id, card);
        mmLog('bindWorldbook','char','verified','',mmRuntime.activeOperation.char?.began,
            {name,cardWorldbook:card.data.worldbook||'',cardExtensionWorld:card.data.extensions?.world||''});
        return card;
    }
    async function mmConfirmPersona(id, expected) {
        const ctx=hostWindow.SillyTavern?.getContext?.();
        const read = settings => {
            const descriptor = settings?.persona_descriptions?.[id];
            return descriptor && { ...descriptor, name: settings.personas?.[id] };
        };
        const matches = persona => persona && Object.entries(expected).every(([key,value])=>persona[key]===value);
        let confirmed;
        if(typeof ctx?.saveSettingsDebounced?.flush==='function'){
            try {
                const pending = ctx.saveSettingsDebounced.flush();
                const result = await pending;
                const acknowledged = result === true || result?.ok === true
                    || (typeof pending?.then === 'function' && result !== false && result?.ok !== false);
                const local = acknowledged && (read(ctx.powerUserSettings) || mmApi('getPersona')(id));
                if(matches(local)){
                    confirmed=local;
                    mmLog('writePersona','user','flush-verified');
                }
            } catch(error) { mmLog('writePersona','user','flush-unverified',error); }
        }
        if(!confirmed){
            const end=Date.now()+15000;let pause=300;
            while(true){
                const persona=read((await mmBackupServerSettings()).power_user);
                if(matches(persona)){confirmed=persona;break;}
                if(Date.now()>=end)throw Error('User 人设尚未通过服务器保存核验，编辑稿已保留');
                await new Promise(r=>hostWindow.setTimeout(r,pause));pause=Math.min(2000,pause*2);
            }
        }
        if(mmApi('getCurrentPersonaId')()===id){
            const field=root.getElementById('persona_description');
            if(field && expected.description!==undefined)field.value=expected.description;
            // Native helper refreshes the avatar list, but not this description control.
            try{const native=await import('/scripts/personas.js');if(native.user_avatar===id)native.setPersonaDescription();}
            catch(error){mmLog('writePersona','user','native-ui-refresh-unavailable',error.message);}
        }
        return confirmed;
    }
    async function mmWriteBookOnly(side, message, target) {
        const book=message.card.data.character_book;
        let oldName='';
        if (side==='char') {
            const raw=await mmReadRawCharacter(target.id);
            oldName=mmBoundCharBook(target,raw);
        } else oldName=mmApi('getPersona')(target.id)?.lorebook || '';
        const name=await mmStoreBook(side,book,target,oldName);
        if (!name) throw new Error('没有可写入的世界书');
        if (side==='char') {
            mmRuntime.rawCards.char=await mmEnsureCharBookLink(target,name);
        } else {
            await mmApi('updatePersonaWith')(target.id,p=>({...p,lorebook:name}),{render:'none'});
            await mmConfirmPersona(target.id,{lorebook:name});
        }
        await mmFinishBookRename(side,target,name);
        mmFrame(side)?.contentWindow?.__mmBookSaved?.(book);
        mmLog('bindWorldbook',side,'verified',null,null,{name});
    }
    function mmBookNeedsWrite(side, book, target, oldName, requestedName) {
        if (target.kind !== 'existing' || mmPendingBookRenames.has(side+':'+target.id)) return true;
        const original=mmRuntime.loadedWorldbooks[side];
        if (!original || original.failed || original.name !== requestedName) return true;
        if (oldName !== requestedName && !(original.embedded && !oldName)) return true;
        const entries=book.entries||[], previous=original.entries||[];
        const normalizeText=value=>String(value??'').replace(/\r\n?/g,'\n');
        const entryId=entry=>entry._mmRaw?.uid??entry.id;
        return entries.length!==previous.length || entries.some((entry,index)=>{
            const before=previous[index];
            return entryId(entry)!==entryId(before) || String(entry.comment??'')!==String(before.comment??'')
                || normalizeText(entry.content)!==normalizeText(before.content)
                || JSON.stringify(entry.keys||[])!==JSON.stringify(before.keys||[])
                || (original.embedded && (entry.enabled!==before.enabled || entry.insertion_order!==before.insertion_order));
        });
    }
    async function mmWrite(side, message, target) {
        const began = mmRuntime.activeOperation?.[side]?.began || Date.now();
        mmLog('write', side, 'precheck', '', began);
        const data = message.card?.data;
        if (!data || !target) throw new Error('编辑内容或目标为空');
        const isChar = side === 'char';
        const editedName = String(data.name || '').trim();
        if (editedName !== target.name) throw new Error('编辑器名称与所选目标不一致，请重新选择或新建');
        const name = target.name;
        if (!name || name === 'current') throw new Error('目标名称无效');
        const book = data.character_book || { name:'', entries:[] };
        let bookName = String(book.name || (book.entries?.length ? name+' 世界书' : '')).trim();
        if (book._mmBookReadFailed || (mmRuntime.loadedWorldbooks[side]?.failed && mmRuntime.loadedWorldbooks[side]?.name === bookName))
            throw new Error('关联世界书读取失败，请先重新读取，不能覆盖');
        const existingRaw = isChar && target.kind === 'existing' ? await mmReadRawCharacter(target.id) : null;
        const existing = target.kind === 'existing'
            ? (isChar ? { ...existingRaw.data, avatar: existingRaw.avatarId,
                worldbook: existingRaw.data.worldbook || existingRaw.data.extensions?.world || null }
                : await mmApi('getPersona')(target.id)) : null;
        mmLog(isChar ? 'writeCharacter' : 'writePersona', side, existing ? 'live-read' : 'new-target', '', began);
        if (!isChar && existing && existing.avatar_id !== target.id && existing.avatar !== target.id)
            throw new Error('User 头像 ID 与所选资料不一致，已停止覆盖');
        if (target.kind === 'existing' && !existing) throw new Error('酒馆中找不到所选资料');
        if (target.kind === 'existing' && mmRuntime.loadedTarget[side] !== target.id)
            throw new Error('请先重新选择并成功读取该资料，再覆盖酒馆原资料');
        if (target.kind === 'existing' && (!isChar || existing.name) && existing.name !== target.name)
            throw new Error('酒馆返回的资料名称与所选目标不同，已停止覆盖');
        if (isChar && target.kind === 'existing' && mmRuntime.rawCards.char?.avatarId !== target.id)
            throw new Error('原始角色卡头像 ID 与所选目标不同，已停止覆盖');
        if (isChar && target.kind === 'existing' && !mmRuntime.rawCards.char?.data)
            throw new Error('完整原始角色卡尚未读取，已阻止覆盖');
        const oldBookName = existing ? (isChar ? mmBoundCharBook(target,existingRaw) : mmBookName(side,existing)) : '';
        const embeddedSource = isChar && mmRuntime.loadedWorldbooks.char?.embedded;
        const avatar = String(message.avatarData || '');
        let avatarBlob = null;
        if (avatar.startsWith('data:image/')) avatarBlob = await (await fetch(avatar)).blob();
        const textFields = ['description','personality','scenario','mes_example','creator_notes','system_prompt','post_history_instructions'];
        const applyChar = current => {
            for (const key of textFields) current[key] = String(data[key] || '');
            const greetings = [String(data.first_mes || ''), ...(Array.isArray(data.alternate_greetings) ? data.alternate_greetings.map(String) : [])];
            current.first_messages = greetings.length === 1 && !greetings[0] ? [] : greetings;
            current.worldbook = bookName || null;
            if (avatarBlob) current.avatar = avatarBlob;
            return current;
        };
        const applyUser = current => {
            current.description = String(data.description || '');
            current.lorebook = bookName;
            if (avatarBlob) current.avatar = avatarBlob;
            return current;
        };
        const bookChanged=mmBookNeedsWrite(side,book,target,oldBookName,bookName);
        if(bookChanged)bookName=await mmStoreBook(side, book, target, oldBookName);
        else{
            bookName=oldBookName;
            mmLog('writeBook',side,'unchanged','',began);
        }
        let confirmedPersona=null;
        if (target.kind === 'new') {
            if (mmNames(side).includes(name)) throw new Error('酒馆中已存在同名资料');
            const created = await mmApi(isChar ? 'createCharacter' : 'createPersona')(name, isChar ? applyChar({}) : applyUser({}));
            if (!created) throw new Error('酒馆没有确认创建成功');
        } else if (!isChar) {
            mmLog('writePersona', side, 'patch-start', '', began);
            await mmApi('updatePersonaWith')(target.id, applyUser, { render:'none' });
            confirmedPersona=await mmConfirmPersona(target.id,{name,description:String(data.description||''),lorebook:bookName});
            mmLog('writePersona', side, 'patch-done', '', began);
        }
        let writeTargetId = target.id, writtenRawCharacter = null;
        if (isChar) {
            const avatarId = target.kind === 'existing' ? target.id : await mmCharacterIdentity(name);
            writeTargetId = avatarId;
            mmLog('writeCharacter', side, 'patch-start', '', began);
            writtenRawCharacter = await mmWriteRawCharacter(avatarId, {
                ...data, tags: Array.isArray(data._mmCharTags) ? data._mmCharTags : undefined, first_mes: String(data.first_mes || ''),
                alternate_greetings: Array.isArray(data.alternate_greetings) ? data.alternate_greetings : []
            }, name, bookName, embeddedSource && bookChanged ? book : null, existingRaw);
            if (bookName) {
                mmLog('bindWorldbook', side, 'begin', '', began);
                const linked=await mmEnsureCharBookLink({id:avatarId,name},bookName,writtenRawCharacter);
                writtenRawCharacter=linked;
            }
        }
        // Verify core fields immediately. If an API rejects extra character fields, report it.
        mmLog(isChar ? 'writeCharacter' : 'writePersona', side, 'saved', '', began);
        mmLog(isChar ? 'verifyCharacter' : 'verifyPersona', side, 'start', '', began);
        const newId = target.kind === 'new' && !isChar ? mmPersonaIdentity(name) : writeTargetId;
        if(!isChar && target.kind==='new')confirmedPersona=await mmConfirmPersona(newId,{name,description:String(data.description||''),lorebook:bookName});
        const after = isChar ? null : { ...existing, ...confirmedPersona, avatar_id:newId };
        mmLog(isChar ? 'verifyCharacter' : 'verifyPersona', side, 'readback', '', began);
        const expected = isChar ? applyChar({}) : applyUser({});
        const keys = isChar ? ['description','creator_notes','first_messages','worldbook'] : ['description','lorebook'];
        const rawAfter = isChar ? writtenRawCharacter.data : null;
        const actual = isChar ? { ...after, description: rawAfter.description, creator_notes: rawAfter.creator_notes,
            first_messages: (rawAfter.first_mes || (rawAfter.alternate_greetings || []).length)
                ? [rawAfter.first_mes || '', ...(rawAfter.alternate_greetings || [])] : [],
            worldbook: rawAfter.worldbook || rawAfter.extensions?.world || after?.worldbook || null } : after;
        const mismatch = keys.filter(k => JSON.stringify(actual?.[k] ?? (k === 'worldbook' ? null : '')) !== JSON.stringify(expected[k]));
        if (mismatch.length) throw new Error('酒馆未保存这些字段：' + mismatch.join('、') + '；请核对酒馆原资料');
        mmLog(isChar ? 'verifyCharacter' : 'verifyPersona', side, 'verified', '', began);
        await mmFinishBookRename(side,target,bookName);
        mmFrame(side)?.contentWindow?.__mmBookSaved?.(book);
        if (side === 'char') mmSaveNativeCharTags(newId, Array.isArray(data._mmCharTags) ? data._mmCharTags : []);
        if (side === 'user') {
            const id = newId;
            mmSavePersonaTags(id, Array.isArray(message.userTags) ? message.userTags : data._mmUserTags || []);
        }
        if (target.kind === 'new') {
            const value = mmNormalize(load()), oldKey = mmDraftKey(side, target);
            const nextTarget = { kind:'existing', name, id:newId };
            const draft = value.mianmian.drafts[side][oldKey];
            delete value.mianmian.drafts[side][oldKey];
            if (draft) value.mianmian.drafts[side][mmDraftKey(side,nextTarget)] = { ...draft,target:nextTarget };
            value.mianmian.active[side] = mmDraftKey(side,nextTarget);
            mmWriteData(value); mmRuntime.target[side] = nextTarget;
            mmRuntime.loadedTarget[side] = newId;
        }
        mmLog('write', side, 'verified', '', began);
        toast(target.kind === 'new' ? '已在酒馆新建并核对' : '已覆盖并核对酒馆资料','success');
    }
    function mmStatus(side, text, failed = false) {
        clearTimeout(mmRuntime.statusTimers[side]);
        mmRuntime.status[side] = {text, failed};
        const doc = mmFrame(side)?.contentDocument;
        let el = doc?.getElementById('mmOperationStatus');
        if (!el && doc?.querySelector('.mm-title-status-row')) {
            el = doc.createElement('div'); el.id = 'mmOperationStatus';
            el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
            el.style.cssText = 'font-size:11px;line-height:1.35;text-align:right;overflow-wrap:anywhere';
            doc.querySelector('.mm-title-status-row').appendChild(el);
        }
        if (el) { el.textContent = text; el.style.color = failed ? '#b94040' : 'inherit'; }
        if (text && text !== '……' && !text.startsWith('等待酒馆回执')) {
            const status = mmRuntime.status[side];
            mmRuntime.statusTimers[side] = hostWindow.setTimeout(() => {
                if (mmRuntime.status[side] !== status) return;
                mmRuntime.status[side] = null;
                mmFrame(side)?.contentDocument?.getElementById('mmOperationStatus')?.replaceChildren();
            },60000);
        }
    }
    function mmWriteLocked() { return ['char','user'].some(s => mmRuntime.activeOperation[s]); }
    async function mmRunWrite(side, message, bookOnly = false) {
        if (mmWriteLocked()) return;
        if (mmRuntime.readFailed?.[side]) {
            mmInlineBusy(side,'overwrite',false);
            mmLog('write', side, 'blocked-read-failed');
            mmStatus(side,'当前资料读取失败，已阻止覆盖，请先刷新重试',true);
            toast('当前资料读取失败，已阻止覆盖，请先刷新重试','error');
            return;
        }
        const target = mmRuntime.target[side] && {...mmRuntime.target[side]};
        const targetKey = mmDraftKey(side, target);
        if (!target || target.kind === 'placeholder' || !message?.card || !targetKey) {
            mmInlineBusy(side,'overwrite',false);
            mmLog('write', side, 'blocked-uncertain-identity');
            mmStatus(side,'请先选择酒馆资料或新建',true); return;
        }
        if (mmDraftKey(side, mmRuntime.loadedCardTarget?.[side]) !== targetKey) {
            mmInlineBusy(side,'overwrite',false);
            mmLog('write', side, 'blocked-loaded-mismatch');
            mmStatus(side,'编辑器内容与所选目标不一致，已阻止覆盖',true); return;
        }
        if (target.kind === 'existing' && mmRuntime.loadedTarget[side] !== target.id) {
            mmInlineBusy(side,'overwrite',false); mmStatus(side,'尚未连接此资料，请重新选择',true); return;
        }
        const operation = mmBeginOperation(side, target, bookOnly ? 'add-world-entry' : 'overwrite');
        const snapshot = structuredClone(message);
        mmDraftSave(side, snapshot, true);
        mmLog(operation.kind,side,'button-clicked');
        mmInlineBusy(side,'overwrite',true);
        mmStatus(side,'……');
        root.querySelectorAll('#'+PANEL_ID+' .awm-tab').forEach(el=>el.disabled=true);
        const slow = setTimeout(()=>{mmStatus(side,'等待酒馆回执，编辑稿已保留');mmLog('write',side,'waiting',null,operation.began)},8000);
        try {
            if (bookOnly) await mmWriteBookOnly(side,snapshot,target);
            else await mmWrite(side,snapshot,target);
            if (side === 'char' && !bookOnly) {
                snapshot.card.data._mmCharTagsDirty = false;
                mmFrame(side)?.contentWindow?.__mmTagsSaved?.();
            }
            mmDraftSave(side,snapshot,true,target);
            mmStatus(side,(bookOnly?'世界书已写入':'已覆盖')+' · '+target.name);
        } catch(error) {
            mmLog('write',side,'failed',error,operation.began);
            mmStatus(side,'未完成：'+error.message,true);
            toast('写入未完成：'+error.message,'error');
        } finally {
            clearTimeout(slow); mmInlineBusy(side,'overwrite',false); mmEndOperation(side,operation);
            root.querySelectorAll('#'+PANEL_ID+' .awm-tab').forEach(el=>el.disabled=false);
        }
    }
    function mmHandleWrite(side,message) { return mmRunWrite(side,message); }
    function mmOnMessage(event) {
        const msg = event.data;
        if (!msg || msg.source !== 'mianmian-editor') return;
        const side = Object.keys(mmRuntime.frames).find(s => mmRuntime.frames[s]?.isConnected && mmRuntime.frames[s]?.contentWindow === event.source);
        if (!side) return;
        const panel = root.getElementById(PANEL_ID);
        if (!panel || panel.style.display === 'none') return;
        if (msg.action === 'ready') {
            mmRuntime.ready[side] = true;
            if (mmRuntime.status[side]) mmStatus(side,mmRuntime.status[side].text,mmRuntime.status[side].failed);
            mmPost(side, { action: 'collectionLoad', collection: mmNormalize(load()).mianmian.collections[side] });
            if (mmRuntime.pendingLoad[side]) {
                const pending = mmRuntime.pendingLoad[side];
                mmRuntime.pendingLoad[side] = null;
                mmApplyData(side, pending.target, pending.card, pending.avatarData, pending.options || {});
            }
            if (mmRuntime.pendingTemplate?.side === side) {
                const name = mmRuntime.pendingTemplate.name;
                mmRuntime.pendingTemplate = null;
                mmPost(side, { action: 'templateNew', name });
            }
        } else if (msg.action === 'inlineAction') {
            if(side==='user'&&msg.command==='importUserCard')mmImportUserCard();
            if(side==='user'&&msg.command==='exportUserCard')mmExportUserCard();
            if(side==='user'&&msg.command==='convertUserCard')mmConvertUserCard();
            if (msg.command === 'new') root.querySelector('#awmMian [data-mm-pane="'+side+'"] [data-mm-new]')?.click();
            if (msg.command === 'save') root.querySelector('#awmMian [data-mm-pane="'+side+'"] [data-mm-save]')?.click();
            if (msg.command === 'overwrite') mmHandleWrite(side, mmFrame(side)?.contentWindow?.__mmSnapshot?.());
        }
        else if (msg.action === 'retryLoad') {
            mmFrame(side)?.__mmRetryLoad?.();
        }
        else if (msg.action === 'saveDraft') mmDraftSave(side, msg);
        else if (msg.action === 'draftChanged') mmDebounceDraft(side, msg);
        else if (msg.action === 'collectionChanged') {
            const value = mmNormalize(load());
            value.mianmian.collections[side] = msg.collection;
            try { mmWriteData(value); } catch (err) { toast('合集保存失败：' + err.message, 'error'); }
        }
        else if (msg.action === 'overwriteClick') mmLog('overwrite', side, 'editor-request');
        else if (msg.action === 'bookAdded') mmRunWrite(side, msg, true);
        else if (msg.action === 'editorError') mmLog('editor',side,'failed',msg.error);
        else if (msg.action === 'overwrite') mmHandleWrite(side, msg);
        else if (msg.action === 'loaded') {
            const target = mmRuntime.target[side];
            if (target?.name && msg.receipt?.name && msg.receipt.name !== target.name) { mmLog('render',side,'stale-receipt'); return; }
            // Keep the original worldbook snapshot for the next overwrite comparison.
        }
        else if (msg.action === 'focus') mmSetActive(side);
    }
    function mmSetActive(side) {
        if (mmRuntime.active !== side) {
            if (typeof mmCloseExpandField === 'function' && mmRuntime.expandState?.side && mmRuntime.expandState.side !== side) {
                mmCloseExpandField({ commit: true, restoreFocus: false, reason: 'side-switch' });
            }
            try { mmFrame(mmRuntime.active)?.contentWindow?.__mmBrushClear?.(); } catch (_) {}
            root.querySelector('#awmMian [data-mm-brush]')?.classList.remove('active');
        }
        mmRuntime.active = side;
        const host = root.getElementById('awmMian');
        if (!host) return;
        host.dataset.active = side;
        host.querySelectorAll('[data-mm-pane]').forEach(p => p.classList.toggle('awm-mm-active', p.dataset.mmPane === side));
        mmEnsurePaneMounted(side, host);
        mmRenderPendingTags();
        awmSyncNav();
    }
    const mmPendingEditors = { char: null, user: null };
    const mmDismissedTags = new WeakMap();
    function mmUnclosedTags(value) {
        const stack = [];
        const tags = /<\/?([^\s<>/]+)(?:\s[^<>]*?)?\s*\/?>/g;
        const voidTags = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
        for (const match of String(value || '').matchAll(tags)) {
            const full = match[0], name = match[1];
            if (full.startsWith('</')) {
                const index = stack.findLastIndex(item => item.name === name);
                if (index >= 0) stack.splice(index, 1);
            } else if (!full.endsWith('/>') && !voidTags.has(name.toLowerCase())) {
                stack.push({ name, at: match.index });
            }
        }
        return stack;
    }
    function mmRenderPendingTags() {
        const host = root.getElementById('awmMian');
        const box = host?.querySelector('[data-mm-pending-tags]');
        if (!box) return;
        const state = mmPendingEditors[mmRuntime.active];
        box.replaceChildren();
        if (!state?.editor?.isConnected || state.editor.hidden) return;
        const hidden = mmDismissedTags.get(state.editor) || new Set();
        for (const item of mmUnclosedTags(state.editor.value)) {
            const key = item.name + ':' + item.at;
            if (hidden.has(key)) continue;
            const button = root.createElement('button');
            button.type = 'button'; button.className = 'awm-btn';
            button.textContent = '</' + item.name + '>';
            button.title = '点击插入；双击从工具栏隐藏';
            let timer = null;
            button.addEventListener('click', event => {
                if (event.detail > 1) { clearTimeout(timer); return; }
                const editor = state.editor;
                const start = editor.selectionStart, end = editor.selectionEnd, value = editor.value;
                const insert = () => {
                    if (!button.isConnected || mmPendingEditors[mmRuntime.active]?.editor !== editor ||
                        editor.value !== value || editor.selectionStart !== start || editor.selectionEnd !== end ||
                        mmRuntime.expandState || editor.ownerDocument.activeElement !== editor && root.activeElement !== button) return;
                    mmInsertPendingTag(state, button.textContent);
                };
                if (event.detail === 0) insert();
                else timer = setTimeout(insert, 450);
            });
            button.addEventListener('dblclick', event => {
                event.preventDefault();
                clearTimeout(timer);
                hidden.add(key); mmDismissedTags.set(state.editor, hidden);
                button.remove();
            });
            box.appendChild(button);
        }
    }
    function mmInsertPendingTag(state, tag) {
        const editor = state.editor;
        if (!editor?.isConnected || editor.hidden || editor.disabled || editor.readOnly ||
            !editor.getClientRects().length || editor.ownerDocument.defaultView.editorComposing?.()) return;
        const start = editor.selectionStart, end = editor.selectionEnd;
        editor.focus({ preventScroll: true });
        editor.ownerDocument.defaultView.__mmBeforeEdit?.(editor);
        editor.setRangeText(tag, start, end, 'end');
        editor.dispatchEvent(new editor.ownerDocument.defaultView.Event('input', { bubbles: true }));
    }
    function mmSyncFrameTheme(side) {
        const frame = mmFrame(side);
        if (!frame?.isConnected) return;
        try {
            const theme = hostWindow.getComputedStyle(root.documentElement);
            const body = frame.contentDocument?.body;
            if (body) {
                for (const [prop, cssVar] of Object.entries({
                    '--bg': '--SmartThemeBlurTintColor', '--panel': '--SmartThemeBlurTintColor',
                    '--ink': '--SmartThemeBodyColor', '--line': '--SmartThemeBorderColor',
                    '--soft': '--SmartThemeQuoteColor', '--accent': '--SmartThemeBodyColor'
                })) {
                    const value = theme.getPropertyValue(cssVar).trim();
                    if (value) body.style.setProperty(prop, value);
                }
            }
        } catch (_) {}
    }
    function mmDisposePane(side, reason = 'dispose') {
        if (typeof mmCloseExpandField === 'function') mmCloseExpandField({ commit: false, restoreFocus: false, side, reason: 'pane-' + reason });
        mmRuntime.frameTokens[side] = (mmRuntime.frameTokens[side] || 0) + 1;
        if (mmRuntime.requestSeq) mmRuntime.requestSeq[side] = (mmRuntime.requestSeq[side] || 0) + 1;
        clearTimeout(mmRuntime.autosaveTimers[side]);
        clearTimeout(mmRuntime.statusTimers[side]);
        if (typeof mmRuntime.paneCleanups[side] === 'function') {
            try { mmRuntime.paneCleanups[side](); } catch (_) {}
            mmRuntime.paneCleanups[side] = null;
        }
        const frame = mmRuntime.frames[side];
        if (frame) {
            try { frame.contentDocument?.getElementById('awm-cu-mask-binding')?._awmCleanup?.(); } catch (_) {}
            try { frame.removeAttribute('srcdoc'); frame.src = 'about:blank'; } catch (_) {}
            try { frame.remove(); } catch (_) {}
        }
        mmRuntime.frames[side] = null;
        mmRuntime.ready[side] = false;
        mmRuntime.pendingLoad[side] = null;
        if (mmRuntime.loadWaiters[side]) {
            try { mmRuntime.loadWaiters[side].reject(new Error('编辑器已关闭')); } catch (_) {}
            mmRuntime.loadWaiters[side] = null;
        }
        mmPendingEditors[side] = null;
        mmLog('lifecycle', side, 'pane-disposed', '', undefined, { reason });
    }
    function mmDisposeMian(reason = 'dispose') {
        if (typeof mmCloseExpandField === 'function') mmCloseExpandField({ commit: false, restoreFocus: false, reason: 'mian-' + reason });
        if (mmRuntime.layoutObserver) {
            try { mmRuntime.layoutObserver.disconnect(); } catch (_) {}
            mmRuntime.layoutObserver = null;
        }
        for (const side of ['char', 'user']) {
            if (mmRuntime.frames[side] || mmRuntime.paneCleanups[side] || mmRuntime.ready[side] || mmRuntime.loadWaiters[side]) {
                mmDisposePane(side, reason);
            }
        }
        mmRuntime.frames = {};
    }
    function mmHydratePaneData(side, host) {
        if (!host || !host.isConnected) return;
        mmRefreshList(side);
        const snapshot = mmRuntime.currentDraft[side];
        const target = mmRuntime.target[side];
        const liveTarget = mmCurrentTarget(side);
        const targetKey = typeof mmDraftKey === 'function' ? mmDraftKey(side, target) : '';
        const liveKey = typeof mmDraftKey === 'function' ? mmDraftKey(side, liveTarget) : '';
        const loadedKey = typeof mmDraftKey === 'function' ? mmDraftKey(side, mmRuntime.loadedCardTarget?.[side]) : '';
        if (target && snapshot?.card && targetKey && !mmRuntime.readFailed?.[side] && loadedKey === targetKey &&
            (!snapshot.targetKey || snapshot.targetKey === targetKey) &&
            (!liveTarget || target.kind !== 'existing' || (target.id === liveTarget.id && target.name === liveTarget.name)) &&
            !mmRuntime.contextStale[side]) {
            mmApplyData(side, target, mmCloneHostData(snapshot.card), snapshot.avatarData || '');
            return;
        }
        mmRuntime.contextStale[side] = false;
        if (liveTarget?.kind === 'existing' && liveKey) {
            void mmSelect(side, liveTarget.name, liveTarget.id);
            return;
        }
        const data = mmNormalize(load()).mianmian;
        const activeKey = data.active[side];
        const saved = activeKey ? data.drafts[side]?.[activeKey] : null;
        const savedTarget = saved?.target;
        if (saved && savedTarget && typeof mmIsOwnedDraft === 'function' && mmIsOwnedDraft(side, saved, savedTarget)) {
            if (savedTarget.kind === 'existing') void mmSelect(side, savedTarget.name, savedTarget.id);
            else mmApplyData(side, savedTarget, mmCloneHostData(saved.card), saved.avatarData || '');
            return;
        }
        mmApplyData(side, { kind: 'placeholder', name: side === 'user' ? '{{user}}' : '', id: side }, mmEditorCard(side === 'user' ? '{{user}}' : '', {}, null));
    }
    function mmEnsurePaneMounted(side, host = root.getElementById('awmMian')) {
        if (!host?.isConnected) return null;
        const pane = host.querySelector('[data-mm-pane="' + side + '"]');
        if (!pane) return null;
        if (mmRuntime.frames[side]?.isConnected && pane.contains(mmRuntime.frames[side])) return mmRuntime.frames[side];
        if (typeof pane.__mmMountFrame === 'function') {
            pane.__mmMountFrame();
            mmHydratePaneData(side, host);
            return mmRuntime.frames[side];
        }
        return null;
    }
    function mmEnsureVisiblePanes(host = root.getElementById('awmMian')) {
        if (!host?.isConnected) return;
        const narrow = host.classList.contains('awm-mm-narrow');
        const focused = host.dataset.mmFocus || '';
        const visibleSides = (narrow || focused) ? [focused || mmRuntime.active || 'char'] : ['char', 'user'];
        for (const side of visibleSides) mmEnsurePaneMounted(side, host);
    }
    function mmReuseMianIfSafe() {
        if (awmCurrentPage !== 'mianmian') return false;
        const host = root.getElementById('awmMian');
        if (!host?.isConnected) return false;
        if (mmWriteLocked() || mmRuntime.loadWaiters.char || mmRuntime.loadWaiters.user) return false;
        const activeSide = mmRuntime.active || 'char';
        const activeFrame = mmRuntime.frames[activeSide];
        if (!activeFrame?.isConnected || !mmRuntime.ready[activeSide]) return false;
        if (typeof mmCloseExpandField === 'function') mmCloseExpandField({ commit: true, restoreFocus: false, reason: 'panel-reuse' });
        if (typeof host.__mmResumeLayout === 'function') host.__mmResumeLayout();
        mmEnsureVisiblePanes(host);
        for (const side of ['char', 'user']) {
            if (!mmRuntime.frames[side]?.isConnected) continue;
            mmSyncFrameTheme(side);
            mmRefreshList(side);
            const cur = mmCurrentTarget(side);
            const prev = mmRuntime.target[side];
            const targetChanged = cur?.kind === 'existing' && (!prev || prev.kind !== 'existing' || prev.id !== cur.id || prev.name !== cur.name);
            const stale = mmRuntime.contextStale[side];
            const failed = Boolean(mmRuntime.readFailed?.[side]);
            mmRuntime.contextStale[side] = false;
            if (cur?.kind === 'existing' && (targetChanged || failed || (stale && prev?.kind !== 'new'))) {
                if (!failed) mmPersistCurrent(side);
                void mmSelect(side, cur.name, cur.id);
            }
        }
        awmSyncNav();
        awmFixContrast();
        mmApplyPagePosition('mianmian');
        mmLog('lifecycle', 'mianmian', 'panel-reused');
        return true;
    }
    function mmDisposePanelLifecycle(removePanel = false) {
        if (typeof mmCloseExpandField === 'function') mmCloseExpandField({ commit: false, restoreFocus: false, remove: true, reason: 'plugin-dispose' });
        mmDisposeMian('plugin-dispose');
        if (typeof disposeGenStats === 'function') disposeGenStats();
        awmDisposeContrastObservers();
        if (typeof mmUnwatchPersonaTags === 'function') mmUnwatchPersonaTags();
        if (typeof mmPresetSearchUnwatch === 'function') mmPresetSearchUnwatch();
        if (mmRuntime.listenerInstalled) {
            hostWindow.removeEventListener('message', mmOnMessage);
            mmRuntime.listenerInstalled = false;
        }
        if (typeof mmRuntime.chatChangeOff === 'function') {
            try { mmRuntime.chatChangeOff(); } catch (_) {}
            mmRuntime.chatChangeOff = null;
        }
        if (selectionPickBound) {
            root.removeEventListener?.('awm-selection-picking', onSelectionPicking);
            selectionPickBound = false;
        }
        if (awmViewportFrame) { hostWindow.cancelAnimationFrame?.(awmViewportFrame); awmViewportFrame = 0; }
        if (awmViewportSettle) { hostWindow.clearTimeout(awmViewportSettle); awmViewportSettle = 0; }
        if (layoutBoundsObserver) { try { layoutBoundsObserver.disconnect(); } catch (_) {} layoutBoundsObserver = null; }
        if (awmViewportBound) {
            hostWindow.removeEventListener('resize', awmQueueViewportLayout);
            hostWindow.visualViewport?.removeEventListener('resize', awmQueueViewportLayout);
            hostWindow.visualViewport?.removeEventListener('scroll', awmQueueViewportLayout);
            hostWindow.navigator?.virtualKeyboard?.removeEventListener?.('geometrychange', awmQueueViewportLayout);
            awmViewportBound = false;
        }
        vvBound = false;
        selectionPickPanel = null;
        if (removePanel) root.getElementById(PANEL_ID)?.remove();
        mmLog('lifecycle', 'panel', 'disposed', '', undefined, { removed: !!removePanel });
    }
    function mmTrackPendingTags(side, frame) {
        const doc = frame.contentDocument;
        if (!doc) return () => {};
        const cleanupsMap = (mmTrackPendingTags._cleanups ||= new WeakMap());
        if (doc.documentElement?.dataset?.mmPendingTagsBound === '1') {
            return cleanupsMap.get(doc) || (() => {});
        }
        if (doc.documentElement) doc.documentElement.dataset.mmPendingTagsBound = '1';
        let timer=0,composing=false,disposed=false,lastEditor=null,lastValue,lastResult;
        const cleanups = [];
        const capture=(editor,event)=>{
            if(disposed||composing||event?.isComposing||!editor?.matches?.('textarea'))return;
            const previous = mmPendingEditors[side];
            mmPendingEditors[side] = { editor };
            hostWindow.clearTimeout(timer);
            const changedEditor=previous?.editor!==editor||(event?.type==='focusin'&&mmRuntime.active!==side);
            const render=()=>{
                if(disposed||composing||frame.contentDocument!==doc||!editor.isConnected)return;
                if(changedEditor)mmSetActive(side);
                if(mmRuntime.active!==side)return;
                const value=editor.value;
                if(lastEditor===editor&&lastValue===value)return;
                const pairs=frame.contentWindow?.findUnmatchedTags?.(value);
                const result=pairs?JSON.stringify(pairs):value;
                if(!changedEditor&&(lastEditor!==editor||lastResult!==result))mmRenderPendingTags();
                lastEditor=editor;lastValue=value;lastResult=result;
            };
            if(changedEditor)render();
            else timer=hostWindow.setTimeout(render,150);
        };
        const add = (type, fn, opts) => { doc.addEventListener(type, fn, opts); cleanups.push(() => doc.removeEventListener(type, fn, opts)); };
        for(const type of ['pointerdown','keydown','input','wheel','touchmove','scroll'])add(type,mmBackupActivity,{capture:true,passive:true});
        add('compositionstart',()=>{composing=true;hostWindow.clearTimeout(timer);},true);
        add('compositionend',event=>{composing=false;capture(event.target);},true);
        const onCap = event => capture(event.target,event);
        for (const type of ['focusin','input','keyup','mouseup']) add(type, onCap, true);
        add('selectionchange', () => capture(doc.activeElement), false);
        const cleanup = () => {
            if (disposed) return;
            disposed = true;
            hostWindow.clearTimeout(timer);
            for (const fn of cleanups) { try { fn(); } catch (_) {} }
            cleanups.length = 0;
            try { if (doc.documentElement) delete doc.documentElement.dataset.mmPendingTagsBound; } catch (_) {}
            cleanupsMap.delete(doc);
        };
        cleanupsMap.set(doc, cleanup);
        return cleanup;
    }
    function mmRefreshList(side) {
        const input = root.querySelector('#awmMian [data-mm-search="' + side + '"]');
        const list = root.querySelector('#awmMian [data-mm-list="' + side + '"]');
        if (!input || !list) return;
        try {
            list.replaceChildren();
            mmNames(side).forEach(name => {
                const option = root.createElement('option'); option.value = name; list.appendChild(option);
            });
        } catch (err) { toast('读取列表失败：' + err.message, 'warning'); }
    }
    function mmInlineBusy(side,command,busy) {
        const win=mmFrame(side)?.contentWindow; const button=win?.document?.querySelector('[data-mm-inline="'+command+'"]');
        if(button)button.textContent=busy?'……':({save:'保存',overwrite:'覆盖',new:'新建',convertUserCard:'转卡',importUserCard:'导入',exportUserCard:'导出'})[command];
        if(command==='read') {
            const search=root.querySelector('#awmMian [data-mm-search="'+side+'"]');
            if(search){search.placeholder=busy?'……':'搜索酒馆资料';search.disabled=busy;}
        }
        win?.__mmBusy?.(busy);
        const pane = root.querySelector('#awmMian [data-mm-pane="'+side+'"]');
        pane?.querySelectorAll('[data-mm-search],[data-mm-picker]').forEach(el=>el.disabled=busy);
    }
    function mmCurrentTarget(side) {
        const ctx = hostWindow.SillyTavern?.getContext?.() || {};
        if (side === 'char') {
            const index = ctx.characterId ?? ctx.character_id ?? hostWindow.this_chid;
            const c = !ctx.groupId && index !== undefined && index !== null && index !== '' ?
                (ctx.characters || hostWindow.characters || [])[index] : null;
            return c?.avatar ? {kind:'existing',id:c.avatar,name:c.name} : null;
        }
        let id;
        try { id = mmApi('getCurrentPersonaId')(); }
        catch (_) { id = ctx.user_avatar || hostWindow.user_avatar || ''; }
        if (!id) return null;
        const fallbackName = String(ctx.powerUserSettings?.personas?.[id] || '').trim();
        try { const p = mmApi('getPersona')(id); return {kind:'existing',id,name:String(p?.name || fallbackName || '').trim()}; }
        catch (_) { return {kind:'existing',id,name:fallbackName}; }
    }
    function mmMountFrame(side, pane) {
        if (!pane?.isConnected) return null;
        if (mmRuntime.frames[side]?.isConnected && pane.contains(mmRuntime.frames[side])) return mmRuntime.frames[side];
        mmDisposePane(side, 'mount');
        const token = ++mmRuntime.frameTokens[side];
        let frame = pane.querySelector('iframe[data-mm-frame="' + side + '"]');
        if (!frame) {
            frame = root.createElement('iframe');
            frame.title = side === 'char' ? '角色编辑器' : 'User 编辑器';
            frame.dataset.mmFrame = side;
            pane.appendChild(frame);
        }
        mmRuntime.frames[side] = frame;
        let cleanupExpand = null, cleanupTags = null, cleaned = false;
        const onLoad = () => {
            const panel = root.getElementById(PANEL_ID);
            if (cleaned || token !== mmRuntime.frameTokens[side] || !frame.isConnected || mmRuntime.frames[side] !== frame || !panel || panel.style.display === 'none') return;
            mmSyncFrameTheme(side);
            cleanupExpand?.(); cleanupTags?.();
            cleanupExpand = mmBindExpandFields(side, frame) || null;
            cleanupTags = mmTrackPendingTags(side, frame) || null;
            awmFixContrast();
            mmLog('lifecycle', side, 'frame-loaded');
        };
        frame.addEventListener('load', onLoad);
        mmRuntime.paneCleanups[side] = () => {
            if (cleaned) return;
            cleaned = true;
            frame.removeEventListener('load', onLoad);
            cleanupExpand?.(); cleanupExpand = null;
            cleanupTags?.(); cleanupTags = null;
        };
        const kind = side === 'char' ? 'editor' : 'user';
        let loadSeq = 0;
        const startLoad = () => {
            const seq = ++loadSeq;
            const cached = typeof mmEditorHtmlCache === 'object' ? mmEditorHtmlCache[kind] : '';
            if (cached) {
                frame.srcdoc = cached;
                return;
            }
            frame.srcdoc = typeof mmEditorLoadingHtml === 'function' ? mmEditorLoadingHtml() : '';
            const loader = typeof mmLoadEditorHtml === 'function'
                ? mmLoadEditorHtml(kind)
                : Promise.resolve(side === 'char' ? (typeof MM_EDITOR_HTML === 'string' ? MM_EDITOR_HTML : '') : (typeof MM_USER_HTML === 'string' ? MM_USER_HTML : ''));
            Promise.resolve(loader).then(html => {
                if (cleaned || seq !== loadSeq || token !== mmRuntime.frameTokens[side] || !frame.isConnected || mmRuntime.frames[side] !== frame) return;
                frame.srcdoc = html;
            }, err => {
                if (cleaned || seq !== loadSeq || token !== mmRuntime.frameTokens[side] || !frame.isConnected || mmRuntime.frames[side] !== frame) return;
                frame.srcdoc = typeof mmEditorErrorHtml === 'function' ? mmEditorErrorHtml(err?.message || err) : '';
            });
        };
        frame.__mmRetryLoad = () => {
            if (cleaned || token !== mmRuntime.frameTokens[side] || !frame.isConnected || mmRuntime.frames[side] !== frame) return;
            startLoad();
        };
        startLoad();
        mmLog('lifecycle', side, 'frame-mounted');
        return frame;
    }
    function mmSetupPane(side) {
        const pane = root.querySelector('#awmMian [data-mm-pane="' + side + '"]');
        if (!pane) return;
        pane.__mmMountFrame = () => mmMountFrame(side, pane);
        const input = pane.querySelector('[data-mm-search]');
        const picker = pane.querySelector('[data-mm-picker]');
        const choices = pane.querySelector('[data-mm-choices]');
        const newButton = pane.querySelector('[data-mm-new]');
        let creating=false,choiceSearch;
        const hideChoices = () => { choiceSearch?.cancel();choices.hidden = true; };
        const drawChoices = () => {
            if (creating) return hideChoices();
            try {
                const all = side === 'char'
                    ? mmCharacterChoices()
                    : mmApi('getPersonaIds')().map(id => ({ id, name: mmApi('getPersona')(id)?.name || '' }));
                const active=mmCurrentTarget(side),activeId=active?.id||'',activeName=active?.name||'';
                const query=input.value.trim().toLowerCase(),counts=new Map(),first=[],rest=[];
                for(const entry of all){
                    counts.set(entry.name,(counts.get(entry.name)||0)+1);
                    if(entry.name.toLowerCase().includes(query))
                        (entry.id===activeId||(!entry.id&&entry.name===activeName)?first:rest).push(entry);
                }
                const fragment=root.createDocumentFragment();
                for (const entry of [...first,...rest]) {
                    const item = root.createElement('button');
                    item.type = 'button'; item.className = 'awm-mm-choice';
                    item.textContent = entry.name + (counts.get(entry.name)>1 ? ' · ' + entry.id : '');
                    item.onclick = () => { input.value = ''; hideChoices(); mmSelect(side, entry.name, entry.id || undefined); };
                    fragment.appendChild(item);
                }
                if (!fragment.childNodes.length)fragment.append(!all.length && side === 'char' ? '正在读取酒馆角色列表…' : '没有匹配的酒馆资料');
                choices.replaceChildren(fragment);
                choices.hidden = false;
            } catch (err) { hideChoices(); toast('读取列表失败：' + err.message, 'warning'); }
        };
        picker.onclick = () => { mmSetActive(side); choices.hidden ? drawChoices() : hideChoices(); };
        input.onfocus = () => { mmSetActive(side); if (!creating) drawChoices(); };
        choiceSearch=mmBindPerfSearch(input,drawChoices,160);
        input.onkeydown = e => { if (e.key === 'Enter'&&!e.isComposing&&e.keyCode!==229&&!choiceSearch.isComposing()) {
            e.preventDefault();
            if ((side === 'char' ? mmCharacterChoices().some(card=>card.name===input.value.trim()) : mmNames(side).includes(input.value.trim()))) {
                const name = input.value.trim(); input.value = ''; hideChoices(); mmSelect(side, name);
            }
        } };
        input.onchange = e => { if (!creating && !e.isComposing && !choiceSearch.isComposing() && (side === 'char' ? mmCharacterChoices().some(card=>card.name===input.value.trim()) : mmNames(side).includes(input.value.trim()))) {
            const name = input.value.trim(); input.value = ''; hideChoices(); mmSelect(side, name);
        } };
        pane.querySelector('[data-mm-refresh]').onclick = () => {
            const target = mmRuntime.target[side];
            if (!target || target.kind !== 'existing') return toast('当前没有可刷新的酒馆资料', 'warning');
            if (mmRuntime.readFailed?.[side]) {
                void mmSelect(side, target.name, target.id, false);
                return;
            }
            mmOpenConfirm(
                '重新读取' + (side === 'char' ? ' CHAR' : ' User'),
                '将丢弃鱼板面里当前这一栏尚未覆盖到酒馆的临时编辑，并重新读取酒馆中的最新资料' + (side === 'char' ? '与当前绑定世界书。' : '。') + '不会修改或清空酒馆本体。',
                () => mmSelect(side, target.name, target.id, true),
                '确认刷新'
            );
        };
        pane.querySelector('[data-mm-save]').onclick = () => {
            const button = pane.querySelector('[data-mm-save]'); button.disabled = true; mmInlineBusy(side,'save',true);
            const snapshot = mmFrame(side)?.contentWindow?.__mmSnapshot?.();
            const ok = mmDraftSave(side, snapshot, false);
            setTimeout(() => { button.disabled = false; mmInlineBusy(side,'save',false); }, 250);
        };
        pane.querySelector('[data-mm-overwrite]').onclick = () => mmHandleWrite(side, mmFrame(side)?.contentWindow?.__mmSnapshot?.());
        newButton.onclick = async () => {
            const win = mmFrame(side)?.contentWindow;
            if (!creating) { creating = true; hideChoices(); win?.__mmStartNew?.(); return; }
            const name = win?.__mmNewName?.() || '';
            if (!name) { win?.document?.getElementById('nameInput')?.focus(); return; }
            newButton.disabled = true; mmInlineBusy(side,'new',true); const began = Date.now();
            let createdInTavern = false;
            try {
                if (mmNames(side).includes(name)) throw new Error('酒馆里已存在同名资料');
                const template = win?.__mmTemplate?.(name);
                if (!template?.data?.description) throw new Error('内置模板没有加载，已停止新建');
                const created = side === 'char'
                    ? await mmApi('createCharacter')(name, { description: template.data.description, creator_notes: '', first_messages: [''] })
                    : await mmApi('createPersona')(name, { description: template.data.description });
                if (!created) throw new Error('酒馆未确认创建成功');
                createdInTavern = true; mmLog('create', side, 'success', '', began);

                if (!root.contains(pane)) return;
                creating = false; input.value = '';
                const createdId = side === 'char' ? await mmCharacterIdentity(name) : mmPersonaIdentity(name);
                if (!(await mmSelect(side, name, createdId))) throw new Error('资料已在酒馆创建，但编辑器尚未完成读取');
            } catch (err) { mmLog('create', side, 'failed', err, began); toast((createdInTavern ? '已创建，但后续读取失败：' : '新建失败：') + err.message, 'error'); }
            finally { newButton.disabled = false; mmInlineBusy(side,'new',false); }
        };
    }
    function mmBindExpandFields(side, frame) {
        const doc = frame.contentDocument;
        if (!doc?.body) return () => {};
        const cleanupsMap = (mmBindExpandFields._cleanups ||= new WeakMap());
        if (doc.body.dataset.mmExpandBound === '1') {
            return cleanupsMap.get(doc) || (() => {});
        }
        doc.body.dataset.mmExpandBound = '1';
        const bind = () => {
            for (const field of doc.querySelectorAll('textarea')) {
                if (field.dataset.mmExpandReady) continue;
                const section = field.closest('.field,.kv,.card,.entry,.greeting');
                if (!section) continue;
                let title = null;
                if (section.matches('.field,.kv')) {
                    const label = section.querySelector('label');
                    if (label) {
                        title = doc.createElement('div'); title.className = 'mm-field-head';
                        label.before(title); title.appendChild(label);
                    }
                } else title = section.querySelector('.card-head,.entry-head,.greeting-head');
                if (!title) continue;
                field.dataset.mmExpandReady = '1';
                const button = doc.createElement('button');
                button.type = 'button'; button.className = 'mm-field-expand';
                button.textContent = '⤢'; button.title = '放大当前文本框';button.setAttribute('aria-label',button.title);
                button.onclick = e => { e.preventDefault(); e.stopPropagation(); mmExpandField(side, field); };
                const fold = title.querySelector('button.iconbtn');
                if (fold) fold.before(button); else title.appendChild(button);
            }
        };
        if (!doc.head?.querySelector('style[data-mm-expand-style]')) {
            const style = doc.createElement('style');
            style.dataset.mmExpandStyle = '1';
            style.textContent = '.mm-field-head{display:flex;align-items:center;gap:4px;min-width:0;margin-bottom:4px}.field .mm-field-head label,.kv .mm-field-head label{display:block;min-width:0;margin:0}.mm-field-expand{display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;border:1px solid var(--line,#ddd);background:transparent;color:var(--ink,#333);border-radius:5px;margin-left:auto;padding:0;font-size:13px;cursor:pointer}.card-head>.mm-field-expand,.entry-head>.mm-field-expand,.greeting-head>.mm-field-expand{margin-left:auto}.card-head>.mm-field-expand+.iconbtn,.greeting-head>.mm-field-expand+.iconbtn{margin-left:0}.kv:has(.mm-field-head){grid-template-columns:minmax(0,1fr)}.kv:has(.mm-field-head)>textarea{grid-column:1}.field,.card-body{min-width:0}.field textarea,.card-body textarea{width:100%}';
            style.textContent+='@media(pointer:coarse){.mm-field-expand{width:36px;height:36px;font-size:18px}.iconbtn{min-width:36px;min-height:36px}}';
            doc.head?.appendChild(style);
        }
        bind();
        let bindQueued=false, disposed=false;
        const expandObserver = new MutationObserver(records=>{
            const panel = root.getElementById(PANEL_ID);
            if(disposed||bindQueued||!frame.isConnected||frame.contentDocument!==doc||!panel||panel.style.display==='none'||!records.some(record=>[...record.addedNodes].some(node=>node.nodeType===1&&(node.matches('textarea:not([data-mm-expand-ready])')||node.querySelector('textarea:not([data-mm-expand-ready])')))))return;
            bindQueued=true;hostWindow.queueMicrotask(()=>{bindQueued=false;if(!disposed&&frame.isConnected&&frame.contentDocument===doc)bind();});
        });
        expandObserver.observe(doc.body, { childList: true, subtree: true });
        const onClick = e => {
            if (!disposed && e.target.closest('button,.iconbtn')) mmLog('ui', side, 'editor-button');
        };
        doc.body.addEventListener('click', onClick, true);
        let editTimer = 0;
        const onInput = e => {
            if (disposed || !e.target.matches('input,textarea,[contenteditable]')) return;
            clearTimeout(editTimer);
            editTimer = hostWindow.setTimeout(() => { if (!disposed) mmLog('ui', side, 'edit'); }, 850);
        };
        doc.body.addEventListener('input', onInput, true);
        const cleanup = () => {
            if (disposed) return;
            disposed = true;
            clearTimeout(editTimer);
            expandObserver.disconnect();
            try { doc.body?.removeEventListener('click', onClick, true); doc.body?.removeEventListener('input', onInput, true); } catch (_) {}
            try { if (doc.body) delete doc.body.dataset.mmExpandBound; } catch (_) {}
            cleanupsMap.delete(doc);
        };
        cleanupsMap.set(doc, cleanup);
        return cleanup;
    }
    function mmExpandField(side, field) {
        const panel = root.getElementById(PANEL_ID);
        if (!panel || !field?.isConnected) return;
        if (mmRuntime.readFailed?.[side]) {
            toast('当前资料读取失败，无法放大编辑', 'warning');
            return;
        }
        const frame = mmFrame(side);
        if (!frame?.isConnected || frame.contentDocument !== field.ownerDocument) return;
        mmCloseExpandField({ commit: false, restoreFocus: false, reason: 'reopen' });
        let overlay = panel.querySelector('#awmMmExpand');
        if (!overlay) {
            overlay = root.createElement('div'); overlay.id = 'awmMmExpand';
            overlay.innerHTML = '<div class="awm-mm-expand-top"><strong data-mm-expand-title></strong><div class="awm-mm-history"><button class="awm-btn" type="button" data-mm-history="undo" title="撤销 (Ctrl+Z)" aria-label="撤销">↶</button><button class="awm-btn" type="button" data-mm-history="redo" title="重做 (Ctrl+Y)" aria-label="重做">↷</button></div><button class="awm-btn" data-mm-expand-close type="button">完成</button></div><div class="awm-mm-expand-tools"></div><div class="awm-mm-expand-find" hidden><input class="awm-input" placeholder="查找当前文本框"><input class="awm-input" placeholder="替换为"><button class="awm-btn" type="button">全部替换</button></div><textarea class="awm-mm-expand-input" spellcheck="false"></textarea>';
            panel.appendChild(overlay);
        }
        const title = field.closest('.field')?.querySelector('label')?.textContent?.trim() || field.getAttribute('placeholder') || (side === 'char' ? 'Char' : 'User');
        overlay.querySelector('[data-mm-expand-title]').textContent = title;
        const area = overlay.querySelector('textarea');
        area.value = field.value;
        area.setSelectionRange?.(field.selectionStart, field.selectionEnd, field.selectionDirection);
        const tools = overlay.querySelector('.awm-mm-expand-tools');
        tools.replaceChildren();
        const targetKey = mmDraftKey(side, mmRuntime.target[side]);
        const requestSeq = mmRuntime.requestSeq[side];
        let brushOn = false, brushPrefix = '', brushTimer = 0, composing = false, closed = false;
        const state = { side, field, frame, overlay, targetKey, requestSeq };
        const canSync = () => !closed
            && mmRuntime.expandState === state
            && !mmRuntime.readFailed?.[side]
            && Boolean(field?.isConnected)
            && Boolean(frame?.isConnected)
            && mmFrame(side) === frame
            && frame.contentDocument === field.ownerDocument
            && mmRuntime.requestSeq[side] === requestSeq
            && mmDraftKey(side, mmRuntime.target[side]) === targetKey
            && (!targetKey || mmDraftKey(side, mmRuntime.loadedCardTarget?.[side]) === targetKey);
        const sync = (force = false) => {
            if (!canSync()) return false;
            if (!force && composing) return false;
            if (field.value !== area.value) {
                field.value = area.value;
                field.setSelectionRange?.(area.selectionStart, area.selectionEnd, area.selectionDirection);
                const Ev = field.ownerDocument?.defaultView?.Event || hostWindow.Event || Event;
                field.dispatchEvent(new Ev('input', { bubbles: true }));
            }
            return true;
        };
        const prefixAt = pos => {
            const start = area.value.lastIndexOf('\n', Math.max(0,pos-1))+1;
            const end = area.value.indexOf('\n',start);
            const line = area.value.slice(start,end<0?area.value.length:end);
            return { start, prefix:(line.match(/^([ \t]*)(?:((?:#{1,6}|[-*+]|\d+\.|>) )|)/)||[])[0]||'' };
        };
        area.onpointerup = () => {
            if (!brushOn || closed || composing) return;
            clearTimeout(brushTimer);
            brushTimer = hostWindow.setTimeout(() => {
                brushTimer = 0;
                if (!brushOn || closed || composing || mmRuntime.expandState !== state) return;
                const line = prefixAt(area.selectionStart);
                checkpoint();
                area.setRangeText(brushPrefix,line.start,line.start+line.prefix.length,'preserve');
                const Ev = area.ownerDocument?.defaultView?.Event || hostWindow.Event || Event;
                area.dispatchEvent(new Ev('input',{bubbles:true}));
            }, 0);
        };
        const checkpoint = type => {
            if (!composing && canSync()) return frame.contentWindow?.__mmBeforeEdit?.(field, area, type);
        };
        const step = forward => {
            if (!composing && canSync()) frame.contentWindow?.__mmStepHistory?.(forward, field, area);
        };
        const historyButtons = overlay.querySelectorAll('[data-mm-history]');
        historyButtons.forEach(button => {
            button.onmousedown = event => event.preventDefault();
            button.onclick = () => step(button.dataset.mmHistory === 'redo');
        });
        area.onbeforeinput = event => { if (!event.isComposing) checkpoint(event.inputType); };
        area.onkeydown = event => {
            if (!(event.ctrlKey || event.metaKey) || event.isComposing || composing || event.keyCode === 229) return;
            const key = event.key.toLowerCase();
            if (key === 'z' || key === 'y') {
                event.preventDefault(); event.stopPropagation();
                step(key === 'y' || event.shiftKey);
            }
        };
        const onCompStart = () => { checkpoint(); composing = true; };
        const onCompEnd = () => { composing = false; sync(); };
        area.addEventListener('compositionstart', onCompStart);
        area.addEventListener('compositionend', onCompEnd);
        area.oninput = e => { if (e?.isComposing || composing) return; sync(); };
        const sourceTools = panel.querySelector('#awmMian .awm-mm-tools');
        sourceTools?.querySelectorAll('button').forEach(original => {
            const copy = original.cloneNode(true);
            if (original.closest('[data-mm-pending-tags]')) copy.dataset.mmClosing = original.textContent;
            copy.onmousedown = e => e.preventDefault();
            copy.onclick = () => {
                if (closed || mmRuntime.expandState !== state) return;
                if (composing || !canSync()) return;
                const command = original.dataset.mmTool;
                const finishEdit = command !== 'brush' && command !== 'toggleFind' ? checkpoint() : null;
                if (command === 'pair' || copy.dataset.mmClosing) {
                    const start = area.selectionStart, end = area.selectionEnd;
                    const { open, close } = original.dataset;
                    const text = copy.dataset.mmClosing || open + area.value.slice(start, end) + close;
                    area.focus({ preventScroll: true });
                    area.setSelectionRange(start, end);
                    // Chromium 的原生编辑事务保留放大框撤销栈。
                    if (!root.execCommand?.('insertText', false, text)) {
                        area.setRangeText(text, start, end, 'end');
                        area.dispatchEvent(new hostWindow.Event('input', { bubbles: true }));
                    }
                    if (command === 'pair') area.setSelectionRange(start + open.length, end + open.length);
                    else copy.remove();
                    finishEdit?.();
                    return;
                }
                if (command === 'brush') {
                    brushOn = !brushOn;
                    if (brushOn) brushPrefix = prefixAt(area.selectionStart).prefix;
                    copy.classList.toggle('active',brushOn); area.focus({ preventScroll: true }); return;
                }
                if (command === 'toggleFind') {
                    const row = overlay.querySelector('.awm-mm-expand-find'); row.hidden = !row.hidden;
                    tools.style.display = row.hidden ? 'flex' : 'none';
                    if (!row.hidden) row.querySelector('input').focus({ preventScroll: true }); return;
                }
                const start = area.selectionStart, end = area.selectionEnd;
                const selected = area.value.slice(start, end);
                let insertion = selected;
                if (command === 'tag') insertion = original.dataset.value || '';
                else if (command === 'inline') { const marker = original.dataset.value === 'bold' ? '**' : '*'; insertion = marker + selected + marker; }
                else if (command === 'block') {
                    const type = original.dataset.value;
                    const prefix = type === 'h1' ? '# ' : type === 'h2' ? '## ' : type === 'number' ? '1. ' : '- ';
                    insertion = prefix + selected;
                } else { area.focus({ preventScroll: true }); return; }
                area.setRangeText(insertion, start, end, 'end');
                const Ev = area.ownerDocument?.defaultView?.Event || hostWindow.Event || Event;
                area.dispatchEvent(new Ev('input', { bubbles: true })); area.focus({ preventScroll: true });
            };
            tools.appendChild(copy);
        });
        const findRow = overlay.querySelector('.awm-mm-expand-find');
        const [queryInput, replacement] = findRow.querySelectorAll('input');
        const findBtn = findRow.querySelector('button');
        const closeBtn = overlay.querySelector('[data-mm-expand-close]');
        queryInput.value = '';
        replacement.value = '';
        queryInput.oninput = () => { if (closed) return; const index = area.value.indexOf(queryInput.value); if (queryInput.value && index >= 0) area.setSelectionRange(index, index + queryInput.value.length); };
        findBtn.onclick = () => { if (closed || composing || !queryInput.value) return; checkpoint(); area.value = area.value.split(queryInput.value).join(replacement.value); sync(true); area.focus({ preventScroll: true }); };
        const cleanup = (removeOverlay = false) => {
            if (closed) return;
            closed = true;
            brushOn = false;
            composing = false;
            clearTimeout(brushTimer);
            brushTimer = 0;
            if (mmRuntime.expandState === state) mmRuntime.expandState = null;
            area.removeEventListener('compositionstart', onCompStart);
            area.removeEventListener('compositionend', onCompEnd);
            area.oninput = null;
            area.onpointerup = null;
            area.onbeforeinput = area.onkeydown = null;
            historyButtons.forEach(button => { button.onclick = button.onmousedown = null; });
            queryInput.oninput = null;
            findBtn.onclick = null;
            closeBtn.onclick = null;
            tools.replaceChildren();
            if (root.activeElement && overlay.contains(root.activeElement)) {
                try { root.activeElement.blur(); } catch (_) {}
            }
            area.value = '';
            queryInput.value = '';
            replacement.value = '';
            findRow.hidden = true;
            overlay.style.display = 'none';
            if (removeOverlay) overlay.remove();
        };
        state.canSync = canSync;
        state.sync = sync;
        state.cleanup = cleanup;
        mmRuntime.expandState = state;
        closeBtn.onclick = () => mmCloseExpandField({ commit: true, restoreFocus: true, reason: 'done-button' });
        tools.style.display = 'flex'; findRow.hidden = true;
        overlay.style.display = 'flex';
        try { area.focus({ preventScroll: true }); } catch (_) { area.focus(); }
        mmLog('expand', side, 'opened');
    }
    function mmCloseExpandField(options = {}) {
        const { commit = true, restoreFocus = false, remove = false, side: onlySide = '', reason = 'close' } = options;
        const state = mmRuntime.expandState;
        if (onlySide && state && state.side !== onlySide) return false;
        const panel = root.getElementById(PANEL_ID);
        const overlay = state?.overlay || panel?.querySelector('#awmMmExpand') || root.getElementById('awmMmExpand');
        if (!state) {
            if (overlay) {
                const area = overlay.querySelector('textarea');
                if (area) {
                    if (root.activeElement === area) { try { area.blur(); } catch (_) {} }
                    area.value = '';
                    area.oninput = null;
                    area.onpointerup = null;
                }
                overlay.querySelector('.awm-mm-expand-tools')?.replaceChildren();
                const wasVisible = overlay.style.display && overlay.style.display !== 'none';
                overlay.style.display = 'none';
                if (remove) overlay.remove();
                if (wasVisible || remove) mmLog('expand', onlySide || 'panel', 'closed', '', undefined, { reason, orphan: true });
                return Boolean(wasVisible || remove);
            }
            return false;
        }
        const { side, field, canSync, sync, cleanup } = state;
        const stillValid = Boolean(canSync());
        let committed = false;
        if (commit && stillValid) committed = Boolean(sync(true));
        if (committed && restoreFocus) {
            const area = overlay.querySelector('textarea');
            field.setSelectionRange?.(area.selectionStart, area.selectionEnd, area.selectionDirection);
        }
        cleanup(remove);
        if (restoreFocus && stillValid && field?.isConnected) {
            try { field.focus({ preventScroll: true }); }
            catch (_) { try { field.focus(); } catch (_) {} }
        }
        mmLog('expand', side, 'closed', '', undefined, { reason, committed });
        return true;
    }
    function mmAddStyle() {
        if (root.getElementById('awm-mian-style-v42')) return;
        const style = root.createElement('style');
        style.id = 'awm-mian-style-v42';
        style.textContent = "\n/* 面面主界面：继承鲜虾鱼板面主题，弹窗相对于面板而非整个酒馆 */\n.awm-inject-section{min-width:0;padding:0;border:0;background:transparent}.awm-inject-section>#awmInjectSettings{display:grid;gap:8px;min-width:0;margin-top:8px}.awm-inject-section>#awmInjectSettings>.awm-card{margin:0;min-width:0}.awm-inject-section .awm-toolbar{flex-wrap:wrap}\n#awmMian{display:flex;flex-direction:column;height:100%;min-height:0;width:100%;overflow:hidden}\n.awm-mm-tools{display:flex;gap:4px;overflow-x:auto;flex:none;padding:4px 0 8px;scrollbar-width:thin}\n.awm-mm-tools .awm-btn{white-space:nowrap;flex:none}\n.awm-mm-find{display:flex;gap:4px;flex:none;padding:4px 0 8px}.awm-mm-find[hidden]{display:none}.awm-mm-find .awm-input{min-width:0}.awm-mm-find .awm-btn{flex:none}.awm-mm-mark{background:#f5ca68;color:#25211a;border-radius:2px}.awm-mm-style-replace{display:flex;gap:4px;margin:4px 0 8px}.awm-mm-style-replace .awm-input{min-width:0}.awm-mm-style-replace .awm-btn{flex:none}\n.awm-mm-tabs{display:none;gap:4px;padding-bottom:4px}.awm-mm-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;flex:1;min-height:0}\n.awm-mm-pane{display:flex;flex-direction:column;min-width:0;min-height:0;border:1px solid var(--SmartThemeBorderColor);border-radius:var(--mainBorderRadius,7px);overflow:hidden}\n.awm-mm-pane-head{display:flex;align-items:center;gap:4px;padding:4px;flex-wrap:wrap;border-bottom:1px solid var(--SmartThemeBorderColor)}\n.awm-mm-pane-head strong{font-size:.9em;overflow:hidden;text-overflow:ellipsis;max-width:100%}.awm-mm-pane-head .awm-input{flex:1 1 100%;width:100%;padding:4px}\n.awm-mm-pane-head .awm-btn{flex:1;padding:4px 4px;white-space:nowrap}.awm-mm-pane iframe{width:100%;flex:1;min-height:0;border:0;background:var(--SmartThemeBlurTintColor)}\n#awmMianConfirm{position:absolute;inset:0;z-index:40;align-items:center;justify-content:center;background:rgba(0,0,0,.45);padding:16px}\n.awm-mm-dialog{width:min(360px,100%);padding:16px;background:var(--SmartThemeBlurTintColor);color:var(--SmartThemeBodyColor);border:1px solid var(--SmartThemeBorderColor);border-radius:var(--mainBorderRadius,9px);box-shadow:0 8px 30px rgba(0,0,0,.3)}\n.awm-mm-dialog p{white-space:pre-wrap;overflow-wrap:anywhere}.awm-mm-dialog>div{display:flex;justify-content:flex-end;gap:8px}\n@media(max-width:600px){.awm-mm-tabs{display:flex}.awm-mm-tabs .awm-btn{flex:1}.awm-mm-grid{display:block}.awm-mm-pane{height:100%}#awmMian[data-active=\"char\"] [data-mm-pane=\"user\"],#awmMian[data-active=\"user\"] [data-mm-pane=\"char\"]{display:none}}\n\n/* V4.3: main navigation shares the title row; settings fits the panel width. */\n#awm-panel-v03 .awm-head{gap:8px;padding-inline:var(--awm-page-pad,24px)}\n#awm-panel-v03 .awm-title{white-space:nowrap;flex:none}\n#awm-panel-v03 .awm-head-nav{display:flex;align-items:center;justify-content:flex-end;min-width:0;flex:1;gap:4px}\n#awm-panel-v03 .awm-head-nav .awm-tabs{display:flex;gap:4px;border:0;padding:0;min-width:0;flex-wrap:wrap;justify-content:flex-end}\n#awm-panel-v03 .awm-head-nav .awm-tab{white-space:nowrap;padding:4px 8px}\n#awm-panel-v03 .awm-head-nav #awmClose{flex:none}\n#awm-panel-v03 .awm-main{height:calc(100% - 44px)}\n#awm-panel-v03:has(#awmStorageMode) .awm-form,#awm-panel-v03:has(#awmStorageMode) .awm-card{max-width:100%;min-width:0;overflow-wrap:anywhere}\n#awm-panel-v03:has(#awmStorageMode) .awm-toolbar{flex-wrap:wrap;overflow-x:visible}\n#awm-panel-v03:has(#awmStorageMode) .awm-toolbar>*{max-width:100%;min-width:0}\n#awm-panel-v03:has(#awmStorageMode) #awmStorageMode{max-width:100%;min-width:0}\n.awm-mm-data-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.awm-mm-data-actions .awm-btn{flex:1;min-width:85px}\n.awm-mm-select{position:relative;display:flex;flex:1 1 auto;min-width:0}.awm-mm-select>.awm-input{flex:1;min-width:0;width:100%;padding:4px}.awm-mm-select>[data-mm-picker]{flex:none;padding:4px 8px}\n.awm-mm-choices{position:absolute;left:0;right:0;top:100%;max-height:min(230px,40dvh);overflow-y:auto;z-index:10;background:var(--SmartThemeBlurTintColor);color:var(--SmartThemeBodyColor);border:1px solid var(--SmartThemeBorderColor);border-radius:var(--mainBorderRadius,7px);box-shadow:0 5px 20px #0003;padding:4px}\n.awm-mm-choices[hidden]{display:none}.awm-mm-choice{display:block;width:100%;text-align:left;border:0;background:transparent;color:inherit;padding:8px 8px;overflow-wrap:anywhere}.awm-mm-choice:hover{background:var(--SmartThemeQuoteColor)}\n.awm-mm-tools{scrollbar-width:none;-webkit-overflow-scrolling:touch;padding-bottom:4px}.awm-mm-tools::-webkit-scrollbar{display:none}\n.awm-mm-pane-head .awm-mm-select .awm-input{flex:1;width:auto}\n#awmMmExpand{position:absolute;z-index:35;inset:0;display:none;flex-direction:column;gap:4px;padding:8px;background:var(--SmartThemeBlurTintColor);color:var(--SmartThemeBodyColor)}\n.awm-mm-expand-top{display:flex;align-items:center;gap:8px}.awm-mm-expand-top strong{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.awm-mm-expand-tools{display:flex;overflow-x:auto;scrollbar-width:none;gap:4px;flex:none}.awm-mm-expand-tools::-webkit-scrollbar{display:none}.awm-mm-expand-tools .awm-btn{flex:none;white-space:nowrap}\n.awm-mm-expand-find{display:flex;gap:4px}.awm-mm-expand-find[hidden]{display:none}.awm-mm-expand-find input{min-width:0;flex:1}.awm-mm-expand-find button{flex:none}\n.awm-mm-expand-input{caret-color:var(--SmartThemeBodyColor,currentColor);width:100%;flex:1;min-height:0;border:1px solid var(--SmartThemeBorderColor);background:var(--SmartThemeBlurTintColor);color:var(--SmartThemeBodyColor);border-radius:var(--mainBorderRadius,7px);padding:12px;font:inherit;line-height:1.55;resize:none;outline:none}\n@media(max-width:600px){#awm-panel-v03 .awm-title{font-size:.86em}#awm-panel-v03 .awm-head-nav .awm-tab{padding:4px 4px;font-size:.78em}#awm-panel-v03 .awm-main{padding:8px var(--awm-page-pad,16px)}#awm-panel-v03 .awm-head{gap:4px;padding-inline:var(--awm-page-pad,16px)}.awm-mm-tabs{display:none}.awm-mm-pane-head{display:grid;grid-template-columns:minmax(0,1fr) repeat(3,minmax(0,auto));padding:4px;gap:4px}.awm-mm-pane-head strong{grid-column:1;white-space:nowrap;max-width:100%}.awm-mm-pane-head .awm-mm-select{grid-column:2/5}.awm-mm-pane-head>.awm-btn{grid-row:2;padding:4px 4px;min-width:0}.awm-mm-pane-head>[data-mm-save]{grid-column:1/3}.awm-mm-pane-head>[data-mm-overwrite]{grid-column:3}.awm-mm-pane-head>[data-mm-new]{grid-column:4}#awm-panel-v03:has(#awmStorageMode) .awm-card>div[style*=\"justify-content:space-between\"]{flex-wrap:wrap}#awm-panel-v03:has(#awmStorageMode) .awm-form{overflow-x:hidden}}\n";
        style.textContent += `
        .awm-persona-tags{display:flex;gap:4px;flex-wrap:wrap;margin:4px 4px 4px 72px}.awm-persona-tag{border:1px solid var(--SmartThemeBorderColor,#aaa);border-radius:8px;padding:4px 8px;font-size:11px;background:var(--SmartThemeBlurTintColor,#eee);color:var(--SmartThemeBodyColor,#333)}
        @media(min-width:601px){#awmMian .awm-mm-grid{display:flex;min-width:0}#awmMian .awm-mm-pane{min-width:160px;flex:1 1 50%;overflow:hidden}#awmMian .awm-column-divider{width:8px;flex:0 0 8px;cursor:ew-resize;touch-action:none;background:var(--SmartThemeBorderColor,#bbb);border-radius:5px;opacity:.65}#awmMian[data-mm-focus=char] [data-mm-pane=user],#awmMian[data-mm-focus=user] [data-mm-pane=char]{display:none}#awmMian[data-mm-focus] .awm-mm-pane{flex:1 1 100%}#awmMian[data-mm-focus] .awm-column-divider{display:none}}
        
        /* V4.6: the card already displays its name; picker gets the whole row. */
        #awmMian .awm-mm-pane-head>[data-mm-title]{display:none}
        #awmMian .awm-mm-pane-head>[data-mm-save],#awmMian .awm-mm-pane-head>[data-mm-overwrite],#awmMian .awm-mm-pane-head>[data-mm-new]{display:none!important}
        #awmMian .awm-mm-pane-head{display:flex;flex-wrap:nowrap;align-items:center}
        #awmMian .awm-mm-pane-head .awm-mm-select{flex:1 1 auto;min-width:0}
        #awmMian .awm-mm-pane-head>.awm-btn{flex:0 0 auto;white-space:nowrap}
        @media(max-width:600px){#awmMian .awm-mm-pane-head{gap:4px;padding:4px}#awmMian .awm-mm-pane-head>.awm-btn{padding:4px 4px;font-size:.8em}#awmMian .awm-mm-pane-head .awm-mm-select>.awm-input{padding:4px 4px;font-size:.82em}}
        #awm-panel-v03 .awm-head-nav .awm-tabs{flex-wrap:nowrap}
        #awm-panel-v03 .awm-head-nav [data-mm-side]{min-width:22px;text-align:center}
        #awm-panel-v03 .awm-layout-handle{position:absolute;z-index:55;touch-action:none;display:none;background:var(--SmartThemeQuoteColor);border:1px solid var(--SmartThemeBorderColor);opacity:.75;border-radius:9px}
        #awm-panel-v03 .awm-layout-handle-left{position:absolute;z-index:55;touch-action:none;display:none;background:var(--SmartThemeQuoteColor);border:1px solid var(--SmartThemeBorderColor);opacity:.75;border-radius:9px}
        #awm-panel-v03 .awm-drag-cue{display:none;padding:4px 8px;border:1px solid var(--SmartThemeBorderColor);border-radius:6px;cursor:move;touch-action:none}
        #awm-panel-v03.awm-layout-unlocked .awm-drag-cue{display:block}
        #awm-panel-v03.awm-layout-unlocked .awm-layout-handle-left{display:block}
        #awm-panel-v03.awm-layout-unlocked .awm-layout-handle{display:block}
        @media(min-width:601px){#awm-panel-v03 .awm-layout-handle{right:0;top:46%;width:12px;height:46px;cursor:ew-resize}#awm-panel-v03 .awm-layout-handle-left{left:0;top:46%;width:12px;height:46px;cursor:ew-resize}}
        @media(max-width:600px){#awm-panel-v03 .awm-layout-handle{left:calc(50% - 24px);bottom:0;width:48px;height:12px;cursor:ns-resize}#awm-panel-v03 .awm-layout-handle-left{display:none!important}}
        .awm-layout-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px}
        .awm-layout-controls .awm-select{min-width:0;max-width:100%}
        .awm-layout-controls .awm-btn{flex:0 1 auto}
        #awmMian [data-mm-brush].active{background:var(--SmartThemeQuoteColor);border-color:var(--SmartThemeBodyColor)}
        .awm-mm-history{display:flex;align-items:center;gap:4px;flex:none}
        #awmMian [data-mm-history],#awmMmExpand [data-mm-history]{white-space:nowrap;touch-action:manipulation}
        .awm-mm-expand-top strong{min-width:0}
        .awm-mm-commandbar{display:flex;align-items:center;flex:none;width:100%;min-width:0;min-height:32px}
        .awm-mm-commandbar .awm-mm-tools{width:100%;min-width:0;padding:0;overflow-x:auto;flex-wrap:nowrap;scrollbar-width:none}
        .awm-mm-commandbar .awm-mm-find{width:100%;min-width:0;padding:0;align-items:center}
        .awm-mm-commandbar .awm-mm-find[hidden]{display:none}
        .awm-mm-commandbar .awm-mm-find .awm-input{min-width:0;flex:1 1 28%;width:0;padding:4px}
        .awm-mm-commandbar .awm-mm-find [data-mm-count]{white-space:nowrap;font-size:.75em}
        #awmMian[data-find-open] .awm-mm-tools{display:none}
        .awm-mm-pane-head{flex-wrap:nowrap;gap:4px}
        .awm-mm-pane-head strong{flex:0 1 auto;max-width:25%;white-space:nowrap}
        .awm-mm-pane-head .awm-mm-select{flex:1 1 0;min-width:40px}
        .awm-mm-pane-head>.awm-btn{flex:0 0 auto;min-width:0;white-space:nowrap}
        @media(max-width:600px){
          .awm-mm-pane-head{display:flex;flex-wrap:nowrap;gap:4px;padding:4px}
          .awm-mm-pane-head strong{grid-column:auto;max-width:20%;font-size:.8em}
          .awm-mm-pane-head .awm-mm-select{grid-column:auto;flex:1 1 0;min-width:38px}
          .awm-mm-pane-head .awm-mm-select .awm-input{font-size:12px;padding:4px}
          .awm-mm-pane-head .awm-mm-select [data-mm-picker]{padding:4px 4px}
          .awm-mm-pane-head>.awm-btn{grid-column:auto;grid-row:auto;font-size:11px;padding:4px 4px;flex:0 0 auto}
          .awm-mm-commandbar .awm-mm-find .awm-btn{font-size:11px;padding:4px}
          .awm-mm-commandbar .awm-mm-find .awm-input{font-size:12px}
        }`;
        style.textContent += `
#awm-panel-v03{max-width:calc(100vw - 16px)}
#awmMian.awm-mm-narrow .awm-mm-grid{display:block;min-width:0;overflow:hidden}
#awmMian.awm-mm-narrow .awm-mm-pane{height:100%;width:100%;min-width:0}
#awmMian.awm-mm-narrow[data-active="char"] [data-mm-pane="user"],
#awmMian.awm-mm-narrow[data-active="user"] [data-mm-pane="char"]{display:none!important}
#awmMian.awm-mm-narrow .awm-column-divider{display:none!important}
#awmMian.awm-mm-narrow .awm-mm-pane-head .awm-mm-select{min-width:0}
#awm-panel-v03 .awm-card,#awm-panel-v03 .awm-form{max-width:100%;min-width:0}
#awm-panel-v03 .awm-layout-controls>*{max-width:100%}
`;
        style.textContent += '.awm-mm-pending-tags{display:flex;align-items:center;gap:4px;flex:none}.awm-mm-pending-tags:empty{display:none}.awm-mm-pending-tags .awm-btn{flex:none;white-space:nowrap}';
        style.textContent += `
        #awm-panel-v03 .awm-head{min-width:0;flex-wrap:nowrap}
        #awm-panel-v03 .awm-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
        #awm-panel-v03 .awm-head-nav{flex:0 1 auto;min-width:0;max-width:100%;flex-wrap:nowrap}
        #awm-panel-v03 .awm-head-nav .awm-tabs{flex:0 1 auto;min-width:0;overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
        #awm-panel-v03 .awm-head-nav .awm-tab{flex:0 0 auto}
        #awm-panel-v03 .awm-head-nav #awmClose{flex:0 0 auto}
        `;
        root.head.appendChild(style);
    }
    function mmMountConfirm() {
        const panel = root.getElementById(PANEL_ID);
        if (!panel || panel.querySelector('#awmMianConfirm')) return;
        const modal = root.createElement('div');
        modal.id = 'awmMianConfirm';
        modal.style.display = 'none';
        modal.innerHTML = '<div class="awm-mm-dialog"><strong data-mm-confirm-title></strong><p data-mm-confirm-detail></p><div><button class="awm-btn" data-mm-confirm-cancel>取消</button><button class="awm-btn" data-mm-confirm-ok>确认写入</button></div></div>';
        panel.appendChild(modal);
    }
    const MM_CU_VIEW_KEY='鲜虾鱼板面.cuView.v1';
    function mmSavedCuFocus(){try{const saved=hostWindow.SillyTavern?.getContext?.()?.accountStorage?.getItem?.(MM_CU_VIEW_KEY);const value=saved===null||saved===undefined?(hostWindow.localStorage.getItem(MM_CU_VIEW_KEY)||''):saved;return ['char','user'].includes(value)?value:'';}catch(_){return '';}}
    function mmRememberCuFocus(host){const value=host?.dataset.mmFocus||'';mmRuntime.cuFocus=value;try{const ctx=hostWindow.SillyTavern?.getContext?.();if(ctx?.accountStorage?.setItem)ctx.accountStorage.setItem(MM_CU_VIEW_KEY,value);else hostWindow.localStorage.setItem(MM_CU_VIEW_KEY,value);}catch(_){}}

    function mmSelectCuTab(side){
        const host=root.getElementById('awmMian');
        if(host?.dataset.mmFocus || (mmRuntime.cuFocus??mmSavedCuFocus())){
            if(host&&!host.classList.contains('awm-mm-narrow'))host.dataset.mmFocus=side;
            mmRememberCuFocus({dataset:{mmFocus:side}});
        }
        if(host){mmSetActive(side);host.querySelectorAll('.awm-column-focus').forEach(button=>button.textContent=host.dataset.mmFocus===button.closest('[data-mm-pane]')?.dataset.mmPane?'⤡':'⤢');}
        else{mmRuntime.active=side;render('mianmian');}
    }

    function renderMian(main) {
        mmAddStyle();
        mmMountConfirm();
        if (root.getElementById('awmMian') && (mmRuntime.frames.char || mmRuntime.frames.user)) {
            for (const side of ['char','user']) { try { mmFrame(side)?.contentWindow?.__mmBrushClear?.(); } catch (_) {} }
            mmPersistCurrent('char'); mmPersistCurrent('user');
        }
        mmDisposeMian('rerender');
        const restoredCuFocus=mmRuntime.cuFocus??mmSavedCuFocus();if(restoredCuFocus)mmRuntime.active=restoredCuFocus;
        mmRuntime.ready = { char: false, user: false };
        mmRuntime.frames = {};
        mmPendingEditors.char = mmPendingEditors.user = null;
        const tabs = root.getElementById(PANEL_ID)?.querySelector('.awm-tabs');
        if (tabs && !tabs.dataset.mmSaveBound) {
            tabs.dataset.mmSaveBound = '1';
            tabs.addEventListener('click', e => {
                if (e.target.closest('[data-page]')?.dataset.page !== 'mianmian' && root.getElementById('awmMian')) {
                    for (const side of ['char','user']) { try { mmFrame(side)?.contentWindow?.__mmBrushClear?.(); } catch (_) {} }
                    mmPersistCurrent('char'); mmPersistCurrent('user');
                }
            }, true);
        }
        if (!mmRuntime.listenerInstalled) { hostWindow.addEventListener('message', mmOnMessage); mmRuntime.listenerInstalled = true; }
        main.innerHTML = `<div id="awmMian" data-active="char">
            <div class="awm-mm-commandbar"><div class="awm-mm-tools"><span class="awm-mm-pending-tags" data-mm-pending-tags></span>
                <button class="awm-btn" data-mm-tool="tag" data-value="{{user}}">{{user}}</button>
                <button class="awm-btn" data-mm-tool="tag" data-value="{{char}}">{{char}}</button>
                <button class="awm-btn" data-mm-tool="tag" data-value="," title="英文逗号">,</button>
                <button class="awm-btn" data-mm-tool="tag" data-value="." title="英文句号">.</button>
                <button class="awm-btn" data-mm-tool="tag" data-value=":" title="英文冒号">:</button>
                <button class="awm-btn" data-mm-tool="tag" data-value=";" title="英文分号">;</button>
                <button class="awm-btn" data-mm-tool="tag" data-value="!" title="英文感叹号">!</button>
                <button class="awm-btn" data-mm-tool="tag" data-value="?" title="英文问号">?</button>
                <button class="awm-btn" data-mm-tool="tag" data-value="-" title="英文连字符">-</button>
                <button class="awm-btn" data-mm-tool="tag" data-value="/" title="斜杠">/</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="&quot;" data-close="&quot;" title="英文双引号，光标留在中间">&quot;&quot;</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="'" data-close="'" title="英文单引号，光标留在中间">''</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="（" data-close="）" title="中文括号">（）</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="(" data-close=")" title="英文括号">()</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="[" data-close="]" title="英文方括号">[]</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="{" data-close="}" title="英文花括号">{}</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="&lt;" data-close="&gt;" title="英文尖括号">&lt;&gt;</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="《" data-close="》" title="书名号">《》</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="“" data-close="”" title="中文双引号">“”</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="‘" data-close="’" title="中文单引号">‘’</button>
                <button class="awm-btn" data-mm-tool="pair" data-open="【" data-close="】" title="方头括号">【】</button>
                <button class="awm-btn" data-mm-tool="inline" data-value="bold"><b>B</b></button>
                <button class="awm-btn" data-mm-tool="inline" data-value="italic"><i>I</i></button>
                <button class="awm-btn" data-mm-tool="block" data-value="h1">H1</button>
                <button class="awm-btn" data-mm-tool="block" data-value="h2">H2</button>
                <button class="awm-btn" data-mm-tool="block" data-value="bullet">•</button>
                <button class="awm-btn" data-mm-tool="block" data-value="number">1.</button>
                <button class="awm-btn" data-mm-tool="brush" data-mm-brush type="button">格式刷</button>
                
                <button class="awm-btn" data-mm-tool="toggleFind">查找替换</button>
            </div><div class="awm-mm-find" hidden><input class="awm-input" data-mm-find placeholder="搜索当前两栏"><input class="awm-input" data-mm-replace placeholder="替换为"><button class="awm-btn" data-mm-replace-both>批量替换</button><button class="awm-btn" data-mm-find-close type="button" aria-label="返回编辑工具">×</button><span class="awm-meta" data-mm-count></span></div></div>
            <div class="awm-mm-grid" data-mm-grid>
                ${['char','user'].map(side => `<section class="awm-mm-pane" data-mm-pane="${side}"><div class="awm-mm-pane-head"><strong data-mm-title>${side === 'char' ? 'CHAR' : 'User'}</strong><button class="awm-btn" data-mm-refresh type="button" title="从酒馆重新读取当前资料" aria-label="从酒馆重新读取当前资料">↻</button><div class="awm-mm-select"><input class="awm-input" data-mm-search="${side}" placeholder="搜索酒馆资料" autocomplete="off"><button class="awm-btn" data-mm-picker type="button" aria-label="查看酒馆全部资料">▾</button><div class="awm-mm-choices" data-mm-choices hidden></div><datalist id="awm-mm-list-${side}" data-mm-list="${side}"></datalist></div><button class="awm-btn" data-mm-save hidden>保存</button><button class="awm-btn" data-mm-overwrite hidden>覆盖</button><button class="awm-btn" data-mm-new hidden>新建</button><button class="awm-btn" data-mm-history="undo" type="button" title="撤销 (Ctrl+Z)" aria-label="撤销">↶</button><button class="awm-btn" data-mm-history="redo" type="button" title="重做 (Ctrl+Y)" aria-label="重做">↷</button></div></section>`).join('')}
            </div></div>`;
        for (const side of ['char', 'user']) mmSetupPane(side);
        const host = main.querySelector('#awmMian');
        // The punctuation row stays usable with a normal mouse wheel in a narrow panel.
        // Its scrollbar is hidden in CSS, so do not depend on dragging a scrollbar thumb.
        const toolRow = host.querySelector('.awm-mm-tools');
        for (const side of ['char', 'user']) {
            host.querySelectorAll('[data-mm-pane="' + side + '"] [data-mm-history]').forEach(button => {
                button.onmousedown = event => event.preventDefault();
                button.onclick = () => {
                    mmSetActive(side);
                    const frame = mmFrame(side);
                    if (mmRuntime.expandState || mmRuntime.readFailed?.[side] || !frame?.isConnected) return;
                    const key = mmDraftKey(side, mmRuntime.target[side]);
                    if (key && key !== mmDraftKey(side, mmRuntime.loadedCardTarget?.[side])) return;
                    frame.contentWindow?.__mmStepHistory?.(button.dataset.mmHistory === 'redo');
                };
            });
        }
        toolRow.addEventListener('mousedown', event => {
            if (event.target.closest('[data-mm-tool="pair"],[data-mm-tool="tag"],[data-mm-pending-tags] button')) event.preventDefault();
        });
        toolRow.addEventListener('wheel', event => {
            if (toolRow.scrollWidth <= toolRow.clientWidth || !event.deltaY || event.ctrlKey) return;
            event.preventDefault();
            toolRow.scrollLeft += event.deltaY;
        }, { passive: false });
        const updateNarrow = () => {
            const panelEl = root.getElementById(PANEL_ID);
            if (!panelEl || panelEl.style.display === 'none' || !host.isConnected) return;
            const narrow = panelEl.getBoundingClientRect().width < 760;
            host.classList.toggle('awm-mm-narrow', narrow);
            if(narrow)host.removeAttribute('data-mm-focus');else host.dataset.mmFocus=mmRuntime.cuFocus??mmSavedCuFocus();
            mmEnsureVisiblePanes(host);
            awmSyncNav();
        };
        host.__mmResumeLayout = () => {
            mmRuntime.layoutObserver?.disconnect();
            const panelEl = root.getElementById(PANEL_ID);
            if (!panelEl || panelEl.style.display === 'none' || !host.isConnected) return;
            mmRuntime.layoutObserver = new ResizeObserver(updateNarrow);
            mmRuntime.layoutObserver.observe(panelEl);
            updateNarrow();
        };
        host.__mmResumeLayout();
        const grid = host.querySelector('[data-mm-grid]');
        const divider = root.createElement('div'); divider.className = 'awm-column-divider';
        divider.title = '拖动调整 C / U 两栏宽度';
        grid.querySelector('[data-mm-pane="char"]').after(divider);
        let split = null;
        divider.addEventListener('pointerdown', e => {
            if (host.dataset.mmFocus) return;
            e.preventDefault();
            const rect = grid.getBoundingClientRect();
            split = { left: rect.left, width: rect.width };
            divider.setPointerCapture(e.pointerId);
        });
        divider.addEventListener('pointermove', e => {
            if (!split) return;
            const pct = Math.max(20, Math.min(80, (e.clientX - split.left) / split.width * 100));
            grid.querySelector('[data-mm-pane="char"]').style.flex = '0 0 calc(' + pct + '% - 4px)';
        });
        for (const type of ['pointerup','pointercancel']) divider.addEventListener(type, () => { split = null; });
        for (const side of ['char','user']) {
            const pane = host.querySelector('[data-mm-pane="' + side + '"]');
            const button = root.createElement('button'); button.className = 'awm-btn awm-column-focus';
            button.type = 'button'; button.textContent = host.dataset.mmFocus===side?'⤡':'⤢'; button.title = '放大此栏，再点恢复双栏';
            pane.querySelector('.awm-mm-pane-head').appendChild(button);
            button.onclick = () => { host.dataset.mmFocus = host.dataset.mmFocus === side ? '' : side;
                host.querySelectorAll('.awm-column-focus').forEach(b => b.textContent = '⤢');
                if (host.dataset.mmFocus) button.textContent = '⤡'; mmRememberCuFocus(host); mmEnsureVisiblePanes(host); awmSyncNav(); };
        }
        host.querySelectorAll('[data-mm-tool]').forEach(b => b.onclick = () => {
            const command = b.dataset.mmTool;
            if (command === 'toggleFind') { const row = host.querySelector('.awm-mm-find'); row.hidden = false; host.dataset.findOpen = '1'; row.querySelector('[data-mm-find]').focus(); mmSearchBoth(row.querySelector('[data-mm-find]').value);return; }
            const activeSide = mmRuntime.active, win = mmFrame(activeSide)?.contentWindow;
            if (typeof win?.__mmRunTool === 'function') {
                const value=command==='pair'?{open:b.dataset.open||'',close:b.dataset.close||''}:b.dataset.value;
                const on = win.__mmRunTool(command,value);
                if (command === 'brush') b.classList.toggle('active',!!on);
            } else toast('编辑器尚未准备好，请稍后再试','warning');
        });
        const findInput=host.querySelector('[data-mm-find]');
        const searchBinding=mmBindSearch(findInput,mmSearchBoth);
        host.querySelector('[data-mm-find-close]').onclick = () => { searchBinding.cancel();mmSearchBoth('');host.querySelector('.awm-mm-find').hidden = true; delete host.dataset.findOpen; };
        findInput.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){e.stopPropagation();host.querySelector('[data-mm-find-close]').click();}});
        host.querySelector('[data-mm-replace-both]').onclick = () => mmReplaceBoth(host.querySelector('[data-mm-find]').value, host.querySelector('[data-mm-replace]').value);
        mmSetActive(mmRuntime.active);
        mmEnsureVisiblePanes(host);
    }


    // 12. 菜单 / 初始化
    // ============================================================
    // Independent transparent launcher, with size and position persisted per browser.
    const MM_LAUNCHER_FALLBACK_SVG = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="#f7f4ef" stroke="#5b554e" stroke-width="3"/><circle cx="24" cy="28" r="3.5" fill="#5b554e"/><circle cx="40" cy="28" r="3.5" fill="#5b554e"/><path d="M22 39q10 8 20 0" fill="none" stroke="#5b554e" stroke-width="3" stroke-linecap="round"/></svg>');
    const MM_LAUNCHER_IMAGE = (() => {
        try {
            const url = new URL('./vendor/mask-idle.png?v=19.0', import.meta.url);
            if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
        } catch (_) {}
        return MM_LAUNCHER_FALLBACK_SVG;
    })();
    const MM_LAUNCHER_KEY = '鲜虾鱼板面.launcher.v1';
    function mmLauncherSize(size) {
        const value = Math.max(32, Math.min(120, Number(size) || 56));
        const button = root.getElementById('awm-launcher-v54');
        if (button) { button.style.width = value + 'px'; button.style.height = value + 'px'; hostWindow.requestAnimationFrame(()=>mmLauncherClamp(button)); }
        try { hostWindow.localStorage.setItem(MM_LAUNCHER_KEY + '.size', String(value)); } catch (_) {}
        return value;
    }
    function mmLauncherVisible() {
        const saved=hostWindow.SillyTavern?.getContext?.()?.extensionSettings?.awmLauncher?.visible;
        if(typeof saved==='boolean')return saved;
        try{return hostWindow.localStorage.getItem(MM_LAUNCHER_KEY+'.visible')==='true';}catch(_){return false;}
    }
    function mmApplyLauncherVisibility(visible) {
        const button=root.getElementById('awm-launcher-v54');
        if(button){if(!visible)button.dispatchEvent(new hostWindow.Event('awm-launcher-hidden'));button.hidden=!visible;button.style.display=visible?'':'none';if(visible)hostWindow.requestAnimationFrame(()=>mmLauncherClamp(button));}
        const storage = hostWindow.__awmFloatingOrbStorage;
        if (storage?.pickOrb) visible ? storage.start() : storage.stop();
        root.querySelectorAll('#awmLauncherVisible').forEach(input=>input.checked=visible);
    }
    function mmSetLauncherVisible(visible) {
        const ctx=hostWindow.SillyTavern?.getContext?.();
        if(!ctx?.extensionSettings||typeof ctx.saveSettingsDebounced!=='function')throw Error('酒馆设置尚未就绪，请稍后重试');
        ctx.extensionSettings.awmLauncher??={};ctx.extensionSettings.awmLauncher.visible=!!visible;
        ctx.saveSettingsDebounced();
        try{hostWindow.localStorage.setItem(MM_LAUNCHER_KEY+'.visible',String(!!visible));}catch(_){}
        mmApplyLauncherVisibility(!!visible);
    }
    function mmSyncLauncherVisibility() {
        const visible=mmLauncherVisible();
        const ctx=hostWindow.SillyTavern?.getContext?.();
        // Migrate an explicit old browser preference once; otherwise start disabled.
        if(ctx?.extensionSettings&&typeof ctx.extensionSettings.awmLauncher?.visible!=='boolean')mmSetLauncherVisible(visible);
        else{try{hostWindow.localStorage.setItem(MM_LAUNCHER_KEY+'.visible',String(visible));}catch(_){}mmApplyLauncherVisibility(visible);}
    }
    const awmLauncherPositions = new WeakMap();
    function mmLauncherClamp(button, view, dragging=false) {
        if(!button?.isConnected||button.style.display==='none')return;
        const {vp,adapting}=view||awmReadViewport();
        if(!vp.w||!vp.h)return;
        const rect=button.getBoundingClientRect(),margin=8;
        const previous=awmLauncherPositions.get(button);
        const x=Number.isFinite(rect.left)?rect.left:vp.x+vp.w-rect.width-margin;
        const y=Number.isFinite(rect.top)?rect.top:vp.y+vp.h-rect.height-95;
        const restTop=(!dragging&&(adapting||previous?.avoiding)&&previous)?previous.restTop:y;
        const top=Math.max(vp.y+margin,Math.min(vp.y+vp.h-rect.height-margin,restTop));
        button.style.left=Math.max(vp.x+margin,Math.min(vp.x+vp.w-rect.width-margin,x))+'px';
        button.style.top=top+'px';
        button.style.right=button.style.bottom='auto';
        awmLauncherPositions.set(button,{restTop:adapting?restTop:top,avoiding:adapting});
    }
    function mmOrbName(value) {
        const raw = String(value || '').trim();
        const short = raw.split(/[·|｜，,。！!（(【\n]|(?:点击|点按|长按|按住|拖动|双击)/u)[0]
            .replace(/^(?:打开|显示|切换至)\s*/, '').trim();
        return short && Array.from(short).length <= 12 && !/[:@/=]/.test(short) ? short : '入口';
    }

    // 基础收纳器只接受近方形入口。只在检测及隐藏期间适配原节点，
    // 由原收纳器持有节点、渲染图标、处理排除键和派发事件。
    function mmBindOrbs(tools) {
        const api = hostWindow.__awmFloatingOrbStorage;
        if (!api || api.pickOrb) return;
        const base = { ...api }, settings = tools.settings;
        const launcher = root.getElementById('awm-launcher-v54');
        const stored = 'data-awm-orb-stored', fit = 'data-awm-orb-fit';
        const blocked = '#chat,#sheld,#send_form,#form_sheld,#qr--bar,#top-bar,#top-settings-holder,#bottom-bar,#extensionsMenu,#left-nav-panel,#right-nav-panel,#movingDivs,.mes,.drawer,.popup,.panel,.menu_button,.qr--buttons,.ctx-menu,.stmb_floating_clip_button,[data-selection-toolbar],dialog,form,input,select,textarea,nav,header,footer,ul,ol,[contenteditable],[role=toolbar],[role=menu],[role=dialog],[aria-modal=true],[id^="awm-"],[class^="awm-"],[class*=" awm-"]';
        const action = 'button,[role=button],[onclick],[tabindex],a[href]';
        const panel = 'dialog,form,input,textarea,select,[role=dialog],[role=menu],[role=toolbar],[contenteditable],.panel,.popup,[popover]';
        const roots = new Map(), adapted = new Map(), pending = new Set();
        let running = false, frame = 0, verify = 0, cancelPick, unsubscribe, closeMask;
        const enabled = () => settings.floatingOrbStorageEnabled !== false && launcher?.isConnected && !launcher.hidden;
        const manual = () => Array.isArray(settings.floatingOrbManual) ? settings.floatingOrbManual : [];
        const label = el => mmOrbName(el.getAttribute('aria-label') || el.title || el.dataset?.name || el.querySelector('img[alt]')?.alt);
        const visible = el => {
            for (let p = el; p; p = p.parentElement || p.getRootNode().host || p.ownerDocument.defaultView?.frameElement) {
                const css = p.ownerDocument.defaultView.getComputedStyle(p);
                if (p.hidden || p.inert || p.getAttribute('aria-hidden') === 'true' || css.display === 'none' || +css.opacity === 0 ||
                    (css.visibility !== 'visible' && !p.hasAttribute(stored))) return false;
            }
            return true;
        };
        function eligible(el, chosen) {
            if (!el?.isConnected || el.closest(blocked) || el.matches(':disabled,[aria-disabled=true]') ||
                typeof el.click !== 'function') return false;
            const css = el.ownerDocument.defaultView.getComputedStyle(el);
            if (!['fixed','absolute','sticky'].includes(css.position) || css.pointerEvents === 'none') return false;
            const rect = el.getBoundingClientRect(), min = Math.min(rect.width, rect.height), max = Math.max(rect.width, rect.height);
            if (min < 16 || max > 112 || max > min * 3 || !visible(el) ||
                el.querySelector(panel) || el.querySelector(action)) return false;
            if (chosen && !el.matches(action) && !el.onclick && !['pointer','grab','move'].includes(css.cursor) &&
                !el.matches('img,canvas,[title],[aria-label]') && !el.querySelector('img,svg,canvas')) return false;
            if (!chosen && (min < 20 || max > 96 || max > min * 2.5 ||
                !(el.matches(action) || el.onclick || ['pointer','grab','move'].includes(css.cursor)))) return false;
            return chosen || min < 24 || max > 76 || max > min * 1.25;
        }
        function release(el) {
            el.removeAttribute(fit);
            adapted.delete(el);
        }
        function prepare(el, chosen = false) {
            if (adapted.has(el) || el.hasAttribute(stored) || el.ownerDocument.getSelection()?.isCollapsed === false) return;
            const remembered = el.id && el.ownerDocument === root && el.getRootNode() === root && manual().includes('doc#'+el.id);
            if (!eligible(el, chosen || remembered)) return;
            // 避免改动正文、业务面板内的小按钮，或已有焦点的入口。
            if (el.matches(':focus-within')) return;
            for (let parent = el.parentElement; parent && parent !== el.ownerDocument.body; parent = parent.parentElement) {
                const css = el.ownerDocument.defaultView.getComputedStyle(parent);
                if (css.position === 'static' || css.pointerEvents === 'none') continue;
                const box = parent.getBoundingClientRect();
                if (box.width > 120 && box.height > 120) return;
            }
            adapted.set(el, null);
            el.setAttribute(fit, '');
        }
        function sync(final = false) {
            const rows = base.list(), byNode = new Map(rows.map(row => [row.el,row]));
            for (const [el, old] of adapted) {
                const row = byNode.get(el);
                if (!el.isConnected || !roots.has(el.getRootNode())) { release(el); continue; }
                if (row) adapted.set(el,row);
                if (row?.stored) el.setAttribute(fit,'');
                else if (row?.excluded || old?.excluded) el.removeAttribute(fit);
                else if (old || final) release(el);
            }
            const ring = root.getElementById('awm-orb-ring');
            if (ring) {
                const items = rows.filter(row => row.stored);
                const buttons = [...ring.children].slice(ring.childElementCount - items.length);
                items.forEach(({el},i) => {
                    const button = buttons[i];
                    if (button) button.title = label(el), button.setAttribute('aria-label',button.title);
                });
            }
        }
        api.list = () => {
            const rows = base.list(), seen = new Set(rows.map(row => row.el));
            for (const [el,row] of adapted) if (el.isConnected && row?.excluded && !seen.has(el)) rows.push(row);
            return rows.map(row => ({...row,name:label(row.el)}));
        };
        api.setExcludedKeys = keys => {
            const restore = [...adapted].filter(([,row]) => row?.excluded && !keys?.includes(row.key));
            for (const [el] of restore) el.setAttribute(fit,'');
            base.setExcludedKeys(keys);
            if (restore.length && running) { base.rescan(); sync(true); }
        };
        function inspect(node) {
            if (node.nodeType === 1) {
                if (adapted.has(node) && node.hasAttribute(fit) && node.hasAttribute(stored)) {
                    // 同一节点展开成业务面板时，先撤掉临时尺寸，再交回原观察器。
                    node.removeAttribute(fit);
                    const box = node.getBoundingClientRect();
                    if (Math.max(box.width,box.height) > 112 || node.querySelector(panel)) release(node);
                    else node.setAttribute(fit,'');
                }
                if (!node.isConnected || node.closest(blocked)) return;
                if (node.shadowRoot) observe(node.shadowRoot,node);
                if (node.tagName === 'IFRAME') {
                    try {
                        const doc = node.contentDocument;
                        // srcdoc 加载前的临时空文档会在下一帧失效。
                        if (!doc?.head || !doc.defaultView) return;
                        if (doc.URL === 'about:blank' && (node.hasAttribute('srcdoc') || (node.src && node.src !== 'about:blank'))) {
                            loading.add(node);
                            return;
                        }
                        observe(doc,node);
                    } catch {}
                    return;
                }
                if (node.hasAttribute(fit) && !adapted.has(node)) node.removeAttribute(fit);
                if (node.hasAttribute(stored) && !known.has(node)) node.removeAttribute(stored);
                if (node.matches(action+',img,div,span') && !node.hasAttribute(stored)) prepare(node);
            }
        }
        const known = new WeakSet(), loading = new Set();
        function scan(node) {
            if (node.nodeType === 1 && (!node.isConnected || node.closest(blocked))) return;
            inspect(node);
            const walker = (node.ownerDocument || node).createTreeWalker(node,1,{acceptNode: el => el.matches(blocked) ? 2 : 1});
            for (let child = walker.nextNode(); child; child = walker.nextNode()) inspect(child);
        }
        function flush() {
            frame = 0;
            if (!enabled()) return api.stop();
            for (const iframe of loading) if (!iframe.isConnected) loading.delete(iframe);
            for (const [scope,entry] of roots) {
                const host = entry.host;
                if (host && (!host.isConnected || !roots.has(host.getRootNode()) ||
                    (host.tagName === 'IFRAME' && host.contentDocument !== scope))) {
                    entry.dispose(); roots.delete(scope);
                }
            }
            for (const node of pending) {
                if (node.ownerDocument?.defaultView && node.isConnected && !pending.has(node.parentElement)) scan(node);
            }
            pending.clear();
            for (const el of adapted.keys()) if (!el.isConnected) release(el);
            // 原观察器可能先于本帧执行。只在新增适配项没有被认领时补一次核验。
            if (!verify && [...adapted.values()].includes(null)) verify = hostWindow.requestAnimationFrame(() => {
                verify = 0;
                if (!loading.size && [...adapted.values()].includes(null)) { base.rescan(); sync(true); }
            });
        }
        function queue(node) {
            if (node && node !== root.body && node !== root.documentElement) pending.add(node);
            if (!frame) frame = hostWindow.requestAnimationFrame(flush);
        }
        function onLoad(event) {
            const iframe = event.target;
            if (iframe?.tagName !== 'IFRAME' || iframe.closest(blocked)) return;
            // 清空旧版收纳器仍可能排队的、已卸载文档中的节点。
            if (loading.delete(iframe) || [...roots].some(([scope,entry]) => entry.host === iframe && !scope.defaultView)) {
                api.stop();
                api.start();
            } else queue(iframe);
        }
        function observe(scope,host) {
            if (roots.has(scope)) return;
            const style = (scope.ownerDocument || scope).createElement('style');
            style.textContent = `[${fit}]{box-sizing:border-box!important;width:40px!important;height:40px!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;cursor:pointer!important;transition:none!important}`;
            (scope.head || scope).append(style);
            const observer = new hostWindow.MutationObserver(records => {
                for (const record of records) {
                    if (record.target.closest?.(blocked)) continue;
                    if (record.type === 'attributes') queue(record.target);
                    else {
                        for (const node of record.addedNodes) if (node.nodeType === 1 && !node.matches(blocked)) queue(node);
                        if (record.removedNodes.length) queue();
                    }
                }
            });
            observer.observe(scope,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','style','class','disabled','aria-hidden','inert']});
            scope.addEventListener('load',onLoad,true);
            roots.set(scope,{host,dispose(){observer.disconnect();style.remove();scope.removeEventListener('load',onLoad,true);}});
            scan(scope);
        }
        api.start = () => {
            if (running || !enabled()) return;
            closeMask?.();
            running = true;
            unsubscribe = base.subscribe(rows => { for (const row of rows) known.add(row.el); sync(); });
            for (const row of base.list()) known.add(row.el);
            observe(root);
            base.start();
            base.rescan();
            sync(true);
        };
        api.stop = () => {
            running = false;
            cancelPick?.(false);
            unsubscribe?.();
            closeMask?.();
            hostWindow.cancelAnimationFrame(verify);
            verify = 0;
            hostWindow.cancelAnimationFrame(frame);
            frame = 0;
            pending.clear();
            loading.clear();
            for (const entry of roots.values()) entry.dispose();
            roots.clear();
            for (const el of adapted.keys()) release(el);
            base.stop();
        };
        api.rescan = () => {
            if (!enabled()) return [];
            api.start();
            for (const scope of roots.keys()) scan(scope);
            base.rescan();
            sync(true);
            return api.list();
        };
        api.close = () => closeMask ? closeMask() : base.close();
        api.toggle = (button,mask) => {
            if (api.close()) return true;
            // 基础 toggle 会无条件重启收纳。关闭总开关时只显示打码按钮。
            if (!enabled()) {
                const ring = root.createElement('div'), item = root.createElement('button');
                const rect = button.getBoundingClientRect(), icon = root.createElement('img');
                ring.id = 'awm-orb-ring';
                item.type = 'button';
                item.title = '切换打码';
                item.setAttribute('aria-label',item.title);
                item.setAttribute('aria-pressed',button.getAttribute('aria-pressed'));
                icon.src = new URL('./vendor/mask-active.png?v=19.0',import.meta.url).href;
                icon.alt = '';
                icon.dataset.awmMaskIcon = '';
                item.append(icon);
                item.style.left = (rect.left > 56 ? rect.left - 48 : rect.right + 8) + 'px';
                item.style.top = Math.max(0,rect.top + rect.height / 2 - 20) + 'px';
                ring.append(item);
                root.body.append(ring);
                const outside = e => { if (!ring.contains(e.target) && !button.contains(e.target)) api.close(); };
                const key = e => { if (e.key === 'Escape') api.close(); };
                root.addEventListener('pointerdown',outside,true);
                root.addEventListener('keydown',key,true);
                closeMask = () => {
                    root.removeEventListener('pointerdown',outside,true);
                    root.removeEventListener('keydown',key,true);
                    ring.remove();
                    closeMask = null;
                    return true;
                };
                item.onclick = () => { api.close(); mask(); };
                return true;
            }
            api.rescan();
            const result = base.toggle(button,mask);
            sync();
            return result;
        };
        api.pickOrb = () => {
            if (!enabled() || cancelPick) return;
            api.rescan();
            close();
            const overlay = root.createElement('div');
            overlay.id = 'awm-orb-pick';
            overlay.setAttribute('role','dialog');
            overlay.setAttribute('aria-label','手动收纳');
            const note = root.createElement('span'), cancel = root.createElement('button');
            note.setAttribute('role','status');
            note.textContent = '点选悬浮入口';
            cancel.type = 'button';
            cancel.textContent = '取消';
            overlay.append(note,cancel);
            root.body.append(overlay);
            function escape(e) {
                if (e.key === 'Escape') { e.stopPropagation(); cancelPick(true); }
                if (e.key === 'Tab') { e.preventDefault(); cancel.focus(); }
            }
            cancelPick = reopen => {
                root.removeEventListener('keydown',escape,true);
                overlay.remove();
                cancelPick = null;
                if (reopen) { open(); root.querySelector('#awm-orb-manual')?.focus({preventScroll:true}); }
            };
            root.addEventListener('keydown',escape,true);
            cancel.focus({preventScroll:true});
            for (const type of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend']) {
                overlay.addEventListener(type,e => e.stopPropagation());
            }
            overlay.onclick = e => {
                e.preventDefault();
                e.stopPropagation();
                if (e.target === cancel) return cancelPick(true);
                if (e.target !== overlay) return;
                overlay.style.pointerEvents = 'none';
                let el = root.elementFromPoint(e.clientX,e.clientY);
                overlay.style.pointerEvents = '';
                while (el && el !== root.body && !eligible(el,true)) {
                    if (el.matches(blocked)) break;
                    el = el.parentElement;
                }
                if (!el || !eligible(el,true)) { note.textContent = '请选择悬浮入口'; return; }
                prepare(el,true);
                base.rescan();
                sync(true);
                const row = api.list().find(item => item.el === el);
                if (!row) { note.textContent = '无法收纳此项'; return; }
                if (row.excluded) {
                    settings.floatingOrbExcluded = settings.floatingOrbExcluded.filter(key => key !== row.key);
                    api.setExcludedKeys(settings.floatingOrbExcluded);
                }
                if (el.id && row.key === 'doc#'+el.id) settings.floatingOrbManual = [...new Set([...manual(),row.key])].slice(-100);
                tools.saveExtensionSettings();
                cancelPick(true);
                toast('已收纳，关闭对应开关可放回','info');
            };
        };
        if (enabled()) api.start();
    }

    function mmOrbControls() {
        const head = root.querySelector('[data-awm-orb-storage-settings] .awm-orb-settings-head');
        if (!head || head.querySelector('#awm-orb-manual')) return;
        const pick = root.createElement('button');
        pick.id = 'awm-orb-manual';
        pick.type = 'button';
        pick.className = 'menu_button';
        pick.textContent = '手动收纳';
        pick.onclick = () => hostWindow.__awmFloatingOrbStorage?.pickOrb?.();
        const actions = root.createElement('div');
        actions.className = 'awm-orb-actions';
        const rescan = head.querySelector('[data-awm-orb-rescan]');
        if (rescan) actions.append(rescan, pick);
        else actions.append(pick);
        head.append(actions);
        const master = head.querySelector('input');
        if (master) {
            master.setAttribute('aria-label','小章鱼收纳');
            const update = () => { pick.disabled = !master.checked || !mmLauncherVisible(); };
            master.addEventListener('change',update);
            update();
        }
    }
    const loadLauncherTools = () => import('./vendor/selected-tools.js?v=19.0');
    function launcherLog(status) {
        if (hostWindow.__awmLauncherDebug === true) hostWindow.console?.debug('[小章鱼]', status);
    }
    async function mmToggleMaskFromLauncher(valid){
        try{
            if(typeof hostWindow.__awmMaskToggle!=='function')await loadLauncherTools();
            if (!valid()) return;
            if(typeof hostWindow.__awmMaskToggle!=='function')throw Error('打码功能尚未加载，请重新打开鱼板面');
            await hostWindow.__awmMaskToggle();
            launcherLog('mask-ok');
        }catch { if(valid()){launcherLog('mask-failed');toast('打码启动失败','error');} }
    }
    function mmCreateLauncher() {
        if (root.getElementById('awm-launcher-v54')) return;
        mmCreateLauncher.cleanup?.();
        const button = root.createElement('button'); button.id = 'awm-launcher-v54'; button.type = 'button';
        button.title = '鲜虾鱼板面'; button.setAttribute('aria-label', button.title);button.dataset.awmLauncher='';button.setAttribute('aria-pressed','false');
        button.style.cssText = 'position:fixed;z-index:2147483000;right:16px;bottom:96px;padding:0;border:0;background:transparent;box-shadow:none;cursor:grab;touch-action:none;overflow:visible;display:block';
        const fallbackIcon = typeof MM_LAUNCHER_FALLBACK_SVG === 'string'
            ? MM_LAUNCHER_FALLBACK_SVG
            : 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2232%22%20r%3D%2228%22%20fill%3D%22%23f7f4ef%22%20stroke%3D%22%235b554e%22%20stroke-width%3D%223%22%2F%3E%3C%2Fsvg%3E';
        const picture = root.createElement('img'); picture.decoding = 'async'; picture.src = hostWindow.__awmMaskIcons?.[0] || MM_LAUNCHER_IMAGE || fallbackIcon;
        if (typeof hostWindow.Image === 'function' && /^https?:\/\//i.test(MM_LAUNCHER_IMAGE) && /mask-idle\.png/i.test(MM_LAUNCHER_IMAGE)) { try { const pre = new hostWindow.Image(); pre.decoding = 'sync'; pre.src = MM_LAUNCHER_IMAGE.replace(/mask-idle\.png/i, 'mask-active.png'); hostWindow.__awmMaskPreload = pre; } catch (_) {} } picture.alt = ''; picture.draggable = false;
        let retryCount = 0, retryTimer = 0;
        picture.onerror = () => {
            if (picture.src === fallbackIcon) return;
            if (retryCount === 0 && /^https?:/i.test(picture.src || '')) {
                retryCount = 1;
                const baseSrc = picture.src;
                retryTimer = hostWindow.setTimeout(() => {
                    retryTimer = 0;
                    if (!picture.isConnected || picture.src === fallbackIcon) return;
                    picture.src = baseSrc + (baseSrc.includes('?') ? '&' : '?') + '_r=1';
                }, 800);
                return;
            }
            picture.onerror = null;
            picture.src = fallbackIcon;
        };
        picture.style.cssText = 'width:100%;height:100%;object-fit:contain;pointer-events:none'; button.appendChild(picture);
        (root.body || root.documentElement).appendChild(button);
        mmLauncherSize(hostWindow.localStorage.getItem(MM_LAUNCHER_KEY + '.size'));
        mmApplyLauncherVisibility(mmLauncherVisible());
        try { const position = JSON.parse(hostWindow.localStorage.getItem(MM_LAUNCHER_KEY + '.position') || 'null');
            if (position && Number.isFinite(+position.x) && Number.isFinite(+position.y)) { button.style.left = position.x + 'px'; button.style.top = position.y + 'px'; button.style.right = button.style.bottom = 'auto'; }
        } catch (_) {}
        awmBindSharedViewport();
        awmQueueViewportLayout();
        const listeners = [];
        function listen(target, type, handler, capture = false) {
            target.addEventListener(type, handler, capture);
            listeners.push(() => target.removeEventListener(type, handler, capture));
        }
        let press = null, timer, generation = 0, suppressClickUntil = 0;
        const now = () => hostWindow.performance.now();
        const valid = p => p.generation === generation && button.isConnected && !button.hidden && !root.hidden;
        const storage = () => hostWindow.__awmFloatingOrbStorage;
        const panel = () => { storage()?.close(); open(); };
        function clearHold() {
            hostWindow.clearTimeout(timer);
            delete button.dataset.awmHoldStage;
        }
        function finish(p) {
            p.consumed = true;
            press = null;
            suppressClickUntil = now() + 400;
            clearHold();
            try { button.releasePointerCapture(p.id); } catch {}
        }
        function cancel() {
            generation++;
            if (press) { finish(press); launcherLog('cancel'); }
        }
        mmCreateLauncher.cleanup = () => {
            if (retryTimer) hostWindow.clearTimeout(retryTimer);
            cancel();
            for (const off of listeners) off();
            button.remove();
            storage()?.stop();
            mmCreateLauncher.cleanup = null;
            launcherLog('destroy');
        };
        async function toggleRing(p) {
            try {
                if (!storage()) await loadLauncherTools();
                if (!valid(p)) return;
                if (!storage()) throw Error();
                if (!storage().toggle(button, () => {
                    const request = { generation };
                    void mmToggleMaskFromLauncher(() => valid(request));
                })) toast('当前空间不足，请收起键盘后重试', 'info');
            } catch {
                if (valid(p)) { launcherLog('ring-failed'); toast('悬浮球收纳启动失败', 'warning'); }
            }
        }
        function advance(p) {
            if (press !== p || p.moved) return;
            if (!valid(p)) return cancel();
            const ms = now() - p.start;
            if (ms >= 500) button.dataset.awmHoldStage = 'ring';
            else timer = hostWindow.setTimeout(() => advance(p), 500 - ms);
        }
        listen(root, 'pointerdown', () => { if (!press) generation++; }, true);
        listen(button, 'pointerdown', e => {
            if (press || e.isPrimary === false || e.button !== 0) return;
            e.preventDefault();
            const { left, top } = button.getBoundingClientRect();
            press = { generation: ++generation, id: e.pointerId, start: now(), event: e, left, top };
            try { button.setPointerCapture(e.pointerId); } catch {}
            advance(press);
        });
        function move(e) {
            const p = press;
            if (!p || p.id !== e.pointerId) return;
            const dx = e.clientX - p.event.clientX, dy = e.clientY - p.event.clientY;
            if (!p.moved && Math.hypot(dx, dy) <= 10) return;
            if (!p.moved) { clearHold(); storage()?.close(); launcherLog('drag'); }
            p.moved = true;
            button.style.left = p.left + dx + 'px'; button.style.top = p.top + dy + 'px';
            button.style.right = button.style.bottom = 'auto';
            mmLauncherClamp(button, undefined, true);
        }
        listen(root, 'pointermove', move, true);
        listen(root, 'pointerup', e => {
            const p = press;
            if (!p || p.consumed || p.id !== e.pointerId) return;
            if (!valid(p)) return cancel();
            const ms = now() - p.start;
            if (!p.moved) move(e);
            finish(p);
            if (p.moved) {
                try { hostWindow.localStorage.setItem(MM_LAUNCHER_KEY + '.position', JSON.stringify({ x: button.offsetLeft, y: button.offsetTop })); } catch {}
            } else if (ms >= 500) void toggleRing(p);
            else { launcherLog('panel'); panel(); }
        }, true);
        for (const type of ['pointercancel', 'lostpointercapture']) {
            listen(root, type, e => { if (press?.id === e.pointerId) cancel(); }, true);
        }
        listen(hostWindow, 'blur', cancel);
        listen(root, 'visibilitychange', cancel);
        listen(button, 'awm-launcher-hidden', () => { cancel(); storage()?.close(); });
        listen(button, 'contextmenu', e => { e.preventDefault(); e.stopImmediatePropagation(); });
        listen(button, 'click', e => {
            e.preventDefault(); e.stopImmediatePropagation();
            if (!press && e.detail === 0 && now() >= suppressClickUntil) panel();
        });
        storage()?.start();
    }
    function createMenuButton() {
        if (root.getElementById('awm-menu-button-v04')) return;

        const menu = root.querySelector('#extensionsMenu') || root.querySelector('#extensions_menu');
        if (!menu) {
            setTimeout(createMenuButton, 1000);
            return;
        }

        const b = root.createElement('div');
        b.id = 'awm-menu-button-v04';
        b.className = 'list-group-item flex-container flexGap5 interactable';
        b.innerHTML = '<span>🍥 鲜虾鱼板面</span>';
        b.onclick = open;
        menu.prepend(b);
    }

    const MM_EXTENSION_SETTINGS_ID='awm-extension-settings';
    let mmSettingsAttempts=0;
    async function mmInjectExtensionSettings() {
        if(root.getElementById(MM_EXTENSION_SETTINGS_ID))return;
        const target=root.querySelector('#extensions_settings2')||root.querySelector('#extensions_settings');
        if(!target){if(++mmSettingsAttempts<30)hostWindow.setTimeout(mmInjectExtensionSettings,1000);return;}
        try{
            const script=root.currentScript?.src||[...root.scripts].map(s=>s.src)
                .find(src=>/\/(?:鲜虾鱼板面|mianmianmianmianmian)\/index\.js(?:\?|$)/.test(decodeURI(src)));
            const urls=[script&&new URL('settings.html',script),
                '/scripts/extensions/third-party/mianmianmianmianmian/settings.html',
                '/scripts/extensions/third-party/鲜虾鱼板面/settings.html'].filter(Boolean);
            let response;
            for(const url of urls){try{const result=await hostWindow.fetch(url,{credentials:'same-origin'});if(result.ok){response=result;break;}}catch(err){mmSilentError('settings-html-fetch',err);}}
            if(!response)throw new Error('settings.html 无法读取');
            const wrapper=root.createElement('div');wrapper.id=MM_EXTENSION_SETTINGS_ID;
            wrapper.innerHTML=await response.text();
            if(root.getElementById(MM_EXTENSION_SETTINGS_ID))return;
            target.appendChild(wrapper);
            bindExtensionSettings(wrapper);
        }catch(error){console.warn('[鲜虾鱼板面] 扩展设置未加载',error);}
    }
    // V12.3 portable persona cards. Original raw world-info is retained in the extension envelope.
    const MM_USER_CARD_KEY = 'mianmian_user_card';
    function mmUniqueName(base, names) {
        let name=base, i=2; const used=new Set(names.map(n=>String(n).toLowerCase()));
        while(used.has(name.toLowerCase()))name=base+' ('+(i++)+')'; return name;
    }
    function mmPortableBook(raw, name) {
        return {name,extensions:{},entries:Object.values(raw.entries||{}).map((e,i)=>({
            id:Number.isInteger(e.uid)?e.uid:i,keys:e.key||[],secondary_keys:e.keysecondary||[],
            comment:e.comment||'',content:e.content||'',enabled:!e.disable,constant:!!e.constant,
            selective:!!e.selective,insertion_order:e.order??100,position:e.position===0?'before_char':'after_char',
            case_sensitive:e.caseSensitive??false,extensions:{...structuredClone(e),position:e.position??0}
        }))};
    }
    function mmNativeBook(book) {
        return {entries:Object.fromEntries((book.entries||[]).map((e,i)=>[i,{
            ...(e.extensions||{}),uid:i,key:e.keys||[],keysecondary:e.secondary_keys||[],comment:e.comment||e.name||'',
            content:e.content||'',disable:e.enabled===false,constant:!!e.constant,selective:e.selective!==false,
            order:e.insertion_order??100,position:e.extensions?.position??(e.position==='before_char'?0:1),
            caseSensitive:e.case_sensitive??e.extensions?.caseSensitive??null
        }]))};
    }
    async function mmAvatarData(value) {
        if(!value)throw Error('头像未读取成功');
        const url=new URL(value,hostWindow.location.href);
        if(url.protocol!=='data:'&&url.origin!==hostWindow.location.origin)throw Error('头像必须来自当前酒馆');
        if(url.protocol==='data:'&&!/^data:image\/(png|jpeg|webp|gif);base64,/i.test(value))throw Error('头像格式不支持');
        if(url.protocol==='data:'){if(value.length>28*1024*1024)throw Error('头像超过20MB');return value;}
        const response=await hostWindow.fetch(value);if(!response.ok)throw Error('头像读取失败');
        const blob=await response.blob();if(blob.size>20*1024*1024)throw Error('头像超过20MB');
        return await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});
    }
    function mmCardDownload(blob,name) {const url=URL.createObjectURL(blob),a=root.createElement('a');a.href=url;a.download=name.replace(/[\\/:*?"<>|]/g,'_');a.click();hostWindow.setTimeout(()=>URL.revokeObjectURL(url),30000);}
    function mmCardDialog(title) {
        root.getElementById('awmUserCardDialog')?.remove();
        const doc=root,d=doc.createElement('dialog');d.id='awmUserCardDialog';d.setAttribute('aria-label',title);
        d.style.cssText='box-sizing:border-box;width:min(420px,calc(100vw - 24px));max-height:80dvh;overflow:auto;margin:auto;padding:var(--awm-page-pad,16px);border:1px solid var(--SmartThemeBorderColor,#aaa);border-radius:10px;background:var(--SmartThemeBlurTintColor,#f7f5ed);color:var(--SmartThemeBodyColor,#333);font:inherit;overflow-wrap:anywhere';
        const h=doc.createElement('strong');h.textContent=title;d.append(h);
        const actions=doc.createElement('div');actions.style.cssText='display:flex;flex-wrap:nowrap;gap:8px;align-items:center;margin-top:16px';d.append(actions);d._actions=actions;
        doc.body.append(d);d.addEventListener('close',()=>{mmLog('cardDialog','user','closed','',undefined,{title});d.remove();});d.showModal();
        mmLog('cardDialog','user','opened','',undefined,{title});return d;
    }
    function mmCardButton(d,label,fn){const b=d.ownerDocument.createElement('button');b.type='button';b.className='awm-card-action';b.textContent=label;b.style.cssText='box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:auto;min-width:48px;min-height:44px;margin:0;padding:8px 12px;white-space:nowrap;word-break:normal;writing-mode:horizontal-tb;font:inherit;color:inherit;background:transparent;border:1px solid var(--line,#aaa);border-radius:6px;cursor:pointer';b.onclick=fn;d._actions.append(b);return b;}
    function mmCardText(d,text){const p=d.ownerDocument.createElement('p');p.textContent=text;p.style.cssText='margin:8px 0;line-height:1.5';d.insertBefore(p,d._actions);return p;}
    function mmCardProgress(d,text){mmLog('cardProgress','user','progress','',undefined,{step:text});}
    function mmCardNotice(text,type='success'){
        try{if(hostWindow.toastr?.[type]){hostWindow.toastr[type](text,'',{timeOut:type==='error'?7000:3500,extendedTimeOut:1000,closeButton:true,tapToDismiss:true});return;}}catch(_){}
        toast(text,type);
    }
    function mmCardFailure(d,stage,error,began,details,message){mmLog(stage,'user','failed',error,began,details);mmCardNotice(message||error.message||String(error),'error');}
    function mmCardConfirm(d,text,accept){
        if(d._confirm)return;const area=d.ownerDocument.createElement('div');d._confirm=area;area.style.cssText='display:flex;flex-wrap:wrap;gap:12px;align-items:center';
        d._actions.hidden=true;d._actions.style.display='none';d.append(area);
        const p=d.ownerDocument.createElement('p');p.textContent=text;p.style.flexBasis='100%';area.append(p);
        const wrap={ownerDocument:d.ownerDocument,_actions:area};
        const back=()=>{area.remove();d._confirm=null;d._actions.hidden=false;d._actions.style.display='flex';};
        mmCardButton(wrap,'确认',()=>{back();accept();});mmCardButton(wrap,'返回',back);
    }
    function mmCardEqual(a,b){const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;return JSON.stringify(stable(a))===JSON.stringify(stable(b));}
    async function mmCardTimed(step,fn){const began=Date.now();try{const result=await fn();mmLog('cardStep','user','completed','',began,{step});return result;}catch(error){mmLog('cardStep','user','failed',error,began,{step});throw error;}}
    async function mmCreateCardBook(book,fallback,created){
        const began=Date.now(),native=await import('/scripts/world-info.js'),utils=await import('/scripts/utils.js');
        if(typeof native.saveWorldInfo!=='function')throw Error('原生世界书保存接口不可用');
        const base=(await utils.getSanitizedFilename(book.name||fallback)).trim();if(!base)throw Error('世界书名称无效');
        const same=(a,b)=>utils.equalsIgnoreCaseAndAccents?utils.equalsIgnoreCaseAndAccents(a,b):a.toLowerCase()===b.toLowerCase();
        let name='',ok=false;const attempted=[];
        for(let retry=0;retry<3;retry++){
            const names=[...mmApi('getWorldbookNames')(),...attempted];name=base;let n=2;
            while(names.some(old=>same(old,name)))name=base+' ('+(n++)+')';
            mmLog('cardWorldbook','user','create','',began,{name});
            ok=await mmCardTimed('创建世界书',()=>mmApi('createWorldbook')(name,[]));if(ok)break;
            attempted.push(name);await native.updateWorldInfoList?.();
            if(!mmApi('getWorldbookNames')().some(old=>same(old,name)))throw Error('世界书「'+name+'」创建接口返回失败，未确认重名');
        }
        if(!ok)throw Error('世界书名称连续冲突，请稍后重试');
        created(name);await mmCardTimed('写入世界书',()=>native.saveWorldInfo(name,structuredClone(book.data),true));
        const read=await (await mmSettingsFetch('/api/worldinfo/get',{name})).json();
        if(!mmCardEqual(read.entries,book.data.entries))throw Error('世界书「'+name+'」保存回读不一致');
        mmLog('cardWorldbook','user','verified','',began,{name});return name;
    }
    async function mmOverwriteCardBook(book,target,changed){
        const began=Date.now(),native=await import('/scripts/world-info.js'),utils=await import('/scripts/utils.js');
        const bound=String(mmApi('getPersona')(target.id)?.lorebook||'').trim();
        const wanted=bound||(await utils.getSanitizedFilename(book.name||target.name+' 世界书')).trim();
        if(!wanted)throw Error('世界书名称无效');
        const same=(a,b)=>utils.equalsIgnoreCaseAndAccents?utils.equalsIgnoreCaseAndAccents(a,b):a.toLowerCase()===b.toLowerCase();
        const existing=mmApi('getWorldbookNames')().find(n=>same(n,wanted));
        if(!existing)return mmCreateCardBook({...book,name:wanted},wanted,name=>changed(name,'created'));
        mmLog('cardWorldbook','user','overwrite-start','',began,{name:existing});
        changed(existing,'overwrite-attempted');
        await mmCardTimed('覆盖世界书',()=>native.saveWorldInfo(existing,structuredClone(book.data),true));
        const read=await (await mmSettingsFetch('/api/worldinfo/get',{name:existing})).json();
        if(!mmCardEqual(read.entries,book.data.entries))throw Error('世界书「'+existing+'」覆盖后回读不一致');
        changed(existing,'overwritten');mmLog('cardWorldbook','user','overwrite-verified','',began,{name:existing});return existing;
    }
    let mmCardBusy=false;
    async function mmBuildUserCard(target,snapshot) {
        if(!snapshot?.card?.data||!target||target.kind==='placeholder')throw Error('请先选择 U');
        const data=structuredClone(snapshot.card.data);
        const persona=target.kind==='existing'?structuredClone(mmApi('getPersona')(target.id)):{name:data.name,description:data.description};
        if(target.kind==='existing'&&persona.avatar_id!==target.id)throw Error('U 身份不一致');
        const name=String(data.name||persona.name||'').trim();if(!name)throw Error('User 名称为空');
        persona.name=name;persona.description=String(data.description||'');
        const book=data.character_book;
        if(book?._mmBookReadFailed||mmRuntime.loadedWorldbooks.user?.failed)throw Error('世界书读取失败，请重新读取后导出');
        const linked=String(persona.lorebook||''); let raw=null,bookName=linked||book?.name||'';
        const began=Date.now();
        const [bookRaw,avatar]=await Promise.all([linked?mmCardTimed('读取世界书',()=>mmSettingsFetch('/api/worldinfo/get',{name:linked}).then(r=>r.json())):Promise.resolve(null),mmCardTimed('读取头像',()=>mmAvatarData(snapshot.avatarData||(target.kind==='existing'?mmApi('getPersonaAvatarPath')(target.id):'')))]);raw=bookRaw;
        mmLog('cardRead','user','completed','',began,{worldbook:linked,avatarBytes:avatar.length});
        if(raw&&(!raw.entries||typeof raw.entries!=='object'))throw Error('世界书数据不完整');
        // Preserve native settings and merge editor text changes by stable uid.
        if(book?.entries?.length||book?.name){
            if(linked&&book.name!==linked)throw Error('编辑中的世界书与绑定名称不同，请先保存关联再导出');
            const old=raw||{entries:{}},merged={...old,entries:{}};
            for(let i=0;i<(book.entries||[]).length;i++){
                const e=book.entries[i],uid=e._mmRaw?.uid??i;
                const base=old.entries[uid]||mmNativeBook({entries:[e]}).entries[0];
                merged.entries[uid]={...base,uid,comment:e.comment||'',content:e.content||'',key:e.keys||[],keysecondary:e.secondary_keys||[],disable:e.enabled===false};
            } raw=merged;
        }
        const portable={spec:'chara_card_v2',spec_version:'2.0',data:{...data,name,description:persona.description,tags:snapshot.userTags||[],creator:'鲜虾鱼板面',character_version:'1.0',extensions:{}}};
        delete portable.data._mmUserTags;
        if(raw){portable.data.character_book=mmPortableBook(raw,bookName);persona.lorebook=bookName;}
        else delete portable.data.character_book;
        portable.data.extensions[MM_USER_CARD_KEY]={version:1,persona,avatar,worldbooks:raw?[{name:bookName,data:raw}]:[]};
        return portable;
    }
    function mmCardPaint() {
        return new Promise(resolve=>{
            const next=()=>hostWindow.setTimeout(resolve,0);
            if(root.visibilityState==='hidden'||!hostWindow.requestAnimationFrame)return next();
            const fallback=hostWindow.setTimeout(resolve,120);
            hostWindow.requestAnimationFrame(()=>{hostWindow.clearTimeout(fallback);next();});
        });
    }
    function mmCardDialogBusy(dialog, busy) {
        dialog.querySelectorAll('button').forEach(button=>button.disabled=busy);
        dialog.oncancel=busy?event=>event.preventDefault():null;
    }
    function mmExportUserCard() {
        if(mmCardBusy||mmWriteLocked())return;
        const target=structuredClone(mmRuntime.target.user),snapshot=mmFrame('user')?.contentWindow?.__mmSnapshot?.();
        const d=mmCardDialog('导出用户卡');mmCardText(d,'导出：'+(snapshot?.card?.data?.name||'未选择')+' · 包含头像、设定和关联世界书');
        const perform=async format=>{if(mmCardBusy||mmWriteLocked())return;const began=Date.now();mmCardBusy=true;
            mmCardDialogBusy(d,true);mmInlineBusy('user','exportUserCard',true);mmCardProgress(d,'正在读取头像和世界书…');mmLog('exportUserCard','user','started','',began,{format});
            try{await mmCardPaint();const card=await mmBuildUserCard(target,snapshot),name=card.data.name;
                if(format==='json')mmCardDownload(new Blob([JSON.stringify(card,null,2)],{type:'application/json'}),name+'.json');
                else {mmCardProgress(d,'正在编码 PNG…');await mmCardPaint();
                    const img=new hostWindow.Image();img.src=card.data.extensions[MM_USER_CARD_KEY].avatar;await img.decode();
                    const canvas=root.createElement('canvas');const scale=Math.min(1,2048/Math.max(img.naturalWidth,img.naturalHeight));canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
                    const frame=mmFrame('user')?.contentWindow;if(!frame?.injectCharaPNG)throw Error('编辑器尚未准备好');
                    const png=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('PNG 编码失败')),'image/png'));
                    const bytes=new Uint8Array(await png.arrayBuffer());
                    mmCardDownload(new Blob([frame.injectCharaPNG(bytes,card)],{type:'image/png'}),name+'.png');}
                d.close();mmLog('exportUserCard','user','completed','',began,{format});mmCardNotice('已导出用户卡');
            }catch(e){mmCardFailure(d,'exportUserCard',e,began);}finally{mmCardBusy=false;mmCardDialogBusy(d,false);mmInlineBusy('user','exportUserCard',false);}};
        mmCardButton(d,'PNG',()=>perform('png'));mmCardButton(d,'JSON',()=>perform('json'));mmCardButton(d,'取消',()=>d.close());
    }
    function mmReadCardPNG(bytes) {
        if(bytes.length<20||[137,80,78,71,13,10,26,10].some((b,i)=>bytes[i]!==b))throw Error('不是有效 PNG');
        const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let found=null;
        for(let p=8;p+12<=bytes.length;){const n=view.getUint32(p),type=new TextDecoder().decode(bytes.slice(p+4,p+8));if(n>bytes.length-p-12)throw Error('PNG 数据损坏');
            if(type==='tEXt'){const chunk=bytes.slice(p+8,p+8+n),zero=chunk.indexOf(0),key=new TextDecoder().decode(chunk.slice(0,zero));
                if(zero>=0&&(key==='chara'||key==='ccv3')){const encoded=new TextDecoder().decode(chunk.slice(zero+1));const parsed=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))));if(key==='ccv3'||!found)found=parsed;}}
            p+=n+12;if(type==='IEND')break;
        }if(!found)throw Error('PNG 中没有角色卡数据');return found;
    }
    function mmValidateUserCard(card) {
        const data=card?.data||card;if(!data||typeof data.name!=='string'||typeof data.description!=='string')throw Error('卡片缺少名称或正文');
        if(!data.name.trim()||data.name==='current')throw Error('卡片名称无效');
        const extra=data.extensions?.[MM_USER_CARD_KEY];if(extra&&extra.version!==1)throw Error('暂不支持此用户卡版本');
        if(extra?.worldbooks&&(!Array.isArray(extra.worldbooks)||extra.worldbooks.length>1))throw Error('用户卡世界书结构不支持');
        const books=extra?.worldbooks|| (data.character_book? [{name:data.character_book.name||data.name+' 世界书',data:mmNativeBook(data.character_book)}]:[]);
        for(const b of books){if(typeof b.name!=='string'||!b.data?.entries||typeof b.data.entries!=='object'||Array.isArray(b.data.entries))throw Error('世界书结构不完整');for(const e of Object.values(b.data.entries)){if(!e||typeof e.content!=='string')throw Error('世界书条目正文无效');}}
        if(extra?.persona?.lorebook&&!books.some(b=>b.name===extra.persona.lorebook))throw Error('卡片缺少所绑定世界书，未导入');
        return {data,extra,books};
    }
    async function mmImportUserCardFile(file) {
        if(mmCardBusy||mmWriteLocked())return;
        const target=mmRuntime.target.user?.kind==='existing'?structuredClone(mmRuntime.target.user):null;
        const d=mmCardDialog('导入用户卡');
        mmCardBusy=true;mmCardDialogBusy(d,true);mmInlineBusy('user','importUserCard',true);mmCardProgress(d,'正在解析用户卡…');
        let parsed,avatar='',avatarFile=null;
        try{
            await mmCardPaint();
            if(file.size>50*1024*1024)throw Error('卡片超过50MB');
            const png=/\.png$/i.test(file.name),card=png?mmReadCardPNG(new Uint8Array(await file.arrayBuffer())):JSON.parse(await file.text());
            parsed=mmValidateUserCard(card);avatar=parsed.extra?.avatar||'';
            if(avatar&&!/^data:image\/(png|jpeg|webp|gif);base64,/i.test(avatar))throw Error('卡片头像格式不支持');
            if(!avatar&&png)avatarFile=new Blob([file],{type:'image/png'});
        }catch(error){
            mmCardFailure(d,'importUserCard',error,undefined,{step:'解析文件'});
            mmCardButton(d,'关闭',()=>d.close());
            return;
        }finally{
            mmCardBusy=false;mmCardDialogBusy(d,false);mmInlineBusy('user','importUserCard',false);
        }
        mmCardProgress(d,'选择导入方式');
        mmCardText(d,parsed.data.name+' · '+parsed.books.length+' 本世界书'+(avatar||avatarFile?' · 含头像':' · 无头像'));
        mmCardText(d,'新建会另存同名世界书。覆盖会替换当前 User 及其绑定世界书的内容；未绑定时覆盖导入卡的同名世界书。共用该书的角色也会使用更新后的内容。');
        async function apply(overwrite){if(mmCardBusy||mmWriteLocked())return;const began=Date.now();let step='准备';mmCardBusy=true;mmCardDialogBusy(d,true);mmInlineBusy('user','importUserCard',true);mmCardProgress(d,'正在准备导入…');mmLog('importUserCard','user','started','',began,{overwrite});let bookCreated='',bookChange='';const operation=mmBeginOperation('user',target||{kind:'new'},'import-user-card');
            try {
                await mmCardPaint();
                if(overwrite&&(!target||mmRuntime.target.user?.id!==target.id))throw Error('当前 U 已变化，请重新导入');
                const name=overwrite?parsed.data.name:mmUniqueName(parsed.data.name,mmNames('user'));
                if(overwrite&&mmApi('getPersonaIds')().some(id=>id!==target.id&&mmApi('getPersona')(id)?.name===name))throw Error('已有其他同名 User，请选择新建导入');
                const patch={name,description:parsed.data.description,lorebook:''};
                for(const k of ['title','position','depth','role'])if(parsed.extra?.persona?.[k]!==undefined)patch[k]=parsed.extra.persona[k];
                if(avatar||avatarFile){
                    const image=new hostWindow.Image(),url=avatarFile?hostWindow.URL.createObjectURL(avatarFile):avatar;
                    try{image.src=url;await image.decode();patch.avatar=avatarFile||await (await hostWindow.fetch(avatar)).blob();}
                    finally{if(avatarFile)hostWindow.URL.revokeObjectURL(url);}
                }
                if(parsed.books.length){step='世界书';mmCardProgress(d,'正在保存并核验世界书…');patch.lorebook=overwrite?await mmOverwriteCardBook(parsed.books[0],target,(name,change)=>{bookCreated=name;bookChange=change;}):await mmCreateCardBook(parsed.books[0],patch.name+' 世界书',name=>{bookCreated=name;bookChange='created';});}
                step='User';mmCardProgress(d,'正在保存 User…');
                let id;
                if(overwrite){await mmApi('updatePersonaWith')(target.id,p=>({...p,...patch}),{render:'immediate'});id=target.id;}
                else {if(!await mmApi('createPersona')(name,patch,{render:'immediate'}))throw Error('User 创建未确认');id=mmPersonaIdentity(name);}
                step='保存核验';mmCardProgress(d,'正在核验 User 保存结果…');await mmCardTimed('核验User保存',()=>mmConfirmPersona(id,{name,description:patch.description,lorebook:patch.lorebook}));
                if(Array.isArray(parsed.data.tags))mmSavePersonaTags(id,parsed.data.tags);
                mmEndOperation('user',operation);mmClearSideDraftCache('user');await mmSelect('user',name,id,true);
                d.close();mmLog('importUserCard','user','completed','',began,{overwrite,bookCreated,bookChange});mmCardNotice('已导入：'+name);
            }catch(e){mmCardFailure(d,'importUserCard',e,began,{step,overwrite,bookCreated,bookChange},'导入未完成（'+step+'）：'+e.message+(bookCreated?'；世界书「'+bookCreated+'」'+(bookChange==='created'?'已创建':bookChange==='overwritten'?'已覆盖':'写入结果待核对'):'')+'。详情已记入操作记录。');}
            finally{mmEndOperation('user',operation);mmCardBusy=false;mmCardDialogBusy(d,false);mmInlineBusy('user','importUserCard',false);}
        }
        mmCardButton(d,'新建',()=>apply(false));if(target)mmCardButton(d,'覆盖',()=>apply(true));mmCardButton(d,'取消',()=>d.close());
    }
    function mmImportUserCard(){if(mmCardBusy||mmWriteLocked())return;const input=root.createElement('input');input.type='file';input.accept='.png,.json';input.onchange=()=>{if(input.files?.[0])mmImportUserCardFile(input.files[0]).catch(e=>{mmCardFailure(null,'importUserCard',e,undefined,{step:'解析文件'});});};input.click();}
    async function mmConvertUserCard(){
        if(mmCardBusy||mmWriteLocked())return;
        const target=structuredClone(mmRuntime.target.user),snapshot=mmFrame('user')?.contentWindow?.__mmSnapshot?.();
        mmCardBusy=true;const operation=mmBeginOperation('user',target,'convert-user-card');mmInlineBusy('user','convertUserCard',true);
        const began=Date.now(),d=mmCardDialog('转为角色卡');let step='读取';
        mmCardButton(d,'关闭',()=>d.close());
        mmCardDialogBusy(d,true);mmCardProgress(d,'正在读取头像和世界书…');mmLog('convertUserCard','user','started','',began);
        let createdName='',createdBook='';
        try{
            await mmCardPaint();
            const card=await mmBuildUserCard(target,snapshot),extra=card.data.extensions[MM_USER_CARD_KEY];
            const name=mmUniqueName(card.data.name,mmNames('char'));
            const image=new hostWindow.Image();image.src=extra.avatar;await image.decode();
            const avatar=await (await hostWindow.fetch(extra.avatar)).blob();
            if(extra.worldbooks.length){step='世界书';mmCardProgress(d,'正在保存并核验世界书…');await mmCreateCardBook(extra.worldbooks[0],name+' 世界书',n=>createdBook=n);}
            step='角色卡';mmCardProgress(d,'正在创建角色卡：'+name+'…');
            const data={...card.data,name,extensions:{...card.data.extensions,world:createdBook}};
            if(data.character_book)data.character_book={...data.character_book,name:createdBook};
            if(!await mmApi('createCharacter')(name,{description:data.description,avatar,worldbook:createdBook||null,first_messages:['']}))throw Error('角色卡创建未确认');
            createdName=name;
            const id=await mmCharacterIdentity(name);
            await mmRawFetch('/api/characters/merge-attributes',JSON.stringify({avatar:id,data}));
            const verified=await mmReadRawCharacter(id),check=verified.data;
            if(check.description!==data.description||!mmCardEqual(check.character_book,data.character_book))throw Error('角色卡回读不一致');
            mmSyncCharacterMetadata(id,verified);
            d.close();mmLog('convertUserCard','user','completed','',began,{createdName,createdBook});mmCardNotice('已保存为角色卡：'+name);
        }catch(e){mmCardFailure(d,'convertUserCard',e,began,{step,createdName,createdBook},'转卡未完成（'+step+'）：'+e.message+(createdName?'；已创建「'+createdName+'」，请先核对后再重试':'')+(createdBook?'；世界书「'+createdBook+'」已保留':'')+'。详情已记入操作记录。');}
        finally{mmEndOperation('user',operation);mmCardBusy=false;mmCardDialogBusy(d,false);mmInlineBusy('user','convertUserCard',false);}
    }
    // Exact source replacement: never serialize rendered HTML back over an entire message.
    const MM_HIDDEN_ENVELOPE_RE=/<(thinking|think|thought|cot|reasoning)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
    const MM_DANGEROUS_BLOCK_RE=/^<(script|style|iframe|svg|details|table|pre|code|textarea|button|select|form)\b[^>]*>[\s\S]*?<\/\1\s*>/i;
    const MM_DANGEROUS_TAG_RE=/<\/?(?:script|style|iframe|svg|details|table|pre|code|textarea|input|button|select|form)\b/i;
    const MM_SAFE_INLINE_TAG_RE=/^<\/?(?:content|p|q|span|em|strong|b|i|u|s|del|ins|mark|ruby|rb|rt|rp|rtc|cite|abbr|time|data|small|sub|sup|br|wbr|font|div|section|article|blockquote|main|output|story)\b[^>]*\/?>/i;
    const MM_VOID_TAGS=new Set(['br','hr','img','wbr','input','meta','link']);
    const MM_HTML_ENTITIES={nbsp:' ',quot:'"',apos:"'",amp:'&',lt:'<',gt:'>',mdash:'—',ndash:'–',hellip:'…',ldquo:'“',rdquo:'”',lsquo:'‘',rsquo:'’'};
    function mmDecodeHtmlEntity(raw){
        const body=raw.slice(1,-1);
        if(body[0]==='#'){
            const code=body[1]==='x'||body[1]==='X'?parseInt(body.slice(2),16):parseInt(body.slice(1),10);
            if(Number.isFinite(code)&&code>0&&code<=0x10ffff)return String.fromCodePoint(code);
            return raw;
        }
        return Object.hasOwn(MM_HTML_ENTITIES,body.toLowerCase())?MM_HTML_ENTITIES[body.toLowerCase()]:raw;
    }
    function mmFindHiddenEnvelopeRanges(source){
        const ranges=[];
        MM_HIDDEN_ENVELOPE_RE.lastIndex=0;
        let m;
        while((m=MM_HIDDEN_ENVELOPE_RE.exec(source))!==null){
            ranges.push({start:m.index,end:m.index+m[0].length});
        }
        return ranges;
    }
    function mmIsInsideOpenHtmlTag(prefix){
        if(prefix.lastIndexOf('<!--')>prefix.lastIndexOf('-->'))return true;
        const hidden=/<(script|style)\b[^>]*>[^]*$/i.exec(prefix);
        if(hidden&&!new RegExp('</'+hidden[1]+'\\s*>','i').test(hidden[0]))return true;
        return /<[a-zA-Z!/][^<>]*$/.test(prefix);
    }
    function mmScoreContext(source,start,end,before,after,meta=null){
        let score=0;
        const b=String(before||''),a=String(after||'');
        for(let n=1;n<=Math.min(100,b.length,start);n++)if(source.slice(start-n,start)===b.slice(-n))score=n;else break;
        for(let n=1;n<=Math.min(100,a.length,source.length-end);n++)if(source.slice(end,end+n)===a.slice(0,n))score++;else break;
        if(score===0&&(b||a)){
            const cb=b.replace(/[\s\u200b\u200c\u200d\ufeff]/g,'').slice(-40);
            const ca=a.replace(/[\s\u200b\u200c\u200d\ufeff]/g,'').slice(0,40);
            const sb=source.slice(Math.max(0,start-80),start).replace(/[\s\u200b\u200c\u200d\ufeff]/g,'');
            const sa=source.slice(end,Math.min(source.length,end+80)).replace(/[\s\u200b\u200c\u200d\ufeff]/g,'');
            for(let n=1;n<=Math.min(cb.length,sb.length);n++)if(sb.slice(-n)===cb.slice(-n))score=n*0.5;else break;
            for(let n=1;n<=Math.min(ca.length,sa.length);n++)if(sa.slice(0,n)===ca.slice(0,n))score+=0.5;else break;
        }
        if(score===0&&(b||a)){
            const clean=text=>mmNormalizeCompareText(String(text).replace(/<[^>]*>/g,'').replace(/[*_~]/g,''));
            const left=text=>clean(text).replace(/[\p{P}\p{S}]+$/gu,'').slice(-40);
            const right=text=>clean(text).replace(/^[\p{P}\p{S}]+/gu,'').slice(0,40);
            const cb=left(b),sb=left(source.slice(Math.max(0,start-200),start).split('\u0000').at(-1));
            const ca=right(a),sa=right(source.slice(end,end+200).split('\u0000')[0]);
            let l=0,r=0;
            while(l<Math.min(cb.length,sb.length)&&cb.at(-l-1)===sb.at(-l-1))l++;
            while(r<Math.min(ca.length,sa.length)&&ca[r]===sa[r])r++;
            score=(l+r>=2)?(l+r):0;
        }
        if(meta)meta.ctxScore=score;
        const stripEdge=text=>mmNormalizeCompareText(String(text||'').replace(/<[^>]*>/g,''));
        const bEmpty=!stripEdge(b),aEmpty=!stripEdge(a);
        // 两侧都没有上下文时，不能仅凭靠近楼层首尾判定重复选文。
        if(bEmpty&&aEmpty)return 0;
        const sBeforeEmpty=!stripEdge(source.slice(Math.max(0,start-200),start).replace(/\u0000/g,''));
        const sAfterEmpty=!stripEdge(source.slice(end,Math.min(source.length,end+200)).replace(/\u0000/g,''));
        if(bEmpty&&sBeforeEmpty)score+=20;
        else if(bEmpty!==sBeforeEmpty)score-=5;
        if(aEmpty&&sAfterEmpty)score+=20;
        else if(aEmpty!==sAfterEmpty)score-=5;
        return score;
    }
    function mmLocateSelection(source, selected, before='', after='', opts=null) {
        if(!selected||!selected.trim())return null;
        const skipHtmlGuard=Boolean(opts?.normalizedStream);
        const hiddenRanges=skipHtmlGuard?[]:mmFindHiddenEnvelopeRanges(source);
        const hits=[];let from=0;
        while(from<=source.length){const at=source.indexOf(selected,from);if(at<0)break;
            const end=at+selected.length;
            const blocked=!skipHtmlGuard&&mmIsInsideOpenHtmlTag(source.slice(0,at));
            if(!blocked){
                const inHidden=hiddenRanges.some(r=>at>=r.start&&end<=r.end);
                const meta={ctxScore:0};
                const score=mmScoreContext(source,at,end,before,after,meta);
                hits.push({start:at,end,score,ctxScore:meta.ctxScore,inHidden});
            }
            from=at+1;
        }
        if(!hits.length)return null;
        const visibleHits=hits.filter(h=>!h.inHidden);
        const pool=visibleHits.length?visibleHits:hits;
        const ordered=[...pool].sort((a,b)=>a.start-b.start);
        pool.sort((a,b)=>b.score-a.score);
        // 美化规则可能复制或折叠同一词。出现次数不符时，仅在上下文强匹配唯一锁定（ctxScore>=2）时放行。
        const occMismatch=opts?.occurrence?.total>0&&opts.occurrence.total!==pool.length;
        const unique=pool.length===1||pool[0].score>pool[1].score;
        if(occMismatch&&(!unique||pool[0].ctxScore<2)){
            if(opts.diag){opts.diag.ambiguous=true;opts.diag.candidateCount=Math.max(opts.diag.candidateCount||0,pool.length);}
            return null;
        }
        if(pool.length>1&&pool[0].score===pool[1].score){
            const occ=opts?.occurrence;
            if(occ&&Number.isInteger(occ.index)&&Number.isInteger(occ.total)&&occ.total===ordered.length&&occ.index>=0&&occ.index<ordered.length){
                const exactHit=ordered[occ.index];
                if(opts?.diag){opts.diag.disambiguatedBy='occurrence';opts.diag.candidateCount=ordered.length;}
                return {start:exactHit.start,end:exactHit.end,score:exactHit.score};
            }
            if(opts?.diag){opts.diag.ambiguous=true;opts.diag.candidateCount=Math.max(opts.diag.candidateCount||0,pool.length);}
            return null;
        }
        return {start:pool[0].start,end:pool[0].end,score:pool[0].score};
    }
    function mmNormalizeCompareText(text,stripQuotes=false){
        let out=String(text||'').normalize('NFKC')
            .replace(/[\s\u200b\u200c\u200d\ufeff]/g,'')
            .replace(/[“”„‟]/g,'"')
            .replace(/[‘’‚‛]/g,"'")
            .replace(/\.{3,}/g,'…')
            .replace(/[-–—]{2,}|–/g,'—');
        if(stripQuotes)out=out.replace(/["']/g,'');
        return out;
    }
    function mmCheckBalancedInlineMarkup(source,start,end,mdPairs=[]){
        if(start<0||end<=start||end>source.length)return false;
        if(mmIsInsideOpenHtmlTag(source.slice(0,start))||mmIsInsideOpenHtmlTag(source.slice(0,end)))return false;
        const raw=source.slice(start,end);
        if(MM_DANGEROUS_TAG_RE.test(raw)||raw.includes('<!--')||raw.includes('-->'))return false;
        for(const p of mdPairs){
            const open=start<=p.start&&p.start<end,close=start<p.end&&p.end<=end;
            if(open!==close)return false;
        }
        const stack=[];
        const tagRe=/<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*?(\/?)>/g;
        let m;
        while((m=tagRe.exec(raw))!==null){
            const closing=m[1]==='/',tag=m[2].toLowerCase(),selfClosing=m[3]==='/'||MM_VOID_TAGS.has(tag);
            if(selfClosing)continue;
            if(!closing){stack.push(tag);}
            else{
                if(!stack.length||stack[stack.length-1]!==tag)return false;
                stack.pop();
            }
        }
        return stack.length===0;
    }
    function mmCollectMarkdownPairs(source){
        const skip=new Set(),pairs=[];
        const occupied=new Set();
        for(const m of source.matchAll(/(\*\*\*|___|~~|\*\*|__|\*|_)(?=\S)((?:(?!\r?\n[ \t]*\r?\n|<\/?(?:p|div|section|article|blockquote|main|content|output|story)\b)[\s\S])*?\S)\1/g)){
            const start=m.index,end=start+m[0].length,n=m[1].length;
            let overlap=false;
            for(let j=0;j<n;j++)if(occupied.has(start+j)||occupied.has(end-n+j)){overlap=true;break;}
            if(overlap)continue;
            pairs.push({start,end,n});
            for(let j=0;j<n;j++){skip.add(start+j);skip.add(end-n+j);occupied.add(start+j);occupied.add(end-n+j);}
        }
        return {skip,pairs};
    }
    const MM_REPAIRABLE_INLINE_TAGS=new Set(['q','span','em','strong','b','i','u','s','del','ins','mark','small','sub','sup','cite','abbr','time','data','font']);
    // 选区只覆盖了成对格式（*斜体*、**加粗**、<em> 等）的一半时，
    // 在删除处补回被带走的开/闭标记（同类 Markdown 开闭相邻相抵返回 ''），
    // 保证选区外正文与格式结构原样保留；无法安全修复时返回 null。
    function mmComputeDeleteRepairDetail(source,start,end,mdPairs=[]){
        if(start<0||end<=start||end>source.length)return null;
        if(mmIsInsideOpenHtmlTag(source.slice(0,start))||mmIsInsideOpenHtmlTag(source.slice(0,end)))return null;
        const raw=source.slice(start,end);
        if(MM_DANGEROUS_TAG_RE.test(raw)||raw.includes('<!--')||raw.includes('-->'))return null;
        const closers=[],openers=[];
        for(const p of mdPairs){
            const open=start<=p.start&&p.start<end,close=start<p.end&&p.end<=end;
            if(open===close)continue;
            if(close)closers.push({pos:p.end,text:source.slice(p.end-p.n,p.end),md:true});
            else openers.push({pos:p.start,text:source.slice(p.start,p.start+p.n),md:true});
        }
        const tagRe=/<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*?(\/?)>/g;
        const stack=[];
        let m;
        while((m=tagRe.exec(raw))!==null){
            const closing=m[1]==='/',tag=m[2].toLowerCase();
            if(m[3]==='/'||MM_VOID_TAGS.has(tag))continue;
            if(!closing){stack.push({tag,pos:start+m.index,text:m[0]});continue;}
            if(stack.length){
                if(stack[stack.length-1].tag!==tag)return null;
                stack.pop();continue;
            }
            if(!MM_REPAIRABLE_INLINE_TAGS.has(tag))return null;
            closers.push({pos:start+m.index,text:m[0],md:false});
        }
        for(const o of stack){
            if(!MM_REPAIRABLE_INLINE_TAGS.has(o.tag))return null;
            openers.push({pos:o.pos,text:o.text,md:false});
        }
        const byPos=(a,b)=>a.pos-b.pos;
        const sortedClosers=closers.sort(byPos),sortedOpeners=openers.sort(byPos);
        // *第一句*，*第二句* 删除“一句，第二”时，同符闭合与开启相抵即可合并为 *第句*，避免输出 ** 破坏语法。
        if(sortedClosers.length===1&&sortedOpeners.length===1&&sortedClosers[0].md&&sortedOpeners[0].md&&sortedClosers[0].text===sortedOpeners[0].text){
            return {text:'',closers:[],openers:[]};
        }
        return {
            text:sortedClosers.concat(sortedOpeners).map(x=>x.text).join(''),
            closers:sortedClosers.map(x=>x.text),
            openers:sortedOpeners.map(x=>x.text),
        };
    }
    function mmComputeDeleteRepair(source,start,end,mdPairs=[]){
        const detail=mmComputeDeleteRepairDetail(source,start,end,mdPairs);
        return detail?detail.text:null;
    }
    function mmBuildProseStream(source,stripQuotes=false){
        const {skip:mdSkip,pairs:mdPairs}=mmCollectMarkdownPairs(source);
        let norm='';
        const starts=[],ends=[];
        const emit=(str,s,e)=>{
            const clean=mmNormalizeCompareText(str,stripQuotes);
            for(let k=0;k<clean.length;k++){
                const ch=clean[k];
                if(ch==='…'&&norm.endsWith('…')&&starts.length&&starts[starts.length-1]===s)continue;
                norm+=ch;starts.push(s);ends.push(e);
            }
        };
        let i=0,lineStart=true;
        while(i<source.length){
            if(lineStart){
                const prefixMatch=/^[ \t]{0,3}(?:>+[ \t]*|#{1,6}[ \t]+|(?:[-*+]|\d+\.)[ \t]+)/.exec(source.slice(i));
                if(prefixMatch){i+=prefixMatch[0].length;lineStart=false;continue;}
            }
            const ch=source[i];
            if(ch==='\n'||ch==='\r'){lineStart=true;i++;continue;}
            if(!/[\s\u200b\u200c\u200d\ufeff]/.test(ch))lineStart=false;
            if(ch==='<'){
                const rest=source.slice(i);
                if(rest.startsWith('<!--')){
                    const close=rest.indexOf('-->');
                    norm+='\u0000';starts.push(i);ends.push(close>=0?i+close+3:source.length);
                    i=close>=0?i+close+3:source.length;continue;
                }
                const hiddenCoT=/^<(thinking|think|thought|cot|reasoning)\b[^>]*>[\s\S]*?<\/\1\s*>/i.exec(rest);
                if(hiddenCoT){
                    norm+='\u0000';starts.push(i);ends.push(i+hiddenCoT[0].length);
                    i+=hiddenCoT[0].length;continue;
                }
                const danger=MM_DANGEROUS_BLOCK_RE.exec(rest);
                if(danger){
                    norm+='\u0000';starts.push(i);ends.push(i+danger[0].length);
                    i+=danger[0].length;continue;
                }
                const safeTag=MM_SAFE_INLINE_TAG_RE.exec(rest);
                if(safeTag){
                    if(/^<br\b/i.test(safeTag[0]))lineStart=true;
                    i+=safeTag[0].length;continue;
                }
                const otherTag=/^<\/?[a-zA-Z][a-zA-Z0-9:-]*\b[^>]*>/.exec(rest);
                if(otherTag){
                    norm+='\u0000';starts.push(i);ends.push(i+otherTag[0].length);
                    i+=otherTag[0].length;continue;
                }
            }
            if(ch==='&'){
                const ent=/^&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]{2,10});/.exec(source.slice(i));
                if(ent){
                    emit(mmDecodeHtmlEntity(ent[0]),i,i+ent[0].length);
                    i+=ent[0].length;continue;
                }
            }
            if(ch==='\\'&&i+1<source.length&&/[\\`*_{}[\]()#+\-.!>~"']/.test(source[i+1])){
                emit(source[i+1],i,i+2);
                i+=2;continue;
            }
            if(mdSkip.has(i)){i++;continue;}
            if(ch==='.'&&source.slice(i,i+3)==='...'){
                let j=i+3;while(j<source.length&&source[j]==='.')j++;
                norm+='…';starts.push(i);ends.push(j);i=j;continue;
            }
            if((ch==='-'||ch==='–'||ch==='—')&&i+1<source.length&&/[-–—]/.test(source[i+1])){
                let j=i+2;while(j<source.length&&/[-–—]/.test(source[j]))j++;
                norm+='—';starts.push(i);ends.push(j);i=j;continue;
            }
            if(!/[\s\u200b\u200c\u200d\ufeff]/.test(ch)){
                let end=i+String.fromCodePoint(source.codePointAt(i)).length;
                while(end<source.length&&/[\p{M}\uff9e\uff9f]/u.test(String.fromCodePoint(source.codePointAt(end))))end+=String.fromCodePoint(source.codePointAt(end)).length;
                emit(source.slice(i,end),i,end);i=end;continue;
            }
            i++;
        }
        return {norm,starts,ends,mdPairs};
    }
    function mmExpandMdPairs(start,end,pairs,forDelete=false){
        let s=start,e=end;
        for(const p of pairs){
            if(forDelete&&s===p.start+p.n&&e===p.end-p.n){s=p.start;e=p.end;continue;}
            if(s===p.start+p.n&&e>p.end-p.n)s=p.start;
            if(e===p.end-p.n&&s<p.start+p.n)e=p.end;
        }
        return {start:s,end:e};
    }
    function mmExpandRubySelection(source,start,end){
        const stack=[],ranges=[];
        for(const m of source.matchAll(/<(\/?)ruby\b[^>]*>/gi)){
            if(!m[1])stack.push(m.index);
            else if(stack.length)ranges.push({start:stack.pop(),end:m.index+m[0].length});
        }
        for(const range of ranges)if(start<range.end&&end>range.start){start=Math.min(start,range.start);end=Math.max(end,range.end);}
        // Include only tags immediately bordering the selected contents. Never
        // consume additional prose merely to balance an inline wrapper.
        const inlineStack=[],inlinePairs=[];
        for(const m of source.matchAll(/<(\/?)(q|span|em|strong|b|i|u|s|del|ins|mark|small|sub|sup|rb|rt|rp|rtc|cite|abbr|time|data)\b[^>]*>/gi)){
            const tag=m[2].toLowerCase();
            if(!m[1])inlineStack.push({tag,start:m.index,contentStart:m.index+m[0].length});
            else if(inlineStack.at(-1)?.tag===tag){const open=inlineStack.pop();inlinePairs.push({...open,contentEnd:m.index,end:m.index+m[0].length});}
        }
        for(const pair of inlinePairs){
            if(start===pair.contentStart&&end>=pair.end)start=pair.start;
            if(end===pair.contentEnd&&start<=pair.start)end=pair.end;
        }
        return {start,end};
    }
    function mmMapInlineSelection(source,selected,before='',after='',diagnostics=null,options=null){
        const loc=mmFindInlineCandidate(source,selected,before,after,diagnostics,options);
        if(!loc||(!options?.occurrence&&typeof options?.displayText!=='string'))return loc;
        const {displayText,offset,occurrence}=options;
        // 原始文本一致时直接核对 DOM 偏移。投影不同则独立验证候选，避免各轮兜底绕过拒绝。
        if(displayText===source&&offset===loc.start&&offset+selected.length===loc.end)return loc;
        const stripQuotes=Boolean(loc.path?.startsWith('prose-quote-relaxed'));
        const stream=mmBuildProseStream(source,stripQuotes);
        const needle=mmNormalizeCompareText(selected,stripQuotes);
        const rendered=typeof displayText==='string';
        const left=mmNormalizeCompareText(rendered?displayText.slice(0,offset):before,stripQuotes);
        const right=mmNormalizeCompareText(rendered?displayText.slice(offset+selected.length):after,stripQuotes);
        const shown=left+needle+right;
        const visible=stream.norm.replace(/\u0000/g,'');
        // 无完整 DOM 的旧调用可沿用次数一致时的顺序消歧。
        if(!rendered&&needle){
            let count=0;
            for(let at=visible.indexOf(needle);at>=0;at=visible.indexOf(needle,at+1))count++;
            if(count===occurrence.total)return loc;
        }
        const start=stream.starts.findIndex(pos=>pos>=loc.start);
        const end=stream.ends.findLastIndex(pos=>pos<=loc.end)+1;
        if(start>=0&&end>start&&stream.norm.slice(start,end)===needle){
            const prefix=stream.norm.slice(0,start).replace(/\u0000/g,'');
            if(rendered&&shown===visible&&prefix===left)return loc;
            // 页面可能复制、重排或折叠词语。锚点必须在两份文本中都唯一且包住被选的那一次。
            const suffix=stream.norm.slice(end).replace(/\u0000/g,'');
            let l=0,r=0;
            while(l<Math.min(100,prefix.length,left.length)&&prefix.at(-1-l)===left.at(-1-l))l++;
            while(r<Math.min(100,suffix.length,right.length)&&suffix[r]===right[r])r++;
            const uniqueAt=(text,token,pos)=>text.indexOf(token)===pos&&text.lastIndexOf(token)===pos;
            if(l&&r){
                const anchor=left.slice(-l)+needle+right.slice(0,r);
                if(uniqueAt(visible,anchor,prefix.length-l)&&uniqueAt(shown,anchor,left.length-l))return loc;
            }
            if(!l&&!prefix.length&&!left.length&&r){
                const anchor=needle+right.slice(0,r);
                if(uniqueAt(visible,anchor,prefix.length)&&uniqueAt(shown,anchor,left.length))return loc;
            }
            if(!r&&!suffix.length&&!right.length&&l){
                const anchor=left.slice(-l)+needle;
                if(uniqueAt(visible,anchor,prefix.length-l)&&uniqueAt(shown,anchor,left.length-l))return loc;
            }
            if(needle.length>=4&&(Math.max(l,r)>=4||(!prefix.length&&!suffix.length))&&
                uniqueAt(visible,needle,prefix.length)&&uniqueAt(shown,needle,left.length)){
                return loc;
            }
        }
        if(diagnostics){diagnostics.ambiguous=true;diagnostics.reason='ambiguous';delete diagnostics.path;}
        return null;
    }
    function mmFindInlineCandidate(source,selected,before,after,diagnostics,options){
        const diag=diagnostics||{};
        const forDelete=Boolean(options?.forDelete);
        const occurrence=options?.occurrence||null;
        diag.sourceLength=String(source||'').length;
        diag.hasEnvelopeTags=/<(?:content|thinking|think|thought|cot|reasoning)\b/i.test(String(source||''));
        diag.candidateCount=0;
        const compact=t=>String(t||'').replace(/[\s\u200b\u200c\u200d\ufeff]/g,'');
        const wanted=compact(selected);
        if(!wanted){diag.reason='empty';return null;}
        const exact=mmLocateSelection(source,selected,before,after,{diag,occurrence});
        if(exact){
            const mdPairs=forDelete?mmCollectMarkdownPairs(source).pairs:[];
            const mdExpanded=forDelete?mmExpandMdPairs(exact.start,exact.end,mdPairs,true):exact;
            const expanded=mmExpandRubySelection(source,mdExpanded.start,mdExpanded.end);
            diag.reason='matched';diag.path='exact';
            return {...exact,...expanded,path:'exact'};
        }
        let rejectedUnsafe=false;
        for(const markdown of [false,true]){
            const {skip,pairs}=markdown?mmCollectMarkdownPairs(source):{skip:new Set(),pairs:[]};
            let text='';const positions=[];
            for(let i=0;i<source.length;i++)if(!skip.has(i)&&!/[\s\u200b\u200c\u200d\ufeff]/.test(source[i])){text+=source[i];positions.push(i);}
            const found=mmLocateSelection(text,wanted,compact(before),compact(after),{normalizedStream:true,diag,occurrence});
            if(!found)continue;
            const mdExpanded=mmExpandMdPairs(positions[found.start],positions[found.end-1]+1,pairs,forDelete);
            const expanded=mmExpandRubySelection(source,mdExpanded.start,mdExpanded.end);
            const raw=source.slice(expanded.start,expanded.end);
            let repairDetail=null;
            if(!mmCheckBalancedInlineMarkup(source,expanded.start,expanded.end,pairs)||/[<>`\[\]]/.test(raw)){
                repairDetail=!/[<>`\[\]]/.test(raw)?mmComputeDeleteRepairDetail(source,expanded.start,expanded.end,pairs):null;
                if(repairDetail===null){rejectedUnsafe=true;continue;}
            }
            const path=(markdown?'markdown-whitespace':'whitespace')+(repairDetail?(forDelete?'-repaired':'-inline-repair'):'');
            diag.reason='matched';diag.path=path;
            if(repairDetail&&forDelete)return repairDetail.text?{start:expanded.start,end:expanded.end,path,replacement:repairDetail.text}:{start:expanded.start,end:expanded.end,path};
            if(repairDetail)return {start:expanded.start,end:expanded.end,path,repairMarkers:repairDetail.text,repairClosers:repairDetail.closers,repairOpeners:repairDetail.openers};
            return {start:expanded.start,end:expanded.end,path};
        }
        for(const stripQuotes of [false,true]){
            const wantedNorm=mmNormalizeCompareText(selected,stripQuotes);
            if(!wantedNorm)continue;
            if(stripQuotes&&wantedNorm.length<2)continue;
            const stream=mmBuildProseStream(source,stripQuotes);
            const found=mmLocateSelection(
                stream.norm,
                wantedNorm,
                mmNormalizeCompareText(before,stripQuotes),
                mmNormalizeCompareText(after,stripQuotes),
                {normalizedStream:true,diag,occurrence},
            );
            if(!found)continue;
            if((found.start>0&&stream.starts[found.start]===stream.starts[found.start-1])||(found.end<stream.ends.length&&stream.ends[found.end-1]===stream.ends[found.end]))continue;
            let start=stream.starts[found.start],end=stream.ends[found.end-1];
            ({start,end}=mmExpandMdPairs(start,end,stream.mdPairs,forDelete));
            if(stripQuotes){
                const prev=start>0?source[start-1]:'',next=end<source.length?source[end]:'';
                if((prev==='"'&&next==='"')||(prev==='“'&&next==='”')||(prev==="'"&&next==="'")||(prev==='‘'&&next==='’')){
                    start--;end++;
                }
            }
            ({start,end}=mmExpandRubySelection(source,start,end));
            let repairDetail=null;
            if(!mmCheckBalancedInlineMarkup(source,start,end,stream.mdPairs)){
                repairDetail=mmComputeDeleteRepairDetail(source,start,end,stream.mdPairs);
                if(repairDetail===null){rejectedUnsafe=true;continue;}
            }
            const path=(stripQuotes?'prose-quote-relaxed':'prose-normalized')+(repairDetail?(forDelete?'-repaired':'-inline-repair'):'');
            diag.reason='matched';diag.path=path;
            if(repairDetail&&forDelete)return repairDetail.text?{start,end,path,replacement:repairDetail.text}:{start,end,path};
            if(repairDetail)return {start,end,path,repairMarkers:repairDetail.text,repairClosers:repairDetail.closers,repairOpeners:repairDetail.openers};
            return {start,end,path};
        }
        diag.reason=diag.ambiguous?'ambiguous':(rejectedUnsafe?'unsafe-or-unbalanced-markup':'not-found');
        return null;
    }
    hostWindow.__awmMapInlineSelection=mmMapInlineSelection;
    function mmInlineStyleSnapshot(element){
        const chain=[];let node=element;
        for(let i=0;node&&i<5;i++,node=node.parentElement){
            const c=hostWindow.getComputedStyle(node),r=node.getBoundingClientRect();
            chain.push({tag:node.tagName,id:node.id,className:String(node.className).slice(0,160),textLength:node===element?(node.textContent||'').length:undefined,style:{display:c.display,visibility:c.visibility,opacity:c.opacity,color:c.color,textFill:c.webkitTextFillColor,background:c.backgroundColor,font:c.fontFamily,fontSize:c.fontSize,height:c.height,minHeight:c.minHeight,maxHeight:c.maxHeight,overflow:c.overflow,position:c.position,transform:c.transform,filter:c.filter,clipPath:c.clipPath,maskImage:c.maskImage},rect:{x:r.x,y:r.y,width:r.width,height:r.height}});
        }return chain;
    }
    function mmInlineEnvironment(){
        try{const c=hostWindow.getComputedStyle(root.documentElement),settings=hostWindow.SillyTavern?.getContext?.()?.powerUserSettings||{},fingerprint=value=>{let h=2166136261;for(const ch of String(value||'')){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return (h>>>0).toString(16);};return {theme:{name:settings.theme,customCssLength:String(settings.custom_css||'').length,customCssFingerprint:fingerprint(settings.custom_css),textColor:settings.main_text_color,renderedCssFingerprint:fingerprint(root.getElementById('custom-style')?.textContent)},viewport:{width:hostWindow.innerWidth,height:hostWindow.innerHeight,visualWidth:hostWindow.visualViewport?.width,visualHeight:hostWindow.visualViewport?.height},themeColors:{body:c.getPropertyValue('--SmartThemeBodyColor'),background:c.getPropertyValue('--SmartThemeBlurTintColor'),em:c.getPropertyValue('--SmartThemeEmColor')},fontsStatus:root.fonts?.status,messages:[...root.querySelectorAll('.mes[mesid] .mes_text')].slice(-5).map(el=>({messageId:el.closest('.mes').getAttribute('mesid'),layers:mmInlineStyleSnapshot(el),children:[...el.querySelectorAll('p,q,em')].slice(0,3).map(child=>mmInlineStyleSnapshot(child)),maskCount:el.querySelectorAll('.mh-mask').length})),editorCount:root.querySelectorAll('[data-awm-editor]').length};}catch(error){return {error:String(error.message||error)};}
    }
    function mmInitInlineEditing() {
        hostWindow.__awmInlineCleanup?.();
        let selection=null,active=null,timer=0,writing=false,undo=null,pressed=null,actionTarget=null,epoch=0,disposed=false,activeObserver=null,failedDraft=null,mouseSelecting=false;
        const bar=root.createElement('div');bar.id='awmInlineSelection';bar.dataset.selectionProviderName='鲜虾鱼板面';bar.hidden=true;
        const setBarHidden=next=>{const hidden=Boolean(next);if(bar.hidden!==hidden)bar.hidden=hidden;};
        bar.dataset.selectionToolbar='dock';bar.dataset.selectionEnabled=String(Boolean(mmFeatures().inlineEdit));
        bar.style.cssText='position:fixed;z-index:2147483646;padding:0;border:1px solid var(--SmartThemeBorderColor,#aaa);border-radius:7px;background:var(--SmartThemeBlurTintColor,#eee);color:var(--SmartThemeBodyColor,#333);box-shadow:0 3px 12px #0003';
        const edit=root.createElement('button');edit.innerHTML='<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m16 3 5 5-12 12-6 1 1-6Z"/><path d="m14 5 5 5"/></svg>';edit.type='button';edit.dataset.selectionAction='edit';edit.title='编辑选中文字';edit.setAttribute('aria-label','编辑选中文字');edit.style.cssText='display:grid;place-items:center;background:transparent;border:0;color:inherit;width:40px;height:40px;padding:8px;touch-action:manipulation';
        const quickDel=root.createElement('button');quickDel.innerHTML='<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';quickDel.type='button';quickDel.dataset.selectionAction='quick-delete';quickDel.title='直接删减选中文字';quickDel.setAttribute('aria-label','删减选中文字');quickDel.style.cssText='display:grid;place-items:center;background:transparent;border:0;color:inherit;width:40px;height:40px;padding:8px;touch-action:manipulation';
        bar.append(edit,quickDel);root.body.append(bar);
        const ctx=()=>hostWindow.SillyTavern?.getContext?.()||{};
        const key=()=>{const c=ctx();return JSON.stringify([c.characterId,c.groupId,c.chatId,c.getCurrentChatId?.()]);};
        const debug=(stage,code)=>{if(hostWindow.__awmSelectionDebug===true)console.debug('[awm-selection]',stage,code);};
        function helper(name){try{return mmApi(name);}catch{return null;}}
        function rawRead(id){
            const m=ctx().chat?.[id];
            if(m?.is_system)return null;
            try{
                const raw=helper('getChatMessages')?.(id)?.[0];
                if(typeof raw?.message==='string'&&['assistant','user'].includes(raw.role))return raw;
            }catch{debug('read','helper-error');}
            if(typeof m?.mes!=='string')return null;
            debug('read','native');
            return {message:m.mes,role:m.is_user?'user':'assistant'};
        }
        async function saveInline(list,options){
            savingCount++;
            try{return await writeInline(list,options);}
            finally{savingCount--;}
        }
        async function writeInline(list,options){
            const save=helper('setChatMessages');
            debug('save',save?'helper':'native');
            const c=ctx(),owner=key(),ownerChat=c.chat,revision=epoch;
            if(!save&&typeof c.saveChat!=='function')throw Error('酒馆保存接口未就绪，请稍后重试');
            const changes=list.map(({message_id:id,message:next})=>{
                const m=c.chat?.[id],i=m?.swipe_id??0,swipes=m?.swipes;
                if(!m||m.is_system||typeof m.mes!=='string'||rawRead(id)?.message!==m.mes||
                   (!save&&swipes?.length&&(!Array.isArray(swipes)||!Number.isInteger(i)||swipes[i]!==m.mes)))
                    throw Error('正文或当前分支不一致，请重新划选');
                return {id,m,i,swipes:Array.isArray(swipes)&&swipes[i]===m.mes?swipes:null,prev:m.mes,next};
            });
            if(disposed||revision!==epoch||key()!==owner||ctx().chat!==ownerChat||
               changes.some(({id,m,i,prev})=>ownerChat[id]!==m||(m.swipe_id??0)!==i||m.mes!==prev))
                throw Error('消息已变化，已取消保存');
            try{
                if(save){
                    if(await save(list,options)===false)throw Error();
                }else{
                    for(const {m,i,swipes,next} of changes){m.mes=next;if(swipes)swipes[i]=next;}
                    if(await c.saveChat()===false)throw Error();
                }
            }catch{
                for(const {id,m,i,swipes,next,prev} of changes){
                    // 只回滚仍由此事务拥有的原消息及分支，不按当前楼层重新查找。
                    if(m.mes!==next||(m.swipe_id??0)!==i)continue;
                    if(swipes&&(m.swipes!==swipes||(swipes[i]!==next&&swipes[i]!==prev)))continue;
                    if((ownerChat!==ctx().chat||owner!==key()||revision!==epoch)&&ctx().chat?.[id]===m)continue;
                    m.mes=prev;
                    if(swipes&&swipes[i]===next)swipes[i]=prev;
                }
                throw Error('酒馆保存失败，请重新划选后重试');
            }
            if(disposed||epoch!==revision||key()!==owner||ctx().chat!==ownerChat||changes.some(({id,m,i})=>c.chat[id]!==m||(m.swipe_id??0)!==i))
                throw Error('保存期间聊天或分支已切换，请核对原楼层');
        }
        const drafts=new Map(),refreshPending=new Set();
        const editedRegions=new WeakMap();let regionSequence=0;
        function trackRegions(patch){const regions=new Set();for(const n of patch.originals){if(n.nodeType!==1)continue;let ids=editedRegions.get(n);if(!ids){ids=new Set([++regionSequence]);editedRegions.set(n,ids);}for(const id of ids)regions.add(id);}patch.regions=regions;for(const n of patch.nodes)editedRegions.set(n,regions);}
        const pendingColors=new Map();
        function markPending(patch){
            const nodes=patch.nodes.filter(n=>n.nodeType===1).flatMap(n=>[n,...n.querySelectorAll('*')]);
            const colors=nodes.map(n=>hostWindow.getComputedStyle(n).color);
            nodes.forEach((n,i)=>{if(pendingColors.has(n))return;const rgb=colors[i].match(/[\d.]+/g);if(!rgb||rgb.length<3)return;
                pendingColors.set(n,{value:n.style.getPropertyValue('color'),priority:n.style.getPropertyPriority('color'),hadStyle:n.hasAttribute('style')});
                const c=rgb.slice(0,3).map(Number),light=c.reduce((a,v)=>a+v,0)/3<160;
                const toned=c.map(v=>Math.round(light?v+(255-v)*.12:v*.88));
                n.style.setProperty('color','rgb('+toned.join(',')+')','important');
            });
        }
        function clearPendingColors(){for(const [n,old] of pendingColors){if(old.value)n.style.setProperty('color',old.value,old.priority);else n.style.removeProperty('color');if(!old.hadStyle&&!n.getAttribute('style'))n.removeAttribute('style');}pendingColors.clear();}
        function copyParagraphAttributes(old,n){for(const attr of old.attributes)if(!/^on/i.test(attr.name))n.setAttribute(attr.name,attr.value);
            const tint=pendingColors.get(old);if(tint){if(tint.value)n.style.setProperty('color',tint.value,tint.priority);else n.style.removeProperty('color');if(!tint.hadStyle&&!n.getAttribute('style'))n.removeAttribute('style');}}

        const draftKey=id=>key()+'|'+id;
        const read=id=>{const raw=rawRead(id),draft=drafts.get(draftKey(id));if(draft&&raw?.message!==draft.base)throw Error('原消息已被外部修改，请先处理暂存内容');return draft?{...raw,message:draft.next}:raw;};
        const batch=()=>mmFeatures().inlineSaveMode==='batch';
        const tray=root.createElement('div');tray.id='awmInlineSession';tray.style.cssText='position:fixed;right:12px;top:56px;z-index:2147483645;display:none;gap:8px;align-items:center;padding:8px 8px;border-radius:8px;background:var(--SmartThemeBlurTintColor,#eee);color:var(--SmartThemeBodyColor,#333)';
        tray.innerHTML='<span data-count></span><button type="button" data-commit>保存</button><button type="button" data-discard>撤销</button><button type="button" data-refresh>刷新</button>';root.body.append(tray);
        const pendingCount=()=>new Set([...drafts.values()].flatMap(d=>d.patches.flatMap(p=>p.regions?.size?[...p.regions]:[p]))).size;
        const syncTray=()=>{const count=pendingCount();const nextDisplay=count||refreshPending.size?'flex':'none';if(tray.style.display!==nextDisplay)tray.style.display=nextDisplay;const countEl=tray.querySelector('[data-count]'),countText=count?count+' 处待保存':'显示待刷新';if(countEl&&countEl.textContent!==countText)countEl.textContent=countText;const commitEl=tray.querySelector('[data-commit]'),discardEl=tray.querySelector('[data-discard]'),refreshEl=tray.querySelector('[data-refresh]');if(commitEl&&commitEl.hidden!==!count)commitEl.hidden=!count;if(discardEl&&discardEl.hidden!==!count)discardEl.hidden=!count;const hideRefresh=!!count||!refreshPending.size;if(refreshEl&&refreshEl.hidden!==hideRefresh)refreshEl.hidden=hideRefresh;};
        let savingCount=0;
        function inlineState(){
            return {editing:!!active,dirty:!!failedDraft||!!active&&active.span.value!==active.initialValue,
                pending:pendingCount(),savingCount};
        }
        hostWindow.__awmInlineHasPending=()=>{
            const state=inlineState();
            return state.editing||state.dirty||state.pending>0||state.savingCount>0||writing;
        };
        const ensureCurrent=d=>{if(d.key!==key()||d.chat!==ctx().chat||d.ref!==ctx().chat?.[d.id]||(d.ref?.swipe_id??0)!==d.swipe)throw Error('请回到暂存修改所属的聊天和消息版本');if(rawRead(d.id)?.message!==d.base)throw Error('原消息已变化，未覆盖；暂存稿仍保留');};
        tray.querySelector('[data-commit]').onclick=async()=>{if(active||writing)return toast('请先完成当前段落编辑','warning');try{const ownerEpoch=epoch,list=[...drafts.values()];list.forEach(ensureCurrent);writing=true;await saveInline(list.map(d=>({message_id:d.id,message:d.next})),{refresh:'none'});if(epoch!==ownerEpoch||list.some(d=>d.key!==key()||d.chat!==ctx().chat||d.ref!==ctx().chat?.[d.id]||(d.ref.swipe_id??0)!==d.swipe||rawRead(d.id)?.message!==d.next))throw Error('保存回读不一致');clearPendingColors();drafts.clear();for(const d of list)refreshPending.add(d.id);syncTray();await refreshCurrent();trace('inlineBatch','saved',null,'',{messages:list.length});}catch(e){toast(e.message,'error');trace('inlineBatch','failed',null,e);}finally{writing=false;}};
        tray.querySelector('[data-discard]').onclick=()=>{if(active||writing)return;try{const list=[...drafts.values()];list.forEach(ensureCurrent);for(const d of list)for(const patch of [...d.patches].reverse())restorePatch(patch);clearPendingColors();drafts.clear();undo=null;root.getElementById('awmInlineUndo')?.remove();syncTray();}catch(e){toast(e.message,'warning');}};
        async function refreshCurrent(){const ids=[...refreshPending],ownerEpoch=epoch,chat=ctx().chat;for(const id of ids){if(ownerEpoch!==epoch||chat!==ctx().chat)return;await refreshInline(id);if(ownerEpoch!==epoch||chat!==ctx().chat)return;refreshPending.delete(id);}syncTray();}
        tray.querySelector('[data-refresh]').onclick=async()=>{if(active||writing||drafts.size)return;writing=true;try{await refreshCurrent();}catch(e){toast('刷新未完成：'+e.message,'warning');}finally{writing=false;}};
        function restorePatch(patch){if(!patch.nodes.length||patch.nodes.some(n=>!n.isConnected))throw Error('显示已变化，无法局部撤销');const first=patch.nodes[0];for(const n of patch.originals)first.before(n);patch.nodes.forEach(n=>n.remove());}
        const BENIGN_PROSE_WRAPPERS=new Set(['CONTENT','DIV','SECTION','ARTICLE','BLOCKQUOTE','MAIN','OUTPUT','STORY','SPAN']);
        function isBenignProseParent(parent,mesText){
            if(!parent||!mesText||!mesText.contains(parent))return false;
            if(parent===mesText)return true;
            for(let cur=parent;cur&&cur!==mesText;cur=cur.parentElement){
                if(!BENIGN_PROSE_WRAPPERS.has(cur.tagName))return false;
                if(cur.matches('iframe,style,script,details,table,input,button,textarea,svg,video,audio,[contenteditable]'))return false;
            }
            return true;
        }
        function renderPatch(s,next,replacement){
            const originals=s.originalBlocks.map(x=>x.node),elements=originals.filter(n=>n.nodeType===1);
            try{if(s.fullRefresh)throw Error('正文跨良性包裹块，保存后单楼刷新');const format=mmApi('formatAsDisplayedMessage'),before=root.createElement('template'),after=root.createElement('template');before.innerHTML=format(s.source,{message_id:s.id});after.innerHTML=format(next,{message_id:s.id});
                const parentTag=elements[0]?.parentElement?.tagName;
                const findSiblings=(frag)=>{
                    if(!parentTag||elements[0]?.parentElement===s.container)return [...frag.content.children];
                    const wrappers=[...frag.content.querySelectorAll(parentTag.toLowerCase())];
                    if(wrappers.length===1)return [...wrappers[0].children];
                    return [...frag.content.children];
                };
                const a=findSiblings(before),b=findSiblings(after);
                const matches=a.map((n,i)=>n.tagName==='P'&&n.textContent===elements[0].textContent?i:-1).filter(i=>i>=0);
                if(matches.length!==1)throw Error('段落映射不唯一');const start=matches[0],end=start+elements.length;
                if(a.slice(start,end).some((n,i)=>n.textContent!==elements[i].textContent))throw Error('段落结构变化');
                const tail=a.length-end,newEnd=b.length-tail;
                if(a.slice(0,start).some((n,i)=>n.outerHTML!==b[i]?.outerHTML)||a.slice(end).some((n,i)=>n.outerHTML!==b[newEnd+i]?.outerHTML))throw Error('正则影响其他段落');
                if(newEnd<start)throw Error('段落边界变化');
                const nodes=b.slice(start,newEnd);if(nodes.some(n=>n.tagName!=='P'||[n,...n.querySelectorAll('*')].some(el=>!['P','SPAN','BR','Q','EM','STRONG','B','I','U','S','DEL','INS','MARK','RUBY','RB','RT','RP','RTC','CITE','ABBR','TIME','DATA','SMALL','SUB','SUP','WBR','CONTENT'].includes(el.tagName)||[...el.attributes].some(a=>/^on/i.test(a.name)||['id','style'].includes(a.name)))))throw Error('含特殊美化');
                // Preserve existing paragraph attributes, including theme classes and indentation.
                nodes.forEach((n,i)=>{const old=elements[Math.min(i,elements.length-1)];copyParagraphAttributes(old,n);});
                // A comment anchors deletion for undo without adding visible space.
                if(!nodes.length)nodes.push(root.createComment('awm-inline-deleted'));
                return {originals,nodes,deferred:false};
            }catch(error){const preview=s.fullRefresh?root.createElement('div'):elements[0].cloneNode(false),text=root.createElement('span');text.style.whiteSpace='pre-wrap';text.textContent=replacement;preview.append(s.leading.cloneNode(true),text,s.trailing.cloneNode(true));trace('inlineRender','deferred',s,error);return {originals,nodes:[preview],deferred:true};}
        }
        async function refreshDeferredPatch(s,patch){
            if(!patch.deferred)return;
            refreshPending.add(s.id);
            try{await refreshInline(s.id);patch.refreshed=true;refreshPending.delete(s.id);trace('inlineRender','refreshed',s);}
            catch(_){trace('inlineRender','refresh-failed',s);toast('正文已保存，单楼显示刷新未完成，可点击刷新重试','warning');}
        }
        async function refreshInline(id){
            let refresh;try{refresh=mmApi('refreshOneMessage');}catch(err){mmSilentError('inline-refresh-api',err);}
            if(refresh)return refresh(id);
            const c=ctx();
            if(typeof c.updateMessageBlock!=='function')throw Error('酒馆单楼刷新接口未就绪');
            return c.updateMessageBlock(id,c.chat[id]);
        }
        function applyPatch(patch){if(patch.originals.some(n=>!n.isConnected))throw Error('段落已被其他插件替换');const first=patch.originals[0];patch.nodes.forEach(n=>first.before(n));patch.originals.forEach(n=>n.remove());}

        const generating=()=>{const c=ctx();if(typeof c.isGenerating==='function'&&c.isGenerating())return true;if(c.isGenerating===true)return true;const stop=root.getElementById('mes_stop');return !!(stop&&stop.getClientRects().length&&hostWindow.getComputedStyle(stop).display!=='none');};
        const trace=(stage,status,s,error='',details={})=>{
            const meta={messageId:s?.id,selectedLength:s?.text?.length||0,path:s?.loc?.path||'',domModified:!!s?.editor?.isConnected,...details};
            mmLog(stage,'chat',status,error?'inline-error':'',undefined,meta);
            debug(stage,status);
        };
        let lastParagraphTapAt=0;
        function readVisibleRangeBounds(range){
            if(!range)return null;
            const v=hostWindow.visualViewport;
            const viewW=v?.width||hostWindow.innerWidth,viewH=v?.height||hostWindow.innerHeight;
            const raw=[...range.getClientRects()].filter(r=>r.width>=1||r.height>=1);
            const list=raw.length?raw:[range.getBoundingClientRect()].filter(r=>r.width>=1||r.height>=1);
            const visible=list.filter(r=>r.bottom>0&&r.top<viewH&&r.right>0&&r.left<viewW);
            if(!visible.length)return null;
            let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
            for(const r of visible){
                if(r.left<left)left=r.left;
                if(r.top<top)top=r.top;
                if(r.right>right)right=r.right;
                if(r.bottom>bottom)bottom=r.bottom;
            }
            const width=Math.max(0,right-left),height=Math.max(0,bottom-top);
            if(width<2||height<2)return null;
            return {left,top,right,bottom,width,height};
        }
        const isNativeEditing=()=>Boolean(root.querySelector('#curEditTextarea,#chat .edit_textarea,#chat .reasoning_edit_textarea'));
        hostWindow.__awmInlineAnchorRect=()=>{
            if(bar.hidden||active||writing||isNativeEditing()||!selection||!selection.container?.isConnected){
                if(!active&&!pressed){setBarHidden(true);selection=null;}
                return null;
            }
            const sel=hostWindow.getSelection();
            if(!sel||sel.isCollapsed||!sel.rangeCount||String(selection.text||'').replace(/[\s\u200b-\u200d\u2060\ufeff]/g,'').length<1){
                setBarHidden(true);selection=null;return null;
            }
            const bounds=readVisibleRangeBounds(selection.range);
            if(!bounds){
                setBarHidden(true);selection=null;return null;
            }
            return bounds;
        };
        function point(){
            if(!selection||bar.parentElement?.classList?.contains('awm-selection-slot'))return;
            const range=selection.range,end=range.cloneRange();end.collapse(false);
            const lines=[...range.getClientRects()].filter(r=>r.width||r.height);
            const caret=end.getBoundingClientRect(),last=lines[lines.length-1]||range.getBoundingClientRect();
            const r=caret.height?caret:last,v=hostWindow.visualViewport;
            const left=v?.offsetLeft||0,top=v?.offsetTop||0,right=left+(v?.width||hostWindow.innerWidth),bottom=top+(v?.height||hostWindow.innerHeight);
            const width=42,height=42,gap=8;
            let x=r.right+gap,y=r.top+(r.height-height)/2;
            if(x+width>right-gap){x=right-width-gap;y=r.bottom+gap;}
            const nextLeft=Math.max(left+gap,Math.min(x,right-width-gap))+'px';
            const nextTop=Math.max(top+gap,Math.min(y,bottom-height-gap))+'px';
            if(bar.style.left!==nextLeft)bar.style.left=nextLeft;
            if(bar.style.top!==nextTop)bar.style.top=nextTop;
        }
        function sameOwner(s){
            const c=ctx();
            return !disposed&&s?.epoch===epoch&&s.key===key()&&c.chat===s.chat&&!!s.ref&&
                c.chat?.[s.id]===s.ref&&(s.ref.swipe_id??0)===s.swipe;
        }
        function requireSaved(s,value){
            if(!sameOwner(s)||rawRead(s.id)?.message!==value||s.ref.mes!==value)
                throw Error('保存期间聊天或消息版本已变化，请核对原楼层');
        }
        function check(s){
            if(!sameOwner(s)||s.ref.mes!==s.original||!s.row?.isConnected||
               s.container.closest('#chat .mes[mesid]')!==s.row||s.row.getAttribute('mesid')!==String(s.id))
                throw Error('聊天、消息或楼层已变化，请重新划选');
            const pending=[...drafts.values()][0];if(pending&&(pending.key!==s.key||pending.id!==s.id||pending.chat!==s.chat))throw Error('请先保存或撤销当前楼层的修改，再编辑其他楼层');if(generating())throw Error('请等生成结束再编辑');const now=read(s.id);if(!now||now.message!==s.source||(ctx().chat?.[s.id]?.swipe_id??0)!==s.swipe)throw Error('原消息已修改或切换版本，请取消后重选');}
        const inlineEditable='input,textarea,[contenteditable]:not([contenteditable="false"])';
        const inlineNonProse='a,button,select,pre,code,details,table,.mes_buttons,.extraMesButtons,.mes_avatar,.ch_name,.timestamp,.mesIDDisplay,.mes_edit_buttons,.swipe_left,.swipe_right,.swipes-counter,.awm-chat-model,.awm-fav-star,.awm-bulk-trim-btn,#awm-greeting-entry';
        const inlineRangeElement=node=>node?.nodeType===1?node:node?.parentElement;
        function clampRangeToBody(range,body){
            const bounds=range.cloneRange();bounds.selectNodeContents(body);
            const start=range.startContainer,end=range.endContainer;
            const startSide=bounds.comparePoint(start,range.startOffset),endSide=bounds.comparePoint(end,range.endOffset);
            if(startSide>0||endSide<0)return null;
            const startExcluded=inlineRangeElement(start)?.closest(inlineNonProse);
            const endExcluded=inlineRangeElement(end)?.closest(inlineNonProse);
            if(startSide===0&&endSide===0&&!startExcluded&&!endExcluded)return range;
            const walker=body.ownerDocument.createTreeWalker(body,4,{
                acceptNode:node=>/[^\s\u200b-\u200d\u2060\ufeff]/.test(node.data)&&!inlineRangeElement(node)?.closest(inlineNonProse+','+inlineEditable)?1:2,
            });
            if(startSide<0||startExcluded){
                walker.currentNode=startSide<0?body:startExcluded;
                const first=walker.nextNode();
                if(!first||!body.contains(first)||range.comparePoint(first,0)>0)return null;
                range.setStart(first,0);
            }
            if(endSide>0||endExcluded){
                walker.currentNode=endSide>0?body:endExcluded;
                let last=null;
                if(endSide>0){let node;while((node=walker.nextNode()))last=node;}
                else last=walker.previousNode();
                if(!last||!body.contains(last)||range.comparePoint(last,last.length)<0)return null;
                range.setEnd(last,last.length);
            }
            return range.collapsed?null:range;
        }
        function capture(){
            if(!mmFeatures().inlineEdit||isNativeEditing()){setBarHidden(true);selection=null;return null;}
            if(active||writing||pressed)return selection;
            const snap=readLiveSelectionSnapshot(true);
            if(!snap){setBarHidden(true);selection=null;return null;}
            selection=snap;
            setBarHidden(false);point();trace('inlineCapture','captured',selection,'',{rangeConnected:snap.range.startContainer.isConnected});
            return selection;
        }
        function computeDomOccurrence(leftText,selectedText,rightText){
            const norm=t=>mmNormalizeCompareText(t);
            const needle=norm(selectedText);
            if(!needle)return null;
            const beforeNorm=norm(leftText),afterNorm=norm(rightText);
            const full=beforeNorm+needle+afterNorm;
            const targetPos=beforeNorm.length;
            let total=0,index=-1,from=0;
            while(from<=full.length){
                const at=full.indexOf(needle,from);
                if(at<0)break;
                if(at===targetPos)index=total;
                total++;
                from=at+1;
            }
            return index>=0?{index,total}:null;
        }
        function buildSelectionSnapshot(r,text){
            if(!r||!text||!text.isConnected)return null;
            const frag=r.cloneContents();if(frag.querySelector('iframe,script,style,details,table,button,pre,code')){trace('inlineCapture','rejected',null,'选区含嵌入内容或代码');return null;}
            const message=text.closest('#chat .mes[mesid]'),id=Number(message?.getAttribute('mesid'));if(!Number.isInteger(id))return null;
            let raw;try{raw=read(id);}catch{return null;}if(!raw||!['assistant','user'].includes(raw.role))return null;
            const left=r.cloneRange();left.selectNodeContents(text);left.setEnd(r.startContainer,r.startOffset);
            const right=r.cloneRange();right.selectNodeContents(text);right.setStart(r.endContainer,r.endOffset);
            const leftFull=left.toString(),rightFull=right.toString(),selectedText=r.toString();
            if(!selectedText.trim()||selectedText.replace(/[\s\u200b-\u200d\u2060\ufeff]/g,'').length<1)return null;
            return {epoch,row:message,original:ctx().chat?.[id]?.mes,paragraphTap:false,container:text,range:r.cloneRange(),offset:leftFull.length,displayText:leftFull+selectedText+rightFull,text:selectedText,before:leftFull.slice(-100),after:rightFull.slice(0,100),occurrence:computeDomOccurrence(leftFull,selectedText,rightFull),id,source:raw.message,key:key(),chat:ctx().chat,ref:ctx().chat?.[id],swipe:ctx().chat?.[id]?.swipe_id??0};
        }
        function readLiveSelectionSnapshot(requireVisible=true){
            const sel=hostWindow.getSelection();
            if(!sel||sel.isCollapsed||!sel.rangeCount)return null;
            const nativeRange=sel.getRangeAt(0);
            const endpoints=[sel.anchorNode,sel.focusNode,nativeRange.startContainer,nativeRange.endContainer].map(inlineRangeElement);
            if(endpoints.some(el=>el?.closest(inlineEditable)))return null;
            const bodies=new Set(endpoints.map(el=>el?.closest('#chat .mes[mesid] .mes_text')).filter(Boolean));
            let text,r;
            for(const body of bodies){
                const clipped=clampRangeToBody(nativeRange.cloneRange(),body);
                if(!clipped||clipped.collapsed)continue;
                text=body;r=clipped;break;
            }
            if(!r)return null;
            if(requireVisible&&!readVisibleRangeBounds(r))return null;
            return buildSelectionSnapshot(r,text);
        }
        // Range 是活对象。同一楼层仅重绘节点时，按锁定的字符边界重建，不重新读取系统选区。
        function rebindTarget(s){
            const body=s.container;
            if(!body?.isConnected||body.closest('.mes[mesid]')?.getAttribute('mesid')!==String(s.id)||
               body.textContent!==s.displayText)throw Error('正文显示已变化，请重新划选');
            const r=s.range;
            if(body.contains(r.startContainer)&&body.contains(r.endContainer)&&r.toString()===s.text)return;
            const walker=root.createTreeWalker(body,4),range=root.createRange();
            let n,pos=0,started=false;
            while((n=walker.nextNode())){
                const end=pos+n.length;
                if(!started&&end>s.offset){range.setStart(n,s.offset-pos);started=true;}
                if(started&&end>=s.offset+s.text.length){
                    range.setEnd(n,s.offset+s.text.length-pos);
                    if(range.toString()===s.text&&!range.cloneContents().querySelector('iframe,script,style,details,table,button,pre,code')&&
                       ![range.startContainer,range.endContainer].some(el=>el.parentElement.closest(inlineNonProse+','+inlineEditable))){
                        s.range=range;debug('target','rebound');return;
                    }
                    break;
                }
                pos=end;
            }
            throw Error('选区已被重绘，请重新划选');
        }
        function restoreTarget(s){
            try{
                if(!s||active||writing)return;
                check(s);rebindTarget(s);
                selection=s;
                const sel=hostWindow.getSelection();
                if(sel.isCollapsed){sel.removeAllRanges();sel.addRange(s.range.cloneRange());}
                setBarHidden(false);point();debug('target','restored');
            }catch{debug('target','expired');}
        }
        function mapFailureMessage(diag){
            if(diag?.reason==='ambiguous')return '存在多处相同文字且上下文不足，请多划选几个前后字再试';
            if(diag?.reason==='unsafe-or-unbalanced-markup')return '选区跨越了未闭合的格式或嵌入标签，请调整划选范围';
            return '选文与原始正文无法安全对应，未修改消息；原因已记录';
        }
        function queue(e){
            if(e?.target?.closest?.('#awmInlineSelection,#awmSelectionToolbar,[data-awm-editor]'))return;
            const ae=root.activeElement;
            if(ae&&!active&&bar.hidden&&ae.type!=='checkbox'&&ae.type!=='radio'&&ae.closest?.('textarea,input,[contenteditable="true"],[contenteditable=""]'))return;
            if(mouseSelecting&&e?.type==='selectionchange')return;
            clearTimeout(timer);
            const run=()=>{try{capture();}catch(err){setBarHidden(true);selection=null;mmLog('inlineCapture','chat','failed',err);}};
            // 首次选中正文时，在聚合栏下一帧显示之前同步备好按钮。
            if((bar.hidden||e?.type==='selectionchange')&&hostWindow.getSelection()?.isCollapsed===false)return run();
            timer=hostWindow.setTimeout(run,0);
        }
        function cleanup(s,reason){
            debug('cleanup',reason);s?.releasePosition?.();activeObserver?.disconnect();activeObserver=null;clearTimeout(timer);for(const item of s?.originalBlocks||[]){if(item.marker.parentNode)item.marker.replaceWith(item.node);}s?.editor?.remove();s?.recovery?.remove();
            if(active===s)active=null;selection=null;cancelGesture('cleanup');setBarHidden(true);
            trace('inlineCleanup','completed',s,'',{reason,cleanupComplete:!s?.editor?.isConnected&&!s?.recovery?.isConnected});
        }
        function cancel(){if(writing||!active)return;const s=active;failedDraft=null;cleanup(s,'cancel');trace('inlineEdit','cancelled',s);}
        // Request keyboard overlay before focus. Never compensate by scrolling the chat.
        const inlineKeyboard={owner:null,restore:null,timer:0};
        function prepareInlineKeyboard(s){
            const enable=()=>{
                hostWindow.clearTimeout(inlineKeyboard.timer);inlineKeyboard.timer=0;
                inlineKeyboard.owner=s.span;
                if(inlineKeyboard.restore)return;
                const keyboard=hostWindow.navigator?.virtualKeyboard;
                if(keyboard&&'overlaysContent' in keyboard){
                    try{const previous=keyboard.overlaysContent;keyboard.overlaysContent=true;
                        if(keyboard.overlaysContent){inlineKeyboard.restore=()=>{if(keyboard.overlaysContent===true)keyboard.overlaysContent=previous;};trace('inlineKeyboard','enabled',s,'',{path:'virtualKeyboard'});return;}
                    }catch(error){trace('inlineKeyboard','unavailable',s,error,{path:'virtualKeyboard'});}
                }
                // Chromium also supports the viewport token on HTTP, where the API is unavailable.
                if(/(?:Chrome|Chromium|Edg|SamsungBrowser)\//.test(hostWindow.navigator?.userAgent||'')){
                    let meta=root.querySelector('meta[name="viewport"]');const created=!meta;
                    if(!meta){meta=root.createElement('meta');meta.name='viewport';root.head.append(meta);}
                    const previous=meta.getAttribute('content');
                    const oldToken=previous?.match(/(?:^|,)\s*interactive-widget\s*=\s*[^,]+/i)?.[0]?.replace(/^,\s*/,'').trim();
                    const strip=value=>(value||'').split(',').filter(x=>!/^\s*interactive-widget\s*=/i.test(x)).join(',');
                    const applied=[strip(previous),'interactive-widget=overlays-content'].filter(Boolean).join(',');meta.setAttribute('content',applied);
                    inlineKeyboard.restore=()=>{const current=meta.getAttribute('content');if(current===applied){if(created)meta.remove();else if(previous===null)meta.removeAttribute('content');else meta.setAttribute('content',previous);}
                        else if(/interactive-widget\s*=\s*overlays-content/i.test(current||'')){meta.setAttribute('content',[strip(current),oldToken].filter(Boolean).join(','));}};
                    trace('inlineKeyboard','requested',s,'',{path:'viewport-token'});return;
                }
                trace('inlineKeyboard','unsupported',s,'浏览器未提供可用的键盘覆盖接口');
            };
            const disable=()=>{
                if(inlineKeyboard.owner!==s.span||!inlineKeyboard.restore)return;
                hostWindow.clearTimeout(inlineKeyboard.timer);
                inlineKeyboard.timer=hostWindow.setTimeout(()=>{
                    inlineKeyboard.timer=0;
                    if(inlineKeyboard.owner!==s.span||root.activeElement===s.span)return;
                    try{inlineKeyboard.restore();}catch(error){trace('inlineKeyboard','restore-failed',s,error);}
                    finally{inlineKeyboard.owner=null;inlineKeyboard.restore=null;}
                },300);
            };
            s.span.addEventListener('focus',enable);s.span.addEventListener('blur',disable);
            s.releasePosition=()=>{s.span.removeEventListener('focus',enable);s.span.removeEventListener('blur',disable);disable();};enable();
        }
        function watchActive(s){
            const chatRoot=s.container.closest('#chat')||s.container.parentElement;
            if(!hostWindow.MutationObserver||!chatRoot)return;
            activeObserver=new hostWindow.MutationObserver(()=>{
                if(writing||active!==s)return;
                if(!s.container.isConnected||!s.editor.isConnected||key()!==s.key||ctx().chat!==s.chat){cleanup(s,'message-replaced-or-chat-changed');trace('inlineEdit','aborted',s);toast('正文已刷新或聊天已切换，编辑已中止','warning',true);}
            });activeObserver.observe(chatRoot,{childList:true,subtree:true});
        }
        function notice(s,msg){s.note.textContent=msg;}
        async function save(){if(!active||writing)return;const s=active,began=Date.now();
            try{check(s);const value=s.span.value;if(value===s.initialValue){cancel();return;}
                // Textareas normalize CRLF; restore untouched prefix/suffix byte for byte.
                const old=s.initialValue;let a=0;while(a<old.length&&a<value.length&&old[a]===value[a])a++;
                let b=0;while(b<old.length-a&&b<value.length-a&&old[old.length-1-b]===value[value.length-1-b])b++;
                const offsets=[0];for(let i=0;i<s.rawText.length;i++){if(s.rawText[i]==='\r'&&s.rawText[i+1]==='\n')i++;offsets.push(i+1);}
                let replacement=s.rawText.slice(0,offsets[a])+value.slice(a,value.length-b)+s.rawText.slice(offsets[old.length-b]);
                if(s.loc.repairMarkers!==undefined){
                    const closers=Array.isArray(s.loc.repairClosers)?s.loc.repairClosers:[];
                    const openers=Array.isArray(s.loc.repairOpeners)?s.loc.repairOpeners:[];
                    if(!replacement&&s.loc.repairMarkers){
                        replacement=s.loc.repairMarkers;
                    }else{
                        let missingPrefix='',missingSuffix='';
                        const countIn=(hay,needle)=>needle?hay.split(needle).length-1:0;
                        const needCounts=new Map();
                        for(const m of closers)needCounts.set(m,(needCounts.get(m)||0)+1);
                        for(const m of openers)needCounts.set(m,(needCounts.get(m)||0)+1);
                        for(const m of closers){
                            if(countIn(replacement+missingPrefix,m)<needCounts.get(m))missingPrefix+=m;
                        }
                        for(const m of openers){
                            if(countIn(missingPrefix+replacement+missingSuffix,m)<needCounts.get(m))missingSuffix+=m;
                        }
                        replacement=missingPrefix+replacement+missingSuffix;
                    }
                }
                const next=s.source.slice(0,s.loc.start)+replacement+s.source.slice(s.loc.end),patch=renderPatch(s,next,replacement);writing=true;
                if(batch()){
                    let d=drafts.get(draftKey(s.id));if(!d){d={key:s.key,chat:s.chat,ref:s.ref,swipe:s.swipe,id:s.id,base:s.source,next:s.source,patches:[]};drafts.set(draftKey(s.id),d);}
                    ensureCurrent(d);trackRegions(patch);cleanup(s,'staged');applyPatch(patch);markPending(patch);d.next=next;d.patches.push(patch);undo=null;root.getElementById('awmInlineUndo')?.remove();trace('inlineSave','staged',s);
                }else{
                    check(s);
                    await saveInline([{message_id:s.id,message:next}],{refresh:'none'});
                    requireSaved(s,next);
                    cleanup(s,'saved');applyPatch(patch);if(patch.deferred)refreshPending.add(s.id);
                    await refreshDeferredPatch(s,patch);
                    requireSaved(s,next);
                    const body=root.querySelector('#chat .mes[mesid="'+s.id+'"] .mes_text');
                    if(!body)throw Error('保存后原楼层已不可用');
                    undo={...s,source:next,original:next,previous:s.source,patch,container:body,row:body.closest('.mes[mesid]')};
                    showUndo(s.id);trace('inlineSave','completed',s,'',{refresh:'none',deferred:patch.deferred});
                }failedDraft=null;syncTray();
            }catch(e){if(!sameOwner(s)){if(active===s)cleanup(s,'expired');debug('save','expired');return;}const pending=drafts.get(draftKey(s.id));if(pending&&!pending.patches.length&&pending.next===pending.base)drafts.delete(draftKey(s.id));syncTray();failedDraft={key:s.key,epoch:s.epoch,chat:s.chat,ref:s.ref,swipe:s.swipe,id:s.id,source:s.source,loc:s.loc,value:s.span.value};cleanup(s,'save-failed');trace('inlineSave','failed',s,e);toast('操作未完成，编辑稿保留在本页：'+e.message,'error');}finally{writing=false;}
        }
        let selectionUndoMgr=null,pendingUndoRestore=null;
        function syncSelectionUndoUi(res,mesId){
            const nextTop=selectionUndoMgr?.peek?.();
            if(res?.ok){
                if(mesId!=null)refreshPending.delete(mesId);
                syncTray();debug('undo','completed');
                if(nextTop){undo={id:nextTop.mesId,isSelectionDelete:true,txId:nextTop.txId};showUndo(nextTop.mesId);}
                else{undo=null;root.getElementById('awmInlineUndo')?.remove();}
                return;
            }
            if(res?.reason==='already-applying'||res?.reason==='busy')return;
            debug('undo','failed');
            if(!nextTop){undo=null;root.getElementById('awmInlineUndo')?.remove();}
            const reasons={'chat-changed':'已切换聊天，无法撤回','swipe-changed':'分支已切换，无法撤回','content-changed':'正文已被修改，已取消撤回以避免覆盖','message-missing':'原楼层已不存在，无法撤回','expired':'撤回记录已失效'};
            toast(reasons[res?.reason]||'无法撤回本次删除','warning');
        }
        async function runSelectionUndo(txId,mesId){
            if(!selectionUndoMgr||disposed||active||writing)return {ok:false,reason:'busy'};
            const targetId=txId||selectionUndoMgr.peek()?.txId;
            if(!targetId){undo=null;root.getElementById('awmInlineUndo')?.remove();return {ok:false,reason:'expired'};}
            writing=true;
            try{
                const res=await selectionUndoMgr.undo(targetId);
                syncSelectionUndoUi(res,mesId);
                return res;
            }finally{writing=false;}
        }
        function ensureSelectionUndoManager(){
            if(selectionUndoMgr)return selectionUndoMgr;
            const bridge=hostWindow.__awmSelectionUndoBridge;
            if(!bridge?.createManager||!bridge?.createToastAdapter)return null;
            const baseToast=bridge.createToastAdapter({document:root});
            const c=ctx();
            selectionUndoMgr=bridge.createManager({
                getChatKey:()=>key(),
                getChat:()=>ctx().chat,
                applyRestore:({mesId,swipeId,beforeRaw})=>{
                    if(disposed||active)return false;
                    const m=ctx().chat?.[mesId];
                    if(!m||m.is_system||typeof m.mes!=='string'||(m.swipe_id??0)!==swipeId)return false;
                    const swipes=Array.isArray(m.swipes)&&Number.isInteger(swipeId)&&m.swipes[swipeId]===m.mes?m.swipes:null;
                    pendingUndoRestore={mesId,swipeId,beforeRaw,prevRaw:m.mes,m,swipes};
                    m.mes=beforeRaw;
                    if(swipes)swipes[swipeId]=beforeRaw;
                    return true;
                },
                redrawMessage:async mesId=>{
                    const mesEl=root.querySelector('#chat .mes[mesid="'+mesId+'"]')||root.querySelector('.mes[mesid="'+mesId+'"]');
                    if(!mesEl)return false;
                    const patchFn=hostWindow.__awmPatchMessageElement,formatFn=helper('formatAsDisplayedMessage'),rawMes=ctx().chat?.[mesId]?.mes;
                    if(typeof patchFn==='function'&&typeof formatFn==='function'&&typeof rawMes==='string'){
                        const html=formatFn(rawMes,{message_id:mesId});
                        const res=await patchFn(mesEl,html);
                        return Boolean(res&&res.patched);
                    }
                    await refreshInline(mesId);
                    return true;
                },
                saveChat:async()=>{
                    const cur=pendingUndoRestore;pendingUndoRestore=null;
                    const save=helper('setChatMessages'),curCtx=ctx();
                    savingCount++;
                    try{
                        if(save&&cur){
                            if(await save([{message_id:cur.mesId,message:cur.beforeRaw}],{refresh:'none'})===false)throw Error();
                            return true;
                        }
                        if(typeof curCtx.saveChat==='function'){
                            if(await curCtx.saveChat()===false)throw Error();
                            return true;
                        }
                        throw Error();
                    }catch{
                        if(cur&&cur.m.mes===cur.beforeRaw&&(cur.m.swipe_id??0)===cur.swipeId){
                            cur.m.mes=cur.prevRaw;
                            if(cur.swipes&&cur.swipes[cur.swipeId]===cur.beforeRaw)cur.swipes[cur.swipeId]=cur.prevRaw;
                        }
                        return false;
                    }finally{savingCount--;}
                },
                eventSource:c.eventSource,
                eventTypes:c.eventTypes||{},
                toast:{
                    show:({count,txId,onUndo})=>baseToast.show({
                        count,
                        txId,
                        onUndo:()=>{
                            if(disposed||active||writing)return {ok:false,reason:'busy'};
                            const topMesId=selectionUndoMgr?.peek?.()?.mesId;
                            writing=true;
                            return Promise.resolve().then(()=>onUndo()).then(res=>{
                                syncSelectionUndoUi(res,topMesId);
                                return res;
                            }).finally(()=>{writing=false;});
                        },
                    }),
                    hide:()=>baseToast.hide(),
                },
            });
            return selectionUndoMgr;
        }
        function showUndo(id){const mes=root.querySelector('.mes[mesid="'+id+'"] .mes_text');if(!mes)return;root.getElementById('awmInlineUndo')?.remove();const b=root.createElement('button');b.id='awmInlineUndo';b.textContent='↺';b.title='撤回刚才保存的修改';b.setAttribute('aria-label',b.title);b.className='menu_button';b.style.cssText='min-width:44px;min-height:44px;font-size:26px;font-weight:800;line-height:1;margin:8px;touch-action:manipulation';b.onclick=async()=>{
                const u=undo;
                if(!u||writing||active||!b.isConnected||u.id!==id)return;
                if(u.isSelectionDelete&&selectionUndoMgr){
                    const top=selectionUndoMgr.peek();
                    await runSelectionUndo(top?.txId||u.txId,id);
                    return;
                }
                try{
                    check(u);
                    if(!u.patch.refreshed&&u.patch.nodes.some(n=>!n.isConnected))throw Error('段落显示已更新，无法局部撤回');
                    writing=true;
                    await saveInline([{message_id:u.id,message:u.previous}],{refresh:'none'});
                    requireSaved(u,u.previous);
                    if(u.patch.refreshed)await refreshInline(u.id);else restorePatch(u.patch);
                    if(undo!==u||!sameOwner(u))return;
                    refreshPending.delete(u.id);syncTray();debug('undo','completed');undo=null;b.remove();
                }catch(e){debug('undo','failed');if(sameOwner(u))toast('无法撤销：'+e.message,'error');}
                finally{writing=false;}
            };mes.after(b);}
        function resolveProseSelectionBlocks(s){
            if(!s.container?.isConnected||!s.container.contains(s.range.startContainer)||!s.container.contains(s.range.endContainer)||s.range.toString()!==s.text)throw Error('选区已被刷新或其他插件改变，请重新选择');
            const edgeNode=(node,offset,isEnd)=>{if(node.nodeType!==1)return node.parentElement;const kids=node.childNodes;if(!kids.length)return node;const child=kids[isEnd?Math.max(0,offset-1):Math.min(offset,kids.length-1)];return child?(child.nodeType===1?child:child.parentElement):node;};
            const startNode=edgeNode(s.range.startContainer,s.range.startOffset,false);
            const endNode=edgeNode(s.range.endContainer,s.range.endOffset,true);
            let first=startNode.closest('p'),last=endNode.closest('p');
            // 正则美化可能只输出普通容器或直接文本。只接受同一安全容器里的选文。
            if(!first&&!last&&startNode===endNode&&isBenignProseParent(startNode,s.container)){
                if(startNode===s.container&&s.range.startContainer===s.range.endContainer&&s.range.startContainer.nodeType===3){
                    first=last=s.range.startContainer;
                }else if(startNode!==s.container)first=last=startNode;
            }
            if(!first||!last||!isBenignProseParent(first.parentNode,s.container)||!isBenignProseParent(last.parentNode,s.container))throw Error('这处不是独立正文段落，请用酒馆原有编辑，避免影响状态栏');
            s.fullRefresh=first.parentNode!==last.parentNode;
            if(s.fullRefresh){
                let common=first.parentElement;
                while(common&&!common.contains(last))common=common.parentElement;
                if(!isBenignProseParent(common,s.container))throw Error('选区含非正文结构，未修改消息');
                while(first.parentElement!==common)first=first.parentElement;
                while(last.parentElement!==common)last=last.parentElement;
            }
            const blocks=[];for(let n=first;n;n=n.nextSibling){blocks.push(n);if(n===last)break;}
            const safeTags=new Set(['P','Q','EM','STRONG','B','I','U','S','DEL','INS','MARK','SMALL','SUB','SUP','BR','WBR','RUBY','RB','RT','RP','RTC','CITE','ABBR','TIME','DATA',...BENIGN_PROSE_WRAPPERS]);
            const unsafe=blocks.some(n=>n.nodeType===1&&[n,...n.querySelectorAll('*')].some(el=>!safeTags.has(el.tagName)||el.matches('[contenteditable]')||(el.hasAttribute?.('id')&&el!==first&&el!==last)));
            if(blocks.at(-1)!==last||unsafe)throw Error('选区含状态栏或嵌入内容，未修改消息');
            if(first.tagName!=='P'||first.id||last.id)s.fullRefresh=true;
            const prefix=s.range.cloneRange();prefix.selectNodeContents(first);if(first.contains(s.range.startContainer))prefix.setEnd(s.range.startContainer,s.range.startOffset);else prefix.collapse(true);
            const suffix=s.range.cloneRange();suffix.selectNodeContents(last);if(last.contains(s.range.endContainer))suffix.setStart(s.range.endContainer,s.range.endOffset);else suffix.collapse(false);
            return {first,last,blocks,leading:prefix.cloneContents(),trailing:suffix.cloneContents()};
        }
        async function quickDeleteSelection(){
            if(!mmFeatures().inlineEdit||active||writing){
                trace('inlineQuickDelete','blocked',selection,'',{enabled:Boolean(mmFeatures().inlineEdit),active:Boolean(active),writing});
                toast(writing?'正在保存，请稍后重试':'请先完成当前编辑','warning',true);
                return;
            }
            const s=actionTarget;
            if(!s){
                trace('inlineQuickDelete','no-selection',null,'未检测到有效选区');
                toast('未检测到有效选区，请重新划选','warning',true);
                return;
            }
            trace('inlineQuickDelete','started',s);
            try{
                check(s);
                rebindTarget(s);
                const mapDiag={};
                s.loc=mmMapInlineSelection(s.source,s.text,s.before,s.after,mapDiag,{forDelete:true,occurrence:s.occurrence,displayText:s.displayText,offset:s.offset});
                if(!s.loc){debug('mapping',mapDiag.reason||'unsafe');trace('inlineMap','failed',s,'无法安全映射原文',mapDiag);throw Error(mapFailureMessage(mapDiag));}
                trace('inlineMap','matched',s,'',mapDiag);
                let patch=null;
                try{
                    const {blocks,leading,trailing}=resolveProseSelectionBlocks(s);
                    s.leading=leading.cloneNode(true);s.trailing=trailing.cloneNode(true);
                    s.originalBlocks=blocks.map(node=>({node,marker:root.createComment('awm-quick-del')}));
                }catch(blockErr){
                    if(!s.container?.isConnected||s.container.querySelector('[data-awm-editor]'))throw blockErr;
                    if(batch())throw Error('此美化段落无法安全暂存，请切换到逐次保存后重试');
                    // For quick-delete, once raw source mapping is uniquely & safely verified,
                    // custom regex/beautify wrappers without <p> can safely fall back to full single-message refresh.
                    s.fullRefresh=true;
                    s.originalBlocks=[];
                    trace('inlineQuickDelete','fallback-full-refresh',s,blockErr);
                }
                let next=s.source.slice(0,s.loc.start)+(s.loc.replacement||'')+s.source.slice(s.loc.end);
                // 只修改映射范围，保留其他段落的空行。
                if(next===s.source){cleanup(s,'noop');return;}
                patch=s.originalBlocks.length?renderPatch(s,next,''):{originals:[],nodes:[],deferred:true,fullRefreshOnly:true};
                writing=true;
                hostWindow.getSelection()?.removeAllRanges();
                if(batch()){
                    let d=drafts.get(draftKey(s.id));if(!d){d={key:s.key,chat:s.chat,ref:s.ref,swipe:s.swipe,id:s.id,base:s.source,next:s.source,patches:[]};drafts.set(draftKey(s.id),d);}
                    ensureCurrent(d);if(patch.originals.length){trackRegions(patch);cleanup(s,'staged');applyPatch(patch);markPending(patch);}else{cleanup(s,'staged');}d.next=next;d.patches.push(patch);undo=null;root.getElementById('awmInlineUndo')?.remove();trace('inlineQuickDelete','staged',s);
                }else{
                    check(s);
                    await saveInline([{message_id:s.id,message:next}],{refresh:'none'});
                    requireSaved(s,next);
                    cleanup(s,'deleted');
                    if(patch.originals.length&&!patch.originals.every(n=>n.isConnected))patch.deferred=true;
                    else if(patch.originals.length)applyPatch(patch);
                    debug('refresh',patch.deferred?'single-message':'local-patch');
                    if(patch.deferred)refreshPending.add(s.id);
                    await refreshDeferredPatch(s,patch);
                    requireSaved(s,next);
                    const body=root.querySelector('#chat .mes[mesid="'+s.id+'"] .mes_text');
                    if(!body)throw Error('保存后原楼层已不可用');
                    const undoMgr=ensureSelectionUndoManager();
                    const undoTx=undoMgr?.recordDelete?.({chatKey:s.key,mesId:s.id,swipeId:s.swipe,beforeRaw:s.source,afterRaw:next});
                    const hasToastUndo=Boolean(undoTx&&undoTx.txId);
                    undo={...s,source:next,original:next,previous:s.source,patch,container:body,row:body.closest('.mes[mesid]'),isSelectionDelete:hasToastUndo,txId:undoTx?.txId||null};
                    showUndo(s.id);
                    trace('inlineQuickDelete','completed',s,'',{removedChars:s.source.length-next.length,deferred:patch.deferred,fullRefreshOnly:Boolean(patch.fullRefreshOnly),toastUndo:hasToastUndo});
                    if(!hasToastUndo)toast('已删减 '+(s.source.length-next.length)+' 字（点 ↺ 可撤回）','info');
                }
                syncTray();
            }catch(e){
                if(!sameOwner(s)){debug('delete','expired');return;}
                cleanup(s,'quick-delete-failed');
                trace('inlineQuickDelete','failed',s,e);
                toast(e.message,'warning',true);
            }finally{writing=false;}
        }
        function activate(){if(!mmFeatures().inlineEdit||active||writing)return;const s=actionTarget;if(!s){trace('inlineActivate','no-selection',null,'未检测到有效选区');toast('未检测到有效选区，请重新划选','warning');return;}trace('inlineActivate','started',s);try{check(s);const mapDiag={};s.loc=mmMapInlineSelection(s.source,s.text,s.before,s.after,mapDiag,{occurrence:s.occurrence,displayText:s.displayText,offset:s.offset});if(!s.loc){trace('inlineMap','failed',s,'无法安全映射原文',mapDiag);throw Error(mapFailureMessage(mapDiag));}trace('inlineMap','matched',s,'',mapDiag);
            rebindTarget(s);debug('target','validated');
            const {first,blocks,leading,trailing}=resolveProseSelectionBlocks(s);
            if(s.paragraphTap){while(s.loc.start>0&&/[ \t\u3000]/.test(s.source[s.loc.start-1]))s.loc.start--;while(s.loc.end<s.source.length&&/[ \t\u3000]/.test(s.source[s.loc.end]))s.loc.end++;}
            s.rawText=s.source.slice(s.loc.start,s.loc.end);s.initialValue=s.rawText.replace(/\r\n?/g,'\n');s.leading=leading.cloneNode(true);s.trailing=trailing.cloneNode(true);
            s.originalBlocks=[];
            s.editor=root.createElement('div');s.editor.className='awm-inline-editor';s.editor.setAttribute('data-awm-editor','true');s.editor.style.cssText='display:block;box-sizing:border-box;width:100%;max-width:100%;min-width:0;clear:both;margin:8px 0';
            s.span=root.createElement('textarea');s.span.className='awm-inline-text';s.span.setAttribute('aria-label','编辑选中文字');s.span.rows=1;s.span.value=failedDraft&&sameOwner(failedDraft)&&failedDraft.id===s.id&&failedDraft.source===s.source&&failedDraft.loc.start===s.loc.start&&failedDraft.loc.end===s.loc.end?failedDraft.value:s.initialValue;
            s.span.style.cssText='display:block;box-sizing:border-box;width:100%;max-width:100%;min-width:0;min-height:0;max-height:none;margin:0;padding:8px 8px;font:inherit;color:inherit;line-height:1.75;white-space:pre-wrap;overflow-wrap:anywhere;resize:none;overflow:hidden;border:1px solid var(--SmartThemeQuoteColor,#9a9);outline:none;background:var(--SmartThemeBlurTintColor,#eee);border-radius:6px';
            const paragraphStyle=hostWindow.getComputedStyle(first.nodeType===1?first:first.parentElement);
            for(const prop of ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing','textAlign'])s.span.style[prop]=paragraphStyle[prop];
            if(s.paragraphTap)s.span.style.textIndent=paragraphStyle.textIndent;
            s.editor.append(leading,s.span,trailing);
            s.tools=root.createElement('span');s.tools.contentEditable='false';s.tools.style.cssText='display:inline-flex;flex-wrap:wrap;gap:16px;align-items:center;font-size:12px;vertical-align:middle;padding:8px 8px;max-width:100%;user-select:none';
            s.history=[s.initialValue];if(s.span.value!==s.initialValue)s.history.push(s.span.value);s.historyIndex=s.history.length-1;
            const record=()=>{const value=s.span.value.replace(/\r\n?/g,'\n');if(value===s.history[s.historyIndex])return;s.history=s.history.slice(0,s.historyIndex+1);s.history.push(value);if(s.history.length>100)s.history.shift();s.historyIndex=s.history.length-1;};
            const rollback=()=>{if(writing||s.historyIndex<1)return;s.span.value=s.history[--s.historyIndex];s.resize?.();s.span.focus({preventScroll:true});s.span.setSelectionRange(s.span.value.length,s.span.value.length);};
            const resize=()=>{s.span.style.height='0px';const css=hostWindow.getComputedStyle(s.span);const borders=(parseFloat(css.borderTopWidth)||0)+(parseFloat(css.borderBottomWidth)||0);s.span.style.height=Math.ceil(s.span.scrollHeight+borders)+'px';};s.resize=resize;s.span.addEventListener('input',()=>{record();resize();});
            for(const [label,title,color,fn] of [['✓','保存修改','#287a3e',save],['×','取消编辑','#bd3636',cancel],['↺','撤回上一步编辑','inherit',rollback]]){
                const b=root.createElement('button');b.textContent=label;b.type='button';b.title=title;b.setAttribute('aria-label',title);
                b.style.cssText='display:inline-flex;align-items:center;justify-content:center;flex:0 0 44px;min-width:44px;min-height:44px;font-family:Arial,sans-serif;font-size:28px;font-weight:900;line-height:1;color:'+color+';background:transparent;border:1px solid transparent;border-radius:7px;padding:8px;touch-action:manipulation;cursor:pointer';
                b.addEventListener('pointerdown',e=>e.preventDefault());b.onclick=fn;s.tools.append(b);
            }
            s.note=root.createElement('span');s.note.setAttribute('role','status');s.tools.append(s.note);s.editor.append(s.tools);
            debug('editor','created');
            first.before(s.editor);
            resize();
            const visible=()=>s.editor.isConnected&&s.span.getClientRects().length&&s.span.offsetHeight>0&&
                hostWindow.getComputedStyle(s.span).visibility==='visible'&&s.span.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})!==false;
            if(!visible())throw Error('编辑框被页面样式隐藏，请检查主题或正文美化');
            debug('editor','mounted');
            for(const node of blocks){const marker=root.createComment('awm-original-paragraph');s.originalBlocks.push({node,marker});node.replaceWith(marker);}active=s;resize();
            s.editor.addEventListener('pointerup',e=>e.stopPropagation());s.editor.addEventListener('click',e=>e.stopPropagation());
            prepareInlineKeyboard(s);s.span.setSelectionRange(s.span.value.length,s.span.value.length);s.span.focus({preventScroll:true});
            if(!visible()||root.activeElement!==s.span)throw Error('编辑框未获得焦点，请重新划选');
            setBarHidden(true);debug('editor','focused');
            hostWindow.requestAnimationFrame(()=>{
                if(active!==s||writing)return;
                const rect=s.span.getBoundingClientRect();
                if(rect.bottom<0||rect.top>hostWindow.innerHeight)s.span.scrollIntoView({block:'nearest'});
                if(!visible()){
                    cleanup(s,'editor-hidden');restoreTarget(s);
                    toast('编辑框被隐藏，请检查主题或正文美化','warning',true);
                }else debug('editor','visible');
            });
            watchActive(s);trace('inlineEdit','opened',s,'',{layers:mmInlineStyleSnapshot(s.container)});
            s.span.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.shiftKey){e.preventDefault();rollback();}if(e.key==='Escape'){e.preventDefault();cancel();}if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();save();}});
        }catch(e){
            debug('editor',!s.loc?'unmapped':!s.editor?'invalid-block':!s.editor.isConnected?'detached':'mount-failed');
            cleanup(s,'open-failed');restoreTarget(s);
            trace('inlineEdit','failed',s,e);toast(e.message||'编辑器打开失败，请重新划选','warning',true);
        }}
        // 只允许短按完成锁定动作。手势不跨宿主生命周期，也不回退到新的实时选区。
        const HOLD_MS=550; // 留在聚合栏 600ms 的冻结期内，正常轻触无需等待。
        const bindings=new hostWindow.AbortController();
        const listen=(target,type,fn,passive=true)=>target.addEventListener(type,fn,{capture:true,passive,signal:bindings.signal});
        function cancelGesture(reason){
            if(!pressed)return;
            const g=pressed;
            pressed=null;
            hostWindow.clearTimeout(g.timeout);
            g.listeners.abort();
            debug('gesture',reason);
        }
        function validTarget(s){
            if(!s||active||writing||disposed||!mmFeatures().inlineEdit||isNativeEditing())return false;
            try{check(s);rebindTarget(s);return true;}
            catch{debug('gesture','expired-target');return false;}
        }
        function execute(kind,s){
            if(!validTarget(s)){
                toast('选区或消息已变化，请重新划选','warning',true);
                return;
            }
            // 仅在同步入口传递已校验的快照。异步保存使用动作自己的局部引用。
            actionTarget=s;
            try{
                debug('dispatch',kind);
                if(kind==='delete')void quickDeleteSelection();
                else activate();
            }finally{actionTarget=null;}
        }
        function startGesture(e,button,point){
            if(pressed||writing||active||!point||bar.hidden)return;
            const s=selection;
            if(!validTarget(s)){debug('gesture','invalid-start');toast('当前无法操作，请确认生成已结束并重新划选','warning',true);return;}
            clearTimeout(timer);
            const g=pressed={
                target:{...s,range:s.range.cloneRange()},kind:button===edit?'edit':'delete',
                id:point.pointerId??point.identifier,rect:button.getBoundingClientRect(),
                start:hostWindow.performance.now(),listeners:new hostWindow.AbortController()
            };
            const watch=(target,type,fn)=>target.addEventListener(type,fn,{capture:true,passive:true,signal:g.listeners.signal});
            const outside=p=>!p||p.clientX<g.rect.left||p.clientX>g.rect.right||p.clientY<g.rect.top||p.clientY>g.rect.bottom;
            const finish=(ev,p)=>{
                if(pressed!==g)return;
                if(!p||(p.pointerId??p.identifier)!==g.id)return cancelGesture('pointer-mismatch');
                if(outside(p))return cancelGesture('outside');
                if(hostWindow.performance.now()-g.start>=HOLD_MS)return cancelGesture('hold');
                cancelGesture('released');
                ev.stopPropagation();
                execute(g.kind,g.target);
            };
            g.timeout=hostWindow.setTimeout(()=>cancelGesture('hold'),HOLD_MS);
            for(const type of ['blur','pagehide','pointercancel','touchcancel','contextmenu','scroll','wheel']){
                watch(hostWindow,type,ev=>{
                    if(type==='blur'&&ev.target!==hostWindow)return;
                    cancelGesture(type);
                });
            }
            if(hostWindow.visualViewport)watch(hostWindow.visualViewport,'scroll',()=>cancelGesture('viewport-scroll'));
            watch(root,'visibilitychange',()=>cancelGesture('visibility'));
            if(hostWindow.PointerEvent){
                watch(hostWindow,'pointermove',ev=>{
                    if(ev.pointerId!==g.id||outside(ev))cancelGesture('moved');
                });
                watch(hostWindow,'pointerup',ev=>finish(ev,ev));
            }else{
                watch(hostWindow,'touchmove',ev=>{if(outside(ev.touches[0]))cancelGesture('moved');});
                watch(hostWindow,'touchend',ev=>finish(ev,ev.changedTouches[0]));
            }
            trace('inlinePointer','locked',g.target,'',{event:e.type});
        }
        function handleBuiltin(e){
            if(e.type==='pointerdown'&&pressed){cancelGesture('other-pointer');return;}
            if(e.type==='touchstart'&&e.touches.length!==1){cancelGesture('multitouch');return;}
            const button=e.target?.closest?.('button');
            if(button!==edit&&button!==quickDel)return;
            if(e.type==='pointerdown'&&(e.button!==0||e.isPrimary===false&&e.isTrusted))return;
            e.preventDefault();e.stopPropagation();
            if(e.type==='pointerdown')startGesture(e,button,e);
            else if(e.type==='touchstart'&&!hostWindow.PointerEvent)startGesture(e,button,e.touches[0]);
            else if(e.type==='click'){
                // 指针手势只能由原始 release 完成。仅独立的键盘或辅助技术激活可走 click。
                if(!pressed&&e.isTrusted&&e.detail===0&&!e.pointerType&&!bar.hidden&&selection){
                    execute(button===edit?'edit':'delete',{...selection,range:selection.range.cloneRange()});
                }else debug('gesture','compat-click-ignored');
            }
        }
        for(const type of ['pointerdown','touchstart','mousedown','click'])listen(hostWindow,type,handleBuiltin,false);
        // 聚合栏仅负责布局。按钮由本模块永久持有，不进入第三方发现或代理队列。
        const controller=bar.inlineActions={
            bar,
            cancel:cancelGesture,
            repair(){
                if(edit.parentElement!==bar||quickDel.parentElement!==bar){
                    bar.replaceChildren(edit,quickDel);debug('buttons','repaired');
                }
            },
            sync(record){
                if(active||writing||pressed||!record||record.frame||!mmFeatures().inlineEdit||isNativeEditing())return false;
                const r=record.range;
                if(!record.body?.contains(r.startContainer)||!record.body.contains(r.endContainer)||r.toString()!==record.text)return false;
                const prev=selection;
                if(!prev||prev.paragraphTap||prev.container!==record.body||prev.text!==record.text||
                    prev.range.startContainer!==r.startContainer||prev.range.startOffset!==r.startOffset||
                    prev.range.endContainer!==r.endContainer||prev.range.endOffset!==r.endOffset){
                    selection=buildSelectionSnapshot(r,record.body);
                }
                if(!selection){debug('dock','invalid-body');return false;}
                setBarHidden(false);
                return true;
            },
        };
        hostWindow.__awmInlineController=controller;
        debug('buttons','registered');
        let tapStart=null;
        const tapDown=e=>{tapStart={x:e.clientX,y:e.clientY,time:Date.now()};if(!e.target?.closest?.('#awmInlineSelection,#awmSelectionToolbar,[data-awm-editor]')){cancelGesture('reset');}if(e.pointerType==='mouse'&&e.button===0&&e.target?.closest?.('#chat .mes[mesid]')&&!e.target.closest('#awmInlineSelection,#awmSelectionToolbar,[data-awm-editor]')){mouseSelecting=true;clearTimeout(timer);}};
        const tapUp=e=>{if(mouseSelecting){mouseSelecting=false;queue(e);}};
        const tapClick=e=>{
            if(e.target.closest('#awmInlineSelection,#awmSelectionToolbar,[data-awm-editor]'))return;
            const sel=hostWindow.getSelection();
            if(!sel||sel.isCollapsed||!sel.rangeCount){
                selection=null;cancelGesture('reset');setBarHidden(true);
            }
        };
        const onSelectStart=e=>{if(e.target?.closest?.('#chat .mes[mesid]')){cancelGesture('reset');}};
        root.addEventListener('selectstart',onSelectStart,true);
        root.addEventListener('pointerdown',tapDown,true);root.addEventListener('pointerup',tapUp,true);root.addEventListener('pointercancel',tapUp,true);root.addEventListener('click',tapClick);
        function dismissTap(){tapStart=null;lastParagraphTapAt=0;if(!active&&!pressed){const live=hostWindow.getSelection();if(live&&!live.isCollapsed&&live.rangeCount)return;selection=null;setBarHidden(true);}}
        function moveTap(e){const p=e.touches?.[0]||e;if(tapStart&&(e.touches||e.buttons||e.pointerType==='touch')&&Math.hypot(p.clientX-tapStart.x,p.clientY-tapStart.y)>10)dismissTap();}
        root.addEventListener('pointermove',moveTap,{passive:true});root.addEventListener('touchmove',moveTap,{passive:true});root.addEventListener('wheel',dismissTap,{passive:true});
        hostWindow.addEventListener('blur',dismissTap);root.addEventListener('visibilitychange',dismissTap);
        function scroll(){
            if(active||pressed||bar.dataset.selectionEnabled==='false')return;
            if(selection?.paragraphTap){if(selection.container?.isConnected&&readVisibleRangeBounds(selection.range))point();else dismissTap();return;}
            if(!selection){
                const live=readLiveSelectionSnapshot(true);
                if(live){selection=live;setBarHidden(false);point();}
                return;
            }
            if(!selection.container?.isConnected){selection=null;setBarHidden(true);return;}
            const visible=readVisibleRangeBounds(selection.range);
            if(!visible){
                setBarHidden(true);
            }else{
                const sel=hostWindow.getSelection();
                if(sel&&!sel.isCollapsed&&sel.rangeCount){setBarHidden(false);point();}
                else{selection=null;setBarHidden(true);}
            }
        }

        const events=ctx().eventSource,resetEvents=['CHAT_CHANGED','CHARACTER_EDITED','GROUP_UPDATED','MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED'].map(k=>ctx().eventTypes?.[k]).filter(Boolean);
        if(!resetEvents.length)resetEvents.push('chat_id_changed');
        const onChatChanged=()=>{
            epoch++;clearTimeout(timer);cancelGesture('host-event');
            if([...drafts.values()].some(d=>d.key!==key()||d.chat!==ctx().chat)){
                clearPendingColors();drafts.clear();
            }
            undo=null;failedDraft=null;root.getElementById('awmInlineUndo')?.remove();
            if(active)cleanup(active,'chat-changed');
            selection=null;lastParagraphTapAt=0;setBarHidden(true);refreshPending.clear();syncTray();trace('inlineLifecycle','reset-by-host-event',null);};
        for(const ev of resetEvents)events?.on?.(ev,onChatChanged);
        function unload(e){if(active||drafts.size){e.preventDefault();e.returnValue='';}}
        root.addEventListener('selectionchange',queue);root.addEventListener('pointerup',queue);root.addEventListener('touchend',queue,{passive:true});root.addEventListener('scroll',scroll,true);hostWindow.addEventListener('beforeunload',unload);
        hostWindow.__awmInlineFeatureSync=()=>{
            const enabled=String(Boolean(mmFeatures().inlineEdit));
            if(bar.dataset.selectionEnabled!==enabled)bar.dataset.selectionEnabled=enabled;
            if(!mmFeatures().inlineEdit){setBarHidden(true);selection=null;cancelGesture('reset');root.getElementById('awmInlineUndo')?.remove();if(active&&!writing)cleanup(active,'feature-disabled');}
            else if(!active)queue();
        };
        hostWindow.__awmInlineCleanup=()=>{disposed=true;epoch++;cancelGesture('dispose');bindings.abort();selectionUndoMgr?.dispose?.();selectionUndoMgr=null;pendingUndoRestore=null;if(hostWindow.__awmInlineController===controller)delete hostWindow.__awmInlineController;debug('buttons','disposed');clearPendingColors();mouseSelecting=false;lastParagraphTapAt=0;delete hostWindow.__awmInlineAnchorRect;root.removeEventListener('selectstart',onSelectStart,true);root.removeEventListener('pointermove',moveTap);root.removeEventListener('touchmove',moveTap);root.removeEventListener('wheel',dismissTap);hostWindow.removeEventListener('blur',dismissTap);root.removeEventListener('visibilitychange',dismissTap);root.removeEventListener('pointerdown',tapDown,true);root.removeEventListener('pointerup',tapUp,true);root.removeEventListener('pointercancel',tapUp,true);root.removeEventListener('click',tapClick);tray.remove();delete hostWindow.__awmInlineHasPending;for(const ev of resetEvents)events?.removeListener?.(ev,onChatChanged);activeObserver?.disconnect();delete hostWindow.__awmInlineFeatureSync;root.getElementById('awmInlineUndo')?.remove();cancel();clearTimeout(timer);bar.remove();root.removeEventListener('selectionchange',queue);root.removeEventListener('pointerup',queue);root.removeEventListener('touchend',queue);root.removeEventListener('scroll',scroll,true);hostWindow.removeEventListener('beforeunload',unload);};
    }

    let mmInitialized=false;
    function init() {
        if(mmInitialized||!root.body)return;
        mmInitialized=true;
        addStyle();
        mmAddStyle();
        createMenuButton();
        mmCreateLauncher();
        hostWindow.__awmLauncherSize=mmLauncherSize;
        hostWindow.__awmPanelDispose=mmDisposePanelLifecycle;
        hostWindow.__awmPanelOpen=open;
        hostWindow.__awmPanelClose=close;
        hostWindow.__awmGetCuMaskTargets=()=>['char','user'].filter(side=>mmRuntime.ready[side]&&!mmRuntime.pendingLoad[side]&&mmFrame(side)?.isConnected).map(side=>({side,target:mmRuntime.target[side],doc:mmFrame(side)?.contentDocument}));
        mmEnsurePanelHostListeners();
        mmBackupWaitReady().then(()=>{mmSyncLauncherVisibility();mmSyncFeaturePositionSelects();}).catch(error=>console.warn('[鱼板面] 悬浮按钮与位置设置同步失败',error));
        mmWatchPersonaTags();
        mmInitInlineEditing();
        mmPresetSearchWatch();
        import('./vendor/selected-tools.js?v=19.0').then(module=>{mmBindOrbs(module);module.bindExtraToolsSettings?.();mmOrbControls();}).catch(()=>console.error('[鲜虾鱼板面] 聊天与分组工具加载失败'));
        mmInjectExtensionSettings();
        mmBackupIdleInit();
        mmBackupSchedule(true);
        console.log('[鲜虾鱼板面] V19.0 loaded');
        try {
            const manifestUrl = new URL('./manifest.json?t=' + Date.now(), import.meta.url);
            fetch(manifestUrl, { credentials: 'same-origin', cache: 'no-store' })
                .then(res => res.ok ? res.json() : null)
                .then(data => {
                    const latest = typeof data?.version === 'string' ? data.version.trim() : '';
                    if (latest && latest !== '19.0' && !hostWindow.__awmVersionHintShown) {
                        hostWindow.__awmVersionHintShown = true;
                        hostWindow.toastr?.info?.(`检测到鲜虾鱼板面已更新至 V${latest}（当前页面缓存为 V19.0），请强刷页面加载最新脚本`, '鲜虾鱼板面', { timeOut: 6000 });
                    }
                })
                .catch(() => {});
        } catch (_) {}
    }

    if(root.readyState==='loading')root.addEventListener('DOMContentLoaded',init,{once:true});
    else hostWindow.setTimeout(init,0);
})();
