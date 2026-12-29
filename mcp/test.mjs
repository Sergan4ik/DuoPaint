import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'duopaint-mcp-'));
const probe=createServer().listen(0,'127.0.0.1');
await once(probe,'listening');
const port=String(probe.address().port);
probe.close();
await once(probe,'close');
const app=spawn(process.execPath,['-r','./test-capture.js','server.js'],{
    cwd:root,windowsHide:true,env:{...process.env,PAINT_DATA:dir,PORT:port,PAINT_IP:'local'},
    stdio:['ignore','pipe','inherit','ipc']
});
const client=new Client({name:'duopaint-test',version:'1'});
const call=(name,args={})=>client.callTool({name,arguments:args});
async function ok(name,args) {
    const response=await call(name,args);
    assert(!response.isError,response.content[0].text);
    return JSON.parse(response.content[0].text);
}
let browser;
try {
    await once(app.stdout,'data',{signal:AbortSignal.timeout(6000)});
    await client.connect(new StdioClientTransport({
        command:process.execPath,args:[join(root,'mcp','server.mjs')],
        env:{PAINT_DATA:dir,DUOPAINT_PORT:port}
    }));
    assert.equal((await client.listTools()).tools.length,6);
    browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
    const page=await browser.newPage();
    await page.addInitScript(()=>{localStorage.paired='yes';localStorage.captureImages='off';});
    await page.goto('http://127.0.0.1:'+port);
    await page.waitForFunction(()=>ready);
    await page.mouse.move(600,360);
    await page.mouse.down();
    await page.mouse.move(700,360);
    await page.mouse.up();
    await page.waitForFunction(()=>visible().length===1);
    const canvasId='main';
    assert.equal((await ok('list_canvases')).defaultCanvasId,canvasId);
    const rect={tool:'rect',fill:'#00cc44',outline:false,points:[[20,20],[80,80]]};
    assert((await call('draw',{canvasId:'missing',marks:[rect]})).isError);
    assert((await call('draw',{canvasId,marks:[rect,{tool:'line',points:[[0,0]]}]})).isError);
    assert((await call('draw',{canvasId,marks:[{...rect,fill:'red'}]})).isError);
    const marks=[rect,{tool:'ellipse',points:[[-120,10],[-40,50]],fill:'#0033aa'},
        {tool:'line',points:[[0,-50],[100,-50]]},
        {tool:'brush',points:Array.from({length:600},(_,i)=>[i/10,-90,.75])}];
    assert.equal((await ok('draw',{canvasId,marks})).added,4);
    await ok('add_text',{canvasId,x:120,y:20,text:'DuoPaint'});
    await page.waitForFunction(()=>visible().length===6 && images.get(ops.at(-1).id)?.naturalWidth);
    assert.equal(await page.evaluate(()=>ops[4].points.length),600);
    const response=await call('get_canvas',{canvasId,region:{x:0,y:0,width:400,height:120}});
    assert(!response.isError,response.content[0].text);
    const {pixelsPerUnit:s}=JSON.parse(response.content[0].text);
    const png=await loadImage(Buffer.from(response.content[1].data,'base64'));
    const ctx=createCanvas(png.width,png.height).getContext('2d');
    ctx.drawImage(png,0,0);
    assert.deepEqual([...ctx.getImageData(50*s,50*s,1,1).data],[0,204,68,255]);
    assert(ctx.getImageData(120*s,20*s,140*s,50*s).data.some(b=>b<100));
    await page.evaluate(()=>send({type:'move',id:uid(),targets:[visible()[1].id],dx:80,dy:0}));
    await page.waitForFunction(()=>visible()[1].points[0][0]===100);
    const moved=await call('get_canvas',{canvasId,region:{x:0,y:0,width:400,height:120}});
    ctx.drawImage(await loadImage(Buffer.from(moved.content[1].data,'base64')),0,0);
    assert.deepEqual([...ctx.getImageData(110*s,50*s,1,1).data],[0,204,68,255]);
    assert.deepEqual([...ctx.getImageData(50*s,50*s,1,1).data],[255,255,255,255]);
    assert.equal((await ok('change_history',{canvasId,action:'undo',count:10})).changed,5);
    await page.waitForFunction(()=>visible().length===1);
    assert(await page.evaluate(()=>visible()[0].owner===owner));
    assert.equal((await ok('change_history',{canvasId,action:'redo',count:5})).changed,5);
    const tab=await ok('create_canvas',{name:'AI test'});
    assert.equal(tab.name,'AI test');
    assert((await call('create_canvas',{name:'AI test'})).isError);
    await ok('draw',{canvasId:tab.id,marks:[rect]});
    assert.equal((await ok('get_canvas',{canvasId:tab.id})).operations,1);
    assert.equal(await page.evaluate(()=>canvasID),'main');
    assert.equal(await page.evaluate(()=>visible().length),6);
    assert.equal((await ok('list_canvases')).canvases.length,2);
    console.log('Passed: MCP handshake, Edge live sync, validation, previews, text, history, tab isolation.');
} finally {
    await client.close();
    await browser?.close();
    if (app.exitCode===null && app.signalCode===null) {app.kill();await once(app,'exit');}
    await rm(dir,{recursive:true,force:true});
}
