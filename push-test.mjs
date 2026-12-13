import {events} from './notify.mjs'
import assert from 'node:assert/strict'
const n=Date.now(),p={id:'a',strategyId:'S2',strategy:'Liquidity Sweep',s:1,entry:100,sl:90,tp:120,expiry:n+3600000}
const feed={quoteUTC:new Date(n).toISOString(),active:[p,{...p,id:'b',strategyId:'S4',strategy:'Asian Range'}],bid:102,ask:102.3,expiry:p.expiry}
const result=events(feed,[],n,{})
assert.equal(result.length,1)
assert.equal(result[0].keys.length,2)
assert.equal(events(feed,[],n,Object.fromEntries(result[0].keys.map(k=>[k,n]))).length,0)
for(const x of [{bid:100},{ask:105},{block:'stale'},{expiry:n},{quoteUTC:new Date(n-910000).toISOString()},{quoteUTC:new Date(n+1).toISOString()}])assert.equal(events({...feed,...x},[],n,{}).length,0)
for(const state of ['Open','Cancelled','TP','SL','Time exit','Ambiguous','Expired'])assert.equal(events({},[{...p,state,filled:n,closed:n}],n,{}).length,1)
console.log('Web push filters passed')
