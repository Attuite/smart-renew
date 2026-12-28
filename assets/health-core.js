(function(){
  'use strict';
  // 城研 LAB health_report.compose / health-work 核算规则，输入来自智更项目档案。
  const dimensions=['住房','小区','街区','城区'];
  // 原始量序号按现行标准核对，特别是 C40、C48 和 C56。
  const pairs={B24:[6,7],B28:[5,6],C35:[3,4],C36:[3,4],C37:[3,5],C38:[4,5],C39:[5,6],C40:[3,4],
    C41:[3,4],C42:[5,4],C43:[4,3],C47:[4,5],C48:[5,6],C52:[5,6],C56:[3,1]};
  // These are aggregate counts, separate from the original per-object fields
  // (e.g. an acceptance date or a year is never a count of communities).
  const totals={
    C44:['已挂牌并建档的数量','认定的历史街区和历史建筑总数','处','挂牌建档率'],
    C51:['已完成改造的小区数','需改造的老旧小区总数','个','改造完成率'],
    C53:['已完成改造的城中村数','需改造的城中村总数','个','改造完成率'],
    C54:['已接入监测的项目数','应监测的在建项目总数','个','监测覆盖率'],
    C55:['已投用并接入预警的楼栋数','应接入预警的高层建筑总数','栋','预警覆盖率']
  };
  function fieldsFor(spec){
    if(spec.pairInput)return spec.fields;
    const k=spec.code,labels=totals[k];
    if(labels)return ['done','total'].map((name,i)=>({key:k+'.'+name,label:labels[i],unit:labels[2]}));
    return pairs[k]?.map(n=>spec.fields[n-1]);
  }
  const sites={community:{M11:1,M12:2,M13:3,M14:4,M16:5,M17:6,M18:7,M21:8,M22:10,M23:11,M24:12,C39:9},
    block:{B24:1,B25:1,B26:1,B27:1,B28:2,C39:3,C41:2}};
  const present=v=>v!=null&&String(v).trim()!=='';
  const numeric=v=>present(v)&&Number.isFinite(+v)&&+v>=0;
  const unique=a=>[...new Set(a.filter(present))];
  const active=a=>(a||[]).filter(x=>x&&x.status!=='deleted'&&!x.retired);
  const unitCode=value=>{
    const text=String(value||'').toUpperCase().trim();
    const match=text.match(/^PRB-(0[1-6])-\d+$/)||text.match(/^IND-HOUSE-0(\d\d)$/);
    return match?'H'+match[1]:text;
  };
  function fingerprint(value){
    // Stable across key order changes when storage serializes project objects.
    const str=JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
      Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
    let a=2166136261,b=5381;
    for(let i=0;i<str.length;i++){
      a=Math.imul(a^str.charCodeAt(i),16777619);
      b=Math.imul(b,33)^str.charCodeAt(i);
    }
    return `${str.length}-${a>>>0}-${b>>>0}`;
  }
  // These three denominators refer to the whole project area. Community,
  // catchment and school-age populations have different boundaries.
  const residentCodes=['C35','C36','C41'];
  const validResidents=v=>/^\d+$/.test(String(v).trim())&&Number.isSafeInteger(+v)&&+v>0;
  function residentsFor(p,imports=[]){
    const batch=p.healthBook||{};
    const period=String(batch.meta?.period||p.plannedPeriod||batch.meta?.year||'').trim();
    const boundary=p.scopeBoundary?.length>=3?p.scopeBoundary:[p.administrativeArea,p.area,p.scope];
    const key=fingerprint([String(p.id),boundary,period]);
    const record=batch.scopeResidents?.[key];
    const info={key,period,count:'',source:'',conflict:false};
    if(record)return {...info,count:validResidents(record.count)?String(+record.count):'',source:record.source||''};
    // Never carry a previous scope's totals over to a different polygon or period.
    if(batch.scopeResidents)return info;
    const values=new Set();
    for(const code of globalThis.HealthStandards?.isNew(p)?[]:residentCodes){
      const prev=batch.results?.[code];
      if(prev?.mode==='不适用')continue;
      const rawKey=code+'.04';
      const take=v=>{if(validResidents(v))values.add(String(+v))};
      if(prev?.mode==='分子分母复算')take(prev.bottom);
      take(prev?.raw?.[rawKey]);
      for(const it of imports){
        const a=it.payload||{};
        if(unitCode(a['指标编码']||it.code)!==code)continue;
        const date=a['统计期']||a['调查期'];
        if(date&&String(date)!==period)continue;
        take(a.raw?.[rawKey]??a[rawKey]??a['常住人口']);
      }
    }
    if(values.size===1)return {...info,count:[...values][0],source:'原有片区指标记录'};
    return {...info,conflict:values.size>1};
  }
  function setResidents(p,count,source=''){
    const current=residentsFor(p),batch=p.healthBook||{};
    const text=String(count??'').trim();
    if(text&&!validResidents(text))throw Error('请填写正整数人数，没有数据时留空');
    const record={count:text?String(+text):'',source:String(source).trim(),period:current.period};
    const results={...batch.results};
    for(const k of globalThis.HealthStandards?.isNew(p)?[]:residentCodes){
      if(!results[k])continue;
      const item={...results[k],raw:{...results[k].raw}};
      delete item.bottom;
      delete item.populationEntered;
      delete item.raw[k+'.04'];
      results[k]=item;
    }
    return {...batch,results,scopeResidents:{...batch.scopeResidents,[current.key]:record}};
  }
  function sources(data){
    const {project:p}=data;
    const own=rows=>active(rows).filter(x=>String(x.projectId)===String(p.id));
    const estates=active(p.residentialInventory?.items).map((o,i)=>{
      const buildings=active(o.buildings);
      const count=buildings.length||(+o.buildingCount||0);
      const homes=buildings.length?(buildings.every(b=>numeric(b.householdCount))?buildings.reduce((s,b)=>s+Number(b.householdCount),0):null):o.householdCount;
      return {id:String(o.id||o.sourceId||'community-'+(i+1)),name:o.name,count,homes,
        members:active(o.members).map(m=>String(m.id||m.sourceId)),buildings:buildings.map((b,j)=>[String(b.id||'building-'+(j+1)),b.name||j+1+'号楼'])};
    });
    const houses=estates.reduce((s,x)=>s+x.count,0),complete=!!estates.length&&estates.every(x=>x.count>0);
    const homes=estates.every(x=>numeric(x.homes))&&estates.length?estates.reduce((s,x)=>s+Number(x.homes),0):null;
    const records=own(data.records),photos=own(data.photos),official=own(data.issues);
    const analyses=new Map(records.map(x=>[String(x.id),x]));
    const roster=new Map();
    estates.forEach(o=>[o.id,...o.members].forEach(id=>roster.set(id,o)));
    const all=[],warnings=[];
    function add(x,r,formal){
      const code=unitCode(x.problemCode||x.indicatorCode),status=x.reviewStatus||'';
      if(status==='rejected'||x.status==='deleted')return;
      const estate=roster.get(String(x.communityId||r?.communityId)),building=String(x.buildingId||r?.buildingId||'');
      const b=estate?.buildings.find(([id])=>id===building);
      const image=+x.imageIndex||1;
      const photoId=x.originalPhotoId||r?.photoIds?.[image-1];
      let reason='';
      if(!formal)reason='尚未归档';
      else if(status==='pending'||(r&&r.status!=='archived'))reason='复核未完成';
      else if(!estate)reason='小区未匹配';
      else if(code.startsWith('H')&&(!building||!estate.count||(estate.buildings.length&&!b)))reason='请核对楼栋和底数';
      if(formal&&reason)warnings.push(code+' · '+(x.title||x.id)+' · '+reason);
      all.push({id:x.id,code,problem:x.problemCode,estate:estate?.id,building,
        place:[estate?.name,b?.[1]||building,x.location].filter(Boolean).join(' '),reason,
        title:x.title||x.type||x.problemCode,proof:x.evidence||x.description||x.desc||'',severity:x.severity,
        advice:x.suggestion||'',by:x.reviewerName||r?.reviewerName,record:x.analysisId||r?.id,photoId,image});
    }
    for(const issue of official){
      const r=analyses.get(String(issue.analysisId));
      if(r?.officialIssueIds?.length&&!r.officialIssueIds.map(String).includes(String(issue.id)))continue;
      if(r?.reviewIssues?.some(x=>String(x.id)===String(issue.id)&&x.reviewStatus==='rejected'))continue;
      add(issue,r,true);
    }
    for(const r of records){
      const list=r.reviewIssues?.length?r.reviewIssues:r.result?.issues||[];
      for(const x of list){
        if(official.some(o=>String(o.analysisId)===String(r.id)&&(String(o.id)===String(x.id)||!x.id)))continue;
        // Legacy archived records predating the official-issues API.
        add(x,r,r.status==='archived'&&!r.officialIssueIds?.length&&['confirmed','accepted','modified'].includes(x.reviewStatus));
      }
    }
    all.sort((a,b)=>String(a.id).localeCompare(String(b.id)));
    const maps=HealthSpatial.mapsFor(p);
    const imports=own(data.index).filter(x=>x.dataType==='indicatorResult'&&x.source!=='smart-renew'&&x.source!=='health-book');
    return {estates,houses,complete,homes,records,photos,all,warnings,maps,imports,residents:residentsFor(p,imports)};
  }
  // Only the standard column of the approved Word master (T07/T08, repeated in T23/T24).
  // The old project's measured values and ratings must never be used as defaults.
  const targets={
    B24:'≥80',B25:'≥60',B26:'=0',B27:'=0',B28:'≥85',B29:'=0',B30:'≥6',B31:'30–45',
    C35:'≥3.2',C36:'≥0.2',C37:'≥8',C38:'≥70',C39:'≥100',C40:'≥100',C41:'≥12',
    C42:'≥100',C43:'≥100',C44:'≥100',C45:'=0',C46:'=0',C47:'=0',C48:'≥75',
    C49:'=0',C51:'≥100',C52:'=0',C53:'≥100',C54:'≥100',C55:'≥100'
  };
  const categoryFormula='实际配套率 = 达标设施类别数 ÷ 8 × 100%';
  function mapReading(m){
    const base={mapOnly:true,kind:'pending',preview:true,basis:m.incomplete?'地图检索不全':'地图初筛',hint:m.reason,
      listValue:m.summary,listStatus:m.incomplete?'部分数据':m.status};
    if(m.radius)return {...base,status:`覆盖 ${m.covered} / ${m.total} 个小区`,standard:'小区点位覆盖率',target:m.rate,
      actual:'未覆盖小区',value:(m.total-m.covered)+' 个',note:m.radius+' 米直线半径'};
    return {...base,status:m.pointsOnly?'待核供需':'待核实',standard:m.label+' · 地图检出',target:m.count?m.count+' 处':'未检出',
      actual:'正式指标值',value:'待核实',note:m.pointsOnly?'地图点位':'候选点位'};
  }
  // Avoid rounding a real shortfall up to 80% or 100%, or a small
  // nonzero incident rate down to zero.
  function rateText(rate){
    const display=rate.toFixed(2);
    if(rate!==+display&&[0,80,100].includes(+display))return String(rate);
    return display;
  }
  // C56's heading uses service cases/km². The Word target, however, is
  // expressed as platform coverage. Only covered land can support this grade.
  function platformCoverage(x){
    const total=x.bottom??x.raw?.['C56.01'],covered=x.raw?.['C56.02'];
    if(!present(covered)||!present(total))return {};
    if(!numeric(covered)||!numeric(total)||+total<=0||+covered>+total)
      return {error:'平台覆盖面积应在 0 和建成区总面积之间，建成区面积须大于 0'};
    const rate=+covered/+total*100;
    return {rate,text:rateText(rate)+'%',grade:rate>=100?'优良':rate>=80?'中等':'不足'};
  }
  // Reference values in the handbook are distinct from locally approved thresholds.
  // Accept an explicit project target only, in the indicator's own unit.
  function projectGrade(exact,threshold){
    const rule=String(threshold||'').normalize('NFKC').replace(/\s/g,'').replace(/^>=/,'≥').replace(/^<=/,'≤');
    if(!rule)return {grade:'未评级',threshold:''};
    const m=rule.match(/^(≥|≤|=|>|<)(\d+(?:\.\d+)?)$/);
    if(!m||!Number.isFinite(+m[2]))return {error:'项目目标请按本项单位填写，例如 ≥80、≤6 或 =0'};
    const v=+m[2];
    const pass={'≥':exact>=v,'≤':exact<=v,'=':exact===v,'>':exact>v,'<':exact<v}[m[1]];
    return {grade:pass?'达标':'未达标',threshold:rule};
  }
  function comparison(t,x=t.x,calc=calculate(t,x),preview=false){
    if(t.edition==='2026'){
      const stale=t.state==='待复核'&&!preview;
      const graded=!stale&&['达标','未达标'].includes(calc.grade);
      const hint=stale?'口径或来源有变化，请重新核定':calc.error||calc.detail||(!x.threshold?'未设置项目目标，仅统计实测值':'按项目填写的目标判定');
      return {standard:'项目目标',target:x.threshold?x.threshold+t.unit:'未设定',basis:'项目填报',
        actual:'指标值',value:stale?'待复核':calc.value||'待补充',hint,preview:preview||!t.ok,
        kind:graded?(calc.grade==='达标'?'pass':'fail'):'pending',
        status:stale?'待复核':x.mode==='不适用'?'不适用':graded?calc.grade:calc.error?(t.mapMetric||t.facility?.count?'待核实':'待补充'):t.ok?'已核定':'待核'};
    }
    const custom=String(x.threshold||'').trim();
    const manual=!x.grading&&!!custom;
    const band=x.grading==='band'||(!manual&&!x.grading&&t.objects);
    const ratio=band||(t.objects&&manual&&/[%％]/.test(custom));
    const unit=ratio||['C39','C40'].includes(t.code)||t.unit==='％'?'%':t.unit;
    const reference=!manual&&!x.grading;
    const standard=band?'优良标准':t.code==='B25'?'标准达标率':ratio?'标准问题率':'标准值';
    const actual=t.rateName||(t.code==='B25'?'实际配套率':ratio?'实际问题率':unit==='%'?'实际比例':'实际值');
    let rule=targets[t.code]||'';
    if(reference&&band)rule=t.code[0]==='H'?'<5':'<10'; // T14/T13 优良分档
    if(x.grading==='zero')rule='=0';
    if(x.grading==='positive'||x.grading==='band')rule=numeric(x.limitA)?(band?'<':'≥')+x.limitA:'';
    if(manual)rule=custom.normalize('NFKC').replace(/\s/g,'').replace(/^>=/,'≥').replace(/^<=/,'≤')
      .replace(/^不低于|^至少/,'≥').replace(/^不高于|^不超过/,'≤').replace(/^大于/,'>').replace(/^小于/,'<');
    if(unit&&rule.endsWith(unit))rule=rule.slice(0,-unit.length);
    const range=rule.match(/^(\d+(?:\.\d+)?)%?[-–~至](\d+(?:\.\d+)?)$/);
    const single=rule.match(/^([≥≤><=]?)(\d+(?:\.\d+)?)$/);
    const basis=reference?'Word 模板参考标准':'项目评价标准';
    let op=single?.[1],limit=Number(single?.[2]);
    if(single&&!op)op=limit===0?'=':targets[t.code]?.match(/^[≥≤><=]/)?.[0]||'';
    const target=single?(op==='='?'':op)+single[2]+unit:range?range[1]+'–'+range[2]+unit:rule?custom:'未设定';
    let value=calc.error?'':calc.value;
    if(ratio){
      value=calc.ratio||'';
      if(!value&&!calc.error&&x.mode==='台账录入'&&t.complete&&t.fullCount)
        value=(100*Number(x.entry)/t.fullCount).toFixed(2)+'%';
    }
    const stale=!preview&&t.state==='待复核';
    const result={standard,actual,target,value:value||'待补充',basis,preview:preview||!t.ok,kind:'pending'};
    if(x.mode==='不适用')return {...result,value:'—',status:'不适用',hint:'本项不参与评价'};
    if(stale&&!x.auto&&!(t.residents&&x.mode==='分子分母复算'))return {...result,value:'待复核',status:'待复核',hint:'数据来源已变化，请重新核定'};
    if(t.code==='C56'&&reference){
      const coverage=platformCoverage(x);
      const info={...result,standard:'平台覆盖目标',target:'100%',referenceTarget:'覆盖率 100%',actual:'办件密度'};
      if(!value||coverage.error)return {...info,status:coverage.error?'请检查面积':'待录入',hint:coverage.error||'填写有效办件数和建成区面积，补充平台覆盖面积后自动评级'};
      if(coverage.rate==null)return {...info,status:'待补覆盖面积',hint:'办件密度已算出，评级还需要平台覆盖面积'};
      const pass=coverage.rate>=100;
      return {...info,actual:'平台覆盖率',value:coverage.text,status:pass?'已达标':'未达标',kind:pass?'pass':'fail',hint:'办件密度 '+value,
        listValue:value+' · 覆盖率 '+coverage.text};
    }
    if(t.rateName&&!value){
      const invalid=present(x.bottom)&&(+x.bottom<=0||!Number.isSafeInteger(+x.bottom))||
        present(x.top)&&(+x.top<0||!Number.isSafeInteger(+x.top)||present(x.bottom)&&+x.top>+x.bottom);
      return {...result,status:invalid?'请检查数量':'待录入',value:'—',hint:calc.error||'填写两项数量后自动计算'};
    }
    if(t.code==='C35'&&!value&&t.mapMetric?.measured){
      const m=t.mapMetric,partial=m.measured<m.count&&!numeric(x.top);
      const missing=partial?'待量剩余场地':!numeric(x.top)?'待补面积':'待补片区人口';
      return {...result,status:partial?m.status:'面积已量取',note:'体育场地 · '+m.count+' 处',
        basis:'地图量取',standard:'已量体育面积',target:m.summary,actual:'人均体育场地面积',value:missing,
        listValue:m.summary,listStatus:missing,referenceTarget:target,referenceBasis:basis,
        hint:partial?m.reason:'人均面积 = 体育场地面积 ÷ 常住人口，达标标准 '+target};
    }
    if(x.mode==='空间分析'&&!value&&t.life?.missing>0&&t.life.missing<8){
      const {passed,missing}=t.life;
      return {...result,status:'待分析',actual:'配套率估算范围',value:`${passed*12.5}%–${(passed+missing)*12.5}%`,
        hint:`${missing} 类设施待补查，暂不核定`};
    }
    if(!value&&!preview&&t.facility&&!t.facility.surveyed&&t.facility.coverage!=null){
      return {...result,status:'部分数据',actual:'已检出点位覆盖率',value:t.facility.coverage+'%',hint:'检索不全，暂不判断达标情况'};
    }
    if(x.mode==='空间分析'&&!value)return {...result,status:'待分析',hint:calc.error};
    if(!value&&t.residents&&x.mode==='分子分母复算'&&numeric(x.top)&&!t.residents.count)
      return {...result,status:'待补片区人口',value:'待补片区人口',hint:'已录入面积，片区常住人口由项目统一维护。'};
    if(!value&&t.residents&&t.mapMetric&&!preview&&t.residents.count&&!numeric(x.top)){
      return {...mapReading(t.mapMetric),status:'待补面积',listStatus:'待补面积',value:'待补面积',
        hint:'已引用片区常住人口，请补充'+t.pair[0].label+'。',referenceTarget:target,referenceBasis:basis};
    }
    if(!value&&!stale&&!preview&&t.mapMetric)return {...mapReading(t.mapMetric),referenceTarget:!rule&&reference?'—':target,referenceBasis:basis};
    if(!value&&t.waitFor&&!preview)return {...result,value:'—',status:t.waitFor[0],hint:t.waitFor[1]};
    if(!rule&&reference)return {...result,target:'—',status:'不评级',hint:'本项只统计实际值，不参与等级评价'};
    if(!value)return {...result,status:'待测算',hint:ratio&&present(x.entry)?'需核对调查底数':'尚无可用的项目实测数据'};
    const n=calc.exact??parseFloat(value);
    const ok=range?n>=+range[1]&&n<=+range[2]:{'≥':n>=limit,'≤':n<=limit,'=':n===limit,'<':n<limit,'>':n>limit}[op];
    if(ok===undefined||!Number.isFinite(n))return {...result,status:rule?'待判定':'待设标准',hint:rule?'请按项目标准人工判定':'尚未设置可比较的目标值'};
    const gap=+(Math.abs(n-limit)).toFixed(4);
    const hint=t.code==='C51'&&x.mode==='分子分母复算'?(+x.bottom===+x.top?'所有应改小区均已验收':'还有 '+(+x.bottom-+x.top)+' 个小区未完成改造验收'):
      range?(ok?'在标准范围内':'超出标准范围'):!gap?(ok?'达到标准值':'未满足严格不等式'):
      (n>limit?'高于':'低于')+(band?'优良线':'标准')+' '+gap+(unit==='%'?' 个百分点':unit);
    return {...result,status:band?(ok?'达到优良':'未达优良'):(ok?'已达标':'未达标'),kind:ok?'pass':'fail',hint};
  }
  // In the handbook, two-year change, grouped rates and emergency water
  // supply have different arithmetic. A blank is never a zero.
  function handbookReading(t,x){
    const raw=t.pair.map((f,i)=>i===0?x.top:i===1?x.bottom:x.raw?.[f.key]);
    if(!raw.every(numeric))return {error:t.types?'请填齐各项原始量。无适用对象的分类请核实后两项均填 0':'请填齐本项原始量，未知值请保留为空'};
    const a=raw.map(Number);
    if(t.pair.some((f,i)=>['人','件','栋','个','处','项','人次','套（间）'].includes(f.unit)&&!Number.isSafeInteger(a[i])))
      return {error:'人数和数量请填写整数'};
    let [top,bottom]=a,detail='';
    if(t.code==='N12'){
      const exact=top-bottom-a[2];
      return exact<0?{error:'供给超过需求，请逐小区复核，不能跨小区抵销缺口'}:{exact,n:String(exact)};
    }
    if(t.net){
      const exact=Number((top-bottom).toFixed(8));
      return {exact,n:String(exact)};
    }
    if(t.code==='N44')top+=a[2];
    if(t.types){
      top=bottom=0;
      const lines=[],rates=[];
      for(const [i,label] of t.types.entries()){
        const done=a[i*2],total=a[i*2+1];
        if(done>total)return {error:label+'的分子不能超过对应总数'};
        top+=done;bottom+=total;
        const rate=total?rateText(100*done/total)+'%':'无应实施对象';
        rates.push(label+' '+rate);
        lines.push(label+' '+done+' / '+total+(t.code==='R54'?'':'（'+rate+'）'));
      }
      detail=lines.join('，');
      if(t.code==='R54'&&bottom)return {classification:rates.join(' · '),detail};
    }
    if(!bottom)return {error:'分母必须大于 0，无适用对象时请勾选不适用'};
    const percent=t.unit==='%';
    if(percent&&!t.unbounded&&top>bottom)return {error:'分子不能超过对应总数'};
    const exact=(percent?100:1)*top/bottom;
    return {exact,n:percent?rateText(exact):exact.toFixed(2),detail};
  }
  function calculate(t,x){
    const fail=error=>({error,value:'',grade:'未评级',ratio:''});
    if(x.mode==='不适用')return {value:'不适用',grade:'不参与等级评价',ratio:''};
    if(t.edition==='2026'&&x.mode==='空间分析')return fail('点位初筛只作参考，需填写实测面积');
    if(t.types&&x.mode!=='分子分母复算')return fail('请分别填报各分类的两项原始量');
    let n=x.entry,ratio='',exact,detail='',threshold=x.threshold||'';
    const percent=/[%％]/.test(t.unit)||['C39','C40'].includes(t.code);
    const unit=percent?'%':t.unit||'';
    if(x.mode==='对象去重'){
      const total=x.population==='checked'?t.surveyed:t.fullCount;
      if(!total||x.population!=='checked'&&!t.complete)return fail('请先核对调查底数，或按已查对象统计');
      if(!t.proposal&&t.surveyed<total&&!x.confirmZero)return fail('未查不能按零计，请先确认全量调查已完成');
      if(t.proposal>total||t.surveyed>t.fullCount)return fail('已查数量超出名册，请核对楼栋和小区');
      n=t.proposal;
      exact=100*n/total;
      ratio=exact.toFixed(2)+'%';
    }else if(x.mode==='空间分析'){
      if(!numeric(t.spatialValue))return fail(t.life?.outdated?'范围已变化，请按项目范围重新分析':'请在社区／街区完成街区维度检索');
      n=Number(t.spatialValue).toFixed(2);
      if(!threshold)threshold=targets[t.code]+'%（Word 模板参考标准）';
    }else if(x.mode==='按达标类别数'){
      return fail('旧版手填类别数已停用，请同步街区空间分析');
    }else if(t.revision&&t.pair&&x.mode==='分子分母复算'){
      const result=handbookReading(t,x);
      if(result.error)return fail(result.error);
      if(result.classification)return {value:result.classification,ratio:'',detail:result.detail,grade:'未评级',threshold:''};
      ({n,exact,detail=''}=result);
    }else if(x.mode==='分子分母复算'){
      const bottom=t.residents?t.residents.count:x.bottom;
      if(t.rateName){
        if([x.top,bottom].some(v=>present(v)&&(!Number.isSafeInteger(+v)||+v<0)))return fail('数量只能填写非负整数');
        if(present(bottom)&&+bottom===0)return fail('总数不能为 0。没有适用对象时请选择“不适用”');
        if(!present(bottom)||!present(x.top))return fail('填写两项数量后自动计算比例和评级');
        if(+x.top>+bottom)return fail(t.pair[0].label+'不能超过'+t.pair[1].label);
      }
      if(t.residents&&!validResidents(bottom))return fail('请先在片区资料中补充常住人口');
      if(!numeric(x.top)||!numeric(bottom)||+bottom<=0)return fail(t.residents?'请补充本项面积':'请填写两项数据，总量需大于 0');
      if(t.pair&&t.pair.some((f,i)=>['人','件','栋','个','处','套（间）'].includes(f.unit)&&!Number.isSafeInteger(+(i?bottom:x.top))))
        return fail('人数和数量请填写整数');
      if(percent&&+x.top>+bottom)return fail('已完成或覆盖的数量不能超过总量');
      exact=+x.top*(percent?100:1)/+bottom;
      n=percent?rateText(exact):exact.toFixed(2);
    }else if(x.mode==='分项加权'){
      const rates=[0,1,2].map(i=>x['score'+i]),weights=[0,1,2].map(i=>x['weight'+i]);
      if(!rates.concat(weights).every(v=>numeric(v)&&+v<=100)||Math.abs(weights.reduce((s,v)=>s+Number(v),0)-100)>1e-6)return fail('三项达标率应在 0–100 之间，权重合计应为 100%');
      n=(rates.reduce((s,v,i)=>s+Number(v)*Number(weights[i]),0)/100).toFixed(2);
    }
    if(t.net&&(!present(n)||!Number.isFinite(+n)))return fail('请填写年度净增量，可以为负数');
    if(!t.net&&(!numeric(n)||percent&&!t.unbounded&&+n>100))return fail(percent?'请输入 0–100 之间的数值':'请填写非负数值');
    if(t.code==='B30'&&+n>10)return fail('跨河通道便捷度满分为 10 分');
    if(['栋','个','起','条','座'].includes(t.unit)&&!Number.isSafeInteger(+n))return fail('数量必须为整数');
    if(t.objects&&x.mode==='台账录入'&&+n<t.proposal)return fail('登记值小于已核实的问题对象数量');
    if(t.fullCount&&+n>t.fullCount&&t.complete)return fail('数量超出当前台账底数');
    if(t.objects&&x.mode==='台账录入'&&t.complete&&t.fullCount){
      exact=100*Number(n)/t.fullCount;
      ratio=exact.toFixed(2)+'%';
    }
    if(t.edition==='2026'){
      // For housing and estates the submitted indicator is a count. Its
      // supplementary issue ratio is never compared with a target in buildings.
      const measured=t.objects?+n:(exact??+n);
      const rating=projectGrade(measured,threshold);
      if(rating.error)return fail(rating.error);
      if(percent&&!t.unbounded&&+rating.threshold.replace(/^[≥≤=><]/,'')>100)return fail('百分比目标不能超过 100');
      return {value:String(n)+unit,ratio,detail,exact:measured,...rating};
    }
    if(exact==null)exact=+n;
    let grade='未评级';
    if(x.grading==='zero'){grade=+n===0?'优良':'不足';threshold='目标为 0'}
    if(['positive','band'].includes(x.grading)){
      const a=+x.limitA,b=+x.limitB,band=x.grading==='band';
      if(!numeric(x.limitA)||!numeric(x.limitB)||(band?(!ratio||a>=b):a<=b))return fail('请核对分档方向和两档阈值');
      grade=band?(parseFloat(ratio)<a?'优良':parseFloat(ratio)<b?'中等':'不足'):(+n>=a?'优良':+n>=b?'中等':'不足');
      threshold=band?`优良 < ${a}%，中等 < ${b}%，其余不足`:`优良 ≥ ${a}，中等 ≥ ${b}，其余不足`;
    }
    // Word tables 6, 13 and 14. Compare the unrounded result so a nearly
    // finished programme cannot reach the target through display rounding.
    if(!x.grading){
      const target=targets[t.code];
      if(t.code==='C56'&&!threshold){
        const coverage=platformCoverage(x);
        if(coverage.error)return fail(coverage.error);
        threshold='平台覆盖率 100%';
        grade=coverage.grade||'未评级';
      }else if(t.code==='B30'&&!threshold){
        // The dedicated section explicitly excludes this diagnostic score from grading.
        grade='不参与等级评价';
        threshold=target+unit;
      }else if(t.objects&&ratio){
        const [a,b]=t.code[0]==='H'?[5,10]:[10,30];
        grade=exact<a?'优良':exact<b?'中等':'不足';
        threshold=`优良 < ${a}%，中等 < ${b}%，其余不足`;
      }else if(!t.objects){
        const rule=String(x.threshold||target||'').trim().normalize('NFKC').replace(/\s/g,'').replace(/^>=/,'≥').replace(/%$/,'');
        const positive=rule.match(/^≥?(\d+(?:\.\d+)?)$/);
        if(/^=?0$/.test(rule))grade=exact===0?'优良':'不足';
        else if(positive&&+positive[1]>0){
          const goal=+positive[1];
          grade=exact>=goal?'优良':exact*5>=goal*4?'中等':'不足';
        }else if(rule==='30–45')grade=exact>=30&&exact<=45?'优良':'不足';
        else if(!rule)grade='不参与等级评价';
        if(!threshold&&target)threshold=target.replace(/^=/,'')+unit;
      }
    }
    return {value:String(n)+unit,ratio,grade,threshold,exact,
      coverage:t.code==='C56'?platformCoverage(x).text:undefined};
  }
  // Only compare per-estate supply and demand when rows identify the same
  // inventory units. A POI count is not a count of missing parking spaces.
  function inventoryInputs(code,imports,estates,linked){
    if(!['M16','M17'].includes(code)||!imports.length)return null;
    const units=new Map();
    for(const {payload:p} of imports){
      const id=String(p.communityId??p['小区编码']??'');
      const unit=estates.find(o=>o.id===id||o.members.includes(id));
      if(!unit)return null;
      const demand=p.raw?.[code+'.02']??p[code+'.02']??p[code==='M16'?'应配车位':'应配桩'];
      const supply=p.raw?.[code+'.03']??p[code+'.03']??p[code==='M16'?'有效车位':'可用桩'];
      const gap=p.raw?.[code+'.05']??p[code+'.05']??p['缺口'];
      if(!numeric(gap)&&!(numeric(demand)&&numeric(supply)))return null;
      const deficient=numeric(gap)?+gap>0:+demand>+supply;
      if(units.has(unit.id)&&units.get(unit.id)!==deficient)return null;
      if(!deficient&&linked.some(a=>a.estate===unit.id))return null;
      units.set(unit.id,deficient);
    }
    return {affected:[...units.keys()].filter(id=>units.get(id)),normal:[...units.keys()].filter(id=>!units.get(id))};
  }
  // Calculate only from observed one-way trips, never from assumed workplaces.
  function travelTime(imported){
    const samples=new Map();
    for(const {payload:p} of imported){
      const field=(n,label)=>p.raw?.['B31.0'+n]??p['B31.0'+n]??p[label];
      const valid=field(5,'有效标记');
      if(![true,1,'1','是','有效'].includes(valid))continue;
      const key=field(1,'匿名样本'),weight=field(6,'样本权重')??1;
      const time=field(4,'单程时耗')??(numeric(p['单程时耗秒'])?+p['单程时耗秒']/60:null);
      if(!present(key)||!numeric(time)||!numeric(weight)||+time<=0||+weight<=0)return null;
      const prior=samples.get(String(key));
      if(prior&&(prior.time!==+time||prior.weight!==+weight))return null;
      samples.set(String(key),{time:+time,weight:+weight});
    }
    if(!samples.size)return null;
    let total=0,weights=0;
    for(const trip of samples.values()){total+=trip.time*trip.weight;weights+=trip.weight}
    return {mode:'台账录入',entry:(total/weights).toFixed(2),source:'有效单程通勤样本 · '+samples.size+' 条',raw:{}};
  }
  function automatic(row){
    const {code:k,imported,pair,linked,objects,spatialValue}=row;
    if(row.units)return {mode:'对象去重',population:'checked',source:'项目数据索引 · 小区供需核对',...row.units,raw:{}};
    const raw={},values=[];
    for(const {payload:p} of imported){
      const n=p.value??p['指标值']??p['结果']??p['数值'];
      if(present(n)){
        const v=String(n).trim().replace(/[%％]$/,'');
        if(numeric(v)||row.net&&present(v)&&Number.isFinite(+v))values.push(+v);
      }
      for(const f of row.rateName?pair:row.fields){
        const v=p.raw?.[f.key]??p[f.key]??p[f.label];
        if(present(v))raw[f.key]=present(raw[f.key])&&String(raw[f.key])!==String(v)?'数据冲突':String(v);
      }
    }
    const source='项目数据索引 · '+k;
    if(row.revision&&pair){
      const complete=pair.every(f=>numeric(raw[f.key]));
      if(complete)return {mode:'分子分母复算',top:raw[pair[0].key],bottom:raw[pair[1].key],source,raw};
      if(row.types||pair.some(f=>present(raw[f.key])))return {raw};
    }
    if(row.residents&&numeric(raw[k+'.03']))
      return {mode:'分子分母复算',top:raw[k+'.03'],source,raw};
    if(row.rateName&&pair.every(f=>numeric(raw[f.key])))
      return {mode:'分子分母复算',top:raw[pair[0].key],bottom:raw[pair[1].key],source,raw};
    if(k!=='B25'&&values.length&&new Set(values).size===1)return {mode:'台账录入',entry:String(values[0]),source,raw};
    if(k==='B31'&&imported.length){
      const trips=travelTime(imported);
      if(trips)return trips;
    }
    if(pair&&pair.every(f=>numeric(raw[f.key]))&&+raw[pair[1].key]>0)
      return {mode:'分子分母复算',top:raw[pair[0].key],bottom:raw[pair[1].key],source,raw};
    if(k==='C35'&&row.mapMetric?.measured&&row.mapMetric.measured===row.mapMetric.count){
      const top=String(row.mapMetric.area);
      return {mode:'分子分母复算',top,mapArea:true,source:'体育场地地图量取 · '+row.mapMetric.measured+' 处',
        raw:{...raw,'C35.03':top}};
    }
    if(!row.revision&&['B26','B27'].includes(k)&&imported.length){
      const deficits=new Map();
      for(const {payload:p} of imported){
        const field=i=>p.raw?.[k+'.0'+i]??p[k+'.0'+i]??p[row.fields[i-1].label];
        const id=field(1)??(imported.length===1?'本圈':null);
        if(!present(id)||!numeric(field(2))||!numeric(field(5))||deficits.has(String(id)))return {raw};
        deficits.set(String(id),Math.max(0,field(2)-field(5)));
      }
      return {mode:'台账录入',entry:String([...deficits.values()].reduce((a,b)=>a+b,0)),source,raw:imported.length===1?raw:{}};
    }
    if(objects&&linked.length)return {mode:'对象去重',population:'all',source:'住宅台账与已归档的人工复核记录',raw};
    if(k==='B25'||(!row.edition&&present(spatialValue)))return {mode:'空间分析',source:'社区／街区空间分析 · '+(k==='B25'?'八类设施空间初判':'小区点位覆盖估算'),raw};
    return {raw};
  }
  function missingSource(code,photos){
    if(['H01','H02','H03','H04','H06','B29'].includes(code))return [
      photos.length?'待现场核实':'待现场资料',code==='B29'?'需现场照片或核实记录，停车场点位不能用来认定违停。':'需现场照片或检查记录，当前不做地图判定。'
    ];
    if(code==='B31')return ['待通勤样本','需有效的居住地到工作地单程时耗，地图设施分布无法反映居民通勤。'];
    if(code==='B30')return ['待通道资料','需跨河通道位置、通行数据和分项权重。'];
  }
  function compose(data,standard,layout){
    const p=data.project,batch=p.healthBook||{},src=sources(data),warnings=[...src.warnings];
    const {estates,all,houses,complete,maps,photos}=src;
    const roster=fingerprint(estates),scope=fingerprint([p.scopeBoundary,p.scopeAreaSqKm,p.scope,p.area,batch.meta?.period]);
    const view=HealthSpatial.derive(p,maps);
    // Keep the same scope checks for the narrative, legacy category counts and point layers.
    src.maps=view.valid;
    const computed=[];
    // B25 also reads the approved B24/B28 coverage, so resolve those first.
    for(const spec of [...standard.filter(s=>s.code!=='B25'),...standard.filter(s=>s.code==='B25')]){
      const k=spec.code,stored=batch.results?.[k],housing=k[0]==='H',objects=!spec.evidenceOnly&&(housing||k[0]==='M');
      const outdated=!!(spec.revision&&stored&&stored.revision!==spec.revision);
      const saved=outdated?{}:stored||{};
      const prior=outdated?stored:batch.previousResults?.[k];
      const mapKey=spec.mapCode||k;
      // A photo can show corrosion, but cannot establish pipeline age or a professional assessment.
      const evidence=all.filter(f=>f.code===k),linked=spec.evidenceOnly?[]:evidence.filter(f=>!f.reason);
      const affected=unique(linked.map(f=>housing?JSON.stringify([f.estate,f.building]):f.estate));
      const imported=src.imports.filter(a=>{
        const v=a.payload?.['标准版本']||a.payload?.standardVersion;
        const pl=a.payload||{},revision=pl['口径版本']||pl.revision;
        if(spec.revision){
          if(revision!==spec.revision||v&&String(v)!==spec.edition)return false;
          if(pl['单位']&&pl['单位']!==spec.unit||pl.unit&&pl.unit!==spec.unit)return false;
          if((pl['序号']||pl.seq)&&String(pl['序号']||pl.seq)!==spec.seq)return false;
        }else if(revision||v&&v!=='legacy-57')return false;
        return unitCode(pl['指标编码']||a.code)===k;
      });
      const units=(!saved.mode||saved.auto)&&inventoryInputs(k,imported,estates,linked);
      const places=(units?.affected||saved.affected||[]).filter(id=>estates.some(o=>o.id===id));
      const normal=(units?.normal||saved.normal||[]).filter(key=>estates.some(o=>housing?o.buildings.some(([id])=>JSON.stringify([o.id,id])===key):o.id===key));
      const proposal=unique([...affected,...(k[0]==='M'?places:[])]).length;
      const spatial=[];
      const merged=(view.layers[mapKey]||[]).flatMap(layer=>layer.points.filter(p=>p.members));
      for(const [dim,analysis] of Object.entries(maps)){
        if(!view.valid[dim])continue;
        const layer=merged.length&&dim==='community'&&view.layers[mapKey][0].type===mapKey?view.layers[mapKey][0]:null;
        const key='cat'+sites[dim]?.[mapKey],count=layer?.count??analysis.counts?.[key];
        if(present(count))spatial.push({label:data.categories?.[dim]?.[key]?.shortName||key,count,range:analysis.scopeLabel,date:analysis.timestamp,
          names:layer?layer.points.map(p=>p.name):analysis.facilities?.[key]||[],piles:mapKey==='M17'?analysis.extraMetrics?.chargePileTotal:null});
      }
      const fullCount=housing?houses:k[0]==='M'?estates.length:null;
      const life=k==='B25'?HealthSpatial.lifeCircle(view,computed):null;
      const facility=view.rows.find(r=>r.code===k);
      const service={M11:'elder',M15:'shop',M19:'center',M20:'health',B26:'sport',C41:'park'}[mapKey];
      const detail=service&&view.rows.find(r=>r.key===service);
      if(detail&&(detail.count||detail.surveyed))spatial.push({label:detail.label,count:detail.count,names:detail.names,range:'空间分析'});
      const inputs=[scope,spec.code,spec.expression,objects?roster:null,evidence,spatial,imported.map(i=>[i.id,i.payload])];
      if((life||facility)&&(view.sources.length||view.outdated))inputs.push(view.basis,life);
      // These map summaries only reformat category counts already fingerprinted in
      // spatial. Adding them to the report must not invalidate a signed manual result.
      if(spec.edition)inputs.push(spec.edition,spec.revision,spec.definition,spec.seq,spec.name,spec.unit,batch.meta?.year,batch.meta?.period||p.plannedPeriod);
      if(view.metrics[mapKey]&&!['M22','M23','M24','C39'].includes(k))inputs.push(view.metrics[mapKey]);
      if(merged.length)inputs.push(merged);
      const residents=!spec.revision&&residentCodes.includes(k)?src.residents:null;
      if(residents)inputs.push(residents);
      // A past result in a different unit must be checked before entering a report again.
      if(k==='C47')inputs.push('C47-percent');
      if(k==='C56'&&!spec.edition)inputs.push('C56-platform-coverage');
      if(k==='R55')inputs.push(batch.plans||[]);
      const basis=fingerprint(inputs);
      const row={...spec,prior,outdated,pair:fieldsFor(spec),rateName:spec.revision?undefined:totals[k]?.[3],objects,fullCount,complete:housing?complete:!!estates.length,proposal,surveyed:unique([...normal,...affected,...(k[0]==='M'?places:[])]).length,evidence,linked,spatial,imported,basis,
        mapMetric:view.metrics[mapKey],waitFor:missingSource(k,photos),life,facility,units,detail:detail&&(detail.count||detail.surveyed)?detail:null,spatialValue:life?life.value:(facility?.surveyed||facility?.coverage===100?facility?.coverage:null)};
      row.residents=residents;
      const auto=outdated?{raw:{}}:automatic(row);
      const replace=k==='B25'&&saved.mode!=='不适用'&&(saved.mode==='按达标类别数'||maps.block?.healthSpatial||maps.community?.healthSpatial||view.outdated);
      const refresh=replace||saved.mode==='空间分析'||saved.auto||
        (auto.mapArea&&!saved.approved&&saved.mode!=='不适用'&&!present(saved.top)&&!present(saved.entry)&&!present(saved.raw?.['C35.03']));
      const x=(!saved.mode||refresh)?{...saved,...auto,auto:!!auto.mode,raw:{...saved.raw,...auto.raw}}:{...saved};
      if(refresh&&!auto.mode){
        for(const key of ['entry','top','bottom','mode'])delete x[key];
      }
      if((row.rateName||row.pairInput)&&!x.mode)x.mode='分子分母复算';
      if(saved.mapArea&&!auto.mapArea){
        delete x.mapArea;
        if(!auto.raw['C35.03'])delete x.raw['C35.03'];
      }
      if(residents){
        x.bottom=residents.count;
        x.raw={...x.raw,[k+'.04']:residents.count};
        if(x.mode==='分子分母复算'&&!present(x.top)&&numeric(x.raw[k+'.03']))x.top=x.raw[k+'.03'];
      }
      if(saved.mode===auto.mode&&saved.source&&saved.basis===basis)x.source=saved.source;
      if(refresh&&auto.mode==='对象去重'&&saved.population&&!units)x.population=saved.population;
      if(x.mode==='空间分析'){
        x.entry=row.spatialValue??'';
        if(life)x.passed=life.missing?'':String(life.passed);
      }
      if(refresh&&saved.mode!==auto.mode&&saved.approved)x.basis='';
      if(!saved.mode&&auto.mode==='空间分析'&&!present(row.spatialValue))x.source='';
      row.x=x;
      const calc=calculate(row,x);
      const confirmed=!spec.revision||x.mode==='不适用'||
        ((!spec.needsYear||/^[12]\d{3}$/.test(x.dataYear))&&(k!=='C54'||x.confirmMeasure));
      const ok=!!(confirmed&&x.approved&&x.reviewer&&x.source&&basis===x.basis&&!calc.error);
      const state=ok?(x.mode==='不适用'?'不适用':'已核定'):(outdated||x.approved)?'待复核':(x.mode==='空间分析'||x.mapArea||row.rateName||row.pairInput)&&calc.error?'待补':x.mode?'待核':linked.length||spatial.length||imported.length||row.mapMetric?'待核':'待补';
      if(ok&&objects&&x.mode==='台账录入'&&+x.entry!==proposal)warnings.push(k+' 登记数量与已核实的问题对象明细不一致');
      if(state==='待复核')warnings.push(`${k} 来源已变化，请重新核定`);
      computed.push({...row,ok,state,detailText:ok?calc.detail:'',value:ok?calc.value:state,grade:ok?calc.grade:'未评级',ratio:ok?calc.ratio:'',coverage:ok?calc.coverage:undefined,rule:ok?calc.threshold:''});
    }
    const results=standard.map(s=>computed.find(t=>t.code===s.code));
    const enabled=results.filter(t=>t.ok);
    const pending=results.length-enabled.length;
    if(pending)warnings.unshift(`${pending} 项指标待补或待核`);
    if(!complete)warnings.push('住宅台账的楼栋底数待补齐');
    if(!(p.scopeBoundary?.length>=3))warnings.push('项目范围待确认');
    const meta=batch.meta||{},org=meta.org||p.responsibleUnit,period=meta.period||p.plannedPeriod;
    if(!org||!period)warnings.push('请补充编制单位和调查期');
    for(const key of ['工作背景','工作目标','工作原则','实施机制','资金来源建议']){
      if(!meta[key]&&!(key==='工作背景'&&p.desc))warnings.push(key+'待补充');
    }
    if(all.some(f=>f.reason==='尚未归档'))warnings.push('尚有分析问题未归档');
    const title=meta.title||`${p.name||'未命名项目'}城市体检报告`;
    const findings=all.filter(f=>!f.reason&&results.some(t=>t.code===f.code&&!t.evidenceOnly));
    const {chapters,figures,readings}=bindHealthWord({layout,project:p,batch,src,results,findings,meta,org,period,title,warnings});
    return {title,chapters,figures,readings,warnings,src,results,enabled,pending,findings,layout};
  }
  globalThis.HealthCore={compose,calculate,comparison,categoryFormula,dimensions,fingerprint,unitCode,residentsFor,setResidents};
})();
