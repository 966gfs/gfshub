# 휴지통 3일 보관 설정

변경 이력(type=history)은 만료 대상이 아닙니다. 휴지통(type=trash)만 삭제 시점에서 72시간 뒤 복원할 수 없게 됩니다. Firestore의 실제 영구 삭제에는 TTL 정책이 필요합니다. TTL 삭제는 비동기이며 만료 직후 실행되지 않을 수 있고 삭제 비용이 발생할 수 있습니다.

## 관리자 1회 설정

1. Google Cloud 프로젝트에서 Firestore의 기존 TTL 정책을 확인합니다. `gfs_audit` 전체 또는 `serverTime`에 TTL을 설정하지 마세요.
2. 신뢰할 수 있는 관리자 환경에서 Application Default Credentials를 구성하고 이 저장소에 `firebase-admin`을 설치합니다. 서비스 계정 키를 저장소에 올리지 마세요.
3. 다음 명령의 PROJECT_ID를 실제 Firebase 프로젝트 ID로 바꿉니다.

```bash
gcloud auth application-default login
npm install --no-save firebase-admin
GOOGLE_CLOUD_PROJECT=PROJECT_ID node tools/backfill-trash-expiry.mjs
```

출력의 nonTrashWithExpiry가 0인지 확인합니다. invalid가 있으면 해당 기록의 날짜를 별도로 확인합니다. 이후 기존 휴지통에 만료 시각을 추가합니다.

```bash
GOOGLE_CLOUD_PROJECT=PROJECT_ID node tools/backfill-trash-expiry.mjs --apply
gcloud firestore fields ttls update trashExpiresAt --collection-group=gfs_audit --enable-ttl --project=PROJECT_ID
```

TTL이 활성화되면 이미 72시간이 지난 휴지통 문서는 영구 삭제됩니다. 아직 만료되지 않은 문서는 만료 시각 이후 비동기로 삭제됩니다. 변경 이력과 원본 업무 데이터에는 이 필드를 추가하지 않습니다.
