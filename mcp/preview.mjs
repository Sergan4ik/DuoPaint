import {createCanvas,loadImage} from '@napi-rs/canvas';
import renderer from '../public/renderer.js';

export async function preview(board,region,background) {
    const ops=renderer.visibleOperations(board.ops);
    const box=renderer.bounds(ops);
    const {x,y,width,height}=region || (ops.length ?
        {x:box.x-32,y:box.y-32,width:box.w+64,height:box.h+64} :
        {x:-512,y:-384,width:1024,height:768});
    const scale=Math.min(1280/width,1280/height,2);
    const canvas=createCanvas(Math.ceil(width*scale),Math.ceil(height*scale));
    const c=canvas.getContext('2d');
    c.setTransform(scale,0,0,scale,-x*scale,-y*scale);
    const images=new Map();
    for (const op of ops) {
        if (op.tool==='image') {
            if (op.x+op.w<x || op.y+op.h<y || op.x>x+width || op.y>y+height) continue;
            if (!op.src.startsWith('data:image/png;base64,')) throw Error('Unsupported image on canvas');
            const data=Buffer.from(op.src.slice(22),'base64');
            if (data.toString('hex',0,8)!=='89504e470d0a1a0a' ||
                data.readUInt32BE(16)>4096 || data.readUInt32BE(20)>4096) throw Error('Invalid PNG on canvas');
            images.set(op.id,await loadImage(data));
        }
        renderer.drawOperation(c,op,images);
        images.clear();
    }
    c.resetTransform();
    c.globalCompositeOperation='destination-over';
    c.fillStyle=background;
    c.fillRect(0,0,canvas.width,canvas.height);
    return {
        info:{canvasId:board.canvasId,operations:ops.length,x,y,width,height,pixelsPerUnit:scale,
            mapping:'World position = (x + pixelX / pixelsPerUnit, y + pixelY / pixelsPerUnit). Right is +x, down is +y.'},
        data:canvas.toBuffer('image/png').toString('base64')
    };
}

export function label({x,y,text,fontSize,color}) {
    const font=fontSize+'px Arial, sans-serif';
    const measure=createCanvas(1,1).getContext('2d');
    measure.font=font;
    const lines=text.split('\n');
    const w=Math.ceil(Math.max(...lines.map(line=>measure.measureText(line).width)))+8;
    const lineHeight=Math.ceil(fontSize*1.35);
    const h=lines.length*lineHeight+8;
    if (w>4096 || h>4096 || w*h>4000000) throw Error('Text is too large. Split it into smaller labels.');
    const canvas=createCanvas(w,h);
    const c=canvas.getContext('2d');
    c.font=font;
    c.fillStyle=color;
    lines.forEach((line,i)=>c.fillText(line,4,4+fontSize+i*lineHeight));
    return {tool:'image',src:canvas.toDataURL('image/png'),x,y,w,h};
}
