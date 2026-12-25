/* предложения о покупке NFT + быстрый отклик */
(()=>{
/* одинаковые GET-запросы не повторяются; любое действие сбрасывает кэш */
const raw=window.sApi,cache=new Map();let busy=0;
const bar=document.createElement('div');
bar.style.cssText='position:fixed;left:0;top:0;height:3px;width:100%;z-index:9999;background:#4da3ff;transform-origin:left;transform:scaleX(0);pointer-events:none';
document.body.append(bar);
const load=d=>{busy+=d;bar.style.transition=busy?'transform 2s ease-out':'none';bar.style.transform=busy?'scaleX(.85)':'scaleX(0)'};
window.sApi=function(p,body){
 const quiet=/comments|unread|state/.test(p);
 const run=()=>{if(!quiet)load(1);return raw(p,body).finally(()=>{if(!quiet)load(-1)})};
 if(body){cache.clear();return run().finally(()=>cache.clear())}
 const ttl=p==='/api/collections'?15000:/^\/api\/gifts\/\d+$/.test(p)?3000:0;
 if(!ttl)return run();
 const key=SRV+p;let h=cache.get(key);
 if(!h||Date.now()-h.t>ttl){h={t:Date.now(),v:run()};cache.set(key,h);h.v.catch(()=>cache.delete(key))}
 return h.v.then(x=>structuredClone(x))};

const pr=(o)=>priceTxt(o.price,o.currency);
const fail=e=>info('Не получилось',esc(e.message));
const prev=window.srvGift;
let seq=0;
window.srvGift=async function(id){
 const my=++seq;
 /* экран открывается в момент нажатия, данные подставляются следом */
 if($('sub').dataset.gift!=id||$('sub').classList.contains('hide'))
  sub('Подарок',()=>'<div class="skel a"></div><div class="skel b"></div><div class="skel b"></div>');
 $('sub').dataset.gift=id;
 const req=sApi('/api/gifts/'+id+'/offers').catch(()=>null);
 await prev(id);
 const r=await req,box=$('subl'),top=box.querySelector('.tg-gtop');
 if(my!==seq||!r||!r.nft||!top)return;
 box.querySelector('#offers')?.remove();
 let h='';
 if(r.list.length)h=`<div class="tg-sec">${r.mine?'Офферы на ваш NFT':'Ваш оффер'}</div>`+r.list.map(o=>`<div class="ofc"><b>${pr(o)}</b><span>${r.mine?'от '+esc(o.name):'ждёт ответа'} · ${left(o.expires)}</span><div>`+
   (r.mine?`<button class="no" onclick="offerDo(${o.id},'decline',${+id})">Отклонить</button><button class="yes" onclick="offerDo(${o.id},'accept',${+id})">Принять</button>`
          :`<button class="no" onclick="offerDo(${o.id},'cancel',${+id})">Отменить оффер</button>`)+'</div></div>').join('');
 else if(!r.mine){
  h=`<button class="tg-ok" onclick="offerForm(${+id})">Предложить цену</button>`;
  top.querySelector('.tg-tiles')?.insertAdjacentHTML('beforeend',`<button class="tg-tile" onclick="offerForm(${+id})"><b style="font-size:20px">🤝</b><span>Оффер</span></button>`)}
 if(h)top.insertAdjacentHTML('afterend',`<div id="offers">${h}</div>`)};
const style=document.createElement('style');style.textContent=`
.ofr{align-self:center;width:min(86%,320px);margin:6px auto;text-align:center;color:#fff}
.ofr .box{background:#17222dcc;border-radius:18px;padding:14px}
.ofr .art{width:96px;height:96px;margin:0 auto 8px;border-radius:16px;display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer}
.ofr p{margin:0;font-size:14px;line-height:1.4}.ofr small{display:block;margin-top:6px;opacity:.65;font-size:12px}
.ofr .btns{display:flex;gap:4px;margin-top:4px}.ofr button{flex:1;border:0;border-radius:10px;padding:11px;background:#17222dcc;color:#fff;font-size:14px;font-weight:600}
.ofr button:active{background:#33475b}.ofr button:disabled{opacity:.5}
.ofin{width:100%;box-sizing:border-box;border:0;background:none;color:inherit;font-size:40px!important;font-weight:700;text-align:center!important;outline:none;margin:8px 0}
.ofc{margin:10px 12px;padding:14px;border-radius:18px;background:#7f7f7f22;text-align:center}.ofc b{display:block;font-size:24px}.ofc span{display:block;opacity:.65;font-size:13px;margin:2px 0 10px}.ofc div{display:flex;gap:8px}
.ofc button{flex:1;border:0;border-radius:12px;padding:12px;font-weight:700;color:#fff;font-size:15px}.ofc .yes{background:#3390ec}.ofc .no{background:#7f7f7f44}
#offers>.tg-ok{margin-top:12px}
.ofin::-webkit-inner-spin-button{-webkit-appearance:none}
.ofhead{text-align:center}.ofhead div{width:88px;height:88px;margin:0 auto 8px;border-radius:18px;display:grid;place-items:center;overflow:hidden}.ofhead b,.ofhead small{display:block}.ofhead small{opacity:.6}
.ofnote{opacity:.6;font-size:13px;text-align:center}.oferr{color:#ff6b6b;text-align:center;margin:0 0 6px;min-height:18px}
.skel{margin:12px;border-radius:18px;background:#7f7f7f22}.skel.a{height:300px}.skel.b{height:52px}
.ofch{display:flex;gap:6px;margin:8px 0}.ofch button{flex:1;border:0;border-radius:10px;padding:10px;background:#7f7f7f26;color:inherit}.ofch button.on{background:#3390ec;color:#fff}`;
document.head.append(style);
/* статус предложения: спрашиваем сервер и перерисовываем чат */
const state=new Map();
function status(d){const s=state.get(d.oid);
 if(!s||(s.status==='pending'&&Date.now()-s.t>5000)){state.set(d.oid,{...(s||{status:'load'}),t:Date.now()});
  sApi('/api/offers/'+d.oid).then(r=>{const changed=!s||s.status!==r.status;state.set(d.oid,{...r,t:Date.now()});if(changed&&cur)drawMsgs()}).catch(()=>{})}
 return state.get(d.oid)}
const left=t=>{const h=Math.max(1,Math.ceil((t-Date.now())/36e5));return h>24?Math.ceil(h/24)+' дн.':h+' ч.'};
const RES={accepted:'✅ Предложение принято',declined:'❌ Предложение отклонено',cancelled:'Предложение отменено',expired:'⌛ Срок предложения истёк'};
const html0=window.msgHTML;
window.msgHTML=function(m,i){const d=m.money;
 if(!d||!String(d.k).startsWith('offer'))return html0(m,i);
 if(d.k==='offer_res'){state.delete(d.oid);return `<div class="ofr"><div class="box" onclick="srvGift(${+d.id})"><p><b>${RES[d.status]||''}</b><br>${esc(d.n)} · ${amt(d.a,d.cur)}</p></div></div>`}
 const s=status(d),g={id:+d.id,base:d.base,nft:!!d.nft,serial:+d.serial||0,img:d.img},open=s.status==='pending'&&s.expires>Date.now();
 const who=m.o?'Вы предложили':esc(cur.n)+' предлагает вам';
 const foot=s.status==='load'?'…':open?'Осталось '+left(s.expires):RES[s.status==='pending'?'expired':s.status]||'';
 const btn=(a,t)=>`<button onclick="event.stopPropagation();offerChat(this,${+d.oid},'${a}')">${t}</button>`;
 return `<div class="ofr"><div class="box"><div class="art" style="background:${cardBg(g)}" onclick="srvGift(${g.id})">${cardArt(g,72)}</div><p>${who}<br><b>${amt(d.a,d.cur)}</b> за <b>${esc(d.n)}</b></p><small>${foot}</small></div>${open?`<div class="btns">${m.o?btn('cancel','Отменить'):btn('decline','✕ Отклонить')+btn('accept','✓ Принять')}</div>`:''}</div>`};
window.offerChat=(el,oid,act)=>{const go=async()=>{el.parentElement.querySelectorAll('button').forEach(b=>b.disabled=true);el.textContent='…';
  try{await sApi('/api/offers/'+oid+'/'+act,{})}catch(e){fail(e)}state.delete(oid);drawMsgs()};
 act==='accept'?ask('Принять предложение? Подарок перейдёт покупателю.',go):go()};

window.offerForm=async(id,done)=>{let curc='ton',days=1;
 modal('<div class="skel b"></div><div class="skel b"></div>');
 let g;try{g=await sApi('/api/gifts/'+id)}catch(e){return fail(e)}
 modal(`<div class="ofhead"><div style="background:${cardBg(g)}">${cardArt(g,72)}</div><b>Оффер на ${esc(g.name)}</b><small>Владелец: ${esc(g.owner||'')}</small></div>
  <input id="ofp" class="ofin" type="number" min="0" step="any" inputmode="decimal" placeholder="0">
  <div class="ofch" data-k="c"><button class="on" data-v="ton">TON</button><button data-v="stars">★ Звёзды</button></div>
  <div class="ofch" data-k="d"><button class="on" data-v="1">1 день</button><button data-v="3">3 дня</button><button data-v="7">7 дней</button></div>
  <p class="ofnote">Сумма замораживается на вашем балансе. Если владелец откажет или срок выйдет, она вернётся.</p><p id="ofe" class="oferr"></p><button class="btn" id="ofs">Отправить оффер</button>`);
 const label=()=>{const v=$('ofp').value;$('ofs').textContent=v?`Предложить ${v} ${curc==='ton'?'TON':'★'}`:'Отправить оффер';$('ofe').textContent=''};
 $('ofp').oninput=label;
 $('modc').querySelectorAll('.ofch button').forEach(b=>b.onclick=()=>{const p=b.parentElement;[...p.children].forEach(x=>x.classList.toggle('on',x===b));p.dataset.k==='c'?curc=b.dataset.v:days=+b.dataset.v;label()});
 $('ofs').onclick=async()=>{const b=$('ofs');b.disabled=true;b.textContent='Отправляю…';
  try{await sApi('/api/gifts/'+id+'/offers',{price:+$('ofp').value,currency:curc,days});closeM();
   done?done():await srvGift(id)}
  catch(e){b.disabled=false;label();$('ofe').textContent=e.message}}};
window.offerDo=(oid,act,id)=>{const go=async()=>{try{await sApi('/api/offers/'+oid+'/'+act,{});state.delete(oid);await srvGift(id)}catch(e){fail(e)}};
 act==='accept'?ask('Принять предложение? Подарок перейдёт покупателю.',go):go()};
/* подарок начинает грузиться уже в момент касания */
document.addEventListener('pointerdown',e=>{const m=e.target.closest('[onclick*="srvGift("]')?.getAttribute('onclick').match(/srvGift\((\d+)\)/);
 if(m&&SRV){sApi('/api/gifts/'+m[1]).catch(()=>{});sApi('/api/collections').catch(()=>{})}},{passive:true});
})();
