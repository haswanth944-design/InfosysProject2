import {sb} from './supabase.js';
import {REQUIRE_EMAIL_OTP,OTP_LENGTH} from './config.js';
import {createMonitoringState,loadMonitoringData,renderMonitoringScreen} from './monitoring.js';
const MON=createMonitoringState();
function navFor(k){const a=[['layout-dashboard','Dashboard'],['folder','Projects'],['list-checks','Tasks'],['git-branch','Sprints'],['columns','Kanban'],['bar-chart-3','Analytics']];if(k=='admin'||k=='pm')a.push(['network','Teams']);if(k=='admin')a.push(['users','Users']);a.push(['settings','Settings']);return a}
const ROLES={
admin:{db:'admin',n:'Admin',i:'shield-check',c:'#8b5cf6',d:'System management, user administration and permissions.',nav:navFor('admin'),tiles:[['w6','activity','System status','No status reported','Service health will be shown from the live API.']]},
pm:{db:'project_manager',n:'Project Manager',i:'briefcase',c:'#f59e0b',d:'Project creation, planning and team coordination.',nav:navFor('pm'),tiles:[['w3','folder','Project overview','No projects yet','Create your first project to start planning sprints.'],['w6','plus-circle','Project creation','Start a project','Project creation arrives in the next milestone step.']]},
dev:{db:'developer',n:'Developer',i:'code-2',c:'#3b82f6',d:'Development work and assigned project tasks.',nav:navFor('dev'),tiles:[['w3','folder','Assigned projects','Nothing assigned','Projects assigned by a Project Manager show up here.'],['w3','list-checks','Assigned tasks','No tasks yet','Task progress updates will be available here.']]},
tester:{db:'tester',n:'Tester',i:'bug',c:'#10b981',d:'Application testing and bug reporting.',nav:navFor('tester'),tiles:[['w3','flask-conical','Testing assignments','No assignments','Assigned test cycles will appear here.'],['w3','activity','Testing overview','No results yet','Executed test results will be summarised here.']]},
devops:{db:'devops',n:'DevOps Engineer',i:'server',c:'#06b6d4',d:'Build, deployment and infrastructure management.',nav:navFor('devops'),tiles:[['w3','git-branch','Build pipelines','No pipelines connected','Pipeline status arrives with the build integration.'],['w3','rocket','Deployments','No deployments','Deployment history will be listed here.']]}};
const K=Object.keys(ROLES);
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const root=$('#root');let cur={role:'admin'};
const ico=()=>window.lucide&&lucide.createIcons();
const I=(n,c='ic')=>`<i data-lucide="${n}" class="${c}"></i>`;
function toast(msg,t='in'){const e=document.createElement('div');e.className='toast '+t;e.innerHTML=I(t=='ok'?'check-circle-2':t=='er'?'alert-circle':'info')+'<span>'+msg+'</span>';$('#toasts').appendChild(e);ico();setTimeout(()=>e.remove(),4200)}
function theme(){const d=document.documentElement;d.dataset.theme=d.dataset.theme=='light'?'dark':'light'}
if(matchMedia('(prefers-color-scheme: light)').matches)document.documentElement.dataset.theme='light';
function topbar(){return `<header class="top glass"><a href="#landing" class="logo">${'<span class="m">'+I('network')+'</span>'}NeuroForge Nexus</a><nav><a class="nb" href="#landing">Home</a><button class="nb" data-dlg="about">About</button><button class="nb" data-dlg="help">Help</button></nav><button class="ib" data-act="cmd" aria-label="Open command menu">${I('search')}</button><button class="ib" data-act="theme" aria-label="Toggle theme">${I('sun-moon')}</button><button class="pri" data-act="signin">Sign in</button></header>`}
function landing(){return topbar()+`<section class="hero"><h1>One Platform. Five Roles. One Connected Workflow.</h1><p>Enterprise Software Lifecycle and DevOps Management System: plan, build, test, release and monitor software in one place.</p></section><section class="grid" id="roles">${K.map(k=>{const r=ROLES[k];return `<button class="rc glass" style="--c:${r.c}" data-role="${k}"><span class="ri">${I(r.i)}</span><h3>${r.n}</h3><p>${r.d}</p><span class="go">Continue ${I('arrow-right')}</span></button>`}).join('')}</section>`}
function login(k){const r=ROLES[k];cur.role=k;return `<div class="center" style="--rc:${r.c}"><div class="card glass"><a class="lnk" href="#landing" style="display:inline-flex;gap:6px;align-items:center;font-size:13px">${I('arrow-left')} Back to roles</a><div style="margin-top:18px"><span class="badge">${I(r.i)} ${r.n}</span></div><h2>Welcome back</h2><p class="sub">Sign in to your ${r.n} workspace.</p><form id="lf" novalidate><div id="g1"><label for="em">Email</label><input id="em" type="email" autocomplete="email" placeholder="you@company.com"><div class="err" id="e1"></div></div><div id="g2"><label for="pw">Password</label><div class="fld"><input id="pw" type="password" autocomplete="current-password" placeholder="Enter your password"><button type="button" class="ib" data-act="eye" aria-label="Show password">${I('eye')}</button></div><div class="err" id="e2"></div></div><div class="row"><span></span><button type="button" class="lnk" data-dlg="forgot">Forgot password?</button></div><button class="pri full" id="sb">Sign In</button></form>${k=='admin'?'<p class="foot">Admin accounts are provisioned by an authorized administrator.</p>':'<p class="foot">New here? <button class="lnk" data-dlg="reg">Request access</button></p>'}</div></div>`}
let tmr,cd;
function otp(){const r=ROLES[cur.role];return `<div class="center" style="--rc:${r.c}"><div class="card glass" style="text-align:center"><div class="shield">${I('shield-check')}</div><h2 style="margin-top:0">Verify your email</h2><p class="sub" style="margin-bottom:0">Enter the ${OTP_LENGTH}-digit code sent to <b id="oe"></b>. It expires in <b id="ct">5:00</b>.</p><div class="otp" id="ob">${Array.from({length:OTP_LENGTH},(_,i)=>i).map(i=>`<input inputmode="numeric" maxlength="1" placeholder=" " aria-label="Digit ${i+1}" autocomplete="one-time-code">`).join('')}</div><div class="err" id="oer" style="margin:-10px 0 12px"></div><button class="pri full" id="ov" disabled>Verify Code ${I('arrow-right')}</button><p class="foot"><button class="lnk" id="rs" disabled>Resend code in 60s</button> · <a class="lnk" href="#login-${cur.role}">Change email</a></p></div></div>`}
function dash(k){const r=ROLES[k];cur.role=k;const d=new Date().toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});return `<div class="app" style="--rc:${r.c}"><aside class="glass" id="sd"><div class="logo"><span class="m">${I('network')}</span>NeuroForge</div>${r.nav.map((n,i)=>`<button class="ni ${i?'':'on'}" data-nav="${n[1]}">${I(n[0])}${n[1]}</button>`).join('')}<button class="me" data-act="out"><span class="av">${esc((cur.me.full_name||r.n)[0])}</span><span style="flex:1"><b style="display:block;font-size:13px">${esc(cur.me.full_name||cur.me.email)}</b><span style="font-size:12px;color:var(--mut)">Sign out</span></span>${I('log-out')}</button></aside><main><div class="bar glass"><button class="ib menu" data-act="menu" aria-label="Menu">${I('menu')}</button><h2>${r.n} Dashboard</h2><button class="pill d" data-act="cmd">${I('search')} Search <span class="kbd">Ctrl K</span></button><span class="pill d">${d}</span><button class="ib" data-act="theme" aria-label="Toggle theme">${I('sun-moon')}</button><button class="ib" data-act="bell" aria-label="Notifications">${I('bell')}</button></div><div class="tiles"><div class="stats full" id="stt"></div><section class="tile glass w6" id="pt"><h4>${I('folder')}Projects<span style="margin-left:auto">${CAN()?'<button class="pri" id="np">'+'New project</button>':''}</span></h4><div id="pl" class="empty">Loading…</div></section>${CAN()?'<section class="tile glass w6" id="tmt"><h4>'+I('network')+'Teams<span style="margin-left:auto"><button class="pri" id="nteam">New team</button></span></h4><div id="tl" class="empty">Loading…</div></section>':''}${k=='admin'?'<section class="tile glass w6"><h4>'+I('users')+'User management</h4><div id="ul" class="empty">Loading…</div></section><section class="tile glass w6"><h4>'+I('key-round')+'Roles and permissions</h4><div id="rpl" class="empty">Loading…</div></section>':''}${r.tiles.filter(t=>t[1]!=='folder'&&t[1]!=='plus-circle').map(t=>`<section class="tile glass ${t[0]}"><h4>${I(t[1])}${t[2]}</h4><div class="empty">${I(t[1])}<b>${t[3]}</b><span>${t[4]}</span></div></section>`).join('')}</div></main></div>`}
async function route(){const h=location.hash.slice(1)||'landing';let html;if(h.startsWith('dash-')&&ROLES[h.slice(5)]){const me=await guard(h.slice(5));if(!me){location.hash='landing';return}cur.me=me}
 if(h.startsWith('login-')&&ROLES[h.slice(6)])html=login(h.slice(6));
 else if(h.startsWith('board-')){const me=await guardAny();if(!me){location.hash='landing';return}cur.me=me;html=boardShell()}
 else if(h=='otp')html=otp();
 else if(h.startsWith('dash-')&&ROLES[h.slice(5)])html=dash(h.slice(5));
 else html=landing();
 clearInterval(tmr);root.innerHTML='<div class="view on">'+html+'</div>';ico();bind(h);scrollTo(0,0)}
function bind(h){
 if(h=='otp')initOtp();if(h=='dash-admin')loadUsers();if(h.startsWith('dash-')){loadProjects();loadStats();if(CAN())loadTeams();if(h=='dash-admin')loadRoles()}if(h.startsWith('board-'))loadBoard(h.slice(6));
 $$('.rc').forEach(c=>c.addEventListener('pointermove',e=>{const b=c.getBoundingClientRect();c.style.setProperty('--mx',e.clientX-b.left+'px');c.style.setProperty('--my',e.clientY-b.top+'px')}));
 const lf=$('#lf');if(lf)lf.addEventListener('submit',submitLogin);
 if(lf)$('#em').addEventListener('input',()=>clr('g1','e1'));if(lf)$('#pw').addEventListener('input',()=>clr('g2','e2'));
}
const clr=(g,e)=>{$('#'+g).classList.remove('bad');$('#'+e).textContent=''};
const bad=(g,e,m)=>{const x=$('#'+g);x.classList.remove('bad');void x.offsetWidth;x.classList.add('bad');$('#'+e).textContent=m};
const mailRe=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function submitLogin(e){e.preventDefault();const em=$('#em').value.trim(),pw=$('#pw').value;let ok=true;
 if(!em){bad('g1','e1','Email is required.');ok=false}else if(!mailRe.test(em)){bad('g1','e1','Enter a valid email address.');ok=false}
 if(!pw){bad('g2','e2','Password is required.');ok=false}if(!ok){toast('Please fix the highlighted fields.','er');return}
 doLogin(em,pw)}
function initOtp(){$('#oe').textContent=cur.email||'your email';const ins=$$('#ob input');ins[0].focus();
 ins.forEach((x,i)=>{x.addEventListener('input',()=>{x.value=x.value.replace(/\D/g,'');if(x.value&&ins[i+1])ins[i+1].focus()});
  x.addEventListener('keydown',e=>{if(e.key=='Backspace'&&!x.value&&ins[i-1]){ins[i-1].focus();ins[i-1].value=''}if(e.key=='ArrowLeft'&&ins[i-1])ins[i-1].focus();if(e.key=='ArrowRight'&&ins[i+1])ins[i+1].focus();if(e.key=='Enter')$('#ov').click()});
  x.addEventListener('paste',e=>{e.preventDefault();const t=(e.clipboardData.getData('text')||'').replace(/[\s-]/g,'');if(!isOtp(t)){$('#oer').textContent='The code must be exactly '+OTP_LENGTH+' digits.';return}[...t].forEach((c,j)=>ins[j].value=c);ins[ins.length-1].focus();upd()})});
 const upd=()=>{$('#ov').disabled=!isOtp(ins.map(i=>i.value).join(''))};ins.forEach(x=>{x.addEventListener('input',()=>{$('#oer').textContent='';upd()});x.addEventListener('keyup',upd)});upd();
 let left=300,cool=60;const ct=$('#ct'),rs=$('#rs');
 tmr=setInterval(()=>{left=Math.max(0,left-1);ct.textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0');if(cool>0){cool--;rs.textContent=cool?`Resend code in ${cool}s`:'Resend code';rs.disabled=cool>0}},1000);
 rs.onclick=async()=>{cool=60;rs.disabled=true;left=300;const r=cur.mode=='signup'?await sb.auth.resend({type:'signup',email:cur.email}):await sb.auth.signInWithOtp({email:cur.email,options:{shouldCreateUser:false}});toast(r.error?r.error.message:'A new code was sent.',r.error?'er':'ok')};
 $('#ov').onclick=()=>{const v=ins.map(i=>i.value).join('');if(!isOtp(v)){$('#oer').textContent='Enter all '+OTP_LENGTH+' digits.';$('#ob').classList.remove('bad');void $('#ob').offsetWidth;$('#ob').classList.add('bad');return}
  verifyCode(v)}}
/* dialogs */
function modal(html){const o=document.createElement('div');o.className='ov';o.innerHTML='<div class="dlg" role="dialog" aria-modal="true">'+html+'</div>';const prev=document.activeElement;const close=()=>{o.remove();prev&&prev.focus&&prev.focus()};o.addEventListener('mousedown',e=>{if(e.target==o)close()});o.addEventListener('keydown',e=>{if(e.key=='Escape')close()});document.body.appendChild(o);ico();$$('[data-close]',o).forEach(b=>b.onclick=close);const f=$('input,button',o);f&&f.focus();return{o,close}}
const DL={about:()=>modal(`<h3>About NeuroForge Nexus</h3><p class="sub" style="color:var(--mut);margin:8px 0 18px">An enterprise software lifecycle and DevOps management system with five specialized roles.</p><button class="pri" data-close>Close</button>`),
help:()=>modal(`<h3>Help</h3><p style="color:var(--mut);margin:8px 0 18px">Pick your role, sign in, then verify the ${OTP_LENGTH}-digit code sent to your email. Press Ctrl+K (or Cmd+K) anywhere to open the command menu.</p><button class="pri" data-close>Got it</button>`),
forgot:()=>{const m=modal(`<h3>Reset your password</h3><p style="color:var(--mut);margin:6px 0 4px" id="fp">We will email a ${OTP_LENGTH}-digit recovery code.</p><div id="s1"><label for="fe">Email</label><input id="fe" type="email" placeholder="you@company.com"></div><div id="s2" style="display:none"><label for="fc">Code</label><input id="fc" type="text" inputmode="numeric" maxlength="6"><label for="fn">New password</label><input id="fn" type="password" placeholder="At least 8 characters"></div><div class="err" id="fer"></div><div style="display:flex;gap:10px;margin-top:18px"><button class="pri" id="fs">Send code</button><button class="sec" data-close>Cancel</button></div>`);
 const g=i=>$('#'+i,m.o);let step=1,em='';
 g('fs').onclick=async()=>{const e=g('fer');e.textContent='';g('fs').disabled=true;
  if(step==1){em=g('fe').value.trim();if(!mailRe.test(em)){e.textContent='Enter a valid email address.';g('fs').disabled=false;return}
   const {error}=await sb.auth.resetPasswordForEmail(em);g('fs').disabled=false;if(error){e.textContent=error.message;return}
   step=2;g('s1').style.display='none';g('s2').style.display='block';g('fs').textContent='Set new password';g('fp').textContent='Enter the code we emailed you and choose a new password.';return}
  if(g('fn').value.length<8){e.textContent='Password must be at least 8 characters.';g('fs').disabled=false;return}
  const v=await sb.auth.verifyOtp({email:em,token:g('fc').value.trim(),type:'recovery'});
  if(v.error){e.textContent='That code is invalid or has expired.';g('fs').disabled=false;return}
  const u=await sb.auth.updateUser({password:g('fn').value});await sb.auth.signOut({scope:'local'});g('fs').disabled=false;
  if(u.error){e.textContent=u.error.message;return}m.close();toast('Password updated. You can sign in now.','ok')}},
reg:()=>{const m=modal(`<h3>Request access</h3><p style="color:var(--mut);margin:6px 0 0">Role: <b>${ROLES[cur.role].n}</b>. An administrator approves new accounts.</p><label for="rn">Full name</label><input id="rn" type="text"><label for="re">Email</label><input id="re" type="email"><label for="rp">Password</label><input id="rp" type="password" placeholder="At least 8 characters"><div class="pbar" style="margin-top:6px"><i id="pwb" style="width:0"></i></div><div class="mut" id="pwt"></div><label for="rc">Confirm password</label><input id="rc" type="password"><label style="display:flex;gap:8px;align-items:center;font-weight:450"><input id="rt" type="checkbox"> I accept the terms and conditions</label><div class="err" id="rer"></div><div style="display:flex;gap:10px;margin-top:16px"><button class="pri" id="rb">Create account</button><button class="sec" data-close>Cancel</button></div>`);
 $('#rp',m.o).oninput=e=>{const v=e.target.value;const n=[v.length>=8,/[a-z]/.test(v)&&/[A-Z]/.test(v),/\d/.test(v),/[^A-Za-z0-9]/.test(v)].filter(Boolean).length;$('#pwb',m.o).style.width=(v?n*25:0)+'%';$('#pwt',m.o).textContent=v?['Weak','Weak','Fair','Good','Strong'][n]:''};
 $('#rb',m.o).onclick=async()=>{const g=i=>$('#'+i,m.o),e=g('rer');let msg='';
  if(!g('rn').value.trim())msg='Full name is required.';else if(!mailRe.test(g('re').value.trim()))msg='Enter a valid email address.';else if(g('rp').value.length<8)msg='Password must be at least 8 characters.';else if(g('rp').value!==g('rc').value)msg='Passwords do not match.';else if(!g('rt').checked)msg='Please accept the terms.';
  e.textContent=msg;if(msg)return;const em=g('re').value.trim();g('rb').disabled=true;const {error}=await sb.auth.signUp({email:em,password:g('rp').value,options:{data:{full_name:g('rn').value.trim(),requested_role:ROLES[cur.role].db}}});if(error){e.textContent=error.message;g('rb').disabled=false;return}cur.email=em;cur.mode='signup';m.close();toast('Account created. Enter the code we emailed you.','ok');location.hash='otp'}}};
/* command menu */
function cmd(){const items=[['Home','home','#landing'],...K.map(k=>['Sign in as '+ROLES[k].n,ROLES[k].i,'#login-'+k]),['Toggle theme','sun-moon','theme']];
 const m=modal(`<div style="margin:-26px"><div class="cmd" style="width:100%;box-shadow:none;border:0"><input id="cq" type="text" placeholder="Type a command…" aria-label="Command search"><div id="cl"></div></div></div>`);
 const dl=m.o.firstChild;dl.style.padding='26px';dl.style.width='min(540px,100%)';let sel=0,list=[];
 const draw=()=>{const q=$('#cq',m.o).value.toLowerCase();list=items.filter(i=>i[0].toLowerCase().includes(q));sel=Math.min(sel,Math.max(0,list.length-1));$('#cl',m.o).innerHTML=list.map((x,i)=>`<button class="${i==sel?'on':''}" data-i="${i}">${I(x[1])}${x[0]}</button>`).join('')||'<p style="padding:14px 18px;color:var(--mut)">No results.</p>';ico();$$('#cl button',m.o).forEach(b=>b.onclick=()=>run(+b.dataset.i))};
 const run=i=>{const x=list[i];if(!x)return;m.close();x[2]=='theme'?theme():location.hash=x[2]};
 $('#cq',m.o).addEventListener('input',draw);$('#cq',m.o).addEventListener('keydown',e=>{if(e.key=='ArrowDown'){sel=Math.min(sel+1,list.length-1);draw();e.preventDefault()}if(e.key=='ArrowUp'){sel=Math.max(0,sel-1);draw();e.preventDefault()}if(e.key=='Enter')run(sel)});draw()}
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()=='k'){e.preventDefault();if(!$('.ov'))cmd()}});
document.addEventListener('click',e=>{const t=e.target.closest('[data-role],[data-act],[data-dlg],[data-nav]');if(!t)return;
 if(t.dataset.role){const k=t.dataset.role;$$('.rc').forEach(c=>c.classList.add(c==t?'sel':'dim'));setTimeout(()=>location.hash='login-'+k,380)}
 else if(t.dataset.dlg)DL[t.dataset.dlg]();
 else if(t.dataset.nav)navTo(t.dataset.nav,t)
 else{const a=t.dataset.act;if(a=='theme')theme();else if(a=='cmd')cmd();else if(a=='signin'){document.getElementById('roles').scrollIntoView({behavior:'smooth'})}
 else if(a=='eye'){const p=$('#pw'),s=p.type=='password';p.type=s?'text':'password';t.innerHTML=I(s?'eye-off':'eye');ico()}
 else if(a=='out'){sb.auth.signOut().then(()=>{toast('Signed out.','ok');location.hash='landing'})}
 else if(a=='menu')$('#sd').classList.toggle('open');
 else if(a=='bell')toast('No notifications.','in')}});
window.addEventListener('hashchange',route);
/* network background */
(function(){const c=$('#net'),x=c.getContext('2d');let w,h,P=[];const rm=matchMedia('(prefers-reduced-motion: reduce)').matches;
 function rs(){w=c.width=innerWidth;h=c.height=innerHeight;P=Array.from({length:Math.min(60,Math.floor(w*h/22000))},()=>({x:Math.random()*w,y:Math.random()*h,vx:(Math.random()-.5)*.25,vy:(Math.random()-.5)*.25}))}
 function f(){x.clearRect(0,0,w,h);const l=document.documentElement.dataset.theme=='light';x.fillStyle=l?'rgba(80,90,200,.5)':'rgba(170,185,255,.6)';
  for(const p of P){if(!rm){p.x+=p.vx;p.y+=p.vy;if(p.x<0||p.x>w)p.vx*=-1;if(p.y<0||p.y>h)p.vy*=-1}x.beginPath();x.arc(p.x,p.y,1.6,0,6.3);x.fill()}
  for(let i=0;i<P.length;i++)for(let j=i+1;j<P.length;j++){const d=Math.hypot(P[i].x-P[j].x,P[i].y-P[j].y);if(d<140){x.strokeStyle=(l?'rgba(80,90,200,':'rgba(140,150,255,')+(.2*(1-d/140))+')';x.beginPath();x.moveTo(P[i].x,P[i].y);x.lineTo(P[j].x,P[j].y);x.stroke()}}
  if(!rm)requestAnimationFrame(f)}
 addEventListener('resize',()=>{rs();rm&&f()});rs();f()})();
const isOtp=v=>new RegExp('^[0-9]{'+OTP_LENGTH+'}$').test(v);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function doLogin(em,pw){const b=$('#sb');b.disabled=true;b.innerHTML='<span class="spin"></span> Signing in…';
 try{const {data,error}=await sb.auth.signInWithPassword({email:em,password:pw});if(error)throw error;
  const {data:p}=await sb.from('profiles').select('role,account_status').eq('id',data.user.id).single();
  const deny=!p||!p.role||p.account_status!=='active'?(p&&p.account_status=='suspended'?'This account is suspended.':'Your account is awaiting administrator approval.'):p.role!==ROLES[cur.role].db?'This is not a '+ROLES[cur.role].n+' account.':'';
  if(deny||REQUIRE_EMAIL_OTP)await sb.auth.signOut({scope:'local'});
  if(deny)throw new Error(deny);
  if(!REQUIRE_EMAIL_OTP){toast('Signed in.','ok');location.hash='dash-'+cur.role;return}
  const {error:oe}=await sb.auth.signInWithOtp({email:em,options:{shouldCreateUser:false}});if(oe)throw oe;
  cur.email=em;cur.mode='email';toast('We emailed you a code.','ok');location.hash='otp'}
 catch(e){toast(e.message||'Sign in failed.','er');b.disabled=false;b.textContent='Sign In'}}
async function verifyCode(v){if(!isOtp(v)){$('#oer').textContent='The code must be exactly '+OTP_LENGTH+' digits.';return}const b=$('#ov');b.disabled=true;
 const {data,error}=await sb.auth.verifyOtp({email:cur.email,token:v,type:cur.mode=='signup'?'signup':'email'});b.disabled=false;
 if(error){$('#oer').textContent='That code is invalid or has expired.';const o=$('#ob');o.classList.remove('bad');void o.offsetWidth;o.classList.add('bad');return}
 const {data:p}=await sb.from('profiles').select('role,account_status').eq('id',data.user.id).single();
 if(!p||!p.role||p.account_status!=='active'){await sb.auth.signOut({scope:'local'});toast('Email verified. Your account is awaiting administrator approval.','ok');location.hash='landing';return}
 const k=K.find(x=>ROLES[x].db===p.role);toast('Welcome back.','ok');location.hash='dash-'+k}
async function guard(k){const {data:{session}}=await sb.auth.getSession();if(!session){toast('Please sign in first.','er');return null}
 const {data:p}=await sb.from('profiles').select('full_name,email,role,account_status').eq('id',session.user.id).single();
 if(!p||p.account_status!=='active'||p.role!==ROLES[k].db){toast('You do not have access to that area.','er');return null}p.id=session.user.id;return p}
async function loadUsers(){const el=$('#ul');if(!el)return;
 const {data,error}=await sb.from('profiles').select('id,full_name,email,role,requested_role,account_status,email_verified').order('created_at',{ascending:false});
 if(error){el.textContent=error.message;return}
 el.className='';el.style.cssText='width:100%;overflow-x:auto';
 el.innerHTML='<table style="width:100%;border-collapse:collapse;font-size:13.5px;text-align:left"><tr style="color:var(--mut)"><th style="padding:6px 8px">Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr>'+data.map(u=>{const r=u.role||u.requested_role;const act=u.id==cur.me.id?'':u.account_status=='active'?`<button class="sec" data-uid="${u.id}" data-st="suspended">Suspend</button>`:r?`<button class="sec" data-uid="${u.id}" data-st="active">Approve as ${esc(r)}</button>`:'';return `<tr style="border-top:1px solid var(--bd)"><td style="padding:12px 8px"><span style="display:flex;gap:10px;align-items:center"><span class="av" style="width:30px;height:30px;font-size:12px">${esc((u.full_name||u.email)[0]).toUpperCase()}</span><b>${esc(u.full_name||'-')}</b></span></td><td>${esc(u.email)}<div class="mut">${u.email_verified?'verified':'⚠ unverified'}</div></td><td><span class="chip2 info">${esc(u.role||'requested: '+(u.requested_role||'none'))}</span></td><td><span class="chip2 ${u.account_status=='active'?'ok':u.account_status=='pending'?'warn':'bad'}">${u.account_status}</span></td><td>${act}${u.id!=cur.me.id&&u.account_status=='active'?` <select class="sel" data-uid="${u.id}" aria-label="Change role">${DBR.map(r=>opt(r,r,u.role==r)).join('')}</select>`:''}</td></tr>`}).join('')+'</table>';
 el.onchange=async e=>{const s=e.target.closest('select[data-uid]');if(!s)return;const u=data.find(x=>x.id==s.dataset.uid);if(s.value==u.role)return;if(!confirm('Change '+(u.full_name||u.email)+' to '+s.value+'?')){s.value=u.role;return}const {error}=await sb.rpc('admin_set_role',{target:u.id,new_role:s.value,new_status:'active'});if(error){toast(error.message,'er');s.value=u.role;return}toast('Role updated.','ok');loadUsers()};
 el.onclick=async e=>{const b=e.target.closest('button[data-uid]');if(!b)return;const u=data.find(x=>x.id==b.dataset.uid);b.disabled=true;
  const {error}=await sb.rpc('admin_set_role',{target:u.id,new_role:u.role||u.requested_role,new_status:b.dataset.st});
  if(error){toast(error.message,'er');b.disabled=false;return}toast('User updated.','ok');loadUsers()}}

const CAN=()=>cur.me&&['admin','project_manager'].includes(cur.me.role);
const ST={planning:'Planning',active:'Active',on_hold:'On hold',completed:'Completed'};
const FS='width:100%;padding:12px 14px;border-radius:12px;background:var(--inp);border:1px solid var(--bd);color:var(--tx);font:inherit';
async function loadProjects(){const el=$('#pl');if(!el)return;const nb=$('#np');if(nb)nb.onclick=()=>projectForm();
 const {data,error}=await sb.from('projects').select('id,name,project_key,description,status,start_date,end_date,owner_id,project_manager_id,created_at').order('created_at',{ascending:false});
 if(error){el.textContent=error.message;return}cur.projects=data;
 if(!data.length){el.innerHTML=I('folder')+'<b>No projects yet</b><span>'+(CAN()?'Create your first project to get started.':'Projects you are added to will appear here.')+'</span>';ico();return}
 el.className='';el.style.cssText='width:100%';
 el.innerHTML=`<div class="fb" style="margin-bottom:12px"><input id="pq" type="text" placeholder="Search projects" aria-label="Search projects"><select id="pf" aria-label="Status">${opt('','All statuses',true)}${Object.entries(ST).map(([k,v])=>opt(k,v)).join('')}</select></div><div id="pg2"></div>`;
 const draw=()=>{const q=$('#pq').value.toLowerCase(),f=$('#pf').value;const v=data.filter(p=>(!f||p.status==f)&&(!q||(p.name+' '+p.project_key+' '+p.description).toLowerCase().includes(q)));
  $('#pg2').innerHTML=v.length?'<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px">'+v.map(p=>`<button class="sec" style="text-align:left;display:flex;flex-direction:column;gap:6px" data-pid="${p.id}"><span style="display:flex;justify-content:space-between;gap:8px"><b>${esc(p.name)}</b><span class="kbd">${esc(p.project_key)}</span></span><span style="color:var(--mut);font-size:13px">${esc(p.description||'No description')}</span><span style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--mut)"><span class="chip2 info">${ST[p.status]}</span><span>${new Date(p.created_at).toLocaleDateString()}${p.owner_id==cur.me.id?' · yours':p.project_manager_id==cur.me.id?' · managing':''}</span></span></button>`).join('')+'</div>':'<p class="mut">No projects match.</p>'};
 $('#pq').oninput=draw;$('#pf').onchange=draw;draw();
 $('#pg2').onclick=e=>{const b=e.target.closest('[data-pid]');if(b)openProject(data.find(x=>x.id==b.dataset.pid))}}
function projectForm(p){const ed=!!p;const m=modal(`<h3>${ed?'Edit project':'New project'}</h3><label for="pn">Project name</label><input id="pn" type="text" value="${ed?esc(p.name):''}"><label for="pk">Project key</label><input id="pk" type="text" maxlength="10" placeholder="e.g. NEXUS" value="${ed?esc(p.project_key):''}" ${ed?'disabled':''}><label for="pd2">Description</label><input id="pd2" type="text" value="${ed?esc(p.description):''}"><label for="ps">Status</label><select id="ps" style="${FS}">${Object.entries(ST).map(([k,v])=>`<option value="${k}" ${ed&&p.status==k?'selected':''}>${v}</option>`).join('')}</select><div style="display:flex;gap:10px"><div style="flex:1"><label for="sd">Start date</label><input id="sd" type="date" style="${FS}" value="${ed&&p.start_date||''}"></div><div style="flex:1"><label for="ed">End date</label><input id="ed" type="date" style="${FS}" value="${ed&&p.end_date||''}"></div></div><div class="err" id="fe2"></div><div style="display:flex;gap:10px;margin-top:18px"><button class="pri" id="sv">${ed?'Save changes':'Create project'}</button><button class="sec" data-close>Cancel</button></div>`);
 const g=i=>$('#'+i,m.o);g('sv').onclick=async()=>{const e=g('fe2');const v={name:g('pn').value.trim(),description:g('pd2').value.trim(),status:g('ps').value,start_date:g('sd').value||null,end_date:g('ed').value||null};const key=g('pk').value.trim().toUpperCase();let msg='';
  if(v.name.length<3)msg='Project name must be at least 3 characters.';else if(!ed&&!/^[A-Z][A-Z0-9]{1,9}$/.test(key))msg='Key: 2 to 10 letters or digits, starting with a letter.';else if(v.start_date&&v.end_date&&v.end_date<v.start_date)msg='End date must be after the start date.';
  e.textContent=msg;if(msg)return;g('sv').disabled=true;
  const r=ed?await sb.from('projects').update(v).eq('id',p.id).select():await sb.from('projects').insert({...v,project_key:key}).select();
  g('sv').disabled=false;
  if(r.error||!r.data.length){e.textContent=r.error?(r.error.code=='23505'?'That project key is already used.':r.error.message):'You are not allowed to do that.';return}
  m.close();toast(ed?'Project updated.':'Project created.','ok');loadProjects()}}
async function openProject(p){const me=cur.me,mg=me.role=='admin'||((p.owner_id==me.id||p.project_manager_id==me.id)&&me.role=='project_manager');
 const m=modal(`<h3>${esc(p.name)} <span class="kbd">${esc(p.project_key)}</span></h3><p style="color:var(--mut);margin:6px 0">${esc(p.description||'No description')}</p><p style="font-size:13px;color:var(--mut)">${ST[p.status]}${p.start_date?' · '+p.start_date:''}${p.end_date?' to '+p.end_date:''}</p><h4 style="margin:16px 0 6px">Team</h4><div id="tm" style="font-size:13.5px;color:var(--mut)">Loading…</div><div id="pt2" class="mut"></div>${mg?`<label for="ae">Add member by email</label><div style="display:flex;gap:8px"><input id="ae" type="email" placeholder="member@company.com"><button class="sec" id="ab">Add</button></div><label for="at">Assign a team</label><div style="display:flex;gap:8px"><select id="at" style="${FS}">${(cur.teams||[]).map(t=>opt(t.id,t.name)).join('')||'<option value="">No teams yet</option>'}</select><button class="sec" id="atb">Assign</button></div>`:''}${me.role=='admin'?'<label for="pme">Assign Project Manager by email</label><div style="display:flex;gap:8px"><input id="pme" type="email" placeholder="manager@company.com"><button class="sec" id="pmb">Assign</button></div>':''}<div class="err" id="pe"></div><div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap"><button class="pri" id="pb">Open board</button>${mg?'<button class="sec" id="pg">Edit</button><button class="sec" id="pd">Delete</button>':''}<button class="sec" data-close>Close</button></div>`);
 const g=i=>$('#'+i,m.o);
 const team=async()=>{const {data,error}=await sb.rpc('project_team',{pid:p.id});g('tm').innerHTML=error?esc(error.message):(data||[]).map(u=>`<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0"><span>${esc(u.full_name||u.email)} · ${esc(u.role)} · ${esc(u.membership_role)}</span>${mg&&u.membership_role=='member'?`<button class="sec" data-rm="${u.user_id}">Remove</button>`:''}</div>`).join('')||'No members yet.';
  const {data:pt}=await sb.from('project_teams').select('teams(name)').eq('project_id',p.id);const tn=(pt||[]).filter(x=>x.teams).map(x=>x.teams.name);g('pt2').textContent=tn.length?'Teams: '+tn.join(', '):''};team();
 g('tm').onclick=async e=>{const b=e.target.closest('[data-rm]');if(!b)return;const {error}=await sb.from('project_members').delete().eq('project_id',p.id).eq('user_id',b.dataset.rm);if(error){g('pe').textContent=error.message;return}team()};
 g('pb').onclick=()=>{m.close();location.hash='board-'+p.id};
 const call=async(fn,args,msg,btn)=>{g('pe').textContent='';btn.disabled=true;const {error}=await sb.rpc(fn,args);btn.disabled=false;if(error){g('pe').textContent=error.message;return false}toast(msg,'ok');team();loadProjects();return true};
 if(mg){g('ab').onclick=async()=>{const em=g('ae').value.trim();if(!mailRe.test(em)){g('pe').textContent='Enter a valid email address.';return}if(await call('add_project_member',{pid:p.id,member_email:em},'Member added.',g('ab')))g('ae').value=''};
  g('atb').onclick=()=>{const t=g('at').value;if(!t){g('pe').textContent='Create a team first.';return}call('assign_team',{pid:p.id,tid:t},'Team assigned. Its members were added to the project.',g('atb'))};
  g('pg').onclick=()=>{m.close();projectForm(p)};
  let armed=false;g('pd').onclick=async()=>{if(!armed){armed=true;g('pd').textContent='Click again to confirm delete';return}const {data:d,error}=await sb.from('projects').delete().eq('id',p.id).select();if(error||!d.length){g('pe').textContent=error?error.message:'You are not allowed to delete this project.';return}m.close();toast('Project deleted.','ok');loadProjects();loadStats()}}
 if(me.role=='admin')g('pmb').onclick=async()=>{const em=g('pme').value.trim();if(!mailRe.test(em)){g('pe').textContent='Enter a valid email address.';return}if(await call('assign_project_manager',{pid:p.id,member_email:em},'Project Manager assigned.',g('pmb')))g('pme').value=''}}
/* ===== Milestone 2: tasks, sprints, Kanban, analytics ===== */
const PR={low:'#64748b',medium:'#3b82f6',high:'#f59e0b',critical:'#ef4444'};
const TS={todo:'To Do',in_progress:'In Progress',done:'Done'};
const SP=[0,1,2,3,5,8,13];
const B={p:null,sprints:[],tasks:[],team:[],sel:'all',tab:'board',q:'',pr:'',as:null,asg:''};
const rk=()=>K.find(x=>ROLES[x].db===cur.me.role);
const MG=()=>B.p&&(cur.me.role=='admin'||((B.p.owner_id==cur.me.id||B.p.project_manager_id==cur.me.id)&&cur.me.role=='project_manager'));
const pts=a=>a.reduce((n,t)=>n+t.story_points,0);
const locked=t=>{const x=B.sprints.find(y=>y.id==t.sprint_id);return !!x&&x.status=='completed'};
const sprintStats=s=>{const ts=B.tasks.filter(t=>t.sprint_id==s.id),dd=ts.filter(t=>t.status=='done');let tot=pts(ts),dn=pts(dd),n=ts.length,dnn=dd.length,co=0;
 if(s.status=='completed'&&s.committed_points!=null){tot=s.committed_points;dn=s.completed_points;n=s.committed_tasks;dnn=s.completed_tasks;co=s.carried_over_tasks||0}
 return {ts,tot,dn,n,dnn,co,pc:tot?Math.round(dn/tot*100):0}};
function tstat(){const sc=B.tasks.filter(t=>B.sel=='all'||(B.sel=='backlog'?!t.sprint_id:t.sprint_id==B.sel)),n=k=>sc.filter(t=>t.status==k).length,tp=pts(sc),pc=tp?Math.round(pts(sc.filter(t=>t.status=='done'))/tp*100):0,el=$('#tstat');
 if(el)el.innerHTML=[['Total tasks',sc.length],['Pending',sc.length-n('done')],['To Do',n('todo')],['In Progress',n('in_progress')],['Completed',n('done')],['Progress (points)',pc+'%']].map(x=>`<div class="stat"><span class="mut">${x[0]}</span><b>${x[1]}</b></div>`).join('')}
const opt=(v,l,sel)=>`<option value="${v}" ${sel?'selected':''}>${esc(l)}</option>`;
async function guardAny(){const {data:{session}}=await sb.auth.getSession();if(!session){toast('Please sign in first.','er');return null}
 const {data:p}=await sb.from('profiles').select('full_name,email,role,account_status').eq('id',session.user.id).single();
 if(!p||p.account_status!=='active'||!p.role){toast('Your account is not active.','er');return null}p.id=session.user.id;return p}
function boardShell(){return `<div class="bw" style="--rc:${ROLES[rk()].c}"><div class="bar glass"><a class="ib" href="#dash-${rk()}" aria-label="Back to dashboard">${I('arrow-left')}</a><h2 id="bt">Loading…</h2><div class="tabs"><button class="tab on" data-t="board">Board</button><button class="tab" data-t="sprints">Sprints</button><button class="tab" data-t="analytics">Analytics</button><button class="tab" data-t="kafka">Kafka</button><button class="tab" data-t="cicd">CI/CD</button><button class="tab" data-t="monitoring">Monitoring</button></div><button class="ib" data-act="theme" aria-label="Toggle theme">${I('sun-moon')}</button></div><div id="bb"></div></div>`}
async function refresh(){const [s,t]=await Promise.all([sb.from('sprints').select('*').eq('project_id',B.p.id).order('start_date'),sb.from('tasks').select('*').eq('project_id',B.p.id).order('created_at')]);B.sprints=s.data||[];B.tasks=t.data||[];draw()}
async function loadBoard(pid){const [p,tm]=await Promise.all([sb.from('projects').select('*').eq('id',pid).maybeSingle(),sb.rpc('project_team',{pid})]);
 if(!p.data){toast('Project not found or no access.','er');location.hash='dash-'+rk();return}
 Object.assign(B,{p:p.data,team:tm.data||[],tab:B.startTab||'board',q:'',pr:'',as:null,asg:'',sel:'all',ks:'',cv:'overview',cp:'',bd:''});B.startTab=null;
 $('#bt').innerHTML=esc(B.p.name)+' <span class="kbd">'+esc(B.p.project_key)+'</span>';
 $$('.tab').forEach(b=>b.onclick=()=>{B.tab=b.dataset.t;draw()});
 await refresh();const a=B.sprints.find(x=>x.status=='active');if(a){B.sel=a.id;draw()}}
function draw(){clearInterval(B.kt);$$('.tab').forEach(b=>b.classList.toggle('on',b.dataset.t==B.tab));const bb=$('#bb');
 bb.ondragstart=e=>{const c=e.target.closest('.tk');if(c)e.dataTransfer.setData('text/plain',c.dataset.tid)};
 bb.ondragover=e=>{const c=e.target.closest('.col');if(c){e.preventDefault();c.classList.add('over')}};
 bb.ondragleave=e=>{const c=e.target.closest('.col');if(c&&!c.contains(e.relatedTarget))c.classList.remove('over')};
 bb.ondrop=e=>{const c=e.target.closest('.col');if(!c)return;e.preventDefault();c.classList.remove('over');move(e.dataTransfer.getData('text/plain'),c.dataset.st)};
 B.tab=='board'?renderBoard():B.tab=='sprints'?renderSprints():B.tab=='kafka'?renderKafka():B.tab=='cicd'?renderCicd():B.tab=='monitoring'?renderMonitoring():renderAnalytics();ico()}
const vis=()=>B.tasks.filter(t=>(B.sel=='all'||(B.sel=='backlog'?!t.sprint_id:t.sprint_id==B.sel))&&(!B.pr||t.priority==B.pr)&&(!B.asg||(B.asg=='me'?t.assignee_id==cur.me.id:B.asg=='none'?!t.assignee_id:t.assignee_id==B.asg))&&(!B.q||(t.title+' '+t.description).toLowerCase().includes(B.q)));
const who=id=>{const u=B.team.find(x=>x.user_id==id);return u?(u.full_name||u.email):''};
function renderBoard(){const bb=$('#bb');
 bb.innerHTML=`<div class="fb"><select id="fs" aria-label="Sprint">${opt('all','All tasks',B.sel=='all')}${opt('backlog','Backlog',B.sel=='backlog')}${B.sprints.map(x=>opt(x.id,x.name+' ('+x.status+')',B.sel==x.id)).join('')}</select><input id="fq" type="text" placeholder="Search tasks" value="${esc(B.q)}"><select id="fa" aria-label="Assignee">${opt('','All assignees',!B.asg)}${opt('me','My tasks',B.asg=='me')}${opt('none','Unassigned',B.asg=='none')}${B.team.map(u=>opt(u.user_id,u.full_name||u.email,B.asg==u.user_id)).join('')}</select><select id="fp" aria-label="Priority">${opt('','All priorities',!B.pr)}${Object.keys(PR).map(k=>opt(k,k,B.pr==k)).join('')}</select>${MG()?'<button class="pri" id="nt">'+'New task</button>':''}</div><div class="stats" id="tstat"></div><div id="cols" style="margin-top:14px"></div>`;
 $('#fs').onchange=e=>{B.sel=e.target.value;cols()};$('#fp').onchange=e=>{B.pr=e.target.value;cols()};$('#fa').onchange=e=>{B.asg=e.target.value;cols()};$('#fq').oninput=e=>{B.q=e.target.value.toLowerCase();cols()};
 if(MG())$('#nt').onclick=()=>taskForm(null,'todo');cols()}
function cols(){tstat();const v=vis();$('#cols').innerHTML='<div class="kb">'+Object.keys(TS).map(st=>{const a=v.filter(t=>t.status==st);return `<div class="col glass" data-st="${st}"><h4>${TS[st]} <span class="kbd">${a.length}</span><span class="kbd">${pts(a)} pts</span>${MG()?`<button class="ib" style="margin-left:auto" data-add="${st}" aria-label="Add task to ${TS[st]}">${I('plus')}</button>`:''}</h4>${a.map(t=>`<div class="tk" tabindex="0" draggable="${(MG()||t.assignee_id==cur.me.id)&&!locked(t)}" data-tid="${t.id}" style="--pc:${PR[t.priority]}"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(t.title)}</b><span class="kbd">${t.story_points} pt</span></div><div class="mut">${esc(B.p.project_key)}-${t.task_number} · ${t.priority}${t.due_date?' · due '+t.due_date:''}</div><div class="mut" style="margin-top:6px;display:flex;gap:6px;align-items:center">${t.assignee_id?`<span class="av" style="width:22px;height:22px;font-size:10px">${esc((who(t.assignee_id)||'?')[0])}</span>${esc(who(t.assignee_id))}`:'Unassigned'}${t.sprint_id?' · '+esc((B.sprints.find(x=>x.id==t.sprint_id)||{}).name||''):''}</div></div>`).join('')||'<p class="mut" style="margin-top:14px">No tasks here.</p>'}</div>`}).join('')+'</div>';ico();
 $('#cols').onclick=e=>{const a=e.target.closest('[data-add]');if(a)return taskForm(null,a.dataset.add);const c=e.target.closest('.tk');if(c)openTask(B.tasks.find(x=>x.id==c.dataset.tid))}}
async function move(id,st){const t=B.tasks.find(x=>x.id==id);if(!t||t.status==st)return;
 if(!(MG()||t.assignee_id==cur.me.id)){toast('Only the assignee or a project manager can move this task.','er');return}
 if(locked(t)){toast('Tasks in a completed sprint are locked.','er');return}
 const old=t.status;t.status=st;cols();
 const {data,error}=await sb.from('tasks').update({status:st}).eq('id',id).select();
 if(error||!data.length){t.status=old;cols();toast(error?error.message:'You are not allowed to move this task.','er');return}Object.assign(t,data[0]);cols()}
function taskForm(t,st){const ed=!!t;const mem=B.team;const m=modal(`<h3>${ed?'Edit task':'New task'}</h3><label for="tt">Title</label><input id="tt" type="text" value="${ed?esc(t.title):''}"><label for="td">Description</label><textarea id="td" rows="3" style="${FS};resize:vertical">${ed?esc(t.description):''}</textarea><div style="display:flex;gap:10px"><div style="flex:1"><label for="ta">Assignee</label><select id="ta" style="${FS}">${opt('','Unassigned',!ed||!t.assignee_id)}${mem.map(u=>opt(u.user_id,u.full_name||u.email,ed&&t.assignee_id==u.user_id)).join('')}</select></div><div style="flex:1"><label for="ts">Sprint</label><select id="ts" style="${FS}">${opt('','Backlog',!ed||!t.sprint_id)}${B.sprints.filter(x=>x.status!='completed'||(ed&&x.id==t.sprint_id)).map(x=>opt(x.id,x.name,ed?t.sprint_id==x.id:B.sel==x.id)).join('')}</select></div></div><div style="display:flex;gap:10px"><div style="flex:1"><label for="tp">Priority</label><select id="tp" style="${FS}">${Object.keys(PR).map(k=>opt(k,k,ed?t.priority==k:k=='medium')).join('')}</select></div><div style="flex:1"><label for="tg">Story points</label><select id="tg" style="${FS}">${SP.map(n=>opt(n,n,ed&&t.story_points==n)).join('')}</select></div></div><div style="display:flex;gap:10px"><div style="flex:1"><label for="tx">Status</label><select id="tx" style="${FS}">${Object.entries(TS).map(([k,v])=>opt(k,v,(ed?t.status:st)==k)).join('')}</select></div><div style="flex:1"><label for="tu">Due date</label><input id="tu" type="date" style="${FS}" value="${ed&&t.due_date||''}"></div></div><div class="err" id="te"></div><div style="display:flex;gap:10px;margin-top:18px"><button class="pri" id="tv">${ed?'Save changes':'Create task'}</button><button class="sec" data-close>Cancel</button></div>`);
 const g=i=>$('#'+i,m.o);if(ed&&locked(t)){['ts','tg','tx'].forEach(i=>g(i).disabled=true);g('te').textContent='This task belongs to a completed sprint: its sprint, status and story points are locked.'}g('tv').onclick=async()=>{const v={title:g('tt').value.trim(),description:g('td').value.trim(),assignee_id:g('ta').value||null,sprint_id:g('ts').value||null,priority:g('tp').value,story_points:+g('tg').value,status:g('tx').value,due_date:g('tu').value||null};
  if(v.title.length<3){g('te').textContent='Title must be at least 3 characters.';return}g('tv').disabled=true;
  const r=ed?await sb.from('tasks').update(v).eq('id',t.id).select():await sb.from('tasks').insert({...v,project_id:B.p.id}).select();g('tv').disabled=false;
  if(r.error||!r.data.length){g('te').textContent=r.error?r.error.message:'You are not allowed to do that.';return}m.close();toast(ed?'Task updated.':'Task created.','ok');refresh()}}
function openTask(t){const can=(MG()||t.assignee_id==cur.me.id)&&!locked(t);const m=modal(`<h3>${esc(t.title)} <span class="kbd">${esc(B.p.project_key)}-${t.task_number}</span></h3><p style="color:var(--mut);margin:6px 0">${esc(t.description||'No description')}</p><p class="mut">${t.priority} priority · ${t.story_points} pts${t.due_date?' · due '+t.due_date:''} · ${t.assignee_id?esc(who(t.assignee_id)):'Unassigned'}</p>${can?`<label for="os">Status</label><select id="os" style="${FS}">${Object.entries(TS).map(([k,v])=>opt(k,v,t.status==k)).join('')}</select>`:`<p class="mut">Status: ${TS[t.status]}</p>`}<h4 style="margin:16px 0 6px">History</h4><div id="oh" class="mut">Loading…</div><div class="err" id="oe2"></div><div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap">${MG()?'<button class="pri" id="oe">Edit</button><button class="sec" id="od">Delete</button>':''}<button class="sec" data-close>Close</button></div>`);
 const g=i=>$('#'+i,m.o);
 sb.from('task_status_history').select('from_status,to_status,changed_at,changed_by').eq('task_id',t.id).order('changed_at').then(({data})=>{g('oh').innerHTML=(data||[]).map(h=>`<div>${new Date(h.changed_at).toLocaleString()}: ${h.from_status?TS[h.from_status]+' → ':'created as '}${TS[h.to_status]}${h.changed_by?' by '+esc(who(h.changed_by)||'user'):''}</div>`).join('')||'No history.'});
 if(can)g('os').onchange=async e=>{await move(t.id,e.target.value);m.close()};
 if(MG()){g('oe').onclick=()=>{m.close();taskForm(t)};let a=false;g('od').onclick=async()=>{if(!a){a=true;g('od').textContent='Click again to confirm delete';return}const {data,error}=await sb.from('tasks').delete().eq('id',t.id).select();if(error||!data.length){g('oe2').textContent=error?error.message:'Not allowed.';return}m.close();toast('Task deleted.','ok');refresh()}}}
function renderSprints(){const bb=$('#bb');
 bb.innerHTML=`<div class="fb">${MG()?'<button class="pri" id="ns">New sprint</button>':''}</div><div id="sl" style="display:grid;gap:14px"></div>`;if(MG())$('#ns').onclick=()=>sprintForm();
 $('#sl').innerHTML=B.sprints.slice().reverse().map(s=>{const ss=sprintStats(s),tot=ss.tot,dn=ss.dn,pc=ss.pc;
  return `<section class="tile glass" style="min-height:0"><h4 style="color:var(--tx);font-size:16px">${esc(s.name)} <span class="kbd">${s.status}</span><span style="margin-left:auto;display:flex;gap:8px">${MG()&&s.status=='planned'?`<button class="sec" data-sa="start" data-id="${s.id}">Start</button>`:''}${MG()&&s.status=='active'?`<button class="sec" data-sa="complete" data-id="${s.id}">Complete</button>`:''}${MG()&&s.status!='completed'?`<button class="sec" data-sa="edit" data-id="${s.id}">Edit</button>`:''}</span></h4><p class="mut">${esc(s.goal||'No goal set')} · ${s.start_date} to ${s.end_date}</p><div class="pbar"><i style="width:${pc}%"></i></div><p class="mut">${ss.n} tasks · ${ss.dnn} done · ${dn}/${tot} points (${pc}%)${ss.co?' · '+ss.co+' carried over to backlog':''}</p></section>`}).join('')||`<div class="empty tile glass">${I('git-branch')}<b>No sprints yet</b><span>${MG()?'Create a sprint to start planning work.':'Sprints will appear once a project manager creates them.'}</span></div>`;ico();
 $('#sl').onclick=async e=>{const b=e.target.closest('[data-sa]');if(!b)return;const s=B.sprints.find(x=>x.id==b.dataset.id);if(b.dataset.sa=='edit')return sprintForm(s);
  b.disabled=true;const {error}=await sb.rpc(b.dataset.sa=='start'?'start_sprint':'complete_sprint',{sid:s.id});if(error){toast(error.message,'er');b.disabled=false;return}toast(b.dataset.sa=='start'?'Sprint started.':'Sprint completed. Unfinished tasks returned to the backlog.','ok');if(b.dataset.sa=='start')B.sel=s.id;refresh()}}
function sprintForm(s){const ed=!!s;const m=modal(`<h3>${ed?'Edit sprint':'New sprint'}</h3><label for="sn">Name</label><input id="sn" type="text" value="${ed?esc(s.name):''}"><label for="sg">Goal</label><input id="sg" type="text" value="${ed?esc(s.goal):''}"><div style="display:flex;gap:10px"><div style="flex:1"><label for="s1">Start date</label><input id="s1" type="date" style="${FS}" value="${ed?s.start_date:''}"></div><div style="flex:1"><label for="s2">End date</label><input id="s2" type="date" style="${FS}" value="${ed?s.end_date:''}"></div></div><div class="err" id="se"></div><div style="display:flex;gap:10px;margin-top:18px"><button class="pri" id="sv2">${ed?'Save changes':'Create sprint'}</button><button class="sec" data-close>Cancel</button></div>`);
 const g=i=>$('#'+i,m.o);g('sv2').onclick=async()=>{const v={name:g('sn').value.trim(),goal:g('sg').value.trim(),start_date:g('s1').value,end_date:g('s2').value};let msg='';
  if(v.name.length<2)msg='Sprint name is required.';else if(!v.start_date||!v.end_date)msg='Choose start and end dates.';else if(v.end_date<=v.start_date)msg='End date must be after the start date.';g('se').textContent=msg;if(msg)return;g('sv2').disabled=true;
  const r=ed?await sb.from('sprints').update(v).eq('id',s.id).select():await sb.from('sprints').insert({...v,project_id:B.p.id}).select();g('sv2').disabled=false;
  if(r.error||!r.data.length){g('se').textContent=r.error?r.error.message:'Not allowed.';return}m.close();toast(ed?'Sprint updated.':'Sprint created.','ok');refresh()}}
async function renderAnalytics(){const bb=$('#bb');const S=B.sprints;
 if(!S.length){bb.innerHTML=`<div class="empty tile glass">${I('bar-chart-3')}<b>No sprint data yet</b><span>Create a sprint and add tasks with story points to see burndown and velocity.</span></div>`;return}
 const s=S.find(x=>x.id==B.as)||S.find(x=>x.id==B.sel)||S.find(x=>x.status=='active')||S[S.length-1];B.as=s.id;
 const ss=sprintStats(s),ts=ss.ts,tot=ss.tot,dn=ss.dn,pc=ss.pc;
 const left=Math.max(0,Math.ceil((new Date(s.end_date+'T23:59:59')-new Date())/864e5));
 const done=S.filter(x=>x.status=='completed').map(x=>({n:x.name,v:sprintStats(x).dn}));
 const avg=done.length?Math.round(done.reduce((a,x)=>a+x.v,0)/done.length*10)/10:0,mx=Math.max(1,...done.map(x=>x.v));
 bb.innerHTML=`<div class="fb"><select id="as" aria-label="Sprint">${S.map(x=>opt(x.id,x.name+' ('+x.status+')',x.id==s.id)).join('')}</select></div><div class="stats"><div class="stat"><span class="mut">Total points</span><b>${tot}</b></div><div class="stat"><span class="mut">Completed</span><b>${dn}</b></div><div class="stat"><span class="mut">Remaining</span><b>${tot-dn}</b></div><div class="stat"><span class="mut">Progress (burned down)</span><b>${pc}%</b></div><div class="stat"><span class="mut">Days left</span><b>${s.status=='completed'?'-':left}</b></div><div class="stat"><span class="mut">To Do tasks</span><b>${ts.filter(t=>t.status=='todo').length}</b></div><div class="stat"><span class="mut">In Progress tasks</span><b>${ts.filter(t=>t.status=='in_progress').length}</b></div><div class="stat"><span class="mut">Completed tasks</span><b>${ss.dnn}</b></div><div class="stat"><span class="mut">Completed sprints</span><b>${done.length}</b></div><div class="stat"><span class="mut">Velocity (last sprint)</span><b>${done.length?done[done.length-1].v:'-'}</b></div><div class="stat"><span class="mut">Velocity (average)</span><b>${done.length?avg:'-'}</b></div></div><section class="tile glass" style="min-height:0"><h4>${I('trending-down')}Burndown</h4><div id="bd" class="mut">Loading…</div></section><section class="tile glass" style="min-height:0"><h4>${I('gauge')}Velocity${done.length?' · average '+avg+' pts':''}</h4>${done.length?`<div style="display:flex;gap:14px;align-items:flex-end;height:160px;padding-top:10px">${done.map(x=>`<div style="flex:1;text-align:center"><div class="mut">${x.v}</div><div style="height:${Math.max(4,x.v/mx*110)}px;border-radius:8px 8px 0 0;background:linear-gradient(180deg,#8b5cf6,#3b82f6)"></div><div class="mut">${esc(x.n)}</div></div>`).join('')}</div>`:`<div class="empty">${I('gauge')}<b>No completed sprints yet</b><span>Velocity appears after you complete a sprint.</span></div>`}</section>`;ico();
 $('#as').onchange=e=>{B.as=e.target.value;renderAnalytics()};
 if(!tot){$('#bd').innerHTML='<div class="empty">'+I('trending-down')+'<b>No story points in this sprint</b><span>Assign tasks with story points to see the burndown.</span></div>';ico();return}
 const ids=ts.map(t=>t.id);const {data:h}=await sb.from('task_status_history').select('task_id,to_status,changed_at').in('task_id',ids).order('changed_at');
 const days=[];for(let d=new Date(s.start_date+'T00:00:00');d<=new Date(s.end_date+'T00:00:00');d.setDate(d.getDate()+1))days.push(new Date(d));
 const N=days.length,now=new Date();const ideal=days.map((_,i)=>N>1?tot*(1-i/(N-1)):0);
 const actual=days.map(d=>{if(d>now)return null;const e=new Date(d);e.setHours(23,59,59,999);let dd=0;for(const t of ts){let l=null;for(const x of h||[])if(x.task_id==t.id&&new Date(x.changed_at)<=e)l=x.to_status;if(l=='done')dd+=t.story_points}return tot-dd});
 const W=640,H=250,P=38,X=i=>P+i*(W-2*P)/Math.max(1,N-1),Y=v=>H-P-v/tot*(H-2*P);
 const line=a=>a.map((v,i)=>v==null?null:X(i)+','+Y(v)).filter(Boolean).join(' ');
 $('#bd').innerHTML=`<div style="overflow-x:auto"><svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:420px" role="img" aria-label="Burndown chart"><line x1="${P}" y1="${H-P}" x2="${W-P}" y2="${H-P}" stroke="var(--bd)"/><line x1="${P}" y1="${P}" x2="${P}" y2="${H-P}" stroke="var(--bd)"/><text x="6" y="${P+4}" fill="var(--mut)" font-size="11">${tot}</text><text x="14" y="${H-P+4}" fill="var(--mut)" font-size="11">0</text>${days.map((d,i)=>(N<=14||i%Math.ceil(N/14)==0)?`<text x="${X(i)}" y="${H-14}" fill="var(--mut)" font-size="10" text-anchor="middle">${d.getDate()}</text>`:'').join('')}<polyline points="${line(ideal)}" fill="none" stroke="var(--mut)" stroke-width="2" stroke-dasharray="6 5"/><polyline points="${line(actual)}" fill="none" stroke="var(--rc)" stroke-width="3"/></svg></div><p class="mut">Dashed: ideal remaining points. Solid: actual remaining points from task history (x-axis: day of month).</p>`}

/* ===== Milestone 2: Kafka event pipeline view (reads outbox / processed events / analytics written by kafka-service) ===== */
const ago=t=>{if(!t)return 'never';const x=Math.max(0,Math.round((Date.now()-new Date(t))/1000));return x<60?x+'s ago':x<3600?Math.round(x/60)+'m ago':Math.round(x/3600)+'h ago'};
function renderKafka(){const bb=$('#bb');
 if(!B.ks||!B.sprints.find(x=>x.id==B.ks))B.ks=(B.sprints.find(x=>x.id==B.sel)||B.sprints.find(x=>x.status=='active')||B.sprints[B.sprints.length-1]||{}).id||'';
 bb.innerHTML=`<div id="kf" style="display:grid;gap:14px">
  <section class="tile glass" style="min-height:0"><h4>${I('activity')}Kafka event pipeline<span class="mut" style="margin-left:auto;font-weight:400">refreshes every 3 s</span></h4><div class="stats" id="kst"></div></section>
  <section class="tile glass" style="min-height:0"><h4>${I('bar-chart-3')}Analytics processed from events<span style="margin-left:auto"><select id="ksp" aria-label="Sprint" style="${FS};width:auto">${B.sprints.map(x=>opt(x.id,x.name+' ('+x.status+')',x.id==B.ks)).join('')}</select></span></h4><div class="stats" id="kag"></div><div id="kbd" style="margin-top:12px"></div></section>
  <section class="tile glass" style="min-height:0"><h4>${I('list')}Event feed (newest first, click a row for the JSON event)</h4><div id="kfd" class="mut">Loading...</div></section></div>`;
 const sp=$('#ksp');if(sp)sp.onchange=e=>{B.ks=e.target.value;kafkaRefresh()};
 ico();kafkaRefresh();clearInterval(B.kt);B.kt=setInterval(kafkaRefresh,3000)}
function kbd(s,snaps){if(!s||!snaps.length)return '<p class="mut">No daily snapshots yet. The consumer writes one after each processed event.</p>';
 const tot=Math.max(...snaps.map(x=>x.total_points),1),key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 const days=[];for(let d=new Date(s.start_date+'T00:00:00');d<=new Date(s.end_date+'T00:00:00');d.setDate(d.getDate()+1))days.push(new Date(d));
 const N=days.length,today=key(new Date()),by={};snaps.forEach(x=>by[x.snapshot_date]=x.remaining_points);let last=null;
 const actual=days.map(d=>{const k=key(d);if(by[k]!=null)last=by[k];return k>today?null:last});
 const ideal=days.map((_,i)=>N>1?tot*(1-i/(N-1)):0);
 const W=640,H=200,P=34,x=i=>P+(N>1?i*(W-2*P)/(N-1):0),y=v=>H-P-(v/tot)*(H-2*P);
 const line=a=>a.map((v,i)=>v==null?null:(x(i)+','+y(v))).filter(Boolean).join(' ');
 return `<p class="mut" style="margin:0 0 6px">Burndown from processed daily snapshots (remaining story points)</p><svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:230px" role="img" aria-label="Burndown from Kafka-processed snapshots"><polyline fill="none" stroke="#64748b" stroke-dasharray="5 4" stroke-width="2" points="${line(ideal)}"/><polyline fill="none" stroke="#8b5cf6" stroke-width="3" points="${line(actual)}"/>${actual.map((v,i)=>v==null?'':`<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="#8b5cf6"><title>${esc(key(days[i]))}: ${v} pts remaining</title></circle>`).join('')}<text x="${P}" y="14" font-size="11" fill="currentColor">${tot} pts</text><text x="${P}" y="${H-8}" font-size="11" fill="currentColor">${esc(s.start_date)}</text><text x="${W-P}" y="${H-8}" font-size="11" text-anchor="end" fill="currentColor">${esc(s.end_date)}</text></svg><p class="mut" style="margin:4px 0 0;font-size:12px">Grey dashed = ideal, purple = actual (from events)</p>`}
async function kafkaRefresh(){if(B.tab!='kafka'||!$('#kf')){clearInterval(B.kt);return}
 const pid=B.p.id,nil='00000000-0000-0000-0000-000000000000',sid=B.ks||nil;
 const cnt=async(t,f)=>{const r=await f(sb.from(t).select('*',{count:'exact',head:true}));return r.count??0};
 const [ev,hb,pend,tot,proc,ag,sn,all,tk]=await Promise.all([
  sb.from('outbox_events').select('event_id,seq,event_type,topic,created_at,published_at,attempts,last_error,kafka_partition,kafka_offset,payload').eq('project_id',pid).order('seq',{ascending:false}).limit(20),
  sb.from('service_heartbeats').select('service,last_seen'),
  cnt('outbox_events',q=>q.eq('project_id',pid).is('published_at',null)),
  cnt('outbox_events',q=>q.eq('project_id',pid)),
  cnt('processed_events',q=>q.eq('project_id',pid).eq('consumer','nexus-analytics')),
  sb.from('sprint_analytics').select('*').eq('sprint_id',sid).maybeSingle(),
  sb.from('sprint_daily_snapshots').select('snapshot_date,remaining_points,total_points').eq('sprint_id',sid).order('snapshot_date'),
  sb.from('sprint_analytics').select('completed_points,sprint_status').eq('project_id',pid).eq('sprint_status','completed'),
  sb.from('tasks').select('status,story_points').eq('project_id',pid).eq('sprint_id',sid)]);
 if(B.tab!='kafka'||!$('#kf'))return;
 if(ev.error){$('#kst').innerHTML='';$('#kag').innerHTML='';$('#kfd').innerHTML=`<div class="empty">The Kafka tables are not available yet. Run <b>supabase/migrations/20261205130000_neuroforge_m2_kafka_events.sql</b> in the Supabase SQL editor.<br><span class="mut">${esc(ev.error.message)}</span></div>`;return}
 const ids=(ev.data||[]).map(e=>e.event_id),pr=ids.length?await sb.from('processed_events').select('event_id,kafka_partition,kafka_offset').eq('consumer','nexus-analytics').in('event_id',ids):{data:[]};
 const pm={};(pr.data||[]).forEach(p=>pm[p.event_id]=p);
 const hs={};(hb.data||[]).forEach(h=>hs[h.service]=h.last_seen);const on=t=>t&&Date.now()-new Date(t)<20000;
 const svc=(n,k)=>`<div class="stat"><span class="mut">${n}</span><b><span class="chip2 ${on(hs[k])?'ok':'bad'}">${on(hs[k])?'online':'offline'}</span></b><span class="mut" style="font-size:11px">seen ${ago(hs[k])}</span></div>`;
 const tile=(l,v)=>`<div class="stat"><span class="mut">${l}</span><b>${v}</b></div>`;
 $('#kst').innerHTML=svc('Producer (relay)','relay')+svc('Analytics consumer','consumer')+tile('Events created',tot)+tile('Waiting in outbox',pend)+tile('Processed by consumer',proc);
 const a=ag.data,vs=(all.data||[]),vel=vs.length?Math.round(vs.reduce((n,x)=>n+x.completed_points,0)/vs.length*10)/10:'-';
 if(!a)$('#kag').innerHTML='<div class="mut" style="grid-column:1/-1">No processed analytics for this sprint yet. Create or move a task while the producer and consumer are running.</div>'+tile('Completed sprints',vs.length)+tile('Avg velocity (pts)',vel);
 else{const lt=tk.data||[],lp=lt.reduce((n,t)=>n+t.story_points,0),ld=lt.filter(t=>t.status=='done'),lc=ld.reduce((n,t)=>n+t.story_points,0);
  const sync=a.sprint_status=='completed'?null:(lt.length==a.total_tasks&&ld.length==a.done_tasks&&lp==a.total_points&&lc==a.completed_points);
  $('#kag').innerHTML=tile('Total tasks',a.total_tasks)+tile('To Do',a.todo_tasks)+tile('In Progress',a.in_progress_tasks)+tile('Completed',a.done_tasks)+tile('Completed points',a.completed_points+' / '+a.total_points)+tile('Progress',a.progress_pct+'%')+tile('Completed sprints',vs.length)+tile('Avg velocity (pts)',vel)+(sync==null?'':`<div class="stat"><span class="mut">Matches live tasks</span><b><span class="chip2 ${sync?'ok':'warn'}">${sync?'in sync':'catching up'}</span></b></div>`)}
 $('#kbd').innerHTML=kbd(B.sprints.find(x=>x.id==B.ks),sn.data||[]);
 const step=(c,t)=>`<span class="chip2 ${c}">${t}</span>`;
 $('#kfd').innerHTML=(ev.data||[]).length?(ev.data).map(e=>{const p=pm[e.event_id],pl=e.payload||{},subj=pl.taskTitle?('#'+(pl.taskNumber??'')+' '+pl.taskTitle):(pl.sprintName||'sprint');
  return `<details><summary style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;cursor:pointer;padding:8px 0;border-bottom:1px solid var(--bd)"><span class="mut" style="min-width:74px">${new Date(e.created_at).toLocaleTimeString()}</span>${step('info',esc(e.event_type))}<span style="flex:1;min-width:120px;color:var(--tx)">${esc(subj)}</span>${step('ok','outbox')}${e.published_at?step('ok','published '+esc(e.topic)+' p'+e.kafka_partition+'@'+e.kafka_offset):step(e.last_error?'bad':'warn','waiting to publish'+(e.attempts?' (attempt '+e.attempts+')':''))}${p?step('ok','consumed p'+p.kafka_partition+'@'+p.kafka_offset+' · analytics updated'):(e.published_at?step('warn','waiting for consumer'):'')}</summary>${e.last_error?`<div class="mut" style="color:#ff7a8a;font-size:12px">${esc(e.last_error)}</div>`:''}<pre class="mut" style="white-space:pre-wrap;font-size:11px;margin:6px 0">${esc(JSON.stringify(pl,null,2))}</pre></details>`}).join(''):'<div class="mut">No events yet. Create a task on the Board to see its event travel through Kafka.</div>'}

/* ===== Milestone 3: CI/CD (pipelines, builds, deployments, releases). Data is written by the server-side devops-service
   (Jenkins / GitHub Actions); this screen only reads it. Pipeline definitions can be managed by admin, PM and DevOps. ===== */
const STAGES=['build','test','sonar','docker','deploy'],SL={build:'Build',test:'Test',sonar:'Sonar',docker:'Docker',deploy:'Deploy'};
const C={pipes:[],runs:[],stages:[],deps:[],rels:[],rbs:[],rtr:[],loaded:false};
// Pass/fail counts for one user's builds (attributed through the Run button). Only finished builds count toward the rate.
const svcOnline=()=>!!(C.hb&&Date.now()-new Date(C.hb.last_seen)<30000);
// What the page looks like, minus anything that changes every few seconds on its own (like the heartbeat time),
// so the screen is only redrawn when something a person can actually see has changed.
const cicdSig=()=>JSON.stringify([B.cv,B.cp,B.bd,svcOnline(),C.hb&&C.hb.info,C.pipes,C.runs,C.stages,C.deps,C.rels,C.rbs,C.rtr]);
const syncHint=(p,err)=>{const e=String(err||'');
 if(/HTTP 404/.test(e))return p.provider=='github_actions'?`The workflow file "${p.external_ref||'ci.yml'}" was not found in that repository (or the repository is private). Check the repository URL and the workflow file name.`:'Jenkins could not find that job. Check the job name.';
 if(/HTTP 40[13]|HTTP 429/.test(e))return p.provider=='github_actions'?'GitHub refused the request (rate limit or private repository). Add GITHUB_TOKEN to devops-service/.env.':'Jenkins refused the request. Check JENKINS_USER and JENKINS_TOKEN in devops-service/.env.';
 return e||'Unknown problem';};
// What the person should read next to the Run button, from the newest request for that pipeline.
const runStatus=(p,reqs,online,now=Date.now())=>{
 const lr=reqs.filter(x=>x.pipeline_id==p.id).sort((a,b)=>new Date(b.requested_at)-new Date(a.requested_at))[0];
 const pending=!!lr&&(lr.status=='requested'||lr.status=='in_progress'),age=lr?now-new Date(lr.completed_at||lr.requested_at):0;
 if(pending)return{pending:true,tone:'info',text:lr.status=='requested'?(online?'Run requested - starting...':'Run requested - waiting for devops-service (it is not running)'):'Starting '+(p.provider=='jenkins'?'the Jenkins build':'the GitHub workflow')+'...'};
 if(lr&&lr.status=='failed'&&age<30*60000)return{pending:false,tone:'bad',text:'Run failed: '+((lr.result&&lr.result.error)||'unknown reason')};
 if(lr&&lr.status=='done'&&age<10*60000){const r=lr.result||{};return{pending:false,tone:'ok',text:p.provider=='jenkins'?'Jenkins build '+(r.buildNumber?'#'+r.buildNumber+' ':'')+'started - it will appear below in a few seconds':'GitHub workflow started - the run appears below in a few seconds'}}
 return{pending:false,tone:'',text:online?'':'Run needs devops-service. Start it with: cd devops-service, then npm start'};};
const myBuildStats=(runs,uid)=>{const m=runs.filter(r=>r.triggered_by==uid),passed=m.filter(r=>r.status=='success').length,failed=m.filter(r=>r.status=='failed').length;
 return{total:m.length,passed,failed,rate:passed+failed?Math.round(passed/(passed+failed)*1000)/10:null}};
const CM=()=>MG()||(B.p&&cur.me.role=='devops'&&B.team.some(u=>u.user_id==cur.me.id));
const inTeam=role=>B.p&&cur.me.role==role&&B.team.some(u=>u.user_id==cur.me.id);
const canRun=()=>MG()||inTeam('developer');
const canReview=()=>MG()||inTeam('tester');
const canDeploy=()=>MG()||inTeam('devops');
const fdur=x=>x==null?'-':x<60?Math.round(x)+'s':Math.floor(x/60)+'m '+String(Math.round(x%60)).padStart(2,'0')+'s';
const rdur=r=>r.duration_seconds!=null?r.duration_seconds:(r.started_at&&r.finished_at?Math.round((new Date(r.finished_at)-new Date(r.started_at))/1000):null);
const scls=x=>({success:'ok',failed:'bad',running:'info',in_progress:'info',queued:'warn',pending:'warn',rolled_back:'warn'}[x]||'');
const chip=x=>`<span class="chip2 ${scls(x)}">${esc(String(x||'-').replace('_',' '))}</span>`;
const dkey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
function cicdMetrics(runs,deps,now=new Date()){
 const t0=new Date(now.getFullYear(),now.getMonth(),now.getDate()),at=r=>new Date(r.started_at||r.created_at);
 const day7=new Date(t0);day7.setDate(day7.getDate()-6);
 const day30=new Date(now);day30.setDate(day30.getDate()-30);
 const fin=runs.filter(r=>(r.status=='success'||r.status=='failed')&&at(r)>=day30),ok=fin.filter(r=>r.status=='success').length;
 const dd=deps.filter(d=>d.status=='success'&&d.duration_seconds!=null);
 const perDay=[];for(let i=0;i<7;i++){const d=new Date(day7);d.setDate(d.getDate()+i);perDay.push({k:dkey(d),l:d.toLocaleDateString(undefined,{weekday:'short'}),ok:0,bad:0,other:0})}
 runs.forEach(r=>{const x=perDay.find(p=>p.k==dkey(at(r)));if(x)r.status=='success'?x.ok++:r.status=='failed'?x.bad++:x.other++});
 return{buildsToday:runs.filter(r=>at(r)>=t0).length,builds7d:perDay.reduce((n,p)=>n+p.ok+p.bad+p.other,0),finished:fin.length,
  successRate:fin.length?Math.round(ok/fin.length*1000)/10:null,avgDeploySec:dd.length?dd.reduce((n,d)=>n+d.duration_seconds,0)/dd.length:null,stages:STAGES.length,perDay}}
async function loadCicd(){
 const pid=B.p.id,r=await Promise.all([
  sb.from('pipelines').select('*').eq('project_id',pid).order('created_at'),
  sb.from('pipeline_runs').select('*').eq('project_id',pid).order('created_at',{ascending:false}).limit(200),
  sb.from('deployments').select('*').eq('project_id',pid).order('created_at',{ascending:false}).limit(100),
  sb.from('releases').select('*').eq('project_id',pid).order('released_at',{ascending:false}).limit(100),
  sb.from('rollback_requests').select('*').eq('project_id',pid).order('requested_at',{ascending:false}).limit(20)]);
 const bad=r.find(x=>x.error);if(bad){C.err=bad.error.message;return false}
 C.err=null;[C.pipes,C.runs,C.deps,C.rels,C.rbs]=r.map(x=>x.data||[]);
 const ids=C.runs.slice(0,60).map(x=>x.id);
 C.stages=ids.length?((await sb.from('pipeline_stage_runs').select('*').in('run_id',ids)).data||[]):[];
 const hb=await sb.from('service_heartbeats').select('service,last_seen,info').eq('service','devops-service').maybeSingle();
 C.hb=hb.error?null:hb.data;
 const rq=await sb.from('run_trigger_requests').select('id,pipeline_id,status,requested_at,completed_at,result').eq('project_id',B.p.id).order('requested_at',{ascending:false}).limit(40);
 C.rtr=rq.error?[]:(rq.data||[]);
 C.loaded=true;return true}
const sdots=rid=>`<span style="display:inline-flex;gap:4px;vertical-align:middle">${STAGES.map(k=>{const x=C.stages.find(y=>y.run_id==rid&&y.stage==k),c=x?x.status:'pending';return `<span title="${SL[k]}: ${c}" style="width:10px;height:10px;border-radius:50%;background:${c=='success'?'#22c55e':c=='failed'?'#ef4444':c=='running'?'#8b5cf6':'#94a3b8'};opacity:${c=='skipped'||c=='pending'?.45:1}"></span>`}).join('')}</span>`;
const pname=id=>(C.pipes.find(x=>x.id==id)||{}).name||'-';
const when=t=>t?new Date(t).toLocaleString():'-';
function safeUrl(u){return /^https?:\/\//i.test(u||'')?u:null}
function renderCicd(){const bb=$('#bb');
 bb.innerHTML=`<div id="cc" style="display:grid;gap:14px"><div class="fb" id="cnav">${[['overview','Overview'],['pipelines','Pipelines'],['builds','Builds'],['deployments','Deployments'],['releases','Releases']].map(x=>`<button class="${B.cv==x[0]?'pri':'sec'}" data-v="${x[0]}">${x[1]}</button>`).join('')}<span class="mut" style="margin-left:auto;min-width:170px;text-align:right;font-variant-numeric:tabular-nums" id="cst"></span></div><div id="cbody"><p class="mut">Loading...</p></div></div>`;
 $('#cnav').onclick=e=>{const b=e.target.closest('[data-v]');if(!b)return;B.cv=b.dataset.v;renderCicd()};
 ico();C.sig='';cicdRefresh(true);
 clearInterval(B.kt);B.kt=setInterval(()=>cicdRefresh(false),5000)} // one timer only: switching sub-tabs used to stack up extra timers
async function cicdRefresh(first){if(B.tab!='cicd'||!$('#cc')){clearInterval(B.kt);return}
 if(C.busy){if(first)C.again=true;return}
 C.busy=true;
 try{
  const ok=await loadCicd();if(B.tab!='cicd'||!$('#cc'))return;
  const st=$('#cst');if(st)st.textContent=ok?'Updated '+new Date().toLocaleTimeString():'';
  if(!ok){$('#cbody').innerHTML=`<div class="empty">The CI/CD tables are not available yet. Run <b>supabase/migrations/20261206100000_neuroforge_m3_cicd_foundation.sql</b> in the Supabase SQL editor.<br><span class="mut">${esc(C.err)}</span></div>`;return}
  const v=B.cv,sig=cicdSig();
  // Redraw only when something visible changed (not on every poll), never under an open dialog or a dropdown in use.
  if(!first&&(sig===C.sig||document.querySelector('.ov')||(document.activeElement&&document.activeElement.id=='bdv')))return;
  C.sig=sig;const y=window.scrollY;
  $('#cbody').innerHTML=(C.runs.some(r=>r.source=='sample')||C.deps.some(d=>d.source=='sample')?'<div class="stat" style="margin-bottom:12px"><span class="mut">Sample data is shown (source = sample). Real runs appear when Jenkins / GitHub Actions report in. Remove the samples with supabase/dev/remove_sample_cicd_data.sql.</span></div>':'')+(v=='pipelines'?cPipes():v=='builds'?cBuilds():v=='deployments'?cDeps():v=='releases'?cRels():cOverview());
  wireCicd();window.scrollTo(0,y);
  if(C.focusCard){const el=document.querySelector(`[data-card="${C.focusCard}"]`);C.focusCard=null;if(el)el.scrollIntoView({block:'nearest',behavior:'smooth'})}
 }finally{C.busy=false;if(C.again){C.again=false;cicdRefresh(true)}}}
const tile=(l,x,sub)=>`<div class="stat"><span class="mut">${l}</span><b>${x}</b>${sub?`<span class="mut" style="font-size:11px">${sub}</span>`:''}</div>`;
const none=t=>`<div class="mut" style="padding:14px 0">${t}</div>`;
function cOverview(){const m=cicdMetrics(C.runs,C.deps),mx=Math.max(1,...m.perDay.map(p=>p.ok+p.bad+p.other)),W=640,H=190,P=30,bw=(W-2*P)/7;
 const bars=m.perDay.map((p,i)=>{const x=P+i*bw+bw*.2,w=bw*.6,h=v=>(v/mx)*(H-2*P);let y=H-P;const seg=(v,c)=>{if(!v)return '';y-=h(v);return `<rect x="${x}" y="${y}" width="${w}" height="${h(v)}" fill="${c}" rx="3"><title>${p.l}: ${v}</title></rect>`};return seg(p.ok,'#22c55e')+seg(p.bad,'#ef4444')+seg(p.other,'#94a3b8')+`<text x="${x+w/2}" y="${H-10}" font-size="11" text-anchor="middle" fill="currentColor">${p.l}</text><text x="${x+w/2}" y="${y-4}" font-size="11" text-anchor="middle" fill="currentColor">${p.ok+p.bad+p.other||''}</text>`}).join('');
 const lat=C.runs.slice(0,8).map(r=>`<tr data-run="${r.id}" style="cursor:pointer"><td>#${r.run_number}</td><td>${esc(pname(r.pipeline_id))}</td><td>${chip(r.status)}</td><td>${sdots(r.id)}</td><td>${fdur(rdur(r))}</td><td class="mut">${when(r.started_at||r.created_at)}</td></tr>`).join('');
 return `<section class="tile glass" style="min-height:0"><h4>${I('gauge')}Pipeline overview</h4><div class="stats">${tile('Builds today',m.buildsToday)}${tile('Builds (last 7 days)',m.builds7d)}${tile('Pipeline success rate',m.successRate==null?'-':m.successRate+'%','finished builds, last 30 days')}${tile('Avg deployment time',m.avgDeploySec==null?'-':fdur(m.avgDeploySec),'successful deployments')}${tile('Build stages',m.stages,'Build, Test, Sonar, Docker, Deploy')}${tile('Pipelines',C.pipes.length)}</div></section>
 <section class="tile glass" style="min-height:0"><h4>${I('bar-chart-3')}Builds per day (last 7 days)</h4><svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:220px" role="img" aria-label="Builds per day">${bars}</svg><p class="mut" style="margin:4px 0 0;font-size:12px">Green = successful, red = failed, grey = running / queued / cancelled</p></section>
 <section class="tile glass" style="min-height:0"><h4>${I('list')}Latest builds</h4>${C.runs.length?`<div style="overflow-x:auto"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Build</th><th>Pipeline</th><th>Status</th><th>Stages</th><th>Time</th><th>Started</th></tr></thead><tbody>${lat}</tbody></table></div>`:none('No builds yet. Builds appear here when a pipeline runs.')}</section>`}
function cPipes(){const mg=CM(),on=svcOnline(),info=(C.hb&&C.hb.info&&C.hb.info.pipelines)||{};
 const cards=C.pipes.map(p=>{const rs=C.runs.filter(r=>r.pipeline_id==p.id),l=rs[0],f=rs.filter(r=>r.status=='success'||r.status=='failed'),ok=f.filter(r=>r.status=='success').length,ss=info[p.id],open=B.cp==p.id,rs0=runStatus(p,C.rtr,on);
  const sync=!on?'':!ss?'<p class="mut" style="margin:6px 0 0;font-size:12px">Waiting for the first sync...</p>':ss.ok?`<p class="mut" style="margin:6px 0 0;font-size:12px">Connected${ss.note?' · '+esc(ss.note):''}${ss.lastSyncedAt?' · last new run synced '+when(ss.lastSyncedAt):' · no runs found yet'}</p>`:`<p style="margin:6px 0 0;font-size:13px;color:#ff7a8a"><b>Sync problem:</b> ${esc(syncHint(p,ss.error))}</p>`;
  return `<section class="tile glass" data-card="${p.id}" style="min-height:0"><h4 style="color:var(--tx);font-size:16px">${esc(p.name)} <span class="kbd">${p.provider=='jenkins'?'Jenkins':'GitHub Actions'}</span><span style="margin-left:auto;display:flex;gap:8px">${canRun()?`<button class="pri" data-pa="run" data-id="${p.id}" ${rs0.pending||!on?'disabled':''}>${rs0.pending?'Running...':'Run'}</button>`:''}<button class="${open?'pri':'sec'}" data-pa="runs" data-id="${p.id}">${open?'Hide runs':'Runs'}</button>${mg?`<button class="sec" data-pa="edit" data-id="${p.id}">Edit</button><button class="sec" data-pa="del" data-id="${p.id}">Delete</button>`:''}</span></h4>
  <p class="mut" style="margin:0">${p.repo_url&&safeUrl(p.repo_url)?`<a href="${esc(p.repo_url)}" target="_blank" rel="noopener noreferrer">${esc(p.repo_url)}</a>`:'No repository set'} · branch ${esc(p.branch)}${p.external_ref?' · '+esc(p.external_ref):''}</p>
  ${p.description?`<p class="mut" style="margin:4px 0 0">${esc(p.description)}</p>`:''}${canRun()&&rs0.text?`<p style="margin:8px 0 0;font-size:13px;color:${rs0.tone=='bad'?'#ff7a8a':rs0.tone=='ok'?'#2ecc71':rs0.tone=='info'?'#8b5cf6':'inherit'}"><b>${esc(rs0.text)}</b></p>`:''}${sync}
  <div class="stats" style="margin-top:10px">${tile('Last build',l?chip(l.status):'-',l?'#'+l.run_number+' · '+when(l.started_at||l.created_at):'no runs yet')}${tile('Success rate',f.length?Math.round(ok/f.length*1000)/10+'%':'-',f.length+' finished builds')}${tile('Total builds',rs.length)}</div>
  ${open?`<div style="margin-top:12px;border-top:1px solid var(--bd);padding-top:10px"><b>${I('history')} Run history</b>${rs.length?runTable(rs):none('No runs yet for this pipeline.')}</div>`:''}</section>`}).join('');
 const banner=on?`<div class="stat" style="margin-bottom:2px"><span class="mut">devops-service</span><b style="font-size:15px;color:#2ecc71">online</b><span class="mut" style="font-size:12px">It reads Jenkins and GitHub Actions and records their runs here.</span></div>`
  :`<div class="stat" style="margin-bottom:2px;border-color:#f59e0b"><span class="mut">devops-service</span><b style="font-size:15px;color:#f59e0b">not running</b><span class="mut" style="font-size:12px">Builds from Jenkins and GitHub Actions only appear here while it runs. Start it with <code>cd devops-service</code> then <code>npm start</code>.</span></div>`;
 return `${banner}<div class="fb">${mg?'<button class="pri" id="np">New pipeline</button>':''}<span class="mut">${mg?'Pipelines run Build, Test, Sonar and Docker.':'Only admin, project managers, and DevOps members of this project can create pipelines.'} Once CI passes, a Tester review clears a build for DevOps to deploy.</span></div>${cards||`<div class="empty">No pipelines yet.${mg?' Click <b>New pipeline</b> to define one.':''}</div>`}`}

function runTable(rs){return `<div style="overflow-x:auto"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Build</th><th>Status</th><th>Stages</th><th>Commit</th><th>Author</th><th>Trigger</th><th>Started</th><th>Time</th></tr></thead><tbody>${rs.map(r=>`<tr data-run="${r.id}" style="cursor:pointer"><td>#${r.run_number}</td><td>${chip(r.status)}</td><td>${sdots(r.id)}</td><td>${esc((r.commit_sha||'').slice(0,7))} <span class="mut">${esc((r.commit_message||'').slice(0,40))}</span></td><td>${esc(r.author||'-')}</td><td>${esc(r.trigger_type)}</td><td class="mut">${when(r.started_at||r.created_at)}</td><td>${fdur(rdur(r))}</td></tr>`).join('')}</tbody></table></div>`}
function cBuilds(){const sel=B.bd||'',runs=!sel?C.runs:sel=='none'?C.runs.filter(r=>!r.triggered_by):C.runs.filter(r=>r.triggered_by==sel);
 const f=runs.filter(r=>r.status=='success'||r.status=='failed'),ok=f.filter(r=>r.status=='success').length,ds=runs.map(rdur).filter(x=>x!=null),avg=ds.length?ds.reduce((a,b)=>a+b,0)/ds.length:null;
 const filter=`<div class="fb" style="margin-bottom:10px"><label for="bdv" class="mut">Triggered by</label><select id="bdv" style="${FS};width:auto">${opt('','All developers',!sel)}${B.team.map(u=>opt(u.user_id,u.full_name||u.email,sel==u.user_id)).join('')}${opt('none','Not started from the app',sel=='none')}</select></div>`;
 return `<section class="tile glass" style="min-height:0"><h4>${I('hammer')}Build tracking</h4>${filter}<div class="stats">${tile('Total builds',runs.length)}${tile('Successful',ok)}${tile('Failed',f.length-ok)}${tile('Running / queued',runs.filter(r=>r.status=='running'||r.status=='queued').length)}${tile('Avg build time',fdur(avg))}</div><div style="margin-top:12px">${runs.length?`<div style="overflow-x:auto"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Build</th><th>Pipeline</th><th>Status</th><th>Stages</th><th>Branch</th><th>Source</th><th>Started</th><th>Time</th></tr></thead><tbody>${runs.map(r=>`<tr data-run="${r.id}" style="cursor:pointer"><td>#${r.run_number}</td><td>${esc(pname(r.pipeline_id))}</td><td>${chip(r.status)}</td><td>${sdots(r.id)}</td><td>${esc(r.branch||'-')}</td><td class="mut">${esc(r.source||'-')}</td><td class="mut">${when(r.started_at||r.created_at)}</td><td>${fdur(rdur(r))}</td></tr>`).join('')}</tbody></table></div>`:none('No builds yet.')}</div></section>`}
function cDeps(){const ok=C.deps.filter(d=>d.status=='success').length,bad=C.deps.filter(d=>d.status=='failed').length,ds=C.deps.filter(d=>d.status=='success'&&d.duration_seconds!=null).map(d=>d.duration_seconds),avg=ds.length?ds.reduce((a,b)=>a+b,0)/ds.length:null;
 return `<section class="tile glass" style="min-height:0"><h4>${I('rocket')}Deployment tracking</h4><div class="stats">${tile('Total deployments',C.deps.length)}${tile('Successful',ok)}${tile('Failed',bad)}${tile('Avg deployment time',fdur(avg))}</div><div style="margin-top:12px">${C.deps.length?`<div style="overflow-x:auto"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Version</th><th>Environment</th><th>Status</th><th>Build</th><th>Deployed by</th><th>Started</th><th>Time</th></tr></thead><tbody>${C.deps.map(d=>{const r=C.runs.find(x=>x.id==d.run_id);return `<tr><td><b>${esc(d.version)}</b></td><td>${esc(d.environment)}</td><td>${chip(d.status)}</td><td>${r?'#'+r.run_number:'-'}</td><td>${esc(d.deployed_by||'-')}</td><td class="mut">${when(d.started_at||d.created_at)}</td><td>${fdur(d.duration_seconds)}</td></tr>`}).join('')}</tbody></table></div>`:none('No deployments yet.')}</div></section>`}
function cRels(){const mg=CM(),pending=C.rbs.some(x=>x.status=='requested'||x.status=='in_progress');
 return `<section class="tile glass" style="min-height:0"><h4>${I('tag')}Release history</h4>${C.rels.length?`<div style="overflow-x:auto"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Version</th><th>Deployment date</th><th>Status</th><th>Notes</th>${mg?'<th></th>':''}</tr></thead><tbody>${C.rels.map(r=>`<tr><td><b>${esc(r.version)}</b></td><td class="mut">${when(r.released_at)}</td><td>${chip(r.status)}</td><td>${esc(r.notes||'')}</td>${mg?`<td>${r.status=='success'?`<button class="sec" data-rb="${esc(r.version)}" ${pending?'disabled':''}>Roll back to this</button>`:''}</td>`:''}</tr>`).join('')}</tbody></table></div>`:none('No releases yet.')}</section>
 <section class="tile glass" style="min-height:0"><h4>${I('undo-2')}Rollback requests</h4>${C.rbs.length?`<div style="overflow-x:auto"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Target version</th><th>Environment</th><th>Status</th><th>Reason</th><th>Requested</th></tr></thead><tbody>${C.rbs.map(r=>`<tr><td><b>${esc(r.target_version)}</b></td><td>${esc(r.environment)}</td><td>${chip(r.status)}</td><td>${esc(r.reason)}</td><td class="mut">${when(r.requested_at)}</td></tr>`).join('')}</tbody></table></div>`:none('No rollback requests yet. '+(mg?'Click "Roll back to this" on a successful release above.':'Only admin, the project manager or DevOps can request one.'))}</section>`}
function wireCicd(){
 const b=$('#cbody');if(!b)return;
 const np=$('#np');
 if(np)np.onclick=()=>pipeForm();
 b.onclick=function(ev){
  const tr=ev.target.closest('[data-run]');
  if(tr&&!ev.target.closest('a,button'))return runModal(C.runs.find(x=>x.id==tr.dataset.run));
  const a=ev.target.closest('[data-pa]');
  if(a){
   const p=C.pipes.find(x=>x.id==a.dataset.id);if(!p)return;
   if(a.dataset.pa=='runs'){B.cp=B.cp==p.id?'':p.id;C.focusCard=B.cp?p.id:null;cicdRefresh(true);return}
   if(a.dataset.pa=='edit')return pipeForm(p);
   if(a.dataset.pa=='run'){
    a.disabled=true;a.textContent='Requesting...';
    sb.from('run_trigger_requests').insert({project_id:B.p.id,pipeline_id:p.id}).select().then(({data,error})=>{
     if(error||!data.length){toast(error?(error.code=='23505'?'A run is already waiting to start for this pipeline.':error.message):'You are not allowed to do that.','er');cicdRefresh(true);return}
     toast('Run requested.','ok');cicdRefresh(true);[2000,4000,7000,12000].forEach(t=>setTimeout(()=>cicdRefresh(false),t));
    });
    return;
   }
   if(a.dataset.pa=='del'){
    if(a.dataset.sure!='1'){a.dataset.sure='1';a.textContent='Click again to confirm';return}
    sb.from('pipelines').delete().eq('id',p.id).select().then(({data,error})=>{
     if(error||!data.length){toast(error?error.message:'Not allowed.','er');return}
     toast('Pipeline deleted.','ok');cicdRefresh(true);
    });
   }
  }
  const rb=ev.target.closest('[data-rb]');if(rb)return rollbackModal(rb.dataset.rb);
 };
 const bd=$('#bdv');if(bd)bd.onchange=ev=>{B.bd=ev.target.value;cicdRefresh(true)};
}
function pipeForm(p){const ed=!!p;const m=modal(`<h3>${ed?'Edit pipeline':'New pipeline'}</h3><label for="pn">Name</label><input id="pn" type="text" value="${ed?esc(p.name):''}" placeholder="e.g. Nexus CI">
 <div style="display:flex;gap:10px"><div style="flex:1"><label for="pv">Provider</label><select id="pv" style="${FS}">${opt('github_actions','GitHub Actions',!ed||p.provider=='github_actions')}${opt('jenkins','Jenkins',ed&&p.provider=='jenkins')}</select></div><div style="flex:1"><label for="pb">Branch</label><input id="pb" type="text" value="${ed?esc(p.branch):'main'}"></div></div>
 <label for="pr">Repository URL</label><input id="pr" type="text" value="${ed?esc(p.repo_url||''):''}" placeholder="https://github.com/owner/repo"><label for="pe">Jenkins job name or workflow file</label><input id="pe" type="text" value="${ed?esc(p.external_ref||''):''}" placeholder="e.g. nexus-pipeline or ci.yml"><label for="pd">Description</label><textarea id="pd" rows="2" style="${FS};resize:vertical">${ed?esc(p.description||''):''}</textarea>
 <p id="pm" style="color:#ff7a8a;min-height:18px;margin:8px 0"></p><div style="display:flex;gap:10px"><button class="pri" id="ps">${ed?'Save':'Create'}</button><button class="sec" data-close>Cancel</button></div>`);
 const g=i=>$('#'+i,m.o);g('ps').onclick=async()=>{const v={name:g('pn').value.trim(),provider:g('pv').value,branch:g('pb').value.trim()||'main',repo_url:g('pr').value.trim()||null,external_ref:g('pe').value.trim()||null,description:g('pd').value.trim()||null};
  if(v.name.length<2){g('pm').textContent='Name must be at least 2 characters.';return}if(v.repo_url&&!/^https?:\/\//i.test(v.repo_url)){g('pm').textContent='Repository URL must start with http:// or https://';return}
  if(v.provider==='github_actions'&&(!v.repo_url||!v.external_ref)){g('pm').textContent='GitHub Actions requires a repository URL and workflow file (for example ci.yml).';return}
  if(v.provider==='jenkins'&&!v.external_ref){g('pm').textContent='Jenkins requires a job name (for example nexus-ci).';return}
  g('ps').disabled=true;const r=ed?await sb.from('pipelines').update(v).eq('id',p.id).select():await sb.from('pipelines').insert({...v,project_id:B.p.id}).select();g('ps').disabled=false;
  if(r.error||!r.data.length){g('pm').textContent=r.error?(r.error.code=='23505'?'A pipeline with that name already exists in this project.':r.error.message):'You are not allowed to do that.';return}
  m.close();toast(ed?'Pipeline updated.':'Pipeline created.','ok');cicdRefresh(true)}}
function runModal(r){if(!r)return;const sr=k=>C.stages.find(y=>y.run_id==r.id&&y.stage==k),link=safeUrl(r.external_url);
 const node=k=>{const x=sr(k),c=x?x.status:'pending';return `<div style="flex:1;min-width:110px;padding:10px;border-radius:14px;border:1px solid var(--bd);background:var(--surf2);text-align:center"><div style="font-weight:600">${SL[k]}</div><div style="margin:6px 0">${chip(c)}</div><div class="mut" style="font-size:12px">${x?fdur(x.duration_seconds):'-'}</div></div>`};
 const t=sr('test'),sn=sr('sonar'),dk=sr('docker'),dp=sr('deploy'),td=t&&t.details||{},sd=sn&&sn.details||{};
 const tot=(td.passed||0)+(td.failed||0)+(td.skipped||0);
 const m=modal(`<h3>Build #${r.run_number} ${chip(r.status)}</h3><p class="mut" style="margin:6px 0">${esc(pname(r.pipeline_id))} · ${esc(r.branch||'-')} · ${esc((r.commit_sha||'').slice(0,7))} ${esc(r.commit_message||'')}<br>${esc(r.author||'unknown author')} · ${esc(r.trigger_type)} · source ${esc(r.source||'-')} · started ${when(r.started_at||r.created_at)} · ${fdur(rdur(r))}${link?` · <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">open in ${esc(r.source=='jenkins'?'Jenkins':'GitHub')}</a>`:''}</p>
 <div style="display:flex;gap:8px;align-items:stretch;flex-wrap:wrap;margin:12px 0">${STAGES.map((k,i)=>node(k)+(i<4?'<div class="mut" style="align-self:center">→</div>':'')).join('')}</div>
 ${t?`<div class="stat" style="margin-bottom:8px"><span class="mut">Test results</span><b>${tot?`${td.passed||0} passed · ${td.failed||0} failed · ${td.skipped||0} skipped`:'No test details reported'}</b></div>`:''}
 ${sn?`<div class="stat" style="margin-bottom:8px"><span class="mut">SonarQube quality gate</span><b>${esc(sd.quality_gate||'-')}</b><span class="mut" style="font-size:12px">${sd.bugs!=null?sd.bugs+' bugs · ':''}${sd.code_smells!=null?sd.code_smells+' code smells · ':''}${sd.coverage!=null?sd.coverage+'% coverage':''}</span></div>`:''}
 ${dk&&dk.details&&dk.details.image?`<div class="stat" style="margin-bottom:8px"><span class="mut">Docker image</span><b style="font-size:16px">${esc(dk.details.image)}</b></div>`:''}
${dp&&dp.details&&dp.details.environment?`<div class="stat" style="margin-bottom:8px"><span class="mut">Deployed to</span><b style="font-size:16px">${esc(dp.details.environment)}</b></div>`:''}
 ${releaseGate(r,dp)}
 ${C.stages.some(y=>y.run_id==r.id)?'':'<p class="mut">No stage details were reported for this build.</p>'}<button class="pri" data-close>Close</button>`);
 wireReleaseGate(m,r,dp)}
function releaseGate(r,dp){
 if(r.status!='success'||!dp)return '';
 const rv=dp.details&&dp.details.review;
 if(dp.status=='success'||dp.status=='failed'){
  if(rv&&rv.verdict=='not_passed')return `<div class="stat" style="margin-bottom:8px;border-color:#ef4444"><span class="mut">Tester review</span><b style="color:#ff7a8a">Not passed</b><span class="mut" style="font-size:12px">${esc(rv.comment||'')}</span></div>`;
  return '';
 }
 if(!rv){
  if(canReview())return `<div class="stat" style="margin-bottom:8px"><span class="mut">Tester review</span><b>Awaiting your review</b></div>
   <label for="rvc">Comment (required if Not Passed)</label><textarea id="rvc" rows="2" style="${FS};resize:vertical" placeholder="e.g. login flow is broken on staging"></textarea>
   <div style="display:flex;gap:10px;margin:8px 0"><button class="pri" data-gate="passed">Passed</button><button class="sec" data-gate="not_passed">Not Passed</button></div><p id="rvm" style="color:#ff7a8a;min-height:18px;margin:0"></p>`;
  return `<div class="stat" style="margin-bottom:8px"><span class="mut">Tester review</span><b>Awaiting Tester review</b></div>`;
 }
 if(rv.verdict=='not_passed')return `<div class="stat" style="margin-bottom:8px;border-color:#ef4444"><span class="mut">Tester review</span><b style="color:#ff7a8a">Not passed - changes requested</b><span class="mut" style="font-size:12px">${esc(rv.comment||'')}</span></div>`;
 if(canDeploy())return `<div class="stat" style="margin-bottom:8px;border-color:#22c55e"><span class="mut">Tester review</span><b style="color:#2ecc71">Passed</b><span class="mut" style="font-size:12px">Cleared for DevOps to deploy.</span></div>
  <div style="margin:8px 0"><button class="pri" data-gate="deploy">Deploy to staging</button></div><p id="rvm" style="color:#ff7a8a;min-height:18px;margin:0"></p>`;
 return `<div class="stat" style="margin-bottom:8px;border-color:#22c55e"><span class="mut">Tester review</span><b style="color:#2ecc71">Passed</b><span class="mut" style="font-size:12px">Awaiting a DevOps engineer to deploy.</span></div>`;
}
function wireReleaseGate(m,r,dp){const box=m.o;if(!box)return;const btn=sel=>box.querySelector(sel);
 const gate=box.querySelector('[data-gate]');if(!gate)return;
 box.querySelectorAll('[data-gate]').forEach(b=>b.onclick=async()=>{
  const act=b.dataset.gate,msg=id=>box.querySelector('#'+id);
  if(act=='deploy'){b.disabled=true;const d=await sb.from('deploy_requests').insert({project_id:B.p.id,run_id:r.id}).select();b.disabled=false;
   if(d.error||!d.data.length){const e=msg('rvm');if(e)e.textContent=d.error?(d.error.code=='23505'?'A deploy is already in progress for this build.':d.error.message):'You are not allowed to do that.';return}
   toast('Deploy requested. DevOps service will carry it out shortly.','ok');m.close();cicdRefresh(true);return}
  const verdict=act,comment=(box.querySelector('#rvc')||{}).value?.trim()||null;
  if(verdict=='not_passed'&&(!comment||comment.length<3)){const e=msg('rvm');if(e)e.textContent='Please explain what needs to change (at least 3 characters).';return}
  box.querySelectorAll('[data-gate]').forEach(x=>x.disabled=true);
  const rr=await sb.from('run_reviews').insert({run_id:r.id,project_id:B.p.id,verdict,comment}).select();
  box.querySelectorAll('[data-gate]').forEach(x=>x.disabled=false);
  if(rr.error||!rr.data.length){const e=msg('rvm');if(e)e.textContent=rr.error?(rr.error.code=='23505'?'This build has already been reviewed.':rr.error.message):'You are not allowed to do that.';return}
  toast(verdict=='passed'?'Marked Passed.':'Marked Not Passed.',verdict=='passed'?'ok':'er');m.close();cicdRefresh(true)})}

function rollbackModal(version){const m=modal(`<h3>Roll back to ${esc(version)}</h3><p class="mut">This restarts the staging environment on this version. A server-side service carries it out; it does not run in the browser.</p>
 <label for="rr">Reason</label><textarea id="rr" rows="2" style="${FS};resize:vertical" placeholder="e.g. v1.0.9 broke login"></textarea>
 <p id="rm" style="color:#ff7a8a;min-height:18px;margin:8px 0"></p><div style="display:flex;gap:10px"><button class="pri" id="rs">Request rollback</button><button class="sec" data-close>Cancel</button></div>`);
 const g=i=>$('#'+i,m.o);g('rs').onclick=async()=>{const reason=g('rr').value.trim();if(reason.length<3){g('rm').textContent='Please explain why (at least 3 characters).';return}
  g('rs').disabled=true;const r=await sb.from('rollback_requests').insert({project_id:B.p.id,target_version:version,environment:'staging',reason}).select();g('rs').disabled=false;
  if(r.error||!r.data.length){g('rm').textContent=r.error?(r.error.code=='23505'?'A rollback is already in progress for this environment.':r.error.message):'You are not allowed to do that.';return}
  m.close();toast('Rollback requested. The devops-service will carry it out shortly.','ok');cicdRefresh(true)}}

function navTo(n,t){$$('.ni').forEach(x=>x.classList.toggle('on',x==t));const sd=$('#sd');sd&&sd.classList.remove('open');
 if(n=='Dashboard')return scrollTo({top:0,behavior:'smooth'});
 if(n=='Projects')return $('#pt').scrollIntoView({behavior:'smooth'});
 if(n=='Teams'){const t=$('#tmt');return t?t.scrollIntoView({behavior:'smooth'}):0}
 if(n=='Users'){const u=$('#ul');return u?u.scrollIntoView({behavior:'smooth'}):toast('Users are managed by admins.','in')}
 if(n=='Settings')return settings();
 const tab={Tasks:'board',Kanban:'board',Sprints:'sprints',Analytics:'analytics'}[n];const ps=cur.projects||[];
 if(!ps.length)return toast('Create or join a project first.','in');
 const go=p=>{B.startTab=tab;location.hash='board-'+p.id};if(ps.length==1)return go(ps[0]);
 const m=modal('<h3>Choose a project</h3>'+ps.map(p=>`<button class="sec" style="display:block;width:100%;text-align:left;margin-top:10px" data-p="${p.id}">${esc(p.name)} <span class="kbd">${esc(p.project_key)}</span></button>`).join(''));
 m.o.addEventListener('click',e=>{const b=e.target.closest('[data-p]');if(b){m.close();go(ps.find(x=>x.id==b.dataset.p))}})}
function settings(){const m=modal(`<h3>Settings</h3><p class="mut" style="margin:6px 0 14px">${esc(cur.me.full_name||'')} · ${esc(cur.me.email)} · ${esc(cur.me.role)}</p><div style="display:flex;gap:10px"><button class="sec" id="st1">Toggle theme</button><button class="sec" data-close>Close</button></div>`);$('#st1',m.o).onclick=theme}

const DBR=['admin','project_manager','developer','tester','devops'];
async function loadStats(){const el=$('#stt');if(!el)return;
 try{await loadStatsRaw(el)}catch(e){el.innerHTML=`<div class="stat" style="grid-column:1/-1"><span class="mut">Could not load the statistics</span><b style="font-size:14px">${esc(e&&e.message?e.message:String(e))}</b></div>`}}
async function loadStatsRaw(el){const c=async(t,f)=>{let q=sb.from(t).select('id',{count:'exact',head:true});if(f)q=f(q);const {count}=await q;return count??0};
 const [pr,ac,tm,sa,sc,td,ip,dn]=await Promise.all([c('projects'),c('projects',q=>q.eq('status','active')),c('teams'),c('sprints',q=>q.eq('status','active')),c('sprints',q=>q.eq('status','completed')),c('tasks',q=>q.eq('status','todo')),c('tasks',q=>q.eq('status','in_progress')),c('tasks',q=>q.eq('status','done'))]);
 const cs=(await sb.from('sprints').select('*').eq('status','completed')).data||[],vs=cs.filter(x=>x.completed_points!=null),vel=vs.length?Math.round(vs.reduce((a,x)=>a+x.completed_points,0)/vs.length*10)/10:'-';
 const rr=(await sb.from('pipeline_runs').select('status,started_at,created_at,triggered_by').order('created_at',{ascending:false}).limit(500)).data||[],dd2=(await sb.from('deployments').select('status,duration_seconds').limit(500)).data||[],cm=cicdMetrics(rr,dd2);
 const act=(await sb.from('sprints').select('id').eq('status','active')).data||[];let prog='-';if(act.length){const tk=(await sb.from('tasks').select('status,story_points').in('sprint_id',act.map(x=>x.id))).data||[],tp=tk.reduce((a,t)=>a+t.story_points,0);prog=tp?Math.round(tk.filter(t=>t.status=='done').reduce((a,t)=>a+t.story_points,0)/tp*100)+'%':'-'}let adm='';
 if(cur.me.role=='developer'){const mine=myBuildStats(rr,cur.me.id);adm=`<div class="stat"><span class="mut">My builds</span><b>${mine.total}</b></div><div class="stat"><span class="mut">My passed</span><b>${mine.passed}</b></div><div class="stat"><span class="mut">My failed</span><b>${mine.failed}</b></div><div class="stat"><span class="mut">My success rate</span><b>${mine.rate==null?'-':mine.rate+'%'}</b></div>`}
 if(cur.me.role=='admin'){const [us,pe]=await Promise.all([c('profiles'),c('profiles',q=>q.eq('account_status','pending'))]);adm+=`<div class="stat"><span class="mut">Registered users</span><b>${us}</b></div><div class="stat"><span class="mut">Pending approval</span><b>${pe}</b></div>`}
 el.innerHTML=`<div class="stat"><span class="mut">Projects</span><b>${pr}</b></div><div class="stat"><span class="mut">Active projects</span><b>${ac}</b></div><div class="stat"><span class="mut">Teams</span><b>${tm}</b></div><div class="stat"><span class="mut">Active sprints</span><b>${sa}</b></div><div class="stat"><span class="mut">Completed sprints</span><b>${sc}</b></div><div class="stat"><span class="mut">To Do tasks</span><b>${td}</b></div><div class="stat"><span class="mut">In Progress tasks</span><b>${ip}</b></div><div class="stat"><span class="mut">Completed tasks</span><b>${dn}</b></div><div class="stat"><span class="mut">Avg velocity (pts)</span><b>${vel}</b></div><div class="stat"><span class="mut">Active sprint progress</span><b>${prog}</b></div><div class="stat"><span class="mut">Builds today</span><b>${cm.buildsToday}</b></div><div class="stat"><span class="mut">Pipeline success rate</span><b>${cm.successRate==null?'-':cm.successRate+'%'}</b></div><div class="stat"><span class="mut">Avg deployment time</span><b>${cm.avgDeploySec==null?'-':fdur(cm.avgDeploySec)}</b></div><div class="stat"><span class="mut">Build stages</span><b>${cm.stages}</b></div>`+adm}
async function loadRoles(){const el=$('#rpl');if(!el)return;const {data,error}=await sb.from('roles').select('role_name,description,role_permissions(permissions(permission_name))').order('id');
 if(error){el.textContent=error.message;return}el.className='';el.style.cssText='width:100%';
 el.innerHTML=data.map(r=>`<div style="padding:10px 0;border-top:1px solid var(--bd)"><b>${esc(r.role_name)}</b> <span class="mut">${esc(r.description)}</span><div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">${r.role_permissions.map(x=>`<span class="chip2 info">${esc(x.permissions.permission_name)}</span>`).join('')}</div></div>`).join('')+'<p class="mut">These describe each role. They are enforced by the database security rules.</p>'}
async function loadTeams(){const el=$('#tl');if(!el)return;const nb=$('#nteam');if(nb)nb.onclick=()=>teamForm();
 const {data,error}=await sb.from('teams').select('id,name,description,created_by,team_members(count)').order('name');
 if(error){el.textContent=error.message;return}cur.teams=data;
 if(!data.length){el.innerHTML=I('network')+'<b>No teams yet</b><span>Create teams such as Backend, Frontend, QA or DevOps.</span>';ico();return}
 el.className='';el.style.cssText='width:100%';
 el.innerHTML='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px">'+data.map(t=>`<button class="sec" style="text-align:left;display:flex;flex-direction:column;gap:6px" data-tid="${t.id}"><b>${esc(t.name)}</b><span class="mut">${esc(t.description||'No description')}</span><span class="chip2 info" style="align-self:flex-start">${t.team_members[0].count} members</span></button>`).join('')+'</div>';
 el.onclick=e=>{const b=e.target.closest('[data-tid]');if(b)openTeam(data.find(x=>x.id==b.dataset.tid))}}
function teamForm(){const m=modal(`<h3>New team</h3><label for="tn">Name</label><input id="tn" type="text" placeholder="e.g. Backend"><label for="tdsc">Description</label><input id="tdsc" type="text"><div class="err" id="tre"></div><div style="display:flex;gap:10px;margin-top:18px"><button class="pri" id="tsv">Create team</button><button class="sec" data-close>Cancel</button></div>`);
 const g=i=>$('#'+i,m.o);g('tsv').onclick=async()=>{const n=g('tn').value.trim();if(n.length<2){g('tre').textContent='Team name must be at least 2 characters.';return}g('tsv').disabled=true;
  const {data,error}=await sb.from('teams').insert({name:n,description:g('tdsc').value.trim()}).select();g('tsv').disabled=false;
  if(error||!data.length){g('tre').textContent=error?(error.code=='23505'?'That team name already exists.':error.message):'Not allowed.';return}m.close();toast('Team created.','ok');loadTeams();loadStats()}}
async function openTeam(t){const mg=cur.me.role=='admin'||t.created_by==cur.me.id;
 const m=modal(`<h3>${esc(t.name)}</h3><p class="mut" style="margin:6px 0">${esc(t.description||'No description')}</p><h4 style="margin:14px 0 6px">Members</h4><div id="tr" class="mut">Loading…</div>${mg?'<label for="tae">Add member by email</label><div style="display:flex;gap:8px"><input id="tae" type="email"><button class="sec" id="tab">Add</button></div>':''}<div class="err" id="ter"></div><div style="display:flex;gap:10px;margin-top:18px">${mg?'<button class="sec" id="tdl">Delete team</button>':''}<button class="sec" data-close>Close</button></div>`);
 const g=i=>$('#'+i,m.o);
 const roster=async()=>{const {data,error}=await sb.rpc('team_roster',{tid:t.id});g('tr').innerHTML=error?esc(error.message):(data||[]).map(u=>`<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0"><span>${esc(u.full_name||u.email)} <span class="chip2 info">${esc(u.role)}</span></span>${mg?`<button class="sec" data-rm="${u.user_id}">Remove</button>`:''}</div>`).join('')||'No members yet.'};roster();
 g('tr').onclick=async e=>{const b=e.target.closest('[data-rm]');if(!b)return;const {error}=await sb.from('team_members').delete().eq('team_id',t.id).eq('user_id',b.dataset.rm);if(error){g('ter').textContent=error.message;return}roster();loadTeams()};
 if(mg){g('tab').onclick=async()=>{g('ter').textContent='';const em=g('tae').value.trim();if(!mailRe.test(em)){g('ter').textContent='Enter a valid email address.';return}const {error}=await sb.rpc('team_add_member',{tid:t.id,member_email:em});if(error){g('ter').textContent=error.message;return}g('tae').value='';roster();loadTeams()};
  let a=false;g('tdl').onclick=async()=>{if(!a){a=true;g('tdl').textContent='Click again to confirm delete';return}const {data,error}=await sb.from('teams').delete().eq('id',t.id).select();if(error||!data.length){g('ter').textContent=error?error.message:'Not allowed.';return}m.close();toast('Team deleted.','ok');loadTeams();loadStats()}}}

function renderMonitoring(){
 const bb=$('#bb');if(!bb)return;
 const paint=()=>{
  bb.innerHTML=renderMonitoringScreen({state:MON,runs:C.runs,deps:C.deps,rels:C.rels,rbs:C.rbs,canManage:CM()});
  const nav=$('#mnav');if(nav)nav.onclick=e=>{const b=e.target.closest('[data-mt]');if(b){MON.tab=b.dataset.mt;paint()}};
  const q=$('#mlog-q');if(q)q.oninput=e=>{MON.logQuery=e.target.value;paint()};
  const lv=$('#mlog-lvl');if(lv)lv.onchange=e=>{MON.logLevel=e.target.value;paint()};
  const sv=$('#mlog-svc');if(sv)sv.onchange=e=>{MON.logService=e.target.value;paint()};
  bb.querySelectorAll('[data-ack]').forEach(btn=>btn.onclick=async()=>{
   btn.disabled=true;
   const {error}=await sb.from('monitoring_alerts').update({status:'acknowledged',acknowledged_by:cur.me.id}).eq('id',btn.dataset.ack);
   if(error){toast(error.message,'er');btn.disabled=false;return}
   toast('Alert acknowledged.','ok');await loadMonitoringData({sb,projectId:B.p&&B.p.id,state:MON});paint();
  });
  bb.querySelectorAll('[data-resolve]').forEach(btn=>btn.onclick=async()=>{
   btn.disabled=true;
   const {error}=await sb.from('monitoring_alerts').update({status:'resolved',resolved_at:new Date().toISOString()}).eq('id',btn.dataset.resolve);
   if(error){toast(error.message,'er');btn.disabled=false;return}
   toast('Alert resolved.','ok');await loadMonitoringData({sb,projectId:B.p&&B.p.id,state:MON});paint();
  });
  ico();
 };
 paint();
 loadCicd().catch(()=>{}).then(()=>loadMonitoringData({sb,projectId:B.p&&B.p.id,state:MON})).then(()=>{if(B.tab=='monitoring')paint()});
 clearInterval(B.kt);
 B.kt=setInterval(async()=>{
  if(B.tab!='monitoring'||!$('#mon-root')){clearInterval(B.kt);return}
  if(document.activeElement&&(document.activeElement.id=='mlog-q'))return;
  await loadMonitoringData({sb,projectId:B.p&&B.p.id,state:MON});
  if(B.tab=='monitoring')paint();
 },10000);
}

route();
