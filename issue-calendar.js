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
    let calendar, lastSync, timer, active=false, dashboardActive=false, failed=false, loading=false, mobileView='month', mobileMonth=1, mobileWeek=0;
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
        printMonth.replaceChildren(...calendar.months.map(m => new Option(YEAR+'년 '+m.number+'월', m.number)));
        printMonth.value = String(month.number);
        printPaper.value = 'a4';
        printScope.value = 'month';
        updatePrintWeeks();
        printDialog.showModal();
        updatePrintPreview();
    }

    function updatePrintWeeks() {
        const month = calendar.months[Number(printMonth.value)-1];
        printWeek.replaceChildren(...month.weeks.map((week, index) => {
            const dates = [week.days[0], week.days.at(-1)].map(day => day.iso.slice(5).replace('-', '/'));
            return new Option(week.label+' · '+dates.join(' ~ '), index);
        }));
        printWeek.closest('label').hidden = printScope.value==='month';
    }

    function updatePrintPreview() {
        if (!printReady || !printDialog.open) return;
        const month = calendar.months[Number(printMonth.value)-1];
        const doc = printFrame.contentDocument;
        const stage = doc.querySelector('main');
        doc.body.dataset.paper = printPaper.value;
        doc.title = YEAR+'년 '+month.number+'월 유도등 자재불출 관리 월간 계획표';
        stage.parentElement.style.setProperty('--preview-scale', 1);
        stage.replaceChildren();

        const section = renderMonth(month, undefined, true);
        const weeks = [...section.querySelectorAll('.issue-cal-week-row')];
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
        const measure = ({page,content}) => Math.min(1, (page.clientHeight-2)/content.offsetHeight);
        let current = makePage(selected);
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
            for (let height = content.getBoundingClientRect().height; height>available;
                height = content.getBoundingClientRect().height) {
                scale *= (available-1)/height;
                content.style.zoom = scale;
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
    printFrame.srcdoc = '<!doctype html><html lang="ko"><meta charset="utf-8"><title>불출 달력 인쇄</title><link rel="stylesheet" href="./issue-calendar-print.css?v=20261207"><body><div class="issue-print-preview"><main></main></div></body></html>';

    function renderMonth(month, matches, showEmpty = false) {
        const section = node('section','','issue-cal-month');
        const header = node('header','','issue-cal-month-head');
        const title = YEAR+'년 '+month.number+'월';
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
        return section;
    }

    function render() {
        if (!calendar) return;
        const query = $('issueCalSearch').value.trim().toLocaleLowerCase('ko-KR');
        const filter = $('issueCalFilter').value;
        const matches = entry => entry && (!query||entry.name.toLocaleLowerCase('ko-KR').includes(query))
            && (!filter || entry.done===(filter==='done'));
        $('issueCalMonths').replaceChildren(...calendar.months.map(month => renderMonth(month, matches, !query && !filter)));
        syncMobileControls();
        $('issueCalCount').textContent='2027년 조회 품목 '+calendar.entries.filter(matches).length.toLocaleString('ko-KR')+'행';
    }

    async function refresh() {
        if (loading) return;
        loading=true;
        failed=false;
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
            failed=true;
            $('issueCalStatus').textContent=(calendar?'마지막으로 읽은 내용입니다. ':'')+err.message;
        } finally {
            loading=false;
            $('issueCalRefresh').disabled=false;
            window.gfsHomeDashboard?.queue();
        }
    }

    function updatePolling() {
        clearInterval(timer);
        if (!active && !dashboardActive) return;
        if (!lastSync || Date.now()-lastSync>=60000) void refresh();
        timer=setInterval(()=>{if(!document.hidden)void refresh()},60000);
    }
    document.addEventListener('visibilitychange',()=>{if((active||dashboardActive)&&!document.hidden&&(!lastSync||Date.now()-lastSync>=60000))void refresh()});
    $('issueCalRefresh').addEventListener('click',refresh);
    $('issueCalSearch').addEventListener('input',render);
    $('issueCalFilter').addEventListener('change',render);
    for (let m=1;m<=12;m++) {
        const shortcut=node('button',m+'월');
        shortcut.type='button';
        shortcut.addEventListener('click',()=>$('issue-calendar-month-'+m)?.scrollIntoView({block:'start'}));
        $('issueCalShortcuts').append(shortcut);
    }
    window.gfsIssueCalendar={
        year: YEAR,
        setActive(enabled) {
            if (active===enabled) return;
            active=enabled;
            updatePolling();
        },
        setDashboardActive(enabled) {
            if (dashboardActive===enabled) return;
            dashboardActive=enabled;
            updatePolling();
        },
        getPlan() {
            return {entries:calendar?.entries, failed, loading};
        },
        showDate(date) {
            const month = Number(date.slice(5,7));
            mobileView='month';
            mobileMonth=month;
            mobileWeek=0;
            syncMobileControls();
            const target = $('issue-calendar-month-'+month);
            if (target) target.scrollIntoView({block:'start'});
        }
    };
    setActive(!panel.classList.contains('hidden'));
})();
