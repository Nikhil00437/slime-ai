/* Slime-AI Desktop renderer — standalone UI, no website code.
 * The `renderMarkdown` function is tested in electron/lib/__tests__/markdown.test.ts
 * and lives for reference in electron/lib/markdown.ts. It is inlined here to
 * keep the renderer a single-file load with no build step.
 */
(function () {
  'use strict';

  /* ---- inlined markdown renderer (see electron/lib/markdown.ts) ---- */
  function escapeHtml(s) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function safeLink(h) { return /^(https?:\/\/|mailto:|\/)/.test(h); }
  function inlineMd(s) {
    s = escapeHtml(s);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<em>[image: $1]</em>');
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function(m, t, u) { return safeLink(u) ? '<a href="'+escapeHtml(u)+'">'+t+'</a>' : t; });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    s = s.replace(/_([^_]+)_/g, '<em>$1</em>');
    return s;
  }
  function renderMarkdown(md) {
    if (!md.trim()) return '';
    var lines = md.split('\n'), out = [], i = 0;
    while (i < lines.length) {
      var line = lines[i], fm = line.match(/^```(\w*)/);
      if (fm) {
        var lang = fm[1], code = [];
        for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i]);
        i++;
        var cc = escapeHtml(code.join('\n'));
        out.push(lang ? '<pre><code class="language-'+escapeHtml(lang)+'">'+cc+'</code></pre>' : '<pre><code>'+cc+'</code></pre>');
        continue;
      }
      var hm = line.match(/^(#{1,6})\s+(.+)/);
      if (hm) { out.push('<h'+hm[1].length+'>'+inlineMd(hm[2])+'</h'+hm[1].length+'>'); i++; continue; }
      if (line.match(/^[-*+]\s+/)) {
        var items = [];
        while (i < lines.length && lines[i].match(/^[-*+]\s+/)) { items.push('<li>'+inlineMd(lines[i].replace(/^[-*+]\s+/,''))+'</li>'); i++; }
        out.push('<ul>'+items.join('')+'</ul>'); continue;
      }
      var para = [];
      while (i < lines.length && lines[i] !== '' && !lines[i].startsWith('```') && !lines[i].startsWith('#') && !lines[i].match(/^[-*+]\s+/)) { para.push(lines[i]); i++; }
      if (para.length > 0) out.push('<p>'+inlineMd(para.join('\n')).replace(/\n/g,'<br>')+'</p>');
      if (i < lines.length && lines[i] === '') i++;
    }
    return out.join('\n');
  }
  /* ---- end of markdown renderer ---- */

  var slime = window.slime;

  var DEFAULT_BASE_URLS = {
    ollama: 'http://localhost:11434',
    lmstudio: 'http://localhost:1234',
    openai: 'https://api.openai.com/v1',
    anthropic: 'https://api.anthropic.com/v1',
    openrouter: 'https://openrouter.ai/api/v1',
    gemini: 'https://generativelanguage.googleapis.com/v1beta',
    grok: 'https://api.x.ai/v1',
  };

  var STORAGE_KEY = 'slime-electron-config';
  var storage;

  try { storage = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
  catch(e) { storage = {}; }

  var state = {
    conversation: null,
    streaming: false,
    assistantBody: null,
    assistantMsg: null,
  };

  function $(id) { return document.getElementById(id); }
  var els = {
    vaultStatus: $('vault-status'),
    provider: $('provider'),
    baseUrl: $('baseUrl'),
    apiKey: $('apiKey'),
    healthDot: $('healthDot'),
    detect: $('detect'),
    model: $('model'),
    temperature: $('temperature'),
    tempDisplay: $('tempDisplay'),
    maxTokens: $('maxTokens'),
    systemPrompt: $('systemPrompt'),
    convList: $('convList'),
    newChat: $('newChat'),
    messages: $('messages'),
    input: $('input'),
    send: $('send'),
    stop: $('stop'),
    toasts: $('toasts'),
  };

  function uid() { return 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,7); }
  function now() { return Date.now(); }
  function fmtTime(ts) { return new Date(ts).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}); }

  function persistConfig() {
    storage.provider = els.provider.value;
    storage.baseUrl = els.baseUrl.value;
    storage.modelId = els.model.value;
    storage.systemPrompt = els.systemPrompt.value;
    storage.temperature = els.temperature.value;
    storage.maxTokens = els.maxTokens.value;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(storage)); } catch(e) {}
  }

  function restoreConfig() {
    if (storage.provider) { els.provider.value = storage.provider; changeProvider(); }
    if (storage.baseUrl) { els.baseUrl.value = storage.baseUrl; scheduleHealthCheck(); }
    if (storage.modelId) els.model.value = storage.modelId;
    if (storage.systemPrompt) els.systemPrompt.value = storage.systemPrompt;
    if (storage.temperature) els.temperature.value = storage.temperature;
    if (storage.maxTokens) els.maxTokens.value = storage.maxTokens;
    els.tempDisplay.textContent = els.temperature.value;
  }

  function changeProvider() {
    var url = DEFAULT_BASE_URLS[els.provider.value];
    if (url) els.baseUrl.value = url;
    scheduleHealthCheck();
  }

  var healthTimer = null;
  function scheduleHealthCheck() {
    if (healthTimer) clearTimeout(healthTimer);
    healthTimer = setTimeout(checkHealth, 600);
  }

  function checkHealth() {
    var url = els.baseUrl.value.trim();
    if (!url) { setHealthDot('unknown'); return; }
    setHealthDot('checking');
    slime.health(els.provider.value, url, els.apiKey.value.trim() || undefined)
      .then(function (ok) { setHealthDot(ok ? 'online' : 'offline'); })
      .catch(function () { setHealthDot('offline'); });
  }

  function setHealthDot(state) {
    els.healthDot.className = 'health-dot ' + state;
    els.healthDot.title = state === 'online' ? 'Connected' : state === 'offline' ? 'Cannot reach server' : state === 'checking' ? 'Checking…' : 'Unknown';
  }

  var toastTimer = null;
  function showToast(message, type) {
    var el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    el.textContent = message;
    els.toasts.appendChild(el);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      while (els.toasts.firstChild) els.toasts.removeChild(els.toasts.firstChild);
    }, 5000);
  }

  function newConversation() {
    state.conversation = {
      id: uid(),
      title: 'New Chat',
      messages: [],
      modelId: els.model.value,
      provider: els.provider.value,
    };
    state.assistantBody = null;
    state.assistantMsg = null;
    els.messages.innerHTML = '';
    renderConvList();
    els.input.focus();
  }

  function renderConvList() {
    slime.listConversations().then(function (convs) {
      els.convList.innerHTML = '';
      convs.forEach(function (c) {
        var li = document.createElement('li');
        if (state.conversation && c.id === state.conversation.id) li.classList.add('active');
        var title = document.createElement('span');
        title.className = 'title';
        title.textContent = c.title;
        title.title = 'Double-click to rename';
        title.addEventListener('dblclick', function () {
          renameConversation(c.id);
        });
        var del = document.createElement('span');
        del.className = 'del';
        del.textContent = '\u2715';
        del.onclick = function (e) {
          e.stopPropagation();
          slime.deleteConversation(c.id).then(renderConvList).catch(function () {
            showToast('Failed to delete conversation', 'error');
          });
        };
        li.append(title, del);
        li.onclick = function () { openConversation(c.id); };
        els.convList.appendChild(li);
      });
    });
  }

  function renameConversation(id) {
    var name = prompt('Rename conversation:');
    if (!name || !name.trim()) return;
    slime.loadConversation(id).then(function (conv) {
      if (!conv) return;
      conv.title = name.trim();
      slime.saveConversation(conv).then(renderConvList).catch(function () {
        showToast('Failed to rename conversation', 'error');
      });
    });
  }

  function openConversation(id) {
    slime.loadConversation(id).then(function (conv) {
      if (!conv) return;
      state.conversation = conv;
      state.assistantBody = null;
      state.assistantMsg = null;
      els.messages.innerHTML = '';
      conv.messages.forEach(function (m) { appendMessage(m.role, m.content, m.model, m.timestamp); });
      renderConvList();
    });
  }

  function appendMessage(role, content, model, timestamp) {
    var wrap = document.createElement('div');
    wrap.className = 'msg ' + role;
    var roleEl = document.createElement('div');
    roleEl.className = 'role';
    roleEl.textContent = role === 'user' ? 'You' : model || 'Assistant';
    wrap.appendChild(roleEl);

    var body = document.createElement('div');
    body.className = 'body';
    if (role === 'assistant') {
      body.innerHTML = renderMarkdown(content);
    } else {
      body.textContent = content;
    }
    wrap.appendChild(body);

    if (timestamp) {
      var timeEl = document.createElement('div');
      timeEl.className = 'time';
      timeEl.textContent = fmtTime(timestamp);
      wrap.appendChild(timeEl);
    }

    els.messages.appendChild(wrap);
    els.messages.scrollTop = els.messages.scrollHeight;
    return body;
  }

  function send() {
    var text = els.input.value.trim();
    if (!text || state.streaming) return;
    if (!state.conversation) newConversation();

    var conv = state.conversation;
    conv.provider = els.provider.value;
    conv.modelId = els.model.value;
    if (conv.messages.length === 0) conv.title = text.slice(0, 40);

    var ts = now();
    conv.messages.push({
      id: uid(), role: 'user', content: text,
      model: '', provider: conv.provider, timestamp: ts,
    });
    appendMessage('user', text, '', ts);

    state.assistantBody = appendMessage('assistant', '', conv.modelId, ts);
    state.assistantMsg = {
      id: uid(), role: 'assistant', content: '',
      model: conv.modelId, provider: conv.provider, timestamp: ts,
    };
    conv.messages.push(state.assistantMsg);

    var req = {
      provider: conv.provider,
      baseUrl: els.baseUrl.value.trim(),
      modelId: conv.modelId,
      messages: conv.messages.map(function (m) {
        return { id: m.id, role: m.role, content: m.content, model: m.model,
                 provider: m.provider, timestamp: m.timestamp };
      }),
      systemPrompt: els.systemPrompt.value,
      temperature: parseFloat(els.temperature.value) || 0.7,
      maxTokens: parseInt(els.maxTokens.value, 10) || 2048,
      apiKey: els.apiKey.value.trim() || undefined,
    };

    els.input.value = '';
    state.streaming = true;
    els.send.disabled = true;
    els.stop.hidden = false;
    persistConfig();
    slime.sendChat(req);
  }

  function finishStream(usage) {
    state.streaming = false;
    els.send.disabled = false;
    els.stop.hidden = true;

    if (state.assistantBody && state.assistantMsg) {
      state.assistantBody.innerHTML = renderMarkdown(state.assistantMsg.content) || '*(empty)*';
      if (state.conversation && state.assistantMsg.timestamp) {
        var timeEl = document.createElement('div');
        timeEl.className = 'time';
        timeEl.textContent = fmtTime(state.assistantMsg.timestamp);
        state.assistantBody.parentElement.appendChild(timeEl);
      }
      if (usage) {
        var u = document.createElement('div');
        u.className = 'usage';
        u.textContent = 'tokens: ' + (usage.inputTokens||0) + ' in / ' + (usage.outputTokens||0) + ' out';
        state.assistantBody.parentElement.appendChild(u);
      }
    }
    state.assistantBody = null;
    state.assistantMsg = null;
    if (state.conversation) slime.saveConversation(state.conversation).then(renderConvList).catch(function () {
      showToast('Failed to save conversation', 'error');
    });
  }

  function stop() {
    slime.cancelChat(0);
    state.streaming = false;
    els.send.disabled = false;
    els.stop.hidden = true;
  }

  // ---- streaming subscriptions (registered once) ----
  slime.onChatChunk(function (p) {
    if (!state.assistantBody || !state.assistantMsg) return;
    state.assistantMsg.content += p.text;
    state.assistantBody.innerHTML = renderMarkdown(state.assistantMsg.content);
    els.messages.scrollTop = els.messages.scrollHeight;
  });

  slime.onChatDone(function (p) { finishStream(p.usage); });

  slime.onChatError(function (p) {
    if (state.assistantBody) {
      state.assistantBody.parentElement.classList.add('error');
      state.assistantBody.textContent = 'Error: ' + p.error;
      if (state.assistantMsg) state.assistantMsg.content = 'Error: ' + p.error;
    }
    finishStream(undefined);
  });

  // ---- wiring ----
  els.provider.addEventListener('change', function () {
    changeProvider();
    persistConfig();
    scheduleHealthCheck();
  });

  els.baseUrl.addEventListener('change', function () {
    persistConfig();
    scheduleHealthCheck();
  });
  els.model.addEventListener('change', persistConfig);
  els.systemPrompt.addEventListener('change', persistConfig);
  els.temperature.addEventListener('input', function () {
    els.tempDisplay.textContent = els.temperature.value;
    persistConfig();
  });
  els.maxTokens.addEventListener('change', persistConfig);
  els.apiKey.addEventListener('change', persistConfig);

  els.detect.addEventListener('click', function () {
    els.detect.disabled = true;
    els.detect.textContent = 'Detecting…';
    slime.detectModels(els.provider.value, els.baseUrl.value.trim(), els.apiKey.value.trim() || undefined)
      .then(function (models) {
        els.model.innerHTML = '<option value="">—</option>';
        if (models.length === 0) {
          showToast('No models found — is the server running on that URL?', 'error');
          return;
        }
        models.forEach(function (m) {
          var opt = document.createElement('option');
          opt.value = m.id;
          opt.textContent = m.name || m.id;
          els.model.appendChild(opt);
        });
        // Re-select the previously stored modelId
        if (storage.modelId) els.model.value = storage.modelId;
      })
      .catch(function (err) {
        showToast('Detection failed: ' + (err.message || err), 'error');
      })
      .finally(function () { els.detect.disabled = false; els.detect.textContent = 'Detect Models'; });
  });

  els.newChat.addEventListener('click', newConversation);
  els.send.addEventListener('click', send);
  els.stop.addEventListener('click', stop);
  els.input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });

  slime.onVaultStatus(function (status) {
    els.vaultStatus.textContent = status && status.connected ? 'vault \u2713' : 'vault \u2717';
  });

  slime.onNewChat(function () { newConversation(); });

  restoreConfig();
  renderConvList();
})();
