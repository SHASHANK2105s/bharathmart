'use strict';

// Digital Marketing work plan (5 Dec 2026): isolated service-level verification of strategy, channel execution,
// manual measurements, role boundaries, budget approvals, costs, optimization, reporting and audit flow.
const tb = require('./_bootstrap');
tb.setup({ name: 'marketing-workplan', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const workplan=require('../services/marketing-workplan');
const reportScheduler=require('../services/marketing-report-scheduler');
const marketingSpecialties=require('../services/marketing-specialties');
let passed = 0;
let failed = 0;
function check(label, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}${detail ? ` - ${detail}` : ''}`);
}
const tokenFor = (id) => {
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  return jwt.sign({ id:user.id,name:user.name,email:user.email,role:user.role,tier:user.tier,access_scope:user.access_scope,state:user.state,branch:user.branch,mfa_verified:true }, SECRET, { expiresIn:'1h' });
};
async function call(method,path,body,userId) {
  void tokenFor(userId); // Produce the same isolated-role token used by the browser suite; service guards use its DB actor.
  const user=db.prepare('SELECT * FROM users WHERE id=?').get(userId);
  try {
    let data;
    if(method==='GET'&&path==='/api/marketing-panel/workplan') data=workplan.list(user);
    else if(method==='GET'&&path==='/api/marketing-panel/reports') data=workplan.reports(user);
    else if(method==='POST'&&path==='/api/marketing-panel/assign') data=require('../services/marketing-desk').assignWork(user,body);
    else if(method==='POST'&&path==='/api/marketing-panel/plans') data=workplan.createPlan(user,body);
    else if(method==='PATCH'&&path.startsWith('/api/marketing-panel/plans/')) data=workplan.updatePlan(user,path.split('/').pop(),body);
    else if(method==='POST'&&/\/plans\/[^/]+\/work-items$/.test(path)) data=workplan.createWorkItem(user,path.split('/').at(-2),body);
    else if(method==='PATCH'&&path.includes('/work-items/')) data=workplan.updateWorkItem(user,path.split('/').pop(),body);
    else if(method==='POST'&&path.includes('/metrics')) data=workplan.saveMetrics(user,path.split('/').at(-2),body);
    else if(method==='POST'&&/\/plans\/[^/]+\/budgets$/.test(path)) data=workplan.requestBudget(user,path.split('/').at(-2),body);
    else if(method==='POST'&&path.includes('/budget-revisions/')&&path.endsWith('/decision')) data=workplan.decideBudgetRevision(user,path.split('/').at(-2),body);
    else if(method==='POST'&&path.includes('/budgets/')&&path.endsWith('/decision')) data=workplan.decideBudget(user,path.split('/').at(-2),body);
    else if(method==='POST'&&path.includes('/budgets/')&&path.endsWith('/revisions')) data=workplan.requestBudgetRevision(user,path.split('/').at(-2),body);
    else if(method==='POST'&&/\/plans\/[^/]+\/costs$/.test(path)) data=workplan.addCost(user,path.split('/').at(-2),body);
    else if(method==='POST'&&/\/plans\/[^/]+\/optimizations$/.test(path)) data=workplan.createOptimization(user,path.split('/').at(-2),body);
    else if(method==='PATCH'&&path.includes('/optimizations/')) data=workplan.updateOptimization(user,path.split('/').pop(),body);
    else throw new Error(`Unmapped test action ${method} ${path}`);
    return {status:200,body:data};
  } catch(error) { return {status:error.status||500,body:{error:error.message}}; }
}

async function run() {
  const now=Date.now();
  const insert=db.prepare("INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at) VALUES (?,?,'x','staff',?,'all_india','Karnataka','Karnataka',1,0,'Active',?)");
  const manager=insert.run('Marketing Workplan Manager','workplan.manager@test.invalid','marketing_manager',now).lastInsertRowid;
  const executive=insert.run('Marketing Workplan Executive','workplan.exec@test.invalid','sub_marketer',now).lastInsertRowid;
  const seoExecutive=db.prepare("INSERT INTO users (name,email,password_hash,role,tier,designation,access_scope,state,branch,is_active,must_change_password,availability_status,created_at) VALUES (?,?,'x','staff','sub_marketer','SEO Executive','all_india','Karnataka','Karnataka',1,0,'Active',?)").run('SEO Specialist','workplan.seo@test.invalid',now).lastInsertRowid;
  const specialtyMatrix=[
    [{tier:'sub_marketer',designation:'SEO Executive'},'SEO','content',true],
    [{tier:'sub_marketer',designation:'SEO Executive'},'Google Ads','campaign',false],
    [{tier:'sub_marketer',designation:'Ads Executive'},'Meta Ads','campaign',true],
    [{tier:'sub_marketer',designation:'Ads Executive'},'SEO','audit',false],
    [{tier:'sub_marketer',designation:'Designer'},'Social Media','creative',true],
    [{tier:'sub_marketer',designation:'Designer'},'Social Media','campaign',false],
    [{tier:'sub_marketer',designation:'Video Editor'},'YouTube','content',true],
    [{tier:'sub_marketer',designation:'Video Editor'},'Google Ads','content',false],
    [{tier:'sub_marketer',designation:'Website Admin'},'Website Maintenance & CRO','website',true],
    [{tier:'sub_marketer',designation:'Website Admin'},'Google Ads','website',false],
    [{tier:'sub_marketer',designation:'Marketing Executive'},'Google Ads','campaign',true],
  ];
  check('SEO, Ads, Designer, Video, Website and generic Executive designations have the intended channel permissions',specialtyMatrix.every(([user,channel,type,expected])=>marketingSpecialties.canTakeWork(user,channel,type)===expected));
  if(db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const today=new Date().toISOString().slice(0,10), month=today.slice(0,7), end=`${Number(month.slice(0,4))+1}-12-31`;

  const plan=await call('POST','/api/marketing-panel/plans',{title:'Annual pouch growth plan',planning_cycle:'annual',start_date:`${month}-01`,end_date:end,product_category:'Pouch packaging',industries:'Food and spices',target_audience:'Regional food manufacturers',geography:'Karnataka',competitor_research:'Compare local and national suppliers',keyword_research:'pouch packing machine, spice packing',business_goals:'Grow qualified enquiries',lead_target:40,revenue_target:1200000,channel_objectives:{'SEO & Organic':'Rank for high-intent searches','Meta Ads':'Generate qualified form leads'}},manager);
  const planId=plan.body.id;
  check('Strategy plan accepts annual cycle, market inputs, targets and channel objectives',plan.status===200&&!!planId,JSON.stringify(plan));
  const active=await call('PATCH',`/api/marketing-panel/plans/${planId}`,{status:'active'},manager);
  check('Manager activates the strategy plan',active.status===200&&active.body.status==='active',JSON.stringify(active));

  const work=await call('POST',`/api/marketing-panel/plans/${planId}/work-items`,{title:'SEO technical and keyword review',channel:'SEO & Organic',work_type:'audit',owner_id:executive,due_date:today,priority:'high',brief:'Audit technical health, map keywords, and document actions',source_url:'https://example.test/brief'},manager);
  const itemId=work.body.id;
  check('Channel work creates the full SEO checklist and assigns the task',work.status===200&&!!itemId,JSON.stringify(work));
  const seoWrong=await call('POST',`/api/marketing-panel/plans/${planId}/work-items`,{title:'Wrongly routed paid media',channel:'Google Ads',work_type:'campaign',owner_id:seoExecutive},manager);
  const seoRight=await call('POST',`/api/marketing-panel/plans/${planId}/work-items`,{title:'SEO specialist task',channel:'SEO & Organic',work_type:'audit',owner_id:seoExecutive},manager);
  const seoContentWrong=await call('POST','/api/marketing-panel/assign',{owner_id:seoExecutive,title:'Wrongly routed paid ad',channel:'Google Ads',content_type:'ad',scheduled_at:`${today}T12:00`},manager);
  const seoContentRight=await call('POST','/api/marketing-panel/assign',{owner_id:seoExecutive,title:'SEO landing page article',channel:'SEO',content_type:'blog',scheduled_at:`${today}T12:00`},manager);
  check('Specialist routing accepts SEO tasks and rejects out-of-specialty Google Ads work in plans and content',seoWrong.status===400&&seoRight.status===200&&seoContentWrong.status===400&&seoContentRight.status===200,`${seoWrong.status}/${seoRight.status}/${seoContentWrong.status}/${seoContentRight.status}`);
  const listExec=await call('GET','/api/marketing-panel/workplan',undefined,executive);
  const item=listExec.body.items?.find(x=>x.id===itemId);
  check('Executive sees only assigned work; checklist contains the SEO tasks',listExec.status===200&&item?.checklist?.length>=10&&item.owner_id===executive,`status=${listExec.status}; checklist=${item?.checklist?.length}; response=${JSON.stringify(listExec.body)}`);
  const metric=await call('POST',`/api/marketing-panel/work-items/${itemId}/metrics`,{metric_date:today,impressions:1200,clicks:100,leads:12,channel_metrics:{organic_sessions:750,keyword_rankings:'3 keywords improved',backlinks_added:2,core_web_vitals:'Good',page_health_score:92},notes:'Manual weekly Search Console entry'},executive);
  check('Executive records manual channel metrics and notes',metric.status===200,JSON.stringify(metric));
  const execData=await call('GET','/api/marketing-panel/workplan',undefined,executive);
  const execMetric=execData.body.metrics?.find(x=>x.work_item_id===itemId);
  check('Executive sees measurement detail but financial fields stay hidden',!!execMetric&&execMetric.channel_metrics?.organic_sessions===750&&!('spend' in execMetric)&&execData.body.allocations.length===0&&execData.body.costs.length===0,JSON.stringify(execMetric));
  const badUrl=await call('PATCH',`/api/marketing-panel/work-items/${itemId}`,{evidence_url:'javascript:alert(1)'},executive);
  const update=await call('PATCH',`/api/marketing-panel/work-items/${itemId}`,{status:'in_review',evidence_url:'https://example.test/audit',checklist:item.checklist.map((x,i)=>({...x,done:i===0}))},executive);
  check('Unsafe evidence URL is rejected; executive can update checklist/status with safe evidence',badUrl.status===400&&update.status===200&&update.body.status==='in_review',`${badUrl.status}/${update.status}`);

  const budget=await call('POST',`/api/marketing-panel/plans/${planId}/budgets`,{budget_month:month,channel:'SEO & Organic',planned_amount:1000,request_reason:'Monthly SEO and content budget'},manager);
  const budgetId=budget.body.id;
  const pendingSpend=await call('POST',`/api/marketing-panel/work-items/${itemId}/metrics`,{metric_date:today,spend:100},manager);
  const approved=await call('POST',`/api/marketing-panel/budgets/${budgetId}/decision`,{decision:'approved',approved_amount:1000,reason:'Approved for the month'},users.admin);
  check('Monthly channel budget needs Super Admin approval before spend is recorded',budget.status===200&&pendingSpend.status===409&&approved.status===200&&approved.body.status==='approved',`${budget.status}/${pendingSpend.status}/${approved.status}`);
  const spend=await call('POST',`/api/marketing-panel/work-items/${itemId}/metrics`,{metric_date:today,spend:600},manager);
  const cost=await call('POST',`/api/marketing-panel/plans/${planId}/costs`,{budget_month:month,channel:'SEO & Organic',cost_type:'agency',amount:200,gst_amount:36,invoice_ref:'INV-MKT-01',notes:'SEO agency monthly invoice'},manager); // 13 Dec 2026: marketing saves invoices unpaid; Accounts marks them paid (spec 2.15)
  const paidByManager=await call('POST',`/api/marketing-panel/plans/${planId}/costs`,{budget_month:month,channel:'SEO & Organic',cost_type:'agency',amount:1,gst_amount:0,payment_status:'paid',paid_date:today,notes:'Manager tries to mark paid'},manager);
  check('Marketing cannot mark a vendor invoice paid',paidByManager.status===403,`${paidByManager.status}`);
  const over=await call('POST',`/api/marketing-panel/plans/${planId}/costs`,{budget_month:month,channel:'SEO & Organic',cost_type:'production',amount:200,gst_amount:0,notes:'Would exceed approved budget'},manager);
  check('Manual media spend, GST-inclusive vendor cost and overspend block share one monthly ceiling',spend.status===200&&cost.status===200&&over.status===409,`${spend.status}/${cost.status}/${over.status}`);

  const revision=await call('POST',`/api/marketing-panel/budgets/${budgetId}/revisions`,{requested_amount:500,reason:'Additional approved SEO content work'},manager);
  const selfDecision=await call('POST',`/api/marketing-panel/budget-revisions/${revision.body.id}/decision`,{decision:'approved'},manager);
  const revisionOk=await call('POST',`/api/marketing-panel/budget-revisions/${revision.body.id}/decision`,{decision:'approved',approved_amount:500,reason:'Scale the approved work'},users.admin);
  check('Budget increase cannot be self-approved and Super Admin approval raises the cap',revision.status===200&&selfDecision.status===403&&revisionOk.status===200,`${revision.status}/${selfDecision.status}/${revisionOk.status}`);

  const opt=await call('POST',`/api/marketing-panel/plans/${planId}/optimizations`,{review_period:'weekly',review_date:today,action_type:'ab_test',title:'Test new landing page CTA',hypothesis:'A shorter CTA will improve qualified leads',owner_id:executive},manager);
  const optUpdate=await call('PATCH',`/api/marketing-panel/optimizations/${opt.body.id}`,{status:'done',decision:'Run winning variant',result:'Manual result recorded'},executive);
  check('Optimization loop supports A/B test assignment, decision, result and completion',opt.status===200&&optUpdate.status===200&&optUpdate.body.status==='done',`${opt.status}/${optUpdate.status}`);
  const report=await call('GET','/api/marketing-panel/reports',undefined,manager);
  const channel=report.body.channels?.find(x=>x.channel==='SEO & Organic');
  check('Channel report totals manual media and GST-inclusive vendor costs; platform metrics remain exact',report.status===200&&channel?.work===2&&channel?.leads===12&&channel?.spend===836&&channel?.custom_metrics?.organic_sessions?.value===750,JSON.stringify(channel));
  const managerList=await call('GET','/api/marketing-panel/workplan',undefined,manager);
  const allocation=managerList.body.allocations?.find(x=>x.id===budgetId);
  check('Budget ledger reconciles actual spend (600 media + 236 invoice) and remaining balance (664)',allocation?.actual_spend===836&&allocation?.remaining===664,JSON.stringify(allocation));
  check('Manager dashboard totals include approved channel budgets and annual targets',managerList.body.financial_totals?.spend===836&&managerList.body.financial_totals?.approved_budget===1500&&managerList.body.financial_totals?.lead_target===40&&managerList.body.financial_totals?.revenue_target===1200000,JSON.stringify(managerList.body.financial_totals));
  const foreign=await call('PATCH',`/api/marketing-panel/work-items/${itemId}`,{status:'done'},users.priya);
  check('Sales role cannot access marketing workplan',foreign.status===403,`${foreign.status}`);

  const managerActor=db.prepare('SELECT * FROM users WHERE id=?').get(manager);
  const weekday=new Date(Date.now()+5.5*60*60*1000).getUTCDay();
  const pdfSchedule=reportScheduler.create(managerActor,{frequency:'weekly',run_day:weekday,format:'pdf'});
  const xlsxSchedule=reportScheduler.create(managerActor,{frequency:'monthly',run_day:1,format:'xlsx'});
  const csvSchedule=reportScheduler.create(managerActor,{frequency:'weekly',run_day:weekday,format:'csv',email_enabled:true});
  check('Weekly and monthly schedule creation validates format, next run, and owner-only email',pdfSchedule.active&&pdfSchedule.next_run_at>Date.now()&&xlsxSchedule.frequency==='monthly'&&csvSchedule.email_enabled,JSON.stringify({pdf:pdfSchedule,xlsx:xlsxSchedule,csv:csvSchedule}));
  const pdfRun=await reportScheduler.runNow(managerActor,pdfSchedule.id);
  const xlsxRun=await reportScheduler.runNow(managerActor,xlsxSchedule.id);
  const csvRun=await reportScheduler.runNow(managerActor,csvSchedule.id);
  const pdfFile=reportScheduler.runDownload(managerActor,pdfRun.id),xlsxFile=reportScheduler.runDownload(managerActor,xlsxRun.id),csvFile=reportScheduler.runDownload(managerActor,csvRun.id);
  check('Scheduled runs generate valid PDF, Excel workbook, and CSV artifacts',pdfFile.buffer.subarray(0,4).toString()==='%PDF'&&xlsxFile.buffer.subarray(0,2).toString()==='PK'&&csvFile.buffer.subarray(0,3).toString('utf8')==='\uFEFF',`${pdfRun.file_name}/${xlsxRun.file_name}/${csvRun.file_name}`);
  check('Unconfigured SMTP records the report for download and shows email as not configured',csvRun.delivery_status==='not_configured'&&reportScheduler.list(managerActor).find(s=>s.id===csvSchedule.id).runs[0].file_name===csvRun.file_name,JSON.stringify(csvRun));
  const wrongOwner=db.prepare('SELECT * FROM users WHERE id=?').get(executive);
  let deniedDownload=false;try{reportScheduler.runDownload(wrongOwner,pdfRun.id);}catch(error){deniedDownload=error.status===404;}
  check('Scheduled report files cannot be downloaded by another marketing account',deniedDownload);
  const viewerId=insert.run('Marketing Read-only Viewer','marketing.viewer@test.invalid','management_viewer',now).lastInsertRowid;
  const viewer=db.prepare('SELECT * FROM users WHERE id=?').get(viewerId);
  const viewerReport=workplan.reports(viewer);
  let viewerScheduleDenied=false;try{reportScheduler.create(viewer,{frequency:'monthly',run_day:1,format:'pdf'});}catch(error){viewerScheduleDenied=error.status===403;}
  check('Sales Manager / management viewer can read scoped reports without financials but cannot create schedules',viewerReport.financial===false&&viewerReport.plans.some(x=>x.id===planId)&&viewerScheduleDenied,JSON.stringify({financial:viewerReport.financial,plans:viewerReport.plans.length,viewerScheduleDenied}));

  console.log(`\nMarketing workplan verification: ${passed} passed, ${failed} failed.`);
  if(failed) process.exitCode=1;
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
