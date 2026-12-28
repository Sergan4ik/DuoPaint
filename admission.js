// Only a loopback connection can approve guests. No canvas is assigned while waiting.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

module.exports = function admission({wss,data,key,send,enter,cancel,presence}) {
    const file=path.join(data,'approved.json');
    const saved=fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {};
    const allowed=new Map(saved.room===key ? saved.devices : []);
    const digest=pass=>crypto.createHash('sha256').update(pass).digest('hex');
    function save(host,id,owner) {
        const updated=new Map(allowed);
        if (owner) updated.set(id,owner);
        else updated.delete(id);
        try {
            fs.writeFileSync(file+'.tmp',JSON.stringify({room:key,devices:[...updated]}));
            fs.renameSync(file+'.tmp',file);
        } catch (e) {
            console.error(e);
            send(host,{type:'error',message:'Cannot save participant settings. Check disk space.'});
            return false;
        }
        if (owner) allowed.set(id,owner);
        else allowed.delete(id);
        return true;
    }
    function report() {
        const members=[];
        for (const p of wss.clients) {
            if ((!p.owner && !p.waiting) || p.readyState!==1) continue;
            members.push({id:p.id,device:p.device,local:p.local,ip:p.ip,
                waiting:!!p.waiting,canvas:p.canvas?.name,canFollow:p.hasView});
        }
        const guests=members.filter(m=>!m.waiting).map(({ip,...rest})=>rest);
        for (const p of wss.clients) if (p.owner)
            send(p,{type:'participants',self:p.id,members:p.local?members:guests});
    }
    function join(ws,m) {
        if (ws.local) return enter(ws,m);
        const id=typeof m.pass==='string' && m.pass.length===43 ? digest(m.pass) : null;
        if (id && allowed.get(id)===m.owner) {
            ws.credential=id;
            return enter(ws,m);
        }
        ws.waiting={owner:m.owner,canvas:m.canvas,tabs:m.tabs};
        send(ws,{type:'waiting',code:ws.id.slice(-4).toUpperCase()});
        report();
    }
    function deny(p,reason) {
        cancel(p);
        p.waiting=null;
        p.owner=null;
        p.canvas=null;
        p.blocked=true;
        send(p,{type:'denied',reason});
        p.close(4003,reason);
    }
    function decide(host,m) {
        if (!host.local || !host.owner) return;
        const p=[...wss.clients].find(q=>q.id===m.target && q.readyState===1 && !q.local);
        if (!p) return report();
        if (m.action==='remove' && p.owner && p.credential) {
            if (!save(host,p.credential,null)) return;
            for (const other of wss.clients) {
                if (other.credential===p.credential) deny(other,'The host removed this device.');
            }
            return presence();
        }
        if (!p.waiting) return;
        if (m.action==='decline') {
            deny(p,'The host declined your request.');
            return report();
        }
        if (m.action!=='approve') return;
        const request=p.waiting;
        const pass=crypto.randomBytes(32).toString('base64url');
        const id=digest(pass);
        if (!save(host,id,request.owner)) return;
        p.waiting=null;
        p.credential=id;
        send(p,{type:'approved',pass});
        enter(p,request);
    }
    return {report,join,decide};
};
