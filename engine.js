function kgEngine(st,d,rnd,I){
 const S=["🍒","🍋","💎","⭐","7️⃣"],RED=[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36],C={start:100,gold:1000,durov:5000};
 const pool=c=>{const p=C[c],L=Object.keys(I).filter(k=>I[k].p>=p*.2&&I[k].p<=p*20).map(k=>[k,I[k].p]);L.push(["s",Math.round(p*.2)],["s",Math.round(p*.5)]);
  let a=0,b=8,w;for(let i=0;i<40;i++){const m=(a+b)/2;w=L.map(x=>(p/x[1])**m);const s=w.reduce((q,v)=>q+v),ev=L.reduce((q,x,j)=>q+x[1]*w[j],0)/s;ev>p*.9?a=m:b=m}
  const s=w.reduce((q,v)=>q+v);const P=L.map((x,j)=>({k:x[0],p:x[1],w:w[j]/s})),h=P.reduce((q,x)=>q+(x.p>=p?x.w:0),0),t=Math.min(.95,h*3);P.forEach(x=>x.w*=x.p>=p?t/h:(1-t)/(1-h));return P};
 const BOOST=3,need=n=>{if(st.b<n)throw Error("Недостаточно звёзд");st.b-=n};let r={};
 if(d.act==="dep"||d.act==="out"){const a=d.sum,dep=d.act==="dep";if(!Number.isInteger(a)||a<1)throw Error("Введите сумму");if((dep?st.w:st.b)<a)throw Error("Недостаточно средств");st.w+=dep?-a:a;st.b+=dep?a:-a}
 else if(d.act==="take"){const i=st.inv.indexOf(d.id);if(i<0)throw Error("Предмета нет");st.inv.splice(i,1);r.took=d.id}
 else if(d.act==="info")r.pool=pool(C[d.id]?d.id:"start");
 else if(d.act==="open"){if(!C[d.id])throw Error("Нет такого кейса");const P=pool(d.id);need(C[d.id]);let t=rnd(1e6)/1e6,i=0;while(i<P.length-1&&(t-=P[i].w)>0)i++;const x=P[i];x.k==="s"?st.b+=x.p:st.inv.push(x.k);st.n++;r={got:x,pool:P}}
 else if(d.act==="bonus"){const left=st.last+864e5-Date.now();if(left>0)throw Error("Бонус через "+Math.ceil(left/36e5)+" ч");const v=100+rnd(551);st.b+=v;st.last=Date.now();r.got={k:"s",p:v}}
 else if(d.act==="sell"){const i=st.inv.indexOf(d.id);if(i<0)throw Error("Предмета нет");st.inv.splice(i,1);st.b+=I[d.id].p}
 else if(d.act==="upgrade"){const i=st.inv.indexOf(d.id);if(i<0||!I[d.to]||I[d.to].p<=I[d.id].p)throw Error("Выбери предмет и цель дороже");const c=Math.min(.9,BOOST*.9*I[d.id].p/I[d.to].p),t=rnd(1e6)/1e6;st.inv.splice(i,1);if(t<c)st.inv.push(d.to);r={t,c,win:t<c}}
 else if(d.act==="play"){const b=d.bet,p=d.pick;if(!Number.isInteger(b)||b<1||b>1e12)throw Error("Введи ставку от 1 ★");let show,x;
  if(d.game==="slots"){const a=[S[rnd(5)],S[rnd(5)],S[rnd(5)]],u=new Set(a).size;show=a.join(" ");x=u===1?10:u===2?1:0}
  else if(d.game==="roul"&&["red","black","zero"].includes(p)){const v=rnd(37),c=!v?"zero":RED.includes(v)?"red":"black";show={zero:"🟢",red:"🔴",black:"⚫"}[c]+" "+v;x=c===p?(v?2:36):0}
  else if(d.game==="dice"&&["even","odd","1","2","3","4","5","6"].includes(p)){const v=rnd(6)+1;show="🎲 "+v;x=(p==="even"?v%2===0:p==="odd"?v%2===1:+p===v)?(p.length>1?1.9:5):0}
  else throw Error("Неверная игра");
  need(b);const back=Math.floor(b*x);st.b+=back;r={show,w:back-b}}
 return{...r,balance:st.b,wallet:st.w,inv:st.inv,n:st.n,last:st.last}}
if(typeof module!=="undefined")module.exports=kgEngine;
