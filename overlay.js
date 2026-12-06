function renderMarkdown(text){const renderer=new marked.Renderer();renderer.html=()=>'';renderer.image=()=>'';const parsed=new DOMParser().parseFromString(marked.parse(text,{gfm:true,breaks:true,renderer}),'text/html'),root=document.createElement('div'),allowed=new Set(['P','STRONG','EM','UL','OL','LI','PRE','CODE','BR','BLOCKQUOTE']);function add(parent,node){if(node.nodeType===Node.TEXT_NODE){parent.append(document.createTextNode(node.nodeValue));return}if(node.nodeType!==Node.ELEMENT_NODE||['SCRIPT','STYLE','IFRAME','SVG','MATH'].includes(node.tagName))return;let target=parent;if(allowed.has(node.tagName)){target=document.createElement(node.tagName.toLowerCase());parent.append(target)}for(const child of node.childNodes)add(target,child)}for(const node of parsed.body.childNodes)add(root,node);return root}
const $=id=>document.getElementById(id);
const startButton=$('start'),stopButton=$('stop'),statusText=$('status-text');
function syncTransport(running,status){
  document.body.dataset.running=running?'true':'false';
  startButton.disabled=running;
  stopButton.disabled=!running;
  const text=typeof status==='string'&&status.trim()?status.trim():(running?'识别中':'待机');
  statusText.textContent=text;
  $('status-pill').title=text;
}
$('close').onclick=()=>window.desktop.close();
$('opacity').oninput=e=>window.desktop.opacity(Number(e.target.value)/100);
startButton.onclick=()=>{
  startButton.disabled=true;
  statusText.textContent='正在启动…';
  window.desktop.overlayAction('start');
};
stopButton.onclick=()=>{
  stopButton.disabled=true;
  statusText.textContent='正在结束…';
  window.desktop.overlayAction('stop');
};
window.desktop.onData(data=>{$('caption').textContent=data.caption||'';syncTransport(data.running===true,data.status);const answers=Array.isArray(data.answers)?data.answers:[],container=$('answers'),scroll=document.querySelector('main'),wasAtTop=scroll.scrollTop<20,oldHeight=scroll.scrollHeight;const current=new Map([...container.children].map(node=>[node.dataset.id,node]));for(const [index,item] of answers.entries()){if(!item||typeof item.id!=='string')continue;let node=current.get(item.id);if(!node){node=document.createElement('article');node.dataset.id=item.id;const question=document.createElement('div');question.className='question';const answer=document.createElement('div');answer.className='answer';node.append(question,answer)}node.className=index===0?'latest':'older';node.children[0].textContent=item.question||'';node.children[1].replaceChildren(renderMarkdown(item.answer||''));const existing=container.children[index];if(existing!==node)container.insertBefore(node,existing||null);current.delete(item.id)}for(const node of current.values())node.remove();if(wasAtTop)scroll.scrollTop=0;else scroll.scrollTop+=scroll.scrollHeight-oldHeight});
const overlaySystemTheme = matchMedia('(prefers-color-scheme: dark)');
function syncOverlayTheme() {
  const preference = localStorage.getItem('huimian.theme');
  document.documentElement.dataset.theme = preference === 'dark' || preference === 'light'
    ? preference
    : overlaySystemTheme.matches ? 'dark' : 'light';
}
syncOverlayTheme();
overlaySystemTheme.addEventListener('change', syncOverlayTheme);
window.addEventListener('storage', event => {
  if (event.key === 'huimian.theme' || event.key === null) syncOverlayTheme();
});
