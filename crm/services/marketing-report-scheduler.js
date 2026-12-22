'use strict';

// Marketing scheduled reports (5 Dec 2026): generate role-scoped PDF, Excel, or CSV reports on a weekly/monthly
// cadence, keep a downloadable in-app copy, and email only the report owner's own CRM email when enabled.
const db=require('../db');
const workplan=require('./marketing-workplan');
const {audit}=require('../routes/audit-log');

const IST=5.5*60*60*1000;
const FORMATS=new Set(['pdf','xlsx','csv']);
const FREQUENCIES=new Set(['weekly','monthly']);
const fail=(status,message)=>{const e=new Error(message);e.status=status;throw e;};
const text=(v,max=500)=>String(v==null?'':v).trim().slice(0,max);
function boolValue(v,label,defaultValue=false){if(v==null)return defaultValue;if(v===true||v===1||v==='1')return true;if(v===false||v===0||v==='0')return false;fail(400,`${label} must be on or off`);}

function ensureSchema(){
  workplan.ensureSchema();
  db.exec(`
    CREATE TABLE IF NOT EXISTS marketing_report_schedules (
      id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, frequency TEXT NOT NULL,
      run_day INTEGER NOT NULL, format TEXT NOT NULL, email_enabled INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1, next_run_at INTEGER NOT NULL, last_run_at INTEGER,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      FOREIGN KEY(owner_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_marketing_report_due ON marketing_report_schedules(active,next_run_at);
    CREATE TABLE IF NOT EXISTS marketing_report_runs (
      id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL, scheduled_for INTEGER NOT NULL,
      started_at INTEGER NOT NULL, completed_at INTEGER, status TEXT NOT NULL,
      delivery_status TEXT NOT NULL DEFAULT 'not_requested', file_name TEXT, mime_type TEXT,
      artifact BLOB, error TEXT, UNIQUE(schedule_id,scheduled_for),
      FOREIGN KEY(schedule_id) REFERENCES marketing_report_schedules(id)
    );
    CREATE INDEX IF NOT EXISTS idx_marketing_report_run_schedule ON marketing_report_runs(schedule_id,started_at DESC);
  `);
}
function actor(user){
  ensureSchema();
  if(!user||!require('./rbac-discount-engine').checkModulePermission(user,'digital_marketing','V')) fail(403,'You do not have access to Marketing reports');
  return db.prepare('SELECT * FROM users WHERE id=? AND is_active=1').get(Number(user.id));
}
function ownedSchedule(user,id){
  const row=db.prepare('SELECT * FROM marketing_report_schedules WHERE id=? AND owner_id=?').get(String(id||''),Number(user.id));
  if(!row) fail(404,'Report schedule not found');
  return row;
}
function nextRun(frequency,runDay,from=Date.now()){
  const local=new Date(Number(from)+IST);
  let y=local.getUTCFullYear(),m=local.getUTCMonth(),d=local.getUTCDate();
  if(frequency==='weekly'){
    const current=new Date(Date.UTC(y,m,d)).getUTCDay();
    let add=(Number(runDay)-current+7)%7;
    let candidate=Date.UTC(y,m,d+add,3,30)-IST;
    if(candidate<=Number(from)){add+=7;candidate=Date.UTC(y,m,d+add,3,30)-IST;}
    return candidate;
  }
  let candidate=Date.UTC(y,m,Number(runDay),3,30)-IST;
  if(candidate<=Number(from)) candidate=Date.UTC(y,m+1,Number(runDay),3,30)-IST;
  return candidate;
}
function list(user){
  actor(user);
  const schedules=db.prepare('SELECT * FROM marketing_report_schedules WHERE owner_id=? ORDER BY created_at DESC').all(user.id);
  return schedules.map(s=>({...s,email_enabled:!!s.email_enabled,active:!!s.active,
    runs:db.prepare('SELECT id,scheduled_for,started_at,completed_at,status,delivery_status,file_name,mime_type,error FROM marketing_report_runs WHERE schedule_id=? ORDER BY started_at DESC LIMIT 10').all(s.id)}));
}
function create(user,body={}){
  const owner=actor(user);
  if(!require('./rbac-discount-engine').checkModulePermission(user,'digital_marketing','C')) fail(403,'You cannot schedule Marketing reports');
  const frequency=text(body.frequency,20),format=text(body.format,10);
  if(!FREQUENCIES.has(frequency)||!FORMATS.has(format)) fail(400,'Choose weekly or monthly and PDF, Excel, or CSV');
  const runDay=Number(body.run_day);
  if(frequency==='weekly'&&(!Number.isInteger(runDay)||runDay<0||runDay>6)) fail(400,'Choose a valid weekday');
  if(frequency==='monthly'&&(!Number.isInteger(runDay)||runDay<1||runDay>28)) fail(400,'Choose a day from 1 to 28');
  const emailEnabled=boolValue(body.email_enabled,'Email delivery');
  if(emailEnabled&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(owner.email||''))) fail(400,'Add a valid email to your CRM account before enabling delivery');
  const now=Date.now(),id=db.nextSequentialId('marketing_report_schedules','MRS-');
  db.prepare('INSERT INTO marketing_report_schedules (id,owner_id,frequency,run_day,format,email_enabled,active,next_run_at,created_at,updated_at) VALUES (?,?,?,?,?,?,1,?,?,?)').run(id,owner.id,frequency,runDay,format,emailEnabled?1:0,nextRun(frequency,runDay,now),now,now);
  audit(owner.id,'marketing_report_schedule_created','marketing_report_schedule',id,{frequency,run_day:runDay,format,email_enabled:emailEnabled});
  return {id,frequency,run_day:runDay,format,email_enabled:emailEnabled,active:true,next_run_at:db.prepare('SELECT next_run_at FROM marketing_report_schedules WHERE id=?').get(id).next_run_at};
}
function update(user,id,body={}){
  const owner=actor(user),old=ownedSchedule(owner,id);
  if(!require('./rbac-discount-engine').checkModulePermission(user,'digital_marketing','E')) fail(403,'You cannot change this report schedule');
  const active=boolValue(body.active,'Schedule status',!!old.active);
  const emailEnabled=boolValue(body.email_enabled,'Email delivery',!!old.email_enabled);
  if(emailEnabled&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(owner.email||''))) fail(400,'Add a valid email to your CRM account before enabling delivery');
  const now=Date.now();
  db.prepare('UPDATE marketing_report_schedules SET active=?,email_enabled=?,next_run_at=?,updated_at=? WHERE id=?').run(active?1:0,emailEnabled?1:0,active?(old.active?old.next_run_at:nextRun(old.frequency,old.run_day,now)):old.next_run_at,now,old.id);
  audit(owner.id,'marketing_report_schedule_updated','marketing_report_schedule',old.id,{active,email_enabled:emailEnabled});
  return {id:old.id,active,email_enabled:emailEnabled};
}
function csvCell(v){return `"${String(v==null?'':typeof v==='object'?JSON.stringify(v):v).replace(/"/g,'""')}"`;}
function csvReport(report){
  const financial=!!report.financial;
  const sections=[['CHANNELS',['Channel','Work items','Completed','Impressions','Clicks','Manual leads','Conversions',...(financial?['Spend']:[]),'Platform metrics'],report.channels.map(x=>[x.channel,x.work,x.done,x.impressions,x.clicks,x.leads,x.conversions,...(financial?[x.spend]:[]),x.custom_metrics])],
    ['PLANS',['Plan','Enquiries','Qualified','Quotations','Confirmed orders','Lead target',...(financial?['Lead target percent','Revenue target','Spend','Confirmed revenue','ROI','ROAS']:[])],report.plans.map(x=>[x.title,x.leads,x.qualified,x.quotations,x.confirmed_orders,x.lead_target,...(financial?[x.lead_target_pct,x.revenue_target,x.spend,x.revenue,x.roi,x.roas]:[])])],
    ['CAMPAIGNS',['Campaign','Channel','Status','Enquiries','Qualified','Quotations','Confirmed orders',...(financial?['Spend','Revenue','ROI','ROAS']:[])],report.campaigns.map(x=>[x.title,x.channel,x.status,x.leads,x.qualified,x.quotations,x.confirmed_orders,...(financial?[x.spent,x.won_value,x.roi,x.roas]:[])])],
    ['CONTENT',['Planned','Published','On time','Approval turnaround hours'],[[report.content_metrics.planned,report.content_metrics.published,report.content_metrics.on_time,report.content_metrics.approval_turnaround_hours]]]];
  return `TECHNOPAC CRM DIGITAL MARKETING REPORT\r\n\r\n${sections.map(([title,headers,rows])=>`${title}\r\n${headers.map(csvCell).join(',')}\r\n${rows.map(r=>r.map(csvCell).join(',')).join('\r\n')}`).join('\r\n\r\n')}`;
}
function excelReport(report){
  const XLSX=require('xlsx'),wb=XLSX.utils.book_new();
  const add=(name,headers,rows)=>XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([headers,...rows]),name);
  const financial=!!report.financial;
  add('Channels',['Channel','Work items','Completed','Impressions','Clicks','Manual leads','Conversions',...(financial?['Spend']:[]),'Platform metrics'],report.channels.map(x=>[x.channel,x.work,x.done,x.impressions,x.clicks,x.leads,x.conversions,...(financial?[x.spend]:[]),JSON.stringify(x.custom_metrics||{})]));
  add('Plans',['Plan','Enquiries','Qualified','Quotations','Confirmed orders','Lead target',...(financial?['Lead target %','Revenue target','Spend','Confirmed revenue','ROI %','ROAS']:[])],report.plans.map(x=>[x.title,x.leads,x.qualified,x.quotations,x.confirmed_orders,x.lead_target,...(financial?[x.lead_target_pct,x.revenue_target,x.spend,x.revenue,x.roi,x.roas]:[])]));
  add('Campaigns',['Campaign','Channel','Status','Enquiries','Qualified','Quotations','Confirmed orders',...(financial?['Spend','Revenue','ROI %','ROAS']:[])],report.campaigns.map(x=>[x.title,x.channel,x.status,x.leads,x.qualified,x.quotations,x.confirmed_orders,...(financial?[x.spent,x.won_value,x.roi,x.roas]:[])]));
  add('Content',['Planned','Published','On time','Approval turnaround hours'],[[report.content_metrics.planned,report.content_metrics.published,report.content_metrics.on_time,report.content_metrics.approval_turnaround_hours]]);
  return XLSX.write(wb,{type:'buffer',bookType:'xlsx'});
}
function pdfReport(report,title){
  const PDFDocument=require('pdfkit');
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margin:42,info:{Title:title,Author:'TECHNOPAC CRM'}}),parts=[];
    doc.on('data',x=>parts.push(x));doc.on('error',reject);doc.on('end',()=>resolve(Buffer.concat(parts)));
    doc.fontSize(18).fillColor('#12335b').text('TECHNOPAC CRM - DIGITAL MARKETING REPORT');doc.moveDown(.3).fontSize(10).fillColor('#475569').text(`${title} | Generated ${new Date().toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}`);doc.moveDown();
    const section=(label,rows)=>{doc.moveDown(.5).fontSize(13).fillColor('#12335b').text(label);doc.moveDown(.2).fontSize(9).fillColor('#0f172a');for(const row of rows){if(doc.y>735)doc.addPage();doc.text(row,{width:510});}};
    section('Channel performance',report.channels.map(x=>`${x.channel}: ${x.work} tasks, ${x.done} complete, ${x.leads} manually reported leads, ${x.impressions} impressions${report.financial?`, spend ${x.spend}`:''}. ${Object.entries(x.custom_metrics||{}).map(([,v])=>`${v.label}: ${v.value}`).join('; ')}`));
    section('Plan attribution',report.plans.map(x=>`${x.title}: ${x.leads} enquiries, ${x.qualified} qualified, ${x.quotations} quotations, ${x.confirmed_orders} confirmed orders${!report.financial?'':`, revenue ${x.revenue}, spend ${x.spend}, ROI ${x.roi==null?'n/a':`${x.roi}%`}, ROAS ${x.roas==null?'n/a':`${x.roas}x`}`}.`));
    section('Campaign contribution',report.campaigns.map(x=>`${x.title||x.id} (${x.channel}): ${x.leads} enquiries, ${x.qualified} qualified, ${x.quotations} quotations, ${x.confirmed_orders} confirmed orders${!report.financial?'':`, spend ${x.spent}, confirmed revenue ${x.won_value}`}.`));
    const c=report.content_metrics||{};section('Content delivery',[`Planned ${c.planned}; published ${c.published}; on time ${c.on_time}; average approval turnaround ${c.approval_turnaround_hours==null?'no data':`${c.approval_turnaround_hours} hours`}.`]);
    doc.end();
  });
}
async function artifactFor(user,schedule,now){
  const report=workplan.reports(user),date=new Date(now).toISOString().slice(0,10),title=`Digital Marketing Report - ${date}`;
  if(schedule.format==='csv')return {buffer:Buffer.from(`\uFEFF${csvReport(report)}`,'utf8'),mime:'text/csv; charset=utf-8',extension:'csv',title};
  if(schedule.format==='xlsx')return {buffer:excelReport(report),mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',extension:'xlsx',title};
  return {buffer:await pdfReport(report,title),mime:'application/pdf',extension:'pdf',title};
}
async function runOne(schedule,now=Date.now(),force=false){
  const owner=db.prepare('SELECT * FROM users WHERE id=? AND is_active=1').get(schedule.owner_id);
  if(!owner)fail(409,'Schedule owner is inactive or unavailable');
  // 5 Dec 2026 (owner decision 1): automatic delivery needs the "Scheduled Report Delivery" right; without it the schedule
  // pauses (nothing is generated or sent) and the owner is told. E-mailing the file is a download, so it also needs Export.
  const rbac=require('./rbac-discount-engine');
  if(!rbac.checkModulePermission(owner,'scheduled_reports','C')){
    db.prepare('UPDATE marketing_report_schedules SET active=0,updated_at=? WHERE id=?').run(Date.now(),schedule.id);
    audit(owner.id,'marketing_report_schedule_paused','marketing_report_schedule',schedule.id,{reason:'no_scheduled_reports_right'});
    try{require('../routes/notifications').insertNotification('order_event',0,{entity_id:`marketing-report-paused:${schedule.id}`,user_id:owner.id,lead_id:null,due_at:null,title:'Scheduled report paused',message:'Your automatic marketing report was paused because your role no longer has the Scheduled Report Delivery right. Ask the Super Admin.'});}catch(_){/* bell optional */}
    return {skipped:true,schedule_id:schedule.id,reason:'Scheduled Report Delivery right missing - schedule paused'};
  }
  const mayExport=require('../middleware/auth').canExport({...owner,export_allowed_raw:owner.export_allowed==null?null:Number(owner.export_allowed)},'digital_marketing');
  const when=force?Number(now):Number(schedule.next_run_at);
  const exists=db.prepare('SELECT id FROM marketing_report_runs WHERE schedule_id=? AND scheduled_for=?').get(schedule.id,when);
  if(exists)return {skipped:true,run_id:exists.id,reason:'This scheduled occurrence was already processed'};
  const id=db.nextSequentialId('marketing_report_runs','MRR-'),started=Date.now();
  db.prepare("INSERT INTO marketing_report_runs (id,schedule_id,scheduled_for,started_at,status) VALUES (?,?,?,?,'generating')").run(id,schedule.id,when,started);
  try{
    const artifact=await artifactFor(owner,schedule,now),filename=`technopac-marketing-${new Date(now).toISOString().slice(0,10)}.${artifact.extension}`;
    db.prepare("UPDATE marketing_report_runs SET status='generated',file_name=?,mime_type=?,artifact=? WHERE id=?").run(filename,artifact.mime,artifact.buffer,id);
    let delivery='not_requested';
    if(schedule.email_enabled&&!mayExport){delivery='not_allowed_no_export_right';}
    else if(schedule.email_enabled){
      const mail=require('./notify');
      const sent=await mail.sendEmail({to:owner.email,subject:artifact.title,text:`Your scheduled ${schedule.frequency} Digital Marketing report is attached. The same report is available in Marketing > Reports.`,attachments:[{filename,content:artifact.buffer,contentType:artifact.mime}]});
      delivery=sent.sent?'sent':sent.mode==='log'?'not_configured':'failed';
    }
    const completed=Date.now();
    db.prepare('UPDATE marketing_report_runs SET completed_at=?,delivery_status=? WHERE id=?').run(completed,delivery,id);
    const next=nextRun(schedule.frequency,schedule.run_day,Math.max(Number(now),Number(schedule.next_run_at)));
    db.prepare('UPDATE marketing_report_schedules SET last_run_at=?,next_run_at=?,updated_at=? WHERE id=?').run(completed,next,completed,schedule.id);
    audit(owner.id,'marketing_scheduled_report_generated','marketing_report_run',id,{schedule_id:schedule.id,format:schedule.format,delivery_status:delivery,bytes:artifact.buffer.length});
    try{require('../routes/notifications').insertNotification('order_event',0,{entity_id:`marketing-report:${id}`,user_id:owner.id,lead_id:null,due_at:null,title:'Your marketing report is ready',message:`The ${schedule.frequency} ${schedule.format.toUpperCase()} report is ready to download. Email delivery: ${delivery==='sent'?'sent':delivery==='not_requested'?'off':delivery==='not_configured'?'not configured':'failed'}.`});}catch(_){}
    return {id,status:'generated',delivery_status:delivery,file_name:filename,bytes:artifact.buffer.length};
  }catch(error){
    db.prepare("UPDATE marketing_report_runs SET completed_at=?,status='failed',delivery_status='failed',error=? WHERE id=?").run(Date.now(),text(error.message,1000),id);
    audit(owner.id,'marketing_scheduled_report_failed','marketing_report_run',id,{schedule_id:schedule.id,error:text(error.message,300)});
    throw error;
  }
}
async function runDue(now=Date.now()){
  ensureSchema();const due=db.prepare('SELECT * FROM marketing_report_schedules WHERE active=1 AND next_run_at<=? ORDER BY next_run_at').all(Number(now));
  const results=[];for(const schedule of due){try{results.push(await runOne(schedule,Number(now),false));}catch(error){results.push({schedule_id:schedule.id,error:error.message});}}
  return {due:due.length,results};
}
async function runNow(user,id,now=Date.now()){
  const owner=actor(user),schedule=ownedSchedule(owner,id);return runOne(schedule,Number(now),true);
}
function runDownload(user,runId){
  const owner=actor(user);const run=db.prepare(`SELECT r.* FROM marketing_report_runs r JOIN marketing_report_schedules s ON s.id=r.schedule_id WHERE r.id=? AND s.owner_id=?`).get(String(runId||''),Number(owner.id));
  if(!run||!run.artifact)fail(404,'Generated report not found');
  return {file_name:run.file_name,mime_type:run.mime_type,buffer:Buffer.from(run.artifact)};
}

module.exports={ensureSchema,nextRun,list,create,update,runDue,runNow,runDownload};
