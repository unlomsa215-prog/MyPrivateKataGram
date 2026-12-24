/* KataGram: @RandomizeBot — карточки розыгрышей и меню бота */
(()=>{
if(typeof USE_SERVER==="undefined"||!USE_SERVER)return;
const st=document.createElement("style");
st.textContent=`.kgw{min-width:240px;text-align:center}.kgw .t{white-space:pre-wrap;word-break:break-word;margin:6px 0;font-size:16px}.kgw small{display:block;color:var(--tx2);margin:2px 0}.kgw .btn{margin:8px 0 2px}
#krb{display:none;gap:8px;padding:6px 10px 0;background:var(--chat)}#krb button{flex:1;border:0;border-radius:12px;padding:10px;background:var(--cd);color:var(--ac);font-size:14px;cursor:pointer}
#modc .klb{display:block;text-align:left;font-size:13px;color:var(--tx2);margin-top:8px}`;
document.head.append(st);
const fail=e=>info("Не получилось",esc(e.message||e));
const joined=new Set();let botId=0,botChat=0;
const when=t=>new Date(t).toLocaleString("ru",{day:"numeric",month:"long",hour:"2-digit",minute:"2-digit"});
const cv=conv;conv=function(r){const m=cv(r);if(String(r.text||"")[0]==="\u0007"){m.gw=null;m.kgw=r.gw||{};m.t="🎁 Розыгрыш";m.vm=1}return m};
function card(g){if(!g.id)return '<div class="kgw">Розыгрыш удалён</div>';
 const end=g.status==="done"?`<small><b>Победители:</b></small>${g.result.map(u=>`<small>@${esc(u.username)}</small>`).join("")||"<small>участников не было</small>"}`
  :g.status==="cancelled"?"<small>Отменён организатором</small>"
  :`<small>Итоги: ${when(g.ends)}</small><button class="btn" data-gw="${+g.id}">${joined.has(g.id)?"✓ Вы участвуете":"Участвовать"}</button>`;
 return `<div class="kgw"><b>🎁 РОЗЫГРЫШ</b><div class="t">${esc(g.title)}</div><small>Победителей: ${+g.winners}${g.stars?" · каждому "+(+g.stars)+" ★":""}</small>${g.conds.length?`<small>Подписаться: ${g.conds.map(c=>esc(c.link?"@"+c.link:c.title)).join(", ")}</small>`:""}<small>Участников: ${+g.count}</small>${end}</div>`}
const mh=msgHTML;msgHTML=function(m,i){if(!m.kgw)return mh(m,i);return mh({...m,vm:0,t:"",kgw:null},i).replace(/(<div class="b[^"]*"[^>]*>)/,(x)=>x+card(m.kgw))};
document.addEventListener("click",async e=>{const b=e.target.closest("[data-gw]");if(!b)return;e.stopPropagation();const id=+b.dataset.gw;
 try{await sApi("/api/random/giveaways/"+id+"/join",{});joined.add(id);b.textContent="✓ Вы участвуете"}catch(x){fail(x)}},true);
const rc=rChats;rChats=function(){C.forEach(c=>{const l=c.m[c.m.length-1];if(l&&String(l.t)[0]==="\u0007")l.t="🎁 Розыгрыш"});rc()};

function create(){const rooms=C.filter(c=>c.room&&c.mine);
 if(!rooms.length)return info("Конкурс","Сначала создайте свой канал или группу — конкурс публикуется там. Кнопка с карандашом на экране чатов.");
 modal(`<b>Новый конкурс</b><label class="klb">Где провести</label><select id="gc" class="rin">${rooms.map(c=>`<option value="${+c.id}">${esc(c.n)}</option>`).join("")}</select>
 <label class="klb">Что разыгрываем</label><textarea id="gt" class="rin" rows="3" maxlength="500" placeholder="Например: 3 приза по 100 звёзд"></textarea>
 <label class="klb">Сколько победителей</label><input id="gw" class="rin" type="number" min="1" max="100" value="1">
 <label class="klb">Звёзд каждому победителю (0 — приз вручаете сами)</label><input id="gs" class="rin" type="number" min="0" value="0">
 <label class="klb">Итоги через</label><select id="gd" class="rin"><option value="1">1 минуту</option><option value="10">10 минут</option><option value="60" selected>1 час</option><option value="360">6 часов</option><option value="1440">1 день</option><option value="4320">3 дня</option><option value="10080">7 дней</option></select>
 <label class="klb">Ещё каналы для подписки (необязательно)</label><input id="gl" class="rin" placeholder="@channel1, @channel2">
 <button class="btn" id="go">Опубликовать</button>`);
 $("go").onclick=async()=>{const btn=$("go");btn.disabled=true;const chatId=+$("gc").value;
  try{await sApi("/api/random/giveaways",{chatId,title:$("gt").value,winners:+$("gw").value,stars:+$("gs").value,ends:Date.now()+$("gd").value*60000+2000,subscribe:$("gl").value});closeM();await srvLoadChats();openChat(chatId);refreshMe()}catch(x){btn.disabled=false;alert(x.message)}}}
async function list(){try{const l=await sApi("/api/random/mine");
 modal(`<b>Мои конкурсы</b><div style="max-height:60vh;overflow:auto">${l.map(g=>`<div style="padding:10px 0;border-bottom:1px solid var(--bd)"><div>${esc(g.title.slice(0,80))}</div><small style="color:var(--tx2)">${g.status==="active"?"идёт до "+when(g.ends):g.status==="done"?"завершён":"отменён"} · участников ${+g.count}</small><div style="display:flex;gap:6px">${g.status==="active"?`<button class="btn" data-a="draw" data-id="${+g.id}">Итоги сейчас</button><button class="btn" data-a="cancel" data-id="${+g.id}">Отменить</button>`:g.status==="done"&&!g.stars?`<button class="btn" data-a="reroll" data-id="${+g.id}">Выбрать других</button>`:""}</div></div>`).join("")||'<p class="mt">Конкурсов пока нет</p>'}</div>`);
 $("modc").querySelectorAll("[data-a]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{await sApi("/api/random/giveaways/"+b.dataset.id+"/"+b.dataset.a,{});await list();refreshMe()}catch(x){fail(x)}})}catch(x){fail(x)}}

const bar=document.createElement("div");bar.id="krb";bar.innerHTML='<button>🎁 Новый конкурс</button><button>📋 Мои конкурсы</button>';
document.querySelector("#chat .cmp").before(bar);bar.children[0].onclick=create;bar.children[1].onclick=list;
const oc=openChat;openChat=function(){const r=oc.apply(this,arguments);bar.style.display=cur&&cur.peer===botId&&!cur.room?"flex":"none";return r};
let asked=false;
async function init(){if(asked||!SRV)return;asked=true;
 try{const r=await sApi("/api/random/open",{});botId=r.botId;botChat=r.chatId;(await sApi("/api/random/joined")).forEach(i=>joined.add(i));
  setTimeout(async()=>{await srvLoadChats();if(cur&&cur.peer===botId)bar.style.display="flex"},r.fresh?400:0)}catch(e){asked=false}}
const lm=srvLoadMsgs;srvLoadMsgs=async function(id){await lm(id);const c=C.find(x=>x.id==id);if(c&&botId&&c.peer===botId&&!c.room){c.pres={online:true};if(cur===c)$("cst").textContent=headText(c)}};
const sc=srvConnect;srvConnect=function(){sc.apply(this,arguments);init()};
if(SOCK)init();
})();
