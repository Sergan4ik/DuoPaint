import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import storage from '../storage.js';

const port=Number(process.env.DUOPAINT_PORT || 4317);
if (!Number.isInteger(port) || port<1 || port>65535) throw Error('Invalid DuoPaint port');
const origin='http://127.0.0.1:'+port;
const unavailable='Start DuoPaint on this computer, then try again.';
const uid=()=>randomBytes(16).toString('hex');

// A short-lived peer per tool call. Use the existing host connection and journal
// acknowledgements. Never write the journal directly or forward pairing details.
export async function withBoard(canvasId,run) {
    let key;
    try {
        key=(await readFile(join(storage,'room.key'),'utf8')).trim();
        const response=await fetch(origin+'/pair',{redirect:'error',signal:AbortSignal.timeout(2500)});
        if (!response.ok || !key || (await response.json()).key!==key) throw Error();
    } catch { throw Error(unavailable); }
    const owner=createHmac('sha256',key).update('duopaint-mcp-owner').digest('hex').slice(0,32);
    const ws=new WebSocket(origin.replace('http:', 'ws:')+'/live','paint-'+key,{
        origin, handshakeTimeout:3000, maxPayload:10*1024*1024
    });
    let pending,failed,peer,creating=false;
    const board={ops:[],tabs:[],history:{},canvasId:null};
    function fail(reason) {
        failed=Error(reason);
        pending?.reject(failed);
    }
    function exchange(messages,accept) {
        if (failed) throw failed;
        return new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>fail('DuoPaint timed out. Check the canvas before retrying.'),15000);
            pending={accept,resolve,reject,timer};
            for (const msg of messages) ws.send(JSON.stringify({...msg,canvas:board.canvasId}));
        }).finally(()=>{ clearTimeout(pending.timer); pending=null; });
    }
    ws.on('error',()=>fail(unavailable));
    ws.on('close',()=>fail('DuoPaint disconnected. Check the canvas before retrying.'));
    ws.on('message',raw=>{
        const m=JSON.parse(raw);
        if (m.type==='error' || m.type==='tabError') return fail(m.message);
        if (m.type==='tabs') board.tabs=m.tabs;
        if (m.type==='reset') {
            if (board.canvasId && !creating) return fail('The canvas changed. List canvases again.');
            peer=m.id;
            board.canvasId=m.canvas;
            board.ops=[];
            creating=false;
        }
        if (m.type==='load') board.ops.push(m.op);
        if (m.type==='history') board.history=m;
        if (pending?.accept(m)) pending.resolve(m);
    });
    // The host sends history after all stored operations and the ready message.
    try {
        const joined=exchange([],m=>m.type==='history');
        ws.once('open',()=>ws.send(JSON.stringify({type:'join',device:'AI',owner,
            tabs:true,selection:true,objects:true,canvas:canvasId})));
        await joined;
        if (canvasId && board.canvasId!==canvasId)
            throw Error('Canvas is missing or archived. List canvases again.');
        board.create=async name=>{
            if (name && board.tabs.some(t=>t.name.toLowerCase()===name.toLowerCase()))
                throw Error('That canvas name is already in use.');
            creating=true;
            await exchange([{type:'create'}],m=>m.type==='history');
            if (name) await exchange([{type:'rename',target:board.canvasId,name}],m=>m.type==='renamed');
            return board.tabs.find(t=>t.id===board.canvasId);
        };
        board.add=async mark=>{
            const id=uid();
            let messages;
            if (mark.tool==='image') messages=[{type:'image',id,...mark}];
            else {
                const {points,...style}=mark;
                const samples=points.map(([x,y,p=1])=>[x,y,p]);
                messages=[{type:'start',id,...style,p:samples[0]}];
                for (let i=1;i<samples.length;i+=512)
                    messages.push({type:'points',points:samples.slice(i,i+512)});
                messages.push({type:'end'});
            }
            await exchange(messages,m=>m.type==='add' && m.peer===peer && m.op.id===id);
            return id;
        };
        board.changeHistory=async action=>{
            if (!board.history[action]) return false;
            let changed=false;
            await exchange([{type:action}],m=>{
                if (m.type==='toggle' && m.peer===peer) changed=true;
                return changed && m.type==='history';
            });
            return true;
        };
        return await run(board);
    } finally { ws.close(); }
}
