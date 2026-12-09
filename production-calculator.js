(()=>{'use strict';
if(window.__productionCalculatorLoaded)return;window.__productionCalculatorLoaded=true;
const $=s=>document.querySelector(s), by=id=>document.getElementById(id), fmt=(n,d=2)=>Number.isFinite(n)?Number(n).toFixed(d):'—';
function init(){
 const view=by('viewCalc');if(!view||view.dataset.productionReady)return;view.dataset.productionReady='1';
 const root=view.querySelector(':scope > .bg-white');if(!root)return;
 const title=root.querySelector('h2');if(title)title.innerHTML='생산성 분석 및 인원 산정';
 const legacyGrid=root.querySelector('.grid.grid-cols-1.xl\\:grid-cols-12');
 if(!legacyGrid)return;
 const history=root.querySelector('.pt-6.border-t');
 const tabs=document.createElement('nav');tabs.className='pc-tabs';tabs.innerHTML='<button type="button" data-tab="sim" aria-selected="true">생산 시뮬레이션</button><button type="button" data-tab="measure" aria-selected="false">작업시간 측정</button><button type="button" data-tab="history" aria-selected="false">분석 이력</button>';
 const sim=document.createElement('section');sim.className='pc-panel';sim.dataset.panel='sim';
 const measure=document.createElement('section');measure.className='pc-panel';measure.dataset.panel='measure';measure.hidden=true;
 const historyPanel=document.createElement('section');historyPanel.className='pc-panel';historyPanel.dataset.panel='history';historyPanel.hidden=true;
 root.insertBefore(tabs,legacyGrid);root.insertBefore(sim,legacyGrid);sim.append(legacyGrid);
 legacyGrid.classList.remove('grid-cols-1','xl:grid-cols-12','gap-6','items-start');legacyGrid.classList.add('pc-layout');
 const leftPane=legacyGrid.children[0],rightPane=legacyGrid.children[1];leftPane.classList.remove('xl:col-span-4');leftPane.classList.add('pc-condition');rightPane.classList.remove('xl:col-span-8','space-y-4');rightPane.classList.add('pc-results');
 rightPane.querySelectorAll(':scope > .grid').forEach(g=>g.classList.add('pc-legacy-cards'));
 const actionRow=root.querySelector('.flex.flex-col.md\\:flex-row.items-start');
 if(actionRow)sim.prepend(actionRow);
 const analysis=document.createElement('section');analysis.className='pc-analysis';analysis.innerHTML='<h3>생산능력 분석</h3><div class="pc-result-grid" id="pcResults"></div><div class="pc-chart"><h4>인원별 일일 생산능력</h4><div id="pcCapacity"></div></div><div class="pc-mix"><h4>공정 작업시간 비중</h4><div id="pcMix"></div><p id="pcBottleneck"></p></div>';
 rightPane.append(analysis);
 if(history){historyPanel.append(history);}
 root.append(measure,historyPanel);
 measure.innerHTML='<div class="pc-measure-head"><div><h3>반복 작업시간 측정</h3><p>공정 사이 대기시간은 측정에 포함하지 않습니다.</p></div><label>측정 수량(EA) <input id="pcQty" type="number" min="1" step="1" value="1"></label></div><div class="pc-clock" id="pcClock">00:00.00</div><p id="pcStage">측정 준비</p><div class="pc-stage-buttons" id="pcStageButtons"></div><div class="pc-measure-summary" id="pcMeasureSummary"></div><div class="pc-measure-actions"><button type="button" id="pcAddRun" disabled>회차 기록 추가</button><button type="button" id="pcApplyAverage" disabled>평균 측정값 반영</button><button type="button" id="pcReset">전체 초기화</button></div><div class="pc-records" id="pcRecords"></div>';
 const names=['조립','검사','포장'],ids=['calcSecAssembly','calcSecInspection','calcSecPacking'];ids.forEach(id=>{const input=by(id);if(input)input.step='0.01'});
 const nav=by('tabCalcBtn');if(nav){const strong=nav.querySelector('.module-copy strong');if(strong)strong.textContent='생산성 분석 및 인원 산정'}
 let activeTab='sim';
 function selectTab(key){activeTab=key;tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===key)));root.querySelectorAll('.pc-panel').forEach(p=>p.hidden=p.dataset.panel!==key)}
 tabs.addEventListener('click',e=>{const b=e.target.closest('button[data-tab]');if(b)selectTab(b.dataset.tab)});
 const q=()=>Math.max(1,Math.floor(Number(by('pcQty').value)||1));
 const stageHost=by('pcStageButtons'),stageInfo=names.map(()=>null),runs=[];let step=0,start=0,clock=0,currentElapsed=0;
 const stageButtons=[];
 names.forEach((n,i)=>{const b=document.createElement('button');b.type='button';b.textContent=n+' 시작';b.disabled=i!==0;stageButtons.push(b);stageHost.append(b)});
 function time(ms){const sec=Math.max(0,ms)/1000;return Math.floor(sec/60)+':'+String((sec%60).toFixed(2)).padStart(5,'0')}
 function renderMeasure(){by('pcQty').disabled=step>0&&step<6;by('pcStage').textContent=step<6?names[Math.floor(step/2)]+' '+(step%2?'측정 중':'대기'):'회차 측정 완료';stageButtons.forEach((b,i)=>{b.disabled=i*2!==step&&i*2+1!==step;b.textContent=names[i]+(step===i*2?' 시작':step===i*2+1?' 종료':stageInfo[i]!==null?' 완료':' 시작')});const valid=runs.filter(r=>!r.excluded),sumQty=valid.reduce((a,r)=>a+r.qty,0);by('pcMeasureSummary').innerHTML=names.map((n,i)=>{const vals=valid.map(r=>r.times[i]/1000/r.qty),avg=sumQty?valid.reduce((a,r)=>a+r.times[i]/1000,0)/sumQty:NaN;return '<span>'+n+': '+(stageInfo[i]===null?(Number.isFinite(avg)?fmt(avg)+'초/EA · 평균 '+fmt(Math.min(...vals))+'~'+fmt(Math.max(...vals))+' · 편차 '+fmt(Math.max(...vals)-Math.min(...vals))+' · '+valid.length+'회':'—'):time(stageInfo[i])+' / '+fmt(stageInfo[i]/1000/q())+'초/EA')+'</span>'}).join('')+'<strong>측정 합계 '+(stageInfo.every(v=>v!==null)?time(stageInfo.reduce((a,b)=>a+b,0)):'측정 중')+'</strong>';by('pcAddRun').disabled=step!==6;by('pcApplyAverage').disabled=!valid.length;by('pcRecords').innerHTML=runs.map((r,i)=>'<div class="'+(r.excluded?'pc-excluded':'')+'"><span>'+ (i+1)+'회</span><span>'+r.qty+'EA</span>'+r.times.map(t=>'<span>'+fmt(t/1000)+'초</span>').join('')+'<span>'+fmt(r.times.reduce((a,b)=>a+b,0)/1000)+'초</span><button type="button" data-exclude="'+i+'">'+(r.excluded?'포함':'제외')+'</button><button type="button" data-del="'+i+'">삭제</button></div>').join('')||'<p>측정 기록이 없습니다.</p>';}
 function tick(){if(step%2===1&&step<6){currentElapsed=performance.now()-start;by('pcClock').textContent=time(currentElapsed)}}
 stageButtons.forEach((b,i)=>b.addEventListener('click',()=>{if(step===i*2){start=performance.now();step++;clock=clock||setInterval(tick,40);renderMeasure();tick()}else if(step===i*2+1){stageInfo[i]=performance.now()-start;step++;by('pcClock').textContent='00:00.00';by('pcClock').textContent=time(stageInfo.reduce((a,v)=>a+(v||0),0));if(step===6){clearInterval(clock);clock=0}renderMeasure()}}));
 by('pcQty').addEventListener('input',()=>{if(step===0||step===6)renderMeasure()});
 by('pcAddRun').addEventListener('click',()=>{if(step!==6)return;runs.push({qty:q(),times:stageInfo.slice(),excluded:false});step=0;stageInfo.fill(null);by('pcClock').textContent='00:00.00';renderMeasure()});
 by('pcRecords').addEventListener('click',e=>{const d=e.target.closest('[data-del]'),z=e.target.closest('[data-exclude]');if(d){runs.splice(Number(d.dataset.del),1);renderMeasure()}else if(z){const r=runs[Number(z.dataset.exclude)];r.excluded=!r.excluded;renderMeasure()}});
 by('pcReset').addEventListener('click',()=>{if((step%2===1)&&!confirm('측정 중입니다. 측정을 초기화할까요?'))return;clearInterval(clock);clock=0;step=0;stageInfo.fill(null);runs.length=0;by('pcClock').textContent='00:00.00';renderMeasure()});
 by('pcApplyAverage').addEventListener('click',()=>{if(!runs.length)return;const valid=runs.filter(r=>!r.excluded);if(!valid.length)return;const sumQ=valid.reduce((a,r)=>a+r.qty,0),avg=names.map((_,i)=>valid.reduce((a,r)=>a+r.times[i],0)/1000/sumQ);if(!confirm('기존 공정 작업시간을 평균 측정값으로 변경할까요?'))return;avg.forEach((v,i)=>by(ids[i]).value=fmt(v));if(typeof window.onCalcInputChange==='function')window.onCalcInputChange();selectTab('sim')});
 const addMode=document.createElement('div');addMode.className='pc-mode';addMode.innerHTML='<label>계산 방식 <select id="pcMode"><option value="combined">통합 인원 방식</option><option value="line">공정별 인원 배치</option></select></label><div id="pcLineWorkers" hidden></div>';
 const cond=leftPane;if(cond)cond.prepend(addMode);
 const worker=by('calcWorkers'),eff=by('calcEfficiency');
 if(cond&&worker){const field=worker.parentElement;field.classList.add('pc-worker');const hrs=by('calcWorkHours')?.parentElement;hrs?.classList.add('pc-worker');const efficiency=eff?.parentElement;efficiency?.classList.add('pc-worker');if(hrs&&efficiency){const row=document.createElement('div');row.className='pc-worker-row';field.before(row);row.append(field,hrs,efficiency)}}
 if(worker){const slider=document.createElement('input');slider.type='range';slider.min='1';slider.max='30';slider.step='1';slider.className='pc-range';worker.parentElement.append(slider);slider.value=worker.value;slider.addEventListener('input',()=>{worker.value=slider.value;calc()});worker.addEventListener('input',()=>slider.value=worker.value)}
 if(eff){const slider=document.createElement('input');slider.type='range';slider.min='1';slider.max='100';slider.step='1';slider.className='pc-range';eff.parentElement.append(slider);slider.value=eff.value;slider.addEventListener('input',()=>{eff.value=slider.value;calc()});eff.addEventListener('input',()=>slider.value=eff.value)}
 const line=by('pcLineWorkers');line.innerHTML=names.map((n,i)=>'<label>'+n+' 인원 <input type="number" min="0" step="1" value="'+Math.max(0,Math.floor((Number(worker.value)||3)/3))+'" data-line="'+i+'"><input type="range" min="0" max="20" value="'+Math.max(0,Math.floor((Number(worker.value)||3)/3))+'" data-range="'+i+'"></label>').join('');
 line.querySelectorAll('[data-line]').forEach(inp=>inp.addEventListener('input',()=>{line.querySelector('[data-range="'+inp.dataset.line+'"]').value=inp.value;calc()}));
 line.querySelectorAll('[data-range]').forEach(r=>r.addEventListener('input',()=>{line.querySelector('[data-line="'+r.dataset.range+'"]').value=r.value;calc()}));
 by('pcMode').addEventListener('change',()=>{line.hidden=by('pcMode').value!=='line';calc()});
 function calc(){
  const Qn=Number(by('calcTargetQty').value),Sn=ids.map(id=>Number(by(id).value)),Hn=Number(by('calcWorkHours').value),En=Number(eff.value),mode=by('pcMode').value;
  const lineNs=[...line.querySelectorAll('[data-line]')].map(el=>Number(el.value));
  const validInt=n=>Number.isInteger(n)&&n>0;
  const errors=[];
  if(!validInt(Qn))errors.push('목표 수량은 양의 정수여야 합니다');
  if(!(Hn>0&&Hn<=24))errors.push('실근무시간은 0 초과 24 이하로 입력하세요');
  if(!(En>0&&En<=100))errors.push('효율은 0 초과 100 이하로 입력하세요');
  if(Sn.some(n=>!Number.isFinite(n)||n<0))errors.push('공정시간은 0 이상이어야 합니다');
  if(!Sn.some(n=>n>0))errors.push('모든 공정시간이 0이므로 계산할 수 없습니다');
  let N=Number(worker.value),uph=0,minWorkers=0,bottlenecks=[];
  if(mode==='line'){
    if(lineNs.some(n=>!Number.isInteger(n)||n<0))errors.push('공정별 인원은 0 이상의 정수여야 합니다');
    N=lineNs.reduce((a,b)=>a+(Number.isFinite(b)?b:0),0);worker.value=String(N);
    const active=Sn.map((s,i)=>({s,n:lineNs[i],i})).filter(x=>x.s>0);
    if(active.some(x=>x.n<=0))errors.push('작업시간이 있는 공정에는 1명 이상 배치해야 합니다');
    const rates=active.map(x=>3600*x.n*(En/100)/x.s);
    if(!errors.length){uph=Math.min(...rates);bottlenecks=active.filter((x,i)=>Math.abs(rates[i]-uph)<1e-9).map(x=>names[x.i]);}
    minWorkers=active.reduce((a,x)=>a+Math.ceil(Qn*x.s/(3600*Hn*(En/100))),0);
  }else{
    if(!validInt(N))errors.push('투입 인원은 양의 정수여야 합니다');
    const S=Sn.reduce((a,b)=>a+b,0);if(!errors.length)uph=3600*N*(En/100)/S;
    minWorkers=errors.length?0:Math.ceil(Qn*S/(3600*Hn*(En/100)));
  }
  const ok=!errors.length&&Number.isFinite(uph)&&uph>0,Nsafe=N||0,S=Sn.reduce((a,b)=>a+b,0);const totalTime=by('calcTotalSecPerItem');if(totalTime)totalTime.textContent=fmt(S)+' 초/EA';
  const daily=ok?Math.floor(uph*Hn):0,hours=ok?Qn/uph:NaN,capacity=ok?daily/Qn*100:NaN,gap=ok?3600/uph:NaN,perPerson=ok&&N>0?uph/N/60:NaN;
  window.productionCalcSnapshot={ok,mode,Q:Qn,S:Sn.slice(),workers:N,workHours:Hn,efficiency:En,uph,daily,hours,minWorkers,lineWorkers:lineNs.slice()};
  const cards=[['일일 생산 가능 수량',ok?daily.toLocaleString()+' EA':'계산 불가'],['목표 달성 최소 인원',ok?minWorkers+' 명':'—'],['예상 생산 소요시간',ok?fmt(hours)+' 시간':'—'],['목표 대비 생산능력',ok?fmt(capacity,1)+'%':'—'],['UPH',ok?fmt(uph)+' EA/시간':'—'],['1인당 분당 생산량',ok?fmt(perPerson)+' EA/분':'—'],['생산 간격',ok?fmt(gap)+' 초/EA':'—'],['예상 소요일',ok?fmt(hours/Hn)+' 일':'—'],['부족·초과 수량',ok?(daily-Qn>=0?'초과 ':'부족 ')+Math.abs(daily-Qn)+' EA':'—'],['순수공수',ok?fmt(Qn*S/3600)+' MH':'—'],['효율 반영 예상공수',ok?fmt(hours*N)+' MH':'—']];
  by('pcResults').innerHTML=(errors.length?'<p class="pc-error">'+errors.join(' · ')+'</p>':'')+cards.map(([a,b])=>'<article><small>'+a+'</small><b>'+b+'</b></article>').join('');
  const Ns=[Math.max(1,Nsafe-2),Math.max(1,Nsafe-1),Math.max(1,Nsafe),Nsafe+1,Nsafe+2].filter((v,i,a)=>v>0&&a.indexOf(v)===i);
  const cap=n=>{if(mode==='combined')return S>0?Math.floor(3600*n*(En/100)/S*Hn):0;const active=Sn.map((s,i)=>({s,i,n:0})).filter(p=>p.s>0);if(!active.length)return 0;for(let k=0;k<n;k++){active.sort((a,b)=>(3600*a.n*(En/100)/a.s)-(3600*b.n*(En/100)/b.s));active[0].n++;}return Math.floor(Math.min(...active.map(p=>3600*p.n*(En/100)/p.s))*Hn)};
  const max=Math.max(Qn||1,...Ns.map(cap),1);
  by('pcCapacity').innerHTML=Ns.map(n=>'<div class="pc-bar '+(n===Nsafe?'is-current':'')+'"><span>'+n+'명</span><i style="width:'+Math.min(100,cap(n)/max*100)+'%"></i><b>'+cap(n)+' EA</b></div>').join('<div class="pc-target">목표 '+(Qn||0)+' EA</div>');
  by('pcMix').innerHTML=names.map((n,i)=>'<div class="pc-bar"><span>'+n+'</span><i style="width:'+(S?Sn[i]/S*100:0)+'%"></i><b>'+fmt(S?Sn[i]/S*100:0,1)+'%</b></div>').join('');
  by('pcBottleneck').textContent=ok?(mode==='line'?'병목 공정: '+bottlenecks.join(' · '):'순수공수 '+fmt(Qn*S/3600)+' MH · 효율 반영 예상공수 '+fmt(hours*N)+' MH'):'계산 조건을 확인하세요.';
  const legacy={resTotalHours:ok?fmt(hours)+' 시간':'계산 불가',resDaysNeeded:ok?'예상 소요 일수: '+fmt(hours/Hn)+'일':'계산 불가',resRecommendedWorkers:ok?minWorkers+' 명':'—',resUph:ok?fmt(uph)+' EA / 시간':'—',resPerPersonMin:ok?fmt(perPerson)+' EA / 분':'—',resTactTime:ok?fmt(gap)+' 초':'—'};Object.entries(legacy).forEach(([id,val])=>{const el=by(id);if(el)el.textContent=val});
 }
 window.runAdvancedCalculation=calc;
 view.addEventListener('input',e=>{if(e.target.closest('#viewCalc'))calc()});calc();renderMeasure();
 // Existing presets are preserved and exposed as the analysis history tab.
 const tbody=by('calcPresetTableBody');if(tbody){new MutationObserver(()=>{tbody.querySelectorAll('tr').forEach((tr,i)=>{const last=tr.lastElementChild;if(last&&!last.querySelector('.pc-actions')){const wrap=document.createElement('div');wrap.className='pc-actions';while(last.firstChild)wrap.append(last.firstChild);last.append(wrap);const cb=document.createElement('input');cb.type='checkbox';cb.className='pc-compare';cb.dataset.index=i;last.prepend(cb)}});renderCompareOptions()}).observe(tbody,{childList:true})}
 const compare=document.createElement('section');compare.className='pc-compare-result';compare.innerHTML='<h3>개선 전후 비교 (최대 2개 선택)</h3><div id="pcCompare"></div>';historyPanel.append(compare);
 function renderCompareOptions(){const rows=[...by('calcPresetTableBody').querySelectorAll('tr')];rows.forEach((tr,i)=>{let cb=tr.querySelector('.pc-compare');if(!cb){cb=document.createElement('input');cb.type='checkbox';cb.className='pc-compare';tr.lastElementChild.prepend(cb)}cb.dataset.presetId=tr.dataset.presetId})}
 historyPanel.addEventListener('change',e=>{if(!e.target.matches('.pc-compare'))return;const selected=[...historyPanel.querySelectorAll('.pc-compare:checked')];if(selected.length>2){e.target.checked=false;return}const ps=JSON.parse(localStorage.getItem('calc_presets')||'[]'),picked=selected.map(c=>ps.find(p=>p.id===c.dataset.presetId)).filter(Boolean);by('pcCompare').innerHTML=picked.length<2?'두 항목을 선택하면 비교합니다.':picked.map(p=>'<article><b>'+p.name+'</b><span>UPH '+p.uph+' · '+p.totalHours+'시간 · 목표 '+p.data.targetQty+'EA</span></article>').join('')});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();