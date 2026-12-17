// Real React, IndexedDB, native timeline and backup; no model/media services.
const {assert,React,act,createRoot,load,tick,mock,props}=require('./helpers/component-test-env.cjs');
mock('lib/tts-service.ts',{unlockAudioPlayback(){},resolveVoiceConfig:()=>null});
mock('components/facing/use-facing-viewport-inset.ts',{useFacingViewportInset:()=>0});
mock('components/facing/facing-stage.tsx',{FacingStage:({children})=>React.createElement('div',null,children)});
mock('components/facing/use-facing-scene-generation.ts',{useFacingSceneGeneration:()=>({check(){},retry(){},progress:{}})});

async function main(){
  const kv=load('lib/kv-db.ts');await kv.hydrateKvDb();await load('lib/settings-db.ts').hydrateSettingsDb();await load('lib/chat-storage.ts').hydrateChatStorage();
  const f=load('lib/facing-storage.ts'),mem=load('lib/memory-storage.ts'),timeline=load('lib/short-term-assembler.ts');
  const chars=['a','b'].map(id=>({id,name:'角色'+id,avatar:'data:image/png;base64,aGVsbG8=',createdAt:'',updatedAt:''}));load('lib/character-storage.ts').saveCharacters(chars);
  await f.saveFacingSettings('a',{memory:true,voice:false});await f.saveFacingParticipants(['a']);
  const scope={identityId:null,participantIds:['a']};
  const records=()=>f.loadFacingMeetings('a',null).filter(item=>f.facingParticipantIds(item).length===1);
  async function create(title,type='main',identityId=null,participantIds=['a']){
    const item={...f.createFacingMeeting('a',identityId,type),title,participantIds};
    return f.saveFacingMeetingStart(item,{sceneName:'客厅'});
  }
  const first=await create('最早对话'),branch=await create('旧分线','branch'),independent=await create('独立测试','independent');
  await create('其他身份','main','other');const group=await create('多人对话','main',null,['a','b']);
  const firstTurn={id:'earliest-event',text:'保留的最早事件',role:'assistant',kind:'reply',sceneName:'客厅',at:'2026-01-01T01:00:00.000Z'};
  await f.appendFacingTurn(first,firstTurn);
  const branchTurn={...firstTurn,id:'branch-event',text:'来自旧分线的事件',at:'2026-01-02T01:00:00.000Z'};
  await f.appendFacingTurn(branch,branchTurn);
  assert.equal(f.facingDefaultMeeting(records()).id,first.id);
  await f.setFacingDefaultMeeting(branch.id);assert.equal(f.facingDefaultMeeting(records()).id,branch.id);
  assert.equal(f.facingDefaultMeeting([group]).id,group.id,'default is scoped by cast');
  await assert.rejects(f.setFacingDefaultMeeting(independent.id),/普通对话/);
  await f.setFacingDefaultMeeting(first.id);
  await assert.rejects(f.mergeFacingIntoDefault(scope,[independent.id]),/普通对话/);
  await assert.rejects(f.mergeFacingIntoDefault(scope,[group.id]),/普通对话/);
  const original=kv.kvUpdatePersistedEntries;
  function fail(){kv.kvUpdatePersistedEntries=updates=>original({...updates,__failure:()=>{throw Error('模拟事务失败');}});}
  fail();await assert.rejects(f.mergeFacingIntoDefault(scope,[branch.id]),/模拟事务失败/);kv.kvUpdatePersistedEntries=original;
  assert.equal(f.loadFacingMeeting(first.id).turns.length,1);assert.ok(f.loadFacingMeeting(branch.id));
  const merged=await f.mergeFacingIntoDefault(scope,[branch.id]);assert.equal(f.loadFacingMeeting(branch.id),null);
  assert.equal(merged.turns.length,2);assert.equal(merged.turns[1].memorySessionId,branch.id);
  assert.equal(timeline.loadNativeTimeline('a').filter(item=>item.id==='branch-event').length,1,'merged source projects once');
  const nativeKey=load('lib/native-timeline-key.ts').getNativeTimelineEntryKey({sourceApp:'facing',sessionId:branch.id,id:branchTurn.id});
  const summary={id:'merged-summary',characterId:'a',type:'long_term',content:'保留摘要',sourceApp:'facing',importance:.8,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),metadata:{sourceSessionIds:[branch.id],sourceEntryKeys:[nativeKey]}};
  await mem.saveMemoryEntry(summary);
  // Keep records on opt-out, and avoid adding copies on repeated merge.
  const retained=await create('合并但保留');await f.appendFacingTurn(retained,{...firstTurn,id:'retain-event'});
  await f.mergeFacingIntoDefault(scope,[retained.id],false);await f.mergeFacingIntoDefault(scope,[retained.id],false);
  assert.ok(f.loadFacingMeeting(retained.id));assert.equal(f.loadFacingMeeting(first.id).turns.filter(turn=>turn.id==='retain-event').length,1);
  // Copied legacy turns retain the earliest source key even when the selected version is newer.
  const originalB=await f.saveFacingMeetingStart(f.createFacingMeeting('b',null,'main'),{sceneName:'客厅'});
  const withTurn=await f.appendFacingTurn(originalB,{...firstTurn,id:'b-shared-event'});
  const copyB=await f.saveFacingMeetingStart(f.createFacingMeeting('b',null,'branch',withTurn),{sceneName:'客厅'});
  const mergedB=await f.mergeFacingMeetings(originalB.id,[copyB.id],true);assert.equal(mergedB.turns[0].memorySessionId,originalB.id);
  await mem.saveMemoryEntry({...summary,id:'b-legacy-summary',characterId:'b',metadata:{sourceSessionIds:[originalB.id]}});
  await f.manageFacingMeetings([originalB.id],'delete');assert.ok(!(await mem.loadMemoryEntries('b')).some(item=>item.id==='b-legacy-summary'));
  // Pending confirmation must not merge into a former default if the pointer changed.
  kv.kvUpdatePersistedEntries=async updates=>{kv.kvUpdatePersistedEntries=original;await f.setFacingDefaultMeeting(retained.id);return original(updates);};
  await assert.rejects(f.mergeFacingIntoDefault(scope,[retained.id]),/默认对话已更改/);kv.kvUpdatePersistedEntries=original;await f.setFacingDefaultMeeting(first.id);

  const host=document.getElementById('root'),Catalog=load('components/facing/facing-records.tsx').FacingRecords;
  let root=createRoot(host),opened;
  function Wrapper(){const [,revise]=React.useState(0);return React.createElement('div',{className:'facing-app'},React.createElement(Catalog,{records:records(),scope,characters:[chars[0]],name:'角色a',userName:'用户',onBack(){},onNew(){},onOpen:record=>opened=record,onChanged:()=>revise(value=>value+1)}));}
  await act(async()=>{root.render(React.createElement(Wrapper));await tick();});
  async function click(label){const node=[...host.querySelectorAll('button')].find(node=>node.textContent.trim()===label||node.getAttribute('aria-label')===label);assert.ok(node,label);await act(async()=>{node.click();for(let i=0;i<4;i++)await tick();});}
  assert.match(host.querySelector('.facing-catalog-row').textContent,/最早对话/);assert.ok(host.querySelector('.facing-catalog-cover img'));
  assert.doesNotMatch(host.textContent,/导出|主线|分线/);assert.match(host.textContent,/独立见面/);
  const cover='data:image/webp;base64,aGVsbG8=';
  global.Image=class{width=400;height=600;set src(value){queueMicrotask(()=>this.onload?.());}};
  window.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});window.HTMLCanvasElement.prototype.toDataURL=()=>cover;
  await act(async()=>{props(host.querySelector('input[type="file"]')).onChange({currentTarget:{files:[new Blob(['test image'],{type:'image/png'})],value:''}});for(let i=0;i<4;i++)await tick();});
  assert.equal(f.facingCatalog(scope).coverRef,cover);assert.equal(host.querySelector('img[alt="见面封面"]').getAttribute('src'),cover);
  await click('合并但保留的操作');await click('设为默认对话');assert.match(host.querySelector('.facing-catalog-row').textContent,/合并但保留/);
  await click('批量操作');await click('合并到默认对话');
  const firstCheck=host.querySelector('[aria-label="选择记录最早对话"]');await act(async()=>props(firstCheck).onChange());await click('合并（1）');
  assert.equal(host.querySelector('[role="dialog"] input[type="checkbox"]').checked,true);
  await click('取消');await click('取消');
  await click('最早对话的操作');await click('删除对话');
  assert.equal(host.querySelectorAll('[role="dialog"] input[type="radio"]')[1].checked,true,'forget by default');
  await act(async()=>props(host.querySelector('[role="dialog"] input[type="radio"]')).onChange());
  fail();await click('确认删除');kv.kvUpdatePersistedEntries=original;
  assert.match(host.querySelector('[role="dialog"]').textContent,/模拟事务失败/);assert.ok(f.loadFacingMeeting(first.id));
  await click('确认删除');assert.equal(f.loadFacingMeeting(first.id),null);
  assert.ok(timeline.loadNativeTimeline('a').some(item=>item.id==='branch-event'),'record-only removal retains recent memory');
  assert.ok((await mem.loadMemoryEntries('a')).some(item=>item.id===summary.id),'record-only removal retains derived memory');
  assert.ok(f.loadFacingMeetings('a',null,true,true).some(item=>item.id===first.id),'memory archive available only to projection');
  await click('独立测试的操作');await click('删除对话');assert.equal(host.querySelector('[role="dialog"] input[type="radio"]'),null);await click('确认删除');
  assert.ok(timeline.loadNativeTimeline('a').some(item=>item.id==='earliest-event'));
  await act(async()=>root.unmount());

  // Actual app creation entry, default-off independent option, and persisted snapshot.
  root=createRoot(host);const App=load('components/facing/facing-app.tsx').FacingApp;
  await act(async()=>{root.render(React.createElement(App,{onClose(){}}));await tick();});
  await click('开启新对话');await click('独立见面');let sheet=host.querySelector('[role="dialog"]');
  assert.equal(sheet.querySelector('input[type="checkbox"]').checked,false);
  await act(async()=>{props(sheet.querySelector('[aria-label="新对话名称"]')).onChange({target:{value:'新独立见面'}});props(sheet.querySelector('input[type="checkbox"]')).onChange({target:{checked:true}});});
  await click('开始对话');const created=records().find(item=>item.title==='新独立见面');assert.ok(created.openingRecentMemory.characters.a.length);
  await act(async()=>root.unmount());
  // Creative-only backup includes a compressed cover, default pointer, archives and snapshots.
  await f.saveFacingCatalog(scope,{coverRef:cover});
  const backup=load('lib/data-management/backup.ts'),archive=await backup.createBackupBlob(['creative']);
  await f.saveFacingCatalog(scope,{coverRef:''});await kv.kvUpdatePersisted(f.FACING_MEETING_PREFIX+created.id,()=>null);
  assert.deepEqual((await backup.importBackupBlob(archive.blob,['creative'],{overwrite:true})).errors,[]);
  assert.equal(f.facingCatalog(scope).coverRef,cover);assert.equal(f.facingCatalog(scope).defaultMeetingId,retained.id);
  assert.deepEqual(f.loadFacingMeeting(created.id).openingRecentMemory,created.openingRecentMemory);
  assert.ok(timeline.loadNativeTimeline('a').some(item=>item.id==='branch-event'));
  await f.manageFacingMeetings([retained.id],'delete');assert.ok(!timeline.loadNativeTimeline('a').some(item=>item.id==='retain-event'));
  assert.equal(f.facingDefaultMeeting(records()),undefined);const nextDefault=await create('下一个默认对话');assert.equal(f.facingDefaultMeeting(records()).id,nextDefault.id);
  console.log('PASS facing catalog: scoped/pinned defaults, legacy compatibility, independent exclusion, atomic merge/retry/default race, deletion choices and retained native/derived memories, real creation UI, cover/default/snapshot backup.');
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error.stack??error);process.exit(1);});
