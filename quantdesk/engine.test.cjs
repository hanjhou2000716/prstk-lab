const assert = require('node:assert/strict')
const fs = require('node:fs')
const engine = new Function(fs.readFileSync(__dirname+'/engine.js','utf8')+';return engine')()
const rows = require('./snapshot.json')
const e = engine(rows)
for(let j=0;j<12;j++){
 const w=[]; w[j]=100
 const result=e.sim({w},0,e.N,true)
 result.history.forEach((r,i)=>assert.ok(Math.abs(r[1]-rows[i][j+1]/rows[0][j+1])<1e-8))
}
const altered=rows.map((r,i)=>i<=e.cut?r:[r[0],...r.slice(1).map(()=>1)])
const selected=e.optimize()
assert.ok(selected.models.length>=4)
assert.deepEqual(engine(altered).optimize(),selected)
const short=engine([['2023-01-01',1],['2023-02-01',.2],['2023-03-01',.3]])
const forced=short.sim({w:[100],pl:20,pr:0},0,2)
assert.equal(forced.warning,'2023-02-01')
assert.equal(forced.sold,'2023-03-01')
assert.equal(forced.debt,0)
const cash=short.sim({w:[],loan:20,term:2,lr:12},0,2)
assert.equal(cash.credit,0)
assert.ok(Math.abs(cash.nav+cash.interest-1)<1e-10)
for(const c of [...selected.models,{name:'006208',w:[100]}]){
 const r=e.sim(c,e.cut,e.N)
 console.log(c.name,c.w,c.pl,c.loan,c.rank,r.cagr.toFixed(5),r.dd.toFixed(5),r.sr?.toFixed(2),r.warning)
}
