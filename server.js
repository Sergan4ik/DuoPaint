const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const QRCode = require('qrcode');
const { WebSocketServer, WebSocket } = require('ws');
const {visibleOperations,isComponent,bounds}=require('./public/renderer');
const capture=require('./capture')(send);
process.once('exit',capture.stop);

const port = Number(process.env.PORT || 4317);
const loopback = '127.0.0.1';
const privateIP = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/;
const interfaces = Object.entries(os.networkInterfaces())
    .filter(([name]) => !/vethernet|virtualbox|vpn|vmware|docker/i.test(name))
    .flatMap(([name, addresses]) => addresses.map(i=>({...i,name})))
    .filter(i => i.family === 'IPv4' && !i.internal && privateIP.test(i.address))
    .sort((a,b) => {
        if (process.platform==='darwin') {
            const physical=i=>Number(/^en\d+$/.test(i.name));
            if (physical(a)!==physical(b)) return physical(b)-physical(a);
        }
        return Number(b.address.startsWith('192.168.')) - Number(a.address.startsWith('192.168.'));
    });
const lan = process.env.PAINT_IP === 'local' ? null :
    interfaces.find(i => !process.env.PAINT_IP || i.address === process.env.PAINT_IP);
if (process.env.PAINT_IP && process.env.PAINT_IP !== 'local' && !lan) throw Error('Invalid local network address');
const data = require('./storage');
fs.mkdirSync(data, {recursive:true,mode:0o700});
const keyFile = path.join(data,'room.key');
if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile,crypto.randomBytes(18).toString('base64url'),{flag:'wx'});
const key = fs.readFileSync(keyFile,'utf8').trim();
const link = lan ? 'http://' + lan.address + ':' + port + '/' : null;
const journal = path.join(data,'board.jsonl');
// Workspace appearance belongs to this host, independently of any canvas.
const themePath=path.join(data,'theme.txt');
const validTheme=value=>value==='day' || value==='night';
let roomTheme=fs.existsSync(themePath)?fs.readFileSync(themePath,'utf8').trim():null;
function setRoomTheme(ws,value) {
    if (!ws.local || !validTheme(value) || roomTheme===value) return;
    roomTheme=value;
    try { fs.writeFileSync(themePath,value); }
    catch (e) {
        console.error(e);
        send(ws,{type:'themeWarning',message:'The theme could not be saved for the next restart.'});
    }
    broadcast({type:'theme',value});
}
const canvases = new Map();
function newCanvas(id,name) {
    canvases.set(id,{id,name,archived:false,board:[],redo:new Map(),ids:new Map()});
}
newCanvas('main','Canvas 1');
function apply(event) {
    // Older single-canvas journal records belong to the first tab.
    if (event.type==='create') return newCanvas(event.canvas,event.name);
    const canvas=canvases.get(event.canvas || 'main');
    if (event.type==='rename') { canvas.name=event.name; return; }
    if (event.type==='archive') { canvas.archived=event.archived; return; }
    const {board,redo,ids}=canvas;
    if (event.type === 'add') {
        board.push(event.op);
        ids.set(event.op.id,event.op);
        redo.delete(event.op.owner);
    } else {
        const op = ids.get(event.id);
        op.hidden = event.hidden;
        if (!redo.has(op.owner)) redo.set(op.owner,[]);
        if (op.hidden) redo.get(op.owner).push(op);
        else redo.get(op.owner).pop();
    }
}
if (fs.existsSync(journal)) {
    const contents = fs.readFileSync(journal,'utf8');
    const end = contents.lastIndexOf('\n') + 1;
    if (end < contents.length) {
        fs.writeFileSync(journal+'.partial', contents.slice(end));
        fs.truncateSync(journal,Buffer.byteLength(contents.slice(0,end)));
    }
    for (const line of contents.slice(0,end).split('\n')) if (line) apply(JSON.parse(line));
}
const icons = require('./icons.json');
const sprite = icons.map(name => {
    const svg = fs.readFileSync(path.join(__dirname,'node_modules/lucide-static/icons',name+'.svg'),'utf8');
    return '<symbol id="'+ name +'" viewBox="0 0 24 24">'+svg.split(/<svg[^>]*>/)[1].split('</svg>')[0]+'</symbol>';
}).join('');
const files = new Map();
for (const [url,file,type] of [
    ['/','public/index.html','text/html; charset=utf-8'],
    ['/app.js','public/app.js','text/javascript; charset=utf-8'],
    ['/renderer.js','public/renderer.js','text/javascript; charset=utf-8'],
    ['/selection.js','public/selection.js','text/javascript; charset=utf-8'],
    ['/objects.js','public/objects.js','text/javascript; charset=utf-8'],
    ['/history.js','public/history.js','text/javascript; charset=utf-8'],
    ['/history.css','public/history.css','text/css'],
    ['/workspace.css','public/workspace.css','text/css'],
    ['/participants.js','public/participants.js','text/javascript; charset=utf-8'],
    ['/participants.css','public/participants.css','text/css'],
    ['/style.css','public/style.css','text/css'],
    ['/dm.woff2','node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2','font/woff2']
]) {
    const content = fs.readFileSync(path.join(__dirname,file));
    files.set(url,{type,body:url==='/' ? content.toString().replace('<!--icons-->',sprite) : content});
}
const localHost = loopback+':'+port;
function allowed(req) {
    const ip = req.socket.remoteAddress, host = req.headers.host;
    if (req.socket.localAddress === loopback)
        return ip === loopback && (host === localHost || host === 'localhost:'+port);
    if (!lan || host !== lan.address+':'+port || !privateIP.test(ip)) return false;
    return ip.split('.').every((part,i) => ((part ^ lan.address.split('.')[i]) & lan.netmask.split('.')[i]) === 0);
}
const wss = new WebSocketServer({noServer:true,maxPayload:9*1024*1024});
const admission = require('./admission')({wss,data,key,send,enter,cancel,presence});
// Shortcuts runs outside Safari. Relay a squeeze only to the same iPad's
// visible, approved page. The HTTP request never chooses an owner or canvas.
function pencilUndo(req,res) {
    const id=req.url.slice('/pencil/undo/'.length);
    if (req.headers.origin || !token(id)) return res.writeHead(403).end();
    const pages=[...wss.clients].filter(p=>p.owner && p.readyState===WebSocket.OPEN &&
        p.ip===req.socket.remoteAddress && p.pencil===id);
    if (pages.length!==1) return res.writeHead(409).end();
    const page=pages[0];
    send(page,{type:'pencilUndo',canvas:page.canvas.id});
    res.writeHead(204).end();
}
function serve(ip) {
    const server = http.createServer(async (req,res) => {
        res.setHeader('Cache-Control','no-store');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self' ws://"+req.socket.localAddress+":"+port+" ws://localhost:"+port+"; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
        if (!allowed(req)) return res.writeHead(403).end();
        if (ip!==loopback && req.method==='POST' && req.url.startsWith('/pencil/undo/'))
            return pencilUndo(req,res);
        if (ip===loopback && req.url==='/stop' && req.method==='POST' &&
            !req.headers.origin && req.headers['x-duopaint-stop']===key) {
            return res.writeHead(204).end(()=>process.exit(0));
        }
        if (req.method !== 'GET') return res.writeHead(403).end();
        if (req.url === '/pair' && ip === loopback) {
            const qr = link ? await QRCode.toDataURL(link,{width:360,margin:3,color:{dark:'#1d2636'}}) : null;
            return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({link,qr,key}));
        }
        const file = files.get(req.url);
        if (!file) return res.writeHead(404).end();
        res.writeHead(200,{'Content-Type':file.type}).end(file.body);
    });
    server.on('upgrade',(req,socket,head) => {
        if (!allowed(req) || req.url !== '/live' || req.headers.origin !== 'http://'+req.headers.host ||
            req.headers['sec-websocket-protocol'] !== (ip===loopback ? 'paint-'+key : 'paint-request')) return socket.destroy();
        wss.handleUpgrade(req,socket,head, ws => {
            ws.ip=req.socket.remoteAddress;
            wss.emit('connection',ws,ip===loopback);
        });
    });
    server.listen(port,ip,()=>console.log('Listening on http://'+ip+':'+port));
}
function send(ws,msg) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (!ws.hasObjects && msg.op?.targets) {
        ws.send(JSON.stringify({type:'error',message:'Refresh DuoPaint to see object edits.'}));
        return;
    }
    // Older open pages assume every non-image operation has a points array.
    if (!ws.hasSelection && msg.op?.tool==='eraseArea') {
        ws.send(JSON.stringify({type:'error',message:'Refresh DuoPaint to see selection edits.'}));
        return;
    }
    ws.send(JSON.stringify(msg));
}
function broadcast(msg,skip,canvas=skip?.canvas) {
    for (const peer of wss.clients) {
        if (peer.owner && peer!==skip && (!canvas || peer.canvas===canvas)) send(peer,msg);
    }
}
function presence() {
    const connected=new Set([...wss.clients].filter(p=>p.owner && p.readyState===1).map(p=>p.id));
    for (const p of wss.clients) if (p.following && !connected.has(p.following)) {
        p.following=null;
        send(p,{type:'following',target:null,message:'The participant disconnected.'});
    }
    admission.report();
    broadcast({type:'people',people:[...wss.clients].filter(p=>p.owner).map(p=>({id:p.id,device:p.device,canvas:p.canvas.id}))});
}
function cancel(ws) {
    if (ws.op) broadcast({type:'cancel',peer:ws.id},ws);
    ws.op = null;
}
function save(ws,event) {
    try { fs.appendFileSync(journal,JSON.stringify(event)+'\n'); }
    catch (e) {
        console.error(e);
        broadcast({type:'cancel',peer:ws.id},ws);
        send(ws,{type:'error',message:'Save failed. Check disk space.'});
        return false;
    }
    apply(event);
    return true;
}
function commit(ws,event) {
    event.canvas=ws.canvas.id;
    if (!save(ws,event)) return;
    broadcast({...event,peer:ws.id},null,ws.canvas);
    for (const p of wss.clients) if (p.owner===ws.owner && p.canvas===ws.canvas) historyState(p);
}
function historyState(ws) {
    const {board,redo}=ws.canvas;
    send(ws,{type:'history',undo:board.some(op=>op.owner===ws.owner && !op.hidden),redo:!!redo.get(ws.owner)?.length});
}
function catalog() {
    return {type:'tabs',tabs:[...canvases.values()].map(({id,name,archived})=>({id,name,archived}))};
}
function openCanvas(ws,canvas) {
    cancel(ws);
    ws.view=null;
    ws.canvas=canvas;
    send(ws,{type:'reset',id:ws.id,canvas:canvas.id});
    for (const op of canvas.board) send(ws,{type:'load',op});
    for (const p of wss.clients) if (p.canvas===canvas && p.op) send(ws,{type:'start',peer:p.id,op:p.op});
    send(ws,{type:'ready'});
    historyState(ws);
}
function manage(ws,m) {
    const fail=message=>send(ws,{type:'tabError',message});
    const target=canvases.get(m.target);
    if (m.type==='create') {
        const id=crypto.randomUUID();
        let n=canvases.size+1;
        const names=new Set([...canvases.values()].map(c=>c.name.toLowerCase()));
        while (names.has('canvas '+n)) n++;
        if (!save(ws,{type:'create',canvas:id,name:'Canvas '+n})) return;
        broadcast(catalog());
        openCanvas(ws,canvases.get(id));
    } else if (m.type==='switch') {
        if (!target || target.archived) return fail('This canvas is no longer open.');
        openCanvas(ws,target);
    } else if (m.type==='rename') {
        if (!target || target!==ws.canvas) return fail('Select this canvas first.');
        const name=typeof m.name==='string' ? m.name.trim().replace(/\s+/g,' ') : '';
        if (!name || name.length>48) return fail('Use a name between 1 and 48 characters.');
        if ([...canvases.values()].some(c=>c!==target && c.name.toLowerCase()===name.toLowerCase()))
            return fail('Another canvas already has that name.');
        if (save(ws,{type:'rename',canvas:target.id,name})) {
            broadcast(catalog());
            send(ws,{type:'renamed'});
            admission.report();
        }
        return;
    } else {
        const archived=m.type==='archive';
        if (!target || target.archived===archived) return fail('Canvas list changed. Please try again.');
        const fallback=[...canvases.values()].find(c=>c!==target && !c.archived);
        if (archived && (!fallback || target!==ws.canvas)) return fail('Keep at least one canvas open.');
        const viewers=[...wss.clients].filter(p=>p.canvas===target);
        if (archived && viewers.some(p=>p.op || !p.hasTabs))
            return fail('Wait for drawing to finish and refresh any older DuoPaint tabs.');
        if (!save(ws,{type:'archive',canvas:target.id,archived})) return;
        broadcast(catalog());
        if (archived) for (const p of viewers) openCanvas(p,fallback);
        else openCanvas(ws,target);
    }
    presence();
}
const coord = n => Number.isFinite(n) && Math.abs(n)<=1000000;
// A chisel sample extends the regular x, y, pressure triple with angle and aspect ratio.
const point = p => Array.isArray(p) && (p.length===3 ||
    (p.length===5 && Math.abs(p[3])<=Math.PI+0.001 && p[4]>=0.1 && p[4]<=1)) &&
    p.every(coord) && p[2]>=0 && p[2]<=1;
const color = c => typeof c==='string' && /^#[\da-f]{6}$/i.test(c);
const token = s => typeof s==='string' && /^[a-f0-9]{32}$/.test(s);
const shape = tool => ['line','rect','ellipse'].includes(tool);
function enter(ws,m) {
    ws.owner=m.owner;
    ws.hasTabs=m.tabs===true;
    // On first use, adopt the existing desktop preference. Later host tabs
    // receive the current theme without replacing it with a stale preference.
    if (ws.local && !validTheme(roomTheme) && validTheme(m.theme)) setRoomTheme(ws,m.theme);
    else send(ws,{type:'theme',value:validTheme(roomTheme)?roomTheme:'day'});
    const requested=canvases.get(m.canvas);
    const desktop=[...wss.clients].find(p=>p.local && p.device!=='AI' && p.canvas);
    const first=[...canvases.values()].find(c=>!c.archived);
    const initial=requested && !requested.archived ? requested : (ws.hasTabs && desktop?.canvas) || first;
    send(ws,catalog());
    openCanvas(ws,initial);
    presence();
}
// A subscription sends only the visible board rectangle. Canvas contents still
// travel through the normal, approved tab-switch and drawing paths.
function follow(ws,target) {
    const online=new Map([...wss.clients].filter(p=>p.owner && p.readyState===1).map(p=>[p.id,p]));
    const leader=online.get(target);
    let message;
    if (target!==null && !leader?.hasView) message='This view is unavailable. Refresh both devices.';
    for (let p=leader;p;p=online.get(p.following)) {
        if (p===ws) { message='You cannot follow someone following you.'; break; }
    }
    if (!message) ws.following=leader?.id || null;
    send(ws,{type:'following',target:ws.following || null,message});
    if (!message && leader?.view) send(ws,leader.view);
}
function updateView(ws,m) {
    if (!ws.hasView || !coord(m.x) || !coord(m.y) ||
        ![m.w,m.h].every(n=>Number.isFinite(n) && n>0 && n<=1000000)) return;
    ws.view={type:'view',peer:ws.id,canvas:ws.canvas.id,x:m.x,y:m.y,w:m.w,h:m.h};
    for (const p of wss.clients) if (p.owner && p.following===ws.id) send(p,ws.view);
}
function editObjects(ws,m) {
    const {targets,type,id}=m;
    const reject=()=>send(ws,{type:'error',message:'Selection changed. Select the objects again.'});
    if (!Array.isArray(targets) || !targets.length || targets.length>5000 || !targets.every(token)) return reject();
    const selected=new Set(targets);
    const all=visibleOperations(ws.canvas.board).filter(isComponent);
    const marks=all.filter(o=>selected.has(o.id));
    if (marks.length!==targets.length) return reject();
    // Never split a group if a second participant regrouped during the drag.
    const units=new Set(marks.map(o=>o.group || o.id));
    if (all.some(o=>o.group && units.has(o.group) && !selected.has(o.id))) return reject();
    const op={id,owner:ws.owner,tool:type,targets};
    if (type==='move') {
        const {dx,dy}=m;
        if (!coord(dx) || !coord(dy) || (!dx && !dy)) return reject();
        const {x,y,w,h}=bounds(marks);
        if (![x+dx,y+dy,x+w+dx,y+h+dy].every(coord)) return reject();
        op.dx=dx; op.dy=dy;
    } else if (type==='group' ? units.size<2 : units.size!==1 || !marks[0].group) return reject();
    commit(ws,{type:'add',op});
}
function receive(ws,m) {
    if (ws.blocked || ws.waiting) return;
    if (!ws.owner) {
        if (m.type!=='join' || !token(m.owner)) return ws.close();
        ws.device=ws.local && m.device==='AI' ? 'AI' :
            ['iPad','Tablet','Desktop','Mac','Phone'].includes(m.device) ? m.device : 'Guest';
        ws.hasView=m.view===true && m.tabs===true;
        ws.hasSelection=m.selection===true;
        ws.hasObjects=m.objects===true && m.tabs===true;
        return admission.join(ws,m);
    }
    if (m.type==='admission') return admission.decide(ws,m);
    if (m.type==='pencil' && !ws.local && ws.device==='iPad') {
        ws.pencil=token(m.id) ? m.id : null;
        return;
    }
    if (m.type==='theme') return setRoomTheme(ws,m.value);
    if (m.type==='capture') return capture.subscribe(ws,m.enabled===true);
    if (m.type==='follow' && ws.hasView) return follow(ws,m.target);
    if (ws.hasTabs && ['switch','create','rename','archive','restore'].includes(m.type)) return manage(ws,m);
    // A concurrent archive may have moved this client before its last packets arrived.
    if (ws.hasTabs && m.canvas!==ws.canvas.id) return;
    if (m.type==='view') return updateView(ws,m);
    const {board,redo,ids}=ws.canvas;
    const validID=id=>token(id) && !ids.has(id);
    if (ws.hasObjects && ['move','group','ungroup'].includes(m.type) && validID(m.id))
        return editObjects(ws,m);
    if (m.type==='cursor' && (m.p===null || point(m.p)) && color(m.color))
        return broadcast({type:'cursor',peer:ws.id,p:m.p,color:m.color},ws);
    if (m.type==='cancel') return cancel(ws);
    if (m.type==='start' && validID(m.id) && point(m.p) && color(m.color) &&
        (shape(m.tool) || ['brush','eraser'].includes(m.tool)) && Number.isFinite(m.size) && m.size>=1 && m.size<=128) {
        cancel(ws);
        ws.op={id:m.id,owner:ws.owner,tool:m.tool,color:m.color,size:m.size,points:[m.p]};
        if ((m.tool==='rect' || m.tool==='ellipse') && color(m.fill)) {
            ws.op.fill=m.fill;
            ws.op.outline=m.outline!==false;
        }
        return broadcast({type:'start',peer:ws.id,op:ws.op},ws);
    }
    if (m.type==='points' && ws.op && Array.isArray(m.points) && m.points.length && m.points.length<=512 &&
        m.points.every(p=>point(p) && p.length===ws.op.points[0].length)) {
        if (shape(ws.op.tool)) ws.op.points[1]=m.points.at(-1);
        else ws.op.points.push(...m.points);
        if (ws.op.points.length>100000) return cancel(ws);
        return broadcast({type:'points',peer:ws.id,points:m.points},ws);
    }
    if (m.type==='end' && ws.op) {
        const op=ws.op;
        ws.op=null;
        if (!validID(op.id)) return ws.close();
        return commit(ws,{type:'add',op});
    }
    if (m.type==='undo' || m.type==='redo') {
        const hidden=m.type==='undo';
        const op=hidden ? board.findLast(op=>op.owner===ws.owner && !op.hidden) : redo.get(ws.owner)?.at(-1);
        if (op) commit(ws,{type:'toggle',id:op.id,hidden});
    }
    if (m.type==='clear' && validID(m.id))
        return commit(ws,{type:'add',op:{id:m.id,owner:ws.owner,tool:'clear'}});
    if (m.type==='eraseArea' && validID(m.id) && [m.x,m.y,m.w,m.h].every(coord) && m.w>0 && m.h>0)
        return commit(ws,{type:'add',op:{id:m.id,owner:ws.owner,tool:'eraseArea',x:m.x,y:m.y,w:m.w,h:m.h}});
    if (m.type==='image' && validID(m.id) && [m.x,m.y,m.w,m.h].every(coord) && m.w>0 && m.h>0 &&
        typeof m.src==='string' && /^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(m.src)) {
        const header=Buffer.from(m.src.slice(22,62),'base64');
        if (header.length<24 || header.toString('ascii',1,4)!=='PNG' || header.readUInt32BE(16)>4096 || header.readUInt32BE(20)>4096) return ws.close();
        commit(ws,{type:'add',op:{id:m.id,owner:ws.owner,tool:'image',src:m.src,x:m.x,y:m.y,w:m.w,h:m.h}});
    }
}
wss.on('connection', (ws,local) => {
    ws.local=local;
    ws.id=crypto.randomBytes(6).toString('hex');
    ws.alive=true;
    ws.on('pong',()=>ws.alive=true);
    ws.on('error',()=>ws.terminate());
    ws.on('message',raw=>{
        try { receive(ws,JSON.parse(raw.toString())); } catch { ws.close(1008); }
    });
    ws.on('close',()=>{capture.subscribe(ws,false); cancel(ws); presence();});
});
setInterval(()=>{
    for (const p of wss.clients) {
        if (!p.alive || (!p.owner && !p.waiting)) p.terminate();
        else { p.alive=false; p.ping(); }
    }
},15000).unref();
serve(loopback);
if (lan) serve(lan.address);
