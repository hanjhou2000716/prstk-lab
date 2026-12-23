function portfolios(data){
const tw=k=>/^\d/.test(k),lev=k=>({QLD:2,SSO:2,TQQQ:3,UPRO:3,'00685L':2,'00631L':2}[k]||1)
const proxy={'0050':'^TWII','006208':'^TWII','00631L':'^TWII','00685L':'^TWII','00662':'^NDX',QQQ:'^NDX',QQQM:'^NDX',QLD:'^NDX',TQQQ:'^NDX',VOO:'^GSPC',SSO:'^GSPC',UPRO:'^GSPC'}
const cache=new Map(),maps={},last=a=>a[a.length-1]
function prices(k,stress){
 const src=stress?proxy[k]:k
 if(!data[src]?.length)throw Error('缺少行情或適用指數 '+k)
 const id=src+'_'+(stress?lev(k):1)
 if(!maps[id]){
  let v=1,old
  let bars=data[src]
  if(src==='TWD=X')bars=bars.filter(row=>row[1]>15&&row[1]<60)
  if(['0050','00631L','00662'].includes(src)){
   const safe={'0050':'2014-01-02','00631L':'2015-08-25','00662':'1998'}[src]
   bars=bars.filter(row=>row[0]>=safe)
   if(src==='00662'){
    const at=bars.findIndex(r=>r[0]>='2026-11-09')
    if(at>0&&Math.abs(bars[at][1]/bars[at-1][1]-.2)<.025)
     bars=bars.map(([d,x],j)=>[d,j<at?x/5:x])
   }
  }
  maps[id]=new Map(bars.map(([d,x])=>{
   if(!(x>0))throw Error('行情異常 '+k)
   if(old)v*=Math.max(.00001,1+(x/old-1)*(stress?lev(k):1))
   old=x;return [d,stress?v:x]
  }))
 }
 return maps[id]
}
function panel(c,stress){
 const codes=[c.core,...c.assets.map(x=>x[0])],key=[...codes,c.unit,stress].join('|')
 if(cache.has(key))return cache.get(key)
 const m=codes.map(k=>prices(k,stress)),fx=c.unit==='flat'||codes.every(k=>tw(k)===(c.unit==='TWD'))?null:prices('TWD=X',false)
 let rows=[],sum=0
 for(const [d,val] of m[0]){
  if(!m.every(x=>x.has(d))||fx&&!fx.has(d))continue
  const f=fx?fx.get(d):1
  const x=m.map((q,i)=>q.get(d)*(tw(codes[i])?1:f)/(c.unit==='USD'?f:1))
  const time=Date.parse(d)/86400000,mon=+d.slice(0,4)*12+Number(d.slice(5,7))
  sum+=val;if(rows.length>=200)sum-=rows[rows.length-200].raw
  const prev=last(rows)
  rows.push({d,x,time,mon,raw:val,trend:rows.length>=199&&val>sum/200,fx:x[0]/val,
    g:prev?x.map((v,j)=>v/prev.x[j]):x.map(()=>1)})
 }
 if(cache.size>60)cache.clear()
 cache.set(key,rows);return rows
}
function metrics(h){
 if(h.length<3)throw Error('期間不足')
 let peak=h[0][1],dd=0,s=0,sq=0,annual={},base=peak
 if(!(peak>0))throw Error('起始淨值無效')
 for(let i=0;i<h.length;i++){
  const row=h[i],year=row[0].slice(0,4)
  peak=Math.max(peak,row[1]);row[2]=row[1]/peak-1;dd=Math.min(dd,row[2])
  if(i){const r=h[i-1][1]?row[1]/h[i-1][1]-1:0;s+=r;sq+=r*r
   if(year!==h[i-1][0].slice(0,4))base=h[i-1][1]
   annual[year]=base?row[1]/base-1:0}
 }
 const n=h.length-1,vol=Math.sqrt(Math.max(0,(sq-s*s/n)/(n-1))*252),nav=last(h)[1]/h[0][1],years=(Date.parse(last(h)[0])-Date.parse(h[0][0]))/31557600000,cagr=nav**(1/years)-1
 return {h,annual,years,nav,ret:nav-1,cagr,dd,vol,sr:vol&&nav?s/n*252/vol:null,cal:dd&&nav?cagr/-dd:null}
}
function rolling(h,years){
 const z=[];let j=0
 for(let i=0;i<h.length;i++){
  const target=(+h[i][0].slice(0,4)+years)+h[i][0].slice(4)
  while(j<h.length&&h[j][0]<target)j++
  if(j>=h.length)break
  if(h[i][1]>0)z.push((h[j][1]/h[i][1])**(1/years)-1)
 }
 z.sort((a,b)=>a-b)
 if(!z.length)return null
 return {min:z[0],med:(z[z.length>>1]+z[(z.length-1)>>1])/2,win:z.filter(v=>v>0).length/z.length,n:z.length}
}
function replay(c,start,end,stress=false){
 if(c.pl>0&&(!(c.eligible>0)||c.eligible>100||!(c.pl<=c.own*c.eligible*c.cap/10000+1e-8)||!(c.own*c.eligible/c.pl>c.margin)))
  throw Error('擔保認列不足，無法建立此質押部位')
 const rows=panel(c,stress),a=rows.findIndex(t=>t.d>=start),b=rows.findLastIndex(t=>t.d<=end)
 if(a<0||b-a<2)throw Error('共同交易日不足')
 const {pl,loan,pr,lr,term,mode,rule,fee,margin,force,warn,renew,eligible,cap}=c
 const w=c.assets.map(p=>p[1]/100),cost=fee/10000,limit=pl/100
 let core=c.own/100,debt=mode==='dip'?0:limit,credit=loan/100,
 cash=1-core+debt+credit,interest=0,fees=0,low=Infinity,calls=0,forced=0,
 peak=rows[a].raw,pending=false,panic=false,brake=false,ruin=false,top=0,trades=0,watch=false,blocked=false
 const h=[],events=[],v=w.map(()=>0),rate=lr/1200,inst=credit*(rate?rate/(1-(1+rate)**-term):1/term)
 const sum=x=>x.reduce((a,b)=>a+b,0),gross=()=>core+cash+sum(v),ratio=()=>debt>1e-10?core*eligible/debt:Infinity
 const log=(d,msg)=>events.push([d,msg])
 function invest(x){
  const budget=Math.min(cash,Math.max(0,x))
  for(let i=0;i<v.length;i++){const spend=budget*w[i];v[i]+=spend/(1+cost);cash-=spend;fees+=spend*cost/(1+cost)}
 }
 function sell(funds){
  let need=Math.max(0,(funds-cash)/(1-cost)),tot=sum(v),sale=Math.min(tot,need)
  if(tot>0)for(let i=0;i<v.length;i++)v[i]*=1-sale/tot
  const part=Math.min(core,Math.max(0,need-sale));core-=part;fees+=(sale+part)*cost;cash+=(sale+part)*(1-cost)
 }
 function pay(x){sell(x);cash-=x}
 function liquid(){let total=sum(v);cash+=total*(1-cost);fees+=total*cost;v.fill(0)}
 const funds=c.own===100?debt+credit:cash,stages=mode==='half'?18:c.batches
 let invested=mode==='half'?.5:['monthly','batch'].includes(mode)?1/stages:mode==='trend'||mode==='dip'?0:1
 invest(funds*invested)
 const anchor=gross(),target=[core,...v,cash].map(x=>x/anchor),beta=()=>core*lev(c.core)+sum(v.map((x,j)=>x*lev(c.assets[j][0])))
 const exp=beta(),initial=[core,...v,cash]
 for(let i=a;i<=b;i++){
  const r=rows[i],d=r.d,prev=rows[i-1]
  if(i>a&&!ruin){
   const fx=r.fx/prev.fx
   core*=r.g[0];for(let j=0;j<v.length;j++)v[j]*=r.g[j+1]
   cash*=fx;debt*=fx;credit*=fx
   const int=debt*pr/100*(r.time-prev.time)/365;interest+=int;debt+=int
   const months=r.mon-rows[a].mon,newMonth=r.mon!==prev.mon
   if(credit>1e-9&&newMonth){
    let charge=credit*rate,due=Math.min(credit+charge,inst*r.fx/rows[a].fx)
    credit=Math.max(0,credit+charge-due);interest+=charge;pay(due)
   }
   if(panic){
    pay(debt);debt=0;brake=true;panic=false;log(d,'賣出還款，停止加碼');pending=false
   }else if(!brake){
    if(mode==='dip'&&prev.raw/peak<=1-c.dip/100&&top===0){
     const amt=Math.min(limit*r.fx/rows[a].fx,core*eligible/100*cap/100)
     debt+=amt;cash+=amt;top++;invest(amt);log(d,'回撤達標，借入加碼')
    }
    if(mode==='dynamic'&&newMonth&&ratio()>=renew){
     const add=Math.max(0,core*limit/Math.max(c.own/100,.01)-debt)
     if(add>1e-6&&core*eligible/(debt+add)>=renew){debt+=add;cash+=add;invest(add);log(d,'動態增貸')}
    }
    if(['monthly','batch','half'].includes(mode)&&newMonth&&invested<1){
     const part=Math.min(1-invested,(mode==='half'?.5:1)/stages)
     invest(funds*part*r.fx/rows[a].fx);invested=Math.min(1,invested+part)
    }
    if(mode==='trend'&&i-a>=1){
     if(prev.trend&&!sum(v)){invest(cash);log(d,'均線買進')}
     else if(!prev.trend&&sum(v)){liquid();log(d,'均線轉現金')}
    }
    if(pending&&ratio()>margin){
     const g=gross(),equity=g-debt-credit
     let aim=target.slice()
     if(rule==='maintenance'&&debt){
      const need=Math.min(1,debt*c.maint/eligible/g),rest=1-target[0]
      aim=[need,...target.slice(1).map(y=>rest?y*(1-need)/rest:0)]
      if(!rest)aim[aim.length-1]=1-need
     }
     if(rule==='exposure'){
      const factor=exp?Math.min(equity*anchor/g,1/(1-target.at(-1))):0
      aim=target.slice(0,-1).map(y=>y*Math.max(0,factor));aim.push(1-sum(aim))
     }
     const trans=sum([core,...v].map((x,j)=>Math.abs(x-g*aim[j])))*cost
     if(aim[0]*(g-trans)*eligible>=debt*renew){
      fees+=trans;core=aim[0]*(g-trans);for(let j=0;j<v.length;j++)v[j]=aim[j+1]*(g-trans);cash=last(aim)*(g-trans);trades++
     }
     pending=false
    }
    if(newMonth&&months%c.roll===0&&ratio()<renew){log(d,'未達續借線，次日還款');panic=true;blocked=true}
    const due=rule==='annual'?r.d.slice(0,4)!==prev.d.slice(0,4):rule==='quarter'?newMonth&&r.mon%3===1:newMonth
    if(invested>=.999999&&rule!=='hold'){
      pending=rule==='band'?[core,...v,cash].some((x,j)=>target[j]>0&&Math.abs(x/gross()-target[j])>=Math.min(.05,target[j]*.25)):due
    }
   }
   peak=Math.max(peak,r.raw)
  }
  const m=ratio();low=Math.min(low,m)
  if(!ruin&&debt>0){
   if(m<=warn&&!watch)log(d,'維持率預警')
   watch=m<=warn
   if(m<=margin){calls++;log(d,'觸發追繳');panic=true}
   if(m<=force){forced++;log(d,'強制處分');pay(debt);debt=0;brake=true;panic=false}
  }
  let nav=gross()-debt-credit
  if(nav<=0&&!ruin){ruin=true;log(d,'淨值歸零，仍可能欠款')}
  h.push([d,i===a?1:ruin?0:nav,0,Number.isFinite(m)?m:null,debt,credit,interest,fees,r.x[0]/rows[a].x[0],cash])
 }
 return {...metrics(h),interest,fees,low:Number.isFinite(low)?low:null,calls,forced,blocked,events,exp,trades,initial,ruin,ref:metrics(h.map(x=>[x[0],x[8]]))}
}
return {metrics,rolling,replay,tw,lev,proxy,panel}
}

const equal21=data.map(r=>r[5]);
;(async()=>{
'use strict'
const $=id=>document.getElementById(id),lib=$('library14'),studio=$('studio'),src=window.QDsource,rev=document.currentScript.src.split('?')[1]
const esc=x=>String(x).replace(/[&<>"']/g,s=>'&#'+s.charCodeAt(0)+';'),pct=x=>Number.isFinite(x)?(x*100).toFixed(2)+'%':'—',fmt=x=>Number.isFinite(x)?x.toFixed(2):'—',num=x=>Math.round(x).toLocaleString('zh-TW'),last=a=>a.at(-1)
const opts=(a,v)=>a.map(z=>{let [k,t]=Array.isArray(z)?z:[z,z];return '<option value="'+esc(k)+'" '+(k==v?'selected':'')+'>'+esc(t)+'</option>'}).join('')
const css=document.createElement('style')
css.textContent=`
#sub17{overflow:auto}#sub17 a{white-space:nowrap;flex:1;padding:10px 5px}
@media(max-width:390px){#sub17{gap:2px}#sub17 a{font-size:12px;padding:10px 2px}}
#library14.v2,#studio.v2,#replay21.v2{--sea:#1f4756;--mint:#e8f1ee;--accent:#a95030;--ink:#173745;--muted:#566e77;--border:#dfe6e3;color:var(--ink);text-align:left;font-variant-numeric:tabular-nums;min-width:0}
#library14.v2{padding:0;border:0;box-shadow:none;background:none}
.v2 .panel,.v2 .card{background:white;border:1px solid var(--border);padding:18px;border-radius:19px;margin:12px 0;box-shadow:0 3px 10px #123b4304;min-width:0}
.v2 h2,.v2 h3,.v2 p{margin:5px 0;line-height:1.5}.v2 h2{font-size:21px}.v2 h3{font-size:17px}
.v2 .micro{letter-spacing:.14em;font:600 11px/2 monospace;color:#a55d34}
.v2 .fine,.v2 p,.v2 label{color:var(--muted);font-size:13px;font-weight:400;letter-spacing:normal;line-height:1.65}
.v2 .flex{display:flex;gap:7px;align-items:center;flex-wrap:wrap}.v2 .spread{justify-content:space-between}
.v2 .grid2,.v2 .stats,.v2 .deck,.v2 .pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:10px 0}
.v2 .deck{align-items:start}.v2 .card{margin:0;padding:15px}.v2 .stats{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.v2 .stats>div{background:#f1f5f3;padding:9px;border-radius:10px;overflow-wrap:anywhere;font-size:12px;color:var(--muted)}
.v2 .stats b{font-size:15px;display:block;color:var(--ink);white-space:normal}
.v2 .card.expanded{grid-column:1/-1}.v2 .name{flex:1;min-width:0;overflow-wrap:anywhere;line-height:1.45;font-size:17px;font-weight:700}
.v2 .badge{padding:3px 8px;background:var(--mint);border-radius:7px;font-size:12px;color:#356258}
.v2 .warn2{background:#fff0e4;color:#934322}
.v2 button,.v2 select,.v2 input,#qd14 .v2 input{border:1px solid var(--border);border-radius:11px;font:inherit;font-size:14px;letter-spacing:0;background:white;padding:9px 11px;min-height:40px;max-width:100%;color:var(--sea);min-width:0}
.v2 button{cursor:pointer;line-height:1.35}.v2 label select,.v2 label input,#qd14 .v2 label input{width:100%;display:block;margin:3px 0;padding:8px;font-size:16px;box-sizing:border-box}
.v2 label{display:block;min-width:0}.v2 button[aria-pressed=true],.v2 .primary{background:var(--sea);color:white;border-color:var(--sea)}
.v2 .strip{display:flex;overflow-x:auto;gap:6px;margin:10px 0;padding-bottom:2px}#cat20{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
#cat20 button{padding:7px 1px;font-size:clamp(11px,3vw,14px)}
#per20 button{padding:6px 3px}
#reg20 button{padding:8px 5px}
@media(min-width:1040px){#cat20{grid-template-columns:repeat(9,minmax(0,1fr))}}
.v2 .strip button{white-space:nowrap;flex:1 0 auto;font-size:13px;padding:8px 10px}
.v2 svg{width:100%;height:auto;background:transparent;display:block;margin:4px 0;border:none;touch-action:pan-y}
.v2 .graph{padding:12px;background:#f4f7f6;border-radius:12px;margin:10px 0}.v2 .graph output{font-size:13px;color:var(--sea)}
.v2 .bars{display:flex;overflow:hidden;height:9px;border-radius:8px;margin:8px 0}.v2 .heat{display:grid;grid-template-columns:repeat(auto-fit,minmax(76px,1fr));gap:5px;margin:8px 0}
.v2 .heat span{border-radius:9px;padding:7px;font-size:12px;text-align:center}
.v2 details{border-top:1px solid var(--border);margin:12px 0;padding:10px 0}.v2 summary{cursor:pointer;list-style:disclosure-closed inside}
.v2 .actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}.v2 .actions button{flex:auto;font-size:13px;padding:7px}
.v2 .tray{position:sticky;bottom:78px;background:#e9f3ef;z-index:4;border:1px solid #ccdcd5;border-radius:14px;padding:9px}
.v2 .error{color:#a13827;font-size:14px;overflow-wrap:anywhere}.v2 [hidden]{display:none!important}
.v2 .holding{display:grid;grid-template-columns:1fr 88px 42px;gap:6px;margin:6px 0;align-items:center}
.v2 .ring{height:76px;width:76px;border-radius:50%;display:grid;place-items:center;flex:none}.v2 .ring:before{content:'';width:49px;height:49px;background:white;border-radius:50%}
@media(max-width:800px){.v2 .deck,.v2 .pair{grid-template-columns:minmax(0,1fr)}.v2 .panel,.v2 .card{padding:13px}.v2 .stats>div{padding:7px}.v2 .stats b{font-size:14px}.v2 .stats{gap:4px}}
@media(max-width:365px){.v2 .stats b{font-size:12px}.v2 .stats>div{padding:5px}.v2 .name{font-size:15px}.v2 .grid2{gap:6px}}
`
document.head.append(css)
studio.classList.add('v2')
studio.innerHTML='<article>正在載入台美股日線與策略資料…</article>'
const loading=document.createElement('p');loading.textContent='正在載入跨市場策略…';lib.prepend(loading)
try{
const [legacy,...groups]=await Promise.all([0,1,2,3,4].map(async i=>{const r=await fetch('series'+i+'.json?'+rev);if(!r.ok)throw Error('行情檔 '+i+' 載入失敗');return r.json()}))
const data=Object.assign({},...groups),{metrics,rolling,replay,tw,lev,proxy,panel}=portfolios(data)
const symbols=['006208','0050','00685L','00631L','00662','00679B','2330','QQQM','QQQ','QLD','TQQQ','VOO','SSO','UPRO','VTI','VT','TLT','SGOV','BIL','TSM','NVDA'].filter(k=>data[k])
const today=last(legacy.days),trainingEnd='2023-12-31',testStart='2024-01-01'
const tags=['全部','長期持有','資產配置','質押槓桿','量化擇時','優化研究','我的策略','收藏','質押情境']
const modes={once:'一次投入',dynamic:'每月檢查增貸',monthly:'定期定額（預備金）',batch:'分批投入',half:'一半立即＋一半分 18 期',dip:'回撤達標後借入',trend:'核心 200 日均線'}
const rules={hold:'不再平衡',quarter:'每季',annual:'每年',band:'5/25 閾值',exposure:'固定初始曝險',maintenance:'固定維持率'}
const base={core:'006208',assets:[['00685L',100]],own:100,pl:30,loan:0,pr:2.88,lr:3.28,term:120,mode:'once',rule:'hold',fee:10,margin:130,force:110,warn:180,renew:166,eligible:100,cap:60,roll:6,maint:250,batches:12,dip:20,unit:'TWD',capital:1000000}
const configs=[
 ['原型質押買加權正二',{}],['原型質押買台灣50正二',{assets:[['00631L',100]]}],['原型動態增貸買正二',{mode:'dynamic'}],['質押分 12 批買正二',{mode:'batch'}],['回撤 20% 質押加碼',{mode:'dip'}],['質押正二均線進出',{mode:'trend'}],['質押正二與現金各半',{assets:[['00685L',50]]}],['台股質押配置全球',{assets:[['VT',100]]}],
 ['台股質押買美股正二',{assets:[['QLD',100]]}],['那斯達克原型融資正二',{core:'QQQM',assets:[['QLD',100]],pr:6}],['標普原型融資正二',{core:'VOO',assets:[['SSO',100]],pr:6}],
 ['自有資金 70／30 對照',{own:70,pl:0}],['同曝險對照 · 原型四成與正二六成',{own:40,pl:0}]]
const markets=c=>{if(c.own===100&&!c.pl&&!c.loan)return tw(c.core)?'台股':'美股';const flags=[tw(c.core),...c.assets.map(([k])=>tw(k))];return flags.every(Boolean)?'台股':flags.some(Boolean)?'跨市場':'美股'}
const describe=c=>c.own===100&&!c.pl&&!c.loan?c.core+' · 還原行情 · '+(c.unit==='USD'?'美元':c.unit==='flat'?'固定匯率':'新台幣'):c.core+' '+c.own+'%'+(c.pl?'　質押 '+c.pl+'%':'')+(c.loan?'　信貸 '+c.loan+'%':'')+' → '+c.assets.map(([k,w])=>k+' '+w+'%').join(' · ')+(c.assets.reduce((s,x)=>s+x[1],0)<99.999?' ＋現金':'')
const make=(id,title,c,category=3)=>({id,title,c,cat:category,mkt:markets(c),sub:describe(c),scenario:!!c.pl&&lev(c.core)>1})
const fixed=configs.map(([name,o],i)=>make('p'+i,name,{...base,...o},i>=11?2:3))
for(const k of ['QQQM','QLD','VT','VOO','QQQ','TQQQ','SSO','UPRO','VTI','TLT','BIL','SGOV','TSM','NVDA','0050','00662','2330']){
 if(symbols.includes(k))fixed.push(make('h'+k,k+' 長期持有',{...base,core:k,assets:[[k,100]],pl:0,pr:tw(k)?2.88:6},1))
}
const oldNames=['動能與反波動配置','動能與最低變異配置','LightGBM 多因子選股','多週期趨勢配置','台灣50持有 · 含建倉成本','加權正二持有 · 含建倉成本','長期美債持有','台股與美債 60／40','原型與加權正二各半','原型、正二與美債平衡','季度相對強勢輪動','年度相對強勢輪動','63 日反波動配置','200 日均線分配']
const oldSubs=['006208 · 00685L · 00679B','006208 · 00685L · 00679B','006208 · 00685L · 00679B','006208 · 00685L · 00679B','006208','00685L','00679B','006208 60% · 00679B 40%','006208 50% · 00685L 50%','006208 40% · 00685L 20% · 00679B 40%','三檔擇一 · 63 日強度','三檔擇一 · 252 日強度','三檔反波動加權','三檔各自擇時 · 每檔上限 ⅓']
const old=legacy.paths.map((path,i)=>({id:'l'+i,title:oldNames[i],sub:oldSubs[i],mkt:'台股',cat:i<4||i>=10?4:i<7?1:2,path,idx:i}))
const etNames=['台灣50長期持有','台灣加權正二','台灣50正二','正二現金平衡','正二均線進出','恐慌指數擇時','原型單次質押加碼','原型動態質押加碼','正二質押轉原型','正二質押再加碼','台股兩倍槓桿模擬']
const etSubs=['006208','00685L','00631L','00685L 50% · 現金 50%','00685L · 200 MA','00685L · VIX 25','006208 → 006208','006208 → 006208','00685L → 006208','00685L → 00685L','0050 每日兩倍 · 原站兩條相同路徑合併']
const etf=src.base.slice(0,11).map((model,i)=>{
 if(i===8||i===9){
  // Do not use the invalid zero-collateral NAV. Explicit hypothetical eligibility only.
  const c={...base,core:'00685L',assets:[[i===8?'006208':'00685L',100]],pl:20,pr:3.3,eligible:50}
  return {...make('e'+i,etNames[i],c,8),scenario:true}
 }
 return {id:'e'+i,model,title:etNames[i],sub:etSubs[i],cat:[1,1,1,2,4,4,3,3,8,8,2][i],mkt:'台股',synthetic:i===10}
})
const opt=src.models.map((model,i)=>{
 const w=model.w,k=['台灣50','加權正二','台灣50正二','','均線'],parts=w.map((v,j)=>v?k[j]+' '+v+'%':'').filter(Boolean),cash=100-w.reduce((x,y)=>x+y,0)
 if(cash)parts.push('現金 '+cash+'%')
 const titles=['原型現金防禦','雙正二進攻','正二趨勢平衡','質押趨勢配置','信貸槓桿平衡','雙貸趨勢配置']
 const canonical=['40,0,0,0,20','0,80,20,0,0','0,20,0,0,40','40,0,0,0,60','0,20,20,0,40','40,0,0,0,60']
 return {id:'o'+i,model,title:w.join()===canonical[i]?titles[i]:model.name+'配比',sub:parts.join(' · ')+(model.pl?' · 質押 '+model.pl+'%':'')+(model.loan?' · 信貸 '+model.loan+'%':''),cat:5,mkt:'台股'}
})
const goals=['質押利息效率','維持率防禦','台美分散降波動','十年滾動複利','股災回撤防禦','槓桿風險報酬']
function evaluate(r,i){
 if(r.ruin||r.calls||r.blocked)return null
 return [()=>r.interest>0?(r.nav-r.ref.nav)/r.interest:null,()=>r.low,()=>-r.vol,()=>rolling(r.h,10)?.med,()=>{const h=r.h.filter(x=>x[0]>='2020-02-19'&&x[0]<='2020-04-30'),y=r.h.filter(x=>x[0]>='2022-01-01'&&x[0]<='2022-12-31');return h.length>35&&y.length>180?Math.min(metrics(h).dd,metrics(y).dd):null},()=>r.cal][i]()
}
function select(candidates,i,start,end){
 let best=null,n=0
 for(const c of candidates)try{
  const r=replay(c,start,end)
  if(r.years<1||r.cagr<=0)continue
  const score=evaluate(r,i)
  if(Number.isFinite(score)){n++;if(!best||score>best.score)best={c,score}}
 }catch{}
 return best&&{...best,n}
}
function advanced(){
 const list=[]
 for(let i=0;i<6;i++){
  const candidates=[]
  for(let pl of [10,20,30,40,50])for(let weight of [25,50,75,100]){
   const assets=i===2?[['QQQ',weight],...(weight<100?[['00685L',100-weight]]:[])]:[[i===3?'QQQ':i===4?'00631L':'00685L',weight]]
   if(i===2&&weight===100)continue
   if(!list.some(x=>x.c.pl===pl&&JSON.stringify(x.c.assets)===JSON.stringify(assets)))candidates.push({...base,assets,pl,mode:i===1?'dynamic':'once'})
  }
  const best=select(candidates,i,i===3?'2012-06-22':'2017-05-01',trainingEnd)
  if(best)list.push({...make('x'+i,goals[i],best.c,5),goal:i,n:best.n})
 }
 return list
}

const read=(k,f)=>{try{return JSON.parse(localStorage.getItem('qd2.'+k))??f}catch{return f}}
function save(k,v){try{localStorage.setItem('qd2.'+k,JSON.stringify(v));return true}catch{alert('瀏覽器無法儲存，請確認空間與權限。');return false}}
const mine=read('mine',[]).filter(c=>/^m[0-9]+$/.test(c?.id)&&symbols.includes(c.core)&&c.assets?.every?.(v=>symbols.includes(v[0])&&Number.isFinite(v[1]))&&Number.isFinite(c.capital)),stars=new Set(read('stars',[])),compare=new Set()
const universe=[...fixed,...old,...etf,...opt,...advanced()]
let items=[],category=0,region='全部市場',years='3',windowStart='',windowEnd=today,sort='cagr',rollingYears=1,results=[],selected=null
const sorted={cagr:'年化報酬',ret:'累積報酬',dd:'最大回撤',sr:'夏普值',cal:'Calmar 比率',low:'最低維持率',calls:'追繳次數',med:'滾動年化中位',min:'滾動最差年化',win:'滾動正報酬率'}
const colors=['#244b59','#c3774a','#5d968b','#8594ad','#c7b981','#9d8176','#bbcccd','#69809c']
const pill=(t,flag=false)=>'<span class="badge '+(flag?'warn2':'')+'">'+esc(t)+'</span>'
const btn=(label,act,key='',cls='')=>'<button type="button" class="'+cls+'" data-act="'+act+'" data-key="'+esc(key)+'">'+esc(label)+'</button>'
const group=(name,choices,active)=>choices.map((x,i)=>'<button type="button" data-act="'+name+'" data-key="'+i+'" aria-pressed="'+(i===active)+'">'+esc(x)+'</button>').join('')
const stats=pairs=>'<div class="stats">'+pairs.map(([k,v])=>'<div>'+esc(k)+'<b>'+esc(v)+'</b></div>').join('')+'</div>'
const dateBack=y=>(+today.slice(0,4)-y)+today.slice(4)
function range(){return years==='自訂'?[windowStart,windowEnd]:[years==='全期'?'1998-01-01':dateBack(+years),today]}
function calc(x,l,u){
 if(x.c)return replay(x.c,l,u)
 if(x.path){
  const h=legacy.days.map((d,i)=>[d,x.path[i],0,null,0,0,0,0,window.qdBook.market[i]?.[1]]).filter(v=>v[0]>=l&&v[0]<=u)
  if(h.length<3)throw Error('資料不足')
  const f=h[0][1],g=h[0][8]
  for(let r of h){r[1]/=f;r[8]/=g}
  return {...metrics(h),ref:metrics(h.map(r=>[r[0],r[8]]))}
 }
 const a=src.dates.findIndex(d=>d>=l),b=src.dates.findLastIndex(d=>d<=u)
 if(a<0||b-a<2)throw Error('區間無重疊')
 const r=src.sim(x.model,a,b,true),ref=src.sim(src.base[0],a,b,true),h=r.history.map(([d,v,dd,pl,credit,int,fees],i)=>[d,v,dd,null,pl,credit,int,fees,ref.history[i][1]])
 const debt=x.model.pl||x.model.loan
 return {...metrics(h),ref,events:[[r.warning,'外加質押追繳'],[r.sold,'償還質押']].filter(a=>a[0]),low:Number.isFinite(r.min)?r.min*100:null,calls:x.model.pl?+!!r.warning:null,interest:debt?r.interest:null,fees:r.fees,ruin:!!r.ruin}
}
function chart(series,palette=colors,height=104,area=false){
 const all=series.flat().filter(Number.isFinite)
 if(!all.length)return ''
 const lo=Math.min(...all),hi=Math.max(...all),y=v=>height-6-(v-lo)/(hi-lo||1)*(height-12)
 return '<svg viewBox="0 0 500 '+height+'" aria-hidden="true" preserveAspectRatio="none"><path d="M0 6H500 M0 '+height/2+'H500 M0 '+(height-6)+'H500" stroke="#ccd9d8" stroke-dasharray="3 5"/>'+series.map((s,i)=>{
  const step=Math.max(1,Math.floor(s.length/320)),coords=[]
  for(let j=0;j<s.length;j++)if(Number.isFinite(s[j])&&(j%step===0||j===s.length-1))coords.push((j*500/(s.length-1)).toFixed(2)+','+y(s[j]).toFixed(2))
  const line=coords.join(' '),color=palette[i%palette.length]
  return (area?'<polygon points="0,'+height+' '+line+' 500,'+height+'" fill="'+color+'" opacity=".09"/>':'')+'<polyline points="'+line+'" fill="none" stroke="'+color+'" stroke-linejoin="round" stroke-width="1.7" vector-effect="non-scaling-stroke"/>'
 }).join('')+'<line data-cursor x1="499" x2="499" y2="'+height+'" stroke="#83979c"/></svg>'
}
function graph(container,rows,label,keys,format=pct,normalize=true){
 const block=document.createElement('div');block.className='graph'
 const series=keys.map(k=>rows.map(v=>v[k]))
 block.innerHTML='<strong>'+esc(label)+'</strong><output style="display:block"></output>'+chart(series,colors,116)+'<div class="flex spread fine"><span>'+rows[0][0]+'</span><span>'+last(rows)[0]+'</span></div>'
 const set=i=>{
  block.querySelector('output').textContent=rows[i][0]+'　'+keys.map(k=>Number.isFinite(rows[i][k])?format(rows[i][k]-(normalize?1:0)):'—').join(' ／ ')
  const cursor=block.querySelector('line')
  if(cursor)for(const a of ['x1','x2'])cursor.setAttribute(a,500*i/(rows.length-1))
 }
 block.onpointermove=e=>{const rect=block.querySelector('svg')?.getBoundingClientRect();if(rect)set(Math.round(Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width))*(rows.length-1)))}
 set(rows.length-1);container.append(block)
}
function mix(labels,weights){
 const total=weights.reduce((s,x)=>s+x,0);let a=0
 const segments=weights.map((w,i)=>{const f=a;a+=100*w/total;return colors[i%colors.length]+' '+f+'% '+a+'%'})
 return '<div class="flex"><div class="ring" style="background:conic-gradient('+segments.join(',')+')"></div><div style="flex:1">'+weights.map((w,i)=>w>1e-6?'<div class="fine"><b style="color:'+colors[i%colors.length]+'">●</b> '+esc(labels[i])+'　'+pct(w/total)+'</div>':'').join('')+'</div></div>'
}
const flag=x=>x.model&&last(x.r.h)[0]>$('alloc').dataset.official
function detail(el,x){
 const {c,r}=x,unit=c?.unit==='USD'?'US$':'NT$',cash=v=>Number.isFinite(v)?unit+num(v*(c?.capital||1000000)):'—',roll=rolling(r.h,rollingYears)
 const yearCells=Object.entries(r.annual).map(([y,v])=>'<span style="background:'+(v>=0?'#fbece5':'#e2f0e9')+'">'+y+'<br><b>'+pct(v)+'</b></span>').join('')
 el.innerHTML='<p>'+esc(c?modes[c.mode]+' · '+rules[c.rule]+' · '+(c.unit==='flat'?'固定匯率':c.unit)+' · 本金 '+cash(1):x.path?'原研究逐日淨值 · 區間重新定基':'ETF 研究 · 區間起點重設外層配置')+'</p>'
 if(x.cat===5)el.insertAdjacentHTML('beforeend','<p class="warn2">2023 年底前選參。'+(x.n?'符合條件 '+x.n+' 組。':'')+'含選參期的績效可能偏高。</p>')
 if(c){
  el.insertAdjacentHTML('beforeend','<h3>建倉後資產分布</h3>'+mix([c.core,...c.assets.map(v=>v[0]),'現金'],r.initial)+'<p>初始名目曝險 '+pct(r.exp)+' · 質押年息 '+c.pr+'% · 信貸年息 '+c.lr+'%</p>')
 }else if(x.model){const w=Array.from({length:12},(_,i)=>(x.model.w[i]||0)/100);el.insertAdjacentHTML('beforeend',mix([...src.base.map(z=>z.name),'現金'],[...w,1-w.reduce((a,b)=>a+b,0)]))}
 else if([4,5,6,7,8,9].includes(x.idx))el.insertAdjacentHTML('beforeend',mix(['006208','00685L','00679B'],[[1,0,0],[0,1,0],[0,0,1],[.6,0,.4],[.5,.5,0],[.4,.2,.4]][x.idx-4]))
 else el.insertAdjacentHTML('beforeend','<p>動態持倉，原資料未提供逐日權重。</p>')
 el.insertAdjacentHTML('beforeend',stats([['累積報酬',pct(r.ret)],['年化波動',pct(r.vol)],['Calmar',fmt(r.cal)],['基準年化',pct(r.ref.cagr)],['年化差',pct(r.cagr-r.ref.cagr)],['期末淨值',cash(r.nav)],['滾動最差',pct(roll?.min)],['年化中位',pct(roll?.med)],['正報酬率',pct(roll?.win)]])+'<p>'+rollingYears+' 年滾動 · '+(roll?roll.n+' 個重疊窗口':'期間不足')+' · 基準 '+esc(c?.core||'006208')+'</p>')
 graph(el,r.h,'累積報酬　策略 ／ 基準',[1,8]);graph(el,r.h,'自高點回撤',[2],pct,false)
 el.insertAdjacentHTML('beforeend','<h3>年度報酬</h3><div class="heat">'+yearCells+'</div><p>首尾年度可能未滿一年。</p>')
 if(c&&(c.pl||c.loan)||x.model&&(x.model.pl||x.model.loan)){
  el.insertAdjacentHTML('beforeend',stats([['最低維持率',Number.isFinite(r.low)?fmt(r.low)+'%':'—'],['追繳次數',r.calls??'—'],['強制處分',r.forced??'—'],['累計利息',cash(r.interest)],['剩餘負債',cash(last(r.h)[4]+last(r.h)[5])],['交易費',cash(r.fees)]]))
  if(c&&r.low!=null)graph(el,r.h,'質押維持率',[3],v=>fmt(v)+'%',false)
  if(c){
   let html='<details><summary>利率壓力測試與借款事件</summary>'
   for(let n=1;n<=3;n++){
    const s=replay({...c,pr:c.pr+n,lr:c.lr+n},r.h[0][0],last(r.h)[0])
    html+='<p>＋'+n+' 個百分點　年化 '+pct(s.cagr)+' · 回撤 '+pct(s.dd)+' · 追繳 '+s.calls+' 次</p>'
   }
   el.insertAdjacentHTML('beforeend',html+(r.events.map(([d,t])=>'<p>'+d+'　'+esc(t)+'</p>').join('')||'<p>沒有觸發事件</p>')+'</details>')
  }else el.insertAdjacentHTML('beforeend','<p>'+r.events.map(v=>v.join(' ')).join(' · ')+'</p>')
 }
 if(x.path&&window.qdBook.book[x.idx]&&x.idx<14)el.insertAdjacentHTML('beforeend','<p>原始全期 DSR '+pct(window.qdBook.book[x.idx][4])+'（原 14 組試驗）</p>')
 if(x.scenario)el.insertAdjacentHTML('afterbegin','<p class="warn2">本情境假設擔保認列 '+Number(c.eligible)+'%，不是券商核准值。依每日擔保市值和實際借款計算維持率，不使用原站追繳標記。</p>')
 if(['e6','e7'].includes(x.id))el.insertAdjacentHTML('beforeend','<p>原站僅匯入淨值，無法推算期內追繳次數。</p>')
 if(c){
  if(c.core==='006208'&&c.assets.length===1&&c.assets[0][0]==='00685L'&&c.pl===30&&c.own===100&&!c.loan&&c.mode==='once'&&c.assets[0][1]===100){
   const alt=replay({...c,pl:0,own:40,rule:'hold'},r.h[0][0],last(r.h)[0])
   el.insertAdjacentHTML('beforeend','<h3>同曝險對照 · 約 160%</h3><p>自有資金 40% 原型 ＋ 60% 正二，無借款，持有不再平衡。年化 '+pct(alt.cagr)+' ／ 回撤 '+pct(alt.dd)+'。</p>')
   graph(el,r.h.map((row,i)=>[row[0],row[1],alt.h[i][1]]),'質押組 ／ 自有資金組',[1,2])
  }
  const crises=document.createElement('details');crises.innerHTML='<summary>股災壓力測試 · 4 段歷史</summary>'
  crises.ontoggle=()=>{
   if(!crises.open||crises.dataset.done)return
   crises.dataset.done=1
   for(let [label,l,u] of [['科技泡沫','2000-03-01','2002-10-31'],['–2009 金融海嘯','2007-10-01','2009-03-31'],['疫情急跌','2020-02-01','2020-04-30'],['升息循環','2022-01-01','2022-12-31']]){
    let s,note='實際行情'
    for(const fake of [false,true])try{
     const z=replay(c,l,u,fake)
     if(Date.parse(z.h[0][0])-Date.parse(l)>864000000||Date.parse(u)-Date.parse(last(z.h)[0])>864000000)continue
     s=z;if(fake)note='指數模擬';break
    }catch{}
    crises.insertAdjacentHTML('beforeend','<p><b>'+l.slice(0,4)+' '+label+'</b>　'+(s?note+' · 回撤 '+pct(s.dd)+' · 追繳 '+s.calls+' 次':'歷史或匯率不足')+'</p>')
   }
   crises.insertAdjacentHTML('beforeend','<p>各段獨立建倉。台灣大型股以加權指數、美股以 Nasdaq-100 或標普 500 每日倍數模擬，未扣產品追蹤成本。缺匯率時可改固定匯率重跑。</p>')
  };el.append(crises)
 }
}

const periods=['1','3','5','10','全期','自訂'],regions=['全部市場','台股','美股','跨市場']
const methods='<details><summary>計算方式、資料限制與模型假設</summary><p>日線來自 Yahoo 還原行情及 ETF 研究站。跨市場只在共同交易日估值，前一交易日訊號於下一共同日收盤執行。不同起訖日請使用加入比較重新對齊。年化依實際天數，夏普以 252 日、無風險利率 0 計算。滾動窗口沿用連續淨值，並非每窗重借。</p><p>原策略 14 組依原始建倉規則；ETF 原站 12 條含 2 條相同模擬，合併成 11 張，兩條零認列卻有負債的舊資料不計入績效，改以可調參數獨立試算。006208、00685L 的原策略含延後建倉與成本，與原站持有法分列。原站和既有優化仍可在「配置」微調。</p><p>資料異常段不納入工作室。0050 自 2014 年、00631L 自 2015/08/25 起，00662 在 2026/11 異常五倍落差時進行分割調整。排除 15–60 範圍外的美元兌台幣報價。固定匯率只比較各自原幣報酬。</p><p>假設擔保品與債務同幣別，只有核心資產可供擔保。借款以自有本金為比例，質押按實際日數複利，信貸跨月等額本息，取用現金再按比例出售衛星、最後賣核心。警戒只提示；觸及追繳線或到期無法續借，下一共同日還款。觸及處分線當日強制還款，停止加碼。淨值最低計零，實際仍可能倒欠。模型不代表券商允許質押或跨境動用。</p><p>初始核心視為既有持倉，其他買賣按單邊費用。無額外薪資注資、稅費、匯差價及滑價，現金無息。定期定額使用預留資金。新進階研究依序排除與前一目標相同的借款與標的比重。動態增貸按月檢查，5/25 為偏離 5 個百分點或相對 25%。維持率不足時跳過再平衡。核心 200 日均線以共同日計。</p><p>進階六組在 2023 年底以前，以借款 10–50% 和投入 25–100% 選參。利息效率用超額淨值除利息，防禦取最高最低維持率，跨市場取最低波動，複利取滾動 10 年中位，股災取 2020 疫情與 2022 較差回撤，槓桿取 Calmar。排除追繳、未能續借及年化非正。2024 起可獨立檢視，並非實盤。</p></details>'
lib.classList.add('v2')
lib.innerHTML='<div class="panel"><div class="micro">STRATEGY RESEARCH　/　02</div><div class="flex spread"><h2>策略研究室</h2>'+btn('＋ 建立策略','new','','primary')+'</div><div class="strip" id="reg20"></div><div class="strip" id="cat20"></div><div class="strip" id="per20"></div><div class="grid2" id="date20" hidden><label>起日<input type="date" id="from20" value="'+dateBack(3)+'" max="'+today+'"></label><label>迄日<input type="date" id="to20" value="'+today+'" max="'+today+'"></label></div><div class="grid2"><label>排序<select id="sort20">'+opts(Object.entries(sorted))+'</select></label><label>滾動窗口<select id="roll20">'+opts([1,3,5,10].map(y=>[y,y+' 年']))+'</select></label></div><div class="flex spread"><b id="count20"></b>'+btn('2024 起驗證','valid')+'</div><p id="coverage20"></p><p class="error" id="err20"></p>'+methods+'</div><div id="compare20"></div><div class="deck" id="deck20"></div><div class="tray flex spread" id="tray20" hidden></div>'
function editButton(x){return x.c?btn('複製微調','edit',x.id):x.model?btn('配置微調','model',x.id):btn('套用標的','legacy',x.id)}
function rank(){
 const [l,u]=range()
 $('date20').hidden=years!=='自訂'
 $('err20').textContent=''
 if(!l||!u||u<=l){$('err20').textContent='請選擇有效的回測起訖日';$('deck20').replaceChildren();return}
 items=[...universe,...mine.map(c=>make(c.id,c.title,c,6))]
 const fits=x=>(region===regions[0]||x.mkt===region)
 const match=(x,i)=>i===7?stars.has(x.id):i===0?!x.scenario:i===8?x.scenario:x.cat===i
 $('reg20').innerHTML=group('market',regions,regions.indexOf(region))
 $('cat20').innerHTML=group('cat',tags.map((t,i)=>t+' '+items.filter(x=>fits(x)&&match(x,i)).length),category)
 $('per20').innerHTML=group('period',periods.map(p=>+p?p+'年':p),periods.indexOf(years))
 results=[]
 const missing=[]
 for(const x of items.filter(x=>fits(x)&&match(x,category)))try{
  const r=calc(x,l,u),roll=rolling(r.h,rollingYears)
  results.push({...x,r:{...r,...roll}})
 }catch(e){missing.push(x.title)}
 if(category!==8)results.sort((x,y)=>{let a=x.r[sort],b=y.r[sort];return a==null?+(b!=null):b==null?-1:sort==='calls'?a-b:b-a})
 $('count20').textContent=results.length+' 組 · '+(category===8?'不排名':sorted[sort])
 $('coverage20').textContent=l+' 至 '+u+' · 依可用期間計算，卡片標示實際日期。'+(missing.length?'資料不足 '+missing.length+' 組。':'')+(category===8?' 此為假設值。預設正二認列 50%、借本金 20%、年息 3.3%。認列為零不可借款。':' 另列 '+items.filter(x=>x.scenario).length+' 組質押情境。')
 const deck=$('deck20')
 deck.innerHTML=results.map((x,i)=>{
  const {id,c,r}=x,amt=r[sort],value=amt==null?'—':['cal','sr'].includes(sort)?fmt(amt):sort==='calls'?amt+' 次':sort==='low'?fmt(amt)+'%':pct(amt)
  return '<div class="card" data-id="'+esc(id)+'"><div class="flex"><span class="micro">'+(x.scenario?'試算':String(i+1).padStart(2,'0'))+'</span><div class="name">'+esc(x.title)+'</div><button type="button" data-act="star" data-key="'+esc(id)+'" aria-label="收藏策略" aria-pressed="'+stars.has(id)+'">'+(stars.has(id)?'♥':'♡')+'</button></div><p>'+esc(x.sub)+'</p><div class="flex">'+pill(x.mkt)+pill(tags[x.cat])+pill(x.synthetic?'合成歷史':x.scenario?'假設認列 '+Number(c.eligible)+'%':flag(x)?'暫算':'實際行情',x.scenario||flag(x)||x.synthetic)+(x.cat===5?pill('選參至 2023'): '')+(r.calls?pill('追繳 '+r.calls+' 次',true):'')+(r.forced?pill('處分 '+r.forced+' 次',true):'')+(r.blocked?pill('續借不足',true):'')+(r.ruin?pill('淨值歸零',true):'')+'</div>'+stats([['年化報酬',pct(r.cagr)],['最大回撤',pct(r.dd)],['夏普值',fmt(r.sr)]])+(!['cagr','dd','sr'].includes(sort)?'<b>'+sorted[sort]+'　'+value+'</b>':'')+chart([r.h.map(row=>row[1])],[r.nav>=1?'#a4593b':'#317a6b'],54,true)+'<p>'+r.h[0][0]+' — '+last(r.h)[0]+'</p><div class="actions">'+btn('展開 ＋','show',id)+btn(compare.has(id)?'取消比較':'加入比較','compare',id)+btn('回測','back',id)+editButton(x)+'</div><div class="more" hidden></div></div>'
 }).join('')||'<div class="panel">目前沒有符合的策略。可切換市場或建立新策略。</div>'
 $('compare20').replaceChildren();tray()
}
function tray(){
 $('tray20').hidden=!compare.size
 $('tray20').innerHTML='<b>已選 '+compare.size+' / 4</b>'+btn('清除','clear')+btn('回測','send')+btn('並列比較','plot','','primary')
}
function plot(){
 const xs=items.filter(x=>compare.has(x.id))
 if(xs.length<2)throw Error('請先選擇至少兩組策略')
 if(new Set(xs.map(x=>x.c?.unit||'TWD')).size>1)throw Error('請先在工作室統一計價幣別')
 const all=xs.map(x=>calc(x,...range())),maps=all.map(r=>new Map(r.h.map(y=>[y[0],y[1]]))),days=all[0].h.map(y=>y[0]).filter(d=>maps.every(m=>m.has(d)))
 if(days.length<3||maps.some(m=>!m.get(days[0])))throw Error('共同日期不足')
 const lines=days.map(d=>[d,...maps.map(m=>m.get(d)/m.get(days[0]))]),el=$('compare20')
 el.innerHTML='<div class="panel"><h3>共同日期比較</h3><p>各策略持續運作，依共同日期重設基期。共 '+days.length+' 日。</p>'+xs.map((x,i)=>{const r=metrics(lines.map(y=>[y[0],y[i+1]]));return '<p><b style="color:'+colors[i]+'">● '+esc(x.title)+'</b>　年化 '+pct(r.cagr)+' ／ 回撤 '+pct(r.dd)+'</p>'}).join('')+'</div>'
 graph(el.firstChild,lines,'累積報酬',xs.map((x,i)=>i+1));el.scrollIntoView({block:'start'})
}
function getItem(id){return items.find(x=>x.id===id)}
lib.onclick=e=>{
 const b=e.target.closest('button[data-act]');if(!b)return
 const {act,key}=b.dataset,x=getItem(key)
 try{
  if(act==='market'){region=regions[+key];category=0}
  if(act==='cat')category=+key
  if(act==='period')years=periods[+key]
  if(act==='valid'){years='自訂';$('from20').value=testStart;$('to20').value=today}
  if(act==='star'){stars.has(key)?stars.delete(key):stars.add(key);save('stars',[...stars])}
  if(act==='show'){
   const card=b.closest('.card'),el=card.querySelector('.more')
   el.hidden=!el.hidden;card.classList.toggle('expanded',!el.hidden);b.textContent=el.hidden?'展開 ＋':'收合 －'
   if(!el.hidden){detail(el,results.find(x=>x.id===key));card.scrollIntoView({block:'start'})}return
  }
  if(act==='compare'){
   if(compare.has(key))compare.delete(key)
   else if(compare.size>=4)throw Error('最多比較四組')
   else compare.add(key)
   b.textContent=compare.has(key)?'取消比較':'加入比較';tray();$('compare20').replaceChildren();return
  }
  if(act==='back'){sendToReplay([key]);return}
  if(act==='plot'){plot();return}
  if(act==='send'){sendToReplay([...compare]);return}
  if(act==='clear')compare.clear()
  if(act==='model'){src.open(x.model);return}
  if(act==='new'||act==='edit'||act==='legacy'){
   const idx=x?.idx
   const c=x?.c||{...base,pl:act==='new'?30:0,core:idx===5?'00685L':idx===6?'00679B':'006208',own:idx===7?60:idx===8?50:idx===9?40:100,assets:idx===7?[['00679B',100]]:idx===9?[['00685L',33.33],['00679B',66.67]]:[['00685L',100]]}
   fill({...c,title:c.title||x?.title||'我的原型質押策略'});location.hash='studio'
   if(act==='legacy')$('message20').textContent='帶入原始核心範例。AI、輪動與停機訊號需在原策略檢視。'
   return
  }
  update()
 }catch(err){$('err20').textContent=err.message;$('err20').scrollIntoView()}
}
function update(){
 windowStart=$('from20').value;windowEnd=$('to20').value;sort=$('sort20').value;rollingYears=+$('roll20').value;rank()
}
for(let id of ['from20','to20','sort20','roll20'])$(id).onchange=update

const selectField=(k,label,a)=>'<label>'+label+'<select id="f_'+k+'">'+opts(a)+'</select></label>'
const spec={capital:['自有本金',1,1e10],own:['核心占本金 %',0,100],pl:['質押占本金 %',0,100],loan:['信貸占本金 %',0,200],pr:['質押年息 %',0,40],lr:['信貸年息 %',0,40],term:['信貸期數（月）',1,600],fee:['單邊費用 bps',0,500],cap:['可借上限 %',0,95],eligible:['擔保認列 %',0,100],warn:['預警線 %',101,2000],renew:['續借線 %',101,2000],margin:['追繳線 %',100,1000],force:['處分線 %',50,500],roll:['續借週期（月）',1,120],maint:['目標維持率 %',101,3000],batches:['投入期數（月）',1,120],dip:['回撤達標 %',1,90]}
const fields=keys=>'<div class="grid2">'+keys.split(' ').map(k=>{let [l,min,max]=spec[k];return '<label>'+l+'<input type="number" id="f_'+k+'" min="'+min+'" max="'+max+'" step="any" required></label>'}).join('')+'</div>'
const names20={TWD:'新台幣',USD:'美元',flat:'固定匯率'}
const symopts=symbols.map(k=>[k,(tw(k)?'台　':'美　')+k])
studio.innerHTML='<div class="panel"><div class="micro">STRATEGY BUILDER　/　02</div><h2>自訂策略工作室</h2><p>分開設定核心擔保品和借款用途。所有借貸皆為研究假設。</p><div class="strip" id="quick20">'+['台股','美股','跨市場'].map((v,i)=>btn(v+' 範例','quick',i)).join('')+'</div><label>載入研究<select id="load20"></select></label><div class="actions">'+btn('帶入配置','load')+btn('另建副本','copy')+btn('刪除已存','delete')+'</div></div>'+
 '<form id="form20"><div class="panel"><span class="micro">01　CORE</span><h3>核心與資金</h3><label>研究名稱<input id="f_title" maxlength="40" required></label><div class="grid2">'+selectField('core','核心標的',symopts)+selectField('unit','績效計價',Object.entries(names20))+'</div>'+fields('capital own')+selectField('source','資金來源',['自有資金','股票質押','信用貸款','混合借款'])+fields('pl loan pr lr term fee')+'<p id="borrow20"></p><details><summary>擔保資格、追繳與續借條件</summary>'+fields('eligible cap warn renew margin force roll maint')+'<p>認列比例 0 表示無法質押。借款、現金和還款依核心市場幣別，海外融資需自行核對券商條件。</p></details></div>'+
 '<div class="panel"><span class="micro">02　SATELLITES</span><h3>剩餘本金與借款分配</h3><p>標的權重合計最多 100%，差額保留現金。</p><div id="hold20"></div><div class="flex spread">'+btn('＋ 加入標的','add')+'<b id="cash20"></b></div><div class="grid2">'+selectField('mode','投入方式',Object.entries(modes))+selectField('rule','再平衡',Object.entries(rules))+'</div>'+fields('batches dip')+'<div class="grid2"><label>回測起日<input id="f_start" type="date" min="1998-01-01" max="'+today+'" required></label><label>回測迄日<input id="f_end" type="date" max="'+today+'" required></label></div><p>定期定額由預留資金逐月投入。下跌加碼及均線採核心收盤訊號。美元標的換算依當日 USD/TWD。</p>'+
 '<div class="actions"><button class="primary" type="submit">執行回測</button>'+btn('儲存策略','save')+btn('加入比較','join')+'</div>'+
 '<details><summary>自動尋找質押比例</summary>'+selectField('goal','優化目標',goals.map((g,i)=>[i,g]))+'<p>依自訂標的測試 10% 至可借上限，每 5 個百分點一組，上限 60%。使用起日至 2023 年底選參，2024 年起另作驗證。</p>'+btn('選參與驗證','search')+'</details><div class="error" role="alert" id="message20"></div></div></form><div id="output20"></div><div class="panel">'+methods+'</div>'
const fld=k=>$('f_'+k)
function listMine(){
 $('load20').innerHTML=opts([...mine.map(c=>[c.id,'我的 · '+c.title]),...universe.filter(x=>x.c).map(x=>[x.id,x.title])],selected)
}
function appendHolding(k,w){
 const row=document.createElement('div');row.className='holding'
 row.innerHTML='<select aria-label="投資標的">'+opts(symopts,k)+'</select><input aria-label="比重百分比" type="number" min="0.01" max="100" step="any" required value="'+Number(w)+'">'+btn('×','remove')
 $('hold20').append(row)
}
function source(){
 const t=fld('source').selectedIndex
 for(let [key,enabled] of [['pl',t===1||t===3],['loan',t===2||t===3]]){
  const el=fld(key);el.disabled=!enabled;if(!enabled)el.value=0;else if(!+el.value)el.value=key==='pl'?30:10
 }
 preview()
}
function preview(){
 const p=+fld('pl').value,l=+fld('loan').value,cap=+fld('capital').value,v=+fld('own').value
 const remain=100-[...$('hold20').querySelectorAll('input')].reduce((s,x)=>s+Number(x.value),0)
 $('cash20').textContent='現金 '+fmt(remain)+'%'
 $('borrow20').textContent='質押 '+num(cap*p/100)+' · 信貸 '+num(cap*l/100)+' · 待分配 '+num(cap*(100-v+p+l)/100)+' · '+(p?'初始試算維持率 '+fmt(v*Number(fld('eligible').value)/p)+'%':'無質押')
}
function fill(c){
 selected=c.id||null
 listMine()
 for(let k of [...Object.keys(spec),'core','unit','title','mode','rule'])fld(k).value=c[k]??base[k]
 fld('source').selectedIndex=(c.pl?1:0)+(c.loan?2:0)
 fld('start').value=c.start||'2012-06-22';fld('end').value=c.end||today
 $('hold20').replaceChildren();c.assets.forEach(([k,w])=>appendHolding(k,w))
 $('output20').replaceChildren();$('message20').textContent='';source()
}
function config(){
 const c={title:fld('title').value.trim(),start:fld('start').value,end:fld('end').value}
 for(let k of ['core','mode','rule','unit'])c[k]=fld(k).value
 for(let [k,[title,min,max]] of Object.entries(spec)){
  const f=fld(k),v=f.valueAsNumber
  if(!Number.isFinite(v)||v<min||v>max||['term','roll','batches'].includes(k)&&!Number.isInteger(v))throw Error('請檢查 '+title)
  c[k]=v
 }
 if(!c.title||!c.start||c.start>=c.end||c.end>today)throw Error('請填寫研究名稱及正確日期')
 c.assets=[...$('hold20').children].map(r=>[r.querySelector('select').value,r.querySelector('input').valueAsNumber])
 if(!c.assets.length||c.assets.some(x=>!Number.isFinite(x[1])||x[1]<=0)||c.assets.reduce((s,x)=>s+x[1],0)>100.000001)throw Error('請檢查標的權重，合計不可超過 100%')
 if(new Set(c.assets.map(row=>row[0])).size!==c.assets.length)throw Error('重複的投資標的請合併權重')
 if(c.pl&&c.eligible===0)throw Error('此標的擔保認列為零，不能借款。')
 if(c.pl>c.own*c.eligible*c.cap/10000+1e-8)throw Error('超過核定質押上限，請調低借款或調整擔保設定')
 if(c.pl&&!(c.warn>=c.renew&&c.renew>c.margin&&c.margin>c.force&&c.own*c.eligible/c.pl>c.margin))throw Error('請確認預警 ≥ 續借 > 追繳 > 處分，初始維持率須高於追繳線')
 if(!c.pl&&(['dip','dynamic'].includes(c.mode)||c.rule==='maintenance'))throw Error('此模式需啟用質押')
 if(c.rule==='maintenance'&&c.maint<c.renew)throw Error('目標維持率需達續借線')
 if(['trend','dip'].includes(c.mode)&&c.rule!=='hold')throw Error('均線與下跌加碼有獨立進出規則，請選擇不再平衡')
 if(c.mode==='dip'&&(c.loan||c.own!==100))throw Error('回撤質押策略需使用 100% 核心且不搭配信貸')
 return c
}
function publish(c,r,info=''){
 const output=$('output20');output.innerHTML='<div class="panel"><span class="micro">BACKTEST　/　RESULT</span><h2>'+esc(c.title)+'</h2><p>'+esc(describe(c))+'</p><p>'+r.h[0][0]+' 至 '+last(r.h)[0]+' · '+r.h.length+' 個共同交易日</p><p>'+esc(info)+'</p>'+stats([['年化報酬',pct(r.cagr)],['最大回撤',pct(r.dd)],['夏普值',fmt(r.sr)]])+'<div id="outDetail"></div><div class="actions">'+btn('匯出逐日 CSV','export')+btn('儲存策略','save')+'</div></div>'
 detail($('outDetail'),{c,r})
 output.querySelector('[data-act=export]').onclick=()=>{
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob(['\ufeff日期,淨值,回撤,維持率百分比,質押餘額,信貸餘額,累計利息,交易費,基準,現金\n'+r.h.map(row=>row.map((v,i)=>[1,4,5,6,7,8,9].includes(i)?(v*c.capital).toFixed(4):v).join(',')).join('\n')],{type:'text/csv'}));link.download='QuantDesk-'+c.core+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
 }
 output.scrollIntoView()
}
function act(action,b){
 $('message20').textContent=''
 try{
  if(action==='quick'){
   const ref=fixed[[0,9,8][+b.dataset.key]];fill({...ref.c,title:ref.title});$('load20').value=ref.id;return
  }
  if(action==='add'||action==='remove')$('output20').replaceChildren()
  if(action==='add'){if($('hold20').children.length>=6)throw Error('每組最多六檔衛星資產');appendHolding(symbols.find(k=>![...$('hold20').querySelectorAll('select')].some(e=>e.value===k)),10);preview();return}
  if(action==='remove'){b.parentElement.remove();preview();return}
  if(action==='load'||action==='copy'){
   const k=$('load20').value,x=getItem(k);if(!x)throw Error('找不到研究')
   fill({...x.c,title:x.title,id:action==='copy'?null:x.c.id});$('load20').value=k;return
  }
  if(action==='delete'){
   const k=$('load20').value,i=mine.findIndex(x=>x.id===k)
   if(i<0)throw Error('只能刪除自己儲存的研究')
   if(!confirm('刪除「'+mine[i].title+'」？'))return
   mine.splice(i,1);compare.delete(k);stars.delete(k);save('stars',[...stars]);save('mine',mine);fill({...base,title:'我的原型質押策略'});rank();return
  }
  const c=config()
  if(action==='search'){
   const i=+fld('goal').value,end=c.end<trainingEnd?c.end:trainingEnd
   if(c.end<=testStart||c.start>=end)throw Error('日期需涵蓋 2023 年以前及 2024 年後的資料')
   const choices=[]
   for(let pl=10;pl<=Math.min(60,c.own*c.eligible*c.cap/10000)&&c.own*c.eligible/pl>c.margin;pl+=5)choices.push({...c,pl})
   const best=select(choices,i,c.start,end)
   if(!best)throw Error('沒有符合條件的組合，請延長資料期間或調整質押條件。')
   const next={...best.c,start:testStart},v=replay(next,testStart,c.end)
   fill(next);fld('goal').value=i;publish(next,v,goals[i]+' · 選參 '+best.n+' 組，質押 '+next.pl+'% · 以下僅列驗證期');return
  }
  const r=replay(c,c.start,c.end)
  if(action==='save'||action==='join'){
   if(action==='join'&&compare.size>=4&&!compare.has(selected))throw Error('比較清單已滿，請先移除一組')
   const id=selected||'m'+Date.now(),idx=mine.findIndex(x=>x.id===id)
   c.id=id
   const next=mine.slice();if(idx<0)next.push(c);else next[idx]=c
   if(!save('mine',next))return
   mine.splice(0,mine.length,...next);selected=id;listMine();category=6;region=regions[0];years='自訂';$('from20').value=c.start;$('to20').value=c.end
   if(action==='join'&&compare.size<4)compare.add(id)
   update();$('message20').textContent='已儲存於此瀏覽器的「我的策略」。'
   if(action==='join')location.hash='library14';else $('message20').scrollIntoView({block:'center'})
   return
  }
  publish(c,r)
 }catch(e){$('message20').textContent=e.message;$('message20').scrollIntoView({block:'center'})}
}
studio.onclick=e=>{const b=e.target.closest('button[data-act]');if(b&&b.dataset.act!=='export')act(b.dataset.act,b)}
$('form20').onsubmit=e=>{e.preventDefault();act('run')}
$('form20').oninput=()=>{$('output20').replaceChildren();$('message20').textContent='';preview()}
fld('source').onchange=source
fld('core').onchange=()=>{if(lev(fld('core').value)>1){fld('eligible').value=0;fld('eligible').closest('details').open=true;preview()}$('message20').textContent='切換市場後，請核對借款利率、可借上限與擔保認列設定。'}
if(location.hash==='#library14'||location.hash==='#studio')scrollTo(0,0)
fill({...base,title:'原型質押買加權正二'})
update()
const lab=$('replay21')
css.textContent+=`
#replay21 .picker{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));max-height:295px;overflow:auto;gap:6px;padding:5px 0}
#replay21 .picker label{display:flex;gap:9px;align-items:center;padding:10px;border:1px solid #e0e8e7;border-radius:12px;cursor:pointer;min-height:64px}
#replay21 .picker label:has(:checked){border-color:#407b72;background:#edf6f3}
#replay21 .picker input{width:18px;height:18px;min-height:18px;flex:none;accent-color:#235863}
#replay21 .picker b{display:block;color:#193846;font-size:14px;overflow-wrap:anywhere}
#replay21 .picker small{letter-spacing:0;font-size:12px;line-height:1.35;text-transform:none;color:#576f7a;display:block}
#replay21 .selection button{font-size:13px;text-align:left;overflow-wrap:anywhere;min-height:36px;padding:6px 10px}
#replay21 .legend21{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,215px),1fr));gap:7px}
#replay21 .legend21 div{border-left:4px solid;padding-left:8px;overflow-wrap:anywhere;font-size:13px}
#replay21 .legend21 b{display:block;font-size:16px}
#replay21 .chart21 svg{height:clamp(180px,32vw,310px);width:100%;cursor:crosshair}
#replay21 .chart21 input{width:100%;padding:0;accent-color:#265a61}
#replay21 .panel{overflow-wrap:anywhere}
#replay21 .table21{display:block;overflow:auto}#replay21 table{width:100%;min-width:570px}
#replay21 td,#replay21 th{padding:9px;white-space:nowrap;font-size:13px;text-align:right}
#replay21 tr>:first-child{position:sticky;left:0;text-align:left;max-width:190px;white-space:normal;background:#fff;overflow-wrap:anywhere;z-index:1}
#replay21 .primary:disabled{opacity:.55}
`
lab.innerHTML='<div class="panel"><div class="micro">RESEARCH　/　BACKTEST</div><div class="flex spread"><h2>策略回測</h2><b id="size21"></b></div><div class="grid2"><label>搜尋策略或代碼<input id="q21" type="search" placeholder="00685L、質押"></label><label>分類<select id="cat21"></select></label></div><div class="flex spread"><span id="found21" class="fine"></span>'+btn('清除','clear')+btn('舊版五組','classic')+'</div><div class="picker" id="pick21"></div><div class="selection flex" id="chips21"></div><p id="note21" role="status"></p><div class="strip" id="period21"></div><div class="grid2" id="custom21" hidden><label>起始日<input id="start21" type="date" min="1998-01-01" max="'+today+'"></label><label>結束日<input id="end21" type="date" max="'+today+'"></label></div><div class="error" role="alert" id="error21"></div></div><div id="plot21"></div>'
const classic=['l0','l1','l2','l3','equal']
let pool=[],chosen=new Set(['p0','e0','p12']),span='3',mode21='nav',report21=null
$('start21').value=dateBack(3);$('end21').value=today
const filters=[...tags,'等權基準','舊版五組','台股','美股','跨市場']
$('cat21').innerHTML=opts(filters.map((t,i)=>[i,t]))
function loadPool(){
 pool=[...items,{id:'equal',title:'等權買進持有',sub:'006208 · 00685L · 00679B',cat:9,mkt:'台股',path:equal21},...src.saved().map((model,i)=>({id:'local'+i,model,title:model.name,sub:'配置 · 自訂研究',cat:6,mkt:'台股'}))]
 chosen=new Set([...chosen].filter(k=>pool.some(x=>x.id===k)))
 $('size21').textContent=pool.length+' 組可選'
 refreshPicker();render21()
}
function selected21(){return [...chosen].map(k=>pool.find(x=>x.id===k)).filter(Boolean)}
function refreshPicker(){
 const q=$('q21').value.trim().toLowerCase(),i=+$('cat21').value
 const view=pool.filter(x=>(i===0||i===7&&stars.has(x.id)||i===8&&x.scenario||i===10&&classic.includes(x.id)||i>=11&&x.mkt===filters[i]||x.cat===i)&&[x.title,x.sub,x.mkt,tags[x.cat]].join(' ').toLowerCase().includes(q))
 $('found21').textContent='符合 '+view.length+' 組 · 已選 '+chosen.size+' / 6'
 $('pick21').innerHTML=view.map(x=>'<label><input type="checkbox" value="'+esc(x.id)+'" '+(chosen.has(x.id)?'checked':'')+'><span><b>'+esc(x.title)+'</b><small>'+esc((x.scenario?'情境試算 · ':x.synthetic?'合成 · ':'')+x.sub)+'</small></span></label>').join('')||'<p>查無符合的策略，請調整分類或搜尋字詞。</p>'
 $('chips21').innerHTML=selected21().map((x,i)=>'<button data-act="drop" data-key="'+esc(x.id)+'" style="border-left:4px solid '+colors[i]+'">'+esc(x.title)+' ×</button>').join('')
 $('period21').innerHTML=group('span',periods.map(p=>+p?p+' 年':p),periods.indexOf(span))
 $('custom21').hidden=span!=='自訂'
}
function run21(){
 const sel=selected21()
 if(!sel.length)throw Error('請從上方選擇 1 至 6 組策略。')
 if(new Set(sel.map(x=>x.c?.unit||'TWD')).size!==1)throw Error('所選策略計價方式不同，請先在工作室統一計價。')
 let l=span==='自訂'?$('start21').value:span==='全期'?'1998-01-01':dateBack(+span),u=span==='自訂'?$('end21').value:today
 if(!l||!u||u<=l||u>today)throw Error('請檢查回測起訖日。')
 const paths=sel.map(x=>x.c?panel(x.c,false).map(v=>v.d):x.path?legacy.days:src.dates)
 const sets=paths.slice(1).map(d=>new Set(d))
 const days=paths[0].filter(d=>d>=l&&d<=u&&sets.every(s=>s.has(d)))
 if(days.length<3)throw Error('所選期間沒有足夠的共同交易日，請延長區間或移除較晚上市的標的。')
 const lines=sel.map(x=>{
  const r=calc(x,days[0],last(days)),map=new Map(r.h.map(row=>[row[0],row[1]])),h=days.map(d=>[d,map.get(d)])
  if(h.some(row=>!Number.isFinite(row[1])))throw Error('共同日期淨值不完整')
  return {x,r,stats:metrics(h),h}
 })
 return {days,lines}
}
function render21(){
 const out=$('plot21')
 out.replaceChildren();report21=null;$('error21').textContent='';$('note21').textContent=''
 try{
  const {days,lines}=report21=run21()
  const s=mode21==='nav'?1:2
  const display=v=>s===1?v.toFixed(3):pct(v)
  const list=lines.map(l=>l.h.map(r=>r[s]))
  const warnings=[]
  if(lines.some(l=>l.x.scenario))warnings.push('正二擔保為假設情境，非券商核准。')
  if(lines.some(l=>l.x.model)&&last(days)>$('alloc').dataset.official)warnings.push('ETF 原站未同步日含暫算。')
  if(lines.some(l=>l.x.synthetic))warnings.push('含合成指數路徑。')
  if(lines.some(l=>l.x.cat===5)&&days[0]<testStart)warnings.push('含優化選參期。')
  $('note21').textContent=warnings.join(' ')
  const ext=list.map(a=>[a.reduce((x,y)=>Math.min(x,y)),a.reduce((x,y)=>Math.max(x,y))])
  out.innerHTML='<div class="panel"><h3>'+days[0]+' — '+last(days)+'</h3><p>'+days.length+' 個共同交易日 · '+esc(names20[lines[0].x.c?.unit||'TWD'])+'</p><div class="flex spread"><div class="flex">'+group('type',['累積淨值','區間回撤'],s-1)+'</div>'+btn('下載 CSV','csv')+'</div><div class="graph chart21"><div class="flex spread fine"><b id="at21"></b><span>範圍 '+display(Math.min(...ext.map(v=>v[0])))+' ~ '+display(Math.max(...ext.map(v=>v[1])))+'</span></div>'+chart(list,colors,160)+'<input type="range" min="0" max="'+(days.length-1)+'" value="'+(days.length-1)+'" id="slide21" aria-label="逐日檢視"><div class="flex spread fine"><span>'+days[0]+'</span><span>'+last(days)+'</span></div></div><div class="legend21" id="legend21"></div></div><div class="panel"><h3>區間績效</h3><div class="table21"><table><thead><tr><th>策略</th><th>累積</th><th>年化</th><th>最大回撤</th><th>夏普</th><th>追繳</th></tr></thead><tbody>'+lines.map(({x,r,stats:t},i)=>'<tr><td style="border-left:4px solid '+colors[i]+'">'+esc(x.title)+'</td><td>'+pct(t.ret)+'</td><td>'+pct(t.cagr)+'</td><td>'+pct(t.dd)+'</td><td>'+fmt(t.sr)+'</td><td>'+(r.calls??'—')+'</td></tr>').join('')+'</tbody></table></div><p>原策略及匯入淨值按共同起日重新定基。工作室策略重設借款與部位，各按自身交易日運行，績效只取共同日期，可能略過非共同日的高低點。</p><div id="pledge21"></div></div>'
  const svg=out.querySelector('svg'),cursor=svg.querySelector('line')
  function point(j){
   $('slide21').value=j;$('at21').textContent=days[j]
   cursor.setAttribute('x1',500*j/(days.length-1));cursor.setAttribute('x2',500*j/(days.length-1))
   $('legend21').innerHTML=lines.map(({x,h},i)=>'<div style="border-color:'+colors[i]+'">'+esc(x.title)+'<b>'+display(h[j][s])+'</b></div>').join('')
  }
  $('slide21').oninput=e=>point(+e.target.value)
  svg.onpointermove=svg.onpointerdown=e=>{const rect=svg.getBoundingClientRect();point(Math.max(0,Math.min(days.length-1,Math.round((days.length-1)*(e.clientX-rect.left)/rect.width))))}
  point(days.length-1)
  for(const {x,r} of lines)if(x.c?.pl){
   const section=document.createElement('details')
   section.open=!!x.scenario
   section.innerHTML='<summary>'+esc(x.title)+' · 質押明細</summary><p>'+esc(x.sub)+' · 認列 '+Number(x.c.eligible)+'% · 年息 '+Number(x.c.pr)+'% · 追繳線 '+Number(x.c.margin)+'%</p>'+stats([['最低維持率',r.low==null?'—':fmt(r.low)+'%'],['追繳',r.calls+' 次'],['強制處分',r.forced+' 次']])+'<p>'+esc(r.events.map(e=>e.join(' ')).join(' ／ ')||'本期無觸發事件')+'</p>'+btn('調整擔保條件','edit21',x.id)
   $('pledge21').append(section)
  }
 }catch(err){report21=null;$('error21').textContent=err.message}
}
function sendToReplay(ids){
 span=years;$('start21').value=windowStart;$('end21').value=windowEnd
 mode21='nav';chosen=new Set(ids);$('q21').value='';$('cat21').value='0';location.hash='backtest'
}
$('q21').oninput=$('cat21').onchange=refreshPicker
$('start21').onchange=$('end21').onchange=render21
$('pick21').onchange=e=>{
 const input=e.target
 if(input.checked&&chosen.size>=6){input.checked=false;$('error21').textContent='最多同時比較六組。請先取消一組。';return}
 if(input.checked)chosen.add(input.value);else chosen.delete(input.value)
 const top=$('pick21').scrollTop
 refreshPicker();$('pick21').scrollTop=top;render21()
}
lab.onclick=e=>{
 const b=e.target.closest('button[data-act]');if(!b)return
 const {act,key}=b.dataset
 if(act==='edit21'){const x=getItem(key);fill({...x.c,title:x.title});fld('eligible').closest('details').open=true;location.hash='studio';return}
 if(act==='clear')chosen.clear()
 if(act==='classic'){span='全期';chosen=new Set(classic);$('cat21').value='10';$('q21').value=''}
 if(act==='drop')chosen.delete(key)
 if(act==='span')span=periods[+key]
 if(act==='type')mode21=+key?'dd':'nav'
 if(act==='csv'&&report21){
  const {days,lines}=report21,quote=t=>'"'+String(t).replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"'
  const csv=[['日期',...lines.flatMap(({x})=>[quote(x.title+' 淨值'),quote(x.title+' 回撤')])].join(','),...days.map((d,i)=>[d,...lines.flatMap(l=>l.h[i].slice(1,3))].join(','))]
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv.join('\r\n')],{type:'text/csv'}));a.download='QuantDesk-'+last(days)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);return
 }
 refreshPicker();render21()
}
lab.addEventListener('refreshList',loadPool)
lab.dataset.ready='1'
window.dispatchEvent(new Event('researchReady'))

}catch(err){
 const message='工作室載入失敗，請重新整理。'+err.message
 studio.textContent=message;loading.textContent=message
 console.error(err)
}
})()
