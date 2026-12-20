/* ENZO ENGINE FX — visual-only enhancement; does not modify products, cart, checkout or admin data. */
(function(){
  'use strict';
  if(window.EnzoVisualFX)return;
  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine=window.matchMedia&&window.matchMedia('(pointer: fine)').matches;
  var api={version:'1.0.0',refresh:refresh,init:init};
  window.EnzoVisualFX=api;
  var observer=null,mutation=null,canvas=null,ctx=null,raf=0,particles=[],w=0,h=0,dpr=1,mouse={x:-9999,y:-9999},cursor=null,cursorRaf=0,started=false;
  function refresh(root){
    root=root||document;
    if(!root.querySelectorAll)return;
    var nodes=[];
    if(root.matches&&root.matches('.section-heading,.stat,.product,.admin-box,.admin-item,.notice'))nodes.push(root);
    root.querySelectorAll('.section-heading,.stat,.product,.admin-box,.admin-item,.notice').forEach(function(n){nodes.push(n);});
    nodes.forEach(function(el){
      if(el.classList.contains('ee-reveal'))return;
      el.classList.add('ee-reveal');
      if(!observer||reduce)el.classList.add('ee-visible');else observer.observe(el);
    });
  }
  function resize(){
    if(!canvas||!ctx)return;
    w=window.innerWidth;h=window.innerHeight;dpr=Math.min(window.devicePixelRatio||1,1.5);
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    var count=Math.max(18,Math.min(w<680?28:58,Math.floor(w*h/24000)));
    particles=[];
    for(var i=0;i<count;i++)particles.push({x:Math.random()*w,y:Math.random()*h,vx:(Math.random()-.5)*.24,vy:(Math.random()-.5)*.24,r:.6+Math.random()*1.2,c:Math.random()>.5?'255,80,170':'255,55,205'});
  }
  function draw(){
    if(!ctx||document.hidden)return;
    ctx.clearRect(0,0,w,h);
    var horizon=h*.72;
    for(var k=0;k<9;k++){
      var p=(k+((Date.now()/90)%100)/100)/9,y=horizon+(h-horizon)*p*p;
      ctx.strokeStyle='rgba(255,70,170,'+(.025+p*.075)+')';ctx.lineWidth=1;
      ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();
    }
    for(var i=0;i<particles.length;i++){
      var a=particles[i];a.x+=a.vx;a.y+=a.vy;
      if(a.x<0||a.x>w)a.vx*=-1;if(a.y<0||a.y>h)a.vy*=-1;
      var dxm=a.x-mouse.x,dym=a.y-mouse.y;
      if(dxm*dxm+dym*dym<10000){a.x+=dxm*.002;a.y+=dym*.002;}
      ctx.fillStyle='rgba('+a.c+',.72)';ctx.beginPath();ctx.arc(a.x,a.y,a.r,0,Math.PI*2);ctx.fill();
      for(var j=i+1;j<particles.length;j++){
        var b=particles[j],dx=a.x-b.x,dy=a.y-b.y,d=dx*dx+dy*dy;
        if(d<10000){ctx.strokeStyle='rgba('+a.c+','+((1-d/10000)*.12)+')';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
      }
    }
    raf=requestAnimationFrame(draw);
  }
  function initBackground(){
    if(reduce||canvas)return;
    canvas=document.createElement('canvas');canvas.className='ee-fx-canvas';canvas.setAttribute('aria-hidden','true');
    document.body.insertBefore(canvas,document.body.firstChild);ctx=canvas.getContext('2d',{alpha:true});
    if(!ctx){canvas.remove();canvas=null;return;}
    resize();draw();window.addEventListener('resize',resize,{passive:true});
    document.addEventListener('visibilitychange',function(){if(document.hidden)cancelAnimationFrame(raf);else draw();});
    window.addEventListener('pointermove',function(e){mouse.x=e.clientX;mouse.y=e.clientY;},{passive:true});
  }
  function initCursor(){
    if(reduce||!fine||cursor)return;
    cursor=document.createElement('div');cursor.className='ee-fx-cursor';cursor.setAttribute('aria-hidden','true');document.body.appendChild(cursor);
    var x=0,y=0,tx=0,ty=0;
    window.addEventListener('pointermove',function(e){tx=e.clientX;ty=e.clientY;cursor.classList.add('is-visible');},{passive:true});
    document.addEventListener('pointerleave',function(){cursor.classList.remove('is-visible');});
    function move(){if(document.hidden){cursorRaf=requestAnimationFrame(move);return;}x+=(tx-x)*.13;y+=(ty-y)*.13;cursor.style.transform='translate3d('+x+'px,'+y+'px,0)';cursorRaf=requestAnimationFrame(move);}
    move();
  }
  function initInteractions(){
    document.addEventListener('pointermove',function(e){
      var card=e.target.closest&&e.target.closest('.product');if(!card)return;
      var r=card.getBoundingClientRect();if(!r.width||!r.height)return;
      var px=(e.clientX-r.left)/r.width,py=(e.clientY-r.top)/r.height;
      card.style.setProperty('--ee-mx',(px*100)+'%');card.style.setProperty('--ee-my',(py*100)+'%');
      if(!reduce&&fine&&window.innerWidth>680){card.style.transform='perspective(900px) rotateX('+((.5-py)*5).toFixed(2)+'deg) rotateY('+((px-.5)*5).toFixed(2)+'deg) translateY(-3px)';}
    },{passive:true});
    document.addEventListener('pointerout',function(e){var card=e.target.closest&&e.target.closest('.product');if(card&&(!e.relatedTarget||!card.contains(e.relatedTarget)))card.style.transform='';});
    document.addEventListener('click',function(e){
      var btn=e.target.closest&&e.target.closest('.btn,.category-btn');if(!btn||reduce)return;
      var r=btn.getBoundingClientRect(),size=Math.max(r.width,r.height)*1.7,sp=document.createElement('span');
      sp.className='ee-ripple';sp.style.cssText='width:'+size+'px;height:'+size+'px;left:'+(e.clientX-r.left-size/2)+'px;top:'+(e.clientY-r.top-size/2)+'px';
      if(getComputedStyle(btn).position==='static')btn.style.position='relative';btn.appendChild(sp);setTimeout(function(){sp.remove();},620);
    });
  }
  function init(){
    if(started)return api;started=true;
    if(!document.body)return api;
    document.body.classList.add('ee-enhanced');
    initBackground();initCursor();initInteractions();
    if('IntersectionObserver'in window&&!reduce)observer=new IntersectionObserver(function(entries){entries.forEach(function(entry){if(entry.isIntersecting){entry.target.classList.add('ee-visible');observer.unobserve(entry.target);}});},{threshold:.1,rootMargin:'0px 0px -25px 0px'});
    refresh(document);
    if('MutationObserver'in window){mutation=new MutationObserver(function(records){records.forEach(function(rec){rec.addedNodes.forEach(function(n){if(n.nodeType===1)refresh(n);});});});mutation.observe(document.body,{childList:true,subtree:true});}
    return api;
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();