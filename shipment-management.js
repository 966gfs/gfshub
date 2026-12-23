(() => {
    'use strict';
    const kind='ilsin_shipments';
    const menu='일신비츠온 출하관리';
    const columns=[
        ['requestDate','요청일자'],
        ['customer','거래처'],['destination','납품처'],['code','품목코드'],['name','품명'],
        ['spec','규격'],['unit','단위'],['quantity','요청수량'],['dueDate','납기일'],['note','품목별 비고']
    ];
    const $=id=>document.getElementById(id);
    const text=(tag,value)=>Object.assign(document.createElement(tag),{textContent:value});
    const key=row=>row.requestNo+'-'+row.sourceRow;
    const equal=(a,b)=>columns.every(([field])=>a[field]===b[field])&&a.sourceRow===b.sourceRow;
    const format=n=>Number(n).toLocaleString('ko-KR');
    const pdf=()=>{
        if(!window.gfsShipmentPdf)throw Error('출하 PDF 인식 파일을 찾을 수 없습니다.');
        return window.gfsShipmentPdf;
    };
    let rows=[],dirty=false,loaded=false,unsubscribe,listenerDb,preview=[],editing,reading=false,serverError='';
    const queuedByUser=new Map();
    let reviewingQueued=false;
    const actorId=()=>window.gfsAuditActor?.()?.uid;
    const queuedRows=()=>queuedByUser.get(actorId())||[];
    const serverReady=()=>loaded&&r38Cloud();
    const ledger=workLedgers[kind]={
        menu,modal:'shipmentEditor',rows:()=>rows,dirty:()=>dirty,cache:async()=>{},
        describe:row=>row.requestDate+' · '+row.sourceRow+'행 · '+row.code,
        privateFields:['destination','note','requestNo','soNo'],
        deletes:new Set(),restores:new Map(),attempts:new Map(),
        accept(next){rows=next;dirty=false;render();refreshGlobalSaveIndicator()}
    };

    function allowed(){
        return Boolean(window.gfsAuditActor?.());
    }
    function canPreview(){
        if(allowed())return true;
        if(window.gfsRequireOperator){window.gfsRequireOperator();return false;}
        showToast('승인된 운영자로 로그인해주세요.',true);
        return false;
    }
    function canEdit(){
        if(!canPreview())return false;
        if(!r38Cloud()||!loaded) { showToast('출하 내역의 서버 조회를 먼저 완료해주세요.',true);return false; }
        return !blockWorkEdit(kind);
    }
    function setDirty(){
        dirty=true;
        refreshGlobalSaveIndicator();
        render();
    }
    async function save(){
        if(!dirty)return;
        if(!allowed()||!r38Cloud()||!loaded)throw Error('출하 내역 서버 연결 및 운영자 권한을 확인해주세요.');
        await saveWorkLedger(kind);
    }
    async function autoSaveConfirmed(){
        try{await save();showToast('출하 내역 자동 저장 완료');}
        catch(error){showToast('자동 저장 실패 · 전체 저장으로 재시도: '+error.message,true);}
    }
    function restore(entry){
        if(!canEdit())throw Error('출하 내역의 서버 연결과 권한을 확인해주세요.');
        if(rows.some(row=>row.id===entry.row.id))throw Error('동일한 요청번호와 원본 행이 이미 존재합니다.');
        captureWorkBaseline(kind);
        ledger.restores.set(entry.row.id,entry);
        rows=[...rows,entry.row];
        setDirty();
    }
    function connect(){
        if(!r38Cloud()){
            unsubscribe?.();
            unsubscribe=null;
            loaded=false;
            serverError='';
            if(!dirty)rows=[];
            render();
            return;
        }
        if(unsubscribe&&listenerDb===firestoreDb)return;
        unsubscribe?.();
        listenerDb=firestoreDb;
        loaded=false;
        serverError='';
        render();
        unsubscribe=firestoreDb.collection(kind).onSnapshot({includeMetadataChanges:true},snapshot=>{
            if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
            loaded=true;
            serverError='';
            if(!holdWorkSnapshot(kind))rows=snapshot.docs.map(doc=>({...doc.data(),id:doc.id}));
            render();
            if($('shipmentPreview').open&&!reading)renderPreview();
        },err=>{
            unsubscribe=null;
            loaded=false;
            serverError=err.code==='permission-denied'?'출하 컬렉션 조회 권한이 없습니다.':'출하 내역 서버 조회에 실패했습니다.';
            render();
        });
    }
    function visibleRows(){
        if(!loaded)return [];
        const y=$('shipmentYear').value,m=$('shipmentMonth').value;
        const query=$('shipmentSearch').value.trim().toLowerCase();
        const product=$('shipmentProduct').value;
        return rows.filter(r=>(!y||r.requestDate.slice(0,4)===y)&&(!m||r.requestDate.slice(5,7)===m)
            &&(!query||[r.code,r.name,r.spec].join(' ').toLowerCase().includes(query))
            &&(!product||r.code===product))
            .sort((a,b)=>b.requestDate.localeCompare(a.requestDate)||a.requestNo.localeCompare(b.requestNo)||a.sourceRow-b.sourceRow);
    }
    function aggregates(items){
        const units=new Map(), products=new Map(), months=new Map();
        for(const row of items){
            units.set(row.unit,(units.get(row.unit)||0)+row.quantity);
            const productKey=JSON.stringify([row.code,row.unit]);
            const product=products.get(productKey)||{code:row.code, spec:row.spec, unit:row.unit, qty:0};
            product.qty+=row.quantity;
            products.set(productKey,product);
            const month=row.requestDate.slice(0,7), bucket=months.get(month)||new Map();
            bucket.set(row.unit,(bucket.get(row.unit)||0)+row.quantity);
            months.set(month,bucket);
        }
        return {units,products:[...products.values()].sort((a,b)=>b.qty-a.qty||a.code.localeCompare(b.code)),months};
    }
    function homeSummary(){
        const periodParts=[$('shipmentYear').value?$('shipmentYear').value+'년':'전체 연도',$('shipmentMonth').value?Number($('shipmentMonth').value)+'월':''];
        const period=periodParts.filter(Boolean).join(' ')+' · 화면 조회 조건';
        if(serverError)return {ready:false,error:true,period};
        if(!loaded)return {ready:false,period};
        const items=visibleRows(),{units,products}=aggregates(items),top=products.slice(0,3);
        const total=[...units].map(([unit,qty])=>format(qty)+' '+unit).join(' / ')||'0 EA';
        const topUnits=new Map();
        for(const product of top)topUnits.set(product.unit,(topUnits.get(product.unit)||0)+product.qty);
        const topTotal=[...topUnits].map(([unit,qty])=>format(qty)+' '+unit).join(' / ')||'집계 대상 없음';
        return {ready:true,period,total,count:new Set(items.map(row=>row.requestNo)).size,top,topTotal};
    }
    function showAggregates(items){
        const {units,products}=aggregates(items);
        $('shipmentTotal').textContent=[...units].map(([unit,qty])=>format(qty)+' '+unit).join(' / ')||'0 EA';
        $('shipmentCount').textContent=format(new Set(items.map(row=>row.requestNo)).size)+'건';
        $('shipmentItems').textContent=format(new Set(items.map(row=>row.code)).size)+'종';
        const top=products.slice(0,3).map(p=>text('li',p.code+' · '+p.spec+' · '+format(p.qty)+' '+p.unit));
        $('shipmentTop').replaceChildren(...top);
        if(!top.length)$('shipmentTop').append(text('li','집계할 내역이 없습니다.'));
    }
    function updatePreviewSummary(counts){
        if(!counts){
            counts={same:0,changed:0,new:0,conflict:0};
            const current=new Map(rows.map(row=>[row.id,row]));
            const frequencies=new Map();
            for(const row of preview)frequencies.set(key(row),(frequencies.get(key(row))||0)+1);
            for(const row of preview){
                const saved=current.get(key(row));
                if(frequencies.get(key(row))>1)counts.conflict++;
                else if(saved)counts[equal(saved,row)?'same':'changed']++;
                else counts.new++;
            }
        }
        let summary=$('shipmentDuplicateSummary');if(!summary){summary=document.createElement('p');summary.id='shipmentDuplicateSummary';summary.style.cssText='font-size:12px;padding:8px;color:#334155';$('shipmentWarnings').after(summary)}summary.textContent=serverReady()?`전체 ${preview.length}행 · 신규 ${counts.new} · 동일 제외 ${counts.same} · 기존 변경 ${counts.changed} · 충돌 ${counts.conflict}`:`전체 ${preview.length}행 · 서버 비교 대기 · 충돌 ${counts.conflict}`;$('shipmentPreviewApply').disabled=reading||!preview.length||!allowed()||counts.conflict>0;
    }
    function render(){
        const status=$('shipmentStatus');
        status.textContent=serverError?serverError
            :!r38Cloud()?'Firebase 미연결 · 출하 내역 조회 대기'
            :!loaded?'출하 내역 서버 조회 중…':dirty?'미저장 변경 · 전체 저장 필요':'';
        $('shipmentUpload').disabled=reading;
        const queued=queuedRows();
        $('shipmentQueued').hidden=!queued.length;
        $('shipmentQueued').disabled=reading;
        $('shipmentQueued').textContent='반영 대기 '+format(queued.length)+'행';
        $('shipmentRegister').disabled=allowed()&&!loaded;
        for(const id of ['shipmentExcel','shipmentPrint'])$(id).disabled=!loaded;
        updatePreviewSummary();
        $('shipmentPreviewApply').textContent=serverReady()?'확인한 행 반영':'확인한 행을 반영 대기에 추가';
        $('shipmentPreviewConnection').textContent=allowed()&&!serverReady()
            ? (serverError||'출하 내역 서버 조회를 기다리는 중입니다.')+' 확인한 행은 현재 탭에서 대기하며, 서버에는 저장되지 않습니다.'
            : '';
        const year=$('shipmentYear'),selected=year.value;
        const years=loaded?[...new Set(rows.map(r=>r.requestDate.slice(0,4)))].sort().reverse():[];
        year.replaceChildren(new Option('전체 연도',''),...years.map(y=>new Option(y+'년',y)));
        year.value=years.includes(selected)?selected:'';
        const product=$('shipmentProduct'),selectedCode=product.value;
        const codes=loaded?[...new Set([...rows.map(r=>r.code),...(selectedCode?[selectedCode]:[])])].sort():[];
        product.replaceChildren(new Option('전체 품목',''),...codes.map(code=>new Option(code,code)));
        product.value=codes.includes(selectedCode)?selectedCode:'';
        const records=visibleRows();
        $('shipmentResult').textContent='조회 결과 '+format(records.length)+'행';
        const table=$('shipmentBody');
        table.replaceChildren();
        for(const record of records){
            const tr=document.createElement('tr');
            for(const [field,label] of columns){
                const td=text('td',field==='quantity'?format(record[field]):(record[field]||''));
                td.dataset.label=label;
                if(['requestDate','quantity','dueDate','unit'].includes(field))td.className='shipment-short';
                tr.append(td);
            }
            const actions=document.createElement('td');
            actions.dataset.label='관리';
            actions.className='no-print shipment-actions';
            actions.append(gfsManageButton('수정',()=>openEditor(record,false)),gfsManageButton('삭제',()=>remove(record)));
            tr.append(actions);
            table.append(tr);
        }
        if(!records.length){
            const cell=text('td','조회할 출하 내역이 없습니다.');
            cell.colSpan=columns.length+1;
            table.insertRow().append(cell);
        }
        showAggregates(records);
        window.gfsHomeDashboard?.queue();
    }
    function closeEditor(){
        $('shipmentEditor').close();
        $('shipmentEditor').classList.add('hidden');
    }
    function openEditor(record,fromPreview){
        if(fromPreview?!canPreview():!canEdit())return;
        // Manual entries keep a separate internal ID without requiring an ERP number.
        const internalId=record?null:'0000'+Array.from(crypto.getRandomValues(new Uint32Array(4)),
            part=>String(part).padStart(10,'0')).join('');
        editing={record,fromPreview,internalId};
        const fields=$('shipmentFields');
        fields.replaceChildren();
        const defaults=record||{name:'유도등',unit:'EA'};
        for(const [field,label] of [['sourceRow','원본 행 번호'],...columns]){
            const el=text('label',label);
            const input=document.createElement(['note','spec'].includes(field)?'textarea':'input');
            input.name=field;
            if(field==='sourceRow'||field==='quantity') {
                input.type='number';input.min='1';input.step=field==='quantity'?'any':'1';
            }
            if(field==='requestDate'||field==='dueDate')input.type='date';
            input.value=defaults[field]??'';
            input.readOnly=field==='name'||Boolean(record&&field==='sourceRow');
            el.append(input);
            fields.append(el);
        }
        $('shipmentEditError').textContent='';
        $('shipmentEditor').classList.remove('hidden');
        $('shipmentEditor').showModal();
    }
    async function submit(e){
        e.preventDefault();
        if(editing?.fromPreview?!canPreview():!canEdit())return;
        const data=Object.fromEntries([...new FormData(e.currentTarget)].map(([k,v])=>[k,v.trim()]));
        const parser=await pdf();
        const row={...data,requestNo:editing.record?.requestNo||'DR'+editing.internalId,
            soNo:editing.record?.soNo||'SN'+editing.internalId,
            quantity:Number(data.quantity),sourceRow:Number(data.sourceRow),unit:data.unit.toUpperCase()};
        row.id=key(row);
        const errors=parser.shipmentRowErrors(row);
        if(errors.length){$('shipmentEditError').textContent=errors.join(', ')+' 항목을 확인해주세요.';return;}
        if(editing.fromPreview){
            Object.assign(editing.record,row);
            renderPreview();
        }else{
            if(rows.some(v=>v.id===row.id&&v.id!==editing.record?.id)){
                $('shipmentEditError').textContent='이미 등록된 행입니다. 기존 행을 수정해주세요.';
                return;
            }
            captureWorkBaseline(kind);
            if(editing.record&&editing.record.id!==row.id){$('shipmentEditError').textContent='기존 요청번호와 원본 행 식별자는 변경할 수 없습니다.';return;}
            rows=[...rows.filter(r=>r.id!==row.id),row];
            setDirty();
        }
        const confirmed=!editing.fromPreview;
        closeEditor();
        if(confirmed)await autoSaveConfirmed();
    }
    async function remove(row){
        if(!canEdit()||!confirm(row.code+' '+row.sourceRow+'행을 삭제하시겠습니까?'))return;
        r35StageDelete(kind,row);
        rows=rows.filter(x=>x.id!==row.id);
        setDirty();
        await gfsAutoSaveLedger(kind,[row.id]);
    }
    function renderPreview(){
        const table=$('shipmentPreviewBody');
        table.replaceChildren();
        const current=new Map(rows.map(r=>[r.id,r]));
        const known=new Set(rows.map(r=>r.requestNo));
        const counts={same:0,changed:0,new:0,conflict:0};const frequencies=new Map();for(const row of preview)frequencies.set(key(row),(frequencies.get(key(row))||0)+1);
        for(const row of preview){
            const tr=table.insertRow();
            const saved=current.get(key(row));
            const conflict=frequencies.get(key(row))>1;const state=conflict?'중복 충돌 · 확인 필요':!serverReady()?'서버 비교 대기':saved?(equal(saved,row)?'동일 · 제외':'기존 행 변경'):known.has(row.requestNo)?'기존 요청에 행 추가':'신규';if(conflict)counts.conflict++;else if(saved)counts[equal(saved,row)?'same':'changed']++;else counts.new++;
            for(const [label,value] of [['구분',state],['원본 행',row.sourceRow],...columns.map(([field,label])=>[label,row[field]])]){
                const cell=text('td',value??'');
                cell.dataset.label=label;
                tr.append(cell);
            }
            const action=tr.insertCell();
            action.dataset.label='관리';
            action.className='shipment-actions';
            action.append(gfsManageButton('수정',()=>openEditor(row,true)),gfsManageButton('제외',()=>{
                preview=preview.filter(candidate=>candidate!==row);
                renderPreview();
            }));
        }
        updatePreviewSummary(counts);
    }
    async function readFiles(files){
        if(reading||!files.length||!canPreview())return;
        reading=true;
        reviewingQueued=false;
        preview=[];
        render();
        $('shipmentPreviewBody').replaceChildren();
        $('shipmentPreviewApply').disabled=true;
        $('shipmentWarnings').textContent='PDF 읽는 중…';
        $('shipmentPreview').showModal();
        const candidates=[],warnings=[];
        try {
            const parser=await pdf();
            for(const [i,file] of [...files].entries()){
                try{
                    const result=await parser.readShipmentPdf(file);
                    candidates.push(...result.rows);
                    warnings.push(...result.warnings.map(w=>(i+1)+'번 파일 · '+w));
                    if(result.excluded)warnings.push((i+1)+'번 파일 · 유도등 외 품목 '+result.excluded+'행 제외');
                }catch(err){
                    const reason=err.code==='pdf-library-unavailable'||/worker|Failed to fetch dynamically imported module/i.test(err.message)
                        ?'PDF.js 또는 인식 워커를 불러오지 못했습니다. 네트워크 또는 사내 차단 설정을 확인해주세요.'
                        :err.name==='PasswordException'?'암호가 설정된 PDF입니다. 암호가 없는 사본을 사용해주세요.'
                        :err.name==='InvalidPDFException'?'유효한 PDF 파일이 아닙니다.'
                        :'PDF를 읽을 수 없습니다. 파일이 손상되었는지 확인해주세요.';
                    warnings.push((i+1)+'번 파일 · '+reason);
                }
            }
            if(!allowed())return;
            preview=candidates.filter((row,i)=>candidates.findIndex(other=>key(other)===key(row)&&equal(other,row))===i);
            $('shipmentWarnings').textContent=warnings.join('\n')||'추출한 행을 확인한 뒤 등록에 반영해주세요.';
            renderPreview();
        }catch(err){
            $('shipmentWarnings').textContent='출하 PDF 인식 파일을 찾을 수 없습니다. 홈페이지 파일과 shipment-pdf.js, vendor 폴더가 함께 있는지 확인해주세요.';
        }finally{
            reading=false;
            $('shipmentPdf').value='';
            render();
        }
    }
    async function applyPreview(){
        if(!canPreview()||reading||!preview.length||blockWorkEdit(kind))return;
        const parser=await pdf();
        const invalid=preview.find(row=>parser.shipmentRowErrors(row).length);
        if(invalid){$('shipmentWarnings').textContent=invalid.sourceRow+'행의 '+parser.shipmentRowErrors(invalid).join(', ')+' 값을 수정하거나 해당 행을 제외해주세요.';return;}
        const ids=preview.map(key);
        if(new Set(ids).size!==ids.length){
            $('shipmentWarnings').textContent='같은 요청번호와 행 번호에 서로 다른 값이 있습니다. 반영할 행 하나를 남기고 나머지를 제외해주세요.';
            return;
        }
        if(!serverReady()){
            const queue=new Map((reviewingQueued?[]:queuedRows()).map(row=>[key(row),row]));
            for(const row of preview)queue.set(key(row),{...row});
            queuedByUser.set(actorId(),[...queue.values()]);
            $('shipmentPreview').close();
            render();
            showToast(queue.size+'행 반영 대기 · 서버에 저장되지 않았습니다.');
            return;
        }
        const current=new Map(rows.map(r=>[r.id,r]));
        const changed=preview.filter(row=>!current.has(key(row))||!equal(current.get(key(row)),row));
        if(!changed.length){
            if(reviewingQueued){queuedByUser.delete(actorId());render();}
            showToast('동일한 행은 이미 등록되어 있습니다.');$('shipmentPreview').close();return;
        }
        const known=new Set(rows.map(r=>r.requestNo));
        const existing=[...new Set(changed.filter(row=>known.has(row.requestNo)).map(row=>row.requestNo))];
        if(existing.length&&!confirm('기존 요청 '+existing.length+'건의 변경 또는 추가 행을 반영하시겠습니까? PDF에 없는 기존 행은 유지됩니다.'))return;
        captureWorkBaseline(kind);
        for(const row of changed)current.set(key(row),{...row,id:key(row)});
        rows=[...current.values()];
        if(reviewingQueued)queuedByUser.delete(actorId());
        setDirty();
        $('shipmentPreview').close();
        await autoSaveConfirmed();
    }
    async function excel(){
        if(!loaded)return;
        const selected=visibleRows();
        if(!window.ExcelJS){
            await new Promise((resolve,reject)=>{
                const script=document.createElement('script');
                script.src='https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
                script.onload=resolve;script.onerror=reject;document.head.append(script);
            });
        }
        const book=new ExcelJS.Workbook();
        const sheet=book.addWorksheet('일신비츠온 출하관리');
        sheet.columns=[{header:'원본 행',key:'sourceRow',width:10},...columns.map(([key,header])=>({key,header,width:['spec','note'].includes(key)?42:20}))];
        sheet.addRows(selected);
        sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
        sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF243B53'}};
        sheet.views=[{state:'frozen',ySplit:1}];
        sheet.autoFilter={from:{row:1,column:1},to:{row:1,column:sheet.columns.length}};
        const url=URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
        const a=document.createElement('a');
        a.href=url;a.download='일신비츠온_출하요청.xlsx';a.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    for(const el of ['shipmentYear','shipmentMonth','shipmentProduct','shipmentSearch'])$(el).addEventListener('input',render);
    $('shipmentMonth').append(...Array.from({length:12},(_,i)=>new Option((i+1)+'월',String(i+1).padStart(2,'0'))));
    $('shipmentUpload').onclick=()=>{if(canPreview())$('shipmentPdf').click()};
    $('shipmentPdf').onchange=e=>void readFiles(e.target.files);
    $('shipmentRegister').onclick=()=>openEditor(null,false);
    $('shipmentQueued').onclick=()=>{
        if(!canPreview()||!queuedRows().length)return;
        reviewingQueued=true;
        preview=queuedRows().map(row=>({...row}));
        $('shipmentWarnings').textContent='현재 탭에서 대기 중인 행입니다. 서버 조회가 가능하면 기존 행과 비교합니다.';
        renderPreview();
        $('shipmentPreview').showModal();
        connect();
    };
    $('shipmentPreviewClose').onclick=()=>$('shipmentPreview').close();
    $('shipmentPreviewApply').onclick=()=>void applyPreview();
    $('shipmentEditCancel').onclick=closeEditor;
    $('shipmentEditor').addEventListener('close',()=>$('shipmentEditor').classList.add('hidden'));
    $('shipmentEditForm').addEventListener('submit',e=>void submit(e));
    $('shipmentExcel').onclick=()=>excel().catch(()=>showToast('엑셀 파일을 만들 수 없습니다.',true));
    $('shipmentPrint').onclick=()=>{if(loaded)window.print()};
    window.gfsShipment={connect,restore,save,dueSoon(){if(!loaded)return {ready:false,error:!!serverError};const now=new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Seoul"}),t=Date.parse(now);return {ready:true,items:rows.filter(r=>{const d=String(r.dueDate||"");return /^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&Date.parse(d)>=t&&Date.parse(d)<=t+3*86400000}).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)).map(r=>({name:[r.code,r.name].filter(Boolean).join(" "),detail:"요청번호 "+r.requestNo+" · "+r.quantity+" "+r.unit+"\n납기 "+r.dueDate+" · "+(Date.parse(r.dueDate)-t)/86400000+"일 남음",spec:r.spec||'',code:r.code||'',quantity:r.quantity,unit:r.unit||'',dueDate:r.dueDate,daysLeft:(Date.parse(r.dueDate)-t)/86400000}))}},dirty:()=>dirty,summary:homeSummary};
    new MutationObserver(connect).observe($('gfsLoginBtn'),{childList:true,subtree:true});
    window.addEventListener('beforeunload',e=>{if(dirty||queuedByUser.size||$('shipmentEditor').open||preview.length&&$('shipmentPreview').open){e.preventDefault();e.returnValue=''}});
    render();
})();
