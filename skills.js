/**
 * Helium AI — Modular Skill Engine & Router
 *
 * Safe, zero-eval execution engine supporting:
 * 1. Built-in tool skills (calculator, unit converter, date/time, notes, checklist)
 * 2. User-defined knowledge/instruction skills (portable JSON & SKILL.md format)
 * 3. Deterministic trigger routing so even tiny 135M–600M CPU models stay reliable
 */

export const STORAGE_KEYS = {
  skills: 'helium.skills.v1',
  notes: 'helium.notes.v1',
  tasks: 'helium.tasks.v1',
};

/** Detect whether a string contains Arabic script characters. */
export function isArabic(text) {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(String(text || ''));
}

/** Convert Eastern Arabic-Indic and Persian digits and punctuation to ASCII equivalents. */
export function normalizeArabicDigits(text) {
  return String(text || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/٬/g, '')
    .replace(/٪/g, '%');
}

/** Safe recursive-descent math expression evaluator (no eval / Function). */
export function evaluateMath(rawExpr) {
  const cleaned = normalizeArabicDigits(rawExpr)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/(\d+(?:\.\d+)?)\s*%\s*(?:of|من)\s*(-?\d+(?:\.\d+)?)/gi, '($1/100*$2)')
    .replace(/\s+/g, '');

  if (!cleaned || cleaned.length > 200) {
    throw new Error('Expression is empty or too long.');
  }

  let pos = 0;

  const peek = () => cleaned[pos];
  const consume = () => cleaned[pos++];

  const CONSTANTS = {
    pi: Math.PI,
    e: Math.E,
  };

  const FUNCTIONS = {
    sqrt: Math.sqrt,
    abs: Math.abs,
    round: Math.round,
    floor: Math.floor,
    ceil: Math.ceil,
    sin: (x) => Math.sin(x),
    cos: (x) => Math.cos(x),
    tan: (x) => Math.tan(x),
    log: (x) => Math.log10(x),
    ln: (x) => Math.log(x),
  };

  function parseExpression() {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  }

  function parseTerm() {
    let value = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const right = parsePower();
      if (op === '*') value *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        value /= right;
      } else {
        if (right === 0) throw new Error('Modulo by zero');
        value %= right;
      }
    }
    return value;
  }

  function parsePower() {
    let base = parseUnary();
    if (peek() === '^') {
      consume();
      const exp = parsePower(); // right-associative
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary() {
    if (peek() === '+') {
      consume();
      return parseUnary();
    }
    if (peek() === '-') {
      consume();
      return -parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary() {
    if (peek() === '(') {
      consume();
      const val = parseExpression();
      if (consume() !== ')') throw new Error('Missing closing parenthesis');
      return val;
    }

    // Number literal
    if (/[0-9.]/.test(peek() || '')) {
      const start = pos;
      let dotCount = 0;
      while (/[0-9.]/.test(peek() || '')) {
        if (peek() === '.') dotCount++;
        if (dotCount > 1) throw new Error('Invalid number');
        consume();
      }
      const num = Number(cleaned.slice(start, pos));
      if (!Number.isFinite(num)) throw new Error('Invalid number');
      return num;
    }

    // Identifier (constant or function)
    if (/[a-zA-Z]/.test(peek() || '')) {
      const start = pos;
      while (/[a-zA-Z]/.test(peek() || '')) consume();
      const ident = cleaned.slice(start, pos).toLowerCase();

      if (Object.prototype.hasOwnProperty.call(CONSTANTS, ident)) {
        return CONSTANTS[ident];
      }
      if (Object.prototype.hasOwnProperty.call(FUNCTIONS, ident)) {
        if (consume() !== '(') {
          throw new Error(`Expected "(" after ${ident}`);
        }
        const arg = parseExpression();
        if (consume() !== ')') {
          throw new Error(`Expected ")" after ${ident}(...)`);
        }
        return FUNCTIONS[ident](arg);
      }
      throw new Error(`Unknown identifier: ${ident}`);
    }

    throw new Error(`Unexpected token at position ${pos}`);
  }

  const result = parseExpression();
  if (pos !== cleaned.length) {
    throw new Error('Unexpected trailing characters');
  }
  if (!Number.isFinite(result)) {
    throw new Error('Result is not a finite number');
  }
  return Math.abs(result - Math.round(result)) < 1e-12
    ? Math.round(result)
    : Number(result.toPrecision(12));
}

function extractMathExpression(input) {
  const normalized = normalizeArabicDigits(input)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/√\s*(\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/جذر(?:\s+تربيعي)?\s*\(\s*([^)]+)\s*\)/g, 'sqrt($1)')
    .replace(/جذر(?:\s+تربيعي)?\s*(\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/بالمئة\s+من|بالمية\s+من|في\s+المئة\s+من|في\s+المية\s+من/g, '% من')
    .replace(/(\d+(?:\.\d+)?)\s*%\s*(?:of|من)\s*(-?\d+(?:\.\d+)?)/gi, '($1/100*$2)')
    .replace(/(?:what\s+is|calculate|compute|solve|eval(?:uate)?)\s+/gi, '')
    .replace(/(?:كم\s+يساوي|ما\s+هو\s+ناتج|ما\s+ناتج|احسبي|احسب|حساب|ناتج)\s+/g, '')
    .replace(/\?/g, '')
    .replace(/؟/g, '')
    .trim();

  const isMathLike =
    /^[0-9a-zA-Z+\-*/^().%\s]+$/.test(normalized) &&
    (/[+\-*/^%]/.test(normalized) ||
      /\b(sqrt|sin|cos|tan|log|ln|abs|round|floor|ceil)\s*\(/i.test(normalized)) &&
    /\d/.test(normalized);

  if (isMathLike) return normalized;

  const embedded = normalized.match(
    /((?:sqrt|sin|cos|tan|log|ln|abs)\([^)]+\)|[\d.(][\d+\-*/^().%\s]*[\d)])/i
  );
  if (embedded && /[+\-*/^%]|\(/.test(embedded[1]) && /\d/.test(embedded[1])) {
    return embedded[1].trim();
  }
  return null;
}

/** Unit conversion tables */
const UNIT_ALIASES = {
  // Length (base: meter)
  m: { group: 'length', factor: 1, label: 'm' },
  meter: { group: 'length', factor: 1, label: 'm' },
  meters: { group: 'length', factor: 1, label: 'm' },
  'م': { group: 'length', factor: 1, label: 'm' },
  'متر': { group: 'length', factor: 1, label: 'm' },
  'أمتار': { group: 'length', factor: 1, label: 'm' },
  'امتار': { group: 'length', factor: 1, label: 'm' },
  km: { group: 'length', factor: 1000, label: 'km' },
  kilometer: { group: 'length', factor: 1000, label: 'km' },
  kilometers: { group: 'length', factor: 1000, label: 'km' },
  'كم': { group: 'length', factor: 1000, label: 'km' },
  'كيلومتر': { group: 'length', factor: 1000, label: 'km' },
  'كيلومترات': { group: 'length', factor: 1000, label: 'km' },
  cm: { group: 'length', factor: 0.01, label: 'cm' },
  'سم': { group: 'length', factor: 0.01, label: 'cm' },
  'سنتيمتر': { group: 'length', factor: 0.01, label: 'cm' },
  'سانتي': { group: 'length', factor: 0.01, label: 'cm' },
  mm: { group: 'length', factor: 0.001, label: 'mm' },
  'مم': { group: 'length', factor: 0.001, label: 'mm' },
  'مليمتر': { group: 'length', factor: 0.001, label: 'mm' },
  mi: { group: 'length', factor: 1609.344, label: 'mi' },
  mile: { group: 'length', factor: 1609.344, label: 'mi' },
  miles: { group: 'length', factor: 1609.344, label: 'mi' },
  'ميل': { group: 'length', factor: 1609.344, label: 'mi' },
  'أميال': { group: 'length', factor: 1609.344, label: 'mi' },
  'اميال': { group: 'length', factor: 1609.344, label: 'mi' },
  ft: { group: 'length', factor: 0.3048, label: 'ft' },
  foot: { group: 'length', factor: 0.3048, label: 'ft' },
  feet: { group: 'length', factor: 0.3048, label: 'ft' },
  'قدم': { group: 'length', factor: 0.3048, label: 'ft' },
  'أقدام': { group: 'length', factor: 0.3048, label: 'ft' },
  'اقدام': { group: 'length', factor: 0.3048, label: 'ft' },
  in: { group: 'length', factor: 0.0254, label: 'in' },
  inch: { group: 'length', factor: 0.0254, label: 'in' },
  inches: { group: 'length', factor: 0.0254, label: 'in' },
  'بوصة': { group: 'length', factor: 0.0254, label: 'in' },
  'انش': { group: 'length', factor: 0.0254, label: 'in' },
  'إنش': { group: 'length', factor: 0.0254, label: 'in' },
  // Mass (base: gram)
  g: { group: 'mass', factor: 1, label: 'g' },
  gram: { group: 'mass', factor: 1, label: 'g' },
  grams: { group: 'mass', factor: 1, label: 'g' },
  'غ': { group: 'mass', factor: 1, label: 'g' },
  'جرام': { group: 'mass', factor: 1, label: 'g' },
  'غرام': { group: 'mass', factor: 1, label: 'g' },
  kg: { group: 'mass', factor: 1000, label: 'kg' },
  kilogram: { group: 'mass', factor: 1000, label: 'kg' },
  kilograms: { group: 'mass', factor: 1000, label: 'kg' },
  'كجم': { group: 'mass', factor: 1000, label: 'kg' },
  'كغم': { group: 'mass', factor: 1000, label: 'kg' },
  'كيلو': { group: 'mass', factor: 1000, label: 'kg' },
  'كيلوجرام': { group: 'mass', factor: 1000, label: 'kg' },
  'كيلوغرام': { group: 'mass', factor: 1000, label: 'kg' },
  lb: { group: 'mass', factor: 453.59237, label: 'lb' },
  lbs: { group: 'mass', factor: 453.59237, label: 'lb' },
  pound: { group: 'mass', factor: 453.59237, label: 'lb' },
  pounds: { group: 'mass', factor: 453.59237, label: 'lb' },
  'رطل': { group: 'mass', factor: 453.59237, label: 'lb' },
  'باوند': { group: 'mass', factor: 453.59237, label: 'lb' },
  oz: { group: 'mass', factor: 28.349523125, label: 'oz' },
  ounce: { group: 'mass', factor: 28.349523125, label: 'oz' },
  ounces: { group: 'mass', factor: 28.349523125, label: 'oz' },
  'أونصة': { group: 'mass', factor: 28.349523125, label: 'oz' },
  'اونصة': { group: 'mass', factor: 28.349523125, label: 'oz' },
  // Data (binary 1024 base: byte)
  b: { group: 'data', factor: 1, label: 'B' },
  byte: { group: 'data', factor: 1, label: 'B' },
  bytes: { group: 'data', factor: 1, label: 'B' },
  'بايت': { group: 'data', factor: 1, label: 'B' },
  kb: { group: 'data', factor: 1024, label: 'KB' },
  'كيلوبايت': { group: 'data', factor: 1024, label: 'KB' },
  mb: { group: 'data', factor: 1024 ** 2, label: 'MB' },
  'ميجابايت': { group: 'data', factor: 1024 ** 2, label: 'MB' },
  'ميغابايت': { group: 'data', factor: 1024 ** 2, label: 'MB' },
  gb: { group: 'data', factor: 1024 ** 3, label: 'GB' },
  'جيجابايت': { group: 'data', factor: 1024 ** 3, label: 'GB' },
  'غيغابايت': { group: 'data', factor: 1024 ** 3, label: 'GB' },
  tb: { group: 'data', factor: 1024 ** 4, label: 'TB' },
  'تيرابايت': { group: 'data', factor: 1024 ** 4, label: 'TB' },
  // Speed (base: m/s)
  'm/s': { group: 'speed', factor: 1, label: 'm/s' },
  'م/ث': { group: 'speed', factor: 1, label: 'm/s' },
  'km/h': { group: 'speed', factor: 1 / 3.6, label: 'km/h' },
  kmh: { group: 'speed', factor: 1 / 3.6, label: 'km/h' },
  kph: { group: 'speed', factor: 1 / 3.6, label: 'km/h' },
  'كم/س': { group: 'speed', factor: 1 / 3.6, label: 'km/h' },
  mph: { group: 'speed', factor: 0.44704, label: 'mph' },
  'ميل/س': { group: 'speed', factor: 0.44704, label: 'mph' },
  // Temperature (special)
  c: { group: 'temp', label: '°C' },
  celsius: { group: 'temp', label: '°C' },
  'مئوي': { group: 'temp', label: '°C' },
  'مئوية': { group: 'temp', label: '°C' },
  'سيلسيوس': { group: 'temp', label: '°C' },
  'سيلزيوس': { group: 'temp', label: '°C' },
  f: { group: 'temp', label: '°F' },
  fahrenheit: { group: 'temp', label: '°F' },
  'فهرنهايت': { group: 'temp', label: '°F' },
  k: { group: 'temp', label: 'K' },
  kelvin: { group: 'temp', label: 'K' },
  'كلفن': { group: 'temp', label: 'K' },
};

export function convertUnit(value, fromRaw, toRaw) {
  const from = UNIT_ALIASES[fromRaw.toLowerCase()];
  const to = UNIT_ALIASES[toRaw.toLowerCase()];
  if (!from || !to) return null;
  if (from.group !== to.group) return null;

  if (from.group === 'temp') {
    const f = from.label;
    const t = to.label;
    let cVal = value;
    if (f === '°F') cVal = (value - 32) * (5 / 9);
    else if (f === 'K') cVal = value - 273.15;

    let out = cVal;
    if (t === '°F') out = cVal * (9 / 5) + 32;
    else if (t === 'K') out = cVal + 273.15;
    return { value: Number(out.toFixed(4)), fromLabel: f, toLabel: t };
  }

  const base = value * from.factor;
  const out = base / to.factor;
  return {
    value: Number(out.toPrecision(8)),
    fromLabel: from.label,
    toLabel: to.label,
  };
}

export const DEFAULT_SKILLS = [
  {
    id: 'calculator',
    name: 'Calculator',
    description: 'Evaluates arithmetic, percentages, powers, roots, and trig safely (English & Arabic).',
    kind: 'tool',
    builtin: true,
    enabled: true,
    triggers: ['calculate', 'compute', 'solve', '% of', 'sqrt', '+', '-', '*', '/', 'احسب', 'كم يساوي', 'جذر'],
    instructions: 'Compute exact mathematical expressions locally using the safe parser.',
    facts: '',
  },
  {
    id: 'unit-converter',
    name: 'Unit Converter',
    description: 'Converts length, weight, temperature, data sizes (MB/GB), and speed locally (English & Arabic).',
    kind: 'tool',
    builtin: true,
    enabled: true,
    triggers: ['convert', 'km', 'miles', 'kg', 'lb', 'celsius', 'fahrenheit', 'mb', 'gb', 'حول', 'كم', 'ميل', 'كجم', 'مئوي'],
    instructions: 'Parse "<number> <unit> to <unit>" (or Arabic "حول <number> <unit> إلى <unit>") and return exact values.',
    facts: '',
  },
  {
    id: 'datetime',
    name: 'Date & Time',
    description: 'Reads local clock, weekday, timezone, and computes relative dates (English & Arabic).',
    kind: 'tool',
    builtin: true,
    enabled: true,
    triggers: ['time', 'date', 'today', 'day is it', 'timezone', 'days from now', 'days ago', 'الساعة', 'التاريخ', 'اليوم'],
    instructions: 'Report the device local date, time, and simple date offsets.',
    facts: '',
  },
  {
    id: 'notes',
    name: 'Local Memory & Notes',
    description: 'Saves, lists, searches, and deletes private notes stored on your device (English & Arabic).',
    kind: 'tool',
    builtin: true,
    enabled: true,
    triggers: ['remember', 'save note', 'my notes', 'list notes', 'search notes', 'delete note', 'تذكر', 'احفظ ملاحظة', 'ملاحظاتي'],
    instructions: 'Persist short notes in browser localStorage so Helium remembers facts offline.',
    facts: '',
  },
  {
    id: 'checklist',
    name: 'Quick Checklist',
    description: 'Adds, lists, completes, and clears lightweight to-do items offline (English & Arabic).',
    kind: 'tool',
    builtin: true,
    enabled: true,
    triggers: ['add task', 'todo', 'my tasks', 'list tasks', 'done task', 'clear tasks', 'أضف مهمة', 'اضف مهمة', 'مهامي'],
    instructions: 'Manage a local checklist persisted in browser localStorage.',
    facts: '',
  },
  {
    id: 'arabic-assistant',
    name: 'المساعد العربي (Arabic)',
    description: 'Arabic skill helper covering voice input/output, Arabic commands, and RTL responses.',
    kind: 'knowledge',
    builtin: false,
    enabled: true,
    triggers: ['مرحبا', 'مرحباً', 'السلام عليكم', 'اهلا', 'أهلا', 'أهلاً', 'مساعدة', 'ساعدني', 'ماذا تستطيع', 'بالعربي', 'عربي', 'صوت', 'arabic'],
    instructions: 'أجب باللغة العربية الواضحة والمختصرة. Respond clearly and concisely in Modern Standard Arabic.',
    facts: [
      'أهلاً بك في هيليوم! يمكنك التحدث معي بالكتابة أو بالصوت (زر الميكروفون) والاستماع للردود عبر زر الصوت.',
      'المهارات الجاهزة بالعربية:',
      '- **الحاسبة:** `احسب 15% من 240 + جذر 144` أو `٢٤ * ١٠`',
      '- **تحويل الوحدات:** `حول 25 كم إلى ميل` أو `حول 37 مئوي إلى فهرنهايت`',
      '- **الوقت والتاريخ:** `كم الساعة؟` أو `ما تاريخ اليوم؟` أو `بعد 5 أيام`',
      '- **الملاحظات:** `تذكر اجتماع الساعة 4` · `ملاحظاتي` · `ابحث في الملاحظات عن اجتماع`',
      '- **المهام:** `أضف مهمة شراء القهوة` · `مهامي` · `أنجزت مهمة 1`',
    ].join('\n'),
  },
  {
    id: 'helium-guide',
    name: 'Helium Architecture Guide',
    description: 'Example knowledge skill explaining how Helium runs on CPU/mobile and how to train custom LoRA weights.',
    kind: 'knowledge',
    builtin: false,
    enabled: true,
    triggers: ['helium', 'how do you work', 'train', 'lora', 'mobile', 'offline', 'add skill', 'هيليوم', 'كيف تعمل', 'تدريب', 'مهارة'],
    instructions: 'Explain Helium clearly and concisely using the verified facts below.',
    facts: [
      'Helium runs small quantized open-weight models directly in the browser on CPU (WebAssembly SIMD) via Transformers.js—no GPU or server required.',
      'After the first model download, weights are cached locally in the browser so Helium works offline on desktop and mobile.',
      'New capabilities can be added in two ways: (1) adding a modular Skill in the Skills tab without retraining, or (2) fine-tuning a small base model (such as SmolLM2-360M-Instruct) with training/train_lora.py and exporting to ONNX or GGUF.',
    ].join('\n'),
  },
];

/** Create a lightweight in-memory storage fallback for non-browser tests. */
function createMemoryStore() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

export function createSkillEngine(storage = typeof localStorage !== 'undefined' ? localStorage : createMemoryStore()) {
  function readJson(key, fallback) {
    try {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    storage.setItem(key, JSON.stringify(value));
  }

  function getSkills() {
    const saved = readJson(STORAGE_KEYS.skills, null);
    if (!Array.isArray(saved) || saved.length === 0) {
      return structuredClone(DEFAULT_SKILLS);
    }
    let changed = false;
    const merged = saved.map((s) => {
      const def = DEFAULT_SKILLS.find((d) => d.id === s.id);
      if (!def || !def.builtin) return s;
      const existingTriggers = new Set(s.triggers || []);
      let added = false;
      for (const t of def.triggers) {
        if (!existingTriggers.has(t)) {
          existingTriggers.add(t);
          added = true;
        }
      }
      if (added) {
        changed = true;
        return { ...s, triggers: Array.from(existingTriggers) };
      }
      return s;
    });

    // Add newly introduced non-builtin default skills if absent (e.g. arabic-assistant)
    for (const def of DEFAULT_SKILLS) {
      if (!merged.some((s) => s.id === def.id)) {
        merged.push(structuredClone(def));
        changed = true;
      }
    }
    if (changed) saveSkills(merged);
    return merged;
  }

  function saveSkills(skills) {
    writeJson(STORAGE_KEYS.skills, skills);
  }

  function getNotes() {
    return readJson(STORAGE_KEYS.notes, []);
  }

  function saveNotes(notes) {
    writeJson(STORAGE_KEYS.notes, notes);
  }

  function getTasks() {
    return readJson(STORAGE_KEYS.tasks, []);
  }

  function saveTasks(tasks) {
    writeJson(STORAGE_KEYS.tasks, tasks);
  }

  function addOrUpdateSkill(skill) {
    const skills = getSkills();
    const cleanId = (skill.id || slugify(skill.name)).slice(0, 48);
    const record = {
      id: cleanId,
      name: String(skill.name || 'Untitled Skill').trim(),
      description: String(skill.description || '').trim(),
      kind: skill.kind === 'tool' && skill.builtin ? 'tool' : 'knowledge',
      builtin: Boolean(skill.builtin),
      enabled: skill.enabled !== false,
      triggers: Array.isArray(skill.triggers)
        ? skill.triggers.map((t) => String(t).trim()).filter(Boolean)
        : String(skill.triggers || '')
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
      instructions: String(skill.instructions || '').trim(),
      facts: String(skill.facts || '').trim(),
    };

    const idx = skills.findIndex((s) => s.id === cleanId);
    if (idx >= 0) skills[idx] = { ...skills[idx], ...record };
    else skills.push(record);
    saveSkills(skills);
    return record;
  }

  function toggleSkill(id, enabled) {
    const skills = getSkills().map((s) => (s.id === id ? { ...s, enabled: Boolean(enabled) } : s));
    saveSkills(skills);
    return skills;
  }

  function deleteSkill(id) {
    const skills = getSkills().filter((s) => s.id !== id || s.builtin);
    saveSkills(skills);
    return skills;
  }

  function resetSkills() {
    const defaults = structuredClone(DEFAULT_SKILLS);
    saveSkills(defaults);
    return defaults;
  }

  function runBuiltinTool(skillId, input) {
    const trimmed = input.trim();
    const normalizedDigits = normalizeArabicDigits(trimmed);
    const lower = normalizedDigits.toLowerCase();
    const ar = isArabic(trimmed);

    if (skillId === 'calculator') {
      const expr = extractMathExpression(trimmed);
      if (!expr) return null;
      try {
        const result = evaluateMath(expr);
        return {
          skillId,
          skillName: ar ? 'الحاسبة' : 'Calculator',
          detail: `${expr} = ${result}`,
          reply: `${expr} = **${result}**`,
        };
      } catch {
        return null;
      }
    }

    if (skillId === 'unit-converter') {
      const match = normalizedDigits.match(
        /(-?\d+(?:\.\d+)?)\s*(°?[a-zA-Z\u0600-\u06FF/]+)\s*(?:to|in|into|->|إلى|الى|لـ|ل)\s*(°?[a-zA-Z\u0600-\u06FF/]+)/i
      );
      if (!match) return null;
      const val = Number(match[1]);
      const fromUnit = match[2].replace(/^°/, '');
      const toUnit = match[3].replace(/^°/, '');
      const converted = convertUnit(val, fromUnit, toUnit);
      if (!converted) return null;
      return {
        skillId,
        skillName: ar ? 'محول الوحدات' : 'Unit Converter',
        detail: `${val} ${converted.fromLabel} → ${converted.value} ${converted.toLabel}`,
        reply: `${val} ${converted.fromLabel} = **${converted.value} ${converted.toLabel}**`,
      };
    }

    if (skillId === 'datetime') {
      const now = new Date();
      const relInEn = lower.match(/(?:in|after)\s+(\d+)\s+days?/);
      const relInAr = normalizedDigits.match(/بعد\s+(\d+)\s*(?:يوم|أيام|ايام|يوما|يوماً)/);
      const relIn = relInEn || relInAr;
      const relAgoEn = lower.match(/(\d+)\s+days?\s+ago/);
      const relAgoAr = normalizedDigits.match(/قبل\s+(\d+)\s*(?:يوم|أيام|ايام|يوما|يوماً)/);
      const relAgo = relAgoEn || relAgoAr;
      const locale = ar ? 'ar' : undefined;

      if (relIn) {
        const days = Number(relIn[1]);
        const target = new Date(now.getTime() + days * 86400000);
        const formatted = target.toLocaleDateString(locale, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
        return {
          skillId,
          skillName: ar ? 'الوقت والتاريخ' : 'Date & Time',
          detail: `+${days}d`,
          reply: ar
            ? `بعد ${days} يوم سيكون التاريخ **${formatted}**.`
            : `In ${days} day${days === 1 ? '' : 's'}, it will be **${formatted}**.`,
        };
      }
      if (relAgo) {
        const days = Number(relAgo[1]);
        const target = new Date(now.getTime() - days * 86400000);
        const formatted = target.toLocaleDateString(locale, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
        return {
          skillId,
          skillName: ar ? 'الوقت والتاريخ' : 'Date & Time',
          detail: `-${days}d`,
          reply: ar
            ? `قبل ${days} يوم كان التاريخ **${formatted}**.`
            : `${days} day${days === 1 ? '' : 's'} ago was **${formatted}**.`,
        };
      }
      if (
        /\b(time|clock|date|today|day is it|timezone)\b/.test(lower) ||
        /(الساعة|كم الوقت|الوقت الآن|تاريخ اليوم|التاريخ|أي يوم|اي يوم|اليوم|المنطقة الزمنية)/.test(trimmed)
      ) {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
        const dateStr = now.toLocaleDateString(locale, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
        const timeStr = now.toLocaleTimeString(locale, {
          hour: '2-digit',
          minute: '2-digit',
        });
        return {
          skillId,
          skillName: ar ? 'الوقت والتاريخ' : 'Date & Time',
          detail: tz,
          reply: ar
            ? `الساعة الآن **${timeStr}**، اليوم **${dateStr}** (${tz}).`
            : `It is **${timeStr}** on **${dateStr}** (${tz}).`,
        };
      }
      return null;
    }

    if (skillId === 'notes') {
      const notes = getNotes();
      const saveMatchEn = trimmed.match(/^(?:remember(?:\s+that)?|save\s+note:?|note:?)\s+(.+)/i);
      const saveMatchAr = trimmed.match(/^(?:تذكر(?:\s+أن|\s+ان)?|تذكري(?:\s+أن|\s+ان)?|احفظ\s+ملاحظة:?|سجل\s+ملاحظة:?|ملاحظة:?)\s+(.+)/);
      const saveMatch = saveMatchEn || saveMatchAr;
      if (saveMatch) {
        const text = saveMatch[1].trim();
        const entry = { id: Date.now(), text, createdAt: new Date().toISOString() };
        notes.push(entry);
        saveNotes(notes);
        return {
          skillId,
          skillName: ar ? 'الذاكرة المحلية' : 'Local Memory',
          detail: `saved #${notes.length}`,
          reply: ar
            ? `تم الحفظ في الذاكرة المحلية (#${notes.length}): "${text}"`
            : `Saved to your local memory (#${notes.length}): "${text}"`,
        };
      }

      if (
        /^(?:clear|wipe)\s+(?:all\s+)?notes$/i.test(lower) ||
        /^(?:امسح|احذف)\s+(?:كل\s+|جميع\s+)?الملاحظات$/.test(trimmed)
      ) {
        saveNotes([]);
        return {
          skillId,
          skillName: ar ? 'الذاكرة المحلية' : 'Local Memory',
          detail: 'cleared',
          reply: ar
            ? 'تم مسح جميع الملاحظات المحفوظة من هذا الجهاز.'
            : 'Cleared all saved notes from this device.',
        };
      }

      const delMatchEn = lower.match(/^(?:delete|remove)\s+note\s+#?(\d+)$/);
      const delMatchAr = normalizedDigits.match(/^(?:احذف|امسح)\s+ملاحظة\s+#?(\d+)$/);
      const delMatch = delMatchEn || delMatchAr;
      if (delMatch) {
        const index = Number(delMatch[1]) - 1;
        if (index < 0 || index >= notes.length) {
          return {
            skillId,
            skillName: ar ? 'الذاكرة المحلية' : 'Local Memory',
            detail: 'not found',
            reply: ar
              ? `لم أجد الملاحظة رقم #${index + 1}. لديك ${notes.length} ملاحظة.`
              : `I could not find note #${index + 1}. You have ${notes.length} note(s).`,
          };
        }
        const [removed] = notes.splice(index, 1);
        saveNotes(notes);
        return {
          skillId,
          skillName: ar ? 'الذاكرة المحلية' : 'Local Memory',
          detail: `deleted #${index + 1}`,
          reply: ar
            ? `تم حذف الملاحظة #${index + 1}: "${removed.text}"`
            : `Deleted note #${index + 1}: "${removed.text}"`,
        };
      }

      const searchMatchEn = trimmed.match(/^(?:search|find)\s+notes?\s+(?:for\s+)?(.+)/i);
      const searchMatchAr = trimmed.match(/^(?:ابحث\s+في\s+الملاحظات\s+عن|بحث\s+عن\s+ملاحظة|ابحث\s+عن\s+ملاحظة)\s+(.+)/);
      const searchMatch = searchMatchEn || searchMatchAr;
      if (searchMatch) {
        const q = searchMatch[1].toLowerCase();
        const hits = notes
          .map((n, i) => ({ ...n, index: i + 1 }))
          .filter((n) => n.text.toLowerCase().includes(q));
        return {
          skillId,
          skillName: ar ? 'الذاكرة المحلية' : 'Local Memory',
          detail: `${hits.length} match(es)`,
          reply: hits.length
            ? hits.map((h) => `${h.index}. ${h.text}`).join('\n')
            : ar
            ? `لا توجد ملاحظات تطابق "${searchMatch[1]}".`
            : `No saved notes matched "${searchMatch[1]}".`,
        };
      }

      if (
        /\b(my notes|list notes|show notes|what did i ask you to remember)\b/.test(lower) ||
        /(ملاحظاتي|اعرض ملاحظاتي|قائمة الملاحظات|ما ملاحظاتي|ماذا طلبت ان تتذكر|ماذا طلبت أن تتذكر)/.test(trimmed)
      ) {
        if (!notes.length) {
          return {
            skillId,
            skillName: ar ? 'الذاكرة المحلية' : 'Local Memory',
            detail: '0 notes',
            reply: ar
              ? 'لا توجد ملاحظات محفوظة بعد. جرب: "تذكر اجتماع الساعة 4".'
              : 'No notes saved yet. Try: "Remember my meeting is at 4 PM".',
          };
        }
        return {
          skillId,
          skillName: ar ? 'الذاكرة المحلية' : 'Local Memory',
          detail: `${notes.length} note(s)`,
          reply: ar
            ? `ملاحظاتك المحفوظة:\n${notes.map((n, i) => `${i + 1}. ${n.text}`).join('\n')}`
            : `Your saved notes:\n${notes.map((n, i) => `${i + 1}. ${n.text}`).join('\n')}`,
        };
      }
      return null;
    }

    if (skillId === 'checklist') {
      const tasks = getTasks();
      const addMatchEn = trimmed.match(/^(?:add\s+task:?|todo:?|remind\s+me\s+to)\s+(.+)/i);
      const addMatchAr = trimmed.match(/^(?:أضف\s+مهمة:?|اضف\s+مهمة:?|مهمة\s+جديدة:?|مهمة:?|ذكرني\s+ب|ذكرني\s+أن|ذكرني\s+ان)\s*(.+)/);
      const addMatch = addMatchEn || addMatchAr;
      if (addMatch) {
        const text = addMatch[1].trim();
        tasks.push({ id: Date.now(), text, done: false });
        saveTasks(tasks);
        return {
          skillId,
          skillName: ar ? 'قائمة المهام' : 'Quick Checklist',
          detail: `added #${tasks.length}`,
          reply: ar
            ? `تمت إضافة المهمة #${tasks.length}: "${text}"`
            : `Added task #${tasks.length}: "${text}"`,
        };
      }

      const doneMatchEn = lower.match(/^(?:done|complete|check)\s+task\s+#?(\d+)$/);
      const doneMatchAr = normalizedDigits.match(/^(?:أنجزت|انجزت|أنهيت|انهيت|تمت|إكمال|اكمال)\s+مهمة\s+#?(\d+)$/);
      const doneMatch = doneMatchEn || doneMatchAr;
      if (doneMatch) {
        const idx = Number(doneMatch[1]) - 1;
        if (idx < 0 || idx >= tasks.length) {
          return {
            skillId,
            skillName: ar ? 'قائمة المهام' : 'Quick Checklist',
            detail: 'not found',
            reply: ar
              ? `المهمة #${idx + 1} غير موجودة. لديك ${tasks.length} مهمة.`
              : `Task #${idx + 1} does not exist. You have ${tasks.length} task(s).`,
          };
        }
        tasks[idx].done = true;
        saveTasks(tasks);
        return {
          skillId,
          skillName: ar ? 'قائمة المهام' : 'Quick Checklist',
          detail: `done #${idx + 1}`,
          reply: ar
            ? `تم تحديد المهمة #${idx + 1} كمكتملة: "${tasks[idx].text}"`
            : `Marked task #${idx + 1} complete: "${tasks[idx].text}"`,
        };
      }

      if (
        /^clear\s+tasks$/i.test(lower) ||
        /^(?:امسح|احذف)\s+(?:كل\s+|جميع\s+)?المهام$/.test(trimmed)
      ) {
        saveTasks([]);
        return {
          skillId,
          skillName: ar ? 'قائمة المهام' : 'Quick Checklist',
          detail: 'cleared',
          reply: ar ? 'تم مسح قائمة المهام.' : 'Cleared your checklist.',
        };
      }

      if (
        /\b(my tasks|list tasks|show tasks|show todo|my checklist)\b/.test(lower) ||
        /(مهامي|قائمة المهام|اعرض المهام|اعرض مهامي)/.test(trimmed)
      ) {
        if (!tasks.length) {
          return {
            skillId,
            skillName: ar ? 'قائمة المهام' : 'Quick Checklist',
            detail: '0 tasks',
            reply: ar
              ? 'قائمة مهامك فارغة. جرب: "أضف مهمة شراء القهوة".'
              : 'Your checklist is empty. Try: "Add task buy coffee beans".',
          };
        }
        return {
          skillId,
          skillName: ar ? 'قائمة المهام' : 'Quick Checklist',
          detail: `${tasks.length} task(s)`,
          reply: tasks
            .map((t, i) => `${i + 1}. [${t.done ? 'x' : ' '}] ${t.text}`)
            .join('\n'),
        };
      }
      return null;
    }

    return null;
  }

  /**
   * Matches enabled skills against the user's message.
   * Returns: { toolResult, knowledgeSkills }
   */
  function route(input) {
    const enabledSkills = getSkills().filter((s) => s.enabled);
    const lower = input.toLowerCase();

    // 1. Try built-in tool skills first for deterministic, exact results
    const toolOrder = ['notes', 'checklist', 'unit-converter', 'datetime', 'calculator'];
    for (const toolId of toolOrder) {
      const skill = enabledSkills.find((s) => s.id === toolId);
      if (!skill) continue;
      const result = runBuiltinTool(toolId, input);
      if (result) {
        return { toolResult: result, knowledgeSkills: [] };
      }
    }

    // 2. Match custom knowledge / instruction skills by trigger keywords
    const knowledgeSkills = enabledSkills
      .filter((s) => s.kind === 'knowledge' && s.triggers.length > 0)
      .map((s) => {
        const hits = s.triggers.filter((kw) => lower.includes(kw.toLowerCase()));
        return { skill: s, score: hits.length, hits };
      })
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);

    return { toolResult: null, knowledgeSkills };
  }

  function buildSystemPrompt(basePrompt, knowledgeMatches = []) {
    const parts = [basePrompt.trim()];
    if (knowledgeMatches.length > 0) {
      parts.push('\nRelevant active skills:');
      for (const { skill } of knowledgeMatches) {
        parts.push(`\n[Skill: ${skill.name}]`);
        if (skill.instructions) parts.push(`Instructions: ${skill.instructions}`);
        if (skill.facts) parts.push(`Facts:\n${skill.facts}`);
      }
    }
    return parts.join('\n');
  }

  return {
    getSkills,
    saveSkills,
    addOrUpdateSkill,
    toggleSkill,
    deleteSkill,
    resetSkills,
    getNotes,
    saveNotes,
    getTasks,
    saveTasks,
    route,
    buildSystemPrompt,
  };
}

export function slugify(text) {
  return String(text || 'skill')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '') || 'skill';
}

/** Parse portable SKILL.md (YAML-like frontmatter + body) into a skill object. */
export function parseSkillMarkdown(markdown) {
  const match = String(markdown).match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (!match) {
    throw new Error('SKILL.md must begin with --- frontmatter ---');
  }
  const front = match[1];
  const body = match[2].trim();
  const meta = {};
  for (const line of front.split('\n')) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    meta[key] = val;
  }
  if (!meta.name) throw new Error('SKILL.md frontmatter requires "name:"');

  return {
    id: slugify(meta.name),
    name: meta.name,
    description: meta.description || 'Imported knowledge skill',
    kind: 'knowledge',
    builtin: false,
    enabled: true,
    triggers: (meta.triggers || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    instructions: meta.instructions || 'Use the facts below to answer accurately.',
    facts: body,
  };
}

export function exportSkillMarkdown(skill) {
  return [
    '---',
    `name: ${skill.name}`,
    `description: ${skill.description || ''}`,
    `triggers: ${(skill.triggers || []).join(', ')}`,
    `instructions: ${skill.instructions || ''}`,
    '---',
    '',
    skill.facts || '',
    '',
  ].join('\n');
}
