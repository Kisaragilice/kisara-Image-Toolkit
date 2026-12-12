/**
 * Feature gates for optional tool sections.
 *
 * The tools in the `Advanced` and `Social / Web` sections are intentionally
 * hidden from the production UI. Their source code, settings components and
 * processing logic are kept intact so the sections can be re-enabled later by
 * setting the corresponding build-time flag to "true":
 *
 *   VITE_ENABLE_ADVANCED_TOOLS=true
 *   VITE_ENABLE_SOCIAL_TOOLS=true
 *
 * The defaults are off, so a normal production build never exposes these
 * tools to users.
 */
export const ADVANCED_SECTION = 'Advanced'
export const SOCIAL_SECTION = 'Social / Web'

const advancedToolsEnabled = import.meta.env.VITE_ENABLE_ADVANCED_TOOLS === 'true'
const socialToolsEnabled = import.meta.env.VITE_ENABLE_SOCIAL_TOOLS === 'true'

/** Sections that are hidden from the sidebar unless explicitly enabled. */
const disabledSections = new Set<string>([
  ...(advancedToolsEnabled ? [] : [ADVANCED_SECTION]),
  ...(socialToolsEnabled ? [] : [SOCIAL_SECTION]),
])

export function isToolSectionEnabled(section: string): boolean {
  return !disabledSections.has(section)
}

export function isToolEnabled(tool: { section: string }): boolean {
  return isToolSectionEnabled(tool.section)
}
