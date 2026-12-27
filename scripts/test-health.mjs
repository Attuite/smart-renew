import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../assets/vendor/jszip.min.js';
import '../assets/health-spatial.js';
import '../assets/health-core.js';
import '../assets/health-word.js';
import '../assets/health-bindings.js';
import {buildReportSnapshot} from '../functions/api/report-snapshot-core.js';

const asset=name=>fs.readFileSync(new URL('../assets/data/'+name,import.meta.url));
const standard=JSON.parse(asset('health-standard.json'));
const layout=JSON.parse(asset('health-layout.json'));
layout.blocks=(await HealthWord.load(asset('health-word.zip'))).blocks;
const project={id:1,name:'演示甲 & 乙',createdAt:'2026-01-03',area:'中心区',responsibleUnit:'测试单位',plannedPeriod:'2026',
  residentialInventory:{items:[{id:'c',name:'小区甲',buildings:[{id:'b',name:'1号楼'},{id:'c',name:'2号楼'}]},{id:'d',status:'deleted',buildingCount:50}]},
  communityAnalyses:{community:{dimension:'community',counts:{cat1:2,cat12:5}},block:{dimension:'block',counts:{cat1:9}}},
  healthBook:{results:{},plans:[{code:'H01',name:'加固',phase:'近期',year:'2026',content:'修复',owner:'责任方'}]}};
const issue={projectId:'1',communityId:'c',buildingId:'b',problemCode:'PRB-01-01',reviewStatus:'confirmed',title:'裂缝',suggestion:'开展检查',analysisId:'a',originalPhotoId:'img'};
const data={project,issues:[{...issue,id:'x'},{...issue,id:'y'},{...issue,id:'z',reviewStatus:'rejected'},{...issue,id:'a',projectId:2}],
  photos:[{id:'img',projectId:1}],records:[{projectId:'1',id:'a',status:'archived'}]};
const read=()=>HealthCore.compose(data,standard,layout);
const row=k=>read().results.find(t=>t.code===k);
const approve=(k,x)=>project.healthBook.results[k]={...x,basis:row(k).basis,approved:true,source:'已核清册',reviewer:'测试'};
assert.equal(standard.length,57);
assert.equal(standard.flatMap(t=>t.fields).length,308);
assert.equal(row('H01').proposal,1);
assert.equal(row('H01').linked.length,2);
assert.equal(row('H01').fullCount,2);
assert.equal(row('M24').spatial[0].count,5);
assert.equal(row('B24').spatial[0].count,9);
assert.equal(row('B24').value,'待核');
assert.equal(row('C48').pair[0].key,'C48.05');
assert.ok(HealthCore.calculate(row('H02'),{mode:'对象去重'}).error);
assert.ok(HealthCore.calculate(row('C38'),{mode:'分子分母复算',top:'1',bottom:'0'}).error);
const compare=(code,x)=>HealthCore.comparison(row(code),x);
assert.equal(compare('B25').target,'≥60%');
assert.equal(compare('B25').status,'待分析');
assert.equal(compare('H01').value,'50.00%');
assert.equal(compare('B25',{mode:'台账录入',entry:'60'}).status,'已达标');
assert.equal(compare('B25',{mode:'台账录入',entry:'60',threshold:'≥70%'}).status,'未达标');
assert.equal(compare('B25',{mode:'台账录入',entry:'60',threshold:'另行核定'}).status,'待判定');
assert.equal(compare('H01',{mode:'对象去重'}).status,'未达优良');
assert.equal(compare('M11',{mode:'台账录入',entry:'0'}).status,'达到优良');
assert.equal(compare('B31',{mode:'台账录入',entry:'45'}).status,'已达标');
assert.equal(compare('C48',{mode:'台账录入',entry:'74.9'}).status,'未达标');
assert.equal(compare('C50').status,'不评级');
assert.equal(compare('C45',{mode:'台账录入',entry:'0'}).status,'已达标');
{
  const original=read(),get=(book,k)=>book.results.find(t=>t.code===k);
  const sample=(k,top,bottom)=>HealthCore.calculate(get(original,k),{mode:'分子分母复算',top,bottom});
  for(const code of ['C44','C51','C53','C54','C55']){
    const record=get(original,code);
    assert.equal(HealthCore.comparison(record).status,'待录入',code);
    assert.equal(record.state,'待补');
    assert.equal(sample(code,0,10).value,'0.00%');
    assert.equal(sample(code,0,10).grade,'不足');
    assert.equal(sample(code,79,100).grade,'不足');
    assert.equal(sample(code,8,10).grade,'中等');
    assert.equal(sample(code,9,10).grade,'中等');
    assert.equal(sample(code,10,10).grade,'优良');
    for(const [top,bottom] of [['',10],[1,''],[0,0],[-1,10],[1.5,10],[5,4],[1,2.5]])
      assert.ok(sample(code,top,bottom).error,code);
  }
  assert.equal(sample('C38',56,100).grade,'中等');
  const c51=get(original,'C51');
  assert.match(HealthCore.comparison(c51,{mode:'分子分母复算',top:8,bottom:10}).hint,/还有 2 个小区/);
  assert.equal(HealthCore.comparison(c51,{mode:'分子分母复算',top:0,bottom:''}).status,'待录入');
  assert.equal(HealthCore.comparison(c51,{mode:'分子分母复算',top:0,bottom:10}).status,'未达标');
  assert.notEqual(sample('C51',99999,100000).value,'100.00%');
  assert.equal(sample('C47',1,200).value,'0.50%');
  assert.equal(sample('C47',0,200).grade,'优良');
  assert.equal(sample('C47',1,200).grade,'不足');
  const service=get(original,'C56');
  const platform=area=>({mode:'分子分母复算',top:'1000',bottom:'10',raw:{'C56.02':area}});
  assert.equal(HealthCore.comparison(service,platform('')).status,'待补覆盖面积');
  assert.equal(HealthCore.calculate(service,platform('')).grade,'未评级');
  assert.equal(HealthCore.calculate(service,platform('8')).grade,'中等');
  assert.equal(HealthCore.calculate(service,platform('0')).grade,'不足');
  assert.equal(HealthCore.calculate(service,platform('10')).grade,'优良');
  assert.equal(HealthCore.comparison(service,platform('10')).status,'已达标');
  assert.equal(HealthCore.comparison(service,platform('8')).status,'未达标');
  assert.ok(HealthCore.calculate(service,platform('11')).error);
  assert.equal(HealthCore.calculate(get(original,'B30'),{mode:'台账录入',entry:'6'}).grade,'不参与等级评价');
  assert.ok(HealthCore.calculate(get(original,'B30'),{mode:'台账录入',entry:'11'}).error);
  assert.equal(sample('C42',99,100).grade,'中等');
  assert.equal(HealthCore.calculate(get(original,'C45'),{mode:'台账录入',entry:'1',grade:'优良'}).grade,'不足');
  assert.equal(HealthCore.calculate(get(original,'H01'),{mode:'对象去重'}).grade,'不足');
  const e=structuredClone(project);
  e.healthBook.results.C51={mode:'分子分母复算',top:'8',bottom:'10',approved:true,
    source:'验收清单',reviewer:'测试',grade:'优良',basis:get(original,'C51').basis};
  const book=HealthCore.compose({...data,project:e},standard,layout);
  assert.equal(get(book,'C51').grade,'中等');
  assert.equal(get(book,'C51').value,'80.00%');
  const details=JSON.stringify(book.chapters);
  assert.ok(details.includes('已完成改造的小区数 8个'));
  assert.ok(details.includes('需改造的老旧小区总数 10个'));
  assert.ok(!details.includes('分子 8，分母 10'));
  const byCount=HealthCore.compose({...data,index:[{projectId:1,code:'C51',dataType:'indicatorResult',
    payload:{'需改造的老旧小区总数':20,'已完成改造的小区数':19}}]},standard,layout);
  assert.equal(HealthCore.comparison(get(byCount,'C51')).value,'95.00%');
}
const estate=project.residentialInventory.items[0];
estate.lng=108;estate.lat=34;
const labels=new Set(['中学教育','体育设施','养老服务','医疗卫生','商业服务','公园绿地','综合服务','图书馆']);
const sites=['一中','多功能运动场','养老院','社区卫生服务中心','图书馆'].map((name,id)=>({name,id,lng:108,lat:34}));
const snap=HealthSpatial.snapshot(sites,labels,new Set(),[]);
const maps=project.communityAnalyses;
maps.block.healthSpatial=snap;
maps.community.healthSpatial=HealthSpatial.snapshot(sites.slice(2,3),new Set(['养老服务']),new Set(),[]);
assert.equal(row('B25').life.rows[2].count,1);
assert.equal(row('B25').life.passed,5);
// Five labels for one stadium. Correcting the facility count must not
// manufacture an area, overwrite either saved map, or change unrelated approvals.
{
  const venues=structuredClone(project);
  const stadium=['人民体育场运动馆','人民体育场','人民体育场篮球场','人民体育场网球场','实验小学市体育场']
    .map((name,i)=>({name,lng:108.001+i*.001,lat:34}));
  const snapshot=HealthSpatial.snapshot([...stadium,...sites.filter(s=>s.name!=='多功能运动场')],labels,new Set(),[]);
  for(const a of Object.values(venues.communityAnalyses))a.healthSpatial=structuredClone(snapshot);
  const layer=p=>HealthSpatial.derive(p,HealthSpatial.mapsFor(p)).layers.C35[0];
  const compose=p=>HealthCore.compose({...data,project:p},standard,layout);
  const get=(book,k)=>book.results.find(r=>r.code===k);
  const first=compose(venues);
  assert.equal(layer(venues).points.length,5);
  assert.throws(()=>HealthSpatial.changeFacilities(venues,layer(venues),[1,1],'同一处'));
  assert.throws(()=>HealthSpatial.changeFacilities(venues,layer(venues),[0,1],' '));
  const pair=HealthSpatial.changeFacilities(venues,layer(venues),[0,1],'人民体育场');
  assert.equal(layer(pair).points.length,4);
  const next=HealthSpatial.changeFacilities(pair,layer(pair),[0,1,2,3],'人民体育场');
  const saved=JSON.parse(JSON.stringify(next));
  assert.deepEqual(saved.communityAnalyses,venues.communityAnalyses);
  const merged=layer(saved).points;
  assert.equal(merged.length,1);
  assert.equal(merged[0].members.length,5);
  assert.equal(merged[0].lng,stadium[1].lng);
  const revised=compose(saved);
  assert.deepEqual(get(revised,'C35').mapMetric.names,['人民体育场']);
  assert.equal(get(revised,'C35').ok,false);
  assert.equal(get(revised,'B26').mapMetric.count,1);
  assert.equal(get(revised,'B25').life.rows[1].count,1);
  assert.equal(get(revised,'B24').basis,get(first,'B24').basis);
  for(const k of ['B25','B26','C35'])assert.notEqual(get(revised,k).basis,get(first,k).basis);
  // Drawings are scoped to a facility. The project has no population unless
  // it was provided, so the map must never imply a per-capita result by itself.
  const drawn=structuredClone(saved),keys=HealthSpatial.measurementId;
  const triangle=[[108,34],[108.001,34],[108,34.001]];
  drawn.sportsMeasurements={
    [keys(merged[0])]:{area:3200.003,path:triangle},
    [keys(stadium[0])]:{area:800,path:triangle}
  };
  const measured=get(compose(drawn),'C35');
  assert.equal(measured.x.raw['C35.03'],'3200');
  assert.equal(measured.x.bottom,'');
  assert.equal(measured.x.raw['C35.04'],'');
  assert.equal(measured.ok,false);
  assert.equal(HealthCore.comparison(measured).status,'面积已量取');
  assert.equal(HealthCore.comparison(measured).listStatus,'待补片区人口');
  assert.equal(HealthCore.comparison(measured).listValue,'3,200 ㎡');
  assert.ok(HealthCore.calculate(measured,{...measured.x,bottom:'1000'}).error);
  assert.throws(()=>HealthCore.setResidents(drawn,'1.5'));
  assert.throws(()=>HealthCore.setResidents(drawn,'0'));
  const legacy=structuredClone(drawn);
  legacy.healthBook.results.C35={...measured.x,bottom:'1000',populationEntered:true,
    raw:{...measured.x.raw,'C35.04':'1000'}};
  assert.equal(get(compose(legacy),'C36').x.bottom,'1000');
  legacy.healthBook.results.C41={mode:'分子分母复算',bottom:'900'};
  assert.equal(compose(legacy).src.residents.conflict,true);
  assert.equal(get(compose(legacy),'C35').x.bottom,'');
  drawn.healthBook.results.C36={mode:'分子分母复算',top:'400',bottom:'600',raw:{'C36.04':'600'}};
  drawn.healthBook.results.C41={mode:'分子分母复算',top:'12000',raw:{'C41.04':'800'}};
  drawn.healthBook=HealthCore.setResidents(drawn,'1000','测试片区台账');
  const sharedBook=compose(drawn);
  for(const id of ['C35','C36','C41']){
    const item=get(sharedBook,id);
    assert.equal(item.x.bottom,'1000');
    assert.equal(item.x.raw[id+'.04'],'1000');
    assert.equal(drawn.healthBook.results[id]?.bottom,undefined);
    assert.equal(drawn.healthBook.results[id]?.raw?.[id+'.04'],undefined);
  }
  assert.equal(get(sharedBook,'M11').x.raw['M11.01'],undefined);
  assert.equal(get(sharedBook,'C47').x.bottom,undefined);
  assert.equal(HealthCore.comparison(get(sharedBook,'C35')).kind,'pass');
  assert.match(JSON.stringify(sharedBook.chapters),/片区常住人口 1000 人/);
  for(const k of ['C35','C36','C41']){
    const item=get(sharedBook,k);
    const {bottom,...rest}=item.x;
    drawn.healthBook.results[k]={...rest,raw:{[k+'.03']:item.x.top},source:'测试',basis:item.basis,approved:true,reviewer:'测试'};
  }
  assert.equal(get(compose(drawn),'C35').value,'3.20平方米/人');
  const adjusted=structuredClone(drawn);
  adjusted.healthBook=HealthCore.setResidents(adjusted,'2000','测试片区台账');
  const changed=compose(adjusted);
  for(const [id,val] of [['C35','1.60'],['C36','0.20'],['C41','6.00']]){
    const item=get(changed,id);
    assert.equal(item.state,'待复核');
    assert.equal(HealthCore.calculate(item,{...item.x,bottom:'9'}).value,val+'平方米/人');
  }
  assert.equal(HealthCore.comparison(get(changed,'C35')).kind,'fail');
  assert.equal(get(changed,'B25').basis,get(sharedBook,'B25').basis);
  assert.equal(HealthCore.residentsFor({...drawn,id:88}).count,'');
  assert.equal(HealthCore.residentsFor({...drawn,plannedPeriod:'下期'}).count,'');
  assert.equal(HealthCore.residentsFor({...drawn,scopeBoundary:[[1,1],[2,2],[1,2]]}).count,'');
  adjusted.healthBook=HealthCore.setResidents(adjusted,'');
  assert.equal(get(compose(adjusted),'C35').x.bottom,'');
  drawn.sportsMeasurements[keys(merged[0])].area=4000;
  const remapped=get(compose(drawn),'C35');
  assert.equal(remapped.x.top,'4000');
  assert.equal(remapped.x.bottom,'1000');
  assert.equal(remapped.state,'待复核');
  const partial=HealthSpatial.changeFacilities(drawn,layer(drawn),[0],null);
  const some=get(compose(partial),'C35');
  assert.equal(some.mapMetric.area,800);
  assert.equal(some.mapMetric.measured,1);
  assert.equal(some.x.top,undefined);
  assert.equal(some.x.raw['C35.03'],undefined);
  assert.equal(some.ok,false);
  saved.healthBook.results.B25={mode:'空间分析',approved:true,source:'空间初筛',reviewer:'测试',basis:get(revised,'B25').basis};
  const table10=compose(saved).chapters.flatMap(c=>c.items).find(item=>item.table===10);
  assert.equal(table10.rows[1][1],'1');
  const split=HealthSpatial.changeFacilities(saved,layer(saved),[0],null);
  assert.deepEqual(layer(split),layer(venues));
  assert.equal(get(compose(split),'B25').state,'待复核');
  for(const a of Object.values(saved.communityAnalyses))a.healthSpatial.locations.reverse();
  assert.equal(layer(saved).points.length,1);
  for(const a of Object.values(saved.communityAnalyses))a.healthSpatial.locations.pop();
  assert.equal(layer(saved).points.length,4);
}
assert.equal(compare('B26').listValue,'覆盖 100.00%');
assert.equal(row('B26').ok,false);
assert.equal(compare('B29').status,'待现场核实');
const noPhotos=HealthCore.compose({...data,photos:[]},standard,layout);
assert.equal(HealthCore.comparison(noPhotos.results.find(t=>t.code==='B29')).status,'待现场资料');
assert.equal(compare('B31').status,'待通勤样本');
assert.equal(compare('H04').value,'—');
assert.equal(compare('M11').mapOnly,true);
const other={id:'other',name:'小区乙',lng:108.1,lat:34};
project.residentialInventory.items.push(other);
assert.equal(row('B25').life.rows[1].pass,false);
assert.equal(compare('B24').value,'50.00%');
project.residentialInventory.items.pop();
const outside=HealthSpatial.snapshot([{name:'公园',id:'p',lng:108,lat:34,outside:true}],labels,new Set(),[]);
const park=HealthSpatial.derive(project,{block:{healthSpatial:outside}}).rows[5];
assert.equal(park.count,0);
assert.equal(park.coverage,100);
assert.equal(park.pass,false);
const changed=HealthSpatial.derive(project,{block:{healthSpatial:{...snap,boundary:'old'}}});
assert.ok(changed.outdated);
assert.ok(changed.rows.every(r=>r.pass==null));
const denied=HealthSpatial.snapshot([{name:'宠物医院',lng:108,lat:34},{name:'体育场8号楼',lng:108,lat:34},
  {name:'中学生托管中心',lng:108,lat:34},{name:'人民医院家属院',lng:108,lat:34},
  {name:'充电站(公园站)',lng:108,lat:34},{name:'普通商户(一中校区)',lng:108,lat:34}],labels,new Set(),[]);
assert.equal(denied.locations.length,0);
assert.equal(HealthSpatial.derive(project,{block:{healthSpatial:denied}}).rows.filter(r=>r.pass===false).length,8);
approve('B24',{mode:'台账录入',entry:'40'});
assert.equal(row('B25').life.rows[0].pass,false);
assert.equal(compare('B25').value,'50.00%');
delete project.healthBook.results.B24;
assert.equal(compare('B25').value,'62.50%');
assert.equal(compare('B25').status,'已达标');
assert.equal(compare('B24').value,'100.00%');
assert.equal(compare('B28').value,'0.00%');
// The current report may show preliminary observations, without signing off
// grades, converting POIs to deficits, or changing the official indicator value.
{
  const draft=read(),items=draft.chapters.flatMap(c=>c.items);
  const table=n=>items.find(t=>t.table===n);
  const cells=(n,code)=>table(n).rows[table(n).refs.indexOf(code)];
  for(const [prefix,main,appendix] of [['H',14,21],['M',13,22],['B',8,23],['C',7,24]]){
    const list=standard.filter(t=>t.code.startsWith(prefix));
    for(const n of [main,appendix]){
      assert.deepEqual(table(n).refs,list.map(t=>t.code));
      for(const t of list){
        const r=cells(n,t.code);
        assert.equal(r[2],t.name);
        assert.equal(r[3],draft.readings[t.code].value);
        assert.equal(r.at(-1),draft.readings[t.code].grade);
        assert.ok(draft.chapters[4].items.some(b=>b.kind==='heading'&&b.ref===t.code&&b.text===t.name));
      }
    }
  }
  assert.equal(draft.enabled.length,0);
  assert.equal(row('B25').value,'待核');
  assert.equal(cells(8,'B25')[3],'62.50%（初判）');
  assert.match(cells(8,'B25').at(-1),/未核定/);
  assert.equal(cells(8,'B24')[3],'100.00%（点位）');
  assert.equal(cells(8,'B28')[3],'0.00%（点位）');
  assert.match(cells(8,'B26')[3],/覆盖 100.00%/);
  assert.equal(cells(8,'B29')[3],'待补');
  assert.equal(cells(8,'B31')[3],'待补');
  assert.equal(cells(14,'H01')[3],'1栋');
  assert.equal(cells(14,'H01')[4],'50.00%');
  assert.equal(cells(22,'M11')[4],'—');
  assert.match(cells(13,'M11')[3],/未覆盖/);
  assert.match(cells(7,'C35')[3],/候选/);
  assert.equal(table(27).rows.length,0);
  assert.equal(table(9).rows.length,1);
  assert.match(table(9).rows[0][0],/一中.*未核定/);
  assert.equal(table(10).rows[0][1],'1');
  assert.match(table(10).rows.at(-1)[1],/62.50%.*未核定/);
  assert.equal(table(11).rows.length,0);
  assert.match(items.find(b=>b.p===352).text,/已核定 0 项/);
  assert.match(items.find(b=>b.p===396).text,/未核定.*达标5类.*62.50%/);
  assert.doesNotMatch(JSON.stringify(items),/两所域外|七处公园|两个生活圈|B508写|2004年之前|46项基础/);
  const blank=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const docx=await HealthWord.render(draft,()=>'/photo',()=>blank);
  const zip=await JSZip.loadAsync(await docx.arrayBuffer());
  const visible=(await zip.file('word/document.xml').async('string')).replace(/<[^>]+>/g,'');
  assert.match(visible,/62.50%（初判）≥60%未核定/);
  assert.match(visible,/一中（地图候选，未核定）/);
  assert.doesNotMatch(visible,/两所域外|七处公园|两个生活圈|B508写|2004年之前|46项基础/);
  const stale=structuredClone(project);
  for(const m of Object.values(stale.communityAnalyses)){
    m.healthSpatial.boundary='previous';
    m.conclusion='旧范围结果';
  }
  stale.healthBook.results.C45={mode:'台账录入',entry:728,approved:true,basis:'previous',source:'旧记录',reviewer:'测试'};
  const outdated=HealthCore.compose({...data,project:stale},standard,layout);
  assert.equal(outdated.readings.C45.value,'待复核');
  assert.doesNotMatch(JSON.stringify(outdated.chapters),/旧范围结果|一中（地图候选|62.50%|728起/);
  const changed=structuredClone(project);
  changed.communityAnalyses.block.healthSpatial.locations.push(['park','试验公园',108,34,0]);
  const refresh=HealthCore.compose({...data,project:changed},standard,layout);
  assert.equal(refresh.readings.B28.value,'100.00%（点位）');
  assert.match(refresh.chapters[4].items.find(b=>b.table===11).rows[0][0],/试验公园.*未核定/);
  assert.equal(table(11).rows.length,0);
}
approve('B25',{mode:'空间分析',passed:8});
assert.equal(compare('B25').preview,false);
assert.equal(row('B25').value,'62.50%');
assert.ok(JSON.stringify(read().chapters).includes('62.50%'));
snap.locations.pop();
assert.equal(row('B25').state,'待复核');
assert.equal(compare('B25').value,'50.00%');
assert.equal(compare('B25').status,'未达标');
assert.match(read().readings.B25.text,/待复核，未核定.*50.00%/);
assert.ok(!JSON.stringify(read().chapters).includes('62.50%'));
snap.complete=snap.complete.filter(k=>k!=='library');
assert.equal(compare('B25').status,'待分析');
assert.match(read().readings.B25.text,/待补查1类.*50%–62.5%/);
delete maps.block.healthSpatial;
delete maps.community.healthSpatial;
delete project.healthBook.results.B25;
data.index=[{projectId:1,code:'C38',dataType:'indicatorResult',payload:{'生态化长度':3,'岸线总长':4}},
  {projectId:1,code:'C45',dataType:'indicatorResult',payload:{value:0}},
  {projectId:2,code:'C45',dataType:'indicatorResult',payload:{value:3}}];
assert.equal(compare('C38').value,'75.00%');
assert.equal(compare('C45').value,'0起');
data.index=['M16','M17'].map(code=>({projectId:1,code,dataType:'indicatorResult',payload:{communityId:'c','缺口':code==='M16'?2:0}}));
assert.equal(compare('M16').value,'100.00%');
assert.equal(compare('M17').value,'0.00%');
data.index=[1,2].map(i=>({projectId:1,code:'B26',dataType:'indicatorResult',payload:{'圈编号':i,'应配场地':2,'合格场地':i}}));
assert.equal(compare('B26').value,'1个');
data.index=[['a',20,1,true],['a',20,1,true],['b',40,3,true],['c',10,1,false]].map(([key,time,weight,valid])=>
  ({projectId:1,code:'B31',dataType:'indicatorResult',payload:{'匿名样本':key,'单程时耗秒':time*60,'样本权重':weight,'有效标记':valid}}));
assert.equal(compare('B31').value,'35.00分钟');
delete data.index;
approve('H01',{mode:'对象去重',grading:'band',limitA:5,limitB:10});
approve('B24',{mode:'分子分母复算',top:'7',bottom:'8'});
approve('B25',{mode:'分项加权',score0:100,score1:60,score2:80,weight0:50,weight1:20,weight2:30});
approve('C40',{mode:'分子分母复算',top:3,bottom:4});
approve('C51',{mode:'分子分母复算',top:'8',bottom:'10'});
approve('C56',{mode:'分子分母复算',top:'220',bottom:'10',raw:{'C56.02':'8'}});
assert.equal(row('C40').value,'75.00%');
assert.equal(row('H01').ratio,'50.00%');
assert.equal(row('H01').grade,'不足');
assert.equal(row('B24').value,'87.50%');
assert.equal(row('B25').value,'86.00%');
const book=read();
assert.equal(book.chapters.length,11);
const items=book.chapters.flatMap(c=>c.items);
const table=n=>items.find(t=>t.table===n);
for(const i of [7,24]){
  const row=table(i).rows.find(r=>r[2].includes('老旧小区改造完成率'));
  assert.equal(row[3],'80.00%');
  assert.equal(row.at(-1),'中等');
}
assert.equal(table(14).rows[0][3],'1栋');
assert.equal(table(21).rows[0][3],'1栋');
assert.equal(table(23).rows[0][3],'87.50%');
assert.equal(table(33).rows[0][3],'加固');
assert.equal(table(25).rows.length,1);
assert.equal(book.figures.F51.photo,'img');
assert.match(items.find(v=>v.p===794).text,/50.00%/);
assert.doesNotMatch(JSON.stringify(book.chapters),/绵阳|科技城新区|安昌河|华瑞汽车/);
const doc={state:'初稿',chapters:book.chapters,figures:book.figures,title:book.title,results:book.results.map(({code,value})=>({code,value})),warnings:book.warnings};
const report=buildReportSnapshot({project,issues:[],analyses:[],photos:[],existing:[],healthReport:doc});
assert.equal(report.snapshot.healthReport.title,book.title);
assert.throws(()=>buildReportSnapshot({project,issues:[],analyses:[],photos:[],existing:[],healthReport:{...doc,state:'定稿'}}));
const blank=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const bytes=Buffer.from(await (await HealthWord.render(doc,()=>'/photo',()=>blank)).arrayBuffer());
if(process.argv[2])fs.writeFileSync(process.argv[2],bytes);
const z=await JSZip.loadAsync(bytes);
const xml=await z.file('word/document.xml').async('string');
assert.equal((xml.match(/<w:tbl>/g)||[]).length,33);
assert.equal((xml.match(/<w:sectPr\b/g)||[]).length,6);
assert.equal((xml.match(/<w:drawing>/g)||[]).length,68);
assert.doesNotMatch(xml,/@@[PT]|绵阳|科技城新区|安昌河|华瑞汽车/);
assert.match(xml,/87.50%/);
assert.ok(xml.includes('需改造的老旧小区总数 10个，已完成改造的小区数 8个'));
assert.ok(xml.includes('本期值为80.00%，评价为中等'));
assert.ok(xml.includes('平台覆盖率 80.00%'));
assert.ok(xml.includes('本期值为22.00件/平方千米，评价为中等'));
assert.match(xml,/演示甲 &amp; 乙/);
project.healthBook.signoff={4:book.chapters[4].fingerprint};
assert.ok(read().chapters[4].approved);
data.issues[0].buildingId='c';
assert.equal(row('H01').state,'待复核');
assert.equal(row('H01').value,'待复核');
assert.equal(row('B24').value,'87.50%');
assert.ok(!read().chapters[4].approved);
assert.equal(table(14).rows[0][3],'1栋');
console.log('PASS indicators, isolation, de-duplication, stale data, preview, Word and snapshots');

