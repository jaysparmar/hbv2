/**
 * Engraving validation shared by the edit modal and the server action.
 * An "item" is `{ key, title, quantity }`; an "entry" is `{ key, units: [text] }`.
 */

export const DEFAULT_MAX_CHARS = 30;

export function validateQty(value, maxQty) {
    const qty = Number(value);
    if (String(value).trim() === "" || !Number.isInteger(qty) || qty < 1 || qty > maxQty) {
        return `Enter a whole number from 1 to ${maxQty}.`;
    }
    return null;
}

export function validateText(value, maxChars) {
    const text = String(value ?? "").trim();
    if (!text) return "Engraving text is required.";
    if (text.length > maxChars) return `Use at most ${maxChars} characters.`;
    return null;
}

/** Returns the first problem with a set of entries, or null when all are valid. */
export function validateEntries(entries, items, maxChars) {
    if (!Array.isArray(entries)) return "Invalid engraving data.";
    const seen = new Set();
    for (const entry of entries) {
        const item = items.find(i => i.key === entry?.key);
        if (!item || seen.has(entry.key) || !Array.isArray(entry.units)) return "Invalid engraving data.";
        seen.add(entry.key);
        if (entry.units.length > item.quantity) {
            return `${item.title}: only ${item.quantity} can be engraved.`;
        }
        for (const text of entry.units) {
            const error = typeof text === "string" ? validateText(text, maxChars) : "Invalid engraving data.";
            if (error) return `${item.title}: ${error}`;
        }
    }
    return null;
}
