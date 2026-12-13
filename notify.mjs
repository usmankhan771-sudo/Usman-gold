import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,24)
const pkt=t=>new Date(t+18000000).toISOString().slice(5,16).replace('T',' ')+' PKT'
const names=['','Supply & Demand','Liquidity Sweep','Breakout & Retest','Asian Range','ICT Sweep + FVG','Trend Pullback','Previous Day High/Low','Volume Profile']
export function events(feed,paper,now,seen){
 const groups=new Map(),time=Date.parse(feed.quoteUTC)
 function add(p,state,t){
  if(!p.id||!/^S[1-8]$/.test(p.strategyId)||names[+p.strategyId[1]]!==p.strategy||![1,-1].includes(p.s)||![p.entry,p.sl,p.tp,p.expiry,t].every(Number.isFinite))return
  const key=hash(p.id+'|'+state)
  if(seen[key])return
  const id=[state,p.s,p.entry,p.sl,p.tp,p.expiry].join('|')
  if(!groups.has(id))groups.set(id,{p,state,t,keys:[],labels:new Set()})
  const g=groups.get(id)
  g.keys.push(key);g.labels.add(p.strategyId+' '+p.strategy+(p.strategyId==='S8'?' · Dukascopy ticks '+(p.setup||''):''))
 }
 const {bid,ask}=feed
 if(!feed.block&&time<=now&&now-time<900000&&bid<=ask&&ask-bid<=.600001&&now<feed.expiry){
  for(const p of feed.active||[]){
   if(now>=p.expiry||!(p.s===1?p.sl<p.entry&&p.entry<bid&&ask<p.tp:p.tp<bid&&ask<p.entry&&p.entry<p.sl))continue
   add(p,'Limit',time)
  }
 }
 for(const p of paper){
  const t=p.state==='Open'?p.filled:p.closed
  if(['Open','TP','SL','Time exit','Cancelled','Expired','Ambiguous'].includes(p.state)&&t<=now&&now-t<900000)add(p,p.state,t)
 }
 return [...groups.values()].map(({p,state,t,keys,labels})=>{
  const side=p.s===1?'BUY':'SELL',isLimit=state==='Limit'
  const title='Paper · '+(isLimit?side+' LIMIT':state==='Open'?side+' filled':state)+' · XAUUSD'
  const body=[...labels].join(' + ')+'\nEntry '+p.entry+' · SL '+p.sl+' · TP '+p.tp+'\n'+pkt(t)+(isLimit?' · Expires '+pkt(p.expiry)+'\nCheck XM & news. Skip if touched.':'')
  return {keys,payload:{title,body,tag:hash(keys.join()),until:Math.min(t+900000,isLimit?p.expiry:Infinity)}}
 })
}
let stage='loading push library'
async function run(){
 const secret=process.env.GOLD_PUSH
 if(!secret){console.log('Waiting for phone pairing');return}
 const {default:push}=await import('web-push')
 stage='reading setup JSON'
 let setup=JSON.parse(secret.trim())
 if(typeof setup==='string')setup=JSON.parse(setup)
 stage='checking subscription fields'
 const {subscription,publicKey,privateKey}=setup
 if(!subscription?.keys?.auth||!subscription.keys.p256dh||!publicKey||!privateKey)throw Error()
 stage='validating endpoint'
 const u=new URL(subscription.endpoint)
 if(u.protocol!=='https:'||u.port||u.username||u.password||!/(^|\.)push\.apple\.com$|^fcm\.googleapis\.com$|^updates\.push\.services\.mozilla\.com$/.test(u.hostname))throw Error()
 stage='loading pairing state'
 const send=async payload=>{
  stage='building encrypted notification'
  const ttl=Math.min(600,Math.floor((payload.until-Date.now())/1000))
  if(ttl<=0)return false
  const options={TTL:ttl,timeout:10000,vapidDetails:{subject:'https://usmankhan771-sudo.github.io/Usman-gold/',publicKey,privateKey}}
  push.generateRequestDetails(subscription,JSON.stringify(payload),options)
  stage='contacting push service'
  await push.sendNotification(subscription,JSON.stringify(payload),options)
  stage='saving delivery state'
  return true
 }
 const read=async path=>JSON.parse(await readFile(path,'utf8'))
 const record=await read('push-state.json')
 const now=Date.now(),phone=hash(publicKey)
 const seen=record.phone===phone?Object.fromEntries(Object.entries(record.seen).filter(([,v])=>now-v<7*86400000)):{}
 const save=()=>writeFile('push-state.json',JSON.stringify({phone,seen},null,2)+'\n')
 if(record.phone!==phone){
  if(!await send({title:'USMAN GOLD · Connected',body:'Web Push test · Paper alerts enabled. No order placed.',tag:'gold-test',until:now+600000}))return
  await save()
 }
 const items=events(await read('signals.json'),(await read('data.json')).paper||[],Date.now(),seen)
 for(const {keys,payload} of items){
  if(await send(payload)){for(const k of keys)seen[k]=now;await save()}
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run().catch(e=>{
 let reason='unclassified'
 try{const value=JSON.parse(e.body).reason;if(/^[A-Za-z]{3,40}$/.test(value))reason=value}catch{}
 console.error('Push unavailable.',reason)
 console.error('Push unavailable. Check GOLD_PUSH and subscription.',stage,Number(e.statusCode)||'No HTTP status')
 process.exitCode=1
})
