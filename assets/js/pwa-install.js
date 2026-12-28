(()=>{
  'use strict';
  let promptEvent=null,button=null,help=null;
  const installed=()=>window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone===true;
  const ios=()=>/iPad|iPhone|iPod/.test(navigator.userAgent)||(/Mac/.test(navigator.platform)&&navigator.maxTouchPoints>1);
  const remove=()=>{button?.remove();help?.remove();button=help=null};
  function showHelp(){
    if(help){help.remove();help=null;return}
    help=document.createElement('section');help.setAttribute('role','status');
    help.style.cssText='position:fixed;bottom:134px;right:14px;max-width:min(300px,calc(100vw - 28px));box-sizing:border-box;background:white;color:#173d2b;border:1px solid #dce6e1;border-radius:12px;padding:14px;z-index:9988;box-shadow:0 10px 25px #0002;font:14px/1.45 system-ui';
    help.textContent=ios()?'Në Safari: prek Share (ndarje), pastaj Add to Home Screen (Shto në ekranin kryesor).':'Në menynë e shfletuesit zgjidh “Install app” ose “Add to Home screen”, nëse ofrohet.';
    document.body.append(help);
  }
  function ensure(){
    if(installed()){remove();return}
    if(button||!document.body||(!promptEvent&&!ios()))return;
    button=document.createElement('button');button.type='button';button.className='zz-pwa-install';button.setAttribute('aria-label','Instalo ZemZem');
    button.textContent='↓ Instalo ZemZem';
    button.style.cssText='position:fixed;right:14px;bottom:86px;z-index:9988;border:0;border-radius:999px;padding:10px 14px;background:#173d2b;color:#fff;font:800 12px/1.3 system-ui,sans-serif;box-shadow:0 10px 28px #0003;cursor:pointer';
    button.onclick=async()=>{
      if(!promptEvent){showHelp();return}
      const event=promptEvent;promptEvent=null;button.disabled=true;
      try{await event.prompt();const choice=await event.userChoice;if(choice?.outcome==='accepted'){remove();return}}catch{}
      if(button){button.disabled=false;if(!ios())remove();}
    };
    document.body.append(button);
  }
  function boot(){
    ensure();
    if('serviceWorker'in navigator)navigator.serviceWorker.register('/service-worker.js',{scope:'/'}).catch(()=>{});
  }
  window.addEventListener('beforeinstallprompt',e=>{if(installed())return;e.preventDefault();promptEvent=e;ensure()});
  window.addEventListener('appinstalled',()=>{promptEvent=null;remove()});
  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change',ensure);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
