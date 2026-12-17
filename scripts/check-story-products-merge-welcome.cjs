// Real React/IndexedDB and normal source files. Only image transport and the countdown clock are controlled.
const {assert,React,act,createRoot,load,tick,mock,props}=require('./helpers/component-test-env.cjs');
async function main(){
  const kv=load('lib/kv-db.ts');await kv.hydrateKvDb();await load('lib/settings-db.ts').hydrateSettingsDb();await load('lib/chat-storage.ts').hydrateChatStorage();
  const story=load('lib/story-storage.ts');await story.hydrateStoryStorage();
  const chars=['a','b'].map(id=>({id,name:'角色'+id,avatar:'',createdAt:'',updatedAt:''}));load('lib/character-storage.ts').saveCharacters(chars);
  const mainSession=await story.createStorySessionWithOpeningMemory('a',{});
  const branch=await story.createStorySessionWithOpeningMemory('a',{branchId:'b1',branchName:'分线一',inheritRecentMemory:true});
  const independent=await story.createStorySessionWithOpeningMemory('a',{branchId:'independent',independentStory:true});
  const put=(sessionId,rawContent,role='assistant')=>story.pushStoryMessage({sessionId,role,rawContent,storySummary:rawContent});
  put(branch.id,'第一条分线内容');put(independent.id,'独立内容');await tick();
  assert.deepEqual(story.pendingStoryBranchIds(story.loadStorySessionsForOwner('single','a')),[branch.id]);
  await assert.rejects(story.mergeStoryBranchesIntoMain('single','a',[independent.id]),/普通分线/);
  const {IDBObjectStore}=require('fake-indexeddb'),originalPut=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,...args){if(this.transaction.db.name==='AiPhoneStoryDB'&&this.name==='messages'&&value.mergeOrigin)throw Error('模拟主线写入失败');return originalPut.call(this,value,...args);};
  await assert.rejects(story.mergeStoryBranchesIntoMain('single','a',[branch.id],true),/模拟主线写入失败/);IDBObjectStore.prototype.put=originalPut;
  assert.ok(story.loadStorySessions().some(session=>session.id===branch.id));assert.equal(story.loadStoryMessages(mainSession.id).length,0);
  let result=await story.mergeStoryBranchesIntoMain('single','a',[branch.id],false);assert.equal(result.copiedMessageCount,1);assert.equal(story.loadStoryMessages(mainSession.id)[0].rawContent,'第一条分线内容');
  assert.equal((await story.mergeStoryBranchesIntoMain('single','a',[branch.id],false)).copiedMessageCount,0);
  put(branch.id,'保留分线后来新增');await tick();result=await story.mergeStoryBranchesIntoMain('single','a',[branch.id],true);assert.equal(result.copiedMessageCount,1);assert.ok(!story.loadStorySessions().some(session=>session.id===branch.id));assert.equal(story.loadStoryMessages(mainSession.id).length,2);
  assert.ok(story.loadStorySessions().some(session=>session.id===independent.id));
  const legacy=await story.createStorySessionWithOpeningMemory('a',{branchId:'legacy-retained',inheritRecentMemory:true});
  put(legacy.id,'旧版已经合入的内容');await tick();story.updateStorySession(legacy.id,{mergedIntoMainAt:new Date(Date.now()+1).toISOString(),mergedIntoMainSessionId:mainSession.id});await tick();
  assert.ok(!story.loadStoryProjectionEntries('a',{includeUnmemorized:true}).some(entry=>entry.content.includes('旧版已经合入的内容')),'legacy copies do not re-enter role memory after upgrading');
  put(legacy.id,'旧版分线新内容一');await tick();assert.equal(story.loadStoryProjectionEntries('a',{includeUnmemorized:true}).filter(entry=>entry.content.includes('旧版分线新内容一')).length,1,'new retained-branch messages enter memory before merging');
  assert.equal((await story.mergeStoryBranchesIntoMain('single','a',[legacy.id],false)).copiedMessageCount,1);
  put(legacy.id,'旧版分线新内容二');await tick();assert.equal((await story.mergeStoryBranchesIntoMain('single','a',[legacy.id],false)).copiedMessageCount,1,'legacy messages stay excluded on later incremental merges');
  const projection=story.loadStoryProjectionEntries('a',{includeUnmemorized:true});
  assert.ok(!projection.some(entry=>entry.content.includes('旧版已经合入的内容')));
  for(const text of ['旧版分线新内容一','旧版分线新内容二'])assert.equal(projection.filter(entry=>entry.content.includes(text)).length,1,'merged messages project once');
  // Real illustration hook retains each successful generation, including replacements of the same version.
  const media=load('lib/media-cache-storage.ts'),products=load('lib/generated-image-products.ts');let generated=0;
  const illustrationModule=load('lib/story-illustration.ts');mock('lib/story-illustration.ts',{...illustrationModule,generateStoryIllustrationImage:async()=>media.storeMediaBlob(new Blob(['image-'+(++generated)],{type:'image/png'}),'image/png','image')});
  const imageBranch=await story.createStorySessionWithOpeningMemory('a',{branchId:'pictures',branchName:'图片分线'});
  let imageMessage=put(imageBranch.id,'这段有图片');await tick();
  const host=document.getElementById('root');let root=createRoot(host),actions;
  const useImages=load('components/story/use-story-illustrations.ts').useStoryIllustrations;
  function Harness(){actions=useImages(()=>{});return null;}
  await act(async()=>root.render(React.createElement(Harness)));
  const details={description:'画面描述',characterId:'a',useCharacterReference:false,useUserReference:false};
  await act(async()=>actions.regenerate(imageMessage,details));await act(async()=>actions.regenerate(story.loadStoryMessages(imageBranch.id)[0],details));
  assert.equal(products.loadImageProducts().length,2);
  await tick();await story.mergeStoryBranchesIntoMain('single','a',[imageBranch.id],false);await products.collectStoryImageProducts();assert.equal(products.loadImageProducts().length,2,'merging a transcript does not duplicate its gallery images');
  const retained=products.loadImageProducts()[0];await media.deleteMediaRef(retained.mediaRef);assert.ok((await media.loadMediaBlob(retained.mediaRef)).blob.size,'gallery protects original media from source cleanup');
  await story.deleteStorySessionsPersisted([imageBranch.id]);assert.equal(products.loadImageProducts().length,2,'deleting a story retains its gallery');
  const group=story.createStoryGroup(['a','b'],'周末小队');
  const groupMain=await story.createStorySessionWithOpeningMemory('a',{ownerType:'group',ownerId:group.id,participantIds:['a','b']});
  const mainImageMessage=put(mainSession.id,'单人主线');
  const groupImageMessage=put(groupMain.id,'组内主线');
  await tick();
  await act(async()=>actions.regenerate(mainImageMessage,details));
  await act(async()=>actions.regenerate(groupImageMessage,details));
  await act(async()=>root.unmount());root=createRoot(host);
  const Gallery=load('components/story/story-products.tsx').StoryProducts;
  await act(async()=>{root.render(React.createElement(Gallery,{initialCharacterId:'a',characters:chars,groups:[group],onBack(){}}));await tick();});
  assert.equal(host.querySelectorAll('.story-products-grid article').length,4);
  assert.match(host.textContent,/分线「图片分线」/,'archived products keep their original branch label');
  assert.match(host.textContent,/单人 · 主线剧情/);
  assert.match(host.textContent,/周末小队 · 主线剧情/);
  const groupFilter=[...host.querySelectorAll('.story-products-filters button')].find(button=>button.textContent==='多人组');
  await act(async()=>groupFilter.click());
  assert.equal(host.querySelectorAll('.story-products-grid article').length,1);
  const characterPicker=host.querySelector('select[aria-label="查看角色的生图成品"]');
  await act(async()=>props(characterPicker).onChange({target:{value:'b'}}));
  assert.equal(host.querySelectorAll('.story-products-grid article').length,1,'another group participant sees the same group product');
  assert.match(host.textContent,/周末小队 · 主线剧情/);
  const open=host.querySelector('.story-product-open');await act(async()=>open.click());
  assert.ok(host.querySelector('[aria-label="剧情成品原图"]'));await act(async()=>root.unmount());

  // The actual settings page gates the expandable control and saves the entire image configuration.
  const Settings=load('components/story/story-settings-page.tsx').StorySettingsPage;
  const illustration={enabled:true,interval:3,placement:'middle',descriptionPrompt:'画面描述词',extraPrompt:'生图词',referenceMode:'depicted',includeUserReference:true,skipNsfw:true};
  const settingsProps={characters:chars,groups:[group],activeCharacterId:'a',activeGroupId:group.id,ownerSessions:[groupMain],activeSessionId:groupMain.id,
    userName:'用户',uiPrefs:{},settings:{},globalSettings:{...story.loadStoryGlobalSettings(),illustration},schemeRepo:story.loadStorySchemeRepository(),
    boundPreset:null,foldTags:'',contextExcludedTags:'',customCSS:'',
    onSettingsChange(){},onUiPrefsChange(){},onTagsChange(){},onCustomCSSChange(){}};
  let applied;
  settingsProps.onGlobalSettingsChange=value=>{applied=value;};
  root=createRoot(host);await act(async()=>root.render(React.createElement(Settings,settingsProps)));
  const referenceTrigger=host.querySelector('.story-image-reference-trigger');
  assert.ok(referenceTrigger);assert.equal(referenceTrigger.getAttribute('aria-expanded'),'false');
  await act(async()=>referenceTrigger.click());assert.equal(referenceTrigger.getAttribute('aria-expanded'),'true');
  const textOption=[...host.querySelectorAll('.story-image-reference-options button')].find(button=>button.textContent==='纯文字生图');
  await act(async()=>textOption.click());assert.equal(applied.illustration.referenceMode,'text');
  assert.equal(referenceTrigger.getAttribute('aria-expanded'),'false');
  window.prompt=()=> '生图预设';
  const savePreset=[...host.querySelectorAll('button')].find(button=>button.textContent==='保存并命名');
  await act(async()=>savePreset.click());
  assert.deepEqual(story.loadStorySettingsPresets()[0].globalSettings.illustration,illustration);
  await act(async()=>root.render(React.createElement(Settings,{...settingsProps,activeGroupId:'',ownerSessions:[mainSession],activeSessionId:mainSession.id,
    globalSettings:{...settingsProps.globalSettings,illustration:{enabled:false}}})));
  assert.equal(host.querySelector('.story-image-reference-trigger'),null);
  const applyPreset=[...host.querySelectorAll('button')].find(button=>button.textContent==='应用');
  await act(async()=>applyPreset.click());assert.deepEqual(applied.illustration,illustration);
  await act(async()=>root.render(React.createElement(Settings,{...settingsProps,activeGroupId:'',ownerSessions:[mainSession],activeSessionId:mainSession.id})));
  assert.equal(host.querySelector('.story-image-reference-trigger'),null);assert.match(host.textContent,/暂无可用角色参考图/);
  assert.ok(![...host.querySelectorAll('.story-pagination-summary button')].some(button=>button.textContent.includes('删除分线')));
  await act(async()=>root.unmount());

  // Simulate a launcher gesture against measured bounds and confirm persistence on remount.
  const Launcher=load('components/story/story-floating-phone-button.tsx').StoryFloatingPhoneButton;
  let opened=0;
  const hostRef={current:{getBoundingClientRect:()=>({left:0,top:0,width:320,height:600})}};
  const launcher=React.createElement(Launcher,{hostRef,onOpen:()=>opened++},'小手机');
  root=createRoot(host);await act(async()=>root.render(launcher));
  const launcherButton=host.querySelector('button');
  launcherButton.getBoundingClientRect=()=>({left:260,top:450,width:44,height:44});
  launcherButton.setPointerCapture=()=>{};
  const pointer={currentTarget:launcherButton,clientX:270,clientY:460,pointerId:1,isPrimary:true,button:0,stopPropagation(){}};
  await act(async()=>{props(launcherButton).onPointerDown(pointer);props(launcherButton).onPointerMove({...pointer,clientX:500,clientY:900});props(launcherButton).onPointerUp(pointer);});
  props(launcherButton).onClick({detail:1,stopPropagation(){}});
  assert.equal(opened,0);assert.equal(launcherButton.style.left,'100%');assert.equal(launcherButton.style.top,'100%');
  await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(launcher));
  const restoredButton=host.querySelector('button');assert.equal(restoredButton.style.left,'100%');
  await act(async()=>restoredButton.click());assert.equal(opened,1);
  await act(async()=>root.unmount());
  // The actual pagination settings open a confirmation immediately and keep it open on failure.
  const extra=await story.createStorySessionWithOpeningMemory('a',{branchId:'ui-merge',inheritRecentMemory:true});put(extra.id,'UI合并内容');await tick();
  const Manager=load('components/story/story-pagination-manager.tsx').StoryPaginationManager;let calls=0,removeSources;
  const managerProps={characters:chars,activeCharacterId:'a',activeGroupId:'',groups:[],sessions:story.loadStorySessionsForOwner('single','a'),activeSessionId:mainSession.id,userName:'用户',
    onCharacterChange(){},onGroupSelect(){},onGroupCreate(){},onGroupRename(){},onGroupDelete(){},onSessionSelect(){},onBranchCreate(){},onBranchDelete(){},onSessionUpdate(){},onExportSession(){},onExportSessions(){},onExportAll(){},
    async onMergeBranches(ids,remove){calls++;removeSources=remove;if(calls===1)throw Error('模拟合并失败');await story.mergeStoryBranchesIntoMain('single','a',ids,remove);}};
  root=createRoot(host);await act(async()=>root.render(React.createElement(Manager,managerProps)));
  async function click(text){const button=[...host.querySelectorAll('button')].find(node=>node.textContent.includes(text));assert.ok(button,text);await act(async()=>{button.click();for(let i=0;i<3;i++)await tick();});}
  await click('一键合并全部待合并分线到主线');assert.ok(host.querySelector('[aria-label="合并分线到主线"]'));assert.equal(host.querySelector('[aria-label="合并分线到主线"] input').checked,true);
  await click('合并并删除原分线');assert.match(host.querySelector('[role="alert"]').textContent,/模拟合并失败/);await click('合并并删除原分线');assert.equal(removeSources,true);assert.equal(host.querySelector('[aria-label="合并分线到主线"]'),null);await act(async()=>root.unmount());
  // Ten seconds of visible time; hidden tabs do not consume the reading countdown.
  const Welcome=load('components/update-welcome-announcement.tsx'),now=Date.now,oldInterval=window.setInterval,oldClear=window.clearInterval;
  let time=now(),timer,done=0;Date.now=()=>time;window.setInterval=callback=>{timer=callback;return 999;};window.clearInterval=()=>{};
  Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});
  const onDone=()=>done++;root=createRoot(host);await act(async()=>root.render(React.createElement(Welcome.UpdateWelcomeAnnouncement,{onDone})));
  assert.match(host.textContent,/世界地图/);assert.match(host.textContent,/反查岗/);assert.match(host.textContent,/图片专项备份/);assert.equal(host.querySelectorAll('details, summary').length,0);assert.ok(host.querySelector('footer button').disabled);
  await act(async()=>{time+=9000;timer();});assert.match(host.querySelector('footer button').textContent,/1 秒/);
  Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));
  await act(async()=>{time+=60000;timer();});assert.ok(host.querySelector('footer button').disabled);
  Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});document.dispatchEvent(new Event('visibilitychange'));await act(async()=>{time+=1000;timer();});assert.equal(host.querySelector('footer button').disabled,false);
  const update=kv.kvUpdatePersisted;kv.kvUpdatePersisted=async()=>{throw Error('失败');};await act(async()=>{host.querySelector('footer button').click();await tick();});assert.ok(host.querySelector('[role="alert"]'));assert.equal(done,0);
  kv.kvUpdatePersisted=update;await act(async()=>{host.querySelector('footer button').click();await tick();});assert.equal(done,1);assert.equal(kv.kvGet(Welcome.UPDATE_WELCOME_KEY),'acknowledged');await act(async()=>root.unmount());
  root=createRoot(host);await act(async()=>root.render(React.createElement(Welcome.UpdateWelcomeAnnouncement,{onDone})));assert.equal(host.querySelector('[role="dialog"]'),null);assert.equal(done,2);await act(async()=>root.unmount());
  Date.now=now;window.setInterval=oldInterval;window.clearInterval=oldClear;
  console.log('PASS Story products/merge/welcome: independent scope exclusion, atomic failed write rollback, repeat/incremental merge, post-commit source deletion, real generation retention and media protection, double-column gallery, actual one-click confirmation/retry and ten visible seconds/ack failure/reopen persistence.');
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error.stack??error);process.exit(1);});
