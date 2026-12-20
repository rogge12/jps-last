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
  return {id:uid(),name:'Körning '+n,date:d,stops:[],slots:null,nextId:1,updated:0};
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
function cages(){
  const out=[];
  for(let i=cur.stops.length-1;i>=0;i--){
    const s=cur.stops[i];
    for(let k=0;k<s.fr;k++)out.push({id:s.id+'-f'+k,si:i,t:'Frys'});
    for(let k=0;k<s.ky;k++)out.push({id:s.id+'-k'+k,si:i,t:'Kyl'});
  }
  return out;
}
function arrange(){
  const all=cages();
  if(!cur.slots)return {slots:all.slice(0,CAP).concat(Array(Math.max(0,CAP-all.length)).fill(null)),over:all.slice(CAP)};
  const byId=Object.fromEntries(all.map(c=>[c.id,c]));
  const slots=Array.from({length:CAP},(_,n)=>byId[cur.slots[n]]||null);
  const used=new Set(slots.filter(Boolean).map(c=>c.id));
  const rest=all.filter(c=>!used.has(c.id));
  for(let n=0;n<CAP&&rest.length;n++)if(!slots[n])slots[n]=rest.shift();
  cur.slots=slots.map(c=>c?c.id:null);
  return {slots,over:rest};
}

function render(){
  if(!cur)return;
  const st=cur.stops;
  $('list').innerHTML=st.map((s,i)=>`<li style="--c:${colorOf(i)}">
    <span class="n">${i+1}</span>
    <span><span class="nm">${esc(s.nm)}</span><br><span class="ct">${s.fr} frys · ${s.ky} kyl</span></span>
    <span class="b"><button type="button" data-i="${i}" aria-label="Ta bort ${esc(s.nm)}">✕</button></span></li>`).join('');
  $('empty').hidden=st.length>0;
  const {slots,over}=arrange();
  const total=slots.filter(Boolean).length+over.length;
  const fr=st.reduce((a,s)=>a+s.fr,0),ky=st.reduce((a,s)=>a+s.ky,0);
  $('tot').innerHTML=st.length?`<span><b>${st.length}</b> stopp</span><span><b>${fr}</b> frys · <b>${ky}</b> kyl</span><span><b>${total}</b> av ${CAP} platser</span>`:'';
  $('cap').textContent=`${ROWS} × ${COLS} platser`;
  $('warn').innerHTML=over.length?`<div class="warn" role="alert">${over.length} ${over.length===1?'bur får':'burar får'} inte plats på flaket.</div>`:'';
  const ord=view==='order';
  let h='';
  for(let r=0;r<ROWS;r++){
    h+=`<div class="row" style="--cols:${COLS}">`;
    for(let c=0;c<COLS;c++){
      const n=r*COLS+c,g=slots[n];
      if(!g){h+=`<div class="slot" data-n="${n}" aria-label="Tom plats ${n+1}"></div>`;continue;}
      const s=st[g.si];
      h+=`<div class="slot f${sel===n?' sel':''}" data-n="${n}" style="--c:${colorOf(g.si)}" role="button" tabindex="0" aria-label="Plats ${n+1}: ${esc(s.nm)}, ${g.t}, stopp ${g.si+1}">
        <span class="o">${ord?'':'#'+(g.si+1)}</span>
        ${ord?`<span class="s" style="font-size:28px">${n+1}</span><span class="t">${esc(s.nm)}</span>`:`<span class="s">${esc(s.nm)}</span><span class="t">${g.t}</span>`}
      </div>`;
    }
    h+='</div>';
  }
  $('bed').innerHTML=h;
  $('hint').textContent=sel!==null?'Tryck på platsen dit buren ska.':(ord?'Siffran visar i vilken ordning burarna lastas in, från hytten mot dörren. ':'#-siffran är stoppnumret. ')+'Dra en bur, eller tryck på två platser, för att byta plats.';
  $('v-plan').setAttribute('aria-pressed',!ord);
  $('v-order').setAttribute('aria-pressed',ord);
  $('undo').disabled=!hist.length;
  $('reset').disabled=!cur.slots;
  $('kunder').innerHTML=known.map(k=>`<option value="${esc(k)}">`).join('');
}

const push=()=>{hist.push(JSON.stringify({stops:cur.stops,slots:cur.slots}));if(hist.length>50)hist.shift()};
function edit(fn){push();fn();sel=null;render();changed();}

function swap(a,b){
  if(a===b)return;
  const s=arrange().slots.map(c=>c?c.id:null);
  push();
  [s[a],s[b]]=[s[b],s[a]];
  cur.slots=s;changed();
}

// Dra och släpp (mus och touch)
let drag=null;
$('bed').addEventListener('pointerdown',e=>{
  const el=e.target.closest('.slot.f');if(!el)return;
  e.preventDefault();
  drag={n:+el.dataset.n,x:e.clientX,y:e.clientY,el,g:null,moved:false,tgt:null};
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
  const t=document.elementFromPoint(e.clientX,e.clientY)?.closest('#bed .slot');
  if(drag.tgt&&drag.tgt!==t)drag.tgt.classList.remove('tgt');
  if(t&&t!==drag.el)t.classList.add('tgt');
  drag.tgt=t;
});
function endDrag(cancel){
  if(!drag)return;
  const d=drag;drag=null;
  d.g?.remove();
  if(!d.moved){
    if(cancel)return;
    if(sel===null)sel=d.n;else{swap(sel,d.n);sel=null;}
    render();return;
  }
  if(!cancel&&d.tgt)swap(d.n,+d.tgt.dataset.n);
  render();
}
addEventListener('pointerup',()=>endDrag(false));
addEventListener('pointercancel',()=>endDrag(true));
$('bed').addEventListener('click',e=>{
  const el=e.target.closest('.slot');
  if(!el||el.classList.contains('f')||sel===null)return;
  swap(sel,+el.dataset.n);sel=null;render();
});
$('bed').addEventListener('keydown',e=>{
  const el=e.target.closest('.slot.f');if(!el||(e.key!=='Enter'&&e.key!==' '))return;
  e.preventDefault();const n=+el.dataset.n;
  if(sel===null)sel=n;else{swap(sel,n);sel=null;}
  render();
  document.querySelector(`#bed .slot[data-n="${n}"]`)?.focus();
});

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
$('undo').addEventListener('click',()=>{if(hist.length){const h=JSON.parse(hist.pop());cur.stops=h.stops;cur.slots=h.slots;sel=null;render();changed();}});
$('clear').addEventListener('click',()=>{if(cur.stops.length)edit(()=>{cur.stops=[];cur.slots=null;});});
$('reset').addEventListener('click',()=>{if(cur.slots)edit(()=>{cur.slots=null;});});
$('demo').addEventListener('click',()=>edit(()=>{
  cur.stops=[['HF',2,2],['Toppstugan',1,3],['Kåvan',2,1]].map(([nm,fr,ky])=>({id:cur.nextId++,nm,fr,ky}));
  cur.slots=null;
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
