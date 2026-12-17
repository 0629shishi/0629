"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { loadCharacters } from "@/lib/character-storage";
import { loadChatScope, resolveChatAccountUserIdentity, CHAT_SCOPE_UPDATED_EVENT } from "@/lib/chat-scope-storage";
import { downloadFile } from "@/lib/download-utils";

import { getAudioBlob, loadAllTracks, type MusicTrack } from "@/lib/music-storage";
import { palettes, type Review } from "@/lib/year-review";
import {
  buildLocal,
  favoriteLetter,
  fileData,
  removeReview,
  savedReviews,
  saveReview,
  writeStage,
  type ReviewOptions,
} from "@/lib/year-review-service";
import { reviewHtml, posterPng } from "@/lib/year-review-html";
import "@/styles/year-review.css";

const steps = { local: "整理本地记录", copy: "撰写年度评语", companion: "陪同批注与来信" };
type Step = keyof typeof steps;
const message = (e: unknown) => (e instanceof Error ? e.message : "处理失败，请重试。");

export default function YearReview({ initialId, close }: { initialId: string; close: () => void }) {
  const now = new Date().getFullYear();
  const characters = useMemo(() => loadCharacters(), []);
  const [o, update] = useState<ReviewOptions>({
    characterId: initialId,
    year: now,
    theme: 0,
    ai: false,
    reference: true,
    companion: true,
    style: "温柔、具体，带一点幽默",
  });
  const [library, setLibrary] = useState<Review[]>([]);
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [track, setTrack] = useState("");
  const [file, setFile] = useState<File>();
  const [review, setReview] = useState<Review>();
  const [song, setSong] = useState<string>();
  const [music, setMusic] = useState<Blob>();
  const [busy, setBusy] = useState("");
  const [status, tell] = useState("");
  const [progress, setProgress] = useState<Step>();
  const [failed, setFailed] = useState<Step>();
  const [partial, setPartial] = useState<Review>();
  const [menu, setMenu] = useState(false);
  const [revision, refresh] = useState(0);
  const control = useRef<AbortController | null>(null);
  const html = useMemo(() => (review ? reviewHtml(review, song) : ""), [review, song]);
  const identity = resolveChatAccountUserIdentity(loadChatScope().chatAccountId, o.characterId);
  const theme = palettes[review?.theme ?? o.theme] || palettes[0];
  const style = {
    "--yr-bg": theme[1],
    "--yr-ink": theme[2],
    "--yr-accent": theme[3],
    "--yr-wash": theme[4],
  } as CSSProperties;
  useEffect(() => {
    let live = true;
    void loadAllTracks()
      .then((t) => {
        if (live) setTracks(t);
      })
      .catch(() => {});
    const onChange = () => {
      control.current?.abort();
      close();
    };
    window.addEventListener(CHAT_SCOPE_UPDATED_EVENT, onChange);
    return () => {
      live = false;
      control.current?.abort();
      window.removeEventListener(CHAT_SCOPE_UPDATED_EVENT, onChange);
    };
  }, [close]);
  useEffect(() => {
    let live = true;
    setLibrary([]);
    void savedReviews(o.characterId)
      .then((rows) => {
        if (live) setLibrary(rows);
      })
      .catch(() => {
        if (live) tell("本机年鉴暂时无法读取");
      });
    return () => {
      live = false;
    };
  }, [o.characterId, revision]);
  function change(patch: Partial<ReviewOptions>) {
    update({ ...o, ...patch });
    setPartial(undefined);
    setFailed(undefined);
    setProgress(undefined);
    tell("");
  }
  async function run(label: string, fn: (signal: AbortSignal) => Promise<void>) {
    if (control.current) return;
    const c = new AbortController();
    control.current = c;
    setBusy(label);
    tell("");
    try {
      await fn(c.signal);
    } catch (e) {
      if (!c.signal.aborted) tell(message(e));
    } finally {
      control.current = null;
      setBusy("");
    }
  }
  async function prepareMusic(blob?: Blob | null) {
    if (!blob?.size) {
      setSong(undefined);
      setMusic(undefined);
      return;
    }
    const mime = blob.type.split(";")[0] || "audio/mpeg";
    const audio = blob.type === mime ? blob : blob.slice(0, blob.size, mime);
    if (!audio.type.startsWith("audio/")) throw Error("请选择本地音频文件");
    setSong(await fileData(audio));
    setMusic(audio);
  }
  function start(retry = false) {
    void run("生成中", async (signal) => {
      let stage: Step = retry && failed ? failed : "local";
      let draft = retry ? partial : undefined;
      setFailed(undefined);
      try {
        if (!draft) {
          setProgress("local");
          const blob = track ? await getAudioBlob(track) : file;
          if (track && !blob?.size) throw Error("本地音乐已缺失，请更换曲目");
          await prepareMusic(blob);
          draft = await buildLocal(o, signal);
          setPartial(draft);
        }
        if (o.ai) {
          for (const step of ["copy", "companion"] as const) {
            if ((step === "copy" && draft.author === "ai") || (step === "companion" && !o.companion)) continue;
            stage = step;
            setProgress(stage);
            draft = await writeStage(draft, o, stage, signal);
            setPartial(draft);
          }
        }
        signal.throwIfAborted();
        setReview(draft);
        setProgress(undefined);
      } catch (e) {
        if (!signal.aborted) setFailed(stage);
        throw e;
      }
    });
  }
  function open(r: Review) {
    void run("读取中", async (signal) => {
      const audio = r.music;
      await prepareMusic(audio);
      signal.throwIfAborted();
      if (r.musicOmitted && !audio?.size) tell("原音乐缺失，已打开无声版。");
      setReview(r);
    });
  }
  const stages: Step[] = o.ai ? (o.companion ? ["local", "copy", "companion"] : ["local", "copy"]) : ["local"];
  const filename = review?.year + "-这一年我们";
  return createPortal(
    <div className="yr-screen" style={style} role="dialog" aria-modal="true" aria-label="这一年，我们">
      {review ? (
        <div className="yr-reader">
          <div className="yr-nav">
            <button
              onClick={() => {
                setReview(undefined);
                setPartial(undefined);
                setFailed(undefined);
                setProgress(undefined);
                setMenu(false);
                tell("");
              }}
              disabled={!!busy}
            >
              ‹ 返回
            </button>
            <small>
              {review.author === "local" ? "本地版" : review.author === "ai" ? "AI 文案" : "角色陪同"} · 左右滑动
            </small>
            <button onClick={() => setMenu(!menu)} aria-expanded={menu}>
              保存与导出
            </button>
          </div>
          <iframe sandbox="allow-scripts" title="年度相处报告" srcDoc={html} />
          {menu && (
            <div className="yr-actions">
              <fieldset disabled={!!busy}>
                <button
                  onClick={() =>
                    void run("保存中", async () => {
                      setReview(await saveReview(review, music));
                      refresh((x) => x + 1);
                      tell("已保存，可在本机年鉴重看。");
                    })
                  }
                >
                  保存到本机年鉴
                </button>
                <button
                  onClick={() =>
                    void run("收藏中", async () => {
                      await favoriteLetter(review);
                      tell("已加入收藏 APP · 聊天。");
                    })
                  }
                >
                  收藏年度来信
                </button>
                <button
                  onClick={() =>
                    void run("导出中", async () => {
                      await downloadFile(
                        new Blob([html], { type: "text/html;charset=utf-8" }),
                        filename + ".html",
                        { disableNativeShare: true },
                      );
                      tell("已请求下载离线文件。");
                    })
                  }
                >
                  下载离线 HTML
                </button>
                <button
                  onClick={() =>
                    void run("绘制中", async () => {
                      await downloadFile(await posterPng(review), filename + ".png", { disableNativeShare: true });
                      tell("已请求下载总结海报。");
                    })
                  }
                >
                  保存单页 PNG 海报
                </button>
                <small>离线文件包含本页年鉴的文字、批注、图片和所选音乐。请自行保管。</small>
                <button onClick={() => setMenu(false)}>继续阅读</button>
              </fieldset>
            </div>
          )}
          {(busy || status) && (
            <button className="yr-toast" role="status" onClick={() => tell("")}>
              {busy || status}
            </button>
          )}
        </div>
      ) : (
        <div className="yr-form">
          <div className="yr-nav">
            <small>日历记忆　/　年度相处报告</small>
            <button
              onClick={() => {
                control.current?.abort();
                close();
              }}
            >
              关闭 ×
            </button>
          </div>
          <div className="yr-title">
            <i>{o.year || "—"}</i>
            <h2>这一年，我们</h2>
            <p>和{characters.find((c) => c.id === o.characterId)?.name}一起，翻回那些有记录的日子。</p>
          </div>
          <fieldset disabled={!!busy}>
            <div className="yr-pair">
              <label>
                回顾角色
                <select value={o.characterId} onChange={(e) => change({ characterId: e.target.value })}>
                  {characters.map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                年份
                <input
                  type="number"
                  min="1900"
                  max={now}
                  value={o.year || ""}
                  onChange={(e) => change({ year: Number(e.target.value) })}
                />
              </label>
            </div>
            <small>
              当前身份 · {identity?.name || "默认身份"}　按本地日期统计，未履行约定不计入。精选最多 6 张本地 CG。
            </small>
            <div className="yr-options">
              {palettes.map(([label, bg, ink, accent, wash], i) => (
                <button
                  key={label}
                  aria-pressed={i === o.theme}
                  onClick={() => change({ theme: i })}
                  style={{ background: "linear-gradient(135deg," + bg + " 55%," + wash + ")", color: ink }}
                >
                  <b style={{ color: accent }}>Aa</b>
                  {label}
                </button>
              ))}
            </div>
            <label className="yr-check">
              <input type="checkbox" checked={o.ai} onChange={(e) => change({ ai: e.target.checked })} /> AI
              撰写评语
            </label>
            <label className="yr-check">
              <input
                type="checkbox"
                checked={o.companion}
                onChange={(e) => change({ companion: e.target.checked })}
              />{" "}
              角色陪同回顾 · 逐页批注与来信
            </label>
            {o.ai ? (
              <>
                <label>
                  评价风格
                  <textarea
                    maxLength={400}
                    rows={2}
                    value={o.style}
                    onChange={(e) => change({ style: e.target.value })}
                  />
                </label>
                <label className="yr-check">
                  <input
                    type="checkbox"
                    checked={o.reference}
                    onChange={(e) => change({ reference: e.target.checked })}
                  />{" "}
                  参考身份、人设、关系、少量核心与星标记忆
                </label>
                <small>
                  将向记忆总结 API（未设置则用默认 API）发送本年页面摘要和所选背景。文案 1 次
                  {o.companion ? "，陪同与来信另 1 次" : ""}。不发送图片和音乐。
                </small>
              </>
            ) : (
              <small>使用本地模板，不调用模型。陪同开启时，可拖动头像，轻点收起批注。</small>
            )}
            <label>
              背景音乐
              <select
                value={track}
                onChange={(e) => {
                  setTrack(e.target.value);
                  setFile(undefined);
                  change({});
                }}
              >
                <option value="">{file ? file.name : "无音乐"}</option>
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} · {t.artist}
                  </option>
                ))}
              </select>
            </label>
            <div className="yr-nav">
              <label className="yr-file">
                选择设备音频
                <input
                  type="file"
                  accept="audio/*"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setFile(f);
                      setTrack("");
                      change({});
                    }
                    e.target.value = "";
                  }}
                />
              </label>
              {(file || track) && (
                <button
                  onClick={() => {
                    setFile(undefined);
                    setTrack("");
                    change({});
                  }}
                >
                  移除音乐
                </button>
              )}
            </div>
          </fieldset>
          {progress && (
            <div role="status">
              {stages.map((s, i) => (
                <p key={s}>
                  {i < stages.indexOf(progress) ? "✓" : progress === s ? (failed ? "失败" : "进行中") : "等待"} ·{" "}
                  {steps[s]}
                </p>
              ))}
            </div>
          )}
          {status && <p role="alert">{status}</p>}
          <button
            className="yr-go"
            disabled={!!busy || !Number.isInteger(o.year) || o.year < 1900 || o.year > now}
            onClick={() => start(!!failed)}
          >
            {busy || (failed ? "重试 · " + steps[failed] : "生成这一年 →")}
          </button>
          {failed && partial && (
            <button
              onClick={() => {
                setReview(partial);
                tell("");
              }}
            >
              阅读已完成的{partial.author === "ai" ? "文案版" : "本地版"}
            </button>
          )}
          {!!library.length && (
            <section>
              <h3>本机年鉴</h3>
              {library.map((r) => (
                <div className="yr-nav" key={r.id}>
                  <button disabled={!!busy} onClick={() => open(r)}>
                    {r.year} · {palettes[r.theme]?.[0]} · 重看{" "}
                    <small>{new Date(r.createdAt).toLocaleString()}</small>
                  </button>
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      if (window.confirm("删除这份年鉴？已收藏的来信会保留。"))
                        void run("删除中", async () => {
                          await removeReview(r);
                          refresh((x) => x + 1);
                        });
                    }}
                  >
                    删除
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}
