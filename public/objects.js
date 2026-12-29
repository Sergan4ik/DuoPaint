'use strict';

// Selection and drag previews belong to this window. Only a finished edit
// goes into the shared journal, regardless of how many marks it affects.
const objects=(()=>{
    const get=id=>document.getElementById(id);
    const multi=get('addObject'), group=get('groupObjects'), ungroup=get('ungroupObjects');
    const probe=document.createElement('canvas');
    probe.width=probe.height=25;
    const ink=probe.getContext('2d',{willReadFrequently:true});
    const unit=o=>o.group || o.id;
    const boxes=new WeakMap();
    function extent(op) {
        if (!boxes.has(op)) boxes.set(op,op.tool==='eraseArea'?op:bounds([op]));
        return boxes.get(op);
    }
    const inside=(b,x,y,r=0)=>x>=b.x-r && x<=b.x+b.w+r && y>=b.y-r && y<=b.y+b.h+r;
    let selected=[], ids=new Set(), box=null, drag=null, adding=false;

    // Test a small patch of actual ink, including PNG transparency, marker
    // tilt and later erasures. Empty space in an outline remains click-through.
    function hit(list,x,y,kind) {
        const radius=kind==='touch'?11:kind==='pen'?5:4;
        const size=radius*2+1, masks=[];
        for (let i=list.length-1;i>=0;i--) {
            const op=list[i];
            const b=extent(op);
            if (!inside(b,x,y,radius/zoom)) continue;
            if (!isComponent(op)) { masks.push(op); continue; }
            ink.resetTransform();
            ink.clearRect(0,0,size,size);
            ink.setTransform(zoom,0,0,zoom,size/2-x*zoom,size/2-y*zoom);
            draw(ink,op);
            for (const mask of masks) draw(ink,mask);
            const data=ink.getImageData(0,0,size,size).data;
            for (let j=3;j<data.length;j+=4) if (data[j]>16) return op;
        }
    }
    function setSelection(marks) {
        selected=marks;
        ids=new Set(marks.map(o=>o.id));
        box=marks.length?bounds(marks):null;
        const units=new Set(marks.map(unit)).size;
        const grouped=units===1 && !!marks[0].group;
        get('objectCount').textContent=!box?'Tap or drag to select':
            grouped?'Group · '+marks.length:marks.length+(marks.length===1?' object':' objects');
        group.hidden=grouped;
        ungroup.disabled=!grouped;
        ungroup.hidden=!grouped;
        group.disabled=units<2;
        get('clearObjects').disabled=!box;
        frame();
    }
    function toggleMulti(value) {
        adding=value;
        multi.classList.toggle('active',value);
        multi.setAttribute('aria-pressed',String(value));
    }
    function cancel() {
        if (!drag) return;
        paper.style.cursor='default';
        const {original,lift}=drag;
        drag=null;
        setSelection(original);
        frame(lift);
    }
    function clear() {
        cancel();
        toggleMulti(false);
        setSelection([]);
    }
    function sync(op) {
        if (!selected.length && !drag) return;
        if (op?.targets && !op.targets.some(id=>ids.has(id))) return;
        if (op && drag?.sent===op.id) drag=null;
        else cancel();
        const list=visible().filter(isComponent);
        const units=new Set(list.filter(o=>ids.has(o.id)).map(unit));
        setSelection(list.filter(o=>units.has(unit(o))));
    }
    function start([x,y],e) {
        if (drag) return;
        const list=visible(), mark=hit(list,x,y,e.pointerType);
        const add=adding || e.shiftKey;
        drag={x,y,original:selected,dx:0,dy:0,lift:false};
        if (mark) {
            const key=unit(mark);
            if (ids.has(mark.id)) {
                if (add) drag.remove=key;
            } else setSelection(list.filter(o=>isComponent(o) &&
                (unit(o)===key || (add && ids.has(o.id)))));
        } else if (add || !box || !inside(box,x,y)) {
            drag.region={x,y,w:0,h:0};
            if (!add) setSelection([]);
        } else drag.empty=true;
        frame();
    }
    function move([x,y]) {
        if (!drag || drag.sent) return;
        const dx=x-drag.x,dy=y-drag.y;
        if (drag.region) {
            drag.region={x:Math.min(x,drag.x),y:Math.min(y,drag.y),w:Math.abs(dx),h:Math.abs(dy)};
        } else {
            if (!drag.lift && Math.hypot(dx,dy)*zoom<3) return;
            if (!drag.lift) frame(true);
            drag.lift=true;
            drag.dx=dx; drag.dy=dy;
            paper.style.cursor='move';
        }
        frame();
    }
    function edit(type) {
        if (!ids.size || !ready || switching || socket.readyState!==1) return cancel();
        if (ids.size>5000) { cancel(); return toast('Select up to 5,000 objects at once'); }
        const message={type,id:uid(),targets:[...ids]};
        if (type==='move') {
            message.dx=drag.dx; message.dy=drag.dy;
            drag.sent=message.id;
        }
        toggleMulti(false);
        send(message);
    }
    function finish(p) {
        if (!drag || drag.sent) return;
        move(p);
        paper.style.cursor='default';
        if (drag.lift && (drag.dx || drag.dy)) return edit('move');
        const {region,remove,lift,empty}=drag;
        drag=null;
        if (region) {
            const marks=visible().filter(isComponent);
            const units=new Set(selected.map(unit));
            if (region.w*zoom>=3 && region.h*zoom>=3) {
                for (const op of marks) {
                    const {x,y,w,h}=extent(op);
                    if (inside(region,x,y) && inside(region,x+w,y+h)) units.add(unit(op));
                }
            }
            setSelection(marks.filter(o=>units.has(unit(o))));
        } else if (remove) setSelection(selected.filter(o=>unit(o)!==remove));
        else if (empty && !lift) setSelection([]);
        frame(lift);
    }
    function render(c) {
        c.save();
        if (drag?.lift) {
            c.translate(drag.dx,drag.dy);
            for (const op of selected) draw(c,op);
        }
        c.strokeStyle='#3167ff';
        c.lineWidth=1.5/zoom;
        function outline(b,pad) {
            const d=pad/zoom;
            c.strokeRect(b.x-d,b.y-d,b.w+2*d,b.h+2*d);
        }
        if (box) {
            outline(box,5);
            if (selected.length>1) {
                c.globalAlpha=.52;
                c.lineWidth=1/zoom;
                for (const op of selected) outline(extent(op),1);
                c.globalAlpha=1;
            }
        }
        if (drag?.region) {
            const r=drag.region;
            c.fillStyle='#315dff14';
            c.fillRect(r.x,r.y,r.w,r.h);
            c.setLineDash([5/zoom,4/zoom]);
            outline(r,0);
        }
        c.restore();
    }
    multi.onclick=()=>toggleMulti(!adding);
    get('clearObjects').onclick=clear;
    group.onclick=()=>{ if (!drag) edit('group'); };
    ungroup.onclick=()=>{ if (!drag) edit('ungroup'); };
    return {start,move,finish,cancel,clear,sync,render,lifted:id=>drag?.lift && ids.has(id)};
})();
