(function shopIssueCalendar() {
    'use strict';
    const SHEET = 'https://docs.google.com/spreadsheets/d/193kBTV5n6CM28u28eZoh28LiV0UVqNcJCKLrnsoH2Gk';
    const SHEETS = {2026:'1157736244',2027:'1203846817'};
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

    function parseCalendar(source, year) {
        const rows = readCsv(source);
        const months = [], entriesBySlot = new Map();
        const get = (row,c) => (row?.[c] || '').trim();
        const heading = rows[0]?.join(' ') || '';
        if (!heading.includes(`${year}년 유도등 자재불출`)) throw Error(`${year}년 원본 시트를 확인할 수 없습니다.`);
        let month;
        for (const [index,row] of rows.entries()) {
            const newMonth = get(row,1) === year+'년' && get(row,2).match(/^(\d{1,2})월$/);
            if (newMonth) {
                const number = Number(newMonth[1]);
                const first = new Date(Date.UTC(year,number-1,1));
                const labelColumn = row.findIndex(cell => cell.trim().includes('최종 수정일자'));
                const nextLabel = row.findIndex((cell,i) => i>labelColumn && /제작 완료/.test(cell));
                const modified = labelColumn<0 ? '' : row.slice(labelColumn+1,nextLabel<0?9:nextLabel)
                    .map(cell=>cell.trim()).filter(Boolean).join(' ');
                const delivery = row.find(cell => /출고 예정일/.test(cell))?.trim() || '';
                month = {year, number, start:first.getTime()-first.getUTCDay()*DAY, modified, delivery, weeks:[]};
                months.push(month);
                continue;
            }
            if (!month || !/^W\s*\d+$/i.test(get(row,1))) continue;
            const compact = year===2026;
            const dateColumns = compact ? [0,2,4,6,8,10,12] : [0,2,5,8,11,14,17];
            const observedDay=Number(get(row,dateColumns[0]).match(/^(\d{1,2})/)?.[1]);
            const expectedStart=month.start+month.weeks.length*7*DAY;
            if(observedDay){
                const expected=new Date(expectedStart), candidate=new Date(Date.UTC(expected.getUTCFullYear(),expected.getUTCMonth(),observedDay));
                const distance=candidate.getTime()-expectedStart;
                if(distance>14*DAY)candidate.setUTCMonth(candidate.getUTCMonth()-1);
                else if(distance< -14*DAY)candidate.setUTCMonth(candidate.getUTCMonth()+1);
                const gap=Math.round((candidate.getTime()-expectedStart)/(7*DAY));
                const sourceWeek=Number(get(row,1).match(/\d+/)?.[0]);
                for(let missing=0;missing<gap;missing++){
                    const offset=month.weeks.length;
                    const days=dateColumns.map((_,weekday)=>{
                        const date=new Date(month.start+(offset*7+weekday)*DAY),iso=date.toISOString().slice(0,10);
                        return {iso,number:date.getUTCDate(),weekday,weekend:weekday===0||weekday===6,outside:date.getUTCMonth()+1!==month.number,notes:[],slots:Array(4).fill(null)};
                    });
                    month.weeks.push({label:'W'+String(sourceWeek-gap+missing).padStart(2,'0'),days});
                }
            }
            // Rows belong to this week until the next week or month heading.
            // Keep empty rows inside the week so slot identifiers stay stable.
            let end=index+1;
            while(end<rows.length && !/^W\s*\d+$/i.test(get(rows[end],1)) &&
                !(get(rows[end],1)===year+'년' && /^\d{1,2}월$/.test(get(rows[end],2)))) end++;
            let slotCount=end-index-1;
            while(slotCount>0 && !dateColumns.some((column,weekday)=>weekday>0&&weekday<6&&
                [column,column+1,...(compact?[]:[column+2])].some(c=>get(rows[index+slotCount],c)))) slotCount--;
            slotCount=Math.max(4,slotCount);
            const days = dateColumns.map((column,weekday) => {
                const date = new Date(month.start+(month.weeks.length*7+weekday)*DAY);
                const iso = date.toISOString().slice(0,10);
                const written = get(row,column).match(/^(\d{1,2})(?:\s+(.*))?$/s);
                if (!written || Number(written[1])!==date.getUTCDate()) {
                    throw Error(`${month.number}월 ${get(row,1)} 날짜 배열이 원본과 일치하지 않습니다.`);
                }
                const weekend = weekday===0 || weekday===6;
                const outside = date.getUTCMonth()+1!==month.number;
                const notes = [written[2],...(!weekend?(compact?[get(row,column+1)]:[get(row,column+1),get(row,column+2)]):[])].filter(Boolean);
                const slots = Array.from({length:slotCount},(_,slot) => {
                    if (weekend) return null;
                    const sourceRow = rows[index+1+slot];
                    let name = get(sourceRow,column+1), quantityLabel = compact ? '' : get(sourceRow,column+2);
                    if (compact) {
                        const quantity = name.match(/\s*(\d[\d,]*(?:\.\d+)?\s*(?:EA|개|SET|세트|대|조)?\s*)$/i);
                        if (quantity && (name.match(/EA/gi)||[]).length<=1) { quantityLabel=quantity[1].trim(); name=name.slice(0,quantity.index).trim(); }
                    }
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
        if (!months.length || months.some((m,i)=>!m.weeks.length || (i&&m.number<=months[i-1].number))) throw Error('원본의 월별 달력 구조를 확인할 수 없습니다.');
        const allEntries=[...entriesBySlot.values()].map(({entry})=>entry);
        const entries=allEntries.filter(entry=>entry.date.startsWith(year+'-'));
        return {year,months,entries,allEntries};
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
    const currentParts = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric'}).formatToParts(new Date());
    let selectedYear=Number(currentParts.find(p=>p.type==='year').value), selectedMonth=Number(currentParts.find(p=>p.type==='month').value);
    if (!SHEETS[selectedYear]) selectedYear=Object.keys(SHEETS).map(Number).sort((a,b)=>a-b)[0];
    const calendars=new Map(), syncTimes=new Map(), errors=new Map(), loads=new Map();
    let calendar, timer, active=false, dashboardActive=false, dashboardYears=new Set(), mobileView='month', mobileMonth=selectedMonth, mobileWeek=0;
    const yearSelect=document.createElement('select');yearSelect.id='issueCalYear';yearSelect.setAttribute('aria-label','달력 연도 선택');
    yearSelect.replaceChildren(...Object.keys(SHEETS).map(year=>new Option(year+'년',year)));
    yearSelect.value=String(selectedYear);
    const filterBar=$('issueCalSearch').parentElement;
    filterBar.insertBefore(yearSelect,$('issueCalSearch'));
    const desktopMonthSelect=document.createElement('select');desktopMonthSelect.id='issueCalMonth';desktopMonthSelect.setAttribute('aria-label','달력 월 선택');
    filterBar.insertBefore(desktopMonthSelect,$('issueCalSearch'));
    yearSelect.addEventListener('change',()=>{selectedYear=Number(yearSelect.value);setCalendar(selectedYear);void refresh(selectedYear,true);});
    desktopMonthSelect.addEventListener('change',()=>{selectedMonth=Number(desktopMonthSelect.value);render();});
    function setCalendar(year) {
        selectedYear=year; yearSelect.value=String(year); calendar=calendars.get(year);
        $('issueCalSheet').href=SHEET+'/edit?gid='+SHEETS[year]+'#gid='+SHEETS[year];
        const title=panel.querySelector('h2'); if(title) title.textContent=year+'년 유도등 자재불출 관리 월간 계획표';
        $('issueCalStatus').textContent=errors.get(year)||'';
        if(calendar) {
            if(!calendar.months.some(m=>m.number===selectedMonth)){const current=Number(currentParts.find(p=>p.type==='month').value);selectedMonth=calendar.months.some(m=>m.number===current)?current:calendar.months[0].number;}
            mobileMonth=selectedMonth;
            desktopMonthSelect.replaceChildren(...calendar.months.map(m=>new Option(m.number+'월',String(m.number))));
            desktopMonthSelect.value=String(selectedMonth);
            render();
        } else $('issueCalMonths').replaceChildren(node('p','선택한 연도 자료가 없습니다.','issue-cal-empty'));
    }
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
    monthButton.addEventListener('click',()=>{mobileView='month';render()});
    weekButton.addEventListener('click',()=>{mobileView='week';render()});
    monthSelect.addEventListener('change',()=>{mobileMonth=Number(monthSelect.value);selectedMonth=mobileMonth;desktopMonthSelect.value=String(selectedMonth);mobileWeek=0;render()});
    weekSelect.addEventListener('change',()=>{mobileWeek=Number(weekSelect.value);render()});
    prevWeek.addEventListener('click',()=>{mobileWeek=Math.max(0,mobileWeek-1);weekSelect.value=String(mobileWeek);render()});
    nextWeek.addEventListener('click',()=>{const selected=calendar?.months.find(m=>m.number===mobileMonth);if(selected)mobileWeek=Math.min(selected.weeks.length-1,mobileWeek+1);weekSelect.value=String(mobileWeek);render()});

    const printDialog = $('issueCalPrintDialog');
    const printMonth = $('issueCalPrintMonth');
    const printPaper = $('issueCalPrintPaper');
    const printScope = $('issueCalPrintScope');
    const printWeek = $('issueCalPrintWeek');
    const printFrame = $('issueCalPrintPreview');
    const printStatus = $('issueCalPrintStatus');
    const printAction = $('issueCalPrintAction');
    const minimumPrintScale = 0.8;
    let printReady = false;

    function openPrintSettings(month) {
        printMonth.replaceChildren(...calendar.months.map(m => new Option(m.year+'년 '+m.number+'월', m.number)));
        printMonth.value = String(month.number);
        printPaper.value = 'a4';
        printScope.value = 'month';
        updatePrintWeeks();
        printDialog.showModal();
        updatePrintPreview();
    }

    function updatePrintWeeks() {
        const month = calendar.months.find(m=>m.number===Number(printMonth.value));
        printWeek.replaceChildren(...month.weeks.map((week, index) => {
            const dates = [week.days[0], week.days.at(-1)].map(day => day.iso.slice(5).replace('-', '/'));
            return new Option(week.label+' · '+dates.join(' ~ '), index);
        }));
        printWeek.closest('label').hidden = printScope.value==='month';
    }

    function updatePrintPreview() {
        if (!printReady || !printDialog.open) return;
        const month = calendar.months.find(m=>m.number===Number(printMonth.value));
        const doc = printFrame.contentDocument;
        const stage = doc.querySelector('main');
        doc.body.dataset.paper = printPaper.value;
        doc.title = month.year+'년 '+month.number+'월 유도등 자재불출 관리 월간 계획표';
        stage.parentElement.style.setProperty('--preview-scale', 1);
        stage.replaceChildren();

        const section = renderMonth(month, undefined, true);
        const weeks = [...section.querySelectorAll('.issue-cal-week-row')];
        for (const week of weeks) {
            const counts=[...week.querySelectorAll('.issue-cal-day')].map(day=>day.querySelectorAll('.issue-cal-slot').length);
            week.style.setProperty('--slot-count',Math.max(4,...counts));
        }
        const selected = printScope.value==='week' ? [weeks[Number(printWeek.value)]] : weeks;
        const makePage = rows => {
            const page = node('div', '', 'issue-print-page');
            const content = section.cloneNode(false);
            content.append(section.firstElementChild.cloneNode(true), section.children[1].cloneNode(false));
            content.lastElementChild.append(section.querySelector('.issue-cal-labels').cloneNode(true), ...rows);
            page.append(content);
            stage.append(page);
            return {page, content};
        };
        let current = makePage(selected);
        // Use the widest quantity in this print job so quantities stay on one line.
        const quantities = [...current.content.querySelectorAll('.issue-cal-qty')];
        const canvas = doc.createElement('canvas'), context = canvas.getContext('2d');
        if (context && quantities.length) {
            const style = printFrame.contentWindow.getComputedStyle(quantities[0]);
            context.font = style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
            const width = Math.max(68, ...quantities.map(q => Math.ceil(context.measureText(q.textContent).width)+8));
            stage.style.setProperty('--print-qty-width', width+'px');
        }
        const measure = ({page,content}) => Math.min(1, (page.clientHeight-2)/content.offsetHeight, (page.clientWidth-2)/Math.max(content.offsetWidth,content.scrollWidth));
        if (selected.length>1 && measure(current)<minimumPrintScale) {
            current.page.remove();
            current = makePage([]);
            for (const week of selected) {
                const grid = current.content.lastElementChild;
                grid.append(week);
                if (grid.children.length>2 && measure(current)<minimumPrintScale) current = makePage([week]);
            }
        }
        for (const page of stage.children) {
            const content = page.firstElementChild;
            const available = page.clientHeight-3;
            let scale = measure({page,content});
            content.style.zoom = scale;
            // Zoom can change font rounding and line wrapping in the print document.
            for (let attempt=0; attempt<8; attempt++) {
                const rect=content.getBoundingClientRect();
                const width=Math.max(rect.width,content.scrollWidth*scale);
                const fit=Math.min(1,(available-1)/rect.height,(page.clientWidth-2)/width);
                if(fit>=1)break;
                scale*=fit;
                content.style.zoom=scale;
            }
            // Fill unused horizontal space at the established print zoom.
            // Keep the original layout if expansion affects the page height.
            const originalWidth = content.style.width;
            const availableWidth = page.clientWidth - 2;
            const rect = content.getBoundingClientRect();
            if (scale > 0 && rect.width < availableWidth - 2) {
                content.style.width = Math.floor(availableWidth / scale) + 'px';
                const expanded = content.getBoundingClientRect();
                if (expanded.height > available || expanded.width > availableWidth + 1 ||
                    content.scrollWidth > content.clientWidth + 1) {
                    content.style.width = originalWidth;
                }
            }
        }
        const count = stage.children.length;
        printStatus.textContent = count===1 ? '가로 · 자동 배율 · 1페이지' :
            '가로 · 자동 배율 · '+count+'페이지. 한 페이지로 인쇄하려면 A3를 선택해 보세요.';
        printAction.disabled = false;
        fitPrintPreview();
    }

    function fitPrintPreview() {
        if (!printReady || !printDialog.open) return;
        const stage = printFrame.contentDocument.querySelector('main');
        if (!stage.firstElementChild) return;
        const scale = Math.min(1, (printFrame.contentDocument.documentElement.clientWidth-8)/stage.firstElementChild.offsetWidth);
        stage.parentElement.style.setProperty('--preview-scale', scale);
        stage.parentElement.style.height = Math.ceil(stage.offsetHeight*scale)+'px';
    }

    printFrame.addEventListener('load', () => {
        printReady = Boolean(printFrame.contentDocument.querySelector('main'));
        updatePrintPreview();
    });
    new ResizeObserver(fitPrintPreview).observe(printFrame);
    printMonth.addEventListener('change', () => { updatePrintWeeks(); updatePrintPreview(); });
    printScope.addEventListener('change', () => {
        printWeek.closest('label').hidden = printScope.value==='month';
        updatePrintPreview();
    });
    printPaper.addEventListener('change', updatePrintPreview);
    printWeek.addEventListener('change', updatePrintPreview);
    printAction.addEventListener('click', () => {
        printFrame.contentWindow.focus();
        printFrame.contentWindow.print();
    });
    printFrame.srcdoc = '<!doctype html><html lang="ko"><meta charset="utf-8"><title>불출 달력 인쇄</title><link rel="stylesheet" href="./issue-calendar-print.css?v=20261223-dynamic-slots"><body><div class="issue-print-preview"><main></main></div></body></html>';

    // Mobile-only monthly overview. The original desktop and print grids remain intact.
    let mobileSelectedDate='';
    const mobileStyle=node('style',`
@media screen and (min-width:768px){#viewIssueCalendar .issue-cal-compact-month{display:none!important}}
@media print{.issue-cal-compact-month{display:none!important}}
@media screen and (max-width:767px){
#viewIssueCalendar .issue-cal-mobile-mode{display:flex!important}
#viewIssueCalendar .issue-cal-month>.issue-cal-scroll{display:none!important}
#viewIssueCalendar .issue-cal-month .issue-cal-print-month{display:none!important}
#viewIssueCalendar .issue-cal-compact-month{display:block!important;min-width:0;width:100%;box-sizing:border-box}
#viewIssueCalendar .icm-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:1px;background:#dbe4ee}
#viewIssueCalendar .icm-label{background:#e8eef5;text-align:center;padding:5px 0;font-size:12px;font-weight:700}
#viewIssueCalendar button.icm-day{display:flex!important;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:3px;min-width:0!important;width:100%!important;min-height:62px!important;height:auto!important;padding:4px!important;border:0!important;border-radius:0!important;background:white;color:#172b43;text-align:left;white-space:normal!important;overflow-wrap:anywhere;line-height:1.25}
#viewIssueCalendar .icm-day.is-outside{background:#f1f5f9;color:#94a3b8}
#viewIssueCalendar .icm-day[aria-pressed=true]{box-shadow:inset 0 0 0 2px #2563eb}
#viewIssueCalendar .icm-date{font-size:12px;font-weight:750}
#viewIssueCalendar .icm-today{color:#2563eb;text-decoration:underline}
#viewIssueCalendar .icm-note{font-size:10px;color:#b42318;font-weight:700;overflow-wrap:anywhere}
#viewIssueCalendar .icm-entry{display:block;padding:3px 2px;background:#f1f5f9;border-radius:3px;font-size:11px;line-height:1.25;overflow-wrap:anywhere}
#viewIssueCalendar .icm-entry.is-complete{background:#fff3c8}
#viewIssueCalendar .icm-qty{display:block;font-weight:750;color:#17385e;font-size:11px}
#viewIssueCalendar .icm-detail{padding:10px;border-top:1px solid #dbe4ee;font-size:13px}
#viewIssueCalendar .icm-detail-row{display:flex;align-items:center;gap:6px;padding:7px 4px;border-bottom:1px solid #e2e8f0}
#viewIssueCalendar .icm-detail-row.is-complete{background:#fff3c8}
#viewIssueCalendar .icm-detail-name{flex:1;min-width:0;overflow-wrap:anywhere}
#viewIssueCalendar .icm-weekend{display:flex;flex-wrap:wrap;gap:4px;padding:4px;background:#f8fafc}
#viewIssueCalendar .icm-weekend:empty{display:none}
#viewIssueCalendar .icm-week-list{display:grid;gap:6px}
#viewIssueCalendar .icm-week-list .icm-day{min-height:0!important;padding:8px!important;border:1px solid #cbd5e1!important;border-radius:8px!important;gap:5px!important}
#viewIssueCalendar .icm-week-list .icm-date{font-size:13px!important}
#viewIssueCalendar .icm-week-list .icm-entry{font-size:13px!important;padding:6px!important}
#viewIssueCalendar .icm-week-list .icm-qty{font-size:12px!important}
#viewIssueCalendar .icm-week-list .icm-more{color:#2563eb;font-size:12px;font-weight:700}
#viewIssueCalendar .icm-week-list .icm-empty{font-size:12px;color:#64748b}
#viewIssueCalendar .icm-more{display:block;padding:2px 1px;color:#2563eb;font-size:9px;font-weight:700;line-height:1.15}

#viewIssueCalendar .icm-weekend .icm-day{flex:1 1 40%}
}
`);
    document.head.append(mobileStyle);
    function renderCompactMonth(month,matches){
        const root=node('div','','issue-cal-compact-month'+(mobileView==='week'?' is-week-view':''));
        const grid=node('div','','icm-grid');
        const detail=node('div','','icm-detail');
        const weekend=node('div','','icm-weekend');
        const weekList=node('div','','icm-week-list');
        const days=month.weeks.flatMap(week=>week.days);
        const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
        const visible=day=>day.slots.filter(entry=>entry&&matches(entry));
        const buttons=[];
        const choose=day=>{
            mobileSelectedDate=day.iso;
            for(const [button,date] of buttons)button.setAttribute('aria-pressed',String(date===day.iso));
            detail.replaceChildren(node('strong',day.iso+' '+WEEKDAYS[day.weekday]+'요일 상세 내역'));
            for(const note of day.notes)detail.append(node('div',note,'icm-note'));
            const entries=visible(day);
            if(!entries.length)detail.append(node('p','등록된 내역 없음'));
            for(const entry of entries){
                const row=node('div','','icm-detail-row'+(entry.done?' is-complete':''));
                row.append(node('span',entry.done?'✓':'□'),node('span',entry.name,'icm-detail-name'),node('strong',entry.quantityLabel));
                row.setAttribute('aria-label',entry.name+' '+(entry.done?'제작 완료':'미완료')+' '+entry.quantityLabel);
                detail.append(row);
            }
        };
        const makeDay=(day,compact=mobileView==='month')=>{
            const button=node('button','','icm-day'+(day.outside?' is-outside':''));
            button.type='button';
            button.append(node('span',String(day.number)+(day.weekend?' '+WEEKDAYS[day.weekday]:''),'icm-date'+(day.iso===today?' icm-today':'')));
            for(const note of day.notes)button.append(node('span',note,'icm-note'));
            const entries=visible(day);
            if(compact){
                if(entries.length){
                    const entry=entries[0];
                    const item=node('span',(entry.done?'✓ ':'')+entry.name,'icm-entry'+(entry.done?' is-complete':''));
                    item.append(node('span',entry.quantityLabel,'icm-qty'));
                    button.append(item);
                    if(entries.length>1)button.append(node('span','+'+(entries.length-1)+'건 더','icm-more'));
                }
            }else{
                for(const entry of entries){
                    const item=node('span',(entry.done?'✓ ':'')+entry.name,'icm-entry'+(entry.done?' is-complete':''));
                    item.append(node('span',entry.quantityLabel,'icm-qty'));
                    button.append(item);
                }
                if(!entries.length&&!day.notes.length)button.append(node('span','일정 없음','icm-empty'));
            }
            buttons.push([button,day.iso]);
            button.addEventListener('click',()=>choose(day));
            return button;
        };
        if(mobileView==='week'){
            const week=month.weeks[mobileWeek]||month.weeks[0];
            for(const day of (week?.days||[])){
                if(day.outside&&!day.notes.length&&!visible(day).length)continue;
                if(day.weekend&&!day.notes.length&&!visible(day).length)continue;
                weekList.append(makeDay(day,false));
            }
            root.append(weekList);
        }else{
            for(const label of ['월','화','수','목','금'])grid.append(node('div',label,'icm-label'));
            for(const day of days){
                if(!day.weekend)grid.append(makeDay(day,true));
                else if(!day.outside&&(day.notes.length||visible(day).length))weekend.append(makeDay(day,true));
            }
            root.append(grid,weekend,detail);
        }
        const candidates=mobileView==='week'?(month.weeks[mobileWeek]?.days||days):days;
        const selected=candidates.find(day=>day.iso===mobileSelectedDate&&!day.outside&&(!day.weekend||day.notes.length||visible(day).length))
            ||candidates.find(day=>day.iso===today&&!day.outside&&!day.weekend)
            ||candidates.find(day=>!day.outside&&!day.weekend&&visible(day).length)
            ||candidates.find(day=>!day.outside&&!day.weekend);
        if(selected)choose(selected);
        return root;
    }

    function renderMonth(month, matches, showEmpty = false) {
        const section = node('section','','issue-cal-month');
        const header = node('header','','issue-cal-month-head');
        const title = month.year+'년 '+month.number+'월';
        header.append(node('h3', title+(matches ? '' : ' 유도등 자재불출 관리 월간 계획표')));
        if (matches) {
            section.id = 'issue-calendar-month-'+month.number;
            section.dataset.calendarMonth = String(month.number);
            const printButton = node('button', '이 달 인쇄', 'issue-cal-print-month no-print');
            printButton.type = 'button';
            printButton.setAttribute('aria-label', title+' 달력 인쇄');
            printButton.addEventListener('click', () => openPrintSettings(month));
            header.append(printButton);
        }
        const info = node('div', '', 'issue-cal-month-info');
        info.append(node('span', '최종 수정일자 '+(month.modified||'원본에 미기재'), 'issue-cal-modified'));
        info.append(node('span', '제작 완료', 'issue-cal-completion-legend'));
        info.append(node('span', month.delivery||'출고 예정일 D+4일', 'issue-cal-delivery'));
        header.append(info);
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
                    const shown=!matches||matches(entry)?entry:null;
                    const slot=node('div','','issue-cal-slot'+(shown?.done?' is-complete':''));
                    const check=node('span','','issue-cal-check');
                    if (shown) {
                        const input=document.createElement('input');
                        input.type='checkbox';input.disabled=true;input.checked=shown.done;
                        input.setAttribute('aria-label',shown.name+' 제작 '+(shown.done?'완료':'미완료'));
                        check.append(input);
                    } else if (!day.weekend && showEmpty) {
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
        if(matches) section.append(renderCompactMonth(month,matches));
        return section;
    }

    function render() {
        if (!calendar) return;
        const query = $('issueCalSearch').value.trim().toLocaleLowerCase('ko-KR');
        const filter = $('issueCalFilter').value;
        const matches = entry => entry && (!query||entry.name.toLocaleLowerCase('ko-KR').includes(query))
            && (!filter || entry.done===(filter==='done'));
        $('issueCalMonths').replaceChildren(...calendar.months.filter(month=>month.number===selectedMonth).map(month => renderMonth(month, matches, !query && !filter)));
        if(!calendar.months.some(month=>month.number===selectedMonth))$('issueCalMonths').append(node('p','선택한 월 자료가 없습니다.','issue-cal-empty'));
        syncMobileControls();
        renderShortcuts();
        $('issueCalCount').textContent=calendar.year+'년 조회 품목 '+calendar.entries.filter(matches).length.toLocaleString('ko-KR')+'행';
    }

    async function refresh(year=selectedYear,force=false) {
        if(!SHEETS[year])return;
        if(loads.has(year))return loads.get(year);
        if(!force&&calendars.has(year)&&Date.now()-(syncTimes.get(year)||0)<60000)return;
        const task=(async()=>{
            if(year===selectedYear){$('issueCalRefresh').disabled=true;$('issueCalStatus').textContent='원본 시트 확인 중…';}
            try {
                const result=await fetch(SHEET+'/export?format=csv&gid='+SHEETS[year],{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000)});
                if(!result.ok)throw Error('구글 시트 조회에 실패했습니다 ('+result.status+').');
                calendars.set(year,parseCalendar(await result.text(),year));syncTimes.set(year,Date.now());errors.delete(year);
                if(year===selectedYear){setCalendar(year);$('issueCalSynced').textContent='마지막 동기화 '+time.format(syncTimes.get(year));$('issueCalStatus').textContent='';}
            } catch(err) {
                errors.set(year,err.message);
                if(year===selectedYear)$('issueCalStatus').textContent=(calendar?'마지막으로 읽은 내용입니다. ':'')+err.message;
            } finally {
                loads.delete(year);if(year===selectedYear)$('issueCalRefresh').disabled=false;window.gfsHomeDashboard?.queue();
            }
        })();
        loads.set(year,task);return task;
    }

    function updatePolling() {
        clearInterval(timer);
        if (!active && !dashboardActive) return;
        const needed=new Set(dashboardActive?dashboardYears:[]);if(active)needed.add(selectedYear);
        for(const year of needed)void refresh(year);
        timer=setInterval(()=>{if(!document.hidden){const years=new Set(dashboardActive?dashboardYears:[]);if(active)years.add(selectedYear);for(const year of years)void refresh(year)}},60000);
    }
    document.addEventListener('visibilitychange',()=>{if((active||dashboardActive)&&!document.hidden)updatePolling()});
    $('issueCalRefresh').addEventListener('click',()=>refresh(selectedYear,true));
    $('issueCalSearch').addEventListener('input',render);
    $('issueCalFilter').addEventListener('change',render);
    function renderShortcuts(){
        $('issueCalShortcuts').replaceChildren(...(calendar?.months||[]).map(month=>{
            const shortcut=node('button',month.number+'월');shortcut.type='button';shortcut.classList.toggle('is-selected',month.number===selectedMonth);shortcut.setAttribute('aria-pressed',String(month.number===selectedMonth));
            shortcut.addEventListener('click',()=>{selectedMonth=month.number;desktopMonthSelect.value=String(selectedMonth);mobileMonth=selectedMonth;mobileWeek=0;render()});return shortcut;
        }));
    }
    window.gfsIssueCalendar={
        get year(){return selectedYear;},
        setActive(enabled) {
            active=enabled;
            if(enabled)void refresh(selectedYear);
            updatePolling();
        },
        setDashboardActive(enabled,years=[]) {
            dashboardActive=enabled;
            dashboardYears=new Set(years.filter(year=>SHEETS[year]));
            updatePolling();
        },
        getPlan(year=selectedYear) {
            const selected=new Map(), scheduleNotes=new Map();
            for(const [sourceYear,data] of calendars){
                for(const entry of data.allEntries.filter(item=>item.date.startsWith(year+'-'))){
                    const key=entry.date+'#'+entry.slot, old=selected.get(key);
                    if(!old||sourceYear===year)selected.set(key,entry);
                }
                for(const month of data.months)for(const week of month.weeks)for(const day of week.days){
                    if(!day.iso.startsWith(year+'-'))continue;
                    const key=day.iso,old=scheduleNotes.get(key);
                    if(!old||sourceYear===year)scheduleNotes.set(key,{sourceYear,notes:day.notes});
                }
            }
            const relevant=[year,year-1].filter(candidate=>SHEETS[candidate]);
            const ready=relevant.some(candidate=>calendars.has(candidate));
            return {year,entries:ready?[...selected.values()]:undefined,notes:ready?[...scheduleNotes].flatMap(([date,value])=>value.notes.map(text=>({date,text}))).filter(note=>note.text):undefined,failed:relevant.every(candidate=>errors.has(candidate)),loading:relevant.some(candidate=>loads.has(candidate))};
        },
        showDate(date) {
            const year=Number(date.slice(0,4));if(SHEETS[year]&&selectedYear!==year){setCalendar(year);void refresh(year);}
            const month = Number(date.slice(5,7));
            selectedMonth=month;desktopMonthSelect.value=String(month);
            mobileView='month';
            mobileMonth=month;
            mobileWeek=0;
            syncMobileControls();
            render();
        }
    };
    setCalendar(selectedYear);
    window.gfsIssueCalendar.setActive(!panel.classList.contains('hidden'));
})();
