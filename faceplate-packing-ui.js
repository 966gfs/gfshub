(function () {
  'use strict';
  const $=id=>document.getElementById(id), api=window.GfsFaceplatePacking;
  if(!api||!$('fpFile'))return;
  let book=null, state=null, boxes=[], loading=false;
  const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
  const status=msg=>{$('fpStatus').textContent=msg};
  const enable=()=>{const ready=!!state&&!state.issues.length&&boxes.length>0;
    for(const id of ['fpExport','fpPrintWork','fpPrintLabel'])$(id).disabled=!ready};
  function invalidate(){boxes=[];$('fpBoxes').replaceChildren();$('fpErrors').replaceChildren();$('fpDelivery').replaceChildren();enable()}
  async function excel() {
    if(window.ExcelJS)return window.ExcelJS;
    if(!window.gfsFaceplateExcel)window.gfsFaceplateExcel=new Promise((resolve,reject)=>{
      const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
      s.onload=()=>window.ExcelJS?resolve(window.ExcelJS):reject(Error('ExcelJS를 불러오지 못했습니다.'));
      s.onerror=()=>reject(Error('엑셀 라이브러리를 불러오지 못했습니다.'));document.head.append(s);
    }).catch(e=>{window.gfsFaceplateExcel=null;throw e});
    return window.gfsFaceplateExcel;
  }
  function render() {
    invalidate();
    for(const e of state.issues)$('fpErrors').append(make('li',e.where+' — '+e.message));
    for(const warning of state.warnings||[])$('fpErrors').append(make('li',warning));
    const sites=new Set(state.meta.map(m=>m.site).filter(Boolean));
    if(sites.size>1)$('fpErrors').append(make('li','시트별 현장명이 다릅니다. 각 현장 정보를 출력에서 구분해 확인하세요.'));
    const dues=new Set(state.meta.map(m=>m.due).filter(Boolean));
    if(state.summaryMeta?.due&&[...dues].some(v=>v!==state.summaryMeta.due))
      $('fpErrors').append(make('li','납기 표기 차이 · 합계: '+state.summaryMeta.due+' / 동별: '+[...dues].join(', ')));
    if(state.issues.length){status('원본 오류가 있어 생성을 중단했습니다. 표시된 셀을 확인하세요.');return}
    try{
      const result=api.pack(state.rows), errors=api.verify(state.rows,result);
      if(errors.length)throw Error(errors.join(' / '));
      if(!result.length)throw Error('포장할 수량이 없습니다.');
      boxes=result;
      const deliveries=new Map();
      for(const m of state.meta){
        const k=JSON.stringify([m.site,m.contact,m.phone,m.due]);
        if(!deliveries.has(k))deliveries.set(k,{...m,qty:0});
        deliveries.get(k).qty+=state.rows.filter(r=>r.sheet===m.sheet).reduce((n,r)=>n+r.qty,0);
      }
      for(const m of deliveries.values()){
        const card=make('div',null,'fp-delivery');
        card.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid #dbe3eb';
        card.append(make('span',(m.site||'현장명 미기재')+' · '+(m.contact||'담당자 미기재')+' · '+m.qty+' EA'+
          (m.phone?' · '+m.phone:'')+(m.due?' · 납기 '+m.due:'')));
        const button=make('button','교체 요청 등록');button.type='button';
        button.addEventListener('click',()=>{
          const sheets=new Set(state.meta.filter(x=>JSON.stringify([x.site,x.contact,x.phone,x.due])===JSON.stringify([m.site,m.contact,m.phone,m.due])).map(x=>x.sheet));
          const grouped=new Map();
          for(const r of state.rows.filter(r=>sheets.has(r.sheet)&&r.qty>0)){
            const key=JSON.stringify([r.building,r.stairs,r.direction]);
            if(!grouped.has(key))grouped.set(key,{building:r.building,stairs:r.stairs,direction:r.direction,qty:0});
            grouped.get(key).qty+=r.qty;
          }
          if(!window.gfsOpenPackingReplacement){status('교체 요청 화면을 불러오지 못했습니다. 새로고침 후 다시 시도하세요.');return}
          window.gfsOpenPackingReplacement({site:m.site,due:m.due,rows:[...grouped.values()]});
        });
        card.append(button);$('fpDelivery').append(card);
      }
      const total=boxes.reduce((n,b)=>n+b.qty,0);
      status(state.meta.length+'개 상세 시트 취합 완료 · '+boxes.length+'박스 · '+total+' EA · 상세 수량 검증 완료');
      enable();
    }catch(err){invalidate();status('생성 중단: '+err.message);$('fpErrors').append(make('li',err.message))}
  }
  $('fpFile').addEventListener('change',async e=>{
    const f=e.target.files[0];if(!f||loading)return;
    loading=true;invalidate();book=null;state=null;$('fpMapping').hidden=true;status('엑셀 읽는 중...');
    try{
      if(!/\.xlsx$/i.test(f.name))throw Error('현재 .xlsx 파일을 지원합니다.');
      const X=await excel();const w=new X.Workbook();await w.xlsx.load(await f.arrayBuffer());
      book=w;
      try{state=api.readTemplate(w);render()}catch(err){status(err.message+' 다른 양식의 열 연결을 이용하세요.');setupMapping()}
    }catch(err){status('읽기 실패: '+err.message)}
    finally{loading=false}
  });
  const mappingFields={building:'동',stairs:'계단',direction:'표시면',left:'좌측 층수',right:'우측 층수',qty:'수량'};
  function setupMapping(){
    const sel=$('fpSheet');sel.replaceChildren();
    for(const s of book.worksheets)sel.add(new Option(s.name,s.name));
    sel.onchange=mapColumns;$('fpHeader').onchange=mapColumns;mapColumns();
    $('fpMapping').hidden=false;
  }
  function mapColumns(){
    const sh=book.getWorksheet($('fpSheet').value),head=Number($('fpHeader').value)||1;
    const holder=$('fpColumns');holder.replaceChildren();
    const aliases={building:['동','동명'],stairs:['계단','코어','계단명'],direction:['표시면','방향'],left:['좌측층수','좌측'],right:['우측층수','우측'],qty:['수량','수량EA','EA']};
    for(const [key,label] of Object.entries(mappingFields)){
      const wrap=make('label',label),sel=make('select');sel.dataset.field=key;sel.add(new Option('열 선택',''));
      for(let col=1;col<=Math.min(200,sh.columnCount);col++){
        const v=sh.getCell(head,col).text||'';const normalized=v.replace(/\s/g,'');
        sel.add(new Option(sh.getCell(head,col).address+' '+v,col));
        if(aliases[key].includes(normalized))sel.value=String(col);
      }
      wrap.append(sel);holder.append(wrap);
    }
  }
  $('fpApplyMapping').onclick=()=>{
    if(!book)return;
    try{
      const cols=Object.fromEntries([...$('fpColumns').querySelectorAll('select')].map(s=>[s.dataset.field,Number(s.value)]));
      if(Object.values(cols).some(v=>!v)||new Set(Object.values(cols)).size!==6)throw Error('서로 다른 필수 열 6개를 연결하세요.');
      invalidate();
      state=api.readMapped(book.getWorksheet($('fpSheet').value),Number($('fpHeader').value)||1,cols,
        {site:'',address:'',contact:'',phone:'',order:'',due:'',note:''});
      render();
    }catch(e){status('열 연결 실패: '+e.message)}
  };
  const colors=['245A81','48784A','70419A','A15C25','276B70','8C465F'];
  function color(building){
    const name=building.match(/\d+동/)?.[0]||building;
    if(name==='303동')return '70419A';
    const names=[...new Set(state.rows.map(r=>r.building.match(/\d+동/)?.[0]||r.building))];
    return colors[Math.max(0,names.indexOf(name))%colors.length];
  }
  function lines(b){return b.lines.map(r=>r.left+' / '+r.right+' ×'+r.qty)}
  function download(buf,name,type){const u=URL.createObjectURL(new Blob([buf],{type})),a=make('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000)}
  async function exportWorkbook() {
    const X=await excel(), w=new X.Workbook();
    const summary=w.addWorksheet('포장 수량 집계'), detail=w.addWorksheet('박스 포장 상세'), checks=w.addWorksheet('수량 검증'), info=w.addWorksheet('납품 정보');
    summary.addRow(['동','계단','표시면','상세 수량','정박스','잔량 EA','총 박스','포장 수량','차이']);
    checks.addRow(['동','계단','표시면','상세 수량','포장 수량','차이']);
    const grouped=new Map();
    for(const r of state.rows){const k=JSON.stringify([r.building,r.stairs,r.direction]);grouped.set(k,(grouped.get(k)||0)+r.qty)}
    for(const [k,q] of grouped) {
      const [building,stairs,direction]=JSON.parse(k), bs=boxes.filter(b=>b.building===building&&b.stairs===stairs&&b.direction===direction);
      const packed=bs.reduce((n,b)=>n+b.qty,0);
      summary.addRow([building,stairs,direction,q,Math.floor(q/20),q%20,bs.length,packed,packed-q]);
      checks.addRow([building,stairs,direction,q,packed,packed-q]);
    }
    const total=state.rows.reduce((n,r)=>n+r.qty,0), packed=boxes.reduce((n,b)=>n+b.qty,0);
    checks.addRow(['합계','','',total,packed,packed-total]);
    detail.addRow(['박스번호','동','계단','표시면','좌측 층수','우측 층수','수량','원본 시트','원본 행','원본 열']);
    for(const b of boxes)for(const r of b.lines)detail.addRow([b.id,b.building,b.stairs,b.direction,r.left,r.right,r.qty,r.sheet,r.row,r.col]);
    info.addRow(['동 / 원본 시트','현장명','담당자','연락처','납품 수량 EA','납기요청일','배송지주소','비고']);
    for(const m of state.meta)info.addRow([m.sheet,m.site,m.contact,m.phone,
      state.rows.filter(r=>r.sheet===m.sheet).reduce((n,r)=>n+r.qty,0),m.due,m.address,m.note]);
    for(const sh of [summary,detail,checks,info]){
      sh.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
      sh.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF24486A'}};
      sh.views=[{state:'frozen',ySplit:1}];sh.columns.forEach(c=>c.width=20);
    }
    info.getColumn(2).width=48;info.getColumn(3).width=20;info.getColumn(7).width=48;info.getColumn(8).width=60;
    const work=w.addWorksheet('박스별 작업지시서',{pageSetup:{paperSize:9,orientation:'landscape',scale:90,fitToPage:false}});
    work.columns=[{width:16},{width:16},{width:13},{width:2},{width:16},{width:16},{width:13}];
    const labels=w.addWorksheet('박스라벨',{pageSetup:{paperSize:9,orientation:'portrait',scale:85,fitToPage:false}});
    labels.columns=[{width:14},{width:14},{width:14},{width:2},{width:14},{width:14},{width:14}];
    function band(sh,row,col,title,b) {
      sh.mergeCells(row,col,row,col+2);const c=sh.getCell(row,col);c.value=title;
      c.font={bold:true,size:14,color:{argb:'FFFFFFFF'}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+color(b.building)}};
    }
    function workBlock(b,start,col) {
      work.mergeCells(start,col,start,col+2);work.getCell(start,col).value=siteFor(b);
      work.getCell(start,col).alignment={shrinkToFit:true,horizontal:'center'};
      band(work,start+1,col,b.building+'  |  '+b.id+'  |  '+b.qty+' EA',b);
      work.mergeCells(start+2,col,start+2,col+2);work.getCell(start+2,col).value=b.stairs+' / '+b.direction;
      ['좌측 층수','우측 층수','수량 EA'].forEach((v,i)=>work.getCell(start+3,col+i).value=v);
      b.lines.forEach((r,i)=>[r.left,r.right,r.qty].forEach((v,j)=>{
        const c=work.getCell(start+4+i,col+j);c.value=v;c.font={bold:true,size:11};
        c.alignment={horizontal:'center',vertical:'middle'};
        if(i%2===0)c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE9EEF2'}};
      }));
      band(work,start+24,col,'포장 합계   '+b.qty+' EA',b);
    }
    function labelBlock(b,start,col) {
      band(labels,start,col,b.building+'  |  '+b.stairs,b);
      labels.mergeCells(start+1,col,start+1,col+2);labels.getCell(start+1,col).value=b.direction+'  |  '+b.id+' / '+String(boxes.length).padStart(3,'0')+'  |  '+b.qty+' EA';
      labels.getCell(start+1,col).font={bold:true,size:11};
      labels.mergeCells(start+2,col,start+2,col+2);labels.getCell(start+2,col).value=siteFor(b);
      labels.getCell(start+2,col).alignment={shrinkToFit:true};
      lines(b).forEach((v,i)=>{labels.mergeCells(start+3+i,col,start+3+i,col+2);labels.getCell(start+3+i,col).value=v});
    }
    for(let i=0;i<boxes.length;i+=2) {
      const start=1+Math.floor(i/2)*26;
      workBlock(boxes[i],start,1);if(boxes[i+1])workBlock(boxes[i+1],start,5);
      for(let r=start;r<start+26;r++)work.getRow(r).height=13;
      if(i+2<boxes.length)work.getRow(start+25).addPageBreak();
    }
    for(let i=0;i<boxes.length;i+=4) {
      const start=1+Math.floor(i/4)*48;
      for(let j=0;j<4&&boxes[i+j];j++)labelBlock(boxes[i+j],start+(j>=2?24:0),j%2?5:1);
      for(let r=start;r<start+48;r++)labels.getRow(r).height=14;
      if(i+4<boxes.length)labels.getRow(start+47).addPageBreak();
    }
    work.pageSetup.printArea='A1:G'+(Math.ceil(boxes.length/2)*26);
    labels.pageSetup.printArea='A1:G'+(Math.ceil(boxes.length/4)*48);
    download(await w.xlsx.writeBuffer(),'표시면_포장작업지시서.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }
  function siteFor(b){return state.meta.find(m=>m.sheet===b.lines[0].sheet)?.site||''}
  $('fpExport').onclick=async()=>{try{await exportWorkbook()}catch(e){status('엑셀 생성 실패: '+e.message)}};
  function print(kind) {
    const frame=make('iframe');frame.style.cssText='position:fixed;width:1px;height:1px;left:-10000px;border:0';document.body.append(frame);
    const doc=frame.contentDocument;doc.open();doc.write('<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body></body></html>');doc.close();
    const style=doc.createElement('style');
    style.textContent='@page{size:A4 '+(kind==='work'?'landscape':'portrait')+';margin:9mm}*{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}body{font:12pt/1.2 sans-serif;margin:0}.page{break-after:page;display:grid;grid-template-columns:1fr 1fr;gap:5mm;align-content:start}.page:last-child{break-after:auto}.box{break-inside:avoid;text-align:center}.head,.total{color:white;font-weight:bold;padding:2mm;background:#24486a}.head{font-size:16pt}.dir{font-weight:bold;font-size:13pt;padding:1mm}.site{font-size:9pt;padding:1mm}.lines{border-collapse:collapse;width:100%;font-size:11pt;font-weight:bold}.lines th{background:#e3e9ef}.lines td,.lines th{padding:1mm}.lines tr:nth-child(even){background:#eef1f3}.total{font-size:14pt;margin-top:3mm}';
    doc.head.append(style);const count=kind==='work'?2:4;
    for(let i=0;i<boxes.length;i+=count){
      const page=doc.createElement('section');page.className='page';
      for(const b of boxes.slice(i,i+count)){
        const box=doc.createElement('article');box.className='box';
        const site=doc.createElement('div');site.className='site';site.textContent=siteFor(b);box.append(site);
        const head=doc.createElement('div');head.className='head';head.style.background='#'+color(b.building);head.textContent=b.building+' · '+b.id+' · '+b.qty+' EA';box.append(head);
        const dir=doc.createElement('div');dir.className='dir';dir.textContent=b.stairs+' / '+b.direction;box.append(dir);
        if(kind==='work'){
          const table=doc.createElement('table');table.className='lines';
          const header=doc.createElement('tr');for(const label of ['좌측 층수','우측 층수','체결 수량 EA']){const th=doc.createElement('th');th.textContent=label;header.append(th)}table.append(header);
          for(const l of b.lines){const tr=doc.createElement('tr');for(const v of [l.left,l.right,l.qty]){const td=doc.createElement('td');td.textContent=v;tr.append(td)}table.append(tr)}
          box.append(table);
        }else for(const l of lines(b)){const line=doc.createElement('div');line.textContent=l;box.append(line)}
        const total=doc.createElement('div');total.className='total';total.textContent='포장 합계  '+b.qty+' EA';box.append(total);
        page.append(box);
      }doc.body.append(page);
    }
    frame.contentWindow.focus();frame.contentWindow.print();setTimeout(()=>frame.remove(),60000);
  }
  $('fpPrintWork').onclick=()=>print('work');$('fpPrintLabel').onclick=()=>print('label');
})();
