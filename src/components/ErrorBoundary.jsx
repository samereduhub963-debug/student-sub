import React from 'react';
import { TriangleAlert, RefreshCw } from 'lucide-react';
import i18n from '@/i18n';
import { Button } from '@/components/ui/button';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    // Keep a small trace for debugging without sending user data anywhere.
    console.error('[ErrorBoundary]', error, info?.componentStack);
  }

  handleRetry = () => {
    const message = String(this.state.error?.message || '');
    const chunkFailed = /dynamically imported module|Loading chunk|Importing a module script failed|Failed to fetch/i.test(message);
    this.setState({ hasError: false, error: null });
    if (this.props.onRetry) this.props.onRetry();
    if (chunkFailed && typeof window !== 'undefined') window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    const t = i18n.t.bind(i18n);
    return (
      <div className="grid min-h-[50vh] place-items-center p-6">
        <div className="card-mono w-full max-w-md p-6 text-center">
          <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full border">
            <TriangleAlert className="h-5 w-5" strokeWidth={1.8} />
          </div>
          <h2 className="text-base font-semibold">{t('common.error')}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t('errors.unknown')}</p>
          {this.props.label ? <p className="mt-2 text-xs text-muted-foreground">{this.props.label}</p> : null}
          <Button className="mt-5" onClick={this.handleRetry}>
            <RefreshCw className="h-4 w-4" />
            {t('common.retry')}
          </Button>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
