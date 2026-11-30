(() => {
  const style = document.createElement('style');
  style.textContent = `
  .app-notice-backdrop{position:fixed;inset:0;z-index:10050;background:rgba(15,30,52,.38);display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(2px)}
  .app-notice-card{width:min(100%,430px);background:#fff;border:1px solid #dfe6ef;border-radius:18px;padding:24px;box-shadow:0 20px 60px rgba(15,35,65,.2);font-family:inherit;color:#102b4e;animation:appNoticeIn .16s ease-out}
  .app-notice-icon{width:42px;height:42px;border-radius:13px;background:#edf3ff;color:#245bc7;display:grid;place-items:center;margin-bottom:14px;font-size:21px;font-weight:800}
  .app-notice-card h3{margin:0 0 8px;font-size:19px;line-height:1.3;font-weight:800;color:#102b4e}
  .app-notice-card p{margin:0;color:#53657d;font-size:14px;line-height:1.65;overflow-wrap:anywhere}
  .app-notice-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:22px}
  .app-notice-actions button{border:1px solid #d9e2ee;border-radius:10px;padding:10px 16px;min-height:40px;background:#fff;color:#344a66;font:700 14px inherit;cursor:pointer}
  .app-notice-actions .app-primary{background:#245bc7;border-color:#245bc7;color:white}
  .app-notice-actions .app-danger{background:#b83232;border-color:#b83232;color:white}
  @keyframes appNoticeIn{from{opacity:0;transform:translateY(5px) scale(.99)}to{opacity:1;transform:none}}
  @media(max-width:480px){.app-notice-card{padding:20px;border-radius:16px}.app-notice-actions button{flex:1}}
  `;
  document.head.appendChild(style);
  function dialog({title='Informasi', message='', confirm=false, danger=false, icon='i', okText='Mengerti', cancelText='Batal'}) {
    return new Promise(resolve => {
      const overlay = document.createElement('div'); overlay.className='app-notice-backdrop'; overlay.setAttribute('role','presentation');
      const card=document.createElement('section'); card.className='app-notice-card'; card.setAttribute('role','dialog'); card.setAttribute('aria-modal','true');
      const ico=document.createElement('div'); ico.className='app-notice-icon'; ico.textContent=icon;
      const h=document.createElement('h3'); h.textContent=title;
      const p=document.createElement('p'); p.textContent=String(message);
      const actions=document.createElement('div'); actions.className='app-notice-actions';
      const finish=value=>{document.removeEventListener('keydown',keyHandler);overlay.remove();resolve(value)};
      const keyHandler=e=>{if(e.key==='Escape')finish(false);if(e.key==='Enter'&&!confirm)finish(true)};
      if(confirm){const cancel=document.createElement('button');cancel.textContent=cancelText;cancel.onclick=()=>finish(false);actions.appendChild(cancel)}
      const ok=document.createElement('button');ok.className=(danger?'app-danger':'app-primary');ok.textContent=okText;ok.onclick=()=>finish(true);actions.appendChild(ok);
      card.append(ico,h,p,actions);overlay.appendChild(card);overlay.addEventListener('click',e=>{if(e.target===overlay&&confirm)finish(false)});document.body.appendChild(overlay);document.addEventListener('keydown',keyHandler);ok.focus();
    });
  }
  window.appNotice=(message, options={})=>dialog({message,...options});
  window.appConfirm=(message, options={})=>dialog({message,confirm:true,title:options.title||'Konfirmasi tindakan',icon:options.icon||'?',okText:options.okText||'Ya, lanjutkan',cancelText:options.cancelText||'Batal',danger:options.danger??true});
  // Convert any remaining native browser alerts into the app's own dialog.
  window.alert=(message)=>{window.appNotice(String(message),{title:'Informasi AWS Monitor',icon:'i',okText:'Mengerti'});};
})();
