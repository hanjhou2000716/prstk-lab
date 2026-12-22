function engine(rows){
 const dates=rows.map(r=>r[0]),N=rows.length-1,cut=dates.findIndex(d=>d>='2024-01-01')-1;
 const day=dates.map(d=>Date.parse(d)/86400000),months=dates.map(d=>+d.slice(0,4)*12+Number(d.slice(5,7)));
 const returns=rows.map((r,i)=>r.slice(1).map((v,j)=>i?v/rows[i-1][j+1]:1));
 function sim(c,a,b,trace=false){
  const {w,pl=0,loan=0,pr=2.88,lr=3.28,term=120,call=140,rule='hold'}=c;
  let debt=pl/100,credit=loan/100,rate=lr/1200,pm=credit*(rate?rate/(1-(1+rate)**-term):1/term);
  let g=1+debt+credit,peak=1,nav=1,dd=0,total=0,sq=0,interest=0,fees=0,min=Infinity,warning='',sold='',ruin='',times=0,pending=false;
  const ids=[],weights=[],val=[],history=[],events=[];
  for(let j=0;j<12;j++)if(w[j]>0){ids.push(j);weights.push(w[j]/100);val.push(g*w[j]/100)}
  const coll=ids.indexOf(0),cash=Math.max(0,1-weights.reduce((x,y)=>x+y,0));
  let money=g*cash;
  function pay(x){
   const used=Math.min(x,money);money-=used;g-=used;
   const sell=(x-used)/.999;
   if(sell>0){
    const part=Math.max(0,1-sell/Math.max(1e-12,g-money));
    for(let j=0;j<val.length;j++)val[j]*=part;
    fees+=sell*.001;g-=sell
   }
  }
  if(trace)history.push([dates[a],1,0,debt,credit,0,0]);
  if(debt>0)min=val[coll]/debt;
  for(let i=a+1;i<=b;i++){
   let prev=nav;
   if(!ruin){
    g=money;
    for(let j=0;j<val.length;j++)g+=(val[j]*=returns[i][ids[j]]);
    let di=debt*pr/100*(day[i]-day[i-1])/365;debt+=di;interest+=di;
    if(credit>0&&months[i]!==months[i-1]){
     let cost=credit*rate,payment=Math.min(pm,credit+cost);
     credit=Math.max(0,credit+cost-payment);if(credit<1e-9)credit=0;
     interest+=cost;pay(payment)
    }
    if(debt>0){
     const ratio=val[coll]/debt;min=Math.min(min,ratio);
     if(warning){pay(debt);debt=0;sold=dates[i];pending=false}
     else if(ratio*100<=call){warning=dates[i];pending=false}
    }
    if(pending){
     let turnover=0;
     for(let j=0;j<val.length;j++)turnover+=Math.abs(val[j]-weights[j]*g);
     const cost=turnover*.001;fees+=cost;g-=cost;money=g*cash;
     for(let j=0;j<val.length;j++)val[j]=weights[j]*g;
     pending=false;times++;
     if(debt>0){const r=val[coll]/debt;min=Math.min(min,r);if(r*100<=call)warning=dates[i]}
    }
    nav=g-debt-credit;
    if(nav<=0){ruin=dates[i];nav=0}
    if(!ruin&&!warning&&rule!=='hold'){
     if(rule==='year')pending=dates[i].slice(0,4)!==dates[i-1].slice(0,4);
     else{
      pending=cash>1e-9&&Math.abs(money/g-cash)>=Math.min(.05,.25*cash);
      for(let j=0;j<val.length&&!pending;j++)pending=Math.abs(val[j]/g-weights[j])>=Math.min(.05,.25*weights[j])
     }
    }
   }
   peak=Math.max(peak,nav);dd=Math.min(dd,nav/peak-1);
   const r=prev?nav/prev-1:0;total+=r;sq+=r*r;
   if(trace)history.push([dates[i],nav,nav/peak-1,debt,credit,interest,fees])
  }
  const n=b-a,sd=Math.sqrt(Math.max(0,(sq-total*total/n)/(n-1)));
  const cagr=nav**(365.25/(day[b]-day[a]))-1;
  return {nav,cagr,dd,vol:sd*Math.sqrt(252),sr:sd>1e-10&&!ruin?total/n/sd*Math.sqrt(252):null,cal:dd<0?cagr/-dd:null,interest,fees,min,warning,sold,ruin,times,history,debt,credit}
 }
 function optimize(){
  let n=0;
  const goals=[
   ['低波動',r=>-r.vol,c=>!c.loan&&!c.pl],
   ['高年化',r=>r.cagr,c=>!c.loan&&!c.pl],
   ['夏普優先',r=>r.sr,c=>!c.loan&&!c.pl],
   ['質押抗壓',r=>r.cal,c=>c.pl>0&&!c.loan],
   ['信貸效率',r=>r.sr,c=>c.loan>0&&!c.pl],
   ['雙貸回撤效率',r=>r.cal,c=>c.loan>0&&c.pl>0]
  ].map(([label,score,allow])=>({label,score,allow,rank:[]}));
  for(let x=0;x<=100;x+=20)for(let y=0;y<=100-x;y+=20)
   for(let z=0;z<=100-x-y;z+=20)for(let u=0;u<=100-x-y-z;u+=20){
    let sum=x+y+z+u;if(sum<60||[x,y,z,u].filter(Boolean).length<2)continue;
    for(const pl of [0,10,20])for(const loan of [0,10,20]){
     if(pl&&(x<pl*2.5||x<40))continue;
     const c={w:[x,y,z,0,u],pl,loan,rule:'band'};
     const r=sim(c,0,cut);n++;
     if(r.warning||r.ruin||r.cagr<=0)continue;
     if(pl||loan){
      const stress=sim({...c,pr:4.88,lr:5.28},0,cut);
      if(stress.warning||stress.ruin||stress.min<1.66||stress.dd<-.55)continue;
     }
     for(const h of goals)if(h.allow(c)&&Number.isFinite(h.score(r)))h.rank.push({c,value:h.score(r)})
    }
   }
  const used=new Set(),models=[];
  for(const h of goals){
   const choice=h.rank.sort((a,b)=>b.value-a.value).find(o=>!used.has(JSON.stringify(o.c)));
   if(choice){used.add(JSON.stringify(choice.c));models.push({...choice.c,name:h.label,kind:'優化',rank:h.rank.indexOf(choice)+1})}
  }
  return {models,n}
 }
 return {dates,N,cut,sim,optimize}
}
