window.openManuscript = function (enter) {
const dialog=document.createElement("dialog");
dialog.id="manuscript";
dialog.setAttribute("aria-label","谜案重启");
dialog.style.cssText="padding:0;border:0;width:100%;height:100%;max-width:none;max-height:none;background:#050912";
const root=dialog.appendChild(document.createElement("div")).attachShadow({mode:"open"});
root.innerHTML=`
<style>
*{box-sizing:border-box}
:host{display:block;background:#050912;color:#fff4da;font-family:"Songti SC",SimSun,serif;text-align:center}
canvas{position:fixed;inset:0;width:100%;height:100%;touch-action:none}
main{position:relative;padding:61svh 0 32px;pointer-events:none;text-shadow:0 2px 16px #000}
h1{margin:0;font-size:72px;font-weight:500;letter-spacing:.22em;text-indent:.22em;line-height:1}
small{display:block;color:#e1bf83;letter-spacing:.48em;text-indent:.48em;margin:16px 0 24px;font:inherit;font-size:12px}
p{letter-spacing:.18em;font-size:16px;line-height:24px;color:#d4d8df;margin:0 0 32px}
a{pointer-events:auto;cursor:pointer;color:#ffe4ac;font:inherit;background:#101520;border:1px solid #927649;transition:transform .5s cubic-bezier(.22,1,.36,1),background .3s cubic-bezier(.22,1,.36,1)}
a{display:inline-block;position:relative;padding:12px 48px;letter-spacing:.32em;text-indent:.32em;text-decoration:none;outline:1px solid #82633866;outline-offset:4px}
a:before,a:after{content:"";position:absolute;top:calc(50% - 4px);width:8px;height:8px;background:#dfbe82;transform:rotate(45deg)}
a:before{left:-5px}a:after{right:-5px}
a:is(:hover,:focus-visible){background:#493721;outline:2px solid #ffdc9b;transform:translateY(-2px)}
 :host(.full) :is(h1,small,p){animation:ink 1s cubic-bezier(.22,1,.36,1) backwards}
 :host(.full) small{animation-delay:.26s}:host(.full) p{animation-delay:.55s}
 @keyframes ink{from{opacity:0;transform:translateY(12px)}}
:host(.reduce) a:is(:hover,:focus-visible,:active){transform:none;transition:none}
a:active{transform:scale(.97)}
@media(max-height:800px),(max-width:600px){
 h1{font-size:48px}main{padding-top:59svh}small{margin:12px 0 16px}p{font-size:14px;margin-bottom:24px}
}
@media(max-height:580px){main{padding-top:52svh}h1{font-size:36px}p{display:none}}
</style>
<canvas aria-hidden="true"></canvas>
<main>
  <h1>谜案重启</h1>
  <small>MYSTERY RESTART</small>
  <p>每一个故事，都有另一种可能。</p>
  <a href="#library" autofocus>进入故事</a>
</main>`;
const canvas=root.querySelector("canvas"), c=canvas.getContext("2d");
const reduced=document.body.dataset.motion==="reduce";
root.host.className=document.body.dataset.motion;
let time=0, last=performance.now(), frame=0, lastMove=-Infinity;
let w,h,scale,cy,px=-9999,py=0,pan=0;
const rand=Math.random, tau=Math.PI*2, {sin,cos}=Math;
const clamp=x=>Math.min(1,Math.max(0,x));
const letters="谜案重启灰羽夜色荒原雾影月光庄园书信真相记忆沉默足迹钟声THEMYSTERYofBaskervilles";
const atlas=document.createElement("canvas");
atlas.width=letters.length*32; atlas.height=64;
const ink=atlas.getContext("2d");
ink.font="26px SimSun,serif";ink.textAlign="center";
for(let row=0;row<2;row++){
  ink.fillStyle=row?"#ffc777":"#e1f1ff";
  [...letters].forEach((ch,i)=>ink.fillText(ch,i*32+16,row*32+25));
}

// 书脊为原点。u 从书脊到页边，v 从远端到近端。
function sheet(side,u,v,lift){
  return [side*u*(315+119*v),-91+160*v-75*sin(u*2.68)-lift*(u*.82+.42*sin(u*3.1))];
}
const points=[];
function add(x,y,size,gold,alpha){
  const angle=rand()*tau, r=150+rand()*900;
  points.push({x,y,size,gold,alpha,dx:0,dy:0,a:angle,r,delay:rand()*.85,
    glyph:Math.floor(rand()*letters.length)*32});
}
for(const side of [-1,1]){
  for(let i=0;i<5000;i++){
    const u=rand(),v=rand(),edge=i<2800;
    const lift=edge?rand()*115-30:0;
    const [x,y]=sheet(side,u,edge?1:Math.floor(v*19)/19,lift);
    add(x,y,edge?1+rand()*1.5:4+rand()*4,rand()<.35,rand()*.54+.16);
  }
  for(let i=0;i<340;i++){
    const u=rand(), d=rand()**2;
    const [x,y]=sheet(side,u,rand(),110);
    add(x+side*d*230,y-d*230,rand()*14+3,rand()<.5,.8-d*.65);
  }
}
const dust=Array.from({length:1300},()=>[rand(),rand(),rand(),rand()*tau]);
function glow(x,y,rx,ry,color){
  c.save();c.translate(x,y);c.scale(rx,ry);
  const g=c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,color);g.addColorStop(1,"transparent");
  c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore();
}
function line(color,width,draw){
  c.beginPath();draw();c.lineWidth=width;c.strokeStyle=color;c.stroke();
}
function feather(t){
  c.save();c.translate(-15+sin(t)*12,-108+cos(t*1.5)*9);c.rotate(.64+.08*sin(t*.7));
  const axis=u=>[38*u*u,-244*u];
  for(let i=0;i<370;i++){
    const u=.18+i*.0022, [x,y]=axis(u);
    for(const side of [-1,1]){
      const width=side*(side>0?28:43)*sin((u-.18)*3.83)**.65*(.93+.07*cos(i*2));
      if(i%83<4 || (side<0&&i>90&&i<100))continue;
      line(side<0?"#afc6de99":"#fff1cebb",.7,()=>{
        c.moveTo(x,y);c.quadraticCurveTo(x+width*.8,y-11,x+width+8,y-33*sin(u*3.14));
      });
    }
  }
  line("#fff1cd",1.6,()=>{c.moveTo(0,0);c.quadraticCurveTo(0,-122,...axis(1))});
  glow(0,0,42,42,"#ffd584");c.restore();
}
function draw(now){
  frame=0;
  const elapsed=Math.max(0,(now-last)/1000), dt=Math.min(.06,elapsed); last=now;
  // 聚字跟随音轨的实际时间，粒子受力仍限制步长。
  time+=time<3.2 ? elapsed : dt;
  const t=reduced?Math.min(time,3.2):time, reveal=clamp((t-.7)/1.65);
  if(reduced && time-lastMove>.15)px=-9999;
  if(!formed && t>2.15){
    formed=true;
    window.FolioSound.play("formed");
    if(!reduced)root.querySelector("h1").animate?.([
      {opacity:1},{opacity:.76,transform:"scale(1.035)"},{opacity:1,transform:"scale(1)"}
    ],{duration:900,easing:"cubic-bezier(.22,1,.36,1)"});
  }
  c.fillStyle="#050912";c.fillRect(0,0,w,h);
  glow(w*.5,cy-h*.12,w*.65,h*.65,"#233c58");
  for(const [x,y,z,a] of dust){
    c.globalAlpha=(.55+.4*sin(a+t))*z;
    c.fillStyle=z>.77?"#ffce83":"#bddfff";
    c.fillRect(x*w+sin(a+t*.3)*19,((y+1-t*.009*z%1)%1)*h,2*z,2*z);
  }
  c.save();c.translate(w/2,cy);c.scale(scale,scale);
  c.globalAlpha=.28;
  for(const radius of [228,235,280]){
    line("#d0b079",.8,()=>c.arc(0,-95,radius,Math.PI,tau));
  }
  for(let i=0;i<=120;i++){
    const a=i*Math.PI/120;
    line("#efd69f",1,()=>{
      c.moveTo(235*cos(a),-95-235*sin(a));
      const r=i%10?239:253;c.lineTo(r*cos(a),-95-r*sin(a));
    });
  }
  if(!reduced)pan+=((px<-2000?0:px/900)-pan)*dt*3;
  c.translate(0,sin(t*1.3)*7);c.rotate(pan*.08);
  c.globalAlpha=reveal;
  glow(0,-80,480,190,"#4a7098");
  for(const side of [-1,1]){
    for(let i=0;i<29;i++){
      const lift=i<18?i*2-35: (i-18)**1.45*4+8*sin(t+i);
      line(i===0?"#f5bc66":i%4?"#bedfff80":"#ffda92",i===0?3:.85,()=>{
        for(let j=0;j<=64;j++)c.lineTo(...sheet(side,j/64,1,lift));
        c.lineTo(...sheet(side,1,0,lift));
        for(let j=64;j>=0;j--)c.lineTo(...sheet(side,j/64,0,lift));
      });
      c.fillStyle=i<18?"#101b32aa":"#83baf512";c.fill();
    }
  }
  glow(0,-40,130,205,"#fdbd6899");glow(0,-35,9,135,"#fff5c9");
  feather(t);
  if(!reduced && t>2.15 && t<3.2){
    const u=(t-2.15)/1.05;
    c.save();
    c.globalAlpha=Math.sin(Math.PI*Math.sqrt(u))*(1-u);
    glow(0,-91,60+600*Math.sqrt(u),24,"#ffe6a9");
    glow(0,-91,130,190,"#ffd595");
    c.restore();
  }
  const decay=Math.exp(-dt*4);
  for(const p of points){
    const k=(1-clamp((t-p.delay)/2.25))**2;
    let x=p.x,y=p.y;
    if(k){x+=p.r*k*cos(p.a+k*3);y+=p.r*k*sin(p.a+k*3)}
    const dx=x-px,dy=y-py,d=dx*dx+dy*dy;
    const force=d<14400?(1-d/14400)**2*dt*10:0;
    p.dx=p.dx*decay+(dx-dy)*force;p.dy=p.dy*decay+(dy+dx)*force;
    x+=p.dx;y+=p.dy;
    const s=p.size*(1+2*k+Math.min(1,Math.abs(p.dx)*.03));
    c.globalAlpha=p.alpha;
    if(s<3){c.fillStyle=p.gold?"#ffcc80":"#d6eaff";c.fillRect(x,y,s,s)}
    else c.drawImage(atlas,p.glyph,p.gold?32:0,32,32,x,y,s,s);
  }
  c.restore();c.globalAlpha=1;
  if(!reduced || time<3.2 || time-lastMove<1.9)frame=requestAnimationFrame(draw);
}
function resize(){
  w=innerWidth;h=innerHeight;
  const ratio=Math.min(devicePixelRatio,1.5);
  canvas.width=w*ratio;canvas.height=h*ratio;c.scale(ratio,ratio);
  scale=Math.min(w/970,h/(h<581?1020:850));
  cy=h*(h<581?.38:.455);
  if(reduced && time>=3.2 && !frame)draw(performance.now());
}
canvas.onpointermove=e=>{
  px=(e.clientX-w/2)/scale;py=(e.clientY-cy)/scale;
  lastMove=time;
  if(!frame && dialog.open)frame=requestAnimationFrame(draw);
};
canvas.onpointerleave=canvas.onpointerup=()=>{px=-9999};
let formed=false, lastRustle=0;
canvas.addEventListener("pointermove",()=>{
  if(!reduced && Math.abs(px)<440 && py<70 && py>-200 && time-lastRustle>.65){
    lastRustle=time;
    window.FolioSound.play("rustle");
  }
});
function leave(e){
  e.preventDefault();
  if(!dialog.open)return;
  cancelAnimationFrame(frame);
  window.removeEventListener("resize",resize);
  dialog.close();dialog.remove();
  window.FolioSound.play("open");
  enter();
  if(!reduced && document.documentElement.animate){
    document.querySelector(".layout").animate([{opacity:0,transform:"translateY(12px)"},{opacity:1,transform:"none"}],
      {duration:600,easing:"cubic-bezier(.22,1,.36,1)"});
  }
}
dialog.oncancel=leave;
root.querySelector("a").onclick=leave;
document.body.append(dialog);
dialog.showModal();
if(c){
  window.addEventListener("resize",resize);
  resize();
  last=performance.now();
  draw(last);
  window.FolioSound.startIntro();
}
};
