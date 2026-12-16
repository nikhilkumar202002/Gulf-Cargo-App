import { createNavigationContainerRef, CommonActions } from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef();

let sessionExpiredHandler = null;

export const setSessionExpiredHandler = (handler) => {
  sessionExpiredHandler = handler;
};

export const resetToLogin = () => {
  if (sessionExpiredHandler) sessionExpiredHandler();
  if (!navigationRef.isReady()) return;
  const current = navigationRef.getCurrentRoute()?.name;
  if (current === 'Login' || current === 'Splash') return;
  navigationRef.dispatch(CommonActions.reset({ index: 0, routes: [{ name: 'Login' }] }));
};
