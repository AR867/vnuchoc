/**
 * A small validator for tool arguments and tool results (JSON-schema subset). The model's arguments are untrusted input:
 * unknown fields are rejected, strings are bounded and stripped of control characters, numbers are range-checked.
 * Written here (no dependency) because the tool surface is tiny and security-critical.
 */
export interface Schema {
  type: 'string' | 'integer' | 'number' | 'boolean' | 'array' | 'object';
  description?: string;
  enum?: readonly (string | number)[];
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  properties?: Record<string, Schema>;
  required?: readonly string[];
}

export type ValidationResult<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function walk(schema: Schema, v: unknown, path: string, depth: number): ValidationResult {
  if (depth > 6) return { ok: false, error: `${path}: слишком глубокая вложенность` };
  switch (schema.type) {
    case 'string': {
      if (typeof v !== 'string') return { ok: false, error: `${path}: нужна строка` };
      const s = v.replace(CONTROL, '').trim();
      if (schema.minLength !== undefined && s.length < schema.minLength) return { ok: false, error: `${path}: слишком коротко` };
      if (schema.maxLength !== undefined && s.length > schema.maxLength) return { ok: false, error: `${path}: слишком длинно (максимум ${schema.maxLength})` };
      if (schema.enum && !schema.enum.includes(s)) return { ok: false, error: `${path}: недопустимое значение` };
      if (schema.pattern && !new RegExp(schema.pattern, 'u').test(s)) return { ok: false, error: `${path}: неверный формат` };
      return { ok: true, value: s };
    }
    case 'integer':
    case 'number': {
      if (typeof v !== 'number' || !Number.isFinite(v)) return { ok: false, error: `${path}: нужно число` };
      if (schema.type === 'integer' && !Number.isInteger(v)) return { ok: false, error: `${path}: нужно целое число` };
      if (schema.minimum !== undefined && v < schema.minimum) return { ok: false, error: `${path}: слишком мало` };
      if (schema.maximum !== undefined && v > schema.maximum) return { ok: false, error: `${path}: слишком много` };
      if (schema.enum && !schema.enum.includes(v)) return { ok: false, error: `${path}: недопустимое значение` };
      return { ok: true, value: v };
    }
    case 'boolean':
      return typeof v === 'boolean' ? { ok: true, value: v } : { ok: false, error: `${path}: нужно да/нет` };
    case 'array': {
      if (!Array.isArray(v)) return { ok: false, error: `${path}: нужен список` };
      if (schema.maxItems !== undefined && v.length > schema.maxItems) return { ok: false, error: `${path}: слишком много элементов` };
      if (schema.minItems !== undefined && v.length < schema.minItems) return { ok: false, error: `${path}: слишком мало элементов` };
      const out: unknown[] = [];
      for (let i = 0; i < v.length; i++) {
        const r = walk(schema.items ?? { type: 'string' }, v[i], `${path}[${i}]`, depth + 1);
        if (!r.ok) return r;
        out.push(r.value);
      }
      return { ok: true, value: out };
    }
    case 'object': {
      if (v === null || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: `${path}: нужен объект` };
      const props = schema.properties ?? {};
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as object)) {
        if (!Object.prototype.hasOwnProperty.call(props, k)) return { ok: false, error: `${path}.${k}: неизвестное поле` };
      }
      for (const k of schema.required ?? []) {
        if (!Object.prototype.hasOwnProperty.call(v, k) || (v as any)[k] === undefined) return { ok: false, error: `${path}.${k}: обязательное поле` };
      }
      for (const [k, sub] of Object.entries(props)) {
        const val = (v as any)[k];
        if (val === undefined) continue;
        const r = walk(sub, val, `${path}.${k}`, depth + 1);
        if (!r.ok) return r;
        out[k] = r.value;
      }
      return { ok: true, value: out };
    }
  }
}

export function validateAgainst<T = unknown>(schema: Schema, value: unknown): ValidationResult<T> {
  return walk(schema, value, 'аргументы', 0) as ValidationResult<T>;
}

/** The provider-facing form of the same schema (Gemini accepts a JSON-schema subset). */
export function toJsonSchema(schema: Schema): Record<string, unknown> {
  const { properties, items, ...rest } = schema;
  const out: Record<string, unknown> = { ...rest };
  if (properties) out.properties = Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, toJsonSchema(v)]));
  if (items) out.items = toJsonSchema(items);
  return out;
}
