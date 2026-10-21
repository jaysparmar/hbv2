import prisma from "../db.server";

// COD parcels that have been dispatched/delivered but have no payment recorded
// (no Delivery row with a billDate for the same tracking number).
export async function getPendingPaymentParcels(startDate, endDate) {
    const parcels = await prisma.parcel.findMany({
        where: {
            createdAt: {
                gte: new Date(`${startDate}T00:00:00Z`),
                lte: new Date(`${endDate}T23:59:59Z`),
            },
            dispatchStatus: { in: ["dispatched", "delivered"] },
        },
        orderBy: {
            createdAt: "desc"
        }
    });

    const codParcels = parcels.filter(p => (parseFloat(p.valueOfRepayment) || 0) > 0);
    const awbs = [...new Set(codParcels.map(p => p.awbNumber).filter(Boolean))];

    const deliveries = awbs.length
        ? await prisma.delivery.findMany({ where: { articleNumber: { in: awbs } } })
        : [];
    // Match on tracking number only (payments are sometimes uploaded under a
    // different carrier); prefer a row that has a payment recorded.
    const deliveryMap = new Map();
    for (const d of deliveries) {
        const existing = deliveryMap.get(d.articleNumber);
        if (!existing || (!existing.billDate && d.billDate)) deliveryMap.set(d.articleNumber, d);
    }

    const result = [];
    for (const parcel of codParcels) {
        const delivery = deliveryMap.get(parcel.awbNumber) || null;
        if (delivery?.billDate) continue;
        result.push({
            parcel,
            delivery,
            codValue: parseFloat(parcel.valueOfRepayment) || 0,
        });
    }
    return result;
}
