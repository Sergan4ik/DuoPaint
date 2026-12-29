'use strict';
const $ = id => document.getElementById(id);
const paper=$('paper'), ctx=paper.getContext('2d'), cache=document.createElement('canvas'), base=cache.getContext('2d');
const host=['127.0.0.1','localhost'].includes(location.hostname);
const ipad=/iPad/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
const android=/Android/i.test(navigator.userAgent);
const mac=!ipad && /^Mac/.test(navigator.platform);
const device=ipad ? 'iPad' : mac ? 'Mac' : navigator.maxTouchPoints ? (Math.min(innerWidth,innerHeight)<600 ? 'Phone' : 'Tablet') : 'Desktop';
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
const owner=localStorage.owner || (localStorage.owner=uid());
const icon=name=>'<svg aria-hidden="true"><use href="#'+name+'"/></svg>';
function applyTheme(night) {
    document.documentElement.classList.toggle('night',night);
    $('theme').setAttribute('aria-pressed',String(night));
    $('theme').title=(night?'Switch to day theme':'Switch to night theme')+' (N)';
    $('theme').innerHTML=icon(night?'sun':'moon');
}
let hostTheme=localStorage.theme==='night'?'night':'day';
let pendingTheme=null;
const matchHost=$('matchHost');
$('themePreference').hidden=host;
matchHost.checked=host || localStorage.matchHost!=='off';
function displayTheme(value) {
    localStorage.theme=value;
    applyTheme(value==='night');
}
matchHost.onchange=()=>{
    localStorage.matchHost=matchHost.checked?'on':'off';
    if (matchHost.checked) displayTheme(hostTheme);
};
applyTheme(hostTheme==='night');
$('theme').onclick=()=>{
    const value=document.documentElement.classList.contains('night')?'day':'night';
    displayTheme(value);
    if (host) {
        hostTheme=value;
        if (socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify({type:'theme',value}));
        else pendingTheme=value;
    } else {
        matchHost.checked=value===hostTheme;
        matchHost.onchange();
        toast(matchHost.checked?'Matching host theme':'Local theme · sync in Participants');
    }
};
for (const el of document.querySelectorAll('[data-icon]')) {
    if (mac || ipad) el.title=el.title.replace('Ctrl+V / ⌘V','⌘V').replace('Ctrl+Shift+','⇧⌘').replace('Ctrl+','⌘');
    el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon));
    el.setAttribute('aria-label',el.title);
}
let timeout;
function toast(message) {
    clearTimeout(timeout);
    $('toast').textContent=message;
    $('toast').hidden=false;
    timeout=setTimeout(()=>$('toast').hidden=true,3200);
}
let socket,ready=false,firstLoad=true,key,link,people=[],retry;
const ops=[], previews=new Map(), cursors=new Map(), images=new Map();
let visibleCache=null;
let canvasID=null, peerID, tabs=[], switching=false;
const views=new Map();
const tabDialog=$('tabDialog');
function currentTab() { return tabs.find(t=>t.id===canvasID); }
function send(message) {
    if (ready && !switching && socket.readyState===1) socket.send(JSON.stringify({...message,canvas:canvasID}));
}
function requestTab(type,target=canvasID,name) {
    if (!ready || switching || socket.readyState!==1) return toast('Wait for the connection to return');
    if (active || moving || draft) return toast('Finish the current stroke first');
    if (type!=='rename' && marquee.isFloating()) return toast('Place the image or cancel it before switching canvases');
    if (type!=='rename') stopFollowing();
    $('tabError').hidden=true;
    send({type,target,name});
    if (type!=='rename') switching=true;
}
function showManager() {
    if (!currentTab() || !ready || switching) return;
    $('tabName').value=currentTab().name;
    $('tabError').hidden=true;
    tabDialog.showModal();
}
function paintTabs(reveal=false) {
    const list=$('tabs');
    const scroll=list.scrollLeft;
    // Keep the selected tab visible when new presence dots change the row width.
    // Preserve a deliberate scroll to other tabs.
    const previous=list.querySelector('.active')?.getBoundingClientRect();
    const bounds=list.getBoundingClientRect();
    const wasVisible=previous && previous.left>=bounds.left-1 && previous.right<=bounds.right+1;
    list.replaceChildren();
    for (const t of tabs.filter(t=>!t.archived)) {
        const selected=t.id===canvasID;
        const visitors=people.filter(p=>p.canvas===t.id && p.id!==peerID);
        const button=document.createElement('button');
        button.setAttribute('role','tab');
        button.setAttribute('aria-selected',selected);
        button.classList.toggle('active',selected);
        button.classList.toggle('occupied',!!visitors.length);
        button.title=t.name+(visitors.length?' · '+visitors.map(p=>p.device).join(', '):'');
        const label=document.createElement('span');
        label.textContent=t.name;
        button.append(label);
        button.onclick=()=>selected ? showManager() : requestTab('switch',t.id);
        list.append(button);
    }
    list.scrollLeft=scroll;
    if (reveal || wasVisible) revealCurrentTab();
    if (currentTab()) document.title=currentTab().name+' · DuoPaint';
}
function revealCurrentTab() {
    const list=$('tabs'), tab=list.querySelector('.active');
    if (!tab) return;
    const row=list.getBoundingClientRect(), selected=tab.getBoundingClientRect();
    if (selected.right>row.right) list.scrollLeft+=Math.ceil(selected.right-row.right);
    else if (selected.left<row.left) list.scrollLeft-=Math.ceil(row.left-selected.left);
}
new ResizeObserver(revealCurrentTab).observe($('tabs'));
document.fonts.ready.then(revealCurrentTab);
function updateManager() {
    const archived=tabs.filter(t=>t.archived);
    $('archiveTab').disabled=tabs.length-archived.length<=1;
    $('archiveNote').textContent=$('archiveTab').disabled ? 'Keep at least one canvas open.' :
        'Closes this tab for everyone. Its drawing and history can be restored here.';
    const list=$('archiveList');
    list.replaceChildren();
    if (!archived.length) return;
    const heading=document.createElement('h3');
    heading.textContent='Archived · tap to restore';
    list.append(heading);
    for (const t of archived) {
        const btn=document.createElement('button');
        btn.title='Restore '+t.name;
        btn.innerHTML='<span></span>'+icon('archive-restore');
        btn.firstChild.textContent=t.name;
        btn.onclick=()=>requestTab('restore',t.id);
        list.append(btn);
    }
}
$('addTab').onclick=()=>requestTab('create');
$('manageTabs').onclick=showManager;
$('dismissTabs').onclick=()=>tabDialog.close();
$('archiveTab').onclick=()=>requestTab('archive');
$('renameForm').onsubmit=e=>{
    e.preventDefault();
    requestTab('rename',canvasID,$('tabName').value);
};
$('tabs').onwheel=e=>{
    if (Math.abs(e.deltaX)<Math.abs(e.deltaY)) {
        e.preventDefault();
        $('tabs').scrollLeft+=e.deltaY;
    }
};
function changeCanvas(id) {
    marquee.clear();
    objects.clear();
    if (canvasID) views.set(canvasID,{cx,cy,zoom});
    if (canvasID && currentTab()?.archived) toast('Canvas archived · switched to another tab');
    ready=false;
    cancelDraft(); moving=null; gesture=null; touches.clear();
    $('nib').hidden=true;
    tabDialog.close(); dialog.close(); pasteDialog.close();
    ops.length=0; images.clear(); previews.clear(); cursors.clear(); pending.clear();
    visibleCache=null;
    $('undo').disabled=$('redo').disabled=true;
    canvasID=sessionStorage.canvasID=id;
    firstLoad=!views.has(id);
    ({cx,cy,zoom}=views.get(id) || {cx:0,cy:0,zoom:1});
    frame(true);
    paintTabs(true);
}
let denied=false, following=null, leaderView=null, sentView=null;
function follow(target) {
    if (socket?.readyState!==1 || denied) return;
    socket.send(JSON.stringify({type:'follow',target}));
    if (!target) {
        following=leaderView=null;
        participation.receive({type:'following',target:null});
    }
}
function stopFollowing() {
    if (following) follow(null);
}
const participation=participantControls({host,send,follow,retry:()=>{denied=false; connect();}});
const imageHistory=createImageHistory();
const compact=matchMedia('(max-width: 760px), (max-width: 960px) and (max-height: 540px)');
const more=$('moreTools'), extra=$('extraTools'), focusButton=$('focusMode');
function setTools(open) {
    more.setAttribute('aria-expanded',String(open));
    extra.inert=compact.matches && !open;
}
function setFocusMode(hide) {
    setTools(false);
    if (hide) {
        $('hidePeople').click();
        $('invite').hidden=true;
    }
    document.body.classList.toggle('canvasOnly',hide);
    for (const el of document.querySelectorAll('header,nav,.palette,.zoom,#openImages,#imagePanel,#objectActions'))
        el.inert=hide;
    focusButton.setAttribute('aria-pressed',String(hide));
    focusButton.title=hide?'Show controls (V)':'Hide controls (V)';
    focusButton.setAttribute('aria-label',focusButton.title);
    focusButton.innerHTML=icon(hide?'minimize':'maximize');
    frame();
}
focusButton.onclick=()=>setFocusMode(!document.body.classList.contains('canvasOnly'));
more.onclick=()=>{
    const open=extra.inert;
    if (open) {
        $('hidePeople').click();
        $('invite').hidden=true;
        if (!$('imagePanel').hidden) $('hideImages').click();
    }
    setTools(open);
};
extra.addEventListener('click',e=>{
    if (!compact.matches || !e.target.closest('button')) return;
    setTools(false);
    if (!e.detail) more.focus();
});
document.addEventListener('pointerdown',e=>{
    if (!compact.matches || extra.inert || more.contains(e.target) || extra.contains(e.target)) return;
    setTools(false);
    // Dismiss a floating menu without leaving a dot in the drawing.
    if (e.target===paper) e.stopPropagation();
},true);
function adaptWorkspace() {
    setTools(false);
    if (compact.matches && !$('imagePanel').hidden) imageHistory.collapse(true);
    revealCurrentTab();
}
compact.addEventListener('change',adaptWorkspace);
setTools(false);
async function init() {
    if (host) {
        const pair=await (await fetch('/pair')).json();
        key=pair.key;
        link=pair.link;
        $('pair').hidden=false;
        if (link) {
            $('qr').src=pair.qr;
            $('address').textContent=new URL(link).host;
            if (!localStorage.paired) $('invite').hidden=false;
        }
    }
    connect();
}
$('pair').onclick=()=>{
    if (!link) return toast('No LAN found. Connect to Wi-Fi and restart the server.');
    $('invite').hidden=!$('invite').hidden;
};
$('close').onclick=()=>$('invite').hidden=true;
$('copy').onclick=async()=>{
    try { await navigator.clipboard.writeText(link); toast('Invite link copied'); }
    catch { prompt('Copy this link',link); }
};
function connect() {
    clearTimeout(retry);
    const ws=socket=new WebSocket('ws://'+location.host+'/live',host?'paint-'+key:'paint-request');
    ws.onopen=()=>{
        ws.send(JSON.stringify({type:'join',owner,device,tabs:true,view:true,selection:true,objects:true,canvas:sessionStorage.canvasID,
            theme:host ? hostTheme : undefined,pass:host ? undefined : localStorage.duoPass}));
        if (host && pendingTheme) {
            ws.send(JSON.stringify({type:'theme',value:pendingTheme}));
            pendingTheme=null;
        }
    };
    ws.onmessage=e=>{ if (socket===ws) receive(JSON.parse(e.data)); };
    ws.onclose=()=>{
        if (ws!==socket || denied) return;
        participation.receive({type:'offline'});
        imageHistory.offline();
        following=leaderView=sentView=null;
        ready=false;
        switching=false;
        $('addTab').disabled=$('manageTabs').disabled=true;
        $('status').classList.remove('online');
        $('status').textContent='Reconnecting';
        $('undo').disabled=$('redo').disabled=true;
        cancelDraft(); previews.clear(); cursors.clear(); pending.clear();
        frame();
        retry=setTimeout(connect,1600);
    };
}
document.addEventListener('visibilitychange',()=>{
    if (document.visibilityState==='visible' && !denied && socket?.readyState>1) connect();
    syncPencil();
});
// Use a separate revocable URL, never the device's approval credential.
function syncPencil() {
    if (!ipad || host) return;
    const id=localStorage.getItem('pencilUndo');
    $('pencilSetup').hidden=false;
    $('disablePencil').hidden=!id;
    $('pencilURL').hidden=true;
    $('pencilURL').value='';
    send({type:'pencil',id:document.hidden ? null : id});
}
window.addEventListener('storage',e=>{
    if (e.key==='pencilUndo' || e.key===null) syncPencil();
});
$('disablePencil').onclick=()=>{
    localStorage.removeItem('pencilUndo');
    syncPencil();
    toast('Pencil shortcut disabled');
};
$('copyPencil').onclick=()=>{
    if (!localStorage.pencilUndo) localStorage.pencilUndo=uid();
    syncPencil();
    // LAN HTTP usually lacks navigator.clipboard. Keep the URL selectable
    // for manual copying when Safari also refuses the legacy copy command.
    const input=$('pencilURL');
    input.value=location.origin+'/pencil/undo/'+localStorage.pencilUndo;
    input.hidden=false;
    input.focus();
    input.select();
    input.setSelectionRange(0,input.value.length);
    let copied=false;
    try { copied=document.execCommand('copy'); } catch { /* Leave the URL selected. */ }
    if (copied) {
        input.value='';
        input.hidden=true;
        toast('Shortcut URL copied');
    } else toast('Touch and hold the URL to copy it');
};
function load(op) {
    ops.push(op);
    visibleCache=null;
    if (op.tool==='image') {
        const img=new Image();
        images.set(op.id,img);
        img.onload=()=>frame(true);
        img.onerror=()=>toast('Image could not be decoded');
        img.src=op.src;
        delete op.src;
    }
}
function receive(m) {
    participation.receive(m);
    switch(m.type) {
        case 'approved':
            localStorage.removeItem('pencilUndo');
            break;
        case 'pencilUndo':
            if (!localStorage.pencilUndo || document.hidden || !ready || switching || m.canvas!==canvasID ||
                dialog.open || tabDialog.open || pasteDialog.open) break;
            if (active) cancelDraft();
            else undo();
            break;
        case 'theme':
            hostTheme=m.value;
            if (host || matchHost.checked) displayTheme(m.value);
            break;
        case 'themeWarning': toast(m.message); break;
        case 'clipImage': imageHistory.capture(m.src); break;
        case 'captureStatus': imageHistory.status(m.status); break;
        case 'captureSkipped': toast('Could not capture that image. Try pasting it directly.'); break;
        case 'following':
            if (following!==m.target) leaderView=null;
            following=m.target;
            if (m.message) toast(m.message);
            break;
        case 'view':
            if (m.peer===following) { leaderView=m; frame(); }
            break;
        case 'denied':
            localStorage.removeItem('pencilUndo');
            marquee.forget();
            imageHistory.clear();
            following=leaderView=sentView=null;
            denied=true; ready=false; switching=false;
            changeCanvas('main');
            tabs=[]; people=[]; paintTabs(); updateManager();
            document.title='DuoPaint';
            break;
        case 'tabs':
            tabs=m.tabs;
            paintTabs(); updateManager(); break;
        case 'renamed':
            tabDialog.close(); paintTabs(true); break;
        case 'reset':
            sentView=null;
            peerID=m.id; changeCanvas(m.canvas); break;
        case 'load': load(m.op); break;
        case 'ready': {
            ready=true; switching=false;
            syncPencil();
            imageHistory.connect();
            $('addTab').disabled=$('manageTabs').disabled=false;
            if (!following && firstLoad && ops.length) {
                const {x,y,w,h}=bounds(visible());
                if (Math.max(Math.abs(x),Math.abs(x+w))>innerWidth/2-85 ||
                    Math.max(Math.abs(y),Math.abs(y+h))>innerHeight/2-85) $('fit').click();
            }
            firstLoad=false; frame(true); break;
        }
        case 'people':
            people=m.people;
            $('status').textContent=people.length+' online';
            $('status').dataset.count=people.length;
            $('status').classList.add('online');
            if (people.length>1) { $('invite').hidden=true; localStorage.paired='yes'; }
            for (const id of cursors.keys()) if (!people.some(p=>p.id===id && p.canvas===canvasID)) cursors.delete(id);
            paintTabs();
            frame(); break;
        case 'cursor':
            if (m.p) cursors.set(m.peer,{...m,time:performance.now()}); else cursors.delete(m.peer);
            frame(); break;
        case 'history': $('undo').disabled=!m.undo; $('redo').disabled=!m.redo; break;
        case 'start': previews.set(m.peer,m.op); frame(); break;
        case 'points': {
            const op=previews.get(m.peer);
            if (op) append(op,m.points);
            frame(); break;
        }
        case 'cancel': previews.delete(m.peer); frame(); break;
        case 'add':
            if (m.op.tool==='clear') marquee.clear();
            previews.delete(m.peer); pending.delete(m.op.id);
            load(m.op);
            if (m.op.tool==='clear' || m.op.targets) {
                objects.sync(m.op);
                frame(true);
            } else {
                if (!dirty) draw(base,m.op);
                frame();
            }
            break;
        case 'toggle': {
            const op=ops.find(o=>o.id===m.id);
            if (op) op.hidden=m.hidden;
            visibleCache=null;
            objects.sync();
            frame(true); break;
        }
        case 'error':
        case 'tabError':
            switching=false;
            objects.cancel();
            if (m.type==='error') pending.clear();
            if (tabDialog.open) {
                $('tabError').textContent=m.message;
                $('tabError').hidden=false;
            } else toast(m.message);
            frame(); break;
    }
}
setInterval(()=>{
    for (const [id,c] of cursors) if (performance.now()-c.time>4500) { cursors.delete(id); frame(); }
},1000);

// Share the visible rectangle in board coordinates, independent of pixel density.
let cx=0,cy=0,zoom=1,dpr=1,dirty=true,scheduled=false;
const pending=new Map();
let draft=null,queue=[];
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const world=(x,y)=>[(x-innerWidth/2)/zoom+cx,(y-innerHeight/2)/zoom+cy];
function resize() {
    revealCurrentTab();
    dpr=Math.min(devicePixelRatio,2,Math.sqrt(10000000/(innerWidth*innerHeight)));
    paper.width=cache.width=Math.round(innerWidth*dpr);
    paper.height=cache.height=Math.round(innerHeight*dpr);
    frame(true);
}
function append(op,points) {
    if (op.tool==='brush' || op.tool==='eraser') op.points.push(...points);
    else op.points[1]=points.at(-1);
}
function draw(c,op) { drawOperation(c,op,images); }
// Reuse transformed points while panning, zooming and probing a selection.
function visible() { return visibleCache ??= visibleOperations(ops); }
function transform(c) {
    c.setTransform(dpr*zoom,0,0,dpr*zoom,dpr*(innerWidth/2-cx*zoom),dpr*(innerHeight/2-cy*zoom));
}
function frame(rebuild=false) {
    dirty ||= rebuild;
    if (!scheduled) requestAnimationFrame(render);
    scheduled=true;
}
function syncView() {
    if (!ready || switching) return;
    // Keep a stable coordinate system until the local stroke is complete.
    if (leaderView && !active && !moving && !gesture && !draft) {
        const {canvas,x,y,w,h}=leaderView;
        if (canvas!==canvasID) {
            if (!pending.size && tabs.some(t=>t.id===canvas && !t.archived)) {
                send({type:'switch',target:canvas});
                switching=true;
            }
            return;
        }
        const scale=clamp(Math.min(innerWidth/w,innerHeight/h),.05,12);
        if (cx!==x || cy!==y || zoom!==scale) {
            cx=x; cy=y; zoom=scale; dirty=true;
        }
    }
    if (!dirty) return;
    const w=innerWidth/zoom,h=innerHeight/zoom;
    if (!w || !h || (sentView && cx===sentView.x && cy===sentView.y &&
        w===sentView.w && h===sentView.h)) return;
    sentView={type:'view',x:cx,y:cy,w,h};
    send(sentView);
}
function render() {
    scheduled=false;
    syncView();
    if (queue.length) {
        while (queue.length) send({type:'points',points:queue.splice(0,512)});
    }
    if (dirty) {
        base.resetTransform(); base.clearRect(0,0,cache.width,cache.height);
        transform(base);
        for (const op of visible()) if (!objects.lifted(op.id)) draw(base,op);
        dirty=false;
        let spacing=24*zoom;
        while (spacing<16) spacing*=2;
        while (spacing>32) spacing/=2;
        paper.style.backgroundSize=spacing+'px '+spacing+'px';
        paper.style.backgroundPosition=(innerWidth/2-cx*zoom-spacing/2)+'px '+(innerHeight/2-cy*zoom-spacing/2)+'px';
        $('percent').textContent=Math.round(zoom*100)+'%';
    }
    ctx.resetTransform(); ctx.clearRect(0,0,paper.width,paper.height);
    ctx.drawImage(cache,0,0);
    transform(ctx);
    for (const op of previews.values()) draw(ctx,op);
    for (const op of pending.values()) draw(ctx,op);
    if (draft) draw(ctx,draft);
    if (tool==='objects') objects.render(ctx);
    marquee.render(ctx);
    $('peers').replaceChildren();
    for (const [id,c] of cursors) {
        const el=document.createElement('div');
        el.className='peer'; el.style.color=c.color;
        el.style.transform='translate('+((c.p[0]-cx)*zoom+innerWidth/2-3)+'px,'+((c.p[1]-cy)*zoom+innerHeight/2-3)+'px)';
        el.innerHTML=icon('mouse-pointer-2')+'<b></b>';
        el.lastChild.textContent=people.find(p=>p.id===id)?.device || 'Guest';
        $('peers').append(el);
    }
}
function zoomAt(z,x=innerWidth/2,y=innerHeight/2) {
    stopFollowing();
    const [wx,wy]=world(x,y);
    zoom=clamp(z,.05,12);
    cx=wx-(x-innerWidth/2)/zoom; cy=wy-(y-innerHeight/2)/zoom;
    frame(true);
}
$('fit').onclick=()=>{
    stopFollowing();
    const list=visible();
    if (!list.length) { cx=cy=0; zoom=1; }
    else {
        const {x,y,w,h}=bounds(list);
        cx=x+w/2; cy=y+h/2;
        zoom=clamp(Math.min((innerWidth-190)/w,(innerHeight-200)/h),.05,3);
    }
    frame(true);
};
$('percent').onclick=()=>zoomAt(1);
$('out').onclick=()=>zoomAt(zoom/1.25);
$('in').onclick=()=>zoomAt(zoom*1.25);
let pinch=null;
paper.addEventListener('wheel',e=>{
    e.preventDefault();
    if (pinch || active || moving) return;
    if (mac && !e.ctrlKey && !e.metaKey && !e.altKey) {
        stopFollowing();
        const unit=e.deltaMode===1 ? 16 : e.deltaMode===2 ? innerHeight : 1;
        cx+=e.deltaX*unit/zoom; cy+=e.deltaY*unit/zoom;
        frame(true);
    } else {
        zoomAt(zoom*Math.exp(-e.deltaY*(mac && e.ctrlKey ? .009 : .002)),e.clientX,e.clientY);
    }
},{passive:false});
// Safari reports trackpad magnification as a cumulative scale from gesturestart.
// Chromium exposes the same gesture as a Ctrl-wheel event instead.
if (mac) {
    paper.addEventListener('gesturestart',e=>{
        e.preventDefault();
        if (active || moving) return;
        pinch={zoom,x:e.clientX??innerWidth/2,y:e.clientY??innerHeight/2};
    },{passive:false});
    paper.addEventListener('gesturechange',e=>{
        e.preventDefault();
        if (pinch && Number.isFinite(e.scale) && e.scale>0) zoomAt(pinch.zoom*e.scale,pinch.x,pinch.y);
    },{passive:false});
    document.addEventListener('gestureend',()=>{pinch=null;});
}
window.onresize=resize;


let tool='brush', color='#202838', space=false, penOnly=localStorage.penOnly==='true';
const swatches=['#202838','#ffffff','#f04c54','#ff8838','#ffca32','#21b77d','#329efd','#365cff','#9257e9','#ee64ac'];
const sizes={brush:6,chisel:26,eraser:32,line:5,rect:5,ellipse:5};
const size=$('size');
let shapeMode='outline';
const closedShape=kind=>kind==='rect'||kind==='ellipse';
function updateShapeOptions() {
    const options=$('shapeOptions');
    options.hidden=!closedShape(tool);
    if (options.hidden) return;
    options.classList.toggle('rounded',tool==='ellipse');
    options.style.setProperty('--stroke-color',color);
    options.style.setProperty('--fill-color',$('shapeColor').value);
    $('fillSwatch').hidden=shapeMode!=='both';
    for (const button of options.querySelectorAll('button')) {
        const selected=shapeMode===button.dataset.mode;
        button.classList.toggle('active',selected);
        button.setAttribute('aria-pressed',String(selected));
    }
}
for (const button of $('shapeOptions').querySelectorAll('button')) {
    button.onclick=()=>{ shapeMode=button.dataset.mode; updateShapeOptions(); };
}
$('shapeColor').oninput=updateShapeOptions;
function updateSize() {
    $('sample').style.setProperty('--diameter',clamp(+size.value,3,23)+'px');
    $('sample').style.color=tool==='eraser'?'#9ca5b5':color;
    size.style.setProperty('--pos',(size.value-1)/79*100+'%');
    document.querySelector('output').value=size.value+' px';
}
size.oninput=()=>{ sizes[sizes[tool]?tool:'brush']=+size.value; updateSize(); };
function select(next) {
    if (tool==='objects' && next!==tool) {
        if (active?.action==='objects') cancelDraft();
        objects.clear();
    }
    if (tool==='select' && next!==tool) {
        if (marquee.isFloating()) return toast('Choose Place to keep the image or × to cancel');
        if (active?.action==='select') cancelDraft();
        marquee.clear();
    }
    $('nib').hidden=true;
    tool=next;
    $('objectActions').hidden=tool!=='objects';
    document.querySelector('.palette').hidden=tool==='objects';
    for (const btn of document.querySelectorAll('[data-tool]')) {
        const active=btn.dataset.tool===tool;
        btn.classList.toggle('active',active);
        btn.setAttribute('aria-pressed',active);
    }
    const secondary=extra.querySelector('.active');
    more.classList.toggle('active',!!secondary);
    more.innerHTML=icon(secondary?.dataset.icon || 'ellipsis');
    more.title=secondary?'More tools · '+secondary.textContent:'More tools';
    more.setAttribute('aria-label',more.title);
    more.classList.toggle('diagonal',tool==='line');
    paper.style.cursor=tool==='pan' || space ? 'grab':marquee.isFloating()?'move':tool==='objects'?'default':'crosshair';
    size.value=sizes[tool]||sizes.brush;
    updateShapeOptions();
    updateSize();
}
for (const btn of document.querySelectorAll('[data-tool]')) btn.onclick=()=>select(btn.dataset.tool);
function choose(value) {
    color=value;
    $('picker').value=value;
    $('custom').style.setProperty('--paint',color);
    if (['eraser','pick','pan'].includes(tool)) select('brush');
    for (const el of $('colors').children) {
        el.classList.toggle('chosen',el.title===color);
        el.setAttribute('aria-pressed',String(el.title===color));
    }
    if (compact.matches) $('colors').querySelector('.chosen')?.scrollIntoView({block:'nearest',inline:'nearest'});
    $('custom').classList.toggle('chosen',!swatches.includes(color));
    updateShapeOptions();
    updateSize();
}
for (const value of swatches) {
    const btn=document.createElement('button');
    btn.title=value; btn.setAttribute('aria-label',value);
    btn.style.setProperty('--swatch',value);
    btn.onclick=()=>choose(value);
    $('colors').append(btn);
}
$('picker').oninput=e=>choose(e.target.value);
$('pen').hidden=!navigator.maxTouchPoints && !('ontouchstart' in window) && !matchMedia('(pointer:coarse)').matches;
function pencilMode(enabled) {
    penOnly=enabled;
    localStorage.penOnly=enabled;
    $('pen').classList.toggle('active',enabled);
    $('pen').setAttribute('aria-pressed',enabled);
}
$('pen').onclick=()=>{
    localStorage.pencilChoice='manual';
    pencilMode(!penOnly);
    toast(penOnly?'Pen draws · two fingers to pan':'Finger drawing enabled');
};
pencilMode(penOnly); choose(color); select(tool);

function sendImage(canvas,x,y,w,h) {
    if (!ready || switching || socket.readyState!==1) return toast('Wait for the connection to return');
    let src=canvas.toDataURL('image/png');
    if (src.length>8*1024*1024) {
        const ratio=Math.sqrt(1400000/(canvas.width*canvas.height));
        const smaller=raster(Math.max(1,Math.floor(canvas.width*ratio)),Math.max(1,Math.floor(canvas.height*ratio)));
        smaller.getContext('2d').drawImage(canvas,0,0,smaller.width,smaller.height);
        src=smaller.toDataURL('image/png');
        smaller.width=0;
    }
    if (!src.startsWith('data:image/png;') || src.length>8*1024*1024) return toast('Image too large. Try a smaller one.');
    send({type:'image',id:uid(),src,x,y,w,h});
    return true;
}
function raster(width,height) {
    const el=document.createElement('canvas');
    el.width=width; el.height=height;
    return el;
}
async function decodeRaster(src) {
    const img=new Image();
    img.src=src;
    await img.decode();
    const k=Math.min(1,2048/Math.max(img.naturalWidth,img.naturalHeight));
    const el=raster(Math.max(1,Math.round(img.naturalWidth*k)),Math.max(1,Math.round(img.naturalHeight*k)));
    el.getContext('2d').drawImage(img,0,0,el.width,el.height);
    return el;
}
async function importImage(file,target=canvasID,asSelection=false,remember=true) {
    if (!file) return;
    if (!ready || switching || target!==canvasID) return toast('Open the destination canvas and try again.');
    if (!file.type.startsWith('image/') || file.type.includes('svg')) return toast('Choose a raster image like PNG or JPEG');
    const src=URL.createObjectURL(file);
    try {
        const el=await decodeRaster(src);
        if (target!==canvasID || switching) return toast('Canvas changed. Import the image again.');
        const availableHeight=asSelection ? Math.max(innerHeight*.35,innerHeight-336) : innerHeight;
        const availableWidth=asSelection ? imageHistory.previewWidth() : innerWidth*.7;
        const k=Math.min(1,availableWidth/(zoom*el.width),Math.min(innerHeight*.65,availableHeight)/(zoom*el.height));
        const w=el.width*k,h=el.height*k;
        if (asSelection) {
            if (remember) imageHistory.remember(el);
            marquee.preview({image:el,w,h},cx-w/2,cy-h/2);
        } else {
            sendImage(el,cx-w/2,cy-h/2,w,h);
            el.width=0;
        }
    } catch {toast('Unable to open this image');}
    finally {URL.revokeObjectURL(src);}
}
let fileRequest;
function chooseImage(asSelection) {
    fileRequest={target:canvasID,asSelection};
    $('file').click();
}
$('image').onclick=()=>chooseImage(false);
$('file').onchange=e=>{
    importImage(e.target.files[0],fileRequest?.target,fileRequest?.asSelection);
    fileRequest=null;
    e.target.value='';
};
const pasteDialog=$('pasteDialog'), pasteBox=$('pasteBox');
const rasterType=type=>type.startsWith('image/') && !type.includes('svg');
const noImage='No image found. Copy a picture or screenshot, then paste again.';
function pasteFeedback(message) {
    if (!pasteDialog.open) return toast(message);
    $('pasteHint').textContent=message;
    $('pasteHint').hidden=false;
}
function manualPaste() {
    $('pasteHint').hidden=true;
    pasteDialog.showModal();
    pasteBox.focus();
}
$('cancelPaste').onclick=()=>pasteDialog.close();
$('chooseImage').onclick=()=>{pasteDialog.close(); chooseImage(true);};
pasteBox.oninput=()=>pasteBox.replaceChildren();
pasteBox.ondrop=e=>{e.preventDefault(); e.stopPropagation();};
// Some editors put an embedded image in HTML instead of a clipboard file.
// Only decode inline raster data. Never load a remote source from copied markup.
function embeddedImage(html,text) {
    let src=text?.trim();
    if (html && !src?.startsWith('data:image/')) {
        const template=document.createElement('template');
        template.innerHTML=html;
        src=template.content.querySelector('img[src^="data:image/"]')?.getAttribute('src');
    }
    const match=/^data:(image\/(?:png|jpe?g|webp|gif|bmp|avif));base64,/i.exec(src);
    if (!match) return null;
    try {
        const bytes=atob(src.slice(match[0].length));
        const data=new Uint8Array(bytes.length);
        for (let i=0;i<bytes.length;i++) data[i]=bytes.charCodeAt(i);
        return new Blob([data],{type:match[1]});
    } catch { return null; }
}
function pasteFile(file,target) {
    if (!file) return pasteFeedback(noImage);
    pasteDialog.close();
    importImage(file,target,true);
}
window.addEventListener('paste',e=>{
    if (tabDialog.open || dialog.open || !ready || switching) return;
    if (!pasteDialog.open && (e.target.isContentEditable || e.target.matches?.('textarea,input[type=text]'))) return;
    e.preventDefault();
    const data=e.clipboardData;
    if (!data) return pasteFeedback(noImage);
    // Read the event synchronously before the browser clears its data store.
    const item=Array.from(data.items || []).find(i=>i.kind==='file' && rasterType(i.type));
    const file=item?.getAsFile() || Array.from(data.files || []).find(f=>rasterType(f.type)) ||
        embeddedImage(data.getData('text/html'),data.getData('text/plain'));
    pasteFile(file,canvasID);
});
$('pasteImage').onclick=async()=>{
    if (!ready || switching) return toast('Wait for the canvas to open.');
    if (!navigator.clipboard?.read || marquee.needsLocalPaste()) return manualPaste();
    const target=canvasID;
    $('pasteImage').disabled=true;
    try {
        const items=await navigator.clipboard.read();
        for (const item of items) {
            const type=item.types.find(rasterType);
            if (type) return pasteFile(await item.getType(type),target);
        }
        for (const item of items) {
            const readText=async type=>item.types.includes(type) ? (await item.getType(type)).text() : '';
            const file=embeddedImage(await readText('text/html'),await readText('text/plain'));
            if (file) return pasteFile(file,target);
        }
        pasteFeedback(noImage);
    } catch {
        if (ready && !switching && target===canvasID && !tabDialog.open && !dialog.open) manualPaste();
    } finally { $('pasteImage').disabled=false; }
};
window.ondragover=e=>e.preventDefault();
window.ondrop=e=>{e.preventDefault(); importImage(e.dataTransfer.files[0]);};
function fillAt(px,py) {
    const list=visible();
    if (!list.length) return toast('Tap inside a closed shape');
    const box=bounds(list);
    // Limit memory on tablets. Paint only the connected region, never the infinite background.
    const scale=Math.min(2,2040/Math.max(box.w,box.h));
    const x=box.x-3/scale,y=box.y-3/scale;
    const w=Math.ceil(box.w*scale)+6,h=Math.ceil(box.h*scale)+6;
    const ix=Math.floor((px-x)*scale),iy=Math.floor((py-y)*scale);
    if (ix<1 || iy<1 || ix>=w-1 || iy>=h-1) return toast('Tap inside a closed shape');
    const el=raster(w,h), c=el.getContext('2d');
    c.setTransform(scale,0,0,scale,-x*scale,-y*scale);
    for (const op of list) draw(c,op);
    const data=c.getImageData(0,0,w,h).data, mask=c.createImageData(w,h);
    const first=iy*w+ix, rgba=data.slice(first*4,first*4+4);
    const rgb=color.slice(1).match(/../g).map(s=>parseInt(s,16));
    const fifo=new Uint32Array(w*h);
    let count=0,left=w,top=h,right=0,bottom=0;
    function visit(n) {
        const off=n*4;
        if (mask.data[off+3]) return;
        for (let j=0;j<4;j++) if (Math.abs(data[off+j]-rgba[j])>25) return;
        mask.data[off]=rgb[0]; mask.data[off+1]=rgb[1]; mask.data[off+2]=rgb[2]; mask.data[off+3]=255;
        fifo[count++]=n;
    }
    visit(first);
    for (let i=0;i<count;i++) {
        const n=fifo[i],u=n%w,v=Math.floor(n/w);
        if (!u || !v || u===w-1 || v===h-1) { el.width=0; return toast('Tap inside a closed shape'); }
        left=Math.min(left,u); top=Math.min(top,v); right=Math.max(right,u); bottom=Math.max(bottom,v);
        visit(n-1);visit(n+1);visit(n-w);visit(n+w);
    }
    el.width=right-left+1; el.height=bottom-top+1;
    c.putImageData(mask,-left,-top);
    sendImage(el,x+left/scale,y+top/scale,el.width/scale,el.height/scale);
    el.width=0;
}
$('export').onclick=()=>{
    if (marquee.isFloating()) return toast('Place the image or cancel it before exporting');
    const title=currentTab()?.name.replace(/[<>:"/\\|?*]/g,'-') || 'Canvas';
    const list=visible();
    if (!list.length) return toast('Draw something first');
    if (list.some(o=>o.tool==='image' && !images.get(o.id)?.naturalWidth)) return toast('Waiting for images to load');
    const {x,y,w,h}=bounds(list);
    const scale=Math.min(2,4096/(Math.max(w,h)+48),Math.sqrt(12000000/((w+48)*(h+48))));
    const el=raster(Math.ceil((w+48)*scale),Math.ceil((h+48)*scale)), c=el.getContext('2d');
    c.setTransform(scale,0,0,scale,(24-x)*scale,(24-y)*scale);
    for (const op of list) draw(c,op);
    c.resetTransform(); c.globalCompositeOperation='destination-over'; c.fillStyle='#fff'; c.fillRect(0,0,el.width,el.height);
    el.toBlob(blob=>{
        el.width=0;
        if (!blob) return toast('Export failed');
        const a=document.createElement('a');
        a.href=URL.createObjectURL(blob); a.download='DuoPaint-'+title+'-'+Date.now()+'.png'; a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    });
};
function undo() {
    if (marquee.isFloating()) marquee.clear();
    else send({type:'undo'});
}
$('undo').onclick=undo;
$('redo').onclick=()=>send({type:'redo'});
const dialog=$('clearDialog');
$('clear').onclick=()=>{ if (visible().length) dialog.showModal(); };
$('keep').onclick=()=>dialog.close();
$('confirm').onclick=()=>{send({type:'clear',id:uid()}); dialog.close();};


// Convert a tentative one-finger stroke into a navigation gesture when another finger lands.
const touches=new Map();
let active=null, gesture=null, moving=null, lastCursor=0, rollReported=false, barrelHover=null;
function penDetected() {
    $('pen').hidden=false;
    if (!localStorage.pencilChoice) {
        localStorage.pencilChoice='auto';
        pencilMode(true);
        toast((ipad?'Pencil':'Pen')+' detected · two fingers to pan');
    }
}
function nibPose(e) {
    const rad=Math.PI/180;
    if (e.pointerType!=='pen') return [-.785,.32];
    const tx=Math.tan(clamp(e.tiltX||0,-89.9,89.9)*rad);
    const ty=Math.tan(clamp(e.tiltY||0,-89.9,89.9)*rad);
    const hasTilt=Math.hypot(tx,ty)>.01;
    const altitude=hasTilt ? Math.atan2(1,Math.hypot(tx,ty)) : (e.altitudeAngle ?? Math.PI/2);
    const direction=hasTilt ? Math.atan2(ty,tx) : (altitude<1.53 && Number.isFinite(e.azimuthAngle) ? e.azimuthAngle : -.785);
    // Zero is also the browser default when barrel roll isn't available.
    if (e.twist>0) rollReported=true;
    const angle=rollReported && Number.isFinite(e.twist) ? e.twist*rad : direction;
    const ratio=.2+.32*Math.sin(altitude);
    return [Math.round(Math.atan2(Math.sin(angle),Math.cos(angle))*1000)/1000,Math.round(ratio*100)/100];
}
function hoverTip(e,kind=tool) {
    const nib=$('nib');
    nib.hidden=!!active || !!moving || space || !['chisel','brush','eraser'].includes(kind);
    if (nib.hidden) return;
    const [angle,ratio]=kind==='chisel'?nibPose(e):[0,1];
    const width=sizes[kind]*zoom;
    nib.style.width=Math.max(3,width)+'px';
    nib.style.height=Math.max(3,width*ratio)+'px';
    nib.style.color=kind==='eraser'?'#687489':color;
    nib.style.transform='translate('+e.clientX+'px,'+e.clientY+'px) translate(-50%,-50%) rotate('+angle+'rad)';
}
function point(e,action,previous) {
    const [x,y]=world(e.clientX,e.clientY);
    const pen=e.pointerType==='pen';
    const pressure=pen ? .15+.85*clamp(e.pressure,0,1) : 1;
    const sample=[Math.round(x*100)/100,Math.round(y*100)/100];
    // Pencil lift often reports zero pressure and resets tilt. Carry the last real sample.
    if (pen && previous && e.type==='pointerup') return sample.concat(previous.slice(2));
    sample.push(Math.round(pressure*100)/100);
    if (action==='chisel') sample.push(...nibPose(e));
    return sample;
}
function cancelDraft() {
    if (active?.action==='select') marquee.cancelDrag();
    if (active?.action==='objects') objects.cancel();
    if (draft) send({type:'cancel'});
    draft=null; active=null; queue=[]; frame();
}
function resetGesture() {
    const [a,b]=touches.values();
    if (!a) { gesture=null; return; }
    const x=b?(a.x+b.x)/2:a.x, y=b?(a.y+b.y)/2:a.y;
    gesture={anchor:world(x,y),zoom,distance:b?Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)):1};
}
function navigate() {
    stopFollowing();
    const [a,b]=touches.values();
    const x=b?(a.x+b.x)/2:a.x,y=b?(a.y+b.y)/2:a.y;
    if (b) zoom=clamp(gesture.zoom*Math.hypot(a.x-b.x,a.y-b.y)/gesture.distance,.05,12);
    cx=gesture.anchor[0]-(x-innerWidth/2)/zoom; cy=gesture.anchor[1]-(y-innerHeight/2)/zoom;
    frame(true);
}
// A stylus can enter the active button state while still above the glass.
// In that case the next tip contact arrives as a pointermove, not a second down.
function penButton(e) {
    return e.pointerType==='pen' && (e.button===5 || (e.buttons & 34)!==0 ||
        (e.type==='pointerdown' && e.button===2));
}
function buttonAboveGlass(e) {
    return penButton(e) && !(e.buttons & 33) && (e.pressure===0 || (e.button===0 && e.type==='pointermove'));
}
function beginPointer(e) {
    e.preventDefault();
    $('nib').hidden=true;
    if (pinch || (mac && e.pointerType==='mouse' && e.ctrlKey) ||
        (e.button!==0 && e.button!==1 && e.pointerType!=='pen')) return;
    $('invite').hidden=true;
    paper.setPointerCapture(e.pointerId);
    if (e.pointerType==='touch') {
        if (active?.kind==='pen') return;
        touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
        if (penOnly && touches.size===1 && tool!=='pan') return;
        if (touches.size>=2 || tool==='pan') {
            cancelDraft(); resetGesture(); return;
        }
    }
    if (e.pointerType==='pen') {
        penDetected();
        if (active?.kind==='touch') cancelDraft();
        touches.clear(); gesture=null;
        if (buttonAboveGlass(e)) {
            barrelHover=e.pointerId;
            hoverTip(e,'eraser');
            return;
        }
        barrelHover=null;
    }
    if (active || moving) return;
    if (space || tool==='pan' || e.button===1) {
        moving={id:e.pointerId,x:e.clientX,y:e.clientY,cx,cy};
        paper.style.cursor='grabbing'; return;
    }
    if (!ready || switching) return toast(switching?'Opening canvas…':'Waiting for the desktop connection');
    const kind=penButton(e)?'eraser':tool;
    beginMark(e,kind);
}
paper.onpointerdown=beginPointer;
function beginMark(e,kind) {
    const p=point(e,kind);
    active={id:e.pointerId,kind:e.pointerType,action:kind,p};
    if (kind==='objects') return objects.start(p,e);
    if (kind==='select') return marquee.start(p,e.pointerType);
    if (kind==='pick' || kind==='fill') return;
    draft={id:uid(),tool:kind==='chisel'?'brush':kind,color,size:sizes[kind],points:[p]};
    if (closedShape(kind) && shapeMode!=='outline') {
        draft.fill=shapeMode==='solid'?color:$('shapeColor').value;
        draft.outline=shapeMode==='both';
    }
    send({type:'start',id:draft.id,tool:draft.tool,color,size:draft.size,p,fill:draft.fill,outline:draft.outline});
    frame();
}
function track(e) {
    const prev=draft.points.at(-1), p=point(e,active.action,prev);
    if (p.every((v,i)=>prev[i]===v)) return;
    append(draft,[p]); queue.push(p); frame();
}
function commitMark() {
    while (queue.length) send({type:'points',points:queue.splice(0,512)});
    pending.set(draft.id,draft);
    send({type:'end'}); draft=null;
}
paper.onpointermove=e=>{
    if (tool==='select' && !active && !moving) marquee.hover(e);
    if (e.pointerType==='pen') {
        if (android && !localStorage.pencilChoice) penDetected();
        if (buttonAboveGlass(e)) {
            if (active?.id===e.pointerId && draft) {
                commitMark(); active=null; frame();
            }
            barrelHover=e.pointerId;
            return hoverTip(e,'eraser');
        }
        if (barrelHover===e.pointerId && !active) {
            if ((e.buttons & 33) || (e.buttons===2 && e.pressure>0)) return beginPointer(e);
            barrelHover=null;
        }
        if (!e.buttons && !active) hoverTip(e);
        // Split a barrel-button change at the contact point. Each segment uses
        // its own tool and pressure samples without changing the selected brush.
        if (active?.id===e.pointerId && draft && (e.buttons & 1) &&
            ['brush','chisel'].includes(tool) && ['brush','chisel','eraser'].includes(active.action)) {
            const kind=penButton(e)?'eraser':tool;
            if (kind!==active.action) {
                commitMark();
                beginMark(e,kind);
                return;
            }
        }
    }
    if (touches.has(e.pointerId)) {
        touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
        if (gesture) return navigate();
        if (penOnly) return;
    }
    if (moving?.id===e.pointerId) {
        stopFollowing();
        cx=moving.cx-(e.clientX-moving.x)/zoom; cy=moving.cy-(e.clientY-moving.y)/zoom;
        frame(true); return;
    }
    if (performance.now()-lastCursor>32 && (e.pointerType!=='touch' || touches.has(e.pointerId))) {
        send({type:'cursor',p:point(e),color}); lastCursor=performance.now();
    }
    if (active?.id===e.pointerId && active.action==='objects') return objects.move(point(e));
    if (active?.id===e.pointerId && active.action==='select') return marquee.move(point(e));
    if (active?.id===e.pointerId && draft) {
        const events=e.getCoalescedEvents?.();
        if (events?.length) for (const sample of events) track(sample);
        else track(e);
    }
};
function finish(e) {
    if (barrelHover===e.pointerId) { barrelHover=null; $('nib').hidden=true; }
    if (touches.delete(e.pointerId) && gesture) resetGesture();
    if (penOnly && touches.size<2 && tool!=='pan') gesture=null;
    if (moving?.id===e.pointerId) { moving=null; select(tool); }
    if (active?.id!==e.pointerId) return;
    if (e.type!=='pointerup') return cancelDraft();
    if (active.action==='objects') objects.finish(point(e));
    else if (active.action==='select') marquee.finish(point(e));
    else if (active.action==='pick') {
        const rgba=base.getImageData(e.clientX*dpr,e.clientY*dpr,1,1).data;
        choose(rgba[3]?'#'+Array.from(rgba.slice(0,3),n=>n.toString(16).padStart(2,'0')).join(''):'#ffffff');
    } else if (active.action==='fill') fillAt(...active.p);
    else if (draft) {
        track(e);
        commitMark();
    }
    active=null; frame();
}
paper.onpointerup=paper.onpointercancel=paper.onlostpointercapture=finish;
paper.onpointerleave=()=>{ $('nib').hidden=true; send({type:'cursor',p:null,color}); };
paper.oncontextmenu=e=>e.preventDefault();
document.addEventListener('gesturestart',e=>e.preventDefault(),{passive:false});
window.onkeydown=e=>{
    if (dialog.open || tabDialog.open || pasteDialog.open) return;
    const k=e.key.toLowerCase();
    if (k==='escape' && compact.matches && !extra.inert) {setTools(false);more.focus();return;}
    if (k==='escape' && document.body.classList.contains('canvasOnly')) {setFocusMode(false);return;}
    if (k==='v' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {focusButton.click();return;}
    if (k===' ' && e.target.closest?.('button:focus-visible')) return;
    if (k==='escape') { stopFollowing(); cancelDraft(); marquee.clear(); objects.clear(); $('invite').hidden=true; }
    if (tool==='objects' && (e.ctrlKey || e.metaKey) && k==='g') {
        e.preventDefault();
        if (!e.repeat) $(e.shiftKey?'ungroupObjects':'groupObjects').click();
        return;
    }
    if (marquee.shortcut(e,k)) { e.preventDefault(); return; }
    if (e.ctrlKey || e.metaKey) {
        if (mac && ['=','+','-','0'].includes(k)) {
            e.preventDefault();
            $(k==='0'?'fit':k==='-'?'out':'in').click();
            return;
        }
        // The server processes commands in order even if the previous history
        // response has not yet enabled the corresponding toolbar button.
        if (k==='z' || k==='y') { e.preventDefault(); send({type:k==='y'||e.shiftKey?'redo':'undo'}); }
        if (k==='s') { e.preventDefault(); $('export').click(); }
        return;
    }
    if (k===' ') { e.preventDefault(); space=true; paper.style.cursor='grab'; }
    if (k==='0') $('fit').click();
    if (k==='n' && !e.repeat) $('theme').click();
    const next={b:'brush',m:'chisel',s:'select',a:'objects',e:'eraser',i:'pick',f:'fill',r:'rect',o:'ellipse',h:'pan',l:'line'}[k];
    if (next) select(next);
};
window.onkeyup=e=>{ if (e.key===' ') { space=false; select(tool); } };
window.onblur=()=>{space=false; pinch=null; moving=null; barrelHover=null; touches.clear(); gesture=null; cancelDraft(); select(tool);};
resize();
init().catch(()=>toast('Cannot open this board. Restart the desktop server.'));
