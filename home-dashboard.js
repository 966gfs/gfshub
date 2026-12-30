(() => {
    'use strict';
    const day = 86400000, week = 7 * day;
    const dateFormat = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit'});
    const fmt = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:2});
    const iso = date => new Date(date).toISOString().slice(0,10);
    const today = () => dateFormat.format(new Date());
    function monday(date) {
        const time = Date.parse(date);
        return time - ((new Date(time).getUTCDay()+6)%7)*day;
    }
    function weekLabel(start) {
        const year = new Date(start+3*day).getUTCFullYear();
        return year+'년 '+(1+Math.round((start-monday(year+'-01-04'))/week))+'주차';
    }
    const range = start => iso(start)+' ~ '+iso(start+6*day);
    function compactWeekLabel(start) {
        const [y,m,d]=iso(start).split('-').map(Number);
        const [ey,em,ed]=iso(start+6*day).split('-').map(Number);
        const end=(ey!==y?ey+'년 ':'')+(ey!==y||em!==m?em+'월 ':'')+ed+'일';
        return y+'년 '+m+'월 '+d+'일~'+end+' ('+weekLabel(start).split(' ')[1]+')';
    }
    const shiftMonth = (start,offset) => {const value=new Date(start);return Date.UTC(value.getUTCFullYear(),value.getUTCMonth()+offset,1);};
    const qty = n => Number(n) || 0;
    const ratio = (a,b) => b>0 ? 100*a/b : null;
    const percent = n => n===null ? '집계 대상 없음' : fmt.format(n)+'%';
    const sections = {
        plan:'주간 불출 계획', trend:'연간 불량 현황', use:'표시면 재사용 가능 재고 현황'
    };
    const defaults = Object.keys(sections);
    function readLayout() { return {order:defaults.slice(),hidden:[]}; }

    const $ = id => document.getElementById(id);
    const el = (tag, text='', cls='') => {
        const node = document.createElement(tag);
        node.className = cls;
        node.textContent = text;
        return node;
    };
    const button = (text,action,cls='gd-button') => {
        const node=el('button',text,cls);
        node.type='button';
        node.addEventListener('click',action);
        return node;
    };
    const dataState={issue:'loading',replace:'loading',defect:'loading'};
    document.querySelectorAll('.gd-ledger-week').forEach(node=>node.remove());
    const ledger = {
        issue:{tab:'tabIssueBtn',view:'viewIssue'},
        replace:{tab:'tabReplaceBtn',view:'viewReplace'},
        defect:{tab:'tabDefectBtn',view:'viewDefect'}
    };
    let selected=monday(today()), selectedAnnualYear=Number(today().slice(0,4)), pending=false;
    const root=el('section','','gd-dashboard no-print');
    root.setAttribute('aria-label','주간 불출 계획 및 연간 제조 실적');
    root.setAttribute('aria-live','off');
    const panels=el('div','','gd-grid');
    const footer=el('div','','gd-release-footer');
    const releaseMeta=document.querySelector('meta[name="gfs-release"]')?.content||'';
    const releaseParts=releaseMeta.match(/^(\d+\.\d+\.\d+)-(\d{4})(\d{2})(\d{2})$/);
    const build=document.querySelector('meta[name="gfs-build-version"]')?.content||'';
    const release=el('small',releaseParts?'업데이트 '+releaseParts.slice(3).join('.')+' · Ver. '+releaseParts[1]:build||'버전 정보 없음','gd-release-info');
    release.title=releaseParts?'최종 업데이트 '+releaseParts.slice(2).join('.')+' | Ver. '+releaseParts[1]+(build?' ('+build+')':''):build;
    const serverStatus=el('small','','gd-server-status');serverStatus.id='gfsHomeServerStatus';serverStatus.hidden=true;
    serverStatus.style.cssText='display:none;font-size:12px;color:#64748b;line-height:1.5';
    footer.style.cssText='width:100%;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px 10px;text-align:right;flex:none;padding:8px 2px 4px';
    footer.append(serverStatus,release);
    release.style.cssText='display:inline;font-size:12px;font-weight:400;color:#64748b;line-height:1.5;flex:none';
    root.append(panels,footer);

    function mount() {
        $('gfsPortalHome').append(root);
        queue();
    }
    function syncCalendar() {
        const calendar=window.gfsIssueCalendar;
        const visible=!$('gfsPortalHome').hidden && !readLayout().hidden.includes('plan') && !$('tabIssueCalendarBtn').hidden;
        const dates=Array.from({length:5},(_,i)=>iso(selected+i*day));
        const years=[...new Set(dates.flatMap(date=>{const year=Number(date.slice(0,4));return date.slice(5,7)==='01'?[year,year-1]:[year];}))];
        calendar?.setDashboardActive(visible,years);
    }
    function changeWeek(start) {
        selected=start;
        render();
    }
    function changeAnnualYear(year) {
        selectedAnnualYear=year;
        render();
    }
    function queue() {
        if (pending) return;
        pending=true;
        requestAnimationFrame(()=>{pending=false;render();});
    }
    function source(key,status) {
        dataState[key]=status;
        queue();
    }
    function connection(status) {
        for (const key of Object.keys(dataState)) dataState[key]=status;
        queue();
    }
    function allowed(key) {
        return !$(ledger[key].tab).hidden;
    }
    const statusText = key => dataState[key]==='error' ? '조회 실패' : '조회 중';
    function panel(key) {
        const node=el('section','','gd-panel gd-'+key);
        node.append(el('h4',sections[key]));
        return node;
    }
    function plan() {
        const node=panel('plan');
        const title=node.querySelector('h4');
        const planHeader=el('div','','gd-plan-header');
        title.append(el('span','표시면 교체','gd-replacement-legend'));
        planHeader.append(title);
        const planControls=el('div','','gd-controls');
        planControls.append((()=>{const b=button('←',()=>changeWeek(selected-week),'gd-button gd-week-nav');b.setAttribute('aria-label','이전 주');return b;})(),
            el('span',compactWeekLabel(selected),'gd-week'),
            (()=>{const b=button('→',()=>changeWeek(selected+week),'gd-button gd-week-nav');b.setAttribute('aria-label','다음 주');return b;})(),
            button('이번 주',()=>changeWeek(monday(today())),'gd-button gd-this-week'));
        planHeader.append(planControls);
        node.prepend(planHeader);
        const calendar=window.gfsIssueCalendar;
        const calendarAvailable=!$('tabIssueCalendarBtn').hidden;
        const packing=window.gfsPackingRecords?.homePlan?.()||[];
        const grid=el('div','','gd-days');
        node.append(grid);
        for (const [i,label] of ['월','화','수','목','금'].entries()) {
            const date=iso(selected+i*day);
            const feed=calendar?.getPlan(Number(date.slice(0,4)));
            const column=el('div','','gd-day'+(date===today()?' gd-today':''));
            column.append(el('h5',label+'요일 · '+date.slice(5)));
            grid.append(column);
            const items=feed?.entries?.filter(item=>item.date===date)??[];
            const notes=feed?.notes?.filter(item=>item.date===date).map(item=>item.text)??[];
            const packingItems=packing.filter(item=>item.date===date);
            const replacementItems=dataState.replace==='ready'?replacements.filter(item=>{if(item.received===true)return false;const due=Date.parse(String(item.dueDate||'').slice(0,10)+'T00:00:00');return Number.isFinite(due)&&monday(iso(due))===selected+i*day;}).sort((a,b)=>String(a.dueDate).localeCompare(String(b.dueDate))):[];
            let message='';
            if (!calendarAvailable || !feed) message='연동 대상 기간 아님';
            else if (feed.failed) message='조회 실패';
            else if (!feed.entries) message='조회 중';
            else if (!items.length&&!notes.length) message='등록된 일정 없음';
            if (message && !packingItems.length) column.append(el('p',message,'gd-empty'));
            else {
                if(notes.length)column.append(el('p',notes.join(' · '),'gd-plan-note gd-empty'));
                if(!items.length&&!notes.length)column.append(el('p','등록된 일정 없음','gd-empty'));
                for (const item of items) {
                    const card=el('div','','gd-plan-item'+(item.done?' gd-done':''));
                    card.style.cssText='display:block;padding:3px 6px;margin-top:3px;line-height:1.25';
                    card.append(el('strong',item.name),el('small',' · '+item.quantityLabel+' · '+(item.done?'✓ 제작 완료':'제작 예정')));
                    column.append(card);
                }
            }
            for(const item of packingItems){
                const card=button('',()=>window.gfsPackingRecords?.showRecord(item.id),'gd-plan-item gd-packing-item');
                card.title=item.site+' · '+item.qty.toLocaleString('ko-KR')+' EA · 작업지시서 보기';
                const first=el('span','','gd-packing-first');
                first.append(el('span','계단표시면','gd-packing-badge'),el('strong',item.site,'gd-packing-site'));
                const due=/^\d{4}-\d{2}-\d{2}$/.test(String(item.due||''))?item.due.slice(5).replace('-','.'):item.due||'미정';
                const detail=el('small',item.qty.toLocaleString('ko-KR')+' EA · 납기 '+due+(item.boxes?' · '+item.boxes+'박스':''),'gd-packing-detail');
                card.append(first,detail);column.append(card);
            }
            for(const item of replacementItems){
                const card=el('div','','gd-plan-item gd-replacement-item');
                const model=String(item.item||'').trim();
                const name=model.replace(/^\s*[A-Z][A-Z0-9-]*\s*/i,'').replace(/^\s*\d+\s*/,'').replace(/^[_,-]+\s*/,'').trim()||model;
                const due=String(item.dueDate).slice(5,10).replace('-','/');
                const heading=el('div','','gd-replacement-heading');
                const badge=el('span','표시면','gd-replacement-badge');
                badge.style.cssText='display:inline-block;background:#e5dbff;color:#6334b6;border-radius:5px;padding:1px 5px;font-size:10px;font-weight:700;margin-right:5px;vertical-align:baseline';
                heading.append(badge,el('strong',name));
                card.style.cssText='display:grid;gap:1px;padding:3px 6px;margin-top:3px;line-height:1.25';
                card.append(heading,el('small',[(item.direction||''),(item.quantity||item.qty||0)+' EA',due+' 납기',item.useInventory?'사용':'미사용'].filter(Boolean).join(' · ')));
                column.append(card);
            }
        }
        return node;
    }
    function annualRange(year) {
        const start=year+'-01-01';
        const end=year<Number(today().slice(0,4))?year+'-12-31':year===Number(today().slice(0,4))?today():year+'-12-31';
        return start+' ~ '+end;
    }
    function annualControls() {
        const controls=el('div','','gd-controls');
        controls.append(button('이전 해',()=>changeAnnualYear(selectedAnnualYear-1)),
            el('strong',selectedAnnualYear+'년','gd-year-label'),
            button('다음 해',()=>changeAnnualYear(selectedAnnualYear+1)));
        return controls;
    }
    function annualDefects(year) {
        if(dataState.defect!=='ready') return null;
        const yearStart=year+'-01-01';
        const currentYear=Number(today().slice(0,4));
        const yearEnd=year<currentYear?year+'-12-31':year===currentYear?today():null;
        const rows=yearEnd?defects.filter(row=>row.date>=yearStart&&row.date<=yearEnd).slice().sort((a,b)=>a.date.localeCompare(b.date)):[];
        let cursor=0,produced=0,rejected=0;
        const months=Array.from({length:12},(_,i)=>{
            const monthStartDate=Date.UTC(year,i,1);
            const naturalEnd=iso(shiftMonth(monthStartDate,1)-day);
            const end=yearEnd&&naturalEnd>yearEnd?yearEnd:naturalEnd;
            if(!yearEnd||monthStartDate>Date.parse(today()+'T00:00:00Z')) return {month:i+1,produced:null,rejected:null,value:null};
            while(cursor<rows.length&&rows[cursor].date<=end){produced+=qty(rows[cursor].prodQty);rejected+=qty(rows[cursor].defectQty);cursor++;}
            return {month:i+1,produced,rejected,value:ratio(rejected,produced)};
        });
        let last={produced:0,rejected:0,value:null};
        for(const item of months) if(item.produced!==null) last=item;
        const byItem=new Map();
        for(const row of rows){
            const item=String(row.itemType||'').trim(),amount=qty(row.defectQty);
            if(!item||amount<=0)continue;
            byItem.set(item,(byItem.get(item)||0)+amount);
        }
        const top=[...byItem].map(([item,quantity])=>({item,quantity})).sort((a,b)=>b.quantity-a.quantity||a.item.localeCompare(b.item,'ko')).slice(0,3);
        return {months,...last,top};
    }
    function addTopRows(container,items,{tone='red',empty='등록 품목 없음'}={}) {
        const list=el('div','','gd-top3');
        if(!items.length){list.append(el('p',empty,'gd-empty'));container.append(list);return;}
        const max=Math.max(1,...items.map(item=>item.quantity));
        for(const [i,item] of items.entries()){
            const row=el('div','','gd-top3-row');
            const rank=el('span',String(i+1),'gd-top3-rank');
            const label=el('div','','gd-top3-name');
            if(item.detail){label.append(el('strong',item.item,'gd-top3-model'),el('small',item.detail,'gd-top3-detail'));}
            else label.append(el('strong',item.item,'gd-top3-model'));
            const amount=el('span',fmt.format(item.quantity)+' EA','gd-top3-amount');
            const track=el('span','','gd-top3-track');
            const bar=el('span','','gd-top3-bar gd-top3-'+tone);
            bar.style.width=(100*item.quantity/max)+'%';
            track.append(bar);
            row.append(rank,label,amount,track);
            list.append(row);
        }
        container.append(list);
    }
    function trend(data) {
        const node=panel('trend');
        node.classList.add('gd-summary-card','gd-defect-summary');
        const header=el('div','','gd-defect-header');
        header.append(node.querySelector('h4'),annualControls());
        node.prepend(header);
        if(!data){node.append(el('p',statusText('defect'),'gd-empty'));return node;}
        const metrics=el('div','','gd-summary-metrics gd-defect-metrics');
        const rate=data.value===null?null:Math.max(0,Math.min(100,data.value));
        const ring=el('div','','gd-summary-ring gd-defect-ring');
        ring.style.setProperty('--share',(rate??0)+'%');
        ring.setAttribute('role','img');
        ring.setAttribute('aria-label','연간 누적 불량률 '+percent(data.value));
        ring.append(el('strong',percent(data.value),'gd-summary-ring-label'));
        const stats=el('dl','','gd-summary-stats');
        const values=[['총 생산 수량',data.produced]];
        if(data.produced>=data.rejected)values.push(['정상 수량',data.produced-data.rejected]);
        values.push(['불량 수량',data.rejected]);
        for(const [label,value] of values){
            const row=el('div');
            row.append(el('dt',label),el('dd',fmt.format(value)+' EA'));
            stats.append(row);
        }
        metrics.append(ring,stats);
        const top=el('section','','gd-top-section');
        top.append(el('h5','불량 발생 품목 TOP 3','gd-top-title'));
        addTopRows(top,data.top||[],{tone:'red',empty:'불량 등록 내역 없음'});
        node.append(metrics,top);
        return node;
    }
    function usage() {
        const node=panel('use');
        node.classList.add('gd-summary-card','gd-stock-summary');
        if(dataState.replace!=='ready'){node.append(el('p',statusText('replace'),'gd-empty'));return node;}
        const rows=aggregateRemainingStock(replacements).filter(row=>Number(row.currentQty)>0)
            .sort((a,b)=>Number(b.currentQty)-Number(a.currentQty)||a.item.localeCompare(b.item,'ko')||a.type.localeCompare(b.type,'ko'));
        const total=rows.reduce((value,row)=>value+Number(row.currentQty||0),0);
        const metrics=el('div','','gd-stock-metrics');
        const totalStat=el('div','','gd-stock-total');
        totalStat.append(el('span','총 재사용 가능 재고'),el('strong',fmt.format(total)+' EA'));
        const countStat=el('div','','gd-stock-stat');
        countStat.append(el('span','보유 품목 수'),el('strong',fmt.format(rows.length)+' 종'));
        const inventoryLabel=row=>normalizeStockText(row.item).includes(normalizeStockText(row.type))?row.item:row.item+' · '+row.type;
        metrics.append(totalStat,countStat);
        const top=el('section','','gd-top-section');
        top.append(el('h5','보유 재고 품목 TOP 3','gd-top-title'));
        const topRows=rows.slice(0,3).map(row=>({item:row.item,detail:normalizeStockText(row.item).includes(normalizeStockText(row.type))?'':row.type,quantity:Number(row.currentQty)}));
        addTopRows(top,topRows,{tone:'green',empty:'보유 재고 없음'});
        node.append(metrics,top);
        return node;
    }
    function shortcutFilterPeriod(yearId,monthId) {const year=$(yearId)?.value,month=$(monthId)?.value;return [year?year+'년':'전체 기간',month?Number(month)+'월':'', '현재 조회 조건'].filter(Boolean).join(' · ');}
    function enableShortcutOrdering(host){
        if(host.dataset.gfsOrderReady)return;
        host.dataset.gfsOrderReady='true';
        const key='gfs.moduleOrder.v1',tiles=()=>[...host.querySelectorAll('.gfs-portal-tile')];
        let drag=null,suppressClick=false;
        const admin=()=>!!window.gfsLayoutAdmin?.();
        const apply=()=>{
            let saved=[];try{saved=JSON.parse(localStorage.getItem(key)||'[]')}catch(_){}
            const all=tiles(),byId=new Map(all.map(tile=>[tile.dataset.moduleKey,tile]));
            for(const id of saved){const tile=byId.get(id);if(tile)host.append(tile)}
        };
        apply();
        host.addEventListener('dragstart',e=>{const tile=e.target.closest('.gfs-portal-tile');if(!tile||!admin()){e.preventDefault();return}drag=tile;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',tile.dataset.moduleKey);tile.classList.add('gfs-shortcut-dragging')});
        host.addEventListener('dragover',e=>{if(!drag)return;const tile=e.target.closest('.gfs-portal-tile');if(!tile||tile===drag)return;e.preventDefault();host.querySelectorAll('.gfs-shortcut-drop').forEach(n=>n.classList.remove('gfs-shortcut-drop'));tile.classList.add('gfs-shortcut-drop')});
        host.addEventListener('drop',e=>{const tile=e.target.closest('.gfs-portal-tile');if(!drag||!tile||tile===drag)return;e.preventDefault();const rect=tile.getBoundingClientRect(),after=e.clientX>rect.left+rect.width/2;host.insertBefore(drag,after?tile.nextSibling:tile);const previous=JSON.parse(localStorage.getItem(key)||'[]'),visible=tiles().map(n=>n.dataset.moduleKey),merged=[...previous.filter(id=>!visible.includes(id))];let at=0;for(const id of previous){if(visible.includes(id)){merged.splice(Math.min(at++,merged.length),0,visible.shift())}}for(const id of visible)merged.push(id);localStorage.setItem(key,JSON.stringify(tiles().map(n=>n.dataset.moduleKey)));drag.classList.remove('gfs-shortcut-dragging');host.querySelectorAll('.gfs-shortcut-drop').forEach(n=>n.classList.remove('gfs-shortcut-drop'));suppressClick=true;setTimeout(()=>suppressClick=false,0);drag=null});
        host.addEventListener('dragend',()=>{drag?.classList.remove('gfs-shortcut-dragging');host.querySelectorAll('.gfs-shortcut-drop').forEach(n=>n.classList.remove('gfs-shortcut-drop'));drag=null});
        host.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopImmediatePropagation()}},true);
        const sync=()=>tiles().forEach(tile=>{tile.draggable=admin();tile.title=admin()?'드래그하여 메뉴 순서 변경':''});
        sync();setInterval(sync,1500);
    }
    function refreshShortcutMetrics(yearDefects) {
        const shortcutHost=document.querySelector('.gfs-home-shortcuts');
        if(!shortcutHost)return;
        enableShortcutOrdering(shortcutHost);
        const readyValue=(state,value)=>state==='ready'?value:state==='error'?'조회 실패':'불러오는 중';
        const summaries={
            issue:{label:'총 불출 요청 건수',period:shortcutFilterPeriod('issueYear','issueMonth'),state:dataState.issue,value:()=>fmt.format(issueFiltered().length)+'건',action:'품목별 TOP 3 보기 ↗',top3:'issue'},
            replace:{label:'총 교체 요청 건수',period:shortcutFilterPeriod('replaceFilterYear','replaceFilterMonth'),state:dataState.replace,value:()=>fmt.format(getFilteredReplacements().length)+'건',action:'품목별 TOP 3 보기 ↗',top3:'replace'},
            inventory:{label:'재사용 가능 재고 수량',period:'현재 보유 기준',state:dataState.replace,value:()=>{const rows=aggregateRemainingStock(replacements).filter(row=>Number(row.currentQty)>0);return fmt.format(rows.reduce((n,row)=>n+Number(row.currentQty||0),0))+' EA';},action:'품목별 TOP 3 보기 ↗',top3:'inventory'},
            defect:{label:'연간 누적 불량률',period:selectedAnnualYear+'년 누적',state:dataState.defect,value:()=>percent(yearDefects?.value??null),action:'품목별 TOP 3 보기 ↗',top3:'defect'},
            shipment:{label:'총 출하 요청 수량',period:'',state:'loading',value:()=>{const data=window.gfsShipment?.summary?.();return data?.ready?data.total:data?.permission?'권한 필요':data?.error?'조회 실패':'불러오는 중';},periodValue:()=>window.gfsShipment?.summary?.()?.period||'현재 출하 조회 조건',action:'품목별 TOP 3 보기 ↗',top3:'shipment'},
            issueCalendar:{label:'주간 생산 일정',period:compactWeekLabel(selected),state:'ready',value:()=>{const calendar=window.gfsIssueCalendar;let count=0,ready=true;for(let i=0;i<5;i++){const date=iso(selected+i*day),feed=calendar?.getPlan(Number(date.slice(0,4)));if(!feed||feed.failed||!feed.entries){ready=false;continue;}count+=feed.entries.filter(item=>item.date===date).length+(feed.notes?.filter(item=>item.date===date).length||0);}return ready?fmt.format(count)+'건':calendar?'조회 중':'연동 대기';},action:'달력 보기 ↗',route:'issueCalendar'},
            calc:{label:'생산·인원 계산',period:'계산기에서 조건 입력',state:'ready',value:()=> '입력 후 계산',action:'계산기 실행 ↗',route:'calc'}
        };
        for(const card of shortcutHost.querySelectorAll('[data-module-key]')){
            const key=card.dataset.moduleKey,config=summaries[key];
            if(!config)continue;
            card.querySelector('.gfs-shortcut-summary')?.remove();
            const summary=el('div','','gfs-shortcut-summary');
            summary.append(el('span',config.label,'gfs-shortcut-label'));
            let value;
            try{value=config.value();}catch{value='조회 실패';}
            summary.append(el('strong',value,'gfs-shortcut-value'));
            const period=typeof config.periodValue==='function'?config.periodValue():config.period;
            summary.append(el('small',period||'','gfs-shortcut-period'));
            const action=button(config.action,ev=>{
                ev.stopPropagation();
                if(config.top3)window.gfsOpenTop3?.(config.top3);
                else if(config.route)window.switchTab?.(config.route);
            },'gfs-shortcut-action');
            action.setAttribute('aria-label',config.action);
            if(key==='shipment'&&window.gfsShipment?.summary?.()?.permission)action.disabled=true;
            action.addEventListener('keydown',ev=>ev.stopPropagation());
            summary.append(action);
            card.append(summary);
            card.setAttribute('aria-label',(card.querySelector('.module-copy strong')?.textContent||'')+' · '+config.label+' '+value+' · '+(period||''));
        }
    }
    let memoPanel=null;
    function personalMemo(){
        if(memoPanel)return memoPanel;
        const node=el('section','','gd-panel gd-home-memo');
        const header=el('div','','gd-memo-header');
        const heading=el('div','','gd-memo-heading');
        const icon=el('span','✎','gd-memo-icon');icon.setAttribute('aria-hidden','true');
        heading.append(icon,el('h4','업무 메모장'));header.append(heading);
        const field=el('textarea','','gd-memo-input');
        field.placeholder='공용 업무 메모';field.readOnly=true;field.maxLength=10000;
        field.spellcheck=false;field.setAttribute('spellcheck','false');
        field.wrap='soft';field.setAttribute('enterkeyhint','enter');
        field.style.whiteSpace='pre-wrap';field.style.overflowWrap='break-word';
        field.setAttribute('aria-label','공용 업무 메모');
        const status=el('small','클라우드 연결 대기','gd-memo-badge');
        status.setAttribute('role','status');status.setAttribute('aria-live','polite');
        const clearButton=button('메모 지우기',()=>{
            if(field.readOnly||!field.value)return;
            if(!confirm('공용 메모 내용을 모두 지울까요?'))return;
            field.value='';field.dispatchEvent(new Event('input',{bubbles:true}));
            clearTimeout(timer);save();
        },'gd-memo-clear');
        clearButton.disabled=true;header.append(clearButton);
        const syncClear=()=>{clearButton.disabled=field.readOnly||!field.value;};
        const retry=button('다시 연결',()=>connect(),'gd-button');retry.hidden=true;
        let ref=null,unsubscribe=null,ready=false,dirty=false,saving=false,base='',revision=0,timer=null,conflict=false;
        let approvedUid=null;
        const operator=()=>{try{return !!approvedUid&&firebase.auth().currentUser?.uid===approvedUid;}catch(_){return false;}};
        const permission=()=>{field.readOnly=!ready||!operator()||conflict;
            syncClear();
            if(!field.readOnly&&status.textContent==='공용 메모 · 조회 전용')status.textContent='공용 메모 · 자동저장';
        };
        const connect=()=>{if(unsubscribe)unsubscribe();ready=false;permission();try{
            ref=firebase.firestore().collection('gfs_home_memos').doc('shared');
            unsubscribe=ref.onSnapshot({includeMetadataChanges:true},snap=>{
                if(snap.metadata.hasPendingWrites||snap.metadata.fromCache)return;
                const d=snap.data()||{}, incoming=String(d.text||''), rev=Number(d.revision||0);
                if(dirty&&rev!==revision&&incoming!==base&&!saving){conflict=true;status.textContent='다른 사용자가 수정했습니다. 입력 내용을 복사한 후 다시 불러오세요.';retry.hidden=false;permission();return;}
                if(!dirty&&!saving){field.value=incoming;base=incoming;revision=rev;}
                ready=true;retry.hidden=true;permission();
                if(!dirty&&!saving)status.textContent=operator()?'공용 메모 · 자동저장':'공용 메모 · 조회 전용';
            },e=>{ready=false;permission();status.textContent=e.code==='permission-denied'?'공용 메모 접근 권한 확인 필요 · 승인 상태 및 Firebase 규칙 확인':'공용 메모 연결 실패 · '+(e.code||'연결 오류');retry.hidden=false;});
        }catch(_){status.textContent='클라우드 연결 대기';retry.hidden=false;}};
        retry.onclick=()=>{if(dirty&&!confirm('저장되지 않은 입력을 버리고 최신 메모를 불러올까요?'))return;dirty=false;conflict=false;clearTimeout(timer);connect();};
        async function save(){
            if(!dirty||saving||conflict||!ready||!operator())return;
            const value=field.value, expected=revision, user=firebase.auth().currentUser;
            saving=true;status.textContent='저장 중…';
            try{
                await firebase.firestore().runTransaction(async tx=>{
                    const snap=await tx.get(ref),d=snap.data()||{};
                    if(Number(d.revision||0)!==expected)throw Error('memo-conflict');
                    const profile=await tx.get(firebase.firestore().collection('gfs_users').doc(user.uid));
                    const p=profile.data()||{};
                    if(p.active!==true||!['admin','editor'].includes(p.role))throw Error('memo-permission');
                    if(snap.exists)tx.set(ref.collection('history').doc(String(expected)),d);
                    tx.set(ref,{text:value,revision:expected+1,updatedBy:user.uid,updatedByName:String(p.name||'회원'),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
                });
                base=value;revision=expected+1;dirty=field.value!==value;status.textContent='공용 메모 · 자동저장 완료';
            }catch(e){conflict=e.message==='memo-conflict';status.textContent=conflict?'동시 수정 충돌 · 입력을 복사 후 다시 연결하세요':'저장 실패 · 입력 내용 유지';retry.hidden=false;}
            finally{saving=false;permission();if(dirty&&!conflict&&field.value!==value)timer=setTimeout(save,700);}
        }
        field.addEventListener('input',()=>{syncClear();dirty=true;status.textContent='저장 대기…';clearTimeout(timer);timer=setTimeout(save,700);});
        field.addEventListener('blur',()=>{clearTimeout(timer);save();});
        node.append(header,field,status,retry);memoPanel=node;
        const statusObserver=new MutationObserver(()=>{
            const t=status.textContent;
            status.dataset.tone=/실패|충돌|권한|확인 필요|로그인|연결 대기/.test(t)?'warn':/저장 완료|자동저장$/.test(t)?'ok':/저장 중|저장 대기/.test(t)?'busy':'muted';
        });statusObserver.observe(status,{childList:true,characterData:true,subtree:true});
        let lastUser=null;
        setInterval(()=>{try{const uid=firebase.auth().currentUser?.uid||'';if(uid!==lastUser){if(lastUser!==null){clearTimeout(timer);dirty=false;conflict=false;field.value='';base='';revision=0;}lastUser=uid;approvedUid=null;if(uid)firebase.firestore().collection('gfs_users').doc(uid).get({source:'server'}).then(s=>{const p=s.data()||{};if(firebase.auth().currentUser?.uid===uid&&p.active===true&&['admin','editor'].includes(p.role))approvedUid=uid;permission();}).catch(()=>{});if(!dirty&&!saving)connect();}permission();}catch(_){}},1000);
        connect();return node;
    }
    let mobileWorkExpanded=false;
    function mobileWorkGroup(work,hasWork){
        const group=el('div','','gd-mobile-work-group');
        const body=el('div','','gd-mobile-work-body');body.id='gd-mobile-work-body';
        const toggle=button('',()=>{
            mobileWorkExpanded=!mobileWorkExpanded;
            sync();
        },'gd-mobile-work-toggle');
        const label=el('strong','업무 확인 · 업무 메모');
        const hint=el('span','');
        function sync(){
            group.classList.toggle('is-expanded',mobileWorkExpanded);
            toggle.setAttribute('aria-expanded',String(mobileWorkExpanded));
            hint.textContent=mobileWorkExpanded?'접기 ▴':'상세 보기 ▾';
        }
        toggle.setAttribute('aria-controls',body.id);toggle.append(label,hint);sync();
        if(hasWork)body.append(work);
        body.append(personalMemo());group.append(toggle,body);return group;
    }
    function workItems(repeat,now,rows){
        const time=Date.parse(now),groups=new Map(),items=[];
        for(const r of rows){
            const date=String(repeat?r.date:r.requestDate),ms=Date.parse(date);
            if(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(ms)||iso(ms)!==date)continue;
            const age=(time-ms)/day;
            if(!repeat){
                if(r.received!==true&&age>=14)items.push({name:[r.erpCode,r.item].filter(Boolean).join(' ')||'품목 미등록',detail:'요청일 '+date+' · '+age+'일 경과 · 납기 '+(r.dueDate||'미등록'),age});
                continue;
            }
            const name=String(r.itemType||'').trim(),cause=String(r.defectCause||'').trim();
            if(age<0||age>=30||!name||!cause||!(Number(r.defectQty)>0))continue;
            const key=JSON.stringify([name,cause.replace(/\s*,\s*/g,',')]);
            if(!groups.has(key))groups.set(key,{name,cause,dates:new Set(),total:0});
            const g=groups.get(key);g.dates.add(date);g.total+=Number(r.defectQty);
        }
        if(!repeat)return items.sort((a,b)=>b.age-a.age);
        return [...groups.values()].filter(g=>g.dates.size>=3).sort((a,b)=>b.dates.size-a.dates.size||b.total-a.total)
            .map(g=>({name:g.name,detail:g.cause+' · '+g.dates.size+'일 발생 · '+g.total+' EA\n'+[...g.dates].sort().join(', ')}));
    }
    const workDescriptions={
        '제품 미입고':'표시면 교체 요청 중 입고 완료로 표시되지 않은 건입니다.',
        '검정일 미등록':'2026년 12월 1일 이후 요청 건 중 검정일이 등록되지 않은 건입니다.',
        '납기 경과·미입고':'납기일이 지났고 아직 입고되지 않은 표시면 교체 건입니다.',
        '반복 불량 발생':'최근 30일 중 동일 품목·원인이 3일 이상 발생한 경우입니다.',
        '일신비츠온 납기 임박':'오늘부터 3일 이내 납기인 출하요청입니다. 출하 완료 여부는 반영하지 않습니다.'
    };
    function showWorkItems(label,repeat,items,navigate,count=items.length,navigateLabel='상세 내역 보기'){
        const dlg=el('dialog');
        dlg.style.cssText='margin:auto;width:min(92vw,580px);max-height:80dvh;overflow:auto;border:1px solid #d8e3ef;border-radius:15px;padding:0 18px 16px;color:#17385b;background:white;overflow-wrap:anywhere';
        const head=el('div');head.style.cssText='position:sticky;top:0;display:flex;align-items:center;justify-content:space-between;background:white;padding:12px 0';
        head.append(el('strong',label+' · '+count+'건'),button('닫기',()=>dlg.close()));
        dlg.setAttribute('aria-label',label);
        dlg.append(head,el('p',workDescriptions[label]||'해당 업무의 등록 내역입니다.'));
        if(navigate){
            const link=button(navigateLabel,()=>{dlg.close();navigate()});
            link.style.cssText='margin-top:12px;padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;color:#17385b';dlg.append(link);
        }
        if(!navigate&&!items.length)dlg.append(el('p','해당 내역이 없습니다.'));
        for(const item of items){
            const card=el('div');card.style.cssText='border-top:1px solid #dbe5f0;margin-top:12px;padding-top:12px';
            if(label==='일신비츠온 납기 임박'){
                const line=el('div');line.style.cssText='display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px';
                const spec=el('strong',String(item.spec||'').trim().replace(/\s*,\s*|\n+/g,' · ')||'규격 미등록');
                const code=el('span',item.code||item.name);const amount=el('strong',fmt.format(qty(item.quantity))+' '+(item.unit||''));
                line.append(spec,code,amount);
                const due=el('p','납기 '+(item.dueDate?item.dueDate.slice(5).replace('-','/'):'미등록')+' · '+(item.daysLeft===0?'오늘':item.daysLeft+'일 남음'));
                due.style.cssText='font-size:14px;color:#475569;margin-top:5px';card.append(line,due);
            }else{
                const info=el('p',item.detail);info.style.cssText='white-space:pre-line;font-size:14px;color:#475569;margin-top:5px';
                card.append(el('strong',item.name),info);
            }
            dlg.append(card);
        }
        dlg.onclose=()=>dlg.remove();document.body.append(dlg);dlg.showModal();
    }
    function render() {
        if ($('gfsPortalHome').hidden) return;
        syncCalendar();
        const yearDefects=annualDefects(selectedAnnualYear);
        refreshShortcutMetrics(yearDefects);
        const {order,hidden}=readLayout();
        const builders={plan,trend:()=>allowed('defect')?trend(yearDefects):null,
            use:()=>allowed('replace')?usage():null};
        const content=[];
        for(const key of order){
            if(hidden.includes(key))continue;
            if(builders[key]){const built=builders[key]();if(built)content.push(built);}
        }
        const work=el('section','','gd-panel gd-work-check');
        work.append(el('h4','업무 확인 사항'));
        function addCheck(key,label,value,filter,items){
            if(!allowed(key))return;
            const ready=dataState[key]==='ready';
            const b=button('',()=>{if(!allowed(key))return;
                const navigate=()=>{
                    window.switchTab?.(key);
                    if(key==='replace'){resetReplacementFilter();$('replaceFilterReceipt').value=filter;renderReplacementTable()}
                    else{issueReset();$('issueFilterInspection').value=filter;renderIssue()}
                };
                if(items)return showWorkItems(label,filter==="repeat",items,filter==='pending'?navigate:()=>window.switchTab?.(key),items.length,filter==='pending'?'교체 리스트 상세 보기':'상세 내역 보기');
                navigate();
            },'gd-work-action');
            const count=ready?value():null;
            const labelBox=el('span','','gd-work-label');labelBox.append(el('span',label));
            if(filter==='managedMissing')labelBox.append(el('small','2026.12.01 이후 요청 건'));
            b.dataset.tone=count===0||count===null?'zero':filter==='late'?'danger':'warn';
            const arrow=el('span','›','gd-work-arrow');arrow.setAttribute('aria-hidden','true');
            b.append(labelBox,el('strong',ready?fmt.format(count)+'건':statusText(key),'gd-work-value'),arrow);b.disabled=!ready;work.append(b);
        }
        const pendingProducts=dataState.replace==='ready'?replacements.filter(x=>x.received!==true).map(x=>({
            name:String(x.item||'품목 미등록'),
            detail:[fmt.format(qty(x.qty))+' EA · 납기 '+(x.dueDate||'미등록'),'현장 '+(x.siteName||'미등록'),'출고이동요청번호 '+(x.reqNo||'미등록')].join('\n')
        })):[];
        addCheck('replace','제품 미입고',()=>pendingProducts.length,'pending',pendingProducts);
        addCheck('issue','검정일 미등록',()=>issueRows.filter(gfsManagedInspectionMissing).length,'managedMissing');
        addCheck('replace','납기 경과·미입고',()=>replacements.filter(x=>x.received!==true&&/^\d{4}-\d{2}-\d{2}$/.test(String(x.dueDate||''))&&x.dueDate<today()).length,'late');
        for(const [key,label,filter] of [['defect','반복 불량 발생','repeat']]){
            if(!allowed(key))continue;
            const items=dataState[key]==='ready'?workItems(filter==='repeat',today(),key==='defect'?defects:replacements):[];
            addCheck(key,label,()=>items.length,filter,items);
        }
        if(!$('tabShipmentBtn').hidden){
            const due=window.gfsShipment?.dueSoon?.();
            const b=button('',()=>{if(due?.ready)showWorkItems('일신비츠온 납기 임박',false,due.items,()=>window.switchTab?.('shipment'))},'gd-work-action');
            b.dataset.tone=due?.items?.length?'blue':'zero';b.disabled=!due?.ready;
            b.append(el('span','일신비츠온 납기 임박','gd-work-label'),el('strong',due?.ready?fmt.format(due.items.length)+'건':due?.error?'조회 실패':'조회 중','gd-work-value'),el('span','›','gd-work-arrow'));work.append(b);
        }
        const hasWork=work.children.length>1;
        for(const node of content){
            const kind=node.classList.contains('gd-trend')?'trend':node.classList.contains('gd-use')?'use':node.classList.contains('gd-work-check')?'work':null;
            if(!kind||kind==='work')continue;
            const title={trend:'연간 불량 현황',use:'표시면 재사용 가능 재고',work:'업무 확인 사항'}[kind];
            const value=kind==='trend'?(node.querySelector('.gd-summary-ring-label')?.textContent||node.querySelector('.gd-empty')?.textContent||'조회 중'):kind==='use'?(node.querySelector('.gd-stock-total strong')?.textContent||node.querySelector('.gd-empty')?.textContent||'조회 중'):'상세 확인';
            const toggle=button('',()=>{const expanded=node.classList.toggle('gd-mobile-expanded');toggle.setAttribute('aria-expanded',String(expanded));hint.textContent=expanded?'접기 ▴':'상세 보기 ▾';},'gd-mobile-summary-toggle');
            const hint=el('span','상세 보기 ▾');
            const expanded=!!panels.querySelector('.gd-mobile-compact.gd-mobile-expanded[data-mobile-kind="'+kind+'"]');
            node.dataset.mobileKind=kind;node.classList.add('gd-mobile-compact');node.classList.toggle('gd-mobile-expanded',expanded);
            toggle.setAttribute('aria-expanded',String(expanded));hint.textContent=expanded?'접기 ▴':'상세 보기 ▾';
            toggle.append(el('span',title),el('strong',value),hint);node.prepend(toggle);
        }
        content.push(mobileWorkGroup(work,hasWork));
        const active=document.activeElement, memoFocused=active===memoPanel.querySelector('textarea');
        const start=memoFocused?active.selectionStart:0,end=memoFocused?active.selectionEnd:0;
        panels.replaceChildren(...content);
        if(memoFocused){active.focus({preventScroll:true});active.setSelectionRange(start,end);}
    }

    window.gfsHomeDashboard={mount,queue,source,connection,
        setHome(show){if(show)queue();else window.gfsIssueCalendar?.setDashboardActive(false);}};
    mount();
})();
