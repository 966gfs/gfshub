/* Compact navigation for the stair faceplate screen only. */
(function(){
 function init(){
  const shell=document.querySelector('#viewPacking .fp-shell')||document.querySelector('.fp-shell');
  if(!shell)return;
  const nav=shell.querySelector('.fp-steps'), cards=[...shell.querySelectorAll(':scope > .fp-card')];
  const records=shell.querySelector('.fp-records');
  if(!nav||cards.length!==4||!records)return;
  const recordPanel=document.createElement('div');recordPanel.className='fp-card';
  cards[2].after(recordPanel);recordPanel.append(records);
  const panels=[cards[0],cards[1],cards[2],recordPanel,cards[3]];
  const names=['엑셀 등록','수량 검증','납품 정보','작업지시서 내역','저장·인쇄'];
  nav.replaceChildren();nav.setAttribute('aria-label','계단표시면 메뉴');
  const buttons=names.map((name,i)=>{
   const b=document.createElement('button');b.type='button';b.textContent=name;b.id='fpTab'+i;
   b.setAttribute('aria-controls','fpPanel'+i);nav.append(b);return b;
  });
  let active=0;
  const delivery=shell.querySelector('#fpDelivery');
  function select(i){
   active=i;
   const showDelivery=!!delivery?.children.length && (i===0||i===1);
   panels.forEach((p,n)=>{p.hidden=n!==i&&!(n===2&&showDelivery);buttons[n].setAttribute('aria-pressed',String(n===i))});
  }
  if(delivery)new MutationObserver(()=>select(active)).observe(delivery,{childList:true});
  panels.forEach((p,i)=>{p.id='fpPanel'+i;buttons[i].onclick=()=>select(i)});
  const style=document.createElement('style');style.textContent=`
   .fp-shell .fp-steps{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
   .fp-shell .fp-steps button{border:1px solid #c4d4e1;border-radius:8px;background:#fff;color:#24486a;padding:8px 14px;font-weight:600;font-size:14px}
   .fp-shell .fp-steps button[aria-pressed=true]{background:#24486a;color:#fff;border-color:#24486a}
   .fp-shell > .fp-card[hidden]{display:none!important}
   .fp-shell .fp-card{padding:16px 20px;margin-bottom:0}
   .fp-detail-dialog{border:1px solid #c4d4e1;border-radius:14px;width:min(680px,92vw);max-height:80vh;overflow:auto;padding:20px;color:#183653;background:white}
   .fp-detail-dialog::backdrop{background:#142c4355}
  `;document.head.append(style);
  const dialog=document.createElement('dialog');dialog.className='fp-detail-dialog';
  const close=document.createElement('button');close.type='button';close.textContent='닫기';close.style.cssText='float:right;padding:6px 14px';
  dialog.append(close);document.body.append(dialog);close.onclick=()=>dialog.close();
  let moved=null;
  dialog.addEventListener('close',()=>{if(moved){const {detail,marker}=moved;detail.open=false;marker.replaceWith(detail);moved=null}});
  records.addEventListener('click',e=>{
   const summary=e.target.closest('summary');if(!summary||summary.textContent!=='박스별 내역 보기')return;
   const detail=summary.parentElement;if(!dialog.showModal)return;
   e.preventDefault();const marker=document.createComment('detail');detail.before(marker);
   moved={detail,marker};dialog.append(detail);detail.open=true;dialog.showModal();
  });
  select(0);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();