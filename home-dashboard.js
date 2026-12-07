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
    const monthStart = date => {const value=new Date(typeof date==='number'?date:date+'T00:00:00Z');return Date.UTC(value.getUTCFullYear(),value.getUTCMonth(),1);};
    const shiftMonth = (start,offset) => {const value=new Date(start);return Date.UTC(value.getUTCFullYear(),value.getUTCMonth()+offset,1);};
    const monthRange = start => iso(start)+' ~ '+iso(shiftMonth(start,1)-day);
    const monthLabel = start => {const value=new Date(start);return value.getUTCFullYear()+'년 '+(value.getUTCMonth()+1)+'월';};
    const monthKey = start => {const value=new Date(start);return String(value.getUTCFullYear()).slice(-2)+'/'+String(value.getUTCMonth()+1).padStart(2,'0');};
    const inMonth = (date,start) => Boolean(date && date >= iso(start) && date < iso(shiftMonth(start,1)));
    const qty = n => Number(n) || 0;
    const sum = (rows,key) => rows.reduce((total,row) => total+qty(row[key]),0);
    const ratio = (a,b) => b>0 ? 100*a/b : null;
    const percent = n => n===null ? '집계 대상 없음' : fmt.format(n)+'%';
    const layoutKey = 'gfs_dashboard_layout_v1';
    const sections = {
        issue:'불출 요청', replace:'표시면 교체', stock:'잔여재고 활용률', defect:'불량률',
        plan:'주간 불출 계획', trend:'연간 불량 현황', use:'표시면 재사용 가능 재고 현황'
    };
    const defaults = Object.keys(sections);
    function readLayout() {
        try {
            const data = JSON.parse(localStorage.getItem(layoutKey));
            const order = Array.isArray(data?.order) ? data.order.filter(key => defaults.includes(key)) : [];
            return {order:[...new Set([...order,...defaults])],hidden:Array.isArray(data?.hidden) ? data.hidden : []};
        } catch {
            return {order:defaults,hidden:[]};
        }
    }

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
    let selected=monday(today()), selectedMonth=monthStart(today()), selectedAnnualYear=Number(today().slice(0,4)), pending=false;
    const root=el('section','','gd-dashboard no-print');
    root.setAttribute('aria-label','월간 제조 업무 현황');
    root.setAttribute('aria-live','off');
    const toolbar=el('div','','gd-panel gd-toolbar');
    const heading=el('div');
    const periodText=el('p','','gd-week');
    periodText.setAttribute('aria-live','polite');
    heading.append(el('h3','월간 제조 업무 현황'),periodText);
    const controls=el('div','','gd-controls');
    const panels=el('div','','gd-grid');
    root.append(toolbar,panels);
    toolbar.append(heading,controls);
    controls.append(button('이전 달',()=>changeMonth(shiftMonth(selectedMonth,-1))),
        button('이번 달',()=>changeMonth(monthStart(today()))),
        button('다음 달',()=>changeMonth(shiftMonth(selectedMonth,1))));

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
    function changeMonth(start) {
        selectedMonth=start;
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
    function aggregate(start) {
        const issues=allowed('issue') && dataState.issue==='ready' ? issueRows.filter(row=>inMonth(row.date,start)) : null;
        const changes=allowed('replace') && dataState.replace==='ready' ? replacements.filter(row=>inMonth(row.requestDate,start)) : null;
        const quality=allowed('defect') && dataState.defect==='ready' ? defects.filter(row=>inMonth(row.date,start)) : null;
        const total=changes ? sum(changes,'qty') : null;
        const used=changes ? sum(changes.filter(row=>normalizeStockText(row.useRemainingStock)==='사용'),'qty') : null;
        const produced=quality ? sum(quality,'prodQty') : null;
        const rejected=quality ? sum(quality,'defectQty') : null;
        return {issues,changes,total,used,produced,rejected,
            issue:issues?.length??null, replace:changes?.length??null, stock:ratio(used,total), defect:ratio(rejected,produced)};
    }
    const statusText = key => dataState[key]==='error' ? '조회 실패' : '조회 중';
    function delta(value,previous,rate) {
        if (value===null || previous===null) return '전월 비교 없음';
        const diff=Number((value-previous).toFixed(2));
        return '전월 대비 '+(diff>0?'+':'')+fmt.format(diff)+(rate?' %p':'건');
    }
    function kpi(key,current,previous) {
        const target=key==='stock'?'replace':key;
        const rate=key==='stock'||key==='defect';
        const value=current[key];
        const state=dataState[target];
        const card=el('article','','gd-panel gd-kpi gd-'+key);
        card.append(el('span',sections[key],'gd-kpi-name'),
            el('strong',state==='ready'?(rate?percent(value):fmt.format(value)+'건'):statusText(target),'gd-value'),
            el('small',delta(value,previous[key],rate)));
        return card;
    }
    function panel(key) {
        const node=el('section','','gd-panel gd-'+key);
        node.append(el('h4',sections[key]));
        return node;
    }
    function plan() {
        const node=panel('plan');
        const title=node.querySelector('h4');
        const planHeader=el('div','','gd-plan-header');
        planHeader.append(title);
        const planControls=el('div','','gd-controls');
        planControls.append(button('이전 주',()=>changeWeek(selected-week)),
            el('span',weekLabel(selected)+' · '+range(selected),'gd-week'),
            button('다음 주',()=>changeWeek(selected+week)),
            button('이번 주',()=>changeWeek(monday(today()))));
        planHeader.append(planControls);
        node.prepend(planHeader);
        const calendar=window.gfsIssueCalendar;
        const calendarAvailable=!$('tabIssueCalendarBtn').hidden;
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
            let message='';
            if (!calendarAvailable || !feed) message='연동 대상 기간 아님';
            else if (feed.failed) message='조회 실패';
            else if (!feed.entries) message='조회 중';
            else if (!items.length&&!notes.length) message='등록된 일정 없음';
            if (message) column.append(el('p',message,'gd-empty'));
            else {
                if(notes.length)column.append(el('p',notes.join(' · '),'gd-plan-note gd-empty'));
                if(!items.length&&!notes.length)column.append(el('p','등록된 일정 없음','gd-empty'));
                for (const item of items) {
                    const card=el('div','','gd-plan-item'+(item.done?' gd-done':''));
                    card.append(el('strong',item.name),el('span',item.quantityLabel),
                        el('small',item.done?'✓ 제작 완료':'제작 예정'));
                    column.append(card);
                }
            }
        }
        return node;
    }
    function annualRange(year) {
        const start=year+'-01-01';
        const end=year<Number(today().slice(0,4))?year+'-12-31':year===Number(today().slice(0,4))?today():year+'-12-31';
        return start+' ~ '+end;
    }
    function annualToolbar() {
        const node=el('section','','gd-panel gd-toolbar gd-annual-toolbar');
        const heading=el('div');
        heading.append(el('h3','연간 제조 실적 현황'),el('p','연도 선택은 불량 현황에만 적용 · '+annualRange(selectedAnnualYear),'gd-week'));
        const controls=el('div','','gd-controls');
        controls.append(button('이전 해',()=>changeAnnualYear(selectedAnnualYear-1)),
            el('strong',selectedAnnualYear+'년','gd-year-label'),
            button('다음 해',()=>changeAnnualYear(selectedAnnualYear+1)));
        node.append(heading,controls);
        return node;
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
            const label=el('strong',item.item,'gd-top3-name');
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
        const leader=rows[0];
        const leadStat=el('div','','gd-stock-stat gd-stock-leader');
        leadStat.append(el('span','최다 보유 품목'),el('strong',leader?inventoryLabel(leader):'없음'));
        metrics.append(totalStat,countStat,leadStat);
        const top=el('section','','gd-top-section');
        top.append(el('h5','보유 재고 품목 TOP 3','gd-top-title'));
        const topRows=rows.slice(0,3).map(row=>({item:inventoryLabel(row),quantity:Number(row.currentQty)}));
        addTopRows(top,topRows,{tone:'green',empty:'보유 재고 없음'});
        node.append(metrics,top);
        return node;
    }
    function shortcutFilterPeriod(yearId,monthId) {const year=$(yearId)?.value,month=$(monthId)?.value;return [year?year+'년':'전체 기간',month?Number(month)+'월':'', '현재 조회 조건'].filter(Boolean).join(' · ');}
    function refreshShortcutMetrics(yearDefects) {
        const shortcutHost=document.querySelector('.gfs-home-shortcuts');
        if(!shortcutHost)return;
        const readyValue=(state,value)=>state==='ready'?value:state==='error'?'조회 실패':'불러오는 중';
        const summaries={
            issue:{label:'총 불출 요청 건수',period:shortcutFilterPeriod('issueYear','issueMonth'),state:dataState.issue,value:()=>fmt.format(issueFiltered().length)+'건',action:'품목별 TOP 3 보기 ↗',top3:'issue'},
            replace:{label:'총 교체 요청 건수',period:shortcutFilterPeriod('replaceFilterYear','replaceFilterMonth'),state:dataState.replace,value:()=>fmt.format(getFilteredReplacements().length)+'건',action:'품목별 TOP 3 보기 ↗',top3:'replace'},
            inventory:{label:'재사용 가능 재고 수량',period:'현재 보유 기준',state:dataState.replace,value:()=>{const rows=aggregateRemainingStock(replacements).filter(row=>Number(row.currentQty)>0);return fmt.format(rows.reduce((n,row)=>n+Number(row.currentQty||0),0))+' EA';},action:'품목별 TOP 3 보기 ↗',top3:'inventory'},
            defect:{label:'연간 누적 불량률',period:selectedAnnualYear+'년 누적',state:dataState.defect,value:()=>percent(yearDefects?.value??null),action:'품목별 TOP 3 보기 ↗',top3:'defect'},
            shipment:{label:'총 출하 요청 수량',period:'',state:'loading',value:()=>{const data=window.gfsShipment?.summary?.();return data?.ready?data.total:data?.permission?'권한 필요':data?.error?'조회 실패':'불러오는 중';},periodValue:()=>window.gfsShipment?.summary?.()?.period||'현재 출하 조회 조건',action:'품목별 TOP 3 보기 ↗',top3:'shipment'},
            issueCalendar:{label:'주간 생산 일정',period:weekLabel(selected)+' · '+range(selected),state:'ready',value:()=>{const calendar=window.gfsIssueCalendar;let count=0,ready=true;for(let i=0;i<5;i++){const date=iso(selected+i*day),feed=calendar?.getPlan(Number(date.slice(0,4)));if(!feed||feed.failed||!feed.entries){ready=false;continue;}count+=feed.entries.filter(item=>item.date===date).length+(feed.notes?.filter(item=>item.date===date).length||0);}return ready?fmt.format(count)+'건':calendar?'조회 중':'연동 대기';},action:'달력 보기 ↗',route:'issueCalendar'},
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
    function render() {
        if ($('gfsPortalHome').hidden) return;
        syncCalendar();
        periodText.textContent=monthLabel(selectedMonth)+' · '+monthRange(selectedMonth);
        const current=aggregate(selectedMonth), previous=aggregate(shiftMonth(selectedMonth,-1));
        const yearDefects=annualDefects(selectedAnnualYear);
        refreshShortcutMetrics(yearDefects);
        const {order,hidden}=readLayout();
        const builders={plan,trend:()=>allowed('defect')?trend(yearDefects):null,
            use:()=>allowed('replace')?usage():null};
        const content=[];
        let annualHeadingAdded=false;
        for(const key of order){
            if(hidden.includes(key))continue;
            if(!annualHeadingAdded&&key==='trend'&&allowed('defect')){
                content.push(annualToolbar());
                annualHeadingAdded=true;
            }
            if(builders[key]){const built=builders[key]();if(built)content.push(built);}
            else if(allowed(key==='stock'?'replace':key))content.push(kpi(key,current,previous));
        }
        panels.replaceChildren(...content);
    }

    function editLayout() {
        if (!window.gfsLayoutAdmin?.()) return;
        const dialog=el('dialog','','gd-dialog');
        const {order,hidden}=readLayout();
        const list=el('div','','gd-layout-list');
        const message=el('p');
        message.setAttribute('role','status');
        function renderList() {
            list.replaceChildren(...order.map((key,index)=>{
                const row=el('div');
                const label=el('label');
                const check=el('input');
                check.type='checkbox';
                check.checked=!hidden.includes(key);
                check.onchange=()=>{if(check.checked)hidden.splice(hidden.indexOf(key),1);else hidden.push(key);};
                label.append(check,document.createTextNode(sections[key]));
                const move=direction=>{
                    const target=index+direction;
                    [order[index],order[target]]=[order[target],order[index]];
                    renderList();
                    list.children[target].querySelectorAll('button')[direction<0?0:1].focus();
                };
                const up=button('위로',()=>move(-1)), down=button('아래로',()=>move(1));
                up.disabled=index===0;
                down.disabled=index===order.length-1;
                row.append(label,up,down);
                return row;
            }));
        }
        renderList();
        const close=button('닫기',()=>dialog.close());
        const save=button('공통 설정 저장',async()=>{
            if(!window.gfsLayoutAdmin?.())return;
            const previous=localStorage.getItem(layoutKey);
            save.disabled=close.disabled=true;
            try {
                localStorage.setItem(layoutKey,JSON.stringify({order,hidden}));
                await window.gfsSaveSharedLayout();
                render();
                dialog.close();
            } catch(e) {
                if(previous===null)localStorage.removeItem(layoutKey);
                else localStorage.setItem(layoutKey,previous);
                message.textContent='저장 실패 · '+e.message;
            } finally {save.disabled=close.disabled=false;}
        });
        dialog.addEventListener('cancel',e=>{if(save.disabled)e.preventDefault();});
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        const actions=el('div','','gd-controls');
        actions.append(close,save);
        dialog.append(el('h3','대시보드 공통 설정'),list,message,actions);
        document.body.append(dialog);
        dialog.showModal();
    }
    const settings=button('대시보드 공통 설정',editLayout,'gd-button gd-admin');
    document.querySelector('.gfs-settings-custom')?.append(settings);
    window.gfsHomeDashboard={mount,queue,source,connection,
        setHome(show){if(show)queue();else window.gfsIssueCalendar?.setDashboardActive(false);}};
    mount();
})();
