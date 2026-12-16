// Single source of truth for cargo bill maths.
// Used by the create wizard (Charges + Review + submit) and the edit screen, so the
// amounts the user sees are exactly the amounts sent to the API and printed on the bill.
//
//   total_cost   = Total Weight row (qty x rate)
//   bill_charges = duty + packing + additional packing + insurance + AWB + volume weight
//                  (+ carried_bill_charges, see below)
//   vat_cost     = VAT row
//   net_total    = total_cost + bill_charges + vat_cost - discount
//
// Row keys are the API column names: quantity_<key>, unit_rate_<key>, amount_<key>
// (checked against GET /cargo/{id}; note VAT is "vat_amount", not "vat").

export const CHARGE_ROWS = [
  { label: 'Total Weight', key: 'total_weight', readOnlyQty: true },
  { label: 'Duty', key: 'duty' },
  { label: 'Packing Charge', key: 'packing_charge' },
  { label: 'Additional Packing Charges', key: 'additional_packing_charge' },
  { label: 'Insurance', key: 'insurance' },
  { label: 'AWB Fee', key: 'awb_fee' },
  { label: 'VAT Amount', key: 'vat_amount' },
  { label: 'Volume Weight', key: 'volume_weight' },
  { label: 'Discount', key: 'discount', isDeduction: true },
];

export const BILL_CHARGE_KEYS = [
  'duty', 'packing_charge', 'additional_packing_charge', 'insurance',
  'awb_fee', 'volume_weight',
];

// Accepts numbers, numeric strings, "1,5" (comma decimal) and Arabic-Indic digits.
export const toNumber = (value) => {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const normalized = String(value)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(',', '.')
    .trim();
  const n = parseFloat(normalized);
  return Number.isFinite(n) ? n : 0;
};

export const round2 = (n) => Math.round((toNumber(n) + Number.EPSILON) * 100) / 100;

export const sumBoxWeights = (boxes) =>
  (Array.isArray(boxes) ? boxes : []).reduce((sum, box) => sum + toNumber(box?.weight), 0);

// Returns every derived amount as a 2-decimal string, ready for state or payload.
export const computeCharges = (form) => {
  const result = {};
  const amount = {};

  CHARGE_ROWS.forEach(({ key }) => {
    const value = round2(toNumber(form[`quantity_${key}`]) * toNumber(form[`unit_rate_${key}`]));
    amount[key] = value;
    result[`amount_${key}`] = value.toFixed(2);
  });

  const totalCost = amount.total_weight;
  // "Other Charges" is not shown: the API has no other_charges columns, so the row was
  // never saved. carried_bill_charges is an app-only value used when a bill comes back
  // with totals but no per-row breakdown, so its existing Bill Charges are kept.
  const billCharges =
    BILL_CHARGE_KEYS.reduce((sum, key) => sum + amount[key], 0) + round2(toNumber(form.carried_bill_charges));
  const vatCost = amount.vat_amount;
  const netTotal = totalCost + billCharges + vatCost - amount.discount;

  result.total_cost = round2(totalCost).toFixed(2);
  result.bill_charges = round2(billCharges).toFixed(2);
  result.vat_cost = round2(vatCost).toFixed(2);
  result.net_total = round2(netTotal).toFixed(2);
  result.total_amount = result.net_total;
  return result;
};
