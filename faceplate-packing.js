/* Faceplate packing worksheet. All workbook processing stays in the browser. */
(function (root) {
  'use strict';
  const directions = ['좌상우하', '좌하우상'];
  const clean = v => v == null ? '' : String(v).trim();
  const numeric = v => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  const qty = v => {
    if (numeric(v)) return v;
    const s=clean(v);
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)\s*(?:EA)?$/i.test(s)) return null;
    const n=Number(s.replace(/\s*EA$/i,'').replace(/,/g,''));
    return numeric(n)?n:null;
  };
  const emptyQty = v => v == null || /^(?:\s*|[-–—])$/.test(clean(v));
  // Quantities decide whether a row is ordered. Preserve the original floor
  // labels, including PH and project-specific labels, without renumbering.
  const floorLabel = v => {
    const s=clean(v);
    return !!s&&!/^(?:[-–—↑↓↕]+|층수|좌측(?:층수)?|우측(?:층수)?|왼쪽(?:층수)?|오른쪽(?:층수)?|수량(?:\s*\(?EA\)?)?|구분|합계|소계|총계|좌상\s*우하|좌하\s*우상)$/i.test(s);
  };
  const uncachedFormula = (s,r,c) => {
    const v=s.getCell(r,c).value;
    return v && typeof v==='object' && ('formula' in v || 'sharedFormula' in v) && v.result==null;
  };
  // Only evaluate a local, single-column SUM when Excel has no cached result.
  // Other formulas still require a cached value or operator review.
  function subtotalValue(s,r,c) {
    const v=s.getCell(r,c).value;
    const cached=qty(value(s.getCell(r,c)));
    if(cached!==null)return cached;
    const m=typeof v?.formula==='string'&&v.formula.match(/^SUM\(\s*\$?([A-Z]+)\$?(\d+)\s*:\s*\$?([A-Z]+)\$?(\d+)\s*\)$/i);
    if(!m||m[1].toUpperCase()!==m[3].toUpperCase())return null;
    const col=[...m[1].toUpperCase()].reduce((n,x)=>n*26+x.charCodeAt(0)-64,0);
    const first=Number(m[2]),last=Number(m[4]);
    if(col!==c||first<1||last>=r||last<first||last-first>100000)return null;
    let total=0;
    for(let row=first;row<=last;row++){
      if(quantityCellError(s,row,c)||uncachedFormula(s,row,c))return null;
      const raw=value(s.getCell(row,c));
      if(emptyQty(raw))continue;
      const n=qty(raw);if(n===null)return null;
      total+=n;if(!Number.isSafeInteger(total))return null;
    }
    return total;
  }
  const quantityCellError = (s,r,c) => {
    const v=s.getCell(r,c).value;
    return v && typeof v==='object' && (v.error || v.result?.error);
  };
  function value(cell) {
    const v = cell.value;
    if (v instanceof Date) return v.toISOString().slice(0,10);
    if (v && typeof v === 'object') {
      if ('result' in v) return v.result;
      if ('richText' in v) return v.richText.map(t => t.text).join('');
      if ('text' in v) return v.text;
      return '';
    }
    return v;
  }
  const cell = (s,r,c) => value(s.getCell(r,c));
  const normalizeDate = v => {
    const s=clean(v);
    const m=s.match(/^(\d{4}|\d{2})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})(?:일|\.|\s|$)/);
    if(!m)return s.replace(/\s+/g,'');
    const y=Number(m[1])+(m[1].length===2?2000:0), month=Number(m[2]), day=Number(m[3]);
    const d=new Date(Date.UTC(y,month-1,day));
    if(d.getUTCFullYear()!==y||d.getUTCMonth()!==month-1||d.getUTCDate()!==day)return s;
    return d.toISOString().slice(0,10);
  };
  const validDue = v => {
    const s=clean(v);
    return s==='긴급' || (/^\d{4}-\d{2}-\d{2}$/.test(s) && normalizeDate(s)===s &&
      (()=>{const d=new Date(s+'T00:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s})());
  };
  // Read the contents of sheets, regardless of their names. Merged cells are
  // visited only at their master so headings are not counted more than once.
  function readTemplate(book) {
    const rows=[],issues=[],warnings=[],meta=[],controls=[];
    const norm=v=>clean(v).replace(/\s+/g,'');
    const coord=(r,c)=>{let s='';for(let n=c;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s+r};
    const floor=v=>/^(?:B\d+F|\d+F|PH(?:\d+F?)?|RF|PIT|\d+층|지하\s*\d+층|옥탑(?:층)?)$/i.test(clean(v));
    const identity=t=>{
      const n=clean(t);
      const b=n.match(/(?:^|[^0-9])((?:\d+)\s*동)(?=\s*\d+\s*(?:계단|코어)|$|[^가-힣0-9])/)
        ||n.match(/(상가동|외부)(?=$|[^가-힣0-9])/);
      const z=n.match(/(?:^|[^가-힣0-9])((?:\d+|[A-Za-z])\s*구역)(?=$|[^가-힣0-9])/)
        ||n.match(/(?:^|[^가-힣0-9])(구역\s*(?:\d+|[A-Za-z]))(?=$|[^가-힣0-9])/);
      return {building:b?norm(b[1]):'',zone:z?norm(z[1]):''};
    };
    function scan(s) {
      const grid=new Map();
      s.eachRow((row,r)=>row.eachCell((c,col)=>{
        if(c.isMerged&&c.master.address!==c.address)return;
        const v=value(c);if(v==null||v==='')return;
        if(!grid.has(r))grid.set(r,new Map());grid.get(r).set(col,v);
      }));
      return grid;
    }
    const sheets=book.worksheets.map(s=>({s,g:scan(s)}));
    function metadata(s,g) {
      const m={sheet:s.name,site:'',address:'',contact:'',phone:'',order:'',due:'',note:'',locations:{}};
      const labels={'현장명':'site','배송지주소':'address','납품주소':'address','담당자':'contact',
        '연락처':'phone','발주일':'order','납기요청일':'due','납기일':'due','비고':'note'};
      for(const [r,cells] of g) {
        if(r>80)continue;
        for(const [col,v] of cells) {
          const key=labels[norm(v)];if(!key||m[key])continue;
          const next=[...cells].filter(([c])=>c>col).sort((a,b)=>a[0]-b[0])[0];
          if(next&&!labels[norm(next[1])]){
            m[key]=clean(next[1]);m.locations[key]=s.getCell(r,next[0]).address;
          }
        }
      }
      return m;
    }
    const candidates=[];
    for(const {s,g} of sheets) {
      const headers=[],flat=[];
      const aliases={building:['동','동명'],zone:['구역','구역명'],stairs:['계단','계단명','코어'],
        direction:['표시면','방향'],left:['좌측층수','왼쪽층수'],right:['우측층수','오른쪽층수'],qty:['수량','수량EA','EA']};
      for(const [r,cells] of g){
        const cols={};
        for(const [c,v] of cells)for(const [key,names] of Object.entries(aliases))
          if(names.includes(norm(v)))cols[key]=c;
        if(cols.direction&&cols.left&&cols.right&&cols.qty)flat.push({r,cols});
        for(const [c,v] of cells) {
          const d=norm(v);if(!directions.includes(d))continue;
          let hasQty=false;
          for(let rr=r+1;rr<=r+5;rr++)for(const [cc,vv] of g.get(rr)||[])
            if(cc>=c+2&&cc<=c+3&&/^수량(?:\(EA\)|EA)?$/i.test(norm(vv)))hasQty=true;
          if(hasQty)headers.push({r,c,d});
        }
      }
      if(headers.length||flat.length)candidates.push({s,g,headers,flat});
    }
    // A total/overall sheet often repeats the detail sheets.
    const summaryName=n=>/^(?:합계|총괄|전체|취합|메인|메인발주서|발주서|summary)$|\((?:합계|총괄|전체|취합|summary)\)\s*$/i.test(n.trim().replace(/\s+/g,''));
    const isMainName=n=>/^(?:메인(?:발주서)?|총괄)(?:$|[ _-].+)|^.+[ _-](?:메인(?:발주서)?|총괄)$/i.test(n.trim());
    const isSummary=n=>summaryName(n)||isMainName(n);
    const detail=candidates.filter(x=>!isSummary(x.s.name));
    const selected=detail.length?detail:candidates;
    // Read the independent overall sheet without adding its rows to packing.
    const references=[];
    if(detail.length)for(const {s,g,headers,flat} of candidates.filter(x=>isSummary(x.s.name))){
      for(const {r:hr,c:hc,d} of headers){
        const next=headers.find(h=>h.r===hr&&h.c>hc);
        const end=next?next.c-1:hc+8;
        let qc=0;
        for(let r=hr;r<=hr+5&&!qc;r++)for(const [c,v] of g.get(r)||[])
          if(c>=hc&&c<=end&&/^수량(?:\(EA\)|EA)?$/i.test(norm(v))){qc=c;break}
        if(!qc){issues.push({where:s.name+'!'+coord(hr,hc),message:'총괄 수량 열을 찾지 못했습니다.'});continue}
        const lines=[];let declared=null,where=s.name+'!'+coord(hr,hc);
        for(let r=hr+1;r<=s.rowCount;r++){
          if(headers.some(h=>h.r===r&&h.c<=qc&&h.c>=hc))break;
          const cells=g.get(r)||new Map(),l=clean(cells.get(hc)),rr=clean(cells.get(hc+1)),raw=cells.get(qc),q=qty(raw);
          if(l==='합계'||l==='소계'||l==='총계'){
            where=s.name+'!'+coord(r,qc);declared=subtotalValue(s,r,qc);
            if(quantityCellError(s,r,qc)||declared===null)
              issues.push({where,message:'총괄 합계 수식을 확인하세요. 자동 계산할 수 없는 형식입니다.'});
            break;
          }
          if(quantityCellError(s,r,qc)||uncachedFormula(s,r,qc)){
            if((floorLabel(l)&&floorLabel(rr))||floor(l)||floor(rr))issues.push({where:s.name+'!'+coord(r,qc),message:'총괄 수량 오류 또는 수식 계산값 누락입니다.'});
            continue;
          }
          if(emptyQty(raw)||q===0)continue;
          if(floorLabel(l)&&floorLabel(rr)&&q!==null)lines.push({left:l,right:rr,qty:q});
          else if(floor(l)||floor(rr)||q!==null||(floorLabel(l)&&floorLabel(rr)))issues.push({where:s.name+'!'+coord(r,qc),message:'총괄 층수·수량을 확인하세요.'});
        }
        const actual=lines.reduce((n,l)=>n+l.qty,0);
        if(declared!==null&&declared!==actual)issues.push({where,message:'총괄 합계 '+declared+'EA와 총괄 상세 '+actual+'EA가 다릅니다.'});
        references.push({sheet:s.name,direction:d,declared,actual,where,lines});
      }
      // A flat summary is also a source of independently entered quantities.
      if(!headers.length)for(const {r:hr,cols} of flat){
        const end=flat.find(x=>x.r>hr)?.r||s.rowCount+1;
        const byDirection=new Map();
        for(let r=hr+1;r<end;r++){
          const d=norm(cell(s,r,cols.direction)),l=clean(cell(s,r,cols.left)),rr=clean(cell(s,r,cols.right)),q=qty(cell(s,r,cols.qty));
          if(!directions.includes(d)||q===null||q===0)continue;
          if(!floorLabel(l)||!floorLabel(rr)){issues.push({where:s.name+'!'+coord(r,cols.qty),message:'총괄 층수를 확인하세요.'});continue}
          if(!byDirection.has(d))byDirection.set(d,{sheet:s.name,direction:d,declared:null,actual:0,where:s.name+'!'+coord(hr,cols.qty),lines:[]});
          const ref=byDirection.get(d);ref.actual+=q;ref.lines.push({left:l,right:rr,qty:q});
        }
        references.push(...byDirection.values());
      }
    }
    for(const {s,g} of sheets){
      if(candidates.some(x=>x.s===s))continue;
      const vals=[...g.values()].flatMap(cells=>[...cells.values()]);
      if(isSummary(s.name)){
        if(vals.some(floor)||vals.some(v=>directions.includes(norm(v))))
          issues.push({where:s.name,message:'총괄 시트의 수량 표를 식별하지 못했습니다. 총괄과 상세 대조를 위해 양식을 확인하세요.'});
        continue;
      }
      if(vals.some(floor)&&vals.some(v=>qty(v)!==null))
        issues.push({where:s.name,message:'층수 데이터가 있는 시트의 방향·수량 열을 식별하지 못했습니다. 누락 방지를 위해 생성을 중단합니다.'});
    }
    const owners=new Map();
    function separate(base,stairs,d,sheet,where) {
      const key=JSON.stringify([base,stairs,d]), prev=owners.get(key);
      if(!prev){owners.set(key,{sheet,where});return base}
      if(prev.sheet===sheet&&prev.where===where)return base;
      issues.push({where,message:'동·계단·방향이 '+prev.where+'와 같습니다. 중복 여부 또는 구역을 원본에서 확인하세요.'});
      return base;
    }
    for(const {s,g,headers,flat} of selected) {
      const m=metadata(s,g);meta.push(m);
      const sheetId=identity(s.name);
      if(flat.length&&!headers.length) {
        for(let f=0;f<flat.length;f++){
          const {r:hr,cols}=flat[f], end=flat[f+1]?.r||s.rowCount+1;
          const groupNames=new Map();
          let building=sheetId.building,zone=sheetId.zone,stairs='';
          for(let r=hr+1;r<end;r++){
            const cells=g.get(r)||new Map(), get=k=>{
              if(!cols[k])return '';
              const v=cells.get(cols[k]);if(v!=null)return clean(v);
              const merged=s.getCell?.(r,cols[k]);return merged?.isMerged?clean(value(merged)):'';
            };
            if(get('building')&&get('building')!==building){building=get('building');zone=sheetId.zone;stairs=''}
            if(get('zone'))zone=get('zone');
            if(get('stairs'))stairs=get('stairs');
            const d=norm(get('direction')),l=get('left'),rr=get('right'),raw=cells.get(cols.qty),q=qty(raw);
            if(['합계','소계','총계'].includes(l)||['합계','소계','총계'].includes(get('building')))continue;
            if(quantityCellError(s,r,cols.qty)&&(floor(l)||floor(rr)||(floorLabel(l)&&floorLabel(rr)))){
              issues.push({where:s.name+'!'+coord(r,cols.qty),message:'수량 셀의 Excel 오류를 확인하세요.'});continue;
            }
            if(uncachedFormula(s,r,cols.qty)&&(floor(l)||floor(rr)||(floorLabel(l)&&floorLabel(rr)))){
              issues.push({where:s.name+'!'+coord(r,cols.qty),message:'수량 수식의 계산값이 없습니다. 원본 Excel에서 계산 후 저장하세요.'});continue;
            }
            if(emptyQty(raw)||q===0)continue;
            if(!d&&!l&&!rr&&q===null)continue;
            const where=s.name+'!'+coord(r,cols.qty);
            if(!directions.includes(d)||!floorLabel(l)||!floorLabel(rr)||q===null) {
              issues.push({where,message:'방향·층수·수량을 확인하세요.'});continue;
            }
            let base=[building,zone].filter(Boolean).join(' · ')||s.name;
            const groupKey=JSON.stringify([base,stairs,d]);
            if(!groupNames.has(groupKey))groupNames.set(groupKey,separate(base,stairs||'-',d,s.name,s.name+'!'+coord(hr,cols.qty)));
            base=groupNames.get(groupKey);
            rows.push({building:base,stairs:stairs||'-',direction:d,left:l,right:rr,qty:q,
              sheet:s.name,row:r,col:cols.qty,where});
          }
        }
        continue;
      }
      const ordered=headers.sort((a,b)=>a.r-b.r||a.c-b.c);
      const occupied=new Set();
      for(let h=0;h<ordered.length;h++) {
        const {r:hr,c:hc,d}=ordered[h];
        const nextRight=ordered.find(x=>x.r===hr&&x.c>hc);
        const endCol=nextRight?nextRight.c-1:hc+8;
        let qc=0;
        for(let r=hr;r<=hr+5&&!qc;r++)for(const [c,v] of g.get(r)||[]) {
          if(c>=hc&&c<=endCol&&/^수량(?:\(EA\)|EA)?$/i.test(norm(v))){qc=c;break}
        }
        if(!qc||qc<hc+2) {
          issues.push({where:s.name+'!'+coord(hr,hc),message:d+' 층수·수량 열을 식별하지 못했습니다.'});continue;
        }
        // Prefer the nearest explicit building/zone heading above this block.
        let id={...sheetId}, context=[];
        let start=Math.max(1,hr-25);
        for(let r=start;r<hr;r++)if(['합계','소계'].includes(clean(g.get(r)?.get(hc))))start=r+1;
        for(let r=start;r<=hr;r++)for(const [c,v] of g.get(r)||[]) {
          const t=clean(v);if(c<hc-2||c>endCol)continue;
          if(/\d+\s*계단\s*(?:좌상우하|좌하우상)/.test(t))context.push(t);
          if(t.length>45)continue;
          const found=identity(t);
          if(found.building||found.zone){if(found.building&&found.building!==id.building)id.zone='';
            if(found.building)id.building=found.building;if(found.zone)id.zone=found.zone;}
          context.push(t);
        }
        if(!id.building&&!id.zone)id=sheetId;
        let base=[id.building,id.zone].filter(Boolean).join(' · ')||s.name;
        const noteText=context.join(' ')+' '+(ordered.length<=2?m.note:'');
        const stairMatches=[...noteText.matchAll(/(\d+)\s*계단\s*(좌상우하|좌하우상)/g)]
          .filter(x=>x[2]===d).map(x=>x[1]);
        const explicit=context.map(t=>t.match(/^(\d+(?:[·ㆍ,]\d+)*)\s*(계단|코어)$/)).filter(Boolean).at(-1);
        const named=s.name.match(/\d+(?:[·ㆍ,]\d+)*\s*(?:계단|코어)/)?.[0]?.replace(/\s/g,'');
        // Some sales sheets put the core numbers below each direction's total.
        let footer='';
        for(const [r,cells] of g)if(r>hr)for(const [c,v] of cells){
          if(c<hc||c>hc+1)continue;
          const m=clean(v).match(/(?:\d+\s*동\s*)?(\d+(?:[·ㆍ,]\d+)*)\s*(계단|코어)/);
          if(m&&/동/.test(m[0]))footer=m[1]+m[2];
        }
        const stairs=named||(explicit?explicit[1]+explicit[2]:'')||footer||
          ([...new Set(stairMatches)].join('·')+(stairMatches.length?'계단':''))||'-';
        base=separate(base,stairs,d,s.name,s.name+'!'+coord(hr,hc));
        let total=0, count=0, foundTotal=false,declared=null,totalWhere=s.name+'!'+coord(hr,hc);
        for(let r=hr+1;r<=s.rowCount;r++) {
          if(ordered.some(x=>x.r===r&&x.c<=qc&&x.c>=hc))break;
          const cells=g.get(r)||new Map(), l=clean(cells.get(hc)), rr=clean(cells.get(hc+1)), raw=cells.get(qc), q=qty(raw);
          if(l==='합계'||l==='소계'){
            foundTotal=true;
            declared=subtotalValue(s,r,qc);totalWhere=s.name+'!'+coord(r,qc);
            if(quantityCellError(s,r,qc)||declared===null)
              issues.push({where:totalWhere,message:'합계 수식을 자동 계산할 수 없습니다. 원본 합계 셀을 확인하세요.'});
            else if(declared!==total)issues.push({where:totalWhere,message:'상세 '+total+'EA와 합계 '+declared+'EA가 다릅니다.'});
            break;
          }
          if(quantityCellError(s,r,qc)&&(floor(l)||floor(rr)||(floorLabel(l)&&floorLabel(rr)))){
            issues.push({where:s.name+'!'+coord(r,qc),message:'수량 셀의 Excel 오류를 확인하세요.'});continue;
          }
          if(uncachedFormula(s,r,qc)&&(floor(l)||floor(rr)||(floorLabel(l)&&floorLabel(rr)))){
            issues.push({where:s.name+'!'+coord(r,qc),message:'수량 수식의 계산값이 없습니다. 원본 Excel에서 계산 후 저장하세요.'});continue;
          }
          // A printed floor pair alone does not imply an order.
          if(emptyQty(raw)||q===0)continue;
          if(floorLabel(l)&&floorLabel(rr)&&q!==null) {
            const key=r+':'+qc;if(occupied.has(key))continue;occupied.add(key);
            rows.push({building:base,stairs,direction:d,left:l,right:rr,qty:q,sheet:s.name,row:r,col:qc,
              where:s.name+'!'+coord(r,hc)+':'+coord(r,qc)});
            total+=q;count++;
          } else if(floor(l)||floor(rr)||q!==null||(floorLabel(l)&&floorLabel(rr))) {
            issues.push({where:s.name+'!'+coord(r,qc),message:'수량이 입력된 행의 층수 또는 수량을 확인하세요.'});
          } else if(count>0&&l&&!rr&&q===null) break;
        }
        if(!count&&!foundTotal)warnings.push(s.name+'!'+coord(hr,hc)+' — 상세 행이 없습니다.');
        controls.push({where:totalWhere,sheet:s.name,building:base,stairs,direction:d,actual:total,declared});
      }
    }
    if(!rows.length) {
      // Flat tables can still be connected using the column mapping screen.
      throw Error('시트에서 방향별 층수·수량 표를 찾지 못했습니다. 아래 열 연결에서 표를 지정하세요. 확인한 시트: '+book.worksheets.map(s=>s.name).join(', '));
    }
    // The main order may contain only the delivery header, without a floor table.
    const mainHeader=sheets.find(x=>/^(?:메인(?:발주서)?|발주서)$/i.test(x.s.name.replace(/\s+/g,'')))||sheets.find(x=>isMainName(x.s.name));
    const overall=mainHeader||candidates.find(x=>isSummary(x.s.name))
      ||sheets.find(x=>isSummary(x.s.name));
    const summaryMeta=overall?metadata(overall.s,overall.g):null;
    if(summaryMeta)for(const m of meta)for(const k of ['site','address','contact','phone','order','due'])if(!m[k])m[k]=summaryMeta[k];
    const confirmedMeta=readConfirmedInfo(book);
    for(const m of meta)for(const k of ['site','due'])if(!m[k]&&confirmedMeta[k])m[k]=confirmedMeta[k];
    const siteSuffixes=[...new Set(sheets.map(({s})=>{
      const id=identity(s.name), stair=s.name.match(/(\d+)\s*(계단|코어)/);
      return id.building&&stair?id.building+stair[1]+stair[2]:'';
    }).filter(Boolean))].sort((a,b)=>b.length-a.length);
    function siteKey(m){
      let t=norm(m.site);
      if(isSummary(m.sheet)){
        for(const ending of ['_취합','_전체','(취합)','(전체)']){
          if(t.endsWith(ending)&&t.length>ending.length){t=t.slice(0,-ending.length);break}
        }
      }
      // A suffix explicitly separated from the site name may refer to any
      // detail sheet, including when the user selects that name for all sheets.
      for(const suffix of siteSuffixes){
        for(const ending of ['_'+suffix,'·'+suffix,','+suffix,'-'+suffix,'('+suffix+')']){
          if(t.endsWith(ending)&&t.length>ending.length){return t.slice(0,-ending.length)}
        }
      }
      const id=identity(m.sheet), stair=m.sheet.match(/(\d+)\s*(계단|코어)/);
      if(id.building&&stair){
        const suffix=id.building+stair[1]+stair[2];
        if(t.endsWith(suffix)&&t.length>suffix.length)return t.slice(0,-suffix.length);
      }
      return t;
    }
    const conflicts=[];
    for(const field of ['site','due']){
      const all=[...(summaryMeta?[summaryMeta]:[]),...meta].filter(m=>m[field]&&m.locations[field]);
      const key=m=>field==='due'?normalizeDate(m[field]):siteKey(m);
      if(summaryMeta?.[field] && summaryMeta.locations[field]){
        // Use the main order header for the delivery. Detail sheet labels can
        // include stairs or zones and must not prevent quantity verification.
        if(field==='due')for(const m of meta){
          if(m.locations.due&&m.due&&key(m)!==key(summaryMeta))
            warnings.push(m.sheet+' 납기요청일 '+m.due+' · 메인 발주서 '+summaryMeta.due+' 기준 적용');
        }
        if(field==='due')for(const m of meta)m.due=summaryMeta.due;
      }else if(new Set(all.map(key)).size>1){
        conflicts.push({field,items:all.map(m=>({sheet:m.sheet,address:m.locations[field],display:m[field]}))});
      }
    }
    // Keep each detail sheet's original site label for its box and printout.
    // The main header is used only for the shared delivery overview.
    const siteRows=[...(summaryMeta?[summaryMeta]:[]),...meta].filter(m=>m.site);
    const commonSite=summaryMeta?.site ||
      (siteRows.length&&new Set(siteRows.map(siteKey)).size===1?siteKey(siteRows[0]):'');
    for(const m of siteRows){
      m.siteDisplay=m.site;
      m.deliverySite=commonSite||m.site;
    }
    const allocations=rows.filter(r=>/\d+[·ㆍ,]\d+/.test(r.stairs));
    const combinations=new Map();
    for(const r of rows){
      const k=JSON.stringify([r.building,r.stairs,r.direction,r.left,r.right]),prev=combinations.get(k);
      if(prev)warnings.push(r.where+' — '+prev+'와 같은 층수 조합입니다. 중복 여부를 확인하세요.');
      else combinations.set(k,r.where);
    }
    const savedAllocations=readSavedAllocations(book,rows);
    return {rows,issues,warnings,meta,controls,summaryMeta,references,conflicts,allocations,savedAllocations,confirmedMeta};
  }
  const allocationKey=r=>JSON.stringify([r.sheet,r.row,r.col]);
  const allocationFingerprint=r=>JSON.stringify([r.building,r.stairs,r.direction,r.left,r.right,r.qty]);
  function readSavedAllocations(book,rows){
    const result={},s=book.getWorksheet?.('확인된 계단 배분'),originals=new Map(rows.map(r=>[allocationKey(r),r]));
    if(s)for(let r=2;r<=s.rowCount;r++){
      const sheet=clean(cell(s,r,1)),row=Number(cell(s,r,2)),col=Number(cell(s,r,3)),
        stairs=clean(cell(s,r,4)),n=qty(cell(s,r,5)),fp=clean(cell(s,r,6));
      const k=JSON.stringify([sheet,row,col]),original=originals.get(k);
      if(original&&stairs&&n!==null&&fp===allocationFingerprint(original))(result[k]||={})[stairs]=n;
    }
    return result;
  }
  function sourceFingerprint(rows,direction){
    const text=JSON.stringify(rows.filter(r=>r.direction===direction)
      .map(r=>[r.sheet,r.row,r.col,allocationFingerprint(r)]).sort((a,b)=>{
        const x=JSON.stringify(a),y=JSON.stringify(b);return x<y?-1:x>y?1:0;
      }));
    let hash=2166136261;
    for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
    return (hash>>>0).toString(16);
  }
  function readConfirmedTotals(book,rows){
    const result={},s=book.getWorksheet?.('확인된 발주 수량');
    if(s)for(let r=2;r<=s.rowCount;r++){
      const d=clean(cell(s,r,1)),n=qty(cell(s,r,2)),fp=clean(cell(s,r,3));
      if(directions.includes(d)&&n!==null&&fp===sourceFingerprint(rows,d))result[d]=n;
    }
    return result;
  }
  function readConfirmedInfo(book){
    const result={},s=book.getWorksheet?.('확인된 납품 정보');
    if(s)for(let r=2;r<=s.rowCount;r++){
      const k=clean(cell(s,r,1)),v=clean(cell(s,r,2));
      if(['site','due'].includes(k)&&v)result[k]=v;
    }
    return result;
  }
  const allocationStairs=r=>{
    const type=r.stairs.endsWith('코어')?'코어':'계단';
    return (r.stairs.match(/\d+/g)||[]).map(n=>n+type);
  };
  function applyAllocations(state,allocations={}){
    const rows=[],missing=[];
    for(const r of state.rows){
      if(!/\d+[·ㆍ,]\d+/.test(r.stairs)){rows.push(r);continue}
      const names=allocationStairs(r),parts=allocations[allocationKey(r)];
      // The operator may explicitly confirm the sales team's combined core group.
      if(parts&&parts[r.stairs]===r.qty){rows.push(r);continue}
      if(!parts||names.some(n=>!numeric(parts[n]))||names.reduce((s,n)=>s+parts[n],0)!==r.qty){
        missing.push(r);continue;
      }
      for(const stairs of names)if(parts[stairs]>0)rows.push({...r,stairs,qty:parts[stairs]});
    }
    return {state:{...state,rows},missing};
  }
  function pack(rows) {
    const groups=new Map(), boxes=[];
    for(const r of rows) {
      if(!numeric(r.qty)||!directions.includes(r.direction)||!r.building||(!r.stairs&&r.qty)) throw Error('계단·방향·수량을 확인하세요.');
      if(!r.qty) continue;
      const key=JSON.stringify([r.building,r.stairs,r.direction]);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(r);
    }
    const ordered=[...groups.values()].sort((a,b)=>
      a[0].building.localeCompare(b[0].building,'ko',{numeric:true})||
      a[0].stairs.localeCompare(b[0].stairs,'ko',{numeric:true})||
      directions.indexOf(a[0].direction)-directions.indexOf(b[0].direction));
    for(const group of ordered) {
      let box=null;
      for(const row of group) {
        let left=row.qty;
        while(left>0) {
          if(!box||box.qty===20) {
            box={id:'BOX-'+String(boxes.length+1).padStart(3,'0'),building:row.building,stairs:row.stairs,direction:row.direction,qty:0,lines:[]};
            boxes.push(box);
          }
          const take=Math.min(left,20-box.qty);
          box.lines.push({...row,qty:take});box.qty+=take;left-=take;
        }
      }
    }
    return boxes;
  }
  function verify(rows,boxes) {
    const key=r=>JSON.stringify([r.sheet,r.row,r.col,r.building,r.stairs,r.direction,r.left,r.right]);
    const counts=new Map(), issues=[], ids=new Set();
    for(const r of rows) counts.set(key(r),(counts.get(key(r))||0)+r.qty);
    for(const b of boxes) {
      if(ids.has(b.id))issues.push(b.id+' 중복');
      ids.add(b.id);
      if(b.qty>20||b.qty<1||b.lines.reduce((n,r)=>n+r.qty,0)!==b.qty)issues.push(b.id+' 수량 오류');
      for(const r of b.lines) {
        if(r.building!==b.building||r.stairs!==b.stairs||r.direction!==b.direction)issues.push(b.id+' 혼합');
        counts.set(key(r),(counts.get(key(r))||0)-r.qty);
      }
    }
    if([...counts.values()].some(v=>v!==0))issues.push('원본 행별 수량과 포장 수량이 다릅니다.');
    return issues;
  }
  function audit(state,manual={}) {
    const checks=[],issues=[];
    const sum=rs=>rs.reduce((n,r)=>n+r.qty,0);
    const add=(scope,direction,ordered,actual,where,source)=>{
      const difference=ordered===null?null:actual-ordered;
      checks.push({scope,direction,ordered,actual,difference,where,source});
      if(difference!==null&&difference!==0)issues.push({where,message:scope+' '+direction+' · 기준 '+ordered+'EA / 상세 '+actual+'EA'});
    };
    for(const c of state.controls||[])
      add(c.building+' / '+c.stairs,c.direction,c.declared,c.actual,c.where,'원본 시트 합계');
    const refs=state.references||[];
    for(const d of directions){
      const actual=sum(state.rows.filter(r=>r.direction===d));
      const ref=refs.filter(r=>r.direction===d), ctl=(state.controls||[]).filter(r=>r.direction===d);
      let ordered=null,source='',where='';
      if(ref.length){
        ordered=ref.reduce((n,r)=>n+(r.declared??r.actual),0);
        source='총괄 시트';where=ref.map(r=>r.where).join(', ');
      }else if(refs.length){
        ordered=0;source='총괄에 해당 방향 없음';where=refs[0].sheet;
        if(actual>0)issues.push({where,message:'총괄에 없는 '+d+' 상세 수량 '+actual+'EA가 있습니다.'});
      }else if(ctl.length&&ctl.every(c=>c.declared!==null)){
        ordered=ctl.reduce((n,c)=>n+c.declared,0);source='상세 시트 합계 합산';where=ctl.map(c=>c.where).join(', ');
      }else if(numeric(manual[d])){
        ordered=manual[d];source='사용자 확인 발주 수량';where='직접 입력';
      }
      add('전체 발주 대조',d,ordered,actual,where,source||'발주 수량 확인 필요');
    }
    const pairKey=r=>JSON.stringify([r.direction,r.left.replace(/^PH(\d+)F?$/i,'PH$1F'),r.right.replace(/^PH(\d+)F?$/i,'PH$1F')]);
    if(refs.length&&refs.every(r=>r.lines)){
      const expected=new Map(),actual=new Map();
      for(const ref of refs)for(const l of ref.lines){
        const k=pairKey({...l,direction:ref.direction});expected.set(k,(expected.get(k)||0)+l.qty);
      }
      for(const r of state.rows){const k=pairKey(r);actual.set(k,(actual.get(k)||0)+r.qty)}
      let count=0;
      for(const k of new Set([...expected.keys(),...actual.keys()])){
        const a=actual.get(k)||0,e=expected.get(k)||0;
        if(a!==e){
          count++;
          if(count<=30)issues.push({where:'총괄 ↔ 상세',message:JSON.parse(k).join(' / ')+' · 총괄 '+e+'EA / 상세 '+a+'EA'});
        }
      }
      if(count>30)issues.push({where:'총괄 ↔ 상세',message:'층수 조합 불일치 총 '+count+'건입니다.'});
    }
    return {checks,issues,missing:checks.filter(c=>c.scope==='전체 발주 대조'&&c.ordered===null).map(c=>c.direction)};
  }
  function readMapped(sheet,header,columns,meta) {
    const rows=[],issues=[];
    const seen=new Set();
    for(let r=header+1;r<=sheet.rowCount;r++) {
      const get=k=>columns[k]?cell(sheet,r,columns[k]):'';
      const vals=Object.fromEntries(Object.keys(columns).map(k=>[k,clean(get(k))]));
      if(!Object.values(vals).some(Boolean))continue;
      if(vals.building==='합계'||vals.building==='소계')continue;
      const raw=get('qty'), n=qty(raw), direction=vals.direction||'';
      const where=sheet.name+'!'+sheet.getCell(r,columns.qty).address;
      if(quantityCellError(sheet,r,columns.qty)&&(vals.left||vals.right)){
        issues.push({where,message:'수량 셀의 Excel 오류를 확인하세요.'});continue;
      }
      if(uncachedFormula(sheet,r,columns.qty)&&(vals.left||vals.right)){
        issues.push({where,message:'수량 수식의 계산값이 없습니다. 원본 Excel에서 계산 후 저장하세요.'});continue;
      }
      if(emptyQty(raw)||n===0)continue;
      if(!directions.includes(direction)||!floorLabel(vals.left)||!floorLabel(vals.right)||n===null) {
        issues.push({where,message:'필수 항목, 방향, 층수 또는 수량을 확인하세요.'});continue;
      }
      vals.building=vals.building||sheet.name;vals.stairs=vals.stairs||'-';
      const key=JSON.stringify([vals.building,vals.stairs,direction,vals.left,vals.right]);
      if(seen.has(key))issues.push({where,message:'동일 층수 조합이 중복됩니다. 원본을 확인하세요.'});
      seen.add(key);
      rows.push({building:vals.building,stairs:vals.stairs,direction,left:vals.left,right:vals.right,
        qty:n,sheet:sheet.name,row:r,col:columns.qty,where});
    }
    return {rows,issues,meta:[{...meta,sheet:sheet.name}],controls:[],mapped:true,
      allocations:rows.filter(r=>/\d+[·ㆍ,]\d+/.test(r.stairs))};
  }
  root.GfsFaceplatePacking={readTemplate,readMapped,pack,verify,audit,normalizeDate,validDue,applyAllocations,allocationKey,allocationStairs,allocationFingerprint,sourceFingerprint,readConfirmedTotals,readConfirmedInfo,readSavedAllocations};
  if(typeof module!=='undefined'&&module.exports)module.exports=root.GfsFaceplatePacking;
})(typeof window!=='undefined'?window:globalThis);
