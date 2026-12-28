(function(){
  'use strict';
  // The old Word master has one fixed paragraph per historical measure. Keep
  // it for old snapshots and compose both new preview and DOCX from these rows.
  function bind({layout,project,batch,src,results,readings,findings,meta,org,period,title,warnings}){
    const chapters=[],figures={},used=new Set(),manual=new Set(Object.values(batch.figures||{}));
    const index=new Map(results.map(t=>[t.code,t]));
    const groups=HealthStandards.dimensions.map(name=>({name,items:results.filter(t=>t.dimension===name)}));
    const plans=(batch.plans||[]).filter(a=>a.name);
    const marked=results.filter(t=>t.linked.length||t.ok&&t.state!=='不适用'&&(t.grade==='未达标'||t.x.advice));
    const labels=['加强既有建筑改造利用','推进老旧小区整治','开展完整社区建设','推进老旧街区更新','完善城市功能','加强基础设施建设','修复城市生态系统'];
    const join=arr=>[...new Set(arr.filter(Boolean))].join('、');
    const linkedPlans=t=>plans.filter(a=>a.code===t.code);
    const problem=t=>join([t.ok&&t.x.analysis,...t.linked.map(f=>f.title),t.grade==='未达标'&&'未达到项目目标']);
    const advice=t=>join([t.ok&&t.x.advice,...t.linked.map(f=>f.advice)]);
    const label=t=>t.seq+'　'+t.name;
    const value=t=>{
      const r=readings[t.code];
      return r.preview?r.value+'（未核定）':r.value;
    };
    for(const s of layout.slots){
      const picked=batch.figures?.[s.id];
      const refs=index.get(s.code)?.linked||[];
      let photo=picked&&src.photos.find(p=>String(p.id)===String(picked));
      if(!picked&&s.kind==='现场图')photo=src.photos.find(p=>!used.has(p.id)&&!manual.has(String(p.id))&&refs.some(f=>String(f.photoId)===String(p.id)));
      if(picked&&picked!=='skip'&&!photo)warnings.push(s.id+' 已选图件失效');
      if(photo){
        used.add(photo.id);
        figures[s.id]={...s,photo:photo.id};
      }
    }
    let section;
    function chapter(name){
      section={title:name,items:[]};chapters.push(section);
      if(chapters.length>1)section.items.push({kind:'heading',level:1,text:name});
    }
    function text(s,p){
      if(s)section.items.push({kind:'text',text:String(s),p});
    }
    function heading(s,t){
      section.items.push({kind:'heading',text:s,level:t?3:2,ref:t?.code,refs:t?[t.code]:[]});
    }
    function images(code){
      const matches=Object.values(figures).filter(f=>f.code===code);
      if(matches.length)section.items.push({kind:'images',images:matches,ids:matches.map(f=>f.id)});
    }
    function table(id,cols,widths,rows,refs=[],refColumn=1){
      section.items.push({kind:'table',table:id,cols,widths,rows,refs,refColumn});
    }
    function overview(group){
      const rows=group.items;
      const approved=rows.filter(t=>t.ok&&t.state!=='不适用').length;
      const skipped=rows.filter(t=>t.ok&&t.state==='不适用').length;
      return [group.name,rows.length,approved,skipped,rows.length-approved-skipped,rows.filter(t=>t.grade==='未达标').length];
    }
    function criteria(t){
      const r=readings[t.code];
      return t.state==='不适用'?'—':t.ok&&r.rule?r.rule+t.unit:r.rule||'未设定';
    }
    const date=meta.date||new Date().toISOString().slice(0,7);
    const year=meta.year||String(period||'').match(/\d{4}/)?.[0]||date.slice(0,4);
    chapter('封面与目录');
    text(meta.title||project.name||'城市体检',1);text(year+'年城市体检报告',2);
    text(org||'编制单位待补',3);text(date.replace('-','年')+'月',4);
    chapter('一、工作概述');
    heading('1.1 工作背景与目标');
    text(meta['工作背景']||project.desc||'工作背景待补充。');text(meta['工作目标']||'工作目标待补充。');
    text(meta['工作原则']||'工作原则待补充。');
    heading('1.2 体检范围与调查期');
    text('调查期为'+(period||'待确认')+'。'+join([project.administrativeArea,project.area,project.scope,+project.scopeAreaSqKm>0&&project.scopeAreaSqKm+' 平方千米'])+'。');
    text('台账登记 '+src.estates.length+' 个小区、'+(src.houses?src.houses+' 栋住宅':'住宅楼栋待登记')+(src.complete?'':'（底数待补）')+'。'+(src.residents.count?'片区常住人口 '+src.residents.count+' 人。':''));
    text('已收集 '+src.photos.length+' 张现场照片，关联 '+findings.length+' 条核实记录。');
    heading('1.3 工作组织与技术路线');text(meta['组织与技术路线']||'依据调查台账、现场复核及主管部门统计资料，逐项核实调查对象、时间与范围。');
    images('');
    chapter('二、指标体系与评价方法');
    text('采用地级及以上城市体检基础指标，共 55 项。住房 8 项、小区（社区）10 项、街区 8 项、城区（城市）29 项，其中问题整治 2 项。');
    text('依据'+HealthStandards.source+'。指标名称、编号与单位采用附件一第 189–195 页，维度见第 8、129–133 页，计算按各指标正文解释。');
    text(meta['调查与评价方法']||'按指标规定的对象和单位统计。地图候选点、量取的存量面积和未经核定的试算值只作辅助。');
    text('手册参考目标供核对，评级采用项目确认的目标。未设目标的指标仅报告实测值，未核定或不适用的指标不计入达标统计。');
    table(2,['序号','基础指标','维度','专项'],[8,44,21,27],results.map(t=>[t.seq,t.name,t.dimension,t.topic]),results.map(t=>t.code));
    chapter('三、总体结论');
    table(3,['统计分组','项数','已核定','不适用','待核实','未达标'],[28,12,15,15,15,15],groups.map(overview));
    heading('3.1 工作成效');text(meta['工作成效']||'已核定且达到项目目标的指标共 '+results.filter(t=>t.grade==='达标').length+' 项。');
    heading('3.2 存在问题');text(meta['存在问题']||'需结合项目目标和现场复核进一步分析的问题见问题清单。');
    chapter('四、指标分析评价');
    for(const [i,g] of groups.entries()){
      heading('4.'+(i+1)+' '+g.name+'（'+g.items.length+' 项）');
      for(const t of g.items){
        heading(label(t),t);
        text(t.definition+'（手册第 '+t.page+' 页）');
        if(t.pair&&t.x.mode==='台账录入')text('采用主管部门同口径统计值。');
        else if(t.expression!==t.definition)text('核算方法为'+t.expression.replace(/。$/,'')+'。');
        if(t.ok){
          if(t.state==='不适用')text('本期不适用。'+t.x.source);
          else{
            const detail=t.detailText?t.detailText+'。':t.x.mode==='分子分母复算'&&t.pair?t.pair.map((f,j)=>f.label+' '+(j===0?t.x.top:j===1?t.x.bottom:t.x.raw[f.key])+f.unit).join('，')+'。':'';
            text(detail+'核定值为 '+t.value+(t.ratio?'，问题占比 '+t.ratio:'')+'。'+(t.rule?'项目目标为 '+t.rule+t.unit+'，'+t.grade+'。':'本项未设项目目标。'));
            if(t.needsYear)text('采用统计年度为 '+t.x.dataYear+' 年'+(t.net?'，比较年度为 '+(Number(t.x.dataYear)-1)+' 年。':'。'));
            text('取数依据为'+t.x.source+'。核定人 '+t.x.reviewer+'。');
            text(t.x.analysis);
            if(t.x.support)text(t.x.support);
          }
        }else text(readings[t.code].text||t.state);
        images(t.code);
      }
    }
    chapter('五、整治建议');
    if(!marked.length)text('暂无已核实的整治建议。');
    for(const t of marked){
      heading(label(t),t);text(problem(t));text(advice(t)||'整治措施待补充。');
      text('责任单位为'+(join(linkedPlans(t).map(a=>a.owner))||'待明确')+'。');
    }
    chapter('六、行动建议');
    heading('6.1 拟实施项目及建设时序');
    text('建议库共 '+plans.length+' 条，正式入库数量以第 55 项核定结果为准。');
    const registered=HealthStandards.registry(batch);
    if(registered.entries.length){
      text(registered.prior+' 年体检生成并正式入库的项目凭证按编号列示，统计结果以第 55 项核定值为准。');
      for(const a of registered.entries)text(join([a.name,a.registryId,a.registryDate,a.registryProof,a.healthBasis])+'。');
    }
    for(const phase of ['近期','中期','远期']){
      const list=plans.filter(a=>a.phase===phase);
      if(list.length){heading(phase+'项目');for(const a of list)text(join([a.name,a.year,a.owner,a.content])+'。')}
    }
    heading('6.2 实施机制');text(meta['实施机制']||'实施机制待补充。');
    heading('6.3 资金来源');text(meta['资金来源建议']||'资金来源建议待补充。');
    chapter('附录一　指标核算结果');
    table(21,['序号','指标','本期值','目标','状态','依据'],[7,30,17,12,12,22],
      results.map(t=>[t.seq,t.name,value(t)+(t.detailText?'\n'+t.detailText:''),criteria(t),t.ok&&t.state!=='不适用'&&t.rule?t.grade:t.state,readings[t.code].source||'—']),results.map(t=>t.code));
    chapter('附录二　问题清单与台账');
    const records=marked.flatMap(t=>t.linked.length?t.linked.map(f=>({t,f})):[{t}]);
    table(25,['序号','关联指标','位置','主要问题','证据或依据'],[8,27,18,25,22],
      records.map(({t,f})=>[t.seq,t.name,f?.place||'—',f?.title||problem(t)||'待补',f?.proof||t.x.source||'—']),records.map(r=>r.t.code));
    chapter('附录三　治理建议清单');
    table(29,['序号','关联指标','整治类型','建议措施','责任单位'],[8,29,15,30,18],
      marked.map(t=>[t.seq,t.name,t.ok&&t.x.actionType||'待明确',advice(t)||'待补',join(linkedPlans(t).map(a=>a.owner))||'待明确']),marked.map(t=>t.code));
    chapter('附录四　城市更新项目建议库');
    table(33,['关联序号','项目名称','行动类型','建设内容','时序','责任单位','资金来源'],[9,18,16,20,11,13,13],
      plans.map(a=>[index.get(a.code)?.seq||'—',a.name,labels[+a.group],a.content,join([a.phase,a.year]),a.owner,a.fund]),plans.map(a=>a.code));
    for(const [i,c] of chapters.entries()){
      if(batch.notes?.[i])c.items.push({kind:'text',text:batch.notes[i]});
      const linked=c.items.flatMap(b=>b.refs||[]);
      c.fingerprint=HealthCore.fingerprint([layout.edition,title,c.items,linked.map(k=>index.get(k)?.basis)]);
      c.approved=batch.signoff?.[i]===c.fingerprint;
    }
    return {chapters,figures,readings};
  }
  globalThis.bindHealth2026=bind;
})();
