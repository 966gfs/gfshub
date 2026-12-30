/* Compact navigation for the stair faceplate screen only. */
(function(){
 function init(){
  const shell=document.querySelector('#viewPacking .fp-shell')||document.querySelector('.fp-shell');
  if(!shell)return;
  const nav=shell.querySelector('.fp-steps'), cards=[...shell.querySelectorAll(':scope > .fp-card')];
  const records=shell.querySelector('.fp-records');
  if(!nav||cards.length!==4||!records)return;
  const layout=document.createElement('div');layout.className='fp-split-layout';
  cards[0].before(layout);
  const workspace=document.createElement('section');workspace.className='fp-split-pane fp-workspace';workspace.id='fpPanel0';
  const recordPanel=document.createElement('section');recordPanel.className='fp-split-pane fp-record-panel';recordPanel.id='fpPanel1';
  function paneHeading(label,tag){
   const head=document.createElement('header');head.className='fp-pane-heading';
   const title=document.createElement('h3');title.textContent=label;
   const badge=document.createElement('span');badge.textContent=tag;
   head.append(title,badge);return head;
  }
  workspace.append(paneHeading('엑셀 등록·납품 정보','현재 작업'),cards[0],cards[2],cards[1],cards[3]);
  recordPanel.append(paneHeading('작업지시서 내역','공동 내역'),records);
  const recordList=records.querySelector('#fpRecordList');
  if(recordList){recordList.tabIndex=0;recordList.setAttribute('aria-label','작업지시서 내역 목록')}
  layout.append(workspace,recordPanel);
  function title(card,number,label){
   const h=card.querySelector(':scope > .fp-title'),num=h?.querySelector('.fp-num');
   if(!h||!num)return;num.textContent=number;
   for(const node of [...h.childNodes])if(node.nodeType===3)node.remove();
   h.append(document.createTextNode(label));
  }
  title(cards[0],'01','영업 발주 엑셀 등록');
  title(cards[2],'02','납품 정보 확인');
  title(cards[1],'03','원본·수량 확인');
  title(cards[3],'04','저장 및 인쇄');
  // Existing output and registration links use these navigation IDs.
  // Keep them available for scrolling while both panels remain visible.
  nav.replaceChildren();nav.hidden=true;
  [workspace,recordPanel].forEach((pane,i)=>{
   const b=document.createElement('button');b.type='button';b.id='fpTab'+i;
   b.textContent=i?'작업지시서 내역':'엑셀 등록·납품 정보';
   b.onclick=()=>pane.scrollIntoView({behavior:'smooth',block:'start'});nav.append(b);
  });
  const style=document.createElement('style');style.textContent=`
   .fp-shell .fp-steps{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
   .fp-shell .fp-steps button{border:1px solid #c4d4e1;border-radius:8px;background:#fff;color:#24486a;padding:8px 14px;font-weight:600;font-size:14px}
   .fp-shell .fp-steps button[aria-pressed=true]{background:#24486a;color:#fff;border-color:#24486a}
   .fp-shell [hidden]{display:none!important}
   .fp-shell{font-family:"Malgun Gothic","맑은 고딕","Noto Sans KR",sans-serif;font-size:14px;line-height:1.5;color:#183653}
   .fp-shell :is(h2,h3,h4,p,label,button,input,select,summary,small,td,th){font-family:inherit}
   .fp-shell :is(button,input,select,summary){font-size:14px;line-height:1.5}
   .fp-shell .fp-title{font-size:18px;font-weight:700;line-height:1.4}
   .fp-shell .fp-help,.fp-shell #fpStatus{font-size:14px;line-height:1.5}
   .fp-shell .fp-hero h2{font-size:26px;font-weight:700;line-height:1.35}
   .fp-shell .fp-card{margin:0 0 12px}
   .fp-shell .fp-record-card{font-size:14px;line-height:1.5}
   .fp-shell .fp-card{padding:16px 20px;margin-bottom:0}
   @media screen{
    /* Release width constraints only while the packing screen is active. */
    #gfsWorkspace:has(#viewPacking:not(.hidden)){width:100%!important;max-width:none!important;margin-inline:0!important;box-sizing:border-box}
    #gfsWorkspace:has(#viewPacking:not(.hidden)) .gfs-workspace-content,
    #gfsWorkspace:has(#viewPacking:not(.hidden)) #mainContainer,
    #viewPacking{width:100%!important;max-width:none!important;min-width:0!important;margin-inline:0!important;box-sizing:border-box}
    #viewPacking .fp-shell{width:100%!important;max-width:none!important;min-width:0;box-sizing:border-box;margin-inline:0;container-type:inline-size}
    #viewPacking .fp-steps[hidden]{display:none!important}
    #viewPacking .fp-split-layout{display:grid;grid-template-columns:minmax(0,55fr) minmax(0,45fr);align-items:start;gap:16px;margin-top:14px}
    #viewPacking .fp-split-pane{min-width:0;background:#fff;border:1px solid #cbd5e1;border-radius:15px;padding:16px;scroll-margin-top:12px}
    #viewPacking .fp-pane-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid #dbe5ec;padding-bottom:12px;margin-bottom:12px}
    #viewPacking .fp-pane-heading h3{font-size:21px;font-weight:700;margin:0;color:#183653}
    #viewPacking .fp-pane-heading span{font-size:12px;font-weight:700;background:#e5f1eb;color:#226549;padding:4px 10px;border-radius:20px;white-space:nowrap}
    #viewPacking .fp-workspace .fp-card{margin:0 0 10px;padding:14px 16px;min-width:0;box-shadow:none;background:#fbfcfd}
    #viewPacking .fp-workspace .fp-card:last-child{margin-bottom:0}
    #viewPacking .fp-record-panel .fp-records{min-width:0}
    #viewPacking #fpStatus[data-state=ok]{display:block;width:fit-content;max-width:100%;padding:6px 10px;overflow-wrap:anywhere}
    /* The list scrolls independently; search and sorting remain visible. */
    @container (min-width: 961px){
      #viewPacking .fp-record-panel{position:sticky;top:12px;max-height:max(300px,calc(100dvh - 120px));display:flex;flex-direction:column;overflow:hidden}
      #viewPacking .fp-record-panel .fp-pane-heading{flex:none}
      #viewPacking .fp-record-panel .fp-records{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}
      #viewPacking .fp-record-panel .fp-record-tools,
      #viewPacking .fp-record-panel .fp-records > :not(#fpRecordList){flex:none}
      #viewPacking #fpRecordList{min-height:0;overflow-y:auto;overscroll-behavior-y:auto;scrollbar-gutter:stable;padding-right:4px}
    }
    @container (max-width: 960px){
      #viewPacking .fp-split-layout{grid-template-columns:minmax(0,1fr)}
      #viewPacking #fpRecordList{max-height:60dvh;overflow-y:auto;overscroll-behavior-y:auto;scrollbar-gutter:stable}
    }
   }
   @media screen and (max-width:1000px){
    #viewPacking .fp-split-layout{grid-template-columns:minmax(0,1fr)}
   }
   /* Compact list and selected-record details, limited to the packing screen. */
   @media screen{
    #viewPacking .fp-record-picker{display:grid;gap:6px;max-height:clamp(145px,30dvh,330px);overflow-y:auto;scrollbar-gutter:stable;padding:2px}
    #viewPacking .fp-record-choice{display:grid;gap:3px;text-align:left;width:100%;min-width:0;padding:9px 12px;border:1px solid #cfdae4;border-radius:9px;background:#fff;color:#183653;cursor:pointer;box-shadow:none}
    #viewPacking .fp-record-choice[aria-pressed=true]{background:#e7f1f8;border-color:#6097bd;box-shadow:inset 3px 0 #32729e}
    #viewPacking .fp-record-choice strong{font-size:15px;overflow-wrap:anywhere}
    #viewPacking .fp-record-choice span{font-size:13px;color:#46637a}
    #viewPacking .fp-record-choice:focus-visible{outline:2px solid #3986b6;outline-offset:1px}
    #viewPacking .fp-selected-record{margin-top:12px;padding:12px;border:1px solid #cbdbe6;border-radius:11px;background:#f7f9fb}
    #viewPacking .fp-selected-label{font-size:12px;font-weight:700;color:#426078;margin:0 0 7px}
    #viewPacking .fp-selected-record .fp-record-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
    #viewPacking .fp-record-pagination{display:flex;align-items:center;justify-content:center;gap:10px;margin:8px 0;font-size:13px}
    #viewPacking .fp-record-pagination button{padding:4px 10px}
    #viewPacking .fp-workspace .fp-card{padding:11px 14px}
    #viewPacking .fp-workspace .fp-title{margin:0 0 8px}
    #viewPacking .fp-workspace .fp-help{margin:5px 0}
   }
   @media screen and (min-width:1001px){
    @container (min-width:961px){
     #viewPacking .fp-split-layout{align-items:stretch}
     /* The workspace determines the row height; history scrolls within it. */
     #viewPacking .fp-record-panel{contain:size;position:static;align-self:stretch;min-height:0;max-height:none;box-sizing:border-box;overflow:hidden}
     #viewPacking .fp-record-panel .fp-records{min-height:0;flex:1 1 0}
     #viewPacking .fp-record-panel #fpRecordList{flex:1 1 0;min-height:0;overflow-y:auto;overscroll-behavior-y:auto}
    }
   }
   .fp-detail-dialog{border:1px solid #c4d4e1;border-radius:14px;width:min(680px,92vw);max-height:80vh;overflow:auto;padding:20px;color:#183653;background:white}
   .fp-detail-dialog::backdrop{background:#142c4355}
  `;document.head.append(style);
  const dialog=document.createElement('dialog');dialog.className='fp-detail-dialog';
  const close=document.createElement('button');close.type='button';close.textContent='닫기';close.style.cssText='float:right;padding:6px 14px';
  dialog.append(close);document.body.append(dialog);close.onclick=()=>dialog.close();
  let moved=null;
  dialog.addEventListener('close',()=>{if(moved){const {detail,marker}=moved;detail.open=false;marker.replaceWith(detail);moved=null}});
  records.addEventListener('click',e=>{
   const summary=e.target.closest('summary');if(!summary||!summary.textContent.startsWith('박스별 내역 보기'))return;
   const detail=summary.parentElement;if(!dialog.showModal)return;
   e.preventDefault();const marker=document.createComment('detail');detail.before(marker);
   moved={detail,marker};dialog.append(detail);detail.open=true;dialog.showModal();
  });
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
