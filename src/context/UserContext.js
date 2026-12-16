import React, { createContext, useState, useContext, useCallback, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setSessionExpiredHandler } from '../navigation/navigationRef';

export const SESSION_KEYS = ['userToken', 'session_start', 'last_activity'];

const EMPTY_USER = {
  id: null,
  name: '',
  email: '',
  profile_pic: null,
  role: null,
  role_id: null,
  role_name: '',
  branch: null,
  branch_id: null,
  branchName: '',
};

// Every screen reads the user through this one flat shape, whatever the API returned
// (/login, /profile or /profile/update may nest it as data.user or data.data).
export const normalizeUser = (raw) => {
  const user = raw?.user || raw?.data || raw || {};
  const role = user.role ?? null;
  const roleName = typeof role === 'object' && role ? role.name : role;
  const branch = user.branch && typeof user.branch === 'object' ? user.branch : null;

  return {
    ...EMPTY_USER,
    ...user,
    id: user.id ?? null,
    name: user.name || '',
    email: user.email || '',
    profile_pic: user.profile_pic || user.profilePic || null,
    role,
    role_id: user.role_id ?? (typeof role === 'object' ? role?.id : null) ?? null,
    role_name: String(roleName || user.role_name || ''),
    branch,
    branch_id: user.branch_id ?? branch?.id ?? null,
    branchName: branch?.name || branch?.branch_name || user.branch_name || user.branchName || '',
  };
};

// Permission rules in one place (they were copy-pasted into three screens).
export const getPermissions = (userData) => {
  const roleName = String(userData?.role_name || userData?.role?.name || userData?.role || '')
    .toLowerCase()
    .trim();
  const roleId = Number(userData?.role_id ?? userData?.role?.id);

  const isSuperAdmin = roleId === 1 || ['super admin', 'superadmin', 'super_admin'].includes(roleName);
  const isStaffRole =
    roleName.includes('staff') || roleName === 'collector' || roleName === 'driver';
  const isAdmin = isSuperAdmin || ['admin', 'administrator'].includes(roleName);

  return {
    isSuperAdmin,
    isAdmin,
    canEditCargo: !isStaffRole && isAdmin,
  };
};

export const UserContext = createContext({
  userData: EMPTY_USER,
  setUserData: () => {},
  setUserFromApi: () => {},
  clearSession: async () => {},
});

export const UserProvider = ({ children }) => {
  const [userData, setUserData] = useState(EMPTY_USER);

  const setUserFromApi = useCallback((raw) => {
    setUserData(normalizeUser(raw));
  }, []);

  const clearSession = useCallback(async () => {
    try {
      await AsyncStorage.multiRemove(SESSION_KEYS);
    } catch (e) {
      // Storage failure must never block a logout.
    }
    setUserData(EMPTY_USER);
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => setUserData(EMPTY_USER));
    return () => setSessionExpiredHandler(null);
  }, []);

  return (
    <UserContext.Provider value={{ userData, setUserData, setUserFromApi, clearSession }}>
      {children}
    </UserContext.Provider>
  );
};

export const useUser = () => useContext(UserContext);