// Backup chat configuration remains inside the same encrypted settings file.
(() => {
  const section = document.createElement('section');
  section.className = 'settings-section backup-api';
  section.innerHTML = `<div class="section-heading"><h2>备用回答模型 <span class="backup-help" tabindex="0" title="主回答模型因网络中断或超时无法连接时，使用备用服务重试；输入会发送给备用服务商，并可能产生费用。" aria-label="备用模型说明">?</span></h2></div><div class="settings-grid"><label>供应商<select id="backup-provider"><option value="">不启用</option><option value="groq">Groq</option><option value="openai">OpenAI</option><option value="aliyun">阿里云百炼</option><option value="doubao">豆包 · 火山方舟</option><option value="deepseek">DeepSeek</option><option value="siliconflow">硅基流动</option></select></label><label>模型<input id="backup-model" autocomplete="off"></label><label>API Key<input id="backup-key" type="password" autocomplete="off"></label></div>`;
  const settingsCard = document.querySelector('#settings .settings-card');
  settingsCard.querySelector('.provider-section').after(section);
  const provider = document.getElementById('backup-provider'), model = document.getElementById('backup-model'), key = document.getElementById('backup-key');
  const saved = desktop.loadSettings().data?.backupChat || {};
  if (providers[saved.provider]?.chat) provider.value = saved.provider;
  model.value = typeof saved.model === 'string' ? saved.model : '';
  key.value = typeof saved.key === 'string' ? saved.key : '';
  provider.addEventListener('change', () => { model.value = providers[provider.value]?.chat || ''; key.value = ''; });
  function saveBackup() {
    const result = desktop.loadSettings();
    if (result.error) return;
    const data = result.data || {};
    data.backupChat = {provider:provider.value, model:model.value.trim(), key:key.value.trim()};
    const written = desktop.saveSettings(data);
    if (written.error) setStatus(written.error);
  }
  // Existing settings listeners write first; merge backup back into their encrypted record.
  document.addEventListener('input', e => { if (e.target.closest('#settings') || e.target.matches('#source-system,#source-mic')) saveBackup(); });
  document.addEventListener('change', e => { if (e.target.closest('#settings') || e.target.matches('#source-system,#source-mic')) saveBackup(); });
  function backupConfig() {
    const p = providers[provider.value];
    return p?.chat && model.value.trim() && key.value.trim() ? {base:p.base,key:key.value.trim(),model:model.value.trim()} : null;
  }
  function networkFailure(e) { return /无法连接模型服务|无法解析模型服务|连接模型服务超时|模型服务响应超时|模型服务连接中断/.test(String(e?.message || e)); }
  const primaryRequest = apiRequest;
  apiRequest = async function(args) {
    try { return await primaryRequest(args); }
    catch (e) {
      const backup = backupConfig();
      if (!backup || args.audio || args.signal?.aborted || !args.json?.messages || args.json.messages.some(message => Array.isArray(message.content)) || args.base !== settings().base || !networkFailure(e)) throw e;
      setStatus('主服务连接失败，正在使用备用模型');
      try { return await primaryRequest({...args,base:backup.base,key:backup.key,json:{...args.json,model:backup.model}}); }
      catch (error) { throw new Error(String(error?.message || error).split(backup.key).join('[已隐藏]')); }
    }
  };
  if (window.__roleBridge) window.__roleBridge.apiRequest = apiRequest;
  window.backupChatStream = async function(args, signal, hasOutput) {
    try { return await desktop.apiStream(args); }
    catch (e) {
      const backup = backupConfig();
      if (!backup || signal.aborted || hasOutput() || !networkFailure(e)) throw e;
      setStatus('主服务连接失败，正在使用备用模型');
      try { return await desktop.apiStream({...args,url:backup.base+'/chat/completions',key:backup.key,json:{...args.json,model:backup.model}}); }
      catch (error) { throw new Error(String(error?.message || error).split(backup.key).join('[已隐藏]')); }
    }
  };
})();
