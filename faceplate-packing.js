/* Faceplate packing worksheet. All workbook processing stays in the browser. */
(function (root) {
  'use strict';
  const directions = ['좌상우하', '좌하우상'];
  const clean = v => v == null ? '' : String(v).trim();
  const numeric = v => typeof v === 'number' && Number.isInteger(v) && v >= 0;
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
  function readTemplate(book) {
    const rows=[], issues=[], meta=[], controls=[];
    const sheets=book.worksheets.filter(s=>/^\s*\d+\s*동\s*$/.test(s.name));
    if(!sheets.length) throw Error('동별 시트를 찾지 못했습니다. 동 이름이 있는 시트가 필요합니다.');
    for(const s of sheets) {
      const building=s.name.replace(/\s/g,'');
      meta.push({sheet:s.name, site:clean(cell(s,3,2)), address:clean(cell(s,4,2)),
        contact:clean(cell(s,5,2)), phone:clean(cell(s,5,5)), order:clean(cell(s,6,2)),
        due:clean(cell(s,7,2)), note:clean(cell(s,8,2))});
      if(clean(cell(s,10,1))!==directions[0] || clean(cell(s,10,4))!==directions[1]) {
        issues.push({where:s.name+'!A10:F12', message:'방향 열 구조가 예상과 다릅니다. 이 양식은 자동 처리할 수 없습니다.'}); continue;
      }
      const note=clean(cell(s,8,2));
      const groups={};
      for(const d of directions) {
        const stairs=[...note.matchAll(/(\d+)\s*계단\s*(좌상우하|좌하우상)/g)]
          .filter(m=>m[2]===d).map(m=>m[1]);
        groups[d]=stairs.length ? stairs.join('·')+'계단' : '';
      }
      for(const [d,col] of [[directions[0],1],[directions[1],4]]) {
        let foundTotal=false, total=0;
        for(let r=13;r<=s.rowCount;r++){
          const left=clean(cell(s,r,col)), right=clean(cell(s,r,col+1)), qty=cell(s,r,col+2);
          const at=s.name+'!'+s.getCell(r,col).address+':'+s.getCell(r,col+2).address;
          if(left==='합계') {foundTotal=true;controls.push({where:at,building,direction:d,expected:qty,actual:total});break}
          if(!left&&!right&&(qty==null||qty==='')) continue;
          if(!left||!right||!numeric(qty)) {issues.push({where:at,message:'층수 또는 수량을 확인하세요.'});continue}
          if(!/^(?:B\d+F|\d+F|PH\d+)$/i.test(left)||!/^(?:B\d+F|\d+F|PH\d+)$/i.test(right)){
            issues.push({where:at,message:'층수 표기를 확인하세요.'});continue
          }
          total+=qty;
          rows.push({building,direction:d,stairs:groups[d],left,right,qty,sheet:s.name,row:r,col,where:at});
        }
        if(!foundTotal) issues.push({where:s.name,message:d+' 합계 행을 찾지 못했습니다.'});
        if(total>0&&!groups[d]) issues.push({where:s.name+'!B8',message:d+' 계단 정보를 확인하세요.'});
      }
    }
    for(const c of controls) if(!numeric(c.expected)||c.expected!==c.actual)
      issues.push({where:c.where,message:'상세 '+c.actual+'EA와 원본 합계 '+clean(c.expected)+'가 다릅니다.'});
    const summary=book.getWorksheet('합계');
    if(summary) {
      for(const [d,col] of [[directions[0],3],[directions[1],6]]) {
        let expected;
        for(let r=13;r<=summary.rowCount;r++) if(clean(cell(summary,r,col-2))==='합계'){expected=cell(summary,r,col);break}
        const actual=rows.filter(x=>x.direction===d).reduce((n,x)=>n+x.qty,0);
        if(expected!==undefined&&expected!==actual) issues.push({where:'합계!'+(col===3?'C':'F')+' 합계',message:d+' 요약 '+expected+'EA / 상세 '+actual+'EA'});
      }
    }
    const summaryMeta=summary?{site:clean(cell(summary,3,2)),order:clean(cell(summary,6,2)),
      due:clean(cell(summary,7,2)),note:clean(cell(summary,8,2))}:null;
    return {rows,issues,meta,controls,summaryMeta};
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
      const qty=Number(get('qty')), direction=vals.direction||'';
      const where=sheet.name+'!'+sheet.getCell(r,columns.qty).address;
      if(!vals.building||!vals.stairs||!directions.includes(direction)||!vals.left||!vals.right||
        !/^(?:B\d+F|\d+F|PH\d+)$/i.test(vals.left)||!/^(?:B\d+F|\d+F|PH\d+)$/i.test(vals.right)||
        get('qty')===''||get('qty')==null||!numeric(qty)) {
        issues.push({where,message:'필수 항목, 방향, 층수 또는 수량을 확인하세요.'});continue;
      }
      const key=JSON.stringify([vals.building,vals.stairs,direction,vals.left,vals.right]);
      if(seen.has(key))issues.push({where,message:'동일 층수 조합이 중복됩니다. 원본을 확인하세요.'});
      seen.add(key);
      rows.push({building:vals.building,stairs:vals.stairs,direction,left:vals.left,right:vals.right,
        qty,sheet:sheet.name,row:r,col:columns.qty,where});
    }
    return {rows,issues,meta:[{...meta,sheet:sheet.name}],controls:[],mapped:true};
  }
  root.GfsFaceplatePacking={readTemplate,readMapped,pack,verify};
  if(typeof module!=='undefined'&&module.exports)module.exports=root.GfsFaceplatePacking;
})(typeof window!=='undefined'?window:globalThis);
