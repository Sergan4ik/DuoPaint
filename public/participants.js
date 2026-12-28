'use strict';
// A device can start from the bare LAN URL, including an iPad Home Screen icon.
function participantControls({host,send,retry,follow}) {
    const get=id=>document.getElementById(id);
    const panel=get('participants'), access=get('access'), toggle=get('showPeople');
    let waiting=new Set(), self, members=[], target=null;
    function show(open) {
        if (open) get('invite').hidden=true;
        panel.hidden=!open;
        toggle.setAttribute('aria-expanded',String(open));
        toggle.classList.toggle('active',open);
    }
    toggle.title=host?'Manage participants':'Participants';
    toggle.onclick=()=>show(panel.hidden);
    get('hidePeople').onclick=()=>show(false);
    get('following').onclick=()=>follow(null);
    get('pair').addEventListener('click',()=>show(false));
    get('paper').addEventListener('pointerdown',()=>show(false));
    document.addEventListener('keydown',e=>{ if(e.key==='Escape') show(false); });
    get('askAgain').onclick=()=>{get('askAgain').hidden=true; retry();};
    function name(member) {
        const label=member.local?'Host':member.device;
        const duplicate=members.some(m=>!m.waiting && m.id!==member.id &&
            m.local===member.local && (m.local || m.device===member.device));
        return duplicate ? label+' · '+member.id.slice(-4).toUpperCase() : label;
    }
    function row(member) {
        const el=document.createElement('div'), label=document.createElement('div');
        const title=document.createElement('b'), detail=document.createElement('small');
        el.className='member';
        title.textContent=(member.local?member.device+' · ':'')+name(member)+(member.id===self?' · You':'');
        detail.textContent=member.local || !host ? member.canvas : member.ip+(member.waiting?'':' · '+member.canvas);
        if (member.waiting) title.textContent=member.device+' · '+member.id.slice(-4).toUpperCase();
        label.append(title,detail);
        el.append(label);
        function action(id,text) {
            const btn=document.createElement('button');
            btn.textContent=text;
            btn.dataset.action=id;
            if (id==='approve') btn.className='primary';
            btn.onclick=()=>send({type:'admission',target:member.id,action:id});
            el.append(btn);
        }
        if (member.waiting) {
            action('decline','Decline'); action('approve','Approve');
        } else if (member.id!==self) {
            const btn=document.createElement('button');
            btn.dataset.action='follow';
            const current=member.id===target;
            btn.textContent=current?'Stop':member.canFollow?'Follow':'Refresh needed';
            btn.disabled=!member.canFollow;
            btn.onclick=()=>{follow(current?null:member.id); show(false);};
            el.append(btn);
            if (host && !member.local) action('remove','Remove');
        }
        return el;
    }
    function list(next) {
        members=next;
        const requests=members.filter(m=>m.waiting), online=members.filter(m=>!m.waiting);
        const ids=new Set(requests.map(m=>m.id));
        if (requests.some(m=>!waiting.has(m.id))) show(true);
        waiting=ids;
        get('requests').replaceChildren(...requests.map(row));
        get('connected').replaceChildren(...online.map(row));
        get('requestGroup').hidden=!requests.length;
        get('onlineHeading').textContent='Connected · '+online.length;
        get('requestCount').hidden=!requests.length;
        get('requestCount').textContent=requests.length;
        const leader=online.find(m=>m.id===target);
        get('following').hidden=!leader;
        if (leader) get('followingName').textContent='Following '+name(leader);
    }
    function message(title,explanation,code='') {
        access.hidden=false;
        get('accessHeading').textContent=title;
        get('accessNote').textContent=explanation;
        get('accessCode').hidden=!code;
        get('accessCode').textContent=code;
        get('askAgain').hidden=!!code;
    }
    function receive(m) {
        switch(m.type) {
            case 'participants': self=m.self; list(m.members); break;
            case 'following': target=m.target; list(members); break;
            case 'waiting':
                get('status').textContent='Waiting';
                message('Waiting for approval','On the host computer, open Participants and approve the device with this code.',m.code);
                break;
            case 'approved': localStorage.duoPass=m.pass; break;
            case 'denied':
                target=null; list([]); show(false); toggle.disabled=true;
                localStorage.removeItem('duoPass');
                get('status').textContent='Access denied';
                get('status').classList.remove('online');
                message(m.reason,'You can ask the host to join again.');
                break;
            case 'ready': access.hidden=true; toggle.disabled=false; break;
            case 'offline':
                target=null; list([]); show(false); toggle.disabled=true;
                if (!access.hidden) get('accessHeading').textContent='Reconnecting…';
                break;
        }
    }
    return {receive};
}
