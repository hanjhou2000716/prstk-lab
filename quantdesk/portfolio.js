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
