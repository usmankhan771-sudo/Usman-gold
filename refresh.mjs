import {signals,track,opening,previousStart,workday,H} from './engine.mjs';
import * as dk from 'dukascopy-node';
import {writeFile,readFile} from 'node:fs/promises';
const now=Date.now(), day=86400000, today=Math.floor(now/day)*day;
const monday=t=>{const d=new Date(t);return Math.floor(t/day)*day-((d.getUTCDay()+6)%7)*day};
const base={instrument:'xauusd',format:'array',volumes:true,priceType:'bid'};
const hist=dk.getHistoricalRates??dk.getHistoricRates;
async function fetchRows(tf,from,to){const a=await hist({...base,timeframe:tf,dates:{from,to},batchSize:5,retryCount:2,failAfterRetryCount:true});return a.sort((a,b)=>a[0]-b[0]);}
function agg(rows,key){const m=new Map();for(const [t,o,h,l,c,v] of rows){const k=key(t),r=m.get(k);if(r){r[2]=Math.max(r[2],h);r[3]=Math.min(r[3],l);r[4]=c;r[5]+=v??0}else m.set(k,[k,o,h,l,c,v??0])}return [...m.values()]}
const month=t=>{const d=new Date(t);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)};
const M=60000,prev=JSON.parse(await readFile('data.json','utf8')),old=prev.candles
const health={invalid:0,duplicates:0,missing:0,warnings:[],version:2}
const valid=(r,ms)=>Array.isArray(r)&&r.length>=5&&r.slice(0,5).every(Number.isFinite)&&r[0]%ms===0&&r[3]>0&&r[2]>=Math.max(r[1],r[4])&&r[3]<=Math.min(r[1],r[4])
function clean(rows,ms){
 const m=new Map()
 for(const r of rows){
  if(!valid(r,ms)){health.invalid++;continue}
  if(r[0]+ms>now)continue
  if(m.has(r[0]))health.duplicates++
  m.set(r[0],r)
 }
 return [...m.values()].sort((a,b)=>a[0]-b[0])
}
const merge=(ms,...sets)=>[...new Map(sets.flat().filter(r=>valid(r,ms)&&r[0]+ms<=now).map(r=>[r[0],r])).values()].sort((a,b)=>a[0]-b[0])
function complete(rows,ms,unit){
 const counts=new Map(),key=t=>Math.floor(t/ms)*ms
 for(const [t] of rows)counts.set(key(t),(counts.get(key(t))||0)+1)
 return agg(rows,key).filter(r=>counts.get(r[0])===ms/unit&&r[0]+ms<=now)
}
async function optional(name,fn){
 try{return await fn()}catch(e){health.warnings.push(name);console.warn(name,e.message);return []}
}
const initial=prev.health?.version!==2||!old.M1?.length||old.H1.length<700||old.M5.length<800
const from=initial?today-12*day:Math.min(today-day,Math.max(today-12*day,(old.M1?.at(-1)?.[0]??today)-H))
const end=Math.floor(now/M)*M
const rawDaily=await optional('Daily archive',()=>fetchRows('d1',today-365*6*day,today))
const rawHours=await optional('Hourly archive',()=>fetchRows('h1',today-(initial?100:7)*day,Math.floor(now/H)*H))
const rawMinutes=await optional('Minute archive',()=>fetchRows('m1',from,end))
const needsAsk=(prev.paper||[]).some(p=>['Pending','Open'].includes(p.state))
const askFrom=Math.max(today-4*day,Math.min(end-H,...(prev.paper||[]).filter(p=>['Pending','Open'].includes(p.state)).map(p=>p.cursor)))
const rawAsk=needsAsk?await optional('Ask archive',()=>hist({...base,priceType:'ask',timeframe:'m1',dates:{from:askFrom,to:end},retryCount:2})):[] 
const live=side=>optional(side+' M1',()=>dk.getRealTimeRates({...base,timeframe:'m1',last:180,priceType:side}))
const [recent,offers]=await Promise.all([live('bid'),live('ask')])
let minute=merge(M,old.M1||[],clean(rawMinutes,M),clean(recent,M)).filter(r=>r[0]>=today-13*day)
let asks=merge(M,clean(rawAsk,M),clean(offers,M))
// Rebuild a missing UTC closing minute only from real quotes for that minute.
const repaired=[]
for(let midnight=today;midnight>=Math.max(from+day,today-4*day);midnight-=day){
 const t=midnight-M
 if(!scheduled(t)||!minute.some(r=>r[0]===t-M))continue
 const missing=!minute.some(r=>r[0]===t)
 if(!missing&&(!needsAsk||t<askFrom||asks.some(r=>r[0]===t)))continue
 const ticks=(await optional('UTC closing minute',()=>fetchRows('tick',midnight-H,midnight))).filter(q=>q[0]>=t&&q[0]<midnight&&q.slice(0,3).every(Number.isFinite)&&q[1]>=q[2]&&q[2]>0)
 if(!ticks.length)continue
 function bar(i){
  const v=ticks.map(q=>q[i])
  return [t,v[0],Math.max(...v),Math.min(...v),v.at(-1),null]
 }
 if(missing){minute=merge(M,minute,[bar(2)]);repaired.push(t)}
 asks=merge(M,asks,[bar(1)])
}
health.rebuilt=repaired
const hourly=merge(H,old.H1,clean(rawHours,H),complete(minute,H,M)).filter(r=>r[0]>=today-110*day)
const daily=merge(day,old.D1,clean(rawDaily,day),agg(hourly,t=>Math.floor(t/day)*day).filter(r=>{
 if(r[0]>=today)return false
 const dow=new Date(r[0]).getUTCDay()
 if(!dow||dow===6)return false
 const pause=opening(r[0]-day)+23*H
 const expected=dow===5?(pause-r[0])/H:23
 return hourly.filter(b=>b[0]>=r[0]&&b[0]<r[0]+day&&b[0]!==pause).length===expected
}))
const ticks=await optional('Live quote',()=>dk.getRealTimeRates({...base,timeframe:'tick',last:10}))
const good=q=>Array.isArray(q)&&q.length>=3&&q.slice(0,3).every(Number.isFinite)&&q[1]>=q[2]&&q[2]>0&&q[0]<=Date.now()
const fresh=ticks.filter(good).sort((a,b)=>a[0]-b[0]).at(-1)
const quote=good(prev.quote)&&(!fresh||prev.quote[0]>fresh[0])?prev.quote:fresh
if(!quote)throw Error('No valid quote')
if(quote!==fresh){health.block='Last known quote only';health.warnings.push('No current tick')}
const weekly=agg(daily,monday).filter(r=>r[0]<monday(now))
const monthly=agg(daily,month).filter(r=>r[0]<month(now))
const archive=(key,ms,n)=>merge(ms,initial?[]:old[key],complete(minute,ms,M)).slice(-n)
const hourSet=new Set(hourly.map(r=>r[0]))
function scheduled(t){
 const d=Math.floor(t/day)*day,session=t>=opening(d)?d:d-day
 return workday(session)&&t<opening(session)+23*H
}
function fullFour([t]){
 return t+4*H<=now&&[0,1,2,3].every(i=>!scheduled(t+i*H)||hourSet.has(t+i*H))
}
const candles={MN:monthly.slice(-60),W1:weekly.slice(-150),D1:daily.slice(-500),H4:agg(hourly,t=>Math.floor(t/(4*H))*4*H).filter(fullFour),H1:hourly,M15:archive('M15',15*M,6000),M5:archive('M5',5*M,5000),M1:minute.slice(-1600)}
const start=now>=opening(today)?opening(today):opening(today-day)
if(workday(start)&&now<start+23*H){
 const have=new Set(minute.map(r=>r[0]))
 for(let t=start;t<end-M;t+=M)if(!have.has(t))health.missing++
 if(health.missing)health.block='M1 coverage gap'
 if(!minute.length||end-minute.at(-1)[0]>2*M)health.block='Minute feed delayed'
}
health.lastAsk=asks.at(-1)?.[0]??null
if(!rawDaily.length){candles.W1=old.W1;candles.MN=old.MN}
for(const [k,a] of Object.entries(candles)){if(!a.length||a.some(r=>!r.slice(0,5).every(Number.isFinite)||r[2]<Math.max(r[1],r[4])||r[3]>Math.min(r[1],r[4])))throw Error('Invalid '+k)}
const map={};for(const [p,a] of [['PD',daily],['PW',candles.W1],['PM',candles.MN]]){const r=a.at(-1);map[p+'H']=r[2];map[p+'L']=r[3];map[p+' period UTC']=new Date(r[0]).toISOString()}
// Cache one prior trading session per profile, including Friday across the weekend.
let sessionDay=now>=opening(today)?today:today-day
while(!workday(sessionDay))sessionDay-=day
const pd=previousStart(opening(sessionDay))
const saved=old.profiles??{}
candles.profiles=Object.fromEntries(Object.entries(saved).filter(([k])=>Number(k)>=today-90*day))
const profile=candles.profiles[pd]??{from:pd,method:'Dukascopy midpoint tick count, $0.50 bins, 70% contiguous value area. Provider activity only.',periodUTC:new Date(pd).toISOString()}
if(!candles.profiles[pd])try{
 const ts=await fetchRows('tick',pd,pd+23*H)
 const bins=new Map(),hours=new Set()
 for(const [t,ask,bid] of ts){
  if(![t,ask,bid].every(Number.isFinite)||t<pd||t>=pd+23*H||ask<bid||bid<=0)continue
  hours.add(Math.floor((t-pd)/H))
  const b=Math.floor(ask+bid)
  bins.set(b,(bins.get(b)||0)+1)
 }
 if(hours.size!==23)throw Error('Incomplete previous session')
 const keys=[...bins.keys()].sort((a,b)=>a-b)
 const poc=keys.reduce((a,b)=>bins.get(b)>bins.get(a)?b:a)
 let lo=poc,hi=poc,sum=bins.get(poc),total=[...bins.values()].reduce((a,b)=>a+b,0)
 if(keys.at(-1)-keys[0]>20000)throw Error('Invalid tick range')
 while(sum<total*.7){
  const l=lo>keys[0]?(bins.get(lo-1)||0):-1,r=hi<keys.at(-1)?(bins.get(hi+1)||0):-1
  if(r>l){hi++;sum+=r}else{lo--;sum+=l}
 }
 Object.assign(profile,{PDPOC:poc*.5+.25,PDVAL:lo*.5+.25,PDVAH:hi*.5+.25,ticks:total,hours:hours.size,coverage:'Ticks in all 23 hours. Individual tick completeness unverified.'})
 candles.profiles[pd]=profile
}catch(e){profile.error=String(e.message)}
const liq=Object.entries(map).filter(([k,v])=>typeof v==='number').map(([level,price])=>({level,price,relativeToBid:price>quote[2]?'above':price<quote[2]?'below':'at',note:'Candidate only; sweep status not verified'}));
console.log('Gold feed',JSON.stringify(health),Object.entries(candles).filter(([k])=>k!=='profiles').map(([k,v])=>[k,v.length,new Date(v.at(-1)[0]).toISOString()]))
const recorded=Date.now()
const previous=prev.paper??[]
const active=signals({candles,quote,health,paper:previous},recorded).active
const paper=track(previous,active,minute,recorded,asks)
await writeFile('data.json',JSON.stringify({health,paper,asiaMinutes:minute.filter(r=>r[0]>=opening(sessionDay)&&r[0]+60000<=Math.min(now,opening(sessionDay)+6*H)),source:'Dukascopy',generatedUTC:new Date().toISOString(),quote,candles,map,liq,profile,notes:'Completed UTC candles; bid OHLC; provider candle volume differs from XM tick count. Weekly profile not implemented.'}));
