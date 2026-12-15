"use client";
import { useEffect, useRef, useState } from "react";
import { kvGet, kvUpdatePersisted, registerKvMigration } from "@/lib/kv-db";
import "@/styles/update-welcome.css";

export const UPDATE_WELCOME_KEY = "momo_update_welcome_2026_12_15_v1";
registerKvMigration(UPDATE_WELCOME_KEY);
export function UpdateWelcomeAnnouncement({ onDone }: { onDone:(done:boolean)=>void }) {
  const [open,setOpen]=useState(false),[remaining,setRemaining]=useState(10),[error,setError]=useState(""),[saving,setSaving]=useState(false);
  const lock=useRef(false);
  useEffect(()=>{
    if(kvGet(UPDATE_WELCOME_KEY)==="acknowledged"){onDone(true);return;}
    setOpen(true);let elapsed=0,last=Date.now();
    const reset=()=>{last=Date.now();};
    const timer=window.setInterval(()=>{const now=Date.now();if(document.visibilityState!=="hidden")elapsed+=now-last;last=now;setRemaining(Math.max(0,Math.ceil((10000-elapsed)/1000)));if(elapsed>=10000)window.clearInterval(timer);},250);
    document.addEventListener("visibilitychange",reset);
    return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",reset);};
  },[onDone]);
  async function acknowledge(){
    if(remaining||lock.current)return;lock.current=true;setSaving(true);setError("");
    try{await kvUpdatePersisted(UPDATE_WELCOME_KEY,()=>"acknowledged");setOpen(false);onDone(true);}
    catch{setError("确认状态保存失败，请重试。");}finally{lock.current=false;setSaving(false);}
  }
  if(!open)return null;
  return <div className="modal-overlay update-welcome-overlay" data-ui="modal">
    <section className="modal-dialog momo-welcome-sheet" role="dialog" aria-modal="true"
      aria-labelledby="momo-editorial-title" aria-describedby="momo-welcome-intro">
    <div className="momo-welcome-article" role="region" aria-label="更新说明">
      <header className="momo-welcome-cover">
        <p className="momo-welcome-eyebrow">小手机 <span aria-hidden="true">/</span> 更新手记</p>
        <h2 id="momo-editorial-title">把这一天，<br/>记进日历里。</h2>
        <p className="momo-welcome-lead" id="momo-welcome-intro">第一次约会去了哪里？<br/>翻到那天，一起看看吧。</p>
        <span className="momo-welcome-asterisk" aria-hidden="true">✳</span>
      </header>

      <div className="momo-welcome-text">
        <section className="momo-welcome-chapter" aria-labelledby="momo-editorial-memory">
          <header><span aria-hidden="true">01</span><h3 id="momo-editorial-memory">日历记忆</h3></header>
          <p>点开某一天，回看私聊、群聊、剧情和面对面的经历。连续的剧情可以折叠，展开就能逐条读摘要。想找第一次约会，试试「重要经历」。</p>
          <ul className="momo-welcome-bullets">
            <li><strong>由你决定他怎么记。</strong>「仅记录」在本机标记日期。选「智能记录」后，还能按角色设置是否主动回忆往事。关掉主动回忆，问起时他仍能回答。</li>
            <li><strong>整理过去的记录。</strong>选好日期和标签，先在本机估算用量。确认后最多调用 1 次记忆总结 API，不自动拆批或重试。回复被截断也可能计费。</li>
            <li><strong>生成了却没保存？</strong>从暂存或旧日志里勾选补回，也可以粘贴模型回复。恢复全程在本机完成，不调用 API。找不到原文的完整事件也能保存为独立记忆。日期有误，点卡片右侧「···」就能改。</li>
            <li><strong>「这一年，我们」</strong>把一年的经历做成年鉴，配上音乐，下载离线版。本地版不调用模型。选 AI 文案会请求 1 次，再选角色陪同会多请求 1 次，可能计费。</li>
          </ul>
          <p className="momo-welcome-route"><span aria-hidden="true">↳</span><span><strong>找回整理结果</strong><br/>日历记忆 → 设置 → 智能记录 → 整理历史 → 本地恢复</span></p>
        </section>

        <section className="momo-welcome-chapter" aria-labelledby="momo-editorial-dates">
          <header><span aria-hidden="true">02</span><h3 id="momo-editorial-dates">生日、纪念日与节日</h3></header>
          <blockquote>「把第一次见面的日子，定成我们的纪念日吧。」</blockquote>
          <p>在私聊里约好纪念日，收到卡片后点「确认加入日历」。也可以在日历里点「＋」，选好角色，从日历记忆中勾选经历。这两种添加方式都不额外调用 API，也不会自动开启节日互动。</p>
          <p>用「AI 生成」时，可以写提示词，选择角色设定和记忆。先预览资料，确认后调用 1 次日历 API，可能计费。核对好日期再保存。</p>
          <dl className="momo-welcome-index">
            <div><dt>给不同的人，选不同的节日</dt><dd>在「节日互动设置」里选「朋友」「恋人」或自建预设，一次应用到多位角色。传统节日、节气和中外节日都能逐个设置，还能指定联系时段。</dd></div>
            <div><dt>显示与感知</dt><dd>「显示」只在日历上标记。「感知」让角色在私聊时知道今天是什么节日，会增加输入量，不单独发请求。</dd></div>
            <div><dt>主动联系与沉默</dt><dd>开启「主动」会同时开启感知。到了选定日期和时段，小手机在前台时才可能调用日历 API 判断是否联系你。同一身份和账号下，每个角色每天最多判断 1 次。<strong>即使当天没聊天，或角色选择沉默，也可能计费。</strong></dd></div>
          </dl>
        </section>

        <section className="momo-welcome-chapter" aria-labelledby="momo-editorial-changes">
          <header><span aria-hidden="true">03</span><h3 id="momo-editorial-changes">还有这些变化</h3></header>
          <dl className="momo-welcome-index">
            <div><dt>蝴蝶结开屏</dt><dd>在设置里切换经典版、蝴蝶结版或关闭动画，下次启动生效。新用户默认使用经典版。</dd></div>
            <div><dt>聊天与记忆修复</dt><dd>私聊发图请角色换头像，他同意后会更新头像。短期记忆里留着旧称呼？可在记忆修复里按会话修正，随时撤销，聊天原文不变。</dd></div>
            <div><dt>面对面与朋友圈</dt><dd>修复语音把在场角色编号念出来的问题。改进面对面 CG 重试、朋友圈配图和生图排队。</dd></div>
            <div><dt>剧情与世界书</dt><dd>修复合并分线时的白屏，调整跨分线记忆顺序和提示词预览。世界书可以多选导入 Word（.docx）文档。</dd></div>
            <div><dt>我的日记</dt><dd>按角色和日期筛选偷看记录，改善手机键盘弹出时的编辑体验。</dd></div>
            <div><dt>音视频专项备份</dt><dd>在数据管理里按来源扫描容量，单独导出或导入聊天语音、收藏音视频、本地音乐等。专项导入不会改动文字和图片。</dd></div>
          </dl>
        </section>

        <section className="momo-welcome-chapter" aria-labelledby="momo-editorial-meet">
          <header><span aria-hidden="true">04</span><h3 id="momo-editorial-meet">面对面与世界地图</h3></header>
          <p>想去游乐园？选好目的地，叫上几位角色一起出发。到了地方，剧情会区分<strong>谁和你一起到场、谁原本就在那儿</strong>。</p>
          <ul className="momo-welcome-bullets">
            <li><strong>找人，也能悄悄到访。</strong> 在地图上查看角色动向，选个地点去见他。也可以编辑地点、上传或生成自己的地图。</li>
            <li><strong>把那一幕留下来。</strong> 轮到谁说话，就切换谁的立绘与声音。喜欢的场景，可以生成一张 CG。</li>
            <li><strong>接着聊，或另开一段。</strong> 见面记录可以续写、改名和合并。独立见面可在开场参考最近记忆，本次过程不自动写入角色记忆。</li>
          </ul>
        </section>

        <section className="momo-welcome-chapter" aria-labelledby="momo-editorial-phone">
          <header><span aria-hidden="true">05</span><h3 id="momo-editorial-phone">反查岗</h3></header>
          <blockquote>「要不要看看我的手机？」</blockquote>
          <p>在聊天里问一句，角色答应后，就能翻看你授权的聊天、购物、阅读或收藏。想让他主动来查，也可以事先设好授权时间，以及滚动七天内的次数上限。</p>
          <p>偷偷查岗结束后会留下<strong>一张记录卡</strong>。点开就能回放，看看他先点进了哪里，又对什么说了话。</p>
          <p className="momo-welcome-route"><span aria-hidden="true">↳</span><span><strong>功能入口</strong><br/>查手机 → 我的手机 → 设置 → 触发与自主查岗</span></p>
        </section>

        <section className="momo-welcome-chapter" aria-labelledby="momo-editorial-more">
          <header><span aria-hidden="true">06</span><h3 id="momo-editorial-more">更多玩法</h3></header>
          <dl className="momo-welcome-index">
            <div><dt>剧情与生图</dt><dd>自定义文风和界面，按出镜角色使用参考图，集中查看原图。支持 NAI 自定义配置。</dd></div>
            <div><dt>聊天与语音</dt><dd>一起听、聊天美化、破壁聊天与三合一悬浮球。语音支持 Fish Audio 与 ElevenLabs。</dd></div>
            <div><dt>日记与收藏</dt><dd>角色可以留下偷看日记的感想，获准查看的真实收藏也能在反查岗中展示。</dd></div>
            <div><dt>图片专项备份</dt><dd>扫描面对面、剧情、栖所与聊天的图片，可单独导出，恢复后自动补图。</dd></div>
          </dl>
          <p className="momo-welcome-credit">感谢 <a href="https://github.com/jianchu-in/momo.float.phone/pull/34" target="_blank" rel="noreferrer">alexsiszhang-cmd</a> 对一起听与聊天美化的贡献。</p>
        </section>
      </div>
    </div>
      <footer className="momo-welcome-footer">
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={remaining > 0 || saving} onClick={() => void acknowledge()}>
          {saving ? "正在保存…" : remaining ? `开始探索 · ${remaining} 秒` : "开始探索"}
        </button>
      </footer>
    </section>
  </div>;
}
