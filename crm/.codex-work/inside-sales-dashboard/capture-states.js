'use strict';
// Short state capture run using a disposable fictional database and the real dashboard/queue UI.
const tb = require('../../test/_bootstrap');
tb.setup({ name:'inside-sales-dashboard-states', isolate:true });
const jwt = require('../../node_modules/jsonwebtoken');
const { seedThreePanel, DAY } = require('../../test/_three-panel-seed');
const { open, sleep } = require('../../scripts/agent/cdp');
const path = require('node:path');

async function main(){
  const {db,users}=tb.initIsolatedDb();
  if(db.stageMigrationsPromise)await db.stageMigrationsPromise;
  const server=await tb.startTestServer({env:{SMTP_HOST:'',WA_ACCESS_TOKEN:''}});
  const fixture=seedThreePanel(db,users); const now=Date.now();
  const coverage=require('../../services/sales-engineer-coverage');coverage.ensureSchema();
  db.prepare('INSERT OR IGNORE INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,?,?)').run(fixture.SE,'Karnataka','Bengaluru',0,now);
  db.prepare('INSERT OR IGNORE INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,?,?)').run(fixture.SE,'*',now);
  const engineerDay=new Date(Date.now()+19800000).toISOString().slice(0,10);
  db.prepare(`INSERT INTO attendance (user_id,work_date,check_in_at,status,created_at,breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id,work_date) DO UPDATE SET status='checked_in',check_out_at=NULL`).run(fixture.SE,engineerDay,now,now);
  // ENQ-S1 is deliberately two days old, still unassigned, and first-contact overdue.
  db.prepare("UPDATE leads SET created_at=?, status='new', owner_id=NULL, sla_deadline=?, sla_breached=1 WHERE id='ENQ-S1'").run(now-2*DAY,now-3600000);
  const user=db.prepare('SELECT * FROM users WHERE id=?').get(fixture.IS);
  const token=jwt.sign({id:user.id,name:user.name,email:user.email,role:user.role,tier:user.tier,access_scope:user.access_scope,state:user.state,branch:user.branch,mfa_verified:true},require('../../middleware/auth').SECRET,{expiresIn:'1h'});
  const b=await open({width:1440,height:900}); const exceptions=[];
  b.on(m=>{if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
  await b.cdp('Network.setCookie',{url:server.baseUrl,name:'tp_token',value:token,httpOnly:true,sameSite:'Lax'});
  await b.goto(`${server.baseUrl}/`);
  await b.ev("fetch('/api/attendance/status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'Active'})}).then(r=>r.status)");
  for(let i=0;i<50;i++){if(await b.ev('typeof initialLoadComplete!=="undefined"&&initialLoadComplete===true'))break;await sleep(200);}
  await b.ev(`(() => { const q=document.querySelector('button[data-a="0"]'); if(q&&q.offsetParent)q.click(); })()`);
  const nav=async()=>{await b.ev(`(() => { const e=document.querySelector('#shdNav [data-shd-view="isp>dashboard"]'); if(!e)throw new Error('Dashboard navigation missing');e.click();return true; })()`);await wait("!!document.querySelector('#tpIsp .is-page-head')");await sleep(500);};
  const wait=async(expr)=>{for(let i=0;i<60;i++){if(await b.ev(expr))return;await sleep(200);}throw new Error(`Timed out: ${expr}`);};
  const shot=async(name)=>{await b.screenshot(path.join('C:/Users/91944/tp_crm/tp_crm/docs/evidence/inside-sales-dashboard-final-2026-12-13',name),{full:true});console.log(`Saved ${name}`);};
  const setFilters=async({from,to,source,state,city,product,status})=>{
    await nav();
    await b.ev(`(() => { const f=document.querySelector('#tpIsp [data-ff]'); if(!f)throw new Error('Filter form missing'); const set=(k,v)=>{const e=f.elements[k];if(e)e.value=v||'';}; set('from',${JSON.stringify(from)});set('to',${JSON.stringify(to)});set('source',${JSON.stringify(source)});set('state',${JSON.stringify(state)});set('city','');set('product','');set('owner_id','');set('status',${JSON.stringify(status)});f.requestSubmit();return true;})()`);
    await sleep(700);await wait("!!document.querySelector('#tpIsp .is-page-head')");
    if(city||product){
      const opts=await b.ev(`(() => { const f=document.querySelector('#tpIsp [data-ff]'); const vals=k=>[...f.elements[k].options].map(o=>o.value).filter(Boolean); return {cities:vals('city'),products:vals('product')}; })()`);
      const cv=city?opts.cities.find(x=>x.toLowerCase().includes(String(city).toLowerCase().slice(0,4))):'';
      const pv=product?opts.products.find(x=>x.toLowerCase().includes(String(product).toLowerCase())):'';
      if(city&&!cv)throw new Error(`City option not found: ${JSON.stringify(opts.cities)}`);
      if(product&&!pv)throw new Error(`Product option not found: ${JSON.stringify(opts.products)}`);
      await b.ev(`(() => { const f=document.querySelector('#tpIsp [data-ff]');f.elements.city.value=${JSON.stringify(cv||'')};f.elements.product.value=${JSON.stringify(pv||'')};f.requestSubmit();return true; })()`);
      await sleep(700);await wait("!!document.querySelector('#tpIsp .is-page-head')");
    }
    await sleep(350);
  };
  const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
  await setFilters({from:today,to:today});
  const oldCounts=await b.ev(`({total:document.querySelector('[data-card="total"] .is-kpi-copy b')?.textContent,unassigned:document.querySelector('[data-is-q="unassigned"] .is-ex-copy b')?.textContent,overdue:document.querySelector('[data-is-q="overdue"] .is-ex-copy b')?.textContent})`);
  await shot('inside-sales-older-unresolved-1440.png'); console.log('Old pending after today filter:',JSON.stringify(oldCounts));

  const from7=new Date(Date.parse(`${today}T00:00:00Z`)-6*DAY).toISOString().slice(0,10);
  await setFilters({from:from7,to:today,source:'Website',state:'Karnataka',city:'Bengaluru',product:'VFFS',status:'new'});
  const combined=await b.ev(`({source:document.querySelector('#tpIsp [name="source"]')?.value,state:document.querySelector('#tpIsp [name="state"]')?.value,city:document.querySelector('#tpIsp [name="city"]')?.value,product:document.querySelector('#tpIsp [name="product"]')?.value,status:document.querySelector('#tpIsp [name="status"]')?.value,total:document.querySelector('[data-card="total"] .is-kpi-copy b')?.textContent})`);
  await shot('inside-sales-combined-filters-1440.png'); console.log('Combined filters:',JSON.stringify(combined));

  await setFilters({from:today,to:today});
  await b.ev(`(() => { const e=document.querySelector('#tpIsp [data-is-q="unassigned"]'); if(!e)throw new Error('Unassigned card missing');e.click();return true; })()`);
  await wait("!!document.querySelector('#deskTitle')&&document.querySelector('#deskTitle').textContent.trim().length>0");await sleep(800);
  const queue=await b.ev(`({title:document.querySelector('#deskTitle')?.textContent.trim(),mentionsOld:document.querySelector('#view-enquiries')?.textContent.includes('ENQ-S1'),rows:document.querySelectorAll('#deskMain tbody tr').length})`);
  await shot('inside-sales-exception-card-clicked-1440.png'); console.log('Opened exception queue:',JSON.stringify(queue));

  const assignment=await b.ev(`fetch('/api/leads/ENQ-S1/assign',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({owner_id:${Number(fixture.SE)},reason:'Assign for prompt Sales Engineer follow-up'})}).then(async r=>({status:r.status,data:await r.json()}))`);
  console.log('Exception resolution assignment API:',JSON.stringify(assignment));
  if(assignment.status!==200)throw new Error('Could not resolve unassigned exception through the guarded assign action');
  await nav();await setFilters({from:today,to:today});
  const resolved=await b.ev(`({unassigned:document.querySelector('#tpIsp [data-is-q="unassigned"] .is-ex-copy b')?.textContent,overdue:document.querySelector('#tpIsp [data-is-q="overdue"] .is-ex-copy b')?.textContent})`);
  await shot('inside-sales-exception-resolved-1440.png'); console.log('Queue after assignment:',JSON.stringify(resolved));

  const sources=await b.ev("[...document.querySelector('#tpIsp [name=source]').options].map(o=>o.value).filter(v=>/service complaint/i.test(v))");
  if(!sources.length)throw new Error('No Service complaint source option for zero-sales-enquiry result');
  await setFilters({from:today,to:today,source:sources[0]});
  const zero=await b.ev(`({periodTotal:document.querySelector('[data-card="total"] .is-kpi-copy b')?.textContent,today:document.querySelector('[data-card="today"] .is-kpi-copy b')?.textContent,unassigned:document.querySelector('#tpIsp [data-is-q="unassigned"] .is-ex-copy b')?.textContent,source:document.querySelector('#tpIsp [name=source]')?.value})`);
  await shot('inside-sales-zero-enquiries-1440.png'); console.log('Zero sales enquiry state:',JSON.stringify(zero));
  console.log('Browser exceptions:',exceptions.length?exceptions.join(' | '):'none');
  b.close();await server.stop();db.close();
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1;});
