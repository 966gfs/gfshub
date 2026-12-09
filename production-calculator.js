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
 const actionRow=root.querySelector('.flex.flex-col.md\\:flex-row.items-start');
 if(actionRow)sim.prepend(actionRow);
 const analysis=document.createElement('section');analysis.className='pc-analysis';analysis.innerHTML='<h3>생산능력 분석</h3><div class="pc-result-grid" id="pcResults"></div><div class="pc-chart"><h4>인원별 일일 생산능력</h4><div id="pcCapacity"></div></div><div class="pc-mix"><h4>공정 작업시간 비중</h4><div id="pcMix"></div><p id="pcBottleneck"></p></div>';
 legacyGrid.append(analysis);
 if(history){historyPanel.append(history);}
 root.append(measure,historyPanel);
 measure.innerHTML='<div class="pc-measure-head"><div><h3>반복 작업시간 측정</h3><p>공정 사이 대기시간은 측정에 포함하지 않습니다.</p></div><label>측정 수량(EA) <input id="pcQty" type="number" min="1" step="1" value="1"></label></div><div class="pc-clock" id="pcClock">00:00.00</div><p id="pcStage">측정 준비</p><div class="pc-stage-buttons" id="pcStageButtons"></div><div class="pc-measure-summary" id="pcMeasureSummary"></div><div class="pc-measure-actions"><button type="button" id="pcAddRun" disabled>회차 기록 추가</button><button type="button" id="pcApplyAverage" disabled>평균 측정값 반영</button><button type="button" id="pcReset">전체 초기화</button></div><div class="pc-records" id="pcRecords"></div>';
 const names=['조립','검사','포장'],ids=['calcSecAssembly','calcSecInspection','calcSecPacking'];
 const nav=by('tabCalcBtn');if(nav){const strong=nav.querySelector('.module-copy strong');if(strong)strong.textContent='생산성 분석 및 인원 산정'}
 let activeTab='sim';
 function selectTab(key){activeTab=key;tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===key)));root.querySelectorAll('.pc-panel').forEach(p=>p.hidden=p.dataset.panel!==key)}
 tabs.addEventListener('click',e=>{const b=e.target.closest('button[data-tab]');if(b)selectTab(b.dataset.tab)});
 const q=()=>Math.max(1,Math.floor(Number(by('pcQty').value)||1));
 const stageHost=by('pcStageButtons'),stageInfo=names.map(()=>null),runs=[];let step=0,start=0,clock=0,currentElapsed=0;
 const stageButtons=[];
 names.forEach((n,i)=>{const b=document.createElement('button');b.type='button';b.textContent=n+' 시작';b.disabled=i!==0;stageButtons.push(b);stageHost.append(b)});
 function time(ms){const sec=Math.max(0,ms)/1000;return Math.floor(sec/60)+':'+String((sec%60).toFixed(2)).padStart(5,'0')}
 function renderMeasure(){by('pcStage').textContent=step<6?names[Math.floor(step/2)]+' '+(step%2?'측정 중':'대기'):'회차 측정 완료';stageButtons.forEach((b,i)=>{b.disabled=i*2!==step&&i*2+1!==step;b.textContent=names[i]+(step===i*2?' 시작':step===i*2+1?' 종료':stageInfo[i]!==null?' 완료':' 시작')});by('pcMeasureSummary').innerHTML=names.map((n,i)=>'<span>'+n+': '+(stageInfo[i]===null?'—':time(stageInfo[i])+' / '+fmt(stageInfo[i]/1000/q())+'초/EA')+'</span>').join('');by('pcAddRun').disabled=step!==6;by('pcApplyAverage').disabled=!runs.length;by('pcRecords').innerHTML=runs.map((r,i)=>'<div><span>'+ (i+1)+'회</span><span>'+r.qty+'EA</span>'+r.times.map(t=>'<span>'+fmt(t/1000)+'초</span>').join('')+'<span>'+fmt(r.times.reduce((a,b)=>a+b,0)/1000)+'초</span><button type="button" data-del="'+i+'">제외</button></div>').join('');}
 function tick(){if(step%2===1&&step<6){currentElapsed=performance.now()-start;by('pcClock').textContent=time(currentElapsed)}}
 stageButtons.forEach((b,i)=>b.addEventListener('click',()=>{if(step===i*2){start=performance.now();step++;clock=clock||setInterval(tick,40);tick()}else if(step===i*2+1){stageInfo[i]=performance.now()-start;step++;by('pcClock').textContent='00:00.00';if(step===6){clearInterval(clock);clock=0}renderMeasure()}}));
 by('pcQty').addEventListener('input',renderMeasure);
 by('pcAddRun').addEventListener('click',()=>{if(step!==6)return;runs.push({qty:q(),times:stageInfo.slice()});step=0;stageInfo.fill(null);by('pcClock').textContent='00:00.00';renderMeasure()});
 by('pcRecords').addEventListener('click',e=>{const b=e.target.closest('[data-del]');if(b){runs.splice(Number(b.dataset.del),1);renderMeasure()}});
 by('pcReset').addEventListener('click',()=>{if((step%2===1)&&!confirm('측정 중입니다. 측정을 초기화할까요?'))return;clearInterval(clock);clock=0;step=0;stageInfo.fill(null);runs.length=0;by('pcClock').textContent='00:00.00';renderMeasure()});
 by('pcApplyAverage').addEventListener('click',()=>{if(!runs.length)return;const sumQ=runs.reduce((a,r)=>a+r.qty,0),avg=names.map((_,i)=>runs.reduce((a,r)=>a+r.times[i],0)/1000/sumQ);if(!confirm('기존 공정 작업시간을 평균 측정값으로 변경할까요?'))return;avg.forEach((v,i)=>by(ids[i]).value=fmt(v));if(typeof window.onCalcInputChange==='function')window.onCalcInputChange();selectTab('sim')});
 const addMode=document.createElement('div');addMode.className='pc-mode';addMode.innerHTML='<label>계산 방식 <select id="pcMode"><option value="combined">통합 인원 방식</option><option value="line">공정별 인원 배치</option></select></label><div id="pcLineWorkers" hidden></div>';
 const cond=legacyGrid.querySelector('.xl\\:col-span-4');if(cond)cond.prepend(addMode);
 const worker=by('calcWorkers'),eff=by('calcEfficiency');
 if(cond&&worker){const field=worker.parentElement;field.classList.add('pc-worker');const hrs=by('calcWorkHours')?.parentElement;hrs?.classList.add('pc-worker');const efficiency=eff?.parentElement;efficiency?.classList.add('pc-worker');if(hrs&&efficiency){const row=document.createElement('div');row.className='pc-worker-row';field.before(row);row.append(field,hrs,efficiency)}}
 const line=by('pcLineWorkers');line.innerHTML=names.map((n,i)=>'<label>'+n+' 인원 <input type="number" min="0" step="1" value="'+Math.max(0,Math.floor((Number(worker.value)||3)/3))+'" data-line="'+i+'"><input type="range" min="0" max="20" value="'+Math.max(0,Math.floor((Number(worker.value)||3)/3))+'" data-range="'+i+'"></label>').join('');
 line.querySelectorAll('[data-line]').forEach(inp=>inp.addEventListener('input',()=>{line.querySelector('[data-range="'+inp.dataset.line+'"]').value=inp.value;calc()}));
 line.querySelectorAll('[data-range]').forEach(r=>r.addEventListener('input',()=>{line.querySelector('[data-line="'+r.dataset.range+'"]').value=r.value;calc()}));
 by('pcMode').addEventListener('change',()=>{line.hidden=by('pcMode').value!=='line';calc()});
 function calc(){const Q=Math.max(0,Number(by('calcTargetQty').value)||0),S=ids.map(id=>Math.max(0,Number(by(id).value)||0)),H=Math.min(24,Math.max(0,Number(by('calcWorkHours').value)||0)),E=Math.min(100,Math.max(0,Number(eff.value)||0))/100,N=Math.max(0,Number(worker.value)||0);let uph,mins=0,reason='';
 if(by('pcMode').value==='line'){const ns=[...line.querySelectorAll('[data-line]')].map(x=>Number(x.value)||0),rates=S.map((s,i)=>s>0&&ns[i]>0?3600*ns[i]*E/s:Infinity),valid=rates.filter(Number.isFinite);uph=valid.length?Math.min(...valid):0;mins=S.reduce((a,s,i)=>a+(s>0?Math.ceil(Q*s/(3600*H*E||Infinity)):0),0);reason=names.filter((_,i)=>rates[i]===uph&&Number.isFinite(rates[i])).join(' · ')}else{uph=S.reduce((a,b)=>a+b,0)>0?3600*N*E/S.reduce((a,b)=>a+b,0):0;mins=uph?Math.ceil(Q*S.reduce((a,b)=>a+b,0)/(3600*H*E||Infinity)):0}
 const daily=Number.isFinite(uph)?Math.floor(uph*H):0,hours=uph?Q/uph:Infinity,capacity=Q?100*daily/Q:0;
 const cards=[['일일 생산 가능 수량',daily.toLocaleString()+' EA'],['목표 달성 최소 인원',mins+' 명'],['예상 생산 소요시간',fmt(hours)+' 시간'],['목표 대비 생산능력',fmt(capacity,1)+'%'],['UPH',fmt(uph)+' EA/시간'],['1인당 분당 생산량',fmt(N?uph/N/60:0)+' EA/분'],['생산 간격',fmt(uph?3600/uph:Infinity)+' 초/EA'],['예상 소요일',fmt(H?hours/H:Infinity)+' 일'],['목표 대비',daily-Q>=0?'초과 '+(daily-Q):'부족 '+(Q-daily)+' EA']];
 by('pcResults').innerHTML=cards.map(([a,b])=>'<article><small>'+a+'</small><b>'+b+'</b></article>').join('');
 const Ns=[Math.max(1,N-2),Math.max(1,N-1),Math.max(1,N),N+1,N+2],max=Math.max(1,...Ns.map(n=>by('pcMode').value==='combined'?(S.reduce((a,b)=>a+b,0)?3600*n*E/S.reduce((a,b)=>a+b,0)*H:0):daily*n/Math.max(N,1)));
 by('pcCapacity').innerHTML=Ns.map(n=>{const val=Math.round((by('pcMode').value==='combined'?(S.reduce((a,b)=>a+b,0)?3600*n*E/S.reduce((a,b)=>a+b,0)*H:0):daily*n/Math.max(N,1)));return '<div class="pc-bar '+(n===N?'is-current':'')+'"><span>'+n+'명</span><i style="width:'+Math.min(100,100*val/max)+'%"></i><b>'+val+' EA</b></div>'}).join('');
 const total=S.reduce((a,b)=>a+b,0);by('pcMix').innerHTML=names.map((n,i)=>'<div class="pc-bar"><span>'+n+'</span><i style="width:'+(total?S[i]/total*100:0)+'%"></i><b>'+fmt(total?100*S[i]/total:0,1)+'%</b></div>').join('');by('pcBottleneck').textContent=by('pcMode').value==='line'?'병목 공정: '+(reason||'계산 불가'):'순수공수 '+fmt(Q*total/3600)+' MH · 효율 반영 예상공수 '+fmt(hours*N)+' MH';
 }
 view.addEventListener('input',e=>{if(e.target.closest('#viewCalc'))calc()});calc();renderMeasure();
 // Existing presets are preserved and exposed as the analysis history tab.
 const tbody=by('calcPresetTableBody');if(tbody){new MutationObserver(()=>{tbody.querySelectorAll('tr').forEach(tr=>{const last=tr.lastElementChild;if(last&&!last.querySelector('.pc-actions')){const wrap=document.createElement('div');wrap.className='pc-actions';while(last.firstChild)wrap.append(last.firstChild);last.append(wrap)}})}).observe(tbody,{childList:true})}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();