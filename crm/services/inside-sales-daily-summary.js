'use strict';

// Batch 4 (10 Dec 2026): configured, idempotent Inside Sales daily summaries with per-recipient delivery history.
const db=require('../db');
const IST=19800000,DAY=86400000;
const DEFAULT={enabled:false,time:'09:00',recipient_ids:[],channels:['in_app']};
const ALLOWED_CHANNELS=new Set(['in_app','email','whatsapp']);
const ALLOWED_RECIPIENT_TIERS=new Set(['super_admin','crm_admin','inside_sales','state_head','sales_manager']);
function ensureSchema(){db.exec(`CREATE TABLE IF NOT EXISTS inside_sales_daily_summary_runs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, summary_date TEXT NOT NULL, recipient_id INTEGER NOT NULL, channel TEXT NOT NULL,
  status TEXT NOT NULL, trigger_at INTEGER NOT NULL, delivered_at INTEGER, failure_detail TEXT, figures_json TEXT,
  UNIQUE(summary_date,recipient_id,channel))`);}
function getConfig(){const row=db.prepare("SELECT value FROM app_settings WHERE key='inside_sales_daily_summary_config'").get();let c={};try{c=JSON.parse(row?.value||'{}')}catch(_){}return{...DEFAULT,...c,recipient_ids:Array.isArray(c.recipient_ids)?c.recipient_ids.map(Number):[],channels:Array.isArray(c.channels)?c.channels:['in_app']};}
function recipientOptions(){return db.prepare("SELECT id,name,email,tier,state FROM users WHERE is_active=1 AND (tier IN ('super_admin','crm_admin','inside_sales','state_head','sales_manager') OR role='admin') ORDER BY name").all();}
function validate(input){if(!input||typeof input!=='object')return'Provide summary settings.';if(typeof input.enabled!=='boolean')return'Choose whether the daily summary is enabled.';if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(input.time||'')))return'Enter a delivery time in 24-hour format.';if(!Array.isArray(input.recipient_ids)||input.recipient_ids.length>100)return'Choose one or more authorised recipients.';if(input.enabled&&!input.recipient_ids.length)return'Add at least one recipient before enabling the summary.';if(!Array.isArray(input.channels)||!input.channels.length||input.channels.some(x=>!ALLOWED_CHANNELS.has(x)))return'Choose a supported delivery channel.';const ids=[...new Set(input.recipient_ids.map(Number))];if(ids.some(x=>!Number.isInteger(x)||x<1))return'One or more recipients are invalid.';if(ids.length){const us=db.prepare(`SELECT id,tier,role,is_active,email,business_mobile_number FROM users WHERE id IN (${ids.map(()=>'?').join(',')})`).all(...ids);if(us.length!==ids.length||us.some(u=>!u.is_active||!ALLOWED_RECIPIENT_TIERS.has(u.tier)&&u.role!=='admin'))return'Recipients must be active authorised CRM managers or Inside Sales users.';}return null;}
function saveConfig(input,actorId){const error=validate(input);if(error)return{status:400,error};const old=getConfig();const value={enabled:input.enabled,time:String(input.time),recipient_ids:[...new Set(input.recipient_ids.map(Number))],channels:[...new Set(input.channels)]};db.prepare(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES('inside_sales_daily_summary_config',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`).run(JSON.stringify(value),actorId,Date.now());require('../routes/audit-log').audit(actorId,'inside_sales_daily_summary_config_changed','app_settings','inside_sales_daily_summary_config',{previous:old,new:value});return{status:200,config:value};}
function istDate(now){return new Date(now+IST).toISOString().slice(0,10);}
function visibleRows(user){return require('../routes/leads').readVisibleLeads(user, 'rowid');}
function build(user,now=Date.now()){
  const yesterday=istDate(now-DAY),a=Date.parse(`${yesterday}T00:00:00Z`)-IST,b=a+DAY-1;
  const leads=visibleRows(user),ids=new Set(leads.map(x=>String(x.id))),open=l=>!['won','lost'].includes(String(l.status||'').toLowerCase());
  const assigned=db.prepare('SELECT h.lead_id,h.method,h.created_at FROM assignment_history h').all().filter(h=>ids.has(String(h.lead_id))&&Number(h.created_at)>=a&&Number(h.created_at)<=b);
  const failures=require('./enquiry-capture-failures').list({status:'all',limit:5000}).filter(x=>['pending','failed','retrying'].includes(x.status)&&(!x.payload?.state||require('../routes/leads').isLeadVisible({state:x.payload.state||x.payload.customer_state||x.payload.region,branch:x.payload.branch,branch_id:x.payload.branch_id,owner_id:null},user)));
  require('./inside-sales-corrections').ensureSchema();require('./lead-duplicates').ensureSchema();
  const dups=require('./lead-duplicates').listFlags(user,require('../routes/leads').isLeadVisible,{status:'open'});
  const loc=require('./inside-sales-corrections').listLocationQueue(user,{status:'pending'}).items;
  const complaints=db.prepare('SELECT * FROM service_complaints').all().filter(x=>require('../routes/leads').isLeadVisible({state:x.state,city:x.city,branch:x.branch,branch_id:x.branch_id,owner_id:x.owner_id},user));
  let amc=[];try{require('../routes/amc').ensureAmcRequests();amc=db.prepare('SELECT * FROM amc_requests').all().filter(x=>ids.has(String(x.lead_id)));}catch(_){}
  const inRange=leads.filter(x=>Number(x.created_at)>=a&&Number(x.created_at)<=b);
  const auto=assigned.filter(x=>String(x.method).toLowerCase()!=='manual').length;
  // 23 Dec 2026 (DEF-IS-20): the shared overdue and waiting rules, so the summary matches the desk, dashboard and Reports.
  const isOverdue=require('./lead-first-contact-sla').overdueRule(now);
  const overdue=leads.filter(x=>open(x)&&isOverdue(x)).length;
  const figures={date:yesterday,new_enquiries:inRange.length,automatically_assigned:auto,unassigned:leads.filter(require('./inside-sales-analytics').waitingForAssignment).length,overdue_first_contacts:overdue,failed_captures:failures.length,pending_location_verification:loc.length,possible_duplicates:dups.length,service_complaints:complaints.filter(x=>Number(x.created_at)>=a&&Number(x.created_at)<=b).length,amc_requests:amc.filter(x=>Number(x.created_at)>=a&&Number(x.created_at)<=b).length};
  const text=`Inside Sales daily summary — ${yesterday}\nNew enquiries received: ${figures.new_enquiries}\nAutomatically assigned: ${figures.automatically_assigned}\nWaiting for assignment: ${figures.unassigned}\nFirst contacts overdue: ${figures.overdue_first_contacts}\nFailed captures waiting: ${figures.failed_captures}\nLocations needing verification: ${figures.pending_location_verification}\nPossible duplicates awaiting review: ${figures.possible_duplicates}\nService complaints received: ${figures.service_complaints}\nAMC requests received: ${figures.amc_requests}`;
  return{date:yesterday,title:`Inside Sales daily summary — ${yesterday}`,text,figures};
}
async function deliver(channel,user,summary){
  if(channel==='in_app'){const ok=require('../routes/notifications').insertNotification('daily_brief',0,{entity_id:`inside_sales_daily:${summary.date}:${user.id}`,user_id:user.id,title:summary.title,message:summary.text});return ok?{status:'sent'}:{status:'suppressed',failure:'The CRM notification was disabled or already exists.'};}
  if(channel==='email'){if(!user.email)return{status:'failed',failure:'Recipient has no email address.'};const r=await require('./notify').sendEmail({to:user.email,subject:summary.title,text:summary.text});return r.sent?{status:'sent'}:{status:r.error?'failed':'not_configured',failure:r.error||'Email provider is not configured; message was not sent.'};}
  if(channel==='whatsapp'){if(!user.business_mobile_number)return{status:'failed',failure:'Recipient has no business mobile number.'};const r=await require('./notify').sendWhatsApp({to:user.business_mobile_number,message:summary.text});return r.sent?{status:'sent'}:{status:r.error?'failed':'not_configured',failure:r.error||'WhatsApp provider is not configured; message was not sent.'};}
  return{status:'failed',failure:'Unsupported delivery channel.'};
}
async function run(now=Date.now()){
  ensureSchema();const cfg=getConfig();if(!cfg.enabled)return{sent:0,skipped:'disabled'};
  const hm=new Date(now+IST).toISOString().slice(11,16);if(hm<cfg.time)return{sent:0,skipped:'not_due'};
  const summaryDate=istDate(now-DAY);let sent=0,failed=0,skipped=0;
  const recipients=db.prepare(`SELECT id,name,email,business_mobile_number,tier,role,state,branch,branch_id,access_scope FROM users WHERE is_active=1 AND id IN (${cfg.recipient_ids.map(()=>'?').join(',')||'NULL'})`).all(...cfg.recipient_ids);
  for(const user of recipients){const summary=build(user,now);for(const channel of cfg.channels){const reserve=db.prepare("INSERT OR IGNORE INTO inside_sales_daily_summary_runs(summary_date,recipient_id,channel,status,trigger_at,figures_json) VALUES(?,?,?,'sending',?,?)").run(summaryDate,user.id,channel,now,JSON.stringify(summary.figures));if(!reserve.changes){skipped++;continue;}let result;try{result=await deliver(channel,user,summary);}catch(e){result={status:'failed',failure:String(e.message||e).slice(0,500)};}db.prepare('UPDATE inside_sales_daily_summary_runs SET status=?,delivered_at=?,failure_detail=? WHERE id=?').run(result.status,Date.now(),result.failure||null,reserve.lastInsertRowid);if(result.status==='sent')sent++;else if(result.status==='failed'||result.status==='not_configured')failed++;else skipped++;}}
  return{sent,failed,skipped,date:summaryDate};
}
function history(limit=100){ensureSchema();return db.prepare('SELECT r.*,u.name AS recipient_name FROM inside_sales_daily_summary_runs r LEFT JOIN users u ON u.id=r.recipient_id ORDER BY trigger_at DESC LIMIT ?').all(Math.min(500,Math.max(1,Number(limit)||100)));}
module.exports={DEFAULT,ensureSchema,getConfig,recipientOptions,saveConfig,build,run,history,validate};
