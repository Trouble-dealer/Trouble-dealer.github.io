const companion=document.querySelector<HTMLElement>('[data-shin-companion]');
if(companion){
 const portrait=companion.querySelector<HTMLButtonElement>('.shin-portrait')!;
 const status=companion.querySelector<HTMLElement>('#shin-status')!;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const canMove=()=>!reduced.matches&&document.documentElement.dataset.motionActive==='true';
 const lines=['你回来啦！今天的难题，我们慢慢想。','认真写代码，也要认真吃饭哦！','休息一下，灵感说不定就来敲门啦。','今天也向喜欢的事情靠近一点点吧。','嘿嘿，键盘借我，我要写一个快乐程序！','记得伸伸懒腰，再去探索新世界。'];
 let index=0,animation:Animation|null=null,frame=0;
 function reset(){cancelAnimationFrame(frame);frame=0;portrait.style.removeProperty('--shin-lean');animation?.cancel();animation=null;}
 function act(action:string){
   reset();status.textContent=action==='bounce'?'准备——跳！把疲惫先抖掉一点。':action==='wiggle'?'左晃晃，右晃晃，脑袋也放个小假。':lines[index++%lines.length];
   if(!canMove()||!portrait.animate)return;
   const frames=action==='bounce'?[{transform:'translateY(0) scale(1)'},{transform:'translateY(-12px) scale(1.02)',offset:.35},{transform:'translateY(0) scale(.99)',offset:.7},{transform:'translateY(0) scale(1)'}]:[{transform:'rotate(0deg)'},{transform:'rotate(-4deg)',offset:.25},{transform:'rotate(4deg)',offset:.65},{transform:'rotate(0deg)'}];
   animation=portrait.animate(frames,{duration:action==='bounce'?650:750,easing:'ease-in-out'});
 }
 portrait.addEventListener('click',()=>act('talk'));
 companion.querySelectorAll<HTMLButtonElement>('[data-shin-action]').forEach(button=>button.addEventListener('click',()=>act(button.dataset.shinAction!)));
 portrait.addEventListener('pointermove',event=>{if(event.pointerType!=='mouse'||!canMove()||frame)return;const x=event.clientX;frame=requestAnimationFrame(()=>{frame=0;const b=portrait.getBoundingClientRect();portrait.style.setProperty('--shin-lean',Math.max(-2,Math.min(2,(x-b.left-b.width/2)/45))+'deg');});},{passive:true});
 portrait.addEventListener('pointerleave',reset);reduced.addEventListener('change',reset);
 new MutationObserver(reset).observe(document.documentElement,{attributes:true,attributeFilter:['data-motion-active']});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset();});addEventListener('pagehide',reset);
}
