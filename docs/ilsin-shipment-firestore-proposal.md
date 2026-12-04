# 일신비츠온 출하관리 Firestore 규칙 제안

운영 규칙 사본과 대조하고 테스트 프로젝트에서 검증한 뒤 승인할 제안이다. 이 문서는 배포 설정과 연결되어 있지 않다.

- 신규 ilsin_shipments 컬렉션은 gfs_users에서 활성화된 editor 및 admin만 조회한다. 납품처에 담당자명이 포함될 수 있으므로 기존 공개 조회 규칙을 신규 컬렉션에 적용하지 않는다.
- 문서 ID는 요청번호와 양의 정수인 원본 행 번호의 조합이다. 생성과 수정에서 허용 필드만 받고, 요청번호·행 번호·ID를 서로 대조한다. 날짜 형식, 유도등 품명, 일신비츠온 거래처, 수량 및 텍스트 길이를 검증한다.
- 원본 PDF, 파일 경로, 연락처, 요청 담당자 전용 필드 및 다운로드 URL은 저장하지 않는다. PDF에서 사용자가 확인한 지정 필드만 저장하며, 이력에서는 납품처와 비고 값 대신 해당 필드의 변경 여부만 기록한다.
- 삭제·복원은 기존 gfs_audit와 같은 트랜잭션을 사용한다. 실제 규칙이 업무 문서와 감사 문서 동시 쓰기를 허용하는지 확인한다. 휴지통 레코드의 조회·복원 권한은 기존 관리자 범위를 유지하고 운영자에게 일괄 확대하지 않는다.
- 테스트 프로젝트에서 비로그인·승인 대기·승인 운영자·관리자별 허용과 거부를 검증한다. 기존 광범위한 match 규칙이 새 경로에 적용될 경우 그 규칙의 허용 조건도 검사한다.

운영의 기존 서비스 및 databases 매치 안에 검토 후 병합할 신규 컬렉션 규칙 예시.

```firestore
match /ilsin_shipments/{id} {
  function approved() {
    let p = /databases/$(database)/documents/gfs_users/$(request.auth.uid);
    return get(p).data.active == true && get(p).data.role in ['editor', 'admin'];
  }

  function bounded(value, max) {
    return value is string && value.size() <= max;
  }

  function valid(row) {
    let fields = ['id', 'sourceRow', 'requestDate', 'requestNo', 'soNo', 'customer',
      'destination', 'code', 'name', 'spec', 'unit', 'quantity', 'dueDate', 'note'];
    return row.keys().hasAll(fields) && row.keys().hasOnly(fields)
      && row.id == id && row.requestNo.matches('^DR[0-9]{1,30}$')
      && row.soNo.matches('^SN[0-9]{1,30}$')
      && row.sourceRow is int && row.sourceRow > 0
      && id.matches('^' + row.requestNo + '-[1-9][0-9]*$')
      && int(id.split('-')[1]) == row.sourceRow
      && row.name == '유도등'
      && bounded(row.customer, 120) && row.customer.matches('.*일신비츠온.*')
      && bounded(row.destination, 120) && bounded(row.code, 80) && row.code.size() > 0
      && bounded(row.spec, 500) && bounded(row.unit, 20) && row.unit.size() > 0
      && bounded(row.note, 500) && row.quantity is number && row.quantity > 0
      && row.requestDate.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
      && row.dueDate.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
  }

  allow read, delete: if request.auth != null && approved();
  allow create, update: if request.auth != null && approved() && valid(request.resource.data);
}
```
