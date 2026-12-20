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
// Varje rad har 3 rutor. En bred vagn tar 2 rutor bredvid varandra i samma rad.
const W=id=>(cur.wide&&cur.wide[id])?2:1;
function cages(){
  const out=[];
  for(let i=cur.stops.length-1;i>=0;i--){
    const s=cur.stops[i];
    for(let k=0;k<s.fr;k++){const id=s.id+'-f'+k;out.push({id,si:i,t:'Frys',w:W(id)});}
    for(let k=0;k<s.ky;k++){const id=s.id+'-k'+k;out.push({id,si:i,t:'Kyl',w:W(id)});}
  }
  return out;
}
const fits=(sl,n,w)=>n>=0&&n<CAP&&(w===1?!sl[n]:(n%COLS<COLS-1&&!sl[n]&&!sl[n+1]));
const put=(sl,c,n)=>{sl[n]=c;if(c.w===2)sl[n+1]=c;};
const firstFit=(sl,w)=>{for(let n=0;n<CAP;n++)if(fits(sl,n,w))return n;return -1;};
const startOf=(sl,c)=>sl.indexOf(c);
const clear=(sl,c)=>{for(let n=0;n<CAP;n++)if(sl[n]===c)sl[n]=null;};
function arrange(){
  const all=cages(),sl=Array(CAP).fill(null),over=[];
  if(cur.slots){
    const byId=Object.fromEntries(all.map(c=>[c.id,c]));
    const done=new Set();
    for(let n=0;n<CAP;n++){
      const c=byId[cur.slots[n]];
      if(!c||done.has(c.id))continue;
      done.add(c.id);
      if(fits(sl,n,c.w))put(sl,c,n);
      else if(c.w===2&&fits(sl,n-1,2)&&Math.floor((n-1)/COLS)===Math.floor(n/COLS))put(sl,c,n-1);
      else done.delete(c.id);
    }
    for(const c of all)if(!done.has(c.id)){const n=firstFit(sl,c.w);if(n<0)over.push(c);else put(sl,c,n);}
    cur.slots=sl.map(c=>c?c.id:null);
  }else{
    for(const c of all){const n=firstFit(sl,c.w);if(n<0)over.push(c);else put(sl,c,n);}
  }
  return {slots:sl,over};
}

function rowItems(sl,r){
  // ger [{c,n,col,span}] för en rad i ett rutnät med 6 delkolumner
  const items=[];
  const ids=new Set();for(let c=0;c<COLS;c++){const x=sl[r*COLS+c];if(x)ids.add(x);}
  for(let c=0;c<COLS;c++){
    const n=r*COLS+c,x=sl[n];
    if(x&&c>0&&sl[n-1]===x)continue;
    if(x&&x.w===2){
      const alone=ids.size===1;
      items.push({x,n,col:alone?2:c*2+1,span:4});
      if(alone)return items;
    }else items.push({x,n,col:c*2+1,span:2});
  }
  return items;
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
  const used=slots.filter(Boolean).length;
  const fr=st.reduce((a,s)=>a+s.fr,0),ky=st.reduce((a,s)=>a+s.ky,0);
  $('tot').innerHTML=st.length?`<span><b>${st.length}</b> stopp</span><span><b>${fr}</b> frys · <b>${ky}</b> kyl</span><span><b>${used}</b> av ${CAP} rutor</span>`:'';
  $('cap').textContent=`${ROWS} × ${COLS} rutor`;
  $('warn').innerHTML=over.length?`<div class="warn" role="alert">${over.length} ${over.length===1?'vagn får':'vagnar får'} inte plats på flaket.</div>`:'';
  const ord=view==='order';
  let h='',k=0;
  for(let r=0;r<ROWS;r++){
    h+='<div class="row">';
    for(const it of rowItems(slots,r)){
      const g=it.x,n=it.n,pos=`grid-column:${it.col}/span ${it.span}`;
      if(!g){h+=`<div class="slot" data-n="${n}" style="${pos}" aria-label="Tom ruta ${n+1}"></div>`;continue;}
      const s=st[g.si];k++;
      h+=`<div class="slot f${g.w===2?' wide':''}${sel===n?' sel':''}" data-n="${n}" style="--c:${colorOf(g.si)};${pos}" role="button" tabindex="0" aria-label="Plats ${n+1}: ${esc(s.nm)}, ${g.t}${g.w===2?', bred':''}, stopp ${g.si+1}">
        <span class="o">${ord?'':'#'+(g.si+1)}</span>
        ${ord?`<span class="s" style="font-size:28px">${k}</span><span class="t">${esc(s.nm)}</span>`:`<span class="s">${esc(s.nm)}</span><span class="t">${g.t}${g.w===2?' · bred':''}</span>`}
      </div>`;
    }
    h+='</div>';
  }
  $('bed').innerHTML=h;
  const sc=sel!==null?slots[sel]:null;
  $('selbar').hidden=!sc;
  if(sc){$('wide').textContent=sc.w===2?'Gör smal (1 ruta)':'Gör bred (2 rutor)';}
  $('hint').textContent=sc?'Tryck på en ruta för att flytta vagnen dit, eller ändra bredd.':(ord?'Siffran visar i vilken ordning vagnarna lastas in, från hytten mot dörren. ':'#-siffran är stoppnumret. ')+'Dra en vagn, eller tryck på två rutor, för att flytta.';
  $('v-plan').setAttribute('aria-pressed',!ord);
  $('v-order').setAttribute('aria-pressed',ord);
  $('undo').disabled=!hist.length;
  $('reset').disabled=!cur.slots;
  $('kunder').innerHTML=known.map(k=>`<option value="${esc(k)}">`).join('');
}

const push=()=>{hist.push(JSON.stringify({stops:cur.stops,slots:cur.slots,wide:cur.wide||{}}));if(hist.length>50)hist.shift()};
function edit(fn){push();fn();sel=null;render();changed();}

// Flytta vagnen som står på ruta a till ruta t. Det som står där flyttas till vagnens gamla plats.
function swap(a,t){
  const sl=arrange().slots;
  const A=sl[a];if(!A||A===sl[t])return;
  const old=startOf(sl,A);
  clear(sl,A);
  if(A.w===2&&t%COLS===COLS-1)t--;
  const cells=A.w===2?[t,t+1]:[t];
  const D=[...new Set(cells.map(n=>sl[n]).filter(Boolean))];
  D.forEach(d=>clear(sl,d));
  put(sl,A,t);
  for(const d of D){
    let n=fits(sl,old,d.w)?old:(fits(sl,old+1,d.w)&&Math.floor((old+1)/COLS)===Math.floor(old/COLS)?old+1:firstFit(sl,d.w));
    if(n<0)return; // får inte plats: gör inget
    put(sl,d,n);
  }
  push();
  cur.slots=sl.map(c=>c?c.id:null);changed();
}
function toggleWide(n){
  const sl=arrange().slots,c=sl[n];if(!c)return;
  push();
  cur.wide={...(cur.wide||{})};
  const start=startOf(sl,c);
  clear(sl,c);
  if(c.w===2){delete cur.wide[c.id];c.w=1;put(sl,c,start);}
  else{
    cur.wide[c.id]=true;c.w=2;
    const r=Math.floor(start/COLS);
    const opts=[start,start-1].filter(m=>m>=r*COLS&&fits(sl,m,2));
    let m=opts.length?opts[0]:(start%COLS===COLS-1?start-1:start);
    // knuffa undan grannen till första lediga ruta (eller utanför flaket om det är fullt)
    const D=[...new Set([sl[m],sl[m+1]].filter(Boolean))];
    D.forEach(d=>clear(sl,d));
    put(sl,c,m);
    D.forEach(d=>{const f=firstFit(sl,d.w);if(f>=0)put(sl,d,f);});
  }
  cur.slots=sl.map(x=>x?x.id:null);
  sel=null;render();changed();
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
$('undo').addEventListener('click',()=>{if(hist.length){const h=JSON.parse(hist.pop());cur.stops=h.stops;cur.slots=h.slots;cur.wide=h.wide||{};sel=null;render();changed();}});
$('clear').addEventListener('click',()=>{if(cur.stops.length)edit(()=>{cur.stops=[];cur.slots=null;});});
$('reset').addEventListener('click',()=>{if(cur.slots)edit(()=>{cur.slots=null;});});
$('wide').addEventListener('click',()=>{if(sel!==null)toggleWide(sel);});
$('unsel').addEventListener('click',()=>{sel=null;render();});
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
