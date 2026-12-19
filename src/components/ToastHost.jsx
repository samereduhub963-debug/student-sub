import { useEffect, useState } from 'react';
import { ToastContainer } from 'react-toastify';
import { useSelector } from 'react-redux';
import { selectUi } from '@/store/uiSlice';

function useIsMobile() {
  const [mobile, setMobile] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 768 : false));
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setMobile(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return mobile;
}

/**
 * Monochrome toast host.
 * Mobile: top-center (clear of the bottom navigation). Desktop: bottom-left.
 * RTL and theme follow the app state.
 */
export function ToastHost() {
  const { theme, language } = useSelector(selectUi);
  const isMobile = useIsMobile();
  const isRtl = language === 'ar';

  return (
    <ToastContainer
      position={isMobile ? 'top-center' : 'bottom-left'}
      rtl={isRtl}
      theme={theme}
      limit={3}
      autoClose={3500}
      newestOnTop={isMobile}
      closeOnClick={false}
      pauseOnFocusLoss
      pauseOnHover
      draggable={false}
      hideProgressBar={false}
      progressStyle={{ height: '2px' }}
      icon={false}
      toastClassName="mono-toast"
    />
  );
}

export default ToastHost;
