{
const ROWS=4,COLS=3,CAP=ROWS*COLS;
const COLORS=['#00a86b','#d6336c','#1c7ed6','#f08c00','#7048e8','#0b7285','#c92a2a','#5c940d','#862e9c','#495057'];
const OLDKEY='jps-last-v1',LKEY='jps-last-runs-v2';
const $=i=>document.getElementById(i);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const colorOf=i=>COLORS[i%COLORS.length];
const fmtDate=d=>{const p=String(d||'').split('-');return p.length===3?`${+p[2]}/${+p[1]}`:''};

// runs: sparade körningar {id,name,date,stops,slots,nextId,updated}
let runs={};
let known=[];
let cur=null;
let dirty=false,saving=false,lastSaved=null;
let view='plan',hist=[],sel=null;
let store=null;
let db=null,me=null,ready=false;

function newRun(){
  const d=today();
  const n=Object.values(runs).filter(r=>r.date===d).length+1;
  return {id:uid(),name:'Körning '+n,date:d,stops:[],pos:{},nextId:1,updated:0};
}

// ---------- lagring ----------
const col=()=>'data/users/'+me;
async function persist(){
  if(!cur||saving||!ready)return;
  saving=true;status();
  cur.updated=Date.now();
  const copy=JSON.parse(JSON.stringify(cur));
  runs[cur.id]=copy;
  try{
    if(store==='db'){
      await db.doc(col()+'/'+copy.id).set(copy);
      await db.doc(col()+'/_known').set({list:known});
    }else{
      localStorage.setItem(LKEY,JSON.stringify({runs,known}));
    }
    if(cur.id===copy.id)dirty=false;
    lastSaved=new Date();
  }catch(e){saving=false;status('Kunde inte spara. Tryck Spara för att försöka igen.');return;}
  saving=false;
  renderRuns();status();
}
let tmr=null;
function changed(){dirty=true;status();clearTimeout(tmr);if(ready)tmr=setTimeout(persist,800);}
async function removeRun(id){
  delete runs[id];
  try{
    if(store==='db')await db.doc(col()+'/'+id).delete();
    else localStorage.setItem(LKEY,JSON.stringify({runs,known}));
  }catch(e){}
}

function status(msg){
  let t=msg;
  if(!t){
    if(!ready)t='Laddar sparade körningar …';
    else if(saving)t='Sparar …';
    else if(dirty)t='Sparas strax …';
    else if(cur&&runs[cur.id])t='Sparad'+(lastSaved?' '+lastSaved.toLocaleTimeString('sv-SE',{hour:'2-digit',minute:'2-digit'}):'');
    else t='Inte sparad än';
    if(ready&&store==='local')t+=' · bara på den här enheten';
  }
  $('st').textContent=t;
}

function renderRuns(){
  const list=Object.values(runs).filter(r=>!cur||r.id!==cur.id).concat(cur?[cur]:[]);
  list.sort((a,b)=>(b.date.localeCompare(a.date))||(b.name.localeCompare(a.name,'sv',{numeric:true})));
  $('run').innerHTML=list.map(r=>`<option value="${esc(r.id)}"${cur&&r.id===cur.id?' selected':''}>${esc(r.name)} · ${fmtDate(r.date)}${runs[r.id]?'':' (ny)'}</option>`).join('');
  if(document.activeElement!==$('rname'))$('rname').value=cur?cur.name:'';
  $('del').disabled=!cur||!runs[cur.id];
  const d=today();
  const tabs=list.filter(r=>r.date===d||(cur&&r.id===cur.id)).sort((a,b)=>a.name.localeCompare(b.name,'sv',{numeric:true}));
  $('tabs').innerHTML=tabs.map(r=>`<button type="button" role="tab" data-id="${esc(r.id)}" aria-selected="${cur&&r.id===cur.id}">${esc(r.name)}</button>`).join('')+'<button type="button" class="add" data-new="1">+ Ny körning</button>';
}

function openRun(id){
  if(dirty&&ready){clearTimeout(tmr);persist();}
  cur=JSON.parse(JSON.stringify(runs[id]));
  hist=[];sel=null;dirty=false;lastSaved=null;
  renderRuns();render();status();
}

async function boot(){
  try{
    const d=JSON.parse(localStorage.getItem(LKEY)||'null');
    if(d){runs=d.runs||{};known=d.known||[];}
  }catch(e){}
  let old=null;
  try{old=JSON.parse(localStorage.getItem(OLDKEY)||'null');}catch(e){}
  const timeout=new Promise(r=>setTimeout(()=>r(null),10000));
  const dbp=(async()=>{
    const [d,u]=await Promise.all([window.claude?.use?.('db'),window.claude?.use?.('user')]);
    if(!d||!u)return null;
    const id=await u.id();if(!id)return null;
    db=d;me=id;
    const snap=await db.collection(col()).get();
    const got={};let k=null;
    snap.docs.forEach(x=>{const v=x.data();if(x.id==='_known')k=v.list||[];else if(v&&v.id)got[v.id]=v;});
    return {got,k};
  })().catch(()=>null);
  const res=await Promise.race([dbp,timeout]);
  if(res){
    store='db';
    const localRuns=runs;
    runs=res.got;known=[...new Set([...(res.k||[]),...known])];
    for(const r of Object.values(localRuns))if(!runs[r.id]){runs[r.id]=r;try{await db.doc(col()+'/'+r.id).set(r);}catch(e){}}
    try{localStorage.removeItem(LKEY);}catch(e){}
  }else store='local';
  ready=true;
  const keep=cur&&(cur.stops.length||runs[cur.id]);
  if(!keep){
    const latest=Object.values(runs).sort((a,b)=>b.updated-a.updated)[0];
    cur=latest?JSON.parse(JSON.stringify(latest)):newRun();
  }
  if(old&&Array.isArray(old.stops)&&old.stops.length){
    const r=newRun();let n=1;
    r.stops=old.stops.map(s=>({...s,id:s.id||n++}));r.nextId=n+100;r.slots=Array.isArray(old.slots)?old.slots:null;
    known=[...new Set([...known,...(old.known||[])])];
    cur=r;dirty=true;
    try{localStorage.removeItem(OLDKEY);}catch(e){}
  }
  if(dirty)persist();
  renderRuns();render();status();
}

// ---------- flaket ----------
// Varje rad är 6 halvrutor bred. En vagn tar 2 halvrutor och kan stå på hel ruta (0,2,4)
// eller mitt över skarven mellan två rutor (1,3).
const HALF=COLS*2;
function cages(){
  const out=[];
  for(let i=cur.stops.length-1;i>=0;i--){
    const s=cur.stops[i];
    for(let k=0;k<s.fr;k++)out.push({id:s.id+'-f'+k,si:i,t:'Frys'});
    for(let k=0;k<s.ky;k++)out.push({id:s.id+'-k'+k,si:i,t:'Kyl'});
  }
  return out;
}
const STARTS=[0,2,4,1,3];
const free=(occ,r,s)=>r>=0&&r<ROWS&&s>=0&&s<=HALF-2&&!occ[r][s]&&!occ[r][s+1];
const occupy=(L,c,r,s)=>{L.occ[r][s]=c;L.occ[r][s+1]=c;L.at[c.id]={c,r,s};};
const vacate=(L,c)=>{const p=L.at[c.id];if(!p)return;L.occ[p.r][p.s]=null;L.occ[p.r][p.s+1]=null;delete L.at[c.id];};
function fitAny(L){for(let r=0;r<ROWS;r++)for(const s of STARTS)if(free(L.occ,r,s))return [r,s];return null;}
function arrange(){
  if(!cur.pos&&cur.slots){ // äldre sparat format
    cur.pos={};cur.slots.forEach((id,n)=>{if(id&&!cur.pos[id])cur.pos[id]=[Math.floor(n/COLS),(n%COLS)*2];});
  }
  cur.slots=null;
  const L={occ:Array.from({length:ROWS},()=>Array(HALF).fill(null)),at:{},over:[]};
  const all=cages(),rest=[];
  for(const c of all){
    const p=cur.pos&&cur.pos[c.id];
    if(p&&free(L.occ,p[0],p[1]))occupy(L,c,p[0],p[1]);else rest.push(c);
  }
  // vagnar som inte dragits till flaket ligger kvar vid sitt stopp
  if(cur.pos==null){for(const c of rest){const f=fitAny(L);if(f)occupy(L,c,f[0],f[1]);else L.over.push(c);}}
  else L.over=rest;
  cur.pos=Object.fromEntries(Object.values(L.at).map(p=>[p.c.id,[p.r,p.s]]));
  return L;
}
const savePos=L=>{cur.pos=Object.fromEntries(Object.values(L.at).map(p=>[p.c.id,[p.r,p.s]]));};

function render(){
  if(!cur)return;
  const st=cur.stops;
  $('empty').hidden=st.length>0;
  const L=arrange();
  const left={};L.over.forEach(c=>(left[c.si]=left[c.si]||[]).push(c));
  $('list').innerHTML=st.map((s,i)=>{
    const ch=left[i]||[];
    return `<li style="--c:${colorOf(i)}">
    <span class="n">${i+1}</span>
    <span><span class="nm">${esc(s.nm)}</span> <span class="ct">${s.fr} frys · ${s.ky} kyl</span>
      ${ch.length?`<span class="chips">${ch.map(c=>`<span class="chip${sel===c.id?' sel':''}" data-id="${esc(c.id)}" role="button" tabindex="0" aria-label="${esc(s.nm)} ${c.t}, inte lastad">${c.t==='Frys'?'F':'K'}</span>`).join('')}</span>`:'<span class="chips done">Allt lastat ✓</span>'}</span>
    <span class="b"><button type="button" data-i="${i}" aria-label="Ta bort ${esc(s.nm)}">✕</button></span></li>`;}).join('');
  const placed=Object.values(L.at).sort((a,b)=>a.r-b.r||a.s-b.s);
  const fr=st.reduce((a,s)=>a+s.fr,0),ky=st.reduce((a,s)=>a+s.ky,0);
  $('tot').innerHTML=st.length?`<span><b>${st.length}</b> stopp</span><span><b>${fr}</b> frys · <b>${ky}</b> kyl</span><span><b>${placed.length}</b> vagnar på flaket</span>`:'';
  $('cap').textContent=`${ROWS} × ${COLS} rutor`;
  const freeCells=L.occ.reduce((a,row)=>a+row.filter(x=>!x).length,0)/2;
  $('warn').innerHTML=L.over.length>Math.floor(freeCells)?`<div class="warn" role="alert">${L.over.length} vagnar kvar men bara plats för ${Math.floor(freeCells)} till.</div>`:'';
  const ord=view==='order';
  const num=Object.fromEntries(placed.map((p,i)=>[p.c.id,i+1]));
  let h='';
  for(let r=0;r<ROWS;r++){
    h+=`<div class="row" data-r="${r}">`;
    for(let c=0;c<COLS;c++)h+=`<div class="slot" data-r="${r}" data-s="${c*2}" style="grid-column:${c*2+1}/span 2" aria-label="Ruta ${r*COLS+c+1}"></div>`;
    for(const p of placed.filter(p=>p.r===r)){
      const g=p.c,s=st[g.si],key=r+':'+p.s;
      h+=`<div class="slot f${sel===g.id?' sel':''}${p.s%2?' mid':''}" data-id="${esc(g.id)}" style="--c:${colorOf(g.si)};grid-column:${p.s+1}/span 2" role="button" tabindex="0" aria-label="${esc(s.nm)}, ${g.t}, stopp ${g.si+1}${p.s%2?', mellan två rutor':''}">
        <span class="o">${ord?'':'#'+(g.si+1)}</span>
        ${ord?`<span class="s" style="font-size:28px">${num[g.id]}</span><span class="t">${esc(s.nm)}</span>`:`<span class="s">${esc(s.nm)}</span><span class="t">${g.t}</span>`}
      </div>`;
    }
    h+='</div>';
  }
  $('bed').innerHTML=h;
  const sp=sel&&L.at[sel];
  const su=sel&&!sp&&L.over.some(c=>c.id===sel);
  if(!sp&&!su)sel=null;
  $('selbar').hidden=!sp;
  if(sp){
    $('nl').disabled=!free(Object.assign([],L.occ,{[sp.r]:L.occ[sp.r].map(x=>x===sp.c?null:x)}),sp.r,sp.s-1);
    $('nr').disabled=!free(Object.assign([],L.occ,{[sp.r]:L.occ[sp.r].map(x=>x===sp.c?null:x)}),sp.r,sp.s+1);
  }
  $('hint').textContent=su?'Tryck på en tom ruta på flaket för att lasta vagnen där.':sp?'Flytta en halv ruta med pilarna, eller tryck på en tom ruta.':(ord?'Siffran visar i vilken ordning vagnarna lastas in, från hytten mot dörren. ':'#-siffran är stoppnumret. ')+'Dra boxarna från stoppen upp på flaket, gärna mitt på en skarv.';
  $('v-plan').setAttribute('aria-pressed',!ord);
  $('v-order').setAttribute('aria-pressed',ord);
  $('undo').disabled=!hist.length;
  $('reset').disabled=!placed.length;
  $('fill').disabled=!L.over.length;
  $('kunder').innerHTML=known.map(k=>`<option value="${esc(k)}">`).join('');
}

const push=()=>{hist.push(JSON.stringify({stops:cur.stops,pos:cur.pos||{}}));if(hist.length>50)hist.shift()};
function edit(fn){push();fn();sel=null;render();changed();}

// Flytta vagn id till rad r, halvruta s. Vagnar som står i vägen flyttas till dess gamla plats.
function move(id,r,s){
  const L=arrange();let A=L.at[id];
  s=Math.max(0,Math.min(HALF-2,s));
  const D=[...new Set([L.occ[r][s],L.occ[r][s+1]].filter(Boolean))];
  if(!A){ // vagn från listan
    const c=L.over.find(x=>x.id===id);if(!c)return false;
    D.forEach(d=>vacate(L,d)); // det som stod där går tillbaka till listan
    occupy(L,c,r,s);push();savePos(L);changed();return true;
  }
  if(A.r===r&&A.s===s)return false;
  const o={r:A.r,s:A.s};
  vacate(L,A.c);
  D.forEach(d=>vacate(L,d));
  occupy(L,A.c,r,s);
  for(const d of D){
    let f=null;
    for(const t of [o.s,o.s-1,o.s+1])if(free(L.occ,o.r,t)){f=[o.r,t];break;}
    f=f||fitAny(L);
    if(!f)return false;
    occupy(L,d,f[0],f[1]);
  }
  push();savePos(L);changed();return true;
}
function nudge(dir){
  if(!sel)return;
  const L=arrange(),A=L.at[sel];if(!A)return;
  const occ=L.occ.map(row=>row.map(x=>x===A.c?null:x));
  if(free(occ,A.r,A.s+dir))move(sel,A.r,A.s+dir);
  render();
}

// Dra och släpp (mus och touch)
let drag=null;
const hl=document.createElement('div');hl.className='hl';
function spot(x,y){
  const row=document.elementFromPoint(x,y)?.closest('#bed .row');if(!row)return null;
  const b=row.getBoundingClientRect();
  const s=Math.max(0,Math.min(HALF-2,Math.round((x-b.left)/(b.width/HALF)-1)));
  return {row,r:+row.dataset.r,s};
}
document.addEventListener('pointerdown',e=>{
  const el=e.target.closest('#bed .slot.f, #list .chip');if(!el)return;
  e.preventDefault();
  drag={id:el.dataset.id,x:e.clientX,y:e.clientY,el,g:null,moved:false,to:null};
});
addEventListener('pointermove',e=>{
  if(!drag)return;
  if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<8)return;
  if(!drag.moved){
    drag.moved=true;sel=null;
    const g=drag.el.cloneNode(true);g.classList.add('drag');g.classList.remove('sel');
    g.style.setProperty('--w',drag.el.offsetWidth+'px');
    document.body.appendChild(g);drag.g=g;drag.el.classList.add('src');
  }
  drag.g.style.left=e.clientX+'px';drag.g.style.top=e.clientY+'px';
  drag.g.style.visibility='hidden';
  const t=spot(e.clientX,e.clientY);
  const overList=!t&&!!document.elementFromPoint(e.clientX,e.clientY)?.closest('#list');
  drag.g.style.visibility='';
  drag.to=t;drag.off=overList&&drag.el.classList.contains('f');
  $('list').classList.toggle('drop',drag.off);
  if(t){hl.style.gridColumn=`${t.s+1}/span 2`;t.row.appendChild(hl);}else hl.remove();
});
function endDrag(cancel){
  if(!drag)return;
  const d=drag;drag=null;
  d.g?.remove();hl.remove();$('list').classList.remove('drop');
  if(!d.moved){
    if(cancel)return;
    sel=sel===d.id?null:d.id;
    render();return;
  }
  if(!cancel&&d.to)move(d.id,d.to.r,d.to.s);
  else if(!cancel&&d.off)unplace(d.id);
  render();
}
addEventListener('pointerup',()=>endDrag(false));
addEventListener('pointercancel',()=>endDrag(true));
$('bed').addEventListener('click',e=>{
  const el=e.target.closest('.slot');
  if(!el||el.classList.contains('f')||!sel)return;
  move(sel,+el.dataset.r,+el.dataset.s);sel=null;render();
});
$('bed').addEventListener('keydown',e=>{
  const el=e.target.closest('.slot.f');if(!el)return;
  const id=el.dataset.id;
  if(e.key==='Enter'||e.key===' '){e.preventDefault();sel=sel===id?null:id;render();}
  else if((e.key==='ArrowLeft'||e.key==='ArrowRight')&&sel===id){e.preventDefault();nudge(e.key==='ArrowLeft'?-1:1);}
  else return;
  document.querySelector(`#bed .slot[data-id="${CSS.escape(id)}"]`)?.focus();
});
function unplace(id){const L=arrange();const A=L.at[id];if(!A)return;push();vacate(L,A.c);savePos(L);sel=null;changed();}
function fillRest(){const L=arrange();if(!L.over.length)return;push();for(const c of L.over){const f=fitAny(L);if(f)occupy(L,c,f[0],f[1]);}savePos(L);sel=null;changed();render();}
$('list').addEventListener('keydown',e=>{const el=e.target.closest('.chip');if(!el||(e.key!=='Enter'&&e.key!==' '))return;e.preventDefault();sel=sel===el.dataset.id?null:el.dataset.id;render();});
$('off').addEventListener('click',()=>{if(sel){unplace(sel);render();}});
$('fill').addEventListener('click',fillRest);
$('nl').addEventListener('click',()=>nudge(-1));
$('nr').addEventListener('click',()=>nudge(1));
$('unsel').addEventListener('click',()=>{sel=null;render();});

// Stopp
$('f').addEventListener('submit',e=>{
  e.preventDefault();
  const nm=$('nm').value.trim();
  const fr=Math.max(0,parseInt($('fr').value)||0),ky=Math.max(0,parseInt($('ky').value)||0);
  if(!nm||fr+ky===0){$('nm').focus();return;}
  edit(()=>{
    cur.stops.push({id:cur.nextId++,nm,fr,ky});
    if(!known.some(k=>k.toLowerCase()===nm.toLowerCase()))known.push(nm);
  });
  $('nm').value='';$('fr').value=0;$('ky').value=1;$('nm').focus();
});
$('list').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  edit(()=>cur.stops.splice(+b.dataset.i,1));
});
$('undo').addEventListener('click',()=>{if(hist.length){const h=JSON.parse(hist.pop());cur.stops=h.stops;cur.pos=h.pos||{};cur.slots=null;sel=null;render();changed();}});
$('clear').addEventListener('click',()=>{if(cur.stops.length)edit(()=>{cur.stops=[];cur.pos={};});});
$('reset').addEventListener('click',()=>edit(()=>{cur.pos={};}));
$('demo').addEventListener('click',()=>edit(()=>{
  cur.stops=[['HF',2,2],['Toppstugan',1,3],['Kåvan',2,1]].map(([nm,fr,ky])=>({id:cur.nextId++,nm,fr,ky}));
  cur.pos={};
  ['HF','Toppstugan','Kåvan'].forEach(n=>{if(!known.includes(n))known.push(n)});
}));
$('v-plan').addEventListener('click',()=>{view='plan';render();});
$('v-order').addEventListener('click',()=>{view='order';render();});

// Körningar
$('save').addEventListener('click',()=>{if(!ready){status('Vänta, laddar …');return;}clearTimeout(tmr);persist();});
$('new').addEventListener('click',()=>{
  if(dirty&&ready){clearTimeout(tmr);persist();}
  cur=newRun();hist=[];sel=null;dirty=false;lastSaved=null;
  renderRuns();render();status();
  $('nm').focus();
});
$('tabs').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.new){$('new').click();return;}
  const id=b.dataset.id;if(runs[id]&&(!cur||id!==cur.id))openRun(id);
});
$('run').addEventListener('change',e=>{const id=e.target.value;if(runs[id]&&(!cur||id!==cur.id))openRun(id);});
$('rname').addEventListener('input',e=>{if(!cur)return;cur.name=e.target.value.trim()||'Körning';changed();});
$('rname').addEventListener('change',()=>renderRuns());
let delArm=null;
$('del').addEventListener('click',async()=>{
  if(!cur||!runs[cur.id])return;
  if(!delArm){
    $('del').textContent='Tryck igen för att ta bort';
    delArm=setTimeout(()=>{delArm=null;$('del').textContent='Ta bort';},3000);
    return;
  }
  clearTimeout(delArm);delArm=null;$('del').textContent='Ta bort';
  const id=cur.id;clearTimeout(tmr);dirty=false;
  await removeRun(id);
  const latest=Object.values(runs).sort((a,b)=>b.updated-a.updated)[0];
  cur=latest?JSON.parse(JSON.stringify(latest)):newRun();
  hist=[];sel=null;lastSaved=null;
  renderRuns();render();status('Körningen är borttagen');
});

window.claude?.hot?.snapshot?.(()=>({cur,view}));
function start(data){
  if(data&&data.cur&&Array.isArray(data.cur.stops)){cur=data.cur;view=data.view||'plan';}
  else cur=newRun();
  renderRuns();render();status();
  boot();
}
window.claude?.hot?.ready?window.claude.hot.ready(start):start(window.claude?.hot?.data??{});
}
