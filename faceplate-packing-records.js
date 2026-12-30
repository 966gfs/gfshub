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
  function render(){
    const root=$('fpRecordList');if(!root)return;
    root.replaceChildren();
    if(!records.length){root.append(el('p','등록된 작업지시서 내역이 없습니다.','fp-record-empty'));return}
    for(const r of [...records].sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))){
      const boxes=Array.isArray(r.boxes)?r.boxes:[];
      const card=el('article',null,'fp-record-card');
      const heading=el('div',null,'fp-record-heading');
      heading.append(el('strong',r.site||'현장명 미입력'));
      if(r.archived)heading.append(el('span','삭제됨','fp-record-badge'));
      card.append(heading);
      const facts=el('dl',null,'fp-record-facts');
      function fact(label,value,cls=''){
        const item=el('div',null,'fp-record-fact'+(cls?' '+cls:''));
        item.append(el('dt',label),el('dd',value));facts.append(item);
      }
      fact('납기일',displayDate(r.due),'fp-record-due');
      const qty=Number(r.total);
      fact('총 수량',(Number.isFinite(qty)?qty.toLocaleString('ko-KR'):'—')+' EA');
      fact('박스 수',boxes.length.toLocaleString('ko-KR')+'박스');
      fact('담당자',r.contact||'미입력');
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
      if(r.filename)meta.append(el('span','원본 파일 · '+r.filename));
      if(meta.childNodes.length)card.append(meta);
      const actions=el('div',null,'fp-record-actions');
      if(!r.archived){
        const edit=el('button','수정 / 제작일정');edit.type='button';
        edit.onclick=()=>editRecord(r).catch(e=>message(e.message,true));actions.append(edit);
      }
      const toggle=el('button',r.archived?'삭제 취소':'삭제');toggle.type='button';
      toggle.className='fp-record-delete';
      toggle.onclick=()=>setArchived(r.id,!r.archived).catch(e=>message(e.message,true));
      actions.append(toggle);card.append(actions);root.append(card);
    }
  }
  async function localLoad(){
    const rows=await r35LocalRead();
    records=rows.filter(x=>x.type===localType).map(x=>({...x}));
    loaded=true;render();message('이 기기에 저장된 내역 · '+records.length+'건');
  }
  function connect(){
    if(!$('fpRecordList'))return;
    if(cloud()){
      if(mode==='cloud'&&unsubscribe)return;
      if(unsubscribe)unsubscribe();mode='cloud';loaded=false;records=[];render();
      message('공동 작업지시서 내역 조회 중...');
      unsubscribe=firestoreDb.collection(kind).onSnapshot({includeMetadataChanges:true},snap=>{
        if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
        records=snap.docs.map(d=>({...d.data(),id:d.id}));
        loaded=true;render();message('공동 내역 · '+records.length+'건');
      },err=>{unsubscribe=null;loaded=false;message('공동 내역 조회 실패 · '+err.message,true)});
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
      const total=boxes.reduce((n,b)=>n+b.qty,0);
      const id='fp_'+await digest([site,due,boxes.map(({siteLabel,...box})=>box)]);
      if(records.some(r=>r.id===id)){message('같은 작업지시서가 이미 등록되어 있습니다.');return false}
      const now=new Date().toISOString(),actor=window.gfsAuditActor?.();
      const record={id,site,due,contact:String(payload.contact||''),phone:String(payload.phone||''),
        filename:String(payload.filename||''),total,boxes,archived:false,revision:1,
        createdAt:now,updatedAt:now,actorName:actor?.name||'미기록'};
      if(new TextEncoder().encode(JSON.stringify(record)).length>850000)throw Error('내역이 너무 커서 한 번에 저장할 수 없습니다.');
      await persist(record,null,'등록');message('작업지시서 내역 등록 완료 · '+total+' EA / '+boxes.length+'박스');return true;
    }finally{busy=false}
  }
  async function editRecord(old){
    if(!window.gfsRequireOperator?.())return;
    const dialog=el('dialog');dialog.style.cssText='border:1px solid #c4d4e1;border-radius:12px;padding:20px;width:min(440px,92vw);color:#183653';
    const form=el('form');form.append(el('h3','작업지시서 수정 · 제작일정'));
    const fields={};
    for(const [key,label,type] of [['site','현장명','text'],['due','납기일','date'],['contact','담당자','text'],
      ['phone','연락처','text'],['receivedDate','표시면 입고일','date'],['productionDate','유도등반 제작일','date']]){
      const wrap=el('label',label);wrap.style.cssText='display:block;margin:10px 0';
      const input=el('input');input.type=type;input.value=old[key]||'';input.style.cssText='display:block;width:100%;border:1px solid #bacddd;border-radius:6px;padding:7px';
      if(key==='site'||key==='due')input.required=true;
      fields[key]=input;wrap.append(input);form.append(wrap);
    }
    const error=el('p');error.style.color='#a63522';form.append(error);
    const save=el('button','저장');save.type='submit';
    const cancel=el('button','취소');cancel.type='button';cancel.onclick=()=>dialog.close();
    form.append(save,cancel);dialog.append(form);document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;
      const values=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value.trim()]));
      if(values.receivedDate&&values.productionDate&&values.productionDate<values.receivedDate){
        error.textContent='제작일은 표시면 입고일 이후로 선택해주세요.';return;
      }
      busy=true;save.disabled=true;
      try{
        const {key,type,...base}=old;
        const next={...base,...values,revision:(old.revision||0)+1,updatedAt:new Date().toISOString()};
        await persist(next,old,'수정');message('작업지시서 및 제작일정을 저장했습니다.');dialog.close();
      }catch(err){error.textContent='저장 실패 · '+err.message}
      finally{busy=false;save.disabled=false}
    };
    dialog.showModal();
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
  window.gfsPackingRecords={connect,register};
  document.addEventListener('DOMContentLoaded',connect);
})();
