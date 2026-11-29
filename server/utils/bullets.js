// Splits a rich-text description into bullets the same way the app does (client/src/utils/autofit.js).
// A description with <li> items gives one bullet per item; anything else counts as a single bullet.

const LI = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;

export const htmlToText = (html) => String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/\s+/g, " ").trim();

export const splitBullets = (html) => {
    const items = [...String(html || "").matchAll(LI)].map((m) => htmlToText(m[1]));
    if (items.length) return items;
    const whole = htmlToText(html);
    return whole ? [whole] : [];
};
