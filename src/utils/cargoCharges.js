
export const CHARGE_ROWS = [
  { label: 'Total Weight', key: 'total_weight', readOnlyQty: true },
  { label: 'Duty', key: 'duty' },
  { label: 'Packing Charge', key: 'packing_charge' },
  { label: 'Additional Packing Charges', key: 'additional_packing_charge' },
  { label: 'Insurance', key: 'insurance' },
  { label: 'AWB Fee', key: 'awb_fee' },
  { label: 'VAT (15%)', key: 'vat_amount', isVat: true },
  { label: 'Volume Weight', key: 'volume_weight' },
  { label: 'Discount', key: 'discount', isDeduction: true },
];

export const BILL_CHARGE_KEYS = [
  'duty', 'packing_charge', 'additional_packing_charge', 'insurance',
  'awb_fee', 'volume_weight',
];

export const VAT_RATE = 15;

export const isVatEnabled = (form) => form?.vat_enabled === true || form?.vat_enabled === 'true';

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

export const computeCharges = (form) => {
  const result = {};
  const amount = {};

  CHARGE_ROWS.forEach(({ key, isVat }) => {
    if (isVat) return;
    const value = round2(toNumber(form[`quantity_${key}`]) * toNumber(form[`unit_rate_${key}`]));
    amount[key] = value;
    result[`amount_${key}`] = value.toFixed(2);
  });

  const totalCost = amount.total_weight;
  const billCharges =
    BILL_CHARGE_KEYS.reduce((sum, key) => sum + amount[key], 0) + round2(toNumber(form.carried_bill_charges));
  const taxable = Math.max(0, totalCost + billCharges - amount.discount);
  const vatOn = isVatEnabled(form);
  const vatCost = vatOn ? round2((taxable * VAT_RATE) / 100) : 0;
  const netTotal = totalCost + billCharges + vatCost - amount.discount;

  result.quantity_vat_amount = vatOn ? 1 : 0;
  result.unit_rate_vat_amount = vatCost.toFixed(2);
  result.amount_vat_amount = vatCost.toFixed(2);
  result.vat_percentage = (vatOn ? VAT_RATE : 0).toFixed(2);

  result.total_cost = round2(totalCost).toFixed(2);
  result.bill_charges = round2(billCharges).toFixed(2);
  result.vat_cost = round2(vatCost).toFixed(2);
  result.net_total = round2(netTotal).toFixed(2);
  result.total_amount = result.net_total;
  return result;
};
