// Two tiny HTML pages: sign-in/sign-up and consent. They only call Better Auth's own
// endpoints. The signed `sig` query that the OAuth flow puts in the URL is passed back
// as `oauth_query`, which is how the server knows which connection request to resume.
const STYLE = `body{font:16px system-ui;max-width:380px;margin:12vh auto;padding:0 16px;color:#111}
h1{font-size:20px}input,button{width:100%;padding:10px;margin:6px 0;font:inherit;box-sizing:border-box}
button{background:#111;color:#fff;border:0;border-radius:6px;cursor:pointer}a{color:#06c;cursor:pointer}#err{color:#b00020;min-height:1.4em}`;

const SIGNED = `function signedQuery(){const p=new URLSearchParams(location.search);const names=new Set(p.getAll('ba_param'));
const out=new URLSearchParams();for(const [k,v] of p.entries()){if(k==='sig'||k==='ba_param'||names.has(k))out.append(k,v);}return out.toString()||undefined;}
async function post(path,body){const r=await fetch('/api/auth'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...body,oauth_query:signedQuery()})});
const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.message||'Something went wrong');return j;}
function go(j){if(j&&j.url){location.href=j.url;return true;}return false;}`;

const html = (title: string, body: string, script: string) =>
	new Response(
		`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${STYLE}</style></head><body>${body}<script>${SIGNED}\n${script}</script></body></html>`,
		{
			headers: {
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
				"cache-control": "no-store",
				"x-content-type-options": "nosniff",
			},
		},
	);

export const signInPage = () =>
	html(
		"Sign in",
		`<h1 id="t">Sign in to Stockroom Notes</h1><form id="f"><input id="name" placeholder="Your name" autocomplete="name" hidden>
<input id="email" type="email" placeholder="Email" autocomplete="email" required><input id="pw" type="password" placeholder="Password (10+ characters)" autocomplete="current-password" required minlength="10">
<button id="b">Sign in</button></form><p id="err"></p><p><a id="sw">New here? Create an account</a></p>`,
		`let up=false;const $=i=>document.getElementById(i);
$('sw').onclick=()=>{up=!up;$('name').hidden=!up;$('name').required=up;$('b').textContent=up?'Create account':'Sign in';$('t').textContent=up?'Create your account':'Sign in to Stockroom Notes';$('sw').textContent=up?'Have an account? Sign in':'New here? Create an account';};
$('f').onsubmit=async e=>{e.preventDefault();$('err').textContent='';try{
const j=up?await post('/sign-up/email',{name:$('name').value,email:$('email').value,password:$('pw').value}):await post('/sign-in/email',{email:$('email').value,password:$('pw').value});
if(!go(j))$('err').textContent='Signed in. You can close this tab.';}catch(x){$('err').textContent=x.message;}};`,
	);

export const consentPage = () =>
	html(
		"Allow access",
		`<h1>Allow this app to read your company sales data?</h1><p>The app <b id="who">an AI app</b> wants to read your company's sales data. It cannot see any other company's data.</p>
<button id="ok">Allow</button><button id="no" style="background:#eee;color:#111">Deny</button><p id="err"></p>`,
		`const $=i=>document.getElementById(i);try{const c=new URLSearchParams(location.search).get('client_id');if(c){$('who').textContent=new URL(c).hostname;}}catch{}
async function decide(accept){try{const j=await post('/oauth2/consent',{accept});if(!go(j))$('err').textContent='Done. You can close this tab.';}catch(x){$('err').textContent=x.message;}}
$('ok').onclick=()=>decide(true);$('no').onclick=()=>decide(false);`,
	);
