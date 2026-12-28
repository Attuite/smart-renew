(function(){
  'use strict';
  // Word 表 10 顺序。地图仅能筛查设施分布，不能证明床位、面积、功能或开放条件。
  const services=[
    ['school','中学',/中学|初中|初级中等|九年(一贯)?制学校|[一二三四五六七八九十百\d]中(?:学|校区|$)/,1000,'中学教育','B24'],
    ['sport','运动场地',/运动场|体育场|体育馆|足球场|篮球场|球类场地|多功能球场/,1000,'体育设施'],
    ['elder','养老服务',/养老|日间照料|敬老院|长者服务|老年人服务|助残服务|颐养/,0,'养老服务'],
    ['health','医疗卫生',/医院|社区卫生服务|卫生院|卫生服务中心/,1000,'医疗卫生'],
    ['shop','商业服务',/商场|购物中心|超市|商业中心|餐厅|饭店|银行|邮政局|邮政所|电信营业厅/,500,'商业服务'],
    ['park','公园绿地',/公园|游园|绿地广场|公共绿地/,500,'公园绿地','B28'],
    ['center','综合服务中心',/社区.{0,6}服务(中心|站)|综合服务中心|党群服务|街道办事处|文化活动中心|司法所/,1000,'综合服务'],
    ['library','图书馆',/图书馆/,0,'图书馆']
  ];
  const coord=p=>p&&[p.lng,p.lat].every(v=>v!=null&&v!==''&&Number.isFinite(+v))&&Math.abs(+p.lng)<=180&&Math.abs(+p.lat)<=90&&(+p.lng||+p.lat);
  function distance(a,b){
    const r=Math.PI/180;
    const n=Math.sin((a.lat-b.lat)*r/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((a.lng-b.lng)*r/2)**2;
    return 12742000*Math.asin(Math.min(1,Math.sqrt(n)));
  }
  function match(name){
    if(!name||/托管|学生之家|自助银行|家属[院区楼]|养老保险|充电|快递柜|智能柜|丰巢|流动图书馆|公园[-－]|停车场|出入口|公交站|幼儿园|培训|宠物|整形|口腔|药店|售楼|宿舍|ATM|驿站|退役军人|社保服务窗口|运营管理|体验中心|办公楼|看台|旗舰店|地产|[0-9]+(号楼|栋|号仓)|文创公园|体育场店|体育场训练|体育场游泳馆|公园\d+坪|中学[东南西北]\(/.test(name))return '';
    // A nearby landmark in a branch name is not the facility itself.
    name=name.split(/[（(]/)[0];
    if(/社区卫生服务/.test(name))return 'health';
    if(/体育公园/.test(name))return 'park';
    return services.find(row=>row[2].test(name))?.[0]||'';
  }
  // Keep map-only measurements separate from the eight B25 service types.
  // A label records what was actually queried, including empty and truncated searches.
  const extraRules={
    care:['托育照护',/托育|托儿所|托幼|婴幼儿照护/],
    kindergarten:['幼儿园',/幼儿园|幼稚园|保育院/],
    primary:['小学',/小学|九年(一贯)?制学校/],
    activity:['公共活动场地',/健身广场|健身场地|社区活动中心|运动公园|社区广场|休闲广场/],
    culture:['文化活动',/文化活动中心|文化馆|青少年宫|老年活动中心|文化活动站|群众艺术馆/],
    crossing:['桥隧通道',/大桥$|跨河桥$|过河隧道$|跨河隧道$|[^天立高]桥$/],
    business:['老旧商业',/商业街区?$|步行街区?$|商业步行街$|批发市场$/],
    industry:['老旧厂区',/工业园区?$|产业园区?$|厂区$|工业遗址|老厂房$|工业基地$/],
    district:['街区活力',/历史(文化)?街区|文化街区$|老街$|老旧街区$|传统街区$/],
    fire:['消防站点',/消防救援站|消防站$|消防救援大队$/]
  };
  function extraKey(p){
    if(!p.name||/托管|培训|充电|停车场|家属|售楼|公交站|出入口|地铁站|立交桥|人行天桥|高架桥|过街天桥|[东西南北正]门|门卫|幼儿园店|小学店|旗舰店|便民店|宿舍|快递柜|微型消防站/.test(p.name))return;
    const name=p.name.split(/[（(]/)[0];
    for(const [key,[label,pattern]] of Object.entries(extraRules)){
      if(label===p.label&&pattern.test(name))return key;
    }
  }
  // Classify before the map groups neighbouring POIs. Two services can share an address.
  function snapshot(points,labels,incomplete,boundary){
    const complete=services.filter(s=>labels.has(s[4])&&!incomplete.has(s[4])).map(s=>s[0]);
    const locations=[],extra=[];
    const seen=new Set();
    for(const p of points){
      if(!coord(p))continue;
      const id=p.id||[p.name,p.lng,p.lat].join('|');
      const other=extraKey(p);
      if(other&&!seen.has(other+id)){
        seen.add(other+id);
        extra.push([other,p.name,+p.lng,+p.lat,p.outside?1:0]);
      }
      const key=match(p.name);
      if(!key||seen.has(key+id))continue;
      seen.add(key+id);
      locations.push([key,p.name,+p.lng,+p.lat,p.outside?1:0]);
    }
    return {locations,complete,extra,labels:[...labels],incomplete:[...incomplete],boundary:boundary?.length?HealthCore.fingerprint(boundary):''};
  }
  function mapsFor(p){
    const maps={...p.communityAnalyses};
    if(p.communityAnalysis)maps[p.communityAnalysis.dimension||'community']=p.communityAnalysis;
    return maps;
  }
  // Store human corrections separately from the two original search snapshots.
  // A new search can reorder points. Only apply a correction when all its
  // members still match, inside this project and in the same facility type.
  const siteId=p=>HealthCore.fingerprint([p.name,+p.lng,+p.lat]);
  // Keep the original sketch keys so existing drawings can follow their exact
  // project + facility, including merged stadiums, without measuring again.
  function measurementId(p){
    const point=q=>[q.name,+q.lng,+q.lat];
    return HealthCore.fingerprint(p.members?['merged',p.members.map(point)]:point(p));
  }
  function validMeasurement(v){
    return Number.isFinite(v?.area)&&v.area>0&&Array.isArray(v.path)&&v.path.length>=3&&
      v.path.every(pt=>Array.isArray(pt)&&coord({lng:pt[0],lat:pt[1]}));
  }
  function measurement(project,p){
    const saved=project.sportsMeasurements?.[measurementId(p)];
    return validMeasurement(saved)?saved:null;
  }
  function corrected(project,type,points){
    const rules=project.facilityMerges?.filter(r=>r.type===type);
    if(!rules?.length)return points;
    const available=new Map(points.filter(p=>!p.outside&&coord(p)).map(p=>[siteId(p),p]));
    const changes=new Map();
    for(const rule of rules){
      if(!Array.isArray(rule.ids)||rule.ids.length<2||!rule.name)continue;
      const members=rule.ids.map(id=>available.get(id));
      if(members.some(p=>!p||changes.has(p)))continue;
      const primary=available.get(rule.primary);
      if(!members.includes(primary))continue;
      const merged={...primary,name:rule.name,members};
      for(const p of members)changes.set(p,p===primary?merged:null);
    }
    return points.map(p=>changes.has(p)?changes.get(p):p).filter(Boolean);
  }
  // name === null explicitly splits a merged facility back into the source points.
  function changeFacilities(project,layer,indices,name){
    const selected=[...new Set(indices)].map(i=>layer.points[i]);
    if(!selected.length||selected.some(p=>!p||p.outside||!coord(p)))throw Error('请选择范围内的有效点位');
    const type=layer.type||selected[0].type;
    if(!type||selected.some(p=>(layer.type||p.type)!==type))throw Error('请只勾选同一类别的设施');
    const ids=[...new Set(selected.flatMap(p=>p.members||[p]).map(siteId))].sort();
    const merges=(project.facilityMerges||[]).filter(r=>r.type!==type||!r.ids.some(id=>ids.includes(id)));
    if(name===null){
      if(selected.length!==1||!selected[0].members)throw Error('该设施尚未合并');
    }else{
      if(selected.length<2||ids.length<2)throw Error('请至少选择两处');
      name=name.trim();
      if(!name||name.length>100)throw Error('请填写 1 至 100 字的设施名称');
      const primary=selected.find(p=>p.name===name)||selected.reduce((a,b)=>a.name.length<=b.name.length?a:b);
      const source=primary.members?.find(p=>p.lng===primary.lng&&p.lat===primary.lat)||primary;
      merges.push({type,ids,primary:siteId(source),name});
    }
    return {...project,facilityMerges:merges};
  }
  function derive(project,maps){
    const points=(project.residentialInventory?.items||[]).filter(o=>o&&o.status!=='deleted'&&!o.retired)
      .map(o=>{const pt=coord(o)?o:o.members?.find(coord);return pt&&{lng:pt.lng,lat:pt.lat,name:o.name,id:o.id}}).filter(coord);
    const groups=Object.fromEntries(services.map(([key])=>[key,[]]));
    const complete=new Set(),sources=[],searched=new Set(),partial=new Set(),valid={};
    const extra=Object.fromEntries(Object.keys(extraRules).map(key=>[key,[]]));
    let outdated=false;
    const boundary=HealthCore.fingerprint(project.scopeBoundary||[]);
    for(const dim of ['block','community']){
      const m=maps[dim];
      if(!m)continue;
      const snap=m.healthSpatial;
      if((snap?.boundary&&snap.boundary!==boundary)||(m.scopeMode==='circle'&&project.scopeBoundary?.length>=3)){
        outdated=true;continue;
      }
      if(m.scopeMode==='circle'&&maps.block&&m!==maps.block&&
        (maps.block.scopeMode!=='circle'||m.radiusKm!==maps.block.radiusKm||String(m.center)!==String(maps.block.center)))continue;
      sources.push([dim,m.timestamp,m.scopeMode,m.center,m.radiusKm]);
      for(const key of snap?.complete||[])complete.add(key);
      valid[dim]=m;
      for(const label of snap?.labels||[])searched.add(label);
      for(const label of snap?.incomplete||[])partial.add(label);
      for(const [key,name,lng,lat,outside] of snap?.extra||[]){
        const places=extra[key],place={name,lng,lat,outside:!!outside};
        if(!Array.isArray(places)||!coord(place)||!name)continue;
        // Filter themed shops and sub-buildings before merging neighbouring points.
        if(key==='culture'&&!/文化活动中心$|文化活动站$|青少年宫$|老年活动中心$|群众艺术馆$|[省市区县](民族)?文化馆(.*馆区)?$|^文化馆$/.test(name.split(/[（(]/)[0]))continue;
        if(!places.some(q=>q.outside===place.outside&&distance(place,q)<25))places.push(place);
      }
      if(!snap&&maps.block?.healthSpatial)continue;
      const rows=snap?.locations||Object.values(m.facilities||{}).flat().map(item=>{
        const p=typeof item==='string'?{name:item}:item;
        return [match(p?.name),p?.name,p?.lng,p?.lat,0];
      });
      for(const [key,name,lng,lat,outside] of rows){
        const group=groups[key];
        if(!Array.isArray(group)||!name||match(name)!==key)continue;
        const p={name,lng,lat,outside:!!outside};
        const existing=group.find(q=>coord(p)&&coord(q)?distance(p,q)<25&&p.outside===q.outside:q.name===name);
        if(!existing)group.push(p);
        else if(!coord(existing)&&coord(p))Object.assign(existing,p);
      }
    }
    const circle=valid.block||valid.community;
    const homes=circle?.scopeMode==='circle'?points.filter(p=>distance(p,{lng:circle.center?.[0],lat:circle.center?.[1]})<=1000*circle.radiusKm):points;
    const basis=HealthCore.fingerprint([sources,groups,[...complete],homes.map(p=>[p.lng,p.lat])]);
    for(const collection of [groups,extra]){
      for(const key of Object.keys(collection))collection[key]=corrected(project,key,collection[key]);
    }
    const rows=services.map(([key,label,,radius,,code])=>{
      const all=groups[key],inside=all.filter(p=>!p.outside);
      const loc=all.filter(coord);
      const surveyed=complete.has(key);
      const covered=radius&&homes.length&&(surveyed||loc.length)?
        homes.filter(h=>loc.some(p=>distance(h,p)<=radius)).length:null;
      const coverage=covered==null?null:+(100*covered/homes.length).toFixed(2);
      let pass=inside.length?true:surveyed?false:null;
      // Use full point coverage as a conservative spatial screen where T10 specifies
      // only a radius. A single hit cannot stand for a whole project.
      if(pass&&coverage!=null)pass=code?coverage>=(key==='school'?80:85):covered===homes.length;
      if(!surveyed&&(!pass||!loc.length))pass=null;
      if(radius&&inside.length&&!inside.some(coord))pass=null;
      let reason=!inside.length?(surveyed?'范围内未检出':sources.length?'待补检索':'待分析'):
        coverage!=null?`${radius}m 覆盖 ${coverage}%`:'范围内已检出';
      if(!surveyed&&inside.length)reason+='（部分）';
      if(inside.length&&radius&&(coverage==null||!inside.some(coord))){pass=null;reason='缺少小区或设施坐标'}
      return {key,label,code,radius,count:inside.length,names:inside.map(p=>p.name),surveyed,coverage,covered,total:homes.length,pass,reason};
    });
    const layers={};
    const serviceLayer=([key,label])=>{
      const row=rows.find(r=>r.key===key);
      return {label,type:key,points:groups[key].filter(p=>!p.outside&&coord(p)),count:row.surveyed||row.count?row.count:undefined};
    };
    layers.B25=services.map(serviceLayer);
    for(const service of services)if(service[5])layers[service[5]]=[serviceLayer(service)];
    const metrics=measure({groups,extra,homes,valid,searched,partial,complete,layers});
    // Only count the drawings attached to the current, deduplicated layer.
    // A merged site never inherits the sum of its constituents (or vice versa).
    const metric=metrics.C35;
    if(metric){
      const drawings=layers.C35[0].points.map(p=>measurement(project,p)).filter(Boolean);
      if(drawings.length){
        const total=drawings.reduce((sum,d)=>sum+d.area,0);
        metric.area=+total.toFixed(2);
        metric.measured=drawings.length;
        metric.drawingBasis=HealthCore.fingerprint(drawings);
        metric.summary=metric.area.toLocaleString('zh-CN',{maximumFractionDigits:2})+' ㎡';
        metric.status=metric.measured===metric.count?'已量取':'已量 '+metric.measured+'/'+metric.count+' 处';
        metric.reason=metric.measured===metric.count?'已量取体育场地面积，按常住人口计算人均值。':'还剩 '+(metric.count-metric.measured)+' 处未量面积。';
      }
    }
    if(metric&&globalThis.HealthStandards?.isNew(project))metric.reason='量取面积含存量，请使用连续两个年度的场地总面积计算差额。';
    const categories={M16:[5,'停车场'],M17:[6,'汽车充电'],M18:[7,'电动自行车充电'],C39:[9,'步行道'],M22:[10,'垃圾分类设施'],M23:[11,'物业小区'],M24:[12,'智慧设施']};
    const stored=project.communityMapPoints?.community;
    for(const [code,[cat,label]] of Object.entries(categories)){
      const list=valid.community&&stored?.timestamp===valid.community.timestamp?stored?.points?.['cat'+cat]:null;
      const raw=(list||[]).map(([name,lng,lat])=>({name,lng,lat})).filter(coord);
      const sites=corrected(project,code,raw),saved=valid.community?.counts?.['cat'+cat];
      const count=saved==null?undefined:saved-(raw.length-sites.length);
      layers[code]=[{label,type:code,points:sites,count}];
      if(metrics[code]&&count!==saved)Object.assign(metrics[code],{count,summary:'检出 '+count+' 处'});
    }
    return {rows,sources,outdated,metrics,layers,basis,valid};
  }
  // Supplemental POI readings are not official indicator values. In particular
  // neither a missing service point nor a candidate site is a confirmed defect.
  function measure({groups,extra,homes,valid,searched,partial,complete,layers}){
    const metrics={};
    const known=key=>extraRules[key]?searched.has(extraRules[key][0]):complete.has(key);
    const coords=key=>(extra[key]||groups[key]).filter(coord);
    const dedup=places=>{
      const out=[];
      for(const p of places){
        if(!out.some(q=>q.outside===p.outside&&distance(p,q)<25))out.push(p);
      }
      return out;
    };
    const count=(code,key,label,reason)=>{
      const sites=coords(key).filter(p=>!p.outside);
      layers[code]=[{label,type:key,points:[]}];
      if(!known(key)&&!sites.length)return;
      const incomplete=!known(key)||partial.has(extraRules[key]?.[0]);
      if(incomplete&&!sites.length)return;
      // Several entrances or labels can refer to one street or park.
      const unique=new Map();
      for(const p of sites){
        const name=p.members?p.name:p.name.split(/[（(]/)[0].trim();
        const id=p.members?p:name;
        if(name&&!unique.has(id))unique.set(id,{p,name});
      }
      const names=[...unique.values()].map(v=>v.name);
      layers[code][0].points=[...unique.values()].map(v=>v.p);
      metrics[code]={label,reason,incomplete,names,count:names.length,
        summary:names.length?'候选 '+names.length+' 处':'未检出候选',status:'待认定'};
    };
    const coverage=(code,key,radius,label,reason,filter=()=>true)=>{
      const keys=Array.isArray(key)?key:[key];
      const sites=dedup(keys.flatMap(k=>coords(k).map(p=>keys.length>1?{...p,type:k}:p))
        .filter(p=>p.members?p.members.some(m=>filter(m.name)):filter(p.name)));
      const incomplete=keys.some(k=>!known(k)||partial.has(extraRules[k]?.[0]));
      const inside=sites.filter(p=>!p.outside);
      layers[code]=[{label,type:keys.length===1?keys[0]:null,points:inside}];
      if(!homes.length){
        if(inside.length)metrics[code]={label,reason,incomplete,count:inside.length,names:inside.map(p=>p.name),
          summary:'候选 '+inside.length+' 处',status:'待补小区坐标'};
        return;
      }
      if(!sites.length&&incomplete)return;
      const uncovered=homes.filter(h=>!sites.some(p=>distance(p,h)<=radius));
      const total=homes.length,covered=total-uncovered.length;
      const rate=(100*covered/total).toFixed(2)+'%';
      const community=code.startsWith('M');
      metrics[code]={label,reason,radius,incomplete,total,covered,rate,count:inside.length,
        names:inside.map(p=>p.name),outside:sites.length-inside.length,
        uncovered:uncovered.map(p=>p.name||p.id||'未命名小区'),
        summary:community?'未覆盖 '+uncovered.length+' 个':'覆盖 '+rate,status:'地图初筛'};
    };
    // Service distances from the project's Word report (M11–15, M19–21 and T10).
    coverage('M11','elder',500,'养老服务','还需核对人口、服务规模和功能。');
    coverage('M12','care',500,'托育设施','还需核对托育资质、托位和服务人口。');
    coverage('M13','kindergarten',300,'幼儿园','还需核对班数、用地和有效学位。');
    coverage('M14','primary',500,'小学','还需核对学区、学位和适龄人口。');
    coverage('M15','shop',500,'便民商业','还需核对营业状态及便民业态组合。');
    coverage('M19','center',500,'社区综合服务站','还需核对服务站面积和服务内容。',n=>!/电信|联通|移动|退役军人/.test(n)&&/社区(综合|便民|党群)?服务(中心|站)|党群服务中心/.test(n));
    coverage('M20','health',500,'社区卫生服务站','还需核对诊疗资质、面积及功能。',n=>/卫生服务(中心|站)$/.test(n.split(/[（(]/)[0]));
    coverage('M21',['activity','sport','park'],500,'公共活动场地','还需核对净面积和开放条件。');
    coverage('B26','sport',1000,'运动场地','运动场、体育馆和球场仅作候选。缺口按每个生活圈的应配数减合格数计算，需核实场地面积、功能和开放情况。');
    coverage('B27','culture',1000,'文化活动设施','文化馆、青少年宫等仅作候选。需核实各生活圈的应配数、建筑面积、服务功能和开放情况。');
    count('B30','crossing','桥隧','需确认是否跨河，并补齐高峰车速、慢行设施、公交接驳及评分权重。');
    if(metrics.B30?.count>1){
      const points=coords('crossing').filter(p=>!p.outside);
      const nearest=points.map(a=>Math.min(...points.filter(b=>a!==b&&b.name!==a.name).map(b=>distance(a,b))));
      const mean=Math.round(nearest.reduce((sum,n)=>sum+n,0)/points.length);
      metrics.B30.reason='候选桥隧最近邻平均直线间距约 '+mean+' 米。'+metrics.B30.reason;
    }
    count('B32','business','商业街区','需核实建成年代、经营状况及更新认定。');
    count('B33','industry','厂区','需核实用地现状、利用率及更新认定。');
    count('B34','district','老街及历史街区','需核实街区边界、改造记录及更新认定。');
    count('C35','sport','体育场地','人均面积还需要对外开放的场地面积和常住人口。');
    count('C36','culture','文化设施','人均面积还需要合格公共文化设施面积和常住人口。');
    count('C41','park','公园绿地','人均面积还需要有效绿地面积和常住人口。');
    count('C48','fire','消防站点','正式覆盖率需使用消防服务区和建设用地的相交面积。');
    for(const [code,cat,label,reason] of [
      ['M16','cat5','停车场','需逐小区核对需求量和有效泊位数。'],
      ['M17','cat6','汽车充电','需逐小区核对需求量和可用桩数。'],
      ['M18','cat7','电动自行车充电','需核对设施归属、合规性和可用端口。'],
      ['M22','cat10','垃圾分类设施','需逐小区核查分类投放和清运情况。'],
      ['M23','cat11','物业管理小区','需核对小区名册与实际物业管理情况。'],
      ['M24','cat12','智能化设施','需核查设备运行情况及改造需求。'],
      ['C39','cat9','步行道','需核查慢行路段长度、通行条件和达标长度。']
    ]){
      const n=valid.community?.counts?.[cat];
      const incomplete=partial.has(label)||!searched.has(label);
      if(!Number.isInteger(n)||n<0||(!n&&incomplete))continue;
      metrics[code]={label,reason,incomplete,count:n,summary:'检出 '+n+' 处',status:'待核供需',pointsOnly:true};
    }
    // Parking, charging and management layers use the exact stored map category.
    // No category coordinates in a legacy snapshot means an empty layer, never all POIs.
    return metrics;
  }
  function lifeCircle(view,results){
    const rows=view.rows.map(row=>{
      const t=row.code&&results.find(r=>r.code===row.code);
      if(t?.ok&&t.state!=='不适用'&&t.x.mode!=='空间分析'&&row.count){
        const c=HealthCore.comparison(t);
        if(c.kind!=='pending')return {...row,pass:c.kind==='pass',reason:`${t.code} 核定 ${t.value}`,verified:t.value};
      }
      return row;
    });
    const missing=rows.filter(r=>r.pass==null).length,passed=rows.filter(r=>r.pass).length;
    return {rows,missing,passed,value:missing?null:(100*passed/8).toFixed(2),outdated:view.outdated};
  }
  globalThis.HealthSpatial={snapshot,mapsFor,derive,lifeCircle,changeFacilities,measurementId,measurement,validMeasurement};
})();
