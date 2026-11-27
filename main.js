/* Shared behaviour for every public page (Phase 1: no database yet). */
(function(){
'use strict';
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
if(window.lucide)lucide.createIcons();
const hdr=$('.site-header');addEventListener('scroll',()=>hdr&&hdr.classList.toggle('scrolled',scrollY>10),{passive:true});
const btn=$('.menu-btn'),nav=$('.nav');
if(btn&&nav){const set=o=>{nav.classList.toggle('open',o);btn.setAttribute('aria-expanded',o)};
btn.addEventListener('click',()=>set(!nav.classList.contains('open')));
addEventListener('keydown',e=>{if(e.key==='Escape')set(false)});
$$('a',nav).forEach(a=>a.addEventListener('click',()=>set(false)))}
const io='IntersectionObserver'in window?new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.12}):null;
$$('.reveal').forEach(el=>io?io.observe(el):el.classList.add('in'));
$$('[data-count]').forEach(el=>{const t=+el.dataset.count,sx=el.dataset.suffix||'';const c=new IntersectionObserver(([e])=>{if(!e.isIntersecting)return;c.disconnect();
const s=performance.now();(function f(n){const p=Math.min((n-s)/1400,1);el.textContent=Math.round(t*p).toLocaleString()+(p>=1?sx:'');if(p<1)requestAnimationFrame(f)})(s)});c.observe(el)});
$$('img').forEach(i=>i.addEventListener('error',()=>{i.removeAttribute('src');i.style.minHeight='120px'},{once:true}));
const fb=$$('.filters button');fb.forEach(b=>b.addEventListener('click',()=>{fb.forEach(x=>{x.classList.remove('on');x.setAttribute('aria-pressed','false')});b.classList.add('on');b.setAttribute('aria-pressed','true');
$$('.gal figure').forEach(f=>f.classList.toggle('hide',b.dataset.f!=='all'&&f.dataset.cat!==b.dataset.f))}));
const lb=$('.lb');if(lb){const im=$('img',lb),close=()=>lb.classList.remove('open');
$$('.gal figure').forEach(f=>{f.tabIndex=0;const o=()=>{const s=$('img',f);im.src=s.src.replace(/w=\d+/,'w=1400');im.alt=s.alt;lb.classList.add('open');$('button',lb).focus()};
f.addEventListener('click',o);f.addEventListener('keydown',e=>{if(e.key==='Enter')o()})});
lb.addEventListener('click',e=>{if(e.target===lb||e.target.closest('button'))close()});addEventListener('keydown',e=>{if(e.key==='Escape')close()})}
$$('form[data-validate]').forEach(form=>{
const rules={email:v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)||'Enter a valid email address.',tel:v=>/^[+()\d\s-]{7,20}$/.test(v)||'Enter a valid phone number.',date:v=>new Date(v)<new Date()||'Enter a date in the past.'};
const check=f=>{const v=f.value.trim();let m='';if(f.required&&!v)m='This field is required.';else if(v&&rules[f.type]){const r=rules[f.type](v);if(r!==true)m=r}
else if(v&&f.minLength>0&&v.length<f.minLength)m='Use at least '+f.minLength+' characters.';
f.classList.toggle('bad',!!m);const e=f.parentElement.querySelector('.err');if(e)e.textContent=m;return !m};
$$('input,select,textarea',form).forEach(f=>f.addEventListener('blur',()=>check(f)));
form.addEventListener('submit',e=>{e.preventDefault();const bad=$$('input,select,textarea',form).filter(f=>!check(f));const a=$('.alert',form.parentElement);
if(bad.length){bad[0].focus();a.className='alert no';a.textContent='Please fix the highlighted fields and try again.';return}
a.className='alert ok';a.textContent='Form checked. Saving to the database is added in Phase 3.';form.reset()})});
})();
