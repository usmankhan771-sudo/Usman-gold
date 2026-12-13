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
const names={S1:'Supply & Demand',S2:'Liquidity Sweep',S3:'Breakout & Retest',S4:'Asian Range',S5:'ICT Sweep + FVG',S6:'Trend Pullback',S7:'Previous Day High/Low',S8:'Volume Profile'}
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
function trend(a,t,start){
 if(a.length<60||a.at(-1)[0]!==t-H||t-H<start)return []
 function ema(x,n){return x.reduce((v,r)=>v+2*(r[4]-v)/(n+1),x[0][4])}
 const fast=ema(a,20),slow=ema(a,50),s=Math.sign(fast-slow)
 const [base,o,h,l,c]=a.at(-1),edge=s>0?l:h
 if(!s||s*(fast-ema(a.slice(0,-3),20))<=0||s*(a.at(-2)[4]-ema(a.slice(0,-1),20))<=0||
    s*(edge-fast)>0||s*(edge-slow)<=0||s*(c-fast)<=0||s*(c-o)<.4*(h-l))return []
 return [{code:'S6',s,entry:fast,edge,base}]
}
function ict(hours,bars,t,start,expiry){
 const a=hours.filter(r=>r[0]+H<=t),b=group(a,4*H).filter(r=>r[5]===4&&r[0]+4*H<=t).at(-1)
 if(!b||a.length<24||t>=expiry||t<start+3*Q)return
 const s=Math.sign(b[4]-b[1])
 if(!s||s*(a.at(-1)[4]-a.at(-4)[4])<=0)return
 const m=Array.from({length:15},(_,i)=>bars.get(t-(15-i)*Q))
 if(m.some(x=>!x))return
 const [left,mid,right]=m.slice(-3)
 const from=s>0?left[2]:left[3],to=s>0?right[3]:right[2]
 if(s*(to-from)<.6||s*(mid[4]-mid[1])<.55*range(mid))return
 const entry=round((from+to)/2),cost=.6,atr=mean(a.slice(-14).map(range))
 if(s*(right[4]-entry)<=0||s*(right[4]-entry)>2.5*atr)return
 for(let i=12;i>=8;i--){
  const sweep=m[i],prior=m.slice(i-8,i),level=s>0?low(prior):high(prior)
  const edge=s>0?sweep[3]:sweep[2]
  if(s*(level-edge)<.6||s*(sweep[4]-level)<=0||s*(sweep[1]-level)<0)continue
  const recent=prior.slice(-4),structure=s>0?high(recent):low(recent)
  if(!m.slice(i+1,14).some(x=>s*(x[4]-structure)>0))continue
  if(m.slice(i+1).some(x=>s*((s>0?x[3]:x[2])-edge)<=0))continue
  const sl=round(edge-s*Math.max(1.2,.22*atr)),risk=s*(entry-sl)+cost
  const pivots=a.slice(-48).filter((x,j,z)=>j>0&&j<z.length-1&&(s>0?x[2]>=Math.max(z[j-1][2],z[j+1][2]):x[3]<=Math.min(z[j-1][3],z[j+1][3])))
  const room=Math.min(...pivots.map(x=>s*((s>0?x[2]:x[3])-entry)).filter(v=>v>s*(right[4]-entry)))
  const tp=round(entry+s*(room-.1*atr))
  if(!Number.isFinite(tp)||s*(tp-entry)-cost<2*risk||s*(tp-right[4])<=0||s*(tp-entry)>atr*Math.sqrt((expiry-t)/H))continue
  return {strategyId:'S5',strategy:names.S5,t,base:sweep[0],entry,sl,tp,s,cost,risk,expiry}
 }
}
export function previousStart(start){
 let d=day(start)-D
 while(!workday(d))d-=D
 return opening(d)
}
export function references(c,start,hours=prepare(c)){
 const from=previousStart(start),rows=hours.filter(r=>r[0]>=from&&r[0]<from+23*H)
 const pd=rows.length===23&&rows.every((r,i)=>r[0]===from+i*H)?rows:null
 const p=c.profiles?.[from]
 const profile=p?.from===from&&p.hours===23&&p.ticks>0&&[p.PDVAL,p.PDPOC,p.PDVAH].every(Number.isFinite)
  &&p.PDVAL<p.PDPOC&&p.PDPOC<p.PDVAH?p:null
 return {pd,profile,from}
}
function priorSetups(today,t,atr,{pd,profile}){
 const bar=today.at(-1),out=[]
 if(!bar||bar[0]!==t-H||!atr)return out
 const [base,o,h,l,c]=bar,s=Math.sign(c-o),edge=s>0?l:h,buffer=Math.max(.1*atr,.6)
 if(!s)return out
 const reclaim=x=>s*(o-x)>=0&&s*(x-edge)>=buffer&&s*(c-x)>=buffer
 if(pd){
  const hi=high(pd),lo=low(pd),entry=s>0?lo:hi
  if(reclaim(entry)&&Math.max(o,c)<hi&&Math.min(o,c)>lo&&
     !today.slice(0,-1).some(r=>s>0?r[3]<lo:r[2]>hi))
   out.push({code:'S7',s,entry,edge,base})
 }
 if(profile){
  const {PDVAL:lo,PDVAH:hi,PDPOC:poc}=profile
  const entry=s>0?lo:hi,outer=s>0?hi:lo
  if(reclaim(entry)&&s*(poc-c)>0&&s*(outer-o)>0)
   out.push({code:'S8',s,entry,edge,base,cap:poc,setup:'Rejection'})
  else if(s*(o-outer)<=0&&s*(o-poc)>=0&&s*(c-outer)>=buffer&&Math.abs(c-o)>=.6*range(bar))
   out.push({code:'S8',s,entry:outer,edge,base,setup:'Continuation'})
 }
 return out
}
function scan(hours,t,start,expiry,refs){
 const a=hours.filter(r=>r[0]+H<=t),today=a.filter(r=>r[0]>=start)
 const daily=group(a,D).filter(r=>r[0]<day(t)&&r[5]>=21).slice(-10)
 const b=group(a,4*H).filter(r=>r[5]===4&&r[0]+4*H<=t)
 if(daily.length<2||day(t)-daily.at(-1)[0]>3*D||b.length<9)return {reason:'Insufficient completed hours'}

 const pd=daily.at(-1), adr=mean(daily.map(range)),atr=mean(a.slice(-14).map(range))
 const ctx={adr,atr,pd,bias:pd[4]===pd[1]?'Neutral':pd[4]>pd[1]?'Bullish':'Bearish'}
 const s=pd[4]>pd[1]?1:-1, price=a.at(-1)[4],plans=[]
 let reason='No fresh setup across the eight strategies'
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
 function qualify(strategyId,s,entry,edge,base,cap,setup){
  const dist=s*(price-entry)
  if(dist<=0||dist>Math.min(2.5*atr,.55*adr)){reason='Entry outside the intraday reach filter';return}
  const cost=.6,sl=round(edge-s*Math.max(.22*atr,2*cost)),risk=s*(entry-sl)+cost
  const tp=round(entry+s*(2*risk+cost+.01))
  if(s*(tp-price)<=0){reason="Target already passed";return}
  const pivots=a.slice(-48).filter((r,j,x)=>j&&j<x.length-1&&(s>0?r[2]>=Math.max(x[j-1][2],x[j+1][2]):r[3]<=Math.min(x[j-1][3],x[j+1][3]))).map(r=>s>0?r[2]:r[3])
  const space=Math.min(...[...pivots,pd[2],pd[3]].map(x=>s*(x-entry)).filter(x=>x>dist))
  const budget=Math.min(adr*1.1-s*(entry-(s>0?Math.min(entry,low(today)):Math.max(entry,high(today)))),atr*Math.sqrt((expiry-t)/H))
  if(s*(tp-entry)>Math.min(space-.1*atr,budget)){reason='Too little room for 2R before resistance, support or the range cap';return}
  if(cap!=null&&s*(cap-tp)<.1*atr)return
  plans.push({...(setup?{setup}:{}),strategyId,strategy:names[strategyId],entry,sl,tp,s,risk,cost,dist,t,base,expiry})
 }
 for(const x of [...patterns(a,t,start,atr),...trend(a,t,start),...priorSetups(today,t,atr,refs)])qualify(x.code,x.s,round(x.entry),x.edge,x.base,x.cap,x.setup)
 return {...ctx,reason,plans:plans.sort((x,y)=>x.dist-y.dist)}
}
const ny=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'})
function opening(d){return d+(Number(ny.format(d+22*H))===18?22:23)*H}
function workday(t){return new Date(t).getUTCDay()<5}
function session(c,start,until,find=scan){
 const expiry=start+23*H, records=new Map(),hours=prepare(c).filter(r=>r[0]>=start-18*D)
 const bars=new Map(c.M15.filter(r=>r[0]>=start&&r[0]<expiry).map(r=>[r[0],r]))
 const refs=references(c,start,hours)
 let context={}
 for(let t=start;t<=Math.min(until,expiry);t+=Q){
  if(t===expiry)break
  if(t%H===0){
   context=find(hours,t,start,expiry,refs)
   for(const p of context.plans||[]){
    const id=(p.strategyId||'S1')+'-'+p.base+'-'+(p.s>0?'BUY':'SELL')
    if(!records.has(id))records.set(id,{...p,id,state:'Pending'})
   }
  }
  if(find===scan){
   const p=ict(hours,bars,t,start,expiry)
   if(p){
    const id='S5-'+p.base+'-'+(p.s>0?'BUY':'SELL')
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
 if(data.health?.block)return {...result,block:data.health.block}
 if(c.M1&&(!c.M1.length||now-c.M1.at(-1)[0]>10*60000))return {...result,block:'Minute feed delayed'}
 if(ask<bid||ask-bid>.600001)return {...result,block:'Spread outside allowance'}
 const cutoff=Math.max(start,last)
 if(now-cutoff>=Q)return {...result,block:'Waiting for M15 close'}
 const r=session(c,start,cutoff)
 const prices=[bid,ask,...(c.M1||c.M5).filter(b=>b[0]>=cutoff).flatMap(b=>[b[2],b[3]])]
 const used=new Set((data.paper||[]).filter(p=>p.state!=='Pending').map(p=>p.id))
 const active=r.records.filter(p=>!used.has(p.id)&&p.state==='Pending'&&prices.every(v=>p.s*(v-p.entry)>0&&p.s*(v-p.tp)<0))
 active.sort((a,b)=>Math.abs(a.entry-bid)-Math.abs(b.entry-bid))
 return {...result,active,reason:r.records.length?'No untouched pending entries':r.reason,bias:r.bias,adr:r.adr,atr:r.atr,records:r.records}
}
const minuteMs=60000
function track(previous,active,minutes,now,asks=null){
 const rows=new Map(previous.filter(p=>p.seen>=now-90*D).map(p=>[p.id,{...p}]))
 for(const p of active)if(!rows.has(p.id))rows.set(p.id,{...p,seen:now,cursor:Math.ceil(now/minuteMs)*minuteMs,state:'Pending'})
 const offers=asks&&new Map(asks.map(b=>[b[0],b]))
 const bars=new Map(minutes.map(r=>[r[0],r]))
 for(const p of rows.values()){
  if(!['Pending','Open'].includes(p.state))continue
  const {entry,sl,tp,s,expiry}=p
  function close(state,price){
   p.state=state;p.closed=p.cursor
   if(Number.isFinite(price))p.netR=(s*(price-entry)-p.cost)/p.risk
  }
  while(p.cursor+minuteMs<=Math.min(now,expiry)){
   const r=bars.get(p.cursor)
   const offer=offers?offers.get(p.cursor):r
   if(!r||!offer||offer.slice(1,5).some((v,i)=>v<r[i+1])){if(now-p.cursor>2*H)close('Missing data');break}
   p.cursor+=minuteMs
   const exit=s>0?r:offer,entryBar=s>0?offer:r
   const filled=p.state==='Open',hit=s>0?entryBar[3]<=entry:entryBar[2]>=entry
   const target=s>0?exit[2]>=tp:exit[3]<=tp,stop=s>0?exit[3]<=sl:exit[2]>=sl
   if(!filled&&!hit){if(target){close('Cancelled');break}continue}
   if(!filled){p.state='Open';p.filled=p.cursor}
   if(target&&(!filled||stop)){close('Ambiguous');break}
   if(stop){close('SL',sl);break}
   if(target){close('TP',tp);break}
   if(p.cursor===expiry){close('Time exit',exit[4]);break}
  }
  if(p.cursor>=expiry&&p.state==='Pending')close('Expired')
 }
 return [...rows.values()]
}
function summary(rows){
 return Object.entries(names).map(([id,name])=>{
  const all=rows.filter(p=>p.strategyId===id),done=all.filter(p=>Number.isFinite(p.netR)).sort((a,b)=>a.closed-b.closed)
  let sum=0,peak=0,dd=0
  for(const p of done){sum+=p.netR;peak=Math.max(peak,sum);dd=Math.max(dd,peak-sum)}
  const n=done.length,count=state=>all.filter(p=>p.state===state).length
  return {id,name,total:all.length,open:count('Open'),pending:count('Pending'),tp:count('TP'),sl:count('SL'),time:count('Time exit'),n,wins:done.filter(p=>p.netR>0).length,sum,dd,avg:n?sum/n:null,unfilled:count('Expired')+count('Cancelled'),unknown:count('Ambiguous')+count('Missing data')}
 })
}
export {summary,track,H,D,Q,day,high,low,opening,workday,session,signals}
