const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../docs/index.js'), 'utf8');
function harness() {
    const nodes = new Map();
    function node() { return { children: [], dataset: {}, attrs: {}, setAttribute(k,v){this.attrs[k]=v}, removeAttribute(k){delete this.attrs[k]}, append(...x){this.children.push(...x)}, appendChild(x){this.children.push(x)}, replaceChildren(...x){this.children=x}, addEventListener(){}, classList:{contains(){return false}} }; }
    const document = { documentElement: {}, body:node(), querySelectorAll(){return []}, querySelector(){return null}, getElementById(id){if(!nodes.has(id)) nodes.set(id,node());return nodes.get(id)}, createElement:node };
    const pending = new Map();
    const context = vm.createContext({document, localStorage:{getItem(){return null},setItem(){}},fetch(url){return new Promise(resolve=>pending.set(url,resolve))}});
    vm.runInContext(source, context);
    return {document,pending,run:expr=>vm.runInContext(expr,context)};
}
const settle = () => new Promise(setImmediate);
function resolveYear(h,year,status=200) {
    const resolve=h.pending.get('./year/'+year+'/input.txt');
    assert.ok(resolve);
    resolve({status,ok:status===200,text:async()=> 'synthetic.jpg\n'});
}
test('older page resolves last without overriding the latest selection', async()=>{
    const h=harness();
    const top=h.run('currentYear');
    h.run('loadYears(1); loadYears(2)');
    for(let y=top-10;y>top-20;y--) resolveYear(h,y);
    await settle();
    assert.equal(h.document.getElementById('yearList').children[0].children[0].children[0].textContent,String(top-10));
    for(let y=top;y>top-10;y--) resolveYear(h,y);
    await settle();
    assert.equal(h.document.getElementById('yearList').children[0].children[0].children[0].textContent,String(top-10));
    assert.equal(h.document.getElementById('prevBtn').disabled,false);
});
test('transient failures are retried rather than cached as absent albums',async()=>{
    const h=harness();
    const first=h.run('fetchYearInfo(2015)');
    resolveYear(h,2015,503);
    assert.equal((await first).exists,false);
    const old=h.pending.get('./year/2015/input.txt');
    const retry=h.run('fetchYearInfo(2015)');
    assert.notEqual(h.pending.get('./year/2015/input.txt'),old);
    resolveYear(h,2015);
    assert.equal((await retry).exists,true);
});

test('album overview counts only available entries and links available years',()=>{
    const h=harness();
    h.run("renderAlbumTimeline([{year:2024,info:{exists:true,count:12}},{year:2023,info:{exists:true,count:3}},{year:2022,info:{exists:false,count:0}}])");
    const timeline=h.document.getElementById('albumTimeline');
    const summary=timeline.children[1];
    assert.equal(summary.children[0].children[0].textContent,'2 / 3');
    assert.equal(summary.children[1].children[0].textContent,'15');
    const rows=timeline.children[2].children;
    assert.equal(rows[0].children[0].href,'./year/2024/2024.html');
    assert.equal(rows[1].children[1].children[0].attrs.style,'--album-share:25%');
    assert.equal(rows[2].children[0].href,undefined);
});

test('photo chart keeps exact proportional widths and zero counts',()=>{
    const h=harness();
    h.run("renderAlbumTimeline([{year:2027,info:{exists:true,count:1}},{year:2026,info:{exists:true,count:16}},{year:2023,info:{exists:true,count:24}},{year:2020,info:{exists:true,count:0}}])");
    const rows=h.document.getElementById('albumTimeline').children[2].children;
    const widths=rows.map(row=>parseFloat(row.children[1].children[0].attrs.style.split(':')[1]));
    assert.ok(Math.abs(widths[0]-100/24)<1e-9);
    assert.ok(Math.abs(widths[1]-1600/24)<1e-9);
    assert.equal(widths[2],100);
    assert.equal(widths[3],0);
    assert.equal(h.document.getElementById('albumTimeline').children[1].children[1].children[0].textContent,'41');
});

test('all bar lengths use one immutable bright green image and clipping',()=>{
    const css=fs.readFileSync(path.join(__dirname,'../docs/index.css'),'utf8');
    const fillRules=[...css.matchAll(/(?:^|\n)([^\n{}]*\.album-track span)\s*\{([^}]+)\}/g)];
    assert.equal(fillRules.length,1);
    assert.match(fillRules[0][2],/width:100%/);
    assert.match(fillRules[0][2],/fill='%23a8df83'/);
    assert.match(fillRules[0][2],/clip-path: inset\(0 calc\(100% - var\(--album-share/);
});
