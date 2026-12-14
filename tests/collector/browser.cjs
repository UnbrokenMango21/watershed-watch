// Run against an isolated, disposable demo project only. No Firebase production credentials required.
const { strict: assert } = require('node:assert');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, GeoPoint } = require('firebase-admin/firestore');
const golden = require('../mobile-contract-fixtures/mobile_golden.json').serializationCases[0].expected;
const projectId='demo-watershed-collector';
assert.equal(process.env.GCLOUD_PROJECT,projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
assert.equal(process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS,'true');
const app=initializeApp({projectId}), db=getFirestore(app), auth=getAuth(app);
const output=process.env.COLLECTOR_CAPTURE_DIR;
if(output)fs.mkdirSync(output,{recursive:true});
const root='http://127.0.0.1:3100';
const pw='A!6-'+randomUUID();
const names={field:'Field team',lab:'Lab team',review:'Review team',manager:'Manager',guest:'New collector'};
const address=name=>name+'@example.org';
const sites=['Mill Creek','North Fork','Cedar Run','Stone Bridge','Spring Hollow'];
const id='11111111-1111-4111-8111-111111111111';
const fixture=(raw,overrides)=>Object.fromEntries(Object.entries({...raw,...overrides}).map(([k,v])=>[k,k.endsWith('_at') && v ? new Date(v):v]));
async function seed(){
  // Never clear a shared project. Only this demo project on a literal loopback endpoint.
  const resp=await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-watershed-collector/databases/(default)/documents',{method:'DELETE'});
  assert(resp.ok);
  for(const [uid,displayName] of Object.entries(names)){
    const props={email:address(uid),displayName,password:pw,emailVerified:true};
    await auth.updateUser(uid,props).catch(e=>{if(e.code!=='auth/user-not-found')throw e;return auth.createUser({uid,...props})});
    const role=uid==='review'?'QC_REVIEWER':uid==='manager'?'ADMIN':'COLLECTOR';
    await auth.setCustomUserClaims(uid,{role});
    await db.doc('users/'+uid).set({active:true,role,display_name:displayName,verified_email:props.email,lab_access:uid==='lab',updated_at:new Date()});
  }
  for(let i=0;i<sites.length;i++){
    const site_id='brook-'+i;
    await db.doc('siteCatalog/'+site_id).set({site_id,site_name_display:sites[i],site_name_public:sites[i],site_code:'W0'+(i+1),
      active:true,publication_approved:true,latitude:40.7934,longitude:-77.86,site_tolerance_m:40,updated_at:new Date()});
  }
  for(let i=0;i<11;i++){
    const submission_id=i===0?id:randomUUID(), status=['DRAFT','DRAFT','NEEDS_CORRECTION','PENDING_REVIEW','DRAFT','PUBLISHED','PUBLISHED'][i]||'PUBLISHED';
    const draft=status==='DRAFT', collected=new Date(Date.parse('2026-08-08T20:30:00Z')-i*2*86400_000);
    const links={site_id:'brook-'+i%5,submission_id,collector_user_id:i%3===2?'lab':'field',event_id:randomUUID(),created_at:collected,submitted_at:draft?null:collected};
    const current_revision_id=randomUUID(),collection_stage=i===1?'FIELD_COLLECTED':draft?'LAB_PENDING':'READY_FOR_REVIEW';
    const ref=db.doc('submissions/'+submission_id), rev=ref.collection('revisions').doc(current_revision_id);
    const batch=db.batch();
    batch.set(ref,fixture(golden.submission,{...links,current_revision_id,status,latest_collected_at:collected,updated_at:collected,...(i!==0 && draft?{desktop_revision_id:rev.id,collector_stage:collection_stage}:{})}));
    batch.set(rev,fixture(golden.revision,{...links,revision_id:rev.id,revision_status:draft?'DRAFT':'SUBMITTED',collected_at:collected,collection_stage,location:new GeoPoint(40.7934,-77.86),test_type:'Mixed In-situ + Lab'}));
    for(const m of golden.measurements.slice(0,2))batch.set(rev.collection('measurements').doc(m.measurement_id),fixture(m,{entered_at:collected,analyzed_at:collected}));
    await batch.commit();
  }
}
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const wait=async(page,locator)=>{
  try{await locator.first().waitFor({state:'visible',timeout:15000});}
  catch(e){console.error((await page.locator('body').innerText()).slice(0,420));throw e;}
};
const failures=[];
async function view(page,name,fullPage=false){
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(360);
  const width=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  if(width)failures.push({name,overflow:width});
  if(output)await page.screenshot({path:path.join(output,name+'.png'),animations:'disabled',fullPage});
  if(process.env.COLLECTOR_AXE){
    await page.evaluate(require('axe-core').source);
    const problems=await page.evaluate(async()=>(await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>[v.id,v.nodes.length,v.nodes.slice(0,2).map(n=>[n.target,n.failureSummary])]));
    if(problems.length)failures.push({name,problems});
  }
  console.log('Checked',name);
}
async function login(browser,who,route='/collect',options={}){
  const page=await browser.newPage({viewport:{width:1440,height:960},colorScheme:'light',reducedMotion:'reduce',...options});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>failures.push({pageerror:e.message.slice(0,200)}));
  page.on('console',msg=>{if(msg.type()==='error')console.warn('Browser',msg.text().slice(0,170))});
  await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.hostname==='127.0.0.1'||(u.hostname==='watershedwatch.app' && u.pathname.startsWith('/media/field/') && r.request().method()==='GET'))return r.continue();
    if(who==='review'&&r.request().method()==='GET'&&/\.(arcgis|arcgisonline)\.com$/.test(u.hostname))return r.continue();
    return r.abort();
  });
  await page.goto(root+route);
  await wait(page,page.locator('input[name=email]'));
  if(who==='lab'||who==='review'){
    await page.waitForLoadState('load');
    await page.locator('.ww-entry-photo img').evaluate(img=>img.decode());
    await view(page,who==='lab'?'collector-sign-in':'review-sign-in');
    if(who==='lab'){
      await page.setViewportSize({width:390,height:844});
      await page.emulateMedia({colorScheme:'dark'});
      await view(page,'collector-sign-in-mobile');
      await page.emulateMedia({colorScheme:'light'});
      await page.setViewportSize({width:1440,height:960});
    }
  }
  await page.locator('input[name=email]').fill(address(who));
  await page.locator('input[name=password]').fill(pw);
  await button(page,'Sign in').click();
  return page;
}
async function exercise(browser){
  const field=await login(browser,'field','/collect#'+id);
  await wait(field,button(field,'Lab and flow'));
  assert.equal(await button(field,'Import').count(),0);
  const page=await login(browser,'lab');
  await wait(page,button(page,'New observation'));
  await wait(page,page.getByRole('row').filter({hasText:'Mill Creek'}));
  await view(page,'observations');
  await page.emulateMedia({colorScheme:'dark'});
  await view(page,'observations-dark');
  await page.setViewportSize({width:390,height:844});
  await view(page,'observations-mobile');
  await page.setViewportSize({width:1440,height:960});
  await page.emulateMedia({colorScheme:'light'});
  await page.getByRole('row').filter({hasText:'Mill Creek'}).first().getByRole('button').click();
  await wait(page,button(page,'Lab and flow'));
  await view(page,'editor');
  await button(page,'Lab and flow').click();
  await view(page,'laboratory');
  await button(page,'Calculate').click();
  await page.getByLabel('Area (m²)').fill('1.5');
  await page.getByLabel('Mean velocity (m/s)').fill('0.25');
  await button(page,'Add section').click();
  await page.getByLabel('Area (m²)').last().fill('0.5');
  await page.getByLabel('Mean velocity (m/s)').last().fill('0.25');
  await view(page,'discharge');
  await button(page,'Use result').click();
  assert.equal(await page.locator('#value-DISCHARGE_M3_S').inputValue(),'0.5');
  const sm=page.locator('#value-SEDIMENT_MG_L');
  await sm.fill('0');
  await page.getByLabel(/sediment.*analyzed/i).fill('2026-08-09T13:30');
  await page.getByLabel(/sediment.*method/i).fill('Gravimetric');
  await page.getByLabel('Work status').selectOption('LAB_COMPLETED');
  await button(page,'Save draft').click();
  await wait(page,page.getByText('Draft saved',{exact:true}));
  await view(page,'lab-details');
  await field.waitForFunction(()=>document.querySelector('.cw-stage select')?.value==='LAB_COMPLETED');
  await button(field,'Lab and flow').click();
  assert.equal(await field.locator('#value-SEDIMENT_MG_L').inputValue(),'0');
  await field.close();
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark'});
  await page.evaluate(()=>scrollTo(0,0));
  await view(page,'lab-mobile');
  await page.setViewportSize({width:1440,height:960});
  await button(page,'Review visit').click();
  await view(page,'summary');
  await button(page,'Submit for review').click();
  await button(page,'Confirm submission').click();
  await wait(page,page.getByText(/Submitted for validation/));
  const ref=db.doc('submissions/'+id);
  let status;
  for(let i=0;i<24;i++){
    status=(await ref.get()).get('status');
    if(['PENDING_REVIEW','NEEDS_CORRECTION'].includes(status))break;
    await page.waitForTimeout(500);
  }
  console.log('After validation',status);
  assert.equal(status,'PENDING_REVIEW');
  const review=await login(browser,'review','/review/'+id);
  const decision=async(key,title,message)=>{
    const b=review.locator('[data-decision="'+key+'"]');
    await wait(review,b);
    await b.click();
    if(message)await review.locator('textarea[aria-describedby="decision-reason-help"]').fill(message);
    const [reply]=await Promise.all([review.waitForResponse(r=>r.url().endsWith('/review')&&r.request().method()==='POST'),button(review,title).click()]);
    assert.equal(reply.status(),200,await reply.text());
  };
  await wait(review,review.locator('[data-decision="APPROVE"]'));
  await review.waitForTimeout(1000);
  await view(review,'quality-review');
  await decision('NEEDS_CORRECTION','Request correction','Check the pH against the notebook.');
  await page.goto(root+'/collect#'+id);
  await wait(page,page.getByLabel('Reason for revision'));
  await page.getByLabel('Reason for revision').fill('Confirmed the field notebook pH.');
  await button(page,'Field readings').click();
  await page.locator('#value-PH').fill('7.3');
  await page.keyboard.press('Meta+s');
  await wait(page,page.getByText('Draft saved',{exact:true}));
  await button(page,'History').click();
  await wait(page,page.getByText('Revision history'));
  await view(page,'history');
  await button(page,'Review visit').click();
  await button(page,'Submit for review').click();
  await button(page,'Confirm submission').click();
  await wait(page,page.getByText(/Submitted for validation/));
  for(let i=0;i<24;i++){
    if((await ref.get()).get('status')==='PENDING_REVIEW')break;
    await page.waitForTimeout(500);
  }
  assert.equal((await ref.get()).get('status'),'PENDING_REVIEW');
  await review.goto(root+'/review/'+id);
  await decision('APPROVE','Approve submission');
  const current=await ref.get();
  assert.equal(current.get('status'),'APPROVED');
  assert.equal(current.get('current_revision_no'),2);
  assert.equal(current.get('collector_user_id'),'field');
  assert.equal((await ref.collection('revisions').get()).size,2);
  console.log('Independent reviewer requested changes and approved revision 2.');
  await review.close();
  await button(page,'Import').click();
  await view(page,'import');
  return page;
}
async function main(){
  await seed();
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await exercise(browser);
    if(process.env.COLLECTOR_PRIVATE_PREVIEW)await require(path.resolve(process.env.COLLECTOR_PRIVATE_PREVIEW))({page,db,button,wait,assert});
  }finally{
    if(failures.length)console.log(JSON.stringify(failures,null,2));
    await browser.close();
    await deleteApp(app);
  }
  assert.equal(failures.length,0);
}
main().catch(e=>{console.error(e);process.exitCode=1});
