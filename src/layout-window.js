import {LayoutRenderer} from './renderer.js';
import {fitLayoutView} from './editor.js';

export function mountLayoutWindow(host, snapshot, toggleRun) {
  let popup=null,timer=null;
  const button=document.createElement('button');
  button.textContent='⛶ 레이아웃 전체화면 · 새 창';
  button.type='button';host.append(button);
  const stop=()=>{clearInterval(timer);timer=null;};
  window.addEventListener('pagehide',()=>{stop();popup?.close();});
  button.addEventListener('click',()=>{
    if(popup&&!popup.closed){popup.focus();return;}
    popup=window.open('about:blank','conveyor-layout-live','popup,width=1440,height=900,resizable=yes,scrollbars=no');
    if(!popup){alert('브라우저에서 이 사이트의 팝업을 허용한 뒤 다시 눌러주세요.');return;}
    const doc=popup.document;doc.title='레이아웃 실시간 보기';
    doc.body.style.cssText='margin:0;background:#071019;color:#d8f3ff;font:14px system-ui;overflow:hidden';
    const bar=doc.createElement('div');bar.style.cssText='height:48px;display:flex;align-items:center;gap:12px;padding:0 16px';
    const label=doc.createElement('span');label.textContent='실시간 레이아웃 · 원래 창과 같은 시뮬레이션';bar.append(label);
    const play=doc.createElement('button');play.textContent='재생 / 일시정지';play.onclick=toggleRun;bar.append(play);
    const full=doc.createElement('button');full.textContent='화면 가득 보기';full.onclick=()=>doc.documentElement.requestFullscreen?.().catch(()=>{});bar.append(full);
    const canvas=doc.createElement('canvas');canvas.style.cssText='display:block;width:100%;height:calc(100vh - 48px)';doc.body.append(bar,canvas);
    const first=snapshot();const renderer=new LayoutRenderer(canvas,first.layout);
    function draw(){
      if(popup.closed){stop();return;}
      const current=snapshot(),width=Math.max(100,popup.innerWidth),height=Math.max(100,popup.innerHeight-48);
      if(renderer.layout!==current.layout||canvas.width!==width||canvas.height!==height){renderer.setLayout(current.layout);canvas.width=width;canvas.height=height;renderer.setView(fitLayoutView(current.layout,width,height));}
      renderer.backgroundImage=current.renderer.backgroundImage;renderer.overlayMode=current.renderer.overlayMode;renderer.flowFilter=current.renderer.flowFilter;
      renderer.draw(current.state);
    }
    draw();timer=setInterval(draw,50);popup.addEventListener('pagehide',stop);
  });
}
