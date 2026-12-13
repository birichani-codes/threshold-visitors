function createFeedback(){
 let timer,remaining=6500,started=0,action=null;
 const root=()=>document.querySelector('#toast');
 function dismiss(){clearTimeout(timer);const el=root();if(!el)return;el.classList.remove('visible');if(el.matches(':popover-open'))el.hidePopover();el.replaceChildren();action=null;}
 function pause(){clearTimeout(timer);remaining=Math.max(0,remaining-(Date.now()-started));}
 function resume(){started=Date.now();clearTimeout(timer);if(remaining>0)timer=setTimeout(dismiss,remaining);}
 function show(message,options={}){dismiss();const el=root();if(!el)return;el.setAttribute('popover','manual');el.setAttribute('aria-live','polite');el.setAttribute('aria-atomic','true');el.dataset.type=options.type||'info';
  const mark=document.createElement('span');mark.className='feedback-mark';mark.textContent=options.type==='error'?'!':options.type==='success'?'✓':'i';mark.setAttribute('aria-hidden','true');
  const content=document.createElement('div');content.className='feedback-content';const title=document.createElement('strong');title.textContent=options.title||(options.type==='error'?'Something needs attention':options.type==='success'?'Done':'Update');const text=document.createElement('span');text.textContent=message;content.append(title,text);el.append(mark,content);
  if(options.onAction){action=document.createElement('button');action.type='button';action.className='feedback-action';action.textContent=options.actionLabel||'View';action.onclick=()=>{dismiss();options.onAction();};el.append(action);}
  const button=document.createElement('button');button.type='button';button.className='feedback-dismiss';button.setAttribute('aria-label','Dismiss notification');button.textContent='×';button.onclick=dismiss;el.append(button);el.classList.add('visible');if(el.showPopover)el.showPopover();remaining=options.type==='error'?12000:6500;el.onmouseenter=pause;el.onmouseleave=resume;el.onfocusin=pause;el.onfocusout=resume;resume();
 }
 return {show,clear:dismiss};
}
