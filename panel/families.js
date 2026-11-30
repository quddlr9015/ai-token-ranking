// Model makers in display order, with the label and colour the panel draws each in. The ids match
// MAKERS in src/pricing.ts and the server's families. Colours are picked to stay apart from each
// other on light and dark themes; "other" is a neutral grey.
export const FAMILIES = {
  claude: { label: 'Claude', color: '#e8764b' },
  gpt: { label: 'GPT', color: '#4c6fff' },
  gemini: { label: 'Gemini', color: '#9b5de5' },
  grok: { label: 'Grok', color: '#64748b' },
  deepseek: { label: 'DeepSeek', color: '#14a3b8' },
  qwen: { label: 'Qwen', color: '#e0559b' },
  kimi: { label: 'Kimi', color: '#2bb673' },
  glm: { label: 'GLM', color: '#d4a017' },
  mistral: { label: 'Mistral', color: '#c0392b' },
  llama: { label: 'Llama', color: '#8d6e63' },
  other: { label: 'Other', color: '#b4b4bc' }
}

export const FAMILY_IDS = Object.keys(FAMILIES)

export const familyColor = (family) => (FAMILIES[family] ?? FAMILIES.other).color

/** A split ({ family: { tokens, cost } }) as a list, largest first, each with its share of the tokens (0 to 1). */
export function rankSplit(split) {
  const parts = Object.entries(split ?? {}).filter(([, usage]) => usage.tokens > 0)
  const total = parts.reduce((sum, [, usage]) => sum + usage.tokens, 0)
  return parts
    .map(([family, usage]) => ({ family, tokens: usage.tokens, cost: usage.cost, share: total ? usage.tokens / total : 0 }))
    .sort((a, b) => b.tokens - a.tokens)
}

export const familyDot = (family) => '<span class="dot" style="background:' + familyColor(family) + '"></span>'

/** A horizontal bar with one segment per family, in the order given. */
export function stackBar(parts, className = 'split') {
  return '<div class="' + className + '">' + parts.map((part) =>
    '<span style="width:' + part.share * 100 + '%;background:' + familyColor(part.family) + '"></span>').join('') + '</div>'
}

