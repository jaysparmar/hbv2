import prisma from "../db.server";
import { DEFAULT_MAX_CHARS, validateEntries } from "./engraving";

export const ENGRAVING_SETTING_KEYS = {
    price: "engraving_price",
    maxChars: "engraving_max_chars",
    invoicePrefix: "engraving_invoice_prefix",
    startSerial: "engraving_invoice_start_serial",
};

export async function getEngravingConfig() {
    const rows = await prisma.setting.findMany({
        where: { key: { in: [ENGRAVING_SETTING_KEYS.price, ENGRAVING_SETTING_KEYS.maxChars] } },
    });
    const map = Object.fromEntries(rows.map(r => [r.key, r.value]));
    return {
        price: parseFloat(map[ENGRAVING_SETTING_KEYS.price]) || 0,
        maxChars: parseInt(map[ENGRAVING_SETTING_KEYS.maxChars], 10) || DEFAULT_MAX_CHARS,
    };
}

export async function getEngravings(orderId) {
    const rows = await prisma.engraving.findMany({ where: { orderId }, orderBy: { id: "asc" } });
    return rows.map(r => ({ ...r, units: JSON.parse(r.units) }));
}

/**
 * Replace an order's engravings. `items` must come from a trusted source
 * (Shopify or the stored custom order). Returns an error message or null.
 */
export async function saveEngravings(orderId, items, entries) {
    if (await prisma.parcel.count({ where: { orderId } })) {
        return "Engravings are locked because a parcel has been created for this order.";
    }

    const { price, maxChars } = await getEngravingConfig();
    const invalid = validateEntries(entries, items, maxChars);
    if (invalid) return invalid;

    const existing = await getEngravings(orderId);
    const wanted = entries
        .filter(e => e.units.length > 0)
        .map(e => {
            const units = e.units.map(t => t.trim());
            const previous = existing.find(r => r.lineItemKey === e.key);
            // An untouched engraving keeps the price it was saved with.
            const unchanged = previous && JSON.stringify(previous.units) === JSON.stringify(units);
            return {
                lineItemKey: e.key,
                title: items.find(i => i.key === e.key).title,
                units: JSON.stringify(units),
                unitPrice: unchanged ? previous.unitPrice : price,
            };
        });

    if (wanted.some(w => !(w.unitPrice > 0))) {
        return "Set an engraving price in Settings → Engraving before adding engravings.";
    }

    await prisma.$transaction([
        prisma.engraving.deleteMany({
            where: { orderId, lineItemKey: { notIn: wanted.map(w => w.lineItemKey) } },
        }),
        ...wanted.map(w => prisma.engraving.upsert({
            where: { orderId_lineItemKey: { orderId, lineItemKey: w.lineItemKey } },
            update: w,
            create: { orderId, ...w },
        })),
    ]);
    return null;
}

/** Drop or trim engravings after an order's items change. */
export async function reconcileEngravings(orderId, items) {
    for (const row of await getEngravings(orderId)) {
        const item = items.find(i => i.key === row.lineItemKey);
        if (!item) {
            await prisma.engraving.delete({ where: { id: row.id } });
        } else if (row.units.length > item.quantity) {
            await prisma.engraving.update({
                where: { id: row.id },
                data: { units: JSON.stringify(row.units.slice(0, item.quantity)) },
            });
        }
    }
}

export async function deleteEngravings(orderId) {
    await prisma.$transaction([
        prisma.engraving.deleteMany({ where: { orderId } }),
        prisma.engravingInvoice.deleteMany({ where: { orderId } }),
    ]);
}

/** Give the order an engraving invoice number, if it has engravings and none yet. */
export async function ensureEngravingInvoice(tx, orderId) {
    if (!(await tx.engraving.count({ where: { orderId } }))) return;
    if (await tx.engravingInvoice.findUnique({ where: { orderId } })) return;

    const prefixSetting = await tx.setting.findUnique({ where: { key: ENGRAVING_SETTING_KEYS.invoicePrefix } });
    const serialSetting = await tx.setting.findUnique({ where: { key: ENGRAVING_SETTING_KEYS.startSerial } });
    const prefix = prefixSetting?.value ?? "ENG-";
    let serial = parseInt(serialSetting?.value, 10) || 1000;

    // Skip numbers already used, e.g. after the start serial was lowered in settings.
    while (await tx.engravingInvoice.findUnique({ where: { invoiceNumber: `${prefix}${serial}` } })) {
        serial += 1;
    }

    await tx.engravingInvoice.create({ data: { orderId, invoiceNumber: `${prefix}${serial}` } });
    await tx.setting.upsert({
        where: { key: ENGRAVING_SETTING_KEYS.startSerial },
        update: { value: String(serial + 1) },
        create: { key: ENGRAVING_SETTING_KEYS.startSerial, value: String(serial + 1) },
    });
}

/** Data for the engraving page of a printed invoice, or null when there is none. */
export async function getEngravingForPrint(orderId) {
    const lines = await getEngravings(orderId);
    if (!lines.length) return null;
    const invoice = await prisma.engravingInvoice.findUnique({ where: { orderId } });
    return { invoiceNumber: invoice?.invoiceNumber, lines };
}
