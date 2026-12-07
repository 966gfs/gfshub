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
        plan:'주간 불출 계획', trend:'연간 불량률 추이', use:'표시면 잔여재고 활용 현황'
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
        const grid=el('div','','gd-days');
        const link=button('불출 달력 바로가기',()=>{
            const date=Array.from({length:5},(_,i)=>iso(selected+i*day)).find(date=>calendar?.getPlan(Number(date.slice(0,4))).entries);
            window.switchTab('issueCalendar');
            if(date)requestAnimationFrame(()=>calendar.showDate(date));
        });
        link.disabled=$('tabIssueCalendarBtn').hidden;
        node.append(link,grid);
        for (const [i,label] of ['월','화','수','목','금'].entries()) {
            const date=iso(selected+i*day);
            const feed=calendar?.getPlan(Number(date.slice(0,4)));
            const column=el('div','','gd-day'+(date===today()?' gd-today':''));
            column.append(el('h5',label+'요일 · '+date.slice(5)));
            grid.append(column);
            const items=feed?.entries?.filter(item=>item.date===date)??[];
            const notes=feed?.notes?.filter(item=>item.date===date).map(item=>item.text)??[];
            let message='';
            if (link.disabled || !feed) message='연동 대상 기간 아님';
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
        heading.append(el('h3','연간 제조 실적 현황'),el('p',annualRange(selectedAnnualYear)+' 누적','gd-week'));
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
        return {months,...last};
    }
    function annualReplacements(year) {
        if(dataState.replace!=='ready') return null;
        const currentYear=Number(today().slice(0,4));
        const end=year<currentYear?year+'-12-31':year===currentYear?today():null;
        const rows=end?replacements.filter(row=>row.requestDate>=year+'-01-01'&&row.requestDate<=end):[];
        const total=sum(rows,'qty');
        const used=sum(rows.filter(row=>normalizeStockText(row.useRemainingStock)==='사용'),'qty');
        return {total,used,stock:ratio(used,total)};
    }
    function trend(data) {
        const node=panel('trend');
        if(!data) {node.append(el('p',statusText('defect')));return node;}
        node.append(el('p',percent(data.value)+' · 누적 불량 '+fmt.format(data.rejected)+' / 생산 '+fmt.format(data.produced),'gd-emphasis'));
        const samples=data.months;
        const max=Math.max(1,...samples.map(item=>item.value??0));
        const svg=(tag,attrs)=>{
            const item=document.createElementNS('http://www.w3.org/2000/svg',tag);
            for(const [name,value] of Object.entries(attrs)) item.setAttribute(name,value);
            return item;
        };
        const chart=svg('svg',{viewBox:'0 0 400 116',role:'img','aria-label':'선택 연도 월별 누적 불량률, 각 점에 누적 분자와 분모 표시'});
        const labels=el('div','','gd-chart-labels');
        let prior;
        for (const [i,data] of samples.entries()) {
            const xx=25+i*(350/11);
            chart.append(svg('line',{x1:xx,y1:10,x2:xx,y2:105,stroke:'#e2e8f0'}));
            const detail=selectedAnnualYear+'년 '+data.month+'월 누적 · '+(data.value===null?'집계 기간 아님':percent(data.value)+' · 불량 '+fmt.format(data.rejected)+' / 생산 '+fmt.format(data.produced));
            const label=el('span',data.month+'월');
            label.title=detail;
            labels.append(label);
            if(data.value===null){prior=null;continue;}
            const yy=105-data.value/max*88;
            if(prior)chart.append(svg('line',{x1:prior.x,y1:prior.y,x2:xx,y2:yy,stroke:'#be123c','stroke-width':3}));
            const dot=svg('circle',{cx:xx,cy:yy,r:i===11?7:5,fill:'#be123c',tabindex:0,'aria-label':detail});
            const title=svg('title',{});
            title.textContent=detail;
            dot.append(title);
            chart.append(dot);
            prior={x:xx,y:yy};
        }
        node.append(chart,labels);
        return node;
    }
    function usage(data) {
        const node=panel('use');
        if(!data) {node.append(el('p',statusText('replace')));return node;}
        const total=data.total??0;
        const used=data.used??0;
        const stock=data.stock;
        node.append(el('p',selectedAnnualYear+'년 누적 기준','gd-week'));
        const body=el('div','','gd-usage-body');
        const ring=el('div','','gd-ring');
        ring.style.setProperty('--used',(stock??0)+'%');
        ring.append(el('strong',percent(stock)));
        const totals=el('dl');
        for (const [label,amount] of [['총 교체 요청 수량',total],['잔여재고 사용 수량',used],['잔여재고 미사용 수량',total-used]]) {
            const row=el('div');
            row.append(el('dt',label),el('dd',fmt.format(amount)+' EA'));
            totals.append(row);
        }
        body.append(ring,totals);
        node.append(body);
        return node;
    }
    function render() {
        if ($('gfsPortalHome').hidden) return;
        syncCalendar();
        periodText.textContent=monthLabel(selectedMonth)+' · '+monthRange(selectedMonth);
        const current=aggregate(selectedMonth), previous=aggregate(shiftMonth(selectedMonth,-1));
        const yearDefects=annualDefects(selectedAnnualYear), yearReplacements=annualReplacements(selectedAnnualYear);
        const {order,hidden}=readLayout();
        const builders={plan,trend:()=>allowed('defect')?trend(yearDefects):null,
            use:()=>allowed('replace')?usage(yearReplacements):null};
        const content=[];
        let annualHeadingAdded=false;
        for(const key of order){
            if(hidden.includes(key))continue;
            if(!annualHeadingAdded&&((key==='trend'&&allowed('defect'))||(key==='use'&&allowed('replace')))){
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
