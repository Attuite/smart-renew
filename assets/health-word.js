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
  // Keep the master's cover, fonts, heading styles and page numbering. Rebuild
  // only the body from the same variable-length rows as the 2026 preview.
  function fill2026(master,doc){
    const split=master.indexOf('<w:sdt>');
    const section=master.match(/<w:sectPr>[\s\S]*?<\/w:sectPr>/)?.[0];
    if(split<0||!section)throw Error('Word 目录或版式缺失，请核对底稿');
    const cover=fill(master.slice(0,split),[doc.chapters[0],{items:[{p:5,text:'目录'}]}]);
    const images=new Map();
    for(const [drawing] of master.matchAll(/<w:drawing>[\s\S]*?<\/w:drawing>/g)){
      const id=drawing.match(/r:embed="rId(F\d+)"/)?.[1];
      if(id)images.set(id,drawing);
    }
    const run=(text,style='')=>'<w:r><w:rPr>'+style+'</w:rPr><w:t xml:space="preserve">'+clean(text)+'</w:t></w:r>';
    function paragraph(text,level=0,page=false){
      const style=level?'<w:pStyle w:val="'+(level+2)+'"/><w:keepNext/>':'';
      return '<w:p><w:pPr>'+style+(page?'<w:pageBreakBefore/>':'')+
        '<w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr>'+run(text)+'</w:p>';
    }
    function table(b){
      const sizes=b.widths.map(n=>n*82);
      const cell=(v,i,head)=>'<w:tc><w:tcPr><w:tcW w:w="'+sizes[i]+'" w:type="dxa"/>'+
        (head?'<w:shd w:fill="DFEBE9"/>':'')+'<w:vAlign w:val="center"/></w:tcPr>'+
        '<w:p><w:pPr><w:spacing w:before="60" w:after="60" w:line="280" w:lineRule="auto"/><w:ind w:firstLine="0"/></w:pPr>'+
        run(v==null||v===''?'—':v,(head?'<w:b/>':'')+'<w:sz w:val="19"/>')+'</w:p></w:tc>';
      const row=(cells,head=false)=>'<w:tr>'+(head?'<w:trPr><w:tblHeader/></w:trPr>':'')+cells.map((v,i)=>cell(v,i,head)).join('')+'</w:tr>';
      const borders=['top','left','bottom','right','insideH','insideV'].map(k=>'<w:'+k+' w:val="single" w:sz="4" w:color="B7C8C7"/>').join('');
      return '<w:tbl><w:tblPr><w:tblW w:w="8200" w:type="dxa"/><w:tblBorders>'+borders+'</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>'+
        '<w:tblGrid>'+sizes.map(n=>'<w:gridCol w:w="'+n+'"/>').join('')+'</w:tblGrid>'+row(b.cols,true)+
        b.rows.map(r=>row(r)).join('')+'</w:tbl>'+(b.rows.length?'':paragraph('暂无已核记录。'));
    }
    function block(b){
      if(b.kind==='table')return table(b);
      if(b.kind==='images')return b.images.map(f=>{
        const pic=images.get(f.id);
        if(!pic)throw Error(f.id+' 缺少图位');
        return '<w:p><w:pPr><w:keepNext/><w:spacing w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r>'+pic+
          '</w:r></w:p><w:p><w:pPr><w:jc w:val="center"/></w:pPr>'+run(f.id+'　'+f.label,'<w:sz w:val="20"/>')+'</w:p>';
      }).join('');
      return paragraph(b.text,b.level,b.level===1);
    }
    const content=doc.chapters.slice(1);
    const toc='<w:p><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-1" \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'+
      run(content.map(c=>c.title).join('\n'))+'<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';
    return cover+toc+content.map(c=>c.items.map(block).join('')).join('')+section+'</w:body></w:document>';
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
    const master=await zip.file('word/document.xml').async('string');
    const current=doc.standardVersion==='2026';
    const xml=current?fill2026(master,doc):fill(master,doc.chapters);
    if(current){
      const rels='word/_rels/document.xml.rels';
      const raw=await zip.file(rels).async('string');
      zip.file(rels,raw.replace(/<Relationship\b[^>]*\bId="rId(F\d+)"[^>]*\/>/g,(r,id)=>doc.figures[id]?r:''));
    }
    zip.file('word/document.xml',xml);
    const drawings=[...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"[^>]*>[\s\S]*?r:embed="rId(F\d+)"/g)];
    if(drawings.length!==(current?Object.keys(doc.figures).length:68))throw Error('原稿图位不完整，导出已停止');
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
