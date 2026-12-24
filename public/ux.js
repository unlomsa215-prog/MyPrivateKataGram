(()=>{const s=document.createElement('style');s.textContent=`.row{border-radius:16px;margin:2px 8px}.row:active{background:#7f7f7f26;transform:scale(.98)}
.stb{display:flex;gap:6px}.stb button{flex:1;border:0;border-radius:20px;padding:9px;background:#7f7f7f26;color:inherit}.stb .on{background:var(--ac);color:#fff}
.stg{max-height:46vh;min-height:180px;align-content:start}.stg>*{aspect-ratio:1;border-radius:14px;background:#7f7f7f1a;border:0;font-size:30px;color:inherit}
.poll{min-width:230px}.poll .po{border-radius:12px;min-height:40px;margin:6px 0;cursor:pointer}.poll .po i{transition:width .2s}`;document.head.append(s);
let kind='sticker';window.stTab=k=>{kind=k;stShow()};
window.stShow=()=>{modal(`<div class="stb">${[['sticker','Стикеры'],['emoji','Эмодзи для ника']].map(([k,t])=>`<button class="${k===kind?'on':''}" onclick="stTab('${k}')">${t}</button>`).join('')}</div>
<div class="stg"><button onclick="stAdd('${kind}')">＋</button>${STK.filter(x=>x.kind===kind).map(x=>`<img src="${x.img}" alt="" onclick="stTap(${x.id})">`).join('')}</div>
<div class="stb"><button class="${stDel?'on':''}" onclick="stDel=!stDel;stShow()">${stDel?'Готово':'Удалить'}</button>${kind==='emoji'?'<button onclick="stNick(0)">Убрать из ника</button>':''}<button onclick="closeM();emoji()">Обычные эмодзи</button></div>`)};
const open0=window.stOpen;window.stOpen=async()=>{if(STK.length)stShow();return open0()};
window.pollAdd=()=>{const n=document.querySelectorAll('.pv').length;if(n<4)$('po').insertAdjacentHTML('beforeend',`<input class="rin pv" maxlength="100" placeholder="Вариант ${n+1}">`);if(n>=3)$('pa').remove()};
window.pollNew=()=>modal(`<b>Новый опрос</b><input id="pq" maxlength="200" placeholder="О чём спросить?" class="rin"><div id="po"><input class="rin pv" maxlength="100" placeholder="Вариант 1"><input class="rin pv" maxlength="100" placeholder="Вариант 2"></div><button id="pa" class="t" onclick="pollAdd()">＋ Ещё вариант</button><button class="btn" onclick="pollSend()">Создать опрос</button>`);
/* сообщение видно сразу, не дожидаясь сервера */
let hooked=null;const send0=window.srvSend;window.srvSend=function(){const v=$('t').value.trim(),c=cur,had=edit;send0.apply(this,arguments);if(!v||had||!SOCK)return;
 if(hooked!==SOCK){hooked=SOCK;SOCK.prependAny((ev,m)=>{if(ev!=='message'||m.user_id!=ME.id)return;const x=C.find(y=>y.id==m.chat_id),i=x?x.m.findIndex(p=>p.tmp&&p.t===m.text):-1;if(i>=0)x.m.splice(i,1)})}
 const d=new Date();c.m.push({id:'tmp'+Date.now(),tmp:1,o:1,t:v,d:d.toTimeString().slice(0,5)});drawMsgs()};
})();
