(function shopIssueCalendar() {
    'use strict';
    const YEAR = 2027;
    const SHEET = 'https://docs.google.com/spreadsheets/d/193kBTV5n6CM28u28eZoh28LiV0UVqNcJCKLrnsoH2Gk';
    const GID = '1203846817';
    const DATE_COLUMNS = [0, 2, 5, 8, 11, 14, 17];
    const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
    const DAY = 86400000;

    function readCsv(source) {
        const rows = [];
        let row = [], value = '', quoted = false;
        const text = source.replace(/^\uFEFF/, '');
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (c === '"' && quoted && text[i+1] === '"') { value += '"'; i++; }
            else if (c === '"' && (quoted || value === '')) quoted = !quoted;
            else if (c === ',' && !quoted) { row.push(value); value = ''; }
            else if ((c === '\r' || c === '\n') && !quoted) {
                if (c === '\r' && text[i+1] === '\n') i++;
                rows.push([...row, value]); row = []; value = '';
            } else value += c;
        }
        if (quoted) throw Error('시트 CSV가 완전하지 않습니다.');
        if (row.length || value) rows.push([...row, value]);
        return rows;
    }

    function parseQuantity(label) {
        const match = label.replaceAll(',', '').match(/^(-?\d+(?:\.\d+)?)\s*([^\d\s]*)$/);
        return match ? {quantity:Number(match[1]),unit:match[2]} : {quantity:null,unit:''};
    }

    function parseCalendar(source) {
        const rows = readCsv(source);
        const months = [], entriesBySlot = new Map();
        const get = (row,c) => (row?.[c] || '').trim();
        if (!rows[0]?.join(' ').includes(`${YEAR}년 유도등 자재불출`)) throw Error('2027년 원본 시트를 확인할 수 없습니다.');
        let month;
        for (const [index,row] of rows.entries()) {
            const newMonth = get(row,1) === YEAR+'년' && get(row,2).match(/^(\d{1,2})월$/);
            if (newMonth) {
                const number = Number(newMonth[1]);
                const first = new Date(Date.UTC(YEAR,number-1,1));
                const labelColumn = row.findIndex(cell => cell.trim().includes('최종 수정일자'));
                const nextLabel = row.findIndex((cell,i) => i>labelColumn && /제작 완료/.test(cell));
                const modified = labelColumn<0 ? '' : row.slice(labelColumn+1,nextLabel<0?9:nextLabel)
                    .map(cell=>cell.trim()).filter(Boolean).join(' ');
                const delivery = row.find(cell => /출고 예정일/.test(cell))?.trim() || '';
                month = {number, start:first.getTime()-first.getUTCDay()*DAY, modified, delivery, weeks:[]};
                months.push(month);
                continue;
            }
            if (!month || !/^W\s*\d+$/i.test(get(row,1))) continue;
            const days = DATE_COLUMNS.map((column,weekday) => {
                const date = new Date(month.start+(month.weeks.length*7+weekday)*DAY);
                const iso = date.toISOString().slice(0,10);
                const written = get(row,column).match(/^(\d{1,2})(?:\s+(.*))?$/s);
                if (!written || Number(written[1])!==date.getUTCDate()) {
                    throw Error(`${month.number}월 ${get(row,1)} 날짜 배열이 원본과 일치하지 않습니다.`);
                }
                const weekend = weekday===0 || weekday===6;
                const outside = date.getUTCMonth()+1!==month.number;
                const notes = [written[2],...(!weekend?[get(row,column+1),get(row,column+2)]:[])].filter(Boolean);
                const slots = Array.from({length:4},(_,slot) => {
                    if (weekend) return null;
                    const sourceRow = rows[index+1+slot];
                    const name = get(sourceRow,column+1), quantityLabel = get(sourceRow,column+2);
                    if (!name && !quantityLabel) return null;
                    const entry = {date:iso,slot:slot+1,name,quantityLabel,
                        ...parseQuantity(quantityLabel),done:/^TRUE$/i.test(get(sourceRow,column))};
                    const id = iso+'#'+entry.slot;
                    const previous = entriesBySlot.get(id);
                    if (!previous || (previous.outside && !outside)) entriesBySlot.set(id,{entry,outside});
                    return entry;
                });
                return {iso,number:date.getUTCDate(),weekday,weekend,outside,notes,slots};
            });
            month.weeks.push({label:get(row,1),days});
        }
        if (months.length!==12 || months.some((m,i)=>m.number!==i+1||!m.weeks.length)) throw Error('원본의 1월~12월 달력 구조를 확인할 수 없습니다.');
        const entries = [...entriesBySlot.values()].map(({entry})=>entry)
            .filter(entry=>entry.date.startsWith(YEAR+'-'));
        return {months,entries};
    }

    if (typeof module==='object' && module.exports) {
        module.exports={parseCalendar};
        return;
    }
    const $ = id => document.getElementById(id);
    const panel = $('viewIssueCalendar');
    if (!panel) return;
    const node = (tag,text='',className='') => {
        const el = document.createElement(tag);
        el.textContent=text;
        el.className=className;
        return el;
    };
    const time = new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Seoul'});
    $('issueCalSheet').href = SHEET+'/edit?gid='+GID+'#gid='+GID;
    let calendar, lastSync, timer, active=false, loading=false, mobileView='month', mobileMonth=1, mobileWeek=0;
    const mobileControls=node('div','','issue-cal-mobile-mode');
    const monthSelect=document.createElement('select');monthSelect.setAttribute('aria-label','달력 월 선택');
    const weekSelect=document.createElement('select');weekSelect.setAttribute('aria-label','달력 주차 선택');
    const monthButton=node('button','월간');monthButton.type='button';
    const weekButton=node('button','주간');weekButton.type='button';
    const prevWeek=node('button','이전 주');prevWeek.type='button';
    const nextWeek=node('button','다음 주');nextWeek.type='button';
    mobileControls.append(monthButton,weekButton,monthSelect,weekSelect,prevWeek,nextWeek);
    panel.querySelector('.issue-cal-controls')?.append(mobileControls);
    function updateMobileView(){
        panel.classList.toggle('is-week-view',mobileView==='week');
        for(const section of $('issueCalMonths').querySelectorAll('.issue-cal-month')){
            const current=Number(section.dataset.calendarMonth)===mobileMonth;
            section.classList.toggle('is-mobile-month-selected',current);
            for(const row of section.querySelectorAll('.issue-cal-week-row'))row.classList.toggle('is-mobile-week-selected',current&&Number(row.dataset.calendarWeek)===mobileWeek);
        }
        monthButton.setAttribute('aria-pressed',String(mobileView==='month'));
        weekButton.setAttribute('aria-pressed',String(mobileView==='week'));
        prevWeek.disabled=mobileWeek<=0;
        const selected=calendar?.months.find(m=>m.number===mobileMonth);
        nextWeek.disabled=!selected||mobileWeek>=selected.weeks.length-1;
    }
    function syncMobileControls(){
        if(!calendar)return;
        monthSelect.replaceChildren(...calendar.months.map(m=>new Option(m.number+'월',String(m.number))));
        const selected=calendar.months.find(m=>m.number===mobileMonth)||calendar.months[0];
        mobileMonth=selected.number;
        weekSelect.replaceChildren(...selected.weeks.map((w,i)=>new Option(w.label,i)));
        mobileWeek=Math.min(mobileWeek,selected.weeks.length-1);
        monthSelect.value=String(mobileMonth);weekSelect.value=String(mobileWeek);
        updateMobileView();
    }
    monthButton.addEventListener('click',()=>{mobileView='month';updateMobileView()});
    weekButton.addEventListener('click',()=>{mobileView='week';updateMobileView()});
    monthSelect.addEventListener('change',()=>{mobileMonth=Number(monthSelect.value);mobileWeek=0;syncMobileControls();if(mobileView==='month')$('issue-calendar-month-'+mobileMonth)?.scrollIntoView({block:'start'})});
    weekSelect.addEventListener('change',()=>{mobileWeek=Number(weekSelect.value);updateMobileView()});
    prevWeek.addEventListener('click',()=>{mobileWeek=Math.max(0,mobileWeek-1);weekSelect.value=String(mobileWeek);updateMobileView()});
    nextWeek.addEventListener('click',()=>{const selected=calendar?.months.find(m=>m.number===mobileMonth);if(selected)mobileWeek=Math.min(selected.weeks.length-1,mobileWeek+1);weekSelect.value=String(mobileWeek);updateMobileView()});

    function render() {
        if (!calendar) return;
        const query = $('issueCalSearch').value.trim().toLocaleLowerCase('ko-KR');
        const filter = $('issueCalFilter').value;
        const matches = entry => entry && (!query||entry.name.toLocaleLowerCase('ko-KR').includes(query))
            && (!filter || entry.done===(filter==='done'));
        const sections = document.createDocumentFragment();
        for (const month of calendar.months) {
            const section = node('section','','issue-cal-month');
            section.id = 'issue-calendar-month-'+month.number;
            section.dataset.calendarMonth=String(month.number);
            const header = node('header','','issue-cal-month-head');
            header.append(node('h3',YEAR+'\uB144 '+month.number+'\uC6D4'));
            const printButton=node('button','\uC774 \uB2EC \uC778\uC1C4','issue-cal-print-month no-print');
            printButton.type='button';
            printButton.setAttribute('aria-label',YEAR+'\uB144 '+month.number+'\uC6D4 \uB2EC\uB825 \uC778\uC1C4');
            printButton.addEventListener('click',()=>{
                document.body.classList.add('gfs-print-issue-month');
                document.querySelectorAll('.issue-cal-month.gfs-print-target').forEach(el=>el.classList.remove('gfs-print-target'));
                section.classList.add('gfs-print-target');
                const cleanup=()=>{document.body.classList.remove('gfs-print-issue-month');section.classList.remove('gfs-print-target');};
                window.addEventListener('afterprint',cleanup,{once:true});
                window.print();
                setTimeout(cleanup,60000);
            });
            header.append(printButton);
            header.append(node('span','\uCD5C\uC885 \uC218\uC815\uC77C\uC790 '+(month.modified||'\uC6D0\uBCF8\uC5D0 \uBBF8\uAE30\uC7AC'),'issue-cal-modified'));
            header.append(node('span','\u25A0 \uC81C\uC791 \uC644\uB8CC','issue-cal-completion-legend'));
            header.append(node('span',month.delivery||'\uCD9C\uACE0 \uC608\uC815\uC77C: D+4\uC77C','issue-cal-delivery'));
            section.append(header);
            const body = node('div','','issue-cal-scroll');
            const labels = node('div','','issue-cal-week issue-cal-labels');
            for (const label of ['일','주차','월','화','수','목','금','토']) labels.append(node('div',label));
            body.append(labels);
            for (const [weekIndex,week] of month.weeks.entries()) {
                const grid = node('div','','issue-cal-week issue-cal-week-row');
                grid.dataset.calendarWeek=String(weekIndex);
                for (const day of week.days) {
                    if (day.weekday===1) {const weekNo=node('div',week.label,'issue-cal-weekno');weekNo.dataset.weekLabel=week.label;grid.append(weekNo);}
                    const cell = node('div','','issue-cal-day'+(day.weekend?' is-weekend':'')+(day.outside?' is-outside':''));
                    const heading = node('div','','issue-cal-day-head');
                    heading.append(node('time',String(day.number)));
                    heading.firstElementChild.dateTime=day.iso;
                    heading.append(node('span',WEEKDAYS[day.weekday],'issue-cal-day-label'));
                    for (const note of day.notes) heading.append(node('span',note,'issue-cal-note'));
                    cell.append(heading);
                    for (const entry of day.slots) {
                        const shown=matches(entry)?entry:null;
                        const slot=node('div','','issue-cal-slot'+(shown?.done?' is-complete':''));
                        const check=node('span','','issue-cal-check');
                        if (shown) {
                            const input=document.createElement('input');
                            input.type='checkbox';input.disabled=true;input.checked=shown.done;
                            input.setAttribute('aria-label',shown.name+' 제작 '+(shown.done?'완료':'미완료'));
                            check.append(input);
                        } else if (!day.weekend && !query && !filter) {
                            const input=document.createElement('input');
                            input.type='checkbox';input.disabled=true;input.setAttribute('aria-hidden','true');check.append(input);
                        }
                        slot.append(check,node('span',shown?.name||'','issue-cal-item'),node('span',shown?.quantityLabel||'','issue-cal-qty'));
                        cell.append(slot);
                    }
                    grid.append(cell);
                }
                body.append(grid);
            }
            section.append(body);
            sections.append(section);
        }
        $('issueCalMonths').replaceChildren(sections);
        syncMobileControls();
        $('issueCalCount').textContent='2027년 조회 품목 '+calendar.entries.filter(matches).length.toLocaleString('ko-KR')+'행';
    }

    async function refresh() {
        if (loading) return;
        loading=true;
        $('issueCalRefresh').disabled=true;
        $('issueCalStatus').textContent='원본 시트 확인 중…';
        try {
            const result = await fetch(SHEET+'/export?format=csv&gid='+GID,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000)});
            if (!result.ok) throw Error('구글 시트 조회에 실패했습니다 ('+result.status+').');
            const source = await result.text();
            const next = parseCalendar(source);
            calendar=next;
            lastSync=Date.now();
            $('issueCalSynced').textContent='마지막 동기화 '+time.format(lastSync);
            $('issueCalStatus').textContent='';
            render();
        } catch (err) {
            $('issueCalStatus').textContent=(calendar?'마지막으로 읽은 내용입니다. ':'')+err.message;
        } finally {
            loading=false;
            $('issueCalRefresh').disabled=false;
        }
    }

    function setActive(enabled) {
        if (active===enabled) return;
        active=enabled;
        clearInterval(timer);
        if (!active) return;
        if (!lastSync || Date.now()-lastSync>=60000) void refresh();
        timer=setInterval(()=>{if(!document.hidden)void refresh()},60000);
    }
    document.addEventListener('visibilitychange',()=>{if(active&&!document.hidden&&(!lastSync||Date.now()-lastSync>=60000))void refresh()});
    $('issueCalRefresh').addEventListener('click',refresh);
    $('issueCalSearch').addEventListener('input',render);
    $('issueCalFilter').addEventListener('change',render);
    for (let m=1;m<=12;m++) {
        const shortcut=node('button',m+'월');
        shortcut.type='button';
        shortcut.addEventListener('click',()=>$('issue-calendar-month-'+m)?.scrollIntoView({block:'start'}));
        $('issueCalShortcuts').append(shortcut);
    }
    window.gfsIssueCalendar={setActive};
    setActive(!panel.classList.contains('hidden'));
})();
