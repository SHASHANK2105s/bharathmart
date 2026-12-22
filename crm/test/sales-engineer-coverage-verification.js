'use strict';

// Isolated end-to-end coverage verification: migration, validation, direct eligibility,
// automatic/manual assignment and Super Admin API enforcement.
const tb=require('./_bootstrap');
tb.setup({name:'sales-engineer-coverage',isolate:true});
const jwt=require('jsonwebtoken');
const {db,users}=tb.initIsolatedDb();
const {SECRET}=require('../middleware/auth');
const result=[]; let server;
function check(name,ok,detail=''){result.push(Boolean(ok));console.log(`${ok?'PASS':'FAIL'}: ${name}${detail?` - ${detail}`:''}`);}
const tokenFor=(id)=>{const u=db.prepare('SELECT * FROM users WHERE id=?').get(id);return jwt.sign({id:u.id,name:u.name,email:u.email,role:u.role,tier:u.tier,access_scope:u.access_scope,state:u.state,branch:u.branch,mfa_verified:true},SECRET,{expiresIn:'1h'});};
async function call(method,path,id,body){const r=await fetch(`${server.baseUrl}/api${path}`,{method,headers:{Cookie:`tp_token=${tokenFor(id)}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});let data=null;try{data=await r.json();}catch(_){}return{status:r.status,body:data};}
function lead(id,city,product){const t=Date.now();db.prepare(`INSERT INTO leads(id,name,phone,source,product,state,city,status,owner_id,created_at) VALUES(?,?,?,?,?,'Karnataka',?,'new',NULL,?)`).run(id,id,'9000000001','Manual',product,city,t);}
async function run(){
  if(db.stageMigrationsPromise)await db.stageMigrationsPromise;
  const addCatalog=db.prepare(`INSERT INTO product_price_list(product_code,product_name,category,transaction_type,base_selling_price,is_active,created_at) VALUES(?,?,?,'machine_quotation',100000,1,?)`);
  addCatalog.run('COV-PR-1','Coverage Processing Machine','Processing Machine',Date.now());
  addCatalog.run('COV-FL-1','Coverage Filling Machine','Filling Machine',Date.now());
  db.prepare('UPDATE users SET state=?,assigned_cities=?,assigned_products=? WHERE id=?').run('Karnataka','Bangalore, Mysore, Unlisted Village','Processing Machine',users.rajesh);
  db.prepare('UPDATE users SET state=?,assigned_cities=?,assigned_products=? WHERE id=?').run('Mars','',null,users.priya);
  const coverage=require('../services/sales-engineer-coverage');coverage.ensureSchema();
  const legacy=coverage.get(users.rajesh),invalidLegacy=coverage.get(users.priya);
  check('legacy city aliases map to verified cities while unknown city is recorded for review',legacy.states.length===1&&legacy.states[0].cities.includes('Bengaluru')&&legacy.states[0].cities.includes('Mysuru')&&!legacy.states[0].all_cities&&legacy.migration_issues.length===1,JSON.stringify(legacy));
  check('invalid legacy state does not become All Cities and creates a review issue',invalidLegacy.states.length===0&&invalidLegacy.migration_issues.length===1,JSON.stringify(invalidLegacy));
  check('legacy blank product list preserves its documented all-products meaning',invalidLegacy.all_products===true);
  const {stateSalesStaffIds,pickLeastLoadedStaff}=require('../routes/leads');
  check('migrated legacy employee matches both verified listed cities and the exact product',coverage.isEligible(users.rajesh,'Karnataka','Mysore',{product:'Processing Machine'})&&coverage.isEligible(users.rajesh,'Karnataka','Bengaluru',{product:'Processing Machine'}));
  check('unknown customer city and non-covered product fail closed',!coverage.isEligible(users.rajesh,'Karnataka','Unlisted Village',{product:'Processing Machine'})&&!coverage.isEligible(users.rajesh,'Karnataka','Mysuru',{product:'Filling Machine'}));
  // 13 Dec 2026 (startup automation brief): with no city, only All Cities engineers qualify (state-level fallback off,
  // the default); a city-restricted engineer such as Rajesh never does.
  {const noCity=stateSalesStaffIds('Karnataka',null,'Processing Machine');const allCities=new Set(db.prepare("SELECT user_id FROM sales_engineer_state_coverage WHERE state='Karnataka' AND all_cities=1").all().map(r=>Number(r.user_id)));
  check('unknown state never matches; absent city matches only All Cities engineers (never a city-restricted one)',stateSalesStaffIds('Mars','Bengaluru','Processing Machine').length===0&&!noCity.map(Number).includes(Number(users.rajesh))&&noCity.every(id=>allCities.has(Number(id))),JSON.stringify(noCity));}
  const fresh=db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at) VALUES('Fresh Coverage SE','fresh-coverage@example.invalid','x','staff','sales_engineer','self_leads_only','Karnataka','Karnataka',1,0,'Active',?)`).run(Date.now()).lastInsertRowid;
  check('employee created after the one-time migration starts with no implied broad coverage',coverage.get(fresh).states.length===0&&!coverage.isEligible(fresh,'Karnataka','Mysuru',{product:'Processing Machine'}));
  // Only the target legacy engineer remains active for direct endpoint and assignment checks.
  db.prepare("UPDATE users SET is_active=0 WHERE tier='sales_engineer' AND id!=?").run(users.rajesh);
  db.prepare("UPDATE users SET is_active=1,availability_status='Active' WHERE id=?").run(users.rajesh);
  server=await tb.startTestServer({env:{SMTP_HOST:'',WA_ACCESS_TOKEN:''}});
  const options=await call('GET','/auth/sales-engineer-coverage-options',users.admin);
  check('Super Admin receives state-dependent city and supported product choices',options.status===200&&options.body.states.includes('Karnataka')&&options.body.cities_by_state.Karnataka.includes('Mysuru')&&options.body.product_families.includes('Processing Machine'),String(options.status));
  const forbidden=await call('GET','/auth/sales-engineer-coverage-options',users.rajesh);
  check('Sales Engineer cannot access Super Admin coverage controls directly through the API',forbidden.status===403,String(forbidden.status));
  const saved=await call('PUT',`/auth/users/${users.rajesh}/sales-coverage`,users.admin,{states:[{state:'Karnataka',cities:['Bengaluru','Mysuru'],all_cities:false},{state:'Tamil Nadu',cities:[],all_cities:true}],all_products:false,product_families:['Processing Machine']});
  check('Super Admin saves multiple states, multiple cities, All Cities and separate product family',saved.status===200&&saved.body.coverage.states.length===2&&saved.body.coverage.states[0].cities.length===2&&saved.body.coverage.states[1].all_cities&&saved.body.coverage.product_families[0]==='Processing Machine',JSON.stringify(saved.body?.error||saved.body?.coverage));
  check('All Cities is state-specific and exact city/product rules are enforced',coverage.isEligible(users.rajesh,'Tamil Nadu','Chennai',{product:'Processing Machine'})&&!coverage.isEligible(users.rajesh,'Karnataka','Chennai',{product:'Processing Machine'})&&!coverage.isEligible(users.rajesh,'Karnataka','Mysuru',{product:'Filling Machine'}));
  const badCombo=await call('PUT',`/auth/users/${users.rajesh}/sales-coverage`,users.admin,{states:[{state:'Karnataka',cities:['Chennai'],all_cities:false}],all_products:true,product_families:[]});
  check('backend rejects a city selected under the wrong state without changing saved coverage',badCombo.status===400&&coverage.isEligible(users.rajesh,'Karnataka','Mysuru',{product:'Processing Machine'}),JSON.stringify(badCombo.body));
  const emptyCoverage=await call('PUT',`/auth/users/${users.rajesh}/sales-coverage`,users.admin,{states:[],all_products:false,product_families:[]});
  check('backend refuses empty coverage that could leave assignment behavior ambiguous',emptyCoverage.status===400&&coverage.isEligible(users.rajesh,'Karnataka','Mysuru',{product:'Processing Machine'}),JSON.stringify(emptyCoverage.body));
  db.prepare('UPDATE users SET is_active=0 WHERE id=?').run(users.rajesh);
  check('inactive employee is excluded from automatic routing',!stateSalesStaffIds('Karnataka','Mysuru','Processing Machine').includes(users.rajesh));
  db.prepare("UPDATE users SET is_active=1,availability_status='On Break' WHERE id=?").run(users.rajesh);
  check('unavailable employee is excluded and workload picker returns no employee',stateSalesStaffIds('Karnataka','Mysuru','Processing Machine').includes(users.rajesh)&&pickLeastLoadedStaff(null,[users.rajesh])===null);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(users.rajesh);
  check('11 Dec 2026: Active but not checked in today is not enough (mandatory check-in, no fallback)',pickLeastLoadedStaff(null,stateSalesStaffIds('Karnataka','Mysuru','Processing Machine'))===null);
  tb.checkInToday(db,users.rajesh);
  const chosen=pickLeastLoadedStaff(null,stateSalesStaffIds('Karnataka','Mysuru','Processing Machine'));
  check('automatic assignment picks the only active eligible structured-coverage employee',chosen?.id===users.rajesh,chosen?.name||'none');
  lead('ENQ-COVERAGE-MANUAL-1','Mysuru','Processing Machine');
  const manual=await call('POST','/leads/ENQ-COVERAGE-MANUAL-1/assign',users.admin,{owner_id:users.rajesh,reason:'Verified territory coverage'});
  check('manual reassignment accepts a covered employee and writes the selected owner',manual.status===200&&Number(manual.body.owner_id)===Number(users.rajesh),JSON.stringify(manual.body?.error||manual.body?.owner_id));
  lead('ENQ-COVERAGE-MANUAL-2','Mysuru','Filling Machine');
  const denied=await call('POST','/leads/ENQ-COVERAGE-MANUAL-2/assign',users.admin,{owner_id:users.rajesh,reason:'Attempt outside product family'});
  check('manual reassignment API rejects an employee outside configured product coverage',denied.status===400&&db.prepare('SELECT owner_id FROM leads WHERE id=?').get('ENQ-COVERAGE-MANUAL-2').owner_id===null,JSON.stringify(denied.body));
  check('coverage changes are recorded in the audit log',db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='sales_engineer_coverage_changed' AND entity_id=?").get(String(users.rajesh))?.n===1);
  await server.stop();server=null;
  const passed=result.filter(Boolean).length,failed=result.length-passed;
  console.log(`TOTAL: ${result.length} | PASSED: ${passed} | FAILED: ${failed}`);
  if(failed)process.exitCode=1;
}
run().catch(e=>{console.error(e.stack||e);process.exitCode=1;}).finally(async()=>{if(server)await server.stop();try{db.close();}catch(_){}tb.runCleanups();});
