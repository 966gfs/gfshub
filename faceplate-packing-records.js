/* Dedicated records for the faceplate work-order screen. */
(function () {
  'use strict';
  const kind='faceplate_packing_requests', localType='faceplate_packing_request';
  let records=[], unsubscribe=null, mode='', busy=false, loaded=false;
  const $=id=>document.getElementById(id);
  const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
  const message=(text,error=false)=>{
    const n=$('fpRecordStatus');if(n){n.textContent=text;n.style.color=error?'#a63522':'#31516e'}
  };
  const cloud=()=>typeof r38Cloud==='function'&&r38Cloud();
  const configured=()=>typeof getEffectiveFirebaseConfig==='function'&&!!getEffectiveFirebaseConfig();
  function displayDate(value,fallback='미입력'){
    const s=String(value||'').trim();if(!s)return fallback;
    const m=s.match(/^(\d{4}|\d{2})[.\/-](\d{1,2})[.\/-](\d{1,2})(?:$|T|\s)/);
    if(!m)return s;
    const year=m[1].length===2?'20'+m[1]:m[1];
    return year+'.'+m[2].padStart(2,'0')+'.'+m[3].padStart(2,'0');
  }
  let searchTerm='',yearFilter='',monthFilter='',selectedId='',page=0;
  const pageSize=10;
  function recordStyles(){
    if($('fpRecordUiStyles'))return;
    const style=el('style');style.id='fpRecordUiStyles';style.textContent=`
      #viewPacking .fp-record-tools{display:flex;align-items:end;gap:10px;flex-wrap:wrap;margin:12px 0;padding:12px;background:#f3f7fb;border:1px solid #d5e1eb;border-radius:10px}
      #viewPacking .fp-record-tools label{display:grid;gap:4px;font-size:13px;font-weight:600;color:#34536b}
      #viewPacking .fp-record-tools .fp-record-search{flex:1 1 180px}
      #viewPacking .fp-record-tools :is(input,select){min-height:40px;box-sizing:border-box}
      #viewPacking .fp-record-tools .fp-record-count{font-size:13px;color:#52677b;align-self:center}
      #viewPacking .fp-record-state{font-size:12px;font-weight:700;border-radius:20px;padding:3px 9px;background:#fff2d9;color:#79500b}
      #viewPacking .fp-record-state.is-ready{background:#e4f4e9;color:#21603b}
      #viewPacking .fp-record-state.is-archived{background:#edf0f3;color:#536476}
      #viewPacking .fp-record-actions .fp-record-schedule-action{background:#24486a;color:white;border-color:#24486a}
      #viewPacking .fp-record-meta{font-size:12px;color:#596d80}
      #viewPacking .fp-steps button[aria-pressed=true]{box-shadow:inset 0 -3px #91b7d3}
      #viewPacking .fp-steps button:focus-visible,#viewPacking .fp-record-actions button:focus-visible{outline:2px solid #3986b6;outline-offset:2px}
      #viewPacking .fp-inline-facts{display:flex;align-items:baseline;flex-wrap:wrap;gap:5px 14px;margin:9px 0;font-size:14px;color:#34536b}
      #viewPacking .fp-inline-facts span{white-space:normal;overflow-wrap:anywhere}
      #viewPacking .fp-inline-facts b{color:#183653}
      #viewPacking .fp-record-more{margin:0;position:relative;font-size:13px;color:#52677b}
      #viewPacking .fp-record-more summary{cursor:pointer;border:1px solid #c4d4e1;border-radius:7px;padding:7px 11px;list-style:none;color:#34536b;background:#fff}
      #viewPacking .fp-record-more summary::-webkit-details-marker{display:none}
      #viewPacking .fp-record-more[open] summary{background:#e7f1f8}
      #viewPacking .fp-record-more-body{display:grid;gap:6px;margin-top:7px;padding:9px;border:1px solid #d5e1eb;border-radius:8px;overflow-wrap:anywhere}
      #viewPacking .fp-record-more-body .fp-record-meta{display:grid;gap:3px;margin:0}
      #viewPacking .fp-record-action-row{display:flex;align-items:flex-start;flex-wrap:wrap;gap:7px;margin-top:10px}
      @media(max-width:600px){#viewPacking .fp-record-tools label{flex:1 1 100%}#viewPacking .fp-record-tools :is(input,select){width:100%}}
    `;document.head.append(style);
  }
  function ensureRecordTools(root){
    recordStyles();
    let bar=$('fpRecordTools');if(bar)return bar;
    bar=el('div',null,'fp-record-tools');bar.id='fpRecordTools';
    const searchLabel=el('label','현장명 검색','fp-record-search'),search=el('input');
    search.type='search';search.placeholder='현장명 입력';search.value=searchTerm;
    search.addEventListener('input',()=>{searchTerm=search.value.trim().toLocaleLowerCase('ko-KR');page=0;render()});
    searchLabel.append(search);
    const yearLabel=el('label','등록 연도'),year=el('select');year.id='fpRecordYear';
    const monthLabel=el('label','등록 월'),month=el('select');month.id='fpRecordMonth';
    const allMonths=el('option','전체 월');allMonths.value='';month.append(allMonths);
    for(let m=1;m<=12;m++){const option=el('option',m+'월');option.value=String(m).padStart(2,'0');month.append(option)}
    month.value=monthFilter;month.addEventListener('change',()=>{monthFilter=month.value;page=0;render()});
    year.addEventListener('change',()=>{yearFilter=year.value;page=0;render()});
    yearLabel.append(year);monthLabel.append(month);
    const count=el('span',null,'fp-record-count');count.id='fpRecordCount';count.setAttribute('aria-live','polite');
    bar.append(searchLabel,yearLabel,monthLabel,count);root.before(bar);return bar;
  }
  const registrationCalendar=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit'});
  function registeredParts(value){
    const d=new Date(value||'');
    if(Number.isNaN(d.getTime()))return {year:'',month:'',time:0};
    const parts=Object.fromEntries(registrationCalendar.formatToParts(d).map(p=>[p.type,p.value]));
    return {year:parts.year,month:parts.month,time:d.getTime()};
  }
  function refreshYears(){
    const year=$('fpRecordYear');if(!year)return;
    const years=[...new Set(records.map(r=>registeredParts(r.createdAt).year).filter(Boolean))].sort((a,b)=>b.localeCompare(a));
    if(yearFilter&&!years.includes(yearFilter))years.push(yearFilter);
    const key=years.join(',');
    if(year.dataset.years!==key){
      const all=el('option','전체 연도');all.value='';year.replaceChildren(all);
      for(const y of years){const o=el('option',y+'년');o.value=y;year.append(o)}
      year.dataset.years=key;
    }
    year.value=yearFilter;
  }
  function resetFilters(){
    searchTerm='';yearFilter='';monthFilter='';page=0;
    const search=$('fpRecordTools')?.querySelector('input[type=search]');
    if(search)search.value='';
    if($('fpRecordYear'))$('fpRecordYear').value='';
    if($('fpRecordMonth'))$('fpRecordMonth').value='';
  }
  function render(){
    window.gfsHomeDashboard?.queue();
    const root=$('fpRecordList');if(!root)return;
    ensureRecordTools(root);
    root.replaceChildren();
    refreshYears();
    const dated=records.map(r=>({record:r,date:registeredParts(r.createdAt)}));
    const visible=dated.filter(({record:r,date})=>
      String(r.site||'').toLocaleLowerCase('ko-KR').includes(searchTerm)&&
        (!yearFilter||date.year===yearFilter)&&(!monthFilter||date.month===monthFilter)
    ).sort((a,b)=>b.date.time-a.date.time).map(x=>x.record);
    $('fpRecordCount').textContent=visible.length+'건 / 전체 '+records.length+'건';
    if(!visible.length){root.append(el('p',searchTerm||yearFilter||monthFilter?'조건에 맞는 작업지시서가 없습니다.':'등록된 작업지시서 내역이 없습니다.','fp-record-empty'));return}
    if(!visible.some(r=>r.id===selectedId))selectedId=visible[0].id;
    page=Math.max(0,Math.min(page,Math.ceil(visible.length/pageSize)-1));
    if(selectedId){const selectedIndex=visible.findIndex(r=>r.id===selectedId);if(selectedIndex>=0&&!(selectedIndex>=page*pageSize&&selectedIndex<(page+1)*pageSize))page=Math.floor(selectedIndex/pageSize)}
    const picker=el('div',null,'fp-record-picker');
    picker.setAttribute('aria-label','작업지시서 선택');
    for(const r of visible.slice(page*pageSize,(page+1)*pageSize)){
      const b=el('button',null,'fp-record-choice');b.type='button';
      b.setAttribute('aria-pressed',String(r.id===selectedId));
      b.append(el('strong',r.site||'현장명 미입력'));
      const qty=Number(r.total),count=Array.isArray(r.boxes)?r.boxes.length:0;
      b.append(el('span','납기 '+displayDate(r.due)+' · '+(Number.isFinite(qty)?qty.toLocaleString('ko-KR'):'—')+' EA · '+count+'박스'+(r.archived?' · 삭제됨':'')));
      b.onclick=()=>{selectedId=r.id;render();const chosen=[...root.querySelectorAll('.fp-record-choice')].find(n=>n.getAttribute('aria-pressed')==='true');chosen?.focus({preventScroll:true})};
      picker.append(b);
    }
    root.append(picker);
    if(visible.length>pageSize){
      const paging=el('div',null,'fp-record-pagination');
      const prev=el('button','이전'),next=el('button','다음');prev.type=next.type='button';
      prev.disabled=page===0;next.disabled=(page+1)*pageSize>=visible.length;
      prev.onclick=()=>{page--;selectedId=visible[page*pageSize].id;render()};next.onclick=()=>{page++;selectedId=visible[page*pageSize].id;render()};
      paging.append(prev,el('span',(page+1)+' / '+Math.ceil(visible.length/pageSize)),next);root.append(paging);
    }
    const r=visible.find(item=>item.id===selectedId);
    {
      const boxes=Array.isArray(r.boxes)?r.boxes:[];
      const card=el('article',null,'fp-record-card');card.dataset.packingId=r.id;
      card.classList.add('fp-selected-record');
      const facts=el('div',null,'fp-inline-facts');
      function fact(label,value){
        const item=el('span');item.append(el('span',label+' '),el('b',value));facts.append(item);
      }
      fact('납기',displayDate(r.due));
      const qty=Number(r.total);
      fact('수량',(Number.isFinite(qty)?qty.toLocaleString('ko-KR'):'—')+' EA');
      fact('박스',boxes.length.toLocaleString('ko-KR')+'박스');
      fact('담당',r.contact||'미입력');
      if(r.archived)facts.append(el('span','삭제됨','fp-record-state is-archived'));
      else {
        const state=el('span',!r.receivedDate?'입고일 미입력':!r.productionDate?'제작일 미정':'일정 등록','fp-record-state');
        if(r.receivedDate&&r.productionDate)state.classList.add('is-ready');
        facts.append(state);
      }
      card.append(facts);
      const schedule=el('div',null,'fp-record-schedule');
      function scheduleItem(label,value,empty){
        const item=el('span',null,'fp-record-schedule-item');
        item.append(el('span',label,'fp-record-schedule-label'),
          el('b',displayDate(value,empty),'fp-record-schedule-value'));
        if(!value)item.classList.add('is-empty');
        schedule.append(item);
      }
      scheduleItem('표시면 입고일',r.receivedDate,'미입력');
      scheduleItem('유도등반 제작일',r.productionDate,'미정');
      card.append(schedule);
      const detail=el('details',null,'fp-record-detail');
      detail.append(el('summary','박스별 내역 보기 · '+boxes.length+'박스'));
      let built=false;
      detail.addEventListener('toggle',()=>{
        if(!detail.open||built)return;built=true;
        for(const box of boxes){
          const line=el('div',null,'fp-record-box');
          line.append(el('strong',box.id+' · '+box.building+' · '+box.stairs+' · '+box.direction+' · '+box.qty+' EA'));
          if(box.siteLabel)line.append(el('p',box.siteLabel));
          const table=el('table'),head=el('tr');
          for(const name of ['좌측 층수','우측 층수','수량 EA'])head.append(el('th',name));
          table.append(head);
          for(const l of box.lines||[]){const tr=el('tr');for(const v of [l.left,l.right,l.qty])tr.append(el('td',v));table.append(tr)}
          line.append(table);detail.append(line);
        }
      });
      card.append(detail);
      const meta=el('div',null,'fp-record-meta');
      const created=new Date(r.createdAt);
      if(!Number.isNaN(created.getTime()))meta.append(el('span','등록 '+created.toLocaleString('ko-KR')));
      meta.append(el('span','등록자 · '+(r.createdByName||r.actorName||'미기록')));
      if(r.updatedByName){const d=new Date(r.updatedAt);meta.append(el('span','최종 수정 · '+r.updatedByName+(!Number.isNaN(d.getTime())?' · '+d.toLocaleString('ko-KR'):'')))}
      if(r.filename)meta.append(el('span','원본 파일 · '+r.filename));
      const actions=el('div',null,'fp-record-actions fp-record-action-row');
      if(!r.archived){const output=el('button','다시 출력');output.type='button';output.onclick=()=>openOutput(r);actions.append(output)}
      if(!r.archived){
        const schedule=el('button',r.receivedDate&&r.productionDate?'제작일정 수정':'제작일정 입력','fp-record-schedule-action');schedule.type='button';
        schedule.onclick=()=>editRecord(r,'schedule').catch(e=>message(e.message,true));
        const edit=el('button','정보 수정');edit.type='button';
        edit.onclick=()=>editRecord(r,'info').catch(e=>message(e.message,true));actions.append(schedule,edit);
      }
      const toggle=el('button',r.archived?'삭제 취소':'삭제');toggle.type='button';
      toggle.className='fp-record-delete';
      toggle.onclick=()=>setArchived(r.id,!r.archived).catch(e=>message(e.message,true));
      const more=el('details',null,'fp-record-more');
      const summary=el('summary','⋯ 더보기');more.append(summary);
      const moreBody=el('div',null,'fp-record-more-body');
      if(meta.childNodes.length)moreBody.append(meta);
      moreBody.append(toggle);more.append(moreBody);
      actions.append(more);card.append(actions);root.append(card);
    }
  }
  async function localLoad(){
    const rows=await r35LocalRead();
    records=rows.filter(x=>x.type===localType).map(x=>({...x}));
    loaded=true;render();message('이 기기에 저장된 내역 · '+records.length+'건');
  }
  function connect(force=false){
    if(!$('fpRecordList'))return;
    if(cloud()){
      if(mode==='cloud'&&unsubscribe&&!force)return;
      if(unsubscribe)unsubscribe();mode='cloud';loaded=false;records=[];render();
      message('공동 작업지시서 내역 조회 중...');
      unsubscribe=firestoreDb.collection(kind).onSnapshot({includeMetadataChanges:true},snap=>{
        if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
        records=snap.docs.map(d=>({...d.data(),id:d.id}));
        loaded=true;render();message('공동 내역 · '+records.length+'건');
      },err=>{unsubscribe=null;loaded=false;records=[];window.gfsHomeDashboard?.queue();message('공동 내역 조회 실패 · '+err.message,true)});
    }else if(configured()){
      message('서버 연결 후 공동 내역을 조회합니다.');
    }else if(mode!=='local'||!loaded){
      mode='local';localLoad().catch(e=>message('기기 내역 조회 실패 · '+e.message,true));
    }
  }
  async function digest(value){
    if(!globalThis.crypto?.subtle)throw Error('보안 연결에서 등록해주세요.');
    const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
    return [...new Uint8Array(buf)].map(n=>n.toString(16).padStart(2,'0')).join('');
  }
  function history(action,r){
    const actor=window.gfsAuditActor?.();
    return {key:r35Key(),type:'history',menu:'표시면 작업지시서 생성',action,
      detail:r.site+' · '+r.total+' EA · '+r.boxes.length+'박스',
      time:new Date().toISOString(),actorName:actor?.name||'미기록',actorUid:actor?.uid||''};
  }
  async function persist(record,previous,action){
    if(!window.gfsRequireOperator?.())throw Error('승인된 운영자로 로그인해주세요.');
    if(!loaded)throw Error('내역 조회가 완료된 후 다시 시도해주세요.');
    const actor=window.gfsAuditActor?.();
    record={...record,
      createdByUid:previous?(previous.createdByUid||''):(actor?.uid||''),
      createdByName:previous?(previous.createdByName||previous.actorName||'미기록'):(actor?.name||'미기록'),
      updatedByUid:actor?.uid||'',updatedByName:actor?.name||'미기록'};
    const audit=history(action,record);
    if(cloud()){
      await firestoreDb.runTransaction(async tx=>{
        const ref=firestoreDb.collection(kind).doc(record.id),snap=await tx.get(ref);
        const current=snap.exists?snap.data():null;
        if((previous&&(!current||current.revision!==previous.revision))||(!previous&&current))
          throw Error('이미 등록되었거나 다른 운영자가 변경한 내역입니다. 목록을 새로 확인해주세요.');
        const serverTime=firebase.firestore.FieldValue.serverTimestamp();
        tx.set(ref,record);tx.set(firestoreDb.collection('gfs_audit').doc(audit.key),{...audit,serverTime});
      });
      // The transaction has committed. A later read failure must not imply
      // that the registration failed or encourage a duplicate retry.
      upsert(record);
    }else{
      if(configured()||mode!=='local')throw Error('서버 연결을 확인해주세요.');
      await r35LocalPut({...record,key:'packing:'+record.id,type:localType},audit);
      upsert(record);
    }
    render();
  }
  function upsert(r){records=[r,...records.filter(x=>x.id!==r.id)]}
  function canonicalBoxes(items){
    return (items||[]).map(b=>({
      id:String(b.id||''),building:String(b.building||''),stairs:String(b.stairs||''),
      direction:String(b.direction||''),qty:b.qty,
      lines:(b.lines||[]).map(l=>({left:String(l.left||''),right:String(l.right||''),qty:l.qty}))
    }));
  }
  function currentFingerprintValue(site,due,items){
    return JSON.stringify([String(site||'').trim(),String(due||'').trim(),canonicalBoxes(items)]);
  }
  async function register(payload){
    if(busy)throw Error('등록 중입니다. 잠시 후 확인해주세요.');
    if(!window.gfsRequireOperator?.())throw Error('승인된 운영자로 로그인해주세요.');
    if(!loaded){connect();throw Error('내역 조회가 완료된 후 다시 시도해주세요.');}
    busy=true;
    try{
      const site=String(payload.site||'').trim(),due=String(payload.due||'').trim();
      const boxes=(payload.boxes||[]).map(b=>({
        id:String(b.id||''),building:String(b.building||''),stairs:String(b.stairs||''),
        direction:String(b.direction||''),qty:b.qty,...(b.siteLabel?{siteLabel:String(b.siteLabel).trim()}:{}),
        lines:(b.lines||[]).map(l=>({left:String(l.left||''),right:String(l.right||''),qty:l.qty}))
      }));
      if(!site||!due||!boxes.length||new Set(boxes.map(b=>b.id)).size!==boxes.length||
        boxes.some(b=>!b.id||!b.building||!b.stairs||!['좌상우하','좌하우상'].includes(b.direction)||
          !Number.isSafeInteger(b.qty)||b.qty<1||b.qty>20||
          b.lines.some(l=>!l.left||!l.right||!Number.isSafeInteger(l.qty)||l.qty<1)||
          b.lines.reduce((n,l)=>n+l.qty,0)!==b.qty))throw Error('현장·납기·박스 수량을 확인해주세요.');
      if(!window.GfsFaceplatePacking?.validDue(due))throw Error('납기일을 확인해주세요.');
      const total=boxes.reduce((n,b)=>n+b.qty,0);
      const id='fp_'+await digest([site,due,boxes.map(({siteLabel,...box})=>box)]);
      const fingerprint=currentFingerprintValue(site,due,boxes);
      const duplicate=records.find(r=>r.id===id||currentFingerprintValue(r.site,r.due,r.boxes)===fingerprint);
      if(duplicate)return {status:duplicate.archived?'archived':'duplicate',id:duplicate.id};
      const now=new Date().toISOString(),actor=window.gfsAuditActor?.();
      const record={id,site,due,contact:String(payload.contact||''),phone:String(payload.phone||''),
        filename:String(payload.filename||''),total,boxes,archived:false,revision:1,
        createdAt:now,updatedAt:now,actorName:actor?.name||'미기록'};
      if(new TextEncoder().encode(JSON.stringify(record)).length>850000)throw Error('내역이 너무 커서 한 번에 저장할 수 없습니다.');
      await persist(record,null,'등록');resetFilters();selectedId=id;render();message('작업지시서 내역 등록 완료 · '+total+' EA / '+boxes.length+'박스');return {status:'saved',id};
    }finally{busy=false}
  }
  function ensureEditStyles(){
    if($('fpEditStyles'))return;
    const style=el('style');style.id='fpEditStyles';
    style.textContent=`
      .fp-edit-dialog{box-sizing:border-box;width:min(600px,calc(100vw - 28px));max-width:none;max-height:calc(100dvh - 32px);margin:auto;padding:0;border:1px solid #c6d5e2;border-radius:16px;background:#fff;color:#183653;box-shadow:0 18px 60px #142c4340;font:400 15px/1.45 "Malgun Gothic",system-ui,sans-serif;overflow:auto}
      .fp-edit-dialog::backdrop{background:#142c4366}
      .fp-edit-dialog *{box-sizing:border-box}
      .fp-edit-dialog .fp-edit-head{padding:20px 22px 16px;background:#f0f5fa;border-bottom:1px solid #d8e3ec}
      .fp-edit-dialog h3,.fp-edit-dialog h4,.fp-edit-dialog p{margin:0}
      .fp-edit-dialog h3{font-size:21px;font-weight:700;color:#173b58}
      .fp-edit-dialog .fp-edit-head p{font-size:13px;color:#4b6478;margin-top:5px}
      .fp-edit-dialog .fp-edit-body{padding:18px 22px;display:grid;gap:18px}
      .fp-edit-dialog .fp-edit-section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 14px;min-width:0}
      .fp-edit-dialog h4{grid-column:1/-1;font-size:15px;font-weight:700;color:#20577c;border-bottom:1px solid #e0e8ef;padding-bottom:6px}
      .fp-edit-dialog .fp-edit-field{display:flex;flex-direction:column;gap:5px;min-width:0;margin:0;font-size:14px;font-weight:600;color:#29485f}
      .fp-edit-dialog .fp-edit-wide{grid-column:1/-1}
      .fp-edit-dialog input{width:100%;min-width:0;min-height:42px;border:1px solid #b9cddd;border-radius:8px;padding:8px 10px;background:#fff;color:#183653;font:400 15px/1.4 "Malgun Gothic",system-ui,sans-serif}
      .fp-edit-dialog input:focus{outline:2px solid #3986b6;outline-offset:1px}
      .fp-edit-dialog .fp-edit-error{color:#a63522;font-size:14px;overflow-wrap:anywhere}
      .fp-edit-dialog .fp-edit-error:empty{display:none}
      .fp-edit-dialog .fp-edit-actions{display:flex;justify-content:flex-end;align-items:center;gap:12px;padding:14px 22px;border-top:1px solid #d8e3ec;background:#f8fafc}
      .fp-edit-dialog .fp-edit-actions button{min-width:88px;min-height:42px;padding:8px 16px;border:1px solid #b9cddd;border-radius:8px;font:600 15px/1.3 "Malgun Gothic",system-ui,sans-serif;cursor:pointer}
      .fp-edit-dialog .fp-edit-actions .fp-edit-cancel{background:white;color:#29485f}
      .fp-edit-dialog .fp-edit-actions .fp-edit-save{background:#20577c;border-color:#20577c;color:white}
      .fp-edit-dialog .fp-edit-actions button:disabled{opacity:.65;cursor:wait}
      .fp-output-dialog .fp-output-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
      .fp-output-dialog .fp-output-actions button{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;min-height:68px;padding:12px 14px;border:1px solid #a9c5d8;border-radius:10px;background:#f0f6fb;color:#194568;text-align:left;cursor:pointer}
      .fp-output-dialog .fp-output-actions button strong{font-size:15px;line-height:1.35}
      .fp-output-dialog .fp-output-actions button small{font-size:12px;line-height:1.35;color:#49657b}
      .fp-output-dialog .fp-output-actions button:hover{background:#dfeef8;border-color:#39799f}
      .fp-output-dialog .fp-output-actions button:focus-visible{outline:2px solid #2876a5;outline-offset:2px}
      .fp-output-dialog .fp-output-actions button:disabled{opacity:.6;cursor:wait}
      @media(max-width:480px){.fp-output-dialog .fp-output-actions{grid-template-columns:minmax(0,1fr)}.fp-edit-dialog .fp-edit-section{grid-template-columns:minmax(0,1fr)}.fp-edit-dialog .fp-edit-head,.fp-edit-dialog .fp-edit-body,.fp-edit-dialog .fp-edit-actions{padding-left:16px;padding-right:16px}}
    `;
    document.head.append(style);
  }
  async function editRecord(old,mode='all'){
    if(!window.gfsRequireOperator?.())return;
    ensureEditStyles();
    const dialog=el('dialog',null,'fp-edit-dialog');
    dialog.setAttribute('aria-labelledby','fpEditTitle');
    const form=el('form');
    const head=el('header',null,'fp-edit-head');
    const title=el('h3',mode==='schedule'?'제작일정 입력·수정':mode==='info'?'작업지시서 정보 수정':'작업지시서 수정 · 제작일정');title.id='fpEditTitle';
    head.append(title,el('p',mode==='schedule'?old.site||'현장 일정을 입력하세요.':mode==='info'?'현장 및 납품 정보를 확인하고 저장하세요.':'현장 정보와 입고·제작 일정을 확인하고 저장하세요.'));
    const body=el('div',null,'fp-edit-body'),fields={};
    const groups=[
      ['현장 및 납품 정보',[['site','현장명','text'],['due','납기일','date'],['contact','담당자','text'],['phone','연락처','tel']]],
      ['입고 및 제작 일정',[['receivedDate','표시면 입고일','date'],['productionDate','유도등반 제작일','date']]]
    ];
    for(const [heading,items] of groups){
      if(mode==='schedule'&&heading==='현장 및 납품 정보'||mode==='info'&&heading==='입고 및 제작 일정')continue;
      const section=el('section',null,'fp-edit-section');section.append(el('h4',heading));
      for(const [key,label,type] of items){
        const wrap=el('label',label,'fp-edit-field'+(key==='site'?' fp-edit-wide':''));
        const input=el('input');input.type=key==='due'&&old[key]==='긴급'?'text':type;input.value=old[key]||'';
        if(key==='site'||key==='due')input.required=true;
        fields[key]=input;wrap.append(input);section.append(wrap);
      }
      body.append(section);
    }
    const error=el('p',null,'fp-edit-error');error.setAttribute('role','alert');body.append(error);
    const actions=el('footer',null,'fp-edit-actions');
    const cancel=el('button','취소','fp-edit-cancel');cancel.type='button';cancel.onclick=()=>dialog.close();
    const save=el('button','변경사항 저장','fp-edit-save');save.type='submit';
    actions.append(cancel,save);form.append(head,body,actions);dialog.append(form);document.body.append(dialog);
    let saving=false;
    dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;
      error.textContent='';
      const values=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value.trim()]));
      if('due' in values&&!window.GfsFaceplatePacking?.validDue(values.due)){
        error.textContent='실제 납기일 또는 긴급을 입력해주세요.';fields.due.focus();return;
      }
      if(values.receivedDate&&values.productionDate&&values.productionDate<values.receivedDate){
        error.textContent='제작일은 표시면 입고일 이후로 선택해주세요.';fields.productionDate.focus();return;
      }
      busy=true;saving=true;save.disabled=true;cancel.disabled=true;save.textContent='저장 중…';
      try{
        const {key,type,...base}=old;
        const next={...base,...values,revision:(old.revision||0)+1,updatedAt:new Date().toISOString()};
        await persist(next,old,'수정');message('작업지시서 및 제작일정을 저장했습니다.');dialog.close();
      }catch(err){error.textContent='저장 실패 · '+err.message}
      finally{busy=false;saving=false;save.disabled=false;cancel.disabled=false;save.textContent='변경사항 저장'}
    };
    dialog.showModal();(fields.site||fields.receivedDate)?.focus();
  }
  function openOutput(record){
    ensureEditStyles();
    const snapshot=structuredClone(record),dialog=el('dialog',null,'fp-edit-dialog fp-output-dialog');
    dialog.setAttribute('aria-label','작업지시서 다시 출력');
    const head=el('header',null,'fp-edit-head');
    head.append(el('h3','작업지시서 다시 출력'),el('p',snapshot.site+' · 납기 '+displayDate(snapshot.due)+' · '+snapshot.total+' EA · 버전 '+snapshot.revision));
    const body=el('div',null,'fp-edit-body');
    body.append(el('p','선택한 저장 내역으로 출력합니다. 현재 진행 중인 엑셀 작업은 유지됩니다.'));
    const actions=el('div',null,'fp-output-actions'),error=el('p',null,'fp-edit-error');error.setAttribute('role','alert');
    let running=false;
    for(const [label,description,action] of [
      ['엑셀 다운로드','작업지시서·박스라벨 파일',()=>window.gfsPackingOutput.excel(snapshot)],
      ['PDF 다운로드','작업지시서 PDF 파일',()=>window.gfsPackingOutput.pdf(snapshot)],
      ['작업지시서 인쇄','가로 A4 · 2분할',()=>window.gfsPackingOutput.print(snapshot,'work')],
      ['박스라벨 인쇄','세로 A4 · 4분할',()=>window.gfsPackingOutput.print(snapshot,'label')]
    ]){
      const button=el('button');button.type='button';
      button.append(el('strong',label),el('small',description));
      button.onclick=async()=>{
        if(running)return;

        if(!window.gfsPackingOutput){error.textContent='출력 기능을 불러오지 못했습니다. 새로고침해주세요.';return}
        running=true;error.textContent='';button.disabled=true;
        try{
          const latest=cloud()?(await firestoreDb.collection(kind).doc(snapshot.id).get({source:'server'})):null;
          const current=latest?(latest.exists?latest.data():null):records.find(r=>r.id===snapshot.id);
          if(!current||current.archived||current.revision!==snapshot.revision)throw Error('내역이 변경되었습니다. 창을 닫고 최신 내역을 다시 선택해주세요.');
          await action();
        }catch(e){error.textContent='출력 실패 · '+e.message}
        finally{running=false;button.disabled=false}
      };
      actions.append(button);
    }
    body.append(actions,error);
    const footer=el('footer',null,'fp-edit-actions'),close=el('button','닫기','fp-edit-cancel');close.type='button';close.onclick=()=>{if(!running)dialog.close()};footer.append(close);
    dialog.append(head,body,footer);document.body.append(dialog);
    dialog.addEventListener('cancel',e=>{if(running)e.preventDefault()});
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
  }
  async function setArchived(id,archived){
    if(busy)throw Error('저장 중입니다.');
    if(!window.gfsRequireOperator?.())return;
    const old=records.find(r=>r.id===id);if(!old)return;
    if(!confirm(archived?'작업지시서를 삭제 목록으로 이동할까요? 복구할 수 있습니다.':'삭제한 작업지시서를 복구할까요?'))return;
    busy=true;
    try{
      const {key,type,...base}=old;
      const next={...base,archived,revision:(old.revision||0)+1,updatedAt:new Date().toISOString()};
      await persist(next,old,archived?'삭제':'복구');message(archived?'삭제 목록으로 이동했습니다.':'복구했습니다.');
    }finally{busy=false}
  }
  function homePlan(){
    if(!loaded||!window.gfsAuditActor?.())return [];
    return records.filter(r=>!r.archived&&/^\d{4}-\d{2}-\d{2}$/.test(String(r.productionDate||''))&&
      Number.isSafeInteger(r.total)&&r.total>0).map(r=>({id:r.id,site:r.site||'현장명 미입력',
        date:r.productionDate,qty:r.total,due:r.due,boxes:Array.isArray(r.boxes)?r.boxes.length:0}));
  }
  function showRecord(id){
    if(!window.gfsAuditActor?.())return;
    window.switchTab?.('packing');$('fpTab1')?.click();
    resetFilters();selectedId=id;render();
    const card=[...document.querySelectorAll('[data-packing-id]')].find(n=>n.dataset.packingId===id);
    card?.scrollIntoView({behavior:'smooth',block:'center'});
  }
  window.gfsPackingRecords={connect,register,homePlan,showRecord};
  document.addEventListener('DOMContentLoaded',connect);
})();




