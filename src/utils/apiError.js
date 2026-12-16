// Turns any axios / network error into one human-readable message.
// Laravel validation errors (422) come back as { message, errors: { field: [msgs] } };
// the first field message is far more useful to the user than the generic one.
export const getApiErrorMessage = (error, fallback = 'Something went wrong. Please try again.') => {
  if (!error) return fallback;

  if (error.message === 'SESSION_EXPIRED_INACTIVITY' || error.message === 'SESSION_EXPIRED_MONTHLY') {
    return 'Your session has expired. Please sign in again.';
  }

  const data = error.response?.data;
  if (data) {
    if (data.errors && typeof data.errors === 'object') {
      const first = Object.values(data.errors).flat().find(Boolean);
      if (first) return String(first);
    }
    if (typeof data.message === 'string' && data.message.trim()) return data.message;
    if (typeof data.error === 'string' && data.error.trim()) return data.error;
  }

  if (error.response?.status === 401) return 'Your session has expired. Please sign in again.';
  if (error.response?.status === 403) return 'You do not have permission to do this.';
  if (error.response?.status >= 500) return 'The server had a problem. Please try again shortly.';

  if (error.code === 'ECONNABORTED' || /timeout/i.test(error.message || '')) {
    return 'The server took too long to respond. Please try again.';
  }
  if (error.request && !error.response) {
    return 'Unable to reach the server. Check your internet connection and try again.';
  }

  return error.message || fallback;
};
