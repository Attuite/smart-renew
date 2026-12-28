(function(){
  'use strict';
  const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const {compose,calculate,fingerprint}=HealthCore;
  const standards=HealthStandards;
  const button=(action,label,id='',primary=false)=>`<button type="button" class="btn ${primary?'btn-primary':'btn-outline'} btn-sm" data-act="${action}" data-id="${h(id)}">${h(label)}</button>`;
  const input=(title,key,value='',type='text')=>`<label>${h(title)}<input name="${h(key)}" type="${type}" ${type==='number'?'step="any" min="0"':''} value="${h(value)}"></label>`;
  const area=(title,key,value='')=>`<label>${h(title)}<textarea rows="3" name="${h(key)}">${h(value)}</textarea></label>`;
  const options=(list,value)=>list.map(item=>{
    const [k,v]=Array.isArray(item)?item:[item,item];
    return `<option value="${h(k)}" ${k===value?'selected':''}>${h(v)}</option>`;
  }).join('');
  const select=(title,key,list,value)=>`<label>${title}<select name="${key}">${options(list,value)}</select></label>`;
  const values=form=>Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
  const notice=s=>`<p class="hb-hint">${h(s)}</p>`;
  const idOf=k=>document.getElementById(k);
  const residentLabel=info=>info.conflict?'数据不一致':info.count?Number(info.count).toLocaleString('zh-CN')+' 人':'待补充';
  const summary=book=>book.results.map(t=>{
    const r=book.readings[t.code];
    return {code:t.code,seq:t.seq,dimension:t.dimension,unit:t.unit,name:t.name,value:t.value,grade:t.grade,ratio:t.ratio,state:t.state,source:t.ok?t.x.source:'',reviewer:t.ok?t.x.reviewer:'',basis:t.basis,
      ...(t.revision?{revision:t.revision,detail:t.detailText||''}:{}),
      ...(r.preview?{preview:r.text}:{})};
  });
  function fieldsHtml(t,x){
    const k=t.code;
    const names={
      B24:['中学服务覆盖的居住用地面积','居住用地总面积'],B28:['公园服务覆盖的居住用地面积','居住用地总面积'],
      C35:['可计入的体育场地面积'],C36:['公共文化设施面积'],C41:['公园绿地面积'],
      C37:['道路总长度','统计区域面积'],C38:['生态化岸线长度','岸线总长度'],
      C39:['达标慢行道路长度','慢行道路总长度'],C40:['可游憩岸线长度','可用岸线总长度'],
      C42:['新建绿色建筑面积','全部新建建筑面积'],C43:['防洪达标面积','防洪管控总面积'],
      C48:['消防服务覆盖面积','应覆盖的建设用地面积'],C52:['去重后的闲置及低效用地面积','建设用地总面积'],
      C56:['按期处置的有效办件数','建成区总面积']
    };
    const single={
      B26:'缺少的多功能运动场地数',B27:'缺少的文化活动中心数',B29:'存在乱停放问题的道路数',
      B30:'跨河通道便捷度得分',B31:'平均单程通勤时间',B32:'需改造的老旧商业街区数',
      B33:'需改造的老旧厂区数',B34:t.edition?'需更新改造的老旧生活街区数':'需改造的老旧街区数',C45:'文化资源受损事件数',
      C46:'擅自拆除的建构筑物数',C49:'严重易涝积水点数',C50:'有平急两用潜力的设施数'
    };
    const number=(label,key,unit,value,integer=false)=>`<label>${h(label)}${unit?'（'+h(unit)+'）':''}
      <input name="${key}" type="number" step="${integer?1:'any'}" ${t.net&&key==='entry'?'':'min="0"'} inputmode="${integer?'numeric':'decimal'}"
        placeholder="请输入${integer?'数量':'数值'}" value="${h(value)}"></label>`;
    if(t.life)return '';
    if(!t.pair){
      const title=t.edition&&!t.objects?t.name.split('（')[0]:single[k]||(k[0]==='H'?'问题住宅楼栋数':'问题小区数');
      return `<div class="hb-amounts" data-mode="台账录入">${number(title,'entry',t.unit,x.entry,t.edition?['栋','个','起','条','座'].includes(t.unit):!['B30','B31'].includes(k))}</div>`;
    }
    if(t.revision){
      const entries=t.pair.map((f,i)=>{
        const key=i===0?'top':i===1?'bottom':f.key;
        return number(f.label,key,f.unit,x[key]??x.raw?.[f.key],['人','件','个','处','栋','项','人次','套（间）'].includes(f.unit));
      });
      if(k==='N44')[entries[1],entries[2]]=[entries[2],entries[1]];
      const direct=t.types?'':`<div class="hb-amounts" data-mode="台账录入">${number('主管部门同口径统计值','entry',t.unit,x.entry,t.unit==='个')}</div>`;
      return `<div class="hb-amounts" data-mode="分子分母复算"><div class="hb-grid">${entries.join('')}</div><small>${h(t.expression)}</small></div>`+direct;
    }
    const part=i=>{
      const f=t.pair[i],name=i?'bottom':'top';
      return number(names[k]?.[i]||f.label,name,f.unit,x[name]??x.raw?.[f.key],!!t.rateName||['人','件','个','栋','套（间）'].includes(f.unit));
    };
    const pair=t.residents?part(0):t.rateName?part(1)+part(0):part(0)+part(1);
    const fields=`<div class="hb-amounts" data-mode="分子分母复算">
      <div class="${t.residents?'':'hb-grid'}">${pair}${k==='C56'&&!t.edition?number('平台覆盖面积','C56.02','km²',x.raw?.['C56.02']):''}</div>
      ${['C51','C53'].includes(k)?'<small>已完成数量只计通过竣工验收的'+(k==='C51'?'小区。':'城中村。')+'</small>':''}
      </div>`;
    if(t.edition)return fields+`<div class="hb-amounts" data-mode="台账录入">${number('主管部门统计值','entry',t.unit,x.entry)}</div>`;
    return x.mapArea?`<details class="hb-correct"><summary>调整可计入的场地面积</summary>${fields}</details>`:fields;
  }
  let catalog,instance=0;
  // Send an invalidation only. Each tab reloads the current project's record,
  // including its scope and period, without sharing counts between projects.
  const residentSignal='smart_renew_scope_residents_changed';
  let syncResidents;
  window.addEventListener('storage',e=>{
    if(e.key!==residentSignal||!e.newValue)return;
    const id=e.newValue.split('/')[0];
    delete projectReadCache[id];
    invalidateDiagnosticReportCache(id);
    if(String(currentRoute?.projectId)!==id)return;
    if(currentRoute.projectView==='overview')renderDetailPage();
    else syncResidents?.(id);
  });
  async function read(id){
    await ensureServerStorage();
    const query='?projectId='+encodeURIComponent(id);
    const [project,records,issues,photos,index,versions]=await Promise.all([
      storageApi('/api/projects/'+id),...['analysis-records','issues','photos','project-data','reports'].map(k=>storageApi('/api/'+k+query).then(r=>r.items||[]))
    ]);
    if(String(project.id)!==String(id))throw Error('项目编号不匹配');
    return {project:await HealthMap.restoreMeasurements(project),records,issues,photos:photos.filter(p=>!isAnnotatedPhotoRecord(p)),index,versions,categories:communityCategorySets};
  }
  async function loadCatalog(){
    if(!catalog)catalog=Promise.all(['standard','layout'].map(async k=>{
      const res=await fetch(`assets/data/health-${k}.json`);
      if(!res.ok)throw Error('指标标准加载失败');
      return res.json();
    })).catch(e=>{catalog=null;throw e});
    const [standard,layout]=await catalog;
    return [standard,{...layout,blocks:(await HealthWord.load()).blocks}];
  }
  function forProject(project,base,layout){
    return standards.isNew(project)?[standards.compile(base),standards.layoutFor(layout)]:[base,layout];
  }
  async function mount(root,id,report){
    const token=++instance;
    root.innerHTML='<div class="result-empty">正在核对项目台账、正式问题和指标来源…</div>';
    const hash=location.hash;
    const live=()=>token===instance&&hash===location.hash&&root.isConnected;
    try{
      const [[base,master],data]=await Promise.all([loadCatalog(),read(id)]);
      const [standard,layout]=forProject(data.project,base,master);
      const current=standards.isNew(data.project);
      const dimensions=current?standards.dimensions:HealthCore.dimensions;
      const edition=current?standards.edition:standards.legacy;
      const sameVersion=p=>standards.version(p)===edition;
      if(!live()||report&&diagnosticViewMode!=='health')return;
      projectReadCache[id]=data.project;
      projectRecordsReadCache[id]=data.records;
      invalidateDiagnosticReportCache(id);
      let book=compose(data,standard,layout),batch=data.project.healthBook||{};
      let dim='',filter='',q='',chapter=0,history=null,locked=false;
      const href=view=>SmartRenewStructure.projectHash(id,view);
      const link=(view,text)=>`<a href="${href(view)}">${h(text)} ↗</a>`;
      const codeRow=k=>book.results.find(t=>t.code===k);
      const imgUrl=photo=>usablePhotoUrl(book.src.photos.find(a=>String(a.id)===String(photo))?.url||'');
      const warn=e=>showToast(e.message||String(e),'error');
      root.innerHTML=(report?diagnosticViewSwitch():'')+'<div class="hb"></div>';
      const ui=root.querySelector('.hb');
      // A search may finish after the user has opened the library or the current report.
      const pending=CommunityBatch.pending(data.project,communityProjectScope(data.project));
      if(pending)pending.then(async()=>{
        if(!live()||!ui.isConnected||locked)return;
        const fresh=await read(id);
        if(!live()||!ui.isConnected||locked)return;
        if(!sameVersion(fresh.project))return mount(root,id,report);
        Object.assign(data,fresh);
        projectReadCache[id]=data.project;
        invalidateDiagnosticReportCache(id);
        batch=data.project.healthBook||{};
        book=compose(data,standard,layout);
        draw();
      }).catch(warn);
      async function verify(){
        const fresh=await read(id);
        if(!live()||!ui.isConnected)throw Error('已切换项目，请重新打开');
        if(!sameVersion(fresh.project))throw Error('项目已切换指标版本，请刷新页面');
        const now=compose(fresh,standard,layout);
        if(fingerprint(fresh.project.healthBook||{})!==fingerprint(batch)||
          fingerprint(now.chapters)!==fingerprint(book.chapters)||fingerprint(summary(now))!==fingerprint(summary(book)))
          throw Error('项目来源或核定数据已更新，请刷新页面后重试');
        return fresh;
      }
      function switchEdition(){
        const target=current?standards.legacy:standards.edition;
        const saved=data.project.otherHealthBook;
        const label=current?'原项目版（57 项）':'2026 年基础版（55 项）';
        const desc=saved?.standardVersion===target?'将恢复这个版本上次保存的指标、章节和报告资料。':
          '首次切换只沿用项目资料、调查期及常住人口。指标核定、项目清单、章节和配图将独立保存。';
        dialog('切换到'+label,notice(desc)+notice('当前版本完整保留，可随时切回。切换会更改当前项目使用的指标版本，不改历史快照。'),
          submit('切换并保存'),async()=>{
            const fresh=await verify();
            const prior=fresh.project.otherHealthBook;
            const next=prior?.standardVersion===target?prior:{
              standardVersion:target,meta:{...batch.meta},scopeResidents:batch.scopeResidents,results:{}
            };
            const p={...fresh.project,healthBook:next,otherHealthBook:{...batch,standardVersion:edition},updatedAt:new Date().toISOString()};
            await storeBook(p);
            await mount(root,id,report);
          });
      }
      async function storeBook(p){
        await storageApi('/api/projects/'+id,{method:'PUT',body:JSON.stringify(p)});
        await saveProjectLocal(p).catch(()=>showToast('已保存到服务，本机浏览器备份失败','info'));
        Object.assign(projectReadCache[id]||{},p);
        data.project=projectReadCache[id]=p;
        invalidateDiagnosticReportCache(id);
        window.scheduleProjectDataIndexSync?.(id);
      }
      async function persist(next){
        next={...next,standardVersion:edition};
        const fresh=await verify();
        const info=book.src.residents;
        if(!next.scopeResidents&&info.count){
          const prior=HealthCore.setResidents({...data.project,healthBook:{...batch,results:next.results}},info.count,info.source);
          next={...next,scopeResidents:prior.scopeResidents,results:prior.results};
        }
        await storeBook({...fresh.project,updatedAt:new Date().toISOString(),healthBook:next});
        batch=next;
        book=compose(data,standard,layout);
        draw();
        showToast('已保存到当前项目','success');
      }
      function dialog(title,body,submit,save){
        const el=document.createElement('dialog');
        el.className='hb hb-dialog';
        el.innerHTML=`<form novalidate><header><h3>${h(title)}</h3>${button('close','关闭')}</header><div class="hb-content">${body}</div><footer><span role="alert"></span>${submit||''}</footer></form>`;
        document.body.append(el);
        const form=el.querySelector('form');
        el.querySelector('[data-act=close]').onclick=()=>el.close();
        el.onclose=()=>{el.remove();window.removeEventListener('hashchange',leave)};
        function leave(){el.close()}
        window.addEventListener('hashchange',leave);
        el.addEventListener('click',e=>{
          const a=e.target.closest('[data-act]');
          if(a?.dataset.act==='review'){el.close();openProjectReviewRecord(a.dataset.id,id)}
          if(e.target.closest('a[href^="#"]'))el.close();
        });
        form.onsubmit=async e=>{
          e.preventDefault();
          if(locked||!save||!e.submitter)return;
          const action=e.submitter.value;
          locked=true;
          const buttons=form.querySelectorAll('button[type=submit]');
          buttons.forEach(b=>b.disabled=true);
          try{await save(form,action);el.close()}
          catch(error){el.querySelector('[role=alert]').textContent=error.message}
          finally{locked=false;buttons.forEach(b=>b.disabled=false)}
        };
        el.showModal();
        return form;
      }
      const submit=(label,value='save',main=true)=>`<button class="btn btn-sm ${main?'btn-primary':'btn-outline'}" type="submit" value="${value}">${label}</button>`;
      function populationButton(){
        return button('residents','片区常住人口 · '+residentLabel(book.src.residents));
      }
      function updateResidentDisplays(){
        for(const field of document.querySelectorAll('dialog[open] [data-resident-count]'))
          field.dispatchEvent(new Event('residents-updated'));
      }
      syncResidents=async projectId=>{
        if(projectId!==String(id)||!live()||!ui.isConnected)return;
        const busy=()=>locked||document.querySelector('dialog[open] [name=residents]');
        try{
          const p=await freshCommunityProject(id);
          if(!live()||!ui.isConnected)return;
          const unchanged=project=>fingerprint({...HealthCore.setResidents(project,''),scopeResidents:null});
          if(busy()||unchanged(data.project)!==unchanged(p)||HealthCore.residentsFor(p).key!==book.src.residents.key){
            showToast('片区资料已在其他页面更新，请刷新后核对','info');
            return;
          }
          data.project=p;
          batch=p.healthBook||{};
          book=compose(data,standard,layout);
          draw();
          updateResidentDisplays();
        }catch(err){warn(err)}
      };
      function editResidents(){
        const p=data.project,info=book.src.residents;
        const scope=[p.name,p.scope,p.scopeAreaSqKm?Number(p.scopeAreaSqKm).toFixed(2)+' 平方公里':'',info.period].filter(Boolean).join(' · ');
        const form=dialog('片区资料 · 常住人口',`
          <div class="hb-context"><b>${h(scope)}</b>
          <p>${current?'用于片区概况。第 29 项请单独核实建成区常住人口，以免套用片区人数。':'本片区只填一次。体育场地、公共文化设施和公园绿地的人均面积共用这个人数。'}</p></div>
          ${info.conflict?notice('原有记录中的人数不同，已暂停引用。请核对后统一填写。'):''}
          <label>片区常住人口（人）<input name="residents" type="number" min="1" step="1" value="${h(info.count)}" placeholder="填写本片区同期人数，无数据请留空"></label>
          ${input('数据来源（选填）','residentSource',info.source)}
          ${notice('保存后关联指标和报告同步更新。已核定的相关指标在数据变更后需要复核。')}`,
          submit('保存片区资料'),async f=>{
            const field=f.elements.residents;
            if(!field.validity.valid)throw Error('请填写正整数人数，没有数据时留空');
            await persist(HealthCore.setResidents(data.project,field.value,f.elements.residentSource.value));
            updateResidentDisplays();
            try{localStorage.setItem(residentSignal,id+'/'+Date.now())}catch{}
          });
        form.closest('dialog').classList.add('hb-indicator');
        form.elements.residents.focus();
      }
      function draw(){
        if(!live()||!ui.isConnected)return;
        const {src,enabled,results}=book;
        const verified=(history||book).chapters.filter(c=>c.approved).length;
        const totals=history?.results||results;
        const stats=report?[[totals.filter(t=>['已核定','不适用'].includes(t.state)).length+'/'+totals.length,'已核定指标'],[verified+'/'+book.chapters.length,'已校核章节'],[data.versions.length,'留存版本']]:
          [[enabled.length+'/'+results.length,'已核定'],[results.filter(t=>t.state==='待复核').length,'待复核'],[results.filter(t=>t.state==='待补').length,'待补充']];
        ui.innerHTML=`<header class="hb-header"><div><small>${report?'HEALTH REPORT':'INDICATOR LIBRARY'}　/　${h(data.project.name)}</small><h2>${report?'报告成果':'指标库'}</h2></div>
          <div class="hb-stats">${stats.map(([v,l])=>`<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
          <div class="hb-tools">${report?button('meta','章节资料')+button('figures','图件管理')+button('plans','更新项目库')+button('export','导出 Word','',true):button('maps','一键地图取数')+button('refresh','刷新数据')+`<a class="btn btn-primary btn-sm" href="${href('reports')}">报告成果 →</a>`}</div></header>`;
        if(!history)ui.insertAdjacentHTML('beforeend',`<div class="hb-standard">
          <div><strong>${current?'2026 年基础指标 · 55 项':'原项目指标 · 45 项基础 + 12 项特色'}</strong>
          ${current?`<span>住房 8 · 小区（社区）10 · 街区 8 · 城区（城市）29（含问题整治 2 项）</span>
          <a href="${standards.notice}" target="_blank" rel="noopener">住建部说明 ↗</a>
          <span title="${h(standards.source)}">住建部《城市体检工作手册（试行）》2026 年 5 月 · 附件一 第 189–195 页 · 地级及以上城市</span>`:'<span>保留原有核定结果与报告模板</span>'}</div>
          ${button('edition',current?'切换到原项目版':'切换到 2026 版','',!current)}</div>`);
        if(report){
          if(history)ui.querySelectorAll('[data-act=meta],[data-act=plans],[data-act=figures]').forEach(el=>el.hidden=true);
          renderReport();return
        }
        ui.insertAdjacentHTML('beforeend',`<div class="hb-sources">${populationButton()}${link('ledger',`${src.estates.length} 个小区 · ${src.houses?src.houses+' 栋':''}${src.complete?'':'楼栋待补'}`)}
          ${link('photos',`${src.photos.length} 张照片`)}${link('review',`${book.findings.length} 条已关联问题`)}${link('community',`${Object.keys(src.maps).length} 组空间分析`)}
          ${button('data','项目数据索引')}${button('codes','住房问题编码')}</div>
          <div class="hb-filter"><div class="hb-tabs">${['',...dimensions].map(d=>`<button data-act="dim" data-id="${d}" aria-pressed="${dim===d}">${d||'全部'} <small>${results.filter(t=>!d||t.dimension===d).length}</small></button>`).join('')}</div>
          <select id="hb-state" aria-label="核定状态">${options([['','全部状态'],'待补','待核','待复核','已核定','不适用'],filter)}</select>
          <input id="hb-query" type="search" placeholder="搜索编码、指标或输入项" aria-label="搜索指标" value="${h(q)}"></div>
          <div class="hb-scroll"><table class="hb-catalog"><thead><tr><th>${current?'序号':'编码'}</th><th>维度 · 专项</th><th>指标名称</th><th>${current?'项目目标':'参考标准'}</th><th>测算结果</th><th>达标情况</th><th></th></tr></thead><tbody id="hb-body"></tbody></table></div>`);
        idOf('hb-query').oninput=e=>{q=e.target.value;rows()};
        idOf('hb-state').onchange=e=>{filter=e.target.value;rows()};
        rows();
      }
      function rows(){
        const list=book.results.filter(t=>(!dim||t.dimension===dim)&&(!filter||t.state===filter)&&
          [t.seq,String(t.seq).padStart(2,'0'),t.code,t.name,...(t.aliases||[]),t.dimension,t.topic,t.source,...t.fields.flatMap(f=>[f.key,f.label])].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
        idOf('hb-body').innerHTML=list.map(t=>{
          const c=HealthCore.comparison(t);
          return `<tr data-row="${t.code}"><td><strong>${current?String(t.seq).padStart(2,'0'):t.code}</strong>${current?`<small class="hb-key">${t.code}</small>`:''}</td><td>${t.dimension} · ${h(t.topic)}</td><td>${h(t.name)}</td>
            <td title="${h(c.referenceBasis||c.basis)}">${h(c.referenceTarget||c.target)}</td><td title="${h(c.hint)}">${h(c.listValue||c.value)}${t.detailText?`<small class="hb-key">${h(t.detailText)}</small>`:''}</td>
            <td><span class="hb-badge ${c.kind}" title="${h(t.state)}">${c.kind==='pending'?'':t.x.mode==='空间分析'?'初判 · ':c.preview?'试算 · ':''}${h(c.listStatus||c.status)}</span></td>
            <td><button class="hb-text" data-act="edit" data-id="${t.code}">查看 ↗</button></td></tr>`;
        }).join('')||'<tr><td colspan="7">没有匹配的指标</td></tr>';
      }
      function edit(k){
        let t=codeRow(k);if(!t)return;
        let x=t.x;
        const local=localStorage.getItem('smart_renew_reviewer_name')||'';
        const manualMode=t.pair?'分子分母复算':'台账录入';
        const direct=current&&!!t.pair&&!t.types;
        const legacy=!current&&!direct&&t.pair&&x.mode==='台账录入'&&String(x.entry??'').trim()!=='';
        const defaultMode=t.life?'空间分析':manualMode;
        const roster=k[0]==='H'?book.src.estates.flatMap(o=>o.buildings.map(([id,name])=>[JSON.stringify([o.id,id]),o.name+' '+name])):book.src.estates.map(o=>[o.id,o.name]);
        const known=t.linked.map(f=>k[0]==='H'?JSON.stringify([f.estate,f.building]):f.estate);
        const mode=legacy||direct&&x.mode==='台账录入'||x.mode==='不适用'||t.objects&&x.mode==='对象去重'||t.facility&&x.mode==='空间分析'||t.life&&x.mode==='分项加权'?x.mode:defaultMode;
        const settings=t.objects?select('统计依据','basisMode',[['台账录入','手动填写问题数量'],['对象去重','按已核实的明细统计']],mode):
          t.facility&&!current?select('数据来源','basisMode',[['空间分析','地图覆盖初判'],[manualMode,'填写实际面积']],mode):
          legacy&&!t.rateName?select('数据来源','basisMode',[['台账录入','沿用已有结果'],[manualMode,'填写实测数据']],mode):'';
        const community=k[0]==='M'||t.dimension==='小区（社区）';
        const spatialLink=`<a class="hb-maplink" href="${href('community')}/${k}">查看${community?'社区':'街区'}地图 ↗</a>`;
        const m=t.mapMetric;
        const sports=(k==='C35'||k==='N28')&&m?.measured;
        const fromMap=sports&&x.mapArea;
        const lookup=m?`<section class="hb-map-facts">
          <div class="hb-circle-head"><span>${sports?h(m.count===1?m.names[0]:m.label+' · '+m.count+' 处')+' · 已量 '+h(m.summary):
            h(m.label)+(m.radius?' · 范围内 '+m.count+' 个点'+(m.outside?'，周边 '+m.outside+' 个点':''):'')}</span>${spatialLink}</div>
          ${m.incomplete?'<small>部分检索未完成，仅统计已返回的点位。</small>':''}
          ${m.uncovered?.length?`<details><summary>查看未覆盖小区（${m.uncovered.length}）</summary><p>${h(m.uncovered.join('、'))}</p></details>`:''}
          ${m.names?.length&&!(sports&&m.count===1)?`<details><summary>查看范围内候选点（${m.names.length}）</summary><p>${h(m.names.join('、'))}</p></details>`:''}
        </section>`:'';
        const breakdown=t.life?`<section class="hb-circle" data-mode="空间分析">
          <div class="hb-circle-head"><b>${t.life.missing===8?'八类设施':`达标 ${t.life.passed} 类 · 未达标 ${8-t.life.missing-t.life.passed} 类${t.life.missing?' · 待查 '+t.life.missing+' 类':''}`}</b>${spatialLink}</div>
          <div class="hb-services">${t.life.rows.map(r=>`<div title="${h(r.names.join('、')||r.reason)}">
            <span>${r.label}</span><b class="hb-badge ${r.pass==null?'pending':r.pass?'pass':'fail'}">${r.pass==null?'待查':r.pass?'达标':'未达标'}</b>
            ${r.surveyed||r.count?`<small>${r.count} 个点 · ${h(r.reason)}</small>`:''}</div>`).join('')}</div>
          <details><summary>空间初判依据</summary>
          <p>仅统计范围内设施。中学 1 公里、公园 500 米内的小区点位覆盖率分别按 80%、85% 初筛，优先采用已核定的 B24、B28。圈外设施只参与覆盖计算。</p>
          <p>运动场、医疗、综合服务按 1 公里，商业按 500 米，按全部小区点位覆盖做保守初筛。养老、图书馆按范围内是否检出初筛。点位覆盖不能代替居住用地覆盖，核定前需核实规模、开放和功能条件。</p>
          ${t.life.rows.filter(r=>r.names.length).map(r=>`<p>${r.label} · ${h(r.names.join('、'))}</p>`).join('')}</details></section>`:
          t.facility?`<div class="hb-circle-head"><span>${t.facility.coverage==null?'小区点位覆盖待分析':`小区点位覆盖 ${t.facility.covered} / ${t.facility.total}，待核居住用地面积`}</span>${spatialLink}</div>`:
          lookup?lookup:
          ['B26','B27','B30','B32','B33','B34','C35','C36','C41','C48','N28'].includes(k)?`<div class="hb-circle-head"><span>需补充专项地图检索</span>${spatialLink}</div>`:
          t.waitFor?'':
          community||t.spatial.length?`<div class="hb-circle-head"><span>${h((t.detail?[t.detail]:t.spatial).map(s=>s.label+' '+s.count+' 处'+(s.piles?' · 约 '+s.piles+' 个桩':'')).join(' · ')||'暂无设施统计')}</span>${community?spatialLink:''}</div>`:'';
        const sourceText=m||t.waitFor?'':t.spatial.map(s=>`${s.range||''} ${s.label} ${s.count} 处${s.piles!=null?' · 充电桩 '+s.piles+' 个':''}　${(s.names||[]).join('、')}`).join('；');
        const imports=t.imported.map(i=>({title:i.title,value:i.payload.value??i.payload['指标值']??i.payload['结果']??i.payload['数值']}));
        const registry=k==='R55'?standards.registry(batch):null;
        const form=dialog(`${current?'第 '+t.seq+' 项 · ':''}${k}　${t.name}`,`
          <div class="hb-verdict" aria-live="polite"></div>
          <input type="hidden" name="mode" value="${h(mode)}">
          ${legacy&&t.rateName?'<small data-mode="台账录入">当前沿用已有完成比例，填写数量后自动重算。</small>':''}
          ${t.page?notice('手册第 '+t.page+' 页'+(t.aliases.length?' · 正文或旧版名称 '+t.aliases.join('、'):'')):''}
          ${t.prior?`<details class="hb-fold" ${t.outdated?'open':''}><summary>原 2026 版记录 · 保留备查</summary>
             ${notice('手册口径已更新，原值不会自动参与核算。重新保存后仍可在这里查看旧记录。')}
             <p>${h([t.prior.name,t.prior.mode,t.prior.entry,t.prior.source,t.prior.reviewer].filter(v=>v!=null&&v!=='').join(' · '))}</p>
             ${notice([['原分子',t.prior.top],['原分母',t.prior.bottom],['原目标',t.prior.threshold],['原分析',t.prior.analysis],['原建议',t.prior.advice],...Object.entries(t.prior.raw||{})].filter(([,v])=>v!=null&&v!=='').map(([key,v])=>key+' '+v).join(' · '))}</details>`:''}
          ${current?notice(t.definition):''}
          ${t.evidenceOnly?notice(k==='M18'?'请核实集中充电设施配建情况后按小区统计。':'照片问题只作线索。请按年限和专业评估核实后填写栋数及取数依据。'):''}
          ${registry?`<section data-mode="台账录入">
            ${notice(registry.prior?registry.prior+' 年生成且正式入库的完整记录按编号去重后有 '+registry.entries.length+' 个。另有 '+registry.pending+' 条资料待补。请核实台账是否完整。':'在报告资料中确认体检年度后，可按上一年度的入库凭证汇总。')}
            ${registry.entries.length?button('registered','引用上年度入库清单'):''}
            ${notice('可在报告成果的更新项目库中补录凭证，或填写主管部门同口径核定值和正式入库依据。')}</section>`:''}
          ${direct?select('核算方式','basisMode',[[manualMode,'用原始数据复算'],['台账录入','引用主管部门统计值']],mode):''}
          ${fieldsHtml(t,x)}
          ${t.needsYear?input(k==='N28'?'本次统计年度（较新年度，如 2025）':'本次统计年度（新开工年度，如 2025）','dataYear',x.dataYear):''}
          ${current&&['N43','N44'].includes(k)?notice(k==='N43'?'正文列每小时抽排总量，附件一按每平方千米计。请在取数依据中写明核准的建成区面积和设备统计范围。':'体检内容提到平均日供水量，公式使用日常供水能力。请在取数依据中写明核准的分母。'):''}
          ${current&&k==='C54'?'<label class="hb-check"><input type="checkbox" name="confirmMeasure" '+(x.confirmMeasure?'checked':'')+'> 已核实按分部分项工程数统计，未混用项目数和工地数</label>':''}
          ${current&&k!=='R54'?input('项目目标（选填，单位为'+t.unit+'，如 ≥80、≤6、=0）','threshold',x.threshold):''}
          ${breakdown}
          ${t.residents?`<div class="hb-residents" data-mode="分子分母复算">
            <span>片区常住人口 <b data-resident-count>${residentLabel(t.residents)}</b></span>
            <button type="button" class="hb-text" data-open-residents>片区资料 ↗</button>
          </div>`:''}
          <details class="hb-fold" data-edit><summary>核定与备注</summary>
          <div class="hb-grid">${settings}
          ${t.objects?`<div data-mode="对象去重">${select('统计范围','population',[['all','全部在册对象'],['checked','仅已查对象']],x.population)}</div>`:''}</div>
          <label class="hb-check"><input type="checkbox" data-na ${mode==='不适用'?'checked':''}> 本片区不适用</label>
          ${t.objects&&k[0]==='M'?`<details data-mode="对象去重"><summary>选择经核实存在问题的小区</summary><div class="hb-estates">${book.src.estates.map(o=>`<label><input type="checkbox" name="affected" value="${h(o.id)}" ${x.affected?.includes(o.id)?'checked':''}>${h(o.name)}</label>`).join('')}</div></details>`:''}
          ${t.objects&&roster.length?`<details data-mode="对象去重"><summary>登记本指标已查正常的${k[0]==='H'?'楼栋':'小区'}</summary><div class="hb-estates">${roster.filter(([id])=>!known.includes(id)).map(([id,name])=>`<label><input type="checkbox" name="normal" value="${h(id)}" ${x.normal?.includes(id)?'checked':''}>${h(name)}</label>`).join('')}</div></details>`:''}
          ${t.objects?'<label class="hb-check" data-mode="对象去重"><input type="checkbox" name="confirmZero"> 已完成全量检查，确认无问题时允许填零</label>':''}
          <output class="hb-output"></output>
          <div class="hb-grid">${input('取数依据 / 不适用原因','source',x.source||(mode==='对象去重'?'住宅台账与已归档的人工复核记录':mode==='不适用'?'':'人工填报'))}${input('核定人','reviewer',x.reviewer||local)}</div>
          ${!t.life&&!t.rateName&&t.fields.some(f=>!t.pair?.includes(f)&&!['C47.06','C56.02'].includes(f.key))?`<details class="hb-raw"><summary>补充明细（选填）</summary><div class="hb-grid">${t.fields.filter(f=>!t.pair?.includes(f)&&!['C47.06','C56.02'].includes(f.key)).map(f=>input(`${f.key==='M11.01'?'小区人口':f.key==='C48.04'?'建设用地类别':f.label}${f.unit?'（'+f.unit+'）':''}`,f.key,x.raw?.[f.key])).join('')}</div></details>`:''}
          <details><summary>分析与治理建议</summary>
          ${area('指标分析','analysis',x.analysis)}${area('治理建议','advice',x.advice)}${input('整治类型','actionType',x.actionType)}
          ${['B24','B28'].includes(k)?area(k==='B24'?'中学明细（每行填写学校 | 地址 | 实核学位）':'公园明细（每行填写场地 | 地址 | 面积㎡）','support',x.support):''}
          </details>
          ${notice('有效的草稿和地图初筛数据会在报告中标注“未核定”。核定后才计入正式评级统计。')}
          </details>
          <details class="hb-fold"><summary>指标说明与数据来源</summary>
          <div class="hb-context"><b>${t.dimension} / ${h(t.topic)}　·　${t.state}</b><p>${h(t.definition)}</p><p data-expression></p>
          <details><summary>取数要求与检查要点</summary><p>${h(t.source)}</p>${t.checks.map(a=>`<p>${h(a.label)}</p>`).join('')}</details></div>
          <h4>项目来源</h4>
          <div class="hb-sources">${link('ledger',`${book.src.estates.length} 个小区 · ${book.src.houses?book.src.houses+' 栋':'楼栋待补'}`)}${link('review','人工复核')}${link('photos','照片档案')}${(m||t.life||t.facility||community)?spatialLink:''}</div>
          ${t.state==='待复核'?notice('来源已变化。报告中仅展示可重新计算的初步结果，原核定值需复核。'):''}
          ${t.objects?notice(`按${k[0]==='H'?'小区和楼栋':'小区'}去重后涉及 ${t.proposal} ${t.unit}，台账底数 ${t.fullCount||'待补'}。未检查的对象不自动记为正常。`):''}
          ${t.evidence.map(f=>`<div class="hb-fact">${imgUrl(f.photoId)?`<img width="66" height="54" loading="lazy" src="${h(imgUrl(f.photoId))}" alt="现场照片">`:''}<div>${h(f.place)} · ${h(f.title)}<small>${h(f.problem)}　${h(f.reason||'已归档')}　${h(f.proof)}</small></div>${f.record?button('review','查看复核',f.record):''}</div>`).join('')}
          ${sourceText?notice(sourceText+'。设施数量仅作参考，需结合配建标准或服务区核定。'):''}
          ${current?notice('自动引用需匹配本项编码和口径版本 2026-05。旧版与未标版本的数值保留在项目数据索引中，核实口径后再录入。'):''}
          ${imports.map((a,i)=>`<p>${h(a.title)}　${h(a.value)} ${a.value!=null&&!t.pair&&k!=='B25'?button('use','引用导入值',i):''}</p>`).join('')}
          </details>`,
          submit('保存草稿','draft',false)+submit('核定并保存','approve'),async(f,action)=>{
            const v=collect(),r=compute(v);
            if(t.rateName&&v.mode==='分子分母复算'&&r.error&&
              (v.top!==''&&v.bottom!==''||v.bottom!==''&&+v.bottom===0||[v.top,v.bottom].some(n=>n!==''&&(!Number.isSafeInteger(+n)||+n<0))))throw Error(r.error);
            if(action==='approve'){
              if(t.residents&&v.mode==='分子分母复算'&&!t.residents.count){
                f.querySelector('[data-open-residents]').focus();
                throw Error('请先在片区资料中补充常住人口，或保存草稿');
              }
              const panel=f.querySelector('[data-edit]');
              if(r.error||!v.source||!v.reviewer)panel.open=true;
              if(r.error)throw Error(r.error);
              if(!v.source||!v.reviewer){
                f.elements.namedItem(!v.source?'source':'reviewer').focus();
                throw Error('请填写取数依据和核定人');
              }
              if(v.mode==='对象去重'&&t.evidence.some(a=>a.reason))throw Error('请先完成关联问题复核并核对楼栋');
            }
            if(current&&action==='approve'&&v.mode!=='不适用'){
              if(t.needsYear&&!/^[12]\d{3}$/.test(v.dataYear))throw Error('请填写核实后的四位统计年度');
              if(k==='C54'&&!v.confirmMeasure)throw Error('请确认第 51 项的统计对象后再核定');
              if((t.evidenceOnly||t.needsYear||['N43','N44','C54','R55'].includes(k))&&v.source==='人工填报'){
                f.querySelector('[data-edit]').open=true;
                f.elements.source.focus();
                throw Error(k==='R55'?'请填写上年体检转化和正式入库依据':'请在取数依据中说明核准的统计口径或文件');
              }
            }
            const item={...v,grade:r.grade,approved:action==='approve',basis:t.basis,updatedAt:new Date().toISOString(),name:t.name};
            if(current){
              item.standardVersion=edition;item.revision=t.revision;item.seq=t.seq;item.unit=t.unit;
              if(!r.error){item.value=r.value;item.detail=r.detail||''}
            }
            if(t.residents){
              delete item.bottom;
              delete item.raw[t.pair[1].key];
            }
            const next={...batch,results:{...batch.results,[k]:item}};
            if(t.outdated)next.previousResults={...batch.previousResults,[k]:t.prior};
            await persist(next);
          });
        form.closest('dialog').classList.add('hb-indicator');
        const e=form.elements;
        function collect(){
          const val=values(form);
          delete val.basisMode;
          val.raw={...x.raw};
          for(const f of t.fields)if(f.key in val){val.raw[f.key]=val[f.key];delete val[f.key]}
          if(!current&&k==='C47'&&val.mode==='分子分母复算')val.raw['C47.06']='100';
          if(t.residents)val.bottom=t.residents.count;
          if(t.pair&&val.mode==='分子分母复算'){
            val.raw[t.pair[0].key]=val.top;
            val.raw[t.pair[1].key]=val.bottom;
          }
          if(legacy&&val.mode==='台账录入')val.entry=x.entry;
          if(direct&&val.mode==='台账录入'){
            delete val.top;delete val.bottom;
            for(const f of t.pair)delete val.raw[f.key];
          }else if(direct)delete val.entry;
          if(val.mode==='分项加权')for(let i=0;i<3;i++){
            val['score'+i]=x['score'+i];val['weight'+i]=x['weight'+i];
          }
          for(const key of ['grading','limitA','limitB','threshold'])if(x[key]!==undefined&&!(current&&key==='threshold'))val[key]=x[key];
          val.affected=new FormData(form).getAll('affected');
          val.normal=new FormData(form).getAll('normal');
          if(x.auto&&(!t.revision||fingerprint(val.raw)===fingerprint(x.raw))&&val.mode===x.mode&&['entry','top','bottom','population'].every(key=>String(val[key]??'')===String(x[key]??''))&&
            ['normal','affected'].every(key=>JSON.stringify(val[key])===JSON.stringify(x[key]||[])))val.auto=true;
          if(fromMap&&val.mode==='分子分母复算'){
            val.mapArea=val.auto=!!val.top&&+val.top===m.area;
          }
          if(val.mode==='空间分析'){
            val.auto=true;
            val.entry=t.spatialValue??'';
            if(t.life){
              val.passed=t.life.missing?'':String(t.life.passed);
              val.support=x.support||'';
              val.raw['B25.02']=t.life.rows.map(r=>r.label).join('、');
              val.raw['B25.03']=val.passed;
              val.raw['B25.05']=t.life.rows.map(r=>r.verified||(r.coverage==null?'—':r.coverage+'%')).join('、');
              delete val.raw['B25.06'];
              delete val.raw['B25.07'];
            }
          }
          return val;
        }
        function compute(v){
          const checked=new Set([...v.affected,...known]);
          if(v.mode==='对象去重'&&v.normal.some(id=>checked.has(id)))return {error:'同一对象不能同时登记为正常和有问题'};
          return calculate(t.objects?{...t,proposal:checked.size,surveyed:new Set([...checked,...v.normal]).size}:t,v);
        }
        let edited=false;
        function update(){
          const v=collect(),r=compute(v);
          const c=HealthCore.comparison(t,v,r,edited);
          const grade=['优良','中等','不足','达标','未达标'].includes(r.grade)&&c.kind!=='pending'?r.grade:'';
          const caption=grade?'自动评级 · '+grade:c.note||(t.rateName&&t.state==='待补'?'':t.state);
          if(v.mode==='空间分析'&&c.kind!=='pending')c.actual=t.life?'实际配套率（估算）':'点位覆盖率（估算）';
          form.querySelector('[data-expression]').textContent=direct&&v.mode==='台账录入'?
            '直接引用本期同口径统计结果，请填写文件名称、统计期和来源。':v.mode==='空间分析'&&t.life?
            HealthCore.categoryFormula+'。八类设施包括中学、运动场、养老、医疗卫生、商业服务、公园绿地、综合服务中心和图书馆。':t.expression;
          const verdict=form.querySelector('.hb-verdict');
          verdict.dataset.kind=c.kind;
          verdict.innerHTML=`<div class="hb-outcome"><strong>${h(c.status)}</strong>
            <span>${h(caption)}${grade&&c.preview?' · 未核定':''}</span></div>
            <div class="hb-metrics"><div>${h(c.standard)}<b>${h(c.target)}</b></div>
            <div>${h(c.actual)}<b>${h(c.value)}</b></div></div>
            <div class="hb-caption">${t.rateName||['未设定','—'].includes(c.target)?'':h(c.basis)+' · '}${h(c.hint)}</div>`;

          form.querySelectorAll('[data-mode]').forEach(el=>{
            const replaceRate=legacy&&t.rateName&&v.mode==='台账录入'&&el.dataset.mode===manualMode;
            el.hidden=!replaceRate&&el.dataset.mode!==v.mode;
          });
          form.querySelector('output').textContent=r.error||[r.value,r.detail,r.ratio,r.grade].filter(Boolean).join('　·　');
        }
        const takeRegistry=form.querySelector('[data-act=registered]');
        if(takeRegistry)takeRegistry.onclick=()=>{
          e.entry.value=registry.entries.length;
          e.source.value=registry.prior+' 年体检转化正式入库清单，按入库编号去重';
          edited=true;update();
        };
        form.querySelectorAll('[data-act=use]').forEach(b=>b.onclick=()=>{
          const a=imports[b.dataset.id];e.mode.value='台账录入';e.entry.value=a.value;e.source.value='项目数据索引 · '+a.title;edited=true;update();
        });
        if(t.residents)form.querySelector('[data-open-residents]').onclick=editResidents;
        if(t.residents)form.querySelector('[data-resident-count]').addEventListener('residents-updated',()=>{
          t=codeRow(k);
          x=t.x;
          form.querySelector('[data-resident-count]').textContent=residentLabel(t.residents);
          form.querySelector('[role=alert]').textContent='';
          update();
        });
        const na=form.querySelector('[data-na]');
        function selectSource(){
          const next=na.checked?'不适用':e.basisMode?.value||defaultMode;
          if(next==='不适用'&&e.source.value==='人工填报')e.source.value='';
          if(e.mode.value==='不适用'&&next!=='不适用'&&!e.source.value)e.source.value=x.source||'人工填报';
          e.mode.value=next;
        }
        if(e.confirmZero)e.confirmZero.checked=!!x.confirmZero;
        form.oninput=event=>{
          if(event.target===na||event.target===e.basisMode)selectSource();
          if(legacy&&t.rateName&&['top','bottom'].includes(event.target.name)&&e.mode.value==='台账录入'){
            e.mode.value=manualMode;
            if(x.auto)e.source.value='人工填报';
          }
          form.querySelector('[role=alert]').textContent='';
          if(!['source','reviewer','analysis','advice','actionType','support'].includes(event.target.name))edited=true;
          update();
        };
        update();
      }
      function editMeta(){
        const m=batch.meta||{},p=data.project;
        dialog('报告资料与章节文字',input('封面项目名称','title',m.title||p.name)+input('体检年度','year',m.year||p.plannedPeriod?.match?.(/\d{4}/)?.[0]||String(new Date().getFullYear()))+input('编制年月','date',m.date||new Date().toISOString().slice(0,7),'month')+`<div class="hb-grid">${input('编制单位','org',m.org||p.responsibleUnit)}${input('调查期','period',m.period||p.plannedPeriod)}</div>`+
          layout.chapters.map(k=>area(k,k,m[k]||(k==='工作背景'?p.desc:''))).join(''),submit('保存资料'),f=>persist({...batch,meta:values(f)}));
      }
      function plans(){
        const form=dialog('更新项目库',notice(current?'建设内容与关联指标写入行动建议和附录四。正式入库项目可补充凭证，保存后在第 55 项核实并引用。':'建设内容与关联指标写入行动建议和附录 5。')+'<div class="hb-plans"></div>'+button('add','＋ 增加项目'),submit('保存项目库'),f=>{
          const rows=[...f.querySelectorAll('fieldset')].map(g=>Object.fromEntries([...g.querySelectorAll('[name]')].map(el=>[el.name,el.value.trim()])));
          if(rows.some(a=>!a.name||!a.code))throw Error('请填写项目名称并关联指标');
          return persist({...batch,plans:rows});
        });
        function add(a={}){
          const g=document.createElement('fieldset');g.className='hb-grid';
          g.innerHTML=input('项目名称','name',a.name)+select('关联指标','code',[['','选择指标'],...standard.map(t=>[t.code,t.code+' '+t.name])],a.code)+
            input('责任单位','owner',a.owner)+input('实施年份','year',a.year)+select('分期','phase',['近期','中期','远期'],a.phase)+
            select('行动类型','group',['加强既有建筑改造利用','推进城镇老旧小区整治','开展完整社区建设','推进老旧街区更新','完善城市功能','加强城市基础设施建设','修复城市生态系统'].map((v,i)=>[String(i),v]),a.group)+select('资金来源','fund',['待明确',...layout.funds],a.fund)+area('建设内容','content',a.content)+button('remove','移除此行');
          if(current){
            const proof=document.createElement('details');
            proof.style.gridColumn='1 / -1';
            proof.innerHTML='<summary>第 55 项 · 正式入库凭证（如已入库）</summary><div class="hb-grid">'+
              input('体检生成年度','generatedYear',a.generatedYear)+input('正式入库日期','registryDate',a.registryDate,'date')+
              input('正式入库编号','registryId',a.registryId)+input('入库凭证或文件','registryProof',a.registryProof)+
              input('对应体检问题或整治建议','healthBasis',a.healthBasis)+'</div>';
            g.insertBefore(proof,g.querySelector('button'));
          }
          g.querySelector('button').onclick=()=>g.remove();form.querySelector('.hb-plans').append(g);
        }
        (batch.plans||[]).forEach(add);form.querySelector('[data-act=add]').onclick=()=>add();
      }
      function renderReport(){
        const current=history||book,c=current.chapters[chapter];
        const refs=(k,text)=>k&&!history?`<button class="hb-ref" data-act="edit" data-id="${h(k)}">${h(text)}</button>`:h(text);
        function block(b){
          if(b.kind==='table'){
            const hidden=new Set(),heads=b.heads||[b.cols],total=b.widths.reduce((a,w)=>a+w,0);
            const row=(cells,i,isHead)=>{
              const tag=isHead?'th':'td',key=b.refs[i-heads.length];
              const refColumn=b.refColumn??(b.table<=5?3:[9,10,11].includes(b.table)?0:[17,18,19,20,33].includes(b.table)?3:2);
              return '<tr>'+cells.map((v,j)=>{
                if(hidden.has(i+'-'+j))return '';
                const [height,width]=b.merges?.[i+'-'+j]||[1,1];
                for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(x||y)hidden.add((i+y)+'-'+(j+x));
                return `<${tag} rowspan="${height}" colspan="${width}">${!isHead&&j===refColumn?refs(key,v):h(v??'—')}</${tag}>`;
              }).join('')+'</tr>';
            };
            return `<div class="hb-scroll"><table><colgroup>${b.widths.map(w=>`<col style="width:${100*w/total}%">`).join('')}</colgroup><thead>${heads.map((cells,i)=>row(cells,i,true)).join('')}</thead><tbody>${b.rows.map((cells,i)=>row(cells,i+heads.length,false)).join('')||`<tr><td colspan="${b.cols.length}">暂无已核记录</td></tr>`}</tbody></table></div>`;
          }
          if(b.kind==='images')return `<div class="hb-pics">${b.images.map(f=>`<figure>${f.photo&&imgUrl(f.photo)?`<img loading="lazy" alt="${h(f.label)}" src="${h(imgUrl(f.photo))}">`:`<span>${h(f.id)}　${h(f.label)} · ${f.skipped?'本期不适用':'图件待补'}</span>`}</figure>`).join('')}</div>`;
          if(b.kind==='image')return `<figure>${imgUrl(b.photo)?`<img loading="lazy" alt="问题照片" src="${h(imgUrl(b.photo))}">`:'原图待补'}<figcaption>${h(b.text)}</figcaption></figure>`;
          return b.kind==='heading'?`<h4 class="hb-h${b.level}">${refs(b.ref,b.text)}</h4>`:`<p class="hb-p${b.p} ${b.caption?'hb-caption':''}">${h(b.text)}</p>`;
        }
        ui.insertAdjacentHTML('beforeend',`<div class="hb-sources">${link('indicators','返回指标库')}${history?'':populationButton()}
          ${history?`<strong>历史版本 V${history.version} · ${h(history.state)}</strong>${button('current','返回当前稿')}`:
          `${button('gaps',`核查缺项 · ${book.warnings.length}`)}${button('snapshot','保存初稿')}${button('final','生成定稿')}`}
          ${button('versions',`历史版本 · ${data.versions.length}`)}</div>
          <div class="hb-book"><nav aria-label="报告目录"><small>CONTENTS　/　目录</small>${current.chapters.map((row,i)=>`<button data-act="chapter" data-id="${i}" aria-pressed="${i===chapter}">${h(row.title)}<span>${row.approved?'✓':''}</span></button>`).join('')}</nav>
          <article><div class="hb-tools"><small>${c.approved?'已校核':'待校核'}　/　${chapter+1} OF ${current.chapters.length}</small>
          ${history?'':(chapter>0&&chapter<7?button('note','补充文字'):'')+button('sign',c.approved?'取消校核':'校核本章','',!c.approved)}</div>
          ${c.items.map(block).join('')}${chapter===0?current.chapters.slice(1).map(s=>`<p class="hb-toc">${h(s.title)}</p>`).join(''):''}
          <div class="hb-tools">${chapter?button('chapter','← 上一章',chapter-1):''}${chapter<current.chapters.length-1?button('chapter','下一章 →',chapter+1):''}</div></article></div>`);
      }
      async function snapshot(final){
        if(final&&(book.warnings.length||book.chapters.some(c=>!c.approved)))throw Error('请先完成缺项核查和逐章校核');
        await verify();
        const content={standardVersion:edition,...(current?{revision:standards.revision}:{}),title:book.title,state:final?'定稿':'初稿',chapters:book.chapters,figures:book.figures,results:summary(book),warnings:book.warnings};
        const response=await storageApi('/api/reports/generate',{method:'POST',body:JSON.stringify({projectId:String(id),generatedBy:localStorage.getItem('smart_renew_reviewer_name')||'项目编制人',healthReport:content,projectUpdatedAt:data.project.updatedAt})});
        if(!response.item?.snapshot?.healthReport)throw Error('服务端未保存指标正文，请更新服务');
        data.versions.unshift(response.item);draw();showToast(`${content.state} V${response.item.version} 已保存`,'success');
      }
      ui.onclick=async e=>{
        const b=e.target.closest('[data-act]'),k=b?.dataset.id,action=b?.dataset.act;
        if(locked&&action!=='dim')return;
        try{
          if(!action){const row=e.target.closest('[data-row]');if(row)edit(row.dataset.row);return}
          if(action==='dim'){
            dim=k;
            ui.querySelectorAll('[data-act=dim]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.id===k)));
            rows();return;
          }
          if(action==='edit')edit(k);
          if(action==='edition')switchEdition();
          if(action==='residents')editResidents();
          if(action==='maps'){
            locked=true;
            b.disabled=true;
            try{
              const project=await freshCommunityProject(id);
              const scope=communityProjectScope(project);
              if(!scope){
                window.healthMapRequest={projectId:String(id),dimension:'community'};
                location.hash=href('community');
                showToast('请先在地图上确定检索中心和半径','info');
                return;
              }
              const task=await syncCommunityMaps(project,scope,false,msg=>{b.textContent=msg});
              if(!live())return;
              const latest=await read(id);
              if(!live())return;
              if(!sameVersion(latest.project))return mount(root,id,report);
              Object.assign(data,latest);
              projectReadCache[id]=data.project;
              invalidateDiagnosticReportCache(id);
              batch=data.project.healthBook||{};
              book=compose(data,standard,layout);
              draw();
              showToast(task.reused?'已复用社区和街区数据，未重复检索':task.partial?'已同步可用结果，部分维度尚未完成':'社区和街区已统一取数，全部指标已更新',task.partial?'info':'success');
            }finally{
              b.disabled=false;b.textContent='一键地图取数';locked=false;
            }
            return;
          }
          if(action==='refresh')await mount(root,id,report);
          if(action==='chapter'){
            chapter=Number(k);draw();
            const menu=ui.querySelector('.hb-book nav'),active=menu.querySelector('[aria-pressed=true]');
            menu.scrollTop=Math.max(0,active.offsetTop-menu.clientHeight/2);
            menu.scrollLeft=Math.max(0,active.offsetLeft-menu.clientWidth/2);
            ui.querySelector('.hb-book').scrollIntoView({block:'start'});
          }
          if(action==='meta')editMeta();
          if(action==='plans')plans();
          if(action==='figures'){
            const photos=book.src.photos;
            dialog('图件管理 · '+layout.slots.length+' 个图位',notice(current?'按指标关联原图。没有配图的图位不写入报告。':'按原稿图号配图。默认匹配本项目已归档的问题照片，缺图时保留原位。')+
              link('photos','前往照片档案')+'<div class="hb-grid">'+layout.slots.map(slot=>select(h(slot.id+' '+slot.label),slot.id,[['','自动匹配或留空'],['skip','本期不适用'],...photos.map(p=>[String(p.id),p.name||String(p.id)])],batch.figures?.[slot.id])).join('')+'</div>',submit('保存图件'),f=>persist({...batch,figures:values(f)}));
          }
          if(action==='note')dialog('本章补充文字',area(book.chapters[chapter].title,'note',batch.notes?.[chapter]),submit('保存文字'),f=>persist({...batch,notes:{...batch.notes,[chapter]:values(f).note}}));
          if(action==='sign'){
            locked=true;const c=book.chapters[chapter];
            await persist({...batch,signoff:{...batch.signoff,[chapter]:c.approved?'':c.fingerprint}});
          }
          if(action==='snapshot'||action==='final'){locked=true;await snapshot(action==='final')}
          if(action==='current'){history=null;chapter=0;draw()}
          if(action==='gaps'){
            const form=dialog('报告取数核查',book.warnings.map(notice).join('')+
              book.results.filter(t=>!t.ok).map(t=>`<p>${button('fix',t.code+' · '+t.state,t.code)}　${h(t.name)}</p>`).join('')||notice('当前没有待核指标。'));
            form.querySelectorAll('[data-act=fix]').forEach(el=>el.onclick=()=>{form.closest('dialog').close();edit(el.dataset.id)});
          }
          if(action==='versions'){
            const form=dialog('历史版本',data.versions.map((v,i)=>`<p>${button('view',`V${v.version} · ${v.snapshot?.healthReport?.state||'历史快照'}${v.snapshot?.healthReport?(v.snapshot.healthReport.standardVersion==='2026'?(v.snapshot.healthReport.revision===standards.revision?' · 2026 手册版':' · 原 2026 版'):' · 原项目版'):''}`,i)}　${h(new Date(v.generatedAt).toLocaleString('zh-CN'))}</p>`).join('')||notice('尚未保存版本'));
            form.querySelectorAll('[data-act=view]').forEach(el=>el.onclick=()=>{
              const v=data.versions[el.dataset.id];form.closest('dialog').close();
              if(!v.snapshot?.healthReport)return viewReportSnapshot(v.id);
              history={...v.snapshot.healthReport,version:v.version};chapter=0;draw();
            });
          }
          if(action==='codes')dialog('住房问题编码与照片',projectHousingIndicatorHtml(data.project,data.records,data.photos));
          if(action==='data'){
            dialog('项目数据索引',projectDataIndexPanelHtml(id,edition),button('reload','重新读取指标'));
            loadProjectDataIndex(id);
            document.querySelector('.hb-dialog [data-act=reload]').onclick=e=>{e.target.closest('dialog').close();mount(root,id,report)};
          }
          if(action==='export'){
            locked=true;b.textContent='正在整理图表…';
            if(!history)await verify();
            const doc=history||{standardVersion:edition,...(current?{revision:standards.revision}:{}),title:book.title,state:'初稿',chapters:book.chapters,figures:book.figures};
            const blob=await HealthWord.render(doc,imgUrl);
            const a=document.createElement('a');a.href=URL.createObjectURL(blob);
            a.download=`${doc.title}-${doc.state}${doc.version?'-V'+doc.version:''}.docx`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
          }
        }catch(err){warn(err)}
        finally{locked=false;if(action==='export')b.textContent='导出 Word'}
      };
      const returnCode=!report&&SmartRenewStructure.parse(hash).indicator;
      if(returnCode&&codeRow(returnCode))dim=codeRow(returnCode).dimension;
      draw();
      if(returnCode)edit(returnCode);
      if(!report&&hash===href('indicators')+'/residents')editResidents();
      return book;
    }catch(e){if(live())root.innerHTML=`<div class="result-empty">无法读取完整项目数据，请检查服务后重试。${h(e.message)}</div>`}
  }
  window.HealthWorkspace={mount,read,async facts(id){
    const [[base,master],data]=await Promise.all([loadCatalog(),read(id)]);
    return summary(compose(data,...forProject(data.project,base,master)));
  }};
})();
