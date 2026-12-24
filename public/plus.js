/* KataGram: голосовые, кружки, пуши, истории, отложенные и тихие сообщения, упоминания */
(()=>{
if(typeof USE_SERVER==="undefined"||!USE_SERVER)return;
const st=document.createElement("style");
st.textContent=`
.kvm{display:flex;align-items:center;gap:8px;min-width:220px}.kvm button{border:0;border-radius:50%;width:38px;height:38px;flex:none;background:var(--ac);color:#fff;cursor:pointer}
.kvm .kw{display:flex;align-items:center;gap:2px;height:30px;flex:1}.kvm .kw b{width:3px;background:var(--tx2);opacity:.45;border-radius:2px}.kvm .kw b.kp{background:var(--ac);opacity:1}
.kvm small,.kvr small{color:var(--tx2);font-size:12px}.kvm .sp{width:auto;height:auto;border-radius:8px;padding:2px 6px;font-size:11px}
.kvr{text-align:center}.kvr video{width:220px!important;height:220px!important;max-width:60vw!important;max-height:60vw!important;border-radius:50%!important;object-fit:cover;display:block;background:#000;cursor:pointer}
#krec{position:fixed;left:0;right:0;bottom:0;z-index:40;display:none;align-items:center;gap:12px;padding:16px 80px 22px 16px;background:var(--cd);color:var(--tx)}
#krec i{width:10px;height:10px;border-radius:50%;background:#e53935}#krec video{position:fixed;left:50%;top:40%;transform:translate(-50%,-50%) scaleX(-1);width:260px;height:260px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 100vmax #000a}
#mic{touch-action:none;user-select:none;-webkit-user-select:none;position:relative;z-index:41}#mic.rec{background:#e53935;transform:scale(1.25)}
.kmn{color:var(--ac);cursor:pointer}#kac{position:absolute;left:8px;right:8px;bottom:70px;z-index:20;max-height:190px;overflow:auto;background:var(--cd);border-radius:14px;box-shadow:0 4px 20px #0005;display:none}#kac div{padding:10px 14px;cursor:pointer}
#kst{display:flex;gap:12px;overflow-x:auto;padding:6px 14px;flex:none}#kst div{width:60px;flex:none;text-align:center;font-size:11px;cursor:pointer;color:var(--tx)}
#kst span{display:grid;place-items:center;width:54px;height:54px;margin:0 auto 3px;border-radius:50%;border:3px solid var(--bd);font-size:21px;font-weight:600}
#kst .new span{border-color:#3bc85c}#kst small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#ksv{position:absolute;inset:0;z-index:25;background:#000;color:#fff;display:none;flex-direction:column;padding:calc(8px + env(safe-area-inset-top)) 10px calc(8px + env(safe-area-inset-bottom))}
#ksv .bars{display:flex;gap:3px}#ksv .bars i{flex:1;height:3px;background:#fff4;border-radius:2px;overflow:hidden}#ksv .bars b{display:block;height:100%;width:0;background:#fff}
#ksv .hd{display:flex;justify-content:space-between;padding:10px 2px}#ksv .md{flex:1;min-height:0;display:grid;place-items:center;position:relative}
#ksv .md>img,#ksv .md>video{max-width:100%;max-height:100%;position:absolute}#ksv button{background:#ffffff22;color:#fff;border:0;border-radius:18px;padding:8px 14px;font-size:16px;cursor:pointer}
#ksv .ft{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
#kpn{margin:4px 12px;padding:10px 12px;border-radius:12px;background:var(--cd);display:none;gap:10px;align-items:center;font-size:14px}#kpn span{flex:1}`;
document.head.append(st);
const app=$("app"),mic=$("mic");
const add=(id,parent)=>{const d=document.createElement("div");d.id=id;parent.append(d);return d};
const fail=e=>info("Не получилось",esc(e.message||e));
const media=u=>SERVER+u;
const MRE=/^\/media\/[a-f0-9]{32}\.(mp4|webm)$/;
const mmss=s=>Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");
const upload=async blob=>{const r=await fetch(SERVER+"/api/video",{method:"POST",headers:{"Content-Type":"application/octet-stream",Authorization:"Bearer "+SRV},body:blob});const j=await r.json().catch(()=>({}));if(!r.ok||!j.url)throw new Error(j.error||"Не удалось загрузить");return j.url};

/* ---------- показ голосовых, кружков и упоминаний ---------- */
const cv=conv;conv=function(r){const m=cv(r),t=String(r.text||"");m.silent=r.silent;
 if(t[0]==="\u0006"){try{const x=JSON.parse(t.slice(1));if(MRE.test(x.u)){m.media=x;m.vm=1;m.t=x.k==="round"?"⭕ Видеосообщение":"🎤 Голосовое сообщение"}}catch(e){}}return m};
const au=new Audio();let playing="",speed=1;
const paint=()=>document.querySelectorAll(".kvm").forEach(el=>{const on=el.dataset.u===playing,d=+el.dataset.d,p=on?au.currentTime/d:0;
 el.querySelector("button").textContent=on&&!au.paused?"❚❚":"▶";el.querySelectorAll(".kw b").forEach((b,i,a)=>b.classList.toggle("kp",i/a.length<p));
 el.querySelector("small").textContent=mmss(on&&au.currentTime?au.currentTime:d);const s=el.querySelector(".sp");s.style.display=on?"":"none";s.textContent=speed+"×"});
["timeupdate","play","pause"].forEach(e=>au.addEventListener(e,paint));au.addEventListener("ended",()=>{playing="";paint()});
const bubble=x=>x.k==="round"?`<div class="kvr"><video src="${media(x.u)}" playsinline preload="metadata"></video><small>${mmss(x.d)}</small></div>`
 :`<div class="kvm" data-u="${x.u}" data-d="${+x.d}"><button>▶</button><div class="kw">${(x.w&&x.w.length?x.w:Array(30).fill(8)).map(h=>`<b style="height:${4+Math.min(31,+h||0)*.8}px"></b>`).join("")}</div><small>${mmss(x.d)}</small><button class="sp" style="display:none">1×</button></div>`;
const mh=msgHTML;msgHTML=function(m,i){
 if(m.media){const h=mh({...m,vm:0,t:""},i);setTimeout(paint);return h.replace(/(<div class="b[^"]*"[^>]*>)/,"$1"+bubble(m.media))}
 let h=mh(m,i);if(cur&&cur.srv&&m.t&&m.t.includes("@")&&!m.poll&&!m.money){const e=esc(m.t);h=h.replace("<span>"+e+"</span>",()=>"<span>"+e.replace(/(^|[\s(,])@([A-Za-z][A-Za-z0-9_]*)/g,'$1<b class="kmn" data-n="$2">@$2</b>')+"</span>")}
 return h};
document.addEventListener("click",async e=>{const t=e.target,kv=t.closest(".kvm"),vid=t.closest(".kvr video"),mn=t.closest(".kmn");
 if(!kv&&!vid&&!mn)return;e.stopPropagation();e.preventDefault();
 if(vid){const p=vid.paused;document.querySelectorAll(".kvr video").forEach(v=>v.pause());au.pause();if(p)vid.play().catch(()=>{});return}
 if(mn){try{const u=await sApi("/api/resolve/"+mn.dataset.n);if(u.id===ME.id)return;const c=await sApi("/api/chats",{userId:u.id});await srvLoadChats();openChat(c.id)}catch(x){fail(x)}return}
 if(t.closest(".sp")){speed=speed===1?1.5:speed===1.5?2:1;au.playbackRate=speed;return paint()}
 if(!t.closest("button")&&!t.closest(".kw"))return;
 if(playing!==kv.dataset.u){playing=kv.dataset.u;au.src=media(playing);au.playbackRate=speed;au.play().catch(fail)}
 else if(t.closest(".kw")){const r=t.closest(".kw").getBoundingClientRect();au.currentTime=(e.clientX-r.left)/r.width*+kv.dataset.d;au.play().catch(()=>{})}
 else au.paused?au.play():au.pause();paint()},true);
const rc=rChats;rChats=function(){C.forEach(c=>{const l=c.m[c.m.length-1];if(l&&String(l.t)[0]==="\u0006")l.t=l.t.includes('"round"')?"⭕ Видеосообщение":"🎤 Голосовое сообщение"});rc();syncMutes()};

/* ---------- запись: удерживать, влево — отмена, короткое нажатие меняет режим ---------- */
let mode="voice",R=null,press=null;
const rec=add("krec",document.body);
const live=()=>cur&&cur.srv&&!$("t").value.trim()&&S.voice&&!edit;
const CAM='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/></svg>';
const tc0=tc;tc=function(){tc0();if(live()&&mode==="round")mic.innerHTML=CAM};
async function start(p){
 const round=mode==="round";let stream;
 try{stream=await navigator.mediaDevices.getUserMedia(round?{audio:true,video:{facingMode:"user",width:480,height:480}}:{audio:true})}
 catch(e){return info("Нет доступа",round?"Разрешите камеру и микрофон":"Разрешите микрофон")}
 const stop=()=>stream.getTracks().forEach(t=>t.stop());
 if(press!==p)return stop();
 const type=(round?["video/webm;codecs=vp8,opus","video/webm","video/mp4"]:["audio/webm;codecs=opus","audio/webm","audio/mp4"]).find(t=>window.MediaRecorder&&MediaRecorder.isTypeSupported(t));
 if(!type){stop();return info("Запись","Этот браузер не умеет записывать")}
 const mr=new MediaRecorder(stream,{mimeType:type,audioBitsPerSecond:48000,videoBitsPerSecond:600000}),parts=[],levels=[],chatId=cur.id,re=cur.m.find(x=>x.id==rep),t0=Date.now();
 const ac=new AudioContext(),an=ac.createAnalyser(),buf=new Uint8Array(512);ac.createMediaStreamSource(stream).connect(an);
 rec.innerHTML=`${round?"<video muted autoplay playsinline></video>":""}<i></i><b></b><span style="flex:1;text-align:center;color:var(--tx2)">‹ влево — отмена</span>`;rec.style.display="flex";mic.classList.add("rec");
 if(round)rec.querySelector("video").srcObject=stream;
 const me=R={finish(send){if(R!==me)return;R=null;me.send=send;clearInterval(me.timer);rec.style.display="none";rec.innerHTML="";mic.classList.remove("rec");mr.stop()}};
 me.timer=setInterval(()=>{an.getByteTimeDomainData(buf);levels.push(Math.max(...buf.map(v=>Math.abs(v-128))));
  const s=(Date.now()-t0)/1000,b=rec.querySelector("b");if(b)b.textContent=mmss(s);if(s>=(round?60:300))me.finish(true)},100);
 mr.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
 mr.onstop=async()=>{stop();ac.close();const d=Math.round((Date.now()-t0)/1000);if(!me.send||d<1)return;
  const n=Math.min(36,levels.length),w=Array.from({length:n},(_,i)=>Math.min(31,Math.round(levels[Math.floor(i*levels.length/n)]/3)));
  try{const u=await upload(new Blob(parts,{type}));emit("send",{chatId,media:{k:round?"round":"voice",u,d,w},replyTo:re&&re.sid});rep=null;rbR()}catch(e){fail(e)}};
 mr.start()}
mic.removeAttribute("onclick");
let held=false;
mic.addEventListener("pointerdown",e=>{if(R)return;held=false;try{mic.setPointerCapture(e.pointerId)}catch(x){}
 const p=press={x:e.clientX,rec:live()};
 p.t=setTimeout(()=>{if(press!==p)return;held=true;if(p.rec)start(p);else if(cur&&cur.srv&&$("t").value.trim()&&!edit)sendMenu()},p.rec?250:500)});
mic.addEventListener("pointermove",e=>{if(press&&R&&press.x-e.clientX>80){press=null;R.finish(false)}});
mic.addEventListener("pointerup",()=>{const p=press;press=null;if(!p)return;clearTimeout(p.t);if(R)return R.finish(true);if(held)return;
 if(p.rec){mode=mode==="voice"?"round":"voice";tc()}else micSend()});
mic.addEventListener("pointercancel",()=>{press=null;if(R)R.finish(false)});
mic.addEventListener("contextmenu",e=>e.preventDefault());
mic.addEventListener("click",e=>{if(e.detail===0&&!live())micSend()});

/* ---------- без звука и отложенная отправка ---------- */
const clearInput=()=>{$("t").value="";rep=null;rbR();tc()};
const local=ts=>new Date(ts-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,16);
function sendMenu(){const text=$("t").value.trim(),chatId=cur.id,re=cur.m.find(x=>x.id==rep);if(!text)return;
 menu("",[["mute","Отправить без звука",()=>emit("send",{chatId,text,silent:true,replyTo:re&&re.sid},clearInput)],["send","Отложить отправку",()=>planner(chatId,text)]])}
function planner(chatId,text){modal(`<b>Отложить отправку</b><input id="kat" type="datetime-local" class="rin" min="${local(Date.now())}" value="${local(Date.now()+36e5)}"><label style="display:block;margin:8px 0"><input type="checkbox" id="ksl"> Без звука</label><button class="btn" id="kok">Запланировать</button>`);
 $("kok").onclick=async()=>{try{await sApi("/api/scheduled",{chatId,text,at:new Date($("kat").value).getTime(),silent:$("ksl").checked});closeM();if(cur&&cur.id===chatId)clearInput();info("Готово","Сообщение отправится в выбранное время. Список — в меню чата.")}catch(e){fail(e)}}}
async function planned(){const chatId=cur.id;try{const l=await sApi("/api/scheduled?chatId="+chatId);
 modal(`<b>Отложенные сообщения</b>${l.map(x=>`<div style="display:flex;gap:10px;padding:8px 0"><div style="flex:1;min-width:0;word-break:break-word">${esc(x.text.slice(0,120))}<br><small style="color:var(--tx2)">${new Date(x.at).toLocaleString("ru",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}${x.silent?" · без звука":""}</small></div><button data-id="${+x.id}" class="btn" style="width:auto;margin:0">✕</button></div>`).join("")||'<p class="mt">Пусто</p>'}`);
 $("modc").querySelectorAll("[data-id]").forEach(b=>b.onclick=async()=>{await sApi("/api/scheduled/"+b.dataset.id+"/delete",{});planned()})}catch(e){fail(e)}}
let inChat=false;const mn0=menu;menu=function(t,items,head){if(inChat){inChat=false;items=[...items,["send","Отложенные сообщения",planned]]}return mn0.call(this,t,items,head)};
const cm=chatMenu;chatMenu=function(){inChat=!!(cur&&cur.srv);try{return cm.apply(this,arguments)}finally{inChat=false}};
const top=document.querySelector("#chat .top .circ:last-child");if(top)top.onclick=()=>chatMenu();
let muted=null;
function syncMutes(){if(!muted)return;C.forEach(c=>{if(!c.srv||!c.kmu)return;const on=!!c.mu;if(on!==muted.has(c.id)){muted[on?"add":"delete"](c.id);sApi("/api/mutes",{chatId:c.id,on}).catch(()=>{})}})}

/* ---------- упоминания ---------- */
window.kgMention=t=>!!ME&&(String(t).toLowerCase().match(/@[a-z][a-z0-9_]*/g)||[]).includes("@"+ME.username.toLowerCase());
const ac=add("kac",$("chat")),mem={};
$("t").addEventListener("input",async()=>{ac.style.display="none";if(!cur||!cur.srv||!cur.room)return;const id=cur.id,t=$("t");
 const q=t.value.slice(0,t.selectionStart).match(/(^|\s)@([A-Za-z0-9_]*)$/);if(!q)return;
 try{if(!mem[id]||Date.now()-mem[id].at>60000)mem[id]={at:Date.now(),l:(await sApi("/api/rooms/"+id)).members}}catch(e){return}
 if(!cur||cur.id!==id)return;const f=q[2].toLowerCase(),l=mem[id].l.filter(u=>u.id!==ME.id&&(u.username.toLowerCase().startsWith(f)||u.name.toLowerCase().startsWith(f))).slice(0,20);
 ac.innerHTML=l.map(u=>`<div data-n="${esc(u.username)}">${esc(u.name)} <span style="color:var(--tx2)">@${esc(u.username)}</span></div>`).join("");ac.style.display=l.length?"block":"none"});
ac.addEventListener("pointerdown",e=>{const d=e.target.closest("[data-n]");if(!d)return;e.preventDefault();const t=$("t"),p=t.selectionStart,head=t.value.slice(0,p).replace(/@[A-Za-z0-9_]*$/,"@"+d.dataset.n+" ");t.value=head+t.value.slice(p);t.setSelectionRange(head.length,head.length);ac.style.display="none";tc()});
const oc=openChat;openChat=function(){ac.style.display="none";au.pause();const r=oc.apply(this,arguments);tc();return r};

/* ---------- истории ---------- */
const bar=add("kst",document.body);$("tabs").before(bar);
let ST=[],V=null;
const view=add("ksv",app),pick=document.createElement("input");pick.type="file";pick.accept="image/*,video/mp4,video/webm,video/quicktime";pick.hidden=true;document.body.append(pick);
function drawBar(){const mine=ST.find(u=>u.mine),others=ST.filter(u=>!u.mine).sort((a,b)=>a.items.every(i=>i.seen)-b.items.every(i=>i.seen));
 bar.innerHTML=`<div data-u="me"><span>${mine?esc(mine.name[0]):"＋"}</span><small>Моя история</small></div>`+(mine?`<div data-u="add"><span>＋</span><small>Добавить</small></div>`:"")+others.map(u=>`<div data-u="${+u.userId}" class="${u.items.some(i=>!i.seen)?"new":""}"><span>${esc(u.name[0]||"?")}</span><small>${esc(u.name)}</small></div>`).join("")}
const loadStories=async()=>{try{ST=await sApi("/api/stories");drawBar()}catch(e){}};
bar.onclick=e=>{const d=e.target.closest("[data-u]");if(!d)return;const u=d.dataset.u==="me"?ST.find(x=>x.mine):ST.find(x=>x.userId==d.dataset.u);if(!u)return pick.click();openStory(u)};
const shrink=f=>new Promise((ok,no)=>{const img=new Image();img.onload=()=>{let k=Math.min(1,1280/Math.max(img.width,img.height)),q=.85,out;const c=document.createElement("canvas");
  do{c.width=img.width*k;c.height=img.height*k;c.getContext("2d").drawImage(img,0,0,c.width,c.height);out=c.toDataURL("image/jpeg",q);k*=.85;q-=.05}while(out.length>850000&&q>.4);URL.revokeObjectURL(img.src);ok(out)};
 img.onerror=()=>no(new Error("Не удалось открыть фото"));img.src=URL.createObjectURL(f)});
pick.onchange=()=>{const f=pick.files[0];pick.value="";if(!f)return;const video=f.type.startsWith("video/");if(video&&f.size>20*1048576)return info("История","Видео не больше 20 МБ");
 modal('<b>Новая история</b><input id="kcap" class="rin" maxlength="200" placeholder="Подпись (необязательно)"><button class="btn" id="kpub">Опубликовать на 24 часа</button>');
 $("kpub").onclick=async()=>{const caption=$("kcap").value;modal("<p>Загружаю…</p>");try{await sApi("/api/stories",video?{video:await upload(f),caption}:{photo:await shrink(f),caption});closeM();loadStories()}catch(e){closeM();fail(e)}}};
function openStory(u){const i=u.items.findIndex(x=>!x.seen);V={u,i:i<0?0:i};view.style.display="flex";show1()}
function closeStory(){if(!V)return;clearInterval(V.timer);V=null;view.style.display="none";view.innerHTML="";loadStories()}
function step(n){if(!V)return;const i=V.i+n;if(i>=V.u.items.length)return closeStory();V.i=Math.max(0,i);show1()}
function show1(){clearInterval(V.timer);const u=V.u,s=u.items[V.i];if(!s)return closeStory();
 view.innerHTML=`<div class="bars">${u.items.map((_,i)=>`<i><b style="width:${i<V.i?100:0}%"></b></i>`).join("")}</div><div class="hd"><b>${esc(u.name)} <small style="opacity:.7">${hm(s.created)}</small></b><button data-a="x">✕</button></div><div class="md" data-a="nav">${s.kind==="video"?`<video src="${MRE.test(s.src)?media(s.src):""}" autoplay playsinline></video>`:`<img src="${picOk(s.src)?s.src:""}">`}</div><p style="text-align:center;margin:8px">${esc(s.caption)}</p><div class="ft">${u.mine?`<button data-a="views">👁 ${+s.views}</button><button data-a="new">＋ Ещё</button><button data-a="del">Удалить</button>`:["❤️","🔥","😂","👍","😮"].map(r=>`<button data-r="${r}" style="${s.reaction===r?"background:#3390ec":""}">${r}</button>`).join("")+'<button data-a="star">⭐ Подарить</button>'}</div>`;
 const fill=view.querySelectorAll(".bars b")[V.i],v=view.querySelector("video");let t=0;
 if(v)v.play().catch(()=>{v.muted=true;v.play().catch(()=>{})});
 V.timer=setInterval(()=>{const hold=$("mod").classList.contains("open");if(v){hold?v.pause():v.paused&&!v.ended&&v.play().catch(()=>{});const p=v.ended?1:isFinite(v.duration)?v.currentTime/v.duration:(t+=hold?0:.1)/60;fill.style.width=p*100+"%";if(p>=1)step(1)}else{if(!hold)t+=.1;fill.style.width=t/6*100+"%";if(t>=6)step(1)}},100);
 if(!u.mine){s.seen=true;sApi("/api/stories/"+s.id+"/view",{}).catch(()=>{})}}
view.onclick=async e=>{if(!V)return;const s=V.u.items[V.i],r=e.target.closest("[data-r]"),a=e.target.closest("[data-a]")?.dataset.a;
 try{if(r){await sApi("/api/stories/"+s.id+"/view",{reaction:r.dataset.r});s.reaction=r.dataset.r;view.querySelectorAll("[data-r]").forEach(b=>b.style.background=b===r?"#3390ec":"")}
 else if(a==="x")closeStory();else if(a==="nav")step(e.clientX<view.getBoundingClientRect().left+view.clientWidth/3?-1:1);
 else if(a==="new"){closeStory();pick.click()}
 else if(a==="del"){await sApi("/api/stories/"+s.id+"/delete",{});closeStory()}
 else if(a==="views"){const l=await sApi("/api/stories/"+s.id+"/viewers");modal(`<b>Кто смотрел</b>${l.map(x=>`<div style="padding:6px 0">${esc(x.name)} ${esc(x.reaction)}${x.stars?" · "+(+x.stars)+" ★":""}</div>`).join("")||'<p class="mt">Пока никто</p>'}`)}
 else if(a==="star"){modal(`<b>Подарить звёзды автору</b><div style="display:flex;gap:8px;margin-top:10px">${[10,50,100,500].map(n=>`<button class="btn" data-n="${n}">${n} ★</button>`).join("")}</div>`);
  $("modc").querySelectorAll("[data-n]").forEach(b=>b.onclick=async()=>{try{await sApi("/api/stories/"+s.id+"/star",{stars:+b.dataset.n});info("Спасибо","Звёзды отправлены");refreshMe()}catch(x){fail(x)}})}}catch(x){fail(x)}};

/* ---------- пуш-уведомления ---------- */
const note=add("kpn",document.body);bar.after(note);
const can=()=>"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
async function subscribe(){const reg=await navigator.serviceWorker.ready;let s=await reg.pushManager.getSubscription();
 const {key}=await sApi("/api/push/key"),bin=Uint8Array.from(atob(key.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
 if(s&&s.options.applicationServerKey&&String(new Uint8Array(s.options.applicationServerKey))!==String(bin)){await s.unsubscribe();s=null}
 if(!s)s=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bin});
 await sApi("/api/push/subscribe",s.toJSON())}
function pushInit(){if(!can()||!S.notif)return;if(Notification.permission==="granted")return subscribe().catch(e=>console.warn(e));
 if(Notification.permission!=="default"||localStorage.kgNoPush)return;
 note.innerHTML='<span>Получать сообщения, когда приложение закрыто?</span><button class="btn" style="width:auto;margin:0">Включить</button><b style="cursor:pointer">✕</b>';note.style.display="flex";
 note.querySelector("button").onclick=async()=>{note.style.display="none";try{if(await Notification.requestPermission()==="granted")await subscribe()}catch(e){fail(e)}};
 note.querySelector("b").onclick=()=>{note.style.display="none";localStorage.kgNoPush=1}}
const lo=logout;logout=async function(){const a=arguments;try{const s=can()&&await(await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();if(s)await sApi("/api/push/unsubscribe",{endpoint:s.endpoint})}catch(e){}return lo.apply(this,a)};

/* ---------- подключение ---------- */
const vis=()=>SOCK&&SOCK.emit("visibility",{visible:document.visibilityState==="visible"});
document.addEventListener("visibilitychange",()=>{vis();if(document.visibilityState!=="visible"){press=null;if(R)R.finish(false)}else if(SOCK)loadStories()});
let hooked=null,want=+new URLSearchParams(location.search).get("chat")||0;
const goChat=id=>{if(C.some(c=>c.id===id))openChat(id)};
navigator.serviceWorker&&navigator.serviceWorker.addEventListener("message",e=>{if(e.data&&e.data.openChat)goChat(+e.data.openChat)});
const sl=srvLoadChats;srvLoadChats=async function(){await sl.apply(this,arguments);try{muted=new Set(await sApi("/api/mutes"));C.forEach(c=>{if(c.srv){c.mu=muted.has(c.id);c.kmu=1}});rChats()}catch(e){}};
function hook(){if(!SOCK||hooked===SOCK)return;hooked=SOCK;SOCK.on("connect",()=>{vis();loadStories()});SOCK.on("story",()=>{if(!V)loadStories()});if(SOCK.connected){vis();loadStories()}
 pushInit();if(want){goChat(want);want=0;history.replaceState(null,"",location.pathname)}}
const sc=srvConnect;srvConnect=function(){sc.apply(this,arguments);hook()};
if(SOCK){srvLoadChats().then(hook).catch(()=>{})}
})();
