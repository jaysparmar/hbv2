import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getPrintSettings, withBnplFlags } from "../utils/printSettings.server";
import { resolveOrderForPrint } from "../utils/resolveOrderForPrint.server";
import { getEngravingForPrint } from "../utils/engraving.server";
import { generateInvoicesHtml } from "../utils/printInvoice";

/** One printable document with the invoice of every order in a dispatch. */
export async function loader({ request, params }) {
    const { admin } = await authenticate.admin(request);
    const dispatchId = parseInt(params.id, 10);

    const dispatch = await prisma.dispatchment.findUnique({
        where: { id: dispatchId },
        include: { parcels: true },
    });
    if (!dispatch) return new Response("Dispatch not found", { status: 404 });
    if (!dispatch.parcels.length) return new Response("This dispatch has no parcels", { status: 400 });

    const [shopResponse, printSettings] = await Promise.all([
        admin.graphql(`#graphql
            query {
                shop {
                    name
                    billingAddress {
                        address1 address2 city province zip country phone
                    }
                }
            }
        `),
        getPrintSettings(),
    ]);
    const shop = (await shopResponse.json())?.data?.shop;

    // One invoice per order, even when an order was split into several parcels.
    const orders = new Map(dispatch.parcels.map(p => [p.orderId, p.orderName]));

    const invoices = [];
    const skipped = [];
    for (const [orderId, orderName] of orders) {
        try {
            const order = await resolveOrderForPrint({ orderId, admin });
            if (!order) {
                skipped.push(orderName || orderId);
                continue;
            }
            const [parcels, invoice, engraving] = await Promise.all([
                prisma.parcel.findMany({ where: { orderId }, include: { addons: { include: { addon: true } } } }),
                prisma.invoice.findUnique({ where: { orderId } }),
                getEngravingForPrint(orderId),
            ]);
            invoices.push({
                order, shop, printSettings, engraving,
                parcels: await withBnplFlags(parcels),
                invoiceNumber: invoice?.invoiceNumber,
            });
        } catch (err) {
            console.error(`Failed to build invoice for ${orderId}:`, err);
            skipped.push(orderName || orderId);
        }
    }

    if (!invoices.length) return new Response("Could not load any order in this dispatch", { status: 502 });

    const headers = { "Content-Type": "text/html; charset=utf-8" };
    if (skipped.length) headers["X-Skipped-Orders"] = encodeURIComponent(skipped.join(", "));
    return new Response(generateInvoicesHtml(invoices, `Invoices - Dispatch ${dispatch.id}`), { headers });
}
