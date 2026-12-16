import API from "../api/axios";

export const createParty = (data, config = {}) => {
  return API.post('/party', data, config);
};

export const getAllParties = () => {
  return API.get('/parties');
};

export const getActiveParties = () => {
  return API.get('/parties', {
    params: { status: 1 }
  });
};

export const getSenderParties = (page = 1, extraParams = {}) => {
  return API.get('/parties', {
    params: { customer_type_id: 1, page, ...extraParams }
  });
};

export const getReceiverParties = (page = 1, extraParams = {}) => {
  return API.get('/parties', {
    params: { 
      status: 1,
      customer_type_id: 2,
      page,
      ...extraParams
    }
  });
};

export const getPartyDetails = (id) => {
  return API.get(`/party/${id}`);
};

export const deleteParty = (id) => {
  return API.delete(`/party/${id}`);
};

export const updateParty = (id, data, config = {}) => {
  return API.patch(`/party/${id}`, data, config);
};