import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { MotionConfig } from 'framer-motion';
import { registerSW } from 'virtual:pwa-register';
import { store } from '@/store';
import { queryClient, persister } from '@/lib/queryClient';
import App from '@/App';
import '@/i18n';
import '@/index.css';
import '@/styles/themes.css';

registerSW({ immediate: true });

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Provider store={store}>
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
          persister,
          maxAge: 1000 * 60 * 60 * 24,
          dehydrateOptions: {
            shouldDehydrateQuery: (query) => query.state.status === 'success' && !query.queryKey.includes('signed'),
          },
        }}
      >
        <MotionConfig reducedMotion="user">
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </MotionConfig>
      </PersistQueryClientProvider>
    </Provider>
  </React.StrictMode>,
);
