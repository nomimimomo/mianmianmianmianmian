const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.argv[2]||path.resolve(__dirname,'..');
const service=fs.readFileSync(path.join(root,'branch-manager.js'),'utf8');
assert.ok(service.includes('keepOnlySwipeVersion'));assert.ok(service.includes("from './swipe-history.js'"));
assert.ok(!/\/api\/characters\/chats|listSavedBranches|openSavedBranch|createBranchFromGreeting/.test(service),'reply branches never enumerate or create chat archives');
const repo=path.resolve(root,'..'),greeting=fs.readFileSync(path.join(repo,'vendor/greeting-manager.js'),'utf8');
assert.ok(!/listSavedBranches|openSavedBranch|createBranchFromGreeting|savedTab|新建分支|restoreBranchWorldbook|branchPlan|awmBranchOrigin/.test(greeting));
assert.ok(greeting.includes('async function showGreetingPicker'));assert.ok(greeting.includes('插入当前聊天'));assert.ok(greeting.includes('预览'));assert.ok(greeting.includes('开场白管理'));
console.log('PASS: branch service delegates per-floor versions; greeting picker keeps preview/insertion/management and has no chat-file archive list/creation');
