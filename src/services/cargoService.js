import API from "../api/axios";

export const createCargo = (data) => {
  return API.post('/cargo', data);
};

export const getCargoList = (page = 1, branchId = null) => {
  const params = { page };
  if (branchId) params.branch_id = branchId;
  return API.get('/cargos', { params });
};

const extractCargoList = (payload) => {
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  if (Array.isArray(payload?.data)) return payload.data;
  if (payload?.data) return [payload.data];
  return [];
};

const incrementBookingNo = (bookingNo) => {
  if (!bookingNo) return '';
  const match = String(bookingNo).match(/^(.*?)(\d+)$/);
  if (!match) return bookingNo;

  const [, prefix, numericPart] = match;
  const nextNumber = String(parseInt(numericPart, 10) + 1).padStart(numericPart.length, '0');
  return `${prefix}${nextNumber}`;
};

const getNumericPart = (value) => {
  const match = String(value || '').match(/(\d+)$/);
  return match ? parseInt(match[1], 10) : 0;
};

const getLatestBookingNo = async (branchId) => {
  try {
    const response = await API.get('/cargos', {
      params: { branch_id: branchId, per_page: 1, sort: 'id', order: 'desc' },
    });
    const cargos = extractCargoList(response);
    return cargos.find(item => item?.booking_no || item?.invoice_no);
  } catch (e) {
    return null;
  }
};

const pickBranchCode = (b) => b?.branch_code ?? b?.code ?? b?.branchCode ?? '';
const pickStartNumber = (b) => b?.start_number ?? b?.invoice_start_number ?? 0;

const unwrapBranch = (payload) => {
  const d = payload?.data ?? payload;
  return d?.branch ?? d?.data?.branch ?? d?.data ?? d ?? null;
};

const extractBranchList = (payload) => {
  const d = payload?.data ?? payload;
  if (Array.isArray(d)) return d;
  if (Array.isArray(d?.branches)) return d.branches;
  if (Array.isArray(d?.data?.branches)) return d.data.branches;
  if (Array.isArray(d?.data)) return d.data;
  if (Array.isArray(d?.data?.data)) return d.data.data;
  return [];
};

// Same lookup order as the web admin panel's getBranchById:
// /branch/{id} -> /branches/{id} -> search the /branches list.
const getBranchInfo = async (branchId) => {
  for (const ep of [`/branch/${branchId}`, `/branches/${branchId}`]) {
    try {
      const res = await API.get(ep);
      const branch = unwrapBranch(res);
      if (branch && pickBranchCode(branch)) return branch;
    } catch (e) {
      // try next source
    }
  }

  try {
    const res = await API.get('/branches', { params: { per_page: 100 } });
    const match = extractBranchList(res).find(b => String(b?.id) === String(branchId));
    if (match) return match;
  } catch (e) {
    // fall through
  }

  return {};
};

// Mirrors the web admin panel (CreateCargo.jsx) so both apps generate the same numbers:
// `${branch_code}:${max(branch.start_number, lastNumber + 1)}` padded to 6 digits.
export const getNextInvoiceNumber = async (branchId = null, fallbackBranch = null) => {
  if (!branchId) return '';

  const [latest, fetchedBranch] = await Promise.all([
    getLatestBookingNo(branchId),
    getBranchInfo(branchId),
  ]);
  const branch = pickBranchCode(fetchedBranch) ? fetchedBranch : (fallbackBranch || fetchedBranch);

  const lastNo = latest?.booking_no || latest?.invoice_no || '';
  const nextNumber = getNumericPart(lastNo) + 1;
  const startNumber = Number(pickStartNumber(branch) || pickStartNumber(fetchedBranch) || 0);
  const number = Math.max(startNumber, nextNumber);

  const branchCode = pickBranchCode(branch)
    || pickBranchCode(latest?.branch)
    || (String(lastNo).includes(':') ? String(lastNo).split(':')[0] : '');

  const padded = String(number).padStart(6, '0');
  return branchCode ? `${branchCode}:${padded}` : incrementBookingNo(lastNo) || padded;
};

export const searchCargoByBookingNo = (bookingNo) => {
  return API.get('/cargos/filter-by-booking-no', {
    params: { booking_no: bookingNo }
  });
};

export const getCargoDetails = (id) => {
  return API.get(`/cargo/${id}`);
};

export const updateCargo = (id, data) => {
  return API.patch(`/cargo/${id}`, data);
};
