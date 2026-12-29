// Local web UI for testing: pick a claims file, triage a claim offline (rules) or online (DeepSeek),
// ask the orchestrator, or submit a new claim into the sample file (/submit).
// The DeepSeek key comes from .env and stays in this process, never sent to the page.
// Run: npm run app  → http://127.0.0.1:4646
import http from "node:http";
import { appendFileSync, readFileSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { triageClaim } from "../lib/triage.mjs";
import { loadClaims, listPolicies, loadPolicy } from "../lib/data.mjs";
import { connectClaimsDb } from "../agent/mcp-bridge.mjs";
import { answerRequest } from "../orch/orchestrator.mjs";
import { loadConfig } from "../agent/runtime/config.mjs";
import { deepseekChat } from "../lib/providers/deepseek.mjs";
import { p } from "../lib/paths.mjs";
import { answer as kbAnswer } from "../rag/answer.mjs";
import { agenticSearch } from "../rag/agentic.mjs";
import { loadIndex } from "../rag/index.mjs";
import { killSwitch, newTraceId, logRequest, metrics, recordFeedback, health, usd, RELEASE } from "./ops.mjs";

// On Vercel the code folder is read-only: submitted claims, traces and MCP state go to /tmp (kept only
// while the instance lives), and the MCP server runs in-process instead of as a child process.
const ON_VERCEL = Boolean(process.env.VERCEL);
const TMP = "/tmp/claims-agent";
if (ON_VERCEL) {
  mkdirSync(TMP, { recursive: true });
  process.env.CLAIMS_STATE_DIR ??= `${TMP}/state`;
  process.env.CLAIMS_LOG_DIR ??= `${TMP}/logs`;
  if (!existsSync(`${TMP}/samples.jsonl`)) copyFileSync(p("data/samples/test-claims.jsonl"), `${TMP}/samples.jsonl`);
}
const DATASETS = { samples: ON_VERCEL ? `${TMP}/samples.jsonl` : p("data/samples/test-claims.jsonl"), default: p("data/claims/claims.jsonl") };
const RUNS = ON_VERCEL ? `${TMP}/runs` : p("runs");
const DB_TRANSPORT = ON_VERCEL ? "memory" : "stdio";
const port = Number(process.env.PORT ?? 4646);
let busy = false;
const useDataset = (k) => { process.env.CLAIMS_DATA_FILE = DATASETS[k] ?? DATASETS.samples; };
const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(body)); };

const DOCS = ["claim_form", "photos", "driver_license", "vehicle_registration", "repair_quote", "police_report", "discharge_paper", "invoice", "itemized_bill", "prescription", "accident_report"];
/** New claims go only into the sample file, with the next free CLM-1xx id. */
function validateClaim(b) {
  useDataset("samples");
  const claims = loadClaims();
  const policies = listPolicies();
  const text = String(b.notice_text ?? "").trim();
  if (!policies.includes(b.policy_id)) return { error: "Hợp đồng không hợp lệ" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.submitted_at ?? "") || Number.isNaN(Date.parse(b.submitted_at))) return { error: "Ngày nộp phải có dạng YYYY-MM-DD" };
  if (text.length < 20 || text.length > 3000) return { error: "Lời khai cần từ 20 đến 3000 ký tự" };
  const attachments = [...new Set((b.attachments ?? []).filter((d) => DOCS.includes(d)))];
  if (!attachments.length) return { error: "Chọn ít nhất một giấy tờ đính kèm" };
  const used = new Set(claims.map((c) => c.claim_id));
  let n = 101; while (used.has(`CLM-${n}`)) n++;
  if (n > 999) return { error: "Hết mã hồ sơ" };
  const channel = ["portal", "hotline", "app", "email"].includes(b.channel) ? b.channel : "portal";
  return { claim: { claim_id: `CLM-${n}`, policy_id: b.policy_id, submitted_at: b.submitted_at, channel, attachments, notice_text: text } };
}

// W03/W04: every request gets a trace id (response header + log line), latency, status, mode and cost.
export default async function handler(req, res) {
  const u = new URL(req.url, "http://x");
  const trace_id = newTraceId();
  const t0 = Date.now();
  const rec = { trace_id, path: u.pathname, method: req.method };
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (code, headers = {}) => { rec.status = code; return writeHead(code, { ...headers, "x-trace-id": trace_id }); };
  res.on("finish", () => { if (u.pathname.startsWith("/api/")) logRequest({ ...rec, status: rec.status ?? res.statusCode, ms: Date.now() - t0 }); });
  return route(req, res, u, rec);
}

const KS_MSG = { maintenance: "Hệ thống đang tạm dừng (kill switch = maintenance). Vui lòng thử lại sau.", offline: "Đang tắt gọi model (kill switch = offline): chỉ dùng chế độ offline." };

async function route(req, res, u, rec) {
  const ks = killSwitch();
  try {
    if (u.pathname === "/api/health") return json(res, ks === "maintenance" ? 503 : 200, health({ hasKey: Boolean(process.env.DEEPSEEK_API_KEY), kbChunks: loadIndex().N }));
    if (u.pathname === "/api/metrics") return json(res, 200, metrics());
    if (u.pathname === "/api/feedback" && req.method === "POST") {
      let body = ""; for await (const chunk of req) { body += chunk; if (body.length > 4000) return json(res, 413, { error: "Phản hồi quá dài" }); }
      let fb; try { fb = JSON.parse(body || "{}"); } catch { return json(res, 400, { error: "JSON không hợp lệ" }); }
      return json(res, 200, { ok: true, saved: recordFeedback(fb, rec.trace_id) });
    }
    if (ks === "maintenance" && u.pathname.startsWith("/api/") && u.pathname !== "/api/policies") return json(res, 503, { error: KS_MSG.maintenance, kill_switch: ks });
    if (u.pathname === "/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(PAGE); }
    if (u.pathname === "/api/claims") {
      useDataset(u.searchParams.get("ds"));
      return json(res, 200, { hasKey: Boolean(process.env.DEEPSEEK_API_KEY), claims: loadClaims().map((c) => ({ id: c.claim_id, policy: c.policy_id, submitted: c.submitted_at, attachments: c.attachments, text: c.notice_text })) });
    }
    if (u.pathname === "/api/triage") {
      useDataset(u.searchParams.get("ds"));
      const asked = u.searchParams.get("mode") === "online";
      const online = asked && ks === "off";
      if (online && !process.env.DEEPSEEK_API_KEY) return json(res, 400, { error: ON_VERCEL ? "Chưa đặt biến môi trường DEEPSEEK_API_KEY trên Vercel" : "Thiếu DEEPSEEK_API_KEY trong .env" });
      const r = await triageClaim(u.searchParams.get("id"), { provider: online ? "deepseek" : "offline" });
      Object.assign(rec, { mode: online ? "online" : "offline", claim_id: r.claim_id, route: r.route, degraded: Boolean(r.degraded) });
      return json(res, 200, { ...r, trace_id: rec.trace_id, ...(asked && !online ? { forced_offline: KS_MSG.offline } : {}) });
    }
    if (u.pathname === "/submit") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(SUBMIT_PAGE); }
    if (u.pathname === "/api/policies") {
      return json(res, 200, listPolicies().map((id) => { const pol = loadPolicy(id); return { id, product: pol.product, period: pol.period, docs: pol.required_documents }; }));
    }
    if (u.pathname === "/api/submit" && req.method === "POST") {
      let body = ""; for await (const chunk of req) { body += chunk; if (body.length > 20000) return json(res, 413, { error: "Hồ sơ quá dài" }); }
      const r = validateClaim(JSON.parse(body || "{}"));
      if (r.error) return json(res, 400, r);
      const file = DATASETS.samples;
      const text = readFileSync(file, "utf8");
      appendFileSync(file, (text.endsWith("\n") || !text ? "" : "\n") + JSON.stringify(r.claim) + "\n");
      return json(res, 200, { ok: true, claim: r.claim });
    }
    if (u.pathname === "/kb") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(KB_PAGE); }
    if (u.pathname === "/api/kb") {
      const q = String(u.searchParams.get("q") ?? "").trim().slice(0, 400);
      if (q.length < 4) return json(res, 400, { error: "Câu hỏi quá ngắn" });
      const asked = u.searchParams.get("gen") === "deepseek";
      const online = asked && ks === "off";
      if (online && !process.env.DEEPSEEK_API_KEY) return json(res, 400, { error: ON_VERCEL ? "Chưa đặt biến môi trường DEEPSEEK_API_KEY trên Vercel" : "Thiếu DEEPSEEK_API_KEY trong .env" });
      const product = ["auto", "health"].includes(u.searchParams.get("product")) ? u.searchParams.get("product") : undefined;
      const r = await kbAnswer(q, { gen: online ? "deepseek" : "extractive", chat: deepseekChat, product });
      const multi = agenticSearch(q, { product });
      Object.assign(rec, { mode: online ? "online" : "offline", found: r.found, grounded: r.verify.ok, usd: +usd(r.usage).toFixed(6), model: r.model, pinned: online ? RELEASE.models_pinned.kb_answer : undefined });
      return json(res, 200, { ...r, trace_id: rec.trace_id, ...(asked && !online ? { forced_offline: KS_MSG.offline } : {}), subs: multi.subs.length > 1 ? multi.subs.map(({ sub, sources, stop, answer }) => ({ sub, sources, stop, answer })) : null });
    }
    if (u.pathname === "/api/ask") {
      const q = (u.searchParams.get("q") ?? "").slice(0, 600);
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
      if (ks !== "off") { send("fail", { error: KS_MSG[ks] }); return res.end(); }
      if (!process.env.DEEPSEEK_API_KEY) { send("fail", { error: ON_VERCEL ? "Chưa đặt biến môi trường DEEPSEEK_API_KEY trên Vercel" : "Thiếu DEEPSEEK_API_KEY trong .env" }); return res.end(); }
      if (busy) { send("fail", { error: "Đang chạy một câu khác, đợi xong rồi hỏi tiếp." }); return res.end(); }
      busy = true;
      useDataset(u.searchParams.get("ds"));
      const db = await connectClaimsDb({ transport: DB_TRANSPORT, role: "auditor" });
      try {
        const r = await answerRequest({ request: q, chat: deepseekChat, db, cfg: loadConfig(), runsDir: RUNS, onEvent: (e) => send("ev", e) });
        Object.assign(rec, { mode: "online", route: r.route, usd: r.budget?.cost_usd ?? 0, run_id: r.run_id });
        send("done", { trace_id: rec.trace_id, route: r.route, status: r.status, confidence: r.confidence, answer: r.answer, memo: r.memo, run_id: r.run_id, verdicts: r.verdicts, subtasks: (r.subtasks ?? []).map((s) => ({ id: s.id, worker: s.worker, claim_id: s.claim_id, ok: s.ok, checks: s.report?.checks })) });
      } catch (e) { send("fail", { error: String(e.message ?? e) }); }
      finally { busy = false; await db.close(); res.end(); }
      return;
    }
    json(res, 404, { error: "not found" });
  } catch (e) { rec.error = String(e.message ?? e).slice(0, 200); json(res, 500, { error: String(e.message ?? e), trace_id: rec.trace_id }); }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  http.createServer(handler).listen(port, "127.0.0.1", () => console.log(`Claims app at http://127.0.0.1:${port}`));
}

const CSS = `
:root{--bg:#f6f5f1;--card:#fff;--ink:#1d1d1b;--mute:#6b6a65;--line:#e3e1da;--acc:#1f5f8b;--ok:#2e7d4f;--warn:#a3620a;--bad:#b3261e}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--ink)}
header{padding:14px 20px;border-bottom:1px solid var(--line);background:var(--card);display:flex;gap:16px;align-items:center;flex-wrap:wrap}
h1{font-size:17px;margin:0}main{display:grid;grid-template-columns:minmax(280px,380px) 1fr;gap:16px;padding:16px 20px}
@media(max-width:820px){main{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px}
.claim{border-bottom:1px solid var(--line);padding:10px 0}.claim:last-child{border:0}.claim b{font-size:14px}
.claim p{margin:4px 0;color:var(--mute);font-size:13px}button{font:inherit;border:1px solid var(--acc);background:var(--acc);color:#fff;border-radius:7px;padding:6px 12px;cursor:pointer}
button.ghost{background:#fff;color:var(--acc);padding:3px 9px;font-size:13px}button:disabled{opacity:.5;cursor:wait}
textarea{width:100%;font:inherit;padding:8px;border:1px solid var(--line);border-radius:7px;min-height:64px}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.chip{font-size:12px;border:1px solid var(--line);border-radius:99px;padding:2px 9px;background:#fff;cursor:pointer;color:var(--ink)}
#log{font:12px/1.5 ui-monospace,monospace;background:#1d1d1b;color:#e8e6df;border-radius:7px;padding:10px;max-height:260px;overflow:auto;white-space:pre-wrap;margin-top:10px}
.pill{display:inline-block;font-size:12px;border-radius:99px;padding:1px 8px;margin-right:4px;background:#eef3f7;color:var(--acc)}
.pill.ok{background:#e8f3ec;color:var(--ok)}.pill.warn{background:#fbf0e1;color:var(--warn)}.pill.bad{background:#fbe9e7;color:var(--bad)}
.result h3{margin:14px 0 6px;font-size:15px}.result li{margin:4px 0}.src{color:var(--mute);font-size:12px}
.verdict{border:1px solid var(--line);border-left:4px solid var(--acc);border-radius:8px;padding:10px 12px;margin:10px 0;background:#fbfbf9}
.verdict.ok{border-left-color:var(--ok)}.verdict.bad{border-left-color:var(--bad)}.verdict.warn{border-left-color:var(--warn)}
.verdict .big{font-size:17px;font-weight:700}.fb{font-size:13px;color:var(--mute);margin-top:8px}.fb input{font:inherit;font-size:13px;padding:3px 6px;border:1px solid var(--line);border-radius:6px;width:220px}.verdict ul{margin:6px 0 0;padding-left:18px}
.tri{margin-top:8px;font-size:13px;background:#faf9f6;border:1px solid var(--line);border-radius:7px;padding:8px}

nav a{color:var(--acc)}label{display:block;margin:10px 0 4px;font-weight:600;font-size:14px}header label{display:inline;margin:0;font-weight:400}
select,input[type=date]{font:inherit;padding:6px;border:1px solid var(--line);border-radius:7px}
.docs label{display:inline-flex;gap:5px;font-weight:400;margin:4px 12px 4px 0}
`;

const FEEDBACK_JS = `function fbBox(target,about){return '<div class="fb" data-t="'+esc(target)+'" data-a="'+esc(about)+'">Câu trả lời này có đúng không? <button class="ghost" onclick="fbSend(this,\\'up\\')">👍</button> <button class="ghost" onclick="fbSend(this,\\'down\\')">👎</button> <input placeholder="góp ý (không bắt buộc)" maxlength="500"></div>'}
async function fbSend(btn,rating){const d=btn.parentElement;const r=await fetch("/api/feedback",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({target:d.dataset.t,about:d.dataset.a,rating,comment:d.querySelector("input").value})}).then(r=>r.json()).catch(()=>({}));d.innerHTML=r.ok?'<span class="pill ok">Đã ghi phản hồi, cảm ơn bạn</span>':'<span class="pill bad">Chưa gửi được</span>'}`;

const NAV = `<nav><a href="/">Hồ sơ</a> · <a href="/submit">Nộp hồ sơ</a> · <a href="/kb">Tra cứu sổ tay</a></nav>`;

const PAGE = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Claims agent</title><style>${CSS}</style></head><body>
<header><h1>Claims agent</h1>${NAV}
<label>Dữ liệu <select id="ds"><option value="samples">File mẫu (6 hồ sơ)</option><option value="default">Dữ liệu gốc của dự án</option></select></label>
<span id="key" class="pill"></span></header>
<main><section class="card"><b>Hồ sơ</b><div id="claims"></div></section>
<section class="card"><b>Hỏi điều phối viên</b>
<textarea id="q">So sánh CLM-102 và CLM-106: hồ sơ nào được bồi thường, có dấu hiệu gì cần thẩm định viên xem?</textarea>
<div class="chips" id="sugg"></div><button id="ask">Hỏi</button> <span id="st" class="src"></span>
<div id="log" hidden></div><div id="out" class="result"></div></section></main>
<script>
const $=s=>document.querySelector(s),esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
${FEEDBACK_JS}
const SUGG=["Trạng thái CLM-101?","CLM-103 có được bồi thường không?","CLM-105 còn thiếu giấy tờ gì?","Tóm tắt hồ sơ CLM-999","So sánh CLM-101, CLM-104 và CLM-105 cho thẩm định viên"];
$("#sugg").innerHTML=SUGG.map(s=>'<button class="chip">'+esc(s)+'</button>').join("");
$("#sugg").onclick=e=>{if(e.target.matches(".chip"))$("#q").value=e.target.textContent};
const cls=d=>d==="covered"?"ok":d==="not_covered"?"bad":"warn";
async function load(){const r=await fetch("/api/claims?ds="+$("#ds").value).then(r=>r.json());
 $("#key").textContent=r.hasKey?"DeepSeek: có key":"DeepSeek: chưa có key (chỉ chạy offline)";$("#key").className="pill "+(r.hasKey?"ok":"warn");
 $("#claims").innerHTML=r.claims.map(c=>'<div class="claim"><b>'+c.id+'</b> <span class="src">'+c.policy+' · nộp '+c.submitted+'</span> <button class="ghost" data-id="'+c.id+'" data-mode="offline">Phân loại offline</button> <button class="ghost" data-id="'+c.id+'" data-mode="online"'+(r.hasKey?'':' disabled title="Chưa có DEEPSEEK_API_KEY"')+'>Phân loại online</button><p>'+esc(c.text)+'</p><p>Đính kèm: '+esc(c.attachments.join(", "))+'</p><div class="tri" hidden></div></div>').join("")}
$("#ds").onchange=load;
$("#claims").onclick=async e=>{const id=e.target.dataset.id,mode=e.target.dataset.mode;if(!id)return;const box=e.target.closest(".claim").querySelector(".tri");box.hidden=false;box.textContent=mode==="online"?"Đang gọi DeepSeek (5–30 giây)…":"Đang chạy…";
 e.target.disabled=true;const r=await fetch("/api/triage?ds="+$("#ds").value+"&id="+id+"&mode="+mode).then(r=>r.json()).catch(err=>({error:String(err)}));e.target.disabled=false;if(r.error){box.innerHTML='<span class="pill bad">'+esc(r.error)+'</span>';return}
 const d=r.coverage??{},x=r.extraction??{};
 const head='<div class="src">Chế độ: '+(mode==="online"?"online · "+esc(r.provider):"offline · quy tắc")+'</div>'+(r.degraded?'<div><span class="pill bad">DeepSeek lỗi ('+esc(r.degraded.reason)+') → đã dùng dự phòng offline</span></div>':'');
 box.innerHTML=head+'<span class="pill '+(r.route==="fast_track"?"ok":"warn")+'">'+esc(r.route)+'</span>'+(d.decision?'<span class="pill '+cls(d.decision)+'">'+esc(d.decision)+'</span>':'')+'<div>'+esc((r.reasons||[]).join("; "))+'</div><div class="src">'+esc([x.incident_type,x.incident_date,x.amount_stated?x.amount_claimed_vnd.toLocaleString("vi-VN")+" đ":"không nêu số tiền"].join(" · "))+'</div>'+((d.summary)?'<div>'+esc(d.summary)+'</div>':'')+((r.missingDocs||[]).length?'<div><b>Thiếu giấy tờ:</b> '+esc(r.missingDocs.join(", "))+'</div>':'')+(r.forced_offline?'<div class="src">'+esc(r.forced_offline)+'</div>':'')+fbBox("triage:"+(r.trace_id||""),r.claim_id)};
const VND=n=>n==null?null:Number(n).toLocaleString("vi-VN")+" đ";
// bold the parts an adjuster scans for: decisions, money, expiry/waiting/missing-document words
const strong=t=>esc(t).replace(/(\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?\\s*(?:đồng|đ|VNĐ|VND)|[Kk]hông được bồi thường|[Đđ]ược bồi thường một phần|[Đđ]ược bồi thường|[Cc]hưa đủ căn cứ|không thuộc phạm vi|thuộc phạm vi|ngoài thời hạn hợp đồng|hết hạn|thời gian chờ|còn thiếu|[Tt]hiếu [^.;:]*giấy tờ[^.;:]*)/g,"<strong>$1</strong>");
const verdictHtml=v=>{const c=v.decision==="covered"?"ok":v.decision==="not_covered"?"bad":"warn";
 return '<div class="verdict '+c+'"><div class="big">'+esc(v.claim_id)+': '+esc(v.decision_vi||"chưa có kết luận")+'</div>'
 +(v.payout_vnd!=null?'<div>Ước tính nhận: <strong style="font-size:17px">'+VND(v.payout_vnd)+'</strong>'+(v.claimed_vnd?' <span class="src">(yêu cầu '+VND(v.claimed_vnd)+')</span>':'')+'</div>':'')
 +(v.basis?'<div class="src">Cách tính: '+esc(v.basis)+'</div>':'')
 +(v.issues.length?'<ul>'+v.issues.map(i=>'<li><strong>'+esc(i)+'</strong></li>').join("")+'</ul>':'')
 +'<div class="src">Số ước tính bằng code trước thẩm định, không phải số chi trả chính thức.</div></div>'};
const line=e=>{const t=e.subtask?"["+e.subtask+"] ":"";switch(e.type){case"route":return"route → "+e.route+" ("+e.why+")";case"plan":return"kế hoạch: "+e.kept+"/"+e.proposed+" phần việc";case"delegate":return t+"giao "+e.worker+" "+e.claim_id;case"worker_done":return t+"xong ok="+e.ok+" "+(e.tokens??"")+" token";case"policy_check":return"["+e.subtask+"] kiểm tra code "+e.claim_id+": "+(e.checks.join(", ")||"không có vấn đề");case"retry":return e.label+": thử lại lần "+e.attempt;case"call_error":return e.label+": lỗi "+e.reason;case"evaluation":return"chấm vòng "+e.round+": "+e.score;case"exit":return"xong: "+e.status+" · "+e.tokens+" token · $"+e.cost_usd+" · "+e.seconds+"s";default:return null}};
$("#ask").onclick=()=>{const q=$("#q").value.trim();if(!q)return;$("#ask").disabled=true;$("#out").innerHTML="";const log=$("#log");log.hidden=false;log.textContent="";$("#st").textContent="Đang chạy (10–60 giây)…";
 const es=new EventSource("/api/ask?ds="+$("#ds").value+"&q="+encodeURIComponent(q));
 const end=()=>{es.close();$("#ask").disabled=false;$("#st").textContent=""};
 es.addEventListener("ev",m=>{const s=line(JSON.parse(m.data));if(s){log.textContent+=s+"\\n";log.scrollTop=1e9}});
 es.addEventListener("fail",m=>{$("#out").innerHTML='<p class="pill bad">'+esc(JSON.parse(m.data).error)+'</p>';end()});
 es.addEventListener("done",m=>{const r=JSON.parse(m.data);let h='<p><span class="pill">'+esc(r.route)+'</span><span class="pill '+(r.status==="complete"?"ok":"warn")+'">'+esc(r.status)+'</span>'+(r.confidence?'<span class="pill">'+esc(r.confidence)+'</span>':'')+'</p>';
  h+=(r.verdicts||[]).filter(v=>v.decision).map(verdictHtml).join("");
  if(r.memo){h+='<h3>Trả lời</h3><p>'+strong(r.memo.summary)+'</p><h3>Chi tiết</h3><ul>'+r.memo.points.map(p=>'<li>'+strong(p.text)+' <span class="src">['+p.sources.join(", ")+']</span></li>').join("")+'</ul><h3>Bước tiếp theo</h3><p>'+strong(r.memo.next_step)+'</p>'+(r.memo.gaps.length?'<h3>Còn để mở</h3><ul>'+r.memo.gaps.map(g=>'<li><span class="src">'+g.subtask+'</span> '+esc(g.note)+'</li>').join("")+'</ul>':'')}
  else h+='<p>'+strong(r.answer)+'</p>';
  h+='<p class="src">Lần chạy: runs/'+esc(r.run_id)+'</p>'+fbBox("ask:"+(r.trace_id||""),r.run_id||"");$("#out").innerHTML=h;end()});
 es.onerror=()=>{if(es.readyState===2)end()}};
load();
</script></body></html>`;

const SUBMIT_PAGE = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Nộp hồ sơ · Claims agent</title><style>${CSS}</style></head><body>
<header><h1>Claims agent</h1>${NAV}</header>
<main style="grid-template-columns:minmax(0,720px)"><form class="card" id="f">
<b>Nộp hồ sơ bồi thường mới</b>
<p class="src">Hồ sơ được thêm vào file mẫu <code>data/samples/test-claims.jsonl</code> với mã kế tiếp (CLM-107, CLM-108…). Dữ liệu gốc của dự án không bị đổi.</p>
<label for="pol">Hợp đồng</label><select id="pol" required></select> <span id="polinfo" class="src"></span>
<label for="date">Ngày nộp</label><input type="date" id="date" required>
<label for="ch">Kênh</label><select id="ch"><option value="portal">Cổng thông tin</option><option value="app">Ứng dụng</option><option value="hotline">Tổng đài</option><option value="email">Email</option></select>
<label for="txt">Lời khai của khách</label><textarea id="txt" rows="6" required minlength="20" maxlength="3000" placeholder="Ví dụ: Ngày 22/12/2026 xe tôi bị va chạm ở Cầu Giấy, vỡ đèn pha. Báo giá 8.000.000 đồng."></textarea>
<label>Giấy tờ đính kèm</label><div class="docs" id="docs"></div><p class="src" id="need"></p>
<button type="submit" id="go">Nộp hồ sơ</button> <span id="msg"></span>
</form></main>
<script>
const $=s=>document.querySelector(s),esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const NAMES={claim_form:"Đơn yêu cầu",photos:"Ảnh hiện trường",driver_license:"Giấy phép lái xe",vehicle_registration:"Đăng ký xe",repair_quote:"Báo giá sửa chữa",police_report:"Biên bản công an",discharge_paper:"Giấy ra viện",invoice:"Hóa đơn",itemized_bill:"Bảng kê chi phí",prescription:"Đơn thuốc",accident_report:"Biên bản tai nạn"};
const AUTO=["claim_form","photos","driver_license","vehicle_registration","repair_quote","police_report"],HEALTH=["claim_form","discharge_paper","invoice","itemized_bill","prescription","accident_report"];
let POL=[];
$("#date").value=new Date().toISOString().slice(0,10);
function drawDocs(){const p=POL.find(x=>x.id===$("#pol").value);if(!p)return;
 $("#polinfo").textContent=(p.product==="auto"?"Xe cơ giới":"Sức khoẻ")+" · hiệu lực "+p.period.start+" → "+p.period.end;
 $("#docs").innerHTML=(p.product==="auto"?AUTO:HEALTH).map(d=>'<label><input type="checkbox" value="'+d+'"'+(d==="claim_form"?" checked":"")+'> '+NAMES[d]+'</label>').join("");
 $("#need").textContent="Giấy tờ bắt buộc theo loại sự việc: "+Object.entries(p.docs).map(([k,v])=>k+": "+v.map(d=>NAMES[d]||d).join(", ")).join(" | ")}
fetch("/api/policies").then(r=>r.json()).then(ps=>{POL=ps;$("#pol").innerHTML=ps.map(p=>'<option value="'+p.id+'">'+p.id+'</option>').join("");drawDocs()});
$("#pol").onchange=drawDocs;
$("#f").onsubmit=async e=>{e.preventDefault();$("#go").disabled=true;$("#msg").innerHTML="";
 const body={policy_id:$("#pol").value,submitted_at:$("#date").value,channel:$("#ch").value,notice_text:$("#txt").value,attachments:[...document.querySelectorAll("#docs input:checked")].map(i=>i.value)};
 const r=await fetch("/api/submit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}).then(r=>r.json()).catch(err=>({error:String(err)}));
 $("#go").disabled=false;
 if(r.error){$("#msg").innerHTML='<span class="pill bad">'+esc(r.error)+'</span>';return}
 $("#msg").innerHTML='<span class="pill ok">Đã nộp '+esc(r.claim.claim_id)+'</span> <a href="/">Xem và phân loại</a>';$("#txt").value=""};
</script></body></html>`;

const KB_PAGE = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tra cứu sổ tay · Claims agent</title><style>${CSS}
.q{display:flex;gap:8px}.q input{flex:1;font:inherit;padding:8px;border:1px solid var(--line);border-radius:7px}
.ans{font-size:16px;margin:10px 0}.cite{font-size:12px;background:#eef3f7;color:var(--acc);border-radius:5px;padding:0 5px}
.chunk{border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin:6px 0;font-size:13px}.chunk b{font-size:12px}</style></head><body>
<header><h1>Claims agent</h1>${NAV}</header>
<main style="grid-template-columns:minmax(0,820px)"><div class="card">
<b>Tra cứu sổ tay nghiệp vụ bồi thường (RAG)</b>
<p class="src">Trả lời chỉ từ 12 tài liệu sổ tay và điều khoản hợp đồng (dữ liệu giả lập), có trích nguồn. Offline: trích nguyên câu, 0 đ. DeepSeek: model viết câu trả lời, code kiểm từng trích dẫn.</p>
<form class="q" id="f"><input id="q" placeholder="Ví dụ: Thẩm định viên được duyệt chi tối đa bao nhiêu?" required minlength="4" maxlength="400">
<select id="prod"><option value="">Mọi sản phẩm</option><option value="auto">Xe cơ giới</option><option value="health">Sức khoẻ</option></select>
<select id="gen"><option value="extractive">Offline</option><option value="deepseek">DeepSeek</option></select><button id="go">Hỏi</button></form>
<div class="chips" id="ex"></div><div id="out"></div></div></main>
<script>
const $=s=>document.querySelector(s),esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
${FEEDBACK_JS}
const EX=["Dấu hiệu thủy kích là gì?","Phải phản hồi khách hàng lần đầu trong bao lâu?","Hóa đơn viết tay có được chấp nhận không?","Mất gương có được đền không, và phải báo trong mấy ngày?","Phí bảo hiểm xe máy một năm là bao nhiêu?"];
$("#ex").innerHTML=EX.map(x=>'<span class="chip">'+esc(x)+'</span>').join("");
document.querySelectorAll("#ex .chip").forEach(c=>c.onclick=()=>{$("#q").value=c.textContent;$("#f").requestSubmit()});
const cites=t=>esc(t).replace(/\\[([A-Z]{2}-[^\\]\\s]+)\\]/g,'<span class="cite">$1</span>');
$("#f").onsubmit=async e=>{e.preventDefault();$("#go").disabled=true;$("#out").innerHTML='<p class="src">Đang tra cứu…</p>';
 const r=await fetch("/api/kb?q="+encodeURIComponent($("#q").value)+"&gen="+$("#gen").value+"&product="+$("#prod").value).then(r=>r.json()).catch(err=>({error:String(err)}));
 $("#go").disabled=false;
 if(r.error){$("#out").innerHTML='<span class="pill bad">'+esc(r.error)+'</span>';return}
 let h='<div class="verdict '+(r.found?"ok":"warn")+'"><div class="ans">'+cites(r.answer)+'</div>'+
  '<span class="pill '+(r.verify.ok?"ok":"bad")+'">'+(r.verify.ok?"trích dẫn đã kiểm":"trích dẫn chưa đạt: "+esc(r.verify.problems.join("; ")))+'</span>'+
  (r.abstained_by?'<span class="pill warn">từ chối tại cổng truy xuất (không gọi model)</span>':'')+
  '<span class="pill">'+(r.usage?(r.usage.prompt_tokens+" token vào / "+r.usage.completion_tokens+" ra"):"0 đ")+' · '+r.ms+' ms</span>'+(r.forced_offline?'<div class="src">'+esc(r.forced_offline)+'</div>':'')+fbBox("kb:"+(r.trace_id||""),r.question)+'</div>';
 if(r.subs)h+='<h3>Tách câu hỏi (agentic RAG)</h3>'+r.subs.map(s=>'<div class="chunk"><b>'+esc(s.sub)+'</b> · dừng: '+esc(s.stop)+'<br>'+cites(s.answer)+'</div>').join("");
 h+='<h3>Đoạn đã truy xuất (top '+r.retrieved.length+', độ phủ câu hỏi '+r.confidence.coverage+')</h3>'+r.retrieved.map(c=>'<div class="chunk"><b>'+esc(c.id)+'</b> · điểm '+c.score+' · hiệu lực '+esc(c.effective_date)+(c.superseded_by?' · <span class="pill warn">đã bị '+esc(c.superseded_by)+' thay thế</span>':'')+'</div>').join("");
 $("#out").innerHTML=h};
</script></body></html>`;
