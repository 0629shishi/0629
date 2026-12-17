// Actual planner, reference resolver and image service; image/text transports are mocked.
const { assert, load, mock } = require('./helpers/component-test-env.cjs');
let textCalls=0,reply;
mock('lib/chat-engine.ts',{sendLLMRequest:async()=>{textCalls++;return JSON.stringify(reply);}});
const canvasLabels=[];
const create=document.createElement.bind(document);
document.createElement=function(tag,...args){const node=create(tag,...args);if(tag==='canvas'){node.getContext=()=>({fillRect(){},drawImage(){},fillText(text){canvasLabels.push(text);}});node.toDataURL=()=>`data:image/png;base64,${Buffer.from('reference board').toString('base64')}`;}return node;};
async function rows(name,store){return new Promise((resolve,reject)=>{const request=indexedDB.open(name);request.onsuccess=()=>{const db=request.result;if(!db.objectStoreNames.contains(store)){db.close();return resolve([]);}const r=db.transaction(store).objectStore(store).getAll();r.onsuccess=()=>{db.close();resolve(r.result);};r.onerror=()=>reject(r.error);};request.onerror=()=>reject(request.error);});}
async function main(){
 const kv=load('lib/kv-db.ts');await kv.hydrateKvDb();await load('lib/settings-db.ts').hydrateSettingsDb();await load('lib/chat-storage.ts').hydrateChatStorage();
 const settings=load('lib/settings-storage.ts');const chars=['a','b','c'].map(id=>({id,name:'角色'+id,avatar:'',persona:'设定'+id,createdAt:'',updatedAt:''}));load('lib/character-storage.ts').saveCharacters(chars);
 settings.saveApiConfigs([{id:'text',provider:'openai',name:'mock',defaultModel:'mock'}]);const binding=settings.loadBindingConfig();binding.globalDefaults.apiConfigId='text';settings.saveBindingConfig(binding);
 const theme=load('lib/theme-storage.ts');const refs={};for(const char of chars){const id=await theme.saveThemeAssetFromBlob(new Blob([char.id],{type:'image/png'}),'facing_media');refs[char.id]={assetId:id,enabled:true,updatedAt:1,featurePrompt:'MUST_NOT_ADD_UNPICTURED_'+char.id};}
 settings.saveImageGenerationSettings({...settings.loadImageGenerationSettings(),enabled:true,provider:'openai',requestMode:'direct',baseUrl:'https://image.invalid/v1',apiKey:'fake',model:'mock',openaiPresets:[],activeOpenAiPresetId:undefined,characterReferences:refs});
 const references=load('lib/depicted-image-references.ts'),story=load('lib/story-illustration.ts'),f=load('lib/facing-storage.ts'),engine=load('lib/facing-engine.ts');
 assert.deepEqual(references.validateDepictedCharacters(['a','a','b'],['a','b','c']),['a','b']);assert.throws(()=>references.validateDepictedCharacters(['outsider'],['a']),/对话以外/);
 const refsAB=await references.depictedImageReferences({appId:'story',leadId:'a',participantIds:['a','b','c'],depictedCharacterIds:['b','a']});assert.equal(refsAB.length,2);assert.match(refsAB[0].label,/角色b/);assert.match(refsAB[1].label,/角色a/);assert.equal((await references.depictedImageReferences({appId:'story',leadId:'a',participantIds:['a','b','c'],depictedCharacterIds:[]})).length,0);
 const options={enabled:true,referenceMode:'depicted',includeUserReference:true};const raw=ids=>`正文<story_illustration>${JSON.stringify({draw:true,description:ids.length?'A与B同框，C不在画面':'空荡的房间',character_id:'a',depicted_character_ids:ids,user_visible:false})}</story_illustration>`;
 const plan=story.readStoryIllustration(raw(['a','b']),options,'a',['b','c']);assert.deepEqual(plan.details.depictedCharacterIds,['a','b']);assert.equal(plan.details.referenceMode,'depicted');assert.equal(plan.details.useUserReference,false);
 const textPlan=story.readStoryIllustration(raw(['a']),{...options,referenceMode:'text'},'a',['b','c']);assert.equal(textPlan.details.referenceMode,'text');
 const requests=[];global.fetch=async(url,opts)=>{if(String(url).startsWith('data:'))return new Response(Buffer.from(String(url).split(',')[1],'base64'),{headers:{'Content-Type':'image/png'}});assert.match(String(url),/^https:\/\/image\.invalid\//);requests.push({url,opts});return new Response(JSON.stringify({data:[{b64_json:Buffer.from('GENERATED ORIGINAL').toString('base64')}]}),{headers:{'Content-Type':'application/json'}});};
 await story.generateStoryIllustrationImage('a',plan.details,'',new AbortController().signal);assert.equal(requests.length,1);assert.match(String(requests[0].url),/edits$/);assert.ok(canvasLabels.some(label=>label.includes('角色a')));assert.ok(canvasLabels.some(label=>label.includes('角色b')));assert.ok(!canvasLabels.some(label=>label.includes('角色c')));
 assert.ok(!requests[0].opts.body.get('prompt').includes('MUST_NOT_ADD_UNPICTURED_c'));
 const empty=story.readStoryIllustration(raw([]),options,'a',['b','c']);await story.generateStoryIllustrationImage('a',empty.details,'',new AbortController().signal);assert.match(String(requests.at(-1).url),/generations$/);
 // Single-story generation follows its own reference, even when the multiplayer preference is text.
 const single = story.readStoryIllustration(raw(['a']), {...options,referenceMode:'text'}, 'a', ['a'], 'single');
 assert.equal(single.details.referenceMode, undefined);
 assert.equal(single.details.useCharacterReference, true);
 await story.generateStoryIllustrationImage('a',single.details,'',new AbortController().signal);
 assert.match(String(requests.at(-1).url),/edits$/);
 const noReference = story.readStoryIllustration(raw(['z']),options,'z',['z'],'single');
 assert.equal(noReference.details.useCharacterReference,false);
 await story.generateStoryIllustrationImage('z',noReference.details,'',new AbortController().signal);
 assert.match(String(requests.at(-1).url),/generations$/);
 const stale = story.readStoryIllustration(raw(['c']),options,'c',['c'],'single');
 assert.equal(stale.details.useCharacterReference,true);
 await theme.deleteThemeAsset(refs.c.assetId);
 await story.generateStoryIllustrationImage('c',stale.details,'',new AbortController().signal);
 assert.match(String(requests.at(-1).url),/generations$/);
 let meeting={...f.createFacingMeeting('a',null,'independent'),participantIds:['a','b','c'],turns:[{id:'u',role:'user',kind:'text',text:'你好',sceneName:'公园',at:''}]};reply={replies:chars.map(char=>({speaker_id:char.id,dialogue:'好'})),image_description:'只有B的侧脸',image_character_ids:['b'],image_user_visible:false,image_rating:'safe'};
 const response=await engine.generateFacingReply({character:chars[0],meeting,settings:{memory:false},scene:'公园',scenes:[],illustrate:true,signal:new AbortController().signal});assert.equal(textCalls,1);assert.deepEqual(response.replies.at(-1).depictedCharacterIds,['b']);const version=f.facingReplyVersion({...meeting.turns[0],role:'assistant',depictedCharacterIds:['b'],userVisible:false});assert.deepEqual(version.depictedCharacterIds,['b']);
 const renderer=load('lib/facing-scene-generation.ts');const before=(await rows('AiPhoneMediaCacheDB','entries')).length;const image=await renderer.renderFacingVisual({description:'只有B的侧脸',location:'公园',name:'CG',mode:'replacement',participantIds:['a','b','c'],depictedCharacterIds:['b']},undefined,chars[0],{},new AbortController().signal);assert.equal(image.mediaRef,'');assert.equal((await rows('AiPhoneMediaCacheDB','entries')).length,before,'facing must not first store a redundant media-cache blob');const saved=await f.saveFacingAsset({id:'cg',characterId:'a',name:'CG',category:'portrait',use:'reaction',durationMs:1,generated:true,participantIds:['a','b','c']},image.blob,image.mimeType);assert.ok(await theme.getThemeAssetDataUrl(saved.mediaId));
 const live=await f.saveFacingMeetingStart({...meeting,turns:[meeting.turns[0],{...meeting.turns[0],id:'b-reply',speakerId:'b',role:'assistant',kind:'reply',text:'好'}]}, {sceneName:'公园'});const applied=await f.applyFacingVisual(live.id,live.turns.at(-1),'cg-job','公园',saved,'replacement');assert.equal(applied.visual.assetId,'cg','shared CG may belong to lead while another member spoke last');
 await assert.rejects(references.depictedImageReferences({appId:'story',leadId:'a',participantIds:['a','b','c'],depictedCharacterIds:['c']}),/角色c.*缺少/);await assert.rejects(references.depictedImageReferences({appId:'story',leadId:'a',participantIds:['a'],depictedCharacterIds:[],userVisible:true,includeUser:true}),/用户.*缺少/);
 settings.saveUserIdentities([{id:'user',name:'当前用户',avatarUrl:''}]);settings.saveImageGenerationSettings({...settings.loadImageGenerationSettings(),userReferences:{user:{assetId:refs.a.assetId,enabled:true,updatedAt:1}}});
 assert.equal((await references.depictedImageReferences({appId:'story',leadId:'a',participantIds:['a'],depictedCharacterIds:[],includeUser:true,userVisible:false})).length,0,'first-person camera does not add user reference');
 assert.equal((await references.depictedImageReferences({appId:'story',leadId:'a',participantIds:['a'],depictedCharacterIds:[],includeUser:true,userVisible:true})).length,1,'visible user uses its own bound reference');
 const OldImage=global.Image;global.Image=class {set src(value){queueMicrotask(()=>this.onerror?.());}};await assert.rejects(references.depictedImageReferences({appId:'story',leadId:'a',participantIds:['a'],depictedCharacterIds:['a']}),/无法读取/);global.Image=OldImage;
 const real=load('lib/image-generation-service.ts');await assert.rejects(real.generateImageFromConfiguredApi({description:'too many',settings:settings.loadImageGenerationSettings(),explicitReferenceImages:Array.from({length:13},()=>refsAB[0])}),/超过12张/);
await assert.rejects(real.generateImageFromConfiguredApi({description:'test',settings:{...settings.loadImageGenerationSettings(),provider:'novelai'},explicitReferenceImages:refsAB}),/改选文字/);
 console.log('PASS depicted-only A/B/empty/user/invalid/missing/provider cases, labeled exact reference board, one narrative request, version roster, multiplayer CG apply and one-write original persistence.');
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error.stack??error);process.exit(1);});
