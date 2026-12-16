import API from "../api/axios";

// 1. Create Customer (POST /party)
export const createParty = (data, config = {}) => {
  return API.post('/party', data, config);
};

// 2. Get All Customers (GET /parties)
export const getAllParties = () => {
  return API.get('/parties');
};

// 3. Get Active Customers (GET /parties?status=1)
export const getActiveParties = () => {
  return API.get('/parties', {
    params: { status: 1 }
  });
};

// 4. Get Senders (GET /parties?customer_type_id=1&page=1)
export const getSenderParties = (page = 1, extraParams = {}) => {
  return API.get('/parties', {
    params: { customer_type_id: 1, page, ...extraParams }
  });
};

// 5. Get Receivers (GET /parties?status=1&customer_type_id=2&page=1)
export const getReceiverParties = (page = 1, extraParams = {}) => {
  return API.get('/parties', {
    params: { 
      status: 1,  // <--- CHANGE THIS FROM 0 TO 1
      customer_type_id: 2,
      page,
      ...extraParams
    }
  });
};

// 1. Get Single Party Details
export const getPartyDetails = (id) => {
  return API.get(`/party/${id}`);
};

// 2. Delete Party
export const deleteParty = (id) => {
  return API.delete(`/party/${id}`);
};

// 3. Update Party (PATCH method)
export const updateParty = (id, data, config = {}) => {
  return API.patch(`/party/${id}`, data, config);
};