(function () {
  'use strict';
  const $=id=>document.getElementById(id), api=window.GfsFaceplatePacking;
  if(!api||!$('fpFile'))return;
  let book=null, state=null, boxes=[], confirmed=false, loading=false;
  const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
  const status=msg=>{$('fpStatus').textContent=msg};
  const enable=()=>{const ready=!!state&&!state.issues.length&&confirmed&&boxes.length>0;
    for(const id of ['fpExport','fpPrintWork','fpPrintLabel','fpCopy'])$(id).disabled=!ready};
  function invalidate(){confirmed=false;boxes=[];$('fpApprove').checked=false;$('fpBoxes').replaceChildren();enable()}
  async function excel() {
    if(window.ExcelJS)return window.ExcelJS;
    if(!window.gfsFaceplateExcel)window.gfsFaceplateExcel=new Promise((resolve,reject)=>{
      const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
      s.onload=()=>window.ExcelJS?resolve(window.ExcelJS):reject(Error('ExcelJS를 불러오지 못했습니다.'));
      s.onerror=()=>reject(Error('엑셀 라이브러리를 불러오지 못했습니다.'));document.head.append(s);
    }).catch(e=>{window.gfsFaceplateExcel=null;throw e});
    return window.gfsFaceplateExcel;
  }
  function field(parent,label,val,change) {
    const wrap=make('label',label), input=make('input');input.value=val||'';
    input.addEventListener('change',()=>{change(input.value.trim());invalidate();status('내용이 변경되었습니다. 다시 확인해 주세요.')});
    wrap.append(input);parent.append(wrap);
  }
  function render() {
    $('fpMeta').replaceChildren();$('fpGroups').replaceChildren();$('fpErrors').replaceChildren();
    for(const m of state.meta) {
      const details=make('details'), title=make('summary',m.sheet+' 기본 정보');details.append(title);
      const grid=make('div',null,'fp-fields');details.append(grid);
      for(const [key,label] of Object.entries({site:'현장명',address:'배송지주소',contact:'담당자',phone:'연락처',order:'발주일',due:'납기요청일',note:'비고'})) {
        field(grid,label,m[key],v=>m[key]=v);
      }
      $('fpMeta').append(details);
    }
    const groups=new Map();
    for(const r of state.rows) {
      const k=JSON.stringify([r.building,r.direction]);
      if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);
    }
    for(const group of groups.values()) {
      const first=group[0], line=make('div',null,'fp-group');
      line.append(make('strong',first.building+' · '+first.direction+' · '+group.reduce((n,r)=>n+r.qty,0)+' EA'));
      field(line,'계단 / 통합 코어',first.stairs,v=>group.forEach(r=>r.stairs=v));
      $('fpGroups').append(line);
    }
    for(const e of state.issues)$('fpErrors').append(make('li',e.where+' — '+e.message));
    const sites=new Set(state.meta.map(m=>m.site).filter(Boolean)), dues=new Set(state.meta.map(m=>m.due).filter(Boolean));
    if(state.summaryMeta){
      const m=state.summaryMeta;
      $('fpErrors').append(make('li','합계 시트 참고 · 현장명 '+m.site+' · 발주일 '+m.order+' · 납기요청일 '+m.due));
      if(m.due&&[...dues].some(v=>v!==m.due))$('fpErrors').append(make('li','합계 시트와 동별 시트의 납기 표기가 다릅니다. 긴급 여부와 날짜를 확인하세요.'));
    }
    if(sites.size>1)$('fpErrors').append(make('li','시트별 현장명이 다릅니다. 기본 정보에서 확인하세요.'));
    if(dues.size>1)$('fpErrors').append(make('li','시트별 납기요청일이 다릅니다. 긴급 표시와 날짜를 확인하세요.'));
    $('fpApprove').disabled=state.issues.length>0||!state.rows.some(r=>r.qty>0);
    status(state.rows.length+'개 상세 행 · '+state.rows.reduce((n,r)=>n+r.qty,0)+' EA');
  }
  $('fpFile').addEventListener('change',async e=>{
    const f=e.target.files[0];if(!f||loading)return;
    loading=true;invalidate();book=null;state=null;$('fpMeta').replaceChildren();$('fpGroups').replaceChildren();$('fpErrors').replaceChildren();
    try{
      if(!/\.xlsx$/i.test(f.name))throw Error('현재 .xlsx 파일을 지원합니다.');
      const X=await excel();const w=new X.Workbook();await w.xlsx.load(await f.arrayBuffer());
      book=w;
      try{state=api.readTemplate(w);render()}catch(err){status(err.message+' 열 연결에서 직접 지정할 수 있습니다.');$('fpApprove').disabled=true}
      setupMapping();
    }catch(err){status('읽기 실패: '+err.message);$('fpApprove').disabled=true}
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
  $('fpApprove').addEventListener('change',()=>{
    confirmed=false;boxes=[];$('fpBoxes').replaceChildren();
    if(!$('fpApprove').checked||!state){enable();return}
    try {
      boxes=api.pack(state.rows);const errors=api.verify(state.rows,boxes);
      if(errors.length)throw Error(errors.join(' / '));
      confirmed=true;
      for(const b of boxes) {
        const d=make('details'), summary=make('summary',b.id+' · '+b.building+' · '+b.stairs+' · '+b.direction+' · '+b.qty+' EA');
        d.append(summary);
        for(const l of b.lines)d.append(make('div',l.left+' / '+l.right+' ×'+l.qty,'fp-line'));
        $('fpBoxes').append(d);
      }
      status('검증 일치 · '+boxes.length+'박스 · '+boxes.reduce((n,b)=>n+b.qty,0)+' EA');
    }catch(err){$('fpApprove').checked=false;status('생성 중단: '+err.message)}
    enable();
  });
  const colors=['245A81','48784A','70419A','A15C25','276B70','8C465F'];
  function color(building){if(building==='303동')return '70419A';const i=state.meta.findIndex(m=>m.sheet===building);return colors[(Math.max(i,0))%colors.length]}
  function lines(b){return b.lines.map(r=>r.left+' / '+r.right+' ×'+r.qty)}
  function download(buf,name,type){const u=URL.createObjectURL(new Blob([buf],{type})),a=make('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000)}
  async function exportWorkbook() {
    const X=await excel(), w=new X.Workbook();
    const summary=w.addWorksheet('포장 수량 집계'), detail=w.addWorksheet('박스 포장 상세'), checks=w.addWorksheet('수량 검증'), info=w.addWorksheet('확인 기본 정보');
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
    info.addRow(['시트','현장명','배송지주소','담당자','연락처','발주일','납기요청일','비고']);
    for(const m of state.meta)info.addRow([m.sheet,m.site,m.address,m.contact,m.phone,m.order,m.due,m.note]);
    for(const sh of [summary,detail,checks,info]){
      sh.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
      sh.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF24486A'}};
      sh.views=[{state:'frozen',ySplit:1}];sh.columns.forEach(c=>c.width=20);
    }
    info.getColumn(2).width=48;info.getColumn(3).width=48;info.getColumn(8).width=60;
    const work=w.addWorksheet('박스별 작업지시서',{pageSetup:{paperSize:9,orientation:'landscape',scale:90,fitToPage:false}});
    work.columns=[{width:16},{width:16},{width:13},{width:2},{width:16},{width:16},{width:13}];
    const labels=w.addWorksheet('박스라벨',{pageSetup:{paperSize:9,orientation:'portrait',scale:85,fitToPage:false}});
    labels.columns=[{width:14},{width:14},{width:14},{width:2},{width:14},{width:14},{width:14}];
    function band(sh,row,col,title,b) {
      sh.mergeCells(row,col,row,col+2);const c=sh.getCell(row,col);c.value=title;
      c.font={bold:true,size:14,color:{argb:'FFFFFFFF'}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+color(b.building)}};
    }
    function workBlock(b,start,col) {
      band(work,start,col,b.building+'  |  '+b.id+'  |  '+b.qty+' EA',b);
      work.mergeCells(start+1,col,start+1,col+2);work.getCell(start+1,col).value=b.stairs+' / '+b.direction;
      work.mergeCells(start+2,col,start+2,col+2);work.getCell(start+2,col).value=siteFor(b);
      work.getCell(start+2,col).alignment={shrinkToFit:true};
      ['좌측 층수','우측 층수','수량 EA'].forEach((v,i)=>work.getCell(start+3,col+i).value=v);
      b.lines.forEach((r,i)=>[r.left,r.right,r.qty].forEach((v,j)=>work.getCell(start+4+i,col+j).value=v));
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
  $('fpCopy').onclick=async()=>{
    try{
      if(!confirmed||!book)return;
      if(!state.mapped)for(const m of state.meta){
        const sh=book.getWorksheet(m.sheet);
        for(const [addr,key] of Object.entries({B3:'site',B4:'address',B5:'contact',E5:'phone',B6:'order',B7:'due',B8:'note'}))sh.getCell(addr).value=m[key];
      }
      const name='사용자 확인 계단';const old=book.getWorksheet(name);if(old)book.removeWorksheet(old.id);
      const sh=book.addWorksheet(name);sh.addRow(['원본 시트','원본 행','수량 열','동','확인 계단','표시면']);
      for(const r of state.rows)sh.addRow([r.sheet,r.row,r.col,r.building,r.stairs,r.direction]);
      download(await book.xlsx.writeBuffer(),'표시면_확인원본_사본.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }catch(e){status('원본 사본 생성 실패: '+e.message)}
  };
  function print(kind) {
    const frame=make('iframe');frame.style.cssText='position:fixed;width:1px;height:1px;left:-10000px;border:0';document.body.append(frame);
    const doc=frame.contentDocument;doc.open();doc.write('<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body></body></html>');doc.close();
    const style=doc.createElement('style');
    style.textContent='@page{size:A4 '+(kind==='work'?'landscape':'portrait')+';margin:9mm}*{box-sizing:border-box}body{font:12pt/1.3 sans-serif;margin:0}.page{break-after:page;display:grid;grid-template-columns:1fr 1fr;gap:5mm;align-content:start}.page:last-child{break-after:auto}.box{border:1px solid #586779;padding:4mm;break-inside:avoid}.head{color:white;font-size:16pt;font-weight:bold;padding:2mm;print-color-adjust:exact;-webkit-print-color-adjust:exact}.dir{font-weight:bold;font-size:14pt;margin:2mm 0}.line{border-bottom:1px solid #ddd;padding:1px 0;font-size:10pt}';
    doc.head.append(style);const count=kind==='work'?2:4;
    for(let i=0;i<boxes.length;i+=count){
      const page=doc.createElement('section');page.className='page';
      for(const b of boxes.slice(i,i+count)){
        const box=doc.createElement('article');box.className='box';
        const head=doc.createElement('div');head.className='head';head.style.background='#'+color(b.building);head.textContent=b.building+' · '+b.stairs+' · '+b.id+'/'+boxes.length;
        box.append(head);const site=doc.createElement('div');site.style.fontSize='9pt';site.textContent=siteFor(b);box.append(site);
        const dir=doc.createElement('div');dir.className='dir';dir.textContent=b.direction+' · '+b.qty+' EA';box.append(dir);
        for(const l of lines(b)){const line=doc.createElement('div');line.className='line';line.textContent=l;box.append(line)}
        page.append(box);
      }doc.body.append(page);
    }
    frame.contentWindow.focus();frame.contentWindow.print();setTimeout(()=>frame.remove(),60000);
  }
  $('fpPrintWork').onclick=()=>print('work');$('fpPrintLabel').onclick=()=>print('label');
})();
