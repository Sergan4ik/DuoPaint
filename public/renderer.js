'use strict';
// Shared by the browser canvas and local MCP previews.
// Find the point on a rotated elliptical tip furthest along the stroke normal.
// Connecting these points keeps fast pen movements solid even at low sample rates.
function tipOffset(tip,nx,ny) {
    const u=tip.cos*nx+tip.sin*ny, v=tip.cos*ny-tip.sin*nx;
    const k=tip.radius/Math.hypot(u,tip.ratio*v);
    const side=v*tip.ratio*tip.ratio;
    return [k*(tip.cos*u-tip.sin*side),k*(tip.sin*u+tip.cos*side)];
}
function chiselStroke(c,op) {
    let prev;
    c.beginPath();
    for (const [x,y,weight,angle,ratio] of op.points) {
        const radius=op.size*weight/2,cos=Math.cos(angle),sin=Math.sin(angle);
        const tip={x,y,radius,cos,sin,ratio};
        c.moveTo(x+radius*cos,y+radius*sin);
        c.ellipse(x,y,radius,radius*ratio,angle,0,Math.PI*2);
        if (prev && (x!==prev.x || y!==prev.y)) {
            const nx=prev.y-y,ny=x-prev.x;
            const [a,b]=tipOffset(prev,nx,ny), [u,v]=tipOffset(tip,nx,ny);
            c.moveTo(prev.x+a,prev.y+b);
            c.lineTo(prev.x-a,prev.y-b);
            c.lineTo(x-u,y-v);
            c.lineTo(x+u,y+v);
            c.closePath();
        }
        prev=tip;
    }
    c.fill();
}
function drawOperation(c,op,images) {
    if (op.tool==='eraseArea') {
        c.clearRect(op.x,op.y,op.w,op.h);
        return;
    }
    if (op.tool==='image') {
        const img=images.get(op.id);
        if (img?.naturalWidth) c.drawImage(img,op.x,op.y,op.w,op.h);
        return;
    }
    const a=op.points, [x,y,p]=a[0], [u,v]=a.at(-1);
    c.save();
    c.strokeStyle=c.fillStyle=op.color;
    if (op.tool==='brush' && a[0].length===5) {
        chiselStroke(c,op); c.restore(); return;
    }
    c.lineCap=c.lineJoin='round';
    c.lineWidth=op.size;
    if (op.tool==='eraser') c.globalCompositeOperation='destination-out';
    c.beginPath();
    if (op.tool==='rect') c.rect(x,y,u-x,v-y);
    else if (op.tool==='ellipse') c.ellipse((u+x)/2,(v+y)/2,Math.abs(u-x)/2,Math.abs(v-y)/2,0,0,2*Math.PI);
    else if (op.tool==='line') { c.moveTo(x,y); c.lineTo(u,v); }
    else if (a.length===1) { c.arc(x,y,p*op.size/2,0,Math.PI*2); c.fill(); c.restore(); return; }
    else {
        c.moveTo(x,y);
        for (let i=1;i<a.length;i++) {
            const [px,py,pressure]=a[i-1],[xx,yy,weight]=a[i];
            const width=op.size*(weight+pressure)/2;
            if (width!==c.lineWidth) {
                c.stroke(); c.beginPath(); c.moveTo(px,py); c.lineWidth=width;
            }
            c.lineTo(xx,yy);
        }
    }
    if (op.fill) {
        c.fillStyle=op.fill;
        c.fill();
    }
    if (op.outline!==false) c.stroke();
    c.restore();
}
function visibleOperations(ops) {
    const start=ops.findLastIndex(o=>o.tool==='clear' && !o.hidden);
    return ops.slice(start+1).filter(o=>!o.hidden && o.tool!=='clear');
}
function bounds(list) {
    let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
    function add(x,y,d=0) { l=Math.min(l,x-d); t=Math.min(t,y-d); r=Math.max(r,x+d); b=Math.max(b,y+d); }
    for (const op of list) {
        if (op.tool==='eraseArea') continue;
        if (op.points) for (const [x,y] of op.points) add(x,y,op.outline===false?0:op.size/2);
        else { add(op.x,op.y); add(op.x+op.w,op.y+op.h); }
    }
    return l===Infinity ? {x:0,y:0,w:1,h:1} : {x:l,y:t,w:r-l,h:b-t};
}

if (typeof module!=='undefined') module.exports={drawOperation,visibleOperations,bounds};
