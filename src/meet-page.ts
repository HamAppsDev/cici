// The sign-up grid people fill in for a /meet poll (opened from "Add my availability" with a personal link).
// Tap a square, a day or a time; with a mouse, drag. Every change saves itself to POST /meet/save.

export interface GridData {
  token: string
  title: string
  about: string
  /** row labels, top to bottom */
  rows: string[]
  /** one column per day; null = that time has passed */
  days: { week: string; date: string; slots: (number | null)[] }[]
  mine: number[]
  others: { name: string; free: number[] }[]
}

export function gridPage(data: GridData): string {
  const json = JSON.stringify(data).replace(/</g, '\\u003c')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>When are you free? · HamApps</title><link rel="icon" href="https://hamapps.dev/favicon.ico">
<style>
*{box-sizing:border-box}
body{margin:0;background:#102e64;color:#f8f4ee;font:16px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;padding-bottom:72px}
header{display:flex;gap:14px;align-items:center;max-width:900px;margin:0 auto;padding:18px 16px 10px}
header img{width:60px;height:60px}h1{font-size:1.35rem;margin:0;overflow-wrap:anywhere}header p{margin:2px 0 0;opacity:.8;font-size:.92rem}
main{max-width:900px;margin:0 auto;padding:0 16px}
.tabs{display:flex;gap:8px;margin:8px 0}
.tabs button{flex:1;max-width:220px;padding:10px;border-radius:999px;border:2px solid #e3c06f;background:none;color:#f8f4ee;font:inherit;font-weight:700;cursor:pointer}
.tabs button[aria-selected=true]{background:#e3c06f;color:#102e64}
#hint{margin:6px 0 10px;font-size:.92rem;min-height:2.8em}
#wrap{overflow-x:auto;background:#f8f4ee;border-radius:14px;padding:8px}
table{border-collapse:separate;border-spacing:4px;width:100%;user-select:none;-webkit-user-select:none}
th{padding:0;font-weight:600;color:#102e64}
th button{width:100%;min-height:36px;border:0;background:none;color:inherit;font:inherit;font-size:.86rem;cursor:pointer;border-radius:8px;white-space:nowrap}
thead th button{line-height:1.2;padding:4px 2px}thead small{display:block;font-weight:500}
tbody th{position:sticky;left:0;background:#f8f4ee;width:74px;z-index:1}tbody th button{text-align:right;padding-right:6px}
td{padding:0;min-width:58px}
td button{display:block;width:100%;height:36px;border:1px solid #c9c3b8;border-radius:8px;background:#fff;color:#102e64;font:inherit;font-weight:700;cursor:pointer}
td button[aria-pressed=true]{background:#2e7d4f;border-color:#2e7d4f;color:#fff}
td button:disabled{background:#e6e1d8;border-color:#e6e1d8;cursor:default}
td button.pick{outline:3px solid #e3c06f}
button:focus-visible{outline:3px solid #3b82f6;outline-offset:1px}
footer{position:fixed;z-index:5;inset:auto 0 0;background:#0b2149;padding:12px 16px;display:flex;gap:12px;align-items:center;justify-content:center;min-height:56px}
footer button{white-space:nowrap;border:2px solid #f8f4ee;background:none;color:#f8f4ee;border-radius:999px;padding:6px 14px;font:inherit;cursor:pointer}
.bad{color:#ffb4a9;font-weight:700}
</style></head><body>
<header><img src="https://hamapps.dev/hamapps-logo-white.png" alt="Cici, the HamApps mascot"><div><h1 id="title"></h1><p id="about"></p></div></header>
<main>
<div class="tabs" role="tablist"><button role="tab" id="t-mine" aria-selected="true">My times</button><button role="tab" id="t-all" aria-selected="false">Everyone</button></div>
<p id="hint" aria-live="polite"></p><div id="wrap"><table><thead id="head"></thead><tbody id="body"></tbody></table></div>
</main>
<footer><span id="state" role="status">Nothing to save yet</span><button id="clear">Clear</button></footer>
<script>
const D=${json};
const $=(id)=>document.getElementById(id),mine=new Set(D.mine),cells=new Map();let view='mine',timer,saving=false,again=false;
$('title').textContent=D.title;$('about').textContent=D.about;
const el=(tag,text,parent)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(parent)parent.append(e);return e};
const hr=el('tr','',$('head'));el('td','',hr);
D.days.forEach((d)=>{const b=el('button','',el('th','',hr));b.append(d.week);el('small',d.date,b);b.title='Whole day';b.onclick=()=>all(d.slots)});
D.rows.forEach((r,n)=>{const tr=el('tr','',$('body'));const b=el('button',r,el('th','',tr));b.title='This time every day';b.onclick=()=>all(D.days.map((d)=>d.slots[n]));
  D.days.forEach((d)=>{const c=el('button','',el('td','',tr)),s=d.slots[n];if(s===null){c.disabled=true;c.setAttribute('aria-label','Passed');return}c.dataset.s=s;c.dataset.name=d.week+' '+d.date+', '+r;cells.set(s,c)})});
function all(slots){if(view!=='mine')return;slots=slots.filter((s)=>s!==null);const on=!slots.every((s)=>mine.has(s));slots.forEach((s)=>on?mine.add(s):mine.delete(s));draw();soon()}
const free=(s)=>[...(mine.has(s)?['You']:[]),...D.others.filter((o)=>o.free.includes(s)).map((o)=>o.name)];
const none=D.others.filter((o)=>!o.free.length).map((o)=>o.name);
function draw(){
  const total=D.others.length+(mine.size?1:0);
  for(const [s,c] of cells){const n=free(s).length;c.classList.remove('pick');
    if(view==='mine'){c.style.cssText='';c.textContent=mine.has(s)?'✓':'';c.setAttribute('aria-pressed',mine.has(s));c.setAttribute('aria-label',c.dataset.name)}
    else{const p=total?n/total:0;c.removeAttribute('aria-pressed');c.textContent=n||'';c.style.background=n?'rgba(46,125,79,'+(.15+.85*p)+')':'#fff';c.style.color=p>.5?'#fff':'#102e64';c.setAttribute('aria-label',c.dataset.name+': '+n+' free')}}
  $('hint').textContent=view==='mine'?"Tap every time you're free, or drag with a mouse. Tap a day or a time to fill the whole line.":total?'Darker means more people are free ('+total+' answered). Tap a square to see who.'+(none.length?' No times work for: '+none.join(', ')+'.':''):'Nobody has answered yet.';
  $('clear').hidden=view!=='mine'}
function show(v){view=v;$('t-mine').setAttribute('aria-selected',v==='mine');$('t-all').setAttribute('aria-selected',v==='all');draw()}
$('t-mine').onclick=()=>show('mine');$('t-all').onclick=()=>show('all');
$('clear').onclick=()=>{mine.clear();draw();soon()};
// Mouse: press and drag paints. Touch and keyboard: a click toggles, so the page can still scroll.
let paint=null,byMouse=false;
const at=(e)=>{const c=e.target.closest?.('td button');return c&&c.dataset.s?Number(c.dataset.s):null};
const put=(s)=>{if(paint?mine.has(s):!mine.has(s))return;paint?mine.add(s):mine.delete(s);draw();soon()};
$('body').addEventListener('pointerdown',(e)=>{byMouse=e.pointerType==='mouse'&&e.button===0;const s=at(e);if(!byMouse||s===null||view!=='mine')return;paint=!mine.has(s);put(s)});
$('body').addEventListener('pointerover',(e)=>{const s=at(e);if(paint!==null&&s!==null)put(s)});
addEventListener('pointerup',()=>{paint=null});addEventListener('pointercancel',()=>{paint=null});
$('body').addEventListener('click',(e)=>{const s=at(e);if(s===null)return;
  if(view==='all'){draw();cells.get(s).classList.add('pick');const f=free(s);$('hint').textContent=cells.get(s).dataset.name+': '+(f.length?f.join(', '):'nobody')+(f.length?' free':' is free');return}
  if(byMouse&&e.detail){return}mine.has(s)?mine.delete(s):mine.add(s);draw();soon()});
const state=(t,bad)=>{$('state').textContent=t;$('state').className=bad?'bad':''};
function soon(){state('Saving…');clearTimeout(timer);timer=setTimeout(save,600)}
async function save(){clearTimeout(timer);timer=0;if(saving){again=true;return}saving=true;
  try{const r=await fetch('/meet/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({t:D.token,free:[...mine]})});const j=await r.json().catch(()=>({}));
    if(r.ok){if(!timer&&!again)state('Saved ✓ You can close this.')}else state(j.error||"Couldn't save. Change a square to try again.",true)}
  catch{state("Couldn't save. Check your connection, then change a square to try again.",true)}
  saving=false;if(again){again=false;save()}}
// Leaving within the half second before a save: send it anyway.
addEventListener('pagehide',()=>{if(timer)navigator.sendBeacon('/meet/save',new Blob([JSON.stringify({t:D.token,free:[...mine]})],{type:'application/json'}))});
if(mine.size)state('Your saved times are ticked.');
draw();
</script></body></html>`
}
