'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
const readline=require('node:readline');

function nativeWatcher() {
    const options={windowsHide:true,stdio:['ignore','pipe','ignore']};
    if (process.platform==='win32') {
        const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
        return spawn(exe,['-NoProfile','-NonInteractive','-STA','-File',path.join(__dirname,'clipboard.ps1'),String(process.pid)],options);
    }
    if (process.platform==='darwin')
        return spawn('/usr/bin/osascript',['-l','JavaScript',path.join(__dirname,'clipboard-mac.js')],options);
    throw Error('Unsupported clipboard');
}

// Clipboard events have no canvas, journal, replay or guest broadcast.
module.exports=function createCapture(send,start=nativeWatcher) {
    const clients=new Set();
    let worker=null, status='starting';
    function notify(message) {
        for (const ws of clients) send(ws,message);
    }
    function stop() {
        const child=worker;
        worker=null;
        if (child) child.kill();
    }
    function subscribe(ws,enabled) {
        if (!ws.local || !ws.owner) return;
        if (!enabled) {
            clients.delete(ws);
            if (!clients.size) stop();
            return;
        }
        clients.add(ws);
        if (worker) return send(ws,{type:'captureStatus',status});
        status='starting';
        notify({type:'captureStatus',status});
        let child;
        function failed() {
            if (worker!==child) return;
            stop();
            notify({type:'captureStatus',status:'unavailable'});
            clients.clear();
        }
        try { child=worker=start(); }
        catch { child=null; failed(); return; }
        child.once('error',failed);
        child.once('close',failed);
        child.stdout.once('error',failed);
        readline.createInterface({input:child.stdout}).on('line',line=>{
            if (worker!==child) return;
            if (line==='ready') {
                status='active';
                notify({type:'captureStatus',status});
            } else if (line==='skipped') {
                notify({type:'captureSkipped'});
            } else if (line.startsWith('iVBORw0KGgo') && line.length<=32*1024*1024) {
                for (const client of clients) {
                    if (client.bufferedAmount>32*1024*1024) continue;
                    send(client,{type:'clipImage',src:'data:image/png;base64,'+line});
                }
            }
        });
    }
    return {subscribe,stop};
};
