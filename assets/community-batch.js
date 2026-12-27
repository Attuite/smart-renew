(function(){
  'use strict';
  const dimensions=['community','block'];
  const buffers={'中学教育':1000,'公园绿地':500,'体育设施':1000,'文化活动':1000,'养老服务':500,'幼儿园':300,'小学':500,'托育照护':500,'公共活动场地':500,'医疗卫生':1000,'综合服务':1000,'商业服务':500};
  const running=new Map();
  const scopeId=s=>s.mode==='project'?HealthCore.fingerprint(s.boundary):JSON.stringify([s.center,s.radiusKm]);
  function saved(project,scope){
    const maps={...project.communityAnalyses};
    if(project.communityAnalysis)maps[project.communityAnalysis.dimension||'community']=project.communityAnalysis;
    return Object.fromEntries(dimensions.flatMap(d=>{
      const a=maps[d];
      if(!a||!a.counts||a.scopeMode!==scope.mode)return [];
      const key=a.scopeMode==='project'?a.healthSpatial?.boundary:JSON.stringify([a.center,a.radiusKm]);
      return key===scopeId(scope)?[[d,a]]:[];
    }));
  }
  // One keyword/page fetch fans out to all matching categories. Shared terms
  // use the largest requested radius, with per-target clipping on receipt.
  function plan(sets,dims){
    const terms=new Map();
    for(const dim of dims)for(const [cat,c] of Object.entries(sets[dim])){
      for(const q of c.queries)for(const word of q.keyword.split('|')){
        const keyword=word.trim();
        if(!keyword)continue;
        const entry=terms.get(keyword)||{keyword,buffer:0,targets:[]};
        const buffer=buffers[q.label]||0;
        entry.buffer=Math.max(entry.buffer,buffer);
        entry.targets.push({dim,cat,label:q.label,buffer});
        terms.set(keyword,entry);
      }
    }
    return [...terms.values()];
  }
  function pending(project,scope){
    return scope&&running.get(String(project.id)+'/'+scopeId(scope))?.promise;
  }
  function run(project,scope,force,onProgress,work){
    const key=String(project.id)+'/'+scopeId(scope);
    const current=running.get(key);
    if(current){
      current.listeners.add(onProgress);
      return current.promise;
    }
    const cached=saved(project,scope);
    const dims=dimensions.filter(dim=>force||!cached[dim]);
    if(!dims.length)return Promise.resolve({project,reused:true,updated:[]});
    const listeners=new Set([onProgress]);
    const progress=msg=>listeners.forEach(fn=>fn?.(msg));
    const promise=Promise.resolve().then(()=>work(dims,progress)).finally(()=>running.delete(key));
    running.set(key,{listeners,promise});
    return promise;
  }
  async function collect({sets,dims,request,accept,progress,interval=270,pageSize=50,maxPages=5}){
    const state=Object.fromEntries(dims.map(d=>[d,{labels:new Set(),failed:new Set(),capped:new Set(),ok:0}]));
    const tasks=plan(sets,dims).map(term=>({term,page:1,attempt:0}));
    let next=0,done=0;
    async function worker(){
      while(tasks.length){
        const {term,page,attempt}=tasks.shift();
        const start=Math.max(next,Date.now());
        next=start+interval;
        if(start>Date.now())await new Promise(resolve=>setTimeout(resolve,start-Date.now()));
        progress?.('统一检索 · '+term.keyword+' · 已查 '+done+' 页');
        let result;
        try{result=await request(term,page,pageSize)}catch{result=null}
        if(!result&&attempt<3){tasks.push({term,page,attempt:attempt+1});continue}
        done++;
        const more=result&&page*pageSize<result.total;
        const advance=more&&page<maxPages&&result.pois.length;
        if(advance)tasks.push({term,page:page+1,attempt:0});
        for(const target of term.targets){
          const s=state[target.dim];
          s.labels.add(target.label);
          if(!result){s.failed.add(target.label);continue}
          if(more&&!advance)s.capped.add(target.label);
          s.ok++;
          for(const poi of result.pois)accept(target,poi);
        }
      }
    }
    await Promise.all([worker(),worker(),worker()]);
    return state;
  }
  // Keep display points once per project, outside the duplicated legacy analysis.
  function pack(results,timestamp){
    const points=Object.fromEntries(Object.entries(results).map(([cat,items])=>[cat,items.map(p=>
      [p.name,+p.lng.toFixed(6),+p.lat.toFixed(6),p.desc,p.area,p.pileCount])]));
    return {timestamp,points};
  }
  function unpack(project,a,sets,distance){
    const dim=a.dimension,cache=project.communityMapPoints?.[dim];
    const stored=cache?.timestamp===a.timestamp?cache?.points:null;
    const results=Object.fromEntries(Object.keys(sets[dim]).map(cat=>[cat,[]]));
    const add=(cat,name,lng,lat,desc,area,pileCount)=>{
      const list=results[cat];
      if(!list||!Number.isFinite(lng)||!Number.isFinite(lat))return;
      list.push({cat,name,lng,lat,desc,area,pileCount,id:cat+'_space_'+list.length,status:'existing',distance:distance(lng,lat)});
    };
    if(stored){
      for(const [cat,rows] of Object.entries(stored))for(const row of rows)add(cat,...row);
    }else{
      // Older projects retained a subset of coordinates plus complete totals.
      const cats=dim==='block'?{park:2,crossing:3,business:4,industry:4,district:4}:
        {elder:1,care:2,kindergarten:3,primary:4,park:8,sport:8,activity:8,center:12};
      const s=a.healthSpatial;
      for(const [key,name,lng,lat,outside] of [...(s?.locations||[]),...(s?.extra||[])]){
        const n=cats[key]||(dim==='block'?1:0);
        if(!outside&&n)add('cat'+n,name,lng,lat,'已保存点位','',0);
      }
    }
    return {results,legacy:!stored};
  }
  globalThis.CommunityBatch={scopeId,saved,plan,pending,run,collect,pack,unpack};
})();
