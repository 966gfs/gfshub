const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index_R35.html'), 'utf8');
const source = html.replace(/\r\n/g, '\n');
const slice = (start, end) => {
    const a = source.indexOf(start);
    const b = source.indexOf(end, a + 1);
    assert(a >= 0 && b > a, start);
    return source.slice(a, b);
};
const ledgerSource = slice('const workLedgers =', 'const r35DB=');
const stockSource = slice('function aggregateRemainingStock(', '        function getFilteredInventory()');
const deleteSource = slice('function r35StageDelete(', 'async function r35ArchivePreset(');
const allSaveSource = slice('async function saveAllModulesManually()', '    </script>');
const kinds = ['defects', 'faceplate_replacements', 'material_issues'];
const row = (id, note = 'old') => ({id, note});
const copy = value => structuredClone(value);

function mockFirestore() {
    const docs = new Map();
    const versions = new Map();
    const db = {
        docs, writes: 0,
        put(ref, data) {
            versions.set(ref, (versions.get(ref) || 0) + 1);
            if (data === undefined) docs.delete(ref);
            else docs.set(ref, copy(data));
        },
        snapshot(ref) {
            return {id:ref.split('/').at(-1), exists:docs.has(ref), data:() => copy(docs.get(ref))};
        },
        collection(kind) {
            return {
                doc(id) {
                    const ref = kind + '/' + id;
                    return {ref, get:async () => db.snapshot(ref)};
                },
                async get() {
                    return {docs:[...docs.keys()].filter(ref => ref.startsWith(kind + '/')).map(ref => db.snapshot(ref))};
                }
            };
        },
        async runTransaction(callback) {
            for (;;) {
                const reads = new Map();
                const writes = new Map();
                await callback({
                    async get({ref}) {
                        assert.equal(writes.size, 0, 'Transaction reads must precede writes');
                        reads.set(ref, versions.get(ref) || 0);
                        return db.snapshot(ref);
                    },
                    set: ({ref}, data) => writes.set(ref, data),
                    delete: ({ref}) => writes.set(ref, undefined)
                });
                if (writes.size === 0) return;
                if ([...reads].some(([ref, version]) => (versions.get(ref) || 0) !== version)) continue;
                db.beforeCommit?.(writes);
                for (const [ref, data] of writes) db.put(ref, data);
                db.writes++;
                db.afterCommit?.(writes);
                return;
            }
        }
    };
    return db;
}

let serial = 0;
function client(db, kind, initial, configured = Boolean(db)) {
    const rows = copy(initial);
    const cache = new Map();
    const localAudit = new Map();
    const nodes = new Map();
    const noop = () => {};
    const context = vm.createContext({
        firestoreDb:db, isFirebaseReady:Boolean(db), r38Cloud:() => Boolean(db),
        getEffectiveFirebaseConfig:() => configured ? {} : null,
        firebase:{firestore:{FieldValue:{serverTimestamp:() => 42}}},
        localStorage:{setItem:(key, value) => cache.set(key, JSON.parse(value)), getItem:() => null},
        document:{getElementById:id => {
            if (!nodes.has(id)) nodes.set(id, {classList:{contains:() => true}});
            return nodes.get(id);
        }},
        window:{gfsAuditActor:() => ({name:'fixture',uid:'operator'})},
        r35Key:() => 'tx-' + ++serial,
        r35Name:r => r.id,
        defects:kind === kinds[0] ? rows : [],
        replacements:kind === kinds[1] ? rows : [],
        issueRows:kind === kinds[2] ? rows : [],
        saveAllToLocalDB: data => cache.set(kinds[0], copy(data)),
        saveAllReplacementsToLocalDB: data => cache.set(kinds[1], copy(data)),
        issueLocal: data => cache.set(kinds[2], copy(data)),
        r35LocalPut: (...data) => data.forEach(record => localAudit.set(record.key, copy(record))),
        isDefectListDirty:false, isReplacementListDirty:false, issueDirty:false,
        isInventoryListDirty:false,
        updateYearFilterOptions:noop, renderTable:noop, updateDefectDirtyStatus:noop,
        updateReplacementFilterOptions:noop, renderReplacementTable:noop, renderInventoryTable:noop,
        updateReplacementDirtyStatus:noop, updateInventoryDirtyStatus:noop,
        renderIssue:noop, refreshGlobalSaveIndicator:noop, saveCalcStateManually:noop,
        r35Last:noop, showToast:noop, alert:noop, console:{warn:noop,error:noop},
        normalizeStockText:v => String(v || '').trim(), gfsInventoryRemark:() => '', gfsNewest:() => 0
    });
    vm.runInContext(ledgerSource + '\n' + stockSource + '\n' + deleteSource + '\n' + allSaveSource, context);
    const ledger = vm.runInContext('workLedgers', context)[kind];
    const dirtyFlag = ['isDefectListDirty', 'isReplacementListDirty', 'issueDirty'][kinds.indexOf(kind)];
    const set = data => {
        context[{defects:'defects', faceplate_replacements:'replacements', material_issues:'issueRows'}[kind]] = data;
        context[dirtyFlag] = true;
    };
    const baseline = () => context.captureWorkBaseline(kind);
    return {
        cache, localAudit, ledger, context, nodes,
        edit(id, fields) { baseline(); set(ledger.rows().map(r => r.id === id ? {...r, ...fields} : r)); },
        add(data) { baseline(); set([...ledger.rows(), ...data]); },
        remove(id) {
            context.r35StageDelete(kind, ledger.rows().find(r => r.id === id));
            set(ledger.rows().filter(r => r.id !== id));
        },
        restore(entry) { this.add([entry.row]); ledger.restores.set(entry.row.id, entry); },
        save: ids => context.saveWorkLedger(kind, ids)
    };
}

const audit = (db, type) => [...db.docs.values()].filter(doc => doc.type === type);
const read = (db, kind, id) => db.docs.get(kind + '/' + id);
function seed(db, kind, rows) { for (const item of rows) db.put(kind + '/' + item.id, item); }

async function run() {
    for (const kind of kinds) {
        const db = mockFirestore();
        const initial = [row('x'), row('y')];
        seed(db, kind, initial);
        const a = client(db, kind, initial), b = client(db, kind, initial);
        a.edit('x', {note:'A'}); b.edit('y', {note:'B'});
        await Promise.all([a.save(), b.save()]);
        assert.equal(read(db, kind, 'x').note, 'A');
        assert.equal(read(db, kind, 'y').note, 'B');
        assert.equal(audit(db, 'history').length, 2);

        const current = [read(db, kind, 'x'), read(db, kind, 'y')];
        const c = client(db, kind, current), d = client(db, kind, current);
        c.edit('x', {note:'C'}); d.edit('x', {note:'D'});
        const raced = await Promise.allSettled([c.save(), d.save()]);
        assert.equal(raced.filter(result => result.status === 'fulfilled').length, 1);
        assert.match(raced.find(result => result.status === 'rejected').reason.message, /새로고침/);

        const latest = [read(db, kind, 'x'), read(db, kind, 'y')];
        const deleter = client(db, kind, latest), stale = client(db, kind, latest);
        stale.edit('x', {note:'stale'});
        deleter.remove('x');
        await deleter.save();
        assert.equal(read(db, kind, 'x'), undefined);
        assert.equal(audit(db, 'trash').length, 1);
        await assert.rejects(stale.save(), /삭제한 내역/);
        const restorer = client(db, kind, [read(db, kind, 'y')]);
        const staleRestorer = client(db, kind, [read(db, kind, 'y')]);
        const trash = audit(db, 'trash')[0];
        restorer.restore(trash); staleRestorer.restore(trash);
        await restorer.save();
        assert.deepEqual(read(db, kind, 'x'), trash.row);
        assert.equal(audit(db, 'trash')[0].restored, true);
        await assert.rejects(staleRestorer.save(), /새로고침/);
        const restoredAgain = audit(db, 'history').filter(entry => entry.action === '복원');
        assert.equal(restoredAgain.length, 1);
        assert.equal(restoredAgain[0].actorName, 'fixture');
        console.log('PASS ' + kind + ' independent edits, same-row conflict, stale deletion, restore and history');
    }

    const bulk = mockFirestore();
    const clientBulk = client(bulk, 'defects', []);
    clientBulk.add(Array.from({length:451}, (_, i) => row(String(i))));
    bulk.beforeCommit = () => { if (bulk.writes === 450) throw Error('offline'); };
    await assert.rejects(clientBulk.save(), /확정 450건/);
    assert.equal(clientBulk.cache.get('defects').length, 450);
    assert.equal(clientBulk.ledger.rows().length, 451);
    assert.equal(audit(bulk, 'history').length, 450);
    bulk.beforeCommit = null;
    await clientBulk.save();
    await clientBulk.save();
    assert.equal(bulk.writes, 451);
    assert.equal(audit(bulk, 'history').length, 451);
    console.log('PASS 451 rows, partial failure, confirmed cache, only failed row retried');

    const network = mockFirestore();
    const offline = client(network, 'material_issues', []);
    offline.add([row('a')]);
    network.beforeCommit = () => { throw Error('offline'); };
    await assert.rejects(offline.save(), /offline/);
    assert.equal(network.docs.size, 0);
    assert.equal(offline.cache.get('material_issues').length, 0);
    network.beforeCommit = null;
    network.afterCommit = () => { throw Error('reply lost'); };
    await assert.rejects(offline.save(), /reply lost/);
    assert.equal(audit(network, 'history').length, 1);
    network.afterCommit = null;
    network.put('material_issues/a', row('a', 'updated after receipt'));
    await offline.save();
    assert.equal(audit(network, 'history').length, 1);
    assert.equal(offline.ledger.rows()[0].note, 'updated after receipt');
    console.log('PASS disconnect, reply lost after commit, idempotent receipt and server refresh');

    const changedDraft = mockFirestore();
    const draft = client(changedDraft, 'defects', []);
    draft.add([row('a')]);
    changedDraft.afterCommit = () => { throw Error('reply lost'); };
    await assert.rejects(draft.save(), /reply lost/);
    draft.edit('a', {note:'next edit'});
    changedDraft.afterCommit = null;
    await draft.save();
    assert.equal(read(changedDraft, 'defects', 'a').note, 'next edit');
    assert.equal(audit(changedDraft, 'history').length, 2);
    console.log('PASS subsequent draft reconciles earlier uncertain receipt');

    const atomic = mockFirestore();
    seed(atomic, 'defects', [row('z')]);
    const removing = client(atomic, 'defects', [row('z')]);
    removing.remove('z');
    atomic.beforeCommit = writes => {
        if ([...writes.values()].some(value => value?.type === 'trash')) throw Error('permission-denied');
    };
    await assert.rejects(removing.save(), /permission-denied/);
    assert(read(atomic, 'defects', 'z'));
    assert.equal(audit(atomic, 'trash').length, 0);
    assert.equal(audit(atomic, 'history').length, 0);
    atomic.beforeCommit = null;
    await removing.save();
    assert.equal(read(atomic, 'defects', 'z'), undefined);
    assert.equal(audit(atomic, 'trash').length, 1);
    console.log('PASS atomic delete and audit under write denial');

    const stock = mockFirestore();
    const old = [{id:'one', item:'fixture', qty:4, useRemainingStock:'미사용'},
        {id:'two', item:'fixture', qty:7, useRemainingStock:'미사용'}];
    seed(stock, 'faceplate_replacements', old);
    const inventory = client(stock, 'faceplate_replacements', old);
    inventory.remove('two');
    inventory.edit('one', {useRemainingStock:'사용'});
    await inventory.save(['one']);
    assert(read(stock, 'faceplate_replacements', 'two'));
    assert.equal(inventory.cache.get('gfs_faceplate_aggregated_snapshot').rows[0].currentQty, 7);
    assert.equal(inventory.context.isReplacementListDirty, true);
    await inventory.save();
    assert.equal(inventory.cache.get('gfs_faceplate_aggregated_snapshot').rows.length, 0);
    assert.equal(audit(stock, 'history').filter(value => value.menu === '표시면 재고관리').length, 2);
    console.log('PASS stock toggle commits only selected row; aggregate follows confirmed rows');

    const status = mockFirestore();
    seed(status, 'defects', [row('x')]);
    const global = client(status, 'defects', [row('x')]);
    global.edit('x', {note:'mine'});
    status.put('defects/x', row('x', 'someone else'));
    await global.context.saveAllModulesManually();
    assert.equal(global.nodes.get('globalSaveStatus').textContent, '일부 저장 실패');
    assert.equal(global.context.isDefectListDirty, true);
    assert.equal(read(status, 'defects', 'x').note, 'someone else');
    console.log('PASS global save shows failure and retains the conflicting draft');

    const disk = mockFirestore();
    const cached = client(disk, 'material_issues', []);
    cached.add([row('x')]);
    const completeCache = cached.ledger.cache;
    cached.ledger.cache = () => { throw Error('quota'); };
    await assert.rejects(cached.save(), /캐시 기록 실패/);
    assert(read(disk, 'material_issues', 'x'));
    assert.equal(cached.context.issueDirty, true);
    cached.ledger.cache = completeCache;
    await cached.save();
    assert.equal(disk.writes, 1);
    assert.equal(audit(disk, 'history').length, 1);
    assert.equal(cached.cache.get('material_issues').length, 1);
    console.log('PASS confirmed writes are not repeated after browser cache failure');

    const unavailable = client(null, 'defects', [], true);
    unavailable.add([row('x')]);
    await assert.rejects(unavailable.save(), /Firebase 연결/);
    assert.equal(unavailable.cache.size, 0);
    const local = client(null, 'defects', []);
    local.add([row('local')]);
    await local.save();
    assert.equal(local.cache.get('defects')[0].id, 'local');
    assert.equal(local.localAudit.size, 1);
    console.log('PASS configured but unavailable Firebase does not finalize local cache; local-only mode works');
}

module.exports = run().catch(err => {
    process.exitCode = 1;
    throw err;
});
