(function(){
  'use strict';
  // Compiled from the approved DOCX by scripts/prepare-health-word.py.
  // The template contains the original sections, headers, fields, drawings and run properties.
  let pending;
  async function load(bytes){
    if(!pending)pending=(async()=>{
      if(!bytes){
        const response=await fetch('assets/data/health-word.zip');
        if(!response.ok)throw Error('正式 Word 底稿读取失败');
        bytes=await response.arrayBuffer();
      }
      const zip=await JSZip.loadAsync(bytes);
      return {bytes,blocks:JSON.parse(await zip.file('slots.json').async('string'))};
    })().catch(e=>{pending=null;throw e});
    return pending;
  }
  const clean=s=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/@/g,'&#64;').replace(/\r?\n/g,'</w:t><w:br/><w:t>');
  function fill(xml,chapters){
    const paragraphs={},tables={};
    for(const c of chapters)for(const b of c.items){
      if(b.p)paragraphs[b.p]=b.wordText??b.text;
      if(b.table)tables[b.table]=b.rows;
    }
    xml=xml.replace(/<!--ROWS(\d+)-->([\s\S]*?)<!--END\1-->/g,(_,i,prototype)=>{
      const rows=tables[i]||[];
      return (rows.length?rows:[['暂无已核记录']]).map(row=>prototype.replace(/@@T\d+_0_(\d+)@@/g,(_,col)=>clean(row[col]??'—'))).join('');
    });
    // Suppress unused legacy narrative without deleting page breaks, bookmarks or section properties.
    xml=xml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g,part=>{
      const key=part.match(/@@P(\d+)@@/);
      if(key&&!paragraphs[key[1]]&&!/<w:(?:sectPr|drawing|bookmark|fldChar|br\b)/.test(part))return '';
      return part;
    });
    return xml.replace(/@@P(\d+)@@/g,(_,i)=>clean(paragraphs[i])).replace(/@@T(\d+)_(\d+)_(\d+)@@/g,(_,i,r,c)=>clean(tables[i]?.[r]?.[c]??'—'));
  }
  async function picture(source,slot,ratio){
    const canvas=document.createElement('canvas');
    canvas.width=source?1200:500;canvas.height=Math.round(canvas.width/ratio);
    const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    if(source){
      const response=await fetch(source);
      if(!response.ok)throw Error(slot.id+' 图件无法读取');
      const bitmap=await createImageBitmap(await response.blob());
      const scale=Math.min(canvas.width/bitmap.width,canvas.height/bitmap.height);
      const w=bitmap.width*scale,h=bitmap.height*scale;
      ctx.drawImage(bitmap,(canvas.width-w)/2,(canvas.height-h)/2,w,h);bitmap.close();
    }else{
      ctx.fillStyle='#737373';ctx.font='18px sans-serif';ctx.textAlign='center';
      ctx.fillText(slot.id+(slot.skipped?'　本期不适用':'　图件待补'),canvas.width/2,canvas.height/2);
    }
    return (await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))).arrayBuffer();
  }
  async function render(doc,imgUrl,makePicture=picture){
    const {bytes}=await load();
    const zip=await JSZip.loadAsync(bytes);
    zip.remove('slots.json');
    const xml=fill(await zip.file('word/document.xml').async('string'),doc.chapters);
    zip.file('word/document.xml',xml);
    const drawings=[...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"[^>]*>[\s\S]*?r:embed="rId(F\d+)"/g)];
    if(drawings.length!==68)throw Error('原稿图位不完整，导出已停止');
    for(const [,w,h,id] of drawings){
      const slot=doc.figures[id];
      const source=slot.photo?imgUrl(slot.photo):'';
      if(slot.photo&&!source)throw Error(`${id} 的项目原图已失效，请重新选择`);
      zip.file('word/media/'+id+'.png',await makePicture(source,slot,+w/+h));
    }
    return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  }
  globalThis.HealthWord={load,render};
})();
