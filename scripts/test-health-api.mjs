// Exercise only a new loopback process with isolated, temporary data.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import vm from 'node:vm';
import {readFileSync,mkdtempSync,mkdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import '../assets/vendor/jszip.min.js';
import '../assets/health-spatial.js';
import '../assets/health-core.js';
import '../assets/health-word.js';
import '../assets/health-bindings.js';
const root=fileURLToPath(new URL('../',import.meta.url));
mkdirSync(path.join(root,'tmp'),{recursive:true});
const folder=mkdtempSync(path.join(root,'tmp','test-health-'));
const port=21000+Math.floor(Math.random()*10000);
const server=spawn(process.execPath,['server.mjs'],{cwd:root,windowsHide:true,
  env:{...process.env,HOST:'127.0.0.1',PORT:String(port),SMART_RENEW_DATA_DIR:folder,SMART_RENEW_USE_CLOUDBASE_API:'0'}});
try{
  const started=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('startup failed')})]);
  const url='http://127.0.0.1:'+port;
  assert.ok(started[0].toString().includes(url));
  const api=async(route,method='GET',value,expected=200)=>{
    const res=await fetch(url+'/api/'+route,{method,headers:{'content-type':'application/json'},body:JSON.stringify(value)});
    const result=await res.json();assert.equal(res.status,expected,route+': '+result.message);return result;
  };
  const get=name=>readFileSync(path.join(root,'assets/data',name));
  const layout=JSON.parse(get('health-layout.json'));
  layout.blocks=(await HealthWord.load(get('health-word.zip'))).blocks;
  const catalog=JSON.parse(get('health-standard.json'));
  const read=async()=>HealthCore.compose({project:await api('projects/101')},catalog,layout);
  const p={id:101,name:'测试',updatedAt:'2026-01-01',healthBook:{results:{}}};
  await api('projects/101','PUT',p);
  p.healthBook.results.B24={basis:(await read()).results.find(t=>t.code==='B24').basis,mode:'分子分母复算',top:'700',bottom:'800',source:'图斑统计',reviewer:'测试',approved:true};
  await api('projects/101','PUT',p);
  const b=await read();
  assert.equal(b.enabled[0].value,'87.50%');
  const content={projectId:'101',projectUpdatedAt:p.updatedAt,healthReport:{chapters:b.chapters,figures:b.figures,title:b.title,warnings:b.warnings,state:'初稿',results:b.results.map(({code,value})=>({code,value}))}};
  const {item}=await api('reports/generate','POST',content,201);
  assert.ok(item.snapshot.healthReport);
  p.healthBook.results.B24.top='400';
  p.updatedAt='2026-02-01';
  await api('projects/101','PUT',p);
  assert.equal((await read()).enabled[0].value,'50.00%');
  await api('reports/generate','POST',content,409);
  const saved=await api('reports/'+item.id);
  assert.equal(saved.item.snapshot.healthReport.results.find(r=>r.code==='B24').value,'87.50%');
  assert.equal((await api('reports?projectId=102')).items.length,0);
  // Recover legacy drawings once, and never overwrite a remeasured site
  // with its older browser copy or another project's similarly named POI.
  const site={name:'测试体育场',lng:108,lat:34};
  const key=HealthSpatial.measurementId(site);
  const sample={id:102,communityAnalyses:{block:{
    healthSpatial:HealthSpatial.snapshot([site],new Set(['体育设施']),new Set(),[])
  }}};
  const drawing={area:528.92,path:[[108,34],[108.001,34],[108,34.001]]};
  const localStorage={['smart_renew_area_102_C35_'+key]:JSON.stringify(drawing),
    getItem(key){return this[key]||null}};
  let saves=0;
  const context={HealthSpatial,window:{},localStorage,
    freshCommunityProject:id=>api('projects/'+id),
    saveProject:next=>{saves++;return api('projects/'+next.id,'PUT',next)},
    showToast:message=>assert.fail(message)};
  vm.runInNewContext(readFileSync(path.join(root,'assets/health-map.js'),'utf8'),context);
  const restore=context.window.HealthMap.restoreMeasurements;
  await api('projects/102','PUT',sample);
  assert.equal((await restore({...sample,id:103})).sportsMeasurements,undefined);
  await restore(sample);
  const recovered=await api('projects/102');
  assert.deepEqual(recovered.sportsMeasurements[key],drawing);
  recovered.sportsMeasurements[key].area=630.21;
  await api('projects/102','PUT',recovered);
  assert.equal((await restore(sample)).sportsMeasurements[key].area,630.21);
  assert.equal(saves,1);
  console.log('PASS local save, reload, report version, stale-write check and isolation');
}finally{server.kill()}

