// Actual favorites page, orchestration, permissions and model messages. Rasterizer/LLM are simulated.
const {assert,React,act,createRoot,load,tick,mock,path}=require('./helpers/component-test-env.cjs');
const abort=load('lib/abort-utils.ts');mock('lib/abort-utils.ts',{...abort,abortableDelay:async(_ms,signal)=>{abort.throwIfAborted(signal);await new Promise(resolve=>setTimeout(resolve,0));abort.throwIfAborted(signal);}});
global.NodeFilter={SHOW_TEXT:4};window.HTMLElement.prototype.scrollIntoView=function(){};
window.HTMLElement.prototype.getBoundingClientRect=function(){let top=0,height=350;const card=this.closest?.('[data-rp-favorite]');if(card){const index=[...card.parentElement.children].indexOf(card);top=index<2?50+index*100:500;height=80;}return{top,bottom:top+height,left:0,right:390,width:390,height,x:0,y:top};};
for(const key of ['clientWidth','clientHeight'])Object.defineProperty(window.HTMLElement.prototype,key,{get:()=>key==='clientWidth'?390:350,configurable:true});
document.createRange=()=>{let node;return{setStart(value){node=value;},setEnd(){},getBoundingClientRect(){return node.parentElement.getBoundingClientRect();},detach(){}};};
const captures=[];const rasterPath=require.resolve('html2canvas');require.cache[rasterPath]={id:rasterPath,filename:rasterPath,loaded:true,exports:async(root,options)=>{const canvas={width:390,height:350,toDataURL:()=>`data:image/jpeg;base64,${Buffer.from(root.textContent).toString('base64')}`};captures.push({root,options,canvas});return canvas;}};
let calls=[],favorites,navigate=false,hold=false;
mock('lib/chat-engine.ts',{sendLLMStreamRequest:async(...args)=>{
 const content=args[2][1].content;const text=Array.isArray(content)?content.find(item=>item.type==='text').text:content;const data=JSON.parse(text).当前内容;const prompt=args[2][0].content;const kind=prompt.includes('为给出的应用安排')?'desktop':prompt.includes('你刚打开真实收藏')?'favorites':'detail';calls.push({kind,data,content});
 if(kind==='favorites'&&hold)return await new Promise((_resolve,reject)=>args[5].signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
 let response=kind==='desktop'?{order:['favorites']}:kind==='favorites'?{reaction:'先看看这两条',sessions:[favorites[0].id,favorites[1].id,favorites[2].id,'foreign']}:{reaction:'我只回应眼前的内容',steps:data.操作上限?[]:[{target:'favorites:expand'}]};
 if(kind==='favorites'&&navigate)response=data.翻页筛选上限?{sessions:[],steps:[{target:'favorites:tab:images'}]}:{sessions:data.可打开收藏ID,steps:[{target:'favorites:next-page'}]};
 return{content:JSON.stringify(response)};
}});
async function main(){
 await load('lib/kv-db.ts').hydrateKvDb();await load('lib/settings-db.ts').hydrateSettingsDb();await load('lib/chat-storage.ts').hydrateChatStorage();
 const settings=load('lib/settings-storage.ts');settings.saveApiConfigs([{id:'api',name:'mock',provider:'openai',defaultModel:'mock',enableImageRecognition:true}]);const binding=settings.loadBindingConfig();binding.globalDefaults.apiConfigId='api';settings.saveBindingConfig(binding);
 const chars=['a','b','outsider'].map(id=>({id,name:'角色'+id,avatar:'',createdAt:'',updatedAt:''}));load('lib/character-storage.ts').saveCharacters(chars);
 const storage=load('lib/reverse-phone-storage.ts'),scope=storage.reverseScope();await storage.updateReverseSettings(scope,value=>({...value,unified:{...value.unified,modes:{chat:'hidden',shopping:'hidden',browser:'hidden',reading:'hidden',favorites:'open'},chat:{...value.unified.chat,targets:['a','b']}}}));
 const fav=load('lib/favorites-storage.ts'),theme=load('lib/theme-storage.ts'),media=load('lib/media-cache-storage.ts');const mediaId=await theme.saveThemeAssetFromBlob(new Blob(['image'],{type:'image/png'}),'facing_media');
 const image=await fav.addImageFavorite({category:'facing',sourceId:'image',mediaUrl:`theme-asset://${mediaId}`,title:'画面',participantIds:['a','b'],userIdentityId:scope.identityId,chatAccountId:null});
 const text={...image,id:'bundle',kind:'bundle',createdAt:'9999',title:'收藏的聊天',preview:'短摘要',entries:[{id:'entry',role:'assistant',senderName:'角色a',content:'眼前文字'.repeat(60)+'HIDDEN_SENTINEL',createdAt:''},{id:'entry2',role:'user',senderName:'我',content:'UNOPENED_SECOND_ENTRY',createdAt:''}]};await fav.putFavoriteItem(text);
 const hidden={...image,id:'offscreen',createdAt:'0000',title:'OFFSCREEN_SECRET'};await fav.putFavoriteItem(hidden);await fav.putFavoriteItem({...image,id:'foreign',chatAccountId:'alt',title:'ACCOUNT_SECRET'});await fav.putFavoriteItem({...image,id:'identity',userIdentityId:'other',title:'IDENTITY_SECRET'});await fav.putFavoriteItem({...image,id:'unauthorized',participantIds:['outsider'],title:'PERMISSION_SECRET'});
 const helpers=load('lib/reverse-favorites.ts');favorites=await helpers.reverseAllowedFavorites('a',scope);assert.deepEqual(favorites.map(item=>item.id),['bundle',image.id,'offscreen']);
 let latest;const Hook=load('components/checkphone/use-reverse-phone.ts').useReversePhone,Page=load('components/checkphone/reverse-favorites-page.tsx').ReverseFavoritesPage;
 function Harness(){const host=React.useRef(null);latest=Hook(scope,host,'a');return React.createElement('div',{ref:host},latest.screen.app==='favorites'?React.createElement(Page,{scope,characterId:'a',screen:latest.screen,onScreen:latest.setScreen,onBack:()=>latest.setScreen({app:'desktop'})}):React.createElement('button',{'data-rp-target':'app:favorites'},'我的收藏'));}
 const root=createRoot(document.getElementById('root'));await act(async()=>{root.render(React.createElement(Harness));await tick();});let pending;await act(async()=>{pending=latest.start();await tick();});for(let i=0;i<300&&latest.running;i++)await act(async()=>tick());await pending;
 assert.equal(latest.session.status,'completed',latest.error);const list=calls.find(call=>call.kind==='favorites');assert.deepEqual(list.data.可打开收藏ID,['bundle',image.id]);assert.ok(!JSON.stringify(list.data).includes('HIDDEN_SENTINEL'));assert.ok(!JSON.stringify(list.data).includes('OFFSCREEN_SECRET'));const details=calls.filter(call=>call.kind==='detail');assert.equal(details.length,3);assert.ok(!JSON.stringify(details[0].data).includes('HIDDEN_SENTINEL'));assert.ok(JSON.stringify(details[1].data).includes('HIDDEN_SENTINEL'));assert.ok(!JSON.stringify(calls).includes('UNOPENED_SECOND_ENTRY'));assert.ok(!JSON.stringify(calls).match(/ACCOUNT_SECRET|IDENTITY_SECRET|PERMISSION_SECRET/));
 assert.ok(calls.filter(call=>call.kind==='favorites'||call.kind==='detail'&&call.data.图片读取.includes('已附')).every(call=>Array.isArray(call.content)&&call.content.some(part=>part.type==='image_url')));
 assert.ok(captures.length>=2);assert.ok(captures.every(capture=>capture.options.width===390&&capture.options.height===350&&capture.canvas.width===0&&capture.canvas.height===0));assert.ok(latest.session.events.some(event=>event.text.includes('尚未打开详情')));assert.ok(latest.session.events.some(event=>event.text.includes('展开了当前条目')));assert.equal(latest.session.tasks.filter(task=>task.kind==='favorite'&&!task.id.endsWith(':expanded')).length,2);
 const record=JSON.stringify(storage.loadReverseSession(latest.session.id,false));assert.ok(!record.includes('data:image/'),'temporary screenshots are absent from records and tasks');
 async function drive(){let job;await act(async()=>{job=latest.start();await tick();});for(let i=0;i<300&&latest.running;i++)await act(async()=>tick());await job;assert.equal(latest.session.status,'completed',latest.error);}
 const beforeNav=calls.length;navigate=true;await drive();const navigated=calls.slice(beforeNav).filter(call=>call.kind==='favorites');assert.equal(navigated.length,2,'at most one actual page/category navigation');assert.equal(navigated[1].data.翻页筛选上限,0);assert.ok(latest.session.events.some(event=>event.text.includes('切换了收藏分类')));assert.ok(latest.session.tasks.filter(task=>task.kind==='favorite').every(task=>task.favoriteNavigation==='favorites:tab:images'));navigate=false;
 const beforeNoVision=calls.length,captureCount=captures.length;settings.saveApiConfigs([{...settings.loadApiConfigs()[0],enableImageRecognition:false}]);await drive();assert.equal(captures.length,captureCount);assert.ok(calls.slice(beforeNoVision).every(call=>typeof call.content==='string'));assert.ok(calls.slice(beforeNoVision).some(call=>JSON.stringify(call.data).includes('未开启识图')));
 hold=true;const beforeStop=calls.length;let stoppedJob;await act(async()=>{stoppedJob=latest.start();await tick();});for(let i=0;i<100&&!calls.slice(beforeStop).some(call=>call.kind==='favorites');i++)await act(async()=>tick());await act(async()=>{await latest.stop();await stoppedJob;});assert.equal(latest.session.status,'stopped');assert.ok(!latest.session.tasks.some(task=>task.kind==='favorite'));hold=false;
 await storage.updateReverseSettings(scope,value=>({...value,characters:{a:{modes:{favorites:'locked'}}}}));assert.deepEqual(await helpers.reverseAllowedFavorites('a',scope),[]);
 await act(async()=>root.unmount());
 const profile=theme.readThemeProfile();
 theme.writeThemeProfile({...profile,iconSkins:{...profile.iconSkins,favorites:mediaId}});
 const homeRoot=createRoot(document.getElementById('root'));
 const { ReversePhoneApp }=load('components/checkphone/reverse-phone-app.tsx');
 await act(async()=>{homeRoot.render(React.createElement(ReversePhoneApp,{onClose(){},initialCharacterId:'a'}));await tick();});
 const favoritesIcon=document.querySelector('[data-rp-target="app:favorites"]');
 assert.ok(favoritesIcon,'the Favorites icon is present on the actual reverse phone desktop');
 assert.equal(favoritesIcon.querySelector('img'),null,'Favorites has its standard glyph even with a custom desktop skin');
 assert.equal(favoritesIcon.querySelector('span.icon-glyph-box svg.icon-glyph path').getAttribute('d'),require('@mdi/js').mdiBookmark);
 await act(async()=>homeRoot.unmount());
 console.log('PASS reverse real favorites: scope/authorization, current-screen cards only, bounded actual opens/expand, multimodal screenshot messages, temporary raster cleanup, records, one optional category/page change, no-vision fallback, abort and privacy lock.');
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error.stack??error);process.exit(1);});
