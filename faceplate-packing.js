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
  const uncachedFormula = (s,r,c) => {
    const v=s.getCell(r,c).value;
    return v && typeof v==='object' && ('formula' in v || 'sharedFormula' in v) && v.result==null;
  };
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
  // Read the contents of sheets, regardless of their names. Merged cells are
  // visited only at their master so headings are not counted more than once.
  function readTemplate(book) {
    const rows=[],issues=[],warnings=[],meta=[],controls=[];
    const norm=v=>clean(v).replace(/\s+/g,'');
    const coord=(r,c)=>{let s='';for(let n=c;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s+r};
    const floor=v=>/^(?:B\d+F|\d+F|PH\d+F?)$/i.test(clean(v));
    const identity=t=>{
      const n=clean(t);
      const b=n.match(/(?:^|[^0-9])((?:\d+)\s*동)(?=$|[^가-힣0-9])/);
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
      const m={sheet:s.name,site:'',address:'',contact:'',phone:'',order:'',due:'',note:''};
      const labels={'현장명':'site','배송지주소':'address','납품주소':'address','담당자':'contact',
        '연락처':'phone','발주일':'order','납기요청일':'due','납기일':'due','비고':'note'};
      for(const [r,cells] of g) {
        if(r>80)continue;
        for(const [col,v] of cells) {
          const key=labels[norm(v)];if(!key||m[key])continue;
          const next=[...cells].filter(([c])=>c>col).sort((a,b)=>a[0]-b[0])[0];
          if(next&&!labels[norm(next[1])])m[key]=clean(next[1]);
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
    const summaryName=n=>/^(?:합계|총괄|전체|summary)$|\((?:합계|총괄|전체|summary)\)\s*$/i.test(n.trim());
    const detail=candidates.filter(x=>!summaryName(x.s.name));
    const selected=detail.length?detail:candidates;
    for(const {s,g} of sheets){
      if(summaryName(s.name)||candidates.some(x=>x.s===s))continue;
      const vals=[...g.values()].flatMap(cells=>[...cells.values()]);
      if(vals.some(floor)&&vals.some(v=>qty(v)!==null))
        issues.push({where:s.name,message:'층수 데이터가 있는 시트의 방향·수량 열을 식별하지 못했습니다. 누락 방지를 위해 생성을 중단합니다.'});
    }
    const owners=new Map();
    function separate(base,stairs,d,sheet,where) {
      const key=JSON.stringify([base,stairs,d]), prev=owners.get(key);
      if(!prev){owners.set(key,{sheet,where});return base}
      if(prev.sheet===sheet&&prev.where===where)return base;
      warnings.push(where+' — 동일 구분의 별도 표를 구간으로 분리했습니다.');
      return base+' · '+sheet+' '+where.split('!').at(-1);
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
            if(quantityCellError(s,r,cols.qty)&&(floor(l)||floor(rr))){
              issues.push({where:s.name+'!'+coord(r,cols.qty),message:'수량 셀의 Excel 오류를 확인하세요.'});continue;
            }
            if(uncachedFormula(s,r,cols.qty)&&(floor(l)||floor(rr))){
              issues.push({where:s.name+'!'+coord(r,cols.qty),message:'수량 수식의 계산값이 없습니다. 원본 Excel에서 계산 후 저장하세요.'});continue;
            }
            if(emptyQty(raw)||q===0)continue;
            if(!d&&!l&&!rr&&q===null)continue;
            const where=s.name+'!'+coord(r,cols.qty);
            if(!directions.includes(d)||!floor(l)||!floor(rr)||q===null) {
              issues.push({where,message:'방향·층수·수량을 확인하세요.'});continue;
            }
            let base=[building,zone].filter(Boolean).join(' · ')||s.name+' (동 미기재)';
            const groupKey=JSON.stringify([base,stairs,d]);
            if(!groupNames.has(groupKey))groupNames.set(groupKey,separate(base,stairs||'계단 미기재',d,s.name,s.name+'!'+coord(hr,cols.qty)));
            base=groupNames.get(groupKey);
            if(!building||!stairs)warnings.push(where+' — 동 또는 계단 미기재.');
            rows.push({building:base,stairs:stairs||'계단 미기재',direction:d,left:l,right:rr,qty:q,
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
        let base=[id.building,id.zone].filter(Boolean).join(' · ')||s.name+' (동 미기재)';
        if(!id.building)warnings.push(s.name+'!'+coord(hr,hc)+' — 동 번호 미기재, 시트/구역명으로 구분했습니다.');
        const noteText=context.join(' ')+' '+(ordered.length<=2?m.note:'');
        const stairMatches=[...noteText.matchAll(/(\d+)\s*계단\s*(좌상우하|좌하우상)/g)]
          .filter(x=>x[2]===d).map(x=>x[1]);
        const explicit=context.map(t=>t.match(/^(\d+)\s*계단$/)?.[1]).filter(Boolean).at(-1);
        const stairs=explicit?explicit+'계단':[...new Set(stairMatches)].join('·')+(stairMatches.length?'계단':'')||'계단 미기재';
        base=separate(base,stairs,d,s.name,s.name+'!'+coord(hr,hc));
        let total=0, count=0, foundTotal=false;
        for(let r=hr+1;r<=s.rowCount;r++) {
          if(ordered.some(x=>x.r===r&&x.c<=qc&&x.c>=hc))break;
          const cells=g.get(r)||new Map(), l=clean(cells.get(hc)), rr=clean(cells.get(hc+1)), raw=cells.get(qc), q=qty(raw);
          if(l==='합계'||l==='소계'){
            foundTotal=true;
            if(quantityCellError(s,r,qc)||uncachedFormula(s,r,qc))
              issues.push({where:s.name+'!'+coord(r,qc),message:'합계 수식을 확인하고 원본 Excel에서 계산 후 저장하세요.'});
            else if(q!==null&&q!==total)issues.push({where:s.name+'!'+coord(r,qc),message:'상세 '+total+'EA와 합계 '+q+'EA가 다릅니다.'});
            break;
          }
          if(quantityCellError(s,r,qc)&&(floor(l)||floor(rr))){
            issues.push({where:s.name+'!'+coord(r,qc),message:'수량 셀의 Excel 오류를 확인하세요.'});continue;
          }
          if(uncachedFormula(s,r,qc)&&(floor(l)||floor(rr))){
            issues.push({where:s.name+'!'+coord(r,qc),message:'수량 수식의 계산값이 없습니다. 원본 Excel에서 계산 후 저장하세요.'});continue;
          }
          // Floor pairs can be printed on both directions even when only one
          // direction is ordered. An empty or zero quantity is not a box.
          if(emptyQty(raw)||q===0)continue;
          if(floor(l)&&floor(rr)&&q!==null) {
            const key=r+':'+qc;if(occupied.has(key))continue;occupied.add(key);
            rows.push({building:base,stairs,direction:d,left:l,right:rr,qty:q,sheet:s.name,row:r,col:qc,
              where:s.name+'!'+coord(r,hc)+':'+coord(r,qc)});
            total+=q;count++;
          } else if(floor(l)||floor(rr)||q!==null) {
            issues.push({where:s.name+'!'+coord(r,qc),message:'수량이 입력된 행의 층수 또는 수량을 확인하세요.'});
          } else if(count>0&&l&&!rr&&q===null) break;
        }
        if(stairs==='계단 미기재'&&total>0)warnings.push(s.name+'!'+coord(hr,hc)+' — 계단 미기재로 표시합니다.');
        if(!count&&!foundTotal)warnings.push(s.name+'!'+coord(hr,hc)+' — 상세 행이 없습니다.');
        controls.push({where:s.name+'!'+coord(hr,hc),building:base,direction:d,actual:total});
      }
    }
    if(!rows.length) {
      // Flat tables can still be connected using the column mapping screen.
      throw Error('시트에서 방향별 층수·수량 표를 찾지 못했습니다. 아래 열 연결에서 표를 지정하세요. 확인한 시트: '+book.worksheets.map(s=>s.name).join(', '));
    }
    const overall=candidates.find(x=>summaryName(x.s.name));
    const summaryMeta=overall?metadata(overall.s,overall.g):null;
    if(summaryMeta)for(const m of meta)for(const k of ['site','address','contact','phone','order','due'])if(!m[k])m[k]=summaryMeta[k];
    return {rows,issues,warnings,meta,controls,summaryMeta};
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
      if(!vals.building||!vals.stairs||!directions.includes(direction)||!vals.left||!vals.right||
        !/^(?:B\d+F|\d+F|PH\d+)$/i.test(vals.left)||!/^(?:B\d+F|\d+F|PH\d+)$/i.test(vals.right)||
        n===null) {
        issues.push({where,message:'필수 항목, 방향, 층수 또는 수량을 확인하세요.'});continue;
      }
      const key=JSON.stringify([vals.building,vals.stairs,direction,vals.left,vals.right]);
      if(seen.has(key))issues.push({where,message:'동일 층수 조합이 중복됩니다. 원본을 확인하세요.'});
      seen.add(key);
      rows.push({building:vals.building,stairs:vals.stairs,direction,left:vals.left,right:vals.right,
        qty:n,sheet:sheet.name,row:r,col:columns.qty,where});
    }
    return {rows,issues,meta:[{...meta,sheet:sheet.name}],controls:[],mapped:true};
  }
  root.GfsFaceplatePacking={readTemplate,readMapped,pack,verify};
  if(typeof module!=='undefined'&&module.exports)module.exports=root.GfsFaceplatePacking;
})(typeof window!=='undefined'?window:globalThis);
