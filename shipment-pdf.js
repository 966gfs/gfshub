(function(){
'use strict';
const scriptUrl=typeof document==='undefined'?null:document.currentScript?.src;
let fallbackWorker;
const customerName = '일신비츠온';
const compact = value => value.replace(/\s+/g, '');
const datePattern = /\b(\d{4})[-./](\d{1,2})[-./](\d{1,2})\b/;

function shipmentDate(value) {
    const m = value.match(datePattern);
    if (!m) return '';
    const date = m.slice(1).map((v, i) => i ? v.padStart(2, '0') : v).join('-');
    const time = Date.parse(date);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? date : '';
}

function shipmentLines(items) {
    const sorted = items.filter(x => x.str?.trim() && x.transform)
        .map(x => ({text:x.str.normalize('NFKC').trim(), x:x.transform[4], y:x.transform[5]}))
        .sort((a,b) => b.y-a.y || a.x-b.x);
    const lines = [];
    for (const part of sorted) {
        let line = lines.at(-1);
        if (!line || Math.abs(line.y-part.y)>2.5) {
            line = {y:part.y, parts:[]};
            lines.push(line);
        }
        line.parts.push(part);
    }
    return lines.map(line => {
        const parts = line.parts.sort((a,b) => a.x-b.x);
        return {parts, text:parts.map(x=>x.text).join(' ')};
    });
}

function column(line, label) {
    const parts=line.parts;
    for (let start=0;start<parts.length;start++) {
        let title='';
        for(let end=start;end<Math.min(start+5,parts.length);end++){
            title+=compact(parts[end].text);
            if(title===label)return parts[start].x;
            if(!label.startsWith(title))break;
        }
    }
    return NaN;
}

function tableBounds(line) {
    const text=compact(line.text);
    if(!/^No\.?/i.test(text)||!text.includes('요청수량')||!text.includes('납기일'))return null;
    const [code,name,spec]=['품목','품명','규격'].map(label=>column(line,label));
    if(!(code<name&&name<spec))return null;
    return {left:(code+name)/2,right:name+(spec-name)*.42};
}

function pageMeta(lines) {
    const texts=lines.map(line=>line.text);
    const codes=texts.find(t=>/\bDR\d+\b/i.test(t));
    const client=texts.find(t=>/거\s*래\s*처/.test(t))||'';
    const destination=texts.find(t=>/납\s*품\s*처/.test(t))||'';
    const dated=texts.find(t=>/요\s*청\s*일\s*자/.test(t))||'';
    return {
        requestNo:codes?.match(/\bDR\d+\b/i)?.[0]?.toUpperCase()||'',
        soNo:codes?.match(/\bSN\d+\b/i)?.[0]?.toUpperCase()||'',
        requestDate:shipmentDate(dated),
        customer:client.match(/거\s*래\s*처\s*[:：]?\s*(.*?)(?=납\s*품\s*처|$)/)?.[1]?.trim()
            .replace(/주\s*식\s*회\s*사/g,'주식회사').replace(/일\s*신\s*비\s*츠\s*온/g,customerName)||'',
        destination:destination.match(/납\s*품\s*처\s*[:：]?\s*(.+)$/)?.[1]?.trim()||''
    };
}

function shipmentRowErrors(row) {
    const errors=[];
    if(!/^DR\d+$/.test(row.requestNo))errors.push('요청번호(DR)');
    if(!/^SN\d+$/.test(row.soNo))errors.push('S/O 번호(SN)');
    if(!Number.isSafeInteger(row.sourceRow)||row.sourceRow<1)errors.push('원본 행 번호');
    if(!compact(row.customer).includes(customerName))errors.push('거래처');
    if(row.name!=='유도등')errors.push('품명');
    if(!row.code.trim())errors.push('품목코드');
    if(shipmentDate(row.requestDate)!==row.requestDate||!row.requestDate)errors.push('요청일자');
    if(shipmentDate(row.dueDate)!==row.dueDate||!row.dueDate)errors.push('납기일');
    if(!row.unit.trim())errors.push('단위');
    if(!Number.isFinite(row.quantity)||row.quantity<=0)errors.push('요청수량');
    return errors;
}

function parseShipmentPages(pages, fingerprint='') {
    const rows=[],warnings=[];
    let previousMeta={}, previousBounds=null;
    let excluded=0;
    for(const [index,items] of pages.entries()){
        const page=index+1;
        const lines=shipmentLines(items);
        const meta=pageMeta(lines);
        if(meta.requestNo && meta.requestNo!==previousMeta.requestNo) {
            previousMeta={};
            previousBounds=null;
        }
        previousMeta={...previousMeta,...Object.fromEntries(Object.entries(meta).filter(([,v])=>v))};
        if(!compact(previousMeta.customer||'').includes(customerName)){
            warnings.push(page+'쪽 · 일신비츠온 거래처를 확인할 수 없어 제외했습니다.');
            continue;
        }
        const header=lines.findIndex(line=>tableBounds(line));
        if(header>=0)previousBounds=tableBounds(lines[header]);
        if(!previousBounds){
            warnings.push(page+'쪽 · 품목·품명·규격 표 머리글을 확인할 수 없습니다.');
            continue;
        }
        for(const line of lines.slice(header+1)){
            const prefix=line.parts.filter(p=>p.x<previousBounds.left).map(p=>p.text).join(' ');
            if(!/^\d+\b/.test(prefix))continue;
            const identity=prefix.match(/^(\d+)\s+([A-Za-z0-9][A-Za-z0-9._-]*)$/);
            const name=line.parts.filter(p=>p.x>=previousBounds.left&&p.x<previousBounds.right).map(p=>p.text).join(' ');
            if(compact(name)!=='유도등'){
                if(!name)warnings.push(page+'쪽 · '+prefix+' 품명을 확인할 수 없어 제외했습니다.');
                else excluded++;
                continue;
            }
            if(!identity){
                warnings.push(page+'쪽 · '+prefix+'의 원본 행 번호 또는 품목코드를 확인할 수 없어 제외했습니다.');
                continue;
            }
            const tail=line.parts.filter(p=>p.x>=previousBounds.right).map(p=>p.text).join(' ');
            const match=tail.match(/^(.*?)\s*\b([A-Z]{1,6})\s+([\d,]+(?:\.\d+)?)\s*(\d{4}[-./]\d{1,2}[-./]\d{1,2})(?:\s*(.*))?$/i);
            const row={requestNo:'',soNo:'',requestDate:'',customer:'',destination:'',...previousMeta,
                sourceRow:Number(identity[1]),code:identity[2],name:'유도등',
                spec:match?.[1]?.trim()||'',unit:match?.[2]?.toUpperCase()||'',
                quantity:match?Number(match[3].replace(/,/g,'')):0,dueDate:shipmentDate(match?.[4]||''),
                note:(match?.[5]||'').trim().replace(/^무\s*방\s*향\s*(\d+)$/,'무방향 $1')};
            // Keep numbered requests compatible with existing rows. Unnumbered PDFs
            // use the same internal key each time that document is imported.
            if(!row.requestNo){
                if(row.soNo) row.requestNo='DR0002'+row.soNo.slice(2);
                else if(/^[a-f0-9]+$/i.test(fingerprint))row.requestNo='DR0001'+BigInt('0x'+fingerprint).toString();
            }
            if(!row.soNo&&row.requestNo)row.soNo='SN'+row.requestNo.slice(2);
            if(!match||shipmentRowErrors(row).length)warnings.push(page+'쪽 '+row.sourceRow+'행 · 미리보기에서 인식되지 않은 값을 확인하세요.');
            rows.push(row);
        }
    }
    if(!rows.length)warnings.push('등록 가능한 유도등 행을 찾지 못했습니다. 스캔본은 텍스트 PDF로 다시 받아주세요.');
    return {rows,warnings,excluded};
}


function loadFallbackWorker(url){
    if(globalThis.pdfjsWorker?.WorkerMessageHandler)return Promise.resolve();
    fallbackWorker??=new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src=url.href;
        script.onload=()=>globalThis.pdfjsWorker?.WorkerMessageHandler?resolve():reject(Error('PDF worker unavailable'));
        script.onerror=()=>{script.remove();reject(Error('PDF worker unavailable'));};
        document.head.append(script);
    }).catch(err=>{fallbackWorker=undefined;throw err;});
    return fallbackWorker;
}

async function readShipmentPdf(file){
    const pdfjs=globalThis.pdfjsLib;
    if(!pdfjs?.getDocument||!scriptUrl)throw Object.assign(Error('PDF.js를 불러오지 못했습니다.'),{code:'pdf-library-unavailable'});
    const url=new URL('./vendor/pdfjs-4.10.38/pdf.worker.min.js',scriptUrl);
    const data=new Uint8Array(await file.arrayBuffer());
    if(url.protocol==='file:'){
        await loadFallbackWorker(url);
        return extract(pdfjs,{data});
    }

    let port,worker;
    try {
        port=new Worker(url);
        worker=new pdfjs.PDFWorker({port});
        return await extract(pdfjs,{data:data.slice(),worker});
    }catch(err){
        if(err?.name==='PasswordException'||err?.name==='InvalidPDFException')throw err;
        await loadFallbackWorker(url);
        return await extract(pdfjs,{data});
    }finally{
        worker?.destroy();
        port?.terminate();
    }
}

async function extract(pdfjs,options){
    const task=pdfjs.getDocument({...options,isEvalSupported:false,stopAtErrors:true});
    try{
        const pdf=await task.promise;
        const pages=[];
        for(let i=1;i<=pdf.numPages;i++)pages.push((await (await pdf.getPage(i)).getTextContent()).items);
        return parseShipmentPages(pages,pdf.fingerprints[0]);
    }finally{await task.destroy();}
}

const api={shipmentDate,shipmentLines,shipmentRowErrors,parseShipmentPages,readShipmentPdf};
if(typeof module==='object'&&module.exports)module.exports=api;
else globalThis.gfsShipmentPdf=api;
})();
