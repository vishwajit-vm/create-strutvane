/**
 * Text from programs the installer runs (the framework's CLI, database drivers, npm), made safe to
 * print in a terminal.
 *
 * Why: that output can carry a database or role name, a driver message or a value from `.env`,
 * none of which the installer chose. Printed raw, control characters in it (ANSI and OSC escape
 * sequences, carriage returns, line breaks) could rewrite what the terminal shows, for example
 * hide a line or make a failure read like success, and bidi controls (U+202A–U+202E,
 * U+2066–U+2069) reorder what the reader sees. The same rule as the framework's console
 * `printable()`, plus the bidi controls, and without its length cut (a hint must stay whole).
 *
 * @module
 */

/** Escape sequences (CSI such as colours, OSC such as titles and links, and two-byte ESC forms). */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching escape sequences is the point
const ESCAPES = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g

/**
 * C0 controls except tab and line feed, DEL, C1 controls, the line and paragraph separators
 * (U+2028, U+2029), and the bidi controls and marks (U+061C, U+200E, U+200F, U+202A–U+202E,
 * U+2066–U+2069).
 */
const CONTROL =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g

/** Unicode line and paragraph separators: a line break in one-line fields. */
const SEPARATORS = /[\u2028\u2029]/g

/** Line breaks, with the spaces around them. */
const BREAKS = /[ \t]*\n[ \t]*/g

/**
 * `text` without escape sequences, control characters (tab and line feed are kept) and bidi
 * controls. A carriage return is removed, so `\r\n` becomes `\n`.
 *
 * @example
 * printable('\u001b[31merror\u001b[39m x\r\n') // 'error x\n'
 */
export function printable(text: string): string {
  return text.replace(ESCAPES, '').replace(CONTROL, '')
}

/**
 * {@link printable}, on one line: every line break becomes one space. For one-line fields (a
 * failure's message and hint, one line of evidence, a SQL statement).
 *
 * @example
 * printableLine('first\n  second') // 'first second'
 */
export function printableLine(text: string): string {
  return printable(text.replace(SEPARATORS, '\n')).replace(BREAKS, ' ')
}
