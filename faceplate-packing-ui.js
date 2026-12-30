(function () {
  'use strict';
  const $=id=>document.getElementById(id), api=window.GfsFaceplatePacking;
  if(!api||!$('fpFile'))return;
  let activeFilename='', book=null, baseState=null, state=null, boxes=[], loading=false, readyToGenerate=false, lastAudit=null;
  let manualTotals={}, allocations={}, allocationDraft={}, confirmedInfo={}, sourceChanged=false, conflictUndo=[];
  const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
  const status=msg=>{const el=$('fpStatus');el.textContent=msg;el.dataset.state=msg.startsWith('검증 완료')?'ok':msg.includes('실패')||msg.includes('중단')?'error':'pending'};
  const enable=()=>{const ready=readyToGenerate&&boxes.length>0;
    for(const id of ['fpExport','fpPrintWork','fpPdfWork','fpPrintLabel']){const el=$(id);if(el)el.disabled=!ready}};
  function invalidate(){boxes=[];readyToGenerate=false;$('fpBoxes').replaceChildren();$('fpErrors').replaceChildren();$('fpDelivery').replaceChildren();$('fpAuditPanel')?.replaceChildren();enable()}
  function auditPanel(){
    let panel=$('fpAuditPanel');
    if(!panel){
      panel=make('div');panel.id='fpAuditPanel';$('fpErrors').after(panel);
    }
    panel.replaceChildren();panel.style.cssText='display:grid;gap:12px;margin:12px 0';return panel;
  }
  function showReconciliation(panel,audit,allocated){
    const section=make('div'), heading=make('h4','수량 대조 목록');
    section.append(heading,make('p','전체 발주를 먼저 확인하고 동·계단·표시면별 차이를 확인하세요. 포장은 검증 완료 후 표시됩니다.'));
    const table=make('table'),head=make('tr');
    for(const t of ['구분','표시면','발주 EA','상세 EA','포장 EA','차이 EA','상태'])head.append(make('th',t));
    table.append(head);
    let packed=null;
    if(!baseState.issues.length&&!audit.issues.length&&!audit.missing.length&&!allocated.missing.length&&!baseState.conflicts?.length){
      try{const bs=api.pack(state.rows);if(!api.verify(state.rows,bs).length)packed=bs}catch(_){}
    }
    function add(label,d,ordered,actual,p,where){
      const tr=make('tr'),diff=ordered==null?null:actual-ordered;
      const flag=diff===null?'발주 확인 필요':diff!==0?'수량 불일치':p===null?'확인 중':'일치';
      tr.dataset.state=diff===null||p===null?'pending':diff!==0?'error':'ok';
      for(const v of [label,d,ordered??'—',actual,p??'—',diff??'—',flag])tr.append(make('td',v));
      if(diff!==null&&diff!==0)tr.style.color='#a63522';
      if(where)tr.title=where;
      table.append(tr);
    }
    for(const c of audit.checks.filter(c=>c.scope==='전체 발주 대조')){
      const p=packed?packed.filter(b=>b.direction===c.direction).reduce((n,b)=>n+b.qty,0):null;
      add('전체 발주',c.direction,c.ordered,c.actual,p,c.source+' · '+c.where);
    }
    const totals=audit.checks.filter(c=>c.scope==='전체 발주 대조');
    const order=totals.every(c=>c.ordered!==null)?totals.reduce((n,c)=>n+c.ordered,0):null;
    add('전체 합계','전체',order,totals.reduce((n,c)=>n+c.actual,0),packed?packed.reduce((n,b)=>n+b.qty,0):null,'');
    const scroll=make('div');scroll.style.overflowX='auto';scroll.append(table);section.append(scroll);
    const details=make('details');details.append(make('summary','동·계단별 상세 대조 ('+(baseState.controls||[]).length+'건)'));
    const sub=make('table'),h=make('tr');
    for(const t of ['동 / 계단','표시면','발주 EA','상세 EA','포장 EA','차이 EA','상태'])h.append(make('th',t));
    sub.append(h);
    for(const c of baseState.controls||[]){
      const tr=make('tr'),diff=c.declared===null?null:c.actual-c.declared;
      const p=packed&&!allocated.missing.length?packed.filter(b=>b.building===c.building&&b.direction===c.direction&&
        (b.stairs===c.stairs||baseState.allocations?.some(r=>r.building===c.building&&r.stairs===c.stairs&&r.direction===c.direction&&api.allocationStairs(r).includes(b.stairs))))
        .reduce((n,b)=>n+b.qty,0):null;
      for(const v of [c.building+' / '+c.stairs,c.direction,c.declared??'—',c.actual,p??'—',diff??'—',diff===null?'합계 미기재':diff?'수량 불일치':p===null?'확인 중':'일치'])tr.append(make('td',v));
      tr.title=c.where;sub.append(tr);
    }
    const sc=make('div');sc.style.overflowX='auto';sc.append(sub);details.append(sc);section.append(details);panel.append(section);
  }
  function showIssues(){
    const target=$('fpErrors'), groups=new Map();
    for(const e of [...baseState.issues,...lastAudit.issues]){
      const k=e.message;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(e.where);
    }
    for(const [message,locations] of groups){
      const li=make('li'),details=make('details');
      details.append(make('summary',message+' · '+locations.length+'곳'));
      const list=make('p',locations.join(' / '));details.append(list);li.append(details);target.append(li);
    }
    if(baseState.warnings?.length){
      const li=make('li'),d=make('details');d.append(make('summary','참고 사항 '+baseState.warnings.length+'건'));
      for(const w of baseState.warnings)d.append(make('p',w));li.append(d);target.append(li);
    }
  }
  function showConflictBatch(panel){
    const conflicts=baseState.conflicts||[];
    if(!conflicts.length&&!conflictUndo.length)return;
    const box=make('div',null,'fp-confirm'), choices=[];
    box.append(make('h4','원본 정보 확인'),make('p','서로 다른 값만 표시합니다. 같은 현장·납기 건인지 확인한 뒤 선택값을 원본 사본에 일괄 적용하세요.'));
    for(const conflict of conflicts){
      const field=conflict.field,label=field==='due'?'납기요청일':'현장명', groups=new Map();
      for(const item of conflict.items){
        const k=field==='due'?api.normalizeDate(item.display):item.display;
        if(!groups.has(k))groups.set(k,{value:item.display,items:[]});
        groups.get(k).items.push(item);
      }
      const values=[...groups.values()].sort((a,b)=>b.items.length-a.items.length);
      const row=make('div',null,'fp-choice'), select=make('select');
      row.append(make('strong',label),make('span',values.length+'개 값 · '+conflict.items.length+'개 셀'));
      select.setAttribute('aria-label',label+' 적용값');
      values.forEach((v,i)=>select.add(new Option(v.value+' ('+v.items.length+'곳'+(i===0&&v.items.length>(values[1]?.items.length||0)?' · 최다 입력':'')+')',String(i))));
      select.add(new Option('이번에는 보류','skip'));
      row.append(select);
      const locations=make('details');locations.append(make('summary','원본 위치와 값 비교'));
      const table=make('table'),head=make('tr');head.append(make('th','원본 위치'),make('th','입력값'));table.append(head);
      for(const v of values)for(const item of v.items){
        const tr=make('tr');tr.append(make('td',item.sheet+'!'+item.address),make('td',item.display));table.append(tr);
      }
      locations.append(table);row.append(locations);box.append(row);choices.push({conflict,values,select});
    }
    if(choices.length){
      const apply=make('button','선택값 일괄 적용');apply.type='button';apply.className='fp-primary';
      const sync=()=>{apply.disabled=choices.every(c=>c.select.value==='skip')};
      for(const c of choices)c.select.onchange=sync;
      apply.onclick=()=>{
        const snapshot=[];
        for(const {conflict,values,select} of choices){
          if(select.value==='skip')continue;
          const chosen=values[Number(select.value)];if(!chosen)continue;
          const v=conflict.field==='due'?api.normalizeDate(chosen.value):chosen.value;
          for(const item of conflict.items){
            const cell=book.getWorksheet(item.sheet).getCell(item.address);
            snapshot.push({cell,value:cell.value});
            cell.value=conflict.field==='due'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?new Date(v+'T00:00:00Z'):v;
          }
        }
        if(!snapshot.length)return;
        conflictUndo.push(snapshot);sourceChanged=true;baseState=api.readTemplate(book);render();
      };
      box.append(apply,make('p','최다 입력 표시는 참고용입니다. 서로 다른 현장이나 납기라면 일괄 적용하지 마세요.'));
    }
    if(conflictUndo.length){
      const undo=make('button','마지막 일괄 적용 취소');undo.type='button';
      undo.onclick=()=>{
        for(const {cell,value} of conflictUndo.pop())cell.value=value;
        sourceChanged=true;baseState=api.readTemplate(book);render();
      };box.append(undo);
    }
    panel.append(box);
  }
  function showAuditControls(panel,audit,missing){
    for(const field of ['site','due'])if(state.meta.some(m=>!m[field])){
      const box=make('div'),label=field==='site'?'현장명':'납기요청일',input=make('input');
      input.type='text';input.placeholder=field==='site'?'원본 확인 현장명':'YYYY-MM-DD 또는 긴급';
      input.value=confirmedInfo[field]||'';
      const apply=make('button','확인값 적용');apply.type='button';
      apply.onclick=()=>{
        const v=input.value.trim();if(!v){alert(label+'을 입력하세요.');return}
        const normalized=field==='due'?api.normalizeDate(v):v;
        if(field==='due'&&!api.validDue(normalized)){
          alert('유효한 날짜 또는 긴급을 입력하세요.');return
        }
        confirmedInfo[field]=normalized;sourceChanged=true;render();
      };
      box.append(make('p',label+' 미기재 · 확인값은 빈 항목에만 적용됩니다.'),input,apply);panel.append(box);
    }
    if(audit.missing.length){
      const box=make('div');box.append(make('p','원본에서 발주 합계를 확인할 수 없는 방향입니다. 영업 원본의 발주 수량을 확인해 입력하세요.'));
      for(const d of audit.missing){
        const label=make('label',d+' 발주 EA '), input=make('input');input.type='number';input.min='0';input.step='1';
        input.placeholder='원본 확인 수량';input.value=manualTotals[d]??'';
        input.onchange=()=>{const n=Number(input.value);if(input.value!==''&&Number.isSafeInteger(n)&&n>=0)manualTotals[d]=n;else delete manualTotals[d];sourceChanged=true;render()};
        label.append(input);box.append(label);
      }
      panel.append(box);
    }
    const groups=new Map();
    for(const r of baseState.allocations||[]){
      const k=JSON.stringify([r.sheet,r.building,r.stairs,r.direction]);
      if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);
    }
    for(const rs of groups.values()){
      const first=rs[0], names=api.allocationStairs(first), details=make('details');
      const done=rs.every(r=>!missing.includes(r));
      details.append(make('summary',first.sheet+' · '+first.stairs+' · '+first.direction+(done?' · 확인 완료':' · 묶음 또는 계단별 확인 필요')));
      details.append(make('p','원본이 여러 계단을 합쳐 표시했습니다. 층수별로 각 계단 수량을 확인해 입력하세요. 마지막 계단은 잔량으로 계산됩니다.'));
      const table=make('table'),head=make('tr');
      for(const v of ['좌측 / 우측','원본 EA',...names])head.append(make('th',v));
      table.append(head);
      for(const r of rs){
        const k=api.allocationKey(r), draft=allocationDraft[k]||={...(allocations[k]||{})};
        const tr=make('tr');tr.append(make('td',r.left+' / '+r.right),make('td',r.qty));
        const inputs=[];
        names.forEach((name,i)=>{
          const td=make('td'),input=make('input');input.type='number';input.min='0';input.step='1';input.style.width='76px';
          input.value=draft[name]??'';input.setAttribute('aria-label',r.sheet+' '+r.row+'행 '+name);
          if(i===names.length-1)input.readOnly=true;
          else input.oninput=()=>{
            delete allocations[k];readyToGenerate=false;enable();$('fpDelivery').replaceChildren();
            status('계단별 배분을 다시 확인한 후 생성하세요.');
            if(input.value==='')delete draft[name];else draft[name]=Number(input.value);
            const prior=names.slice(0,-1);
            if(prior.every(n=>Number.isSafeInteger(draft[n])&&draft[n]>=0)){
              draft[names.at(-1)]=r.qty-prior.reduce((s,n)=>s+draft[n],0);
              inputs.at(-1).value=draft[names.at(-1)];
            }else{delete draft[names.at(-1)];inputs.at(-1).value=''}
          };
          inputs.push(input);td.append(input);tr.append(td);
        });
        table.append(tr);
      }
      const scroll=make('div');scroll.style.cssText='max-height:360px;overflow:auto';scroll.append(table);details.append(scroll);
      const apply=make('button','계단별 배분 확인');apply.type='button';
      apply.onclick=()=>{
        const valid=rs.every(r=>{const p=allocationDraft[api.allocationKey(r)];return p&&names.every(n=>Number.isSafeInteger(p[n])&&p[n]>=0)&&names.reduce((s,n)=>s+p[n],0)===r.qty});
        if(!valid){alert('각 층수 조합의 계단별 수량 합계가 원본 수량과 같아야 합니다.');return}
        for(const r of rs){const k=api.allocationKey(r);allocations[k]={...allocationDraft[k]}}
        sourceChanged=true;render();
      };
      const keep=make('button','원본 묶음 그대로 확인');keep.type='button';
      keep.onclick=()=>{
        if(!confirm('개별 계단별 수량은 확인되지 않습니다. 원본의 '+first.stairs+' 묶음으로 포장하시겠습니까?'))return;
        for(const r of rs){const k=api.allocationKey(r);allocations[k]={[r.stairs]:r.qty};delete allocationDraft[k]}
        sourceChanged=true;render();
      };
      details.append(apply,keep);panel.append(details);
    }
    if(sourceChanged){
      const save=make('button','확인된 원본 사본 저장');save.type='button';
      save.onclick=async()=>{
        try{
          if(api.applyAllocations(baseState,allocations).missing.length||lastAudit.issues.length||lastAudit.missing.length||baseState.conflicts?.length||baseState.issues.length){
            alert('원본 및 수량 검증을 먼저 완료하세요.');return
          }
          let sh=book.getWorksheet('확인된 계단 배분');
          if(sh)book.removeWorksheet(sh.id);
          sh=book.addWorksheet('확인된 계단 배분');sh.addRow(['원본 시트','원본 행','원본 수량 열','확인 계단','배분 수량','원본 조합 확인값']);
          for(const [k,parts] of Object.entries(allocations)){
            const [s,r,c]=JSON.parse(k);
            const original=baseState.rows.find(x=>api.allocationKey(x)===k);
            if(!original)continue;
            for(const [name,n] of Object.entries(parts))sh.addRow([s,r,c,name,n,api.allocationFingerprint(original)]);
          }
          let info=book.getWorksheet('확인된 납품 정보');if(info)book.removeWorksheet(info.id);
          info=book.addWorksheet('확인된 납품 정보');info.addRow(['항목','확인값']);
          for(const [k,v] of Object.entries(confirmedInfo))info.addRow([k,v]);
          let totals=book.getWorksheet('확인된 발주 수량');if(totals)book.removeWorksheet(totals.id);
          totals=book.addWorksheet('확인된 발주 수량');totals.addRow(['표시면','확인 발주 EA','원본 확인값']);
          for(const [d,n] of Object.entries(manualTotals))totals.addRow([d,n,api.sourceFingerprint(baseState.rows,d)]);
          download(await book.xlsx.writeBuffer(),'확인된_영업원본_사본.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        }catch(e){status('원본 사본 저장 실패: '+e.message)}
      };panel.append(save);
    }
  }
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
    const allocated=api.applyAllocations(baseState,allocations);
    state={...allocated.state,meta:allocated.state.meta.map(m=>({...m,
      site:m.site||confirmedInfo.site||'',due:api.normalizeDate(m.due||confirmedInfo.due||'')}))};lastAudit=api.audit(baseState,manualTotals);
    showIssues();
    const panel=auditPanel();showConflictBatch(panel);showReconciliation(panel,lastAudit,allocated);showAuditControls(panel,lastAudit,allocated.missing);
    const invalidDue=state.meta.some(m=>m.due&&!api.validDue(api.normalizeDate(m.due)));
    if(invalidDue){status('납기요청일 확인 필요 · 실제 달력 날짜 또는 긴급을 입력한 원본을 확인하세요.');return}
    if(baseState.issues.length||lastAudit.issues.length||lastAudit.missing.length||allocated.missing.length||baseState.conflicts?.length||state.meta.some(m=>!m.site||!m.due)){
      status('확인 필요 · 아래 원본 정보와 수량 대조를 확인하세요.');return;
    }
    try{
      const result=api.pack(state.rows), errors=api.verify(state.rows,result);
      if(errors.length)throw Error(errors.join(' / '));
      if(!result.length)throw Error('포장할 수량이 없습니다.');
      boxes=result;
      const deliveries=new Map();
      for(const m of state.meta){
        const k=JSON.stringify([m.deliverySite||m.siteDisplay||m.site,m.contact,m.phone,m.due]);
        if(!deliveries.has(k))deliveries.set(k,{...m,qty:0});
        deliveries.get(k).qty+=state.rows.filter(r=>r.sheet===m.sheet).reduce((n,r)=>n+r.qty,0);
      }
      for(const m of deliveries.values()){
        const card=make('div',null,'fp-delivery');
        card.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid #dbe3eb';
        card.append(make('span',(m.deliverySite||m.siteDisplay||m.site||'현장명 미기재')+' · '+(m.contact||'담당자 미기재')+' · '+m.qty+' EA'+
          (m.phone?' · '+m.phone:'')+(m.due?' · 납기 '+m.due:'')));
        const button=make('button','작업지시서 내역 등록');button.type='button';
        button.addEventListener('click',async()=>{
          const sheets=new Set(state.meta.filter(x=>JSON.stringify([x.deliverySite||x.siteDisplay||x.site,x.contact,x.phone,x.due])===JSON.stringify([m.deliverySite||m.siteDisplay||m.site,m.contact,m.phone,m.due])).map(x=>x.sheet));
          const selected=boxes.filter(b=>b.lines.every(l=>sheets.has(l.sheet)));
          if(selected.reduce((n,b)=>n+b.qty,0)!==m.qty){
            status('서로 다른 납품 정보의 박스가 섞여 있습니다. 현장별 파일을 나누어 등록하세요.');return
          }
          if(!window.gfsPackingRecords){status('작업지시서 등록 기능을 불러오지 못했습니다. 새로고침 후 다시 시도하세요.');return}
          button.disabled=true;
          try{
            const result=await window.gfsPackingRecords.register({site:m.deliverySite||m.siteDisplay||m.site,due:m.due,contact:m.contact,phone:m.phone,
              filename:activeFilename,boxes:selected.map(b=>({...b,siteLabel:siteFor(b)}))});
            const saved=result?.status==='saved', archived=result?.status==='archived';
            feedback.textContent=saved?'등록 완료 · 작업지시서 내역에 저장했습니다.':archived?'삭제 목록에 같은 내역이 있습니다. 내역에서 복구할 수 있습니다.':'같은 작업지시서가 이미 등록되어 있습니다.';
            feedback.style.color=saved?'#21603b':'#79500b';
            view.hidden=false;
            button.textContent=saved?'등록 완료':'중복 등록 확인';
          }catch(err){feedback.textContent='등록 실패 · '+err.message;feedback.style.color='#a63522';button.disabled=false}
        });
        const feedback=make('span');feedback.setAttribute('role','status');
        const view=make('button','작업지시서 내역 보기');view.type='button';view.hidden=true;
        view.onclick=()=>{$('fpTab1')?.click()};
        card.append(button,feedback,view);$('fpDelivery').append(card);
      }
      const total=boxes.reduce((n,b)=>n+b.qty,0);
      readyToGenerate=true;
      status('검증 완료 · '+state.meta.length+'개 상세 시트 · '+boxes.length+'박스 · '+total+' EA · 발주/상세/포장 수량 일치');
      enable();
    }catch(err){invalidate();status('생성 중단: '+err.message);$('fpErrors').append(make('li',err.message))}
  }
  $('fpFile').addEventListener('change',async e=>{
    const f=e.target.files[0];if(!f||loading)return;
    loading=true;e.target.disabled=true;activeFilename='';invalidate();book=null;baseState=null;state=null;manualTotals={};allocations={};allocationDraft={};confirmedInfo={};sourceChanged=false;conflictUndo=[];$('fpMapping').hidden=true;status('엑셀 읽는 중...');
    try{
      if(!/\.xlsx$/i.test(f.name))throw Error('현재 .xlsx 파일을 지원합니다.');
      const X=await excel();const w=new X.Workbook();await w.xlsx.load(await f.arrayBuffer());
      book=w;activeFilename=f.name;
      confirmedInfo=api.readConfirmedInfo(w);
      try{baseState=api.readTemplate(w);allocations={...baseState.savedAllocations};manualTotals=api.readConfirmedTotals(w,baseState.rows);render()}catch(err){status(err.message+' 다른 양식의 열 연결을 이용하세요.');setupMapping()}
    }catch(err){book=null;baseState=null;state=null;activeFilename='';e.target.value='';invalidate();status('읽기 실패: '+err.message)}
    finally{loading=false;e.target.disabled=false}
  });
    const mappingFields={building:'동 (선택)',stairs:'계단 (선택)',direction:'표시면',left:'좌측 층수',right:'우측 층수',qty:'수량'};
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
      const selected=Object.values(cols).filter(Boolean);
      if(['direction','left','right','qty'].some(k=>!cols[k])||new Set(selected).size!==selected.length)throw Error('표시면·좌우 층수·수량의 서로 다른 열을 연결하세요. 동·계단은 선택입니다.');
      invalidate();
      baseState=api.readMapped(book.getWorksheet($('fpSheet').value),Number($('fpHeader').value)||1,cols,
        {site:'',address:'',contact:'',phone:'',order:'',due:'',note:''});
      allocations=api.readSavedAllocations(book,baseState.rows);allocationDraft={};
      manualTotals=api.readConfirmedTotals(book,baseState.rows);
      render();
    }catch(e){status('열 연결 실패: '+e.message)}
  };
  const colors=['245A81','48784A','70419A','A15C25','276B70','8C465F'];
  function colorFor(building,ctxState=state){
    const name=building.match(/\d+동/)?.[0]||building;
    if(name==='303동')return '70419A';
    const names=[...new Set(ctxState.rows.map(r=>r.building.match(/\d+동/)?.[0]||r.building))];
    return colors[Math.max(0,names.indexOf(name))%colors.length];
  }
  function color(building){return colorFor(building)}
  function lines(b){return b.lines.map(r=>r.left+' / '+r.right+' ×'+r.qty)}
  function pagesFor(kind,sourceBoxes,siteLookup){
    const pages=[], count=kind==='work'?2:4;
    for(const b of sourceBoxes){
      let page=pages.at(-1);
      if(!page||page.length===count||(kind==='work'&&
        (page[0].building!==b.building||siteLookup(page[0])!==siteLookup(b)))){
        page=[];pages.push(page);
      }
      page.push(b);
    }
    return pages;
  }
  function printPages(kind){return pagesFor(kind,boxes,siteFor)}
  function download(buf,name,type){const u=URL.createObjectURL(new Blob([buf],{type})),a=make('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000)}
  // Excel stores one print-area name containing a union of ranges. Keep each
  // two-box block a separate print area so fitting never combines the blocks.
  async function setWorkPrintAreas(buffer, pageCount) {
    const input=new Uint8Array(buffer), dv=new DataView(input.buffer,input.byteOffset,input.byteLength);
    const u16=(p)=>dv.getUint16(p,true), u32=(p)=>dv.getUint32(p,true);
    let end=-1;
    for(let p=input.length-22;p>=Math.max(0,input.length-65557);p--){
      if(u32(p)===0x06054b50&&p+22+u16(p+20)===input.length){end=p;break}
    }
    if(end<0)throw Error('엑셀 ZIP 끝 정보를 찾지 못했습니다.');
    const count=u16(end+10), centralStart=u32(end+16), entries=[];
    let pos=centralStart, target=null;
    for(let i=0;i<count;i++){
      if(u32(pos)!==0x02014b50)throw Error('엑셀 ZIP 목록이 올바르지 않습니다.');
      const n=u16(pos+28), extra=u16(pos+30), comment=u16(pos+32);
      const raw=input.slice(pos,pos+46+n+extra+comment);
      const name=new TextDecoder().decode(raw.slice(46,46+n));
      const entry={raw,name,offset:u32(pos+42),size:u32(pos+20),method:u16(pos+10)};
      entries.push(entry);if(name==='xl/workbook.xml')target=entry;
      pos+=raw.length;
    }
    if(!target)throw Error('엑셀 인쇄 설정을 찾지 못했습니다.');
    const local=target.offset;
    if(u32(local)!==0x04034b50)throw Error('엑셀 ZIP 항목이 올바르지 않습니다.');
    const start=local+30+u16(local+26)+u16(local+28);
    let data=input.slice(start,start+target.size);
    if(target.method===8){
      if(typeof DecompressionStream!=='function')throw Error('최신 Chrome 또는 Edge에서 저장해 주세요.');
      const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      data=new Uint8Array(await new Response(stream).arrayBuffer());
    }else if(target.method!==0)throw Error('지원하지 않는 엑셀 압축 방식입니다.');
    let xml=new TextDecoder().decode(data), found=0;
    const areas=Array.from({length:pageCount},(_,i)=>
      "'박스별 작업지시서'!$A$"+(i*26+1)+":$G$"+((i+1)*26)).join(',');
    xml=xml.replace(/<definedName\b[^>]*>[\s\S]*?<\/definedName>/g,tag=>{
      if(!/name="_xlnm\.Print_Area"/.test(tag)||!/localSheetId="0"/.test(tag))return tag;
      found++;return tag.replace(/>[\s\S]*?<\/definedName>/,'>'+areas+'</definedName>');
    });
    if(found!==1)throw Error('작업지시서 인쇄 영역을 확인하지 못했습니다.');
    data=new TextEncoder().encode(xml);
    let crc=0xffffffff;
    for(const b of data){crc^=b;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
    crc=(crc^0xffffffff)>>>0;
    const raw=target.raw, nameLen=new DataView(raw.buffer,raw.byteOffset,raw.byteLength).getUint16(28,true);
    const nameBytes=raw.slice(46,46+nameLen), header=new Uint8Array(30+nameLen);
    const hv=new DataView(header.buffer), cv=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
    hv.setUint32(0,0x04034b50,true);hv.setUint16(4,20,true);
    hv.setUint16(6,cv.getUint16(8,true)&~8,true);hv.setUint16(8,0,true);
    hv.setUint16(10,cv.getUint16(12,true),true);hv.setUint16(12,cv.getUint16(14,true),true);
    hv.setUint32(14,crc,true);hv.setUint32(18,data.length,true);hv.setUint32(22,data.length,true);
    hv.setUint16(26,nameLen,true);header.set(nameBytes,30);
    cv.setUint16(8,cv.getUint16(8,true)&~8,true);cv.setUint16(10,0,true);
    cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);
    const sorted=entries.slice().sort((a,b)=>a.offset-b.offset), parts=[];
    let length=0;
    for(let i=0;i<sorted.length;i++){
      const e=sorted[i], next=i+1<sorted.length?sorted[i+1].offset:centralStart;
      new DataView(e.raw.buffer,e.raw.byteOffset,e.raw.byteLength).setUint32(42,length,true);
      if(e===target){parts.push(header,data);length+=header.length+data.length}
      else{const chunk=input.slice(e.offset,next);parts.push(chunk);length+=chunk.length}
    }
    const newCentral=length;
    for(const e of entries){parts.push(e.raw);length+=e.raw.length}
    const tail=input.slice(end), tv=new DataView(tail.buffer,tail.byteOffset,tail.byteLength);
    tv.setUint32(12,length-newCentral,true);tv.setUint32(16,newCentral,true);
    parts.push(tail);
    return await new Blob(parts).arrayBuffer();
  }
  function currentContext(){return {boxes,state,siteFor}}
  function savedContext(record){
    if(!record||!Array.isArray(record.boxes)||!record.boxes.length)throw Error('저장된 박스 내역이 없습니다.');
    const boxes=record.boxes.map(b=>({...b,lines:(b.lines||[]).map(l=>({...l}))}));
    if(new Set(boxes.map(b=>b.id)).size!==boxes.length||
      boxes.some(b=>!b.id||!b.building||!b.stairs||!['좌상우하','좌하우상'].includes(b.direction)||
        !Number.isSafeInteger(b.qty)||b.qty<1||b.qty>20||b.lines.length>20||
        b.lines.some(l=>!l.left||!l.right||!Number.isSafeInteger(l.qty)||l.qty<1)||
        b.lines.reduce((n,l)=>n+l.qty,0)!==b.qty)||
      !Number.isSafeInteger(record.total)||boxes.reduce((n,b)=>n+b.qty,0)!==record.total)
      throw Error('저장된 박스 수량을 확인해주세요.');
    return {boxes,state:{rows:boxes.map(b=>({building:b.building}))},siteFor:b=>b.siteLabel||record.site||''};
  }
  function addBoxWorksheets(w,ctx){
    const {boxes,state}=ctx,siteFor=ctx.siteFor;
    const color=b=>colorFor(b,state),printPages=k=>pagesFor(k,boxes,siteFor);
    const margins={left:0.35,right:0.35,top:0.35,bottom:0.35,header:0.1,footer:0.1};
    const work=w.addWorksheet('박스별 작업지시서',{pageSetup:{paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:1,horizontalDpi:undefined,verticalDpi:undefined,margins:{left:0.2,right:0.2,top:0.2,bottom:0.2,header:0,footer:0},horizontalCentered:true,verticalCentered:false}});
    const labels=w.addWorksheet('박스라벨',{pageSetup:{paperSize:9,orientation:'portrait',scale:85,fitToPage:false,margins,horizontalCentered:true}});
    // Reference workbook: A:C and E:G are 21 units each, D is 3.
    work.columns=[26.25,26.25,26.25,3.75,26.25,26.25,26.25].map(width=>({width}));
    labels.columns=[8,8,7,8,8,7,3,8,8,7,8,8,7].map(width=>({width}));
    const fill=argb=>({type:'pattern',pattern:'solid',fgColor:{argb}});
    const center={horizontal:'center',vertical:'middle'};
    function merged(sh,row,col,value,font,background){
      sh.mergeCells(row,col,row,col+2);
      const cell=sh.getCell(row,col);cell.value=value;cell.font={name:'맑은 고딕',...font,size:sh===work?font.size*1.25:font.size};
      cell.alignment={...center,shrinkToFit:!font.site,wrapText:!!font.site};
      if(background)cell.fill=fill('FF'+background);
    }
    function block(sh,b,start,col,isLabel){
      const small=isLabel, shade=color(b.building);
      merged(sh,start,col,siteFor(b),{site:true,size:small?9:10,bold:true,color:{argb:'FF183653'}});
      merged(sh,start+1,col,b.building+'  |  '+b.id+'  |  '+b.qty+' EA',
        {size:small?14:19,bold:true,color:{argb:'FFFFFFFF'}},shade);
      const directionText=b.direction;
      merged(sh,start+2,col,(b.stairs&&b.stairs!=='-'?b.stairs+'  /  ':'')+directionText+
        (small?'  /  총 '+boxes.length+'박스':''),
        {size:small?10:13,bold:true,color:{argb:'FF183653'}});
      const leftUp=b.direction==='좌상우하';
      [leftUp?'좌측 ↑':'좌측 ↓',leftUp?'우측 ↓':'우측 ↑','체결 수량 (EA)'].forEach((v,j)=>{
        const c=sh.getCell(start+3,col+j);c.value=v;c.alignment=center;
        c.font={name:'맑은 고딕',size:small?9:15,bold:true};c.fill=fill('FFE3E9EF');
      });
      for(let i=0;i<20;i++){
        const line=b.lines[i];
        [line?.left||'',line?.right||'',line?.qty??''].forEach((v,j)=>{
          const c=sh.getCell(start+4+i,col+j);c.value=v;c.alignment=center;
          c.font={name:'맑은 고딕',size:small?9:18.75,bold:true};
          if(i%2===0)c.fill=fill('FFE9EEF2');
        });
      }
      merged(sh,start+24,col,'포장 합계   '+b.qty+' EA',
        {size:small?11:17,bold:true,color:{argb:'FFFFFFFF'}},shade);
    }
    function heights(sh,start,small){
      const h=small?[15,23,17,15,...Array(20).fill(13),17,7]:
        [20,26,18,18,...Array(20).fill(30.5),21,2];
      h.forEach((v,i)=>sh.getRow(start+i).height=v);
    }
    function labelBlock(b,start,col){
      function span(row,value,size,background){
        labels.mergeCells(row,col,row,col+5);
        const c=labels.getCell(row,col);c.value=value;c.alignment={...center,shrinkToFit:true};
        c.font={name:'맑은 고딕',size,bold:true,color:{argb:background?'FFFFFFFF':'FF183653'}};
        if(background)c.fill=fill('FF'+background);
      }
      const shade=color(b.building),up=b.direction==='좌상우하';
      span(start,siteFor(b),9);
      span(start+1,b.building+'  |  '+b.id+'  |  '+b.qty+' EA',14,shade);
      span(start+2,b.stairs+' / '+b.direction+' / 총 '+boxes.length+'박스',10);
      const heads=up?['좌 ↑','우 ↓','EA']:['좌 ↓','우 ↑','EA'];
      for(let j=0;j<6;j++){
        const c=labels.getCell(start+3,col+j);c.value=heads[j%3];c.alignment=center;
        c.font={name:'맑은 고딕',size:9,bold:true};c.fill=fill('FFE3E9EF');
      }
      for(let i=0;i<10;i++)for(let half=0;half<2;half++){
        const line=b.lines[i+half*10];
        [line?.left||'',line?.right||'',line?.qty??''].forEach((v,j)=>{
          const c=labels.getCell(start+4+i,col+half*3+j);c.value=v;c.alignment=center;
          c.font={name:'맑은 고딕',size:9,bold:true};if(i%2===0)c.fill=fill('FFE9EEF2');
        });
      }
      span(start+14,'포장 합계   '+b.qty+' EA',11,shade);
    }
    const workPages=printPages('work'), labelPages=printPages('label');
    workPages.forEach((page,i)=>{
      const start=1+i*26;heights(work,start,false);
      page.forEach((b,j)=>block(work,b,start,j?5:1,false));

    });
    labelPages.forEach((page,i)=>{
      const start=1+i*32;
      for(const offset of [0,16])[30,27,20,18,...Array(10).fill(32.5),22,8].forEach((v,j)=>labels.getRow(start+offset+j).height=v);
      page.forEach((b,j)=>labelBlock(b,start+(j>=2?16:0),j%2?8:1));
      if(i<labelPages.length-1)labels.getRow(start+31).addPageBreak();
    });
    // The workbook print-area name is expanded after serialization.
    // Width and font compensation preserve the printed proportions.
    work.pageSetup.printArea='A1:G'+(workPages.length*26);
    labels.pageSetup.printArea='A1:M'+(labelPages.length*32);
    return workPages.length;
  }
  async function exportWorkbook() {
    const X=await excel(), w=new X.Workbook();
    // Keep reference data together in one non-printing worksheet.
    const section=()=>({rows:[],addRow(values){this.rows.push(values)}});
    const summary=section(), detail=section(), checks=section(), info=section();
    summary.addRow(['동','계단','표시면','발주 수량','상세 수량','정박스','잔량 EA','총 박스','포장 수량','차이','비고']);
    checks.addRow(['범위 / 원본','표시면','발주 기준','상세 수량','포장 수량','차이','근거','원본 위치']);
    const grouped=new Map();
    for(const r of state.rows){const k=JSON.stringify([r.building,r.stairs,r.direction]);grouped.set(k,(grouped.get(k)||0)+r.qty)}
    for(const [k,q] of grouped) {
      const [building,stairs,direction]=JSON.parse(k), bs=boxes.filter(b=>b.building===building&&b.stairs===stairs&&b.direction===direction);
      const packed=bs.reduce((n,b)=>n+b.qty,0);
      const source=(baseState.controls||[]).filter(c=>c.building===building&&c.stairs===stairs&&c.direction===direction);
      const allocated=(baseState.allocations||[]).some(r=>r.building===building&&r.direction===direction&&(r.stairs===stairs||api.allocationStairs(r).includes(stairs)));
      const ordered=allocated?q:source.length&&source.every(c=>c.declared!==null)?source.reduce((n,c)=>n+c.declared,0):null;
      summary.addRow([building,stairs,direction,ordered,q,Math.floor(q/20),q%20,bs.length,packed,packed-q,
        allocated?'확인된 원본 묶음 / 계단 배분':ordered===null?'계단별 발주 합계 미기재':'']);
      checks.addRow([building+' / '+stairs,direction,ordered,q,packed,ordered===null?null:packed-ordered,
        allocated?'확인된 원본 묶음 / 계단 배분':'원본 시트 합계',source.map(c=>c.where).join(', ')]);
    }
    const total=state.rows.reduce((n,r)=>n+r.qty,0), packed=boxes.reduce((n,b)=>n+b.qty,0);
    for(const c of lastAudit.checks.filter(c=>c.scope==='전체 발주 대조')){
      const p=boxes.filter(b=>b.direction===c.direction).reduce((n,b)=>n+b.qty,0);
      checks.addRow([c.scope,c.direction,c.ordered,c.actual,p,p-c.ordered,c.source,c.where]);
    }
    const orderTotal=lastAudit.checks.filter(c=>c.scope==='전체 발주 대조').reduce((n,c)=>n+c.ordered,0);
    checks.addRow(['전체 합계','',orderTotal,total,packed,packed-orderTotal,'발주 / 상세 / 포장 대조','']);
    summary.addRow(['합계','','',orderTotal,total,boxes.filter(b=>b.qty===20).length,
      boxes.filter(b=>b.qty<20).reduce((n,b)=>n+b.qty,0),boxes.length,packed,packed-orderTotal,'']);
    detail.addRow(['박스번호','동','계단','표시면','좌측 층수','우측 층수','수량','원본 시트','원본 행','원본 열']);
    for(const b of boxes)for(const r of b.lines)detail.addRow([b.id,b.building,b.stairs,b.direction,r.left,r.right,r.qty,r.sheet,r.row,r.col]);
    info.addRow(['동 / 원본 시트','현장명','담당자','연락처','납품 수량 EA','납기요청일','배송지주소','비고']);
    for(const m of state.meta)info.addRow([m.sheet,m.site,m.contact,m.phone,
      state.rows.filter(r=>r.sheet===m.sheet).reduce((n,r)=>n+r.qty,0),m.due,m.address,m.note]);
    const workPageCount=addBoxWorksheets(w,currentContext());
    const fill=argb=>({type:'pattern',pattern:'solid',fgColor:{argb}});
    const reference=w.addWorksheet('납품·수량 검증');
    reference.columns=[32,36,20,20,20,20,32,46,20,38].map(width=>({width}));
    const band=cell=>{cell.font={name:'맑은 고딕',bold:true,color:{argb:'FFFFFFFF'}};
      cell.fill=fill('FF24486A');cell.alignment={vertical:'middle'}};
    for(const [title,part] of [['납품 정보',info],['포장 수량 집계',summary],['수량 검증',checks],['박스 포장 상세',detail]]){
      const titleRow=reference.addRow([title]);band(titleRow.getCell(1));titleRow.height=23;
      for(let i=0;i<part.rows.length;i++){
        const row=reference.addRow(part.rows[i]);row.height=20;
        row.eachCell(cell=>{cell.font={name:'맑은 고딕',size:11};cell.alignment={vertical:'middle',wrapText:true}});
        if(i===0)row.eachCell(band);
      }
      reference.addRow([]);
    }
    return await setWorkPrintAreas(await w.xlsx.writeBuffer(),workPageCount);
  }
  function siteFor(b){const m=state.meta.find(m=>m.sheet===b.lines[0].sheet);return m?.siteDisplay||m?.site||''}
  const exportFolderName='계벽소표시면작업지시서포장';
  let exportFolder=null;
  async function chooseExportFolder(){
    if(exportFolder)return exportFolder;
    if(!window.isSecureContext||typeof window.showDirectoryPicker!=='function')return null;
    // The browser requires the user to select a directory and grant write access.
    const selected=await window.showDirectoryPicker({id:'faceplate-export',startIn:'desktop',mode:'readwrite'});
    exportFolder=selected.name===exportFolderName?selected:await selected.getDirectoryHandle(exportFolderName,{create:true});
    return exportFolder;
  }
  async function writeExport(folder,buffer){
    const stamp=new Date().toISOString().replace(/[-:.]/g,'');
    let name='계단표시면_포장작업지시서_인쇄v29_'+stamp+'.xlsx', suffix=0;
    for(;;){
      try{await folder.getFileHandle(name);name='계단표시면_포장작업지시서_인쇄v29_'+stamp+'_'+(++suffix)+'.xlsx'}
      catch(e){if(e.name==='NotFoundError')break;throw e}
    }
    const file=await folder.getFileHandle(name,{create:true}), stream=await file.createWritable();
    await stream.write(buffer);await stream.close();return name;
  }
  $('fpExport').onclick=async()=>{
    if(!readyToGenerate)return;
    const button=$('fpExport');button.disabled=true;
    try{
      const folder=await chooseExportFolder();
      const buffer=await exportWorkbook();
      if(folder){const name=await writeExport(folder,buffer);status(exportFolderName+' 폴더에 저장 완료 · '+name)}
      else{download(buffer,'계단표시면_포장작업지시서_인쇄v29.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');status('브라우저 다운로드 폴더에 저장합니다. 폴더 선택은 Chrome 또는 Edge에서 지원합니다.')}
    }catch(e){status(e.name==='AbortError'?'폴더 선택을 취소했습니다.':'엑셀 저장 실패: '+e.message)}
    finally{button.disabled=!readyToGenerate}
  };
  // Direct PDF output avoids browser-added URLs and print headers.
  const pdfFolderName='계벽소표시면작업지시서생성';
  let pdfFolder=null;
  async function choosePdfFolder(){
    if(pdfFolder)return pdfFolder;
    if(!window.isSecureContext||typeof window.showDirectoryPicker!=='function')return null;
    const parent=await window.showDirectoryPicker({id:'faceplate-pdf',startIn:'desktop',mode:'readwrite'});
    pdfFolder=parent.name===pdfFolderName?parent:await parent.getDirectoryHandle(pdfFolderName,{create:true});
    return pdfFolder;
  }
  function canvasJpeg(canvas){
    return new Promise((resolve,reject)=>canvas.toBlob(
      b=>b?resolve(b):reject(Error('PDF 페이지 이미지를 만들지 못했습니다.')),'image/jpeg',0.96));
  }
  async function workPdf(ctx=currentContext()){
    const {boxes,state}=ctx,siteFor=ctx.siteFor;
    const color=b=>colorFor(b,state),printPages=k=>pagesFor(k,boxes,siteFor);
    const pages=printPages('work').map(page=>page.map(b=>({
      id:b.id,building:b.building,stairs:b.stairs,direction:b.direction,qty:b.qty,
      site:siteFor(b),shade:'#'+color(b.building),lines:b.lines.map(l=>({...l}))
    })));
    if(!pages.length)throw Error('출력할 작업지시서가 없습니다.');
    if(document.fonts?.ready)await document.fonts.ready;
    const enc=new TextEncoder(), parts=[], offsets=[0];
    let length=0;
    function append(value){
      const bytes=typeof value==='string'?enc.encode(value):value;
      parts.push(bytes);length+=bytes.byteLength;
    }
    function object(id,content){
      offsets[id]=length;append(id+' 0 obj\n');append(content);append('\nendobj\n');
    }
    append('%PDF-1.4\n');append(new Uint8Array([37,226,227,207,211,10]));
    object(1,'<< /Type /Catalog /Pages 2 0 R >>');
    const kids=pages.map((_,i)=>(3+i*3)+' 0 R').join(' ');
    object(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+kids+'] >>');
    const mm=300/25.4, width=297, height=210;
    const pw=(width*72/25.4).toFixed(3),ph=(height*72/25.4).toFixed(3);
    for(let i=0;i<pages.length;i++){
      const canvas=document.createElement('canvas');
      canvas.width=Math.round(width*mm);canvas.height=Math.round(height*mm);
      const ctx=canvas.getContext('2d');
      if(!ctx)throw Error('PDF 캔버스를 만들지 못했습니다.');
      ctx.scale(canvas.width/width,canvas.height/height);
      ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
      function rect(x,y,w,h,fill){ctx.fillStyle=fill;ctx.fillRect(x,y,w,h)}
      function text(value,x,y,w,h,pt,ink='#183653'){
        const str=String(value??'');if(!str)return;
        let size=pt*25.4/72;
        const font=()=>{ctx.font='700 '+size+'px "Malgun Gothic","맑은 고딕","Noto Sans CJK KR",sans-serif'};
        font();
        while(ctx.measureText(str).width>w-1.2&&size>1.5){size-=0.1;font()}
        ctx.fillStyle=ink;ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(str,x+w/2,y+h/2);
      }
      pages[i].forEach((b,j)=>{
        const x=j?151:9.5, y=9, w=136.5;
        text(b.site,x,y,w,12,11);
        rect(x,y+12,w,12,b.shade);text(b.building+'  |  '+b.id+'  |  '+b.qty+' EA',x,y+12,w,12,18,'#fff');
        text((b.stairs&&b.stairs!=='-'?b.stairs+' / ':'')+b.direction,x,y+24,w,8,14);
        const up=b.direction==='좌상우하', heads=[up?'좌측 ↑':'좌측 ↓',up?'우측 ↓':'우측 ↑','체결 수량 (EA)'];
        rect(x,y+32,w,7,'#e3e9ef');
        heads.forEach((v,k)=>text(v,x+k*w/3,y+32,w/3,7,13,'#000'));
        for(let n=0;n<20;n++){
          const yy=y+39+n*7.05, line=b.lines[n];
          if(n%2===0)rect(x,yy,w,7.05,'#e9eef2');
          [line?.left||'',line?.right||'',line?.qty??''].forEach((v,k)=>text(v,x+k*w/3,yy,w/3,7.05,13,'#000'));
        }
        rect(x,y+181,w,9,b.shade);text('포장 합계  '+b.qty+' EA',x,y+181,w,9,15,'#fff');
      });
      const jpeg=new Uint8Array(await (await canvasJpeg(canvas)).arrayBuffer());
      canvas.width=1;canvas.height=1;
      const id=3+i*3, contentId=id+1, imageId=id+2;
      object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+pw+' '+ph+'] /Resources << /XObject << /Im0 '+imageId+' 0 R >> >> /Contents '+contentId+' 0 R >>');
      const commands='q\n'+pw+' 0 0 '+ph+' 0 0 cm\n/Im0 Do\nQ\n';
      object(contentId,'<< /Length '+enc.encode(commands).length+' >>\nstream\n'+commands+'endstream');
      offsets[imageId]=length;append(imageId+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+Math.round(width*mm)+' /Height '+Math.round(height*mm)+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n');
      append(jpeg);append('\nendstream\nendobj\n');
      status('PDF 생성 중 · '+(i+1)+' / '+pages.length+'페이지');
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    const xref=length, count=offsets.length;
    append('xref\n0 '+count+'\n0000000000 65535 f \n');
    for(let i=1;i<count;i++)append(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
    append('trailer\n<< /Size '+count+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }
  async function saveWorkPdf(){
    if(!readyToGenerate||!boxes.length)return;
    const button=$('fpPdfWork');button.disabled=true;
    try{
      const folder=await choosePdfFolder();
      const blob=await workPdf();
      const stamp=new Date().toISOString().replace(/[-:.]/g,'');
      const base='계단표시면_작업지시서_'+stamp;
      if(folder){
        let name=base+'.pdf',suffix=0;
        for(;;){
          try{await folder.getFileHandle(name);name=base+'_'+(++suffix)+'.pdf'}
          catch(e){if(e.name==='NotFoundError')break;throw e}
        }
        const file=await folder.getFileHandle(name,{create:true}),stream=await file.createWritable();
        await stream.write(blob);await stream.close();
        status(pdfFolderName+' 폴더에 PDF 저장 완료 · '+name);
      }else{
        const url=URL.createObjectURL(blob),a=document.createElement('a');
        a.href=url;a.download=base+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
        status('PDF 다운로드 완료 · 폴더 직접 저장은 Chrome 또는 Edge에서 지원합니다.');
      }
    }catch(e){status(e.name==='AbortError'?'폴더 선택을 취소했습니다.':'PDF 저장 실패 · '+e.message)}
    finally{button.disabled=!readyToGenerate||!boxes.length}
  }
  function print(kind,ctx=currentContext()) {
    const {boxes,state}=ctx,siteFor=ctx.siteFor;
    const color=b=>colorFor(b,state),printPages=k=>pagesFor(k,boxes,siteFor);
    const frame=make('iframe');frame.style.cssText='position:fixed;width:1px;height:1px;left:-10000px;border:0';document.body.append(frame);
    const doc=frame.contentDocument;doc.open();doc.write('<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body></body></html>');doc.close();
    const style=doc.createElement('style');
    const work=kind==='work';
    style.textContent=`@page{size:A4 ${work?'landscape':'portrait'};margin:0}
      *{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
      html,body{margin:0;padding:0;font-family:"Malgun Gothic","맑은 고딕","Noto Sans CJK KR",sans-serif;color:#183653}
      .page{position:relative;width:${work?'297':'210'}mm;height:${work?'209.8':'296.8'}mm;break-after:page;overflow:hidden}
      .page:last-child{break-after:auto}
      .box{position:absolute;width:${work?'136.5':'93.5'}mm;height:${work?'190':'136.5'}mm;text-align:center}
      .box:nth-child(odd){left:9.5mm}
      .box:nth-child(even){right:9.5mm}
      .box:nth-child(-n+2){top:9mm}
      .box:nth-child(n+3){bottom:9mm}
      .site{height:${work?'12':'11'}mm;display:flex;align-items:center;justify-content:center;
        font-size:${work?'11':'9'}pt;font-weight:700;line-height:1.15;overflow-wrap:anywhere}
      .head,.total{color:white;font-weight:700;background:#24486a;display:flex;align-items:center;justify-content:center}
      .head{height:${work?'12':'9'}mm;font-size:${work?'18':'14'}pt}
      .dir{height:${work?'8':'7'}mm;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:${work?'14':'10'}pt}
      .lines{border-collapse:collapse;table-layout:fixed;width:100%;font-size:${work?'13':'10'}pt;font-weight:700}
      .lines th{background:#e3e9ef;height:${work?'7':'6'}mm}
      .lines td{height:${work?'7.05':'9.4'}mm}
      .lines td,.lines th{padding:0 0.5mm;line-height:1.05}
      .lines tbody tr:nth-child(odd){background:#e9eef2}
      .total{position:absolute;bottom:0;width:100%;height:${work?'9':'8'}mm;font-size:${work?'15':'11'}pt}
      `;
    doc.head.append(style);
    for(const boxesOnPage of printPages(kind)){
      const page=doc.createElement('section');page.className='page';
      for(const b of boxesOnPage){
        const box=doc.createElement('article');box.className='box';
        const site=doc.createElement('div');site.className='site';site.textContent=siteFor(b);box.append(site);
        const shade='#'+color(b.building);
        const head=doc.createElement('div');head.className='head';head.style.background=shade;head.textContent=b.building+'  |  '+b.id+'  |  '+b.qty+' EA';box.append(head);
        const dir=doc.createElement('div');dir.className='dir';dir.textContent=b.stairs+' / '+b.direction+(work?'':' / 총 '+boxes.length+'박스');box.append(dir);
        const table=doc.createElement('table');table.className='lines';
        const header=doc.createElement('tr'),leftUp=b.direction==='좌상우하';
        const headLabels=work?[leftUp?'좌측 ↑':'좌측 ↓',leftUp?'우측 ↓':'우측 ↑','체결 수량 (EA)']:
          [...(leftUp?['좌 ↑','우 ↓','EA']:['좌 ↓','우 ↑','EA']),...(leftUp?['좌 ↑','우 ↓','EA']:['좌 ↓','우 ↑','EA'])];
        for(const label of headLabels){
          const th=doc.createElement('th');th.textContent=label;header.append(th)
        }
        const thead=doc.createElement('thead');thead.append(header);table.append(thead);
        const tbody=doc.createElement('tbody');
        for(let n=0;n<(work?20:10);n++){
          const ls=work?[b.lines[n]]:[b.lines[n],b.lines[n+10]],tr=doc.createElement('tr');
          for(const l of ls)for(const v of [l?.left||'',l?.right||'',l?.qty??'']){const td=doc.createElement('td');td.textContent=v;tr.append(td)}
          tbody.append(tr);
        }
        table.append(tbody);box.append(table);
        const total=doc.createElement('div');total.className='total';total.style.background=shade;total.textContent='포장 합계  '+b.qty+' EA';box.append(total);
        page.append(box);
      }doc.body.append(page);
    }
    frame.contentWindow.focus();frame.contentWindow.print();setTimeout(()=>frame.remove(),60000);
  }
  window.gfsPackingOutput={
    async excel(record){
      const ctx=savedContext(record),X=await excel(),w=new X.Workbook();
      const count=addBoxWorksheets(w,ctx);
      const sheet=w.addWorksheet('등록 정보');
      sheet.columns=[22,55].map(width=>({width}));
      for(const row of [['현장명',record.site],['납기일',record.due],['담당자',record.contact],['연락처',record.phone],['총 수량 EA',record.total],['박스 수',ctx.boxes.length],['표시면 입고일',record.receivedDate||'미입력'],['유도등반 제작일',record.productionDate||'미정'],['저장 내역 버전',record.revision]])sheet.addRow(row);
      const buffer=await setWorkPrintAreas(await w.xlsx.writeBuffer(),count);
      download(buffer,'계단표시면_작업지시서_'+record.id+'_v'+record.revision+'.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    },
    async pdf(record){
      const blob=await workPdf(savedContext(record)),url=URL.createObjectURL(blob),a=make('a');
      a.href=url;a.download='계단표시면_작업지시서_'+record.id+'_v'+record.revision+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    },
    print(record,kind='work'){print(kind==='label'?'label':'work',savedContext(record))}
  };
  if($('fpPdfWork'))$('fpPdfWork').onclick=saveWorkPdf;
  $('fpPrintWork').onclick=()=>{if(readyToGenerate)print('work')};$('fpPrintLabel').onclick=()=>{if(readyToGenerate)print('label')};
})();
