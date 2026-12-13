const H=3600000,D=24*H,Q=H/4, day=t=>Math.floor(t/D)*D
const high=a=>Math.max(...a.map(r=>r[2])),low=a=>Math.min(...a.map(r=>r[3]))
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length,range=r=>r[2]-r[3],round=x=>Math.round(x*100)/100
function group(a,ms){
 const m=new Map()
 for(const r of a){
  const t=Math.floor(r[0]/ms)*ms
  if(!m.has(t))m.set(t,[])
  m.get(t).push(r)
 }
 return [...m].map(([t,b])=>[t,b[0][1],high(b),low(b),b.at(-1)[4],b.length])
}
function prepare(c){
 const hours=new Map(c.H1.map(r=>[r[0],r]))
 for(const r of group(c.M15,H))if(r[5]===4)hours.set(r[0],r)
 return [...hours.values()].sort((a,b)=>a[0]-b[0])
}
const names={S1:'Supply & Demand',S2:'Liquidity Sweep',S3:'Breakout & Retest',S4:'Asian Range'}
function patterns(a,t,start,atr){
 const bar=a.at(-1),out=[]
 if(!bar||bar[0]!==t-H||bar[0]<start||!atr)return out
 const [base,o,h,l,c]=bar,s=Math.sign(c-o)
 if(!s)return out
 const edge=s>0?l:h,buffer=Math.max(.1*atr,.6)
 function sweep(code,prior){
  const level=s>0?low(prior):high(prior)
  if(s*(level-edge)>=buffer&&s*(c-level)>=buffer&&s*(o-level)>=0&&c<high(prior)&&c>low(prior))
   out.push({code,s,entry:level,edge,base})
 }
 const prior=a.slice(-9,-1)
 if(prior.length===8&&prior[0][0]===t-9*H){
  sweep('S2',prior)
  const level=s>0?high(prior):low(prior)
  if(s*(o-level)<=0&&s*(c-level)>=buffer&&Math.abs(c-o)>=.6*range(bar))
   out.push({code:'S3',s,entry:level,edge,base})
 }
 const midnight=day(start)+D,finish=midnight+6*H
 if(base>=finish&&base<midnight+16*H){
  const asia=a.filter(r=>r[0]>=midnight&&r[0]<finish)
  const after=a.filter(r=>r[0]>=finish&&r[0]<base)
  if(asia.length===6&&after.length===(base-finish)/H&&
     !after.some(r=>s>0?r[3]<=low(asia):r[2]>=high(asia)))sweep('S4',asia)
 }
 return out
}
function scan(hours,t,start,expiry){
 const a=hours.filter(r=>r[0]+H<=t),today=a.filter(r=>r[0]>=start)
 const daily=group(a,D).filter(r=>r[0]<day(t)&&r[5]>=21).slice(-10)
 const b=group(a,4*H).filter(r=>r[5]===4&&r[0]+4*H<=t)
 if(daily.length<2||day(t)-daily.at(-1)[0]>3*D||b.length<9)return {reason:'Insufficient completed hours'}

 const pd=daily.at(-1), adr=mean(daily.map(range)),atr=mean(a.slice(-14).map(range))
 const ctx={adr,atr,pd,bias:pd[4]===pd[1]?'Neutral':pd[4]>pd[1]?'Bullish':'Bearish'}
 const s=pd[4]>pd[1]?1:-1, price=a.at(-1)[4],plans=[]
 let reason='No fresh setup across the four strategies'
 for(let i=b.length-1;pd[4]!==pd[1]&&i>=3&&i>=b.length-6;i--){
  const bar=b[i],prior=b.slice(i-3,i)
  if(s*(bar[4]-bar[1])<.55*range(bar)||s*(bar[4]-(s>0?high(prior):low(prior)))<=0)continue
  const end=bar[0]+4*H
  const base=a.filter(r=>r[0]>=end-8*H&&r[0]<end-H&&s*(r[4]-r[1])<0).at(-1)
  if(!base)continue
  const edge=s>0?base[3]:base[2],entry=round((base[1]+edge)/2)
  const after=a.filter(r=>r[0]>=end)
  if(after.some(r=>s>0?r[3]<=base[1]:r[2]>=base[1])){reason='First touch already used';continue}
  qualify('S1',s,entry,edge,base[0])
 }
 function qualify(strategyId,s,entry,edge,base){
  const dist=s*(price-entry)
  if(dist<=0||dist>Math.min(2.5*atr,.55*adr)){reason='Entry outside the intraday reach filter';return}
  const cost=.6,sl=round(edge-s*Math.max(.22*atr,2*cost)),risk=s*(entry-sl)+cost
  const tp=round(entry+s*(2*risk+cost+.01))
  if(s*(tp-price)<=0){reason="Target already passed";return}
  const pivots=a.slice(-48).filter((r,j,x)=>j&&j<x.length-1&&(s>0?r[2]>=Math.max(x[j-1][2],x[j+1][2]):r[3]<=Math.min(x[j-1][3],x[j+1][3]))).map(r=>s>0?r[2]:r[3])
  const space=Math.min(...[...pivots,pd[2],pd[3]].map(x=>s*(x-entry)).filter(x=>x>dist))
  const budget=Math.min(adr*1.1-s*(entry-(s>0?Math.min(entry,low(today)):Math.max(entry,high(today)))),atr*Math.sqrt((expiry-t)/H))
  if(s*(tp-entry)>Math.min(space-.1*atr,budget)){reason='Too little room for 2R before resistance, support or the range cap';return}
  plans.push({strategyId,strategy:names[strategyId],entry,sl,tp,s,risk,cost,dist,t,base,expiry})
 }
 for(const x of patterns(a,t,start,atr))qualify(x.code,x.s,round(x.entry),x.edge,x.base)
 return {...ctx,reason,plans:plans.sort((x,y)=>x.dist-y.dist)}
}
const ny=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'})
function opening(d){return d+(Number(ny.format(d+22*H))===18?22:23)*H}
function workday(t){return new Date(t).getUTCDay()<5}
function session(c,start,until,find=scan){
 const expiry=start+23*H, records=new Map(),hours=prepare(c).filter(r=>r[0]>=start-18*D)
 const bars=new Map(c.M15.filter(r=>r[0]>=start&&r[0]<expiry).map(r=>[r[0],r]))
 let context={}
 for(let t=start;t<=Math.min(until,expiry);t+=Q){
  if(t===expiry)break
  if(t%H===0){
   context=find(hours,t,start,expiry)
   for(const p of context.plans||[]){
    const id=(p.strategyId||'S1')+'-'+p.base+'-'+(p.s>0?'BUY':'SELL')
    if(!records.has(id))records.set(id,{...p,id,state:'Pending'})
   }
  }
  if(t+Q>until)break
  const bar=bars.get(t)
  if(!bar)return {records:[],reason:'Incomplete M15 session. Waiting for data.'}
  for(const p of records.values()){
   if(!['Pending','Touched'].includes(p.state))continue
   const {s,entry,sl,tp}=p,filled=p.state==='Touched'
   const hit=s>0?bar[3]<=entry:bar[2]>=entry
   const target=s>0?bar[2]>=tp:bar[3]<=tp
   if(!filled&&!hit){if(target)p.state='Cancelled before entry';continue}
   p.state=(s>0?bar[3]<=sl:bar[2]>=sl)?'SL':target?(filled?'TP':'Ambiguous'):'Touched'
  }
 }
 if(until>=expiry)for(const p of records.values()){
  if(p.state==='Touched')p.state='Time exit'
  if(p.state==='Pending')p.state='Expired'
 }
 return {...context,records:[...records.values()]}
}
function signals(data,now=Date.now()){
 const c=data.candles,[ts,ask,bid]=data.quote,last=c.M15.at(-1)[0]+Q
 const d=day(now),start=now>=opening(d)?opening(d):opening(d-D),expiry=start+23*H
 const result={start,expiry,quoteUTC:new Date(ts).toISOString(),bid,ask,active:[]}
 if(!workday(start)||now>=expiry)return {...result,block:'Session closed'}
 if(![ts,ask,bid,last].every(Number.isFinite)||ts<start||ts>now||now-ts>Q||last>now||now-last>2*Q||last<start-H)
  return {...result,block:'Stale snapshot'}
 if(ask<bid||ask-bid>.600001)return {...result,block:'Spread outside allowance'}
 const cutoff=Math.max(start,last)
 if(now-cutoff>=Q)return {...result,block:'Waiting for M15 close'}
 const r=session(c,start,cutoff)
 const prices=[bid,ask,...c.M5.filter(b=>b[0]>=cutoff).flatMap(b=>[b[2],b[3]])]
 const active=r.records.filter(p=>p.state==='Pending'&&prices.every(v=>p.s*(v-p.entry)>0&&p.s*(v-p.tp)<0))
 active.sort((a,b)=>Math.abs(a.entry-bid)-Math.abs(b.entry-bid))
 return {...result,active,reason:r.records.length?'No untouched pending entries':r.reason,bias:r.bias,adr:r.adr,atr:r.atr,records:r.records}
}
export {H,D,Q,day,high,low,opening,workday,session,signals}

