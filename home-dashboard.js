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
    const inWeek = (date,start) => Boolean(start !== undefined && date >= iso(start) && date < iso(start+week));
    const qty = n => Number(n) || 0;
    const sum = (rows,key) => rows.reduce((total,row) => total+qty(row[key]),0);
    const ratio = (a,b) => b>0 ? 100*a/b : null;
    const percent = n => n===null ? '집계 대상 없음' : fmt.format(n)+'%';
    const layoutKey = 'gfs_dashboard_layout_v1';
    const sections = {
        issue:'불출 요청', replace:'표시면 교체', stock:'잔여재고 활용률', defect:'불량률',
        plan:'주간 불출 계획', trend:'최근 8주 불량률 추이', use:'표시면 잔여재고 활용 현황', top:'주간 품목별 불출 요청 TOP 5'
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
    const filters={};
    const ledger = {
        issue:{tab:'tabIssueBtn',view:'viewIssue',fields:['issueYear','issueMonth','issueSearch'],render:renderIssue},
        replace:{tab:'tabReplaceBtn',view:'viewReplace',fields:['replaceFilterYear','replaceFilterMonth','replaceSearchInput','replaceFilterStock','replaceFilterType'],render:renderReplacementTable},
        defect:{tab:'tabDefectBtn',view:'viewDefect',fields:['filterYear','filterMonth','searchInput'],render:renderTable}
    };
    let selected=monday(today()), pending=false;
    const root=el('section','','gd-dashboard no-print');
    root.setAttribute('aria-label','주간 제조 업무 현황');
    root.setAttribute('aria-live','off');
    const toolbar=el('div','','gd-panel gd-toolbar');
    const heading=el('div');
    const weekText=el('p','','gd-week');
    weekText.setAttribute('aria-live','polite');
    heading.append(el('h3','주간 제조 업무 현황'),weekText);
    const controls=el('div','','gd-controls');
    const panels=el('div','','gd-grid');
    root.append(toolbar,panels);
    toolbar.append(heading,controls);
    controls.append(button('이전 주',()=>changeWeek(selected-week)),
        button('이번 주',()=>changeWeek(monday(today()))),
        button('다음 주',()=>changeWeek(selected+week)));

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
    function clearFilter(key) {
        delete filters[key];
        $(ledger[key].view).querySelector('.gd-ledger-week')?.remove();
    }
    function go(key) {
        if (!allowed(key)) return;
        const config=ledger[key];
        for (const id of config.fields) $(id).value='';
        clearFilter(key);
        filters[key]=selected;
        const banner=el('div','','gd-ledger-week no-print');
        banner.append(el('strong',weekLabel(selected)+' · '+range(selected)),
            button('주차 필터 해제',()=>{clearFilter(key);config.render();}));
        $(config.view).prepend(banner);
        window.switchTab(key);
        config.render();
        window.scrollTo(0,0);
    }
    function aggregate(start) {
        const issues=allowed('issue') && dataState.issue==='ready' ? issueRows.filter(row=>inWeek(row.date,start)) : null;
        const changes=allowed('replace') && dataState.replace==='ready' ? replacements.filter(row=>inWeek(row.requestDate,start)) : null;
        const quality=allowed('defect') && dataState.defect==='ready' ? defects.filter(row=>inWeek(row.date,start)) : null;
        const total=changes ? sum(changes,'qty') : null;
        const used=changes ? sum(changes.filter(row=>normalizeStockText(row.useRemainingStock)==='사용'),'qty') : null;
        const produced=quality ? sum(quality,'prodQty') : null;
        const rejected=quality ? sum(quality,'defectQty') : null;
        return {issues,changes,total,used,produced,rejected,
            issue:issues?.length??null, replace:changes?.length??null, stock:ratio(used,total), defect:ratio(rejected,produced)};
    }
    const statusText = key => dataState[key]==='error' ? '조회 실패' : '조회 중';
    function delta(value,previous,rate) {
        if (value===null || previous===null) return '전주 비교 없음';
        const diff=Number((value-previous).toFixed(2));
        return '전주 대비 '+(diff>0?'+':'')+fmt.format(diff)+(rate?' %p':'건');
    }
    function kpi(key,current,previous) {
        const target=key==='stock'?'replace':key;
        const rate=key==='stock'||key==='defect';
        const value=current[key];
        const state=dataState[target];
        const card=button('',()=>go(target),'gd-panel gd-kpi gd-'+key);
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
    function trend(current,previous) {
        const node=panel('trend');
        if(dataState.defect!=='ready') {node.append(el('p',statusText('defect')));return node;}
        node.append(el('p',percent(current.defect)+' · '+delta(current.defect,previous.defect,true),'gd-emphasis'));
        const samples=Array.from({length:8},(_,i)=>{
            const start=selected+(i-7)*week;
            return {start,data:aggregateDefect(start)};
        });
        const max=Math.max(1,...samples.map(({data})=>data.value??0));
        const svg=(tag,attrs)=>{
            const item=document.createElementNS('http://www.w3.org/2000/svg',tag);
            for(const [name,value] of Object.entries(attrs)) item.setAttribute(name,value);
            return item;
        };
        const chart=svg('svg',{viewBox:'0 0 400 116',role:'img','aria-label':'최근 8주 불량률, 각 점에 주차별 수치 표시'});
        const labels=el('div','','gd-chart-labels');
        let prior;
        for (const [i,{start,data}] of samples.entries()) {
            const xx=25+i*50;
            chart.append(svg('line',{x1:xx,y1:10,x2:xx,y2:105,stroke:'#e2e8f0'}));
            const detail=weekLabel(start)+' · '+percent(data.value)+' · 불량 '+fmt.format(data.rejected)+' / 생산 '+fmt.format(data.produced);
            const label=el('span',weekLabel(start).split(' ').at(-1));
            label.title=detail;
            labels.append(label);
            if(data.value===null){prior=null;continue;}
            const yy=105-data.value/max*88;
            if(prior)chart.append(svg('line',{x1:prior.x,y1:prior.y,x2:xx,y2:yy,stroke:'#be123c','stroke-width':3}));
            const dot=svg('circle',{cx:xx,cy:yy,r:i===7?7:5,fill:'#be123c',tabindex:0,'aria-label':detail});
            const title=svg('title',{});
            title.textContent=detail;
            dot.append(title);
            chart.append(dot);
            prior={x:xx,y:yy};
        }
        node.append(chart,labels);
        return node;
    }
    function aggregateDefect(start) {
        const rows=defects.filter(row=>inWeek(row.date,start));
        const produced=sum(rows,'prodQty'), rejected=sum(rows,'defectQty');
        return {produced,rejected,value:ratio(rejected,produced)};
    }
    function usage() {
        const node=panel('use');
        if(dataState.replace!=='ready') {node.append(el('p',statusText('replace')));return node;}
        const total=sum(replacements,'qty');
        const used=sum(replacements.filter(row=>normalizeStockText(row.useRemainingStock)==='사용'),'qty');
        const stock=ratio(used,total);
        node.append(el('p','전체 기록 누적','gd-week'));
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
    function top(data) {
        const node=panel('top');
        if (!data.issues) {node.append(el('p',statusText('issue')));return node;}
        const counts=new Map();
        for (const row of data.issues) {
            const name=String(row.item??'').trim();
            if(!name)continue;
            const key=name.replace(/\s+/g,'').toLowerCase();
            const entry=counts.get(key)??{name,count:0};
            entry.count++;
            counts.set(key,entry);
        }
        const ranked=[...counts.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'ko')).slice(0,5);
        if(!ranked.length){node.append(el('p','등록된 품목별 요청 없음','gd-empty'));return node;}
        const list=el('ol','','gd-bars');
        for(const [i,{name,count}] of ranked.entries()){
            const row=el('li');
            const track=el('div','','gd-track');
            const fill=el('div');
            fill.style.width=100*count/ranked[0].count+'%';
            track.append(fill);
            row.append(el('span',i+1+'위 · '+name),track,el('strong',fmt.format(count)+'건'));
            list.append(row);
        }
        node.append(list);
        return node;
    }
    function render() {
        if ($('gfsPortalHome').hidden) return;
        syncCalendar();
        weekText.textContent=weekLabel(selected)+' · '+range(selected);
        const current=aggregate(selected), previous=aggregate(selected-week);
        const {order,hidden}=readLayout();
        const builders={plan,trend:()=>allowed('defect')?trend(current,previous):null,
            use:()=>allowed('replace')?usage():null,top:()=>allowed('issue')?top(current):null};
        panels.replaceChildren(...order.filter(key=>!hidden.includes(key)).flatMap(key=>{
            if(builders[key])return builders[key]()??[];
            return allowed(key==='stock'?'replace':key)?kpi(key,current,previous):[];
        }));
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
    window.gfsHomeDashboard={mount,queue,source,connection,clearFilter,
        setHome(show){if(show)queue();else window.gfsIssueCalendar?.setDashboardActive(false);},
        allows(key,date){return filters[key]===undefined || inWeek(date,filters[key]);}};
    mount();
})();
