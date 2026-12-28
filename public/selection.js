'use strict';

// The outline and unplaced copy are local. Only a placed PNG or a rectangular
// erase enters shared history. Store geometry in board units across pan/zoom.
const marquee=(()=>{
    const get=id=>document.getElementById(id);
    const outline=get('marquee'), menu=get('selectionActions');
    let box=null, floating=null, drag=null, copied=null, localOnly=false;
    const handles=[];
    for (const [u,v,cursor] of [[0,0,'nwse'],[1,0,'nesw'],[0,1,'nesw'],[1,1,'nwse'],
        [.5,0,'ns'],[.5,1,'ns'],[0,.5,'ew'],[1,.5,'ew']]) {
        const node=document.createElement('span');
        const edge=u===.5 || v===.5;
        node.className=edge?'handle edge':'handle';
        node.style.left=u*100+'%'; node.style.top=v*100+'%';
        node.hidden=true;
        outline.append(node);
        handles.push({u,v,edge,cursor:cursor+'-resize',node});
    }

    function handleAt(x,y,kind) {
        if (!floating) return null;
        const radius=kind==='touch'?21:kind==='pen'?14:10;
        // Keep the middle of even a small selection available for dragging.
        const rx=Math.min(radius/zoom,box.w*.33), ry=Math.min(radius/zoom,box.h*.33);
        return handles.find(h=>!h.node.hidden &&
            Math.abs(x-box.x-box.w*h.u)<=rx && Math.abs(y-box.y-box.h*h.v)<=ry);
    }
    function hover(e) {
        if (!floating || drag || space) return;
        const [x,y]=world(e.clientX,e.clientY);
        paper.style.cursor=handleAt(x,y,e.pointerType)?.cursor || 'move';
    }

    function clear() {
        box=floating=drag=null;
        outline.hidden=menu.hidden=true;
        if (tool==='select') paper.style.cursor=space?'grab':'crosshair';
        frame();
    }
    function render(c) {
        if (!box) return;
        const {x,y,w,h}=box;
        const left=(x-cx)*zoom+innerWidth/2, top=(y-cy)*zoom+innerHeight/2;
        const width=w*zoom,height=h*zoom;
        if (floating) c.drawImage(floating,x,y,w,h);
        outline.hidden=false;
        outline.classList.toggle('placing',!!floating);
        Object.assign(outline.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
        for (const h of handles) h.node.hidden=!floating || (h.edge && (width<66 || height<66));
        menu.hidden=!!drag;
        if (drag) return;
        get('placeArea').hidden=!floating;
        const mw=menu.offsetWidth, mh=menu.offsetHeight;
        const edge=document.querySelector('nav').getBoundingClientRect().right+10;
        const minX=edge+mw<innerWidth-10?edge:8;
        const minY=document.querySelector('.tabbar').getBoundingClientRect().bottom+9;
        const maxY=innerHeight-mh-92;
        const gap=floating?22:12;
        const below=top+height+gap;
        // For tall images, leave the bottom resize handle reachable even if the
        // toolbar has to sit inside the preview.
        const posY=below<=maxY ? below : top-mh-gap>=minY ? top-mh-gap : top+height-gap-mh;
        menu.style.left=clamp(left+(width-mw)/2,minX,innerWidth-mw-8)+'px';
        menu.style.top=clamp(posY,minY,maxY)+'px';
    }
    function start([x,y],kind) {
        drag={x,y,original:box};
        if (floating) {
            drag.handle=handleAt(x,y,kind);
            const inside=x>=box.x && x<=box.x+box.w && y>=box.y && y<=box.y+box.h;
            drag.dx=inside?x-box.x:box.w/2;
            drag.dy=inside?y-box.y:box.h/2;
        }
        move([x,y]);
    }
    function move([x,y]) {
        if (!drag) return;
        if (drag.handle) {
            const {u,v,edge}=drag.handle, old=drag.original;
            const dx=(x-drag.x)*(2*u-1), dy=(y-drag.y)*(2*v-1);
            const min=Math.min(6/zoom,old.w,old.h);
            let w=Math.max(min,old.w+dx),h=Math.max(min,old.h+dy);
            if (!edge) {
                // Project the pointer onto the diagonal, fixing the opposite corner.
                const scale=Math.max(min/Math.min(old.w,old.h),
                    1+(dx*old.w+dy*old.h)/(old.w**2+old.h**2));
                w=old.w*scale; h=old.h*scale;
            }
            box={x:old.x+(old.w-w)*(1-u),y:old.y+(old.h-h)*(1-v),w,h};
        }
        else if (floating) box={...box,x:x-drag.dx,y:y-drag.dy};
        else box={x:Math.min(drag.x,x),y:Math.min(drag.y,y),w:Math.abs(x-drag.x),h:Math.abs(y-drag.y)};
        frame();
    }
    function finish(p) {
        if (!drag) return;
        move(p);
        drag=null;
        if (!floating && (box.w*zoom<3 || box.h*zoom<3)) clear();
        frame();
    }
    function cancelDrag() {
        if (!drag) return;
        box=drag.original;
        drag=null;
        if (!box) clear();
        else frame();
    }
    function snapshot() {
        if (!box || drag || !ready || switching) return null;
        if (floating) return {image:floating,w:box.w,h:box.h};
        const list=visible();
        if (pending.size || list.some(o=>o.tool==='image' && !images.get(o.id)?.naturalWidth)) {
            toast('Wait for the canvas to finish loading');
            return null;
        }
        const {x,y,w,h}=box;
        // Render the actual artwork without cursor overlays, the dotted paper, or UI.
        const scale=Math.min(Math.max(2,dpr*zoom),2048/Math.max(w,h));
        const el=raster(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
        const c=el.getContext('2d');
        c.scale(el.width/w,el.height/h);
        c.translate(-x,-y);
        for (const op of list) draw(c,op);
        const pixels=c.getImageData(0,0,el.width,el.height).data;
        let i=3;
        while (i<pixels.length && !pixels[i]) i+=4;
        if (i>=pixels.length) { el.width=0; toast('Select some artwork first'); return null; }
        return {image:el,w,h};
    }
    function preview(piece,x,y) {
        if (active || moving || !ready || switching) return toast('Finish the current action and try again');
        if (floating) return toast('Place the current image or cancel it before pasting another');
        stopFollowing();
        select('select');
        floating=piece.image;
        box={x,y,w:piece.w,h:piece.h};
        paper.style.cursor='move';
        frame();
    }
    function duplicate() {
        const piece=snapshot();
        if (!piece) return;
        const gap=12/zoom;
        const [right]=world(innerWidth-16,0),[left]=world(100,0);
        const shift=box.w+gap;
        const {x,y,w}=box;
        if (floating && !place()) return;
        if (x+shift+w<=right) preview(piece,x+shift,y);
        else if (x-shift>=left) preview(piece,x-shift,y);
        else preview(piece,x+gap*2,y+gap*2);
    }
    function place() {
        if (!floating || drag || !ready || switching) return false;
        const {x,y,w,h}=box;
        if (!sendImage(floating,x,y,w,h)) return false;
        clear();
        return true;
    }
    function erase() {
        if (floating) return clear();
        if (!ready || switching || socket.readyState!==1 || !box || drag) return;
        const piece=snapshot();
        if (!piece) return;
        piece.image.width=0;
        send({type:'eraseArea',id:uid(),...box});
        clear();
    }
    async function copy() {
        const piece=snapshot();
        if (!piece) return;
        copied=piece;
        get('pasteArea').hidden=false;
        localOnly=true;
        let source=piece.image;
        if (floating) {
            // Copy just the transformed image, without underlying artwork or handles.
            const k=Math.min(1,2048/Math.max(piece.w,piece.h));
            source=raster(Math.max(1,Math.round(piece.w*k)),Math.max(1,Math.round(piece.h*k)));
            source.getContext('2d').drawImage(piece.image,0,0,source.width,source.height);
        }
        imageHistory.remember(source);
        if (navigator.clipboard?.write && window.ClipboardItem) {
            try {
                const png=new Promise((resolve,reject)=>source.toBlob(b=>b?resolve(b):reject(),'image/png'));
                await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);
                if (copied!==piece) return;
                localOnly=false;
                toast('Selection copied to clipboard');
                return;
            } catch { /* Local copies also work on plain HTTP and without permission. */ }
        }
        toast('Copied in DuoPaint · use the clipboard button to paste');
    }
    function paste() {
        if (!copied || !ready || switching) return;
        get('pasteDialog').close();
        preview(copied,cx-copied.w/2,cy-copied.h/2);
    }
    function shortcut(e,k) {
        if (!box || drag) return false;
        if (e.ctrlKey || e.metaKey) {
            if (k==='c') copy();
            else if (k==='d') duplicate();
            else if (k==='z' && !e.shiftKey && floating) clear();
            else return false;
        } else if (k==='enter' && floating) place();
        else if (k==='delete' || k==='backspace') floating?clear():erase();
        else return false;
        return true;
    }
    get('copyArea').onclick=copy;
    get('duplicateArea').onclick=duplicate;
    get('eraseArea').onclick=erase;
    get('dismissArea').onclick=clear;
    get('placeArea').onclick=place;
    get('pasteArea').onclick=paste;
    return {start,move,finish,cancelDrag,clear,render,shortcut,hover,preview,
        isFloating:()=>!!floating,
        needsLocalPaste:()=>!!copied && localOnly,
        forget:()=>{copied=null;get('pasteArea').hidden=true;clear();}};
})();
