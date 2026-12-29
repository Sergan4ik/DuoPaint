const {chromium,webkit,devices}=require('playwright');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const {once}=require('node:events');
const path=require('node:path');
const assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'duopaint-'));
const port=14317;
const home='http://127.0.0.1:'+port;
let server,pc,tablet;
const errors=[];
async function launch() {
    server=spawn(process.execPath,['-r','./test-capture.js','server.js'],{env:{...process.env,PORT:port,PAINT_DATA:dir},windowsHide:true,stdio:['ignore','inherit','inherit','ipc']});
    for(let i=0;i<60;i++) {
        if(server.exitCode!==null) throw Error('Server failed');
        try {return await (await fetch(home+'/pair')).json();} catch {}
        await new Promise(r=>setTimeout(r,100));
    }
    throw Error('Server timeout');
}
const stop=async()=>{if(server?.exitCode===null){server.kill();await once(server,'exit');}};
const count=async(page,n)=>page.waitForFunction(n=>visible().length===n,n);
const pixel=(page,x,y)=>page.evaluate(([x,y])=>Array.from(base.getImageData((innerWidth/2+x)*dpr,(innerHeight/2+y)*dpr,1,1).data),[x,y]);
async function test(){
    console.log(dir);
    // Older journals have no canvas ID. A cleared old stroke must not leak into new tabs.
    const oldOp={owner:'a'.repeat(32),id:'b'.repeat(32),tool:'brush',points:[[9,8,1]],size:6,color:'#abcdef'};
    fs.writeFileSync(path.join(dir,'board.jsonl'),JSON.stringify({type:'add',op:oldOp})+'\n'+
        JSON.stringify({type:'toggle',id:oldOp.id,hidden:true})+'\n');
    const pair=await launch();
    assert(pair.link);
    const lan=new URL(pair.link).origin;
    assert.equal((await fetch(lan+'/pair')).status,404);
    assert.equal((await fetch(lan+'/data/room.key')).status,404);
    const WS=require('ws');
    const rejected=new WS(lan.replace('http:','ws:')+'/live','paint-invalid',{origin:lan});
    await new Promise((resolve,reject)=>{
        rejected.once('open',()=>reject(Error('Invalid key was accepted')));
        rejected.once('error',resolve);
    });
    pc=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
    tablet=await webkit.launch();
    const a=await pc.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
    const b=await tablet.newPage({...devices['iPad Pro 11 landscape'],viewport:{width:1024,height:768},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    for(const p of [a,b]) {
        p.setDefaultTimeout(7500);
        p.on('pageerror',err=>{errors.push(err);console.error(err);});
        p.on('console',msg=>{if(msg.type()==='error')console.log(msg.text());});
    }
    await a.goto(home);
    await a.waitForSelector('#status.online');
    assert(await a.evaluate(()=>canvasID==='main' && ops[0].hidden && ops[0].color==='#abcdef'));
    await a.screenshot({path:path.join(dir,'desktop.png')});
    await b.goto(pair.link);
    await b.waitForSelector('#accessCode');
    assert(await b.evaluate(()=>!ready && !tabs.length && !ops.length));
    assert((await a.locator('#requests').innerText()).includes(await b.locator('#accessCode').innerText()));
    await a.locator('#participants').screenshot({path:path.join(dir,'requests.png')});
    await b.screenshot({path:path.join(dir,'waiting.png'),scale:'css'});
    await a.click('[data-action="decline"]');
    await b.waitForSelector('#askAgain');
    await b.locator('#askAgain').tap();
    await b.waitForSelector('#accessCode');
    await a.click('[data-action="approve"]');
    await b.waitForSelector('#status.online');
    await a.waitForFunction(()=>people.length===2);
    console.log('Both connected');
    await b.screenshot({path:path.join(dir,'ipad.png')});
    await b.locator('[title="#f04c54"]').tap();
    await a.mouse.move(620,450); await a.mouse.down(); await a.mouse.move(770,450,{steps:10});
    await b.waitForFunction(()=>[...previews.values()][0]?.points.length>1);
    await b.mouse.move(512,284); await b.mouse.down(); await b.mouse.move(512,484,{steps:10});
    await a.waitForFunction(()=>[...previews.values()][0]?.points.length>1);
    await Promise.all([a.mouse.up(),b.mouse.up()]);
    await count(a,2); await count(b,2);
    for(const p of [a,b]){
        assert.deepEqual(await pixel(p,-50,0),[32,40,56,255]);
        assert.deepEqual(await pixel(p,0,-50),[240,76,84,255]);
    }
    await a.click('#undo'); await count(b,1);
    await b.waitForFunction(()=>!dirty);
    assert.equal((await pixel(b,-50,0))[3],0);
    assert.equal((await pixel(b,0,-50))[3],255);
    await a.click('#redo'); await count(b,2);
    console.log('Simultaneous previews, stroke colors, separate undo and redo OK');
    assert(await a.isHidden('#pencilSetup'));
    await b.locator('#showPeople').tap();
    await b.locator('#pencilSetup summary').tap();
    // Exercise Safari's manual copy fallback without modifying the host clipboard.
    await b.evaluate(()=>document.execCommand=()=>false);
    await b.locator('#copyPencil').tap();
    const disabledURL=await b.inputValue('#pencilURL');
    await b.locator('#disablePencil').tap();
    await b.locator('#copyPencil').tap();
    await b.evaluate(()=>delete document.execCommand);
    const shortcut=await b.inputValue('#pencilURL');
    assert.notEqual(shortcut,disabledURL);
    assert.equal((await fetch(disabledURL,{method:'POST'})).status,409);
    assert.equal(shortcut,lan+'/pencil/undo/'+await b.evaluate(()=>localStorage.pencilUndo));
    await b.locator('#participants').screenshot({path:path.join(dir,'pencil.png'),scale:'css'});
    await b.locator('#hidePeople').tap();
    const squeeze=async()=>assert.equal((await fetch(shortcut,{method:'POST',body:'{}'})).status,204);
    assert.equal((await fetch(shortcut)).status,404);
    assert.equal((await fetch(shortcut,{method:'POST',headers:{Origin:lan}})).status,403);
    assert.equal((await fetch(lan+'/pencil/undo/'+'0'.repeat(32),{method:'POST'})).status,409);
    await squeeze(); await count(a,1);
    assert(await a.evaluate(()=>visible()[0].owner===owner));
    await b.locator('#redo').tap(); await count(a,2);
    await b.mouse.move(512,300); await b.mouse.down();
    await a.waitForFunction(()=>previews.size===1);
    await squeeze(); await a.waitForFunction(()=>previews.size===0);
    await b.mouse.up();
    assert(await b.evaluate(()=>!draft && !active && visible().length===2));
    console.log('Pencil squeeze, per-device undo, redo, draft cancellation and invalid shortcut requests OK');
    await a.click('[data-tool=rect]'); await a.mouse.move(805,500); await a.mouse.down();
    await a.mouse.move(960,640); await a.mouse.up(); await count(b,3);
    await b.locator('[data-tool=fill]').tap(); await b.touchscreen.tap(672,504); await count(a,4);
    await a.waitForFunction(()=>!dirty && [...images.values()][0]?.naturalWidth);
    assert.deepEqual(await pixel(a,160,120),[240,76,84,255]);
    await a.click('[data-tool=eraser]'); await a.mouse.click(880,570); await count(b,5);
    await b.waitForFunction(()=>!dirty && [...images.values()][0]?.naturalWidth);
    assert.equal((await pixel(b,160,120))[3],0);
    await b.locator('[data-tool=brush]').tap();
    await b.touchscreen.tap(330,330); await count(a,6);
    await a.setInputFiles('#file',{name:'sample.png',mimeType:'image/png',buffer:Buffer.from(pair.qr.split(',')[1],'base64')});
    await count(b,7);
    await a.waitForFunction(()=>[...images.values()].every(img=>img.naturalWidth));
    const download=a.waitForEvent('download');
    await a.click('#export');
    assert((await download).suggestedFilename().endsWith('.png'));
    await a.click('#clear'); await a.click('#confirm'); await count(b,0);
    await a.click('#undo'); await count(b,7);
    console.log('Shapes, fill, eraser, touch, image import, PNG download, clear and undo OK');
    await b.reload(); await b.waitForSelector('#status.online'); await count(b,7);
    await stop(); await a.waitForSelector('#status:not(.online)');
    assert.equal((await launch()).link,pair.link);
    for (const p of [a,b]) {await p.waitForSelector('#status.online'); await count(p,7);}
    console.log('Reload, restart, recovery and reconnect OK');
    await b.waitForSelector('#pen');
    await b.locator('#pen').tap();
    await b.touchscreen.tap(540,370);
    assert.equal(await b.evaluate(()=>visible().length),7);
    await b.locator('#pen').tap();
    const pointer=(type,pointerType,pointerId,clientX,clientY,pressure=.6,pose={})=>
        b.locator('#paper').dispatchEvent(type,{pointerType,pointerId,clientX,clientY,pressure,button:0,bubbles:true,...pose});
    // Synthetic events do not establish native pointer capture.
    await b.evaluate(()=>{paper.setPointerCapture=()=>{};});
    await pointer('pointerdown','touch',31,400,320);
    await pointer('pointerdown','touch',32,600,320);
    await pointer('pointermove','touch',32,700,320);
    await pointer('pointerup','touch',31,400,320);
    await pointer('pointerup','touch',32,700,320);
    assert.equal(await b.evaluate(()=>zoom),1.5);
    await pointer('pointerdown','pen',33,500,450,.2);
    await pointer('pointermove','pen',33,600,450,.9);
    await pointer('pointerup','pen',33,600,450,.9);
    await count(a,8);
    assert(await a.evaluate(()=>visible().at(-1).points[0][2]<visible().at(-1).points[1][2]));
    console.log('Pencil-only switch, simulated pinch and pressure OK');
    await b.locator('#percent').tap();
    await b.evaluate(()=>{cx=0;cy=0;frame(true);});
    await b.locator('[data-tool=chisel]').tap();
    await pointer('pointermove','pen',34,260,184,0,{tiltY:55});
    await b.waitForSelector('#nib');
    assert.equal(await b.evaluate(()=>visible().length),8);
    await pointer('pointerdown','pen',34,260,184,1,{tiltY:55});
    assert(await b.isHidden('#nib'));
    await pointer('pointermove','pen',34,312,184,.8,{tiltX:50});
    await a.waitForFunction(()=>[...previews.values()][0]?.points.length>1);
    await pointer('pointerup','pen',34,320,184,0);
    await count(a,9);
    const samples=await a.evaluate(()=>visible().at(-1).points);
    assert.equal(samples[0].length,5);
    assert(Math.abs(samples[0][3]-Math.PI/2)<.01);
    assert.equal(samples[1][3],0);
    assert.deepEqual(samples[2].slice(2),samples[1].slice(2));
    for (const p of [a,b]) {
        await p.waitForFunction(()=>visible().length===9 && !dirty);
        assert.equal((await pixel(p,-252,-191))[3],255);
        assert.equal((await pixel(p,-225,-200))[3],255);
    }
    // Some WebKit releases clamp the constructor's twist to zero. Exercise both cases.
    await b.evaluate(()=>{
        const emit=(type,x,twist)=>{
            const event=new PointerEvent(type,{pointerId:35,pointerType:'pen',clientX:x,clientY:130,pressure:.8});
            Object.defineProperty(event,'twist',{value:twist});
            paper.dispatchEvent(event);
        };
        emit('pointerdown',240,45);
        emit('pointermove',300,90);
        emit('pointermove',350,0);
        emit('pointerup',350,0);
    });
    await count(a,10);
    assert.deepEqual(await a.evaluate(()=>visible().at(-1).points.map(p=>p[3])),[.785,1.571,0]);
    await a.reload(); await a.waitForSelector('#status.online'); await count(a,10);
    assert.deepEqual(await a.evaluate(()=>visible().at(-2).points),samples);
    await b.evaluate(()=>{delete localStorage.pencilChoice; pencilMode(false);});
    await pointer('pointerdown','pen',36,260,135,.5);
    await pointer('pointerdown','touch',37,560,335);
    await pointer('pointermove','touch',37,580,350);
    await pointer('pointerup','touch',37,580,350);
    await pointer('pointerup','pen',36,270,135,0);
    await count(a,11);
    assert(await b.evaluate(()=>penOnly && cx===0 && cy===0));
    console.log('Hover, tilt, synced marker pixels, pen lift, simulated roll, replay and palm rejection OK');
    const onTab=async(p,name,n)=>p.waitForFunction(([name,n])=>
        ready && !switching && currentTab()?.name===name && visible().length===n,[name,n]);
    const tab=(p,name)=>p.getByRole('tab',{name,exact:true});
    await a.click('#in');
    const originalZoom=await a.evaluate(()=>zoom);
    await a.click('#addTab');
    await onTab(a,'Canvas 2',0);
    await tab(b,'Canvas 2').waitFor();
    await onTab(b,'Canvas 1',11);
    assert(await a.evaluate(()=>zoom===1 && !ops.length && !images.size && !previews.size));
    await b.waitForFunction(()=>document.querySelector('#tabs .occupied')?.textContent==='Canvas 2');
    await a.click('#manageTabs');
    await a.fill('#tabName','Canvas 1');
    await a.click('#renameForm button');
    await a.waitForSelector('#tabError');
    await a.fill('#tabName','Sketches');
    await a.click('#renameForm button');
    await tab(b,'Sketches').waitFor();
    await a.mouse.move(640,450); await a.mouse.down(); await a.mouse.move(765,450,{steps:5});
    await a.waitForFunction(()=>draft?.points.length>1);
    await b.waitForTimeout(100);
    assert(await b.evaluate(()=>!previews.size && visible().length===11));
    await tab(b,'Sketches').tap();
    await b.waitForFunction(()=>[...previews.values()][0]?.points.length>1);
    await a.mouse.up();
    await onTab(b,'Sketches',1);
    await b.mouse.click(512,400); await onTab(a,'Sketches',2);
    await squeeze(); await onTab(a,'Sketches',1);
    await a.click('#undo'); await onTab(b,'Sketches',0);
    await tab(a,'Canvas 1').click();
    await onTab(a,'Canvas 1',11);
    assert.equal(await a.evaluate(()=>zoom),originalZoom);
    await a.mouse.click(840,550); await onTab(a,'Canvas 1',12);
    await onTab(b,'Sketches',0);
    await tab(a,'Sketches').click();
    await a.click('#redo'); await onTab(b,'Sketches',1);
    await a.click('#clear'); await a.click('#confirm'); await onTab(b,'Sketches',0);
    await a.click('#undo'); await onTab(b,'Sketches',1);
    await b.screenshot({path:path.join(dir,'tabs.png'),scale:'css'});
    await b.locator('#manageTabs').tap();
    await b.locator('#archiveTab').tap();
    await onTab(a,'Canvas 1',12); await onTab(b,'Canvas 1',12);
    assert.equal(await a.getByRole('tab').count(),1);
    await stop(); await a.waitForSelector('#status:not(.online)'); await launch();
    await onTab(a,'Canvas 1',12); await onTab(b,'Canvas 1',12);
    await a.click('#manageTabs');
    assert(await a.isDisabled('#archiveTab'));
    await a.click('#archiveList button');
    await onTab(a,'Sketches',1); await onTab(b,'Canvas 1',12);
    await a.reload(); await onTab(a,'Sketches',1);
    await tab(b,'Sketches').tap(); await onTab(b,'Sketches',1);
    assert.deepEqual(await a.evaluate(()=>visible()),await b.evaluate(()=>visible()));
    console.log('Legacy journal, tab sync, mid-stroke join, per-tab zoom, clear, history, archive and reconnect OK');
    await Promise.all([a.click('#addTab'),b.locator('#addTab').tap()]);
    for (const p of [a,b]) await p.waitForFunction(()=>tabs.length===4 && !switching);
    assert.notEqual(await a.evaluate(()=>canvasID),await b.evaluate(()=>canvasID));
    await a.mouse.click(800,450);
    await b.mouse.click(512,400);
    for (const p of [a,b]) {
        await count(p,1);
        assert(await p.evaluate(()=>visible()[0].owner===owner));
    }
    console.log('Concurrent tab creation and isolated drawing OK');
    // Use generated clipboard payloads only. Leave the user's system clipboard untouched.
    const sharedName=await a.evaluate(()=>currentTab().name);
    await tab(b,sharedName).tap();
    await onTab(b,sharedName,1);
    const fixture=await a.evaluate(()=>{
        const c=document.createElement('canvas');
        c.width=36; c.height=28;
        const ctx=c.getContext('2d');
        ctx.fillStyle='#4579a7'; ctx.fillRect(0,0,36,28);
        return c.toDataURL();
    });
    const paste=(page,kind,selector='#paper')=>page.evaluate(({kind,selector,fixture})=>{
        const dt=new DataTransfer();
        dt.setData('text/plain','copied title');
        if (kind==='image') {
            dt.items.add(new File(['hello'],'a.txt',{type:'text/plain'}));
            const bytes=Uint8Array.from(atob(fixture.split(',')[1]),s=>s.charCodeAt(0));
            dt.items.add(new File([bytes],'picture.png',{type:'image/png'}));
        }
        if (kind==='html') dt.setData('text/html','<img src="'+fixture+'">');
        const e=new Event('paste',{bubbles:true,cancelable:true});
        Object.defineProperty(e,'clipboardData',{value:dt});
        document.querySelector(selector).dispatchEvent(e);
        return e.defaultPrevented;
    },{kind,selector,fixture});
    assert(await paste(a,'image'));
    await a.waitForSelector('#placeArea');
    assert(await a.evaluate(()=>tool==='select' && marquee.isFloating() && visible().length===1));
    assert(!await b.isVisible('#marquee'));
    assert.equal(await b.evaluate(()=>visible().length),1);
    await a.keyboard.press('Enter');
    for (const p of [a,b]) {
        await count(p,2);
        await p.waitForFunction(()=>!dirty && images.get(visible().at(-1).id)?.naturalWidth===36 &&
            base.getImageData(innerWidth/2*dpr,innerHeight/2*dpr,1,1).data[3]===255);
        assert.deepEqual(await pixel(p,0,0),[69,121,167,255]);
    }
    await a.click('#undo'); await count(b,1);
    await a.click('#redo'); await count(b,2);
    await a.click('#manageTabs');
    assert.equal(await paste(a,'image','#tabName'),false);
    await a.click('#dismissTabs');
    await a.evaluate(fixture=>{
        const image=new Blob([Uint8Array.from(atob(fixture.split(',')[1]),s=>s.charCodeAt(0))],{type:'image/png'});
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
            read:async()=>[{types:['text/plain','image/png'],getType:async type=>type==='image/png'?image:null}]
        }});
    },fixture);
    await a.click('#pasteImage'); await a.click('#placeArea'); await count(b,3);
    await b.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined}));
    await b.locator('#pasteImage').tap();
    await b.waitForSelector('#pasteBox');
    await b.screenshot({path:path.join(dir,'paste.png'),scale:'css'});
    await paste(b,'text','#pasteBox');
    await b.waitForSelector('#pasteHint');
    await paste(b,'html','#pasteBox');
    await b.locator('#placeArea').tap();
    await count(a,4);
    assert(!await b.isVisible('#pasteDialog'));
    await a.evaluate(()=>{navigator.clipboard.read=async()=>{throw new Error('No permission');};});
    await a.click('#pasteImage'); await a.waitForSelector('#pasteBox');
    await paste(a,'image','#pasteBox'); await a.click('#placeArea'); await count(b,5);
    await a.evaluate(()=>{
        const original=HTMLImageElement.prototype.decode;
        HTMLImageElement.prototype.decode=function(){
            HTMLImageElement.prototype.decode=original;
            return new Promise(resolve=>{window.finishImport=()=>original.call(this).then(resolve);});
        };
    });
    await paste(a,'image');
    await tab(a,'Canvas 1').click(); await onTab(a,'Canvas 1',12);
    await a.evaluate(()=>window.finishImport());
    await a.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Canvas changed'));
    await tab(a,sharedName).click(); await onTab(a,sharedName,5);
    await a.reload(); await onTab(a,sharedName,5);
    console.log('Clipboard item, paste button, manual fallback, inline HTML, undo, tab isolation and replay OK');
    const sameView=async(leader,follower)=>{
        const view=await leader.evaluate(()=>({x:cx,y:cy,w:innerWidth/zoom,h:innerHeight/zoom,canvasID}));
        await follower.waitForFunction(v=>canvasID===v.canvasID && cx===v.x && cy===v.y &&
            Math.abs(zoom-Math.min(innerWidth/v.w,innerHeight/v.h))<.00001 && ready && !switching,view);
    };
    const followOther=async p=>{
        if (await p.getAttribute('#showPeople','aria-expanded')==='false') await p.click('#showPeople');
        await p.click('[data-action="follow"]');
    };
    await b.locator('#showPeople').tap();
    assert.equal(await b.locator('[data-action="remove"]').count(),0);
    assert(!(await b.locator('#connected').innerText()).includes(new URL(lan).hostname));
    await b.locator('#participants').screenshot({path:path.join(dir,'guest-follow.png'),scale:'css'});
    await b.locator('[data-action="follow"]').tap();
    await b.waitForSelector('#following');
    await sameView(a,b);
    await a.click('#in');
    await a.mouse.move(640,350); await a.mouse.down({button:'middle'});
    await a.mouse.move(730,400,{steps:5}); await a.mouse.up({button:'middle'});
    await sameView(a,b);
    await followOther(a);
    await a.waitForFunction(()=>document.querySelector('#toast').textContent.includes('following you'));
    assert(!await a.isVisible('#following'));
    await b.locator('[data-tool="brush"]').tap();
    await b.mouse.move(450,360); await b.mouse.down(); await b.mouse.move(485,405);
    await a.waitForFunction(()=>previews.size===1);
    await tab(a,'Canvas 1').click(); await onTab(a,'Canvas 1',12);
    await b.waitForFunction(()=>leaderView.canvas!==canvasID && !!draft);
    await b.mouse.up();
    await onTab(b,'Canvas 1',12); await sameView(a,b);
    await tab(a,sharedName).click(); await onTab(b,sharedName,6);
    await b.locator('#in').tap();
    await b.waitForFunction(()=>!following && !leaderView);
    await followOther(a); await sameView(b,a);
    await b.locator('#in').tap(); await sameView(b,a);
    await a.click('#following');
    await a.waitForFunction(()=>!following && !leaderView);
    const other=await tablet.newPage({...devices['iPad Pro 11 landscape'],viewport:{width:980,height:700},
        isMobile:true,hasTouch:true,storageState:await b.context().storageState()});
    other.setDefaultTimeout(7500);
    await other.goto(lan);
    await other.waitForFunction(()=>ready && people.length===3);
    await other.click('#showPeople');
    // Two visible windows with the same shortcut must never both undo.
    assert.equal((await fetch(shortcut,{method:'POST'})).status,409);
    const guestRows=other.locator('#connected .member').filter({hasText:'iPad'});
    assert.equal(await guestRows.count(),2);
    assert.equal(new Set(await guestRows.locator('b').allTextContents()).size,2);
    await guestRows.locator('[data-action="follow"]').click();
    await other.waitForSelector('#following');
    await b.locator('#out').tap(); await sameView(b,other);
    await other.close();
    await a.waitForFunction(()=>people.length===2);
    await followOther(a); await a.waitForSelector('#following');
    console.log('Guest and host follow, view fit, pan, zoom, tab changes, stroke safety, manual stop and cycle guard OK');
    if (await a.getAttribute('#showPeople','aria-expanded')==='false') await a.click('#showPeople');
    await a.locator('#participants').screenshot({path:path.join(dir,'connected.png')});
    assert.equal(await a.locator('#connected .member').count(),2);
    await a.click('[data-action="remove"]');
    await a.waitForFunction(()=>!following && !leaderView);
    await b.waitForSelector('#askAgain');
    assert.equal((await fetch(shortcut,{method:'POST'})).status,409);
    assert(await b.evaluate(()=>!ready && !ops.length && !tabs.length && !localStorage.duoPass && !localStorage.pencilUndo));
    await b.goto(lan+'/#legacy');
    await b.reload();
    await b.waitForSelector('#accessCode');
    await a.click('[data-action="approve"]');
    await b.waitForSelector('#status.online');
    await b.goto(lan+'/');
    await b.reload();
    await b.waitForSelector('#status.online');
    assert.equal(await b.locator('#access').isVisible(),false);
    console.log('Admission, decline, retry, removal and shortcut without fragment OK');
    await a.click('#addTab');
    await a.waitForFunction(()=>ready && !switching && !ops.length);
    const areaName=await a.evaluate(()=>currentTab().name);
    await tab(b,areaName).tap(); await onTab(b,areaName,0);
    await paste(a,'image');
    await a.click('#placeArea');
    const loaded=async(p,n)=>{
        await p.waitForFunction(n=>visible().length===n &&
            visible().every(op=>op.tool!=='image' || images.get(op.id)?.complete),n);
        await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    };
    for (const p of [a,b]) await loaded(p,1);
    const drag=async(p,x1,y1,x2,y2)=>{
        await p.mouse.move(x1,y1); await p.mouse.down();
        await p.mouse.move(x2,y2,{steps:5}); await p.mouse.up();
    };
    await a.evaluate(()=>{
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write:async items=>{
            const blob=await items[0].getType('image/png');
            const bitmap=await createImageBitmap(blob);
            window.copiedSize=[bitmap.width,bitmap.height];
            bitmap.close();
        }}});
    });
    await a.keyboard.press('s');
    await drag(a,743,470,697,430);
    await a.waitForSelector('#copyArea');
    await a.keyboard.press('Control+c');
    await a.waitForFunction(()=>window.copiedSize?.[0]===92 && window.copiedSize?.[1]===80);
    assert(!await b.isVisible('#marquee'));
    await a.keyboard.press('Control+d');
    await a.waitForSelector('#placeArea');
    await drag(a,778,450,860,450);
    await a.keyboard.press('Enter');
    for (const p of [a,b]) {
        await loaded(p,2);
        assert.deepEqual(await pixel(p,140,0),[69,121,167,255]);
        assert.equal((await pixel(p,160,0))[3],0);
    }
    await a.click('#undo'); await loaded(b,1);
    assert.equal((await pixel(b,140,0))[3],0);
    await a.click('#redo'); await loaded(b,2);
    await b.locator('[data-tool="select"]').tap();
    await drag(b,502,374,516,394);
    await b.waitForSelector('#eraseArea');
    await b.screenshot({path:path.join(dir,'selection.png'),scale:'css'});
    await b.locator('#copyArea').tap();
    await b.locator('#eraseArea').tap();
    for (const p of [a,b]) {
        await loaded(p,3);
        assert.equal((await pixel(p,0,0))[3],0);
        assert.deepEqual(await pixel(p,10,0),[69,121,167,255]);
    }
    await b.locator('#undo').tap(); await loaded(a,2);
    assert.equal((await pixel(a,0,0))[3],255);
    await b.locator('#redo').tap(); await loaded(a,3);
    await b.locator('#addTab').tap();
    await b.waitForFunction(()=>ready && !switching && !ops.length);
    await b.locator('#pasteImage').tap();
    await b.locator('#pasteArea').tap();
    await b.locator('#placeArea').tap();
    await loaded(b,1);
    assert.deepEqual(await pixel(b,0,0),[69,121,167,255]);
    assert.equal(await b.evaluate(()=>visible()[0].w),14);
    await a.reload(); await onTab(a,areaName,3); await loaded(a,3);
    assert.equal((await pixel(a,0,0))[3],0);
    assert.deepEqual(await pixel(a,140,0),[69,121,167,255]);
    console.log('Selection, clipboard PNG, duplicate placement, transparency, erase, undo, cross-tab copy and replay OK');
    const macPage=await tablet.newPage({viewport:{width:1280,height:800},hasTouch:false});
    macPage.setDefaultTimeout(7500);
    macPage.on('pageerror',err=>errors.push(err));
    await macPage.addInitScript(()=>Object.defineProperty(navigator,'platform',{value:'MacIntel'}));
    await macPage.goto(lan);
    await macPage.waitForSelector('#accessCode');
    await a.waitForSelector('[data-action="approve"]');
    assert((await a.locator('#requests').innerText()).includes('Mac'));
    await a.click('[data-action="approve"]');
    await onTab(macPage,areaName,3);
    assert.equal(await macPage.locator('#undo').getAttribute('title'),'Undo (⌘Z)');
    assert.equal(await macPage.locator('#redo').getAttribute('title'),'Redo (⇧⌘Z)');
    await macPage.mouse.click(700,300); await count(a,4);
    await macPage.keyboard.press('Meta+z'); await count(a,3);
    await macPage.keyboard.press('Meta+Shift+Z'); await count(a,4);
    await macPage.waitForFunction(()=>!document.getElementById('undo').disabled && document.getElementById('redo').disabled);
    await macPage.evaluate(()=>{
        paper.dispatchEvent(new WheelEvent('wheel',{deltaX:20,deltaY:-40,bubbles:true,cancelable:true}));
    });
    assert.deepEqual(await macPage.evaluate(()=>[cx,cy,zoom]),[20,-40,1]);
    await macPage.evaluate(()=>{
        for(const [type,scale] of [['gesturestart',1],['gesturechange',1.25],['gesturechange',1.5],['gestureend',1.5]]) {
            const event=new Event(type,{bubbles:true,cancelable:true});
            Object.assign(event,{scale,clientX:640,clientY:400});
            paper.dispatchEvent(event);
        }
    });
    assert.deepEqual(await macPage.evaluate(()=>[cx,cy,zoom]),[20,-40,1.5]);
    await macPage.keyboard.press('Meta+-');
    assert.equal(await macPage.evaluate(()=>zoom),1.2);
    await macPage.evaluate(()=>{
        paper.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-10,clientX:640,clientY:400,cancelable:true}));
    });
    assert(await macPage.evaluate(()=>zoom>1.2 && !pinch));
    await macPage.reload(); await onTab(macPage,areaName,4);
    await macPage.close();
    console.log('Mac guest approval, drawing, Command shortcuts, simulated trackpad pan and pinch, reload OK');
    await a.click('#addTab');
    await a.waitForFunction(()=>ready && !switching && !ops.length);
    const pasteName=await a.evaluate(()=>currentTab().name);
    await tab(b,pasteName).tap(); await onTab(b,pasteName,0);
    await a.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write:async items=>{
        const bitmap=await createImageBitmap(await items[0].getType('image/png'));
        window.pasteSize=[bitmap.width,bitmap.height]; bitmap.close();
    }}}));
    await paste(a,'image'); await a.waitForSelector('#placeArea');
    await drag(a,720,450,820,400);
    await drag(a,838,414,946,498);
    const selectionBox=async p=>p.locator('#marquee').boundingBox();
    await a.waitForFunction(()=>$('marquee').offsetWidth===144);
    assert.deepEqual(await selectionBox(a),{x:802,y:386,width:144,height:112});
    await drag(a,946,442,982,442);
    await a.waitForFunction(()=>$('marquee').offsetWidth===180);
    await a.click('#copyArea');
    await a.waitForFunction(()=>window.pasteSize?.[0]===180 && window.pasteSize?.[1]===112);
    await a.waitForSelector('.pasteThumb[title*="180"]');
    await a.screenshot({path:path.join(dir,'paste-selected.png')});
    assert(await b.evaluate(()=>!ops.length && !marquee.isFloating()));
    await a.click('#duplicateArea'); await loaded(b,1);
    assert(await a.evaluate(()=>marquee.isFloating() && tool==='select'));
    assert.deepEqual(await b.evaluate(()=>{const {x,y,w,h}=visible()[0];return [x,y,w,h];}),[82,-64,180,112]);
    await a.click('#eraseArea'); await a.waitForSelector('#marquee',{state:'hidden'});
    assert.equal((await pixel(b,100,0))[3],255);
    await paste(b,'image'); await b.waitForSelector('#placeArea');
    await b.locator('#eraseArea').tap();
    assert.equal(await b.evaluate(()=>visible().length),1);
    await paste(b,'image'); await b.waitForSelector('#placeArea');
    await b.locator('#in').tap();
    await b.waitForFunction(()=>$('marquee').offsetWidth===45);
    await drag(b,512,384,387,259);
    await b.locator('#placeArea').tap(); await loaded(a,2);
    assert.deepEqual(await a.evaluate(()=>{const {x,y,w,h}=visible()[1];return [x,y,w,h];}),[-118,-114,36,28]);
    await b.locator('#undo').tap(); await loaded(a,1);
    await b.locator('#redo').tap(); await loaded(a,2);
    await a.reload(); await onTab(a,pasteName,2); await loaded(a,2);
    assert.deepEqual(await pixel(a,-100,-100),[69,121,167,255]);
    console.log('Selected paste, drag, proportional and free resize, copy, duplicate, discard, zoom, undo and replay OK');
    await a.waitForSelector('#autoImages[aria-checked=true]');
    assert.equal(await a.locator('.pasteThumb').count(),0);
    assert(await b.locator('#autoImages').isHidden());
    await b.evaluate(()=>{
        imageHistory.clear();
        window.clipLeaks=0;
        socket.addEventListener('message',e=>{
            if (['clipImage','captureStatus'].includes(JSON.parse(e.data).type)) window.clipLeaks++;
        });
        send({type:'capture',enabled:true});
    });
    const journal=path.join(dir,'board.jsonl');
    const before=fs.statSync(journal).size;
    server.send(fixture.split(',')[1]);
    await a.waitForSelector('.pasteThumb');
    assert.equal(await b.locator('.pasteThumb').count(),0);
    assert.equal(fs.statSync(journal).size,before);
    assert(await a.evaluate(()=>!marquee.isFloating() && visible().length===2));
    await a.click('#hideImages');
    await a.click('#openImages');
    await a.click('.pasteThumb');
    await a.waitForSelector('#placeArea');
    assert.equal((await selectionBox(a)).width,36);
    assert.equal(await b.evaluate(()=>visible().length),2);
    await a.click('#placeArea'); await loaded(b,3);
    await paste(a,'image'); await a.waitForSelector('#placeArea');
    await a.click('#dismissArea');
    const second=await a.evaluate(()=>{
        const c=raster(480,270),ctx=c.getContext('2d');
        ctx.fillStyle='#ffcb48';ctx.fillRect(0,0,480,270);
        ctx.fillStyle='#3753de';ctx.beginPath();ctx.arc(240,135,90,0,2*Math.PI);ctx.fill();
        return c.toDataURL().split(',')[1];
    });
    server.send(second);
    await a.waitForSelector('.pasteThumb[title*="480"]');
    assert.equal(await a.locator('.pasteThumb').count(),2);
    await a.screenshot({path:path.join(dir,'history.png')});
    await a.click('#imageList>div:first-child button:last-child');
    assert.equal(await a.locator('.pasteThumb').count(),1);
    await a.click('#clearImages');
    await a.click('#autoImages');
    await a.waitForSelector('#autoImages[data-state=paused]');
    server.send(second);
    await a.click('#autoImages');
    await a.waitForSelector('#autoImages[aria-checked=true]');
    server.send(fixture.split(',')[1]);
    await a.waitForSelector('.pasteThumb[title*="36"]');
    assert.equal(await a.locator('.pasteThumb').count(),1);
    assert.equal(await b.locator('.pasteThumb').count(),0);
    const batch=await a.evaluate(()=>Array.from({length:21},(_,i)=>raster(100+i,52).toDataURL().split(',')[1]));
    for (const png of batch) server.send(png);
    await a.waitForFunction(()=>$('imageList').childElementCount===20);
    await a.waitForSelector('.pasteThumb[title*="120"]',{state:'attached'});
    assert.match(await a.locator('.pasteThumb').first().getAttribute('title'),/120 × 52/);
    assert.equal(await a.locator('.pasteThumb').count(),20);
    assert.equal(await b.evaluate(()=>window.clipLeaks),0);
    await paste(b,'image'); await b.waitForSelector('#placeArea');
    await b.locator('#dismissArea').tap();
    await b.locator('#openImages').tap();
    await b.locator('.pasteThumb').tap();
    await b.waitForSelector('#placeArea');
    await b.waitForSelector('#imagePanel',{state:'hidden'});
    await b.locator('#dismissArea').tap();
    console.log('Private clipboard stream, host controls, history, deduplication, one-click paste, placement sync and touch OK');
    await testSPen(a,lan);
    await testObjects(a,b,drag);
    await testShapes(a,b);
    assert.deepEqual(errors,[]);
}
async function testObjects(a,b,drag) {
    const old=await a.evaluate(()=>canvasID);
    await a.click('#addTab');
    await a.waitForFunction(old=>ready && canvasID!==old,old);
    const tab=await a.evaluate(()=>currentTab());
    await b.getByRole('tab',{name:tab.name,exact:true}).tap();
    await b.waitForFunction(id=>ready && canvasID===id,tab.id);
    await a.keyboard.press('r');
    await a.click('[data-mode=solid]');
    await drag(a,570,400,630,470);
    await count(b,1);
    await b.locator('[data-tool=brush]').tap();
    await drag(b,500,384,575,384);
    await count(a,2);
    await a.keyboard.press('a');
    await drag(a,530,360,810,520);
    await a.waitForSelector('#groupObjects:enabled');
    await a.keyboard.press('Control+g');
    await b.waitForFunction(()=>visible().every(o=>o.group && o.group===visible()[0].group));
    await a.waitForSelector('#ungroupObjects');
    await a.screenshot({path:path.join(dir,'objects.png'),scale:'css'});
    await a.keyboard.press('Escape');
    await b.locator('[data-tool=objects]').tap();
    await drag(b,527,384,627,434);
    const at=async(page,x,y)=>page.waitForFunction(([x,y])=>ready && !dirty && visible().length===2 &&
        visible()[0].points[0][0]===x && visible()[1].points[0][1]===y,[x,y]);
    await at(a,-50,50);
    assert.equal((await pixel(a,-120,0))[3],0);
    assert.equal((await pixel(a,-20,50))[3],255);
    await b.locator('#undo').tap(); await at(a,-150,0);
    await b.locator('#redo').tap(); await at(a,-50,50);
    await a.reload(); await at(a,-50,50);
    assert(await a.evaluate(()=>visible()[0].group===visible()[1].group && !!visible()[0].group));
    // A stale peer must not split an existing group.
    await a.evaluate(()=>send({type:'move',id:uid(),targets:[visible()[0].id],dx:1,dy:1}));
    await a.waitForFunction(()=>$('toast').textContent.includes('Selection changed'));
    await b.locator('#ungroupObjects').tap();
    await a.waitForFunction(()=>visible().every(o=>!o.group));
    await a.keyboard.press('a');
    await drag(a,700,500,650,500); await at(b,-100,50);
    assert.equal(await b.evaluate(()=>visible()[1].points[0][0]),88);
    await a.click('#undo'); await at(b,-50,50);
    await b.locator('#clearObjects').tap();
    await b.mouse.click(490,434);
    await b.locator('#addObject').tap();
    await b.mouse.click(640,434);
    await b.locator('#groupObjects').tap();
    await a.waitForFunction(()=>!!visible()[0].group);
    await b.screenshot({path:path.join(dir,'ipad-objects.png'),scale:'css'});
    await stop(); await b.waitForSelector('#status:not(.online)'); await launch();
    await a.waitForFunction(()=>ready && visible().length===2 && !!visible()[1].group);
    await at(a,-50,50);
    await b.waitForFunction(()=>ready);
    await a.evaluate(()=>{
        const el=raster(100,80), c=el.getContext('2d');
        c.fillStyle='#ff0000';
        c.fillRect(60,0,40,80);
        sendImage(el,-50,0,100,80);
    });
    for (const p of [a,b]) await p.waitForFunction(()=>visible().length===3 &&
        images.get(visible()[2].id)?.naturalWidth && !dirty);
    await a.keyboard.press('a');
    await a.mouse.click(700,500);
    await a.waitForSelector('#ungroupObjects');
    await a.keyboard.press('Escape');
    await a.click('#in');
    await a.mouse.move(755,500); await a.mouse.down(); await a.mouse.move(880,625);
    await a.keyboard.press('Escape'); await a.mouse.up();
    assert.equal(await a.evaluate(()=>visible()[2].x),-50);
    await drag(a,755,500,880,625);
    await b.waitForFunction(()=>visible()[2].x===50 && !dirty);
    assert.equal(await b.evaluate(()=>visible()[2].y),100);
    assert.deepEqual(await pixel(b,130,140),[255,0,0,255]);
    assert.equal((await pixel(b,30,40))[3],0);
    await a.click('#undo');
    await b.waitForFunction(()=>visible()[2].x===-50 && !dirty);
    assert.deepEqual(await pixel(b,30,40),[255,0,0,255]);
    console.log('Object box selection, multi-select, shared grouping, moves, stale edits, undo, redo and replay OK');
}
async function testShapes(a,b) {
    const old=await a.evaluate(()=>canvasID);
    await a.click('#addTab');
    await a.waitForFunction(old=>ready && !switching && canvasID!==old,old);
    const tab=await a.evaluate(()=>currentTab());
    // Theme changes reach different canvases and only host connections can publish them.
    const themeIs=(page,value)=>page.waitForFunction(value=>ready && hostTheme===value &&
        document.documentElement.classList.contains('night')===(value==='night'),value);
    await a.click('#theme');
    await themeIs(b,'night');
    await b.evaluate(()=>send({type:'theme',value:'day'}));
    await b.reload();
    await themeIs(b,'night');
    assert.equal(await a.getAttribute('#theme','aria-pressed'),'true');
    await b.locator('#theme').tap();
    assert.equal(await b.isChecked('#matchHost'),false);
    await b.reload();
    await b.waitForFunction(()=>ready && hostTheme==='night' && !document.documentElement.classList.contains('night'));
    await a.click('#theme');
    await b.waitForFunction(()=>hostTheme==='day');
    await a.click('#theme');
    await b.waitForFunction(()=>hostTheme==='night');
    assert.equal(await b.getAttribute('#theme','aria-pressed'),'false');
    await b.locator('#showPeople').tap();
    await b.locator('#matchHost').check();
    await themeIs(b,'night');
    await b.locator('#hidePeople').tap();
    await stop(); await b.waitForSelector('#status:not(.online)');
    await launch();
    await Promise.all([themeIs(a,'night'),themeIs(b,'night')]);
    console.log('Host theme sync, guest permissions, local override, resync, reload and restart OK');
    await b.getByRole('tab',{name:tab.name,exact:true}).click();
    await b.waitForFunction(id=>ready && !switching && canvasID===id,tab.id);
    await a.reload();
    await a.waitForSelector('html.night #status.online');
    await a.click('[data-tool=rect]');
    await a.click('[data-mode=solid]');
    await a.click('[title="#21b77d"]');
    await a.mouse.move(520,360); await a.mouse.down(); await a.mouse.move(680,510,{steps:5});
    await b.waitForFunction(()=>[...previews.values()].some(op=>op.fill==='#21b77d' && !op.outline && op.points.length>1));
    await a.mouse.up();
    await count(b,1);
    await a.click('[data-tool=ellipse]');
    await a.click('[data-mode=both]');
    await a.click('[title="#ff8838"]');
    await a.locator('#shapeColor').fill('#365cff');
    await a.mouse.move(930,560); await a.mouse.down(); await a.mouse.move(740,340,{steps:6}); await a.mouse.up();
    for (const p of [a,b]) {
        await p.waitForFunction(()=>visible().length===2 && !dirty);
        assert.deepEqual(await pixel(p,-120,0),[33,183,125,255]);
        assert.deepEqual(await pixel(p,115,0),[54,92,255,255]);
        assert.deepEqual(await pixel(p,20,0),[255,136,56,255]);
    }
    await a.screenshot({path:path.join(dir,'night.png'),scale:'css'});
    await a.click('#undo'); await count(b,1);
    await a.click('#redo'); await count(b,2);
    await b.reload(); await b.waitForFunction(()=>ready && !dirty && visible().length===2);
    assert.deepEqual(await pixel(b,115,0),[54,92,255,255]);
    const download=a.waitForEvent('download');
    await a.click('#export');
    const png=fs.readFileSync(await (await download).path()).toString('base64');
    const samples=await a.evaluate(async data=>{
        const img=new Image(); img.src='data:image/png;base64,'+data; await img.decode();
        const c=raster(img.width,img.height).getContext('2d'); c.drawImage(img,0,0);
        return [0,208,678].map(x=>Array.from(c.getImageData(x,270,1,1).data));
    },png);
    assert.deepEqual(samples,[[255,255,255,255],[33,183,125,255],[54,92,255,255]]);
    await a.keyboard.press('n'); assert.equal(await a.getAttribute('#theme','aria-pressed'),'false');
    await themeIs(b,'day');
    await b.locator('#theme').tap();
    await b.locator('[data-tool=ellipse]').tap();
    await b.locator('[data-mode=both]').tap();
    for (const [width,height] of [[390,844],[360,680],[830,375],[1024,768]]) {
        await b.setViewportSize({width,height});
        await b.waitForFunction(width=>innerWidth===width,width);
        await b.waitForFunction(()=>document.querySelector('[data-mode=both]').getAttribute('aria-pressed')==='true');
        await b.waitForFunction(()=>getComputedStyle($('shapeOptions')).opacity==='1' &&
            (!compact.matches || getComputedStyle($('extraTools')).visibility==='hidden'));
        await b.waitForFunction(()=>{
            const row=$('tabs').getBoundingClientRect(), tab=$('tabs').querySelector('.active').getBoundingClientRect();
            return tab.left>=row.left-1 && tab.right<=row.right+1;
        });
        await b.screenshot({path:path.join(dir,'shapes-'+width+'.png'),scale:'css'});
        assert(await b.evaluate(()=>[...document.querySelectorAll('#shapeOptions button,#shapeColor,#theme,#picker')].every(el=>{
            const r=el.getBoundingClientRect();
            return r.width>=16 && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        })));
    }
    console.log('Night theme, shape modes, live preview, fill colors, undo/redo, replay, mobile and PNG pixels OK');
}
async function testSPen(desktop,lan) {
    const phone=await pc.newPage({viewport:{width:412,height:830},deviceScaleFactor:3,
        hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (Linux; Android 16; Mobile) AppleWebKit/537.36 Chrome/145.0.0.0 Mobile Safari/537.36'});
    phone.setDefaultTimeout(7500);
    phone.on('pageerror',err=>errors.push(err));
    await desktop.click('#addTab');
    await desktop.waitForFunction(()=>ready && !switching && !ops.length);
    await phone.goto(lan);
    await phone.waitForSelector('#accessCode');
    await desktop.click('[data-action="approve"]');
    await phone.waitForSelector('#status.online');
    await phone.waitForFunction(()=>{
        const row=$('tabs').getBoundingClientRect(), selected=$('tabs').querySelector('.active').getBoundingClientRect();
        return selected.left>=row.left-1 && selected.right<=row.right+1;
    });
    await phone.screenshot({path:path.join(dir,'phone.png'),scale:'css'});
    const client=await phone.context().newCDPSession(phone);
    const tap=selector=>phone.locator(selector).tap();
    const swipe=async(selector,start,end)=>{
        const {x,y,width,height}=await phone.locator(selector).boundingBox();
        const touch=(type,t)=>client.send('Input.dispatchTouchEvent',{
            type,touchPoints:type==='touchEnd'?[]:[{x:x+width*t,y:y+height/2,id:2}]
        });
        await touch('touchStart',start);
        for(let i=1;i<=8;i++) await touch('touchMove',start+(end-start)*i/8);
        await touch('touchEnd',end);
    };
    const reachable=selector=>phone.evaluate(selector=>[...document.querySelectorAll(selector)].every(el=>{
        const r=el.getBoundingClientRect();
        return r.width>0 && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),selector);
    await tap('#moreTools');
    await phone.waitForFunction(()=>getComputedStyle($('extraTools')).opacity==='1');
    assert(await reachable('#extraTools button'));
    await phone.screenshot({path:path.join(dir,'more-tools.png'),scale:'css'});
    await phone.touchscreen.tap(345,290);
    await phone.waitForSelector('#extraTools',{state:'hidden'});
    assert(await phone.evaluate(()=>!draft && !ops.length));
    await tap('#moreTools'); await tap('[data-tool=rect]');
    await tap('[data-mode=both]');
    assert(await phone.evaluate(()=>tool==='rect' && $('extraTools').inert));
    await tap('[data-tool=brush]');
    await swipe('#size',.14,.86);
    assert(await phone.evaluate(()=>sizes.brush>46));
    await phone.locator('#size').fill('6');
    await swipe('#colors',.9,.12);
    await phone.waitForFunction(()=>$('colors').scrollLeft>40);
    assert(await phone.evaluate(()=>color==='#202838'));
    await phone.locator('#colors button').last().tap();
    assert(await phone.evaluate(()=>color==='#ee64ac'));
    await phone.locator('#colors button').first().tap();
    assert(await phone.evaluate(()=>color==='#202838'));
    // Chromium synthesizes pen input through the normal pointer event path.
    const pen=(type,x,buttons,force,tiltX=0,tiltY=0)=>client.send('Input.dispatchMouseEvent',{
        type,x,y:415,pointerType:'pen',button:type==='mouseMoved'?'none':'left',buttons,force,tiltX,tiltY
    });
    await pen('mouseMoved',155,0,0);
    await phone.waitForSelector('#nib');
    assert(await phone.evaluate(()=>penOnly && !visible().length));
    await phone.touchscreen.tap(155,350);
    await pen('mousePressed',155,1,.2);
    await pen('mouseMoved',206,1,.55);
    await pen('mouseMoved',263,1,.95);
    await pen('mouseReleased',263,0,0);
    await count(desktop,1);
    const points=await desktop.evaluate(()=>visible().at(-1).points);
    assert(points[0][2]<points.at(-1)[2]);
    await tap('#focusMode');
    await phone.waitForSelector('#tools',{state:'hidden'});
    assert(await phone.evaluate(()=>document.elementFromPoint(32,415)===paper));
    await phone.screenshot({path:path.join(dir,'focus.png'),scale:'css'});
    await tap('#focusMode');
    await phone.waitForFunction(()=>getComputedStyle($('tools')).opacity==='1');
    assert(await phone.evaluate(()=>visible().length===1 && tool==='brush' && penOnly));
    await phone.locator('[data-tool=chisel]').tap();
    await pen('mousePressed',155,1,.8,45,0);
    await pen('mouseMoved',261,1,.7,0,44);
    await pen('mouseReleased',261,0,0);
    await count(desktop,2);
    const tips=await desktop.evaluate(()=>visible().at(-1).points);
    assert(tips[0].length===5 && tips[0][3]!==tips.at(-1)[3]);
    // A held barrel button can send a hover-only down, then a contact move.
    await phone.evaluate(()=>{paper.setPointerCapture=()=>{};});
    const emit=(type,x,button,buttons,pressure)=>phone.locator('#paper').dispatchEvent(type,{
        pointerId:83,pointerType:'pen',clientX:x,clientY:415,button,buttons,pressure,bubbles:true
    });
    await emit('pointerdown',160,2,2,0);
    await emit('pointermove',195,-1,2,0);
    assert(await phone.evaluate(()=>!draft && visible().length===2 && !$('nib').hidden));
    await emit('pointermove',195,0,3,.8);
    await emit('pointermove',225,-1,3,.85);
    await emit('pointermove',225,0,2,0);
    await emit('pointermove',245,-1,2,0);
    await emit('pointerup',245,2,0,0);
    await count(desktop,3);
    await desktop.waitForFunction(()=>!dirty && visible().at(-1).tool==='eraser');
    assert.equal((await pixel(desktop,0,0))[3],0);
    assert(await phone.evaluate(()=>tool==='chisel' && !active && !draft));
    await emit('pointerdown',130,0,1,.6);
    await emit('pointermove',160,2,3,.7);
    await emit('pointermove',192,2,1,.65);
    await emit('pointerup',214,0,0,0);
    await count(desktop,6);
    assert.deepEqual(await desktop.evaluate(()=>visible().slice(-3).map(op=>[op.tool,op.points[0].length])),
        [['brush',5],['eraser',3],['brush',5]]);
    await phone.setViewportSize({width:830,height:375});
    await phone.waitForFunction(()=>innerWidth===830);
    assert(await reachable('nav>button, .zoom button, #size, #picker, #focusMode, #openImages'));
    await tap('#moreTools');
    await phone.waitForFunction(()=>getComputedStyle($('extraTools')).opacity==='1');
    assert(await reachable('#extraTools button'));
    await tap('#moreTools');
    await phone.waitForSelector('#extraTools',{state:'hidden'});
    await phone.screenshot({path:path.join(dir,'phone-wide.png'),scale:'css'});
    await phone.close();
    console.log('Android phone emulation: S Pen pressure, hover, tilt, palm protection and side eraser OK');
}
test().catch(err=>{console.error(err);process.exitCode=1;}).finally(async()=>{
    await pc?.close(); await tablet?.close(); await stop();
});
