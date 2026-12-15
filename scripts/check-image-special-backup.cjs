// Real app storage, media, ZIPs and reference restoration. No generated/paid network requests.
const {assert,load,tick}=require('./helpers/component-test-env.cjs');
async function main(){
  const kv=load('lib/kv-db.ts');await kv.hydrateKvDb();await load('lib/settings-db.ts').hydrateSettingsDb();
  const story=load('lib/story-storage.ts');await story.hydrateStoryStorage();const chat=load('lib/chat-storage.ts');await chat.hydrateChatStorage();
  const moments=load('lib/moments-storage.ts');await moments.hydrateMomentsStorage();
  load('lib/character-storage.ts').saveCharacters([{id:'a',name:'角色A',avatar:'data:image/png;base64,YXZhdGFy',createdAt:'',updatedAt:''}]);
  const media=load('lib/media-cache-storage.ts'),theme=load('lib/theme-storage.ts'),native=load('lib/image-backup-records.ts');
  const images=load('lib/image-backup.ts'),backup=load('lib/data-management/backup.ts'),products=load('lib/generated-image-products.ts');
  const shared=new Blob(['shared original PNG bytes'],{type:'image/png'}),inline='data:image/png;base64,'+Buffer.from('inline PNG image').toString('base64');
  const ref=await media.storeMediaBlob(shared,'image/png','image');
  const oldRef=await media.storeMediaBlob(new Blob(['old picture'],{type:'image/png'}),'image/png','image');
  const voice=await media.storeMediaBlob(new Blob(['audio bytes'],{type:'audio/mpeg'}),'audio/mpeg','audio');
  const avatar=await media.storeMediaBlob(new Blob(['resident avatar bytes'],{type:'image/png'}),'image/png','image');
  await load('lib/facing-storage.ts').saveFacingSettings('a',{autoVisual:{referenceMediaRef:avatar}});
  const s=await story.createStorySessionWithOpeningMemory('a',{branchId:'pic',inheritRecentMemory:true});
  const message=story.pushStoryMessage({sessionId:s.id,role:'assistant',rawContent:'剧情正文与图片描述',illustration:{state:'ready',mediaRef:ref,details:{description:'原图描述',characterId:'a',useCharacterReference:false,useUserReference:false}}});
  await products.collectStoryImageProducts();
  const f=load('lib/facing-storage.ts');const face=await f.saveFacingAsset({id:'cg-one',name:'面对面CG',characterId:'a',category:'scene',use:'scene',generated:true,description:'描述',durationMs:0,createdAt:new Date().toISOString()},shared,'image/png');
  const dwelling=load('lib/dwelling-storage.ts');await dwelling.saveDwellingLayout('a',{rooms:[{id:'room',name:'房间',description:'房间描述',furniture:[],imageAssetId:ref}]});
  const session=chat.createOrGetSession('a');const cm=chat.pushChatMessage({sessionId:session.id,role:'assistant',content:'聊天图片描述',mediaType:'image',mediaUrl:ref});
  const im=chat.pushChatMessage({sessionId:session.id,role:'user',content:'上传图片',mediaType:'image',mediaUrl:inline});
  const old=chat.pushChatMessage({sessionId:session.id,role:'assistant',content:'二十天前图片描述',mediaType:'image',mediaUrl:oldRef});
  moments.addMomentPost({authorType:'user',authorId:'user',content:'朋友圈文字',photoUrl:ref,visibility:[]});
  await tick();await tick();
  await native.updateImageRecord('AiPhoneChatDB','messages',old.id,current=>({...current,createdAt:new Date(Date.now()-20*86400000).toISOString()}));
  await theme.writeThemeAssetRecords([{id:'wallpaper',type:'wallpaper',mimeType:'image/png',dataUrl:'data:image/png;base64,'+Buffer.from('wallpaper bytes').toString('base64'),updatedAt:new Date().toISOString()}]);
  const selection={...images.DEFAULT_IMAGE_SELECTION,days:7};
  const scan=await images.scanImageBackup(selection);assert.equal(scan.count,2,'shared originals deduplicate across all four modules');
  assert.deepEqual(scan.modules,{favorites:0,facing:1,story:1,dwelling:1,chat:2});assert.equal(scan.missing,0);
  assert.ok(!scan.package.images.some(image=>image.mimeType.startsWith('audio/')));
  assert.equal((await images.scanImageBackup({...selection,days:15})).count,2);assert.equal((await images.scanImageBackup({...selection,days:undefined})).count,3);
  const archive=await images.createImageBackup(selection),JSZip=require('jszip'),zip=await JSZip.loadAsync(archive.blob);
  assert.equal(Object.keys(zip.files).filter(name=>/^media\/.*\.bin$/.test(name)).length,2);
  const normal=await backup.createBackupBlob(['chat','social','creative','desktop','characters'],{separateContentImages:true,excludeMedia:false});
  const combined=await backup.createBackupBlob(['chat','social','creative','desktop','characters'],{separateContentImages:true,excludeMedia:false,imagePackage:selection});
  assert.equal(combined.manifest.imagePackage,true);const combinedZip=await JSZip.loadAsync(combined.blob);assert.ok(combinedZip.file('image-manifest.json'));
  assert.deepEqual((await backup.importBackupBlob(normal.blob,undefined,{overwrite:true})).errors,[]);
  assert.equal((await media.loadMediaBlob(ref)).blob.size,shared.size,'a placeholder must not erase an existing original');
  assert.ok(await theme.getThemeAssetDataUrl(face.mediaId));
  // Simulate restoring the base on a device with no original bytes.
  await native.updateImageRecord('AiPhoneMediaCacheDB','entries',ref.slice(14),()=>null);
  await native.updateImageRecord('ai_phone_theme_db_v1','assets',face.mediaId,()=>null);
  await native.updateImageRecord('AiPhoneChatDB','messages',im.id,()=>null);
  await backup.importBackupBlob(normal.blob,undefined,{overwrite:true});
  assert.equal((await media.loadMediaBlob(ref)).blob.size,0,'ordinary backup leaves the reference while omitting content image bytes');
  assert.equal(await theme.getThemeAssetDataUrl(face.mediaId),'');
  assert.ok((await media.loadMediaBlob(voice)).blob.size,'ordinary backup still includes configured audio');
  assert.ok(await theme.getThemeAssetDataUrl('wallpaper'),'wallpapers are resident assets');
  const rawChat=(await native.readImageRecords('AiPhoneChatDB','messages')).find(row=>row.key===im.id).value;
  assert.equal(rawChat.mediaUrl,'','a missing inline image is not sent as a fake image URL');
  assert.ok(rawChat.imageBackupRefs.mediaUrl.startsWith('image-backup://'),'inline images retain a stable supplementary locator in metadata');
  const restored=await images.importImageBackup(archive.blob);assert.deepEqual(restored.errors,[]);assert.equal(restored.restored,2);assert.equal(restored.pending,0);
  assert.equal((await media.loadMediaBlob(ref)).blob.size,shared.size);assert.ok(await theme.getThemeAssetDataUrl(face.mediaId));
  assert.equal(chat.loadChatMessages(session.id).find(item=>item.id===im.id).mediaUrl,inline,'restoration updates the running chat cache');
  assert.equal(story.loadStoryMessages(s.id).find(item=>item.id===message.id).rawContent,'剧情正文与图片描述');
  assert.equal((await images.importImageBackup(archive.blob)).restored,0,'reimport does not duplicate media or messages');
  // A user-replaced image must not be overwritten by an old supplementary file.
  const replacement=await media.storeMediaBlob(new Blob(['replacement'],{type:'image/png'}),'image/png','image');
  await native.updateImageRecord('AiPhoneChatDB','messages',cm.id,current=>({...current,mediaUrl:replacement}));
  await images.importImageBackup(archive.blob);
  assert.equal((await native.readImageRecords('AiPhoneChatDB','messages')).find(row=>row.key===cm.id).value.mediaUrl,replacement);
  // Images imported before their parent records are retained durably and retried after a normal import.
  const unique=await media.storeMediaBlob(new Blob(['orphan original'],{type:'image/png'}),'image/png','image');
  const orphan={id:'orphan',sessionId:session.id,role:'assistant',content:'只有这条消息引用的图',mediaType:'image',mediaUrl:unique,createdAt:new Date().toISOString()};
  await native.updateImageRecord('AiPhoneChatDB','messages',orphan.id,()=>orphan);
  const orphanArchive=await images.createImageBackup({modules:['chat'],chat:true,moments:false});
  await native.updateImageRecord('AiPhoneChatDB','messages',orphan.id,()=>null);
  const pending=await images.importImageBackup(orphanArchive.blob);assert.equal(pending.pending,1);assert.equal((await native.readImageRecords(images.IMAGE_RESTORE_DB,'pending')).length,1);
  const pendingScan=await images.scanImageBackup({modules:['chat'],chat:true,moments:false});assert.ok(pendingScan.package.images.some(image=>image.bindings.some(binding=>binding.target.key===orphan.id)),'unmatched pictures remain exportable');
  await native.updateImageRecord('AiPhoneChatDB','messages',orphan.id,()=>({...orphan,mediaUrl:undefined}));
  const retried=await images.retryPendingImageImports();assert.deepEqual(retried.errors,[]);assert.equal(retried.restored,1);
  assert.equal((await native.readImageRecords(images.IMAGE_RESTORE_DB,'pending')).length,0);
  // Manifest validation and hash checks happen before any associated image write.
  const bad=await JSZip.loadAsync(archive.blob),manifest=JSON.parse(await bad.file('image-manifest.json').async('string'));
  bad.file('media/'+manifest.images[0].hash+'.bin',new Blob(['corrupt'],{type:'image/png'}));
  const damaged=await images.importImageBackup(await backup.generateZipBlob(bad));assert.ok(damaged.errors.length);
  manifest.images[0].bindings[0].path=['__proto__','mediaUrl'];bad.file('image-manifest.json',JSON.stringify(manifest));
  await assert.rejects(images.importImageBackup(await backup.generateZipBlob(bad)),/结构不正确/);assert.equal({}.mediaUrl,undefined);
  assert.deepEqual((await backup.importBackupBlob(combined.blob,undefined,{overwrite:true})).errors,[]);
  assert.ok((await media.loadMediaBlob(ref)).blob.size,'a combined backup restores images automatically');
  // Even the old exclude-media option keeps resident theme assets in the new export.
  const light=await backup.createBackupBlob(['chat','desktop','characters'],{excludeMedia:true,separateContentImages:true});
  assert.deepEqual((await backup.importBackupBlob(light.blob,undefined,{overwrite:true})).errors,[]);assert.ok(await theme.getThemeAssetDataUrl('wallpaper'));
  assert.ok((await media.loadMediaBlob(avatar)).blob.size,'resident reference images survive the ordinary multimedia exclusion');
  console.log('PASS image supplementary backup: real four-module scan, original-byte/hash dedup, 3/7/15-day/all scopes, audio/resident retention, inline locator, standalone/combined ZIP restore, cache update, replacement protection, durable unmatched retry, corruption/prototype rejection and legacy backup compatibility.');
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error.stack??error);process.exit(1);});
