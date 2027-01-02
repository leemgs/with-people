const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../docs/admin.js'), 'utf8');
const year = String(new Date().getFullYear());
const file = name => ({name, type:'file', sha:'template-blob'});
function harness({race, failure, incomplete, uploadFailure} = {}) {
    let head = 'a', n = 0, pending, complete = false;
    const log = [], nodes = new Map(), snapshots = [], commits = new Map();
    function node() {
        return {value:'', textContent:'', className:'', disabled:false, hidden:false,
            innerHTML:'', querySelectorAll(){return []}, addEventListener(){}, removeAttribute(name){delete this[name]}};
    }
    const document = {
        getElementById(id){if(!nodes.has(id)) nodes.set(id,node()); return nodes.get(id)},
        addEventListener(type,fn){if(type==='DOMContentLoaded') pending=fn;}
    };
    function reply(status,data){return {status,ok:status>=200&&status<300,json:async()=>data};}
    async function fetch(url, opts) {
        const u=new URL(url); const p=u.pathname.split('/with-people/')[1];
        const body=opts.body && JSON.parse(opts.body);
        log.push({p, ref:u.searchParams.get('ref'), method:opts.method, body});
        if(p==='git/ref/heads/main') return reply(200,{object:{sha:head}});
        if(p==='contents/docs/year') return reply(200,[file('template.html'), ...(complete||incomplete?[{name:year,type:'dir'}]:[])]);
        if(p==='contents/docs/year/'+year) return reply(200, complete||incomplete
            ? [file(year+'.html'), ...(incomplete?[]:[file('input.txt')]), file(year+'0101-111111.jpg')]
            : []);
        if(p.startsWith('git/commits/') && opts.method==='GET') return reply(200,{tree:{sha:'tree-'+p.split('/').pop()}});
        if(p==='git/blobs') {
            if(uploadFailure) return reply(403,{message:'Forbidden'});
            return reply(201,{sha:'blob-'+(++n)});
        }
        if(p==='git/trees'){snapshots.push(body); return reply(201,{sha:'new-tree-'+(++n)});}
        if(p==='git/commits'){const sha='new-commit-'+(++n); commits.set(sha,body);return reply(201,{sha});}
        if(p==='git/refs/heads/main'){
            assert.equal(body.force,false);
            if(failure) return reply(422,{message:'Validation failed'});
            if(head==='a' && race){head='b'; if(race==='same-year') complete=true;return reply(422,{message:'Update is not a fast forward'});}
            assert.equal(commits.get(body.sha).parents[0],head);
            head=body.sha; return reply(200,{object:{sha:head}});
        }
        throw Error('Unexpected request '+p);
    }
    // Test the functions closed over by the real script without exporting them in production.
    const instrumented=source.replace(/\}\)\(\);\s*$/, 'globalThis.api={ensureYear,uploadFiles,setPending: x=>{pendingUploads=x;},isUploading:()=>uploadInProgress}; })();');
    const context=vm.createContext({document,localStorage:{getItem(){return null}},fetch, btoa,
        Uint8Array, setTimeout:(f)=>f(), console});
    vm.runInContext(instrumented,context);
    pending();
    const $=id=>document.getElementById(id);
    return {api:context.api,$,log,snapshots};
}
test('new album uses pinned base and reuses template blob',async()=>{
    const h=harness();
    assert.equal(await h.api.ensureYear(year),true);
    assert.equal(h.log.find(x=>x.p==='contents/docs/year').ref,'a');
    assert.equal(h.snapshots[0].base_tree,'tree-a');
    assert.equal(h.snapshots[0].tree[0].sha,'template-blob');
    assert.equal(h.snapshots[0].tree.length,2);
});
test('non-fast-forward retries against the new head and never forces',async()=>{
    const h=harness({race:'unrelated'});
    assert.equal(await h.api.ensureYear(year),true);
    assert.deepEqual(h.snapshots.map(x=>x.base_tree),['tree-a','tree-b']);
    assert.deepEqual(h.log.filter(x=>x.p==='contents/docs/year').map(x=>x.ref),['a','b']);
});
test('simultaneously created album is preserved, including existing photos',async()=>{
    const h=harness({race:'same-year'});
    assert.equal(await h.api.ensureYear(year),false);
    assert.equal(h.snapshots.length,1);
    assert.equal(h.log.filter(x=>x.method==='PATCH').length,1);
});
test('incomplete existing album is never overwritten',async()=>{
    const h=harness({incomplete:true});
    await assert.rejects(h.api.ensureYear(year),/incomplete/);
    assert.equal(h.snapshots.length,0);
});
test('unrelated API validation error is not retried',async()=>{
    const h=harness({failure:true});
    await assert.rejects(h.api.ensureYear(year),/Validation failed/);
    assert.equal(h.snapshots.length,1);
});
test('upload shows busy state and disables duplicates until verified commit',async()=>{
    const h=harness();
    h.$('manageYearSelect').value=year;
    let release;
    const name=year+'0102-123456.jpg';
    h.api.setPending([{name,file:{name, arrayBuffer:()=>new Promise(r=>release=r)}}]);
    const promise=h.api.uploadFiles();
    await new Promise(setImmediate);
    assert.equal(h.api.isUploading(),true);
    assert.equal(h.$('uploadBtn').disabled,true);
    assert.equal(h.$('manageYearSelect').disabled,true);
    assert.match(h.$('uploadStatus').className,/uploading/);
    await h.api.uploadFiles(); // duplicate event must be ignored
    release(new Uint8Array([1,2,3]).buffer);
    await promise;
    assert.equal(h.log.filter(x=>x.method==='PATCH').length,1);
    assert.match(h.$('uploadStatus').textContent,/Uploaded 1 photo/);
    assert.equal(h.$('uploadProgress').hidden,true);
    assert.equal(h.$('manageYearSelect').disabled,false);
    assert.equal(h.$('uploadBtn').disabled,true);
});
test('failed upload leaves files selected and restores controls',async()=>{
    const h=harness({uploadFailure:true});
    h.$('manageYearSelect').value=year;
    const name=year+'0102-123456.jpg';
    h.api.setPending([{name,file:{name,arrayBuffer:async()=>new Uint8Array([1]).buffer}}]);
    await h.api.uploadFiles();
    assert.match(h.$('uploadStatus').textContent,/Upload failed.*Forbidden/);
    assert.equal(h.$('uploadProgress').hidden,true);
    assert.equal(h.$('uploadBtn').disabled,false);
    assert.equal(h.$('manageYearSelect').disabled,false);
    assert.equal(h.log.filter(x=>x.method==='PATCH').length,0);
});
