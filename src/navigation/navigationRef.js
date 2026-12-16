import { createNavigationContainerRef, CommonActions } from '@react-navigation/native';

// Lets non-component code (the API layer) navigate, e.g. back to Login on 401.
export const navigationRef = createNavigationContainerRef();

let sessionExpiredHandler = null;

// UserContext registers a handler so the in-memory user is cleared too.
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
