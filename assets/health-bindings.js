(function(){
  'use strict';
  // A screening observation can explain a result without being the quantity the
  // indicator measures (e.g. sports coverage vs the number of missing courts).
  function mapEvidence(t){
    const {facility:f,life,mapMetric:m}=t;
    if(f&&(f.surveyed||f.count||f.coverage!=null)){
      const coverage=f.coverage==null?'':f.coverage.toFixed(2)+'%';
      const count=f.count?'范围内检出'+f.count+'处'+f.label+'候选点':f.surveyed?'范围内未检出'+f.label+'候选点':'';
      return {short:coverage?coverage+'（点位）':count,partial:!f.surveyed,
        text:[count,coverage&&`按${f.radius}米直线半径估算，覆盖${f.covered}/${f.total}个小区点位（${coverage}）`,
          '居住用地覆盖率需另核服务范围与用地面积'].filter(Boolean).join('。')+'。'};
    }
    if(life&&life.rows.some(r=>r.count||r.surveyed||r.coverage!=null)){
      const {passed,missing,rows}=life,total=rows.length;
      const range=missing<total?HealthCore.comparison(t,{mode:'空间分析'},undefined,true).value:'';
      const failed=rows.filter(r=>r.pass===false).map(r=>r.label);
      return {short:range?range+'（初判）':'待补查',partial:!!missing||rows.some(r=>!r.surveyed),
        text:`${total}类设施中，初判达标${passed}类${failed.length?'，未达标的有'+failed.join('、'):''}${missing?'，待补查'+missing+'类':''}。`+
          (range?(missing?'配套率估算范围为':'配套率初判为')+range+'。':'')};
    }
    if(!m)return null;
    let short=m.summary,text=m.label+(m.count?'检出'+m.count+'处候选点':'未检出候选点')+'。';
    if(m.radius){
      short=m.summary+'（点位）';
      text+=`按${m.radius}米直线半径估算，覆盖${m.covered}/${m.total}个小区点位（${m.rate}），未覆盖${m.total-m.covered}个。`;
    }else if(m.measured){
      short='已量 '+m.summary;
      text+=`已量取${m.measured}/${m.count}处，合计${m.summary}。`+(t.code==='N28'?'量取值含存量，请核对连续两个年度的总面积差额。':!t.residents?.count?'人均值待补常住人口。':'');
    }else if(m.names?.length)text+='候选点包括'+m.names.slice(0,3).join('、')+'。';
    if(m.pointsOnly){
      short='点位 '+m.count+' 处';
      const piles=t.spatial.find(s=>s.piles>0)?.piles;
      if(piles)text+='地图记录约'+piles+'个充电桩。';
    }
    return {short,text:text+(m.measured===m.count?'':m.reason),partial:m.incomplete};
  }

  // Keep the approved fields used by finalization separate from the draft display.
  function reportReading(t){
    const {x,state}=t,stale=state==='待复核';
    if(t.ok)return {value:t.value,ratio:t.ratio,grade:t.grade,rule:t.rule,source:x.source};
    const calc=HealthCore.calculate(t,x),comparison=HealthCore.comparison(t,x,calc);
    const reference=comparison.referenceTarget||comparison.target;
    const rule=t.rule||(!stale&&reference&&!['未设定','—'].includes(reference)?reference:'');
    const map=mapEvidence(t);
    const current=x.auto||(!stale&&(!x.basis||x.basis===t.basis));
    const trial=current&&x.mode&&x.mode!=='不适用'&&x.mode!=='空间分析'&&!calc.error;
    const status=stale?'待复核，未核定':'未核定';
    const observations=[];
    let value=state,ratio='',source='';
    if(trial){
      value=calc.value;
      ratio=calc.ratio;
      source=x.source||x.mode;
      observations.push(`按${source}试算为${value}`+(calc.detail?'，'+calc.detail:'')+(ratio?'，问题占比为'+ratio:'')+(calc.coverage?'，平台覆盖率为'+calc.coverage:'')+'。');
    }else if(t.objects&&t.linked.length){
      const n=new Set(t.linked.map(a=>t.code[0]==='H'?JSON.stringify([a.estate,a.building]):a.estate)).size;
      value='已发现 '+n+t.unit;
      source='归档问题';
      observations.push('已归档问题去重后涉及'+n+t.unit+'，调查底数待核实。');
    }
    if(map){
      if(!observations.length)value=t.edition?'待核实':map.short;
      source=[source,'地图初筛'].filter(Boolean).join('、');
      observations.push('地图初筛'+(map.partial?'（检索不全）':'')+'显示，'+map.text);
    }
    if(!observations.length)return {value:state,grade:'未评级',rule,text:state+'。'+(t.waitFor?.[1]||'请核实'+t.source+'。')};
    return {value,ratio,rule,source,preview:true,grade:status+(map?.partial?'（部分数据）':''),
      text:'【'+status+'】'+observations.join('')};
  }

  // Paragraph and table numbers correspond to report-template-v1.json, including the two distinct 24s.
  function bind({layout,project:p,batch,src,results,findings,meta,org,period,title,warnings}){
    const {blocks,slots,funds}=layout;
    const byCode=Object.fromEntries(results.map(t=>[t.code,t]));
    const dim=d=>results.filter(t=>t.code[0]===d).sort((a,b)=>a.code.localeCompare(b.code)),ordered=['C','B','M','H'].flatMap(dim);
    const readings=Object.fromEntries(results.map(t=>[t.code,reportReading(t)]));
    if(layout.edition==='2026')return bindHealth2026({layout,project:p,batch,src,results,readings,findings,meta,org,period,title,warnings});
    const reading=t=>readings[t.code];
    const unique=a=>[...new Set(a.filter(Boolean))].join('、');
    const figureMap={},used=new Set(),refs={},values={},wordText={},tables={};
    const chapters=[{title:'封面与目录',items:[]}];
    const raw=t=>t.ok?t.x:{};
    const cause=t=>unique(t.linked.map(f=>f.title))||raw(t).analysis||'待补充';
    const advice=t=>unique([raw(t).advice,...t.linked.map(f=>f.advice)])||'待补充';
    const source=t=>raw(t).source||'—';
    const plans=(batch.plans||[]).filter(a=>a.name);
    const owner=t=>unique(plans.filter(a=>a.code===t.code).map(a=>a.owner))||'待明确';
    const result=t=>{
      if(!t.ok)return reading(t).text;
      if(t.state==='不适用')return `本期不适用。${t.x.source}`;
      const x=t.x;
      const details=t.fields.filter(f=>x.raw?.[f.key]&&!(t.life&&x.mode==='空间分析')).map(f=>f.label+' '+x.raw[f.key]+f.unit);
      if(x.mode==='分子分母复算'&&t.pair){
        for(const [i,value] of [[1,x.bottom],[0,x.top]]){
          const f=t.pair[i];
          if(!t.fields.includes(f)||!x.raw?.[f.key])details.push(f.label+' '+value+f.unit);
        }
      }
      if(x.mode==='空间分析'&&t.life)details.push(`空间初判 ${t.life.rows.length} 类设施中有 ${t.life.passed} 类达标（按小区点位估算）`);
      if(x.mode==='空间分析'&&t.facility)details.push(`按小区点位估算，覆盖 ${t.facility.covered} / ${t.facility.total} 个小区`);
      if(x.mode==='分项加权')details.push(`分项达标率为${[0,1,2].map(i=>x['score'+i]+'%').join('、')}，权重分别为${[0,1,2].map(i=>x['weight'+i]+'%').join('、')}`);
      if(t.coverage)details.push('平台覆盖率 '+t.coverage);
      if(t.ratio)details.push(`调查底数 ${x.population==='checked'?t.surveyed:t.fullCount}${t.unit}，占比 ${t.ratio}`);
      return `本期值为${t.value}，${t.grade==='未评级'?'暂未评级':'评价为'+t.grade}。${details.length?details.join('，')+'。':''}${x.analysis||''}（依据：${x.source}）`;
    };
    const oldDate=new Date(meta.date||Date.now());
    const year=meta.year||period?.match?.(/\d{4}/)?.[0]||oldDate.getFullYear();
    const count=d=>{
      const list=dim(d),approved=list.filter(t=>t.ok),previews=list.filter(t=>reading(t).preview).length;
      const remaining=list.length-approved.length-previews;
      return `${list[0].dimension}维度共 ${list.length} 项，已核定 ${approved.length} 项`+
        (previews?`，已有初步数据但未核定 ${previews} 项`:'')+(remaining?`，待补或待复核 ${remaining} 项`:'')+'。'+
        (approved.length?'已核定结果中，'+['优良','中等','不足'].map(g=>`${g} ${approved.filter(t=>t.grade===g).length} 项`).join('，')+'。':'');
    };
    const required=results.filter(t=>t.grade==='不足'||t.linked.length);
    const describe=(items,fn)=>items.map(t=>t.name+'，'+fn(t).replace(/。+$/,'')+'。').join('')||'暂无已核定记录。';
    const codes=items=>items.map(t=>t.code);
    const put=(n,value,rows=[])=>{values[n]=value;refs[n]=codes(rows)};
    for(const slot of slots){
      const pick=batch.figures?.[slot.id];
      const skipped=pick==='skip';
      let photo=pick&&src.photos.find(a=>String(a.id)===pick);
      if(pick&&!photo&&!skipped)warnings.push(`${slot.id} 已选图件失效`);
      if(!pick&&slot.kind==='现场图'){
        const ids=byCode[slot.code]?.linked.map(f=>String(f.photoId))||[];
        photo=src.photos.find(a=>ids.includes(String(a.id))&&!used.has(a.id)&&!Object.values(batch.figures||{}).includes(String(a.id)));
      }
      if(photo)used.add(photo.id);
      figureMap[slot.id]={...slot,skipped,photo:photo?.id||''};
    }
    const missing=Object.values(figureMap).filter(f=>!f.photo&&!f.skipped).length;
    if(missing)warnings.push(`${missing} 个图位未配图，请在图件管理中核查`);
    const extras=results.filter(t=>t.extra);
    const mapText=d=>{
      const m=src.maps[d];
      const text=m?.conclusion||m?.scopeLabel;
      return text?'【地图初筛，未核定】'+text:'';
    };
    const roster=src.houses?`住宅名册已登记 ${src.houses} 栋${src.complete?'。':'，部分小区楼栋数待补。'}`:'住宅楼栋数待补充。';
    const scope=[p.area,p.scope,+p.scopeAreaSqKm>0?`面积约 ${(+p.scopeAreaSqKm*100).toFixed(2)} 公顷`:null,
      src.residents?.count?`片区常住人口 ${src.residents.count} 人`:null].filter(Boolean).join('，');
    Object.assign(values,{
      1:meta.title||p.name,2:`${year}年城市体检报告`,3:org||'编制单位待补',4:meta.date?meta.date.replace('-','年')+'月':'',
      10:meta['工作背景']||p.desc,14:meta['工作目标']||undefined,17:meta['工作原则']||undefined,
      25:`本期登记 ${src.estates.length} 个小区，${src.estates.length&&src.homes!=null?src.homes+' 户':'户数待核'}。${roster}共归集现场照片 ${src.photos.length} 张，正式关联问题 ${findings.length} 条。`,
      27:`本期调查范围包括${src.estates.length}个小区。${mapText('community')}`,
      31:mapText('block')||p.scope||'街区范围待核。',35:scope||'体检范围待补。',41:`本次采用四维体检指标体系，共 ${results.length} 项。`,
      43:`调查期为${period||'待补'}。${meta['组织与技术路线']||''}`,49:'根据调查底册、归档问题及空间分析数据逐项复核。未核定的试算值和地图初筛结果不计入正式评级。',
      55:`本期指标库包含 ${results.length-extras.length} 项基础指标和 ${extras.length} 项特色指标。按住房、小区、街区、城区四个维度汇总调查记录和地图分析结果，核定后形成问题清单与治理建议。`,
      60:`本期按住房、小区、街区和城区四个维度组织 ${results.length} 项指标及 ${results.reduce((a,t)=>a+t.fields.length,0)} 项原始输入。`,
      62:`本期特色指标共 ${extras.length} 项。`,66:count('H'),70:count('M'),74:count('B'),78:count('C'),
      83:meta['调查与评价方法']||'住房按小区和楼栋编号去重，小区按对象编号去重。未核实数据不作零值处理。',
      85:'等级依据本期确认的标准和目标值判定，缺少评价依据的项目保留未评级状态。',
      121:count('C'),281:'图4-1-5 '+figureMap.F09.label,352:count('B'),571:count('M'),783:count('H'),784:roster,
      988:`本期纳入更新项目库 ${plans.length} 项。`,1058:meta['实施机制']||'实施机制待补充。',1113:meta['资金来源建议']||'资金来源建议待补充。'
    });
    if(!meta.date)values[4]=`${oldDate.getFullYear()}年${String(oldDate.getMonth()+1).padStart(2,'0')}月`;
    const sectionData=(start,finish,items,extra)=>{
      const heads=blocks.filter(b=>b.p>=start&&b.p<=finish&&b.style==='Heading 3');
      heads.forEach((b,i)=>{
        const list=items.filter((_,j)=>j%heads.length===i);
        put(b.p,`（${i+1}）${list.length?unique(list.map(t=>t.topic)):start===89?'工作成效':'问题分析'}`,list);
        put(b.p+1,[i===0&&extra,describe(list,t=>t.value+'，'+t.grade+'。'+(raw(t).analysis||''))].filter(Boolean).join(' '),list);
      });
    };
    sectionData(89,106,results.filter(t=>t.grade==='优良'),meta['工作成效']||`已核定 ${results.filter(t=>t.ok).length} 项，归集正式问题 ${findings.length} 条。`);
    sectionData(108,117,required,meta['存在问题']);
    let index=0,active;
    for(const b of blocks){
      const n=b.p;
      if(!n||n<123||n>=887||n>=332&&n<354||n>=548&&n<573||n>=735&&n<786)continue;
      if(b.style==='Heading 4'){active=ordered[index++];put(n,active.name,[active]);continue}
      if(!active)continue;
      const r=reading(active);
      const formula=active.life&&active.x.mode==='空间分析'?HealthCore.categoryFormula:active.expression;
      const criterion=active.state==='不适用'?'本期不适用。':r.rule?(active.ok?'':'参考标准 ')+r.rule:'评价依据待补充。';
      const text={'指标解释':active.definition||active.name,'计算方法':formula,'评价标准':criterion,'评价结果':result(active)}[b.text];
      if(text)put(n+1,text,[active]);
    }
    if(index!==ordered.length)throw Error('Word 指标标题与标准不一致');
    const diagnosis=t=>{
      if(t.ok)return t.x.analysis||result(t);
      const m=t.mapMetric;
      if(!m?.uncovered?.length)return result(t);
      const examples=m.uncovered.slice(0,3).join('、');
      return `【${reading(t).grade}】按${m.radius}米直线半径初筛，${m.uncovered.length}个小区点位未被已检出的${m.label}覆盖，包括${examples}。${m.reason}`;
    };
    for(const [d,positions] of [['C',[333,334,335,336,337,338,339,340,341,342,343,344,345,346,347,348,349]],['B',[550,552,554,556,558,560,562,564,566]],['M',[737,740,741,744,747,750,754,757,761,764,768,772,777,780]],['H',[889,891,893,898,903,904,909,910,913,914]]]){
      positions.forEach((n,i)=>{
        const list=dim(d).slice(i,i===positions.length-1?undefined:i+1);
        if(d==='B'){
          put(n,unique(list.map(t=>t.name)),list);put(n+1,describe(list,diagnosis),list);
        }else put(n,describe(list,diagnosis),list);
      });
    }
    for(const [d,start,end] of [['H',919,929],['M',931,947],['B',949,960],['C',962,985]]){
      const items=dim(d).filter(t=>t.linked.length||raw(t).advice||t.grade==='不足');
      if(!items.length)put(start,'暂无已核实治理建议。');
      items.forEach((t,i)=>put(start+i,`${t.name}。${advice(t)}`,[t]));
    }
    const planKeys=[989,998,1009,1026,1033,1042,1053];
    planKeys.forEach((n,j)=>{
      const rows=plans.filter(a=>Number(a.group||0)===j);
      put(n+1,rows.map(a=>`${a.name}。${a.content}　${a.owner}`).join('\n')||'暂无已登记项目。');
    });
    for(const [i,phase] of ['近期','中期','远期'].entries()){
      const list=plans.filter(a=>a.phase===phase),n=1092+i*3,years=unique(list.map(a=>a.year));
      const label=(years?years+' ':'')+phase+'建设项目';
      put(n,`6.3.${i+1} ${label}`);put(n+1,`${phase}计划安排 ${list.length} 项。`);
      put(n+2,`表6-3-${i+1} ${label}`);wordText[n+2]=' '+label;
    }
    const table=(i,rows,links=[])=>{tables[i]={rows,refs:links}};
    table(1,extras.map(t=>[t.dimension,t.topic,t.seq,t.name,t.reason]),codes(extras));
    const base=t=>[t.topic,t.seq,t.name];
    for(const [i,d] of ['H','M','B','C'].entries()){
      const list=dim(d),keys=codes(list);
      table(2+i,list.map(t=>[t.dimension,...base(t)]),keys);
      const data=list.map(t=>{
        const r=reading(t);
        return [...base(t),r.value,(t.objects?r.ratio:r.rule)||'—',r.grade];
      });
      table([14,13,8,7][i],data,keys);
      table(21+i,list.map((t,j)=>{
        const cells=[...data[j]];
        if(d==='M')cells.splice(4,0,t.ok?t.value:'—');
        if(d==='C')cells.splice(5,0,reading(t).source||'—');
        return cells;
      }),keys);
      const issues=list.filter(t=>t.linked.length||raw(t).advice||t.grade==='不足');
      const details=[],links=[];
      for(const t of issues){
        const areas=src.estates.filter(o=>t.linked.some(f=>f.estate===o.id)||raw(t).affected?.includes(o.id));
        if(d==='H'||d==='M'){
          for(const o of areas.length?areas:[{}]){
            const findings=t.linked.filter(f=>f.estate===o.id);
            const buildings=[...new Set(findings.map(f=>f.building))];
            const names=buildings.map(id=>o.buildings?.find(b=>b[0]===id)?.[1]||id);
            const issue=unique(findings.map(f=>f.title))||cause(t);
            details.push(d==='H'?[...base(t),t.value,t.ratio,issue,buildings.length||'—',unique(names),o.name,'—','—',t.grade]:
              [...base(t),t.value,o.name?1:'—',issue,o.name,'—',t.grade]);
            links.push(t.code);
          }
        }else{
          details.push(d==='B'?[...base(t),t.value,t.rule,cause(t),t.grade]:[...base(t),t.value,t.rule,source(t),t.grade,cause(t)]);
          links.push(t.code);
        }
      }
      table(25+i,details,links);
      table(29+i,issues.map(t=>{
        const row=base(t);
        if(d!=='C')row.push(t.value);
        if(d==='H')row.push(unique(t.linked.map(f=>src.estates.find(o=>o.id===f.estate)?.name)),'—','—');
        if(d==='B')row.push(t.rule);
        return [...row,cause(t),advice(t),raw(t).actionType||'待明确',owner(t)];
      }),codes(issues));
    }
    table(6,[
      ['优良','指标值达到或超过目标值','正向指标按目标值分档。其他指标按各专项评价标准执行。'],
      ['中等','指标值达到目标值的 80%，但未达到目标值',''],
      ['不足','指标值低于目标值的 80%','']
    ]);
    const support=k=>{
      const t=byCode[k];
      if(t.state==='待复核'||t.state==='不适用'||t.x.basis&&t.x.basis!==t.basis)return [];
      return t.x.support?.split(/\r?\n/).filter(line=>line.trim()).map(line=>line.split(/[|\t]/).map(v=>v.trim()))||[];
    };
    for(const [i,k] of [[9,'B24'],[11,'B28']]){
      const t=byCode[k],manual=support(k),rows=[];
      if(t.state!=='不适用'){
        for(const [name,address,amount] of manual)rows.push([name+(t.ok?'':'（未核定）'),address||'—',amount||'—']);
        // Signed lists take precedence. Map names alone never supply seats or site area.
        if(!t.ok||!manual.length){
          const listed=new Set(manual.map(row=>row[0]));
          for(const name of t.facility.names)if(!listed.has(name))rows.push([name+'（地图候选，未核定）','—','—']);
        }
      }
      table(i,rows,rows.map(()=>k));
    }
    const b25=byCode.B25,x=raw(b25),weighted=x.mode==='分项加权',serviceRows=support('B25');
    const life=b25.life.rows.map((r,i)=>{
      const manual=serviceRows[i]||[];
      const known=r.surveyed||r.count||r.coverage!=null;
      const showMap=known&&(!b25.ok||x.mode==='空间分析');
      const note=!b25.ok&&(showMap||manual.length)?'（未核定）':'';
      const label=r.label+note;
      if(!showMap)return [label,...(manual.length?manual:['—','—','—','—'])];
      const count=r.count||r.surveyed?String(r.count):'—';
      const coverage=r.verified||(r.coverage!=null?r.coverage+'%（点位）':'—');
      return [label,count+(r.surveyed?'':'（部分）'),manual[1]||'—',coverage,
        manual[3]||(r.radius?'初筛半径 '+r.radius+' 米':'—')];
    });
    const overall=reading(b25);
    life.push(['达标率',...[0,1,2].map(i=>weighted?x['score'+i]+'%':'—'),'—'],
      ['综合配套达标率',...Array(4).fill(overall.value+(overall.preview?' · '+overall.grade:''))]);
    table(10,life,life.map(()=>'B25'));
    const projectRow=(a,i)=>[a.type||blocks.find(b=>b.p===planKeys[+a.group||0])?.text.replace(/^6\.1\.\d+\s*/,''),a.category||byCode[a.code]?.topic,i+1,a.name];
    ['近期','中期','远期'].forEach((phase,i)=>{
      const list=plans.filter(a=>a.phase===phase);
      table(17+i,list.map((a,j)=>[...projectRow(a,j),a.content]),codes(list));
    });
    table(20,plans.map((a,j)=>[...projectRow(a,j),...funds.map(f=>f===a.fund?'★':'—'),a.fund]),codes(plans));
    table(33,plans.map((a,j)=>[...projectRow(a,j),a.content,a.owner,[a.phase,a.year].filter(Boolean).join(' ')]),codes(plans));
    for(const b of blocks){
      if(b.style==='Heading 1'){
        const num=['','一、','二、','三、','四、'][chapters.length]||'';
        chapters.push({title:num+b.text,items:[]});
      }
      const c=chapters.at(-1),k=b.p;
      if(b.table&&tables[b.table]){
        const data=tables[b.table];
        c.items.push({kind:'table',table:b.table,cols:b.heads.at(-1),merges:b.merges,heads:b.heads,widths:b.widths,...data});
      }
      if(k){
        const text=b.style==='Heading 1'?c.title:(values[k]??b.text);
        if(text)c.items.push({p:k,text,wordText:b.style==='Heading 1'?b.text:wordText[k],kind:b.style.startsWith('Heading')?'heading':'text',level:+b.style.at(-1)||0,refs:refs[k],ref:refs[k]?.[0],caption:/^[图表]\s*\d/.test(text)});
      }
      if(b.figures.length)c.items.push({kind:'images',ids:b.figures,images:b.figures.map(id=>figureMap[id])});
    }
    chapters.forEach((c,i)=>{
      const extra=batch.notes?.[i];
      if(extra){
        const dest=[4,55,85,117,914,985,1113,1122,1127,1132,1133][i];
        const item=c.items.find(b=>b.p===dest);
        if(item)item.text+='\n'+extra;
        else c.items.push({kind:'text',text:extra,p:dest});
      }
      c.fingerprint=HealthCore.fingerprint([title,c.items,...c.items.flatMap(b=>(b.refs||[]).map(k=>byCode[k]?.basis))]);
      c.approved=batch.signoff?.[i]===c.fingerprint;
    });
    return {chapters,figures:figureMap,readings};
  }
  globalThis.bindHealthWord=bind;
})();
