const get=id=>document.getElementById(id),notice=t=>get('pushStatus').textContent=t
const key='usman-gold-pair-v1'
const enc=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
let reg
function controls(paired){
 get('pair').hidden=paired
 get('steps').hidden=!paired
 get('off').hidden=!paired
}
async function init(){
 if(/iPhone|iPad|iPod/.test(navigator.userAgent)&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches){
  notice('In Safari, tap Share → Add to Home Screen. Open Gold from that icon to enable alerts.');return
 }
 if(!('serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window)){
  notice('Use a browser with push support. On iPhone, open Gold from the Home Screen.');return
 }
 await navigator.serviceWorker.register('./sw.js',{scope:'./'})
 reg=await navigator.serviceWorker.ready
 const sub=await reg.pushManager.getSubscription(),saved=JSON.parse(localStorage.getItem(key)||'null')
 if(sub&&saved?.subscription.endpoint===sub.endpoint){
  controls(true)
  notice('Phone subscribed · complete pairing below if you have not received the server test.')
 }else{
  controls(false)
  notice(Notification.permission==='denied'?'Allow notifications for Gold in device settings first.':'Ready to pair this device.')
 }
}
get('pair').onclick=async()=>{
 get('pair').disabled=true
 try{
  if(await Notification.requestPermission()!=='granted'){notice('Permission required. Check Gold in notification settings.');return}
  const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  const raw=await crypto.subtle.exportKey('raw',keys.publicKey)
  const {d}=await crypto.subtle.exportKey('jwk',keys.privateKey)
  const prior=await reg.pushManager.getSubscription()
  if(prior)await prior.unsubscribe()
  const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:new Uint8Array(raw)})
  localStorage.setItem(key,JSON.stringify({subscription:sub.toJSON(),publicKey:enc(raw),privateKey:d}))
  controls(true);notice('Phone subscribed · save the private setup value in GitHub to finish.')
 }catch{notice('Could not subscribe. Check permissions and reopen the Home Screen app.')}
 finally{get('pair').disabled=false}
}
get('copyPush').onclick=async()=>{
 try{
  const saved=localStorage.getItem(key)
  if(!saved)throw Error()
  await navigator.clipboard.writeText(saved)
  notice('Copied privately. Paste only into the GitHub secret field.')
 }catch{notice('Clipboard unavailable. Reopen the Home Screen app and allow copying.')}
}
get('off').onclick=async()=>{
 try{
  const sub=await reg.pushManager.getSubscription()
  if(sub&&!await sub.unsubscribe())throw Error()
  localStorage.removeItem(key);controls(false);notice('Unsubscribed. Remove GOLD_PUSH from GitHub as well.')
 }catch{notice('Unable to unsubscribe. Turn off Gold notifications in Settings.')}
}
init().catch(()=>notice('Push unavailable. Reopen the app with an internet connection.'))
