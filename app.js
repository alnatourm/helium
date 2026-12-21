import {
  createSkillEngine,
  isArabic,
  parseSkillMarkdown,
  exportSkillMarkdown,
} from './skills.js';

const MODEL_PRESETS = [
  {
    id: 'onnx-community/SmolLM2-135M-Instruct-ONNX-MHA',
    label: 'SmolLM2 135M',
    badge: 'Mobile Ultra-Light',
    size: '~118–182 MB · 135M params',
    defaultDtype: 'int8',
    desc: 'Fastest download and lowest RAM usage for older phones and quick local CPU tests.',
  },
  {
    id: 'onnx-community/SmolLM2-360M-Instruct-ONNX',
    label: 'SmolLM2 360M',
    badge: 'Recommended',
    size: '~272 MB · 360M params',
    defaultDtype: 'q4',
    desc: 'Balanced English assistant that fits comfortably in desktop and modern mobile browsers.',
  },
  {
    id: 'onnx-community/LFM2-350M-ONNX',
    label: 'LFM2 350M',
    badge: 'Fast CPU',
    size: '~255 MB · 350M params',
    defaultDtype: 'q4f16',
    desc: 'Compact hybrid architecture tuned for crisp local edge generation speed.',
  },
  {
    id: 'onnx-community/Qwen3-0.6B-ONNX',
    label: 'Qwen3 0.6B',
    badge: 'Multilingual',
    size: '~450 MB · 600M params',
    defaultDtype: 'q4',
    desc: 'Strongest general reasoning and multilingual support for capable phones and desktop CPUs.',
  },
];

const THEME_KEY = 'helium.theme.v1';
const VOICE_LANG_KEY = 'helium.voice.lang.v1';
const AUTO_SPEAK_KEY = 'helium.voice.autospeak.v1';

const state = {
  view: 'chat',
  messages: [],
  selectedModelId: MODEL_PRESETS[1].id,
  loadedModelId: null,
  loadedDevice: null,
  modelStatus: 'idle', // idle | loading | ready | error
  generating: false,
  activeRequestId: null,
  worker: null,
  skillEngine: createSkillEngine(),
  toastTimer: null,
  voiceLang: 'ar-JO',
  autoSpeak: false,
  listening: false,
  recognition: null,
  speakingMsgId: null,
};

// DOM References
const $ = (id) => document.getElementById(id);

const els = {
  sidebar: $('sidebar'),
  drawerBackdrop: $('drawer-backdrop'),
  mobileMenuBtn: $('mobile-menu-btn'),
  themeToggleBtn: $('theme-toggle-btn'),
  topbarTitle: $('topbar-title'),
  topbarModelChip: $('topbar-model-chip'),
  topbarStatusDot: $('topbar-status-dot'),
  topbarStatusText: $('topbar-status-text'),
  sidebarModelName: $('sidebar-model-name'),
  sidebarStatusDot: $('sidebar-status-dot'),
  sidebarModelMeta: $('sidebar-model-meta'),
  navSkillCount: $('nav-skill-count'),
  newChatBtn: $('new-chat-btn'),
  sidebarAddSkillBtn: $('sidebar-add-skill-btn'),

  chatScroll: $('chat-scroll'),
  welcomePanel: $('welcome-panel'),
  messageList: $('message-list'),
  composerForm: $('composer-form'),
  composerInput: $('composer-input'),
  micBtn: $('mic-btn'),
  sendBtn: $('send-btn'),
  stopBtn: $('stop-btn'),
  composerHint: $('composer-hint'),
  voiceLangSelect: $('voice-lang-select'),
  autoSpeakBtn: $('auto-speak-btn'),
  autoSpeakLabel: $('auto-speak-label'),

  skillGrid: $('skill-grid'),
  openSkillModalBtn: $('open-skill-modal-btn'),
  importSkillBtn: $('import-skill-btn'),
  importSkillInput: $('import-skill-input'),
  exportSkillsBtn: $('export-skills-btn'),
  resetSkillsBtn: $('reset-skills-btn'),
  notesPreview: $('notes-preview'),
  tasksPreview: $('tasks-preview'),

  modelGrid: $('model-grid'),
  customModelInput: $('custom-model-input'),
  deviceSelect: $('device-select'),
  dtypeSelect: $('dtype-select'),
  tempInput: $('temp-input'),
  maxTokensInput: $('max-tokens-input'),
  systemPromptInput: $('system-prompt-input'),
  loadProgressTrack: $('load-progress-track'),
  loadProgressFill: $('load-progress-fill'),
  modelRuntimeStatus: $('model-runtime-status'),
  loadModelBtn: $('load-model-btn'),
  unloadModelBtn: $('unload-model-btn'),

  skillModalBackdrop: $('skill-modal-backdrop'),
  skillModalTitle: $('skill-modal-title'),
  closeSkillModalBtn: $('close-skill-modal-btn'),
  cancelSkillModalBtn: $('cancel-skill-modal-btn'),
  skillForm: $('skill-form'),
  skillEditId: $('skill-edit-id'),
  skillNameInput: $('skill-name-input'),
  skillDescInput: $('skill-desc-input'),
  skillTriggersInput: $('skill-triggers-input'),
  skillInstructionsInput: $('skill-instructions-input'),
  skillFactsInput: $('skill-facts-input'),

  toast: $('toast'),
};

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatLightMarkdown(text) {
  const escaped = escapeHtml(text);
  return escaped
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![*\w])/g, '$1<em>$2</em>');
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    els.toast.classList.remove('visible');
  }, 2600);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(THEME_KEY, theme);
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'dark' || saved === 'light') {
    applyTheme(saved);
  } else if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    applyTheme('dark');
  } else {
    applyTheme('light');
  }
}

// Voice Input (STT) & Voice Output (TTS)
function getSpeechRecognitionCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function getEffectiveVoiceLang() {
  if (state.voiceLang === 'auto') {
    return navigator.language || 'en-US';
  }
  return state.voiceLang || 'ar-JO';
}

function stripMarkdownForSpeech(text) {
  return String(text || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^[-*]\s+/gm, '')
    .replace(/\n+/g, '. ')
    .trim();
}

function pickSpeechVoice(langTag, textIsArabic) {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;

  const target = (textIsArabic ? (langTag.startsWith('ar') ? langTag : 'ar') : (langTag.startsWith('en') ? langTag : 'en')).toLowerCase();
  const base = target.split('-')[0];

  return (
    voices.find((v) => v.lang.toLowerCase() === target) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(base)) ||
    null
  );
}

function stopSpeaking() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (state.speakingMsgId !== null) {
    state.speakingMsgId = null;
    renderMessages();
  }
}

function speakText(text, msgId = null) {
  if (!('speechSynthesis' in window)) {
    showToast('Voice output is not supported in this browser.');
    return;
  }
  const clean = stripMarkdownForSpeech(text);
  if (!clean) return;

  // Toggle off if already speaking this exact message
  if (msgId && state.speakingMsgId === msgId) {
    stopSpeaking();
    return;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  const textIsArabic = isArabic(clean);
  const preferredLang = textIsArabic
    ? (state.voiceLang.startsWith('ar') ? state.voiceLang : 'ar-SA')
    : (state.voiceLang.startsWith('en') ? state.voiceLang : 'en-US');

  utterance.lang = preferredLang;
  const voice = pickSpeechVoice(preferredLang, textIsArabic);
  if (voice) utterance.voice = voice;
  utterance.rate = 1;

  state.speakingMsgId = msgId;
  utterance.onend = () => {
    if (state.speakingMsgId === msgId) {
      state.speakingMsgId = null;
      renderMessages();
    }
  };
  utterance.onerror = () => {
    if (state.speakingMsgId === msgId) {
      state.speakingMsgId = null;
      renderMessages();
    }
  };

  if (msgId) renderMessages();
  window.speechSynthesis.speak(utterance);
}

function updateAutoSpeakUI() {
  els.autoSpeakBtn.setAttribute('aria-pressed', state.autoSpeak ? 'true' : 'false');
  els.autoSpeakLabel.textContent = state.autoSpeak ? 'Voice on' : 'Voice off';
}

function setListeningUI(isListening) {
  state.listening = isListening;
  els.micBtn.classList.toggle('listening', isListening);
  els.micBtn.setAttribute('aria-pressed', isListening ? 'true' : 'false');
  els.micBtn.setAttribute('aria-label', isListening ? 'Stop voice input' : 'Start voice input');
  if (isListening) {
    els.composerHint.textContent = `Listening (${getEffectiveVoiceLang()})… tap mic to stop`;
  } else {
    updateStatusUI();
  }
}

function toggleListening() {
  const SpeechRec = getSpeechRecognitionCtor();
  if (!SpeechRec) {
    showToast('Voice input is not supported in this browser. Try Chrome, Edge, or Safari.');
    return;
  }

  if (state.listening && state.recognition) {
    state.recognition.stop();
    return;
  }

  stopSpeaking();

  const recognition = new SpeechRec();
  recognition.lang = getEffectiveVoiceLang();
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  const baseText = els.composerInput.value.trim();

  recognition.onstart = () => {
    setListeningUI(true);
  };

  recognition.onresult = (event) => {
    let transcript = '';
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    const combined = baseText ? `${baseText} ${transcript}`.trim() : transcript.trim();
    els.composerInput.value = combined;
    autoResizeComposer();
  };

  recognition.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      showToast('Microphone permission denied.');
    } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
      showToast(`Voice input error: ${event.error}`);
    }
  };

  recognition.onend = () => {
    state.recognition = null;
    setListeningUI(false);
    if (els.composerInput.value.trim()) {
      els.composerInput.focus();
    }
  };

  state.recognition = recognition;
  try {
    recognition.start();
  } catch {
    state.recognition = null;
    setListeningUI(false);
  }
}

function initVoice() {
  const savedLang = localStorage.getItem(VOICE_LANG_KEY);
  if (savedLang) state.voiceLang = savedLang;
  if (els.voiceLangSelect) els.voiceLangSelect.value = state.voiceLang;

  state.autoSpeak = localStorage.getItem(AUTO_SPEAK_KEY) === 'true';
  updateAutoSpeakUI();

  if ('speechSynthesis' in window) {
    // Trigger browser voice list loading
    window.speechSynthesis.getVoices();
  }
}

function switchView(viewName) {
  state.view = viewName;
  const titles = {
    chat: 'Chat',
    skills: 'Skills',
    model: 'Model & Runtime',
  };
  els.topbarTitle.textContent = titles[viewName] || 'Helium AI';

  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${viewName}`);
  });

  document.querySelectorAll('[data-view]').forEach((btn) => {
    if (btn.dataset.view === viewName) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });

  closeMobileDrawer();

  if (viewName === 'skills') {
    renderSkills();
    renderMemoryPanels();
  } else if (viewName === 'model') {
    renderModels();
  }
}

function openMobileDrawer() {
  els.sidebar.classList.add('open');
  els.drawerBackdrop.classList.add('open');
}

function closeMobileDrawer() {
  els.sidebar.classList.remove('open');
  els.drawerBackdrop.classList.remove('open');
}

function getEffectiveModelId() {
  return els.customModelInput.value.trim() || state.selectedModelId;
}

function getModelLabel(modelId) {
  const preset = MODEL_PRESETS.find((m) => m.id === modelId);
  if (preset) return preset.label;
  return modelId.split('/').pop() || modelId;
}

function updateStatusUI(detailText) {
  const label = getModelLabel(state.loadedModelId || getEffectiveModelId());
  els.sidebarModelName.textContent = label;

  const dotClass =
    state.modelStatus === 'ready'
      ? 'status-dot ready'
      : state.modelStatus === 'loading'
      ? 'status-dot loading'
      : state.modelStatus === 'error'
      ? 'status-dot error'
      : 'status-dot';

  els.sidebarStatusDot.className = dotClass;
  els.topbarStatusDot.className = dotClass;

  if (state.modelStatus === 'ready') {
    const dev = (state.loadedDevice || els.deviceSelect.value) === 'webgpu' ? 'WebGPU' : 'CPU';
    els.topbarStatusText.textContent = `${label} · ${dev}`;
    els.sidebarModelMeta.textContent = `Ready locally (${dev})`;
    els.composerHint.textContent = `Running ${label} locally in your browser (${dev}).`;
    els.unloadModelBtn.hidden = false;
    els.loadModelBtn.disabled = false;
    els.loadModelBtn.textContent = 'Reload model';
  } else if (state.modelStatus === 'loading') {
    els.topbarStatusText.textContent = detailText || 'Loading model…';
    els.sidebarModelMeta.textContent = detailText || 'Downloading weights…';
    els.loadModelBtn.disabled = true;
    els.loadModelBtn.textContent = 'Loading…';
  } else if (state.modelStatus === 'error') {
    els.topbarStatusText.textContent = 'Model error · Skills ready';
    els.sidebarModelMeta.textContent = 'Skills active offline';
    els.unloadModelBtn.hidden = true;
    els.loadModelBtn.disabled = false;
    els.loadModelBtn.textContent = 'Retry load';
  } else {
    els.topbarStatusText.textContent = 'Skills only · Load model';
    els.sidebarModelMeta.textContent = 'Skills ready · Model not loaded';
    els.composerHint.textContent = 'Built-in skills run instantly on CPU. Load a local model for open-ended chat.';
    els.unloadModelBtn.hidden = true;
    els.loadModelBtn.disabled = false;
    els.loadModelBtn.textContent = 'Download & load model';
  }
}

function ensureWorker() {
  if (state.worker) return state.worker;
  const worker = new Worker('./worker.js', { type: 'module' });

  worker.addEventListener('message', (event) => {
    const msg = event.data || {};
    if (msg.type === 'status') {
      state.modelStatus = 'loading';
      els.loadProgressTrack.hidden = false;
      els.modelRuntimeStatus.textContent = msg.message;
      updateStatusUI(msg.message);
    } else if (msg.type === 'progress') {
      state.modelStatus = 'loading';
      els.loadProgressTrack.hidden = false;
      els.loadProgressFill.style.width = `${msg.progress}%`;
      const mb = (msg.loaded / (1024 * 1024)).toFixed(1);
      const totalMb = msg.total ? (msg.total / (1024 * 1024)).toFixed(1) : '?';
      const label = `Downloading ${msg.progress}% (${mb}/${totalMb} MB)`;
      els.modelRuntimeStatus.textContent = label;
      updateStatusUI(`Loading ${msg.progress}%`);
    } else if (msg.type === 'ready') {
      state.modelStatus = 'ready';
      state.loadedModelId = msg.modelId;
      state.loadedDevice = msg.device;
      els.loadProgressFill.style.width = '100%';
      els.modelRuntimeStatus.textContent = `Loaded ${getModelLabel(msg.modelId)} (${msg.dtype}, ${msg.device.toUpperCase()}). Cached for offline use.`;
      setTimeout(() => {
        if (state.modelStatus === 'ready') els.loadProgressTrack.hidden = true;
      }, 900);
      updateStatusUI();
      showToast(`${getModelLabel(msg.modelId)} is ready locally`);
    } else if (msg.type === 'token') {
      if (msg.requestId !== state.activeRequestId) return;
      const target = state.messages.find((m) => m.id === msg.requestId);
      if (target) {
        target.content += msg.chunk;
        target.streaming = true;
        renderMessages();
      }
    } else if (msg.type === 'done') {
      if (msg.requestId !== state.activeRequestId) return;
      const target = state.messages.find((m) => m.id === msg.requestId);
      if (target) {
        if (!target.content.trim() && msg.text) target.content = msg.text;
        target.streaming = false;
        target.meta = msg.tokPerSec ? `${msg.tokPerSec} tok/s · local` : 'local';
      }
      setGenerating(false);
      renderMessages();
      if (state.autoSpeak && target?.content) {
        speakText(target.content, target.id);
      }
    } else if (msg.type === 'unloaded') {
      state.modelStatus = 'idle';
      state.loadedModelId = null;
      state.loadedDevice = null;
      els.loadProgressTrack.hidden = true;
      els.loadProgressFill.style.width = '0%';
      els.modelRuntimeStatus.textContent = 'Model unloaded from memory. Skills remain active.';
      updateStatusUI();
      showToast('Model unloaded');
    } else if (msg.type === 'error') {
      if (msg.requestId && msg.requestId === state.activeRequestId) {
        const target = state.messages.find((m) => m.id === msg.requestId);
        if (target) {
          target.content = `Runtime error: ${msg.message}`;
          target.streaming = false;
        }
        setGenerating(false);
        renderMessages();
      } else {
        state.modelStatus = 'error';
        els.loadProgressTrack.hidden = true;
        els.modelRuntimeStatus.textContent = `Could not load model: ${msg.message}`;
        updateStatusUI();
        showToast('Model load failed');
      }
    }
  });

  state.worker = worker;
  return worker;
}

function setGenerating(isGenerating) {
  state.generating = isGenerating;
  els.sendBtn.disabled = isGenerating;
  els.stopBtn.hidden = !isGenerating;
  if (!isGenerating) state.activeRequestId = null;
}

function scrollChatToBottom() {
  els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
}

function renderMessages() {
  const hasMessages = state.messages.length > 0;
  els.welcomePanel.style.display = hasMessages ? 'none' : 'flex';

  els.messageList.innerHTML = state.messages
    .map((msg) => {
      const roleLabel = msg.role === 'user' ? 'You' : 'Helium';
      const metaHtml = msg.meta ? `<span class="mono" style="font-size:11px;opacity:0.75;">${escapeHtml(msg.meta)}</span>` : '';
      const isSpeaking = state.speakingMsgId === msg.id;
      const speakBtnHtml =
        msg.role === 'assistant' && !msg.streaming && msg.content
          ? `<button type="button" class="speak-btn ${isSpeaking ? 'speaking' : ''}" data-action="speak-msg" data-id="${escapeHtml(msg.id)}" title="${isSpeaking ? 'Stop speaking' : 'Listen to reply'}" aria-label="${isSpeaking ? 'Stop speaking' : 'Listen to reply'}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                ${
                  isSpeaking
                    ? '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />'
                    : '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" />'
                }
              </svg>
              <span>${isSpeaking ? 'Stop' : 'Listen'}</span>
            </button>`
          : '';
      const traceHtml = msg.skillTrace
        ? `<div class="skill-trace" dir="auto"><span>Skill · ${escapeHtml(msg.skillTrace.name)}</span>${
            msg.skillTrace.detail ? `<span class="trace-detail">${escapeHtml(msg.skillTrace.detail)}</span>` : ''
          }</div>`
        : '';
      const bodyHtml = formatLightMarkdown(msg.content || (msg.streaming ? '' : ''));
      const cursorHtml = msg.streaming ? '<span class="typing-cursor" aria-hidden="true"></span>' : '';

      return `
        <article class="msg ${msg.role}">
          <div class="msg-role"><span>${roleLabel}</span>${metaHtml}${speakBtnHtml}</div>
          ${traceHtml}
          <div class="msg-bubble" dir="auto">${bodyHtml}${cursorHtml}</div>
        </article>
      `;
    })
    .join('');

  scrollChatToBottom();
}

function sendPrompt(rawText) {
  const text = rawText.trim();
  if (!text || state.generating) return;

  if (state.view !== 'chat') switchView('chat');
  if (state.listening && state.recognition) state.recognition.stop();

  state.messages.push({
    id: `u-${Date.now()}`,
    role: 'user',
    content: text,
  });

  els.composerInput.value = '';
  autoResizeComposer();

  // 1. Run modular skill router first
  const { toolResult, knowledgeSkills } = state.skillEngine.route(text);

  if (toolResult) {
    const replyId = `a-${Date.now()}`;
    state.messages.push({
      id: replyId,
      role: 'assistant',
      content: toolResult.reply,
      skillTrace: {
        name: toolResult.skillName,
        detail: toolResult.detail,
      },
      meta: 'instant · CPU',
    });
    renderMessages();
    if (state.view === 'skills') renderMemoryPanels();
    if (state.autoSpeak) speakText(toolResult.reply, replyId);
    return;
  }

  // 2. If local LLM is loaded, stream a real response with matched knowledge skills injected
  if (state.modelStatus === 'ready' && state.worker) {
    const reqId = `a-${Date.now()}`;
    const skillTrace =
      knowledgeSkills.length > 0
        ? {
            name: knowledgeSkills.map((k) => k.skill.name).join(' + '),
            detail: `${knowledgeSkills.reduce((n, k) => n + k.hits.length, 0)} match`,
          }
        : null;

    state.messages.push({
      id: reqId,
      role: 'assistant',
      content: '',
      streaming: true,
      skillTrace,
    });

    state.activeRequestId = reqId;
    setGenerating(true);
    renderMessages();

    const systemPrompt = state.skillEngine.buildSystemPrompt(
      els.systemPromptInput.value,
      knowledgeSkills
    );

    const recentHistory = state.messages
      .filter((m) => m.id !== reqId && !m.streaming)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    state.worker.postMessage({
      type: 'generate',
      requestId: reqId,
      messages: [{ role: 'system', content: systemPrompt }, ...recentHistory],
      maxNewTokens: Math.max(32, Math.min(1024, Number(els.maxTokensInput.value) || 224)),
      temperature: Math.max(0, Math.min(1.5, Number(els.tempInput.value) || 0.4)),
    });
    return;
  }

  // 3. Model not loaded yet — still respond gracefully using matched knowledge skills!
  if (knowledgeSkills.length > 0) {
    const top = knowledgeSkills[0].skill;
    const replyLines = [];
    if (top.facts) replyLines.push(top.facts);
    else if (top.instructions) replyLines.push(top.instructions);
    replyLines.push(
      isArabic(text)
        ? '\n*تلميح: قم بتحميل نموذج محلي صغير من تبويب **Model** (مثل Qwen3 0.6B) للحصول على محادثة ذكية كاملة بالعربية دون إنترنت.*'
        : '\n*Tip: Load a small local model in the **Model** tab to let Helium synthesize conversational answers using this skill.*'
    );
    const replyText = replyLines.join('\n');
    const replyId = `a-${Date.now()}`;
    state.messages.push({
      id: replyId,
      role: 'assistant',
      content: replyText,
      skillTrace: {
        name: top.name,
        detail: knowledgeSkills[0].hits.slice(0, 3).join(', '),
      },
      meta: 'knowledge skill',
    });
    renderMessages();
    if (state.autoSpeak) speakText(replyText, replyId);
    return;
  }

  // 4. Fallback prompt guiding user to built-in skills or loading a local CPU model
  const fallbackText = isArabic(text)
    ? [
        'لم تتطابق أي مهارة جاهزة مع هذه الرسالة، ولم يتم تحميل نموذج لغوي محلي بعد.',
        '',
        'يمكنك الآن:',
        '- **تحميل نموذج محلي صغير** من تبويب **Model** (يُنصح بـ `Qwen3 0.6B` لدعم ممتاز للعربية).',
        '- **تجربة المهارات العربية فوراً**: `احسب 15% من 240 + جذر 144`، `حول 25 كم إلى ميل`، `كم الساعة؟`، أو `تذكر شراء الخبز`.',
        '- **استخدام الصوت**: اضغط زر الميكروفون للتحدث أو زر **Voice on** للاستماع للردود تلقائياً.',
      ].join('\n')
    : [
        'No built-in skill matched that message, and a local language model is not loaded yet.',
        '',
        'You can either:',
        '- **Load a small CPU model** in the **Model** tab (`SmolLM2 135M`, `SmolLM2 360M`, `LFM2 350M`, or `Qwen3 0.6B`) for general offline chat.',
        '- **Try a skill right now**: `24 * 17 + 8`, `Convert 10 kg to lb`, `What time is it?`, or `Remember buy bread`.',
        '- **Add a custom skill** in the **Skills** tab so Helium knows your own facts and commands.',
      ].join('\n');
  const fallbackId = `a-${Date.now()}`;
  state.messages.push({
    id: fallbackId,
    role: 'assistant',
    content: fallbackText,
    meta: 'skills mode',
  });
  renderMessages();
  if (state.autoSpeak) speakText(fallbackText, fallbackId);
}

function autoResizeComposer() {
  els.composerInput.style.height = 'auto';
  els.composerInput.style.height = `${Math.min(els.composerInput.scrollHeight, 160)}px`;
}

// Skills UI
function renderSkills() {
  const skills = state.skillEngine.getSkills();
  const enabledCount = skills.filter((s) => s.enabled).length;
  els.navSkillCount.textContent = String(enabledCount);

  els.skillGrid.innerHTML = skills
    .map((skill) => {
      const triggersHtml = (skill.triggers || [])
        .slice(0, 6)
        .map((t) => `<span class="trigger-tag">${escapeHtml(t)}</span>`)
        .join('');

      return `
        <article class="skill-card ${skill.enabled ? '' : 'disabled'}">
          <div class="skill-card-top">
            <div>
              <h3 class="skill-name" dir="auto">${escapeHtml(skill.name)}</h3>
              <span class="skill-kind ${skill.kind}">${skill.kind === 'tool' ? 'Built-in tool' : 'Knowledge skill'}</span>
            </div>
            <button
              type="button"
              class="toggle"
              role="switch"
              aria-checked="${skill.enabled ? 'true' : 'false'}"
              aria-label="Toggle ${escapeHtml(skill.name)}"
              data-action="toggle-skill"
              data-id="${escapeHtml(skill.id)}"
            ></button>
          </div>
          <p class="skill-desc" dir="auto">${escapeHtml(skill.description || skill.instructions || '')}</p>
          ${triggersHtml ? `<div class="skill-triggers">${triggersHtml}</div>` : ''}
          <div class="skill-card-foot">
            <div class="btn-row">
              ${
                skill.builtin
                  ? `<span style="font-size:12px;color:var(--ink-muted);">Core tool</span>`
                  : `<button type="button" class="btn-ghost-sm" data-action="edit-skill" data-id="${escapeHtml(skill.id)}">Edit</button>
                     <button type="button" class="btn-ghost-sm" data-action="download-skill-md" data-id="${escapeHtml(skill.id)}">SKILL.md</button>`
              }
            </div>
            ${
              skill.builtin
                ? ''
                : `<button type="button" class="btn-danger-ghost" data-action="delete-skill" data-id="${escapeHtml(skill.id)}">Delete</button>`
            }
          </div>
        </article>
      `;
    })
    .join('');
}

function renderMemoryPanels() {
  const notes = state.skillEngine.getNotes();
  const tasks = state.skillEngine.getTasks();

  els.notesPreview.innerHTML = notes.length
    ? notes
        .map(
          (n, i) => `
          <div class="note-item">
            <span dir="auto"><strong>#${i + 1}</strong> ${escapeHtml(n.text)}</span>
            <button type="button" class="btn-danger-ghost" data-action="remove-note" data-index="${i}">Remove</button>
          </div>
        `
        )
        .join('')
    : '<span style="font-size:13px;color:var(--ink-muted);">No notes saved yet. Type “Remember …” or “تذكر …” in chat.</span>';

  els.tasksPreview.innerHTML = tasks.length
    ? tasks
        .map(
          (t, i) => `
          <div class="note-item">
            <span dir="auto" style="${t.done ? 'text-decoration:line-through;opacity:0.65;' : ''}"><strong>#${i + 1}</strong> ${escapeHtml(t.text)}</span>
            <button type="button" class="btn-ghost-sm" data-action="toggle-task" data-index="${i}">${t.done ? 'Undo' : 'Done'}</button>
          </div>
        `
        )
        .join('')
    : '<span style="font-size:13px;color:var(--ink-muted);">No tasks yet. Type “Add task …” or “أضف مهمة …” in chat.</span>';
}

function openSkillModal(skill = null) {
  els.skillEditId.value = skill ? skill.id : '';
  els.skillModalTitle.textContent = skill ? `Edit “${skill.name}”` : 'Add custom skill';
  els.skillNameInput.value = skill ? skill.name : '';
  els.skillDescInput.value = skill ? skill.description : '';
  els.skillTriggersInput.value = skill ? (skill.triggers || []).join(', ') : '';
  els.skillInstructionsInput.value = skill ? skill.instructions : '';
  els.skillFactsInput.value = skill ? skill.facts : '';
  els.skillModalBackdrop.classList.add('open');
  els.skillNameInput.focus();
}

function closeSkillModal() {
  els.skillModalBackdrop.classList.remove('open');
  els.skillForm.reset();
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Model Grid UI
function renderModels() {
  els.modelGrid.innerHTML = MODEL_PRESETS.map((model) => {
    const selected = model.id === state.selectedModelId && !els.customModelInput.value.trim();
    return `
      <button
        type="button"
        class="model-card ${selected ? 'selected' : ''}"
        data-model-id="${escapeHtml(model.id)}"
        data-default-dtype="${escapeHtml(model.defaultDtype)}"
      >
        <div class="model-card-head">
          <span class="model-card-name">${escapeHtml(model.label)}</span>
          <span class="model-badge">${escapeHtml(model.badge)}</span>
        </div>
        <span class="model-card-meta">${escapeHtml(model.size)}</span>
        <p class="model-card-desc">${escapeHtml(model.desc)}</p>
      </button>
    `;
  }).join('');
}

// Event Listeners
function bindEvents() {
  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  $('brand-link').addEventListener('click', (e) => {
    e.preventDefault();
    switchView('chat');
  });

  els.mobileMenuBtn.addEventListener('click', openMobileDrawer);
  els.drawerBackdrop.addEventListener('click', closeMobileDrawer);

  els.themeToggleBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  els.topbarModelChip.addEventListener('click', () => switchView('model'));

  els.newChatBtn.addEventListener('click', () => {
    stopSpeaking();
    state.messages = [];
    renderMessages();
    switchView('chat');
    showToast('Started a fresh chat');
  });

  els.sidebarAddSkillBtn.addEventListener('click', () => {
    switchView('skills');
    openSkillModal();
  });

  document.querySelectorAll('[data-prompt]').forEach((btn) => {
    btn.addEventListener('click', () => sendPrompt(btn.dataset.prompt));
  });

  els.composerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendPrompt(els.composerInput.value);
  });

  els.micBtn.addEventListener('click', toggleListening);

  els.voiceLangSelect.addEventListener('change', () => {
    state.voiceLang = els.voiceLangSelect.value;
    localStorage.setItem(VOICE_LANG_KEY, state.voiceLang);
    showToast(`Voice language: ${els.voiceLangSelect.options[els.voiceLangSelect.selectedIndex].text}`);
  });

  els.autoSpeakBtn.addEventListener('click', () => {
    state.autoSpeak = !state.autoSpeak;
    localStorage.setItem(AUTO_SPEAK_KEY, String(state.autoSpeak));
    updateAutoSpeakUI();
    if (!state.autoSpeak) stopSpeaking();
    showToast(state.autoSpeak ? 'Auto-speak enabled' : 'Auto-speak turned off');
  });

  els.messageList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="speak-msg"]');
    if (!btn) return;
    const msg = state.messages.find((m) => m.id === btn.dataset.id);
    if (msg && msg.content) speakText(msg.content, msg.id);
  });

  els.composerInput.addEventListener('input', autoResizeComposer);
  els.composerInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendPrompt(els.composerInput.value);
    }
  });

  els.stopBtn.addEventListener('click', () => {
    if (state.worker) state.worker.postMessage({ type: 'interrupt' });
    setGenerating(false);
    const active = state.messages.find((m) => m.streaming);
    if (active) active.streaming = false;
    renderMessages();
  });

  // Skills events
  els.openSkillModalBtn.addEventListener('click', () => openSkillModal());
  els.closeSkillModalBtn.addEventListener('click', closeSkillModal);
  els.cancelSkillModalBtn.addEventListener('click', closeSkillModal);
  els.skillModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.skillModalBackdrop) closeSkillModal();
  });

  els.skillForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const record = state.skillEngine.addOrUpdateSkill({
      id: els.skillEditId.value || undefined,
      name: els.skillNameInput.value,
      description: els.skillDescInput.value,
      triggers: els.skillTriggersInput.value,
      instructions: els.skillInstructionsInput.value,
      facts: els.skillFactsInput.value,
      kind: 'knowledge',
      builtin: false,
      enabled: true,
    });
    closeSkillModal();
    renderSkills();
    showToast(`Saved skill “${record.name}”`);
  });

  els.skillGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const skills = state.skillEngine.getSkills();
    const skill = skills.find((s) => s.id === id);
    if (!skill) return;

    if (action === 'toggle-skill') {
      state.skillEngine.toggleSkill(id, !skill.enabled);
      renderSkills();
    } else if (action === 'edit-skill') {
      openSkillModal(skill);
    } else if (action === 'delete-skill') {
      state.skillEngine.deleteSkill(id);
      renderSkills();
      showToast(`Deleted “${skill.name}”`);
    } else if (action === 'download-skill-md') {
      downloadFile(`${skill.id}.md`, exportSkillMarkdown(skill), 'text/markdown');
    }
  });

  els.notesPreview.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="remove-note"]');
    if (!btn) return;
    const idx = Number(btn.dataset.index);
    const notes = state.skillEngine.getNotes();
    notes.splice(idx, 1);
    state.skillEngine.saveNotes(notes);
    renderMemoryPanels();
  });

  els.tasksPreview.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="toggle-task"]');
    if (!btn) return;
    const idx = Number(btn.dataset.index);
    const tasks = state.skillEngine.getTasks();
    if (tasks[idx]) tasks[idx].done = !tasks[idx].done;
    state.skillEngine.saveTasks(tasks);
    renderMemoryPanels();
  });

  els.exportSkillsBtn.addEventListener('click', () => {
    const skills = state.skillEngine.getSkills();
    downloadFile('helium-skills.json', JSON.stringify(skills, null, 2), 'application/json');
    showToast('Exported skills JSON');
  });

  els.importSkillBtn.addEventListener('click', () => els.importSkillInput.click());
  els.importSkillInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      if (file.name.endsWith('.json')) {
        const parsed = JSON.parse(content);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) {
          state.skillEngine.addOrUpdateSkill({ ...item, builtin: false });
        }
        showToast(`Imported ${list.length} skill(s)`);
      } else {
        const skill = parseSkillMarkdown(content);
        state.skillEngine.addOrUpdateSkill(skill);
        showToast(`Imported “${skill.name}”`);
      }
      renderSkills();
    } catch (err) {
      showToast(`Import failed: ${err.message}`);
    } finally {
      els.importSkillInput.value = '';
    }
  });

  els.resetSkillsBtn.addEventListener('click', () => {
    state.skillEngine.resetSkills();
    renderSkills();
    showToast('Restored default skills');
  });

  // Model events
  els.modelGrid.addEventListener('click', (e) => {
    const card = e.target.closest('.model-card');
    if (!card) return;
    state.selectedModelId = card.dataset.modelId;
    els.customModelInput.value = '';
    if (card.dataset.defaultDtype) {
      els.dtypeSelect.value = card.dataset.defaultDtype;
    }
    renderModels();
    updateStatusUI();
  });

  els.customModelInput.addEventListener('input', () => {
    renderModels();
    updateStatusUI();
  });

  els.loadModelBtn.addEventListener('click', () => {
    const modelId = getEffectiveModelId();
    const device = els.deviceSelect.value;
    const dtype = els.dtypeSelect.value;
    const worker = ensureWorker();
    state.modelStatus = 'loading';
    els.loadProgressTrack.hidden = false;
    els.loadProgressFill.style.width = '2%';
    updateStatusUI('Starting download…');
    worker.postMessage({ type: 'load', modelId, device, dtype });
  });

  els.unloadModelBtn.addEventListener('click', () => {
    if (state.worker) state.worker.postMessage({ type: 'unload' });
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ignore registration issues in restricted preview frames
    });
  }
}

// Init
initTheme();
initVoice();
bindEvents();
renderSkills();
renderModels();
renderMessages();
updateStatusUI();
registerServiceWorker();
