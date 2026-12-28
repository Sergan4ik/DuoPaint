'use strict';

function createImageHistory() {
    const panel=$('imagePanel'), list=$('imageList'), toggle=$('autoImages');
    const small=matchMedia('(max-width: 1100px), (max-height: 540px)');
    const footer=panel.querySelector('.imageFooter');
    const items=[];
    let enabled=host && localStorage.captureImages!=='off', connected=false;
    let revision=0, captureRevision=0, nextID=0, queue=Promise.resolve();

    function collapse(value) {
        panel.hidden=value;
        $('openImages').hidden=!value;
    }
    function previewWidth() {
        if (small.matches) collapse(true);
        const right=panel.hidden?innerWidth:panel.getBoundingClientRect().left-20;
        return Math.min(innerWidth*.7,2*right-innerWidth);
    }
    collapse(sessionStorage.imagesCollapsed===undefined ? small.matches : sessionStorage.imagesCollapsed==='yes');
    $('hideImages').onclick=()=>{sessionStorage.imagesCollapsed='yes';collapse(true);};
    $('openImages').onclick=()=>{sessionStorage.imagesCollapsed='no';collapse(false);};
    footer.firstElementChild.textContent=ipad || android ? 'Tap to paste':'Click to paste';

    function update() {
        const n=items.length;
        $('imageCount').textContent=$('imageBadge').textContent=n;
        $('imageBadge').hidden=list.hidden=footer.hidden=!n;
        $('imageEmpty').hidden=!!n;
    }
    function clear() {
        revision++;
        items.length=0;
        list.replaceChildren();
        update();
    }
    $('clearImages').onclick=clear;
    update();

    function status(state) {
        if (!enabled) state='paused';
        const label={starting:'Connecting…',active:'Auto-capture',paused:'Auto-capture',unavailable:'Retry capture'};
        toggle.firstElementChild.textContent=label[state];
        toggle.setAttribute('aria-checked',String(state==='active'));
        toggle.dataset.state=state;
        toggle.title=state==='active'?'Pause capture of new clipboard images':'Capture new clipboard images on this computer';
        $('imageEmpty').textContent=state==='unavailable' ? 'Clipboard unavailable. Paste an image to add it here.' :
            !enabled ? 'Copy a selection or paste an image to add it here.' :
            'Copy an image or take a screenshot with '+(mac?'⌃⇧⌘4':'Win + Shift + S')+'.';
    }
    function subscribe(value) {
        captureRevision++;
        enabled=value;
        status('starting');
        if (connected) socket.send(JSON.stringify({type:'capture',enabled}));
    }
    function connect() {
        if (host && !connected) {
            connected=true;
            subscribe(enabled);
        }
    }
    function offline() {
        connected=false;
        captureRevision++;
        status('starting');
    }
    toggle.hidden=!host;
    toggle.onclick=()=>{
        subscribe(!enabled || toggle.dataset.state==='unavailable');
        localStorage.captureImages=enabled?'on':'off';
    };
    window.addEventListener('storage',e=>{
        if (host && e.key==='captureImages') subscribe(e.newValue!=='off');
    });
    status('starting');

    function remove(item) {
        item.node.remove();
        items.splice(items.indexOf(item),1);
        update();
    }
    function add(blob,thumbnail,width,height,id) {
        const node=document.createElement('div'), item={blob,thumbnail,node,id};
        const paste=document.createElement('button'), img=new Image();
        paste.className='pasteThumb';
        paste.title='Paste image · '+width+' × '+height;
        img.src=thumbnail;
        img.draggable=false;
        img.alt=paste.title;
        paste.append(img);
        paste.onclick=()=>{
            if (marquee.isFloating()) return toast('Place the current image or cancel it first');
            importImage(blob,canvasID,true,false);
        };
        const erase=document.createElement('button');
        erase.title='Remove from image history';
        erase.setAttribute('aria-label',erase.title);
        erase.innerHTML=icon('x');
        erase.onclick=()=>remove(item);
        node.append(paste,erase);
        // Large screenshots can finish decoding after a newer, smaller image.
        const index=items.filter(i=>i.id>id).length;
        list.insertBefore(node,items[index]?.node || null);
        if (!index) list.scrollTop=0;
        items.splice(index,0,item);
        let bytes=items.reduce((sum,i)=>sum+i.blob.size,0);
        while (items.length>20 || bytes>32*1024*1024) {
            const last=items[items.length-1];
            bytes-=last.blob.size;
            remove(last);
        }
        update();
    }

    // Snapshot synchronously before the selection is moved or discarded. Only
    // retain small decoded thumbnails and compressed PNGs in this tab.
    function remember(canvas,captureID) {
        const id=captureID ?? ++nextID;
        const {width,height}=canvas, generation=revision, subscription=captureRevision;
        const scale=Math.min(1,360/width,224/height);
        const thumb=raster(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));
        thumb.getContext('2d').drawImage(canvas,0,0,thumb.width,thumb.height);
        const thumbnail=thumb.toDataURL();
        const png=new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        queue=queue.then(async()=>{
            const blob=await png;
            if (!blob) return;
            // A direct paste and an OS clipboard event often describe the same pixels.
            const match=items.find(i=>i.blob.size===blob.size && i.thumbnail===thumbnail);
            let duplicate=false;
            if (match) {
                const a=new Uint8Array(await blob.arrayBuffer()), b=new Uint8Array(await match.blob.arrayBuffer());
                duplicate=a.every((v,i)=>v===b[i]);
            }
            if (generation!==revision || (captureID && subscription!==captureRevision)) return;
            if (duplicate && items.includes(match)) {
                if (match.id>id) return;
                remove(match);
            }
            add(blob,thumbnail,width,height,id);
        }).catch(()=>toast('Could not save this image in history'));
    }
    async function capture(src) {
        if (!enabled || !connected) return;
        const generation=revision, subscription=captureRevision, id=++nextID;
        try {
            const canvas=await decodeRaster(src);
            if (generation===revision && subscription===captureRevision) remember(canvas,id);
            canvas.width=0;
        } catch {toast('Unable to read the clipboard image');}
    }
    return {remember,capture,clear,connect,offline,status,previewWidth,collapse};
}
