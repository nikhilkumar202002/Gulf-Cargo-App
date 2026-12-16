import axios from "axios";
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resetToLogin } from '../navigation/navigationRef';

const SESSION_KEYS = ['userToken', 'session_start', 'last_activity'];
const ONE_WEEK = 7 * 24 * 60 * 60 * 1000;
const ONE_MONTH = 30 * 24 * 60 * 60 * 1000;

const API = axios.create({
  baseURL: "https://api.gulfcargoksa.com/public/api",
  adapter: 'fetch',
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
});

const expireSession = async (reason) => {
  try {
    await AsyncStorage.multiRemove(SESSION_KEYS);
  } catch (e) {
  }
  resetToLogin(reason);
};

API.interceptors.request.use(
  async (config) => {
    if ((config.method || 'get').toLowerCase() === 'get') {
      config.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
      config.headers.Pragma = 'no-cache';
      config.headers.Expires = '0';
      config.params = { ...(config.params || {}), _t: Date.now() };
    }

    if (config.skipAuth) return config;

    const stored = Object.fromEntries(await AsyncStorage.multiGet(SESSION_KEYS));
    const token = stored.userToken;

    if (token) {
      const now = Date.now();
      const lastActivity = parseInt(stored.last_activity, 10);
      const sessionStart = parseInt(stored.session_start, 10);

      if (lastActivity && now - lastActivity > ONE_WEEK) {
        await expireSession();
        return Promise.reject(new Error("SESSION_EXPIRED_INACTIVITY"));
      }

      if (sessionStart && now - sessionStart > ONE_MONTH) {
        await expireSession();
        return Promise.reject(new Error("SESSION_EXPIRED_MONTHLY"));
      }

      await AsyncStorage.setItem('last_activity', now.toString());
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

API.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 401 && !error.config?.skipAuth) {
      await expireSession();
    }
    return Promise.reject(error);
  }
);

export default API;
