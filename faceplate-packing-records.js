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
  function render(){
    const root=$('fpRecordList');if(!root)return;
    root.replaceChildren();
    if(!records.length){root.append(el('p','등록된 작업지시서 내역이 없습니다.'));return}
    for(const r of [...records].sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))){
      const card=el('article',null,'fp-record-card');
      const title=el('strong',r.site+(r.archived?' · 보관됨':''));card.append(title);
      card.append(el('p',r.due+' · '+r.total+' EA · '+r.boxes.length+'박스'+(r.contact?' · '+r.contact:'')));
      card.append(el('small','등록 '+new Date(r.createdAt).toLocaleString('ko-KR')+(r.filename?' · '+r.filename:'')));
      const detail=el('details'),summary=el('summary','박스별 내역 보기');detail.append(summary);
      let built=false;
      detail.addEventListener('toggle',()=>{
        if(!detail.open||built)return;built=true;
        for(const box of r.boxes){
          const line=el('div',null,'fp-record-box');
          line.append(el('strong',box.id+' · '+box.building+' · '+box.stairs+' · '+box.direction+' · '+box.qty+' EA'));
          const table=el('table'),head=el('tr');
          for(const name of ['좌측 층수','우측 층수','수량 EA'])head.append(el('th',name));
          table.append(head);
          for(const l of box.lines){const tr=el('tr');for(const v of [l.left,l.right,l.qty])tr.append(el('td',v));table.append(tr)}
          line.append(table);detail.append(line);
        }
      });
      card.append(detail);
      const toggle=el('button',r.archived?'보관 해제':'보관');toggle.type='button';
      toggle.onclick=()=>setArchived(r.id,!r.archived).catch(e=>message(e.message,true));
      card.append(toggle);root.append(card);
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
        direction:String(b.direction||''),qty:b.qty,
        lines:(b.lines||[]).map(l=>({left:String(l.left||''),right:String(l.right||''),qty:l.qty}))
      }));
      if(!site||!due||!boxes.length||new Set(boxes.map(b=>b.id)).size!==boxes.length||
        boxes.some(b=>!b.id||!b.building||!b.stairs||!['좌상우하','좌하우상'].includes(b.direction)||
          !Number.isSafeInteger(b.qty)||b.qty<1||b.qty>20||
          b.lines.some(l=>!l.left||!l.right||!Number.isSafeInteger(l.qty)||l.qty<1)||
          b.lines.reduce((n,l)=>n+l.qty,0)!==b.qty))throw Error('현장·납기·박스 수량을 확인해주세요.');
      const total=boxes.reduce((n,b)=>n+b.qty,0);
      const id='fp_'+await digest([site,due,boxes]);
      if(records.some(r=>r.id===id)){message('같은 작업지시서가 이미 등록되어 있습니다.');return false}
      const now=new Date().toISOString(),actor=window.gfsAuditActor?.();
      const record={id,site,due,contact:String(payload.contact||''),phone:String(payload.phone||''),
        filename:String(payload.filename||''),total,boxes,archived:false,revision:1,
        createdAt:now,updatedAt:now,actorName:actor?.name||'미기록'};
      if(new TextEncoder().encode(JSON.stringify(record)).length>850000)throw Error('내역이 너무 커서 한 번에 저장할 수 없습니다.');
      await persist(record,null,'등록');message('작업지시서 내역 등록 완료 · '+total+' EA / '+boxes.length+'박스');return true;
    }finally{busy=false}
  }
  async function setArchived(id,archived){
    if(busy)throw Error('저장 중입니다.');
    if(!window.gfsRequireOperator?.())return;
    const old=records.find(r=>r.id===id);if(!old)return;
    if(!confirm(archived?'이 작업지시서를 보관하시겠습니까?':'보관을 해제하시겠습니까?'))return;
    busy=true;
    try{
      const {key,type,...base}=old;
      const next={...base,archived,revision:(old.revision||0)+1,updatedAt:new Date().toISOString()};
      await persist(next,old,archived?'보관':'보관 해제');message(archived?'보관했습니다.':'보관을 해제했습니다.');
    }finally{busy=false}
  }
  window.gfsPackingRecords={connect,register};
  document.addEventListener('DOMContentLoaded',connect);
})();
