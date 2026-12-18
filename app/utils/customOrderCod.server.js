// Keeps COD (parcel.valueOfRepayment) on custom-order parcels in line with what
// the customer still owes. `db` can be the prisma client or a transaction client.

const toNum = (v) => {
  const n = parseFloat(v);
  return isNaN(n) ? 0 : n;
};

const amountDue = (order) =>
  order.paymentStatus === "FULLY PAID"
    ? 0
    : Math.max(0, toNum(order.totalAmount) - toNum(order.partialPaymentAmount));

// COD that a new parcel may still carry for this order.
export async function getRemainingCustomCOD(db, order) {
  const parcels = await db.parcel.findMany({
    where: { orderId: `custom-${order.id}` },
    select: { valueOfRepayment: true },
  });
  const assigned = parcels.reduce((sum, p) => sum + toNum(p.valueOfRepayment), 0);
  return Math.max(0, amountDue(order) - assigned);
}

// After a payment, lower parcel COD (newest parcel first) so the total
// never exceeds the amount still due.
export async function syncCustomParcelCOD(db, order) {
  const parcels = await db.parcel.findMany({
    where: { orderId: `custom-${order.id}` },
    orderBy: { createdAt: "desc" },
    select: { id: true, valueOfRepayment: true },
  });
  let excess = parcels.reduce((sum, p) => sum + toNum(p.valueOfRepayment), 0) - amountDue(order);

  for (const p of parcels) {
    if (excess <= 0.009) break;
    const current = toNum(p.valueOfRepayment);
    if (current <= 0) continue;
    const next = Math.max(0, current - excess);
    excess -= current - next;
    await db.parcel.update({
      where: { id: p.id },
      data: { valueOfRepayment: next > 0 ? String(Math.round(next * 100) / 100) : "0" },
    });
  }
}
