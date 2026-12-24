/* KataGram: общий чат и маркет MRKT */
(()=>{
if(typeof USE_SERVER==="undefined"||!USE_SERVER)return;
const st=document.createElement("style");
st.textContent=`#mrkt{position:absolute;inset:0;z-index:24;background:#0f1115;color:#fff;display:none;flex-direction:column;padding-top:env(safe-area-inset-top)}
#mrkt button{border:0;cursor:pointer;color:#fff;background:#232733;border-radius:12px;padding:8px 12px;font-size:14px}
#mrkt .h{display:flex;align-items:center;gap:10px;padding:10px 14px}#mrkt .h b{flex:1;font-size:22px;letter-spacing:1px}
#mrkt .mtb,#mrkt .fl{display:flex;gap:6px;padding:4px 14px;overflow-x:auto;flex:none}#mrkt .mtb button{flex:1}#mrkt .fl button{white-space:nowrap}#mrkt button.on{background:#2f8cff}
#mrkt select,#mrkt input{background:#232733;color:#fff;border:0;border-radius:12px;padding:8px;font-size:14px;min-width:0;flex:1}
#mrkt .g{flex:1;overflow:auto;display:grid;grid-template-columns:repeat(2,1fr);gap:10px;padding:10px 14px calc(20px + env(safe-area-inset-bottom));align-content:start}
#mrkt .c{background:#1a1d26;border-radius:16px;padding:8px;text-align:center;min-width:0}#mrkt .art{display:grid;place-items:center;height:130px;border-radius:12px;overflow:hidden}
#mrkt .art img{max-width:100%;max-height:130px}#mrkt .c b{display:block;font-size:14px;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#mrkt .c small{display:block;color:#8b93a7;margin:2px 0 6px}#mrkt .c button{width:100%;background:#2f8cff}#mrkt .c button.gr{background:#2a2f3d}
#mrkt .empty{grid-column:1/-1;text-align:center;color:#8b93a7;padding:40px 10px}
#kmb{display:none;padding:6px 10px 0;background:var(--chat)}#kmb button{width:100%;border:0;border-radius:12px;padding:11px;background:var(--ac);color:#fff;font-size:15px;cursor:pointer}`;
st.textContent+=`#mrkt{background:radial-gradient(130% 45% at 50% 0,#3b2a8f,#0d0b1f 70%)}
#mrkt button{background:#ffffff17}#mrkt .h b{font-size:28px;font-weight:900;letter-spacing:0}#mrkt .h button[data-a=wallet]{background:linear-gradient(90deg,#1fa2ff,#6a5cff);font-weight:700}
#mrkt button.on{background:#fff;color:#17123a;font-weight:700}#mrkt .fl button{border-radius:20px}#mrkt button:active{transform:scale(.96)}
#mrkt .g{gap:12px;grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}#mrkt .c{background:#1b1740;border:1px solid #ffffff1c;border-radius:22px;text-align:left;box-shadow:0 10px 24px #0006}
#mrkt .art{height:150px;border-radius:16px;background:radial-gradient(circle,hsl(var(--h) 85% 68%),hsl(var(--h) 70% 30%))}#mrkt .c b{font-size:15px;margin:8px 4px 0}#mrkt .c small{margin:2px 4px 8px;color:#aaa3d6}
#mrkt .c button{background:linear-gradient(90deg,#1fa2ff,#6a5cff);font-weight:800;padding:11px;border-radius:14px}#mrkt .c button.gr{background:#ffffff17}`;
document.head.append(st);
const fail=e=>info("Не получилось",esc(e.message||e));
const el=document.createElement("div");el.id="mrkt";$("app").append(el);
let D=null,tab="lots",col="",sort="asc",q="",kg={};
const ton=v=>tonS(v)+" TON";
const art=g=>`<div class="art" style="--h:${[...String(g.base)].reduce((a,c)=>a*31+c.charCodeAt(0),7)%360}">${g.base?cardArt(g,120):""}</div>`;
async function load(){try{D=await sApi("/api/mrkt");draw()}catch(e){fail(e)}}
function open(){el.style.display="flex";if(D)draw();else el.innerHTML='<div class="empty" style="margin:auto">Загрузка…</div>';load()}
function close(){el.style.display="none";el.innerHTML="";refreshMe()}
const card=(g,sub,btn)=>`<div class="c">${art(g)}<b>${esc(g.name)}</b><small>${sub}</small>${btn}</div>`;
function cards(){
 if(tab==="lots"){let l=D.lots.filter(g=>(!col||g.base===col)&&(!q||String(g.serial).includes(q)));
  if(sort==="desc")l=[...l].reverse();if(sort==="new")l=[...l].sort((a,b)=>b.id-a.id);
  return l.map(g=>card(g,esc(g.seller),g.mine?`<button class="gr" data-a="unlist" data-id="${+g.id}">Снять · ${ton(g.price)}</button>`:`<button data-a="buy" data-id="${+g.id}">${ton(g.price)}</button>`)).join("")||'<div class="empty">Лотов нет. Выставьте свой NFT во вкладке «Мои».</div>'}
 if(tab==="shop")return D.shop.map(s=>card({base:s.base,nft:false,name:s.name,serial:null,img:s.base==="pepe"?"/pepe/base.webp":null},`осталось ${+s.left} из ${+s.supply}`,`<button data-a="mint" data-id="${esc(s.base)}">${ton(s.price)}</button>`)).join("")||'<div class="empty">Всё распродано</div>';
 if(tab==="mine")return D.mine.map(g=>card(g,g.listed?"на продаже за "+(g.currency==="ton"?ton(g.price):g.price+" ★"):"в коллекции",g.listed?`<button class="gr" data-a="unlist" data-id="${+g.id}">Снять с продажи</button>`:`<button data-a="sell" data-id="${+g.id}">Продать</button>`)).join("")||'<div class="empty">У вас пока нет NFT. Купите в «Лотах» или «Новых».</div>';
 return D.sales.map(g=>card(g,new Date(g.created).toLocaleString("ru",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}),`<button class="gr">Продан за ${ton(g.price)}</button>`)).join("")||'<div class="empty">Сделок за TON пока не было</div>'}
function draw(){if(!D||el.style.display==="none")return;
 const cols=[...new Map(D.lots.map(g=>[g.base,modelName(g)]))],floor=b=>Math.min(...D.lots.filter(g=>g.base===b).map(g=>g.price));
 el.innerHTML=`<div class="h"><button data-a="close">✕</button><b>MRKT</b><button data-a="wallet">💎 ${tonS(D.ton)} TON ＋</button></div>
 <div class="mtb">${[["lots","Лоты"],["shop","Новые"],["mine","Мои"],["sales","Сделки"]].map(t=>`<button data-t="${t[0]}" class="${tab===t[0]?"on":""}">${t[1]}</button>`).join("")}</div>
 ${tab==="lots"?`<div class="fl"><button data-c="" class="${col?"":"on"}">Все</button>${cols.map(c=>`<button data-c="${esc(c[0])}" class="${col===c[0]?"on":""}">${esc(c[1])} · от ${tonS(floor(c[0]))}</button>`).join("")}</div>
 <div class="fl"><select id="ms"><option value="asc">Сначала дешёвые</option><option value="desc">Сначала дорогие</option><option value="new">Сначала новые</option></select><input id="mq" inputmode="numeric" placeholder="Номер #"></div>`:""}<div class="g">${cards()}</div>`;
 const s=el.querySelector("#ms");if(s){s.value=sort;s.onchange=()=>{sort=s.value;el.querySelector(".g").innerHTML=cards()};const i=el.querySelector("#mq");i.value=q;i.oninput=()=>{q=i.value.trim();el.querySelector(".g").innerHTML=cards()}}}
const confirm2=(text,label,fn)=>{modal(`<b>${text}</b><button class="btn" id="mok">${label}</button>`);$("mok").onclick=async()=>{$("mok").disabled=true;try{await fn();closeM()}catch(e){fail(e)}load()}};
el.onclick=e=>{const b=e.target.closest("button");if(!b)return;const {a,t,c,id}=b.dataset;
 if(t){tab=t;return draw()}if(c!==undefined){col=c;return draw()}
 if(a==="close")return close();if(a==="wallet"){close();return openWallet()}
 if(a==="unlist")return sApi("/api/gifts/"+id+"/unlist",{}).then(load,fail);
 if(a==="buy"){const g=D.lots.find(x=>x.id==id);return confirm2(`Купить ${esc(g.name)} за ${ton(g.price)}?`,"Купить",()=>sApi("/api/market/"+id+"/buy",{price:g.price,currency:"ton"}))}
 if(a==="mint"){const s=D.shop.find(x=>x.base===id);return confirm2(`Купить новый ${esc(s.name)} за ${ton(s.price)}? Номер будет случайным.`,"Купить",()=>sApi("/api/mrkt/mint",{base:id,price:s.price}))}
 if(a==="sell"){modal('<b>Цена в TON</b><input id="mp" class="rin" type="number" min="0.001" step="0.1" inputmode="decimal"><button class="btn" id="mok">Выставить</button>');
  $("mok").onclick=async()=>{try{await sApi("/api/gifts/"+id+"/list",{price:+$("mp").value,currency:"ton"});closeM();load()}catch(x){alert(x.message)}}}};
/* кнопка в чате с ботом и модерация общего чата */
const bar=document.createElement("div");bar.id="kmb";bar.innerHTML="<button>🛒 Открыть маркет</button>";document.querySelector("#chat .cmp").before(bar);bar.firstChild.onclick=open;
const isBot=()=>cur&&!cur.room&&cur.peer===kg.botId;
const oc=openChat;openChat=function(){const r=oc.apply(this,arguments);bar.style.display=isBot()?"block":"none";return r};
let extra=null;const m0=menu;menu=function(t,items,head){if(extra){items=[...items,extra];extra=null}return m0.call(this,t,items,head)};
const mm0=mm;mm=function(i){const m=cur.m[i];if(kg.moderator&&cur.id===kg.chatId&&m.sid&&!m.o)extra=["trash","Удалить у всех",()=>emit("delete",{id:m.sid})];try{return mm0.apply(this,arguments)}finally{extra=null}};
let asked=false;
async function init(){if(asked||!SRV)return;asked=true;try{kg=await sApi("/api/mrkt/init");await srvLoadChats();bar.style.display=isBot()?"block":"none"}catch(e){asked=false}}
const sc=srvConnect;srvConnect=function(){sc.apply(this,arguments);init()};
if(SOCK)init();
})();
