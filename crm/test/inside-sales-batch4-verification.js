'use strict';

// Batch 4 dashboard, reports, export permissions and scheduled summary; isolated disposable DB only.
// 11 Dec 2026: fixtures assume a few hours have passed in the IST day ("today" / "yesterday" windows). Just after
// midnight IST, pin the clock to midday of the same IST date (in-process; assertions unchanged). See test/_test-clock.js.
require('./_test-clock').pinForFixtures('inside-sales-batch4');
const tb=require('./_bootstrap');
tb.setup({name:'inside-sales-batch4',isolate:true,env:{SMTP_HOST:'',SMTP_USER:'',WA_ACCESS_TOKEN:'',WA_PHONE_NUMBER_ID:''}});
const http=require('http'),express=require('express'),cookieParser=require('cookie-parser'),jwt=require('jsonwebtoken');
const {db,users}=tb.initIsolatedDb();const {SECRET}=require('../middleware/auth');
const locations=require('../services/verified-india-locations');
let server;const results=[];
function check(name,ok,detail=''){results.push(Boolean(ok));console.log(`${ok?'PASS':'FAIL'}: ${name}${detail?` - ${detail}`:''}`);}
const tokenFor=id=>{const u=db.prepare('SELECT * FROM users WHERE id=?').get(id);return jwt.sign({id:u.id,name:u.name,role:u.role,tier:u.tier,access_scope:u.access_scope,state:u.state,branch:u.branch,mfa_verified:true},SECRET,{expiresIn:'1h'});};
async function api(method,path,id,body){const r=await fetch(`${server.baseUrl}/api${path}`,{method,headers:{Cookie:`tp_token=${tokenFor(id)}`,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const text=await r.text();let data;try{data=JSON.parse(text)}catch(_){data=text}return{status:r.status,body:data,headers:r.headers};}
function dateYmd(ms){return new Date(ms+19800000).toISOString().slice(0,10);}
async function run(){
  if(db.stageMigrationsPromise)await db.stageMigrationsPromise;
  require('../services/inside-sales-corrections').ensureSchema();require('../services/lead-duplicates').ensureSchema();
  const now=Date.now(),today=dateYmd(now),from=`${today}T00:00:00`,to=`${today}T23:59:59`;
  const inside=db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,export_allowed,created_at) VALUES('Inside Sales Batch4','inside-b4@technopac.test','x','staff','inside_sales','state_wise','Karnataka','Karnataka',1,0,'Active',1,?)`).run(now).lastInsertRowid;
  const add=(id,x={})=>{const r={id,name:`Batch4 ${id}`,company:`Company ${id}`,phone:`98765${String(id).slice(-5).padStart(5,'0')}`,email:null,city:'Bengaluru',state:'Karnataka',product:'Packing Machine',source:'Website',status:'new',owner_id:null,assigned_at:null,created_at:now-60000,sla_hours:4,sla_deadline:now+4*3600000,details_missing:0,branch:'Karnataka',...x};const cols=Object.keys(r);db.prepare(`INSERT INTO leads(${cols.join(',')}) VALUES(${cols.map(()=>'?').join(',')})`).run(...cols.map(k=>r[k]));};
  add('ENQ-B4-A',{owner_id:users.seKA,assigned_at:now-30000,status:'assigned',source:'Website'});
  add('ENQ-B4-B',{owner_id:users.seKA,assigned_at:now-20000,status:'quoted',source:'IndiaMART',city:'Mysuru'});
  add('ENQ-B4-C',{state:'Tamil Nadu',city:'Chennai',source:'Phone Call'});
  add('ENQ-B4-YDAY',{owner_id:users.seKA,assigned_at:now-26*3600000,status:'assigned',created_at:now-26*3600000,source:'Website'});
  db.prepare("INSERT INTO assignment_history(lead_id,previous_owner_id,new_owner_id,state,reason,method,actor_id,created_at,detail) VALUES('ENQ-B4-A',NULL,?,'Karnataka','initial_assign','auto',NULL,?,'QA')").run(users.seKA,now-30000);
  db.prepare("INSERT INTO assignment_history(lead_id,previous_owner_id,new_owner_id,state,reason,method,actor_id,created_at,detail) VALUES('ENQ-B4-B',NULL,?,'Karnataka','initial_assign','manual',?,?,'QA')").run(users.seKA,users.admin,now-20000);
  db.prepare("INSERT INTO assignment_history(lead_id,previous_owner_id,new_owner_id,state,reason,method,actor_id,created_at,detail) VALUES('ENQ-B4-YDAY',NULL,?,'Karnataka','initial_assign','auto',NULL,?,'QA yesterday')").run(users.seKA,now-26*3600000);
  const sla=require('../services/lead-first-contact-sla');sla.ensureSchema();
  db.prepare("INSERT INTO lead_first_contact_sla_cycles(lead_id,owner_id,assigned_at,deadline_at,source,status,first_contact_at,created_at,updated_at) VALUES('ENQ-B4-A',?,?,?,?, 'contacted_within',?,?,?)").run(users.seKA,now-30000,now+3600000,'Website',now-10000,now,now);
  locations.ensureSchema();
  db.prepare("INSERT INTO lead_duplicate_flags(lead_id,matched_lead_id,match_on,status,created_at) VALUES('ENQ-B4-A','ENQ-B4-B','phone','open',?)").run(now);
  db.prepare("INSERT INTO lead_customer_corrections(lead_id,field_name,previous_value,new_value,actor_id,created_at,reason,source) VALUES('ENQ-B4-A','company','Old','New',?,?, 'QA correction','other')").run(inside,now);
  db.prepare("INSERT INTO lead_location_verifications(lead_id,original_city,original_state,reason_code,reason,status,created_at,updated_at) VALUES('ENQ-B4-A','Unknown','Karnataka','unknown_city','QA pending','pending',?,?)").run(now,now);
  db.prepare("INSERT INTO service_complaints(id,name,company,state,city,complaint,priority,status,logged_by,created_at) VALUES('SC-B4-1','QA Customer','QA Company','Karnataka','Bengaluru','Test service issue','normal','new',?,?)").run(inside,now);
  require('../routes/amc').ensureAmcRequests();
  db.prepare("INSERT INTO amc_requests(id,lead_id,order_id,machine,coverage,visits_per_year,duration_months,notes,state,requested_by,status,created_at) VALUES('AMR-B4-1','ENQ-B4-A','ORD-QA','Packing Machine','non_comprehensive',4,12,'QA','Karnataka',?,'pending',?)").run(inside,now);
  require('../services/enquiry-capture-failures').recordFailure({source:'Website',payload:{state:'Karnataka',city:'Bengaluru',external_lead_id:'B4-FAIL'},reason:'QA missing required name'});
  require('../services/enquiry-capture-failures').recordFailure({source:'Website',payload:{state:'Tamil Nadu',city:'Chennai',external_lead_id:'B4-OUTSIDE-FAIL'},reason:'QA outside state'});
  const app=express();app.use(express.json());app.use(cookieParser());app.use('/api',require('../middleware/auth').requireAuth,require('../middleware/auth').requirePasswordChanged);app.use('/api/enquiry-desk',require('../routes/enquiry-desk'));
  server=http.createServer(app);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});server.baseUrl=`http://127.0.0.1:${server.address().port}`;
  const report=await api('GET',`/enquiry-desk/reports?from=${today}&to=${today}`,inside);
  check('Enquiry dashboard counts use visible leads and exact date filter',report.status===200&&report.body.kpis.total_enquiries===2&&report.body.reports.enquiries.by_source.some(x=>x.source==='Website'&&x.count===1),JSON.stringify(report.body.kpis));
  const bySource=await api('GET',`/enquiry-desk/reports?from=${today}&to=${today}&source=IndiaMART`,inside);
  check('source filter returns only matching enquiries',bySource.status===200&&bySource.body.reports.enquiries.total===1&&bySource.body.reports.enquiries.by_source[0].source==='IndiaMART');
  const byState=await api('GET',`/enquiry-desk/reports?from=${today}&to=${today}&state=Karnataka`,inside);
  check('state filter respects the requester data scope',byState.status===200&&byState.body.reports.enquiries.total===2);
  const byCity=await api('GET',`/enquiry-desk/reports?from=${today}&to=${today}&state=Karnataka&city=Mysuru`,inside);
  check('verified city filter returns matching city records',byCity.status===200&&byCity.body.reports.enquiries.total===1&&byCity.body.reports.enquiries.by_city[0].city==='Mysuru');
  const byEngineer=await api('GET',`/enquiry-desk/reports?from=${today}&to=${today}&owner_id=${users.seKA}`,inside);
  check('Sales Engineer filter returns only their assigned enquiries',byEngineer.status===200&&byEngineer.body.reports.enquiries.total===2);
  const byStatus=await api('GET',`/enquiry-desk/reports?from=${today}&to=${today}&status=quoted`,inside);
  check('enquiry status filter returns matching records',byStatus.status===200&&byStatus.body.reports.enquiries.total===1&&byStatus.body.reports.enquiries.by_status[0].status==='quoted');
  const byCategory=await api('GET',`/enquiry-desk/reports?from=${today}&to=${today}&category=sales`,inside);
  check('category filter is applied to enquiry reports',byCategory.status===200&&byCategory.body.reports.enquiries.total===2);
  const combined=await api('GET',`/enquiry-desk/reports?from=${today}&to=${today}&state=Karnataka&city=Bengaluru&source=Website&owner_id=${users.seKA}&status=assigned&category=sales`,inside);
  check('combined state, city, source, engineer, status and category filters intersect',combined.status===200&&combined.body.reports.enquiries.total===1&&combined.body.reports.enquiries.by_city[0].city==='Bengaluru');
  check('invalid city/state filter is rejected against verified location list',(await api('GET',`/enquiry-desk/reports?from=${today}&to=${today}&state=Karnataka&city=Chennai`,inside)).status===400);
  const desk=await api('GET',`/enquiry-desk?from=${today}&to=${today}&state=Karnataka&city=Bengaluru&source=Website&queue=new`,inside);
  check('dashboard queue and cards return consistent filtered records',desk.status===200&&desk.body.kpis.total_enquiries===1&&desk.body.total===1&&desk.body.items[0].id==='ENQ-B4-A');
  const failedScope=await api('GET',`/enquiry-desk?from=${today}&to=${today}&state=Karnataka&queue=failed`,inside);
  check('failed-capture dashboard list applies the requester state scope',failedScope.status===200&&failedScope.body.total===1&&failedScope.body.items.every(x=>x.payload.state==='Karnataka'));
  check('summary includes actual assignment, SLA, failure, service and AMC counts',report.body.kpis.automatically_assigned===1&&report.body.kpis.waiting_for_assignment===0&&report.body.kpis.failed_captures===1&&report.body.kpis.service_complaints===1&&report.body.kpis.amc_requests===1&&report.body.reports.sla.contacted_within_sla===1);
  check('reports include city, assignment method, duplicate review and location verification counts',report.body.reports.enquiries.by_city.some(x=>x.city==='Mysuru')&&report.body.reports.assignments.manual===1&&report.body.reports.assignments.automatic===1&&report.body.reports.duplicate_verification.possible_duplicates===1&&report.body.reports.duplicate_verification.location_pending===1&&report.body.reports.duplicate_verification.corrected_customer_details===1);
  check('service and AMC reports distinguish pending and routed records',report.body.reports.service_amc.service_pending===1&&report.body.reports.service_amc.amc_pending===1);
  const denied=await api('GET',`/enquiry-desk/reports.csv?from=${today}&to=${today}`,users.seKA);
  check('Sales Engineer cannot export reports through direct API',denied.status===403,String(denied.status));
  const csv=await api('GET',`/enquiry-desk/reports.csv?from=${today}&to=${today}&state=Karnataka`,inside);
  check('authorised CSV export contains filtered report data and no mutation',csv.status===200&&String(csv.body).includes('ENQ-B4')===false&&String(csv.body).includes('Website')&&db.prepare('SELECT COUNT(*) n FROM assignment_history').get().n===3,'aggregate CSV has no lead rows');
  check('CSV export is recorded in the existing audit log',db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='report_downloaded' AND entity_type='export' AND entity_id='enquiries_leads'").get().n===1);
  const invalidCfg=await api('PUT','/enquiry-desk/daily-summary/settings',inside,{enabled:true,time:'09:00',recipient_ids:[inside],channels:['in_app']});
  check('Inside Sales cannot change company daily summary schedule',invalidCfg.status===403,String(invalidCfg.status));
  const istNow=new Date(now+19800000),hh=String(istNow.getUTCHours()).padStart(2,'0'),mm=String(istNow.getUTCMinutes()).padStart(2,'0');
  const saved=await api('PUT','/enquiry-desk/daily-summary/settings',users.admin,{enabled:true,time:`${hh}:${mm}`,recipient_ids:[inside],channels:['in_app','email']});
  check('Super Admin configures recipients, channel and India-time schedule',saved.status===200&&saved.body.config.enabled&&saved.body.config.recipient_ids[0]===inside);
  const daily=require('../services/inside-sales-daily-summary');
  const delivery=await daily.run(now+1000),duplicate=await daily.run(now+2000);
  check('scheduled summary delivers once and records duplicate prevention',delivery.sent===1&&delivery.failed===1&&duplicate.sent===0&&db.prepare('SELECT COUNT(*) n FROM inside_sales_daily_summary_runs WHERE summary_date=?').get(dateYmd(now-86400000)).n===2,JSON.stringify({delivery,duplicate}));
  check('delivery history records successful in-app and unconfigured email outcomes',daily.history(10).some(x=>x.channel==='in_app'&&x.status==='sent')&&daily.history(10).some(x=>x.channel==='email'&&x.status==='not_configured'&&x.failure_detail));
  const digestFigures=JSON.parse(daily.history(10).find(x=>x.channel==='in_app').figures_json);
  check('daily digest figures are calculated from yesterday actual enquiry and assignment records',digestFigures.new_enquiries===1&&digestFigures.automatically_assigned===1,JSON.stringify(digestFigures));
  const history=await api('GET','/enquiry-desk/daily-summary/history',users.admin);
  check('Super Admin can review delivery history',history.status===200&&history.body.items.length===2);
}
run().catch(e=>check('harness execution',false,e.stack||e.message)).finally(async()=>{if(server)await new Promise(r=>server.close(r));if(db.stageMigrationsPromise)await db.stageMigrationsPromise;try{db.close()}catch(_){}const passed=results.filter(Boolean).length;console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length-passed}`);process.exitCode=passed===results.length&&passed?0:1;});
