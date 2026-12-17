// Snapshot privacy and real prompt assembly with fake IndexedDB; model transport only is simulated.
const {assert,React,act,createRoot,load,tick,props}=require('./helpers/component-test-env.cjs');

async function main(){
  const kv=load('lib/kv-db.ts');await kv.hydrateKvDb();await load('lib/settings-db.ts').hydrateSettingsDb();await load('lib/chat-storage.ts').hydrateChatStorage();
  const story=load('lib/story-storage.ts');await story.hydrateStoryStorage();
  const f=load('lib/facing-storage.ts'),short=load('lib/short-term-memory-records.ts'),memory=load('lib/memory-storage.ts');
  const chars=['a','b'].map(id=>({id,name:'角色'+id,avatar:'',persona:'独立人设'+id,createdAt:'',updatedAt:''}));load('lib/character-storage.ts').saveCharacters(chars);
  memory.saveMemoryConfig({...memory.loadMemoryConfig(),shortTermTokenBudget:0});
  for(const id of ['a','b'])await f.saveFacingSettings(id,{memory:true,voice:false});
  const entry=(id,content)=>({id,sourceApp:'chat',sourceDetail:'direct',sessionId:'old-session',timestamp:'2026-01-01T00:00:00.000Z',content,imageRef:'must-not-copy-media'});
  const openingA=entry('opening-a','A开场之前的经历'),openingB=entry('opening-b','B开场之前的经历');
  short.importShortMemories('a',[openingA]);short.importShortMemories('b',[openingB]);
  const helper=load('lib/opening-recent-memory.ts');const snapshot=await helper.captureOpeningRecentMemory(['a','b'],'facing');
  assert.match(helper.openingRecentMemoryText(snapshot,'a'),/A开场之前/);assert.match(helper.openingRecentMemoryText(snapshot,'b'),/B开场之前/);
  assert.doesNotMatch(JSON.stringify(snapshot),/imageRef|must-not-copy-media/,'snapshot saves text/provenance only');
  const options={ownerType:'group',ownerId:'pair',participantIds:['a','b'],branchId:'standalone',branchName:'独立剧情',independentStory:true,readOpeningRecentMemory:true};
  const [session,same]=await Promise.all([story.createStorySessionWithOpeningMemory('a',options),story.createStorySessionWithOpeningMemory('a',options)]);
  assert.equal(session.id,same.id,'concurrent creation is idempotent');assert.ok(session.openingRecentMemory.characters.b.length);
  const noMemory=await story.createStorySessionWithOpeningMemory('a',{branchId:'empty-independent',independentStory:true});assert.equal(noMemory.openingRecentMemory,undefined);
  // Later native and imported memories must not leak even if backdated before capturedAt.
  short.importShortMemories('a',[entry('later-a','A后来新增的经历')]);short.importShortMemories('b',[entry('later-b','B后来新增的经历')]);
  let ordinary=await f.saveFacingMeetingStart(f.createFacingMeeting('a',null,'main'),{sceneName:'公园'});
  ordinary=await f.appendFacingTurn(ordinary,{id:'later-native',role:'assistant',kind:'reply',text:'后来面对面新事件',sceneName:'公园',at:new Date().toISOString()});
  assert.doesNotMatch(helper.openingRecentMemoryText(snapshot,'a'),/后来/);
  assert.equal((await story.createStorySessionWithOpeningMemory('a',options)).openingRecentMemory.capturedAt,session.openingRecentMemory.capturedAt,'reentry does not recapture');
  // Awaited storage failure leaves no false session in the in-memory cache and retry works.
  await tick();const {IDBObjectStore}=require('fake-indexeddb'),put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){if(this.name==='sessions'&&this.transaction.db.name==='AiPhoneStoryDB')throw Error('模拟剧情保存失败');return put.apply(this,args);};
  await assert.rejects(story.createStorySessionWithOpeningMemory('a',{...options,branchId:'failed'}),/模拟剧情保存失败/);IDBObjectStore.prototype.put=put;
  assert.ok(!story.loadStorySessions().some(item=>item.branchId==='failed'));
  const retried=await story.createStorySessionWithOpeningMemory('a',{...options,branchId:'failed'});assert.ok(retried.id);
  const settings=load('lib/settings-storage.ts');settings.saveApiConfigs([{id:'mock-api',name:'mock',provider:'openai',baseUrl:'https://test.invalid/v1',apiKey:'test',defaultModel:'mock',enableImageRecognition:false}]);
  const bindings=settings.loadBindingConfig();bindings.globalDefaults.apiConfigId='mock-api';settings.saveBindingConfig(bindings);
  const service=load('lib/memory-service.ts');let externalReads=0;
  service.retrieveMemoriesForPrompt=async()=>{externalReads++;throw Error('independent must not read long memory');};
  service.retrieveCoreMemoriesForPrompt=async()=>{externalReads++;throw Error('independent must not read core memory');};
  const engine=load('lib/story-engine.ts');
  const history=[{id:'q',sessionId:session.id,role:'user',rawContent:'本次独立剧情提问',createdAt:new Date().toISOString()}];
  const prompt=await engine.previewStoryPromptPayload('a',history,{participantIds:['a','b'],storyMemory:{independent:true,openingRecentMemory:session.openingRecentMemory}});
  assert.match(JSON.stringify(prompt),/A开场之前/);assert.match(JSON.stringify(prompt),/B开场之前/);assert.doesNotMatch(JSON.stringify(prompt),/后来新增|后来面对面/);
  assert.match(JSON.stringify(prompt),/本次独立剧情提问/,'multiplayer retains current story history');
  const singleHistory=[...history,{...history[0],id:'reply',role:'assistant',rawContent:'本次剧情已经发生的回复'},{...history[0],id:'next',rawContent:'本次剧情的后续提问'}];
  const singlePrompt=await engine.previewStoryPromptPayload('a',singleHistory,{participantIds:['a'],storyMemory:{independent:true,openingRecentMemory:session.openingRecentMemory}});
  assert.match(JSON.stringify(singlePrompt),/A开场之前/);assert.match(JSON.stringify(singlePrompt),/本次剧情已经发生的回复/);assert.match(JSON.stringify(singlePrompt),/本次剧情的后续提问/);
  assert.equal(externalReads,0);
  const emptyPrompt=await engine.previewStoryPromptPayload('a',[],{storyMemory:{independent:true}});assert.doesNotMatch(JSON.stringify(emptyPrompt),/开场之前|后来新增/);
  // Facing single and multiplayer use the frozen snapshot and avoid core/long retrieval.
  const chat=load('lib/chat-engine.ts');let sent;
  chat.sendLLMRequest=async(...args)=>{sent=args[2];return JSON.stringify({dialogue:'回复',action:'',replies:[{speaker_id:'a',dialogue:'A回复',action:''},{speaker_id:'b',dialogue:'B回复',action:''}]});};
  const facingEngine=load('lib/facing-engine.ts');
  let independent=await f.saveFacingMeetingStart({...f.createFacingMeeting('a',null,'independent'),openingRecentMemory:snapshot},{sceneName:'客厅'});
  async function facing(meeting){await facingEngine.generateFacingReply({character:chars[0],meeting,settings:{memory:true,voice:false},scene:'客厅',scenes:[],signal:new AbortController().signal});return JSON.stringify(sent);}
  let payload=await facing(independent);assert.match(payload,/A开场之前/);assert.doesNotMatch(payload,/B开场之前|后来新增|后来面对面/);
  payload=await facing({...independent,participantIds:['a','b']});assert.match(payload,/A开场之前/);assert.match(payload,/B开场之前/);assert.doesNotMatch(payload,/后来新增|后来面对面/);assert.equal(externalReads,0);
  independent=await f.appendFacingTurn(independent,{id:'independent-new-event',role:'assistant',kind:'reply',text:'独立见面新事件',at:new Date().toISOString(),sceneName:'客厅'});
  const msg=story.pushStoryMessage({sessionId:session.id,role:'assistant',rawContent:'独立剧情新事件',storySummary:'独立剧情新事件'});await tick();
  const assembler=load('lib/short-term-assembler.ts');assert.ok(!assembler.loadNativeTimeline('a').some(item=>item.id==='independent-new-event'));
  assert.ok(!story.loadStoryProjectionEntries('a').some(item=>item.id.includes(msg.id)),'independent story is never automatically projected');
  // Explicit source deletions suppress saved snapshot references without reading new sources.
  short.hideNativeTimelineEntries('b',[openingB]);
  const suppressed=await engine.previewStoryPromptPayload('a',history,{participantIds:['a','b'],storyMemory:{independent:true,openingRecentMemory:session.openingRecentMemory}});
  assert.match(JSON.stringify(suppressed),/A开场之前/);assert.doesNotMatch(JSON.stringify(suppressed),/B开场之前/);
  payload=await facing({...independent,participantIds:['a','b']});assert.doesNotMatch(payload,/B开场之前/);
  // Removing an independent record must never delete its borrowed opening sources.
  await f.manageFacingMeetings([independent.id],'delete');assert.match(helper.openingRecentMemoryText(snapshot,'a'),/A开场之前/);
  const legacy=await f.saveFacingMeetingStart(f.createFacingMeeting('a',null,'independent',ordinary),{sceneName:'公园'});
  await load('lib/facing-memory-deletion.ts').deleteFacingMessages(legacy.id,['later-native']);
  assert.ok(assembler.loadNativeTimeline('a').some(item=>item.id==='later-native'),'deleting a legacy independent copy preserves the original source');
  await assert.rejects(f.mergeFacingMeetings(ordinary.id,[legacy.id]),/独立见面不能合并/);

  // Actual Story add modal forwards the new option, retains errors and defaults off when reopened.
  const host=document.getElementById('root'),root=createRoot(host),Manager=load('components/story/story-pagination-manager.tsx').StoryPaginationManager;
  let failCreate=true,received;
  const managerProps={characters:chars,activeCharacterId:'a',activeGroupId:'pair',groups:[{id:'pair',name:'多人',characterIds:['a','b']}],sessions:[{...session,branchId:'main'}],activeSessionId:session.id,userName:'用户',onCloseCatalog(){},
    onCharacterChange(){},onGroupSelect(){},onGroupCreate(){},onGroupRename(){},onGroupDelete(){},onSessionSelect(){},onBranchDelete(){},onSessionUpdate(){},onExportSession(){},onExportSessions(){},onExportAll(){},onMergeBranches(){},
    async onBranchCreate(input){received=input;if(failCreate)throw Error('模拟创建失败');await story.createStorySessionWithOpeningMemory('a',{...options,branchId:'ui-created',readOpeningRecentMemory:input.readOpeningRecentMemory});}};
  await act(async()=>{root.render(React.createElement(Manager,managerProps));await tick();});
  async function click(label){const node=[...host.querySelectorAll('button')].find(node=>node.textContent.trim()===label);assert.ok(node,label);await act(async()=>{node.click();for(let i=0;i<3;i++)await tick();});}
  await click('增加分线');let dialog=host.querySelector('[aria-label="增加分线"]');
  await act(async()=>{props(dialog.querySelector('input:not([type="checkbox"])')).onChange({target:{value:'新独立剧情'}});props(dialog.querySelectorAll('input[type="checkbox"]')[1]).onChange({target:{checked:true}});});
  dialog=host.querySelector('[aria-label="增加分线"]');assert.match(dialog.textContent,/开场接入角色最近记忆/);assert.equal(dialog.querySelector('input[type="checkbox"]').checked,false);
  await act(async()=>props(dialog.querySelector('input[type="checkbox"]')).onChange({target:{checked:true}}));
  await click('创建分线');assert.match(host.querySelector('[role="alert"]').textContent,/模拟创建失败/);assert.equal(received.readOpeningRecentMemory,true);assert.equal(received.inheritRecentMemory,false);
  failCreate=false;await click('创建分线');assert.equal(host.querySelector('[aria-label="增加分线"]'),null);assert.ok(story.loadStorySessions().find(item=>item.branchId==='ui-created').openingRecentMemory);
  await click('增加分线');assert.equal(host.querySelector('[aria-label="增加分线"] input[type="checkbox"]').checked,false);await act(async()=>root.unmount());
  const backup=load('lib/data-management/backup.ts'),archive=await backup.createBackupBlob(['creative']);
  story.updateStorySession(session.id,{openingRecentMemory:undefined});await tick();
  assert.deepEqual((await backup.importBackupBlob(archive.blob,['creative'],{overwrite:true})).errors,[]);
  // Imports take effect after reload; rehydrate a fresh module against the restored database.
  delete require.cache[require.resolve('../lib/story-storage.ts')];const restoredStory=load('lib/story-storage.ts');await restoredStory.hydrateStoryStorage();
  assert.deepEqual(JSON.parse(JSON.stringify(restoredStory.loadStorySessions().find(item=>item.id===session.id).openingRecentMemory)),JSON.parse(JSON.stringify(session.openingRecentMemory)));
  console.log('PASS independent opening memory: per-role snapshots, frozen/backdated/native isolation, no media duplication or automatic memory projection, deleted-source suppression, single/multi Story/Facing prompts, no core/long reads, awaited failure/retry/concurrency, actual Story creation modal and backup.');
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error.stack??error);process.exit(1);});
