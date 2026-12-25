/* чаты открываются сразу: сообщения не теряются при обновлении списка и грузятся заранее */
(()=>{
const load0=window.srvLoadChats;let busy=false;
window.srvLoadChats=async function(){
 const old=new Map(C.filter(c=>c.full).map(c=>[c.id,c]));
 await load0.apply(this,arguments);
 for(const c of C){const o=old.get(c.id);if(!o)continue;
  const last=c.m[0],mine=o.m[o.m.length-1];
  if(!last||(mine&&mine.d===last.d&&mine.t===last.t)){c.m=o.m;c.full=1;c.pres=o.pres;c.readUpTo=o.readUpTo}}
 if(cur){const n=C.find(c=>c.id===cur.id);if(n)cur=n}
 rChats();prefetch()};
const msgs0=window.srvLoadMsgs;
window.srvLoadMsgs=async function(id){await msgs0.apply(this,arguments);const c=C.find(x=>x.id==id);if(c)c.full=1};
async function prefetch(){
 if(busy)return;busy=true;
 try{for(const c of C.filter(c=>c.srv&&!c.full).slice(0,6)){
  const rows=await sApi('/api/chats/'+c.id+'/messages');
  const x=C.find(v=>v.id===c.id);if(x&&!x.full&&cur!==x){x.m=rows.map(conv);x.full=1}}
 }catch(e){}busy=false}
const open0=window.openChat;
window.openChat=function(id){const r=open0.apply(this,arguments);
 if(cur&&cur.srv&&!cur.full)$('msgs').insertAdjacentHTML('afterbegin','<div class="chip">Загрузка…</div>');return r};
})();

/* отклик на нажатия: без ожидания двойного тапа, короткие анимации без лесенки */
(()=>{const s=document.createElement('style');s.textContent=`button,[onclick],.row,.tg-card{touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.mod.open,.mc,.pg.on{animation-duration:.1s!important}
.tg-card,.mk>div,.kmc{animation-duration:.15s!important;animation-delay:0s!important}
button:active{opacity:.7}`;document.head.append(s)})();
