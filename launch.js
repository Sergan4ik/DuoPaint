const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const data = require('./storage');
const port = process.env.DUOPAINT_PORT || '4317';
if (!/^\d{1,5}$/.test(port) || Number(port)<1 || Number(port)>65535) throw Error('Invalid DuoPaint port.');
const root = 'http://127.0.0.1:'+port;
const keyPath = path.join(data,'room.key');
const logPath = path.join(data,'server.log');
process.chdir(__dirname);

async function running() {
    try {
        const res = await fetch(root+'/pair',{signal:AbortSignal.timeout(1500)});
        if (!res.ok || !fs.existsSync(keyPath) || (await res.json()).key !== fs.readFileSync(keyPath,'utf8').trim())
            throw Error('Port '+port+' is already in use.');
        return true;
    } catch (e) {
        if (e.cause?.code === 'ECONNREFUSED') return false;
        throw e;
    }
}
async function main() {
    const active = await running();
    if (process.argv[2] === 'stop') {
        if (!active) return;
        const res = await fetch(root+'/stop',{
            method:'POST', headers:{'X-DuoPaint-Stop':fs.readFileSync(keyPath,'utf8').trim()}
        });
        if (!res.ok) throw Error('Unable to stop DuoPaint.');
        return;
    }
    if (active) return;
    fs.mkdirSync(data,{recursive:true,mode:0o700});
    const log = fs.openSync(logPath,'a');
    const server = spawn(process.execPath,[path.join(__dirname,'server.js')],{
        detached:true,windowsHide:true,stdio:['ignore',log,log],
        env:{...process.env,PORT:port,PAINT_DATA:data}
    });
    fs.closeSync(log);
    server.unref();
    for (let i=0;i<60;i++) {
        await new Promise(resolve=>setTimeout(resolve,150));
        if (await running()) return;
        if (server.exitCode!==null) break;
    }
    throw Error('DuoPaint failed to start. See '+logPath);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
