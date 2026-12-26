import fs from 'fs'; import path from 'path';
const A='packages/site-app/', S=A+'src/', O=process.argv[2]+'/';
const rd=f=>fs.readFileSync(f,'utf8'), wr=(f,t)=>fs.writeFileSync(f,t);
// theme
let t=rd(S+'global/themes/theme.css'); const cut=t.lastIndexOf('@media (--variants-mqxfr2bo1)');
let d=t.slice(0,cut), m=t.slice(cut); const F='public-sans';
const set=(s,k,v)=>{const r=new RegExp('(--'+k+':)[^;]*;'); if(!r.test(s)) throw new Error('no '+k); return s.replace(r,(_,a)=>a+' '+v+';')};
const D={'wst-base-1-color':'#F0F0EA','wst-base-2-color':'#10272A','wst-shade-1-color':'#DEDCD0','wst-shade-2-color':'#BDBCAF','wst-shade-3-color':'#4B5A59','wst-accent-1-color':'#0D5C4B','wst-accent-2-color':'#0B2A2D','wst-accent-3-color':'#8A4B1F','wst-accent-4-color':'#E8A93E'};
for(const [k,v] of Object.entries(D)) d=set(d,k,v);
const font=(w,n,l)=>`normal normal ${w} --spx(${n})/${l}em ${F}`;
const C='clarendon-w01-medium-692107', fnt=(k,w,n,l,u)=>`normal normal ${w} ${u?n+'px':`--spx(${n})`}/${l}em ${/heading-[1-4]/.test(k)?C:F}`;
const T={'heading-1':[400,92,1.02,46,1.04],'heading-2':[400,50,1.12,34,1.14],'heading-3':[400,38,1.15,28,1.18],'heading-4':[400,27,1.25,23,1.28],'heading-5':[600,21,1.32,19,1.35],'heading-6':[600,18,1.35,17,1.35],'paragraph-1':[400,19.5,1.52,18,1.52],'paragraph-2':[500,17,1.6,17,1.6],'paragraph-3':[400,14.5,1.5,14.5,1.5]};
for(const [k,[w,n,l,mn,ml]] of Object.entries(T)){ d=set(d,'wst-'+k+'-font',fnt(k,w,n,l)); m=set(m,'wst-'+k+'-font',fnt(k,w,mn,ml,k!=='heading-1')); }
for(const [k,v] of Object.entries({'heading-1':'-0.025em','heading-2':'-0.015em','heading-3':'-0.012em','heading-4':'-0.005em','heading-5':'-0.005em','heading-6':'0em','paragraph-1':'0em','paragraph-2':'0em','paragraph-3':'0em'})) d=set(d,'wst-'+k+'-letter-spacing',v);
for(const b of ['primary','secondary']){ for(const c of ['top-left','top-right','bottom-left','bottom-right']) d=set(d,`wst-button-${b}-border-${c}-radius`,'2px'); for(const [s,v] of [['top',15],['bottom',15],['left',26],['right',26]]) d=set(d,`wst-button-${b}-padding-${s}`,v+'px'); }
for(const s of ['left','right','top','bottom']) d=set(d,`wst-button-secondary-border-${s}-width`,'0px');
d=set(d,'button-primary-hover-background-color','#093F34'); d=set(d,'wst-button-secondary-background-color','var(--wst-accent-4-color)'); d=set(d,'wst-button-secondary-color','var(--wst-base-2-color)'); d=set(d,'button-secondary-hover-background-color','#F3C06A'); d=set(d,'button-secondary-label-hover-color','#10272A');
d=set(d,'wst-button-tertiary-color','var(--wst-accent-1-color)');
wr(S+'global/themes/theme.css',d+m);
// header
const H=S+'global/components/Header_mb7ogqqn/'; let h=rd(H+'structure.jsx');
if(!h.includes('85ec4c056f7a46d4932787bb6d81b96f')&&!/logo-done/.test(h)){ h=h.replace(/svgId=\{svg\([\s\S]*?\n\s*\)\}/,"svgId={svg('/icons/logo.svg', '/icons/logo.svg')}").replace(/\n\s*image=\{\{\s*name: 'Logo Component2[\s\S]*?\n\s{20}\}\}/,'').replace("'Homepage'","'Watershed Watch home'"); wr(H+'structure.jsx',h);}
let l=rd(H+'layout.css'); const q=l.indexOf('@media'); let ld=l.slice(0,q), lm=l.slice(q);
const rule=(s,c,e)=>s.replace(new RegExp('(\\.'+c+' \\{)([^}]*)'),(_,a,b)=>{for(const [k,v] of Object.entries(e)) b=b.replace(new RegExp('(\\n\\s*'+k+':)[^;\\n]*;?'),(_,x)=>x+' '+v+';'); return a+b});
ld=rule(ld,'comp-mvjn9k3a',{'width':'14.6%','aspect-ratio':'1 / 0.20457','margin-top':'--spx(20)','margin-bottom':'--spx(20)','margin-left':'--spx(72)'});
ld=rule(ld,'comp-mu1byz6d',{'width':'max-content','align-self':'center','margin-top':'--spx(0)','margin-bottom':'--spx(0)','margin-right':'--spx(56)'});
lm=rule(lm,'comp-mvjn9k3a',{'width':'48%','max-width':'200px','aspect-ratio':'1 / 0.20457','margin-top':'18px','margin-bottom':'18px'}); lm=rule(lm,'comp-mu1byz6d',{'align-self':'center','margin-top':'0px','margin-bottom':'0px'});
wr(H+'layout.css',ld+lm);
let s=rd(H+'style.css').replaceAll('var(--wst-base-1-color)','var(--wst-accent-2-color)').replaceAll('var(--wst-base-2-color)','var(--wst-base-1-color)').replaceAll('var(--wst-paragraph-2-color)','var(--wst-base-1-color)').replace(/--overlay-background: #[0-9A-Fa-f]+/g,'--overlay-background: #0B2A2D');
if(rd(H+'style.css').includes('--overlay-background: #0B2A2D')) s=rd(H+'style.css');
s=s.replace(/(\.comp-mvjn9k3a \{[^}]*)--fill:[^;]*;/,'$1--opacity: 1;').replace(/(animated-icon \{[^}]*)--opacity: 1;/g,'$1--fill: var(--wst-base-1-color);');
wr(H+'style.css',s);
for(const f of ['structure.jsx','layout.css','style.css']) fs.copyFileSync(O+'footer/'+f,S+'global/components/Footer_kbgakgyt/'+f);
fs.copyFileSync(O+'menu.json',S+'global/menus/CUSTOM_MAIN_MENU.json');
fs.mkdirSync(A+'public/icons',{recursive:true}); for(const f of fs.readdirSync(O+'public/icons')) fs.copyFileSync(O+'public/icons/'+f,A+'public/icons/'+f);
const home=S+'pages/(home)';
for(const p of fs.readdirSync(O+'src/pages')){ const dst=S+'pages/'+p;
  if(!fs.existsSync(dst)){ fs.cpSync(home,dst,{recursive:true}); let n=p.split(/[^a-z0-9]+/i).map(x=>x[0].toUpperCase()+x.slice(1)).join(''); const g=dst+'/_generated/'; fs.renameSync(g+'Home.jsx',g+n+'.jsx'); fs.renameSync(g+'Home.css',g+n+'.css'); wr(g+n+'.jsx',rd(g+n+'.jsx').replace('./Home.css','./'+n+'.css').replace('function Home(','function '+n+'(')); wr(g+'index.jsx',rd(g+'index.jsx').replaceAll('Home',n)); const un=JSON.parse(rd(dst+'/unmapped.json')); }
  const un=JSON.parse(rd(dst+'/unmapped.json')), mine=JSON.parse(rd(O+'src/pages/'+p+'/unmapped.json')); un.components=p==='(home)'?{...Object.fromEntries(Object.entries(un.components).filter(([k])=>k==='comp-mb7ogqrp'||k==='comp-kbgakxmn')),...mine.components}:mine.components; 
  fs.rmSync(dst+'/servicesConfigs/interactions.ts',{force:true});
  fs.cpSync(O+'src/pages/'+p,dst,{recursive:true}); wr(dst+'/unmapped.json',JSON.stringify(un,null,2)+'\n'); }
console.log(fs.readdirSync(S+'pages'));
