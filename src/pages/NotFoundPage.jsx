import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Compass } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <div className="max-w-md text-center">
        <p className="font-mono text-6xl font-extrabold tracking-tighter">404</p>
        <div className="mx-auto mt-4 grid h-11 w-11 place-items-center rounded-full border"><Compass className="h-5 w-5" strokeWidth={1.7} /></div>
        <h1 className="mt-4 text-xl font-bold tracking-tight">{t('notFound.title')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t('notFound.body')}</p>
        <Button className="mt-5" asChild>
          <Link to="/dashboard"><ArrowLeft className="h-4 w-4 rtl:rotate-180" />{t('notFound.home')}</Link>
        </Button>
      </div>
    </div>
  );
}
