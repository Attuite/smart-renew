(function(){
  'use strict';
  // This view never starts a POI search or adds overlays to the general map.
  let generation=0,cleanup;
  function dispose(){
    generation++;
    cleanup?.();
    cleanup=null;
    document.getElementById('indicatorMap').replaceChildren();
  }
  const sqm=n=>Number(n).toLocaleString('zh-CN',{maximumFractionDigits:2})+' ㎡';
  const number=i=>String(i+1).padStart(2,'0');
  const xy=p=>[+p.lng,+p.lat];
  // Older builds kept only a local drawing. Import it once for the exact
  // active site. A newer project copy always takes precedence over the cache.
  function legacyDrawings(project){
    const found={};
    try{
      const prefix='smart_renew_area_'+project.id+'_C35_';
      if(!Object.keys(localStorage).some(k=>k.startsWith(prefix)))return found;
      const layer=HealthSpatial.derive(project,HealthSpatial.mapsFor(project)).layers.C35[0];
      for(const p of layer.points){
        const key=HealthSpatial.measurementId(p);
        if(HealthSpatial.measurement(project,p))continue;
        try{
          const v=JSON.parse(localStorage.getItem(prefix+key));
          if(HealthSpatial.validMeasurement(v))found[key]={area:v.area,path:v.path};
        }catch{}
      }
    }catch{}
    return found;
  }
  function withDrawings(project,drawings){
    return {...project,sportsMeasurements:{...project.sportsMeasurements,...drawings},updatedAt:new Date().toISOString()};
  }
  async function restoreMeasurements(project){
    const local=legacyDrawings(project);
    if(!Object.keys(local).length)return project;
    try{
      const latest=await freshCommunityProject(project.id);
      if(String(latest?.id)!==String(project.id))throw Error('项目编号不匹配');
      const found=legacyDrawings(latest);
      if(!Object.keys(found).length)return latest;
      const next=withDrawings(latest,found);
      await saveProject(next);
      return next;
    }catch{
      showToast('已读取本机量取的面积，暂未同步到项目，请稍后刷新重试','error');
      return {...project,sportsMeasurements:{...project.sportsMeasurements,...local}};
    }
  }
  function sportsArea(project){
    const row=project.healthBook?.results?.C35;
    if(!row||row.mode==='不适用')return null;
    const value=row.mode==='分子分母复算'&&String(row.top??'').trim()?row.top:row.raw?.['C35.03'];
    return String(value??'').trim()!==''&&Number.isFinite(+value)&&+value>=0?+value:null;
  }
  async function open(id,code){
    const indicator=code;
    code=HealthStandards.mapCode(indicator);
    const root=document.getElementById('indicatorMap'),token=generation;
    const live=()=>token===generation;
    const h=escapeHtml;
    const back=`<a href="${h(SmartRenewStructure.projectHash(id,'indicators'))}/${indicator}">← 返回 ${indicator} 指标详情</a>`;
    root.innerHTML='<div class="result-empty">正在读取已保存的设施点位…</div>';
    try{
      let project=await freshCommunityProject(id);
      if(!live())return;
      if(String(project?.id)!==String(id))throw Error('未找到当前项目');
      if(code==='C35')project=await restoreMeasurements(project);
      if(!live())return;
      const derive=p=>HealthSpatial.derive(p,HealthSpatial.mapsFor(p));
      let view=derive(project),groups=view.layers[code]||[];
      const sports=code==='C35';
      const options=()=>groups.map((g,i)=>`<option value="${i}">${h(g.label)} · ${g.count==null?'待查':g.count+' 处'}</option>`).join('');
      const heading=groups.length>1?'十五分钟生活圈':groups[0]?.label||view.metrics[code]?.label||'设施点位';
      root.innerHTML=`<div class="hm-heading"><h2><span>${indicator}</span>${h(heading)}</h2>
        ${groups.length>1?`<select aria-label="设施类别">${options()}</select>`:''}
        ${back}</div><div class="hm-layout"><div class="hm-view">
        <div class="hm-canvas"></div><div class="hm-controls">
        <button type="button" data-fit>显示全部点位</button>${sports?'<button type="button" data-image>卫星图</button>':''}</div>
        <div role="status" class="hm-status" hidden></div></div>
        <aside class="hm-panel"><div class="hm-stats"></div>
        <form class="hm-merge" hidden>
          <div class="hm-actions"><label><input type="checkbox" data-all>全选</label>
            <span aria-live="polite" data-picked></span><button type="submit" disabled>合并点位</button></div>
          <label class="hm-name" hidden>合并名称<input type="text" required maxlength="100" placeholder="填写合并后的设施名称"></label>
        </form>
        <div class="hm-list"></div></aside></div>`;
      const el=s=>root.querySelector(s),canvas=el('.hm-canvas'),list=el('.hm-list'),status=el('.hm-status');
      const mergeForm=el('.hm-merge'),all=el('[data-all]'),nameField=el('.hm-name input'),picker=el('select');
      const picked=new Set();
      let currentGroup,saving=false,customName=false;
      let map,markers=[],visible=[],points=[],selected=-1,satellite,tool,shape,operation=0;
      function message(text='',actions=''){
        status.hidden=!text;
        status.innerHTML=`<span>${h(text)}</span>${actions}`;
      }
      function stop(){
        operation++;
        tool?.close(true);
        tool=null;
        if(shape)map.remove(shape);
        shape=null;
        message();
      }
      cleanup=()=>{stop();map?.destroy()};
      function fitSite(p){
        if(!p.members)return map.setZoomAndCenter(18,xy(p));
        // Frame the whole complex for tracing without drawing the old pins.
        const xs=p.members.map(q=>+q.lng),ys=p.members.map(q=>+q.lat);
        const west=Math.min(...xs),east=Math.max(...xs),south=Math.min(...ys),north=Math.max(...ys);
        // POIs are usually inside buildings, not on the property boundary.
        // Leave room beyond the outermost points and for the drawing controls.
        const padX=Math.max(.00045,(east-west)*.2),padY=Math.max(.00045,(north-south)*.4);
        const bounds=new AMap.Bounds([west-padX,south-padY],[east+padX,north+padY]);
        map.setBounds(bounds,true,[55,40,85,40]);
      }
      function fit(){
        if(!map||!markers.length)return;
        if(markers.length===1)fitSite(points[0]);
        else map.setFitView(markers,true,[50,50,50,50],18);
        if(points.length>15)groupNearby();
      }
      // On busy layers, group nearby pins at overview scales. A row always
      // zooms to the individual site, and point numbers stay stable.
      function groupNearby(){
        if(!live()||points.length<=15||!markers.length)return;
        let next=markers;
        if(map.getZoom()<18){
          const groups=[];
          for(const [i,p] of points.entries()){
            const {x,y}=map.lngLatToContainer(new AMap.LngLat(...xy(p)));
            const near=groups.find(g=>Math.abs(g.x-x)<44&&Math.abs(g.y-y)<34);
            if(near)near.count++;
            else groups.push({x,y,i,count:1});
          }
          next=groups.map(({i,count})=>{
            if(count===1)return markers[i];
            const position=xy(points[i]);
            const group=new AMap.Marker({position,offset:new AMap.Pixel(-20,-15),
              content:`<div class="hm-pin group">${count} 处</div>`,title:'点击放大查看'});
            group.on('click',()=>map.setZoomAndCenter(Math.min(18,map.getZoom()+2),position));
            return group;
          });
        }
        if(visible===next)return;
        if(visible.length)map.remove(visible);
        visible=next;
        map.add(visible);
      }
      function pin(i,active){
        return `<div class="hm-pin${active?' active':''}${picked.has(i)?' picked':''}">${number(i)}</div>`;
      }
      const estimate=p=>HealthSpatial.measurement(project,p);
      function areaText(p){
        const value=estimate(p);
        return value?'已量 '+sqm(value.area):'未量面积';
      }
      function focus(i){
        if(!points[i])return;
        if(map)stop();
        if(selected>=0){
          list.children[selected]?.classList.remove('active');
          markers[selected]?.setContent(pin(selected,false));
          markers[selected]?.setzIndex(100);
        }
        selected=i;
        const row=list.children[i];
        row.classList.add('active');
        if(row.offsetTop<list.scrollTop||row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)
          list.scrollTop=row.offsetTop-(list.clientHeight-row.offsetHeight)/2;
        if(!map)return;
        markers[i].setContent(pin(i,true));
        markers[i].setzIndex(200);
        if(points[i].members)fitSite(points[i]);
        else map.setZoomAndCenter(Math.max(18,map.getZoom()),xy(points[i]));
        const saved=sports&&estimate(points[i]);
        if(saved){
          shape=new AMap.Polygon({...outline,path:saved.path});
          map.add(shape);
        }
      }
      const outline={strokeColor:'#eeb46b',strokeWeight:2,fillColor:'#ebb367',fillOpacity:.24};
      async function measure(i){
        if(!map)return;
        stop();
        const run=operation,active=()=>live()&&operation===run;
        const cancel='<button type="button" data-cancel>取消</button>';
        message(points[i].members?'沿合并后场地的整体边界依次点击，双击结束。':`沿 ${number(i)} 号场地边界依次点击，双击结束。`,cancel);
        try{
          await ensureAMapPlugins(['AMap.MouseTool','AMap.GeometryUtil']);
          if(!active())return;
          tool=new AMap.MouseTool(map);
          tool.on('draw',event=>{
            if(!active())return;
            tool.close(false);
            shape=event.obj;
            const raw=shape.getPath(),path=raw.map(p=>[lngNumber(p),latNumber(p)]);
            const size=Math.abs(AMap.GeometryUtil?.ringArea?AMap.GeometryUtil.ringArea(raw):fallbackPolygonArea(path));
            if(!Number.isFinite(size)||size<0.01){stop();message('未形成有效边界，请重新量取。');return}
            const saveButton='<button type="button" data-save>保存量取面积</button>';
            message(`${number(i)} 号量取面积 ${sqm(size)}`,saveButton+cancel);
            async function saveArea(){
              if(saving||!active())return;
              saving=true;
              const key=HealthSpatial.measurementId(points[i]);
              message('正在保存场地面积…');
              try{
                const latest=await freshCommunityProject(id);
                if(!active())return;
                if(String(latest?.id)!==String(id)||!derive(latest).layers.C35[0].points.some(p=>HealthSpatial.measurementId(p)===key)||
                  HealthCore.fingerprint([latest.scopeBoundary,latest.sportsMeasurements?.[key]])!==
                  HealthCore.fingerprint([project.scopeBoundary,project.sportsMeasurements?.[key]]))
                  throw Error('场地、范围或面积已变更，请刷新后核对');
                const next=withDrawings(latest,{[key]:{area:size,path}});
                await saveProject(next);
                if(!live())return;
                project=next;
                view=derive(project);
                groups=view.layers[code];
                display(groups[0]);
                focus(points.findIndex(p=>HealthSpatial.measurementId(p)===key));
                showToast(indicator==='N28'?'已保存参考面积，请核对两年总面积差额':'面积已保存，C35 已更新','success');
              }catch(e){
                if(active()){
                  message(e.message||'保存失败，请重试',saveButton+cancel);
                  el('[data-save]').onclick=saveArea;
                }
              }finally{saving=false}
            }
            el('[data-save]').onclick=saveArea;
          });
          tool.polygon(outline);
        }catch{if(active()){stop();message('量取工具加载失败，请稍后重试。')}}
      }
      status.onclick=e=>{if(e.target.closest('[data-cancel]'))focus(selected)};
      // Use the visible layer for selection, then verify it against the latest
      // project before saving so a concurrent search cannot shift the row IDs.
      function checkSite(i,checked){
        if(checked)picked.add(i);
        else picked.delete(i);
        const row=list.children[i];
        row.querySelector('[data-check]').checked=checked;
        row.classList.toggle('picked',checked);
        markers[i]?.setContent(pin(i,selected===i));
      }
      function refreshSelection(){
        const n=picked.size;
        all.indeterminate=n>0&&n<points.length;
        all.checked=n>0&&n===points.length;
        const ready=n>=2;
        el('[data-picked]').textContent=ready?`${n} 处合为 1 处`:n?'再选一处':'勾选重复点位';
        el('.hm-name').hidden=!ready;
        nameField.disabled=!ready;
        el('.hm-merge button').disabled=!ready;
        if(!ready)customName=false;
        if(!customName)nameField.value=ready?[...picked].map(i=>points[i].name).reduce((a,b)=>a.length<=b.length?a:b).slice(0,100):'';
      }
      nameField.oninput=()=>{customName=true};
      all.onchange=()=>{
        stop();
        points.forEach((_,i)=>checkSite(i,all.checked));
        refreshSelection();
      };
      function toggle(i){
        if(saving)return;
        stop();
        checkSite(i,!picked.has(i));
        refreshSelection();
      }
      async function change(indices,name){
        if(saving)return;
        const index=groups.indexOf(currentGroup);
        saving=true;
        stop();
        mergeForm.inert=list.inert=true;
        if(picker)picker.disabled=true;
        message('正在保存点位调整…');
        try{
          const fresh=await freshCommunityProject(id);
          if(!live())return;
          const layer=derive(fresh).layers[code]?.[index];
          if(String(fresh.id)!==String(id)||!layer||HealthCore.fingerprint(layer)!==HealthCore.fingerprint(currentGroup)||
              HealthCore.fingerprint(fresh.scopeBoundary||[])!==HealthCore.fingerprint(project.scopeBoundary||[]))
            throw Error('点位或项目范围已更新，请刷新页面后重新选择');
          const next=HealthSpatial.changeFacilities(fresh,layer,indices,name);
          next.updatedAt=new Date().toISOString();
          await saveProject(next);
          if(!live())return;
          project=next;
          view=derive(next);
          groups=view.layers[code];
          if(picker){picker.innerHTML=options();picker.value=String(index)}
          display(groups[index]);
          showToast(name===null?'已恢复原始点位':'已合并为一处，关联指标已更新','success');
        }catch(error){
          if(live())message(error.message||'保存未成功，请重试。');
        }finally{
          saving=false;
          mergeForm.inert=list.inert=false;
          if(picker)picker.disabled=false;
        }
      }
      mergeForm.onsubmit=e=>{
        e.preventDefault();
        if(picked.size>=2)change([...picked],nameField.value);
      };
      list.onclick=e=>{
        const target=e.target.closest('[data-site]');
        if(!target||saving)return;
        const i=+target.dataset.site;
        if(e.target.closest('[data-split]'))return change([i],null);
        if(e.target.closest('[data-check]'))return toggle(i);
        if(e.target.closest('details'))return;
        focus(i);
        if(e.target.closest('[data-measure]'))measure(i);
      };
      el('[data-fit]').onclick=()=>{stop();fit()};
      if(sports)el('[data-image]').onclick=e=>{
        if(!map)return;
        if(satellite){map.remove(satellite);satellite=null}
        else{satellite=new AMap.TileLayer.Satellite();map.add(satellite)}
        e.currentTarget.textContent=satellite?'普通图':'卫星图';
      };
      function display(group){
        stop();
        currentGroup=group;
        picked.clear();
        if(visible.length)map.remove(visible);
        markers=[];visible=[];selected=-1;
        points=group?.points||[];
        const hasMerge=points.some(p=>p.members),metric=view.metrics.C35;
        const area=metric?.area??sportsArea(project);
        const areaNote=indicator==='N28'?'量取结果含存量。请用本年度总面积减上一年度总面积。':metric?.measured?
          (metric.measured===metric.count?'已量取全部 '+metric.count+' 处，面积已用于 C35 计算。':`已量 ${metric.measured} / ${metric.count} 处，合计仅包含已量场地。`):
          area!=null?'面积取自指标台账。':hasMerge?'沿合并后的场地边界量一次面积。':'同一场地的多个点位可先合并，再量面积。';
        const count=group?.count??(points.length||view.metrics[code]?.count);
        el('.hm-stats').innerHTML=`<div><span>${hasMerge?'合并后设施':'范围内候选点'}</span><b>${count==null?'待补充':h(count)+' 处'}</b></div>
          ${sports?`<div class="hm-area"><span>${metric?.measured?'已量体育面积':'体育场地面积'}</span><b>${area==null?'未量取':sqm(area)}</b></div>
          <p>${areaNote}</p>`:''}`;
        mergeForm.hidden=points.length<2;
        refreshSelection();
        list.innerHTML=points.map((p,i)=>`<div class="hm-item" data-site="${i}"><div class="hm-row">
          ${points.length>1?`<input type="checkbox" data-check aria-label="选择 ${number(i)} ${h(p.name)}">`:''}
          <button type="button" class="hm-locate"><span>${number(i)}</span><span>${h(p.name)}${sports?`<small>${areaText(p)}</small>`:''}</span></button>
          ${sports?`<button type="button" data-measure>${estimate(p)?'重新量取':'量面积'}</button>`:''}</div>
          ${p.members?`<div class="hm-members"><details><summary>已合并 ${p.members.length} 个点位</summary>
            ${p.members.map(m=>`<p>${h(m.name)}</p>`).join('')}</details>
            <button type="button" data-split title="恢复合并前的所有原始点位">拆分</button></div>`:''}</div>`).join('');
        list.scrollTop=0;
        el('.hm-controls').hidden=!points.length;
        if(!points.length){
          const reason=count?'当前记录只有数量，未保存对应坐标。':view.outdated?'项目范围已变化，请更新空间分析。':
            count===0&&!view.metrics[code]?.incomplete?'范围内未检出此类候选点。':'暂无此类点位，请在社区／街区更新空间分析。';
          message(reason);
          return;
        }
        try{
          if(!map){
            map=new AMap.Map(canvas,{center:xy(points[0]),zoom:16,resizeEnable:true,
              mapStyle:'amap://styles/dark',features:['bg','road','building']});
            map.on('zoomend',groupNearby);
            map.on('complete',()=>{if(live()&&selected<0)fit()});
          }
          markers=points.map((p,i)=>{
            const marker=new AMap.Marker({position:xy(p),title:p.name,content:pin(i,false),
              offset:new AMap.Pixel(-15,-15),zIndex:100});
            marker.on('click',()=>{
              if(tool||saving)return;
              if(picked.size)toggle(i);
              else focus(i);
            });
            return marker;
          });
          visible=markers;
          map.add(visible);
          fit();
        }catch{
          message('地图未能加载，可在列表中核对点位。');
          el('.hm-controls').hidden=true;
          list.querySelectorAll('[data-measure]').forEach(b=>b.disabled=true);
        }
      }
      picker?.addEventListener('change',e=>display(groups[e.target.value]));
      display(groups.find(g=>g.points.length)||groups[0]);
      if(picker)picker.value=String(Math.max(0,groups.findIndex(g=>g.points.length)));
    }catch(err){
      if(live())root.innerHTML=`<div class="result-empty">${back}　读取指标地图失败，请重试。${h(err.message)}</div>`;
    }
  }
  window.HealthMap={open,dispose,restoreMeasurements};
})();
