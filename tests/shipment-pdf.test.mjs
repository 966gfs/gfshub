import assert from 'node:assert/strict';
import parser from '../shipment-pdf.js';
const {parseShipmentPages, shipmentDate, shipmentRowErrors}=parser;

const line=(y,values)=>values.map(([x,str])=>({str,transform:[1,0,0,1,x,y]}));
const meta=[
    ...line(700,[[10,'요 청 일 자'],[90,'2026-11-18'],[360,'DR20261118000021 (SN20261118000019)']]),
    ...line(680,[[10,'거 래 처'],[120,'주식회사 일신비츠온'],[380,'납 품 처'],[460,'테스트 납품처']])
];
const header=line(620,[[35,'No'],[82,'품 목'],[181,'품 명'],[336,'규 격'],[469,'단위'],
    [517,'요청수량'],[601,'납기일'],[696,'비 고']]);
const row=(y,n,name,qty,note='')=>line(y,[[36,String(n)],[57,'GLELC-120'+n],[156,name],
    [255,'대형 표시면 규격'],[476,'EA'],[568,String(qty)],[588,'2026-11-19'],[663,note]]);

const result=parseShipmentPages([[...meta,...header,...row(600,1,'유도등',10,'무 방 향10'),
    ...row(580,2,'유도등 부품',99),...row(560,3,'감지기',100)],
    [...header,...row(600,4,'유도등',20)]]);
assert.deepEqual(result.rows.map(r=>r.sourceRow),[1,4]);
assert.equal(result.rows[0].requestNo,'DR20261118000021');
assert.equal(result.rows[0].note,'무방향 10');
assert.equal(result.rows.reduce((n,r)=>n+r.quantity,0),30);
assert.equal(result.excluded,2);
assert(result.rows.every(r=>shipmentRowErrors(r).length===0));
assert.equal(parseShipmentPages([[...header,...row(600,1,'유도등',10)]]).rows.length,0);
assert.match(parseShipmentPages([[]]).warnings.join(' '),/거래처/);
assert.equal(shipmentDate('2026-02-30'),'');
assert.equal(shipmentDate('2026.1.7'),'2026-01-07');
const broken=parseShipmentPages([[...meta,...header,...row(600,1,'유도등','?')]]);
assert.match(broken.warnings.join(' '),/미리보기/);
assert(shipmentRowErrors(broken.rows[0]).includes('요청수량'));
console.log('PASS multi-page continuation, exact item name, customer gate, date, note and uncertainty');
