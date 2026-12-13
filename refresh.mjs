import {signals,track} from './engine.mjs';
import * as dk from 'dukascopy-node';
import {writeFile,readFile} from 'node:fs/promises';
const now=Date.now(), day=86400000, today=Math.floor(now/day)*day;
const monday=t=>{const d=new Date(t);return Math.floor(t/day)*day-((d.getUTCDay()+6)%7)*day};
const base={instrument:'xauusd',format:'array',volumes:true,priceType:'bid'};
const hist=dk.getHistoricalRates??dk.getHistoricRates;
async function fetchRows(tf,from,to){const a=await hist({...base,timeframe:tf,dates:{from,to},batchSize:5,retryCount:2,failAfterRetryCount:true});return a.sort((a,b)=>a[0]-b[0]);}
function agg(rows,key){const m=new Map();for(const [t,o,h,l,c,v] of rows){const k=key(t),r=m.get(k);if(r){r[2]=Math.max(r[2],h);r[3]=Math.min(r[3],l);r[4]=c;r[5]+=v??0}else m.set(k,[k,o,h,l,c,v??0])}return [...m.values()]}
const month=t=>{const d=new Date(t);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)};
const daily=await fetchRows('d1',today-365*6*day, today);
const hourly=await fetchRows('h1',today-30*day,Math.floor(now/3600000)*3600000);
const minute=await fetchRows('m1',today-4*day,Math.floor(now/60000)*60000);
const ticks=await dk.getRealTimeRates({...base,timeframe:'tick',last:10});
const quote=ticks.sort((a,b)=>a[0]-b[0]).at(-1);
if(!quote||!quote.slice(0,3).every(Number.isFinite)||quote[1]<quote[2])throw Error('Invalid quote');
const fixed=(rows,ms)=>agg(rows,t=>Math.floor(t/ms)*ms).filter(r=>r[0]+ms<=now);
const weekly=agg(daily,monday).filter(r=>r[0]<monday(now));
const monthly=agg(daily,month).filter(r=>r[0]<month(now));
const candles={MN:monthly.slice(-60),W1:weekly.slice(-100),D1:daily.slice(-100),H4:fixed(hourly,14400000).slice(-100),H1:hourly,M15:fixed(minute,900000),M5:fixed(minute,300000).slice(-100)};
// Retain up to 90 days of completed bars without increasing upstream requests.
try {
 const old=JSON.parse(await readFile('data.json','utf8')).candles;
 for (const key of ['H1','M15']) {
  const rows=new Map([...old[key],...candles[key]].filter(r=>r[0]>=today-90*day).map(r=>[r[0],r]));
  candles[key]=[...rows.values()].sort((a,b)=>a[0]-b[0]);
 }
} catch (err) { console.warn('No prior replay archive',err.message) }
for(const [k,a] of Object.entries(candles)){if(!a.length||a.some(r=>!r.slice(0,5).every(Number.isFinite)||r[2]<Math.max(r[1],r[4])||r[3]>Math.min(r[1],r[4])))throw Error('Invalid '+k)}
const map={};for(const [p,a] of [['PD',daily],['PW',weekly],['PM',monthly]]){const r=a.at(-1);map[p+'H']=r[2];map[p+'L']=r[3];map[p+' period UTC']=new Date(r[0]).toISOString()}
const pd=daily.at(-1)[0];const profile={method:'Midpoint tick count, 0.50 bins, 70% contiguous value area; provider activity, not exchange volume',periodUTC:new Date(pd).toISOString()};
try{const ts=await fetchRows('tick',pd,pd+day);const bins=new Map();for(const r of ts){if(!r.slice(0,3).every(Number.isFinite))continue;const b=Math.floor((r[1]+r[2]));bins.set(b,(bins.get(b)||0)+1)}if(!bins.size)throw Error('No ticks');const keys=[...bins.keys()].sort((a,b)=>a-b);const poc=keys.reduce((a,b)=>bins.get(b)>bins.get(a)?b:a);let lo=poc,hi=poc,sum=bins.get(poc),total=[...bins.values()].reduce((a,b)=>a+b,0);while(sum<total*.7){const l=lo>keys[0]?(bins.get(lo-1)||0):-1,r=hi<keys.at(-1)?(bins.get(hi+1)||0):-1;if(l<0&&r<0)break;if(r>l){hi++;sum+=r}else{lo--;sum+=l}}Object.assign(profile,{PDPOC:poc*.5+.25,PDVAL:lo*.5+.25,PDVAH:hi*.5+.25,ticks:total,coverage:'Provider returned ticks; completeness not independently verified'})}catch(e){profile.error=String(e.message)}
const liq=Object.entries(map).filter(([k,v])=>typeof v==='number').map(([level,price])=>({level,price,relativeToBid:price>quote[2]?'above':price<quote[2]?'below':'at',note:'Candidate only; sweep status not verified'}));
const recorded=Date.now()
const previous=JSON.parse(await readFile('data.json','utf8')).paper??[]
const active=signals({candles,quote},recorded).active
const paper=track(previous,active,minute,recorded)
await writeFile('data.json',JSON.stringify({paper,source:'Dukascopy',generatedUTC:new Date().toISOString(),quote,candles,map,liq,profile,notes:'Completed UTC candles; bid OHLC; provider candle volume differs from XM tick count. Weekly profile not implemented.'}));

