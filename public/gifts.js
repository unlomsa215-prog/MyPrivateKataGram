(()=>{
const N={"pepe": 51, "west": 51, "swag": 51, "ring": 101, "band": 51, "toy": 69, "medal": 51, "cigar": 51, "helmet": 51, "eagle": 51, "lowrider": 51, "neko": 61, "peach": 81, "snoop": 51, "perfume": 51, "oscar": 101, "watch": 51, "cat": 50, "ufc": 46, "calendar": 101};
// 2 тёмных (Black, Onyx Black) и 1080 цветных
const H='Red Crimson Scarlet Coral Tomato Orange Tangerine Amber Gold Honey Lemon Lime Pistachio Green Emerald Jade Mint Teal Turquoise Aqua Cyan Sky Azure Cobalt Blue Sapphire Indigo Violet Purple Amethyst Orchid Magenta Fuchsia Pink Rose Ruby'.split(' ');
const T='Pure Soft Pale Bright Vivid Royal Deep Rich Warm Cool Misty Dusty Frosted Silky Velvet Satin Pastel Neon Electric Lunar Solar Arctic Desert Ocean Forest Candy Berry Crystal Pearl Classic'.split(' ');
const col=[];T.forEach((t,j)=>H.forEach((n,i)=>{const h=(i*10+j%5*2)%360,sat=30+(j*13)%55,l=42+(j*7)%22;col.push({n:t+' '+n,a:`hsl(${h},${sat}%,${l+8}%)`,b:`hsl(${h+8},${sat}%,${l-18}%)`,c:`hsl(${h},${sat}%,${Math.max(8,l-32)}%)`})}));
const dark=[{n:'Black',a:'#2e2e30',b:'#000000',c:'#8a8a8a'},{n:'Onyx Black',a:'#4a4f55',b:'#0c0d0f',c:'#000000'}];
// больше тысячи значков для узора и 4 раскладки
const S=[];for(const [x,y] of [[0x1F300,0x1F320],[0x1F32D,0x1F393],[0x1F3A0,0x1F3CA],[0x1F3CF,0x1F3F0],[0x1F400,0x1F4FC],[0x1F680,0x1F6C5],[0x1F90C,0x1F9FF],[0x1FA70,0x1FA7C]])for(let c=x;c<=y;c++){const ch=String.fromCodePoint(c);if(/\p{Emoji_Presentation}/u.test(ch))S.push(ch)}
const L=[[[6,70,22],[10,112,18],[14,150,14]],[[8,72,18],[12,110,16],[18,150,12]],[[5,66,26],[8,108,20],[12,148,16]],[[4,68,28],[8,100,14],[16,146,18]]];
const key=g=>g&&N[g.base]?g.base:null;
const model=g=>g.nft&&g.serial?(g.serial-1)%N[g.base]+1:1;
const hash=t=>{let h=2166136261;for(const c of t)h=Math.imul(h^c.charCodeAt(0),16777619)>>>0;return h};
const back=g=>{const h=hash(g.base+':'+g.serial),r=h%100;return r<16?dark[r%2]:col[(h>>>7)%col.length]};
window.KGC=g=>key(g)&&g.nft?back(g).a:null;
const pat=(e,c,l)=>{let t='';l.forEach(([n,r,z],j)=>{const o=[.55,.35,.22][j];for(let i=0;i<n;i++){const a=(i/n+j*.04)*6.283;t+=`<text x="${160+r*Math.cos(a)}" y="${160+r*Math.sin(a)}" font-size="${z}" opacity="${o}">${e}</text>`}});
 const s=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" text-anchor="middle"><filter id="f"><feFlood flood-color="${c}"/><feComposite in2="SourceAlpha" operator="in"/></filter><g filter="url(#f)">${t}</g></svg>`;
 return `url(data:image/svg+xml,${encodeURIComponent(s).replace(/'/g,'%27').replace(/\(/g,'%28').replace(/\)/g,'%29')})`};
for(const k in N)GIMG[k]=GIMG[k]||"data:,";
const _bg=cardBg,_art=cardArt;
cardBg=g=>{if(!key(g)||!g.nft)return _bg(g);const {a,b,c}=back(g),h=hash(g.serial+'/'+g.base);return `${pat(S[h%S.length],c,L[(h>>>11)%4])} center/cover no-repeat,radial-gradient(circle at 50% 42%,${a},${b})`};
const art=(k,m,sz)=>`<span class="kg" data-src="${(typeof SERVER==='string'?SERVER:'')}/g/${k}/${m}.tgs" style="display:inline-block;width:${sz}px;height:${sz}px;vertical-align:middle"></span>`;
cardArt=(g,sz)=>key(g)?art(g.base,model(g),sz):_art(g,sz);
wornIco=w=>key(w)?`<span class="kg-nick">${art(w.base,model(w),28)}</span>`:`<span class="tg-wicon" style="background:${_bg(w)}">${_art(w,16)}</span>`;
addPattern=async()=>{};
const _bgn=bgName;bgName=g=>key(g)&&g.nft?back(g).n:_bgn(g);
window.KGA=(b,sz)=>N[b]?art(b,1,sz):"";
const packs={};
const open_=(p,v)=>{if(Array.isArray(v))return v.map(x=>open_(p,x));if(v&&typeof v==='object'){if('~' in v)return open_(p,p.d[v['~']]);const o={};for(const k in v)o[k]=open_(p,v[k]);return o}return v};
const load=async u=>{if(window.KGD?.[u])return window.KGD[u];const [,pre,c,n]=u.match(/^(.*)\/g\/(\w+)\/(\d+)\.tgs$/);
 const p=await(packs[c]||(packs[c]=fetch(`${pre}/packs/${c}.br`).then(r=>r.ok?r.json():Promise.reject()).catch(e=>{delete packs[c];throw e})));return JSON.stringify(open_(p,p.r[n]))};
const live=new Map();
const io=new IntersectionObserver(es=>es.forEach(async e=>{const el=e.target;el._v=e.isIntersecting;
 if(!e.isIntersecting){live.get(el)?.destroy();live.delete(el);return}
 try{const t=await load(el.dataset.src);if(!el._v||live.has(el)||!window.lottie)return;el.textContent='';
  const big=el.offsetWidth>=60&&!document.body.classList.contains('noanim');
  live.set(el,lottie.loadAnimation({container:el,renderer:'svg',loop:big,autoplay:big,animationData:JSON.parse(t)}))}catch(x){console.warn(x)}}),{rootMargin:'100px'});
const scan=()=>{document.querySelectorAll('.kg:not([data-on])').forEach(el=>{el.dataset.on=1;io.observe(el)});live.forEach((a,el)=>{if(!el.isConnected){a.destroy();live.delete(el);io.unobserve(el)}})};
new MutationObserver(scan).observe(document.body,{childList:true,subtree:true});
document.head.insertAdjacentHTML('beforeend','<style>.kg-nick{display:inline-block;width:28px;height:28px;margin-left:4px;vertical-align:middle}.tg-orb{background:none!important;border:0!important;box-shadow:none!important;border-radius:0!important;overflow:visible!important}.tg-orb .kg{width:52px!important;height:52px!important;flex:none}</style>');
scan();
})();
