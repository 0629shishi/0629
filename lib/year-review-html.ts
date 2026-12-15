import { palettes, type Review } from "./year-review";

const escape = (text: unknown) =>
  String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const safeImage = (url?: string) =>
  url && /^data:image\/(?:jpeg|png|webp);base64,[\w+/=]+$/i.test(url) ? url : "";
const styles = `
*{box-sizing:border-box}body{margin:0;overflow:hidden;font:15px/1.7 system-ui,sans-serif;color:var(--ink);background:var(--paper)}
button{background:none;color:inherit;border:none;padding:10px 13px;font:inherit;cursor:pointer}button:disabled{opacity:.27}
body:before,.orb{position:absolute;pointer-events:none;content:"";inset:0;background:radial-gradient(ellipse at 92% 12%,var(--wash),transparent 55%);opacity:.66}
.orb{inset:13% -25vw auto auto;border-radius:50%;width:min(85vw,480px);aspect-ratio:1;border:1px solid var(--accent);opacity:.25;animation:float 11s infinite alternate ease-in-out}
.orb:after,.orb:before{content:"";position:absolute;inset:8%;border-radius:inherit;border:1px solid currentColor;transform:translate(-7%,6%)}
.orb:before{inset:22%;background:var(--wash)}
body[data-theme="1"]:before{background:radial-gradient(circle,#fff 0.6px,transparent 1px) 0 0/43px 67px,radial-gradient(ellipse at top right,var(--wash),transparent 70%);opacity:.42}
body[data-theme="2"] .orb{border-radius:80% 5% 80% 5%;transform:rotate(-28deg);right:-18%;top:35%}
body[data-theme="3"]:before{background:radial-gradient(circle at center,var(--wash) 1.5px,transparent 2px) 0 0/22px 22px;opacity:.35}
body[data-theme="4"] .orb{width:140vw;top:69%;right:-15%;border-radius:43% 56%;background:var(--wash)}
body[data-theme="5"] .orb{border-radius:0;border:10px dashed var(--wash);rotate:-12deg}
header,footer{position:absolute;display:flex;align-items:center;justify-content:space-between;width:100%;padding:0 4%;z-index:3;font-size:13px}
header{top:0;height:52px;letter-spacing:.12em}footer{bottom:0;height:56px}
#dots{display:flex;gap:3px;align-items:center;justify-content:center;flex:1}#dots i{height:3px;width:min(3vw,18px);background:currentColor;opacity:.16;border-radius:3px}#dots .on{opacity:1;background:var(--accent)}
main{position:absolute;inset:52px 0 56px;touch-action:pan-y;overflow:hidden}
article{height:100%;overflow:auto;overscroll-behavior:contain;padding:1.5em max(7vw,calc((100vw - 550px)/2));display:none;scrollbar-width:none}
article.on{display:flex;flex-direction:column;animation:turn .45s ease both}
.wrap{margin:auto 0;padding:12px 0;overflow-wrap:anywhere}
small{font:600 11px/1.6 system-ui;letter-spacing:.2em;color:var(--accent);text-transform:uppercase}
h1,h2,.lead,.copy{font-family:"Songti SC","Noto Serif CJK SC",serif;font-weight:500}
h1,h2{line-height:1.38;letter-spacing:.025em;margin:14px 0}h1{font-size:clamp(34px,10vw,63px)}h2{font-size:clamp(23px,6.5vw,39px)}
.lead{font-size:clamp(30px,11vw,66px);line-height:1.25;color:var(--accent);margin:10px 0 20px;font-variant-numeric:tabular-nums}
.cover .lead{font:italic clamp(74px,23vw,152px)/1 Georgia;letter-spacing:-.06em;margin:8vh 0 3vh}
.copy{font-size:clamp(16px,4.2vw,22px);line-height:1.9;white-space:pre-wrap;margin:22px 0 0}
.letter .copy{line-height:2;background:repeating-linear-gradient(transparent 0 calc(2em - 1px),var(--wash) calc(2em - 1px) 2em)}
.row{border-top:1px solid color-mix(in srgb,currentColor 17%,transparent);padding:9px 0;white-space:pre-wrap}
.cover .row{font-size:18px;letter-spacing:.12em;padding-top:18px}.photo{max-height:43vh;width:100%;object-fit:contain;display:block;margin:18px auto;border-radius:4px}
.poster .photo{max-height:24vh}.shot .lead{font-size:21px}
.bars{height:18vh;display:flex;gap:4px;align-items:end;margin:24px 0 42px}
.bars span{flex:1;background:var(--accent);position:relative;border-radius:7px;animation:grow .65s both;transform-origin:bottom}
.bars b,.bars em{position:absolute;width:100%;text-align:center;font:11px system-ui;color:var(--ink);left:0;bottom:-24px}.bars em{bottom:100%;margin-bottom:2px}
#companion{position:fixed;right:6%;bottom:68px;z-index:6;display:flex;align-items:center;gap:9px;touch-action:none;max-width:84%;user-select:none}
#face{padding:0;flex:none;border-radius:50%;width:51px;height:51px;overflow:hidden;border:3px solid var(--paper);background:var(--accent);color:var(--paper);box-shadow:0 4px 22px #0002;cursor:grab}
#face img{width:100%;height:100%;object-fit:cover;pointer-events:none}
#note{font-size:13px;max-width:230px;background:var(--ink);color:var(--paper);padding:10px 14px;border-radius:16px 16px 16px 3px;overflow-wrap:anywhere}
.with-notes .wrap{padding-bottom:104px}
@keyframes turn{from{transform:translateX(25px);opacity:0}to{transform:none;opacity:1}}
@keyframes float{to{translate:-6% 8%;rotate:14deg}}@keyframes grow{from{transform:scaleY(0)}}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}
`;
const runtime = String.raw`
const $=id=>document.getElementById(id);
const slides=Array.from(document.querySelectorAll('article'));
let index=0, start;
function show(i){
  if(i<0||i>=slides.length)return;
  index=i;
  slides.forEach((s,n)=>{s.classList.toggle('on',n===i);$('dots').children[n].classList.toggle('on',n===i)});
  $('prev').disabled=i===0;
  $('next').textContent=i===slides.length-1?'重看':'下一页';
  $('count').textContent=String(i+1).padStart(2,'0')+' / '+slides.length;
  slides[i].scrollTop=0;
  if($('note')){
    $('note').textContent=slides[i].dataset.note;
    $('companion').hidden=!slides[i].dataset.note;
    constrain();
  }
}
$('prev').onclick=()=>show(index-1);
$('next').onclick=()=>show((index+1)%slides.length);
document.addEventListener('keydown',e=>{if(e.key==='ArrowRight')show(index+1);if(e.key==='ArrowLeft')show(index-1)});
$('book').addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null},{passive:true});
$('book').addEventListener('touchend',e=>{
 if(!start)return;
 const end=e.changedTouches[0],dx=end.clientX-start.clientX,dy=end.clientY-start.clientY;
 if(Math.abs(dx)>42&&Math.abs(dx)>Math.abs(dy)*1.3)show(index+(dx<0?1:-1));start=null
},{passive:true});
let moving,dragged=false;
const buddy=$('companion');
function move(x,y){
 buddy.style.right='auto';buddy.style.bottom='auto';
 buddy.style.left=Math.max(4,Math.min(x,innerWidth-buddy.offsetWidth-4))+'px';
 buddy.style.top=Math.max(4,Math.min(y,innerHeight-buddy.offsetHeight-5))+'px';
}
function constrain(){if(buddy&&buddy.style.left)move(buddy.offsetLeft,buddy.offsetTop)}
if(buddy){
 const face=$('face');
 face.onpointerdown=e=>{moving=[e.clientX,e.clientY,buddy.offsetLeft,buddy.offsetTop];dragged=false;face.setPointerCapture(e.pointerId)};
 face.onpointermove=e=>{
  if(!moving)return;let dx=e.clientX-moving[0],dy=e.clientY-moving[1];
  if(Math.hypot(dx,dy)>4)dragged=true;
  if(dragged)move(moving[2]+dx,moving[3]+dy)
 };
 face.onpointerup=face.onpointercancel=()=>{moving=null};
 face.onclick=()=>{if(!dragged){$('note').hidden=!$('note').hidden;constrain()}};
 window.addEventListener('resize',constrain);
}
const song=$('song');
if(song){
 $('music').onclick=async()=>{try{if(song.paused)await song.play();else song.pause()}catch{$('music').textContent='无法播放'}};
 song.onplay=()=>$('music').textContent='Ⅱ 暂停';song.onpause=()=>$('music').textContent='♫ 播放';
}
show(0);
`;

/** No source URLs, credentials, model prompts or executable user text enter the export. */
export function reviewHtml(r: Review, song?: string) {
  const theme = Number.isInteger(r.theme) && palettes[r.theme] ? r.theme : 0;
  const [, paper, ink, accent, wash] = palettes[theme];
  const audio = song && /^data:audio\/[\w.+-]+;base64,[\w+/=]+$/i.test(song) ? song : "";
  const avatar = safeImage(r.avatar);
  const slides = r.chapters
    .map((p, i) => {
      const photo = safeImage(p.image);
      const peak = p.id === "months" ? Math.max(1, ...p.lines.map(Number)) : 1;
      const lines =
        p.id === "months"
          ? '<div class="bars">' +
            p.lines
              .map((v, n) => {
                const value = Number(v) || 0;
                return (
                  '<span style="height:' +
                  Math.max(2, (value / peak) * 100) +
                  '%"><em>' +
                  value +
                  "</em><b>" +
                  (n + 1) +
                  "</b></span>"
                );
              })
              .join("") +
            "</div>"
          : p.lines.map((l) => '<div class="row">' + escape(l) + "</div>").join("");
      const heading = p.id === "cover" ? "h1" : "h2";
      return `<article class="${photo && p.id !== "poster" ? "shot" : escape(p.id)}" data-note="${escape(p.note)}"><div class="wrap">
      <small>VOL. ${escape(r.year)}　/　${String(i + 1).padStart(2, "0")}</small>
      <${heading}>${escape(p.title)}</${heading}>
      ${p.lead ? '<div class="lead">' + escape(p.lead) + "</div>" : ""}
      ${photo ? '<img class="photo" alt="年度画面" src="' + photo + '">' : ""}
      ${lines}${p.copy ? '<p class="copy">' + escape(p.copy) + "</p>" : ""}
    </div></article>`;
    })
    .join("");
  const notes = r.chapters.some((p) => p.note);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>${escape(r.year)} · 这一年，我们</title><style>:root{--ink:${ink};--paper:${paper};--accent:${accent};--wash:${wash}}${styles}</style><noscript><style>
    body{overflow:auto}header,footer,#companion{display:none}main{position:relative;inset:auto;overflow:visible}
    article{display:block;height:auto;break-after:page}article[data-note]:after{display:block;content:attr(data-note);color:var(--accent)}
    .with-notes .wrap{padding-bottom:0}
  </style></noscript></head>
  <body data-theme="${theme}" class="${notes ? "with-notes" : ""}"><div class="orb"></div>
  <header><span id="count"></span><span>${escape(r.name.slice(0, 12))} · 年鉴</span>${audio ? '<audio id="song" loop src="' + audio + '"></audio><button id="music">♫ 播放</button>' : ""}</header>
  <main id="book">${slides}</main>
  ${notes ? `<aside id="companion"><button id="face" aria-label="拖动头像，轻点收起或展开批注">${avatar ? '<img alt="" src="' + avatar + '">' : escape(r.name.slice(0, 1))}</button><div id="note"></div></aside>` : ""}
  <footer><button id="prev">上一页</button><div id="dots">${"<i></i>".repeat(r.chapters.length)}</div><button id="next">下一页</button></footer>
  <script>${runtime}</script></body></html>`;
}

export async function posterPng(r: Review) {
  const page = r.chapters.find((p) => p.id === "poster")!;
  const [, paper, ink, accent, wash] = palettes[r.theme] || palettes[0];
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1620;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 1080, 1620);
  ctx.fillStyle = wash;
  ctx.beginPath();
  ctx.arc(930, 120, 396, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.strokeRect(46, 46, 988, 1528);
  const draw = (s: string, y: number, size: number, color: string = ink) => {
    ctx.font = size + "px serif";
    ctx.fillStyle = color;
    ctx.fillText(s, 100, y, 875);
  };
  draw(r.year + "   /   ANNUAL REVIEW", 155, 35, accent);
  draw("这一年，我们", 296, 98);
  if (safeImage(page.image)) {
    const image = new Image();
    image.src = page.image!;
    await image.decode();
    const scale = Math.min(880 / image.width, 460 / image.height);
    ctx.drawImage(
      image,
      540 - (image.width * scale) / 2,
      575 - (image.height * scale) / 2,
      image.width * scale,
      image.height * scale,
    );
  } else draw(String(r.year), 675, 310, accent);
  draw(page.lead, 973, 142, accent);
  page.lines.forEach((s, i) => draw(s, 1074 + 74 * i, 43));
  const text = Array.from(page.copy);
  for (let i = 0; i < 3 && text.length; i++)
    draw(text.splice(0, 24).join("") + (i === 2 && text.length ? "…" : ""), 1390 + i * 50, 35);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error("海报生成失败"))), "image/png"),
  );
}
