const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {createHash}=require('node:crypto');
const {test}=require('node:test');
const root=path.resolve(__dirname,'..');

const clone=structuredClone;
const firstReply=()=>({name:'角色',mes:'third',swipes:['first','second','third'],swipe_id:2,send_date:'d3',
    swipe_info:[{send_date:'d1',extra:{token_count:10}},{send_date:'d2'},{send_date:'d3'}]});
const response=(body,status=200)=>({ok:status<400,status,json:async()=>clone(body),text:async()=>body});
const jsonl=rows=>rows.map(row=>JSON.stringify(row)).join('\n');
const backupA='chat_c_20261201-100101.jsonl',backupB='chat_c_20261202-100101.jsonl';

async function setup(existing={}) {
    const state={file:'A',generating:false,fail:false,failStore:false,reads:0,metadata:{integrity:'per-chat'},
        messages:[firstReply()],files:new Map(),backups:new Map(),...existing};
    let disk=existing.disk||[{chat_metadata:clone(state.metadata)},...clone(state.messages)], nextId=0;
    const getContext=()=>({chat:state.messages,chatMetadata:state.metadata,characterId:0,
        characters:[{avatar:'c.png',name:'角色',chat:state.file}],getCurrentChatId:()=>state.file,
        getRequestHeaders:()=>({'Content-Type':'application/json'}),isGenerating:()=>state.generating});
    const native={
        getCurrentChatId:()=>state.file,isGenerating:()=>state.generating,
        saveChatConditional:async()=>{if(!state.fail)disk=[{chat_metadata:clone(state.metadata)},...clone(state.messages)];},
        updateMessageBlock:()=>{},
    };
    const context=vm.createContext({console,setTimeout,TextEncoder,TextDecoder,btoa,Event,crypto:{randomUUID:()=>state.file+'-uuid-'+(++nextId)},
        SillyTavern:{getContext},fetch:async(url,options)=>{
            const record=options?.body?JSON.parse(options.body):null;
            if(url==='/api/chats/get')return response(disk);
            if(url.startsWith('/user/files/')){
                const name=url.split('/').at(-1);
                return state.files.has(name)?response(state.files.get(name)):response(null,404);
            }
            if(url==='/api/files/upload'){
                if(state.failStore)return response(null,500);
                state.files.set(record.name,JSON.parse(Buffer.from(record.data,'base64').toString('utf8')));
                return response({path:'/user/files/'+record.name});
            }
            if(url==='/api/backups/chat/get')return response([...state.backups].map(([name,text])=>({file_name:name,file_size:text.length})));
            if(url==='/api/backups/chat/download'){
                state.reads++;
                if(state.failedBackup===record.name)return response(null,500);
                const raw=state.backups.get(record.name);
                return response(raw,raw===undefined?404:200);
            }
            throw Error('Unexpected request '+url);
        }});
    const cache=new Map();
    const synthetic=(identifier,value)=>new vm.SyntheticModule(Object.keys(value),function(){
        for(const [key,data] of Object.entries(value))this.setExport(key,data);
    },{context,identifier});
    function load(identifier){
        if(cache.has(identifier))return cache.get(identifier);
        let module;
        if(identifier==='/script.js')module=synthetic(identifier,native);
        else if(identifier==='/scripts/utils.js')module=synthetic(identifier,{getStringHash:(text,seed)=>parseInt(createHash('sha256').update(seed+':'+text).digest('hex').slice(0,11),16)});
        else if(identifier.endsWith('/backup-restore.js'))module=synthetic(identifier,{parseBackupChat(text){const [header,...messages]=text.split('\n').map(x=>JSON.parse(x));return {header,messages};}});
        else module=new vm.SourceTextModule(fs.readFileSync(identifier,'utf8'),{context,identifier});
        cache.set(identifier,module);
        return module;
    }
    const module=load(path.join(root,'swipe-history.js'));
    await module.link((specifier,parent)=>load(specifier.startsWith('.')?path.resolve(path.dirname(parent.identifier),specifier):specifier));
    await module.evaluate();
    const api=module.namespace,target=(id=0)=>api.captureSwipeTarget(id);
    api.observeSwipeVersions();
    await api.persistCapturedSwipeHistory(target());
    return {state,api,target,disk:()=>disk,saveNative:native.saveChatConditional};
}

const texts = async ({api,target},id=0) => Array.from((await api.listSwipeVersions(target(id))).history,row=>row.text).sort();
const save = ({api,target}) => api.persistCapturedSwipeHistory(target());
function edit({state,api},text){
    const m=state.messages[0];m.mes=text;m.swipes[m.swipe_id]=text;api.observeSwipeVersions({messageId:0});
}
function backup(test,variants,integrity='per-chat'){
    return jsonl([{chat_metadata:{integrity}},{...test.state.messages[0],mes:variants[0],swipes:variants,swipe_id:0}]);
}

test('native delete/overwrite survives reload; explicit native and history deletions never come back from backups',async()=>{
    const t=await setup(),{api,state,target}=t;
    const m=state.messages[0],identity=target();
    m.swipes.splice(2,1);m.swipe_info.pop();m.swipe_id=1;
    api.observeSwipeVersions({rawMessage:m});
    m.swipes.splice(0,1);m.swipe_info.shift();m.swipe_id=0;
    api.observeSwipeVersions({rawMessage:m});
    m.mes='second';api.observeSwipeVersions({messageId:0});
    edit(t,'new second');
    await save(t);
    await t.saveNative();
    assert.deepEqual(await texts(t),['first','second','third']);
    assert.equal(t.disk()[0].chat_metadata.awmSwipeHistoryV1,undefined,'history is in server plugin file, not a chat backup');
    const reloaded=await setup({messages:clone(t.disk().slice(1)),metadata:clone(t.disk()[0].chat_metadata),files:state.files});
    assert.deepEqual(await texts(reloaded),['first','second','third']);
    const record=(await api.listSwipeVersions(identity)).history.find(item=>item.text==='third');
    await api.deleteHistoricalSwipe(identity,record.id);
    m.swipes.push('live variant');m.swipe_info.push({});
    api.observeSwipeVersions({messageId:0});
    await api.deleteSwipeVersion(identity,1,'live variant');
    state.backups.set(backupA,backup(t,['third','live variant','found later']));
    assert.equal((await api.importSwipeBackups(identity)).added,1);
    assert.deepEqual(await texts(t),['first','found later','second']);
    assert.equal(state.backups.size,1);
    assert.deepEqual(Array.from(m.swipes),['new second']);
});

test('backup matching never crosses chat identity, removal needs all sources, and list never scans',async()=>{
    const t=await setup(),{api,state,target}=t;
    const other='chat_c_20261203-100101.jsonl';
    state.backups.set(backupA,backup(t,['first','recoverable']));
    state.backups.set(backupB,backup(t,['first','recoverable']));
    state.backups.set(other,backup(t,['first','foreign file'],'other-chat'));
    await texts(t);
    assert.equal(state.reads,0);
    assert.equal((await api.importSwipeBackups(target())).added,1);
    assert.deepEqual(await texts(t),['recoverable']);
    const reads=state.reads;
    await texts(t);
    assert.equal(state.reads,reads);
    state.backups.delete(backupA);
    await api.pruneSwipeHistory();
    assert.deepEqual(await texts(t),['recoverable']);
    state.backups.delete(backupB);
    state.failedBackup=other;
    state.backups.set(other,backup(t,['first','foreign but unreadable'],'other-chat'));
    await api.pruneSwipeHistory();
    assert.deepEqual(await texts(t),['recoverable'],'failed inspection cannot prove a branch no longer has a source');
    state.failedBackup=null;
    state.backups.delete(other);
    await api.pruneSwipeHistory();
    assert.deepEqual(await texts(t),[]);
    assert.deepEqual(state.messages[0].swipes,['first','second','third']);
});

test('regenerate and edits preserve the original floor; save and identity failures do not touch another branch',async()=>{
    const t=await setup(),{api,state,target}=t;
    const old=target();
    const id=old.message._awmSwipeId;
    api.beginSwipeRegeneration('regenerate',{},false);
    state.messages.pop();api.observeSwipeVersions();
    state.messages.push({name:'角色',mes:'regenerated'});
    api.observeSwipeVersions();
    api.endSwipeRegeneration();
    assert.equal(target().message._awmSwipeId,id);
    assert.deepEqual(await texts(t),['first','second','third']);
    const current=target();
    state.messages.unshift({is_user:true,mes:'earlier'});
    assert.equal(api.assertSwipeTarget(current).id,1);
    assert.throws(()=>api.assertSwipeTarget(old),/楼层已删除/);
    state.file='B';
    await assert.rejects(()=>api.listSwipeVersions(current),/聊天已切换/);
    const broken=await setup();
    const before=clone(broken.state.messages[0].swipes);
    broken.state.fail=true;
    await assert.rejects(()=>broken.api.deleteSwipeVersion(broken.target(),1,'second'),/回读不一致/);
    assert.deepEqual(Array.from(broken.state.messages[0].swipes),before);
    broken.state.fail=false;
    broken.state.failStore=true;
    await assert.rejects(()=>broken.api.deleteSwipeVersion(broken.target(),1,'second'),/未能保存/);
    assert.deepEqual(Array.from(broken.state.messages[0].swipes),before);
});

test('legacy snapshots migrate with no separate expiry',async()=>{
    const row=firstReply();row._awmSwipeId='old-id';
    const metadata={integrity:'per-chat',awmSwipeHistoryV1:{version:1,items:[
        {id:'past',messageId:'old-id',sourceVersion:0,text:'older than 72h',deletedAt:Date.now()-100*3600000},
    ]}};
    const t=await setup({metadata,messages:[row]});
    assert.deepEqual(await texts(t),['older than 72h']);
    assert.equal(t.state.files.size,1);
});

test('legacy backups without an integrity field require an exact floor ID',async()=>{
    const t=await setup({metadata:{}});
    const row=t.state.messages[0];
    t.state.backups.set(backupA,backup(t,['first','exact stable floor'],''));
    t.state.backups.set(backupB,jsonl([{chat_metadata:{}},{...row,_awmSwipeId:undefined,mes:'first',swipes:['first','unproven']}]));
    await t.api.importSwipeBackups(t.target());
    assert.deepEqual(await texts(t),['exact stable floor']);
});

test('empty swipe slots stay hidden and the sole real reply retains its number through native deletion and reload',async()=>{
    const original='完整第二版';
    const t=await setup({messages:[{name:'角色',mes:original,swipe_id:1,swipes:['',original,'<content>\u200b<br></content>']}]});
    const {api,state,target}=t;
    const m=state.messages[0];
    const versions=async()=>Array.from((await api.listSwipeVersions(target())).versions,row=>[row.number,row.text]);
    const removeNative=deletedIndex=>{
        const before=api.snapshotNativeSwipeVersions(m);
        m.swipes.splice(deletedIndex,1);
        m.swipe_id=0;
        return api.captureNativeSwipeDeletion(target(),before,deletedIndex);
    };
    assert.deepEqual(await versions(),[[2,original]]);
    await assert.rejects(()=>api.deleteSwipeVersion(target(),1,original),/至少保留一个有正文/);
    assert.equal(Boolean(removeNative(0)),false);
    assert.deepEqual(await versions(),[[2,original]]);
    const record=removeNative(0);
    assert.equal(record.text,original);
    assert.equal(record.number,2);
    assert.deepEqual(await versions(),[],'native mes still contains the removed text until its event returns');
    assert.deepEqual(await texts(t),[original]);
    m.mes=m.swipes[0];
    await save(t);
    await t.saveNative();
    const reload=await setup({messages:clone(t.disk().slice(1)),metadata:clone(t.disk()[0].chat_metadata),files:state.files});
    assert.deepEqual(await texts(reload),[original]);
    await reload.api.restoreSwipeVersion(reload.target(),record.id);
    assert.equal(reload.state.messages[0].mes,original,'restore selects the real reply when native has only a blank');
    assert.deepEqual(Array.from((await reload.api.listSwipeVersions(reload.target())).versions,row=>row.number),[2]);
});

test('each completed reroll is stored automatically while partial and blank swipes are skipped',async()=>{
    const t=await setup({messages:[{name:'角色',mes:'起始版本',swipe_id:0,swipes:['起始版本']}]});
    const {api,state}=t;
    const m=state.messages[0];
    for(const text of ['重 R 的第一篇完整正文。','重 R 的第二篇完整正文。']){
        api.observeSwipeVersions();
        state.generating=true;
        m.swipe_id=m.swipes.length;
        m.swipes.push('');
        m.mes='临时流式输出';
        api.observeSwipeVersions();
        m.swipes[m.swipe_id]=m.mes=text;
        api.observeSwipeVersions({completeMessage:m});
        state.generating=false;
        await save(t);
    }
    const stored=[...state.files.values()][0].items;
    assert.deepEqual(stored.map(row=>[row.number,row.text]),[
        [1,'起始版本'],[2,'重 R 的第一篇完整正文。'],[3,'重 R 的第二篇完整正文。'],
    ]);
    const currentOnly={...m,swipes:[m.mes],swipe_id:0};
    const reload=await setup({messages:[currentOnly],files:state.files});
    assert.deepEqual(await texts(reload),['起始版本','重 R 的第一篇完整正文。'].sort());
    assert.equal(reload.state.reads,0);
});

test('one startup backup reconciliation imports all matched floors and skips already indexed backup contents',async()=>{
    const t=await setup({messages:[firstReply(),{name:'角色',mes:'另一楼当前版本'}]});
    const {api,state,target}=t;
    const rows=state.messages.map((row,index)=>({...row,swipe_id:0,swipes:[row.mes,'备份正文 '+index,'']}));
    state.backups.set(backupA,jsonl([{chat_metadata:{integrity:'per-chat'}},...rows]));
    const result=await api.importSwipeBackups();
    assert.equal(result.added,2);
    assert.deepEqual(await texts(t),['备份正文 0']);
    assert.deepEqual(await texts(t,1),['备份正文 1']);
    const reads=state.reads;
    await api.listSwipeVersions(target());
    await api.listSwipeVersions(target(1));
    assert.equal(state.reads,reads);
    assert.equal((await api.importSwipeBackups()).added,0);
    assert.equal(state.reads,reads,'an unchanged backup is indexed for the whole chat');
});
