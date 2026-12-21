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

/** Safe recursive-descent math expression evaluator (no eval / Function). */
export function evaluateMath(rawExpr) {
  const cleaned = String(rawExpr)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*(-?\d+(?:\.\d+)?)/gi, '($1/100*$2)')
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
  const normalized = input
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/what\s+is\s+/i, '')
    .replace(/calculate\s+/i, '')
    .replace(/compute\s+/i, '')
    .replace(/solve\s+/i, '')
    .replace(/eval(?:uate)?\s+/i, '')
    .replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*(-?\d+(?:\.\d+)?)/gi, '($1/100*$2)')
    .replace(/\?/g, '')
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
  km: { group: 'length', factor: 1000, label: 'km' },
  kilometer: { group: 'length', factor: 1000, label: 'km' },
  kilometers: { group: 'length', factor: 1000, label: 'km' },
  cm: { group: 'length', factor: 0.01, label: 'cm' },
  mm: { group: 'length', factor: 0.001, label: 'mm' },
  mi: { group: 'length', factor: 1609.344, label: 'mi' },
  mile: { group: 'length', factor: 1609.344, label: 'mi' },
  miles: { group: 'length', factor: 1609.344, label: 'mi' },
  ft: { group: 'length', factor: 0.3048, label: 'ft' },
  foot: { group: 'length', factor: 0.3048, label: 'ft' },
  feet: { group: 'length', factor: 0.3048, label: 'ft' },
  in: { group: 'length', factor: 0.0254, label: 'in' },
  inch: { group: 'length', factor: 0.0254, label: 'in' },
  inches: { group: 'length', factor: 0.0254, label: 'in' },
  // Mass (base: gram)
  g: { group: 'mass', factor: 1, label: 'g' },
  gram: { group: 'mass', factor: 1, label: 'g' },
  grams: { group: 'mass', factor: 1, label: 'g' },
  kg: { group: 'mass', factor: 1000, label: 'kg' },
  kilogram: { group: 'mass', factor: 1000, label: 'kg' },
  kilograms: { group: 'mass', factor: 1000, label: 'kg' },
  lb: { group: 'mass', factor: 453.59237, label: 'lb' },
  lbs: { group: 'mass', factor: 453.59237, label: 'lb' },
  pound: { group: 'mass', factor: 453.59237, label: 'lb' },
  pounds: { group: 'mass', factor: 453.59237, label: 'lb' },
  oz: { group: 'mass', factor: 28.349523125, label: 'oz' },
  ounce: { group: 'mass', factor: 28.349523125, label: 'oz' },
  ounces: { group: 'mass', factor: 28.349523125, label: 'oz' },
  // Data (binary 1024 base: byte)
  b: { group: 'data', factor: 1, label: 'B' },
  byte: { group: 'data', factor: 1, label: 'B' },
  bytes: { group: 'data', factor: 1, label: 'B' },
  kb: { group: 'data', factor: 1024, label: 'KB' },
  mb: { group: 'data', factor: 1024 ** 2, label: 'MB' },
  gb: { group: 'data', factor: 1024 ** 3, label: 'GB' },
  tb: { group: 'data', factor: 1024 ** 4, label: 'TB' },
  // Speed (base: m/s)
  'm/s': { group: 'speed', factor: 1, label: 'm/s' },
  'km/h': { group: 'speed', factor: 1 / 3.6, label: 'km/h' },
  kmh: { group: 'speed', factor: 1 / 3.6, label: 'km/h' },
  kph: { group: 'speed', factor: 1 / 3.6, label: 'km/h' },
  mph: { group: 'speed', factor: 0.44704, label: 'mph' },
  // Temperature (special)
  c: { group: 'temp', label: '°C' },
  celsius: { group: 'temp', label: '°C' },
  f: { group: 'temp', label: '°F' },
  fahrenheit: { group: 'temp', label: '°F' },
  k: { group: 'temp', label: 'K' },
  kelvin: { group: 'temp', label: 'K' },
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
    description: 'Evaluates arithmetic, percentages, powers, roots, and trig safely without a GPU or network.',
    kind: 'tool',
    builtin: true,
    enabled: true,
    triggers: ['calculate', 'compute', 'solve', '% of', 'sqrt', '+', '-', '*', '/'],
    instructions: 'Compute exact mathematical expressions locally using the safe parser.',
    facts: '',
  },
  {
    id: 'unit-converter',
    name: 'Unit Converter',
    description: 'Converts length, weight, temperature, data sizes (MB/GB), and speed locally.',
    kind: 'tool',
    builtin: true,
    enabled: true,
    triggers: ['convert', 'km', 'miles', 'kg', 'lb', 'celsius', 'fahrenheit', 'mb', 'gb'],
    instructions: 'Parse "<number> <unit> to <unit>" and return exact converted values.',
    facts: '',
  },
  {
    id: 'datetime',
    name: 'Date & Time',
    description: 'Reads local clock, weekday, timezone, and computes relative dates (in N days / N days ago).',
    kind: 'tool',
    builtin: true,
    enabled: true,
    triggers: ['time', 'date', 'today', 'day is it', 'timezone', 'days from now', 'days ago'],
    instructions: 'Report the device local date, time, and simple date offsets.',
    facts: '',
  },
  {
    id: 'notes',
    name: 'Local Memory & Notes',
    description: 'Saves, lists, searches, and deletes private notes stored directly on your device.',
    kind: 'tool',
    builtin: true,
    enabled: true,
    triggers: ['remember', 'save note', 'my notes', 'list notes', 'search notes', 'delete note'],
    instructions: 'Persist short notes in browser localStorage so Helium remembers facts offline.',
    facts: '',
  },
  {
    id: 'checklist',
    name: 'Quick Checklist',
    description: 'Adds, lists, completes, and clears lightweight to-do items offline.',
    kind: 'tool',
    builtin: true,
    enabled: true,
    triggers: ['add task', 'todo', 'my tasks', 'list tasks', 'done task', 'clear tasks'],
    instructions: 'Manage a local checklist persisted in browser localStorage.',
    facts: '',
  },
  {
    id: 'helium-guide',
    name: 'Helium Architecture Guide',
    description: 'Example knowledge skill explaining how Helium runs on CPU/mobile and how to train custom LoRA weights.',
    kind: 'knowledge',
    builtin: false,
    enabled: true,
    triggers: ['helium', 'how do you work', 'train', 'lora', 'mobile', 'offline', 'add skill'],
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
    return saved;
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
    const lower = trimmed.toLowerCase();

    if (skillId === 'calculator') {
      const expr = extractMathExpression(trimmed);
      if (!expr) return null;
      try {
        const result = evaluateMath(expr);
        return {
          skillId,
          skillName: 'Calculator',
          detail: `${expr} = ${result}`,
          reply: `${expr} = **${result}**`,
        };
      } catch {
        return null;
      }
    }

    if (skillId === 'unit-converter') {
      const match = trimmed.match(
        /(-?\d+(?:\.\d+)?)\s*(°?[a-zA-Z/]+)\s*(?:to|in|into|->)\s*(°?[a-zA-Z/]+)/i
      );
      if (!match) return null;
      const val = Number(match[1]);
      const fromUnit = match[2].replace(/^°/, '');
      const toUnit = match[3].replace(/^°/, '');
      const converted = convertUnit(val, fromUnit, toUnit);
      if (!converted) return null;
      return {
        skillId,
        skillName: 'Unit Converter',
        detail: `${val} ${converted.fromLabel} → ${converted.value} ${converted.toLabel}`,
        reply: `${val} ${converted.fromLabel} = **${converted.value} ${converted.toLabel}**`,
      };
    }

    if (skillId === 'datetime') {
      const now = new Date();
      const relIn = lower.match(/(?:in|after)\s+(\d+)\s+days?/);
      const relAgo = lower.match(/(\d+)\s+days?\s+ago/);
      if (relIn) {
        const days = Number(relIn[1]);
        const target = new Date(now.getTime() + days * 86400000);
        const formatted = target.toLocaleDateString(undefined, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
        return {
          skillId,
          skillName: 'Date & Time',
          detail: `+${days}d`,
          reply: `In ${days} day${days === 1 ? '' : 's'}, it will be **${formatted}**.`,
        };
      }
      if (relAgo) {
        const days = Number(relAgo[1]);
        const target = new Date(now.getTime() - days * 86400000);
        const formatted = target.toLocaleDateString(undefined, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
        return {
          skillId,
          skillName: 'Date & Time',
          detail: `-${days}d`,
          reply: `${days} day${days === 1 ? '' : 's'} ago was **${formatted}**.`,
        };
      }
      if (/\b(time|clock|date|today|day is it|timezone)\b/.test(lower)) {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
        const dateStr = now.toLocaleDateString(undefined, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
        const timeStr = now.toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
        });
        return {
          skillId,
          skillName: 'Date & Time',
          detail: tz,
          reply: `It is **${timeStr}** on **${dateStr}** (${tz}).`,
        };
      }
      return null;
    }

    if (skillId === 'notes') {
      const notes = getNotes();
      const saveMatch = trimmed.match(/^(?:remember(?:\s+that)?|save\s+note:?|note:?)\s+(.+)/i);
      if (saveMatch) {
        const text = saveMatch[1].trim();
        const entry = { id: Date.now(), text, createdAt: new Date().toISOString() };
        notes.push(entry);
        saveNotes(notes);
        return {
          skillId,
          skillName: 'Local Memory',
          detail: `saved #${notes.length}`,
          reply: `Saved to your local memory (#${notes.length}): "${text}"`,
        };
      }

      if (/^(?:clear|wipe)\s+(?:all\s+)?notes$/i.test(lower)) {
        saveNotes([]);
        return {
          skillId,
          skillName: 'Local Memory',
          detail: 'cleared',
          reply: 'Cleared all saved notes from this device.',
        };
      }

      const delMatch = lower.match(/^(?:delete|remove)\s+note\s+#?(\d+)$/);
      if (delMatch) {
        const index = Number(delMatch[1]) - 1;
        if (index < 0 || index >= notes.length) {
          return {
            skillId,
            skillName: 'Local Memory',
            detail: 'not found',
            reply: `I could not find note #${index + 1}. You have ${notes.length} note(s).`,
          };
        }
        const [removed] = notes.splice(index, 1);
        saveNotes(notes);
        return {
          skillId,
          skillName: 'Local Memory',
          detail: `deleted #${index + 1}`,
          reply: `Deleted note #${index + 1}: "${removed.text}"`,
        };
      }

      const searchMatch = trimmed.match(/^(?:search|find)\s+notes?\s+(?:for\s+)?(.+)/i);
      if (searchMatch) {
        const q = searchMatch[1].toLowerCase();
        const hits = notes
          .map((n, i) => ({ ...n, index: i + 1 }))
          .filter((n) => n.text.toLowerCase().includes(q));
        return {
          skillId,
          skillName: 'Local Memory',
          detail: `${hits.length} match(es)`,
          reply: hits.length
            ? hits.map((h) => `${h.index}. ${h.text}`).join('\n')
            : `No saved notes matched "${searchMatch[1]}".`,
        };
      }

      if (/\b(my notes|list notes|show notes|what did i ask you to remember)\b/.test(lower)) {
        if (!notes.length) {
          return {
            skillId,
            skillName: 'Local Memory',
            detail: '0 notes',
            reply: 'No notes saved yet. Try: "Remember my meeting is at 4 PM".',
          };
        }
        return {
          skillId,
          skillName: 'Local Memory',
          detail: `${notes.length} note(s)`,
          reply: `Your saved notes:\n${notes.map((n, i) => `${i + 1}. ${n.text}`).join('\n')}`,
        };
      }
      return null;
    }

    if (skillId === 'checklist') {
      const tasks = getTasks();
      const addMatch = trimmed.match(/^(?:add\s+task:?|todo:?|remind\s+me\s+to)\s+(.+)/i);
      if (addMatch) {
        const text = addMatch[1].trim();
        tasks.push({ id: Date.now(), text, done: false });
        saveTasks(tasks);
        return {
          skillId,
          skillName: 'Quick Checklist',
          detail: `added #${tasks.length}`,
          reply: `Added task #${tasks.length}: "${text}"`,
        };
      }

      const doneMatch = lower.match(/^(?:done|complete|check)\s+task\s+#?(\d+)$/);
      if (doneMatch) {
        const idx = Number(doneMatch[1]) - 1;
        if (idx < 0 || idx >= tasks.length) {
          return {
            skillId,
            skillName: 'Quick Checklist',
            detail: 'not found',
            reply: `Task #${idx + 1} does not exist. You have ${tasks.length} task(s).`,
          };
        }
        tasks[idx].done = true;
        saveTasks(tasks);
        return {
          skillId,
          skillName: 'Quick Checklist',
          detail: `done #${idx + 1}`,
          reply: `Marked task #${idx + 1} complete: "${tasks[idx].text}"`,
        };
      }

      if (/^clear\s+tasks$/i.test(lower)) {
        saveTasks([]);
        return {
          skillId,
          skillName: 'Quick Checklist',
          detail: 'cleared',
          reply: 'Cleared your checklist.',
        };
      }

      if (/\b(my tasks|list tasks|show tasks|show todo|my checklist)\b/.test(lower)) {
        if (!tasks.length) {
          return {
            skillId,
            skillName: 'Quick Checklist',
            detail: '0 tasks',
            reply: 'Your checklist is empty. Try: "Add task buy coffee beans".',
          };
        }
        return {
          skillId,
          skillName: 'Quick Checklist',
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
    .replace(/[^a-z0-9]+/g, '-')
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
