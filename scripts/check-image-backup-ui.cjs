// Real scan/export/import UI and ZIPs. The download handoff is observed without saving files.
const {assert,React,act,createRoot,load,tick,mock,props}=require('./helpers/component-test-env.cjs');
async function main(){
  const kv=load('lib/kv-db.ts');await kv.hydrateKvDb();await load('lib/settings-db.ts').hydrateSettingsDb();await load('lib/chat-storage.ts').hydrateChatStorage();
  const story=load('lib/story-storage.ts');await story.hydrateStoryStorage();
  const media=load('lib/media-cache-storage.ts'),native=load('lib/image-backup-records.ts');
  const ref=await media.storeMediaBlob(new Blob(['actual original bytes'],{type:'image/png'}),'image/png','image');
  const session=await story.createStorySessionWithOpeningMemory('a',{});
  story.pushStoryMessage({sessionId:session.id,role:'assistant',rawContent:'剧情',illustration:{state:'ready',mediaRef:ref}});await tick();
  let saved;const downloads=load('lib/download-utils.ts');mock('lib/download-utils.ts',{...downloads,downloadFile:async(blob,name)=>{saved={blob,name};}});
  const images=load('lib/image-backup.ts'),Panel=load('components/settings/image-backup-panel.tsx').ImageBackupPanel;
  const host=document.getElementById('root'),root=createRoot(host);let selection,attached;
  function Wrapper(){const [value,setValue]=React.useState(images.DEFAULT_IMAGE_SELECTION),[include,setInclude]=React.useState(false),[busy,setBusy]=React.useState(false);selection=value;attached=include;return React.createElement(Panel,{selection:value,onChange:setValue,attached:include,onAttach:setInclude,disabled:busy,onBusy:setBusy});}
  await act(async()=>root.render(React.createElement(Wrapper)));
  async function click(label){const button=[...host.querySelectorAll('button')].find(node=>node.textContent.includes(label));assert.ok(button,label);await act(async()=>{button.click();for(let i=0;i<6;i++)await tick();});}
  await click('最近15天');assert.equal(selection.days,15);await click('扫描图片');assert.match(host.querySelector('[aria-label="图片扫描结果"]').textContent,/共 1 张不同图片/);
  const include=[...host.querySelectorAll('label')].find(label=>label.textContent.includes('随常规备份一起导出图片')).querySelector('input');
  await act(async()=>props(include).onChange({target:{checked:true}}));assert.equal(attached,true);
  await click('单独导出图片');assert.match(host.textContent,/图片备份已生成/);await click('保存图片备份文件');assert.ok(saved.blob.size);assert.match(saved.name,/momo-images/);
  const zip=await require('jszip').loadAsync(saved.blob);assert.ok(zip.file('image-manifest.json'));
  await native.updateImageRecord('AiPhoneMediaCacheDB','entries',ref.slice(14),row=>({...row,blob:new Blob([],{type:'image/png'})}));
  assert.equal(await media.loadMediaObjectUrl(ref),null,'an omitted original must not become a broken empty object URL');
  const uploaded=new File([saved.blob],'pictures.zip',{type:'application/zip'});
  await act(async()=>{props(host.querySelector('input[type="file"]')).onChange({currentTarget:{files:[uploaded],value:''}});for(let i=0;i<8;i++)await tick();});
  assert.match(host.textContent,/已补回 1 张图片/);assert.ok((await media.loadMediaBlob(ref)).blob.size);
  assert.doesNotMatch(host.textContent,/原记录存在|原记录不存在/);
  const empty=new File(['not a zip'],'bad.zip');
  await act(async()=>{props(host.querySelector('input[type="file"]')).onChange({currentTarget:{files:[empty],value:''}});for(let i=0;i<4;i++)await tick();});assert.ok(host.querySelector('[role="alert"]'));
  await act(async()=>root.unmount());console.log('PASS image backup UI: actual scope controls, scan totals, combined inclusion, original-byte standalone save, automatic file import/counts, failure recovery and no manual record-matching panels.');
}
main().then(()=>process.exit(0)).catch(error=>{console.error(error.stack??error);process.exit(1);});
