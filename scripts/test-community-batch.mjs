import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import '../assets/community-batch.js';
import '../assets/health-spatial.js';
import '../assets/health-core.js';

// Exercise the browser adapter against the real project category sets without
// contacting the map service or reading/writing a user's saved projects.
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const part=(a,b)=>{
  const i=html.indexOf(a),j=html.indexOf(b,i);
  assert(i>=0&&j>i,a);
  return html.slice(i,j);
};
const project={id:123,scopeBoundary:[[108,34],[108.02,34],[108.02,34.02],[108,34.02]],
  residentialInventory:{items:[{id:'a',name:'甲',lng:108.01,lat:34.01},{id:'b',name:'乙',lng:108.019,lat:34.019}]}};
let db=structuredClone(project),writes=0,queries=[];
const context=vm.createContext({
  HealthCore,HealthSpatial,CommunityBatch:{...CommunityBatch,collect:args=>CommunityBatch.collect({...args,interval:0})},
  setTimeout,clearTimeout,ensureAMapPlugins:async()=>{},freshCommunityProject:async()=>structuredClone(db),
  saveProject:async p=>{db=structuredClone(p);writes++},
  AMap:{PlaceSearch:class{
    constructor(options){this.page=options.pageIndex}
    searchNearBy(word,center,radius,callback){
      queries.push(word+'-'+this.page);
      const names={'幼儿园':'幸福幼儿园','小学':'幸福小学','中学':'光明中学','运动场':'多功能运动场','公园':'市民公园',
        '文化活动中心':'街道文化活动中心','社区卫生服务站':'幸福社区卫生服务站','社区服务中心':'幸福社区服务中心',
        '商业街':'南街商业街','工业园':'东工业园','历史街区':'南历史街区','大桥':'滨河大桥','跨河桥':'长河跨河桥'};
      if(!names[word])return callback('no_data');
      const lng=word==='大桥'?108.014:108.01;
      callback('complete',{poiList:{count:1,pois:[{id:word,name:names[word],location:{lng,lat:34.01}}]}});
    }
  }}
});
vm.runInContext([
  part('var communityCategorySets=', 'function getCommunityCategories'),
  part('function normalizeCommunityBoundary(', 'function getCommunitySearchScope'),
  part('function communityProjectScope(', 'function showStoredCommunity('),
  part('function compactCommunitySpaces(', 'function aggregateAndRender('),
  part('function communityGapSignature(', 'function buildCommunityGapPrompt('),
  ...['lngNumber','latNumber','haversineKm'].map(name=>part('function '+name+'(', '\n'))
].join('\n'),context);
const scope=context.communityProjectScope(project);
const fetchMaps=(p,force=false)=>context.syncCommunityMaps(p,scope,force);
await Promise.all([fetchMaps(project),fetchMaps(project)]);
const terms=Object.values(context.communityCategorySets).flatMap(s=>Object.values(s).flatMap(c=>c.queries.flatMap(q=>q.keyword.split('|'))));
assert.equal(queries.length,new Set(terms).size);
assert.ok(queries.length<terms.length);
assert.equal(writes,1);
const size=queries.length;
assert.equal((await fetchMaps(db)).reused,true);
assert.equal(queries.length,size);
assert.equal(writes,1);
for(const d of ['block','community']){
  const m=db.communityAnalyses[d];
  assert(m.spaceTotal>0);
  const recovered=CommunityBatch.unpack(db,m,context.communityCategorySets,()=>0);
  assert(!recovered.legacy);
  assert.equal(Object.values(recovered.results).flat().length,m.spaceTotal);
}
const view=HealthSpatial.derive(db,db.communityAnalyses);
// The map uses the indicator's own candidates, never all points in the parent category.
assert.equal(view.layers.B25.length,8);
assert.deepEqual(view.layers.C35[0].points.map(p=>p.name),['多功能运动场']);
assert.equal(view.layers.C35[0].points.length,view.metrics.C35.count);
assert.deepEqual(view.layers.B26[0].points,view.layers.C35[0].points);
assert.deepEqual(view.layers.B24[0].points.map(p=>p.name),['光明中学']);
assert.deepEqual(view.layers.B28[0].points.map(p=>p.name),['市民公园']);
assert.equal(view.layers.M13[0].points[0].name,'幸福幼儿园');
assert.deepEqual(HealthSpatial.mapsFor(db),db.communityAnalyses);
const sample=structuredClone(db);
sample.communityAnalyses.block.healthSpatial.locations.push(
  ['sport','范围外体育场',108.04,34.01,1],['sport','多功能运动场',108.011,34.01,0],
  ['sport','体育场停车场',108.013,34.01,0],['sport','缺少坐标体育场',null,34.01,0]);
const filtered=HealthSpatial.derive(sample,HealthSpatial.mapsFor(sample));
assert.deepEqual(filtered.layers.C35[0].points.map(p=>p.name),filtered.metrics.C35.names);
assert.equal(filtered.layers.C35[0].points.length,1);
assert.equal(queries.length,size);
const routing={window:{}};
vm.runInNewContext(fs.readFileSync(new URL('../assets/site-structure.js',import.meta.url),'utf8'),routing);
const {parse,projectHash}=routing.window.SmartRenewStructure;
assert.equal(parse(projectHash(123,'community')+'/C35').indicator,'C35');
assert.equal(parse(projectHash(123,'indicators')+'/C35').indicator,'C35');
assert.equal(parse(projectHash(123,'community')).indicator,'');
assert.equal(parse(projectHash(123,'community')+'/bad').indicator,'');
for(const k of ['B26','B27','M13','M14','M19','M20']){
  assert.equal(view.metrics[k].covered,1,k);
  assert.equal(view.metrics[k].uncovered[0],'乙');
}
assert.equal(view.metrics.B26.count,1);
assert.equal(view.metrics.B30.count,2);
assert.match(view.metrics.B30.reason,/平均直线间距/);
for(const k of ['B32','B33','B34'])assert.equal(view.metrics[k].count,1);
assert.equal(view.metrics.B29,undefined);
const other={...scope,boundary:scope.boundary.slice(1)};
assert.deepEqual(CommunityBatch.saved(db,other),{});
assert.deepEqual(HealthSpatial.derive({...db,scopeBoundary:other.boundary},db.communityAnalyses).metrics,{});
assert.equal(HealthSpatial.derive({...db,scopeBoundary:other.boundary},db.communityAnalyses).layers.C35[0].points.length,0);
delete db.communityAnalyses.community;
queries=[];
await fetchMaps(db);
assert(queries.includes('小学-1'));
assert(!queries.includes('图书馆-1'));
assert.equal(writes,2);
queries=[];
await fetchMaps(db,true);
assert.equal(queries.length,size);
assert.equal(writes,3);
console.log('PASS one batch, '+terms.length+' keyword uses, '+size+' unique calls, cache reuse, missing dimension, spatial readings');

